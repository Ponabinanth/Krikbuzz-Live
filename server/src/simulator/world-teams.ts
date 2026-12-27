import type { DrsReview, ExtraType, MatchArchetype, MatchPhase, WicketType } from '../types.js';

export interface WorldTeam {
  id: string;
  team: string;
  short: string;
  country: string;
  flag: string;
  venue: string;
  color: string;
  accent: string;
  impactSub: string;
  players: readonly string[];
  bowlers: readonly string[];
  spinners: readonly string[];
}

/**
 * 12 original worldwide cricket clubs (100% fictional names & venues — zero real trademarks/players).
 */
export const WORLD_TEAMS: readonly WorldTeam[] = [
  {
    id: 'chc',
    team: 'Chennai Chargers',
    short: 'CHC',
    country: 'India',
    flag: 'IND',
    venue: 'Marina Lights Arena, Chennai',
    color: '#FFC53D',
    accent: '#F97316',
    impactSub: 'Suresh Mani',
    players: ['Karthik Vel', 'Arun Prakash', 'Surya Nair', 'Vikram Das', 'Deepak Rao', 'Manoj Seth', 'Pranav Iyer', 'Nitin Bose', 'Harish Menon', 'Kiran Shetty', 'Rohan Kulkarni'],
    bowlers: ['Harish Menon', 'Kiran Shetty', 'Rohan Kulkarni', 'Nitin Bose'],
    spinners: ['Rohan Kulkarni'],
  },
  {
    id: 'mmm',
    team: 'Mumbai Mariners',
    short: 'MMM',
    country: 'India',
    flag: 'IND',
    venue: 'Marine Drive Stadium, Mumbai',
    color: '#38BDF8',
    accent: '#2563EB',
    impactSub: 'Ankit Rane',
    players: ['Aarav Desai', 'Siddharth Joshi', 'Rehan Mehta', 'Kabir Malhotra', 'Varun Kapoor', 'Sameer Shah', 'Aditya Verma', 'Tarun Gill', 'Nikhil Sawant', 'Dev Patel', 'Raghav Jain'],
    bowlers: ['Nikhil Sawant', 'Dev Patel', 'Raghav Jain', 'Tarun Gill'],
    spinners: ['Raghav Jain'],
  },
  {
    id: 'mlm',
    team: 'Melbourne Mavericks',
    short: 'MLM',
    country: 'Australia',
    flag: 'AUS',
    venue: 'Southern Cross Oval, Melbourne',
    color: '#FACC15',
    accent: '#16A34A',
    impactSub: 'Blake Turner',
    players: ['Liam Carter', 'Jack Dawson', 'Ethan Brooks', 'Noah Reid', 'Cooper Hayes', 'Owen Parker', 'Dylan Frost', 'Mason Cole', 'Tyler Grant', 'Caleb Ward', 'Ryan Shaw'],
    bowlers: ['Mason Cole', 'Tyler Grant', 'Caleb Ward', 'Ryan Shaw'],
    spinners: ['Ryan Shaw'],
  },
  {
    id: 'ldl',
    team: 'London Lions',
    short: 'LDL',
    country: 'England',
    flag: 'ENG',
    venue: 'Thames Pavilion Ground, London',
    color: '#60A5FA',
    accent: '#EF4444',
    impactSub: 'Toby Clarke',
    players: ['Oliver Finch', 'Harry Bennett', 'Arthur Dean', 'George Lane', 'Alfie Cross', 'Theo Moss', 'Callum Price', 'Oscar Kent', 'Jude Walsh', 'Max Foster', 'Sam Bishop'],
    bowlers: ['Jude Walsh', 'Max Foster', 'Sam Bishop', 'Callum Price'],
    spinners: ['Sam Bishop'],
  },
  {
    id: 'ctc',
    team: 'Cape Town Comets',
    short: 'CTC',
    country: 'South Africa',
    flag: 'RSA',
    venue: 'Table Bay Stadium, Cape Town',
    color: '#10B981',
    accent: '#FACC15',
    impactSub: 'Willem Botha',
    players: ['Luka Pretorius', 'Ruan Meyer', 'Jaden Jacobs', 'Kagiso Moyo', 'Devon Kruger', 'Bongani Dube', 'Tiaan Steyn', 'Zane Adams', 'Sipho Nkosi', 'Heinrich Visser', 'Andre Nel'],
    bowlers: ['Sipho Nkosi', 'Heinrich Visser', 'Andre Nel', 'Tiaan Steyn'],
    spinners: ['Heinrich Visser'],
  },
  {
    id: 'aka',
    team: 'Auckland Aces',
    short: 'AKA',
    country: 'New Zealand',
    flag: 'NZL',
    venue: 'Harbour Breeze Park, Auckland',
    color: '#E2E8F0',
    accent: '#0EA5E9',
    impactSub: 'Finn Marshall',
    players: ['Kane Douglas', 'Hunter Boyd', 'Logan Bell', 'Isaac Ford', 'Jayden Tait', 'Archie Kerr', 'Cole Nixon', 'Riley Dunn', 'Eliot Gray', 'Beau Young', 'Zach Lowe'],
    bowlers: ['Eliot Gray', 'Beau Young', 'Zach Lowe', 'Cole Nixon'],
    spinners: ['Zach Lowe'],
  },
  {
    id: 'lhl',
    team: 'Lahore Lancers',
    short: 'LHL',
    country: 'Pakistan',
    flag: 'PAK',
    venue: 'Ravi Floodlights Arena, Lahore',
    color: '#22C55E',
    accent: '#FFFFFF',
    impactSub: 'Bilal Qureshi',
    players: ['Zain Malik', 'Hamza Tariq', 'Usman Farooq', 'Faisal Raza', 'Salman Dar', 'Imran Siddiqi', 'Adeel Mirza', 'Waqas Alam', 'Junaid Iqbal', 'Tariq Mahmood', 'Haroon Baig'],
    bowlers: ['Junaid Iqbal', 'Tariq Mahmood', 'Haroon Baig', 'Waqas Alam'],
    spinners: ['Haroon Baig'],
  },
  {
    id: 'cbc',
    team: 'Colombo Corsairs',
    short: 'CBC',
    country: 'Sri Lanka',
    flag: 'SRI',
    venue: 'Galle Face Ground, Colombo',
    color: '#F59E0B',
    accent: '#1D4ED8',
    impactSub: 'Nisal Fernando',
    players: ['Dinesh Perera', 'Kusal Silva', 'Chamara Jaya', 'Tharindu Bandara', 'Roshan Gamage', 'Sahan Wijeratne', 'Malith Dias', 'Nuwan Senanayake', 'Kasun Mendis', 'Isuru De Silva', 'Pawan Kumara'],
    bowlers: ['Kasun Mendis', 'Isuru De Silva', 'Pawan Kumara', 'Nuwan Senanayake'],
    spinners: ['Pawan Kumara', 'Kasun Mendis'],
  },
  {
    id: 'knk',
    team: 'Kingston Kings',
    short: 'KNK',
    country: 'West Indies',
    flag: 'WI',
    venue: 'Caribbean Coral Oval, Kingston',
    color: '#FB7185',
    accent: '#FACC15',
    impactSub: 'Marlon Beck',
    players: ['Dwayne Brooks', 'Keon Gayle', 'Trevon Chase', 'Akeem Holder', 'Shamar Joseph', 'Jermaine Lewis', 'Romario Hope', 'Roston King', 'Obed Roach', 'Alzarri Cole', 'Devon Nurse'],
    bowlers: ['Obed Roach', 'Alzarri Cole', 'Devon Nurse', 'Romario Hope'],
    spinners: ['Devon Nurse'],
  },
  {
    id: 'dhd',
    team: 'Dhaka Dynamos',
    short: 'DHD',
    country: 'Bangladesh',
    flag: 'BAN',
    venue: 'Padma Greens Stadium, Dhaka',
    color: '#14B8A6',
    accent: '#EF4444',
    impactSub: 'Rafiq Hasan',
    players: ['Tamim Rahman', 'Shakib Karim', 'Litton Islam', 'Mushfiq Hossain', 'Naim Ahmed', 'Afif Chowdhury', 'Mehedi Alam', 'Taskin Mahmud', 'Rubel Uddin', 'Shoriful Mia', 'Nasum Ali'],
    bowlers: ['Taskin Mahmud', 'Rubel Uddin', 'Shoriful Mia', 'Nasum Ali'],
    spinners: ['Nasum Ali', 'Mehedi Alam'],
  },
  {
    id: 'kbf',
    team: 'Kabul Falcons',
    short: 'KBF',
    country: 'Afghanistan',
    flag: 'AFG',
    venue: 'Hindukush Lights Ground, Kabul',
    color: '#6366F1',
    accent: '#38BDF8',
    impactSub: 'Zabiullah Noor',
    players: ['Rahman Zadran', 'Ibrahim Nabi', 'Azmat Shah', 'Gulbadin Khan', 'Najibullah Omar', 'Karim Janat', 'Rashidullah Shinwari', 'Fazal Farooqi', 'Mujeeb Tariq', 'Naveen Safi', 'Qais Ahmad'],
    bowlers: ['Rashidullah Shinwari', 'Fazal Farooqi', 'Mujeeb Tariq', 'Naveen Safi'],
    spinners: ['Rashidullah Shinwari', 'Mujeeb Tariq'],
  },
  {
    id: 'dbs',
    team: 'Dublin Shamrocks',
    short: 'DBS',
    country: 'Ireland',
    flag: 'IRE',
    venue: 'Emerald Quay Park, Dublin',
    color: '#4ADE80',
    accent: '#0F172A',
    impactSub: 'Sean Doyle',
    players: ['Paul Stirling', 'Andy Balbir', 'Lorcan Tucker', 'Harry Tector', 'Curtis Campher', 'Gareth Delany', 'George Dock', 'Mark Adair', 'Josh Little', 'Barry McCarthy', 'Craig Young'],
    bowlers: ['Mark Adair', 'Josh Little', 'Barry McCarthy', 'Craig Young'],
    spinners: ['George Dock'],
  },
] as const;

