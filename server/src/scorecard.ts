import type {
  BallRecord,
  BatterStats,
  BowlerStats,
  Bucket,
  FallOfWicket,
  InningsScorecard,
  MatchPhase,
  MatchRecord,
  MatchScorecard,
  OverSummary,
} from './types.js';
import { findTeamByName, getArchetypeById } from './simulator/world-teams.js';

export const BUCKETS: readonly Bucket[] = ['0-5', '6-10', '11+'] as const;

export function runsToBucket(runs: number): Bucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(predicted: Bucket, actual: Bucket): number {
  const p = BUCKETS.indexOf(predicted);
  const a = BUCKETS.indexOf(actual);
  if (p === -1 || a === -1) return 0;
  const dist = Math.abs(p - a);
  if (dist === 0) return 10;
  if (dist === 1) return 3;
  return 0;
}

/**
 * Simple documented win-probability estimate (labelled "estimate" in UI).
 * - Innings 1: scales around projected par score (11 RPO for 4-over demo / 8.5 RPO for 20-over).
 * - Innings 2: logistic curve comparing current chase rate vs required rate + wickets in hand.
 */
export function estimateWinProbability(sc: Pick<MatchScorecard, 'currentInnings' | 'oversLimit' | 'runs' | 'wickets' | 'legalBalls' | 'target' | 'requiredRuns' | 'remainingBalls'>): {
  teamAPct: number;
  teamBPct: number;
  formula: string;
} {
  if (sc.currentInnings === 1) {
    const parRpo = sc.oversLimit <= 6 ? 10.5 : 8.5;
    const crr = sc.legalBalls > 0 ? (sc.runs * 6) / sc.legalBalls : parRpo;
    const z = (crr - parRpo) * 0.25 - sc.wickets * 0.14;
    const pA = Math.round(Math.max(15, Math.min(85, 100 / (1 + Math.exp(-z)))));
    return { teamAPct: pA, teamBPct: 100 - pA, formula: 'sigmoid((CRR - par) * 0.25 - wickets * 0.14)' };
  }

  if (sc.target !== null && sc.runs >= sc.target) {
    return { teamAPct: 0, teamBPct: 100, formula: 'target reached' };
  }
  if ((sc.remainingBalls ?? 0) === 0 || sc.wickets >= 10) {
    return { teamAPct: 100, teamBPct: 0, formula: 'innings finished short of target' };
  }

  const req = sc.requiredRuns ?? 0;
  const rem = Math.max(1, sc.remainingBalls ?? 1);
  const rrr = (req * 6) / rem;
  const baseline = sc.oversLimit <= 6 ? 11 : 8.5;
  const wktsFactor = (10 - sc.wickets) * 0.18;
  const z = (baseline - rrr) * 0.22 + wktsFactor - 1.1;
  const pB = Math.round(Math.max(5, Math.min(95, 100 / (1 + Math.exp(-z)))));
  return { teamAPct: 100 - pB, teamBPct: pB, formula: 'sigmoid((par - RRR) * 0.22 + wktsLeft * 0.18 - 1.1)' };
}

export function formatOvers(legalBalls: number): string {
  const safe = Math.max(0, Math.floor(legalBalls));
  return `${Math.floor(safe / 6)}.${safe % 6}`;
}

export function calcRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

export function formatBallChip(ball: BallRecord): string {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return ball.runs > 1 ? `${ball.runs - 1}wd` : 'Wd';
  if (ball.extraType === 'noball') return ball.batterRuns > 0 ? `${ball.batterRuns}nb` : 'Nb';
  if (ball.extraType === 'bye') return `${ball.runs}b`;
  if (ball.extraType === 'legbye') return `${ball.runs}lb`;
  return String(ball.runs);
}

