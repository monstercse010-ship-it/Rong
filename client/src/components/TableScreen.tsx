import { useEffect, useState } from 'react';
import {
  SUITS,
  determineTrickWinner,
  getLegalMoves,
  getValidBids,
  type RoomView,
  type Suit,
  type TurnDeadline,
} from '@rong/shared';
import { Card, SUIT_META } from './Card';
import { CardBackFan, SeatAvatar } from './SeatAvatar';
import { getOvalSlotClass } from './LobbyScreen';

function useCountdown(deadline: TurnDeadline | null): {
  secondsLeft: number;
  pct: number;
} {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!deadline) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [deadline]);

  if (!deadline) {
    return { secondsLeft: 0, pct: 0 };
  }
  const remaining = Math.max(0, deadline.expiresAtMs - now);
  return {
    secondsLeft: Math.ceil(remaining / 1000),
    pct: Math.min(100, Math.max(0, (remaining / deadline.durationMs) * 100)),
  };
}

interface TableScreenProps {
  room: RoomView;
  onPlaceBid: (bid: number | 'skip') => void;
  onSelectTrump: (suit: Suit) => void;
  onPlayCard: (cardId: string) => void;
  onOpenLeaderboard: () => void;
  onOpenRules: () => void;
  onLeaveRoom: () => void;
}

