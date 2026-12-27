import http from 'node:http';
import { AiService } from './ai.js';
import { createExpressApp } from './app.js';
import { hashPassword } from './auth.js';
import { loadConfig, type AppConfig } from './config.js';
import { InMemoryMatchRepository } from './db/memory.js';
import { PostgresMatchRepository } from './db/postgres.js';
import type { MatchRepository } from './db/repository.js';
import { DemoSimulator } from './simulator/engine.js';
import { CustomMatchManager } from './simulator/custom-runner.js';
import { MatchWebSocketHub } from './ws/hub.js';

export interface ServerHandle {
  server: http.Server;
  wsHub: MatchWebSocketHub;
  simulator: DemoSimulator;
  customMatches: CustomMatchManager;
  repo: MatchRepository;
  dbMode: 'postgres' | 'memory';
  port: number;
  close(): Promise<void>;
}

async function resolveRepository(
  config: AppConfig,
  customRepo?: MatchRepository
): Promise<{ repo: MatchRepository; dbMode: 'postgres' | 'memory' }> {
  if (customRepo) {
    await customRepo.init();
    return { repo: customRepo, dbMode: customRepo instanceof PostgresMatchRepository ? 'postgres' : 'memory' };
  }

  if (config.USE_MEMORY_DB || !config.DATABASE_URL.trim()) {
    if (!config.DATABASE_URL.trim() && !config.USE_MEMORY_DB) {
      console.warn('[krikbuzz] No DATABASE_URL configured — running with in-memory repository. Attach PostgreSQL (e.g. Neon / Supabase / Render Postgres) for persistence.');
    }
    const mem = new InMemoryMatchRepository();
    await mem.init();
    return { repo: mem, dbMode: 'memory' };
  }

  const pgRepo = new PostgresMatchRepository(config.DATABASE_URL);
  try {
    await pgRepo.init();
    return { repo: pgRepo, dbMode: 'postgres' };
  } catch (err) {
    await pgRepo.close().catch(() => {});
    const code = (err as { code?: string })?.code;
    const isConnErr = code === 'ECONNREFUSED' || code === 'ENOTFOUND';
    if (isConnErr && /localhost|127\.0\.0\.1/i.test(config.DATABASE_URL)) {
      console.warn('[krikbuzz] Local PostgreSQL unreachable — falling back to in-memory repository.');
      const mem = new InMemoryMatchRepository();
      await mem.init();
      return { repo: mem, dbMode: 'memory' };
    }
    throw err;
  }
}

export async function startServer(
  customRepo?: MatchRepository,
  configOverrides: Partial<Record<keyof AppConfig, unknown>> = {}
): Promise<ServerHandle> {
  const config = loadConfig(configOverrides);
  const { repo, dbMode } = await resolveRepository(config, customRepo);

  // Seed admin user from env vars (idempotent, never exposed on public page!)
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
  const wsHub = new MatchWebSocketHub({
    repo,
    heartbeatMs: config.WS_HEARTBEAT_MS,
    maxBufferedBytes: config.WS_MAX_BUFFERED_BYTES,
  });

  const simulator = new DemoSimulator(repo, config.BALL_INTERVAL_MS, {
    onBallSaved: (ballMsg) => wsHub.broadcastBall(ballMsg),
    onEvent: (matchId, payload) => wsHub.broadcastEvent(matchId, payload),
    aiService,
  });

  const customMatches = new CustomMatchManager(
    repo,
    (ballMsg) => wsHub.broadcastBall(ballMsg),
    (matchId, payload) => wsHub.broadcastEvent(matchId, payload),
    aiService
  );

  const app = createExpressApp({ repo, wsHub, simulator, customMatches, aiService, config, dbMode });
  const server = http.createServer(app);
  wsHub.attach(server);

  await new Promise<void>((resolve) => server.listen(config.PORT, config.HOST, resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : config.PORT;

  if (config.DEMO_SIMULATOR_ENABLED) {
    // Seed 3 opening deliveries immediately if brand new so the UI opens lively
    const demo = await repo.getMatch('demo');
    if (demo && demo.lastSeq === 0) {
      for (let i = 0; i < 3; i++) await simulator.tick();
    }
    simulator.start();
  }

  return {
    server,
    wsHub,
    simulator,
    customMatches,
    repo,
    dbMode,
    port,
    async close() {
      simulator.stop();
      customMatches.stopAll();
      await wsHub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await repo.close();
    },
  };
}

const isDirectRun = process.argv[1] && /index\.(ts|js)$/.test(process.argv[1]);
if (isDirectRun) {
  startServer()
    .then((handle) => {
      console.log(`[krikbuzz] Live at http://localhost:${handle.port} (db=${handle.dbMode}, judge=http://localhost:${handle.port}/judge)`);
      const shutdown = async () => {
        await handle.close();
        process.exit(0);
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('[krikbuzz] Startup failed:', err);
      process.exit(1);
    });
}
