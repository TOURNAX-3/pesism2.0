import type { Match, MatchStatus } from '@tournax/core';
import type { MatchStage, MatchStatsInput, TournamentStatusValue } from '@/lib/tournax-api';

const API_BASE = process.env.TOURNAX_API_URL ?? 'http://localhost:8080';
const CURRENT_SEASON = 3;

const COUNTS_IN_TABLE = new Set<MatchStatus>(['confirmed', 'resolved', 'forfeit']);

export type SeasonPlayer = {
  id: string;
  name: string;
  gamingUsername: string;
  city: string | null;
  avatarUrl: string | null;
  teamName: string | null;
  crestUrl: string | null;
  groupLetter: 'A' | 'B' | null;
  skillTag: string | null;
};

export type KnockoutMatch = Match & { stage: MatchStage };

export type SeasonCompetition = {
  season: number;
  knockoutQualifiers: number;
  points: { win: number; draw: number; loss: number };
  status: TournamentStatusValue;
  currentMatchday: number | null;
  currentMatchdayDeadlineAt: string | null;
  totalMatchdays: number;
  players: SeasonPlayer[];
  /** League-stage matches only — the shape every existing standings/top-scorer consumer expects. */
  matches: Match[];
  /** Quarter-final/semi-final/final matches, for the knockout bracket view. */
  knockoutMatches: KnockoutMatch[];
  playerNames: Record<string, string>;
  hasResults: boolean;
};

type ApiCompetition = {
  season: number;
  knockoutQualifiers: number;
  pointsWin: number;
  pointsDraw: number;
  pointsLoss: number;
  status: TournamentStatusValue;
  currentMatchday: number | null;
  currentMatchdayDeadlineAt: string | null;
  totalMatchdays: number;
  players: Array<{
    id: string;
    name: string;
    gamingUsername: string;
    city?: string | null;
    avatarUrl?: string | null;
    teamName?: string | null;
    crestUrl?: string | null;
    groupLetter?: 'A' | 'B' | null;
    skillTag?: string | null;
  }>;
  matches: Array<{
    id: string;
    matchday: number;
    stage: MatchStage;
    homeId: string;
    awayId: string;
    homeGoals: number | null;
    awayGoals: number | null;
    status: MatchStatus;
  }>;
};

export async function fetchSeasonCompetition(season = CURRENT_SEASON): Promise<SeasonCompetition | null> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/seasons/${season}/competition`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as ApiCompetition;
    const allMatches: KnockoutMatch[] = data.matches.map((m) => ({
      id: m.id,
      matchday: m.matchday,
      stage: m.stage,
      homeId: m.homeId,
      awayId: m.awayId,
      homeGoals: m.homeGoals,
      awayGoals: m.awayGoals,
      status: m.status,
    }));
    const matches = allMatches.filter((m) => m.stage === 'league');
    const knockoutMatches = allMatches.filter((m) => m.stage !== 'league');
    const playerNames: Record<string, string> = {};
    for (const p of data.players) {
      playerNames[p.id] = p.name;
    }
    const hasResults = matches.some(
      (m) => COUNTS_IN_TABLE.has(m.status) && m.homeGoals !== null && m.awayGoals !== null,
    );
    return {
      season: data.season,
      knockoutQualifiers: data.knockoutQualifiers,
      points: { win: data.pointsWin, draw: data.pointsDraw, loss: data.pointsLoss },
      status: data.status,
      currentMatchday: data.currentMatchday ?? null,
      currentMatchdayDeadlineAt: data.currentMatchdayDeadlineAt ?? null,
      totalMatchdays: data.totalMatchdays,
      players: data.players.map((p) => ({
        id: p.id,
        name: p.name,
        gamingUsername: p.gamingUsername,
        city: p.city ?? null,
        avatarUrl: p.avatarUrl ?? null,
        teamName: p.teamName ?? null,
        crestUrl: p.crestUrl ?? null,
        groupLetter: p.groupLetter ?? null,
        skillTag: p.skillTag ?? null,
      })),
      matches,
      knockoutMatches,
      playerNames,
      hasResults,
    };
  } catch {
    return null;
  }
}

/**
 * Every counted match across the whole season — league plus qualifiers/QF/SF/final — for
 * leaderboards that should span the full tournament (Golden Boot, most wins, best defence).
 * Standings (`computeStandings`/`rankGroup`) stay league-only; don't feed this to those.
 */
export function fullMatchHistory(competition: SeasonCompetition): Match[] {
  return [...competition.matches, ...competition.knockoutMatches];
}

export type ChampionBanner = {
  winnerName: string;
  winnerTeamName: string | null;
  runnerUpName: string;
  runnerUpTeamName: string | null;
  winnerGoals: number;
  runnerUpGoals: number;
};

/**
 * Champion banner info for the home hero, derived straight from the grand-final fixture —
 * returns null until that match is actually played (counted), never hardcoded.
 */
export function deriveChampion(competition: SeasonCompetition): ChampionBanner | null {
  const final = competition.knockoutMatches.find((m) => m.stage === 'grand_final');
  if (!final || final.homeGoals === null || final.awayGoals === null) return null;
  if (!['confirmed', 'resolved', 'forfeit'].includes(final.status)) return null;

  const homeWon = final.homeGoals >= final.awayGoals;
  const winnerId = homeWon ? final.homeId : final.awayId;
  const runnerUpId = homeWon ? final.awayId : final.homeId;
  const winner = competition.players.find((p) => p.id === winnerId);
  const runnerUp = competition.players.find((p) => p.id === runnerUpId);
  if (!winner || !runnerUp) return null;

  return {
    winnerName: winner.name,
    winnerTeamName: winner.teamName,
    runnerUpName: runnerUp.name,
    runnerUpTeamName: runnerUp.teamName,
    winnerGoals: homeWon ? final.homeGoals : final.awayGoals,
    runnerUpGoals: homeWon ? final.awayGoals : final.homeGoals,
  };
}

export type MatchSide = {
  playerId: string;
  playerName: string;
  avatarUrl: string | null;
  teamName: string | null;
  crestUrl: string | null;
};

export type MatchDetail = {
  id: string;
  matchday: number;
  stage: MatchStage;
  status: MatchStatus;
  home: MatchSide;
  away: MatchSide;
  homeGoals: number | null;
  awayGoals: number | null;
  stats: MatchStatsInput | null;
};

export async function fetchMatchDetail(matchId: string, season = CURRENT_SEASON): Promise<MatchDetail | null> {
  try {
    const res = await fetch(`${API_BASE}/api/v1/seasons/${season}/matches/${matchId}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as MatchDetail;
  } catch {
    return null;
  }
}
