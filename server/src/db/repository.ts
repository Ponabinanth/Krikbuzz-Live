import crypto from 'node:crypto';
import type { BallDraft, BallRecord, Bucket, MatchRecord, MatchStatePatch, SaveBallResult } from '../types.js';

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: 'fan' | 'admin';
  createdAt: string;
}

export interface PredictionRecord {
  id: string;
  userId: string;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  bucket: Bucket;
  points: number | null;
  scored: boolean;
  actualRuns: number | null;
  actualBucket: Bucket | null;
  createdAt: string;
  scoredAt: string | null;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  exactHits: number;
  closeHits: number;
  totalPredictions: number;
  streak: number;
  badge: string | null;
}

export interface ChatMessageRecord {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  userRole: 'fan' | 'admin';
  text: string;
  createdAt: string;
}

export interface CommentaryRecord {
  matchId: string;
  seq: number;
  cacheKey: string;
  text: string;
  source: string;
  createdAt: string;
}

export interface MatchRepository {
  init(): Promise<void>;
  ping(): Promise<boolean>;
  seedDemoMatch(): Promise<MatchRecord>;
  insertMatch(match: MatchRecord): Promise<MatchRecord>;
  listMatches(): Promise<MatchRecord[]>;
  getMatch(matchId: string): Promise<MatchRecord | null>;
  getBallsSince(matchId: string, sinceSeq: number): Promise<BallRecord[]>;
  getBallsForCycle(matchId: string, cycle: number): Promise<BallRecord[]>;
  countBallsInOver(matchId: string, cycle: number, innings: 1 | 2, over: number): Promise<number>;
  getOverRuns(matchId: string, cycle: number, innings: 1 | 2, over: number): Promise<{ totalRuns: number; legalBalls: number }>;
  saveNextBall(
    matchId: string,
    builder: (match: MatchRecord, nextSeq: number, cycleBalls: BallRecord[]) => {
      draft: BallDraft;
      patch: MatchStatePatch;
    }
  ): Promise<SaveBallResult>;

  // Auth & Users
  createUser(input: { email: string; name: string; passwordHash: string; role: 'fan' | 'admin' }): Promise<UserRecord>;
  getUserByEmail(email: string): Promise<UserRecord | null>;
  getUserById(id: string): Promise<UserRecord | null>;

  // Predictions & Leaderboard
  createPrediction(input: {
    userId: string;
    matchId: string;
    cycle: number;
    innings: 1 | 2;
    over: number;
    bucket: Bucket;
  }): Promise<PredictionRecord>;
  getUserPredictions(matchId: string, userId: string, cycle?: number): Promise<PredictionRecord[]>;
  scoreOverPredictions(
    matchId: string,
    cycle: number,
    innings: 1 | 2,
    over: number,
    actualRuns: number,
    actualBucket: Bucket,
    scorer: (predicted: Bucket, actual: Bucket) => number
  ): Promise<PredictionRecord[]>;
  getLeaderboard(matchId: string, limit?: number): Promise<LeaderboardEntry[]>;

  // Chat
  saveChatMessage(input: {
    matchId: string;
    userId: string;
    userName: string;
    userRole: 'fan' | 'admin';
    text: string;
  }): Promise<ChatMessageRecord>;
  getChatMessages(matchId: string, limit?: number): Promise<ChatMessageRecord[]>;

  // Commentary (cached by ball content!)
  saveCommentary(input: { matchId: string; seq: number; cacheKey: string; text: string; source: string }): Promise<CommentaryRecord>;
  getCommentaryByCacheKey(cacheKey: string): Promise<string | null>;
  getCommentaryForMatch(matchId: string, seqs?: number[]): Promise<CommentaryRecord[]>;

  close(): Promise<void>;
}

export const DEMO_MATCH_SEED = {
  id: 'demo',
  title: 'Chennai Chargers vs Mumbai Mariners',
  shortTitle: 'CHC vs MMM',
  venue: 'Marina Lights Arena',
  oversLimit: 4,
  teamA: 'Chennai Chargers',
  teamAShort: 'CHC',
  teamB: 'Mumbai Mariners',
  teamBShort: 'MMM',
} as const;

export function formatBallLabel(over: number, ballInOver: number): string {
  return `${Math.max(0, over - 1)}.${Math.max(0, ballInOver)}`;
}

export function newId(): string {
  return crypto.randomUUID();
}

export function computeStreakAndBadge(scoredPredictions: Array<{ points: number | null; scoredAt: string | null }>): {
  streak: number;
  badge: string | null;
} {
  const ordered = [...scoredPredictions].sort((a, b) =>
    (b.scoredAt ?? '').localeCompare(a.scoredAt ?? '')
  );
  let streak = 0;
  for (const p of ordered) {
    if ((p.points ?? 0) > 0) streak += 1;
    else break;
  }
  const exactCount = scoredPredictions.filter((p) => p.points === 10).length;
  let badge: string | null = null;
  if (streak >= 3) badge = 'Hat-trick Seer';
  else if (exactCount >= 2) badge = 'Sharp Eye';
  else if (streak >= 2) badge = 'On Fire';
  else if (exactCount >= 1) badge = 'Spot On';
  return { streak, badge };
}
