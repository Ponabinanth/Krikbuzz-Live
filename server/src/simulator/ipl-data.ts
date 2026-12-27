export type PlayerRole = 'BAT' | 'WK' | 'AR' | 'BOWL';

export interface IplTeamMeta {
  code: string;
  name: string;
  city: string;
  venue: string;
  color: string;
  accent: string;
}

export interface AuctionPlayer {
  id: string;
  name: string;
  role: PlayerRole;
  country: string;
  overseas: boolean;
  priceCr: number;
  baseTeam: string;
  bowlingStyle: 'pace' | 'spin' | null;
  batRating: number; // 50-98
  bowlRating: number; // 30-98
}

export const IPL_PURSE_CR = 160; // generous auction purse so users can build dream XIs cleanly

export const IPL_TEAMS: readonly IplTeamMeta[] = [
  { code: 'CSK', name: 'Chennai Super Kings', city: 'Chennai', venue: 'MA Chidambaram Stadium, Chennai', color: '#FACC15', accent: '#1D4ED8' },
  { code: 'MI', name: 'Mumbai Indians', city: 'Mumbai', venue: 'Wankhede Stadium, Mumbai', color: '#38BDF8', accent: '#1E40AF' },
  { code: 'RCB', name: 'Royal Challengers Bengaluru', city: 'Bengaluru', venue: 'M. Chinnaswamy Stadium, Bengaluru', color: '#EF4444', accent: '#F59E0B' },
  { code: 'KKR', name: 'Kolkata Knight Riders', city: 'Kolkata', venue: 'Eden Gardens, Kolkata', color: '#A855F7', accent: '#FACC15' },
  { code: 'SRH', name: 'Sunrisers Hyderabad', city: 'Hyderabad', venue: 'Rajiv Gandhi Intl Stadium, Hyderabad', color: '#F97316', accent: '#0F172A' },
  { code: 'RR', name: 'Rajasthan Royals', city: 'Jaipur', venue: 'Sawai Mansingh Stadium, Jaipur', color: '#EC4899', accent: '#1D4ED8' },
  { code: 'DC', name: 'Delhi Capitals', city: 'Delhi', venue: 'Arun Jaitley Stadium, Delhi', color: '#3B82F6', accent: '#EF4444' },
  { code: 'PBKS', name: 'Punjab Kings', city: 'Mohali', venue: 'PCA New Stadium, Mullanpur', color: '#F43F5E', accent: '#FDE68A' },
  { code: 'GT', name: 'Gujarat Titans', city: 'Ahmedabad', venue: 'Narendra Modi Stadium, Ahmedabad', color: '#2DD4BF', accent: '#1E293B' },
  { code: 'LSG', name: 'Lucknow Super Giants', city: 'Lucknow', venue: 'Ekana Cricket Stadium, Lucknow', color: '#60A5FA', accent: '#F97316' },
] as const;

export const INDIAN_VENUES: readonly string[] = IPL_TEAMS.map((t) => t.venue);

