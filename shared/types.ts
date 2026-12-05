export type SynergyId = 'aegis' | 'volt' | 'virus' | 'mech';

export type UnitRole = 'melee' | 'ranged' | 'assassin' | 'support';

export type StarLevel = 1 | 2 | 3;

export type TeamSide = 'player' | 'enemy';

export interface UnitDefinition {
  id: string;
  name: string;
  tier: 1 | 2 | 3;
  cost: number;
  synergy: SynergyId;
  role: UnitRole;
  icon: string;
  color: string;
  maxHp: number;
  atk: number;
  atkSpeed: number; // attacks per second
  range: number; // Chebyshev distance on 4x6 grid
  moveTime: number; // seconds per step
  maxEnergy: number;
  ultName: string;
  ultDesc: string;
}

export interface ModuleDefinition {
  id: string;
  name: string;
  cost: number;
  icon: string;
  desc: string;
  bonusHp?: number;
  bonusAtk?: number;
  bonusAtkSpeedPct?: number;
  bonusEnergyGainPct?: number;
  lifestealPct?: number;
  thornsDmg?: number;
  startShield?: number;
}

export interface PlacedUnit {
  uid: string;
  defId: string;
  star: StarLevel;
  x: number; // 0..3
  y: number; // 0..2 on player's own 4x3 board (engine maps player to y+3, enemy mirrored)
  modules: string[]; // up to 2 module IDs
}

export interface BattleUnitState {
  uid: string;
  defId: string;
  side: TeamSide;
  star: StarLevel;
  x: number; // 0..3
  y: number; // 0..5 (0..2 enemy, 3..5 player)
  hp: number;
  maxHp: number;
  shield: number;
  atk: number;
  atkSpeed: number;
  range: number;
  moveTime: number;
  energy: number;
  maxEnergy: number;
  atkCooldown: number;
  moveCooldown: number;
  stunTimer: number;
  vulnMult: number; // > 1.0 when hacked by Virus
  slowMult: number; // < 1.0 when slowed
  lifestealPct: number;
  thornsDmg: number;
  energyGainMult: number;
  isSummon?: boolean;
  alive: boolean;
}

export type BattleEventType =
  | 'start'
  | 'move'
  | 'attack'
  | 'projectile'
  | 'damage'
  | 'heal'
  | 'shield'
  | 'ult'
  | 'stun'
  | 'spawn'
  | 'death'
  | 'overload'
  | 'end';

export interface BattleEvent {
  tick: number;
  type: BattleEventType;
  actorUid?: string;
  targetUid?: string;
  x?: number;
  y?: number;
  toX?: number;
  toY?: number;
  value?: number;
  isCrit?: boolean;
  label?: string;
  side?: TeamSide;
  defId?: string;
  winner?: TeamSide | 'draw';
}

export interface BattleResult {
  seed: number;
  winner: TeamSide | 'draw';
  durationTicks: number;
  events: BattleEvent[];
  playerAliveCount: number;
  enemyAliveCount: number;
}

export interface ShopOffer {
  slot: number;
  kind: 'unit' | 'module';
  id: string;
  cost: number;
  bought: boolean;
}

export interface RunState {
  runId: string;
  round: number;
  maxRounds: number;
  lives: number;
  maxLives: number;
  credits: number;
  winStreak: number;
  wins: number;
  status: 'active' | 'won' | 'lost';
  board: PlacedUnit[];
  benchModules: string[];
  shop: ShopOffer[];
}

export interface LeaderboardEntry {
  userId: string;
  username: string;
  firstName: string;
  mmr: number;
  bestWins: number;
  totalWins: number;
}
