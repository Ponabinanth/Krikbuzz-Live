import type { ExtraType, WicketType } from '../types.js';

/**
 * 100% fictional teams and players — zero real players, teams, or logos.
 */
export const CHARGERS_SQUAD = {
  team: 'Chennai Chargers',
  short: 'CHC',
  players: [
    'Karthik Vel',
    'Arun Prakash',
    'Surya Nair',
    'Vikram Das',
    'Deepak Rao',
    'Manoj Seth',
    'Pranav Iyer',
    'Nitin Bose',
    'Harish Menon',
    'Kiran Shetty',
    'Rohan Kulkarni',
  ],
  bowlers: ['Harish Menon', 'Kiran Shetty', 'Rohan Kulkarni', 'Nitin Bose'],
} as const;

export const MARINERS_SQUAD = {
  team: 'Mumbai Mariners',
  short: 'MMM',
  players: [
    'Aarav Desai',
    'Siddharth Joshi',
    'Rehan Mehta',
    'Kabir Malhotra',
    'Varun Kapoor',
    'Sameer Shah',
    'Aditya Verma',
    'Tarun Gill',
    'Nikhil Sawant',
    'Dev Patel',
    'Raghav Jain',
  ],
  bowlers: ['Nikhil Sawant', 'Dev Patel', 'Raghav Jain', 'Tarun Gill'],
} as const;

export interface ScriptedEvent {
  innings: 1 | 2;
  runs: number;
  batterRuns: number;
  extras: number;
  extraType: ExtraType;
  legalBall: boolean;
  isWicket: boolean;
  wicketType: WicketType;
  note?: string;
}

const dot = (note?: string): ScriptedEvent => ({
  innings: 1, runs: 0, batterRuns: 0, extras: 0, extraType: null, legalBall: true, isWicket: false, wicketType: null, note,
});
const r = (innings: 1 | 2, n: number, note?: string): ScriptedEvent => ({
  innings, runs: n, batterRuns: n, extras: 0, extraType: null, legalBall: true, isWicket: false, wicketType: null, note,
});
const wd = (innings: 1 | 2, note?: string): ScriptedEvent => ({
  innings, runs: 1, batterRuns: 0, extras: 1, extraType: 'wide', legalBall: false, isWicket: false, wicketType: null, note,
});
const nb = (innings: 1 | 2, batRuns: number, note?: string): ScriptedEvent => ({
  innings, runs: batRuns + 1, batterRuns: batRuns, extras: 1, extraType: 'noball', legalBall: false, isWicket: false, wicketType: null, note,
});
const bye = (innings: 1 | 2, n: number, note?: string): ScriptedEvent => ({
  innings, runs: n, batterRuns: 0, extras: n, extraType: 'bye', legalBall: true, isWicket: false, wicketType: null, note,
});
const wkt = (innings: 1 | 2, wicketType: Exclude<WicketType, null>, note?: string): ScriptedEvent => ({
  innings, runs: 0, batterRuns: 0, extras: 0, extraType: null, legalBall: true, isWicket: true, wicketType, note,
});

/**
 * Deterministic 4-over T20 Super-Chase script:
 * - Innings 1 (Chennai Chargers): 46/4 in 4.0 overs (Target 47)
 *   Includes wide, no-ball + 4, bye, big sixes, and a real hat-trick chance on ball 3.6!
 * - Innings 2 (Mumbai Mariners): 47/4 in 4.0 overs — wins on the VERY LAST BALL with a SIX!
 *   Includes wide, bye, no-ball, hat-trick chance on ball 2.3, and tense final over (15 needed).
 */
export const DEMO_SCRIPT: readonly ScriptedEvent[] = [
  // ---- INNINGS 1: Chennai Chargers ----
  // Over 1 (12 runs, 1 wkt -> 12/1)
  r(1, 1),
  r(1, 4, 'Crisp drive through cover'),
  wkt(1, 'caught', 'Skied high to deep mid-wicket!'),
  dot(),
  r(1, 6, 'Big six soaring over Marina Lights!'),
  r(1, 1),
  // Over 2 (13 runs, 0 wkt -> 25/1)
  wd(1, 'Drifts down leg'),
  r(1, 2),
  dot(),
  nb(1, 4, 'Overstepped! Four off the no-ball'),
  r(1, 4),
  r(1, 1),
  dot(),
  dot(),
  // Over 3 (8 runs, 2 wkt -> 33/3) — same bowler gets a HAT-TRICK BALL on 3.6!
  r(1, 1),
  bye(1, 1, 'Sneaked past keeper for a bye'),
  r(1, 6, 'Massive pull shot into the upper tier!'),
  wkt(1, 'bowled', 'Stumps rattled! First of two in a row'),
  wkt(1, 'lbw', 'Two in two! Hat-trick ball coming up!'),
  dot('Hat-trick ball defended safely!'),
  // Over 4 (13 runs, 1 wkt -> 46/4, Target = 47)
  dot(),
  r(1, 4),
  r(1, 2),
  wkt(1, 'runout', 'Direct hit! Charger departs'),
  r(1, 6, 'Huge finish into the lights!'),
  r(1, 1),

  // ---- INNINGS 2: Mumbai Mariners (Target 47) ----
  // Over 1 (13 runs, 0 wkt -> 13/0)
  r(2, 4, 'Mariners open with a boundary!'),
  r(2, 1),
  { ...dot(), innings: 2 },
  r(2, 6, 'Launched clean over long-on!'),
  wd(2, 'Wide outside off'),
  r(2, 1),
  { ...dot(), innings: 2 },
  // Over 2 (7 runs, 2 wkt -> 20/2) — hat-trick chance on 2.3!
  wkt(2, 'caught', 'Sharp catch at backward point!'),
  wkt(2, 'bowled', 'Back-to-back wickets! Hat-trick ball next!'),
  { ...dot('Hat-trick ball narrowly misses off stump!'), innings: 2 },
  r(2, 4),
  r(2, 1),
  r(2, 2),
  // Over 3 (12 runs, 1 wkt -> 32/3 — need 15 off final over)
  bye(2, 1, 'Sharp running for a bye'),
  r(2, 6, 'Mariners answer with a towering six!'),
  r(2, 1),
  wkt(2, 'caught', 'Big wicket! Tension rises'),
  r(2, 4),
  { ...dot(), innings: 2 },
  // Over 4 (15 runs, 1 wkt -> 47/4 — last-ball SIX to win!)
  r(2, 1, 'Need 14 off 5 balls'),
  nb(2, 1, 'No-ball drama! Need 12 off 5'),
  r(2, 4, 'Pierced the gap! Need 8 off 4'),
  { ...dot('Pressure dot! Need 8 off 3'), innings: 2 },
  wkt(2, 'caught', 'Wicket! Need 8 off 2 balls!'),
  r(2, 2, 'LAST BALL: Mariners need 6 to win!'),
  r(2, 6, 'SIX OFF THE FINAL BALL! Mariners clinch it!'),
];
