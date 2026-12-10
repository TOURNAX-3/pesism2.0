import { createHash } from 'node:crypto';
import {
  computeStandings,
  rankGroup,
  topScorers,
  mostWins,
  bestDefence,
  positionsAfterMatchday,
  cleanSheetCount,
  longestCleanSheetRun,
  blanksCount,
  biggestHaul,
  type Match,
  type PlayerId,
  type StandingRow,
} from '@tournax/core';
import { fetchSeasonCompetition, type SeasonCompetition, type SeasonPlayer, type KnockoutMatch } from '@/lib/season-competition';
import { isCountedMatch } from '@/lib/matchday-status';
import { initialsFor } from '@/lib/crest';
import { formatMatchdayDeadline } from '@/lib/format-deadline';
import type { Badge, ChaserRow, Fixture, Movement, Side, TableRowData, Tie } from './types';
import * as sample from './sample-data';

function isUsableImage(url: string | null | undefined): url is string {
  if (!url) return false;
  const lower = url.toLowerCase();
  return lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg');
}

function badgeFor(p: SeasonPlayer): Badge {
  const teamName = p.teamName ?? 'Team pending';
  return {
    teamName,
    crestUrl: isUsableImage(p.crestUrl) ? p.crestUrl : null,
  };
}

function sideFor(p: SeasonPlayer): Side {
  return { ...badgeFor(p), playerName: p.name, photoUrl: isUsableImage(p.avatarUrl) ? p.avatarUrl : null };
}

export function posterVersion(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 12);
}

function formatDeadline(iso: string | null): string {
  if (!iso) return '';
  return `Deadline: ${formatMatchdayDeadline(iso)}`;
}

/** Standard single-elimination seeding: seed i plays seed (n+1-i) in the first round. */
function firstRoundPairs(n: number): Array<[number, number]> {
  const pairs: Array<[number, number]> = [];
  for (let i = 1; i <= n / 2; i++) pairs.push([i, n + 1 - i]);
  return pairs;
}

function bracketSlotForSeed(seed: number, qualifiers: number): number {
  const pairs = firstRoundPairs(qualifiers);
  const idx = pairs.findIndex(([a, b]) => a === seed || b === seed);
  return idx + 1;
}

async function loadCompetition() {
  return fetchSeasonCompetition();
}

function playerMap(players: SeasonPlayer[]): Map<PlayerId, SeasonPlayer> {
  return new Map(players.map((p) => [p.id, p]));
}

function leaguePositions(playerIds: PlayerId[], matches: Match[], points: { win: number; draw: number; loss: number }) {
  const table = computeStandings(playerIds, matches, points);
  const out = new Map<PlayerId, number>();
  table.forEach((row, i) => out.set(row.playerId, i + 1));
  return out;
}

// ---------------------------------------------------------------------------
// Matchday preview
// ---------------------------------------------------------------------------

export type MatchdayPreviewData = { matchday: number; deadline: string; fixtures: Fixture[]; bye: Side | null };

export async function getMatchdayPreviewData(matchday: number, useSample: boolean): Promise<MatchdayPreviewData | null> {
  if (useSample) {
    // Cycle the three real densities: 5 fixtures/no bye, 7 fixtures/no bye (14 players, even),
    // 6 fixtures + bye (13 players, odd) — matchday % 3 picks between them.
    const cycle = matchday % 3;
    if (cycle === 1) {
      return {
        matchday,
        deadline: 'Deadline: Sun, 23 Nov · 11:59 PM IST',
        fixtures: sample.sampleFixtures7,
        bye: null,
      };
    }
    if (cycle === 2) {
      return {
        matchday,
        deadline: 'Deadline: Sun, 23 Nov · 11:59 PM IST',
        fixtures: sample.sampleFixtures6,
        bye: sample.sampleBye,
      };
    }
    return {
      matchday,
      deadline: 'Deadline: Sun, 23 Nov · 11:59 PM IST',
      fixtures: sample.sampleFixtures5,
      bye: null,
    };
  }
  const comp = await loadCompetition();
  if (!comp) return null;
  if (comp.currentMatchday !== matchday) return null;

  const players = playerMap(comp.players);
  const mdMatches = comp.matches.filter((m) => m.matchday === matchday);
  if (!mdMatches.length) return null;

  const fixtures: Fixture[] = [];
  const playing = new Set<PlayerId>();
  for (const m of mdMatches) {
    const home = players.get(m.homeId);
    const away = players.get(m.awayId);
    if (!home || !away) continue;
    fixtures.push({ home: sideFor(home), away: sideFor(away) });
    playing.add(m.homeId);
    playing.add(m.awayId);
  }

  let bye: Side | null = null;
  if (comp.players.length % 2 === 1) {
    const byePlayer = comp.players.find((p) => !playing.has(p.id));
    bye = byePlayer ? sideFor(byePlayer) : null;
  }

  return { matchday, deadline: formatDeadline(comp.currentMatchdayDeadlineAt), fixtures, bye };
}

