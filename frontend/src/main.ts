import './style.css';
import {
  MAX_LIVES,
  MAX_ROUNDS,
  MODULES,
  REROLL_COST,
  SYNERGIES,
  UNITS,
  getMaxTeamSize,
  getRoundIncome,
} from '../../shared/data.ts';
import { canPlaceNewUnit, computeSynergies, findFreeCell, rollShop, tryAutoMerge } from '../../shared/shop.ts';
import type { PlacedUnit, ShopOffer, SynergyId } from '../../shared/types.ts';
import { fetchLeaderboardApi, fightRoundApi, startRunApi, type StartRunResponse } from './api.ts';
import { ArenaRenderer } from './renderer.ts';
import { getChallengeRunId, hapticImpact, hapticNotify, initTelegram, shareChallenge } from './telegram.ts';

class CyberClashApp {
  private renderer: ArenaRenderer;
  private run!: StartRunResponse;
  private board: PlacedUnit[] = [];
  private benchModules: string[] = [];
  private shop: ShopOffer[] = [];
  private credits = 10;

  private selectedUnitUid: string | null = null;
  private selectedModuleIdx: number | null = null;
  private inBattle = false;
  private speedMult = 1;
  private challengeRunId: string | null = null;

  // DOM
  private hudRound = document.getElementById('hud-round')!;
  private hudLives = document.getElementById('hud-lives')!;
  private hudCredits = document.getElementById('hud-credits')!;
  private synergyBar = document.getElementById('synergy-bar')!;
  private opponentBanner = document.getElementById('opponent-banner')!;
  private opponentLabel = document.getElementById('opponent-label')!;
  private btnSpeed = document.getElementById('btn-speed') as HTMLButtonElement;
  private arenaHint = document.getElementById('arena-hint')!;
  private inspector = document.getElementById('inspector')!;
  private moduleBenchEl = document.getElementById('module-bench')!;
  private shopPanel = document.getElementById('shop-panel')!;
  private shopGrid = document.getElementById('shop-grid')!;
  private btnReroll = document.getElementById('btn-reroll') as HTMLButtonElement;
  private btnFight = document.getElementById('btn-fight') as HTMLButtonElement;
  private btnLeaderboard = document.getElementById('btn-leaderboard') as HTMLButtonElement;
  private modalBackdrop = document.getElementById('modal-backdrop')!;
  private modalCard = document.getElementById('modal-card')!;

  constructor() {
    initTelegram();
    this.challengeRunId = getChallengeRunId();

    const canvas = document.getElementById('arena-canvas') as HTMLCanvasElement;
    this.renderer = new ArenaRenderer(canvas);

    canvas.addEventListener('pointerdown', (e) => this.onCanvasTap(e));
    this.btnReroll.addEventListener('click', () => this.onReroll());
    this.btnFight.addEventListener('click', () => this.onFight());
    this.btnSpeed.addEventListener('click', () => this.toggleSpeed());
    this.btnLeaderboard.addEventListener('click', () => this.openLeaderboard());
    this.modalBackdrop.addEventListener('click', (e) => {
      if (e.target === this.modalBackdrop && this.run?.status === 'active') {
        this.modalBackdrop.classList.add('hidden');
      }
    });

    this.startNewRun();
  }

  private async startNewRun(): Promise<void> {
    this.run = await startRunApi();
    this.board = [];
    this.benchModules = [];
    this.credits = 10;
    this.selectedUnitUid = null;
    this.selectedModuleIdx = null;
    this.inBattle = false;
    this.shop = rollShop(this.run.round, Date.now());
    this.modalBackdrop.classList.add('hidden');

    if (this.challengeRunId) {
      this.opponentBanner.classList.remove('hidden');
      this.opponentLabel.textContent = '⚔️ Режим дуэли по ссылке!';
    } else {
      this.opponentBanner.classList.add('hidden');
    }

    this.renderAll();
  }

