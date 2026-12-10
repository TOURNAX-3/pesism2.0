import type { Metadata } from 'next';
import { topScorers } from '@tournax/core';
import { deriveChampion, fetchSeasonCompetition, fullMatchHistory } from '@/lib/season-competition';
import { CompetitionComingSoon } from '@/components/competition-coming-soon';

export const metadata: Metadata = { title: 'Hall of Fame · TOURNAX' };
export const dynamic = 'force-dynamic';

type SeasonRecap = {
  season: number;
  championName: string;
  championTeamName: string | null;
  runnerUpName: string;
  runnerUpTeamName: string | null;
  winnerGoals: number;
  runnerUpGoals: number;
  goldenBoot: { name: string; goals: number } | null;
};

/** TOURNAX is on Season 3 — probes every season number up to the current one and keeps whichever
 * actually have a played final. Never fabricates a season or a result. */
async function loadCompletedSeasons(): Promise<SeasonRecap[]> {
  const recaps: SeasonRecap[] = [];
  for (let season = 1; season <= 3; season++) {
    const competition = await fetchSeasonCompetition(season);
    if (!competition) continue;
    const champion = deriveChampion(competition);
    if (!champion) continue;

    const scorers = topScorers(competition.players.map((p) => p.id), fullMatchHistory(competition));
    const leader = scorers[0];
    const leaderPlayer = leader ? competition.players.find((p) => p.id === leader.playerId) ?? null : null;

    recaps.push({
      season,
      championName: champion.winnerName,
      championTeamName: champion.winnerTeamName,
      runnerUpName: champion.runnerUpName,
      runnerUpTeamName: champion.runnerUpTeamName,
      winnerGoals: champion.winnerGoals,
      runnerUpGoals: champion.runnerUpGoals,
      goldenBoot: leaderPlayer && leader ? { name: leaderPlayer.name, goals: leader.goals } : null,
    });
  }
  return recaps.sort((a, b) => b.season - a.season);
}

export default async function HallOfFamePage() {
  const seasons = await loadCompletedSeasons();

  return (
    <section className="section" style={{ paddingTop: 'calc(var(--header-h) + 2rem)' }}>
      <div className="container">
        <div className="section__head">
          <h2 className="h2">Hall of fame.</h2>
          <p className="lead">Every champion TOURNAX has crowned, season by season.</p>
        </div>

        {seasons.length ? (
          <div className="group-tables">
            {seasons.map((s) => (
              <div className="card" data-reveal key={s.season}>
                <div className="card__head">
                  <h3>Season {s.season}</h3>
                  <span className="pill pill--success">Champion</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '.6rem', padding: '0 0 .25rem' }}>
                  <p style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700 }}>
                    {s.championName}
                    {s.championTeamName ? <span style={{ color: 'var(--muted-foreground)', fontWeight: 500 }}> &middot; {s.championTeamName}</span> : null}
                  </p>
                  <p style={{ margin: 0, fontSize: '.9rem', color: 'var(--muted-foreground)' }}>
                    Runner-up: {s.runnerUpName}
                    {s.runnerUpTeamName ? <> &middot; {s.runnerUpTeamName}</> : null}
                  </p>
                  <p style={{ margin: 0, fontSize: '.9rem', color: 'var(--muted-foreground)' }}>
                    Beat {s.runnerUpTeamName ?? s.runnerUpName} {s.winnerGoals}&ndash;{s.runnerUpGoals} in the final
                  </p>
                  {s.goldenBoot ? (
                    <p style={{ margin: 0, fontSize: '.9rem' }}>
                      Golden Boot: {s.goldenBoot.name} ({s.goldenBoot.goals})
                    </p>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="card" data-reveal>
            <CompetitionComingSoon label="No champions crowned yet — the first final hasn't been played." />
          </div>
        )}
      </div>
    </section>
  );
}
