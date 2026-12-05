import {
  GRID_COLS,
  MAX_BATTLE_TICKS,
  MODULES,
  OVERLOAD_START_TICK,
  TICK_DT,
  TICK_RATE,
  TOTAL_ROWS,
  UNITS,
} from './data.ts';
import { SeededRNG } from './prng.ts';
import { computeSynergies } from './shop.ts';
import type {
  BattleEvent,
  BattleResult,
  BattleUnitState,
  PlacedUnit,
  StarLevel,
  SynergyId,
  TeamSide,
} from './types.ts';

function starMultiplier(star: StarLevel): number {
  if (star === 2) return 1.8;
  if (star === 3) return 2.8;
  return 1.0;
}

function chebyshevDist(ax: number, ay: number, bx: number, by: number): number {
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by));
}

function buildBattleUnits(
  squad: PlacedUnit[],
  side: TeamSide,
  synergies: Record<SynergyId, { tier: 0 | 1 | 2 }>
): BattleUnitState[] {
  const aegisShield = synergies.aegis.tier === 2 ? 350 : synergies.aegis.tier === 1 ? 150 : 0;
  const voltMult = synergies.volt.tier === 2 ? 1.45 : synergies.volt.tier === 1 ? 1.2 : 1.0;

  return squad.map((u) => {
    const def = UNITS[u.defId];
    const mult = starMultiplier(u.star);

    let maxHp = Math.round(def.maxHp * mult);
    let atk = Math.round(def.atk * mult);
    let atkSpeed = def.atkSpeed * voltMult;
    let energyGainMult = voltMult;
    let lifestealPct = 0;
    let thornsDmg = 0;
    let shield = aegisShield;

    for (const modId of u.modules) {
      const mod = MODULES[modId];
      if (!mod) continue;
      if (mod.bonusHp) maxHp += mod.bonusHp;
      if (mod.bonusAtk) atk += mod.bonusAtk;
      if (mod.bonusAtkSpeedPct) atkSpeed *= 1 + mod.bonusAtkSpeedPct / 100;
      if (mod.bonusEnergyGainPct) energyGainMult *= 1 + mod.bonusEnergyGainPct / 100;
      if (mod.lifestealPct) lifestealPct += mod.lifestealPct;
      if (mod.thornsDmg) thornsDmg += mod.thornsDmg;
      if (mod.startShield) shield += mod.startShield;
    }

    // Player occupies y = 3..5 (front is y=3), enemy occupies y = 0..2 (mirrored: y_board -> 2 - y_board)
    const mappedX = side === 'player' ? u.x : GRID_COLS - 1 - u.x;
    const mappedY = side === 'player' ? u.y + 3 : 2 - u.y;

    return {
      uid: `${side}_${u.uid}`,
      defId: u.defId,
      side,
      star: u.star,
      x: mappedX,
      y: mappedY,
      hp: maxHp,
      maxHp,
      shield,
      atk,
      atkSpeed,
      range: def.range,
      moveTime: def.moveTime,
      energy: 0,
      maxEnergy: def.maxEnergy,
      atkCooldown: 0.25,
      moveCooldown: 0.15,
      stunTimer: 0,
      vulnMult: 1.0,
      slowMult: 1.0,
      lifestealPct,
      thornsDmg,
      energyGainMult,
      alive: true,
    };
  });
}

function findFreeAdjacent(units: BattleUnitState[], cx: number, cy: number): { x: number; y: number } | null {
  const dirs = [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
  ];
  for (const [dx, dy] of dirs) {
    const nx = cx + dx;
    const ny = cy + dy;
    if (nx < 0 || nx >= GRID_COLS || ny < 0 || ny >= TOTAL_ROWS) continue;
    if (!units.some((u) => u.alive && u.x === nx && u.y === ny)) {
      return { x: nx, y: ny };
    }
  }
  return null;
}

