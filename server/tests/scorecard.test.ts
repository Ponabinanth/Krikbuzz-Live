import { describe, expect, it } from 'vitest';
import { InMemoryMatchRepository } from '../src/db/memory.js';
import { calcRunRate, computeScorecard, formatOvers, runsToBucket } from '../src/scorecard.js';
import { DemoSimulator } from '../src/simulator/engine.js';
import { CHARGERS_SQUAD, MARINERS_SQUAD } from '../src/simulator/script.js';
import { MATCH_ARCHETYPES, pickCycleConfig, WORLD_TEAMS } from '../src/simulator/world-teams.js';
import type { BallRecord, MatchRecord } from '../src/types.js';

describe('scorecard pure function', () => {
  it('formats overs using legal balls only', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(5)).toBe('0.5');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(23)).toBe('3.5');
    expect(formatOvers(24)).toBe('4.0');
  });

  it('computes run rate from legal balls', () => {
    expect(calcRunRate(0, 0)).toBe(0);
    expect(calcRunRate(12, 6)).toBe(12);
    expect(calcRunRate(46, 24)).toBe(11.5);
  });

  it('maps over totals (including extras) to buckets', () => {
    expect(runsToBucket(0)).toBe('0-5');
    expect(runsToBucket(5)).toBe('0-5');
    expect(runsToBucket(6)).toBe('6-10');
    expect(runsToBucket(10)).toBe('6-10');
    expect(runsToBucket(11)).toBe('11+');
  });

  it('handles wides, no-balls, byes, and run-outs accurately without mutating inputs', () => {
    const match: MatchRecord = {
      id: 'demo',
      title: 'Test Match',
      shortTitle: 'CHC vs MMM',
      venue: 'Marina Lights Arena',
      oversLimit: 4,
      teamA: CHARGERS_SQUAD.team,
      teamAShort: CHARGERS_SQUAD.short,
      teamB: MARINERS_SQUAD.team,
      teamBShort: MARINERS_SQUAD.short,
      status: 'live',
      currentCycle: 1,
      currentInnings: 1,
      target: null,
      lastSeq: 6,
      resultText: null,
      createdAt: '2026-12-27T00:00:00.000Z',
      updatedAt: '2026-12-27T00:00:00.000Z',
    };

    const balls: BallRecord[] = [
      { matchId: 'demo', seq: 1, cycle: 1, innings: 1, over: 1, ballInOver: 1, ballLabel: '0.1', legalBall: true, batter: 'Karthik Vel', nonStriker: 'Arun Prakash', bowler: 'Nikhil Sawant', runs: 4, batterRuns: 4, extras: 0, extraType: null, isWicket: false, wicketType: null, dismissedBatter: null, createdAt: '2026-12-27T00:00:01.000Z' },
      { matchId: 'demo', seq: 2, cycle: 1, innings: 1, over: 1, ballInOver: 1, ballLabel: '0.1', legalBall: false, batter: 'Karthik Vel', nonStriker: 'Arun Prakash', bowler: 'Nikhil Sawant', runs: 1, batterRuns: 0, extras: 1, extraType: 'wide', isWicket: false, wicketType: null, dismissedBatter: null, createdAt: '2026-12-27T00:00:02.000Z' },
      { matchId: 'demo', seq: 3, cycle: 1, innings: 1, over: 1, ballInOver: 1, ballLabel: '0.1', legalBall: false, batter: 'Karthik Vel', nonStriker: 'Arun Prakash', bowler: 'Nikhil Sawant', runs: 5, batterRuns: 4, extras: 1, extraType: 'noball', isWicket: false, wicketType: null, dismissedBatter: null, createdAt: '2026-12-27T00:00:03.000Z' },
      { matchId: 'demo', seq: 4, cycle: 1, innings: 1, over: 1, ballInOver: 2, ballLabel: '0.2', legalBall: true, batter: 'Karthik Vel', nonStriker: 'Arun Prakash', bowler: 'Nikhil Sawant', runs: 2, batterRuns: 0, extras: 2, extraType: 'bye', isWicket: false, wicketType: null, dismissedBatter: null, createdAt: '2026-12-27T00:00:04.000Z' },
      { matchId: 'demo', seq: 5, cycle: 1, innings: 1, over: 1, ballInOver: 3, ballLabel: '0.3', legalBall: true, batter: 'Karthik Vel', nonStriker: 'Arun Prakash', bowler: 'Nikhil Sawant', runs: 0, batterRuns: 0, extras: 0, extraType: null, isWicket: true, wicketType: 'runout', dismissedBatter: 'Karthik Vel', createdAt: '2026-12-27T00:00:05.000Z' },
      { matchId: 'demo', seq: 6, cycle: 1, innings: 1, over: 1, ballInOver: 4, ballLabel: '0.4', legalBall: true, batter: 'Surya Nair', nonStriker: 'Arun Prakash', bowler: 'Nikhil Sawant', runs: 0, batterRuns: 0, extras: 0, extraType: null, isWicket: true, wicketType: 'bowled', dismissedBatter: 'Surya Nair', createdAt: '2026-12-27T00:00:06.000Z' },
    ];

    const frozen = JSON.stringify(balls);
    const sc = computeScorecard(match, balls);
    expect(JSON.stringify(balls)).toBe(frozen); // Pure: no mutation

    expect(sc.runs).toBe(12);
    expect(sc.wickets).toBe(2);
    expect(sc.legalBalls).toBe(4);
    expect(sc.overs).toBe('0.4');
    expect(sc.innings[0].extras).toEqual({ total: 4, wides: 1, noballs: 1, byes: 2, legbyes: 0 });

    const karthik = sc.innings[0].batting.find((b) => b.name === 'Karthik Vel')!;
    expect(karthik.runs).toBe(8);
    expect(karthik.balls).toBe(4); // 4 + noball + bye + runout; wide excluded

    const nikhil = sc.innings[0].bowling.find((bw) => bw.name === 'Nikhil Sawant')!;
    expect(nikhil.runs).toBe(10); // 12 total minus 2 byes
    expect(nikhil.wickets).toBe(1); // Run-out excluded; bowled credited
  });
});

