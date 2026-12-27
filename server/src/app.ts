import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { AiService } from './ai.js';
import { extractBearer, hashPassword, signJwt, toPublicUser, verifyJwt, verifyPassword } from './auth.js';
import type { AppConfig } from './config.js';
import type { MatchRepository } from './db/repository.js';
import { SlidingWindowRateLimiter } from './rate-limit.js';
import { computeScorecard, estimateWinProbability } from './scorecard.js';
import type { CustomMatchManager } from './simulator/custom-runner.js';
import type { DemoSimulator } from './simulator/engine.js';
import { getIplTeam, INDIAN_VENUES, IPL_AUCTION_POOL, IPL_PURSE_CR, IPL_TEAMS, validateDraftXI } from './simulator/ipl-data.js';
import { IplSeasonEngine } from './simulator/ipl-season.js';
import { MATCH_ARCHETYPES, WORLD_TEAMS } from './simulator/world-teams.js';
import type { MatchWebSocketHub } from './ws/hub.js';

const signupSchema = z.object({
  email: z.string().email('Provide a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(50),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const sinceQuerySchema = z.object({
  since: z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? 0 : Number(v)))
    .refine((n) => Number.isInteger(n) && n >= 0, {
      message: 'Query param "since" must be a non-negative integer',
    }),
});

