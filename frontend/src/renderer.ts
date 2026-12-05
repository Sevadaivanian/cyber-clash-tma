import { GRID_COLS, MODULES, TICK_RATE, TOTAL_ROWS, UNITS } from '../../shared/data.ts';
import type { BattleEvent, BattleResult, PlacedUnit, StarLevel, TeamSide } from '../../shared/types.ts';

interface VisualUnit {
  uid: string;
  defId: string;
  side: TeamSide;
  star: StarLevel;
  x: number;
  y: number;
  renderX: number;
  renderY: number;
  hp: number;
  maxHp: number;
  shield: number;
  energy: number;
  maxEnergy: number;
  stunTicks: number;
  alive: boolean;
  modules: string[];
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface Projectile {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  color: string;
  life: number;
  maxLife: number;
}

export class ArenaRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private cellSize = 56;
  private offsetX = 0;
  private offsetY = 0;

  // Battle playback state
  private playingBattle = false;
  private battleResult: BattleResult | null = null;
  private visualUnits: Map<string, VisualUnit> = new Map();
  private floatingTexts: FloatingText[] = [];
  private projectiles: Projectile[] = [];
  private currentTick = 0;
  private tickAccumulator = 0;
  private lastFrameTime = 0;
  private speedMultiplier = 1;
  private overloadStage = 0;
  private onBattleEnd?: () => void;

