import { describe, expect, it } from 'vitest';
import { LeaderboardStore } from '../src/leaderboardStore.js';

describe('LeaderboardStore fallback behavior', () => {
  it('records match results and ranks human players in memory when Supabase URL is absent', async () => {
    const store = new LeaderboardStore();

    await store.recordMatch({
      roomCode: 'TEST01',
      mode: 4,
      winnerTeam: 0,
      team0Score: 22,
      team1Score: 5,
      roundsPlayed: 4,
      players: [
        { seatIndex: 0, team: 0, kind: 'human', name: 'Arafat' },
        { seatIndex: 1, team: 1, kind: 'bot', name: 'Bot 1' },
        { seatIndex: 2, team: 0, kind: 'human', name: 'Nadia' },
        { seatIndex: 3, team: 1, kind: 'bot', name: 'Bot 3' },
      ],
    });

    const payload = await store.getLeaderboard();
    expect(payload.recentMatches).toHaveLength(1);
    expect(payload.recentMatches[0].roomCode).toBe('TEST01');
    expect(payload.players.map((p) => p.playerName)).toEqual(['Arafat', 'Nadia']);
    expect(payload.players[0].matchesWon).toBe(1);
    expect(payload.players[0].totalPoints).toBe(22);
  });
});