export function TableScreen({
  room,
  onPlaceBid,
  onSelectTrump,
  onPlayCard,
  onOpenLeaderboard,
  onOpenRules,
  onLeaveRoom,
}: TableScreenProps) {
  const { secondsLeft, pct } = useCountdown(room.turnDeadline);

  const mySeatIndex = room.mySeatIndex ?? 0;
  const mySeat = room.seats[mySeatIndex];
  const isMyTurn = room.currentTurnSeatIndex === mySeatIndex;

  const validBids = getValidBids(room.highestBid);
  const [selectedBid, setSelectedBid] = useState<number | null>(
    validBids[0] ?? null,
  );

  useEffect(() => {
    if (!isMyTurn || room.phase !== 'bidding') {
      setSelectedBid(null);
    } else if (
      validBids.length > 0 &&
      (selectedBid === null || !validBids.includes(selectedBid))
    ) {
      setSelectedBid(validBids[0]);
    } else if (validBids.length === 0) {
      setSelectedBid(null);
    }
  }, [isMyTurn, room.phase, room.highestBid, selectedBid, validBids]);

  // Clockwise opponents around the oval starting from mySeatIndex + 1
  const opponentOffsets = Array.from(
    { length: room.mode - 1 },
    (_, i) => i + 1,
  );

  const displayedTrick =
    room.phase === 'trick_resolution' && room.lastTrick
      ? room.lastTrick.cards
      : room.currentTrick;

  let currentWinningSeat: number | null = null;
  if (displayedTrick.length > 0 && room.trumpSuit) {
    const isLast = room.trickNumber === room.totalTricks;
    const evalRes = determineTrickWinner(displayedTrick, room.trumpSuit, isLast);
    currentWinningSeat = evalRes.isVoid ? null : evalRes.winnerSeatIndex;
  }

  const isPlayingTurn = room.phase === 'playing' && isMyTurn;
  const legalMoves = isPlayingTurn
    ? getLegalMoves(room.myHand, room.currentTrick)
    : [];
  const legalSet = new Set(legalMoves.map((c) => c.id));

  const teamAProgress = Math.max(
    0,
    Math.min(100, ((room.teamScores[0] + 21) / 42) * 100),
  );
  const teamBProgress = Math.max(
    0,
    Math.min(100, ((room.teamScores[1] + 21) / 42) * 100),
  );

  return (
    <div className="table-page">
      <header className="table-topbar">
        <div className="hud-pills" aria-label="Score panel">
          <span className="hud-pill">
            {room.roomName} #{room.roomCode} · Rd {room.roundNumber}
          </span>
          <div className="hud-pill team-0" data-testid="score-team-a">
            <span>
              Team A: <strong>{room.teamScores[0]}</strong> ({room.teamTricks[0]}t)
            </span>
            <span className="score-meter" title="Score toward -21 / +21">
              <span
                className="score-meter-fill"
                style={{ width: `${teamAProgress}%` }}
              />
            </span>
          </div>
          <div className="hud-pill team-1" data-testid="score-team-b">
            <span>
              Team B: <strong>{room.teamScores[1]}</strong> ({room.teamTricks[1]}t)
            </span>
            <span className="score-meter" title="Score toward -21 / +21">
              <span
                className="score-meter-fill"
                style={{ width: `${teamBProgress}%` }}
              />
            </span>
          </div>
        </div>

        <nav aria-label="Game controls" style={{ display: 'flex', gap: '0.4rem' }}>
          <button type="button" className="btn btn-sm" onClick={onOpenLeaderboard}>
            Leaderboard
          </button>
          <button type="button" className="btn btn-sm" onClick={onOpenRules}>
            Rules
          </button>
          <button type="button" className="btn btn-sm btn-danger" onClick={onLeaveRoom}>
            Leave
          </button>
        </nav>
      </header>

      <main className="oval-stage" aria-label="Card table">
        {opponentOffsets.map((offset) => {
          const seat = room.seats[(mySeatIndex + offset) % room.mode];
          const active = room.currentTurnSeatIndex === seat.seatIndex;
          const bidEntry = room.bidHistory.find(
            (b) => b.seatIndex === seat.seatIndex,
          );
          const teamLabel = seat.team === 0 ? 'Team A' : 'Team B';

          return (
            <div
              key={seat.seatIndex}
              data-testid={`table-seat-${seat.seatIndex + 1}`}
              className={`seat-node team-${seat.team} ${active ? 'active-turn' : ''} ${getOvalSlotClass(offset, room.mode)}`}
            >
              <div className="seat-node-top">
                <SeatAvatar seat={seat} active={active} timerPct={pct} />
                <div className="seat-node-info">
                  <span className="seat-node-name">
                    {seat.name}
                    {seat.seatIndex === room.dealerSeatIndex ? ' · D' : ''}
                    {seat.seatIndex === room.highestBidderSeatIndex ? ' 👑' : ''}
                  </span>
                  <span className="seat-node-sub">
                    <span>{teamLabel}</span>
                    <span className={`status-chip status-${seat.status}`}>
                      {seat.status}
                    </span>
                  </span>
                </div>
              </div>

              {room.phase === 'bidding' && bidEntry ? (
                <div style={{ fontSize: '0.75rem', color: 'var(--accent-gold)', fontWeight: 600 }}>
                  {bidEntry.bid === 'skip' ? 'Passed' : `Bid ${bidEntry.bid}`}
                </div>
              ) : (
                <CardBackFan count={seat.cardCount} />
              )}
            </div>
          );
        })}

        {/* My seat bottom-centre */}
        <div
          data-testid={`table-seat-${mySeatIndex + 1}`}
          className={`seat-node team-${mySeat?.team ?? 0} ${isMyTurn ? 'active-turn' : ''} oval-slot-bottom-center`}
        >
          <div className="seat-node-top">
            {mySeat && (
              <SeatAvatar seat={mySeat} active={isMyTurn} timerPct={pct} />
            )}
            <div className="seat-node-info">
              <span className="seat-node-name">
                {mySeat?.name ?? 'You'} (You)
                {mySeatIndex === room.dealerSeatIndex ? ' · D' : ''}
                {mySeatIndex === room.highestBidderSeatIndex ? ' 👑' : ''}
              </span>
              <span className="seat-node-sub">
                <span>{(mySeat?.team ?? 0) === 0 ? 'Team A' : 'Team B'}</span>
                <span>{room.myHand.length} cards</span>
              </span>
            </div>
          </div>
        </div>

        {/* Centre: current trick, trump indicator, highest bid & bidder, or bidding/trump overlay */}
        <section className="oval-center-zone" aria-label="Table center">
          <div className="center-meta-badges">
            {room.highestBid !== null && room.highestBidderSeatIndex !== null ? (
              <span className="hud-pill" data-testid="highest-bid-badge">
                Highest Bid: <strong>{room.highestBid}</strong> (
                {room.seats[room.highestBidderSeatIndex]?.name})
              </span>
            ) : (
              <span className="hud-pill">No bid yet</span>
            )}
            {room.trumpSuit && (
              <span className="hud-pill trump" data-testid="trump-indicator">
                Trump: {SUIT_META[room.trumpSuit].symbol}{' '}
                {SUIT_META[room.trumpSuit].label}
              </span>
            )}
          </div>

          <p className="status-pill" aria-live="polite">
            {room.statusMessage}
          </p>

          {room.phase === 'bidding' && isMyTurn && (
            <div className="action-overlay" role="region" aria-label="Bidding controls">
              <h2>Your Turn to Bid · {secondsLeft}s</h2>
              <div className="bid-buttons" role="group" aria-label="Bid value picker">
                {[5, 6, 7, 8, 9].map((val) => {
                  const allowed = validBids.includes(val);
                  return (
                    <button
                      key={val}
                      type="button"
                      className={`btn btn-sm ${selectedBid === val ? 'btn-primary' : ''}`}
                      disabled={!allowed}
                      aria-pressed={selectedBid === val}
                      onClick={() => setSelectedBid(val)}
                    >
                      {val}
                    </button>
                  );
                })}
              </div>
              <div style={{ display: 'flex', justifyContent: 'center', gap: '0.6rem' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={selectedBid === null}
                  onClick={() => {
                    if (selectedBid !== null) {
                      onPlaceBid(selectedBid);
                    }
                  }}
                >
                  Bid{selectedBid !== null ? ` ${selectedBid}` : ''}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => onPlaceBid('skip')}
                >
                  Pass
                </button>
              </div>
            </div>
          )}

          {room.phase === 'trump_selection' && isMyTurn && (
            <div className="action-overlay" role="region" aria-label="Select trump suit">
              <h2>Choose Trump Suit · {secondsLeft}s</h2>
              <div className="trump-buttons">
                {SUITS.map((suit) => (
                  <button
                    key={suit}
                    type="button"
                    className="btn"
                    style={{
                      color: SUIT_META[suit].isRed ? '#fda4af' : '#f8fafc',
                    }}
                    onClick={() => onSelectTrump(suit)}
                  >
                    <span aria-hidden="true">{SUIT_META[suit].symbol}</span>
                    <span>{SUIT_META[suit].label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {(room.phase === 'playing' || room.phase === 'trick_resolution') && (
            <div className="trick-zone" aria-label="Current trick">
              {displayedTrick.length === 0 ? (
                <span style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                  Trick {room.trickNumber} of {room.totalTricks} — lead a card
                </span>
              ) : (
                displayedTrick.map((play) => {
                  const seat = room.seats[play.seatIndex];
                  const winning = currentWinningSeat === play.seatIndex;
                  return (
                    <div
                      key={`${play.seatIndex}-${play.card.id}`}
                      className={`trick-slot ${winning ? 'winning' : ''}`}
                    >
                      <Card
                        face={play.card}
                        size="sm"
                        isTrump={
                          play.card.kind === 'standard' &&
                          play.card.suit === room.trumpSuit
                        }
                      />
                      <span className="trick-player-label">
                        {seat?.name} {winning ? '★' : ''}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </section>
      </main>

      <section className="hand-dock" aria-label="Your hand">
        <div className="hand-dock-header">
          <div>
            <strong>{mySeat?.name ?? 'You'}</strong>{' '}
            <span style={{ color: 'var(--text-muted)' }}>
              ({(mySeat?.team ?? 0) === 0 ? 'Team A' : 'Team B'}) ·{' '}
              {room.myHand.length} cards
            </span>
          </div>

          {isMyTurn && room.turnDeadline && (
            <span
              style={{
                color: secondsLeft <= 3 ? 'var(--danger)' : 'var(--accent-gold)',
                fontWeight: 700,
              }}
            >
              {isPlayingTurn
                ? `Tap a legal card to play (${secondsLeft}s)`
                : `Your turn (${secondsLeft}s)`}
            </span>
          )}
        </div>

        <div
          key={`hand-rd-${room.roundNumber}`}
          className="hand-cards-fan hand-deal-anim"
        >
          {room.myHand.map((card, idx) => {
            const isLegal = isPlayingTurn && legalSet.has(card.id);
            const isDisabled = !isPlayingTurn || !isLegal;
            const mid = (room.myHand.length - 1) / 2;
            const angle = (idx - mid) * 1.4;
            return (
              <Card
                key={card.id}
                face={card}
                size="md"
                interactive
                playable={isLegal}
                disabled={isDisabled}
                isTrump={
                  card.kind === 'standard' && card.suit === room.trumpSuit
                }
                style={{
                  transform: `rotate(${angle}deg)`,
                }}
                onClick={() => {
                  if (isLegal) {
                    onPlayCard(card.id);
                  }
                }}
              />
            );
          })}
        </div>
      </section>
    </div>
  );
}