  private renderAll(): void {
    this.hudRound.textContent = `Раунд ${this.run.round}/${MAX_ROUNDS}`;
    const hearts = '❤️'.repeat(Math.max(0, this.run.lives)) + '🖤'.repeat(Math.max(0, MAX_LIVES - this.run.lives));
    this.hudLives.textContent = hearts;
    this.hudCredits.textContent = `⚡ ${this.credits}`;

    this.renderSynergies();
    this.renderShop();
    this.renderModuleBench();
    this.renderInspector();

    const maxTeam = getMaxTeamSize(this.run.round);
    this.btnFight.textContent = `⚔️ В БОЙ (${this.board.length}/${maxTeam})`;
    this.btnFight.disabled = this.inBattle || this.board.length === 0;
    this.btnReroll.disabled = this.inBattle || this.credits < REROLL_COST;

    this.shopPanel.classList.toggle('hidden', this.inBattle);
    this.arenaHint.classList.toggle('hidden', this.inBattle);

    if (!this.inBattle) {
      this.renderer.setPrepState(this.board, this.selectedUnitUid);
    }
  }

  private renderSynergies(): void {
    const active = computeSynergies(this.board);
    this.synergyBar.innerHTML = '';

    for (const id of Object.keys(SYNERGIES) as SynergyId[]) {
      const def = SYNERGIES[id];
      const st = active[id];
      const chip = document.createElement('div');
      chip.className = `syn-chip ${st.tier === 1 ? 'tier-1' : st.tier === 2 ? 'tier-2' : ''}`;
      chip.title = def.desc;
      chip.innerHTML = `<span>${def.icon}</span><span>${def.name}</span><strong>${st.count}/${def.thresholds[0]}</strong>`;
      this.synergyBar.appendChild(chip);
    }
  }

  private renderShop(): void {
    this.shopGrid.innerHTML = '';
    for (const offer of this.shop) {
      const card = document.createElement('button');
      card.className = `shop-card ${offer.bought ? 'bought' : ''}`;

      if (offer.kind === 'unit') {
        const def = UNITS[offer.id];
        const canMerge = !offer.bought && this.board.some((u) => u.defId === offer.id && u.star === 1);
        if (canMerge) card.classList.add('merge-ready');
        card.innerHTML = `
          <div class="icon">${def.icon}</div>
          <div class="name">${def.name}</div>
          <div class="meta">${SYNERGIES[def.synergy].icon} ${offer.cost}⚡</div>
        `;
      } else {
        const mod = MODULES[offer.id];
        card.innerHTML = `
          <div class="icon">${mod.icon}</div>
          <div class="name">${mod.name}</div>
          <div class="meta">Модуль ${offer.cost}⚡</div>
        `;
      }

      card.addEventListener('click', () => this.buyOffer(offer));
      this.shopGrid.appendChild(card);
    }
  }

  private renderModuleBench(): void {
    if (this.benchModules.length === 0 || this.inBattle) {
      this.moduleBenchEl.classList.add('hidden');
      return;
    }
    this.moduleBenchEl.classList.remove('hidden');
    this.moduleBenchEl.innerHTML = '<span style="font-size:11px;color:var(--muted)">Модули:</span>';

    this.benchModules.forEach((modId, idx) => {
      const mod = MODULES[modId];
      const pill = document.createElement('button');
      pill.className = `mod-pill ${this.selectedModuleIdx === idx ? 'active' : ''}`;
      pill.textContent = `${mod.icon} ${mod.name}`;
      pill.addEventListener('click', () => {
        this.selectedModuleIdx = this.selectedModuleIdx === idx ? null : idx;
        this.selectedUnitUid = null;
        this.arenaHint.textContent =
          this.selectedModuleIdx !== null ? 'Тапни юнита на поле, чтобы надеть модуль' : 'Тапни юнита для перемещения';
        this.renderAll();
      });
      this.moduleBenchEl.appendChild(pill);
    });
  }

  private renderInspector(): void {
    if (this.inBattle || !this.selectedUnitUid) {
      this.inspector.classList.add('hidden');
      return;
    }
    const unit = this.board.find((u) => u.uid === this.selectedUnitUid);
    if (!unit) {
      this.inspector.classList.add('hidden');
      return;
    }
    const def = UNITS[unit.defId];
    const sellPrice = Math.max(1, def.cost * unit.star - 1);
    const modIcons = unit.modules.map((m) => MODULES[m]?.icon ?? '').join(' ');

    this.inspector.classList.remove('hidden');
    this.inspector.innerHTML = `
      <div class="inspector-info">
        <div><strong>${def.icon} ${def.name} ${'★'.repeat(unit.star)}</strong> ${modIcons}</div>
        <div class="inspector-sub">${def.ultName}: ${def.ultDesc}</div>
      </div>
      <button class="btn-sell" id="btn-sell-unit">Продать (+${sellPrice}⚡)</button>
    `;
    document.getElementById('btn-sell-unit')?.addEventListener('click', () => this.sellSelectedUnit(sellPrice));
  }

