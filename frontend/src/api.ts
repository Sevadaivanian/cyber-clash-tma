import { MAX_LIVES, MAX_ROUNDS, getBotSquadForRound } from '../../shared/data.ts';
import { simulateBattle } from '../../shared/engine.ts';
import type { BattleResult, LeaderboardEntry, PlacedUnit } from '../../shared/types.ts';
import { getInitData } from './telegram.ts';

const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export const isBackendConfigured = Boolean(API_URL);

export interface StartRunResponse {
  runId: string;
  round: number;
  lives: number;
  wins: number;
  winStreak: number;
  status: 'active' | 'won' | 'lost';
}

export interface FightResponse {
  seed: number;
  opponentName: string;
  opponentMmr: number;
  enemySquad: PlacedUnit[];
  battle: BattleResult;
  run: StartRunResponse;
  mmrDelta: number;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Telegram-Init-Data': getInitData(),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(err || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export async function startRunApi(): Promise<StartRunResponse> {
  if (!API_URL) {
    return {
      runId: `local_${Date.now()}`,
      round: 1,
      lives: MAX_LIVES,
      wins: 0,
      winStreak: 0,
      status: 'active',
    };
  }
  return request<StartRunResponse>('/api/run/start', { method: 'POST' });
}

export async function fightRoundApi(params: {
  run: StartRunResponse;
  squad: PlacedUnit[];
  challengeRunId?: string | null;
}): Promise<FightResponse> {
  if (API_URL) {
    return request<FightResponse>('/api/run/fight', {
      method: 'POST',
      body: JSON.stringify({
        runId: params.run.runId,
        squad: params.squad,
        challengeRunId: params.challengeRunId || undefined,
      }),
    });
  }

  // Local deterministic fallback when VITE_API_URL is not set
  const enemySquad = getBotSquadForRound(params.run.round);
  const seed = Math.floor(Math.random() * 2_000_000_000);
  const battle = simulateBattle(params.squad, enemySquad, seed);
  const won = battle.winner === 'player';
  const newLives = won ? params.run.lives : params.run.lives - 1;
  const newWins = won ? params.run.wins + 1 : params.run.wins;
  const newStreak = won ? params.run.winStreak + 1 : 0;

  let status: 'active' | 'won' | 'lost' = 'active';
  if (newLives <= 0) status = 'lost';
  else if (params.run.round >= MAX_ROUNDS) status = 'won';

  const nextRound = status === 'active' ? params.run.round + 1 : params.run.round;

  return {
    seed,
    opponentName: `CyberBot R${params.run.round} (Offline)`,
    opponentMmr: 1000,
    enemySquad,
    battle,
    run: {
      runId: params.run.runId,
      round: nextRound,
      lives: newLives,
      wins: newWins,
      winStreak: newStreak,
      status,
    },
    mmrDelta: won ? 18 : -12,
  };
}

export async function fetchLeaderboardApi(): Promise<LeaderboardEntry[]> {
  if (!API_URL) {
    return [
      { userId: '1', username: 'neo_pilot', firstName: 'Neo', mmr: 1340, bestWins: 10, totalWins: 28 },
      { userId: '2', username: 'cyber_fox', firstName: 'CyberFox', mmr: 1210, bestWins: 9, totalWins: 19 },
      { userId: '3', username: 'local_you', firstName: 'Вы (Локально)', mmr: 1000, bestWins: 0, totalWins: 0 },
    ];
  }
  const data = await request<{ leaderboard: LeaderboardEntry[] }>('/api/leaderboard');
  return data.leaderboard;
}
