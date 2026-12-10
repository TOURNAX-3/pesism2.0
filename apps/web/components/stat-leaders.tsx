import type { CSSProperties } from 'react';
import { TeamCrest } from './team-crest';
import type { PlayerCrestInfo } from './league-table';

/** Generic ranked stat list — same visual shape as `TopScorers`, for any single-number leaderboard. */
export function StatLeaders({
  rows,
  unit,
  playerNames,
  playerCrests,
}: {
  rows: Array<{ playerId: string; value: number }>;
  unit: string;
  playerNames: Record<string, string>;
  playerCrests?: Record<string, PlayerCrestInfo>;
}) {
  const top = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ol className="scorers" data-split>
      {rows.map((r, i) => {
        const crest = playerCrests?.[r.playerId];
        return (
          <li className="scorer" key={r.playerId}>
            <span className="scorer__pos">{String(i + 1).padStart(2, '0')}</span>
            <span className="scorer__name" style={{ display: 'inline-flex', alignItems: 'center', gap: '.5rem' }}>
              {crest ? (
                <TeamCrest teamName={crest.teamName} crestUrl={crest.crestUrl} size={18} />
              ) : null}
              {playerNames[r.playerId] ?? r.playerId}
            </span>
            <span className="scorer__goals">
              {r.value}
              <small>{unit}</small>
            </span>
            <span className="scorer__bar" aria-hidden="true">
              <i style={{ '--w': (r.value / top).toFixed(3) } as CSSProperties} />
            </span>
          </li>
        );
      })}
    </ol>
  );
}
