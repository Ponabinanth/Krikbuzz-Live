import type { AiService } from '../ai.js';
import { commentaryCacheKey } from '../ai.js';
import type { MatchRepository } from '../db/repository.js';
import { computeScorecard, runsToBucket, scorePrediction } from '../scorecard.js';
import type { BallRecord, MatchArchetype, MatchRecord, MatchScorecard, MatchStatePatch, WsBallMessage } from '../types.js';
import { findTeamByName, getArchetypeById, pickCycleConfig, sampleDelivery, type WorldTeam } from './world-teams.js';

function deriveLineup(battingTeam: WorldTeam, bowlingTeam: WorldTeam, inningsBalls: BallRecord[], impactSubUsed: boolean) {
  let strikerIdx = 0;
  let nonStrikerIdx = 1;
  let nextIdx = 2;
  let legalBalls = 0;
  let runs = 0;
  let wickets = 0;

  for (const b of inningsBalls) {
    runs += b.runs;
    if (b.legalBall) legalBalls += 1;

    if (b.isWicket) {
      wickets += 1;
      if (b.dismissedBatter === battingTeam.players[nonStrikerIdx]) {
        nonStrikerIdx = Math.min(nextIdx, battingTeam.players.length - 1);
      } else {
        strikerIdx = Math.min(nextIdx, battingTeam.players.length - 1);
      }
      nextIdx += 1;
    } else if (b.batterRuns % 2 === 1 || ((b.extraType === 'bye' || b.extraType === 'legbye') && b.runs % 2 === 1)) {
      [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
    }

    if (b.legalBall && legalBalls % 6 === 0) {
      [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
    }
  }

  const overNum = Math.floor(legalBalls / 6) + 1;
  const legalInOver = legalBalls % 6;
  const bowler = bowlingTeam.bowlers[(overNum - 1) % bowlingTeam.bowlers.length];
  const batterName =
    impactSubUsed && strikerIdx === 4 ? battingTeam.impactSub : battingTeam.players[strikerIdx];

  return {
    batter: batterName,
    nonStriker: battingTeam.players[nonStrikerIdx],
    bowler,
    overNum,
    legalBalls,
    legalInOver,
    runs,
    wickets,
  };
}

export interface SimulatorStepResult {
  ball: BallRecord;
  match: MatchRecord;
  scorecard: MatchScorecard;
  cycleLooped: boolean;
}

export interface SimulatorCallbacks {
  onBallSaved: (msg: WsBallMessage) => void;
  onEvent?: (matchId: string, payload: Record<string, unknown>) => void;
  aiService?: AiService;
}

/**
 * Dynamic Worldwide Match Simulator:
 * - Rotates through 12 fictional worldwide teams every cycle (never repeating back-to-back!)
 * - Picks varied match archetypes: high-scoring thriller, low-scoring grinder, collapse & comeback,
 *   last-ball nailbiter, dominant blowout, and tied classic finish!
 * - Enforces modern cricket rules & broadcast tech:
 *   Free Hit after No-Ball, Powerplay/Death Overs, DRS UltraEdge + Hawk-Eye reviews,
 *   Hat-Trick Ball detection, Impact Sub swap, Speed Gun (km/h), Six Distance (m),
 *   Exit Velocity, and Wagon Zone!
 */
export class DemoSimulator {
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;
  private readonly onBallSaved: (msg: WsBallMessage) => void;
  private readonly onEvent?: (matchId: string, payload: Record<string, unknown>) => void;
  private readonly aiService?: AiService;

  constructor(
    private readonly repo: MatchRepository,
    private readonly intervalMs: number,
    callbacks: ((msg: WsBallMessage) => void) | SimulatorCallbacks
  ) {
    if (typeof callbacks === 'function') {
      this.onBallSaved = callbacks;
    } else {
      this.onBallSaved = callbacks.onBallSaved;
      this.onEvent = callbacks.onEvent;
      this.aiService = callbacks.aiService;
    }
  }

  async tick(): Promise<SimulatorStepResult> {
    let cycleLooped = false;
    let completedOver: { cycle: number; innings: 1 | 2; over: number } | null = null;
    let endedInnings: 1 | 2 | null = null;

    const saved = await this.repo.saveNextBall('demo', (match, _nextSeq, existingCycleBalls) => {
      let activeCycle = match.currentCycle;
      let cycleBalls = existingCycleBalls;
      let patchExtra: MatchStatePatch = {};

      // Check whether the current cycle's match has finished
      const inn1BallsPrev = cycleBalls.filter((b) => b.innings === 1);
      const inn2BallsPrev = cycleBalls.filter((b) => b.innings === 2);
      const inn1LegalPrev = inn1BallsPrev.filter((b) => b.legalBall).length;
      const inn2LegalPrev = inn2BallsPrev.filter((b) => b.legalBall).length;
      const inn1RunsPrev = inn1BallsPrev.reduce((s, b) => s + b.runs, 0);
      const inn2RunsPrev = inn2BallsPrev.reduce((s, b) => s + b.runs, 0);
      const inn2WktsPrev = inn2BallsPrev.filter((b) => b.isWicket).length;
      const matchFinishedPrev =
        inn1LegalPrev >= match.oversLimit * 6 &&
        (inn2LegalPrev >= match.oversLimit * 6 || inn2WktsPrev >= 10 || inn2RunsPrev >= inn1RunsPrev + 1);

      let teamA: WorldTeam;
      let teamB: WorldTeam;
      let archetypeId: MatchArchetype;

      if (matchFinishedPrev || cycleBalls.length === 0) {
        const prevTeamAId = findTeamByName(match.teamA).id;
        const prevArchId = cycleBalls[0]?.matchArchetype;
        if (matchFinishedPrev) {
          activeCycle = match.currentCycle + 1;
          cycleBalls = [];
          cycleLooped = true;
        }
        const cfg = pickCycleConfig(activeCycle, prevTeamAId, prevArchId);
        teamA = cfg.teamA;
        teamB = cfg.teamB;
        archetypeId = cfg.archetype.id;
        patchExtra = {
          title: `${teamA.team} vs ${teamB.team}`,
          shortTitle: `${teamA.short} vs ${teamB.short}`,
          venue: teamA.venue,
          teamA: teamA.team,
          teamAShort: teamA.short,
          teamB: teamB.team,
          teamBShort: teamB.short,
        };
      } else {
        teamA = findTeamByName(match.teamA);
        teamB = findTeamByName(match.teamB);
        archetypeId = cycleBalls[0]?.matchArchetype ?? pickCycleConfig(activeCycle).archetype.id;
      }

      const archetype = getArchetypeById(archetypeId);
      const inn1Now = cycleBalls.filter((b) => b.innings === 1);
      const inn1Done = inn1Now.filter((b) => b.legalBall).length >= match.oversLimit * 6 || inn1Now.filter((b) => b.isWicket).length >= 10;
      const innings: 1 | 2 = inn1Done ? 2 : 1;
      const battingTeam = innings === 1 ? teamA : teamB;
      const bowlingTeam = innings === 1 ? teamB : teamA;
      const innBalls = cycleBalls.filter((b) => b.innings === innings);

      const impactSubAlreadyUsed = innBalls.some((b) => Boolean(b.impactSub));
      const lineup = deriveLineup(battingTeam, bowlingTeam, innBalls, impactSubAlreadyUsed);

      const lastBallInInn = innBalls.length > 0 ? innBalls[innBalls.length - 1] : null;
      const prevBallInInn = innBalls.length > 1 ? innBalls[innBalls.length - 2] : null;
      const isFreeHit = lastBallInInn?.extraType === 'noball';
      const isHatTrickBall = Boolean(
        lastBallInInn?.isWicket &&
        prevBallInInn?.isWicket &&
        lastBallInInn.bowler === prevBallInInn.bowler &&
        lastBallInInn.wicketType !== 'runout' &&
        prevBallInInn.wicketType !== 'runout'
      );

      const inn1Runs = inn1Now.reduce((s, b) => s + b.runs, 0);
      const legalBallsLeft = Math.max(0, match.oversLimit * 6 - lineup.legalBalls);
      const runsNeeded = innings === 2 ? Math.max(0, inn1Runs + 1 - lineup.runs) : null;

      const outcome = sampleDelivery({
        cycle: activeCycle,
        innings,
        over: lineup.overNum,
        oversLimit: match.oversLimit,
        deliverySeqInCycle: cycleBalls.length + 1,
        legalBallsLeft,
        runsNeeded,
        wickets: lineup.wickets,
        bowlerName: lineup.bowler,
        bowlingTeam,
        archetype,
        isFreeHit,
        isHatTrickBall,
      });

      // Trigger Impact Sub tactical swap once per innings when >=2 wickets fall
      let impactSubNote: string | null = null;
      if (!impactSubAlreadyUsed && lineup.wickets >= 2 && outcome.isWicket) {
        impactSubNote = `IMPACT SUB: ${battingTeam.impactSub} joins for ${battingTeam.team}!`;
      }

      const ballInOver = outcome.legalBall ? lineup.legalInOver + 1 : lineup.legalInOver;
      const newLegalBalls = lineup.legalBalls + (outcome.legalBall ? 1 : 0);
      const newInnRuns = lineup.runs + outcome.runs;
      const newInnWickets = lineup.wickets + (outcome.isWicket ? 1 : 0);

      const chased = innings === 2 && newInnRuns >= inn1Runs + 1;
      const inningsFinished =
        chased || newInnWickets >= 10 || (outcome.legalBall && newLegalBalls >= match.oversLimit * 6);
      const overFinished = outcome.legalBall && newLegalBalls % 6 === 0;

      if (overFinished || inningsFinished) {
        completedOver = { cycle: activeCycle, innings, over: lineup.overNum };
      }
      if (inningsFinished) {
        endedInnings = innings;
      }

      let nextInnings: 1 | 2 = innings;
      let target: number | null = innings === 2 ? inn1Runs + 1 : null;
      let resultText: string | null = null;

      if (innings === 1 && inningsFinished) {
        nextInnings = 2;
        target = newInnRuns + 1;
      } else if (innings === 2 && inningsFinished) {
        target = inn1Runs + 1;
        if (newInnRuns >= target) {
          const wktsLeft = 10 - newInnWickets;
          resultText = `${teamB.team} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}!`;
        } else if (newInnRuns === inn1Runs) {
          resultText = `Match tied! Thrilling finish between ${teamA.short} & ${teamB.short}.`;
        } else {
          resultText = `${teamA.team} won by ${inn1Runs - newInnRuns} run${inn1Runs - newInnRuns === 1 ? '' : 's'}!`;
        }
      }

      return {
        draft: {
          matchId: match.id,
          cycle: activeCycle,
          innings,
          over: lineup.overNum,
          ballInOver,
          legalBall: outcome.legalBall,
          batter: lineup.batter,
          nonStriker: lineup.nonStriker,
          bowler: lineup.bowler,
          runs: outcome.runs,
          batterRuns: outcome.batterRuns,
          extras: outcome.extras,
          extraType: outcome.extraType,
          isWicket: outcome.isWicket,
          wicketType: outcome.wicketType,
          dismissedBatter: outcome.isWicket ? lineup.batter : null,
          eventNote: impactSubNote ?? outcome.note,
          phase: outcome.phase,
          speedKph: outcome.speedKph,
          deliveryType: outcome.deliveryType,
          wagonZone: outcome.wagonZone,
          shotDistanceM: outcome.shotDistanceM,
          exitVelocityKph: outcome.exitVelocityKph,
          freeHit: isFreeHit,
          hatTrickBall: isHatTrickBall,
          impactSub: impactSubNote ? battingTeam.impactSub : null,
          drs: outcome.drs,
          matchArchetype: archetype.id,
          pitchType: archetype.pitchType,
        },
        patch: {
          ...patchExtra,
          status: 'live',
          currentCycle: activeCycle,
          currentInnings: nextInnings,
          target,
          resultText,
        },
      };
    });

    const currentCycleBalls = await this.repo.getBallsForCycle('demo', saved.match.currentCycle);
    const scorecard = computeScorecard(saved.match, currentCycleBalls);

    // 1. Broadcast ball IMMEDIATELY (saved in DB first!)
    const message: WsBallMessage = {
      type: 'ball',
      seq: saved.ball.seq,
      matchId: saved.ball.matchId,
      cycle: saved.ball.cycle,
      innings: saved.ball.innings,
      over: saved.ball.over,
      ballInOver: saved.ball.ballInOver,
      ballLabel: saved.ball.ballLabel,
      legalBall: saved.ball.legalBall,
      batter: saved.ball.batter,
      nonStriker: saved.ball.nonStriker,
      bowler: saved.ball.bowler,
      runs: saved.ball.runs,
      batterRuns: saved.ball.batterRuns,
      extras: saved.ball.extras,
      extraType: saved.ball.extraType,
      isWicket: saved.ball.isWicket,
      wicketType: saved.ball.wicketType,
      dismissedBatter: saved.ball.dismissedBatter,
      eventNote: saved.ball.eventNote,
      phase: saved.ball.phase,
      speedKph: saved.ball.speedKph,
      deliveryType: saved.ball.deliveryType,
      wagonZone: saved.ball.wagonZone,
      shotDistanceM: saved.ball.shotDistanceM,
      exitVelocityKph: saved.ball.exitVelocityKph,
      freeHit: saved.ball.freeHit,
      hatTrickBall: saved.ball.hatTrickBall,
      impactSub: saved.ball.impactSub,
      drs: saved.ball.drs,
      matchArchetype: saved.ball.matchArchetype,
      pitchType: saved.ball.pitchType,
      replayed: false,
      timestamp: saved.ball.createdAt,
      scorecard,
    };
    this.onBallSaved(message);

    // 2. Score predictions ONCE per over (idempotent even after restart!)
    if (completedOver) {
      const ov = completedOver as { cycle: number; innings: 1 | 2; over: number };
      const { totalRuns } = await this.repo.getOverRuns('demo', ov.cycle, ov.innings, ov.over);
      const actualBucket = runsToBucket(totalRuns);
      const scored = await this.repo.scoreOverPredictions(
        'demo',
        ov.cycle,
        ov.innings,
        ov.over,
        totalRuns,
        actualBucket,
        scorePrediction
      );
      const leaderboard = await this.repo.getLeaderboard('demo', 25);
      this.onEvent?.('demo', {
        type: 'leaderboard',
        innings: ov.innings,
        over: ov.over,
        actualRuns: totalRuns,
        actualBucket,
        scoredCount: scored.length,
        leaderboard,
      });
    }

    // 3. Background cached commentary
    if (this.aiService) {
      void this.generateAndEmitCommentary(saved.ball, this.aiService);
    }

    // 4. Innings summary (3 highlights)
    if (endedInnings && this.aiService) {
      const innNum = endedInnings;
      void this.aiService.generateInningsSummary(scorecard, innNum).then((summary) => {
        this.onEvent?.('demo', { type: 'innings_summary', summary });
      }).catch(() => {});
    }

    return { ball: saved.ball, match: saved.match, scorecard, cycleLooped };
  }

  private async generateAndEmitCommentary(ball: BallRecord, ai: AiService): Promise<void> {
    try {
      const key = commentaryCacheKey(ball);
      const cached = await this.repo.getCommentaryByCacheKey(key);
      let text: string;
      let source: string;
      if (cached) {
        text = cached;
        source = 'cache';
      } else {
        const res = await ai.generateCommentary(ball);
        text = res.text;
        source = res.source;
      }
      await this.repo.saveCommentary({ matchId: ball.matchId, seq: ball.seq, cacheKey: key, text, source });
      this.onEvent?.(ball.matchId, { type: 'commentary', seq: ball.seq, text, source });
    } catch {
      // Never crash simulator
    }
  }

  start(): void {
    if (this.timer) return;
    const safeInterval = Math.min(2500, Math.max(50, this.intervalMs));
    this.timer = setInterval(() => {
      if (this.ticking) return;
      this.ticking = true;
      this.tick()
        .catch((err) => console.error('[simulator] Tick failed:', err))
        .finally(() => {
          this.ticking = false;
        });
    }, safeInterval);
    this.timer.unref?.();
    console.log(`[simulator] Worldwide dynamic match engine running (1 ball / ${safeInterval}ms)`);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}
