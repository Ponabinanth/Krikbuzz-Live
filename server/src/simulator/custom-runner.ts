import type { AiService } from '../ai.js';
import { commentaryCacheKey } from '../ai.js';
import type { MatchRepository } from '../db/repository.js';
import { computeScorecard, runsToBucket, scorePrediction } from '../scorecard.js';
import type { BallRecord, MatchArchetype, MatchPhase, MatchRecord, MatchScorecard, WsBallMessage } from '../types.js';
import type { AuctionPlayer, IplTeamMeta } from './ipl-data.js';
import { getArchetypeById, sampleDelivery, type WorldTeam } from './world-teams.js';

export interface CustomMatchConfig {
  matchId: string;
  teamA: IplTeamMeta;
  teamB: IplTeamMeta;
  xiA: AuctionPlayer[];
  xiB: AuctionPlayer[];
  venue: string;
  oversLimit: number;
  archetype: MatchArchetype;
  pitchType: string;
}

function toWorldTeam(meta: IplTeamMeta, xi: AuctionPlayer[]): WorldTeam {
  // Select TRUE specialists first (BOWL + AR sorted by bowlRating DESC), capped to 5 core bowlers (6 if needed)
  const specialists = xi
    .filter((p) => p.role === 'BOWL' || p.role === 'AR')
    .sort((a, b) => (a.role === b.role ? b.bowlRating - a.bowlRating : a.role === 'BOWL' ? -1 : 1));
  const coreBowlers = specialists.length >= 5 ? specialists.slice(0, 5) : [...specialists, ...xi.filter((p) => p.bowlingStyle && !specialists.includes(p))].slice(0, 5);
  const bowlers = coreBowlers.length >= 4 ? coreBowlers : xi.slice(-5);
  return {
    id: meta.code.toLowerCase(),
    team: meta.name,
    short: meta.code,
    country: 'India',
    flag: 'IND',
    venue: meta.venue,
    color: meta.color,
    accent: meta.accent,
    impactSub: `${meta.code} Impact Sub`,
    players: xi.map((p) => p.name),
    bowlers: bowlers.map((p) => p.name),
    spinners: bowlers.filter((p) => p.bowlingStyle === 'spin').map((p) => p.name),
  };
}

/**
 * Enforces authentic 20-over IPL bowling quota:
 * - Max 4 overs per bowler in a 20-over match (ceil(oversLimit / 5) in shorter formats)
 * - No bowler can bowl two consecutive overs
 */
function pickLegalBowler(
  bowlingTeam: WorldTeam,
  inningsBalls: BallRecord[],
  overNum: number,
  legalInOver: number,
  maxOversPerBowler: number
): string {
  // CRITICAL RULE: Once a bowler starts an over, keep the same bowler until all 6 legal balls complete!
  if (legalInOver > 0) {
    const ongoing = [...inningsBalls].reverse().find((b) => b.over === overNum);
    if (ongoing) return ongoing.bowler;
  }

  const prevOverBall = [...inningsBalls].reverse().find((b) => b.over === overNum - 1);
  const prevBowler = prevOverBall?.bowler ?? null;

  const bowledCount = new Map<string, number>();
  for (const b of inningsBalls) {
    if (b.legalBall) {
      bowledCount.set(b.bowler, (bowledCount.get(b.bowler) ?? 0) + 1);
    }
  }

  const eligible = bowlingTeam.bowlers.filter((name) => {
    if (name === prevBowler) return false;
    const completedOvers = Math.floor((bowledCount.get(name) ?? 0) / 6);
    return completedOvers < maxOversPerBowler;
  });

  // Sort eligible by fewest legal balls bowled so 5 specialists share 20 overs evenly (4.0 each!)
  eligible.sort((a, b) => (bowledCount.get(a) ?? 0) - (bowledCount.get(b) ?? 0));
  if (eligible.length > 0) {
    return eligible[0];
  }
  return bowlingTeam.bowlers.find((n) => n !== prevBowler) ?? bowlingTeam.bowlers[0];
}

