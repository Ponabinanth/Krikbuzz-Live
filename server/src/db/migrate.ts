import { loadConfig } from '../config.js';
import { PostgresMatchRepository } from './postgres.js';

async function main() {
  const config = loadConfig();
  const repo = new PostgresMatchRepository(config.DATABASE_URL);
  try {
    await repo.init();
    console.log('[migrate] PostgreSQL schema applied and demo match seeded.');
  } finally {
    await repo.close();
  }
}

main().catch((err) => {
  console.error('[migrate] Failed:', err);
  process.exit(1);
});
