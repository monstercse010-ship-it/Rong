import { useEffect, useRef, useState } from 'react';
import type {
  BotDifficulty,
  LeaderboardPayload,
  RoomView,
  RoundSummary,
  TeamId,
} from '@rong/shared';
import { SUIT_META } from './Card';
import { getApiBaseUrl } from '../hooks/useGameSocket';
import { getTeamColor, getTeamName } from '../theme/teams';
import {
  AvatarGraphic,
  PRESET_AVATARS,
  processAvatarFile,
} from '../utils/avatars';

interface AddBotDialogProps {
  open: boolean;
  seatNumber: number | null;
  onSelectDifficulty: (difficulty: BotDifficulty) => void;
  onClose: () => void;
}

export function AddBotDialog({
  open,
  seatNumber,
  onSelectDifficulty,
  onClose,
}: AddBotDialogProps) {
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
      aria-labelledby="add-bot-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={onClose}
    >
      <div className="dialog-header">
        <h1 id="add-bot-title">
          Add Bot{seatNumber ? ` to Seat ${seatNumber}` : ''}
        </h1>
        <button
          type="button"
          className="btn btn-sm"
          aria-label="Cancel add bot"
          onClick={onClose}
        >
          Close
        </button>
      </div>
      <p style={{ margin: '0 0 1rem', color: 'var(--text-muted)' }}>
        Choose bot difficulty:
      </p>
      <div style={{ display: 'grid', gap: '0.6rem' }}>
        <button
          type="button"
          className="btn"
          autoFocus
          onClick={() => onSelectDifficulty('easy')}
        >
          Easy
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => onSelectDifficulty('medium')}
        >
          Medium
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => onSelectDifficulty('high')}
        >
          High
        </button>
      </div>
    </dialog>
  );
}