  private buyOffer(offer: ShopOffer): void {
    if (this.inBattle || offer.bought) return;
    if (this.credits < offer.cost) {
      hapticNotify('error');
      this.arenaHint.textContent = 'Недостаточно кредитов ⚡';
      return;
    }

    if (offer.kind === 'module') {
      this.credits -= offer.cost;
      offer.bought = true;
      this.benchModules.push(offer.id);
      hapticImpact('light');
      this.renderAll();
      return;
    }

    if (!canPlaceNewUnit(this.board, offer.id, this.run.round)) {
      hapticNotify('warning');
      this.arenaHint.textContent = `Лимит отряда (${getMaxTeamSize(this.run.round)}) заполнен!`;
      return;
    }

    const free = findFreeCell(this.board);
    const willMerge = this.board.some((u) => u.defId === offer.id && u.star === 1);
    if (!free && !willMerge) {
      hapticNotify('warning');
      return;
    }

    this.credits -= offer.cost;
    offer.bought = true;

    const newUnit: PlacedUnit = {
      uid: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      defId: offer.id,
      star: 1,
      x: free?.x ?? 0,
      y: free?.y ?? 0,
      modules: [],
    };

    const { board: mergedBoard, merged } = tryAutoMerge(this.board, newUnit);
    this.board = mergedBoard;

    if (merged) {
      hapticNotify('success');
      this.arenaHint.textContent = `✨ Слияние! ${UNITS[offer.id].name} стал сильнее!`;
    } else {
      hapticImpact('light');
    }

    this.renderAll();
  }

  private onReroll(): void {
    if (this.inBattle || this.credits < REROLL_COST) return;
    this.credits -= REROLL_COST;
    this.shop = rollShop(this.run.round, Date.now() ^ Math.floor(Math.random() * 99999));
    hapticImpact('light');
    this.renderAll();
  }

  private sellSelectedUnit(price: number): void {
    if (!this.selectedUnitUid || this.inBattle) return;
    const idx = this.board.findIndex((u) => u.uid === this.selectedUnitUid);
    if (idx === -1) return;
    const [removed] = this.board.splice(idx, 1);
    // Return equipped modules to bench
    this.benchModules.push(...removed.modules);
    this.credits += price;
    this.selectedUnitUid = null;
    hapticImpact('medium');
    this.renderAll();
  }

  private onCanvasTap(e: PointerEvent): void {
    if (this.inBattle) return;
    const cell = this.renderer.getCellFromPointer(e.clientX, e.clientY);
    if (!cell || cell.y < 3) return;

    const boardY = cell.y - 3; // 0..2
    const tappedUnit = this.board.find((u) => u.x === cell.x && u.y === boardY);

    // Equipping module mode
    if (this.selectedModuleIdx !== null) {
      if (tappedUnit) {
        if (tappedUnit.modules.length >= 2) {
          hapticNotify('warning');
          this.arenaHint.textContent = 'У юнита уже максимум (2) модулей!';
          return;
        }
        const [modId] = this.benchModules.splice(this.selectedModuleIdx, 1);
        tappedUnit.modules.push(modId);
        this.selectedModuleIdx = null;
        hapticNotify('success');
        this.arenaHint.textContent = `Модуль ${MODULES[modId].name} установлен!`;
        this.renderAll();
      }
      return;
    }

    // Selecting / moving / swapping units
    if (!this.selectedUnitUid) {
      if (tappedUnit) {
        this.selectedUnitUid = tappedUnit.uid;
        hapticImpact('light');
      }
    } else {
      const selected = this.board.find((u) => u.uid === this.selectedUnitUid);
      if (!selected) {
        this.selectedUnitUid = null;
      } else if (tappedUnit && tappedUnit.uid === selected.uid) {
        this.selectedUnitUid = null;
      } else if (tappedUnit) {
        // Swap positions
        const tx = tappedUnit.x;
        const ty = tappedUnit.y;
        tappedUnit.x = selected.x;
        tappedUnit.y = selected.y;
        selected.x = tx;
        selected.y = ty;
        this.selectedUnitUid = null;
        hapticImpact('light');
      } else {
        // Move to empty cell
        selected.x = cell.x;
        selected.y = boardY;
        this.selectedUnitUid = null;
        hapticImpact('light');
      }
    }

    this.renderAll();
  }

