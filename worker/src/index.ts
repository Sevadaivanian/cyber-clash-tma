import {
  GRID_COLS,
  MAX_LIVES,
  MAX_ROUNDS,
  MODULES,
  PLAYER_ROWS,
  UNITS,
  getBotSquadForRound,
  getMaxTeamSize,
} from '../../shared/data.ts';
import { simulateBattle } from '../../shared/engine.ts';
import type { LeaderboardEntry, PlacedUnit } from '../../shared/types.ts';
import { verifyTelegramInitData } from './auth.ts';

export interface Env {
  DB: D1Database;
  BOT_TOKEN?: string;
  DEV_MODE?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Telegram-Init-Data',
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
    },
  });
}

function validateSquad(squad: unknown, round: number): PlacedUnit[] | null {
  if (!Array.isArray(squad) || squad.length === 0) return null;
  if (squad.length > getMaxTeamSize(round)) return null;

  const occupied = new Set<string>();
  const clean: PlacedUnit[] = [];

  for (const item of squad) {
    if (!item || typeof item !== 'object') return null;
    const u = item as PlacedUnit;
    if (!UNITS[u.defId] || UNITS[u.defId].cost === 0) return null;
    if (![1, 2, 3].includes(u.star)) return null;
    if (!Number.isInteger(u.x) || u.x < 0 || u.x >= GRID_COLS) return null;
    if (!Number.isInteger(u.y) || u.y < 0 || u.y >= PLAYER_ROWS) return null;

    const key = `${u.x},${u.y}`;
    if (occupied.has(key)) return null;
    occupied.add(key);

    const mods = Array.isArray(u.modules)
      ? u.modules.filter((m) => typeof m === 'string' && Boolean(MODULES[m])).slice(0, 2)
      : [];

    clean.push({
      uid: String(u.uid || `${u.defId}_${u.x}_${u.y}`),
      defId: u.defId,
      star: u.star,
      x: u.x,
      y: u.y,
      modules: mods,
    });
  }

  return clean;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname;
    const devMode = env.DEV_MODE === 'true';

    if (path === '/api/health') {
      return json({ ok: true, service: 'cyber-clash-worker' });
    }

    if (path === '/api/leaderboard' && request.method === 'GET') {
      const rows = await env.DB.prepare(
        'SELECT id as userId, username, first_name as firstName, mmr, best_wins as bestWins, total_wins as totalWins FROM users ORDER BY mmr DESC LIMIT 25'
      ).all<LeaderboardEntry>();
      return json({ leaderboard: rows.results ?? [] });
    }

    if (path.startsWith('/api/challenge/') && request.method === 'GET') {
      const runId = path.replace('/api/challenge/', '').trim();
      const snap = await env.DB.prepare(
        'SELECT run_id as runId, first_name as firstName, username, round, mmr, squad_json as squadJson FROM snapshots WHERE run_id = ? ORDER BY round DESC LIMIT 1'
      )
        .bind(runId)
        .first<{
          runId: string;
          firstName: string;
          username: string;
          round: number;
          mmr: number;
          squadJson: string;
        }>();

      if (!snap) {
        return json({ error: 'Challenge snapshot not found' }, 404);
      }

      return json({
        runId: snap.runId,
        opponentName: snap.firstName || snap.username || 'Rival',
        round: snap.round,
        mmr: snap.mmr,
        squad: JSON.parse(snap.squadJson) as PlacedUnit[],
      });
    }

    // All endpoints below require Telegram user auth
    const initData = request.headers.get('X-Telegram-Init-Data') ?? '';
    const user = await verifyTelegramInitData(initData, env.BOT_TOKEN, devMode);
    if (!user) {
      return json({ error: 'Unauthorized: invalid Telegram initData' }, 401);
    }

    const now = Date.now();

    // Upsert user profile
    await env.DB.prepare(
      `INSERT INTO users (id, username, first_name, mmr, best_wins, total_wins, updated_at)
       VALUES (?, ?, ?, 1000, 0, 0, ?)
       ON CONFLICT(id) DO UPDATE SET username = excluded.username, first_name = excluded.first_name, updated_at = excluded.updated_at`
    )
      .bind(user.id, user.username, user.firstName, now)
      .run();

    if (path === '/api/auth' && request.method === 'POST') {
      const profile = await env.DB.prepare(
        'SELECT id, username, first_name as firstName, mmr, best_wins as bestWins, total_wins as totalWins FROM users WHERE id = ?'
      )
        .bind(user.id)
        .first();
      return json({ user: profile });
    }

    if (path === '/api/run/start' && request.method === 'POST') {
      const runId = crypto.randomUUID();
      await env.DB.prepare(
        'INSERT INTO runs (id, user_id, round, lives, wins, win_streak, status, created_at, updated_at) VALUES (?, ?, 1, ?, 0, 0, ?, ?, ?)'
      )
        .bind(runId, user.id, MAX_LIVES, 'active', now, now)
        .run();

      return json({
        runId,
        round: 1,
        lives: MAX_LIVES,
        wins: 0,
        winStreak: 0,
        status: 'active',
      });
    }

    if (path === '/api/run/fight' && request.method === 'POST') {
      const body = (await request.json().catch(() => null)) as {
        runId?: string;
        squad?: unknown;
        challengeRunId?: string;
      } | null;

      if (!body?.runId) {
        return json({ error: 'Missing runId' }, 400);
      }

      const run = await env.DB.prepare(
        'SELECT id, user_id, round, lives, wins, win_streak, status FROM runs WHERE id = ? AND user_id = ?'
      )
        .bind(body.runId, user.id)
        .first<{
          id: string;
          user_id: string;
          round: number;
          lives: number;
          wins: number;
          win_streak: number;
          status: string;
        }>();

      if (!run || run.status !== 'active') {
        return json({ error: 'Active run not found' }, 404);
      }

      const playerSquad = validateSquad(body.squad, run.round);
      if (!playerSquad) {
        return json({ error: 'Invalid squad placement' }, 400);
      }

      const userRow = await env.DB.prepare('SELECT mmr FROM users WHERE id = ?')
        .bind(user.id)
        .first<{ mmr: number }>();
      const playerMmr = userRow?.mmr ?? 1000;

      // Save player's squad snapshot for async matchmaking pool
      const snapId = crypto.randomUUID();
      await env.DB.prepare(
        'INSERT INTO snapshots (id, run_id, user_id, username, first_name, round, mmr, squad_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      )
        .bind(
          snapId,
          run.id,
          user.id,
          user.username,
          user.firstName,
          run.round,
          playerMmr,
          JSON.stringify(playerSquad),
          now
        )
        .run();

      // Match against a real player snapshot (or challenge target), fallback to bot
      let enemySquad: PlacedUnit[];
      let opponentName = `CyberBot R${run.round}`;
      let opponentMmr = playerMmr;

      if (body.challengeRunId) {
        const targetSnap = await env.DB.prepare(
          'SELECT first_name, username, mmr, squad_json FROM snapshots WHERE run_id = ? ORDER BY ABS(round - ?) ASC LIMIT 1'
        )
          .bind(body.challengeRunId, run.round)
          .first<{ first_name: string; username: string; mmr: number; squad_json: string }>();

        if (targetSnap) {
          enemySquad = JSON.parse(targetSnap.squad_json) as PlacedUnit[];
          opponentName = targetSnap.first_name || targetSnap.username || 'Challenger';
          opponentMmr = targetSnap.mmr;
        } else {
          enemySquad = getBotSquadForRound(run.round);
        }
      } else {
        const rivalSnap = await env.DB.prepare(
          'SELECT first_name, username, mmr, squad_json FROM snapshots WHERE round = ? AND user_id != ? ORDER BY ABS(mmr - ?) ASC, RANDOM() LIMIT 1'
        )
          .bind(run.round, user.id, playerMmr)
          .first<{ first_name: string; username: string; mmr: number; squad_json: string }>();

        if (rivalSnap) {
          enemySquad = JSON.parse(rivalSnap.squad_json) as PlacedUnit[];
          opponentName = rivalSnap.first_name || rivalSnap.username || 'Rival';
          opponentMmr = rivalSnap.mmr;
        } else {
          enemySquad = getBotSquadForRound(run.round);
        }
      }

      const seed = Math.floor(Math.random() * 2_000_000_000);
      const battle = simulateBattle(playerSquad, enemySquad, seed);

      const won = battle.winner === 'player';
      const newLives = won ? run.lives : run.lives - 1;
      const newWins = won ? run.wins + 1 : run.wins;
      const newStreak = won ? run.win_streak + 1 : 0;

      let newStatus: 'active' | 'won' | 'lost' = 'active';
      if (newLives <= 0) newStatus = 'lost';
      else if (run.round >= MAX_ROUNDS) newStatus = 'won';

      const nextRound = newStatus === 'active' ? run.round + 1 : run.round;

      await env.DB.prepare(
        'UPDATE runs SET round = ?, lives = ?, wins = ?, win_streak = ?, status = ?, updated_at = ? WHERE id = ?'
      )
        .bind(nextRound, newLives, newWins, newStreak, newStatus, now, run.id)
        .run();

      // Update MMR and stats
      const mmrDelta = won ? 18 : -12;
      await env.DB.prepare(
        'UPDATE users SET mmr = MAX(100, mmr + ?), best_wins = MAX(best_wins, ?), total_wins = total_wins + ?, updated_at = ? WHERE id = ?'
      )
        .bind(mmrDelta, newWins, won ? 1 : 0, now, user.id)
        .run();

      return json({
        seed,
        opponentName,
        opponentMmr,
        enemySquad,
        battle,
        run: {
          runId: run.id,
          round: nextRound,
          lives: newLives,
          wins: newWins,
          winStreak: newStreak,
          status: newStatus,
        },
        mmrDelta,
      });
    }

    return json({ error: 'Not found' }, 404);
  },
};