function findFreeBacklineCell(units: BattleUnitState[], targetSide: TeamSide): { x: number; y: number } | null {
  const rows = targetSide === 'enemy' ? [0, 1, 2] : [5, 4, 3];
  for (const y of rows) {
    for (let x = 0; x < GRID_COLS; x++) {
      if (!units.some((u) => u.alive && u.x === x && u.y === y)) {
        return { x, y };
      }
    }
  }
  return null;
}

export function simulateBattle(
  playerSquad: PlacedUnit[],
  enemySquad: PlacedUnit[],
  seed: number
): BattleResult {
  const rng = new SeededRNG(seed);
  const playerSyn = computeSynergies(playerSquad);
  const enemySyn = computeSynergies(enemySquad);

  const units: BattleUnitState[] = [
    ...buildBattleUnits(playerSquad, 'player', playerSyn),
    ...buildBattleUnits(enemySquad, 'enemy', enemySyn),
  ];

  const events: BattleEvent[] = [{ tick: 0, type: 'start' }];
  let summonCounter = 0;

  // Assassin jump at tick 0
  for (const u of units) {
    const def = UNITS[u.defId];
    if (def.role === 'assassin') {
      const targetSide: TeamSide = u.side === 'player' ? 'enemy' : 'player';
      const cell = findFreeBacklineCell(units, targetSide);
      if (cell) {
        const fromX = u.x;
        const fromY = u.y;
        u.x = cell.x;
        u.y = cell.y;
        events.push({
          tick: 0,
          type: 'move',
          actorUid: u.uid,
          x: fromX,
          y: fromY,
          toX: u.x,
          toY: u.y,
          label: 'Прыжок',
        });
      }
    }
  }

  const applyDamage = (
    tick: number,
    attacker: BattleUnitState | null,
    target: BattleUnitState,
    rawDmg: number,
    isCrit = false
  ) => {
    if (!target.alive) return;
    let dmg = Math.round(rawDmg * target.vulnMult);
    if (dmg < 1) dmg = 1;

    let remaining = dmg;
    if (target.shield > 0) {
      const absorbed = Math.min(target.shield, remaining);
      target.shield -= absorbed;
      remaining -= absorbed;
    }

    target.hp = Math.max(0, target.hp - remaining);
    target.energy = Math.min(target.maxEnergy, target.energy + Math.round(10 * target.energyGainMult));

    events.push({
      tick,
      type: 'damage',
      actorUid: attacker?.uid,
      targetUid: target.uid,
      x: target.x,
      y: target.y,
      value: dmg,
      isCrit,
    });

    if (attacker && attacker.alive && attacker.lifestealPct > 0 && remaining > 0) {
      const healAmt = Math.max(1, Math.round((remaining * attacker.lifestealPct) / 100));
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + healAmt);
      events.push({
        tick,
        type: 'heal',
        actorUid: attacker.uid,
        targetUid: attacker.uid,
        x: attacker.x,
        y: attacker.y,
        value: healAmt,
      });
    }

    if (attacker && attacker.alive && target.thornsDmg > 0 && chebyshevDist(attacker.x, attacker.y, target.x, target.y) <= 1) {
      attacker.hp = Math.max(0, attacker.hp - target.thornsDmg);
      events.push({
        tick,
        type: 'damage',
        actorUid: target.uid,
        targetUid: attacker.uid,
        x: attacker.x,
        y: attacker.y,
        value: target.thornsDmg,
      });
      if (attacker.hp <= 0) {
        handleDeath(tick, attacker);
      }
    }

    if (target.hp <= 0) {
      handleDeath(tick, target);
    }
  };

  const handleDeath = (tick: number, dead: BattleUnitState) => {
    if (!dead.alive) return;
    dead.alive = false;
    events.push({
      tick,
      type: 'death',
      targetUid: dead.uid,
      x: dead.x,
      y: dead.y,
      side: dead.side,
    });

    // Mech synergy: spawn mini-drone on death (only for non-summons)
    const syn = dead.side === 'player' ? playerSyn : enemySyn;
    if (!dead.isSummon && syn.mech.tier >= 1) {
      const droneDef = UNITS.mini_drone;
      const mult = syn.mech.tier === 2 ? 1.5 : 1.0;
      const uid = `${dead.side}_drone_${++summonCounter}`;
      const drone: BattleUnitState = {
        uid,
        defId: 'mini_drone',
        side: dead.side,
        star: 1,
        x: dead.x,
        y: dead.y,
        hp: Math.round(droneDef.maxHp * mult),
        maxHp: Math.round(droneDef.maxHp * mult),
        shield: 0,
        atk: Math.round(droneDef.atk * mult),
        atkSpeed: droneDef.atkSpeed,
        range: droneDef.range,
        moveTime: droneDef.moveTime,
        energy: 0,
        maxEnergy: droneDef.maxEnergy,
        atkCooldown: 0.3,
        moveCooldown: 0.2,
        stunTimer: 0,
        vulnMult: 1,
        slowMult: 1,
        lifestealPct: 0,
        thornsDmg: 0,
        energyGainMult: 1,
        isSummon: true,
        alive: true,
      };
      units.push(drone);
      events.push({
        tick,
        type: 'spawn',
        actorUid: uid,
        defId: 'mini_drone',
        side: dead.side,
        x: drone.x,
        y: drone.y,
      });
    }
  };

  const triggerUlt = (tick: number, u: BattleUnitState, target: BattleUnitState, overloadMult: number) => {
    const def = UNITS[u.defId];
    u.energy = 0;
    events.push({
      tick,
      type: 'ult',
      actorUid: u.uid,
      targetUid: target.uid,
      x: u.x,
      y: u.y,
      label: def.ultName,
    });

    const allies = units.filter((a) => a.alive && a.side === u.side);
    const enemies = units.filter((e) => e.alive && e.side !== u.side);
    const scale = starMultiplier(u.star) * overloadMult;

    switch (u.defId) {
      case 'sentinel': {
        const shieldAmt = Math.round(220 * scale);
        for (const a of allies) {
          if (chebyshevDist(u.x, u.y, a.x, a.y) <= 1) {
            a.shield += shieldAmt;
            events.push({ tick, type: 'shield', actorUid: u.uid, targetUid: a.uid, x: a.x, y: a.y, value: shieldAmt });
          }
        }
        break;
      }
      case 'sniper': {
        const lowest = [...enemies].sort((a, b) => a.hp - b.hp)[0] ?? target;
        events.push({
          tick,
          type: 'projectile',
          actorUid: u.uid,
          targetUid: lowest.uid,
          x: u.x,
          y: u.y,
          toX: lowest.x,
          toY: lowest.y,
          isCrit: true,
        });
        applyDamage(tick, u, lowest, Math.round(u.atk * 2.5 * overloadMult), true);
        break;
      }
      case 'hacker': {
        const strongest = [...enemies].sort((a, b) => b.atk - a.atk)[0] ?? target;
        strongest.stunTimer = Math.max(strongest.stunTimer, 2.0);
        events.push({ tick, type: 'stun', actorUid: u.uid, targetUid: strongest.uid, x: strongest.x, y: strongest.y });
        applyDamage(tick, u, strongest, Math.round(120 * scale), false);
        break;
      }
      case 'phantom': {
        const dmg = Math.round(u.atk * 2.2 * overloadMult);
        applyDamage(tick, u, target, dmg, true);
        const heal = Math.round(dmg * 0.5);
        u.hp = Math.min(u.maxHp, u.hp + heal);
        events.push({ tick, type: 'heal', actorUid: u.uid, targetUid: u.uid, x: u.x, y: u.y, value: heal });
        break;
      }
      case 'engineer': {
        const cell = findFreeAdjacent(units, u.x, u.y);
        if (cell) {
          const tDef = UNITS.turret;
          const uid = `${u.side}_turret_${++summonCounter}`;
          const turret: BattleUnitState = {
            uid,
            defId: 'turret',
            side: u.side,
            star: u.star,
            x: cell.x,
            y: cell.y,
            hp: Math.round(tDef.maxHp * starMultiplier(u.star)),
            maxHp: Math.round(tDef.maxHp * starMultiplier(u.star)),
            shield: 0,
            atk: Math.round(tDef.atk * starMultiplier(u.star)),
            atkSpeed: tDef.atkSpeed,
            range: tDef.range,
            moveTime: 99,
            energy: 0,
            maxEnergy: 999,
            atkCooldown: 0.2,
            moveCooldown: 99,
            stunTimer: 0,
            vulnMult: 1,
            slowMult: 1,
            lifestealPct: 0,
            thornsDmg: 0,
            energyGainMult: 1,
            isSummon: true,
            alive: true,
          };
          units.push(turret);
          events.push({ tick, type: 'spawn', actorUid: uid, defId: 'turret', side: u.side, x: cell.x, y: cell.y });
        }
        break;
      }
      case 'pyro': {
        for (const e of enemies) {
          if (chebyshevDist(target.x, target.y, e.x, e.y) <= 1) {
            applyDamage(tick, u, e, Math.round(140 * scale), e.uid === target.uid);
          }
        }
        break;
      }
      case 'medic_drone': {
        const wounded = [...allies].sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0] ?? u;
        const healAmt = Math.round(220 * scale);
        wounded.hp = Math.min(wounded.maxHp, wounded.hp + healAmt);
        events.push({ tick, type: 'heal', actorUid: u.uid, targetUid: wounded.uid, x: wounded.x, y: wounded.y, value: healAmt });
        break;
      }
      case 'juggernaut': {
        for (const e of enemies) {
          if (chebyshevDist(u.x, u.y, e.x, e.y) <= 1) {
            e.stunTimer = Math.max(e.stunTimer, 1.2);
            events.push({ tick, type: 'stun', actorUid: u.uid, targetUid: e.uid, x: e.x, y: e.y });
            applyDamage(tick, u, e, Math.round(150 * scale), true);
          }
        }
        break;
      }
    }
  };

  let finalTick = 0;
  let overloadStage = 0;

  for (let tick = 1; tick <= MAX_BATTLE_TICKS; tick++) {
    finalTick = tick;

    const playerAlive = units.filter((u) => u.alive && u.side === 'player');
    const enemyAlive = units.filter((u) => u.alive && u.side === 'enemy');
    if (playerAlive.length === 0 || enemyAlive.length === 0) {
      break;
    }

    if (tick >= OVERLOAD_START_TICK && (tick - OVERLOAD_START_TICK) % (5 * TICK_RATE) === 0) {
      overloadStage++;
      events.push({ tick, type: 'overload', value: overloadStage });
    }
    const overloadMult = 1 + overloadStage * 0.5;

    // Shuffle unit order slightly per tick using seeded RNG to avoid bias
    const activeUnits = units.filter((u) => u.alive);

    for (const u of activeUnits) {
      if (!u.alive) continue;

      if (u.stunTimer > 0) {
        u.stunTimer = Math.max(0, u.stunTimer - TICK_DT);
        continue;
      }

      u.atkCooldown = Math.max(0, u.atkCooldown - TICK_DT);
      u.moveCooldown = Math.max(0, u.moveCooldown - TICK_DT);

      const enemies = units.filter((e) => e.alive && e.side !== u.side);
      if (enemies.length === 0) break;

      // Support unit heals lowest HP ally if someone is hurt, otherwise attacks
      const def = UNITS[u.defId];
      if (def.role === 'support' && u.atkCooldown <= 0) {
        const allies = units.filter((a) => a.alive && a.side === u.side && a.hp < a.maxHp);
        if (allies.length > 0) {
          const lowestAlly = allies.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
          const healAmt = Math.round(u.atk * 1.15 * overloadMult);
          lowestAlly.hp = Math.min(lowestAlly.maxHp, lowestAlly.hp + healAmt);
          u.atkCooldown = 1 / (u.atkSpeed * overloadMult);
          u.energy = Math.min(u.maxEnergy, u.energy + Math.round(16 * u.energyGainMult));
          events.push({
            tick,
            type: 'heal',
            actorUid: u.uid,
            targetUid: lowestAlly.uid,
            x: lowestAlly.x,
            y: lowestAlly.y,
            value: healAmt,
          });
          if (u.energy >= u.maxEnergy) {
            triggerUlt(tick, u, enemies[0], overloadMult);
          }
          continue;
        }
      }

      // Target nearest enemy (tie-break deterministically with small RNG)
      enemies.sort((a, b) => {
        const da = chebyshevDist(u.x, u.y, a.x, a.y);
        const db = chebyshevDist(u.x, u.y, b.x, b.y);
        if (da !== db) return da - db;
        return a.hp - b.hp;
      });
      const target = enemies[0];
      const dist = chebyshevDist(u.x, u.y, target.x, target.y);

      if (dist <= u.range) {
        if (u.atkCooldown <= 0) {
          u.atkCooldown = 1 / (u.atkSpeed * u.slowMult * overloadMult);
          u.energy = Math.min(u.maxEnergy, u.energy + Math.round(15 * u.energyGainMult));

          if (u.range > 1) {
            events.push({
              tick,
              type: 'projectile',
              actorUid: u.uid,
              targetUid: target.uid,
              x: u.x,
              y: u.y,
              toX: target.x,
              toY: target.y,
            });
          } else {
            events.push({
              tick,
              type: 'attack',
              actorUid: u.uid,
              targetUid: target.uid,
              x: u.x,
              y: u.y,
              toX: target.x,
              toY: target.y,
            });
          }

          // Virus synergy: apply vulnerability on hit
          const syn = u.side === 'player' ? playerSyn : enemySyn;
          if (syn.virus.tier >= 1) {
            const vuln = syn.virus.tier === 2 ? 1.35 : 1.15;
            target.vulnMult = Math.max(target.vulnMult, vuln);
          }

          const isCrit = def.role === 'assassin' && rng.next() < 0.28;
          const dmg = Math.round(u.atk * (isCrit ? 1.75 : 1.0) * overloadMult);
          applyDamage(tick, u, target, dmg, isCrit);

          if (u.alive && u.energy >= u.maxEnergy && target.alive) {
            triggerUlt(tick, u, target, overloadMult);
          }
        }
      } else if (u.moveCooldown <= 0 && u.moveTime < 10) {
        // Move 1 step toward target
        const candidates: { x: number; y: number; dist: number }[] = [];
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            if (dx === 0 && dy === 0) continue;
            const nx = u.x + dx;
            const ny = u.y + dy;
            if (nx < 0 || nx >= GRID_COLS || ny < 0 || ny >= TOTAL_ROWS) continue;
            if (units.some((other) => other.alive && other.x === nx && other.y === ny)) continue;
            candidates.push({ x: nx, y: ny, dist: chebyshevDist(nx, ny, target.x, target.y) });
          }
        }
        if (candidates.length > 0) {
          candidates.sort((a, b) => a.dist - b.dist);
          const best = candidates[0];
          if (best.dist <= dist) {
            const fromX = u.x;
            const fromY = u.y;
            u.x = best.x;
            u.y = best.y;
            u.moveCooldown = u.moveTime / overloadMult;
            events.push({
              tick,
              type: 'move',
              actorUid: u.uid,
              x: fromX,
              y: fromY,
              toX: u.x,
              toY: u.y,
            });
          }
        }
      }
    }
  }

  const pAlive = units.filter((u) => u.alive && u.side === 'player').length;
  const eAlive = units.filter((u) => u.alive && u.side === 'enemy').length;
  const winner: TeamSide | 'draw' =
    pAlive > 0 && eAlive === 0 ? 'player' : eAlive > 0 && pAlive === 0 ? 'enemy' : pAlive >= eAlive ? 'player' : 'enemy';

  events.push({ tick: finalTick, type: 'end', winner });

  return {
    seed,
    winner,
    durationTicks: finalTick,
    events,
    playerAliveCount: pAlive,
    enemyAliveCount: eAlive,
  };
}
