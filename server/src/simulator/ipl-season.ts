import { IPL_AUCTION_POOL, IPL_TEAMS, type AuctionPlayer, type IplTeamMeta } from './ipl-data.js';

export type ScoreBracket = '<150' | '150-175' | '176-200' | '200+';
export type SeasonStage = 'league' | 'semifinals' | 'final' | 'completed';

export interface SeasonBatterLine {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  sr: number;
  dismissal: string;
  out: boolean;
}

export interface SeasonBowlerLine {
  name: string;
  overs: string;
  legalBalls: number;
  runs: number;
  wickets: number;
  economy: number;
}

export interface SeasonInningsCard {
  teamCode: string;
  teamName: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  extras: number;
  scoreLine: string;
  batting: SeasonBatterLine[];
  bowling: SeasonBowlerLine[];
  fallOfWickets: string[];
}

export interface SeasonMatchPrediction {
  winnerCode: string;
  scoreBracket: ScoreBracket;
  scored: boolean;
  points: number;
  winnerCorrect?: boolean;
  bracketCorrect?: boolean;
}

export interface SeasonMatch {
  id: string;
  stage: 'league' | 'sf1' | 'sf2' | 'final';
  label: string;
  round: number;
  teamACode: string;
  teamBCode: string;
  venue: string;
  status: 'upcoming' | 'completed';
  winnerCode: string | null;
  marginText: string | null;
  inn1: SeasonInningsCard | null;
  inn2: SeasonInningsCard | null;
  mvp: string | null;
  prediction: SeasonMatchPrediction | null;
}

export interface StandingsRow {
  rank: number;
  code: string;
  name: string;
  color: string;
  played: number;
  won: number;
  lost: number;
  tied: number;
  points: number;
  runsFor: number;
  ballsFor: number;
  runsAgainst: number;
  ballsAgainst: number;
  nrr: number;
  qualified: boolean;
  form: Array<'W' | 'L' | 'T'>;
}

export interface SeasonCapLeader {
  name: string;
  teamCode: string;
  value: number;
  secondary: string;
}

export interface SeasonState {
  seasonId: string;
  stage: SeasonStage;
  totalLeagueMatches: number;
  completedLeagueMatches: number;
  predictorPoints: number;
  predictorCorrect: number;
  predictorPlayed: number;
  championCode: string | null;
  championName: string | null;
  orangeCap: SeasonCapLeader | null;
  purpleCap: SeasonCapLeader | null;
  standings: StandingsRow[];
  matches: SeasonMatch[];
}

function getTeamSquad(code: string): AuctionPlayer[] {
  const own = IPL_AUCTION_POOL.filter((p) => p.baseTeam === code);
  const pool = [...own];
  if (pool.length < 11) {
    // Fill remaining slots cleanly from strong pool players not already in own
    const used = new Set(pool.map((p) => p.id));
    let overseas = pool.filter((p) => p.overseas).length;
    for (const p of IPL_AUCTION_POOL) {
      if (pool.length >= 11) break;
      if (used.has(p.id)) continue;
      if (p.overseas && overseas >= 4) continue;
      pool.push(p);
      used.add(p.id);
      if (p.overseas) overseas++;
    }
  }
  return pool.slice(0, 11);
}

function getTeamMeta(code: string): IplTeamMeta {
  return IPL_TEAMS.find((t) => t.code === code) ?? IPL_TEAMS[0];
}