export const IPL_AUCTION_POOL: readonly AuctionPlayer[] = [
  // ---- CSK ----
  { id: 'csk-1', name: 'Ruturaj Gaikwad', role: 'BAT', country: 'IND', overseas: false, priceCr: 18.0, baseTeam: 'CSK', bowlingStyle: null, batRating: 91, bowlRating: 32 },
  { id: 'csk-2', name: 'Ravindra Jadeja', role: 'AR', country: 'IND', overseas: false, priceCr: 18.0, baseTeam: 'CSK', bowlingStyle: 'spin', batRating: 82, bowlRating: 86 },
  { id: 'csk-3', name: 'Matheesha Pathirana', role: 'BOWL', country: 'SL', overseas: true, priceCr: 13.0, baseTeam: 'CSK', bowlingStyle: 'pace', batRating: 34, bowlRating: 91 },
  { id: 'csk-4', name: 'Shivam Dube', role: 'AR', country: 'IND', overseas: false, priceCr: 12.0, baseTeam: 'CSK', bowlingStyle: 'pace', batRating: 87, bowlRating: 60 },
  { id: 'csk-5', name: 'MS Dhoni', role: 'WK', country: 'IND', overseas: false, priceCr: 4.0, baseTeam: 'CSK', bowlingStyle: null, batRating: 86, bowlRating: 30 },
  { id: 'csk-6', name: 'Devon Conway', role: 'WK', country: 'NZ', overseas: true, priceCr: 6.25, baseTeam: 'CSK', bowlingStyle: null, batRating: 88, bowlRating: 30 },
  { id: 'csk-7', name: 'Rachin Ravindra', role: 'AR', country: 'NZ', overseas: true, priceCr: 4.0, baseTeam: 'CSK', bowlingStyle: 'spin', batRating: 84, bowlRating: 70 },
  { id: 'csk-8', name: 'Noor Ahmad', role: 'BOWL', country: 'AFG', overseas: true, priceCr: 10.0, baseTeam: 'CSK', bowlingStyle: 'spin', batRating: 38, bowlRating: 88 },
  { id: 'csk-9', name: 'Khaleel Ahmed', role: 'BOWL', country: 'IND', overseas: false, priceCr: 4.8, baseTeam: 'CSK', bowlingStyle: 'pace', batRating: 35, bowlRating: 82 },
  { id: 'csk-10', name: 'Rahul Tripathi', role: 'BAT', country: 'IND', overseas: false, priceCr: 3.4, baseTeam: 'CSK', bowlingStyle: null, batRating: 80, bowlRating: 32 },
  { id: 'csk-11', name: 'Deepak Hooda', role: 'AR', country: 'IND', overseas: false, priceCr: 1.7, baseTeam: 'CSK', bowlingStyle: 'spin', batRating: 74, bowlRating: 62 },

  // ---- MI ----
  { id: 'mi-1', name: 'Jasprit Bumrah', role: 'BOWL', country: 'IND', overseas: false, priceCr: 18.0, baseTeam: 'MI', bowlingStyle: 'pace', batRating: 40, bowlRating: 98 },
  { id: 'mi-2', name: 'Suryakumar Yadav', role: 'BAT', country: 'IND', overseas: false, priceCr: 16.35, baseTeam: 'MI', bowlingStyle: null, batRating: 96, bowlRating: 30 },
  { id: 'mi-3', name: 'Hardik Pandya', role: 'AR', country: 'IND', overseas: false, priceCr: 16.35, baseTeam: 'MI', bowlingStyle: 'pace', batRating: 87, bowlRating: 84 },
  { id: 'mi-4', name: 'Rohit Sharma', role: 'BAT', country: 'IND', overseas: false, priceCr: 16.3, baseTeam: 'MI', bowlingStyle: null, batRating: 92, bowlRating: 32 },
  { id: 'mi-5', name: 'Tilak Varma', role: 'BAT', country: 'IND', overseas: false, priceCr: 8.0, baseTeam: 'MI', bowlingStyle: 'spin', batRating: 86, bowlRating: 48 },
  { id: 'mi-6', name: 'Trent Boult', role: 'BOWL', country: 'NZ', overseas: true, priceCr: 12.5, baseTeam: 'MI', bowlingStyle: 'pace', batRating: 42, bowlRating: 90 },
  { id: 'mi-7', name: 'Ryan Rickelton', role: 'WK', country: 'SA', overseas: true, priceCr: 1.0, baseTeam: 'MI', bowlingStyle: null, batRating: 81, bowlRating: 30 },
  { id: 'mi-8', name: 'Deepak Chahar', role: 'BOWL', country: 'IND', overseas: false, priceCr: 9.25, baseTeam: 'MI', bowlingStyle: 'pace', batRating: 52, bowlRating: 84 },
  { id: 'mi-9', name: 'Will Jacks', role: 'AR', country: 'ENG', overseas: true, priceCr: 5.25, baseTeam: 'MI', bowlingStyle: 'spin', batRating: 85, bowlRating: 66 },
  { id: 'mi-10', name: 'Mitchell Santner', role: 'AR', country: 'NZ', overseas: true, priceCr: 2.0, baseTeam: 'MI', bowlingStyle: 'spin', batRating: 68, bowlRating: 83 },
  { id: 'mi-11', name: 'Naman Dhir', role: 'BAT', country: 'IND', overseas: false, priceCr: 5.25, baseTeam: 'MI', bowlingStyle: 'spin', batRating: 79, bowlRating: 52 },

  // ---- RCB ----
  { id: 'rcb-1', name: 'Virat Kohli', role: 'BAT', country: 'IND', overseas: false, priceCr: 21.0, baseTeam: 'RCB', bowlingStyle: null, batRating: 96, bowlRating: 35 },
  { id: 'rcb-2', name: 'Rajat Patidar', role: 'BAT', country: 'IND', overseas: false, priceCr: 11.0, baseTeam: 'RCB', bowlingStyle: null, batRating: 87, bowlRating: 30 },
  { id: 'rcb-3', name: 'Josh Hazlewood', role: 'BOWL', country: 'AUS', overseas: true, priceCr: 12.5, baseTeam: 'RCB', bowlingStyle: 'pace', batRating: 36, bowlRating: 92 },
  { id: 'rcb-4', name: 'Phil Salt', role: 'WK', country: 'ENG', overseas: true, priceCr: 11.5, baseTeam: 'RCB', bowlingStyle: null, batRating: 90, bowlRating: 30 },
  { id: 'rcb-5', name: 'Bhuvneshwar Kumar', role: 'BOWL', country: 'IND', overseas: false, priceCr: 10.75, baseTeam: 'RCB', bowlingStyle: 'pace', batRating: 48, bowlRating: 86 },
  { id: 'rcb-6', name: 'Liam Livingstone', role: 'AR', country: 'ENG', overseas: true, priceCr: 8.75, baseTeam: 'RCB', bowlingStyle: 'spin', batRating: 86, bowlRating: 72 },
  { id: 'rcb-7', name: 'Jitesh Sharma', role: 'WK', country: 'IND', overseas: false, priceCr: 11.0, baseTeam: 'RCB', bowlingStyle: null, batRating: 82, bowlRating: 30 },
  { id: 'rcb-8', name: 'Krunal Pandya', role: 'AR', country: 'IND', overseas: false, priceCr: 5.75, baseTeam: 'RCB', bowlingStyle: 'spin', batRating: 72, bowlRating: 80 },
  { id: 'rcb-9', name: 'Yash Dayal', role: 'BOWL', country: 'IND', overseas: false, priceCr: 5.0, baseTeam: 'RCB', bowlingStyle: 'pace', batRating: 35, bowlRating: 81 },
  { id: 'rcb-10', name: 'Tim David', role: 'BAT', country: 'AUS', overseas: true, priceCr: 3.0, baseTeam: 'RCB', bowlingStyle: null, batRating: 86, bowlRating: 40 },
  { id: 'rcb-11', name: 'Suyash Sharma', role: 'BOWL', country: 'IND', overseas: false, priceCr: 2.6, baseTeam: 'RCB', bowlingStyle: 'spin', batRating: 32, bowlRating: 79 },

  // ---- KKR ----
  { id: 'kkr-1', name: 'Venkatesh Iyer', role: 'AR', country: 'IND', overseas: false, priceCr: 23.75, baseTeam: 'KKR', bowlingStyle: 'pace', batRating: 86, bowlRating: 64 },
  { id: 'kkr-2', name: 'Rinku Singh', role: 'BAT', country: 'IND', overseas: false, priceCr: 13.0, baseTeam: 'KKR', bowlingStyle: null, batRating: 89, bowlRating: 30 },
  { id: 'kkr-3', name: 'Sunil Narine', role: 'AR', country: 'WI', overseas: true, priceCr: 12.0, baseTeam: 'KKR', bowlingStyle: 'spin', batRating: 86, bowlRating: 91 },
  { id: 'kkr-4', name: 'Varun Chakaravarthy', role: 'BOWL', country: 'IND', overseas: false, priceCr: 12.0, baseTeam: 'KKR', bowlingStyle: 'spin', batRating: 34, bowlRating: 91 },
  { id: 'kkr-5', name: 'Andre Russell', role: 'AR', country: 'WI', overseas: true, priceCr: 12.0, baseTeam: 'KKR', bowlingStyle: 'pace', batRating: 90, bowlRating: 80 },
  { id: 'kkr-6', name: 'Quinton de Kock', role: 'WK', country: 'SA', overseas: true, priceCr: 3.6, baseTeam: 'KKR', bowlingStyle: null, batRating: 87, bowlRating: 30 },
  { id: 'kkr-7', name: 'Ajinkya Rahane', role: 'BAT', country: 'IND', overseas: false, priceCr: 1.5, baseTeam: 'KKR', bowlingStyle: null, batRating: 80, bowlRating: 30 },
  { id: 'kkr-8', name: 'Harshit Rana', role: 'BOWL', country: 'IND', overseas: false, priceCr: 4.0, baseTeam: 'KKR', bowlingStyle: 'pace', batRating: 42, bowlRating: 85 },
  { id: 'kkr-9', name: 'Anrich Nortje', role: 'BOWL', country: 'SA', overseas: true, priceCr: 6.5, baseTeam: 'KKR', bowlingStyle: 'pace', batRating: 36, bowlRating: 86 },
  { id: 'kkr-10', name: 'Ramandeep Singh', role: 'AR', country: 'IND', overseas: false, priceCr: 4.0, baseTeam: 'KKR', bowlingStyle: 'pace', batRating: 78, bowlRating: 68 },
  { id: 'kkr-11', name: 'Vaibhav Arora', role: 'BOWL', country: 'IND', overseas: false, priceCr: 1.8, baseTeam: 'KKR', bowlingStyle: 'pace', batRating: 34, bowlRating: 79 },

  // ---- SRH ----
  { id: 'srh-1', name: 'Heinrich Klaasen', role: 'WK', country: 'SA', overseas: true, priceCr: 23.0, baseTeam: 'SRH', bowlingStyle: null, batRating: 95, bowlRating: 30 },
  { id: 'srh-2', name: 'Pat Cummins', role: 'BOWL', country: 'AUS', overseas: true, priceCr: 18.0, baseTeam: 'SRH', bowlingStyle: 'pace', batRating: 66, bowlRating: 91 },
  { id: 'srh-3', name: 'Abhishek Sharma', role: 'AR', country: 'IND', overseas: false, priceCr: 14.0, baseTeam: 'SRH', bowlingStyle: 'spin', batRating: 91, bowlRating: 64 },
  { id: 'srh-4', name: 'Travis Head', role: 'BAT', country: 'AUS', overseas: true, priceCr: 14.0, baseTeam: 'SRH', bowlingStyle: 'spin', batRating: 95, bowlRating: 52 },
  { id: 'srh-5', name: 'Ishan Kishan', role: 'WK', country: 'IND', overseas: false, priceCr: 11.25, baseTeam: 'SRH', bowlingStyle: null, batRating: 86, bowlRating: 30 },
  { id: 'srh-6', name: 'Mohammed Shami', role: 'BOWL', country: 'IND', overseas: false, priceCr: 10.0, baseTeam: 'SRH', bowlingStyle: 'pace', batRating: 38, bowlRating: 90 },
  { id: 'srh-7', name: 'Harshal Patel', role: 'BOWL', country: 'IND', overseas: false, priceCr: 8.0, baseTeam: 'SRH', bowlingStyle: 'pace', batRating: 48, bowlRating: 85 },
  { id: 'srh-8', name: 'Nitish Reddy', role: 'AR', country: 'IND', overseas: false, priceCr: 6.0, baseTeam: 'SRH', bowlingStyle: 'pace', batRating: 83, bowlRating: 72 },
  { id: 'srh-9', name: 'Adam Zampa', role: 'BOWL', country: 'AUS', overseas: true, priceCr: 2.4, baseTeam: 'SRH', bowlingStyle: 'spin', batRating: 36, bowlRating: 86 },
  { id: 'srh-10', name: 'Rahul Chahar', role: 'BOWL', country: 'IND', overseas: false, priceCr: 3.2, baseTeam: 'SRH', bowlingStyle: 'spin', batRating: 40, bowlRating: 80 },
  { id: 'srh-11', name: 'Abhinav Manohar', role: 'BAT', country: 'IND', overseas: false, priceCr: 3.2, baseTeam: 'SRH', bowlingStyle: null, batRating: 76, bowlRating: 32 },

  // ---- PBKS ----
  { id: 'pbks-1', name: 'Shreyas Iyer', role: 'BAT', country: 'IND', overseas: false, priceCr: 26.75, baseTeam: 'PBKS', bowlingStyle: null, batRating: 91, bowlRating: 30 },
  { id: 'pbks-2', name: 'Arshdeep Singh', role: 'BOWL', country: 'IND', overseas: false, priceCr: 18.0, baseTeam: 'PBKS', bowlingStyle: 'pace', batRating: 36, bowlRating: 91 },
  { id: 'pbks-3', name: 'Yuzvendra Chahal', role: 'BOWL', country: 'IND', overseas: false, priceCr: 18.0, baseTeam: 'PBKS', bowlingStyle: 'spin', batRating: 32, bowlRating: 92 },
  { id: 'pbks-4', name: 'Marcus Stoinis', role: 'AR', country: 'AUS', overseas: true, priceCr: 11.0, baseTeam: 'PBKS', bowlingStyle: 'pace', batRating: 86, bowlRating: 74 },
  { id: 'pbks-5', name: 'Glenn Maxwell', role: 'AR', country: 'AUS', overseas: true, priceCr: 4.2, baseTeam: 'PBKS', bowlingStyle: 'spin', batRating: 87, bowlRating: 76 },
  { id: 'pbks-6', name: 'Marco Jansen', role: 'AR', country: 'SA', overseas: true, priceCr: 7.0, baseTeam: 'PBKS', bowlingStyle: 'pace', batRating: 66, bowlRating: 86 },
  { id: 'pbks-7', name: 'Prabhsimran Singh', role: 'WK', country: 'IND', overseas: false, priceCr: 4.0, baseTeam: 'PBKS', bowlingStyle: null, batRating: 81, bowlRating: 30 },
  { id: 'pbks-8', name: 'Shashank Singh', role: 'BAT', country: 'IND', overseas: false, priceCr: 5.5, baseTeam: 'PBKS', bowlingStyle: null, batRating: 83, bowlRating: 38 },

  // ---- GT / DC / RR / LSG Stars ----
  { id: 'lsg-1', name: 'Rishabh Pant', role: 'WK', country: 'IND', overseas: false, priceCr: 27.0, baseTeam: 'LSG', bowlingStyle: null, batRating: 93, bowlRating: 30 },
  { id: 'lsg-2', name: 'Nicholas Pooran', role: 'WK', country: 'WI', overseas: true, priceCr: 21.0, baseTeam: 'LSG', bowlingStyle: null, batRating: 94, bowlRating: 30 },
  { id: 'lsg-3', name: 'Ravi Bishnoi', role: 'BOWL', country: 'IND', overseas: false, priceCr: 11.0, baseTeam: 'LSG', bowlingStyle: 'spin', batRating: 36, bowlRating: 88 },
  { id: 'lsg-4', name: 'David Miller', role: 'BAT', country: 'SA', overseas: true, priceCr: 7.5, baseTeam: 'LSG', bowlingStyle: null, batRating: 88, bowlRating: 30 },
  { id: 'gt-1', name: 'Rashid Khan', role: 'AR', country: 'AFG', overseas: true, priceCr: 18.0, baseTeam: 'GT', bowlingStyle: 'spin', batRating: 72, bowlRating: 95 },
  { id: 'gt-2', name: 'Shubman Gill', role: 'BAT', country: 'IND', overseas: false, priceCr: 16.5, baseTeam: 'GT', bowlingStyle: null, batRating: 93, bowlRating: 30 },
  { id: 'gt-3', name: 'Jos Buttler', role: 'WK', country: 'ENG', overseas: true, priceCr: 15.75, baseTeam: 'GT', bowlingStyle: null, batRating: 94, bowlRating: 30 },
  { id: 'gt-4', name: 'Sai Sudharsan', role: 'BAT', country: 'IND', overseas: false, priceCr: 8.5, baseTeam: 'GT', bowlingStyle: null, batRating: 88, bowlRating: 30 },
  { id: 'gt-5', name: 'Kagiso Rabada', role: 'BOWL', country: 'SA', overseas: true, priceCr: 10.75, baseTeam: 'GT', bowlingStyle: 'pace', batRating: 45, bowlRating: 91 },
  { id: 'dc-1', name: 'Axar Patel', role: 'AR', country: 'IND', overseas: false, priceCr: 16.5, baseTeam: 'DC', bowlingStyle: 'spin', batRating: 80, bowlRating: 88 },
  { id: 'dc-2', name: 'KL Rahul', role: 'WK', country: 'IND', overseas: false, priceCr: 14.0, baseTeam: 'DC', bowlingStyle: null, batRating: 90, bowlRating: 30 },
  { id: 'dc-3', name: 'Kuldeep Yadav', role: 'BOWL', country: 'IND', overseas: false, priceCr: 13.25, baseTeam: 'DC', bowlingStyle: 'spin', batRating: 35, bowlRating: 91 },
  { id: 'dc-4', name: 'Mitchell Starc', role: 'BOWL', country: 'AUS', overseas: true, priceCr: 11.75, baseTeam: 'DC', bowlingStyle: 'pace', batRating: 48, bowlRating: 92 },
  { id: 'dc-5', name: 'Tristan Stubbs', role: 'BAT', country: 'SA', overseas: true, priceCr: 10.0, baseTeam: 'DC', bowlingStyle: 'spin', batRating: 87, bowlRating: 46 },
  { id: 'rr-1', name: 'Sanju Samson', role: 'WK', country: 'IND', overseas: false, priceCr: 18.0, baseTeam: 'RR', bowlingStyle: null, batRating: 90, bowlRating: 30 },
  { id: 'rr-2', name: 'Yashasvi Jaiswal', role: 'BAT', country: 'IND', overseas: false, priceCr: 18.0, baseTeam: 'RR', bowlingStyle: null, batRating: 92, bowlRating: 32 },
  { id: 'rr-3', name: 'Riyan Parag', role: 'AR', country: 'IND', overseas: false, priceCr: 14.0, baseTeam: 'RR', bowlingStyle: 'spin', batRating: 84, bowlRating: 66 },
  { id: 'rr-4', name: 'Jofra Archer', role: 'BOWL', country: 'ENG', overseas: true, priceCr: 12.5, baseTeam: 'RR', bowlingStyle: 'pace', batRating: 52, bowlRating: 90 },
  { id: 'rr-5', name: 'Shimron Hetmyer', role: 'BAT', country: 'WI', overseas: true, priceCr: 11.0, baseTeam: 'RR', bowlingStyle: null, batRating: 85, bowlRating: 30 },
] as const;

