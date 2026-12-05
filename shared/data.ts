import type { ModuleDefinition, PlacedUnit, SynergyId, UnitDefinition } from './types.ts';

export const GRID_COLS = 4;
export const PLAYER_ROWS = 3;
export const TOTAL_ROWS = 6;
export const TICK_RATE = 20; // 50ms per tick
export const TICK_DT = 1 / TICK_RATE;
export const MAX_BATTLE_TICKS = 30 * TICK_RATE; // 30s
export const OVERLOAD_START_TICK = 20 * TICK_RATE; // 20s

export const MAX_ROUNDS = 10;
export const MAX_LIVES = 3;
export const REROLL_COST = 2;

export function getMaxTeamSize(round: number): number {
  if (round <= 2) return 3;
  if (round <= 4) return 4;
  if (round <= 6) return 5;
  return 6;
}

export function getRoundIncome(round: number, winStreak: number): number {
  const base = round === 1 ? 10 : 10 + Math.min(4, Math.floor((round - 1) / 2));
  const streakBonus = Math.min(3, winStreak);
  return base + streakBonus;
}

export const SYNERGIES: Record<
  SynergyId,
  {
    id: SynergyId;
    name: string;
    icon: string;
    color: string;
    thresholds: [number, number];
    desc: string;
  }
> = {
  aegis: {
    id: 'aegis',
    name: 'Aegis',
    icon: '🛡️',
    color: '#38bdf8',
    thresholds: [2, 4],
    desc: 'Щит всем союзникам в начале боя (+150 / +350)',
  },
  volt: {
    id: 'volt',
    name: 'Volt',
    icon: '⚡',
    color: '#facc15',
    thresholds: [2, 4],
    desc: 'Ускоряет атаку и набор энергии (+20% / +45%)',
  },
  virus: {
    id: 'virus',
    name: 'Virus',
    icon: '☣️',
    color: '#a855f7',
    thresholds: [2, 4],
    desc: 'Атаки делают врагов уязвимыми (+15% / +35% урона)',
  },
  mech: {
    id: 'mech',
    name: 'Mech',
    icon: '🤖',
    color: '#34d399',
    thresholds: [2, 4],
    desc: 'При гибели юнит призывает боевого мини-дрона',
  },
};

export const UNITS: Record<string, UnitDefinition> = {
  sentinel: {
    id: 'sentinel',
    name: 'Страж',
    tier: 1,
    cost: 3,
    synergy: 'aegis',
    role: 'melee',
    icon: '🛡️',
    color: '#38bdf8',
    maxHp: 560,
    atk: 42,
    atkSpeed: 0.9,
    range: 1,
    moveTime: 0.55,
    maxEnergy: 90,
    ultName: 'Эгида',
    ultDesc: 'Даёт 220 щита себе и ближайшим союзникам',
  },
  sniper: {
    id: 'sniper',
    name: 'Снайпер',
    tier: 1,
    cost: 3,
    synergy: 'volt',
    role: 'ranged',
    icon: '🎯',
    color: '#facc15',
    maxHp: 280,
    atk: 64,
    atkSpeed: 0.85,
    range: 6,
    moveTime: 0.7,
    maxEnergy: 100,
    ultName: 'Рельсотрон',
    ultDesc: 'Выстрел с ×2.5 урона по самому раненому врагу',
  },
  hacker: {
    id: 'hacker',
    name: 'Хакер',
    tier: 1,
    cost: 3,
    synergy: 'virus',
    role: 'ranged',
    icon: '💻',
    color: '#a855f7',
    maxHp: 340,
    atk: 45,
    atkSpeed: 1.0,
    range: 3,
    moveTime: 0.6,
    maxEnergy: 95,
    ultName: 'Перезагрузка',
    ultDesc: 'Оглушает самого сильного врага на 2 сек и наносит 120 урона',
  },
  phantom: {
    id: 'phantom',
    name: 'Фантом',
    tier: 2,
    cost: 4,
    synergy: 'virus',
    role: 'assassin',
    icon: '🗡️',
    color: '#ec4899',
    maxHp: 390,
    atk: 78,
    atkSpeed: 1.25,
    range: 1,
    moveTime: 0.4,
    maxEnergy: 80,
    ultName: 'Теневой удар',
    ultDesc: 'Двойной крит (×2.2) с вампиризмом 50%',
  },
  engineer: {
    id: 'engineer',
    name: 'Инженер',
    tier: 2,
    cost: 4,
    synergy: 'mech',
    role: 'ranged',
    icon: '🔧',
    color: '#34d399',
    maxHp: 380,
    atk: 44,
    atkSpeed: 0.95,
    range: 4,
    moveTime: 0.6,
    maxEnergy: 100,
    ultName: 'Турель Mk-II',
    ultDesc: 'Ставит боевую турель на свободную клетку',
  },
  pyro: {
    id: 'pyro',
    name: 'Пиро',
    tier: 2,
    cost: 4,
    synergy: 'volt',
    role: 'ranged',
    icon: '🔥',
    color: '#fb923c',
    maxHp: 420,
    atk: 54,
    atkSpeed: 0.9,
    range: 2,
    moveTime: 0.55,
    maxEnergy: 95,
    ultName: 'Плазма-волна',
    ultDesc: 'Наносит 140 урона цели и всем врагам вокруг неё',
  },
  medic_drone: {
    id: 'medic_drone',
    name: 'Дрон-медик',
    tier: 1,
    cost: 3,
    synergy: 'mech',
    role: 'support',
    icon: '🛸',
    color: '#2dd4bf',
    maxHp: 350,
    atk: 35,
    atkSpeed: 1.0,
    range: 4,
    moveTime: 0.5,
    maxEnergy: 80,
    ultName: 'Нано-ремонт',
    ultDesc: 'Восстанавливает 220 HP самому раненому союзнику',
  },
  juggernaut: {
    id: 'juggernaut',
    name: 'Джаггернаут',
    tier: 3,
    cost: 5,
    synergy: 'aegis',
    role: 'melee',
    icon: '🦾',
    color: '#60a5fa',
    maxHp: 820,
    atk: 72,
    atkSpeed: 0.85,
    range: 1,
    moveTime: 0.6,
    maxEnergy: 100,
    ultName: 'Сейсмик',
    ultDesc: 'Бьёт вокруг себя (150 урона) и оглушает врагов на 1.2 сек',
  },
  mini_drone: {
    id: 'mini_drone',
    name: 'Мини-дрон',
    tier: 1,
    cost: 0,
    synergy: 'mech',
    role: 'ranged',
    icon: '👾',
    color: '#6ee7b7',
    maxHp: 180,
    atk: 32,
    atkSpeed: 1.2,
    range: 3,
    moveTime: 0.45,
    maxEnergy: 999,
    ultName: '—',
    ultDesc: 'Призванный боевой дрон',
  },
  turret: {
    id: 'turret',
    name: 'Турель',
    tier: 1,
    cost: 0,
    synergy: 'mech',
    role: 'ranged',
    icon: '🗼',
    color: '#10b981',
    maxHp: 240,
    atk: 46,
    atkSpeed: 1.35,
    range: 5,
    moveTime: 99,
    maxEnergy: 999,
    ultName: '—',
    ultDesc: 'Стационарная турель',
  },
};