// ---------------------------------------------------------------------------
// Table after matchday
// ---------------------------------------------------------------------------

export type MatchdayTableData = { matchday: number; rows: TableRowData[] };

export async function getMatchdayTableData(matchday: number, useSample: boolean): Promise<MatchdayTableData | null> {
  if (useSample) {
    const rows = matchday >= 4 ? sample.sampleTableRows14 : sample.sampleTableRows10;
    return { matchday, rows };
  }
  const comp = await loadCompetition();
  if (!comp) return null;

  const mdMatches = comp.matches.filter((m) => m.matchday === matchday);
  if (!mdMatches.length || !mdMatches.every(isCountedMatch)) return null;

  const playerIds = comp.players.map((p) => p.id);
  const upTo = comp.matches.filter((m) => m.matchday <= matchday);
  const table = computeStandings(playerIds, upTo, comp.points);

  const afterPrev = matchday > 1 ? positionsAfterMatchday(playerIds, comp.matches, comp.points, matchday - 1) : null;
  const afterNow = positionsAfterMatchday(playerIds, comp.matches, comp.points, matchday);

  const players = playerMap(comp.players);
  const rows: TableRowData[] = table.map((row, i) => {
    const pos = i + 1;
    const player = players.get(row.playerId);
    const movement = afterPrev
      ? (() => {
          const before = afterPrev[row.playerId];
          const now = afterNow[row.playerId];
          if (before == null || now == null) return null;
          return now < before ? 'up' : now > before ? 'down' : 'same';
        })()
      : null;
    return {
      ...(player ? badgeFor(player) : { teamName: 'Team pending' }),
      pos,
      player: player?.name ?? '—',
      played: row.played,
      won: row.won,
      drawn: row.drawn,
      lost: row.lost,
      goalDiff: row.goalDiff,
      points: row.points,
      movement,
      qualifies: pos <= comp.knockoutQualifiers,
      isLeader: pos === 1,
      cutBefore: pos === comp.knockoutQualifiers + 1 && comp.players.length > comp.knockoutQualifiers,
    };
  });

  return { matchday, rows };
}

// ---------------------------------------------------------------------------
// Group-stage tables (Group A / Group B)
// ---------------------------------------------------------------------------

/** Group-stage table row: the base poster row shape plus the raw goals a group table displays
 * instead of goal difference (goalDiff is still populated for type compatibility, just unused). */
export type GroupTableRowData = TableRowData & { goalsFor: number; goalsAgainst: number };

export type GroupTablesData = { matchday: number; groupA: GroupTableRowData[]; groupB: GroupTableRowData[] };

/** A group's standing rows, each player's stats aggregated from ALL of their matches (including
 * cross-group ones), but only that group's players listed, ranked with the group tie-break order. */
function groupRows(letter: 'A' | 'B', comp: SeasonCompetition, allRows: StandingRow[]): StandingRow[] {
  const ids = new Set(comp.players.filter((p) => p.groupLetter === letter).map((p) => p.id));
  return rankGroup(allRows.filter((r) => ids.has(r.playerId)), comp.matches, comp.points);
}

/** That group's ranking (via `rankGroup`) using only matches up to and including `matchday`. */
function groupPositionsAtMatchday(
  letter: 'A' | 'B',
  comp: SeasonCompetition,
  matchday: number,
): Map<PlayerId, number> {
  const upTo = comp.matches.filter((m) => m.matchday <= matchday);
  const allRows = computeStandings(comp.players.map((p) => p.id), upTo, comp.points);
  const ranked = groupRows(letter, { ...comp, matches: upTo }, allRows);
  const out = new Map<PlayerId, number>();
  ranked.forEach((row, i) => out.set(row.playerId, i + 1));
  return out;
}

