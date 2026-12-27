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

/**
 * In-memory repository used by Vitest and as a local dev fallback when PostgreSQL
 * is not reachable. Enforces the exact same UNIQUE constraints and scoring rules
 * as PostgresMatchRepository.
 */
export class InMemoryMatchRepository implements MatchRepository {
  private matches = new Map<string, MatchRecord>();
  private balls = new Map<string, BallRecord[]>();
  private users = new Map<string, UserRecord>();
  private usersByEmail = new Map<string, string>();
  private predictions: PredictionRecord[] = [];
  private chatMessages = new Map<string, ChatMessageRecord[]>();
  private commentary: CommentaryRecord[] = [];
  private commentaryCache = new Map<string, string>();
  private writeChain: Promise<void> = Promise.resolve();

  async init(): Promise<void> {
    await this.seedDemoMatch();
  }

  async ping(): Promise<boolean> {
    return true;
  }

  async seedDemoMatch(): Promise<MatchRecord> {
    const existing = this.matches.get(DEMO_MATCH_SEED.id);
    if (existing) return { ...existing };

    const now = new Date().toISOString();
    const record: MatchRecord = {
      ...DEMO_MATCH_SEED,
      status: 'live',
      currentCycle: 1,
      currentInnings: 1,
      target: null,
      lastSeq: 0,
      resultText: null,
      createdAt: now,
      updatedAt: now,
    };
    this.matches.set(record.id, record);
    this.balls.set(record.id, []);
    this.chatMessages.set(record.id, []);
    return { ...record };
  }

  async insertMatch(match: MatchRecord): Promise<MatchRecord> {
    this.matches.set(match.id, { ...match });
    if (!this.balls.has(match.id)) this.balls.set(match.id, []);
    if (!this.chatMessages.has(match.id)) this.chatMessages.set(match.id, []);
    return { ...match };
  }

  async listMatches(): Promise<MatchRecord[]> {
    return [...this.matches.values()].map((m) => ({ ...m }));
  }

  async getMatch(matchId: string): Promise<MatchRecord | null> {
    const m = this.matches.get(matchId);
    return m ? { ...m } : null;
  }

  async getBallsSince(matchId: string, sinceSeq: number): Promise<BallRecord[]> {
    const safe = Math.max(0, Math.floor(sinceSeq));
    return (this.balls.get(matchId) ?? [])
      .filter((b) => b.seq > safe)
      .sort((a, b) => a.seq - b.seq)
      .map((b) => ({ ...b }));
  }

  async getBallsForCycle(matchId: string, cycle: number): Promise<BallRecord[]> {
    return (this.balls.get(matchId) ?? [])
      .filter((b) => b.cycle === cycle)
      .sort((a, b) => a.seq - b.seq)
      .map((b) => ({ ...b }));
  }

  async countBallsInOver(matchId: string, cycle: number, innings: 1 | 2, over: number): Promise<number> {
    return (this.balls.get(matchId) ?? []).filter(
      (b) => b.cycle === cycle && b.innings === innings && b.over === over
    ).length;
  }

  async getOverRuns(matchId: string, cycle: number, innings: 1 | 2, over: number): Promise<{ totalRuns: number; legalBalls: number }> {
    const overBalls = (this.balls.get(matchId) ?? []).filter(
      (b) => b.cycle === cycle && b.innings === innings && b.over === over
    );
    return {
      totalRuns: overBalls.reduce((sum, b) => sum + b.runs, 0),
      legalBalls: overBalls.filter((b) => b.legalBall).length,
    };
  }

  async saveNextBall(
    matchId: string,
    builder: (match: MatchRecord, nextSeq: number, cycleBalls: BallRecord[]) => {
      draft: BallDraft;
      patch: MatchStatePatch;
    }
  ): Promise<SaveBallResult> {
    let result!: SaveBallResult;
    const op = this.writeChain.then(async () => {
      const current = this.matches.get(matchId);
      if (!current) throw new Error(`Match '${matchId}' not found`);

      const nextSeq = current.lastSeq + 1;
      const list = this.balls.get(matchId) ?? [];
      const cycleBalls = list.filter((b) => b.cycle === current.currentCycle).map((b) => ({ ...b }));
      const { draft, patch } = builder({ ...current }, nextSeq, cycleBalls);

      const savedBall: BallRecord = {
        ...draft,
        seq: nextSeq,
        ballLabel: formatBallLabel(draft.over, draft.ballInOver),
        createdAt: new Date().toISOString(),
      };
      list.push(savedBall);
      this.balls.set(matchId, list);

      const updated: MatchRecord = {
        ...current,
        lastSeq: nextSeq,
        title: patch.title ?? current.title,
        shortTitle: patch.shortTitle ?? current.shortTitle,
        venue: patch.venue ?? current.venue,
        teamA: patch.teamA ?? current.teamA,
        teamAShort: patch.teamAShort ?? current.teamAShort,
        teamB: patch.teamB ?? current.teamB,
        teamBShort: patch.teamBShort ?? current.teamBShort,
        status: patch.status ?? current.status,
        currentCycle: patch.currentCycle ?? current.currentCycle,
        currentInnings: patch.currentInnings ?? current.currentInnings,
        target: patch.target !== undefined ? patch.target : current.target,
        resultText: patch.resultText !== undefined ? patch.resultText : current.resultText,
        updatedAt: new Date().toISOString(),
      };
      this.matches.set(matchId, updated);
      result = { ball: { ...savedBall }, match: { ...updated } };
    });

    this.writeChain = op.catch(() => {});
    await op;
    return result;
  }