const predictionSchema = z.object({
  innings: z.coerce.number().int().refine((v) => v === 1 || v === 2, 'innings must be 1 or 2'),
  over: z.coerce.number().int().min(1).max(20),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

const chatSchema = z.object({
  text: z.string().trim().min(1, 'Message cannot be empty').max(280),
});

const askSchema = z.object({
  question: z.string().trim().min(1, 'Question is required').max(400),
});

const reactionSchema = z.object({
  emoji: z.enum(['🔥', '🎉', '😱', '👏', '💯', '🏏']),
});

export interface AppDeps {
  repo: MatchRepository;
  wsHub: MatchWebSocketHub;
  simulator: DemoSimulator;
  customMatches?: CustomMatchManager;
  aiService: AiService;
  config: AppConfig;
  dbMode: 'postgres' | 'memory';
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function createExpressApp(deps: AppDeps) {
  const { repo, wsHub, simulator, customMatches, aiService, config, dbMode } = deps;
  const seasonEngine = new IplSeasonEngine();
  const app = express();
  const publicDir = path.resolve(process.cwd(), 'public');

  const chatLimiter = new SlidingWindowRateLimiter(5, 10_000);
  // Throttle FAILED logins ONLY (10 failed attempts / 60s per email+ip)
  const failedLoginLimiter = new SlidingWindowRateLimiter(10, 60_000);

  app.use(express.json({ limit: '64kb' }));
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  async function getAuthUser(req: Request) {
    const token = extractBearer(req);
    if (!token) return null;
    const payload = verifyJwt(token, config.JWT_SECRET);
    if (!payload) return null;
    const user = await repo.getUserById(payload.sub);
    return user ? toPublicUser(user) : null;
  }

  async function requireAuth(req: Request, res: Response) {
    const user = await getAuthUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required' });
      return null;
    }
    return user;
  }

  // ---- Health ----
  app.get('/api/health', async (_req, res) => {
    const dbOk = await repo.ping();
    res.status(dbOk ? 200 : 503).json({
      status: dbOk ? 'ok' : 'degraded',
      db: dbOk ? 'connected' : 'unreachable',
      dbMode,
      ai: aiService.getInfo(),
      ws: wsHub.getStats(),
    });
  });

  // ---- Auth ----
  app.post('/api/auth/signup', async (req, res) => {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid signup payload' });
      return;
    }
    try {
      // Security: public signup ALWAYS creates a 'fan' role (never trusts client role!)
      const user = await repo.createUser({
        email: parsed.data.email,
        name: parsed.data.name,
        passwordHash: hashPassword(parsed.data.password),
        role: 'fan',
      });
      const token = signJwt(
        { sub: user.id, email: user.email, name: user.name, role: user.role },
        config.JWT_SECRET,
        config.TOKEN_TTL_SECONDS
      );
      res.status(201).json({ token, user: toPublicUser(user) });
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        res.status(409).json({ error: 'Email is already registered' });
        return;
      }
      throw err;
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email and password are required' });
      return;
    }
    const key = `${req.ip ?? 'ip'}:${parsed.data.email.toLowerCase()}`;
    const gate = failedLoginLimiter.isBlocked(key);
    if (!gate.allowed) {
      res.status(429).setHeader('Retry-After', String(gate.retryAfterSeconds)).json({
        error: 'Too many failed login attempts. Try again shortly.',
      });
      return;
    }

    const user = await repo.getUserByEmail(parsed.data.email);
    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      failedLoginLimiter.recordFailure(key);
      res.status(401).json({ error: 'Invalid email or password' });
      return;
    }

    // Clear failure history on valid login (never blocks valid logins / load tests!)
    failedLoginLimiter.clear(key);
    const token = signJwt(
      { sub: user.id, email: user.email, name: user.name, role: user.role },
      config.JWT_SECRET,
      config.TOKEN_TTL_SECONDS
    );
    res.json({ token, user: toPublicUser(user) });
  });

  // One-click demo FAN login for /judge page (strictly 'fan' role; no admin creds exposed!)
  app.post('/api/auth/demo-fan', async (_req, res) => {
    const email = 'judge-demo-fan@krikbuzz.live';
    let user = await repo.getUserByEmail(email);
    if (!user) {
      user = await repo.createUser({
        email,
        name: 'Judge Fan',
        passwordHash: hashPassword(`fan-${Date.now()}-${Math.random()}`),
        role: 'fan',
      });
    }
    const token = signJwt(
      { sub: user.id, email: user.email, name: user.name, role: 'fan' },
      config.JWT_SECRET,
      config.TOKEN_TTL_SECONDS
    );
    res.json({ token, user: toPublicUser(user) });
  });

  app.get('/api/auth/me', async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) return;
    res.json({ user });
  });

  // ---- Worldwide Teams & Archetypes directory ----
  app.get('/api/world-teams', (_req, res) => {
    res.json({
      teams: WORLD_TEAMS,
      archetypes: MATCH_ARCHETYPES.map((a) => ({ id: a.id, label: a.label, pitchType: a.pitchType, weather: a.weather })),
    });
  });

  // ---- Complete IPL Season Tournament (45 Round-Robin + Top 4 Semifinals + Final) ----
  app.get('/api/season', (_req, res) => {
    res.json({ season: seasonEngine.getSummary() });
  });

  app.post('/api/season/new', (_req, res) => {
    res.status(201).json({ season: seasonEngine.startNewSeason() });
  });

  const seasonSimSchema = z.object({
    mode: z.enum(['next', 'round', 'league', 'semifinals', 'final', 'full']).default('next'),
  });

  app.post('/api/season/simulate', (req, res) => {
    const parsed = seasonSimSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'mode must be next, round, league, semifinals, final, or full' });
      return;
    }
    const result = seasonEngine.simulate(parsed.data.mode);
    res.json(result);
  });

  app.get('/api/season/matches/:matchId', (req, res) => {
    const m = seasonEngine.getMatchById(String(req.params.matchId));
    if (!m) {
      res.status(404).json({ error: 'Season match not found' });
      return;
    }
    res.json({ match: m });
  });

  const seasonPredSchema = z.object({
    winnerCode: z.string().min(2).max(6),
    scoreBracket: z.enum(['<150', '150-175', '176-200', '200+']),
  });

  app.post('/api/season/matches/:matchId/predict', (req, res) => {
    const parsed = seasonPredSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Provide winnerCode and scoreBracket (<150, 150-175, 176-200, 200+)' });
      return;
    }
    const match = seasonEngine.placePrediction(
      String(req.params.matchId),
      parsed.data.winnerCode,
      parsed.data.scoreBracket
    );
    res.status(201).json({ match, season: seasonEngine.getSummary() });
  });

  // ---- IPL Auction Pool & Step Draft ----
  app.get('/api/ipl/pool', (_req, res) => {
    res.json({
      teams: IPL_TEAMS,
      venues: INDIAN_VENUES,
      purseCr: IPL_PURSE_CR,
      players: IPL_AUCTION_POOL,
      archetypes: MATCH_ARCHETYPES.map((a) => ({ id: a.id, label: a.label, pitchType: a.pitchType, weather: a.weather })),
      rules: {
        xiSize: 11,
        maxOverseas: 4,
        minWicketKeepers: 1,
        minBowlingOptions: 4,
        maxOversPerBowler20: 4,
        powerplay20: 'Overs 1–6',
        deathOvers20: 'Overs 16–20',
      },
    });
  });

  const draftSchema = z.object({
    teamACode: z.string().min(2).max(6),
    teamBCode: z.string().min(2).max(6),
    venue: z.string().min(3).max(120),
    oversLimit: z.coerce.number().int().refine((n) => [4, 5, 10, 20].includes(n), 'oversLimit must be 4, 5, 10, or 20'),
    archetype: z.enum([
      'high-scoring-thriller',
      'low-scoring-grinder',
      'collapse-comeback',
      'last-ball-nailbiter',
      'one-sided-blowout',
      'tied-super-finish',
    ]).default('high-scoring-thriller'),
    xiA: z.array(z.string()).length(11),
    xiB: z.array(z.string()).length(11),
    autoPlay: z.boolean().optional().default(true),
  });

  app.post('/api/draft/matches', async (req, res) => {
    if (!customMatches) {
      res.status(503).json({ error: 'Custom match runner unavailable' });
      return;
    }
    const parsed = draftSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid draft payload' });
      return;
    }
    const { teamACode, teamBCode, venue, oversLimit, archetype, xiA, xiB, autoPlay } = parsed.data;
    if (teamACode === teamBCode) {
      res.status(400).json({ error: 'Please select two different IPL franchises.' });
      return;
    }
    const teamA = getIplTeam(teamACode);
    const teamB = getIplTeam(teamBCode);
    if (!teamA || !teamB) {
      res.status(400).json({ error: 'Unknown IPL franchise code.' });
      return;
    }

    const overlap = xiA.filter((id) => xiB.includes(id));
    if (overlap.length > 0) {
      res.status(400).json({ error: 'Same player cannot be drafted into both teams.' });
      return;
    }

    const checkA = validateDraftXI(xiA, teamA.code);
    if (!checkA.ok || !checkA.players) {
      res.status(400).json({ error: checkA.error });
      return;
    }
    const checkB = validateDraftXI(xiB, teamB.code);
    if (!checkB.ok || !checkB.players) {
      res.status(400).json({ error: checkB.error });
      return;
    }

    const matchId = `ipl-${teamA.code.toLowerCase()}-${teamB.code.toLowerCase()}-${Date.now().toString(36)}`;
    const archInfo = MATCH_ARCHETYPES.find((a) => a.id === archetype) ?? MATCH_ARCHETYPES[0];

    const { matchRecord } = customMatches.register({
      matchId,
      teamA,
      teamB,
      xiA: checkA.players,
      xiB: checkB.players,
      venue,
      oversLimit,
      archetype,
      pitchType: archInfo.pitchType,
    });
    await repo.insertMatch(matchRecord);

    // Seed 2 opening deliveries immediately so the drafted 20-over match feels alive at once
    const first = await customMatches.tick(matchId);
    if (autoPlay && process.env.VERCEL !== '1') customMatches.startAuto(matchId, 2500);

    const cycleBalls = await repo.getBallsForCycle(matchId, 1);
    const scorecard = computeScorecard(await repo.getMatch(matchId) ?? matchRecord, cycleBalls);
    res.status(201).json({
      match: await repo.getMatch(matchId),
      scorecard,
      firstBall: first?.ball ?? null,
      spentA: checkA.spentCr,
      spentB: checkB.spentCr,
    });
  });

  // Fast-forward balls on user-drafted custom IPL matches ONLY (demo remains admin-only on /simulate!)
  app.post('/api/matches/:id/advance', async (req, res) => {
    const matchId = String(req.params.id);
    if (matchId === 'demo' || !customMatches || !customMatches.has(matchId)) {
      res.status(403).json({ error: 'Advance is only allowed on user-drafted custom IPL matches.' });
      return;
    }
    const countRaw = Number((req.body as { count?: unknown })?.count ?? 1);
    const count = Number.isInteger(countRaw) ? Math.max(1, Math.min(30, countRaw)) : 1;
    let last = null;
    for (let i = 0; i < count; i++) {
      const r = await customMatches.tick(matchId);
      if (!r) break;
      last = r;
    }
    const match = await repo.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const cycleBalls = await repo.getBallsForCycle(matchId, match.currentCycle);
    res.json({
      ball: last?.ball ?? null,
      scorecard: computeScorecard(match, cycleBalls),
    });
  });

  // ---- Matches ----
  app.get('/api/matches', async (_req, res) => {
    const matches = await repo.listMatches();
    const enriched = await Promise.all(
      matches.map(async (m) => {
        const cycleBalls = await repo.getBallsForCycle(m.id, m.currentCycle);
        const scorecard = computeScorecard(m, cycleBalls);
        return {
          ...m,
          scoreLine: scorecard.scoreLine,
          equationText: scorecard.equationText,
          scorecard,
          winProbability: estimateWinProbability(scorecard),
        };
      })
    );
    res.json({ matches: enriched });
  });

  app.get('/api/matches/:id', async (req, res) => {
    const matchId = String(req.params.id);
    const match = await repo.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: `Match '${matchId}' not found` });
      return;
    }
    const cycleBalls = await repo.getBallsForCycle(matchId, match.currentCycle);
    const scorecard = computeScorecard(match, cycleBalls);
    const commentaries = await repo.getCommentaryForMatch(matchId, cycleBalls.map((b) => b.seq));
    const commMap = new Map(commentaries.map((c) => [c.seq, { text: c.text, source: c.source }]));
    const balls = cycleBalls.slice(-30).map((b) => ({
      ...b,
      commentary: commMap.get(b.seq)?.text ?? null,
      commentarySource: commMap.get(b.seq)?.source ?? null,
    }));
    res.json({
      match,
      scorecard,
      winProbability: estimateWinProbability(scorecard),
      balls,
    });
  });

  app.get('/api/matches/:id/balls', async (req, res) => {
    const matchId = String(req.params.id);
    let match = await repo.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: `Match '${matchId}' not found` });
      return;
    }
    const parsed = sinceQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid since parameter' });
      return;
    }
    // On serverless Vercel (no background setInterval), advance 1 live ball on poll if >= 2.2s elapsed
    if (process.env.VERCEL === '1' && req.query.tick === '1') {
      const elapsed = Date.now() - new Date(match.updatedAt).getTime();
      if (elapsed >= 2200) {
        if (matchId === 'demo') {
          await simulator.tick();
        } else if (customMatches?.has(matchId) && match.status === 'live') {
          await customMatches.tick(matchId);
        }
        match = (await repo.getMatch(matchId)) ?? match;
      }
    }
    const balls = await repo.getBallsSince(matchId, parsed.data.since);
    const cycleBalls = await repo.getBallsForCycle(matchId, match.currentCycle);
    const scorecard = computeScorecard(match, cycleBalls);
    res.json({
      balls,
      scorecard,
      winProbability: estimateWinProbability(scorecard),
      lastSeq: match.lastSeq,
    });
  });

  // ---- Predictions ----
  app.post('/api/matches/:id/predictions', async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) return;
    const matchId = String(req.params.id);
    const match = await repo.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: `Match '${matchId}' not found` });
      return;
    }

    const parsed = predictionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid prediction' });
      return;
    }

    const { innings, over, bucket } = parsed.data;
    if (over > match.oversLimit) {
      res.status(400).json({ error: `over must be between 1 and ${match.oversLimit}` });
      return;
    }

    // Determine exact next predictable over
    const cycleBalls = await repo.getBallsForCycle(matchId, match.currentCycle);
    const sc = computeScorecard(match, cycleBalls);
    if (innings < match.currentInnings) {
      res.status(409).json({ error: 'Predictions for that innings are locked' });
      return;
    }
    const startedBalls = await repo.countBallsInOver(matchId, match.currentCycle, innings as 1 | 2, over);
    if (startedBalls > 0) {
      res.status(409).json({ error: `Over ${over} already started; prediction is locked` });
      return;
    }
    if (!sc.predictionWindow.open || innings !== sc.predictionWindow.innings || over !== sc.predictionWindow.nextOver) {
      res.status(409).json({
        error: `Only the next over (innings ${sc.predictionWindow.innings}, over ${sc.predictionWindow.nextOver ?? 'N/A'}) can be predicted right now`,
      });
      return;
    }

    try {
      const prediction = await repo.createPrediction({
        userId: user.id,
        matchId,
        cycle: match.currentCycle,
        innings: innings as 1 | 2,
        over,
        bucket,
      });
      res.status(201).json({ prediction });
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        res.status(409).json({ error: 'You already predicted this over' });
        return;
      }
      throw err;
    }
  });

  app.get('/api/matches/:id/predictions/me', async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) return;
    const matchId = String(req.params.id);
    const match = await repo.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const predictions = await repo.getUserPredictions(matchId, user.id, match.currentCycle);
    const history = await repo.getUserPredictions(matchId, user.id);
    res.json({ predictions, history });
  });

  // ---- Leaderboard ----
  app.get('/api/matches/:id/leaderboard', async (req, res) => {
    const matchId = String(req.params.id);
    const match = await repo.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const leaderboard = await repo.getLeaderboard(matchId, 50);
    res.json({ leaderboard });
  });

  // ---- Chat ----
  app.get('/api/matches/:id/chat', async (req, res) => {
    const matchId = String(req.params.id);
    const match = await repo.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const messages = await repo.getChatMessages(matchId, 50);
    res.json({ messages });
  });

  app.post('/api/matches/:id/chat', async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) return;
    const matchId = String(req.params.id);
    const match = await repo.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }

    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid chat message' });
      return;
    }

    // Rate limit: 5 messages per 10 s per user
    const rl = chatLimiter.check(`${matchId}:${user.id}`);
    if (!rl.allowed) {
      res.status(429).setHeader('Retry-After', String(rl.retryAfterSeconds)).json({
        error: 'Rate limit exceeded: max 5 messages per 10 seconds',
        retryAfterSeconds: rl.retryAfterSeconds,
      });
      return;
    }

    // Two-layer moderation: EN/HI/TA blocklist + optional LLM (1.5s timeout)
    const mod = await aiService.moderateChat(parsed.data.text);
    if (!mod.allowed) {
      res.status(422).json({ error: mod.reason ?? 'Message blocked by moderation', flagged: true, layer: mod.layer });
      return;
    }

    // Escape output on store & render (defense in depth!)
    const safeText = escapeHtml(parsed.data.text);
    const message = await repo.saveChatMessage({
      matchId,
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      text: safeText,
    });

    wsHub.broadcastEvent(matchId, { type: 'chat', message });
    res.status(201).json({ message });
  });

  // ---- Ask the match ----
  app.post('/api/matches/:id/ask', async (req, res) => {
    const matchId = String(req.params.id);
    const match = await repo.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: 'Match not found' });
      return;
    }
    const parsed = askSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Question is required' });
      return;
    }
    const cycleBalls = await repo.getBallsForCycle(matchId, match.currentCycle);
    const scorecard = computeScorecard(match, cycleBalls);
    const result = await aiService.askMatch(parsed.data.question, scorecard, cycleBalls);
    res.json({ answer: result.answer, source: result.source, intent: result.intent });
  });

  // ---- Emoji reactions (exciting live feature) ----
  app.post('/api/matches/:id/reactions', async (req, res) => {
    const matchId = String(req.params.id);
    const parsed = reactionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid emoji reaction' });
      return;
    }
    wsHub.broadcastEvent(matchId, { type: 'reaction', emoji: parsed.data.emoji, ts: Date.now() });
    res.status(202).json({ ok: true });
  });

  // ---- Admin-only simulate ----
  app.post('/api/matches/:id/simulate', async (req, res) => {
    const user = await requireAuth(req, res);
    if (!user) return;
    if (user.role !== 'admin') {
      res.status(403).json({ error: 'Forbidden: admin role required' });
      return;
    }
    const countRaw = Number((req.body as { count?: unknown })?.count ?? 1);
    const count = Number.isInteger(countRaw) ? Math.max(1, Math.min(20, countRaw)) : 1;
    const steps = [];
    for (let i = 0; i < count; i++) {
      steps.push(await simulator.tick());
    }
    const last = steps[steps.length - 1];
    res.json({ simulatedCount: steps.length, ball: last.ball, scorecard: last.scorecard });
  });

  // ---- 404 for unknown API routes ----
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // ---- Static UI (one origin: /, /judge, assets, PWA) ----
  app.get('/judge', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.sendFile(path.join(publicDir, 'judge.html'));
  });
  app.use(express.static(publicDir, { extensions: ['html'], maxAge: 0, etag: true }));
  app.get('/{*splat}', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  // ---- Global error handler ----
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[api] Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
