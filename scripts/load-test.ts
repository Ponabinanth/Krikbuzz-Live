/**
 * 50-client WebSocket load & latency test.
 * Usage:
 *   npm run load:test
 *   BASE_URL=http://localhost:3000 npm run load:test
 */
import { WebSocket } from 'ws';
import { InMemoryMatchRepository } from '../server/src/db/memory.js';
import { startServer } from '../server/src/index.js';

const CLIENT_COUNT = 50;
const BALLS_TO_WAIT = 3;

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function main() {
  let targetBase = process.env.BASE_URL;
  let localHandle = null;

  if (!targetBase) {
    localHandle = await startServer(new InMemoryMatchRepository(), {
      PORT: 0,
      DEMO_SIMULATOR_ENABLED: 'false',
    });
    targetBase = `http://127.0.0.1:${localHandle.port}`;
  }

  const wsUrl = targetBase.replace(/^http/, 'ws') + '/ws?matchId=demo';
  const clients: Array<{ ws: WebSocket; seqs: number[]; delays: number[]; sentTimes: Map<number, number> }> = [];

  await Promise.all(
    Array.from({ length: CLIENT_COUNT }, () =>
      new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(wsUrl);
        const rec = { ws, seqs: [] as number[], delays: [] as number[], sentTimes: new Map<number, number>() };
        clients.push(rec);
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString()) as { type: string; seq?: number; timestamp?: string };
          if (msg.type === 'ball' && typeof msg.seq === 'number') {
            rec.seqs.push(msg.seq);
            const now = Date.now();
            const origin = msg.timestamp ? new Date(msg.timestamp).getTime() : now;
            rec.delays.push(Math.max(0, now - origin));
          }
        });
        ws.once('open', () => resolve());
        ws.once('error', reject);
      })
    )
  );

  // Trigger BALLS_TO_WAIT balls directly if self-hosted; otherwise wait for live stream
  if (localHandle) {
    for (let i = 0; i < BALLS_TO_WAIT; i++) {
      await localHandle.simulator.tick();
      await new Promise((r) => setTimeout(r, 120));
    }
  } else {
    const start = Date.now();
    while (clients.some((c) => c.seqs.length < BALLS_TO_WAIT)) {
      if (Date.now() - start > 15_000) break;
      await new Promise((r) => setTimeout(r, 50));
    }
  }

  await new Promise((r) => setTimeout(r, 250));

  let missedBalls = 0;
  let duplicates = 0;
  const allDelays: number[] = [];
  const expectedSeqs = new Set<number>();
  for (const c of clients) for (const s of c.seqs) expectedSeqs.add(s);

  for (const c of clients) {
    const unique = new Set(c.seqs);
    duplicates += c.seqs.length - unique.size;
    for (const s of expectedSeqs) {
      if (!unique.has(s)) missedBalls += 1;
    }
    allDelays.push(...c.delays);
    c.ws.close();
  }

  const p95 = percentile(allDelays, 95);
  const max = allDelays.length > 0 ? Math.max(...allDelays) : 0;

  console.log(
    JSON.stringify(
      {
        target: targetBase,
        clients: CLIENT_COUNT,
        ballsObserved: expectedSeqs.size,
        missedBalls,
        duplicates,
        p95DelayMs: p95,
        maxDelayMs: max,
        passUnder1s: missedBalls === 0 && duplicates === 0 && max < 1000,
      },
      null,
      2
    )
  );

  if (localHandle) await localHandle.close();
  if (missedBalls > 0 || duplicates > 0 || max >= 1000) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