function computeInnings(
  balls: BallRecord[],
  team: string,
  teamShort: string,
  oversLimit: number
): InningsScorecard {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let fours = 0;
  let sixes = 0;
  let dots = 0;
  const extras = { total: 0, wides: 0, noballs: 0, byes: 0, legbyes: 0 };

  const batters = new Map<string, BatterStats>();
  const bowlers = new Map<string, BowlerStats>();
  const overs = new Map<number, OverSummary>();
  const fallOfWickets: FallOfWicket[] = [];

  const getBatter = (name: string): BatterStats => {
    let b = batters.get(name);
    if (!b) {
      b = { name, runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: 0, out: false, dismissal: 'not out' };
      batters.set(name, b);
    }
    return b;
  };

  const getBowler = (name: string): BowlerStats => {
    let bw = bowlers.get(name);
    if (!bw) {
      bw = { name, legalBalls: 0, overs: '0.0', runs: 0, wickets: 0, dots: 0, wides: 0, noballs: 0, economy: 0 };
      bowlers.set(name, bw);
    }
    return bw;
  };

  for (const ball of balls) {
    runs += ball.runs;
    if (ball.legalBall) legalBalls += 1;

    if (ball.extras > 0) {
      extras.total += ball.extras;
      if (ball.extraType === 'wide') extras.wides += ball.extras;
      else if (ball.extraType === 'noball') extras.noballs += ball.extras;
      else if (ball.extraType === 'bye') extras.byes += ball.extras;
      else if (ball.extraType === 'legbye') extras.legbyes += ball.extras;
    }

    // Batter stats: wides do not count as balls faced; no-balls do
    const batter = getBatter(ball.batter);
    if (ball.extraType !== 'wide') batter.balls += 1;
    batter.runs += ball.batterRuns;
    if (ball.batterRuns === 4) {
      batter.fours += 1;
      fours += 1;
    } else if (ball.batterRuns === 6) {
      batter.sixes += 1;
      sixes += 1;
    }
    if (ball.legalBall && ball.runs === 0 && !ball.isWicket) dots += 1;

    // Ensure non-striker appears in batting table even before facing a ball
    getBatter(ball.nonStriker);

    // Bowler stats: byes and leg-byes are NOT charged to the bowler
    const bowler = getBowler(ball.bowler);
    if (ball.legalBall) bowler.legalBalls += 1;
    const chargedRuns = ball.extraType === 'bye' || ball.extraType === 'legbye' ? 0 : ball.runs;
    bowler.runs += chargedRuns;
    if (ball.extraType === 'wide') bowler.wides += ball.extras;
    if (ball.extraType === 'noball') bowler.noballs += ball.extras;
    if (ball.legalBall && chargedRuns === 0) bowler.dots += 1;

    if (ball.isWicket) {
      wickets += 1;
      const outName = ball.dismissedBatter ?? ball.batter;
      const outBatter = getBatter(outName);
      outBatter.out = true;
      switch (ball.wicketType) {
        case 'bowled':
          outBatter.dismissal = `b ${ball.bowler}`;
          break;
        case 'lbw':
          outBatter.dismissal = `lbw b ${ball.bowler}`;
          break;
        case 'stumped':
          outBatter.dismissal = `st wk b ${ball.bowler}`;
          break;
        case 'runout':
          outBatter.dismissal = 'run out';
          break;
        default:
          outBatter.dismissal = `c fielder b ${ball.bowler}`;
      }
      // Run-outs are never credited to the bowler
      if (ball.wicketType !== 'runout') {
        bowler.wickets += 1;
      }
      fallOfWickets.push({
        wicket: wickets,
        score: runs,
        batter: outName,
        over: formatOvers(legalBalls),
      });
    }

    let overRow = overs.get(ball.over);
    if (!overRow) {
      overRow = { over: ball.over, runs: 0, wickets: 0, legalBalls: 0, completed: false, bucket: '0-5', balls: [] };
      overs.set(ball.over, overRow);
    }
    overRow.runs += ball.runs;
    if (ball.isWicket) overRow.wickets += 1;
    if (ball.legalBall) overRow.legalBalls += 1;
    overRow.balls.push(formatBallChip(ball));
  }

  const batting = [...batters.values()].map((b) => ({
    ...b,
    strikeRate: b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(1)) : 0,
  }));

  const bowling = [...bowlers.values()].map((bw) => ({
    ...bw,
    overs: formatOvers(bw.legalBalls),
    economy: bw.legalBalls > 0 ? Number(((bw.runs * 6) / bw.legalBalls).toFixed(2)) : 0,
  }));

  const oversSummary = [...overs.values()]
    .sort((a, b) => a.over - b.over)
    .map((o) => ({
      ...o,
      completed: o.legalBalls >= 6,
      bucket: runsToBucket(o.runs),
    }));

  const isAllOut = wickets >= 10;
  const completed = isAllOut || legalBalls >= oversLimit * 6;
  const oversStr = formatOvers(legalBalls);

  return {
    team,
    teamShort,
    runs,
    wickets,
    legalBalls,
    overs: oversStr,
    runRate: calcRunRate(runs, legalBalls),
    fours,
    sixes,
    dots,
    extras,
    batting,
    bowling,
    fallOfWickets,
    oversSummary,
    isAllOut,
    completed,
    scoreLine: `${runs}/${wickets} (${oversStr})`,
  };
}

/**
 * Pure function: computes the complete MatchScorecard solely from persisted balls.
 * Never mutates inputs, never touches DB, never reads system clock.
 */