/** Per-player movement within their own group (rankGroup position) between matchday-1 and
 * matchday. Empty on matchday 1 — there's no earlier group ranking to compare against. */
function groupMovement(letter: 'A' | 'B', comp: SeasonCompetition, matchday: number): Record<PlayerId, Movement> {
  const out: Record<PlayerId, Movement> = {};
  if (matchday <= 1) return out;

  const before = groupPositionsAtMatchday(letter, comp, matchday - 1);
  const after = groupPositionsAtMatchday(letter, comp, matchday);
  for (const [id, now] of after) {
    const prev = before.get(id);
    if (prev == null) continue;
    out[id] = now < prev ? 'up' : now > prev ? 'down' : 'same';
  }
  return out;
}

function toGroupTableRows(
  ranked: StandingRow[],
  players: Map<PlayerId, SeasonPlayer>,
  movement: Record<PlayerId, Movement>,
): GroupTableRowData[] {
  return ranked.map((row, i) => {
    const pos = i + 1;
    const player = players.get(row.playerId);
    return {
      ...(player ? badgeFor(player) : { teamName: 'Team pending' }),
      pos,
      player: player?.name ?? '—',
      played: row.played,
      won: row.won,
      drawn: row.drawn,
      lost: row.lost,
      goalDiff: row.goalDiff,
      goalsFor: row.goalsFor,
      goalsAgainst: row.goalsAgainst,
      points: row.points,
      movement: movement[row.playerId] ?? null,
      qualifies: pos <= 3,
      isLeader: pos === 1,
      cutBefore: false,
      posTier: pos <= 3 ? 'top' : pos <= 5 ? 'mid' : 'out',
    };
  });
}

export async function getGroupTablesData(matchday: number, useSample: boolean): Promise<GroupTablesData | null> {
  if (useSample) {
    // Sample rows carry movement for matchday > 1; matchday 1 has no prior round to compare against.
    const clearMovement = (rows: GroupTableRowData[]) =>
      matchday <= 1 ? rows.map((r) => ({ ...r, movement: null })) : rows;
    return {
      matchday,
      groupA: clearMovement(sample.sampleGroupTableRowsA),
      groupB: clearMovement(sample.sampleGroupTableRowsB),
    };
  }
  const comp = await loadCompetition();
  if (!comp) return null;

  const mdMatches = comp.matches.filter((m) => m.matchday === matchday);
  if (!mdMatches.length || !mdMatches.every(isCountedMatch)) return null;

  const allRows = computeStandings(comp.players.map((p) => p.id), comp.matches, comp.points);
  const players = playerMap(comp.players);

  return {
    matchday,
    groupA: toGroupTableRows(groupRows('A', comp, allRows), players, groupMovement('A', comp, matchday)),
    groupB: toGroupTableRows(groupRows('B', comp, allRows), players, groupMovement('B', comp, matchday)),
  };
}

// ---------------------------------------------------------------------------
// Qualifiers (Group A/B 4th & 5th play-off)
// ---------------------------------------------------------------------------

export async function getQualifiersData(useSample: boolean): Promise<KnockoutPreviewData | null> {
  if (useSample) return { ties: sample.sampleQualifierTies, deadline: 'Matchday 10 · Two places left. Win or go home' };
  const comp = await loadCompetition();
  if (!comp) return null;

  const allRows = computeStandings(comp.players.map((p) => p.id), comp.matches, comp.points);
  const players = playerMap(comp.players);
  const a = groupRows('A', comp, allRows);
  const b = groupRows('B', comp, allRows);
  if (a.length < 5 || b.length < 5) return null;

  const a4 = players.get(a[3].playerId);
  const a5 = players.get(a[4].playerId);
  const b4 = players.get(b[3].playerId);
  const b5 = players.get(b[4].playerId);
  if (!a4 || !a5 || !b4 || !b5) return null;

  const ties: Tie[] = [
    { label: 'QUALIFIER 1', home: sideFor(a4), away: sideFor(b5) },
    { label: 'QUALIFIER 2', home: sideFor(b4), away: sideFor(a5) },
  ];
  return { ties, deadline: 'Matchday 10 · Two places left. Win or go home' };
}