interface RoundResultDialogProps {
  open: boolean;
  summary: RoundSummary | null;
  room: RoomView;
  isMatchOver: boolean;
  matchWinnerTeam: TeamId | null;
  isHost: boolean;
  onNextRound: () => void;
  onPlayAgain: () => void;
  onGiveSeatToObserver?: () => void;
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
  onPlayAgain,
  onGiveSeatToObserver,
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
            ? `Match Over — ${getTeamName(matchWinnerTeam ?? 0)} Wins!`
            : `Round ${summary.roundNumber} Result`}
        </h1>
      </div>

      {summary.voidReason === 'all_skipped' ? (
        <p>Everyone passed during bidding. Round was void and cards were redealt.</p>
      ) : summary.voidReason === 'number_only_dismissed' ? (
        <p>Void (number-only hand, dismissed). Cards were redealt.</p>
      ) : (
        <>
          {summary.surrenderLabel ? (
            <>
              <p
                data-testid="round-surrender-reason"
                style={{ color: 'var(--accent-gold)', fontWeight: 700, fontSize: '0.98rem' }}
              >
                {summary.surrenderLabel}
              </p>
              <p>
                <strong>{bidderName}</strong> (
                <strong style={{ color: getTeamColor(summary.biddingTeam ?? 0) }}>
                  {getTeamName(summary.biddingTeam ?? 0)}
                </strong>
                ) bid <strong>{summary.bidAmount}</strong>
                {summary.trumpSuit ? (
                  <>
                    {' '}with{' '}
                    <strong>
                      {`${SUIT_META[summary.trumpSuit].symbol} ${SUIT_META[summary.trumpSuit].label}`}
                    </strong>{' '}
                    as trump
                  </>
                ) : null}
                .
              </p>
            </>
          ) : (
            <p>
              <strong>{bidderName}</strong> (
              <strong style={{ color: getTeamColor(summary.biddingTeam ?? 0) }}>
                {getTeamName(summary.biddingTeam ?? 0)}
              </strong>
              ) bid{' '}
              <strong>{summary.bidAmount}</strong> with{' '}
              <strong>
                {summary.trumpSuit
                  ? `${SUIT_META[summary.trumpSuit].symbol} ${SUIT_META[summary.trumpSuit].label}`
                  : '—'}
              </strong>{' '}
              as trump —{' '}
              <strong
                style={{
                  color: summary.bidMet ? 'var(--accent-emerald)' : 'var(--danger)',
                }}
              >
                {summary.bidMet ? 'Bid Met (+Bid)' : 'Bid Missed (-Bid)'}
              </strong>
            </p>
          )}

          {summary.skipReason && (
            <p
              data-testid="round-skip-reason"
              style={{ color: 'var(--accent-gold)', fontWeight: 700, fontSize: '0.92rem' }}
            >
              {summary.skipReason}
            </p>
          )}

          {summary.lastTrickVoided && (
            <p style={{ color: 'var(--accent-gold)', fontSize: '0.9rem' }}>
              Both Jokers clashed on the final trick, so that trick was void.
            </p>
          )}

          <table className="score-table">
            <caption>Round &amp; Match Totals</caption>
            <thead>
              <tr>
                <th scope="col">Team</th>
                <th scope="col">Tricks Won</th>
                <th scope="col">Score Change</th>
                <th scope="col">Match Total</th>
              </tr>
            </thead>
            <tbody>
              {[0, 1].map((teamIdx) => (
                <tr key={teamIdx}>
                  <th
                    scope="row"
                    style={{ color: getTeamColor(teamIdx as TeamId) }}
                  >
                    {getTeamName(teamIdx as TeamId)}
                  </th>
                  <td>{summary.teamTricks[teamIdx]}</td>
                  <td>
                    {summary.scoreDeltas[teamIdx] > 0
                      ? `+${summary.scoreDeltas[teamIdx]}`
                      : summary.scoreDeltas[teamIdx]}
                  </td>
                  <td>
                    <strong>{summary.teamTotalsAfter[teamIdx]}</strong> / 26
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
        {!isMatchOver &&
          !room?.isObserver &&
          room?.mySeatIndex !== null &&
          (room?.observerCount ?? 0) > 0 &&
          onGiveSeatToObserver && (
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="give-seat-observer-btn"
              onClick={onGiveSeatToObserver}
            >
              Give seat to observer
            </button>
          )}
        {isMatchOver ? (
          isHost ? (
            <button
              type="button"
              className="btn btn-primary"
              autoFocus
              onClick={onPlayAgain}
            >
              Play again
            </button>
          ) : (
            <span style={{ alignSelf: 'center', color: 'var(--text-muted)' }}>
              Waiting for host to click Play again...
            </span>
          )
        ) : room?.isObserver || room?.mySeatIndex === null ? (
          <span style={{ alignSelf: 'center', color: 'var(--text-muted)' }}>
            Waiting for players to start next round...
          </span>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            autoFocus
            onClick={onNextRound}
          >
            Next Round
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
    if (!room) setTab('global');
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
    fetch(`${getApiBaseUrl()}/api/leaderboard`)
      .then((res) => res.json() as Promise<LeaderboardPayload>)
      .then((data) => {
        if (!cancelled) setGlobalData(data);
      })
      .catch(() => {
        if (!cancelled) setGlobalData(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingGlobal(false);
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
            First team to <strong>+26</strong> wins (or opponent drops to{' '}
            <strong>-26</strong>).
          </p>

          <div className="teams-grid" style={{ marginBlock: '0.5rem 1rem' }}>
            {[0, 1].map((teamIdx) => (
              <div key={teamIdx} className={`team-column team-${teamIdx}`}>
                <h2 style={{ color: getTeamColor(teamIdx as TeamId) }}>
                  {getTeamName(teamIdx as TeamId)}: {room.teamScores[teamIdx]} pts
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
                  <th scope="col">{getTeamName(0)}</th>
                  <th scope="col">{getTeamName(1)}</th>
                </tr>
              </thead>
              <tbody>
                {room.roundHistory.map((r) => (
                  <tr key={r.roundNumber}>
                    <td>#{r.roundNumber}</td>
                    <td>
                      {r.voidReason === 'all_skipped'
                        ? 'Void (All Pass)'
                        : r.voidReason === 'number_only_dismissed'
                          ? 'Void (number-only hand, dismissed)'
                          : `${getTeamName((r.biddingTeam ?? 0) as TeamId)} · ${r.bidAmount} ${r.trumpSuit ? SUIT_META[r.trumpSuit].symbol : ''}`}
                    </td>
                    <td>
                      {r.voidReason !== null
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
          {loadingGlobal ? (
            <p style={{ color: 'var(--text-muted)' }}>Loading rankings...</p>
          ) : !globalData || globalData.players.length === 0 ? (
            <p style={{ color: 'var(--text-muted)' }}>
              No finished matches recorded yet.
            </p>
          ) : (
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
          <strong>Modes:</strong> 6 players (3v3, 9 cards each, 54-card deck)
          or 4 players (2v2, 13 cards each, 2♦ &amp; 2♣ removed, both Jokers kept).
        </li>
        <li>
          <strong>Bidding:</strong> Bid 5–9 tricks (10s/turn) or pass. If
          everyone passes, cards are redealt. Highest bidder chooses Trump within
          15s and leads the first trick.
        </li>
        <li>
          <strong>Following Suit:</strong> Play a card of the led suit or a Joker.
          If void in the led suit, play any card (including trump).
        </li>
        <li>
          <strong>Jokers:</strong> Jokers beat trump and Aces. Only the{' '}
          <em>first</em> Joker played in a trick counts. On the final trick, if
          two Jokers clash, that trick is void.
        </li>
        <li>
          <strong>Scoring:</strong> Bidding team earns <strong>+bid</strong> if
          they meet/exceed the bid, or <strong>-bid</strong> if they miss. First
          team to <strong>+26</strong> wins (or opponent reaches{' '}
          <strong>-26</strong>).
        </li>
      </ul>
    </dialog>
  );
}

interface AvatarPickerDialogProps {
  open: boolean;
  title?: string;
  currentAvatar?: string;
  onSelectAvatar: (avatar: string) => void;
  onClose: () => void;
}

export function AvatarPickerDialog({
  open,
  title = 'Choose Player Avatar',
  currentAvatar,
  onSelectAvatar,
  onClose,
}: AvatarPickerDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    setUploading(true);
    try {
      const dataUrl = await processAvatarFile(file);
      onSelectAvatar(dataUrl);
      onClose();
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Could not load selected image.',
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <dialog
      ref={ref}
      aria-labelledby="avatar-picker-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={onClose}
    >
      <div className="dialog-header">
        <h1 id="avatar-picker-title">{title}</h1>
        <button
          type="button"
          className="btn btn-sm"
          aria-label="Close avatar picker"
          onClick={onClose}
        >
          Close
        </button>
      </div>

      <div className="avatar-gallery-bar">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          data-testid="avatar-file-input"
          className="visually-hidden"
          onChange={handleFileChange}
        />
        <button
          type="button"
          className="btn btn-primary"
          data-testid="avatar-gallery-btn"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
        >
          {uploading ? 'Processing photo...' : 'Upload Photo from Gallery'}
        </button>
        <button
          type="button"
          className="btn btn-sm"
          data-testid="avatar-reset-btn"
          onClick={() => {
            onSelectAvatar('');
            onClose();
          }}
        >
          Use Initials
        </button>
      </div>

      {uploadError && (
        <p role="alert" style={{ color: 'var(--danger)', fontSize: '0.86rem' }}>
          {uploadError}
        </p>
      )}

      <p style={{ margin: '0.75rem 0 0.5rem', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
        Or choose an avatar ({PRESET_AVATARS.length} presets):
      </p>

      <div className="avatar-preset-grid" role="group" aria-label="Preset avatars">
        {PRESET_AVATARS.map((preset) => {
          const isSelected = currentAvatar === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              className={`avatar-preset-btn ${isSelected ? 'is-selected' : ''}`}
              data-testid={`avatar-option-${preset.id}`}
              aria-label={preset.label}
              aria-pressed={isSelected}
              title={preset.label}
              onClick={() => {
                onSelectAvatar(preset.id);
                onClose();
              }}
            >
              <span className="avatar-preset-thumb">
                <AvatarGraphic
                  avatar={preset.id}
                  alt={preset.label}
                  fallbackInitials="P"
                />
              </span>
              <span className="avatar-preset-name">{preset.label}</span>
            </button>
          );
        })}
      </div>
    </dialog>
  );
}

interface SkipRoundDialogProps {
  open: boolean;
  met: boolean;
  biddingTeamName: string;
  bidAmount: number | null;
  onConfirm: () => void;
  onClose: () => void;
}

export function SkipRoundDialog({
  open,
  met,
  biddingTeamName,
  bidAmount,
  onConfirm,
  onClose,
}: SkipRoundDialogProps) {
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

  const noteText = met
    ? 'Bid met. Finish the round now?'
    : 'Bid cannot be met. End the round now?';

  return (
    <dialog
      ref={ref}
      aria-labelledby="skip-round-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={onClose}
    >
      <div className="dialog-header">
        <h1 id="skip-round-title">Skip round</h1>
        <button
          type="button"
          className="btn btn-sm"
          aria-label="Cancel skip"
          onClick={onClose}
        >
          Cancel
        </button>
      </div>
      <p data-testid="skip-dialog-note">{noteText}</p>
      {bidAmount !== null && (
        <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
          {biddingTeamName} will receive{' '}
          <strong>{met ? `+${bidAmount}` : `-${bidAmount}`}</strong> points.
        </p>
      )}
      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          gap: '0.6rem',
          marginBlockStart: '1rem',
        }}
      >
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          autoFocus
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          Confirm Skip
        </button>
      </div>
    </dialog>
  );
}

interface NumberOnlyDecisionDialogProps {
  open: boolean;
  secondsLeft: number;
  handSize: number;
  onDismiss: () => void;
  onCancel: () => void;
}

export function NumberOnlyDecisionDialog({
  open,
  secondsLeft,
  handSize,
  onDismiss,
  onCancel,
}: NumberOnlyDecisionDialogProps) {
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
      aria-labelledby="number-only-title"
      {...({ closedby: 'none' } as Record<string, string>)}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <div className="dialog-header">
        <h1 id="number-only-title">Number-Only Hand</h1>
        <span
          className="room-code-pill"
          data-testid="number-only-countdown"
        >
          {secondsLeft} s
        </span>
      </div>
      <p>
        All {handSize} cards in your hand are number cards (2 to 10, with no
        A, K, Q, J, or Joker). Dismiss this deal for a new hand within{' '}
        <strong>{secondsLeft} s</strong>?
      </p>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'flex-end',
          gap: '0.6rem',
          marginBlockStart: '1rem',
        }}
      >
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          autoFocus
          onClick={onDismiss}
        >
          Dismiss and deal again
        </button>
      </div>
    </dialog>
  );
}

interface SurrenderConfirmDialogProps {
  open: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function SurrenderConfirmDialog({
  open,
  onConfirm,
  onClose,
}: SurrenderConfirmDialogProps) {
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
      data-testid="surrender-confirm-dialog"
      aria-labelledby="surrender-confirm-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={onClose}
    >
      <div className="dialog-header">
        <h1 id="surrender-confirm-title">Surrender this round?</h1>
        <button
          type="button"
          className="btn btn-sm"
          aria-label="Cancel surrender"
          onClick={onClose}
        >
          Close
        </button>
      </div>
      <p style={{ margin: '0 0 1rem', color: 'var(--text-muted)' }}>
        All members of your team must vote Yes within 15 seconds to surrender this round.
      </p>
      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          gap: '0.6rem',
          marginBlockStart: '1rem',
        }}
      >
        <button type="button" className="btn" onClick={onClose}>
          No
        </button>
        <button
          type="button"
          className="btn btn-danger"
          autoFocus
          onClick={() => {
            onConfirm();
            onClose();
          }}
        >
          Yes
        </button>
      </div>
    </dialog>
  );
}