export interface ArchetypeProfile {
  id: MatchArchetype;
  label: string;
  pitchType: string;
  weather: string;
  // Probability weights: [dot, 1, 2, 3, 4, 6, wide, noball, bye, legbye, wicket]
  weightsInn1: readonly number[];
  weightsInn2: readonly number[];
  chaseBias?: 'tight' | 'blowout' | 'tie' | 'collapse';
}

export const MATCH_ARCHETYPES: readonly ArchetypeProfile[] = [
  {
    id: 'high-scoring-thriller',
    label: 'High-Scoring Thriller',
    pitchType: 'Flat Batting Highway',
    weather: 'Clear & Dew-Heavy (26°C)',
    // ~1.72 runs/ball -> ~205/6 in 20 overs, ~41 in 4 overs
    weightsInn1: [26, 36, 10, 1, 13, 6, 3, 1, 0, 1, 4],
    weightsInn2: [25, 35, 11, 1, 14, 6, 3, 1, 0, 1, 4],
    chaseBias: 'tight',
  },
  {
    id: 'low-scoring-grinder',
    label: 'Low-Scoring Grinder',
    pitchType: 'Green Seaming Deck',
    weather: 'Cool & Overcast (19°C)',
    // ~1.08 runs/ball -> ~130/8 in 20 overs, ~26 in 4 overs
    weightsInn1: [44, 30, 6, 1, 6, 1, 2, 1, 1, 2, 7],
    weightsInn2: [43, 30, 6, 1, 6, 1, 2, 1, 1, 2, 7],
    chaseBias: 'tight',
  },
  {
    id: 'collapse-comeback',
    label: 'Collapse & Comeback',
    pitchType: 'Spinning Turner',
    weather: 'Humid Evening (29°C)',
    // ~1.35 runs/ball -> ~162/7 in 20 overs
    weightsInn1: [34, 34, 8, 1, 9, 4, 2, 1, 1, 1, 6],
    weightsInn2: [32, 33, 9, 1, 10, 5, 2, 1, 1, 1, 6],
    chaseBias: 'collapse',
  },
  {
    id: 'last-ball-nailbiter',
    label: 'Last-Ball Nailbiter',
    pitchType: 'Balanced True Surface',
    weather: 'Breezy Coastal Night (24°C)',
    // ~1.45 runs/ball -> ~174/6 in 20 overs
    weightsInn1: [31, 35, 9, 1, 11, 5, 2, 1, 1, 1, 5],
    weightsInn2: [30, 35, 10, 1, 11, 5, 2, 1, 1, 1, 5],
    chaseBias: 'tight',
  },
  {
    id: 'one-sided-blowout',
    label: 'Dominant Blowout',
    pitchType: 'Two-Paced Surface',
    weather: 'Dry Clear Night (27°C)',
    // Inn1 struggles ~125, Inn2 cruises ~1.8 RPB
    weightsInn1: [42, 30, 6, 0, 7, 2, 2, 1, 1, 1, 8],
    weightsInn2: [24, 35, 11, 1, 15, 7, 3, 1, 0, 1, 2],
    chaseBias: 'blowout',
  },
  {
    id: 'tied-super-finish',
    label: 'Tied Classic Finish',
    pitchType: 'Hard Bounce Track',
    weather: 'Crisp Floodlight Night (22°C)',
    // ~1.48 runs/ball -> ~178/6 in 20 overs
    weightsInn1: [30, 35, 10, 1, 11, 5, 2, 1, 1, 1, 5],
    weightsInn2: [30, 35, 10, 1, 11, 5, 2, 1, 1, 1, 5],
    chaseBias: 'tie',
  },
] as const;