function oversStr(legalBalls: number): string {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export function runsToScoreBracket(runs: number): ScoreBracket {
  if (runs < 150) return '<150';
  if (runs <= 175) return '150-175';
  if (runs <= 200) return '176-200';
  return '200+';
}

function pickSpecialistBowlers(xi: AuctionPlayer[]): AuctionPlayer[] {
  const spec = xi
    .filter((p) => p.role === 'BOWL' || p.role === 'AR')
    .sort((a, b) => (a.role === b.role ? b.bowlRating - a.bowlRating : a.role === 'BOWL' ? -1 : 1));
  if (spec.length >= 5) return spec.slice(0, 5);
  return [...spec, ...xi.filter((p) => !spec.includes(p))].slice(0, 5);
}

function simulateFullInnings(
  batMeta: IplTeamMeta,
  batXI: AuctionPlayer[],
  bowlXI: AuctionPlayer[],
  target: number | null,
  rng: () => number
): SeasonInningsCard {
  const bowlers = pickSpecialistBowlers(bowlXI);
  const batStats: SeasonBatterLine[] = batXI.map((p) => ({
    name: p.name,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    sr: 0,
    dismissal: 'not out',
    out: false,
  }));
  const bowlStats: SeasonBowlerLine[] = bowlers.map((p) => ({
    name: p.name,
    overs: '0.0',
    legalBalls: 0,
    runs: 0,
    wickets: 0,
    economy: 0,
  }));

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extras = 0;
  let striker = 0;
  let nonStriker = 1;
  let nextIdx = 2;
  const fow: string[] = [];

  for (let over = 1; over <= 20; over++) {
    if (wickets >= 10 || (target !== null && runs >= target)) break;
    const bIdx = (over - 1) % bowlers.length;
    const bowler = bowlers[bIdx];
    const bStat = bowlStats[bIdx];
    let legalInOver = 0;

    while (legalInOver < 6 && wickets < 10 && (target === null || runs < target)) {
      const bat = batXI[striker];
      const bs = batStats[striker];
      const phaseBoost = over <= 6 ? 1.07 : over >= 16 ? 1.2 : 0.96;
      const skillDiff = (bat.batRating - bowler.bowlRating) / 140;
      const r = rng();

      // Occasional wide / no-ball extra
      if (r < 0.032) {
        runs += 1;
        extras += 1;
        bStat.runs += 1;
        continue;
      }

      legalInOver += 1;
      legalBalls += 1;
      bStat.legalBalls += 1;
      bs.balls += 1;

      const wicketChance = Math.max(0.025, Math.min(0.088, 0.052 - skillDiff * 0.04 + (over >= 17 ? 0.015 : 0)));
      const sixChance = Math.max(0.02, Math.min(0.11, (0.048 + skillDiff * 0.045) * phaseBoost));
      const fourChance = Math.max(0.06, Math.min(0.19, (0.112 + skillDiff * 0.05) * phaseBoost));
      const twoChance = 0.095;
      const oneChance = 0.35;

      const roll = rng();
      if (roll < wicketChance) {
        wickets += 1;
        bs.out = true;
        const modes = ['c fielder b', 'b', 'lbw b', 'c wk b'];
        const mode = modes[Math.floor(rng() * modes.length)];
        bs.dismissal = `${mode} ${bowler.name}`;
        bStat.wickets += 1;
        fow.push(`${wickets}-${runs} (${bat.name}, ${oversStr(legalBalls)})`);
        if (wickets < 10) {
          striker = Math.min(nextIdx, 10);
          nextIdx += 1;
        }
      } else if (roll < wicketChance + sixChance) {
        runs += 6; bs.runs += 6; bs.sixes += 1; bStat.runs += 6;
      } else if (roll < wicketChance + sixChance + fourChance) {
        runs += 4; bs.runs += 4; bs.fours += 1; bStat.runs += 4;
      } else if (roll < wicketChance + sixChance + fourChance + twoChance) {
        runs += 2; bs.runs += 2; bStat.runs += 2;
      } else if (roll < wicketChance + sixChance + fourChance + twoChance + oneChance) {
        runs += 1; bs.runs += 1; bStat.runs += 1;
        [striker, nonStriker] = [nonStriker, striker];
      }
      // else dot ball
    }

    // Rotate strike at end of over
    [striker, nonStriker] = [nonStriker, striker];
  }

  // Finalize SR and Econ
  const batting = batStats
    .filter((b) => b.balls > 0 || b.out)
    .map((b) => ({
      ...b,
      sr: b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(1)) : 0,
    }));

  const bowling = bowlStats.map((bw) => ({
    ...bw,
    overs: oversStr(bw.legalBalls),
    economy: bw.legalBalls > 0 ? Number(((bw.runs * 6) / bw.legalBalls).toFixed(2)) : 0,
  }));

  return {
    teamCode: batMeta.code,
    teamName: batMeta.name,
    runs,
    wickets,
    legalBalls,
    overs: oversStr(legalBalls),
    extras,
    scoreLine: `${runs}/${wickets} (${oversStr(legalBalls)})`,
    batting,
    bowling,
    fallOfWickets: fow,
  };
}