// ---------------------------------------------------------------------------
// Knockout previews (QF / SF / Final)
// ---------------------------------------------------------------------------

export type KnockoutPreviewData = { ties: Tie[]; deadline: string };

async function knockoutContext() {
  const comp = await loadCompetition();
  if (!comp) return null;
  const playerIds = comp.players.map((p) => p.id);
  const positions = leaguePositions(playerIds, comp.matches, comp.points);
  const players = playerMap(comp.players);
  return { comp, positions, players };
}

function tieFromMatch(m: KnockoutMatch, players: Map<PlayerId, SeasonPlayer>): Tie | null {
  const home = players.get(m.homeId);
  const away = players.get(m.awayId);
  if (!home || !away) return null;
  return { label: '', home: sideFor(home), away: sideFor(away) };
}

export async function getQuarterFinalsData(useSample: boolean): Promise<KnockoutPreviewData | null> {
  if (useSample) return { ties: sample.sampleQfTies, deadline: 'Win or go home · Deadline: Sun, 18 Jan · 11:59 PM IST' };
  const ctx = await knockoutContext();
  if (!ctx) return null;
  const { comp, positions, players } = ctx;
  const qfMatches = comp.knockoutMatches.filter(
    (m) => m.stage === 'quarter_final' && players.has(m.homeId) && players.has(m.awayId),
  );
  if (qfMatches.length < comp.knockoutQualifiers / 2) return null;

  const withSlot = qfMatches
    .map((m) => {
      const tie = tieFromMatch(m, players)!;
      const posHome = positions.get(m.homeId) ?? 999;
      const posAway = positions.get(m.awayId) ?? 999;
      const slot = bracketSlotForSeed(Math.min(posHome, posAway), comp.knockoutQualifiers);
      return { slot, tie: { ...tie, label: `QF${slot}` } };
    })
    .sort((a, b) => a.slot - b.slot);

  return { ties: withSlot.map((x) => x.tie), deadline: 'Win or go home · Deadline: Sun, 18 Jan · 11:59 PM IST' };
}

export async function getSemiFinalsData(useSample: boolean): Promise<KnockoutPreviewData | null> {
  if (useSample) return { ties: sample.sampleSfTies, deadline: 'Four left. Two make the final · Deadline: Sun, 25 Jan · 11:59 PM IST' };
  const ctx = await knockoutContext();
  if (!ctx) return null;
  const { comp, positions, players } = ctx;
  const sfMatches = comp.knockoutMatches.filter(
    (m) => m.stage === 'semi_final' && players.has(m.homeId) && players.has(m.awayId),
  );
  if (sfMatches.length < 2) return null;

  const withSlot = sfMatches
    .map((m) => {
      const tie = tieFromMatch(m, players)!;
      const posHome = positions.get(m.homeId) ?? 999;
      const posAway = positions.get(m.awayId) ?? 999;
      const qfA = bracketSlotForSeed(posHome, comp.knockoutQualifiers);
      const qfB = bracketSlotForSeed(posAway, comp.knockoutQualifiers);
      const lo = Math.min(qfA, qfB);
      const hi = Math.max(qfA, qfB);
      return { slot: lo, qfLo: lo, qfHi: hi, tie };
    })
    .sort((a, b) => a.slot - b.slot)
    .map((x, i) => ({ ...x, tie: { ...x.tie, label: `SF${i + 1} · WINNER QF${x.qfLo} v WINNER QF${x.qfHi}` } }));

  return { ties: withSlot.map((x) => x.tie), deadline: 'Four left. Two make the final · Deadline: Sun, 25 Jan · 11:59 PM IST' };
}

export type FinalPreviewData = { home: Side; away: Side; dateLine: string };