const PACE_DELIVERIES = ['Yorker', 'Hard Length', 'Full Outswinger', 'Sharp Inswinger', 'Short Bouncer', 'Slower Cutter', 'Wide Yorker', 'Knuckle Ball'];
const SPIN_DELIVERIES = ['Leg-Break', 'Googly', 'Arm Ball', 'Doosra', 'Flighted Top-Spin', 'Carrom Ball', 'Flat Dart'];
const WAGON_ZONES = ['Cover', 'Mid-Wicket', 'Long-On', 'Long-Off', 'Deep Square', 'Fine Leg', 'Third Man', 'Point', 'Straight Back'];

export interface GeneratedCycleConfig {
  cycle: number;
  teamA: WorldTeam;
  teamB: WorldTeam;
  archetype: ArchetypeProfile;
}

/**
 * Picks a fresh, non-repeating pair of worldwide teams and a distinct match archetype
 * deterministically from cycle + salt so patterns NEVER stay stuck repeating.
 */
export function pickCycleConfig(cycle: number, prevTeamAId?: string, prevArchetypeId?: MatchArchetype): GeneratedCycleConfig {
  // Deterministic PRNG seeded by cycle so even restarts stay reproducible per cycle!
  let seed = Math.imul(cycle ^ 0x9e3779b9, 2654435761) >>> 0;
  const nextRand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  let idxA = Math.floor(nextRand() * WORLD_TEAMS.length);
  if (WORLD_TEAMS[idxA].id === prevTeamAId) {
    idxA = (idxA + 1 + Math.floor(nextRand() * 3)) % WORLD_TEAMS.length;
  }
  let idxB = Math.floor(nextRand() * WORLD_TEAMS.length);
  if (idxB === idxA) {
    idxB = (idxA + 1 + Math.floor(nextRand() * (WORLD_TEAMS.length - 1))) % WORLD_TEAMS.length;
  }

  let archIdx = (cycle - 1 + Math.floor(nextRand() * 2)) % MATCH_ARCHETYPES.length;
  if (MATCH_ARCHETYPES[archIdx].id === prevArchetypeId) {
    archIdx = (archIdx + 1) % MATCH_ARCHETYPES.length;
  }

  return {
    cycle,
    teamA: WORLD_TEAMS[idxA],
    teamB: WORLD_TEAMS[idxB],
    archetype: MATCH_ARCHETYPES[archIdx],
  };
}