  // ---- Users ----
  async createUser(input: { email: string; name: string; passwordHash: string; role: 'fan' | 'admin' }): Promise<UserRecord> {
    const email = input.email.trim().toLowerCase();
    if (this.usersByEmail.has(email)) {
      const err = new Error('UNIQUE email violation');
      (err as { code?: string }).code = '23505';
      throw err;
    }
    const record: UserRecord = {
      id: newId(),
      email,
      name: input.name.trim(),
      passwordHash: input.passwordHash,
      role: input.role,
      createdAt: new Date().toISOString(),
    };
    this.users.set(record.id, record);
    this.usersByEmail.set(email, record.id);
    return { ...record };
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const id = this.usersByEmail.get(email.trim().toLowerCase());
    if (!id) return null;
    const u = this.users.get(id);
    return u ? { ...u } : null;
  }

  async getUserById(id: string): Promise<UserRecord | null> {
    const u = this.users.get(id);
    return u ? { ...u } : null;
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
    const dup = this.predictions.some(
      (p) =>
        p.userId === input.userId &&
        p.matchId === input.matchId &&
        p.cycle === input.cycle &&
        p.innings === input.innings &&
        p.over === input.over
    );
    if (dup) {
      const err = new Error('UNIQUE prediction violation');
      (err as { code?: string }).code = '23505';
      throw err;
    }
    const record: PredictionRecord = {
      id: newId(),
      ...input,
      points: null,
      scored: false,
      actualRuns: null,
      actualBucket: null,
      createdAt: new Date().toISOString(),
      scoredAt: null,
    };
    this.predictions.push(record);
    return { ...record };
  }

  async getUserPredictions(matchId: string, userId: string, cycle?: number): Promise<PredictionRecord[]> {
    return this.predictions
      .filter((p) => p.matchId === matchId && p.userId === userId && (cycle === undefined || p.cycle === cycle))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((p) => ({ ...p }));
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
    const now = new Date().toISOString();
    const updated: PredictionRecord[] = [];
    for (const p of this.predictions) {
      if (p.matchId === matchId && p.cycle === cycle && p.innings === innings && p.over === over && !p.scored) {
        p.points = scorer(p.bucket, actualBucket);
        p.scored = true;
        p.actualRuns = actualRuns;
        p.actualBucket = actualBucket;
        p.scoredAt = now;
        updated.push({ ...p });
      }
    }
    return updated;
  }

  async getLeaderboard(matchId: string, limit = 50): Promise<LeaderboardEntry[]> {
    const byUser = new Map<string, PredictionRecord[]>();
    for (const p of this.predictions) {
      if (p.matchId !== matchId || !p.scored) continue;
      const list = byUser.get(p.userId) ?? [];
      list.push(p);
      byUser.set(p.userId, list);
    }

    const entries: Array<Omit<LeaderboardEntry, 'rank'>> = [];
    for (const [userId, preds] of byUser.entries()) {
      const user = this.users.get(userId);
      if (!user) continue;
      const points = preds.reduce((sum, p) => sum + (p.points ?? 0), 0);
      const exactHits = preds.filter((p) => p.points === 10).length;
      const closeHits = preds.filter((p) => p.points === 3).length;
      const { streak, badge } = computeStreakAndBadge(preds);
      entries.push({
        userId,
        name: user.name,
        points,
        exactHits,
        closeHits,
        totalPredictions: preds.length,
        streak,
        badge,
      });
    }

    entries.sort((a, b) => b.points - a.points || b.exactHits - a.exactHits || a.name.localeCompare(b.name));
    return entries.slice(0, limit).map((e, i) => ({ rank: i + 1, ...e }));
  }

  // ---- Chat ----
  async saveChatMessage(input: {
    matchId: string;
    userId: string;
    userName: string;
    userRole: 'fan' | 'admin';
    text: string;
  }): Promise<ChatMessageRecord> {
    const record: ChatMessageRecord = {
      id: newId(),
      ...input,
      createdAt: new Date().toISOString(),
    };
    const list = this.chatMessages.get(input.matchId) ?? [];
    list.push(record);
    this.chatMessages.set(input.matchId, list);
    return { ...record };
  }

  async getChatMessages(matchId: string, limit = 50): Promise<ChatMessageRecord[]> {
    const list = this.chatMessages.get(matchId) ?? [];
    return list.slice(-Math.max(1, Math.min(200, limit))).map((m) => ({ ...m }));
  }

  // ---- Commentary ----
  async saveCommentary(input: { matchId: string; seq: number; cacheKey: string; text: string; source: string }): Promise<CommentaryRecord> {
    const existing = this.commentary.find((c) => c.matchId === input.matchId && c.seq === input.seq);
    if (existing) return { ...existing };
    const record: CommentaryRecord = {
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.commentary.push(record);
    this.commentaryCache.set(input.cacheKey, input.text);
    return { ...record };
  }

  async getCommentaryByCacheKey(cacheKey: string): Promise<string | null> {
    return this.commentaryCache.get(cacheKey) ?? null;
  }

  async getCommentaryForMatch(matchId: string, seqs?: number[]): Promise<CommentaryRecord[]> {
    const seqSet = seqs ? new Set(seqs) : null;
    return this.commentary
      .filter((c) => c.matchId === matchId && (!seqSet || seqSet.has(c.seq)))
      .map((c) => ({ ...c }));
  }

  async close(): Promise<void> {}
}
