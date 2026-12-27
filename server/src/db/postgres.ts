import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { BallDraft, BallRecord, Bucket, MatchRecord, MatchStatePatch, SaveBallResult } from '../types.js';
import {
  computeStreakAndBadge,
  DEMO_MATCH_SEED,
  formatBallLabel,
  newId,
  type ChatMessageRecord,
  type CommentaryRecord,
  type LeaderboardEntry,
  type MatchRepository,
  type PredictionRecord,
  type UserRecord,
} from './repository.js';

const { Pool } = pg;

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapMatch(r: Record<string, unknown>): MatchRecord {
  return {
    id: String(r.id),
    title: String(r.title),
    shortTitle: String(r.short_title),
    venue: String(r.venue),
    oversLimit: Number(r.overs_limit),
    teamA: String(r.team_a),
    teamAShort: String(r.team_a_short),
    teamB: String(r.team_b),
    teamBShort: String(r.team_b_short),
    status: r.status as MatchRecord['status'],
    currentCycle: Number(r.current_cycle),
    currentInnings: Number(r.current_innings) as 1 | 2,
    target: r.target === null || r.target === undefined ? null : Number(r.target),
    lastSeq: Number(r.last_seq),
    resultText: r.result_text ? String(r.result_text) : null,
    createdAt: toIso(r.created_at as Date | string),
    updatedAt: toIso(r.updated_at as Date | string),
  };
}

function mapBall(r: Record<string, unknown>): BallRecord {
  const over = Number(r.over_num);
  const ballInOver = Number(r.ball_in_over);
  return {
    matchId: String(r.match_id),
    seq: Number(r.seq),
    cycle: Number(r.cycle),
    innings: Number(r.innings) as 1 | 2,
    over,
    ballInOver,
    ballLabel: formatBallLabel(over, ballInOver),
    legalBall: Boolean(r.legal_ball),
    batter: String(r.batter),
    nonStriker: String(r.non_striker),
    bowler: String(r.bowler),
    runs: Number(r.runs),
    batterRuns: Number(r.batter_runs),
    extras: Number(r.extras),
    extraType: (r.extra_type as BallRecord['extraType']) ?? null,
    isWicket: Boolean(r.is_wicket),
    wicketType: (r.wicket_type as BallRecord['wicketType']) ?? null,
    dismissedBatter: r.dismissed_batter ? String(r.dismissed_batter) : null,
    eventNote: r.event_note ? String(r.event_note) : null,
    createdAt: toIso(r.created_at as Date | string),
  };
}

function mapPrediction(r: Record<string, unknown>): PredictionRecord {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    matchId: String(r.match_id),
    cycle: Number(r.cycle),
    innings: Number(r.innings) as 1 | 2,
    over: Number(r.over_num),
    bucket: r.bucket as Bucket,
    points: r.points === null || r.points === undefined ? null : Number(r.points),
    scored: Boolean(r.scored),
    actualRuns: r.actual_runs === null || r.actual_runs === undefined ? null : Number(r.actual_runs),
    actualBucket: (r.actual_bucket as Bucket) ?? null,
    createdAt: toIso(r.created_at as Date | string),
    scoredAt: r.scored_at ? toIso(r.scored_at as Date | string) : null,
  };
}

export class PostgresMatchRepository implements MatchRepository {
  public readonly pool: pg.Pool;

  constructor(databaseUrl: string) {
    const isLocal = /localhost|127\.0\.0\.1|@postgres:/i.test(databaseUrl);
    const requiresSsl = !isLocal || /sslmode=require/i.test(databaseUrl);
    this.pool = new Pool({
      connectionString: databaseUrl,
      max: 20,
      idleTimeoutMillis: 30000,
      ssl: requiresSsl ? { rejectUnauthorized: false } : undefined,
    });
  }

  async init(): Promise<void> {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const candidates = [
      path.join(dir, 'schema.sql'),
      path.resolve(process.cwd(), 'server', 'src', 'db', 'schema.sql'),
    ];
    let sql: string | null = null;
    for (const candidate of candidates) {
      try {
        sql = await fs.readFile(candidate, 'utf8');
        break;
      } catch {
        // continue
      }
    }
    if (!sql) throw new Error('Could not locate server/src/db/schema.sql');
    await this.pool.query(sql);
    await this.seedDemoMatch();
  }

