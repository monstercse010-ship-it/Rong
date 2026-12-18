# Card Game: Full Design Specification

Source: "Card basics" rules note (Banglish). Ambiguous points are resolved as **ASSUMPTIONS** marked [ASSUMED]. Confirm or change them before building.

---

## 1. Overview

A trick-taking card game (bidding + trump) for online play with human players and computer bots. Multiple rounds form one match, and a leaderboard tracks scores.

Supported modes:
- **6-player mode**: 2 teams of 3. Each team has 3 human or bot players.
- **4-player mode**: 4 players (per the original note, 13 cards each).

Player composition (6-player mode):
- Up to 4 humans can sit locally or online.
- Remaining seats are filled by online friends or bots.
- Example: 3 friends + 3 bots.

---

## 2. Deck

- 52 standard cards (4 suits: Spade, Heart, Diamond, Club) + 2 Jokers = 54 cards.
- Ranking within a suit, high to low: A, K, Q, J, 10, 9, 8, 7, 6, 5, 4, 3, 2.
- Jokers are NOT trump. See Section 6.

---

## 3. Setup and Dealing

| Mode | Cards per player | Total dealt |
|------|------------------|-------------|
| 6 players | 9 | 54 (all cards) |
| 4 players | 13 | 52 (2 Jokers kept, 2 of Diamonds and 2 of Clubs removed) (Confirmed) |

- The whole deck is shuffled and dealt.
- In 4-player mode the 2 of Diamonds and 2 of Clubs are removed, and both Jokers stay in the deck. (Confirmed)

---

## 4. Bidding (Dak / Call)

1. After dealing, players bid in turn. A bid is the number of tricks the bidder promises to win.
2. Valid bids: 5, 6, 7, 8, 9.
3. Each bid must be higher than the current highest bid. A player who does not want to bid "skips".
4. The highest bidder wins the bid.
5. Bidding ends when all players have bid or skipped. If everyone skips, the current round is void and cards are dealt again. Earlier round scores stay. (Confirmed)

### Color (Trump) selection
- The highest bidder selects one of 4 suits as the trump suit within **15 seconds**.
- If time runs out, a random suit is chosen [ASSUMED].
- The chosen suit is shown to everyone before play starts.

---

## 5. Team Rules (6-player mode)

- Two teams of 3.
- The team whose member won the bid is the **bidding team**. Their team must meet the bid together.
- Bid is team-wide: the 3 teammates together must win at least the bid number of tricks.

---

## 6. Trick Play

### Turn order
- The highest bidder leads the first trick.
- The winner of each trick leads the next one.

### Card ranking and winning
1. A Joker, if played, wins the trick (see 6.3).
2. A trump-suit card beats any non-trump card.
3. Otherwise, the highest card of the led suit wins.
4. Off-suit, non-trump cards never win.

### Following suit
- The led suit is the first card's suit.
- If a player has a card of the led suit, they must play it, or play a Joker (called "wish").
- If a player has no card of the led suit, they may play any trump card.
- If a player has neither the led suit nor trump, they may play any card, and the highest trump or led-suit card wins the trick.

### Jokers (rule 3, 4, 7, 8 of the note)
- A player may play a Joker at any time, subject to the following:
  - A Joker wins the trick it is played in. The Joker is not trump and does not "care" about trump.
  - Only one Joker can win a trick. If both Jokers are played in the same trick, the **first** one played counts. The second has no effect and is not counted. (Confirmed)
  - Last-trick rule (Confirmed): if the 9th (last) trick has Jokers held by two different players and they clash there, that trick is void. The round is scored only on the first 8 tricks.

---

## 7. Scoring ("Dak Purno" and Penalties)

### What "dak purno" means
A bid is **met** (dak purno hoyeche) when the bidding team wins at least as many tricks as the bid number.

Example: bid = 5, team wins 5 or more tricks = met.

### Score per round
- Bid met: bidding team gets **+bid** points on the team total. (Confirmed)
- Bid not met: bidding team gets **-bid** points on the team total. The opposing team gets nothing. (Confirmed)
- Opposing team: gets nothing when the bid is not met (Confirmed). When the bid is met, they also get nothing [ASSUMED].

Example: bidding team bids 5 and wins 5 tricks → team total +5. If they win only 4 → team total -5.

### Leaderboard
- Scores accumulate across rounds.
- Rounds continue until a team reaches a total of **+21** (that team wins), or a team drops to **-21** (the other team wins). (Confirmed)

---

## 8. Timers

| Action | Limit | Timeout behaviour |
|--------|-------|-------------------|
| Color (trump) selection | 15 seconds | Random suit [ASSUMED] |
| Each card play | 10 seconds | Auto-play a random legal card [ASSUMED] |
| Bidding turn | 10 seconds [ASSUMED] | Auto-skip |

---

## 9. Bots

- Bots bid based on hand strength: count of high cards and trump-suit length.
- Bots pick the trump suit with the most cards in hand.
- Bots follow suit when possible. When they can win a trick cheaply, they play the lowest winning card. Otherwise they discard the lowest card.
- Bots use a Joker only when it wins a trick they need.

---

## 10. Screens (minimum)

1. Lobby: create room, join room, choose mode (4 or 6 players), add friends or bots.
2. Table: shows own hand, other players' card counts, current bid, trump suit, current trick, timers, and whose turn it is.
3. Bidding and color selection overlay.
4. Round result: bids, tricks won, score changes.
5. Leaderboard: cumulative totals across rounds.

---

## 11. Tech Notes (suggested, adjust as needed)

- Frontend: web app (React or plain JavaScript), mobile-friendly.
- Backend: real-time room sync (WebSocket or similar) so online players see the same state.
- Game logic must be pure functions (deal, legal moves, trick winner, scoring) so it can be unit tested without a UI.
- Write unit tests for: trick winner with trump, Joker rules, bid-met scoring, and the last-trick Joker cancellation.

---

## 12. Open Questions

None left. All questions are confirmed except: opposing team scoring when the bid is met (currently assumed: nothing).