describe('dynamic worldwide match engine (no repeating pattern)', () => {
  it('provides 12 fictional worldwide teams with 11 unique players each and 6 archetypes', () => {
    expect(WORLD_TEAMS.length).toBe(12);
    expect(MATCH_ARCHETYPES.length).toBe(6);
    for (const t of WORLD_TEAMS) {
      expect(t.players.length).toBe(11);
      expect(new Set(t.players).size).toBe(11);
    }
  });

  it('rotates teams and match archetypes across cycles with monotonic seq and live tech telemetry', async () => {
    const repo = new InMemoryMatchRepository();
    await repo.init();
    const sim = new DemoSimulator(repo, 2500, () => {});

    // Run cycle 1 until it finishes and loops into cycle 2
    let step = await sim.tick();
    const cycle1Title = step.match.title;
    const cycle1Arch = step.ball.matchArchetype;
    let sawSpeed = false;
    let sawFreeHitRule = true;
    let prevExtra: string | null = null;
    let guard = 0;

    while (!step.cycleLooped && guard < 120) {
      if (step.ball.speedKph && step.ball.deliveryType) sawSpeed = true;
      if (prevExtra === 'noball' && step.ball.isWicket && step.ball.wicketType !== 'runout') {
        sawFreeHitRule = false;
      }
      prevExtra = step.ball.extraType;
      step = await sim.tick();
      guard++;
    }

    expect(step.cycleLooped).toBe(true);
    expect(step.match.currentCycle).toBe(2);
    expect(step.ball.seq).toBeGreaterThan(10);
    expect(sawSpeed).toBe(true);
    expect(sawFreeHitRule).toBe(true);

    // Cycle 2 MUST differ from cycle 1 (different teams / archetype)
    expect(step.match.title).not.toBe(cycle1Title);
    expect(step.ball.matchArchetype).not.toBe(cycle1Arch);

    // Deterministic config picks never repeat immediately back-to-back
    const c3 = pickCycleConfig(3, WORLD_TEAMS[0].id, MATCH_ARCHETYPES[0].id);
    expect(c3.teamA.id).not.toBe(WORLD_TEAMS[0].id);
    expect(c3.archetype.id).not.toBe(MATCH_ARCHETYPES[0].id);
    expect(c3.teamA.id).not.toBe(c3.teamB.id);
  });
});
