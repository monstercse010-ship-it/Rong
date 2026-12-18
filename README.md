# Rong — Online Trick-Taking Card Game

A multiplayer trick-taking card game (**Rong**) supporting **6-player (3v3)** and **4-player (2v2)** modes, computer bots, online rooms over WebSockets, Pass & Play mode, and persistent **Supabase** global leaderboards.

## Features

- **6-Player (3v3) & 4-Player (2v2)**: 9 cards each from 54 cards in 6-player mode; 13 cards each with `2♦` and `2♣` removed (both Jokers kept) in 4-player mode.
- **Bidding (Dak) & Trump Selection**: Bid `5–9` or skip (`10s` turn timer); re-deals if all skip. Highest bidder picks the trump suit (`15s` timer) and leads the first trick.
- **Joker & Follow-Suit Rules**: Play led suit or Joker (`"wish"`). First Joker played wins the trick; if both Jokers clash on the final trick, that trick is void.
- **Dak Purno Scoring**: Bidding team scores `+bid` when meeting/exceeding their bid, or `-bid` when falling short. First team to `+21` wins (or opponent drops to `-21`).
- **Supabase Leaderboard**: Stores finished match history and player rankings via `record_match_result` RPC (`supabase/schema.sql`).

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```
2. (Optional) Configure Supabase persistence:
   - Run [supabase/schema.sql](./supabase/schema.sql) in your Supabase SQL Editor.
   - Copy `.env.example` to `.env` and fill in `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`:
     ```env
     PORT=3001
     SUPABASE_URL=https://your-project-ref.supabase.co
     SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
     ```
3. Run in development (WebSocket server `:3001` + Vite client `:5173`):
   ```bash
   npm run dev
   ```
4. Run tests and production build:
   ```bash
   npm test
   npm run build
   npm start
   ```
