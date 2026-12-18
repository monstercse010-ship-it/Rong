import { useEffect, useRef, useState } from 'react';
import type {
  LeaderboardPayload,
  RoomView,
  RoundSummary,
  TeamId,
} from '@rong/shared';
import { SUIT_INFO } from './PlayingCard';

interface RoundResultDialogProps {
  open: boolean;
  summary: RoundSummary | null;
  room: RoomView;
  isMatchOver: boolean;
  matchWinnerTeam: TeamId | null;
  isHost: boolean;
  onNextRound: () => void;
  onRematch: () => void;
  onLeave: () => void;
}

export function RoundResultDialog({
  open,
  summary,
  room,
  isMatchOver,
  matchWinnerTeam,
  isHost,
  onNextRound,
  onRematch,
  onLeave,
}: RoundResultDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!summary) return null;

  const bidderName =
    summary.bidderSeatIndex !== null
      ? room.seats[summary.bidderSeatIndex]?.name
      : '—';

  return (
    <dialog
      ref={ref}
      aria-labelledby="round-result-title"
      {...({ closedby: 'none' } as Record<string, string>)}
      onCancel={(e) => e.preventDefault()}
    >
      <div className="dialog-header">
        <h1 id="round-result-title">
          {isMatchOver
            ? `Match Over — Team ${(matchWinnerTeam ?? 0) + 1} Wins!`
            : `Round ${summary.roundNumber} Result`}
        </h1>
      </div>

      {summary.voidReason === 'all_skipped' ? (
        <p>Everyone skipped bidding. Round was void and cards are being re-dealt.</p>
      ) : (
        <>
          <p>
            <strong>{bidderName}</strong> (Team {(summary.biddingTeam ?? 0) + 1})
            bid <strong>{summary.bidAmount}</strong> with{' '}
            <strong>
              {summary.trumpSuit
                ? `${SUIT_INFO[summary.trumpSuit].symbol} ${SUIT_INFO[summary.trumpSuit].label}`
                : '—'}
            </strong>{' '}
            as trump —{' '}
            <strong
              style={{
                color: summary.bidMet ? 'var(--accent-emerald)' : 'var(--danger)',
              }}
            >
              {summary.bidMet ? 'Dak Purno! (+Bid)' : 'Bid Failed (-Bid)'}
            </strong>
          </p>

          {summary.lastTrickVoided && (
            <p style={{ color: 'var(--accent-gold)', fontSize: '0.9rem' }}>
              Note: Both Jokers clashed on the final trick, so that trick was void.
            </p>
          )}

          <table className="score-table">
            <caption>Round &amp; Match Totals</caption>
            <thead>
              <tr>
                <th scope="col">Team</th>
                <th scope="col">Tricks Won</th>
                <th scope="col">Round Change</th>
                <th scope="col">Total Score</th>
              </tr>
            </thead>
            <tbody>
              {[0, 1].map((teamIdx) => (
                <tr key={teamIdx}>
                  <th scope="row">Team {teamIdx + 1}</th>
                  <td>{summary.teamTricks[teamIdx]}</td>
                  <td>
                    {summary.scoreDeltas[teamIdx] > 0
                      ? `+${summary.scoreDeltas[teamIdx]}`
                      : summary.scoreDeltas[teamIdx]}
                  </td>
                  <td>
                    <strong>{summary.teamTotalsAfter[teamIdx]}</strong> / 21
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'flex-end',
          gap: '0.6rem',
          marginBlockStart: '1rem',
        }}
      >
        <button type="button" className="btn btn-danger" onClick={onLeave}>
          Leave Room
        </button>
        {isMatchOver ? (
          isHost ? (
            <button
              type="button"
              className="btn btn-primary"
              autoFocus
              onClick={onRematch}
            >
              Play Rematch
            </button>
          ) : (
            <span style={{ alignSelf: 'center', color: 'var(--text-muted)' }}>
              Waiting for host to start rematch...
            </span>
          )
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            autoFocus
            onClick={onNextRound}
          >
            Deal Next Round
          </button>
        )}
      </div>
    </dialog>
  );
}

interface LeaderboardDialogProps {
  open: boolean;
  room: RoomView | null;
  onClose: () => void;
}

export function LeaderboardDialog({
  open,
  room,
  onClose,
}: LeaderboardDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<'match' | 'global'>(room ? 'match' : 'global');
  const [globalData, setGlobalData] = useState<LeaderboardPayload | null>(null);
  const [loadingGlobal, setLoadingGlobal] = useState(false);

  useEffect(() => {
    if (!room) {
      setTab('global');
    }
  }, [room]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open || tab !== 'global') return;
    let cancelled = false;
    setLoadingGlobal(true);
    fetch('/api/leaderboard')
      .then((res) => res.json() as Promise<LeaderboardPayload>)
      .then((data) => {
        if (!cancelled) {
          setGlobalData(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setGlobalData(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingGlobal(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, tab]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="leaderboard-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={onClose}
    >
      <div className="dialog-header">
        <h1 id="leaderboard-title">Leaderboard</h1>
        <button
          type="button"
          className="btn btn-sm"
          aria-label="Close leaderboard"
          onClick={onClose}
        >
          Close
        </button>
      </div>

      {room && (
        <div
          className="segmented-row"
          style={{ marginBlockEnd: '1rem' }}
          role="group"
          aria-label="Leaderboard view"
        >
          <button
            type="button"
            className="segmented-btn"
            aria-pressed={tab === 'match'}
            onClick={() => setTab('match')}
          >
            Current Match
          </button>
          <button
            type="button"
            className="segmented-btn"
            aria-pressed={tab === 'global'}
            onClick={() => setTab('global')}
          >
            Global Rankings
          </button>
        </div>
      )}

      {tab === 'match' && room ? (
        <>
          <p style={{ margin: '0 0 0.75rem', color: 'var(--text-muted)' }}>
            First team to <strong>+21</strong> wins (or opponent drops to{' '}
            <strong>-21</strong>).
          </p>

          <div className="teams-grid" style={{ marginBlock: '0.5rem 1rem' }}>
            {[0, 1].map((teamIdx) => (
              <div key={teamIdx} className={`team-column team-${teamIdx}`}>
                <h2>
                  Team {teamIdx + 1}: {room.teamScores[teamIdx]} pts
                </h2>
                <div style={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                  {room.seats
                    .filter((s) => s.team === teamIdx)
                    .map((s) => s.name)
                    .join(' · ')}
                </div>
              </div>
            ))}
          </div>

          {room.roundHistory.length === 0 ? (
            <p style={{ color: 'var(--text-muted)' }}>No completed rounds yet.</p>
          ) : (
            <table className="score-table">
              <caption>Round-by-Round History</caption>
              <thead>
                <tr>
                  <th scope="col">Rd</th>
                  <th scope="col">Bid</th>
                  <th scope="col">Tricks</th>
                  <th scope="col">T1</th>
                  <th scope="col">T2</th>
                </tr>
              </thead>
              <tbody>
                {room.roundHistory.map((r) => (
                  <tr key={r.roundNumber}>
                    <td>#{r.roundNumber}</td>
                    <td>
                      {r.voidReason === 'all_skipped'
                        ? 'Void (All Skip)'
                        : `T${(r.biddingTeam ?? 0) + 1} · ${r.bidAmount} ${r.trumpSuit ? SUIT_INFO[r.trumpSuit].symbol : ''}`}
                    </td>
                    <td>
                      {r.voidReason === 'all_skipped'
                        ? '—'
                        : `${r.teamTricks[0]}–${r.teamTricks[1]}`}
                    </td>
                    <td>{r.teamTotalsAfter[0]}</td>
                    <td>{r.teamTotalsAfter[1]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      ) : (
        <div>
          <p style={{ margin: '0 0 0.75rem', fontSize: '0.86rem', color: 'var(--text-muted)' }}>
            {globalData?.configured
              ? 'Synced live with Supabase.'
              : 'Showing local session history (set SUPABASE_URL & SUPABASE_PUBLISHABLE_KEY in .env to persist across restarts).'}
          </p>

          {loadingGlobal ? (
            <p style={{ color: 'var(--text-muted)' }}>Loading global rankings...</p>
          ) : !globalData || globalData.players.length === 0 ? (
            <p style={{ color: 'var(--text-muted)' }}>
              No finished matches recorded yet. Complete a match to ±21 to appear here!
            </p>
          ) : (
            <>
              <table className="score-table">
                <caption>Top Players</caption>
                <thead>
                  <tr>
                    <th scope="col">Player</th>
                    <th scope="col">Wins</th>
                    <th scope="col">Matches</th>
                    <th scope="col">Total Pts</th>
                  </tr>
                </thead>
                <tbody>
                  {globalData.players.map((p) => (
                    <tr key={p.playerName}>
                      <th scope="row">{p.playerName}</th>
                      <td>{p.matchesWon}</td>
                      <td>{p.matchesPlayed}</td>
                      <td>{p.totalPoints}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {globalData.recentMatches.length > 0 && (
                <table className="score-table">
                  <caption>Recent Matches</caption>
                  <thead>
                    <tr>
                      <th scope="col">Room</th>
                      <th scope="col">Mode</th>
                      <th scope="col">Winner</th>
                      <th scope="col">Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {globalData.recentMatches.slice(0, 8).map((m) => (
                      <tr key={m.id}>
                        <td>{m.roomCode}</td>
                        <td>{m.mode}P</td>
                        <td>Team {m.winnerTeam + 1}</td>
                        <td>
                          {m.team0Score} : {m.team1Score}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </div>
      )}
    </dialog>
  );
}

interface RulesDialogProps {
  open: boolean;
  onClose: () => void;
}

export function RulesDialog({ open, onClose }: RulesDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="rules-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={onClose}
    >
      <div className="dialog-header">
        <h1 id="rules-title">How to Play Rong</h1>
        <button
          type="button"
          className="btn btn-sm"
          aria-label="Close rules"
          onClick={onClose}
        >
          Close
        </button>
      </div>
      <ul style={{ paddingInlineStart: '1.25rem', display: 'grid', gap: '0.5rem' }}>
        <li>
          <strong>Modes:</strong> 6 players (3v3, 9 cards each, full 54-card deck)
          or 4 players (2v2, 13 cards each, 2♦ &amp; 2♣ removed, both Jokers kept).
        </li>
        <li>
          <strong>Bidding (Dak):</strong> Bid 5–9 tricks (10s/turn) or skip.
          If everyone skips, cards are re-dealt. Winner picks Trump within 15s
          and leads the first trick.
        </li>
        <li>
          <strong>Following Suit:</strong> Play a card of the led suit or a Joker
          (&ldquo;wish&rdquo;). If void in the led suit, play any card (including trump).
        </li>
        <li>
          <strong>Jokers:</strong> Jokers beat trump and Aces. Only the{' '}
          <em>first</em> Joker played in a trick counts. On the final trick, if
          both Jokers clash, that trick is void!
        </li>
        <li>
          <strong>Dak Purno Scoring:</strong> Bidding team earns{' '}
          <strong>+bid</strong> if they meet/exceed the bid, or{' '}
          <strong>-bid</strong> if they fall short. First team to{' '}
          <strong>+21</strong> wins (or opponent reaches <strong>-21</strong>).
        </li>
      </ul>
    </dialog>
  );
}
