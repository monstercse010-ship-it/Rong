import { createClient } from '@supabase/supabase-js';

interface ApiRequest {
  method?: string;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const url = (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '').trim();
  const key = (
    process.env.SUPABASE_PUBLISHABLE_KEY ??
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ??
    process.env.SUPABASE_ANON_KEY ??
    ''
  ).trim();

  if (!url || !key || url.includes('your-project-ref')) {
    res.status(200).json({
      configured: false,
      players: [],
      recentMatches: [],
    });
    return;
  }

  try {
    const supabase = createClient(url, key, {
      auth: { persistSession: false },
    });

    const [playersRes, matchesRes] = await Promise.all([
      supabase
        .from('player_leaderboard')
        .select('player_name, matches_played, matches_won, total_points, updated_at')
        .order('matches_won', { ascending: false })
        .order('total_points', { ascending: false })
        .limit(20),
      supabase
        .from('match_results')
        .select(
          'id, room_code, mode, winner_team, team_0_score, team_1_score, rounds_played, players, created_at',
        )
        .order('created_at', { ascending: false })
        .limit(15),
    ]);

    if (playersRes.error || matchesRes.error) {
      res.status(200).json({
        configured: true,
        players: [],
        recentMatches: [],
        warning: playersRes.error?.message ?? matchesRes.error?.message,
      });
      return;
    }

    res.status(200).json({
      configured: true,
      players: (playersRes.data ?? []).map((row) => ({
        playerName: row.player_name,
        matchesPlayed: row.matches_played,
        matchesWon: row.matches_won,
        totalPoints: row.total_points,
        updatedAt: row.updated_at,
      })),
      recentMatches: (matchesRes.data ?? []).map((row) => ({
        id: row.id,
        roomCode: row.room_code,
        mode: row.mode,
        winnerTeam: row.winner_team,
        team0Score: row.team_0_score,
        team1Score: row.team_1_score,
        roundsPlayed: row.rounds_played,
        players: row.players ?? [],
        createdAt: row.created_at,
      })),
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load leaderboard',
    });
  }
}