import { IPL_TEAMS } from './ipl-data.js';

export function findTeamByName(name: string): WorldTeam {
  const world = WORLD_TEAMS.find((t) => t.team === name);
  if (world) return world;
  const ipl = IPL_TEAMS.find((t) => t.name === name);
  if (ipl) {
    return {
      id: ipl.code.toLowerCase(),
      team: ipl.name,
      short: ipl.code,
      country: 'India',
      flag: 'IND',
      venue: ipl.venue,
      color: ipl.color,
      accent: ipl.accent,
      impactSub: `${ipl.code} Impact Sub`,
      players: [],
      bowlers: [],
      spinners: [],
    };
  }
  return WORLD_TEAMS[0];
}

export function getArchetypeById(id?: MatchArchetype): ArchetypeProfile {
  return MATCH_ARCHETYPES.find((a) => a.id === id) ?? MATCH_ARCHETYPES[0];
}

export interface SampledBallOutcome {
  runs: number;
  batterRuns: number;
  extras: number;
  extraType: ExtraType;
  legalBall: boolean;
  isWicket: boolean;
  wicketType: WicketType;
  phase: MatchPhase;
  speedKph: number;
  deliveryType: string;
  wagonZone: string | null;
  shotDistanceM: number | null;
  exitVelocityKph: number | null;
  drs: DrsReview | null;
  note: string | null;
}