  private toggleSpeed(): void {
    this.speedMult = this.speedMult === 1 ? 2 : 1;
    this.btnSpeed.textContent = `${this.speedMult}x`;
    this.renderer.setSpeed(this.speedMult);
  }

  private async onFight(): Promise<void> {
    if (this.inBattle || this.board.length === 0) return;

    this.inBattle = true;
    this.selectedUnitUid = null;
    this.selectedModuleIdx = null;
    this.renderAll();

    this.opponentBanner.classList.remove('hidden');
    this.opponentLabel.textContent = '🔍 Подбор соперника...';

    try {
      const res = await fightRoundApi({
        run: this.run,
        squad: this.board,
        challengeRunId: this.challengeRunId,
      });

      this.opponentLabel.textContent = `⚔️ Против: ${res.opponentName} (${res.opponentMmr} MMR)`;
      this.renderer.setSpeed(this.speedMult);

      this.renderer.startBattlePlayback(this.board, res.enemySquad, res.battle, () => {
        const won = res.battle.winner === 'player';
        hapticNotify(won ? 'success' : 'error');

        this.run = res.run;
        this.inBattle = false;

        if (this.run.status === 'active') {
          this.credits += getRoundIncome(this.run.round, this.run.winStreak);
          this.shop = rollShop(this.run.round, Date.now() ^ res.seed);
          this.arenaHint.textContent = won ? '✅ Победа в раунде!' : '❌ Поражение (-1 ❤️)';
          if (!this.challengeRunId) {
            this.opponentBanner.classList.add('hidden');
          }
          this.renderAll();
        } else {
          this.renderAll();
          this.showRunEndModal();
        }
      });
    } catch (err) {
      this.inBattle = false;
      this.renderAll();
      this.arenaHint.textContent = `Ошибка боя: ${(err as Error).message}`;
    }
  }

  private showRunEndModal(): void {
    const isWin = this.run.status === 'won';
    this.modalCard.innerHTML = `
      <h2>${isWin ? '🏆 ПОБЕДА НА АРЕНЕ!' : '💀 ЗАБЕГ ОКОНЧЕН'}</h2>
      <p style="margin:0;color:var(--muted);font-size:14px;">
        Побед: <strong>${this.run.wins}</strong> из ${MAX_ROUNDS} раундов
      </p>
      <button class="btn primary" id="btn-share-run">📤 Бросить вызов другу</button>
      <button class="btn secondary" id="btn-restart-run">🔄 Новый забег</button>
    `;
    this.modalBackdrop.classList.remove('hidden');

    document.getElementById('btn-share-run')?.addEventListener('click', () => {
      shareChallenge(this.run.runId, this.run.wins);
    });
    document.getElementById('btn-restart-run')?.addEventListener('click', () => {
      this.challengeRunId = null;
      this.startNewRun();
    });
  }

  private async openLeaderboard(): Promise<void> {
    this.modalCard.innerHTML = '<h2>🏆 Таблица лидеров</h2><div style="color:var(--muted)">Загрузка...</div>';
    this.modalBackdrop.classList.remove('hidden');

    const rows = await fetchLeaderboardApi();
    const listHtml = rows
      .map(
        (r, i) => `
      <div class="lb-row">
        <span>#${i + 1} ${r.firstName || r.username || 'Pilot'}</span>
        <span><strong>${r.mmr} MMR</strong> (${r.bestWins}/10)</span>
      </div>`
      )
      .join('');

    this.modalCard.innerHTML = `
      <h2>🏆 Таблица лидеров</h2>
      ${listHtml || '<div style="color:var(--muted)">Пока пусто</div>'}
      <button class="btn secondary" id="btn-close-lb">Закрыть</button>
    `;
    document.getElementById('btn-close-lb')?.addEventListener('click', () => {
      this.modalBackdrop.classList.add('hidden');
    });
  }
}

new CyberClashApp();
