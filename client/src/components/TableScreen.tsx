import { useEffect, useState } from 'react';
import {
  SUITS,
  determineTrickWinner,
  getValidBids,
  type RoomView,
  type Suit,
  type TurnDeadline,
} from '@rong/shared';
import { PlayingCard, SUIT_INFO } from './PlayingCard';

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
  onPlaceBid: (bid: number | 'skip', asSeatIndex?: number) => void;
  onSelectTrump: (suit: Suit, asSeatIndex?: number) => void;
  onPlayCard: (cardId: string, asSeatIndex?: number) => void;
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

  // In local Pass & Play with >1 human, hide hand behind a privacy curtain until revealed.
  const humanCount = room.seats.filter((s) => s.kind === 'human').length;
  const needsPrivacyCurtain = room.localHotseat && humanCount > 1 && isMyTurn;
  const turnKey = `${room.roundNumber}-${room.phase}-${room.trickNumber}-${mySeatIndex}`;
  const [revealedKey, setRevealedKey] = useState<string>('');
  const isHandHidden = needsPrivacyCurtain && revealedKey !== turnKey;

  // Order other seats clockwise starting from mySeatIndex + 1
  const otherSeats = [];
  for (let offset = 1; offset < room.mode; offset += 1) {
    const idx = (mySeatIndex + offset) % room.mode;
    otherSeats.push(room.seats[idx]);
  }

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

  const validBids = getValidBids(room.highestBid);
  const legalSet = new Set(room.legalCardIds);

  return (
    <div className="table-page">
      <header className="table-topbar">
        <div className="hud-pills">
          <span className="hud-pill">
            Room {room.roomCode} · Rd {room.roundNumber}
          </span>
          <span className="hud-pill team-0">
            Team 1: {room.teamScores[0]} pts · {room.teamTricks[0]} tricks
          </span>
          <span className="hud-pill team-1">
            Team 2: {room.teamScores[1]} pts · {room.teamTricks[1]} tricks
          </span>
          {room.highestBid !== null && room.highestBidderSeatIndex !== null && (
            <span className="hud-pill">
              Bid: {room.highestBid} ({room.seats[room.highestBidderSeatIndex]?.name})
            </span>
          )}
          {room.trumpSuit && (
            <span className="hud-pill trump">
              Trump: {SUIT_INFO[room.trumpSuit].symbol}{' '}
              {SUIT_INFO[room.trumpSuit].label}
            </span>
          )}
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

      <main className="table-arena">
        <div className="opponents-strip" aria-label="Other players">
          {otherSeats.map((seat) => {
            const active = room.currentTurnSeatIndex === seat.seatIndex;
            const bidEntry = room.bidHistory.find(
              (b) => b.seatIndex === seat.seatIndex,
            );
            return (
              <div
                key={seat.seatIndex}
                className={`seat-badge team-${seat.team} ${active ? 'active-turn' : ''}`}
              >
                <div className="seat-badge-head">
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {seat.name}
                  </span>
                  <span>
                    {seat.seatIndex === room.dealerSeatIndex ? 'D ' : ''}
                    {seat.seatIndex === room.highestBidderSeatIndex ? '👑' : ''}
                  </span>
                </div>
                <div className="seat-badge-sub">
                  <span>
                    T{seat.team + 1} · {seat.kind === 'bot' ? 'Bot' : seat.connected ? 'Live' : 'Offline'}
                  </span>
                  <span>{seat.cardCount} cards</span>
                </div>
                {room.phase === 'bidding' && bidEntry && (
                  <div style={{ fontSize: '0.75rem', color: 'var(--accent-gold)' }}>
                    {bidEntry.bid === 'skip' ? 'Skipped' : `Bid ${bidEntry.bid}`}
                  </div>
                )}
                {active && room.turnDeadline && (
                  <div className="timer-track" aria-hidden="true">
                    <div className="timer-fill" style={{ width: `${pct}%` }} />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <section className="center-felt" aria-label="Table center">
          <p className="status-pill" aria-live="polite">
            {room.statusMessage}
          </p>

          {room.phase === 'bidding' && isMyTurn && !isHandHidden && (
            <div className="action-overlay" role="region" aria-label="Place your bid">
              <h2>
                Your Bid (Dak) · {secondsLeft}s
              </h2>
              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                {room.highestBid !== null
                  ? `Current highest bid: ${room.highestBid}. Bid higher or skip.`
                  : 'Open the bidding (5–9 tricks) or skip.'}
              </p>
              <div className="bid-buttons">
                {validBids.map((b) => (
                  <button
                    key={b}
                    type="button"
                    className="btn btn-primary"
                    onClick={() => onPlaceBid(b, mySeatIndex)}
                  >
                    Bid {b}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn"
                  onClick={() => onPlaceBid('skip', mySeatIndex)}
                >
                  Skip
                </button>
              </div>
              <div className="timer-track" aria-hidden="true">
                <div className="timer-fill" style={{ width: `${pct}%` }} />
              </div>
            </div>
          )}

          {room.phase === 'trump_selection' && isMyTurn && !isHandHidden && (
            <div className="action-overlay" role="region" aria-label="Select trump suit">
              <h2>
                Choose Trump Suit · {secondsLeft}s
              </h2>
              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                You won the bid ({room.highestBid}). Pick the trump color:
              </p>
              <div className="trump-buttons">
                {SUITS.map((suit) => (
                  <button
                    key={suit}
                    type="button"
                    className="btn"
                    style={{
                      color: SUIT_INFO[suit].isRed ? '#fda4af' : '#f8fafc',
                      fontSize: '1rem',
                    }}
                    onClick={() => onSelectTrump(suit, mySeatIndex)}
                  >
                    <span aria-hidden="true">{SUIT_INFO[suit].symbol}</span>
                    <span>{SUIT_INFO[suit].label}</span>
                  </button>
                ))}
              </div>
              <div className="timer-track" aria-hidden="true">
                <div className="timer-fill" style={{ width: `${pct}%` }} />
              </div>
            </div>
          )}

          {(room.phase === 'playing' || room.phase === 'trick_resolution') && (
            <div className="trick-zone" aria-label="Current trick cards">
              {displayedTrick.length === 0 ? (
                <span style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                  Trick {room.trickNumber} of {room.totalTricks} — waiting for lead card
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
                      <PlayingCard
                        card={play.card}
                        compact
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
            <strong>
              {mySeat?.name ?? 'You'} (Team {(mySeat?.team ?? 0) + 1})
            </strong>{' '}
            <span style={{ color: 'var(--text-muted)' }}>
              · {room.myHand.length} cards
              {mySeatIndex === room.dealerSeatIndex ? ' · Dealer' : ''}
            </span>
          </div>
          {isMyTurn && room.turnDeadline && (
            <span
              style={{
                color: secondsLeft <= 3 ? 'var(--danger)' : 'var(--accent-gold)',
                fontWeight: 700,
              }}
            >
              {room.phase === 'playing'
                ? `Your turn — pick a highlighted card (${secondsLeft}s)`
                : `Your turn (${secondsLeft}s)`}
            </span>
          )}
        </div>

        {isHandHidden ? (
          <div className="hotseat-curtain">
            <p style={{ margin: 0 }}>
              Pass the device to <strong>{mySeat?.name}</strong> (Team{' '}
              {(mySeat?.team ?? 0) + 1}) before revealing cards.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setRevealedKey(turnKey)}
            >
              Reveal {mySeat?.name}&rsquo;s Hand
            </button>
          </div>
        ) : (
          <div className="hand-cards-row">
            {room.myHand.map((card) => {
              const isPlayingTurn = room.phase === 'playing' && isMyTurn;
              const isLegal = isPlayingTurn && legalSet.has(card.id);
              const isDimmed = isPlayingTurn && !isLegal;
              return (
                <PlayingCard
                  key={card.id}
                  card={card}
                  interactive={isPlayingTurn}
                  playable={isLegal}
                  dimmed={isDimmed}
                  isTrump={
                    card.kind === 'standard' && card.suit === room.trumpSuit
                  }
                  onClick={() => onPlayCard(card.id, mySeatIndex)}
                />
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