export async function getFinalPreviewData(useSample: boolean): Promise<FinalPreviewData | null> {
  if (useSample) return { ...sample.sampleFinal, dateLine: 'One match. One crown · Sun, 1 Feb · 9:00 PM IST' };
  const comp = await loadCompetition();
  if (!comp) return null;
  const final = comp.knockoutMatches.find((m) => m.stage === 'grand_final');
  if (!final) return null;
  const players = playerMap(comp.players);
  const home = players.get(final.homeId);
  const away = players.get(final.awayId);
  if (!home || !away) return null;
  return { home: sideFor(home), away: sideFor(away), dateLine: 'One match. One crown · Sun, 1 Feb · 9:00 PM IST' };
}

// ---------------------------------------------------------------------------
// Knockout bracket
// ---------------------------------------------------------------------------

export type BracketBoxRow = Side & { score: string; won: boolean | null; pens?: string };
export type BracketBox = { rows: BracketBoxRow[] };
export type BracketData = {
  qfGroups: Array<{ boxes: BracketBox[] }>;
  sf: BracketBox[];
  finalDate: string | null;
};

export async function getBracketData(useSample: boolean): Promise<BracketData | null> {
  if (useSample) {
    return sample.sampleBracket as unknown as BracketData;
  }
  const comp = await loadCompetition();
  if (!comp) return null;
  const qfMatches = comp.knockoutMatches.filter((m) => m.stage === 'quarter_final');
  const qfDone = qfMatches.length >= comp.knockoutQualifiers / 2 && qfMatches.every(isCountedMatch);
  if (!qfDone) return null;

  const players = playerMap(comp.players);
  const positions = leaguePositions(comp.players.map((p) => p.id), comp.matches, comp.points);

  const slotted = qfMatches
    .map((m) => {
      const posHome = positions.get(m.homeId) ?? 999;
      const posAway = positions.get(m.awayId) ?? 999;
      const slot = bracketSlotForSeed(Math.min(posHome, posAway), comp.knockoutQualifiers);
      return { slot, m };
    })
    .sort((a, b) => a.slot - b.slot);

  const qfBoxes: BracketBox[] = slotted.map(({ m }) => {
    const home = players.get(m.homeId);
    const away = players.get(m.awayId);
    if (!home || !away) return { rows: [] };
    const homeWon = (m.homeGoals ?? 0) > (m.awayGoals ?? 0);
    return {
      rows: [
        { ...sideFor(home), score: String(m.homeGoals ?? ''), won: homeWon },
        { ...sideFor(away), score: String(m.awayGoals ?? ''), won: !homeWon },
      ],
    };
  });
  // Pair QF boxes into their two bracket groups (QF1+QF2, QF3+QF4) for the connector layout.
  const qfGroups = [{ boxes: qfBoxes.slice(0, 2) }, { boxes: qfBoxes.slice(2, 4) }];

  const sfMatches = comp.knockoutMatches.filter((m) => m.stage === 'semi_final');
  const sf: BracketBox[] = sfMatches.slice(0, 2).map((m) => {
    const home = players.get(m.homeId);
    const away = players.get(m.awayId);
    if (!home || !away) return { rows: [] };
    const played = isCountedMatch(m);
    return {
      rows: [
        { ...sideFor(home), score: played ? String(m.homeGoals) : '–', won: played ? (m.homeGoals ?? 0) > (m.awayGoals ?? 0) : null },
        { ...sideFor(away), score: played ? String(m.awayGoals) : '–', won: played ? (m.awayGoals ?? 0) > (m.homeGoals ?? 0) : null },
      ],
    };
  });
  while (sf.length < 2) sf.push({ rows: [] });

  const final = comp.knockoutMatches.find((m) => m.stage === 'grand_final');
  const finalDate = final ? 'Sun, 1 Feb' : null;

  return { qfGroups, sf, finalDate };
}

// ---------------------------------------------------------------------------
// Awards — all gated on the grand final being counted
// ---------------------------------------------------------------------------

async function seasonOverContext() {
  const comp = await loadCompetition();
  if (!comp) return null;
  const final = comp.knockoutMatches.find((m) => m.stage === 'grand_final');
  if (!final || !isCountedMatch(final)) return null;
  const players = playerMap(comp.players);
  const allMatches = [...comp.matches, ...comp.knockoutMatches];
  return { comp, final, players, allMatches };
}

export type ChampionData = {
  winner: Side;
  scoreLine: string;
  record: { won: number; drawn: number; lost: number };
  goalsScored: number;
};