export class IplSeasonEngine {
  private seed = Date.now() >>> 0;
  private season!: SeasonState;
  private battingTotals = new Map<string, { name: string; teamCode: string; runs: number; balls: number }>();
  private bowlingTotals = new Map<string, { name: string; teamCode: string; wickets: number; runs: number }>();

  constructor() {
    this.startNewSeason();
  }

  private rand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  startNewSeason(): SeasonState {
    this.battingTotals.clear();
    this.bowlingTotals.clear();

    const matches: SeasonMatch[] = [];
    const codes = IPL_TEAMS.map((t) => t.code);

    // True round-robin: every team plays every other team ONCE (10 * 9 / 2 = 45 league matches)
    let idx = 1;
    for (let i = 0; i < codes.length; i++) {
      for (let j = i + 1; j < codes.length; j++) {
        const swap = this.rand() > 0.5;
        const a = swap ? codes[j] : codes[i];
        const b = swap ? codes[i] : codes[j];
        const metaA = getTeamMeta(a);
        matches.push({
          id: `s-m${idx}`,
          stage: 'league',
          label: `Match ${idx}`,
          round: Math.ceil(idx / 5),
          teamACode: a,
          teamBCode: b,
          venue: metaA.venue,
          status: 'upcoming',
          winnerCode: null,
          marginText: null,
          inn1: null,
          inn2: null,
          mvp: null,
          prediction: null,
        });
        idx++;
      }
    }

    // Shuffle fixtures so every round features varied teams
    for (let i = matches.length - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [matches[i], matches[j]] = [matches[j], matches[i]];
    }
    matches.forEach((m, i) => {
      m.label = `Match ${i + 1}`;
      m.round = Math.ceil((i + 1) / 5);
    });

    this.season = {
      seasonId: `IPL-${new Date().getFullYear()}-${Math.floor(100 + this.rand() * 899)}`,
      stage: 'league',
      totalLeagueMatches: 45,
      completedLeagueMatches: 0,
      predictorPoints: 0,
      predictorCorrect: 0,
      predictorPlayed: 0,
      championCode: null,
      championName: null,
      orangeCap: null,
      purpleCap: null,
      standings: this.computeStandings(matches),
      matches,
    };

    return this.getSummary();
  }