export function getPlayerById(id: string): AuctionPlayer | undefined {
  return IPL_AUCTION_POOL.find((p) => p.id === id);
}

export function getIplTeam(code: string): IplTeamMeta | undefined {
  return IPL_TEAMS.find((t) => t.code === code);
}

export function validateDraftXI(playerIds: string[], label: string): { ok: boolean; error?: string; players?: AuctionPlayer[]; spentCr?: number } {
  if (playerIds.length !== 11) {
    return { ok: false, error: `${label} must have exactly 11 players (got ${playerIds.length}).` };
  }
  if (new Set(playerIds).size !== 11) {
    return { ok: false, error: `${label} contains duplicate players.` };
  }
  const players: AuctionPlayer[] = [];
  for (const id of playerIds) {
    const p = getPlayerById(id);
    if (!p) return { ok: false, error: `Unknown player id '${id}' in ${label}.` };
    players.push(p);
  }
  const overseas = players.filter((p) => p.overseas).length;
  if (overseas > 4) {
    return { ok: false, error: `${label} has ${overseas} overseas players (IPL limit is max 4).` };
  }
  const wks = players.filter((p) => p.role === 'WK').length;
  if (wks < 1) {
    return { ok: false, error: `${label} needs at least 1 Wicket-Keeper (WK).` };
  }
  const bowlingOpts = players.filter((p) => p.role === 'BOWL' || p.role === 'AR').length;
  if (bowlingOpts < 4) {
    return { ok: false, error: `${label} needs at least 4 bowling options (BOWL or AR).` };
  }
  const spentCr = Number(players.reduce((s, p) => s + p.priceCr, 0).toFixed(2));
  if (spentCr > IPL_PURSE_CR) {
    return { ok: false, error: `${label} exceeded purse (${spentCr} Cr > ${IPL_PURSE_CR} Cr).` };
  }
  return { ok: true, players, spentCr };
}
