export type ExtraType = 'wide' | 'noball' | 'bye' | 'legbye' | null;
export type WicketType = 'caught' | 'bowled' | 'lbw' | 'runout' | 'stumped' | null;
export type MatchStatus = 'live' | 'upcoming' | 'completed';
export type Bucket = '0-5' | '6-10' | '11+';
export type MatchPhase = 'Powerplay' | 'Middle Overs' | 'Death Overs' | 'Super Over';

export type MatchArchetype =
  | 'high-scoring-thriller'
  | 'low-scoring-grinder'
  | 'collapse-comeback'
  | 'last-ball-nailbiter'
  | 'one-sided-blowout'
  | 'tied-super-finish';

export interface DrsReview {
  reviewedBy: 'batting' | 'bowling';
  technology: 'UltraEdge + Hawk-Eye' | 'Ball-Tracking' | 'UltraEdge';
  ballTracking: string;
  outcome: 'OUT' | 'NOT OUT' | 'UMPIRES CALL';
}

export interface MatchRecord {
  id: string;
  title: string;
  shortTitle: string;
  venue: string;
  oversLimit: number;
  teamA: string;
  teamAShort: string;
  teamB: string;
  teamBShort: string;
  status: MatchStatus;
  currentCycle: number;
  currentInnings: 1 | 2;
  target: number | null;
  lastSeq: number;
  resultText: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BallDraft {
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  legalBall: boolean;
  batter: string;
  nonStriker: string;
  bowler: string;
  runs: number;
  batterRuns: number;
  extras: number;
  extraType: ExtraType;
  isWicket: boolean;
  wicketType: WicketType;
  dismissedBatter: string | null;
  eventNote?: string | null;
  // Modern cricket rules & broadcast tech telemetry
  phase?: MatchPhase;
  speedKph?: number;
  deliveryType?: string;
  wagonZone?: string | null;
  shotDistanceM?: number | null;
  exitVelocityKph?: number | null;
  freeHit?: boolean;
  hatTrickBall?: boolean;
  impactSub?: string | null;
  drs?: DrsReview | null;
  matchArchetype?: MatchArchetype;
  pitchType?: string;
}

export interface BallRecord extends BallDraft {
  seq: number;
  ballLabel: string;
  createdAt: string;
}

export interface BatterStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  out: boolean;
  dismissal: string;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  overs: string;
  runs: number;
  wickets: number;
  dots: number;
  wides: number;
  noballs: number;
  economy: number;
}

export interface OverSummary {
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  completed: boolean;
  bucket: Bucket;
  balls: string[];
}

export interface FallOfWicket {
  wicket: number;
  score: number;
  batter: string;
  over: string;
}

export interface InningsScorecard {
  team: string;
  teamShort: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  fours: number;
  sixes: number;
  dots: number;
  extras: {
    total: number;
    wides: number;
    noballs: number;
    byes: number;
    legbyes: number;
  };
  batting: BatterStats[];
  bowling: BowlerStats[];
  fallOfWickets: FallOfWicket[];
  oversSummary: OverSummary[];
  isAllOut: boolean;
  completed: boolean;
  scoreLine: string;
}

export interface MatchMetaTelemetry {
  archetype: MatchArchetype;
  archetypeLabel: string;
  pitchType: string;
  weather: string;
  teamAColor: string;
  teamBColor: string;
  teamACountry: string;
  teamBCountry: string;
  currentPhase: MatchPhase;
  freeHitActive: boolean;
  hatTrickBall: boolean;
  drsReviewsUsed: number;
}

export interface MatchScorecard {
  matchId: string;
  title: string;
  shortTitle: string;
  venue: string;
  status: MatchStatus;
  cycle: number;
  currentInnings: 1 | 2;
  oversLimit: number;
  lastSeq: number;
  target: number | null;
  requiredRuns: number | null;
  remainingBalls: number | null;
  requiredRunRate: number | null;
  equationText: string;
  resultText: string | null;
  battingTeam: string;
  battingTeamShort: string;
  bowlingTeam: string;
  bowlingTeamShort: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  scoreLine: string;
  onStrike: BatterStats | null;
  nonStriker: BatterStats | null;
  currentBowler: BowlerStats | null;
  recentOver: OverSummary | null;
  predictionWindow: {
    innings: 1 | 2;
    nextOver: number | null;
    lockedThroughOver: number;
    open: boolean;
  };
  innings: [InningsScorecard, InningsScorecard];
  meta?: MatchMetaTelemetry;
}

export interface WsBallMessage {
  type: 'ball';
  seq: number;
  matchId: string;
  cycle: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  ballLabel: string;
  legalBall: boolean;
  batter: string;
  nonStriker: string;
  bowler: string;
  runs: number;
  batterRuns: number;
  extras: number;
  extraType: ExtraType;
  isWicket: boolean;
  wicketType: WicketType;
  dismissedBatter: string | null;
  eventNote?: string | null;
  phase?: MatchPhase;
  speedKph?: number;
  deliveryType?: string;
  wagonZone?: string | null;
  shotDistanceM?: number | null;
  exitVelocityKph?: number | null;
  freeHit?: boolean;
  hatTrickBall?: boolean;
  impactSub?: string | null;
  drs?: DrsReview | null;
  matchArchetype?: MatchArchetype;
  pitchType?: string;
  replayed?: boolean;
  timestamp: string;
  scorecard: MatchScorecard;
}

export interface MatchStatePatch {
  title?: string;
  shortTitle?: string;
  venue?: string;
  teamA?: string;
  teamAShort?: string;
  teamB?: string;
  teamBShort?: string;
  status?: MatchStatus;
  currentCycle?: number;
  currentInnings?: 1 | 2;
  target?: number | null;
  resultText?: string | null;
}

export interface SaveBallResult {
  ball: BallRecord;
  match: MatchRecord;
}