export class CustomMatchManager {
  private configs = new Map<string, { meta: CustomMatchConfig; worldA: WorldTeam; worldB: WorldTeam }>();
  private timers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly repo: MatchRepository,
    private readonly onBallSaved: (msg: WsBallMessage) => void,
    private readonly onEvent?: (matchId: string, payload: Record<string, unknown>) => void,
    private readonly aiService?: AiService
  ) { }

  register(cfg: CustomMatchConfig): { matchRecord: MatchRecord } {
    const worldA = toWorldTeam(cfg.teamA, cfg.xiA);
    const worldB = toWorldTeam(cfg.teamB, cfg.xiB);
    this.configs.set(cfg.matchId, { meta: cfg, worldA, worldB });

    const now = new Date().toISOString();
    const matchRecord: MatchRecord = {
      id: cfg.matchId,
      title: `${cfg.teamA.name} vs ${cfg.teamB.name}`,
      shortTitle: `${cfg.teamA.code} vs ${cfg.teamB.code}`,
      venue: cfg.venue,
      oversLimit: cfg.oversLimit,
      teamA: cfg.teamA.name,
      teamAShort: cfg.teamA.code,
      teamB: cfg.teamB.name,
      teamBShort: cfg.teamB.code,
      status: 'live',
      currentCycle: 1,
      currentInnings: 1,
      target: null,
      lastSeq: 0,
      resultText: null,
      createdAt: now,
      updatedAt: now,
    };
    return { matchRecord };
  }

  has(matchId: string): boolean {
    return this.configs.has(matchId);
  }

  getConfig(matchId: string): CustomMatchConfig | null {
    return this.configs.get(matchId)?.meta ?? null;
  }

  async tick(matchId: string): Promise<{ ball: BallRecord; scorecard: MatchScorecard } | null> {
    const entry = this.configs.get(matchId);
    if (!entry) return null;

    const matchCheck = await this.repo.getMatch(matchId);
    if (!matchCheck || matchCheck.status === 'completed') return null;

    const { meta, worldA, worldB } = entry;
    const archetype = getArchetypeById(meta.archetype);
    const maxOversPerBowler = Math.max(1, Math.ceil(meta.oversLimit / 5));

    let completedOver: { cycle: number; innings: 1 | 2; over: number } | null = null;
    let endedInnings: 1 | 2 | null = null;

    const saved = await this.repo.saveNextBall(matchId, (match, _nextSeq, cycleBalls) => {
      const inn1Now = cycleBalls.filter((b) => b.innings === 1);
      const inn1Done =
        inn1Now.filter((b) => b.legalBall).length >= match.oversLimit * 6 ||
        inn1Now.filter((b) => b.isWicket).length >= 10;
      const innings: 1 | 2 = inn1Done ? 2 : 1;
      const battingTeam = innings === 1 ? worldA : worldB;
      const bowlingTeam = innings === 1 ? worldB : worldA;
      const innBalls = cycleBalls.filter((b) => b.innings === innings);

      let strikerIdx = 0;
      let nonStrikerIdx = 1;
      let nextIdx = 2;
      let legalBalls = 0;
      let runs = 0;
      let wickets = 0;

      for (const b of innBalls) {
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
      const bowler = pickLegalBowler(bowlingTeam, innBalls, overNum, legalInOver, maxOversPerBowler);
      const lastBall = innBalls.length > 0 ? innBalls[innBalls.length - 1] : null;
      const prevBall = innBalls.length > 1 ? innBalls[innBalls.length - 2] : null;
      const isFreeHit = lastBall?.extraType === 'noball';
      const isHatTrickBall = Boolean(
        lastBall?.isWicket && prevBall?.isWicket && lastBall.bowler === prevBall.bowler &&
        lastBall.wicketType !== 'runout' && prevBall.wicketType !== 'runout'
      );

      // Real IPL 20-over phases: 1-6 Powerplay, 7-15 Middle Overs, 16-20 Death Overs
      const phase: MatchPhase =
        meta.oversLimit >= 12
          ? (overNum <= 6 ? 'Powerplay' : overNum <= 15 ? 'Middle Overs' : 'Death Overs')
          : (overNum === 1 ? 'Powerplay' : overNum >= meta.oversLimit ? 'Death Overs' : 'Middle Overs');

      const inn1Runs = inn1Now.reduce((s, b) => s + b.runs, 0);
      const legalBallsLeft = Math.max(0, match.oversLimit * 6 - legalBalls);
      const runsNeeded = innings === 2 ? Math.max(0, inn1Runs + 1 - runs) : null;

      const outcome = sampleDelivery({
        cycle: match.currentCycle + matchId.charCodeAt(matchId.length - 1),
        innings,
        over: overNum,
        oversLimit: match.oversLimit,
        deliverySeqInCycle: cycleBalls.length + 1,
        legalBallsLeft,
        runsNeeded,
        wickets,
        bowlerName: bowler,
        bowlingTeam,
        archetype,
        isFreeHit,
        isHatTrickBall,
      });

      const ballInOver = outcome.legalBall ? legalInOver + 1 : legalInOver;
      const newLegal = legalBalls + (outcome.legalBall ? 1 : 0);
      const newRuns = runs + outcome.runs;
      const newWkts = wickets + (outcome.isWicket ? 1 : 0);
      const chased = innings === 2 && newRuns >= inn1Runs + 1;
      const innFinished = chased || newWkts >= 10 || (outcome.legalBall && newLegal >= match.oversLimit * 6);
      const ovFinished = outcome.legalBall && newLegal % 6 === 0;

      if (ovFinished || innFinished) {
        completedOver = { cycle: match.currentCycle, innings, over: overNum };
      }
      if (innFinished) endedInnings = innings;

      let status: MatchRecord['status'] = 'live';
      let nextInnings: 1 | 2 = innings;
      let target: number | null = innings === 2 ? inn1Runs + 1 : null;
      let resultText: string | null = null;

      if (innings === 1 && innFinished) {
        nextInnings = 2;
        target = newRuns + 1;
      } else if (innings === 2 && innFinished) {
        status = 'completed';
        target = inn1Runs + 1;
        if (newRuns >= target) {
          resultText = `${worldB.team} won by ${10 - newWkts} wicket${10 - newWkts === 1 ? '' : 's'}!`;
        } else if (newRuns === inn1Runs) {
          resultText = 'Match tied!';
        } else {
          resultText = `${worldA.team} won by ${inn1Runs - newRuns} run${inn1Runs - newRuns === 1 ? '' : 's'}!`;
        }
      }

      return {
        draft: {
          matchId,
          cycle: match.currentCycle,
          innings,
          over: overNum,
          ballInOver,
          legalBall: outcome.legalBall,
          batter: battingTeam.players[strikerIdx],
          nonStriker: battingTeam.players[nonStrikerIdx],
          bowler,
          runs: outcome.runs,
          batterRuns: outcome.batterRuns,
          extras: outcome.extras,
          extraType: outcome.extraType,
          isWicket: outcome.isWicket,
          wicketType: outcome.wicketType,
          dismissedBatter: outcome.isWicket ? battingTeam.players[strikerIdx] : null,
          eventNote: outcome.note,
          phase,
          speedKph: outcome.speedKph,
          deliveryType: outcome.deliveryType,
          wagonZone: outcome.wagonZone,
          shotDistanceM: outcome.shotDistanceM,
          exitVelocityKph: outcome.exitVelocityKph,
          freeHit: isFreeHit,
          hatTrickBall: isHatTrickBall,
          drs: outcome.drs,
          matchArchetype: meta.archetype,
          pitchType: meta.pitchType,
        },
        patch: { status, currentInnings: nextInnings, target, resultText },
      };
    });

    const cycleBalls = await this.repo.getBallsForCycle(matchId, saved.match.currentCycle);
    const scorecard = computeScorecard(saved.match, cycleBalls);
    if (scorecard.meta) {
      scorecard.meta.teamAColor = meta.teamA.color;
      scorecard.meta.teamBColor = meta.teamB.color;
    }

    const msg: WsBallMessage = {
      type: 'ball',
      seq: saved.ball.seq,
      matchId,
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
      drs: saved.ball.drs,
      matchArchetype: saved.ball.matchArchetype,
      pitchType: saved.ball.pitchType,
      replayed: false,
      timestamp: saved.ball.createdAt,
      scorecard,
    };
    this.onBallSaved(msg);

    if (completedOver) {
      const ov = completedOver as { cycle: number; innings: 1 | 2; over: number };
      const { totalRuns } = await this.repo.getOverRuns(matchId, ov.cycle, ov.innings, ov.over);
      const actualBucket = runsToBucket(totalRuns);
      await this.repo.scoreOverPredictions(matchId, ov.cycle, ov.innings, ov.over, totalRuns, actualBucket, scorePrediction);
      const leaderboard = await this.repo.getLeaderboard(matchId, 25);
      this.onEvent?.(matchId, { type: 'leaderboard', innings: ov.innings, over: ov.over, actualRuns: totalRuns, actualBucket, leaderboard });
    }

    if (this.aiService) {
      const ai = this.aiService;
      const key = commentaryCacheKey(saved.ball);
      void ai.generateCommentary(saved.ball).then(async (res) => {
        await this.repo.saveCommentary({ matchId, seq: saved.ball.seq, cacheKey: key, text: res.text, source: res.source });
        this.onEvent?.(matchId, { type: 'commentary', seq: saved.ball.seq, text: res.text, source: res.source });
      }).catch(() => { });
    }

    if (endedInnings && this.aiService) {
      const innNum = endedInnings;
      void this.aiService.generateInningsSummary(scorecard, innNum).then((summary) => {
        this.onEvent?.(matchId, { type: 'innings_summary', summary });
      }).catch(() => { });
    }

    if (saved.match.status === 'completed') {
      this.stop(matchId);
    }

    return { ball: saved.ball, scorecard };
  }

  startAuto(matchId: string, intervalMs = 2500): void {
    this.stop(matchId);
    const t = setInterval(() => {
      void this.tick(matchId).catch(() => { });
    }, Math.max(400, intervalMs));
    t.unref?.();
    this.timers.set(matchId, t);
  }

  stop(matchId: string): void {
    const t = this.timers.get(matchId);
    if (t) {
      clearInterval(t);
      this.timers.delete(matchId);
    }
  }

  stopAll(): void {
    for (const id of [...this.timers.keys()]) this.stop(id);
  }
}