export const SHOP_UNIT_IDS = [
  'sentinel',
  'sniper',
  'hacker',
  'medic_drone',
  'phantom',
  'engineer',
  'pyro',
  'juggernaut',
];

export const MODULES: Record<string, ModuleDefinition> = {
  energy_core: {
    id: 'energy_core',
    name: 'Энергоядро',
    cost: 3,
    icon: '🔋',
    desc: '+35% скорости набора энергии для ульты',
    bonusEnergyGainPct: 35,
  },
  nano_armor: {
    id: 'nano_armor',
    name: 'Наноброня',
    cost: 3,
    icon: '💠',
    desc: '+180 HP и +15 возврат урона атакующим',
    bonusHp: 180,
    thornsDmg: 15,
  },
  overclock: {
    id: 'overclock',
    name: 'Оверклок',
    cost: 4,
    icon: '⚙️',
    desc: '+22 ATK и +20% скорости атаки',
    bonusAtk: 22,
    bonusAtkSpeedPct: 20,
  },
  vamp_chip: {
    id: 'vamp_chip',
    name: 'Вампир-чип',
    cost: 4,
    icon: '🩸',
    desc: '+25% вампиризм от атак и +10 ATK',
    bonusAtk: 10,
    lifestealPct: 25,
  },
  cryo_shield: {
    id: 'cryo_shield',
    name: 'Крио-щит',
    cost: 3,
    icon: '❄️',
    desc: '+160 стартового щита в начале каждого боя',
    startShield: 160,
  },
};

export const MODULE_IDS = Object.keys(MODULES);

/**
 * Fallback bot squads per round so the game works even when the DB has no snapshots yet
 * or when playing offline without a Worker URL.
 */
export function getBotSquadForRound(round: number): PlacedUnit[] {
  const starForRound = round >= 8 ? 2 : 1;
  const presets: PlacedUnit[][] = [
    [
      { uid: 'b1', defId: 'sentinel', star: 1, x: 1, y: 0, modules: [] },
      { uid: 'b2', defId: 'sniper', star: 1, x: 0, y: 2, modules: [] },
      { uid: 'b3', defId: 'hacker', star: 1, x: 3, y: 2, modules: [] },
    ],
    [
      { uid: 'b1', defId: 'sentinel', star: 1, x: 1, y: 0, modules: ['nano_armor'] },
      { uid: 'b2', defId: 'sentinel', star: 1, x: 2, y: 0, modules: [] },
      { uid: 'b3', defId: 'pyro', star: 1, x: 1, y: 1, modules: [] },
      { uid: 'b4', defId: 'sniper', star: 1, x: 3, y: 2, modules: [] },
    ],
    [
      { uid: 'b1', defId: 'sentinel', star: 2, x: 1, y: 0, modules: ['nano_armor'] },
      { uid: 'b2', defId: 'phantom', star: 1, x: 3, y: 1, modules: ['overclock'] },
      { uid: 'b3', defId: 'engineer', star: 1, x: 0, y: 2, modules: [] },
      { uid: 'b4', defId: 'medic_drone', star: 1, x: 2, y: 2, modules: [] },
      { uid: 'b5', defId: 'sniper', star: 1, x: 3, y: 2, modules: [] },
    ],
  ];

  const base = round <= 3 ? presets[0] : round <= 6 ? presets[1] : presets[2];
  return base.map((u, idx) => ({
    ...u,
    uid: `bot_${round}_${idx}`,
    star: Math.min(3, Math.max(u.star, starForRound)) as 1 | 2 | 3,
  }));
}
