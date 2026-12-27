import type { IncomingMessage, ServerResponse } from 'node:http';
import { AiService } from './ai.js';
import { createExpressApp } from './app.js';
import { hashPassword } from './auth.js';
import { loadConfig } from './config.js';
import { InMemoryMatchRepository } from './db/memory.js';
import { PostgresMatchRepository } from './db/postgres.js';
import type { MatchRepository } from './db/repository.js';
import { CustomMatchManager } from './simulator/custom-runner.js';
import { DemoSimulator } from './simulator/engine.js';
import { MatchWebSocketHub } from './ws/hub.js';

type ExpressHandler = (req: IncomingMessage, res: ServerResponse) => void;

let cachedHandler: Promise<ExpressHandler> | null = null;

async function initVercelApp(): Promise<ExpressHandler> {
  const config = loadConfig({
    DEMO_SIMULATOR_ENABLED: 'false', // Vercel serverless functions must not run background setInterval
  });

  let repo: MatchRepository;
  let dbMode: 'postgres' | 'memory' = 'memory';

  if (config.DATABASE_URL.trim() && !config.USE_MEMORY_DB) {
    const pgRepo = new PostgresMatchRepository(config.DATABASE_URL);
    try {
      await pgRepo.init();
      repo = pgRepo;
      dbMode = 'postgres';
    } catch (err) {
      await pgRepo.close().catch(() => {});
      console.warn('[vercel] DATABASE_URL unreachable; falling back to in-memory repository.', (err as Error).message);
      repo = new InMemoryMatchRepository();
      await repo.init();
      dbMode = 'memory';
    }
  } else {
    repo = new InMemoryMatchRepository();
    await repo.init();
    dbMode = 'memory';
  }

  // Seed admin user from env vars
  const existingAdmin = await repo.getUserByEmail(config.ADMIN_EMAIL);
  if (!existingAdmin) {
    await repo.createUser({
      email: config.ADMIN_EMAIL,
      name: config.ADMIN_NAME,
      passwordHash: hashPassword(config.ADMIN_PASSWORD),
      role: 'admin',
    });
  }

  const aiService = new AiService(config);
  const wsHub = new MatchWebSocketHub({ repo });
  const simulator = new DemoSimulator(repo, config.BALL_INTERVAL_MS, {
    onBallSaved: () => {},
    onEvent: () => {},
    aiService,
  });
  const customMatches = new CustomMatchManager(repo, () => {}, () => {}, aiService);

  // Seed 6 lively opening balls so Vercel loads immediately with rich scorecard & charts
  const demo = await repo.getMatch('demo');
  if (demo && demo.lastSeq === 0) {
    for (let i = 0; i < 6; i++) {
      await simulator.tick();
    }
  }

  const app = createExpressApp({
    repo,
    wsHub,
    simulator,
    customMatches,
    aiService,
    config,
    dbMode,
  });

  return app as unknown as ExpressHandler;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!cachedHandler) {
    cachedHandler = initVercelApp().catch((err) => {
      cachedHandler = null;
      throw err;
    });
  }
  const expressApp = await cachedHandler;
  expressApp(req, res);
}