  private computeStandings(matches: SeasonMatch[]): StandingsRow[] {
    const map = new Map<string, StandingsRow>();
    for (const t of IPL_TEAMS) {
      map.set(t.code, {
        rank: 0,
        code: t.code,
        name: t.name,
        color: t.color,
        played: 0,
        won: 0,
        lost: 0,
        tied: 0,
        points: 0,
        runsFor: 0,
        ballsFor: 0,
        runsAgainst: 0,
        ballsAgainst: 0,
        nrr: 0,
        qualified: false,
        form: [],
      });
    }

    for (const m of matches) {
      if (m.stage !== 'league' || m.status !== 'completed' || !m.inn1 || !m.inn2) continue;
      const a = map.get(m.teamACode)!;
      const b = map.get(m.teamBCode)!;
      a.played += 1;
      b.played += 1;

      // Real ICC/IPL NRR rule: if all out, overs faced counts as full 20 overs (120 balls)
      const ballsA = m.inn1.wickets >= 10 ? 120 : Math.max(1, m.inn1.legalBalls);
      const ballsB = m.inn2.wickets >= 10 ? 120 : Math.max(1, m.inn2.legalBalls);
      a.runsFor += m.inn1.runs;
      a.ballsFor += ballsA;
      a.runsAgainst += m.inn2.runs;
      a.ballsAgainst += ballsB;

      b.runsFor += m.inn2.runs;
      b.ballsFor += ballsB;
      b.runsAgainst += m.inn1.runs;
      b.ballsAgainst += ballsA;

      if (m.winnerCode === m.teamACode) {
        a.won += 1; a.points += 2; a.form.push('W');
        b.lost += 1; b.form.push('L');
      } else if (m.winnerCode === m.teamBCode) {
        b.won += 1; b.points += 2; b.form.push('W');
        a.lost += 1; a.form.push('L');
      } else {
        a.tied += 1; a.points += 1; a.form.push('T');
        b.tied += 1; b.points += 1; b.form.push('T');
      }
    }

    const rows = [...map.values()].map((r) => {
      const rpoFor = r.ballsFor > 0 ? (r.runsFor * 6) / r.ballsFor : 0;
      const rpoAg = r.ballsAgainst > 0 ? (r.runsAgainst * 6) / r.ballsAgainst : 0;
      return {
        ...r,
        nrr: Number((rpoFor - rpoAg).toFixed(3)),
        form: r.form.slice(-5),
      };
    });

    rows.sort((a, b) => b.points - a.points || b.nrr - a.nrr || b.won - a.won || a.code.localeCompare(b.code));
    const leagueDone = matches.filter((m) => m.stage === 'league' && m.status === 'completed').length === 45;
    return rows.map((r, idx) => ({
      ...r,
      rank: idx + 1,
      qualified: leagueDone && idx < 4,
    }));
  }