  // Prep state
  private prepBoard: PlacedUnit[] = [];
  private selectedUid: string | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    this.ctx = ctx;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize(): void {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    if (!rect) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(rect.width * dpr);
    this.canvas.height = Math.floor(rect.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const padX = 16;
    const padY = 24;
    const maxCellW = (rect.width - padX * 2) / GRID_COLS;
    const maxCellH = (rect.height - padY * 2) / TOTAL_ROWS;
    this.cellSize = Math.floor(Math.min(maxCellW, maxCellH));
    this.offsetX = Math.floor((rect.width - this.cellSize * GRID_COLS) / 2);
    this.offsetY = Math.floor((rect.height - this.cellSize * TOTAL_ROWS) / 2);

    if (!this.playingBattle) {
      this.drawPrep();
    }
  }

  setSpeed(mult: number): void {
    this.speedMultiplier = mult;
  }

  getCellFromPointer(clientX: number, clientY: number): { x: number; y: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    const px = clientX - rect.left - this.offsetX;
    const py = clientY - rect.top - this.offsetY;
    const gx = Math.floor(px / this.cellSize);
    const gy = Math.floor(py / this.cellSize);
    if (gx < 0 || gx >= GRID_COLS || gy < 0 || gy >= TOTAL_ROWS) return null;
    return { x: gx, y: gy };
  }

  setPrepState(board: PlacedUnit[], selectedUid: string | null): void {
    this.playingBattle = false;
    this.prepBoard = board;
    this.selectedUid = selectedUid;
    this.drawPrep();
  }

  startBattlePlayback(
    playerSquad: PlacedUnit[],
    enemySquad: PlacedUnit[],
    result: BattleResult,
    onDone: () => void
  ): void {
    this.playingBattle = true;
    this.battleResult = result;
    this.currentTick = 0;
    this.tickAccumulator = 0;
    this.overloadStage = 0;
    this.floatingTexts = [];
    this.projectiles = [];
    this.onBattleEnd = onDone;
    this.visualUnits.clear();

    const addVisual = (u: PlacedUnit, side: TeamSide) => {
      const def = UNITS[u.defId];
      const mult = u.star === 2 ? 1.8 : u.star === 3 ? 2.8 : 1.0;
      const bonusHp = u.modules.reduce((acc, id) => acc + (MODULES[id]?.bonusHp ?? 0), 0);
      const maxHp = Math.round(def.maxHp * mult) + bonusHp;
      const gx = side === 'player' ? u.x : GRID_COLS - 1 - u.x;
      const gy = side === 'player' ? u.y + 3 : 2 - u.y;
      const uid = `${side}_${u.uid}`;

      this.visualUnits.set(uid, {
        uid,
        defId: u.defId,
        side,
        star: u.star,
        x: gx,
        y: gy,
        renderX: gx,
        renderY: gy,
        hp: maxHp,
        maxHp,
        shield: 0,
        energy: 0,
        maxEnergy: def.maxEnergy,
        stunTicks: 0,
        alive: true,
        modules: u.modules,
      });
    };

    playerSquad.forEach((u) => addVisual(u, 'player'));
    enemySquad.forEach((u) => addVisual(u, 'enemy'));

    this.lastFrameTime = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  }

  private loop(now: number): void {
    if (!this.playingBattle || !this.battleResult) return;

    const dt = Math.min(0.05, (now - this.lastFrameTime) / 1000);
    this.lastFrameTime = now;

    this.tickAccumulator += dt * TICK_RATE * this.speedMultiplier;
    while (this.tickAccumulator >= 1) {
      this.tickAccumulator -= 1;
      this.stepTick();
    }

    // Smooth visual interpolation
    for (const u of this.visualUnits.values()) {
      u.renderX += (u.x - u.renderX) * 0.28;
      u.renderY += (u.y - u.renderY) * 0.28;
      if (u.stunTicks > 0) u.stunTicks--;
    }

    this.floatingTexts = this.floatingTexts.filter((ft) => {
      ft.y -= dt * 26;
      ft.life -= dt;
      return ft.life > 0;
    });

    this.projectiles = this.projectiles.filter((p) => {
      p.life -= dt * this.speedMultiplier;
      return p.life > 0;
    });

    this.drawBattleFrame();

    if (this.currentTick > this.battleResult.durationTicks + 12) {
      this.playingBattle = false;
      this.onBattleEnd?.();
      return;
    }

    requestAnimationFrame((t) => this.loop(t));
  }

  private stepTick(): void {
    if (!this.battleResult) return;
    const events = this.battleResult.events.filter((e) => e.tick === this.currentTick);
    for (const ev of events) {
      this.applyEvent(ev);
    }
    this.currentTick++;
  }

  private applyEvent(ev: BattleEvent): void {
    switch (ev.type) {
      case 'move': {
        const u = ev.actorUid ? this.visualUnits.get(ev.actorUid) : undefined;
        if (u && ev.toX !== undefined && ev.toY !== undefined) {
          u.x = ev.toX;
          u.y = ev.toY;
        }
        break;
      }
      case 'projectile':
      case 'attack': {
        if (ev.x !== undefined && ev.y !== undefined && ev.toX !== undefined && ev.toY !== undefined) {
          const actor = ev.actorUid ? this.visualUnits.get(ev.actorUid) : undefined;
          if (actor) {
            actor.energy = Math.min(actor.maxEnergy, actor.energy + 15);
          }
          this.projectiles.push({
            fromX: ev.x,
            fromY: ev.y,
            toX: ev.toX,
            toY: ev.toY,
            color: ev.isCrit ? '#facc15' : actor?.side === 'player' ? '#38bdf8' : '#f43f5e',
            life: 0.16,
            maxLife: 0.16,
          });
        }
        break;
      }
      case 'damage': {
        const target = ev.targetUid ? this.visualUnits.get(ev.targetUid) : undefined;
        if (target && ev.value) {
          let rem = ev.value;
          if (target.shield > 0) {
            const abs = Math.min(target.shield, rem);
            target.shield -= abs;
            rem -= abs;
          }
          target.hp = Math.max(0, target.hp - rem);
          target.energy = Math.min(target.maxEnergy, target.energy + 10);
          this.spawnText(
            target.renderX,
            target.renderY,
            ev.isCrit ? `💥-${ev.value}` : `-${ev.value}`,
            ev.isCrit ? '#facc15' : '#f87171'
          );
        }
        break;
      }
      case 'heal': {
        const target = ev.targetUid ? this.visualUnits.get(ev.targetUid) : undefined;
        if (target && ev.value) {
          target.hp = Math.min(target.maxHp, target.hp + ev.value);
          this.spawnText(target.renderX, target.renderY, `+${ev.value}`, '#4ade80');
        }
        break;
      }
      case 'shield': {
        const target = ev.targetUid ? this.visualUnits.get(ev.targetUid) : undefined;
        if (target && ev.value) {
          target.shield += ev.value;
          this.spawnText(target.renderX, target.renderY, `🛡️+${ev.value}`, '#38bdf8');
        }
        break;
      }
      case 'ult': {
        const actor = ev.actorUid ? this.visualUnits.get(ev.actorUid) : undefined;
        if (actor) {
          actor.energy = 0;
          this.spawnText(actor.renderX, actor.renderY - 0.3, `⚡${ev.label ?? 'ULT'}`, '#c084fc');
        }
        break;
      }
      case 'stun': {
        const target = ev.targetUid ? this.visualUnits.get(ev.targetUid) : undefined;
        if (target) {
          target.stunTicks = 30;
          this.spawnText(target.renderX, target.renderY, '💫STUN', '#fde047');
        }
        break;
      }
      case 'spawn': {
        if (ev.actorUid && ev.defId && ev.side && ev.x !== undefined && ev.y !== undefined) {
          const def = UNITS[ev.defId];
          this.visualUnits.set(ev.actorUid, {
            uid: ev.actorUid,
            defId: ev.defId,
            side: ev.side,
            star: 1,
            x: ev.x,
            y: ev.y,
            renderX: ev.x,
            renderY: ev.y,
            hp: def.maxHp,
            maxHp: def.maxHp,
            shield: 0,
            energy: 0,
            maxEnergy: def.maxEnergy,
            stunTicks: 0,
            alive: true,
            modules: [],
          });
        }
        break;
      }
      case 'death': {
        const target = ev.targetUid ? this.visualUnits.get(ev.targetUid) : undefined;
        if (target) target.alive = false;
        break;
      }
      case 'overload': {
        this.overloadStage = ev.value ?? this.overloadStage + 1;
        break;
      }
    }
  }

  private spawnText(gx: number, gy: number, text: string, color: string): void {
    const cx = this.offsetX + (gx + 0.5) * this.cellSize;
    const cy = this.offsetY + (gy + 0.2) * this.cellSize;
    this.floatingTexts.push({ x: cx, y: cy, text, color, life: 0.75, maxLife: 0.75 });
  }

  private drawGrid(isPrep: boolean): void {
    const w = this.canvas.width;
    const h = this.canvas.height;
    this.ctx.clearRect(0, 0, w, h);

    for (let y = 0; y < TOTAL_ROWS; y++) {
      for (let x = 0; x < GRID_COLS; x++) {
        const px = this.offsetX + x * this.cellSize;
        const py = this.offsetY + y * this.cellSize;
        const isPlayerSide = y >= 3;

        this.ctx.fillStyle = isPlayerSide
          ? isPrep
            ? 'rgba(56, 189, 248, 0.09)'
            : 'rgba(56, 189, 248, 0.05)'
          : 'rgba(244, 63, 94, 0.04)';
        this.ctx.strokeStyle = isPlayerSide ? 'rgba(56, 189, 248, 0.28)' : 'rgba(148, 163, 184, 0.14)';
        this.ctx.lineWidth = 1;

        this.ctx.beginPath();
        this.ctx.roundRect(px + 2, py + 2, this.cellSize - 4, this.cellSize - 4, 8);
        this.ctx.fill();
        this.ctx.stroke();
      }
    }

    // Center divider line
    const midY = this.offsetY + 3 * this.cellSize;
    this.ctx.strokeStyle = 'rgba(168, 85, 247, 0.45)';
    this.ctx.lineWidth = 2;
    this.ctx.setLineDash([6, 4]);
    this.ctx.beginPath();
    this.ctx.moveTo(this.offsetX, midY);
    this.ctx.lineTo(this.offsetX + GRID_COLS * this.cellSize, midY);
    this.ctx.stroke();
    this.ctx.setLineDash([]);
  }

  private drawPrep(): void {
    this.drawGrid(true);

    for (const u of this.prepBoard) {
      const def = UNITS[u.defId];
      if (!def) continue;
      const gx = u.x;
      const gy = u.y + 3;
      const isSelected = u.uid === this.selectedUid;

      this.drawUnitTile({
        gx,
        gy,
        icon: def.icon,
        color: def.color,
        star: u.star,
        side: 'player',
        hpRatio: 1,
        energyRatio: 0,
        shieldRatio: 0,
        selected: isSelected,
        modules: u.modules,
        stunned: false,
      });
    }
  }

  private drawBattleFrame(): void {
    this.drawGrid(false);

    for (const u of this.visualUnits.values()) {
      if (!u.alive) continue;
      const def = UNITS[u.defId];
      this.drawUnitTile({
        gx: u.renderX,
        gy: u.renderY,
        icon: def?.icon ?? '🤖',
        color: def?.color ?? '#38bdf8',
        star: u.star,
        side: u.side,
        hpRatio: Math.max(0, u.hp / u.maxHp),
        energyRatio: u.maxEnergy < 500 ? Math.min(1, u.energy / u.maxEnergy) : 0,
        shieldRatio: Math.min(1, u.shield / u.maxHp),
        selected: false,
        modules: u.modules,
        stunned: u.stunTicks > 0,
      });
    }

    // Projectiles
    for (const p of this.projectiles) {
      const t = 1 - p.life / p.maxLife;
      const x1 = this.offsetX + (p.fromX + 0.5) * this.cellSize;
      const y1 = this.offsetY + (p.fromY + 0.5) * this.cellSize;
      const x2 = this.offsetX + (p.toX + 0.5) * this.cellSize;
      const y2 = this.offsetY + (p.toY + 0.5) * this.cellSize;
      const cx = x1 + (x2 - x1) * t;
      const cy = y1 + (y2 - y1) * t;

      this.ctx.strokeStyle = p.color;
      this.ctx.lineWidth = 3;
      this.ctx.beginPath();
      this.ctx.moveTo(x1, y1);
      this.ctx.lineTo(cx, cy);
      this.ctx.stroke();

      this.ctx.fillStyle = '#fff';
      this.ctx.beginPath();
      this.ctx.arc(cx, cy, 4, 0, Math.PI * 2);
      this.ctx.fill();
    }

    // Floating combat text
    this.ctx.font = 'bold 12px sans-serif';
    this.ctx.textAlign = 'center';
    for (const ft of this.floatingTexts) {
      this.ctx.globalAlpha = Math.max(0, ft.life / ft.maxLife);
      this.ctx.fillStyle = ft.color;
      this.ctx.fillText(ft.text, ft.x, ft.y);
    }
    this.ctx.globalAlpha = 1;

    if (this.overloadStage > 0) {
      this.ctx.fillStyle = 'rgba(239, 68, 68, 0.9)';
      this.ctx.font = 'bold 12px sans-serif';
      this.ctx.textAlign = 'center';
      this.ctx.fillText(`🔥 ПЕРЕГРУЗКА x${this.overloadStage}`, this.offsetX + (GRID_COLS * this.cellSize) / 2, this.offsetY - 6);
    }
  }

  private drawUnitTile(opts: {
    gx: number;
    gy: number;
    icon: string;
    color: string;
    star: StarLevel;
    side: TeamSide;
    hpRatio: number;
    energyRatio: number;
    shieldRatio: number;
    selected: boolean;
    modules: string[];
    stunned: boolean;
  }): void {
    const px = this.offsetX + opts.gx * this.cellSize;
    const py = this.offsetY + opts.gy * this.cellSize;
    const s = this.cellSize;

    // Tile glow
    this.ctx.fillStyle = opts.side === 'player' ? 'rgba(15, 23, 42, 0.92)' : 'rgba(40, 14, 28, 0.92)';
    this.ctx.strokeStyle = opts.selected ? '#facc15' : opts.side === 'player' ? opts.color : '#f43f5e';
    this.ctx.lineWidth = opts.selected ? 2.5 : 1.5;

    this.ctx.beginPath();
    this.ctx.roundRect(px + 5, py + 5, s - 10, s - 10, 10);
    this.ctx.fill();
    this.ctx.stroke();

    // Icon
    this.ctx.font = `${Math.floor(s * 0.42)}px sans-serif`;
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'middle';
    this.ctx.fillText(opts.icon, px + s / 2, py + s * 0.48);

    // Star badge
    if (opts.star > 1) {
      this.ctx.font = 'bold 10px sans-serif';
      this.ctx.fillStyle = '#facc15';
      this.ctx.fillText('★'.repeat(opts.star), px + s / 2, py + 12);
    }

    // Stun badge
    if (opts.stunned) {
      this.ctx.font = '12px sans-serif';
      this.ctx.fillText('💫', px + s - 12, py + 14);
    }

    // Module dots
    opts.modules.forEach((modId, idx) => {
      const m = MODULES[modId];
      if (!m) return;
      this.ctx.font = '10px sans-serif';
      this.ctx.fillText(m.icon, px + 12 + idx * 12, py + s - 16);
    });

    // HP bar
    const barW = s - 14;
    const barX = px + 7;
    const barY = py + s - 11;
    this.ctx.fillStyle = 'rgba(0,0,0,0.65)';
    this.ctx.fillRect(barX, barY, barW, 4);
    this.ctx.fillStyle = opts.side === 'player' ? '#22c55e' : '#ef4444';
    this.ctx.fillRect(barX, barY, barW * opts.hpRatio, 4);

    if (opts.shieldRatio > 0) {
      this.ctx.fillStyle = '#38bdf8';
      this.ctx.fillRect(barX, barY, barW * Math.min(1, opts.shieldRatio), 2);
    }

    // Energy bar
    if (opts.energyRatio > 0) {
      this.ctx.fillStyle = '#a855f7';
      this.ctx.fillRect(barX, barY + 5, barW * opts.energyRatio, 2);
    }
  }
}
