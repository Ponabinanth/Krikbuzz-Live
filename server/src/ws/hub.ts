import type { Server as HttpServer, IncomingMessage } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { MatchRepository } from '../db/repository.js';
import { computeScorecard } from '../scorecard.js';
import type { BallRecord, WsBallMessage } from '../types.js';

interface ClientMeta {
  ws: WebSocket;
  matchId: string;
  alive: boolean;
  replaying: boolean;
  liveBuffer: WsBallMessage[];
  lastSentSeq: number;
}

export interface WsHubOptions {
  repo: MatchRepository;
  heartbeatMs?: number;
  maxBufferedBytes?: number;
}

/**
 * WebSocket hub at /ws?matchId=<id>&since=<seq> (read-only, no login required).
 *
 * Replay guarantee (no gaps, no duplicates):
 * 1. Register client in match room with replaying=true and an empty liveBuffer
 *    BEFORE awaiting the database read.
 * 2. If `since` was provided (including `since=0`), load stored balls with seq > since
 *    ordered ASC and send them in order, updating lastSentSeq.
 * 3. If `since` was omitted, send live balls only.
 * 4. Drain liveBuffer sorted by seq ASC, skipping any seq <= lastSentSeq.
 * 5. Switch to live mode; drop slow consumers if bufferedAmount exceeds maxBufferedBytes.
 */
export class MatchWebSocketHub {
  private readonly wss: WebSocketServer;
  private readonly rooms = new Map<string, Set<ClientMeta>>();
  private readonly clients = new Set<ClientMeta>();
  private readonly heartbeatTimer: NodeJS.Timeout;
  private readonly maxBufferedBytes: number;