  async ping(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async seedDemoMatch(): Promise<MatchRecord> {
    const s = DEMO_MATCH_SEED;
    const { rows } = await this.pool.query(
      `INSERT INTO matches (
         id, title, short_title, venue, overs_limit,
         team_a, team_a_short, team_b, team_b_short,
         status, current_cycle, current_innings, target, last_seq
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'live',1,1,NULL,0)
       ON CONFLICT (id) DO NOTHING
       RETURNING *`,
      [s.id, s.title, s.shortTitle, s.venue, s.oversLimit, s.teamA, s.teamAShort, s.teamB, s.teamBShort]
    );
    if (rows[0]) return mapMatch(rows[0]);
    const existing = await this.getMatch(s.id);
    if (!existing) throw new Error('Failed to seed or load demo match');
    return existing;
  }

  async insertMatch(match: MatchRecord): Promise<MatchRecord> {
    const { rows } = await this.pool.query(
      `INSERT INTO matches (
         id, title, short_title, venue, overs_limit,
         team_a, team_a_short, team_b, team_b_short,
         status, current_cycle, current_innings, target, last_seq, result_text
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT (id) DO NOTHING
       RETURNING *`,
      [
        match.id, match.title, match.shortTitle, match.venue, match.oversLimit,
        match.teamA, match.teamAShort, match.teamB, match.teamBShort,
        match.status, match.currentCycle, match.currentInnings, match.target, match.lastSeq, match.resultText,
      ]
    );
    if (rows[0]) return mapMatch(rows[0]);
    const existing = await this.getMatch(match.id);
    if (!existing) throw new Error('Failed to insert match');
    return existing;
  }

  async listMatches(): Promise<MatchRecord[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM matches ORDER BY CASE id WHEN 'demo' THEN 0 ELSE 1 END, created_at ASC`
    );
    return rows.map(mapMatch);
  }

  async getMatch(matchId: string): Promise<MatchRecord | null> {
    const { rows } = await this.pool.query('SELECT * FROM matches WHERE id = $1', [matchId]);
    return rows[0] ? mapMatch(rows[0]) : null;
  }

  async getBallsSince(matchId: string, sinceSeq: number): Promise<BallRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq ASC',
      [matchId, Math.max(0, Math.floor(sinceSeq))]
    );
    return rows.map(mapBall);
  }

  async getBallsForCycle(matchId: string, cycle: number): Promise<BallRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM balls WHERE match_id = $1 AND cycle = $2 ORDER BY seq ASC',
      [matchId, cycle]
    );
    return rows.map(mapBall);
  }

  async countBallsInOver(matchId: string, cycle: number, innings: 1 | 2, over: number): Promise<number> {
    const { rows } = await this.pool.query(
      'SELECT COUNT(*)::int AS cnt FROM balls WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_num = $4',
      [matchId, cycle, innings, over]
    );
    return Number(rows[0]?.cnt ?? 0);
  }

  async getOverRuns(matchId: string, cycle: number, innings: 1 | 2, over: number): Promise<{ totalRuns: number; legalBalls: number }> {
    const { rows } = await this.pool.query(
      `SELECT COALESCE(SUM(runs),0)::int AS total_runs,
              COALESCE(SUM(CASE WHEN legal_ball THEN 1 ELSE 0 END),0)::int AS legal_balls
       FROM balls WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_num = $4`,
      [matchId, cycle, innings, over]
    );
    return {
      totalRuns: Number(rows[0]?.total_runs ?? 0),
      legalBalls: Number(rows[0]?.legal_balls ?? 0),
    };
  }

  async saveNextBall(
    matchId: string,
    builder: (match: MatchRecord, nextSeq: number, cycleBalls: BallRecord[]) => {
      draft: BallDraft;
      patch: MatchStatePatch;
    }
  ): Promise<SaveBallResult> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const matchRes = await client.query('SELECT * FROM matches WHERE id = $1 FOR UPDATE', [matchId]);
      if (!matchRes.rows[0]) throw new Error(`Match '${matchId}' not found`);
      const currentMatch = mapMatch(matchRes.rows[0]);
      const nextSeq = currentMatch.lastSeq + 1;

      const ballsRes = await client.query(
        'SELECT * FROM balls WHERE match_id = $1 AND cycle = $2 ORDER BY seq ASC',
        [matchId, currentMatch.currentCycle]
      );
      const { draft, patch } = builder(currentMatch, nextSeq, ballsRes.rows.map(mapBall));

      const insertRes = await client.query(
        `INSERT INTO balls (
           match_id, seq, cycle, innings, over_num, ball_in_over, legal_ball,
           batter, non_striker, bowler, runs, batter_runs, extras, extra_type,
           is_wicket, wicket_type, dismissed_batter, event_note
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
         RETURNING *`,
        [
          matchId, nextSeq, draft.cycle, draft.innings, draft.over, draft.ballInOver, draft.legalBall,
          draft.batter, draft.nonStriker, draft.bowler, draft.runs, draft.batterRuns, draft.extras,
          draft.extraType, draft.isWicket, draft.wicketType, draft.dismissedBatter, draft.eventNote ?? null,
        ]
      );

      const updatedMatchRes = await client.query(
        `UPDATE matches
         SET last_seq = $1, status = $2, current_cycle = $3, current_innings = $4,
             target = $5, result_text = $6,
             title = $7, short_title = $8, venue = $9,
             team_a = $10, team_a_short = $11, team_b = $12, team_b_short = $13,
             updated_at = NOW()
         WHERE id = $14
         RETURNING *`,
        [
          nextSeq,
          patch.status ?? currentMatch.status,
          patch.currentCycle ?? currentMatch.currentCycle,
          patch.currentInnings ?? currentMatch.currentInnings,
          patch.target !== undefined ? patch.target : currentMatch.target,
          patch.resultText !== undefined ? patch.resultText : currentMatch.resultText,
          patch.title ?? currentMatch.title,
          patch.shortTitle ?? currentMatch.shortTitle,
          patch.venue ?? currentMatch.venue,
          patch.teamA ?? currentMatch.teamA,
          patch.teamAShort ?? currentMatch.teamAShort,
          patch.teamB ?? currentMatch.teamB,
          patch.teamBShort ?? currentMatch.teamBShort,
          matchId,
        ]
      );

      await client.query('COMMIT');
      return { ball: mapBall(insertRes.rows[0]), match: mapMatch(updatedMatchRes.rows[0]) };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  // ---- Users ----
  async createUser(input: { email: string; name: string; passwordHash: string; role: 'fan' | 'admin' }): Promise<UserRecord> {
    const id = newId();
    const { rows } = await this.pool.query(
      `INSERT INTO users (id, email, name, password_hash, role) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [id, input.email.trim().toLowerCase(), input.name.trim(), input.passwordHash, input.role]
    );
    const r = rows[0];
    return {
      id: r.id,
      email: r.email,
      name: r.name,
      passwordHash: r.password_hash,
      role: r.role,
      createdAt: toIso(r.created_at),
    };
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const { rows } = await this.pool.query('SELECT * FROM users WHERE email = $1', [email.trim().toLowerCase()]);
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      id: r.id,
      email: r.email,
      name: r.name,
      passwordHash: r.password_hash,
      role: r.role,
      createdAt: toIso(r.created_at),
    };
  }

