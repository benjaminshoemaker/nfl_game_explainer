export interface NotablePlay {
  id: string; game: string; match: string; time: string; quarter: number;
  type: string; text: string; cleanText: string; delta: number; swing: number;
  benefit: string; before: number; after: number; rank: number;
  playerNames?: Record<string, string>;
  sourceTeam?: string; ballBefore?: string | null; ballAfter?: string | null; down?: number | null; distance?: number | null;
  scoreBefore?: {home: number; away: number} | null; scoreAfter?: {home: number; away: number} | null;
}
export interface NotableSequence {
  game: string; match: string; start: string; end: string; before: number;
  after: number; swing: number; benefit: string; plays: NotablePlay[]; topTenOverlap: number;
}
export interface NotableGame {
  game: string; match: string; score: string; status: string; statusDetail: string;
  movement: number | null; checkpoints: Record<string, number | null>; n: number;
  missing: number; uncertain: number; coverage: 'complete' | 'partial' | 'stale' | 'unavailable' | 'not-started';
  warnings?: string[];
  fetchedAt: string | null; lastPlayAt: string | null;
}
export interface NotableWeek {
  season: number; seasonType: number; week: number; asOf: string; final: boolean;
  complete: boolean; state: string; startedGames: number; unavailableGames: number;
  options: {week: number; seasonType: number; label: string}[];
  plays: number; leaders: NotablePlay[]; sequences: NotableSequence[]; games: NotableGame[];
  cohorts: {type: string; n: number; leader: NotablePlay}[];
}
export function weekLabel(week: number, kind: number) {
  if (kind === 3) return ({1: 'Wild Card', 2: 'Divisional Round', 3: 'Conference Championship', 5: 'Super Bowl'} as Record<number, string>)[week] || `Postseason week ${week}`;
  return `${kind === 1 ? 'Preseason week' : 'Week'} ${week}`;
}
export function playDescription(play: NotablePlay) {
  return play.cleanText.replace(/\((?:No Huddle, )?Shotgun\)|\(No Huddle\)/g, '')
    .replace(/\b([A-Z])\.([A-Z][a-z])/g, '$1. $2').replace(/\bWAS\b/g, 'WSH')
    .replace(/\bTOUCHDOWN\b/g, 'Touchdown').replace(/\bINTERCEPTED\b/g, 'intercepted').replace(/\bPENALTY\b/g, 'Penalty')
    .replace(/\s+/g, ' ').trim();
}
