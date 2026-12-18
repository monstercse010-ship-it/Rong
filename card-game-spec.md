# Rong — Trick-Taking Card Game Specification

Canonical design specification for **Rong**, reflecting all confirmed decisions.

---

## 1. Overview

A trick-taking card game (bidding + trump) for web and mobile with online human players and computer bots. Multiple rounds form a match, and scores accumulate until a team wins at `+21` or loses at `-21`.

Supported modes:
- **6-player mode (Confirmed)**: 2 teams of 3 (9 cards each, 54 cards total).
- **4-player mode (Confirmed)**: 2 teams of 2 (13 cards each, 52 cards total).

---

## 2. Deck

- 52 standard cards (4 suits: Spade, Heart, Diamond, Club) + 2 Jokers = 54 cards.
- Ranking within a suit, high to low: `A, K, Q, J, 10, 9, 8, 7, 6, 5, 4, 3, 2`.
- Jokers are **not** trump.

---

## 3. Setup and Dealing

| Mode | Cards per player | Total dealt |
|------|------------------|-------------|
| 6 players | 9 | 54 (all 52 standard cards + 2 Jokers) (Confirmed) |
| 4 players | 13 | 52 (2 Jokers kept; 2 of Diamonds and 2 of Clubs removed) (Confirmed) |

- The deck is shuffled and dealt by the server.

---

## 4. Bidding (Dak)

1. After dealing, players bid in turn. A bid is the number of tricks the bidder's team promises to win.
2. Valid bids in **both 6-player and 4-player modes**: `5, 6, 7, 8, 9` (Confirmed).
3. Each bid must be strictly higher than the current highest bid, or the player chooses **Pass**.
4. The highest bidder wins the bid.
5. Bidding ends when all players have bid or passed. If everyone passes, the current round is void and cards are redealt; earlier round scores stay (Confirmed).

### Trump Selection
- The highest bidder selects one of the 4 suits (`Spade`, `Heart`, `Diamond`, `Club`) as the trump suit within **15 seconds**.
- **Timeout rule (Confirmed)**: If time runs out, the suit the player holds the most cards in is chosen automatically (applies to both human and bot timeouts; no random-suit fallback).
- The chosen trump suit is visible to everyone before trick play starts.

---

## 5. Team Rules

- **6-player mode (Confirmed)**: Seats `1, 3, 5` = **Team A**; Seats `2, 4, 6` = **Team B** (alternating around the oval table).
- **4-player mode (Confirmed)**: Seats `1, 3` = **Team A**; Seats `2, 4` = **Team B** (partners sit across).
- Bid is team-wide: the teammates on the bidding team together must win at least the bid number of tricks.

---

## 6. Trick Play

### Turn Order
- The highest bidder leads the first trick.
- The winner of each trick leads the next one.

### Card Ranking and Winning
1. A Joker, if played, wins the trick (subject to the rules below).
2. A trump-suit card beats any non-trump card.
3. Otherwise, the highest card of the led suit wins.
4. Off-suit, non-trump cards never win.

### Following Suit
- The led suit is the first card's suit.
- If a player has a card of the led suit, they must play it or play a Joker ("wish").
- If a player has no card of the led suit, they may play any card (including trump).

### Jokers
- A Joker is not trump and beats trump and Aces.
- Only one Joker can win a trick: if both Jokers are played in the same trick, the **first** one played counts; the second has no effect (Confirmed).
- **Last-trick clash rule (Confirmed)**:
  - In **6-player mode**, if both Jokers are played by two players on the **9th (last)** trick, that trick is void and the round is scored only on the first 8 tricks.
  - In **4-player mode**, if both Jokers are played by two players on the **13th (last)** trick, that trick is void and the round is scored only on the first 12 tricks.

---

## 7. Scoring and Match Win

### Round Scoring (Confirmed)
- **Bid met** (bidding team wins at least `bid` tricks): bidding team gets **+bid** points; opposing team gets **0** points.
- **Bid not met** (bidding team wins fewer than `bid` tricks): bidding team gets **-bid** points; opposing team gets **0** points.

### Match End (Confirmed)
- Scores accumulate across rounds.
- Rounds continue until a team reaches **+21** (that team wins) or drops to **-21** (the other team wins).

---

## 8. Timers

| Action | Limit | Timeout Behaviour |
|--------|-------|-------------------|
| Bidding turn | 10 seconds | Auto-pass (Confirmed) |
| Trump selection | 15 seconds | Suit held most in hand (Confirmed) |
| Card play | 10 seconds | Best legal card chosen by High-level bot logic (Confirmed) |

---

## 9. Bots

Hosts assign a difficulty per bot seat in the lobby (`Easy`, `Medium`, `High`):
- **Easy**: Conservative bidding (strong hands only), mostly random legal plays, does not track played cards, uses Jokers randomly.
- **Medium**: Bids by hand strength, chooses the suit held most as trump, follows suit, wins with the lowest winning card when possible or discards lowest, tracks played high cards and trumps, and uses a Joker only when it wins a needed trick.
- **High**: Estimates expected tricks, chooses the trump suit that maximizes expected tricks, tracks every played card, helps teammates win when the bid is at risk, and saves Jokers for the most useful/decisive trick.

---

## 10. Screens and Layout

1. **Lobby**: Room name and 4-digit room code (e.g. `Friends Table #4028`), `4`/`6` player mode selector, oval layout with user bottom-centre and other seats clockwise, Team A (`1,3,5`) vs Team B (`2,4,6`) colors, avatar/name/status (`joined`, `ready`, `bot`, `offline`), `Invite` & `Add Bot` (`Easy`/`Medium`/`High` `<dialog>`) on empty seats, `Copy invite` link/code, and local demo friends list (`Nadia`, `Tariq`, `Rafi`). `Start Match` enables when all seats are filled.
2. **Table**: Same oval layout, face-down `<CardBack />` opponent card fans matching actual hand counts, centre trick cards + trump indicator + highest bid & bidder, bottom fanned `<Card />` hand with illegal cards disabled via `@rong/shared`, `5–9` picker + `Bid` / `Pass` controls, active seat SVG timer ring, and score panel toward `+21 / -21`. No poker terms (`Blind`, `Pot`, `Chips`, `Call`, `Raise`, `Fold`).
3. **Result Screens**: Round result `<dialog>` (bid, tricks won, score change) and Match result `<dialog>` (winning team, final totals, `Play again` returning to lobby with the same players).

---

## 11. Architecture

- `shared/` (`@rong/shared`): pure TypeScript deck, rules, legal moves, scoring, timeouts, and bots.
- `server/`: authoritative Node.js + `ws` WebSocket room server validating all intents and running timers using `@rong/shared`.
- `client/`: React + TypeScript + Vite responsive UI importing `@rong/shared`.