  async getUserById(id: string): Promise<UserRecord | null> {
    const { rows } = await this.pool.query('SELECT * FROM users WHERE id = $1', [id]);
    if (!rows[0]) return null;
    const r = rows[0];
    return {
      id: r.id,
      email: r.email,
      name: r.name,
      passwordHash: r.password_hash,
      role: r.role,
      createdAt: toIso(r.created_at),
    };
  }

  // ---- Predictions ----
  async createPrediction(input: {
    userId: string;
    matchId: string;
    cycle: number;
    innings: 1 | 2;
    over: number;
    bucket: Bucket;
  }): Promise<PredictionRecord> {
    const { rows } = await this.pool.query(
      `INSERT INTO predictions (id, user_id, match_id, cycle, innings, over_num, bucket)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [newId(), input.userId, input.matchId, input.cycle, input.innings, input.over, input.bucket]
    );
    return mapPrediction(rows[0]);
  }

  async getUserPredictions(matchId: string, userId: string, cycle?: number): Promise<PredictionRecord[]> {
    const { rows } = cycle === undefined
      ? await this.pool.query(
          'SELECT * FROM predictions WHERE match_id = $1 AND user_id = $2 ORDER BY created_at DESC LIMIT 60',
          [matchId, userId]
        )
      : await this.pool.query(
          'SELECT * FROM predictions WHERE match_id = $1 AND user_id = $2 AND cycle = $3 ORDER BY created_at DESC',
          [matchId, userId, cycle]
        );
    return rows.map(mapPrediction);
  }

  async scoreOverPredictions(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    over: number,
    actualRuns: number,
    actualBucket: Bucket,
    scorer: (predicted: Bucket, actual: Bucket) => number
  ): Promise<PredictionRecord[]> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `SELECT * FROM predictions
         WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_num = $4 AND scored = FALSE
         FOR UPDATE`,
        [matchId, cycle, innings, over]
      );
      const updated: PredictionRecord[] = [];
      for (const r of rows) {
        const pts = scorer(r.bucket as Bucket, actualBucket);
        const upd = await client.query(
          `UPDATE predictions
           SET points = $1, scored = TRUE, actual_runs = $2, actual_bucket = $3, scored_at = NOW()
           WHERE id = $4 RETURNING *`,
          [pts, actualRuns, actualBucket, r.id]
        );
        updated.push(mapPrediction(upd.rows[0]));
      }
      await client.query('COMMIT');
      return updated;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getLeaderboard(matchId: string, limit = 50): Promise<LeaderboardEntry[]> {
    const { rows } = await this.pool.query(
      `SELECT p.*, u.name AS user_name
       FROM predictions p
       JOIN users u ON u.id = p.user_id
       WHERE p.match_id = $1 AND p.scored = TRUE
       ORDER BY p.scored_at DESC`,
      [matchId]
    );

    const byUser = new Map<string, { name: string; preds: Array<{ points: number | null; scoredAt: string | null }> }>();
    for (const r of rows) {
      const uid = String(r.user_id);
      let entry = byUser.get(uid);
      if (!entry) {
        entry = { name: String(r.user_name), preds: [] };
        byUser.set(uid, entry);
      }
      entry.preds.push({ points: r.points === null ? null : Number(r.points), scoredAt: r.scored_at ? toIso(r.scored_at) : null });
    }

    const list: Array<Omit<LeaderboardEntry, 'rank'>> = [];
    for (const [userId, data] of byUser.entries()) {
      const points = data.preds.reduce((s, p) => s + (p.points ?? 0), 0);
      const exactHits = data.preds.filter((p) => p.points === 10).length;
      const closeHits = data.preds.filter((p) => p.points === 3).length;
      const { streak, badge } = computeStreakAndBadge(data.preds);
      list.push({ userId, name: data.name, points, exactHits, closeHits, totalPredictions: data.preds.length, streak, badge });
    }

    list.sort((a, b) => b.points - a.points || b.exactHits - a.exactHits || a.name.localeCompare(b.name));
    return list.slice(0, limit).map((e, i) => ({ rank: i + 1, ...e }));
  }

  // ---- Chat ----
  async saveChatMessage(input: {
    matchId: string;
    userId: string;
    userName: string;
    userRole: 'fan' | 'admin';
    text: string;
  }): Promise<ChatMessageRecord> {
    const { rows } = await this.pool.query(
      `INSERT INTO chat_messages (id, match_id, user_id, user_name, user_role, text)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [newId(), input.matchId, input.userId, input.userName, input.userRole, input.text]
    );
    const r = rows[0];
    return {
      id: r.id,
      matchId: r.match_id,
      userId: r.user_id,
      userName: r.user_name,
      userRole: r.user_role,
      text: r.text,
      createdAt: toIso(r.created_at),
    };
  }