function hashSeed(n: number): number {
  let x = Math.imul(n ^ 0x85ebca6b, 0xc2b2ae35) >>> 0;
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

function pickWeighted(weights: readonly number[], rand: number): number {
  const total = weights.reduce((a, b) => a + b, 0);
  let target = rand * total;
  for (let i = 0; i < weights.length; i++) {
    target -= weights[i];
    if (target <= 0) return i;
  }
  return 0;
}

export function sampleDelivery(params: {
  cycle: number;
  innings: 1 | 2;
  over: number;
  oversLimit: number;
  deliverySeqInCycle: number;
  legalBallsLeft: number;
  runsNeeded: number | null;
  wickets: number;
  bowlerName: string;
  bowlingTeam: WorldTeam;
  archetype: ArchetypeProfile;
  isFreeHit: boolean;
  isHatTrickBall: boolean;
}): SampledBallOutcome {
  const r1 = hashSeed(params.cycle * 1009 + params.deliverySeqInCycle * 7919 + 17);
  const r2 = hashSeed(params.cycle * 3571 + params.deliverySeqInCycle * 4211 + 53);
  const r3 = hashSeed(params.cycle * 6133 + params.deliverySeqInCycle * 1877 + 97);

  const isSpinner = params.bowlingTeam.spinners.includes(params.bowlerName);
  const phase: MatchPhase =
    params.over === 1
      ? 'Powerplay'
      : params.over >= params.oversLimit
        ? 'Death Overs'
        : 'Middle Overs';

  const speedKph = isSpinner
    ? Number((82 + r2 * 14).toFixed(1))
    : Number((131 + r2 * 21).toFixed(1));
  const deliveryType = isSpinner
    ? SPIN_DELIVERIES[Math.floor(r3 * SPIN_DELIVERIES.length)]
    : PACE_DELIVERIES[Math.floor(r3 * PACE_DELIVERIES.length)];

  let weights = [...(params.innings === 1 ? params.archetype.weightsInn1 : params.archetype.weightsInn2)];

  // Archetype drama tuning for collapse-comeback and tight finishes!
  if (params.archetype.chaseBias === 'collapse' && params.innings === 2 && params.over <= 2) {
    weights[10] += 8; // Early drama
  } else if (params.archetype.chaseBias === 'collapse' && params.innings === 2 && params.over >= 3) {
    weights[4] += 10; weights[5] += 10; weights[10] = Math.max(2, weights[10] - 5);
  }
  if (params.innings === 2 && params.legalBallsLeft === 1 && params.runsNeeded !== null) {
    // Make final ball genuinely suspenseful depending on archetype!
    if (params.archetype.chaseBias === 'tie' && params.runsNeeded >= 1 && params.runsNeeded <= 6) {
      const need = params.runsNeeded;
      return buildExactOutcome(Math.max(0, need - 1), phase, speedKph, deliveryType, r2, 'Last-ball drama! Level scores — MATCH TIED!');
    }
    if (params.archetype.chaseBias === 'tight' && params.runsNeeded <= 6 && params.runsNeeded > 0) {
      const pick = r1 > 0.35 ? (params.runsNeeded >= 5 ? 6 : params.runsNeeded >= 3 ? 4 : params.runsNeeded) : 0;
      return buildExactOutcome(pick, phase, speedKph, deliveryType, r2, pick >= params.runsNeeded ? `WINNING HIT OFF THE FINAL BALL!` : 'Defended on the final ball!');
    }
  }

  // Prevent all-out exceeding 10 wickets
  if (params.wickets >= 9 && params.legalBallsLeft > 2) weights[10] = 2;

  const bucketIdx = pickWeighted(weights, r1);
  let runs = 0;
  let batterRuns = 0;
  let extras = 0;
  let extraType: ExtraType = null;
  let legalBall = true;
  let isWicket = false;
  let wicketType: WicketType = null;
  let note: string | null = null;
  let drs: DrsReview | null = null;

  switch (bucketIdx) {
    case 0: runs = 0; break;
    case 1: runs = 1; batterRuns = 1; break;
    case 2: runs = 2; batterRuns = 2; break;
    case 3: runs = 3; batterRuns = 3; break;
    case 4: runs = 4; batterRuns = 4; break;
    case 5: runs = 6; batterRuns = 6; break;
    case 6: runs = 1; extras = 1; extraType = 'wide'; legalBall = false; note = 'Wide ball! Extra run conceded.'; break;
    case 7: {
      const nbBat = r2 > 0.72 ? 4 : r2 > 0.48 ? 1 : 0;
      runs = nbBat + 1; batterRuns = nbBat; extras = 1; extraType = 'noball'; legalBall = false;
      note = `NO-BALL (${speedKph} km/h)! FREE HIT next delivery.`;
      break;
    }
    case 8: runs = r2 > 0.6 ? 2 : 1; extras = runs; extraType = 'bye'; note = `${runs} bye${runs > 1 ? 's' : ''} past the keeper.`; break;
    case 9: runs = 1; extras = 1; extraType = 'legbye'; note = '1 leg-bye off the pads.'; break;
    case 10: {
      if (params.isFreeHit) {
        // Real rule: On a Free Hit, batter cannot be bowled/caught/lbw/stumped!
        runs = r2 > 0.5 ? 2 : 0; batterRuns = runs;
        note = 'FREE HIT! Chance goes begging — batter is safe!';
      } else {
        const wTypes: Array<Exclude<WicketType, null>> = ['caught', 'bowled', 'lbw', 'caught', 'stumped', 'runout'];
        wicketType = wTypes[Math.floor(r2 * wTypes.length)];
        // Trigger realistic DRS review on ~28% of LBW/caught decisions!
        if ((wicketType === 'lbw' || wicketType === 'caught') && r3 > 0.72) {
          const overturned = r3 > 0.88;
          drs = {
            reviewedBy: 'batting',
            technology: wicketType === 'lbw' ? 'UltraEdge + Hawk-Eye' : 'UltraEdge',
            ballTracking: overturned ? 'Missing leg stump' : 'Three Reds · Hitting middle',
            outcome: overturned ? 'NOT OUT' : 'OUT',
          };
          if (overturned) {
            isWicket = false;
            wicketType = null;
            note = `DRS REVIEW: ${drs.technology} — ${drs.ballTracking} -> NOT OUT (Overturned!)`;
          } else {
            isWicket = true;
            note = `DRS REVIEW: ${drs.technology} — ${drs.ballTracking} -> OUT!`;
          }
        } else {
          isWicket = true;
          note = params.isHatTrickBall
            ? `HAT-TRICK COMPLETE!! ${wicketType.toUpperCase()}!`
            : `WICKET (${wicketType})!`;
        }
      }
      break;
    }
    default: break;
  }

  const wagonZone = batterRuns > 0 ? WAGON_ZONES[Math.floor(r3 * WAGON_ZONES.length)] : null;
  const shotDistanceM = batterRuns === 6 ? Math.round(78 + r2 * 28) : batterRuns === 4 ? Math.round(62 + r2 * 14) : null;
  const exitVelocityKph = batterRuns >= 4 ? Math.round(126 + r2 * 36) : null;

  return {
    runs,
    batterRuns,
    extras,
    extraType,
    legalBall,
    isWicket,
    wicketType,
    phase,
    speedKph,
    deliveryType,
    wagonZone,
    shotDistanceM,
    exitVelocityKph,
    drs,
    note,
  };
}

function buildExactOutcome(
  runs: number,
  phase: MatchPhase,
  speedKph: number,
  deliveryType: string,
  r: number,
  note: string
): SampledBallOutcome {
  return {
    runs,
    batterRuns: runs,
    extras: 0,
    extraType: null,
    legalBall: true,
    isWicket: false,
    wicketType: null,
    phase,
    speedKph,
    deliveryType,
    wagonZone: runs > 0 ? WAGON_ZONES[Math.floor(r * WAGON_ZONES.length)] : null,
    shotDistanceM: runs === 6 ? Math.round(84 + r * 24) : runs === 4 ? Math.round(64 + r * 12) : null,
    exitVelocityKph: runs >= 4 ? Math.round(135 + r * 30) : null,
    drs: null,
    note,
  };
}