  constructor(private readonly options: WsHubOptions) {
    this.maxBufferedBytes = options.maxBufferedBytes ?? 1024 * 1024;
    this.wss = new WebSocketServer({ noServer: true });

    this.wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
      void this.onConnection(ws, req);
    });

    const heartbeatMs = options.heartbeatMs ?? 25000;
    this.heartbeatTimer = setInterval(() => {
      for (const client of this.clients) {
        if (!client.alive) {
          this.disconnect(client, 1001, 'Heartbeat timeout');
          continue;
        }
        client.alive = false;
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }
    }, heartbeatMs);
    this.heartbeatTimer.unref?.();
  }

  attach(server: HttpServer): void {
    server.on('upgrade', (req, socket, head) => {
      let url: URL;
      try {
        url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      } catch {
        socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
        socket.destroy();
        return;
      }

      if (url.pathname !== '/ws') {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wss.emit('connection', ws, req);
      });
    });
  }

  private async onConnection(ws: WebSocket, req: IncomingMessage): Promise<void> {
    const url = new URL(req.url ?? '/ws', `http://${req.headers.host ?? 'localhost'}`);
    const matchId = url.searchParams.get('matchId') || 'demo';
    const sinceParam = url.searchParams.get('since');

    let hasSince = false;
    let sinceSeq = 0;
    if (sinceParam !== null && sinceParam.trim() !== '') {
      const parsed = Number(sinceParam);
      if (Number.isInteger(parsed) && parsed >= 0) {
        hasSince = true;
        sinceSeq = parsed;
      }
    }

    // Step 1: Register and start buffering BEFORE any async DB read!
    const client: ClientMeta = {
      ws,
      matchId,
      alive: true,
      replaying: true,
      liveBuffer: [],
      lastSentSeq: hasSince ? sinceSeq : 0,
    };
    this.addClient(client);

    ws.on('pong', () => {
      client.alive = true;
    });
    ws.on('close', () => this.removeClient(client));
    ws.on('error', () => this.removeClient(client));

    try {
      const match = await this.options.repo.getMatch(matchId);
      if (!match) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'error', error: `Match '${matchId}' not found` }));
          ws.close(1008, 'Unknown match');
        }
        this.removeClient(client);
        return;
      }

      // Step 2: Replay stored balls if `since` was provided (since=0 replays everything)
      if (hasSince) {
        const missedBalls: BallRecord[] = await this.options.repo.getBallsSince(matchId, sinceSeq);
        const cycleBalls = await this.options.repo.getBallsForCycle(matchId, match.currentCycle);
        const latestScorecard = computeScorecard(match, cycleBalls);

        for (const ball of missedBalls) {
          if (ws.readyState !== WebSocket.OPEN) break;
          if (ball.seq <= client.lastSentSeq) continue;
          const payload: WsBallMessage = {
            type: 'ball',
            seq: ball.seq,
            matchId: ball.matchId,
            cycle: ball.cycle,
            innings: ball.innings,
            over: ball.over,
            ballInOver: ball.ballInOver,
            ballLabel: ball.ballLabel,
            legalBall: ball.legalBall,
            batter: ball.batter,
            nonStriker: ball.nonStriker,
            bowler: ball.bowler,
            runs: ball.runs,
            batterRuns: ball.batterRuns,
            extras: ball.extras,
            extraType: ball.extraType,
            isWicket: ball.isWicket,
            wicketType: ball.wicketType,
            dismissedBatter: ball.dismissedBatter,
            eventNote: ball.eventNote,
            replayed: true,
            timestamp: ball.createdAt,
            scorecard: latestScorecard,
          };
          this.sendRaw(client, JSON.stringify(payload));
          client.lastSentSeq = ball.seq;
        }
      } else {
        // Without `since`: send live balls only (track current lastSeq so no stale balls slip in)
        client.lastSentSeq = match.lastSeq;
      }

      // Step 3: Flush liveBuffer in strict seq order, deduplicating any already-sent seq
      const pending = client.liveBuffer;
      client.liveBuffer = [];
      client.replaying = false;

      pending.sort((a, b) => a.seq - b.seq);
      for (const msg of pending) {
        if (ws.readyState !== WebSocket.OPEN) break;
        if (msg.seq <= client.lastSentSeq) continue;
        this.sendRaw(client, JSON.stringify(msg));
        client.lastSentSeq = msg.seq;
      }
    } catch (err) {
      console.error('[ws] Replay failed:', err);
      client.replaying = false;
      this.disconnect(client, 1011, 'Replay error');
    }
  }

  broadcastBall(msg: WsBallMessage): number {
    const room = this.rooms.get(msg.matchId);
    if (!room || room.size === 0) return 0;

    const encoded = JSON.stringify(msg);
    let sent = 0;

    for (const client of room) {
      if (client.replaying) {
        client.liveBuffer.push(msg);
        sent++;
        continue;
      }
      if (msg.seq <= client.lastSentSeq) continue;
      if (this.sendRaw(client, encoded)) {
        client.lastSentSeq = msg.seq;
        sent++;
      }
    }
    return sent;
  }

  /**
   * Broadcasts non-ball realtime events: commentary, chat, leaderboard, innings_summary, reaction.
   */
  broadcastEvent(matchId: string, payload: Record<string, unknown>): number {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return 0;
    const encoded = JSON.stringify({ ...payload, matchId });
    let sent = 0;
    for (const client of room) {
      if (client.replaying) continue;
      if (this.sendRaw(client, encoded)) sent++;
    }
    return sent;
  }

  private sendRaw(client: ClientMeta, data: string): boolean {
    if (client.ws.readyState !== WebSocket.OPEN) return false;
    if (client.ws.bufferedAmount > this.maxBufferedBytes) {
      // Backpressure guard: drop slow consumer to protect live fan-out
      this.disconnect(client, 1008, 'Slow consumer');
      return false;
    }
    client.ws.send(data);
    return true;
  }

  private addClient(client: ClientMeta): void {
    this.clients.add(client);
    let room = this.rooms.get(client.matchId);
    if (!room) {
      room = new Set();
      this.rooms.set(client.matchId, room);
    }
    room.add(client);
  }

  private removeClient(client: ClientMeta): void {
    this.clients.delete(client);
    const room = this.rooms.get(client.matchId);
    if (room) {
      room.delete(client);
      if (room.size === 0) this.rooms.delete(client.matchId);
    }
  }

  private disconnect(client: ClientMeta, code: number, reason: string): void {
    this.removeClient(client);
    if (client.ws.readyState === WebSocket.OPEN || client.ws.readyState === WebSocket.CONNECTING) {
      client.ws.terminate();
      void code;
      void reason;
    }
  }

  getStats() {
    const rooms: Record<string, number> = {};
    for (const [id, set] of this.rooms.entries()) {
      rooms[id] = set.size;
    }
    return { totalClients: this.clients.size, rooms };
  }

  async close(): Promise<void> {
    clearInterval(this.heartbeatTimer);
    for (const client of [...this.clients]) {
      client.ws.close(1001, 'Server shutting down');
    }
    this.clients.clear();
    this.rooms.clear();
    await new Promise<void>((resolve) => this.wss.close(() => resolve()));
  }
}