export async function getChampionData(useSample: boolean, forceDraw = false): Promise<ChampionData | null> {
  if (useSample) {
    return forceDraw
      ? { ...sample.sampleChampion, scoreLine: 'Drew 2–2 (won on the night)' }
      : (sample.sampleChampion as ChampionData);
  }
  const ctx = await seasonOverContext();
  if (!ctx) return null;
  const { final, players, allMatches } = ctx;

  // Goals alone can't break a draw (no shootout field in the data model) — fall back to the
  // home side so the function stays total; the copy itself still reads correctly as a draw.
  const homeWon = (final.homeGoals ?? 0) >= (final.awayGoals ?? 0);
  const winnerId = homeWon ? final.homeId : final.awayId;
  const loserId = homeWon ? final.awayId : final.homeId;
  const winner = players.get(winnerId);
  const loser = players.get(loserId);
  if (!winner || !loser) return null;

  const isDraw = final.homeGoals === final.awayGoals;
  const winnerGoals = homeWon ? final.homeGoals : final.awayGoals;
  const loserGoals = homeWon ? final.awayGoals : final.homeGoals;
  const scoreLine = isDraw ? `Drew ${winnerGoals}–${loserGoals}` : `Beat ${loser.teamName ?? loser.name} ${winnerGoals}–${loserGoals}`;

  const standing = computeStandings([winnerId], allMatches, ctx.comp.points)[0];

  return {
    winner: sideFor(winner),
    scoreLine,
    record: { won: standing?.won ?? 0, drawn: standing?.drawn ?? 0, lost: standing?.lost ?? 0 },
    goalsScored: standing?.goalsFor ?? 0,
  };
}

export type LeagueShieldData = {
  leader: Side;
  points: number;
  clearOfSecond: number;
  pointsPerMatch: number;
  record: { won: number; drawn: number; lost: number };
  goalDiff: number;
  goalsScored: number;
  goalsConceded: number;
  totalMatchdays: number;
  chasers: ChaserRow[];
};

export async function getLeagueShieldData(useSample: boolean): Promise<LeagueShieldData | null> {
  if (useSample) return sample.sampleLeagueShield;
  const ctx = await seasonOverContext();
  if (!ctx) return null;
  const { comp, players } = ctx;
  const table = computeStandings(comp.players.map((p) => p.id), comp.matches, comp.points);
  const leaderRow = table[0];
  const leader = players.get(leaderRow.playerId);
  if (!leader) return null;

  const chasers: ChaserRow[] = table.slice(1, 5).map((row, i) => {
    const p = players.get(row.playerId);
    return { ...(p ? badgeFor(p) : sample.sampleLeagueShield.chasers[0]), pos: i + 2, player: p?.name ?? '—', value: String(row.points) };
  });

  const played = leaderRow.won + leaderRow.drawn + leaderRow.lost;

  return {
    leader: sideFor(leader),
    points: leaderRow.points,
    clearOfSecond: leaderRow.points - (table[1]?.points ?? 0),
    pointsPerMatch: played ? Number((leaderRow.points / played).toFixed(2)) : 0,
    record: { won: leaderRow.won, drawn: leaderRow.drawn, lost: leaderRow.lost },
    goalDiff: leaderRow.goalDiff,
    goalsScored: leaderRow.goalsFor,
    goalsConceded: leaderRow.goalsAgainst,
    totalMatchdays: comp.totalMatchdays,
    chasers,
  };
}

export type GoldenBootData = {
  leader: Side;
  goals: number;
  clearOfSecond: number;
  goalsPerMatch: number;
  matches: number;
  goalDiff: number;
  biggestHaul: { goals: number; opponentShort: string } | null;
  blanks: number;
  chasers: ChaserRow[];
};