  async getChatMessages(matchId: string, limit = 50): Promise<ChatMessageRecord[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM chat_messages WHERE match_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [matchId, Math.max(1, Math.min(200, limit))]
    );
    return rows.reverse().map((r) => ({
      id: r.id,
      matchId: r.match_id,
      userId: r.user_id,
      userName: r.user_name,
      userRole: r.user_role,
      text: r.text,
      createdAt: toIso(r.created_at),
    }));
  }

  // ---- Commentary ----
  async saveCommentary(input: { matchId: string; seq: number; cacheKey: string; text: string; source: string }): Promise<CommentaryRecord> {
    const { rows } = await this.pool.query(
      `INSERT INTO commentary (match_id, seq, cache_key, text, source)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (match_id, seq) DO NOTHING
       RETURNING *`,
      [input.matchId, input.seq, input.cacheKey, input.text, input.source]
    );
    const r = rows[0];
    if (!r) {
      const existing = await this.pool.query(
        'SELECT * FROM commentary WHERE match_id = $1 AND seq = $2',
        [input.matchId, input.seq]
      );
      const e = existing.rows[0];
      return { matchId: e.match_id, seq: Number(e.seq), cacheKey: e.cache_key, text: e.text, source: e.source, createdAt: toIso(e.created_at) };
    }
    return { matchId: r.match_id, seq: Number(r.seq), cacheKey: r.cache_key, text: r.text, source: r.source, createdAt: toIso(r.created_at) };
  }

  async getCommentaryByCacheKey(cacheKey: string): Promise<string | null> {
    const { rows } = await this.pool.query('SELECT text FROM commentary WHERE cache_key = $1 LIMIT 1', [cacheKey]);
    return rows[0] ? String(rows[0].text) : null;
  }

  async getCommentaryForMatch(matchId: string, seqs?: number[]): Promise<CommentaryRecord[]> {
    const { rows } = seqs && seqs.length > 0
      ? await this.pool.query('SELECT * FROM commentary WHERE match_id = $1 AND seq = ANY($2::int[])', [matchId, seqs])
      : await this.pool.query('SELECT * FROM commentary WHERE match_id = $1 ORDER BY seq DESC LIMIT 80', [matchId]);
    return rows.map((r) => ({
      matchId: r.match_id,
      seq: Number(r.seq),
      cacheKey: r.cache_key,
      text: r.text,
      source: r.source,
      createdAt: toIso(r.created_at),
    }));
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