  private playMatch(m: SeasonMatch): SeasonMatch {
    if (m.status === 'completed') return m;

    const metaA = getTeamMeta(m.teamACode);
    const metaB = getTeamMeta(m.teamBCode);
    const xiA = getTeamSquad(m.teamACode);
    const xiB = getTeamSquad(m.teamBCode);

    const inn1 = simulateFullInnings(metaA, xiA, xiB, null, () => this.rand());
    const inn2 = simulateFullInnings(metaB, xiB, xiA, inn1.runs + 1, () => this.rand());

    let winnerCode: string;
    let marginText: string;
    if (inn2.runs > inn1.runs) {
      winnerCode = metaB.code;
      marginText = `${metaB.code} won by ${10 - inn2.wickets} wkts (${120 - inn2.legalBalls} balls left)`;
    } else if (inn1.runs > inn2.runs) {
      winnerCode = metaA.code;
      marginText = `${metaA.code} won by ${inn1.runs - inn2.runs} runs`;
    } else {
      // Knockout / Super Over tiebreaker!
      const soWinner = this.rand() > 0.5 ? metaA.code : metaB.code;
      winnerCode = soWinner;
      marginText = `${soWinner} won via Super Over!`;
    }

    // Update season Orange & Purple Cap leaders
    for (const inn of [inn1, inn2]) {
      for (const b of inn.batting) {
        const key = `${inn.teamCode}:${b.name}`;
        const cur = this.battingTotals.get(key) ?? { name: b.name, teamCode: inn.teamCode, runs: 0, balls: 0 };
        cur.runs += b.runs; cur.balls += b.balls;
        this.battingTotals.set(key, cur);
      }
      const bowlTeamCode = inn.teamCode === metaA.code ? metaB.code : metaA.code;
      for (const bw of inn.bowling) {
        const key = `${bowlTeamCode}:${bw.name}`;
        const cur = this.bowlingTotals.get(key) ?? { name: bw.name, teamCode: bowlTeamCode, wickets: 0, runs: 0 };
        cur.wickets += bw.wickets; cur.runs += bw.runs;
        this.bowlingTotals.set(key, cur);
      }
    }

    // Pick MVP
    const allBat = [...inn1.batting, ...inn2.batting].sort((a, b) => b.runs - a.runs);
    const allBowl = [...inn1.bowling, ...inn2.bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
    const mvp = allBowl[0] && allBowl[0].wickets >= 3 && (!allBat[0] || allBat[0].runs < 65)
      ? `${allBowl[0].name} (${allBowl[0].wickets}/${allBowl[0].runs})`
      : allBat[0]
        ? `${allBat[0].name} (${allBat[0].runs} off ${allBat[0].balls})`
        : null;

    m.status = 'completed';
    m.winnerCode = winnerCode;
    m.marginText = marginText;
    m.inn1 = inn1;
    m.inn2 = inn2;
    m.mvp = mvp;

    // Score user's scorecard prediction if placed!
    if (m.prediction && !m.prediction.scored) {
      const actualBracket = runsToScoreBracket(inn1.runs);
      const winnerCorrect = m.prediction.winnerCode === winnerCode;
      const bracketCorrect = m.prediction.scoreBracket === actualBracket;
      const pts = (winnerCorrect ? 20 : 0) + (bracketCorrect ? 15 : 0) + (winnerCorrect && bracketCorrect ? 10 : 0);
      m.prediction.scored = true;
      m.prediction.points = pts;
      m.prediction.winnerCorrect = winnerCorrect;
      m.prediction.bracketCorrect = bracketCorrect;
      this.season.predictorPoints += pts;
      this.season.predictorPlayed += 1;
      if (winnerCorrect) this.season.predictorCorrect += 1;
    }

    this.refreshCapsAndStage();
    return m;
  }

  private refreshCapsAndStage(): void {
    const topBat = [...this.battingTotals.values()].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
    this.season.orangeCap = topBat
      ? { name: topBat.name, teamCode: topBat.teamCode, value: topBat.runs, secondary: `${topBat.balls} balls` }
      : null;
    const topBowl = [...this.bowlingTotals.values()].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
    this.season.purpleCap = topBowl
      ? { name: topBowl.name, teamCode: topBowl.teamCode, value: topBowl.wickets, secondary: `${topBowl.runs} runs` }
      : null;

    this.season.standings = this.computeStandings(this.season.matches);
    this.season.completedLeagueMatches = this.season.matches.filter(
      (m) => m.stage === 'league' && m.status === 'completed'
    ).length;

    // Auto-create Semifinal 1 (#1 vs #4) & Semifinal 2 (#2 vs #3) once all 45 league matches finish!
    if (this.season.completedLeagueMatches === 45 && !this.season.matches.some((m) => m.stage === 'sf1')) {
      const top4 = this.season.standings.slice(0, 4);
      this.season.matches.push(
        {
          id: 's-sf1',
          stage: 'sf1',
          label: 'Semifinal 1 (#1 vs #4)',
          round: 10,
          teamACode: top4[0].code,
          teamBCode: top4[3].code,
          venue: getTeamMeta(top4[0].code).venue,
          status: 'upcoming',
          winnerCode: null, marginText: null, inn1: null, inn2: null, mvp: null, prediction: null,
        },
        {
          id: 's-sf2',
          stage: 'sf2',
          label: 'Semifinal 2 (#2 vs #3)',
          round: 10,
          teamACode: top4[1].code,
          teamBCode: top4[2].code,
          venue: getTeamMeta(top4[1].code).venue,
          status: 'upcoming',
          winnerCode: null, marginText: null, inn1: null, inn2: null, mvp: null, prediction: null,
        }
      );
      this.season.stage = 'semifinals';
    }

    const sf1 = this.season.matches.find((m) => m.stage === 'sf1');
    const sf2 = this.season.matches.find((m) => m.stage === 'sf2');
    if (sf1?.status === 'completed' && sf2?.status === 'completed' && !this.season.matches.some((m) => m.stage === 'final')) {
      this.season.matches.push({
        id: 's-final',
        stage: 'final',
        label: 'Grand Final',
        round: 11,
        teamACode: sf1.winnerCode!,
        teamBCode: sf2.winnerCode!,
        venue: 'Narendra Modi Stadium, Ahmedabad',
        status: 'upcoming',
        winnerCode: null, marginText: null, inn1: null, inn2: null, mvp: null, prediction: null,
      });
      this.season.stage = 'final';
    }

    const finalMatch = this.season.matches.find((m) => m.stage === 'final');
    if (finalMatch?.status === 'completed' && finalMatch.winnerCode) {
      this.season.stage = 'completed';
      this.season.championCode = finalMatch.winnerCode;
      this.season.championName = getTeamMeta(finalMatch.winnerCode).name;
    }
  }

  simulate(mode: 'next' | 'round' | 'league' | 'semifinals' | 'final' | 'full'): { played: number; season: SeasonState } {
    let played = 0;
    const playOne = () => {
      const next = this.season.matches.find((m) => m.status === 'upcoming');
      if (!next) return false;
      this.playMatch(next);
      played++;
      return true;
    };

    if (mode === 'next') {
      playOne();
    } else if (mode === 'round') {
      for (let i = 0; i < 5; i++) if (!playOne()) break;
    } else if (mode === 'league') {
      while (this.season.completedLeagueMatches < 45 && playOne()) { /* loop */ }
    } else if (mode === 'semifinals') {
      while (this.season.completedLeagueMatches < 45 && playOne()) { /* finish league first */ }
      for (const id of ['s-sf1', 's-sf2']) {
        const m = this.season.matches.find((x) => x.id === id);
        if (m && m.status === 'upcoming') { this.playMatch(m); played++; }
      }
    } else if (mode === 'final') {
      while (this.season.stage !== 'final' && this.season.stage !== 'completed' && playOne()) { /* loop */ }
      const f = this.season.matches.find((x) => x.id === 's-final');
      if (f && f.status === 'upcoming') { this.playMatch(f); played++; }
    } else if (mode === 'full') {
      while (playOne()) { /* loop */ }
    }

    return { played, season: this.getSummary() };
  }

  placePrediction(matchId: string, winnerCode: string, scoreBracket: ScoreBracket): SeasonMatch {
    const m = this.season.matches.find((x) => x.id === matchId);
    if (!m) {
      const err = new Error('Season match not found');
      (err as { statusCode?: number }).statusCode = 404;
      throw err;
    }
    if (m.status === 'completed') {
      const err = new Error('Match already completed; prediction locked.');
      (err as { statusCode?: number }).statusCode = 409;
      throw err;
    }
    if (winnerCode !== m.teamACode && winnerCode !== m.teamBCode) {
      const err = new Error(`winnerCode must be ${m.teamACode} or ${m.teamBCode}`);
      (err as { statusCode?: number }).statusCode = 400;
      throw err;
    }
    m.prediction = { winnerCode, scoreBracket, scored: false, points: 0 };
    return m;
  }

  getMatchById(matchId: string): SeasonMatch | null {
    return this.season.matches.find((m) => m.id === matchId) ?? null;
  }

  getSummary(): SeasonState {
    // Strip heavy batting/bowling arrays from list response (use /api/season/matches/:id for full card)
    return {
      ...this.season,
      matches: this.season.matches.map((m) => ({
        ...m,
        inn1: m.inn1 ? { ...m.inn1, batting: [], bowling: [], fallOfWickets: [] } : null,
        inn2: m.inn2 ? { ...m.inn2, batting: [], bowling: [], fallOfWickets: [] } : null,
      })),
    };
  }
}