export function computeScorecard(match: MatchRecord, cycleBalls: BallRecord[]): MatchScorecard {
  const ordered = [...cycleBalls].sort((a, b) => a.seq - b.seq);
  const inn1Balls = ordered.filter((b) => b.innings === 1);
  const inn2Balls = ordered.filter((b) => b.innings === 2);

  const inn1 = computeInnings(inn1Balls, match.teamA, match.teamAShort, match.oversLimit);
  const inn2 = computeInnings(inn2Balls, match.teamB, match.teamBShort, match.oversLimit);

  // Active innings derives from match state or falls back to innings 2 if balls exist there
  const currentInnings: 1 | 2 = inn2Balls.length > 0 || match.currentInnings === 2 ? 2 : 1;
  const active = currentInnings === 2 ? inn2 : inn1;
  const activeBalls = currentInnings === 2 ? inn2Balls : inn1Balls;

  const target = currentInnings === 2 ? inn1.runs + 1 : null;
  let requiredRuns: number | null = null;
  let remainingBalls: number | null = null;
  let requiredRunRate: number | null = null;
  let equationText = `${match.teamA} batting · ${match.oversLimit}-over innings`;

  if (currentInnings === 2 && target !== null) {
    requiredRuns = Math.max(0, target - inn2.runs);
    remainingBalls = Math.max(0, match.oversLimit * 6 - inn2.legalBalls);
    requiredRunRate = remainingBalls > 0 ? calcRunRate(requiredRuns, remainingBalls) : 0;

    if (inn2.runs >= target) {
      const wktsLeft = 10 - inn2.wickets;
      equationText = `${match.teamB} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
    } else if (remainingBalls === 0 || inn2.isAllOut) {
      equationText =
        inn2.runs === inn1.runs
          ? 'Match tied!'
          : `${match.teamA} won by ${inn1.runs - inn2.runs} run${inn1.runs - inn2.runs === 1 ? '' : 's'}`;
    } else {
      equationText = `${match.teamB} need ${requiredRuns} off ${remainingBalls} ball${remainingBalls === 1 ? '' : 's'} (RRR ${requiredRunRate.toFixed(2)})`;
    }
  }

  const maxStartedOver = activeBalls.reduce((max, b) => Math.max(max, b.over), 0);
  const nextPredictableOver = maxStartedOver + 1;
  const predictionOpen =
    match.status === 'live' && !active.completed && nextPredictableOver <= match.oversLimit;

  const lastBall = activeBalls.length > 0 ? activeBalls[activeBalls.length - 1] : null;
  const onStrike = lastBall ? active.batting.find((b) => b.name === lastBall.batter && !b.out) ?? null : null;
  const nonStriker = lastBall ? active.batting.find((b) => b.name === lastBall.nonStriker && !b.out) ?? null : null;
  const currentBowler = lastBall ? active.bowling.find((bw) => bw.name === lastBall.bowler) ?? null : null;
  const recentOver = active.oversSummary.length > 0 ? active.oversSummary[active.oversSummary.length - 1] : null;

  const teamAInfo = findTeamByName(match.teamA);
  const teamBInfo = findTeamByName(match.teamB);
  const archInfo = getArchetypeById(lastBall?.matchArchetype ?? ordered[0]?.matchArchetype);
  const activeOverNum = Math.floor(active.legalBalls / 6) + 1;
  const currentPhase: MatchPhase =
    match.oversLimit >= 12
      ? (activeOverNum <= 6 ? 'Powerplay' : activeOverNum <= 15 ? 'Middle Overs' : 'Death Overs')
      : (activeOverNum === 1 ? 'Powerplay' : activeOverNum >= match.oversLimit ? 'Death Overs' : 'Middle Overs');
  const freeHitActive = lastBall?.extraType === 'noball';
  const drsReviewsUsed = ordered.filter((b) => Boolean(b.drs)).length;

  // Detect live hat-trick ball (same bowler took wickets on last 2 deliveries)
  let hatTrickBall = false;
  if (activeBalls.length >= 2) {
    const a = activeBalls[activeBalls.length - 2];
    const b = activeBalls[activeBalls.length - 1];
    if (a.isWicket && b.isWicket && a.bowler === b.bowler && a.wicketType !== 'runout' && b.wicketType !== 'runout') {
      hatTrickBall = true;
    }
  }

  return {
    matchId: match.id,
    title: match.title,
    shortTitle: match.shortTitle,
    venue: match.venue,
    status: match.status,
    cycle: match.currentCycle,
    currentInnings,
    oversLimit: match.oversLimit,
    lastSeq: match.lastSeq,
    target,
    requiredRuns,
    remainingBalls,
    requiredRunRate,
    equationText: match.resultText ?? equationText,
    resultText: match.resultText,
    battingTeam: active.team,
    battingTeamShort: active.teamShort,
    bowlingTeam: currentInnings === 2 ? match.teamA : match.teamB,
    bowlingTeamShort: currentInnings === 2 ? match.teamAShort : match.teamBShort,
    runs: active.runs,
    wickets: active.wickets,
    legalBalls: active.legalBalls,
    overs: active.overs,
    runRate: active.runRate,
    scoreLine: active.scoreLine,
    onStrike,
    nonStriker,
    currentBowler,
    recentOver,
    predictionWindow: {
      innings: currentInnings,
      nextOver: predictionOpen ? nextPredictableOver : null,
      lockedThroughOver: maxStartedOver,
      open: predictionOpen,
    },
    innings: [inn1, inn2],
    meta: {
      archetype: archInfo.id,
      archetypeLabel: archInfo.label,
      pitchType: lastBall?.pitchType ?? archInfo.pitchType,
      weather: archInfo.weather,
      teamAColor: teamAInfo.color,
      teamBColor: teamBInfo.color,
      teamACountry: teamAInfo.country,
      teamBCountry: teamBInfo.country,
      currentPhase,
      freeHitActive,
      hatTrickBall,
      drsReviewsUsed,
    },
  };
}
