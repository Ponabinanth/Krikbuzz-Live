import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { InMemoryMatchRepository } from '../src/db/memory.js';
import { startServer, type ServerHandle } from '../src/index.js';
import type { WsBallMessage } from '../src/types.js';

function openWs(url: string): Promise<{ ws: WebSocket; balls: WsBallMessage[] }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const balls: WsBallMessage[] = [];
    ws.on('message', (data) => {
      const msg = JSON.parse(data.toString()) as WsBallMessage;
      if (msg.type === 'ball') balls.push(msg);
    });
    ws.once('open', () => resolve({ ws, balls }));
    ws.once('error', reject);
  });
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for condition');
    }
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('Phase 1 HTTP & WebSocket replay contract', () => {
  let handle: ServerHandle;
  let baseUrl: string;
  let wsBase: string;

  beforeEach(async () => {
    const repo = new InMemoryMatchRepository();
    handle = await startServer(repo, {
      PORT: 0,
      DEMO_SIMULATOR_ENABLED: 'false',
    });
    baseUrl = `http://127.0.0.1:${handle.port}`;
    wsBase = `ws://127.0.0.1:${handle.port}/ws`;
  });

  afterEach(async () => {
    await handle.close();
  });

  it('serves /api/health, /api/matches, and /api/matches/demo/balls?since=', async () => {
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const health = (await healthRes.json()) as { status: string };
    expect(health.status).toBe('ok');

    const matchesRes = await fetch(`${baseUrl}/api/matches`);
    expect(matchesRes.status).toBe(200);
    const matchesData = (await matchesRes.json()) as { matches: Array<{ id: string }> };
    expect(matchesData.matches.some((m) => m.id === 'demo')).toBe(true);

    // Emit 5 balls
    for (let i = 0; i < 5; i++) {
      await handle.simulator.tick();
    }

    const ballsRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=2`);
    expect(ballsRes.status).toBe(200);
    const ballsData = (await ballsRes.json()) as { balls: Array<{ seq: number }> };
    expect(ballsData.balls.map((b) => b.seq)).toEqual([3, 4, 5]);

    const badRes = await fetch(`${baseUrl}/api/matches/demo/balls?since=-5`);
    expect(badRes.status).toBe(400);
  });

  it('omitted since sends live balls only; since=0 replays everything', async () => {
    await handle.simulator.tick(); // seq 1
    await handle.simulator.tick(); // seq 2

    const liveOnly = await openWs(`${wsBase}?matchId=demo`);
    const replayAll = await openWs(`${wsBase}?matchId=demo&since=0`);

    await waitFor(() => replayAll.balls.length === 2);
    expect(liveOnly.balls.length).toBe(0); // No stale balls!

    await handle.simulator.tick(); // seq 3
    await waitFor(() => liveOnly.balls.length === 1 && replayAll.balls.length === 3);

    expect(liveOnly.balls.map((b) => b.seq)).toEqual([3]);
    expect(replayAll.balls.map((b) => b.seq)).toEqual([1, 2, 3]);
    expect(replayAll.balls.slice(0, 2).every((b) => b.replayed === true)).toBe(true);
    expect(replayAll.balls[2].replayed).toBe(false);

    liveOnly.ws.close();
    replayAll.ws.close();
  });

  it('replays missed balls before live ones with zero gaps and zero duplicates (even under mid-replay writes)', async () => {
    // Seed 6 balls before reconnect
    for (let i = 0; i < 6; i++) {
      await handle.simulator.tick();
    }

    // Reconnect at since=2 while firing 2 live balls immediately after connecting
    const client = await openWs(`${wsBase}?matchId=demo&since=2`);
    const p1 = handle.simulator.tick(); // seq 7
    const p2 = handle.simulator.tick(); // seq 8
    await Promise.all([p1, p2]);

    await waitFor(() => client.balls.length === 6);
    const seqs = client.balls.map((b) => b.seq);
    expect(seqs).toEqual([3, 4, 5, 6, 7, 8]); // Strict ascending, no gaps, no dupes!
    expect(new Set(seqs).size).toBe(6);

    client.ws.close();
  });
});