export async function getGoldenBootData(useSample: boolean): Promise<GoldenBootData | null> {
  if (useSample) return sample.sampleGoldenBoot;
  const ctx = await seasonOverContext();
  if (!ctx) return null;
  const { comp, players, allMatches } = ctx;
  const playerIds = comp.players.map((p) => p.id);
  // Golden Boot counts every stage — league, qualifiers, QF/SF/final — not league goals alone.
  const scorers = topScorers(playerIds, allMatches);
  const leaderEntry = scorers[0];
  const leader = players.get(leaderEntry.playerId);
  if (!leader) return null;

  const leaderRow = computeStandings([leaderEntry.playerId], allMatches, comp.points)[0];
  const haul = biggestHaul(leaderEntry.playerId, allMatches);
  const opponent = haul ? players.get(haul.opponentId) : null;

  const chasers: ChaserRow[] = scorers.slice(1, 5).map((s, i) => {
    const p = players.get(s.playerId);
    return { ...(p ? badgeFor(p) : sample.sampleGoldenBoot.chasers[0]), pos: i + 2, player: p?.name ?? '—', value: String(s.goals) };
  });

  return {
    leader: sideFor(leader),
    goals: leaderEntry.goals,
    clearOfSecond: leaderEntry.goals - (scorers[1]?.goals ?? 0),
    goalsPerMatch: leaderRow.played ? Number((leaderEntry.goals / leaderRow.played).toFixed(2)) : 0,
    matches: leaderRow.played,
    goalDiff: leaderRow.goalDiff,
    biggestHaul: haul && opponent ? { goals: haul.goals, opponentShort: initialsFor(opponent.teamName ?? opponent.name) } : null,
    blanks: blanksCount(leaderEntry.playerId, allMatches),
    chasers,
  };
}

export type GoldenGloveData = {
  leader: Side;
  conceded: number;
  matches: number;
  wins: number;
  fewerThanSecond: number;
  concededPerMatch: number;
  cleanSheets: number;
  longestRun: number;
  chasers: ChaserRow[];
};

export async function getGoldenGloveData(useSample: boolean): Promise<GoldenGloveData | null> {
  if (useSample) return sample.sampleGoldenGlove;
  const ctx = await seasonOverContext();
  if (!ctx) return null;
  const { comp, players, allMatches } = ctx;
  const playerIds = comp.players.map((p) => p.id);
  // Best defence counts every stage — league, qualifiers, QF/SF/final — not league goals alone.
  const defence = bestDefence(playerIds, allMatches);
  const maxPlayed = Math.max(0, ...defence.map((r) => r.played));
  const eligible = defence.filter((r) => r.played >= maxPlayed && r.played > 0);
  if (!eligible.length) return null;

  const winCounts = mostWins(playerIds, allMatches);
  const winsById = new Map(winCounts.map((w) => [w.playerId, w.wins]));
  const goalDiffById = new Map(
    computeStandings(playerIds, allMatches, comp.points).map((r) => [r.playerId, r.goalDiff]),
  );

  eligible.sort((a, b) => {
    if (a.conceded !== b.conceded) return a.conceded - b.conceded;
    const csA = cleanSheetCount(a.playerId, allMatches);
    const csB = cleanSheetCount(b.playerId, allMatches);
    if (csA !== csB) return csB - csA;
    return (goalDiffById.get(b.playerId) ?? 0) - (goalDiffById.get(a.playerId) ?? 0);
  });

  const winnerRow = eligible[0];
  const leader = players.get(winnerRow.playerId);
  if (!leader) return null;

  const ranked = [...defence].sort((a, b) => a.conceded - b.conceded);
  const second = ranked.find((r) => r.playerId !== winnerRow.playerId);

  const chasers: ChaserRow[] = ranked
    .filter((r) => r.playerId !== winnerRow.playerId)
    .slice(0, 4)
    .map((row, i) => {
      const p = players.get(row.playerId);
      return { ...(p ? badgeFor(p) : sample.sampleGoldenGlove.chasers[0]), pos: i + 2, player: p?.name ?? '—', value: String(row.conceded) };
    });

  return {
    leader: sideFor(leader),
    conceded: winnerRow.conceded,
    matches: winnerRow.played,
    wins: winsById.get(winnerRow.playerId) ?? 0,
    fewerThanSecond: (second?.conceded ?? winnerRow.conceded) - winnerRow.conceded,
    concededPerMatch: winnerRow.played ? Number((winnerRow.conceded / winnerRow.played).toFixed(2)) : 0,
    cleanSheets: cleanSheetCount(winnerRow.playerId, allMatches),
    longestRun: longestCleanSheetRun(winnerRow.playerId, allMatches),
    chasers,
  };
}
