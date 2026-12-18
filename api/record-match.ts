import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

interface ApiRequest {
  method?: string;
  body?: unknown;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (body: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

interface RecordMatchBody {
  roomCode?: string;
  mode?: number;
  winnerTeam?: number;
  team0Score?: number;
  team1Score?: number;
  roundsPlayed?: number;
  players?: unknown[];
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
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
    res.status(200).json({ saved: false, reason: 'supabase_not_configured' });
    return;
  }

  const body = (typeof req.body === 'string'
    ? JSON.parse(req.body)
    : req.body ?? {}) as RecordMatchBody;

  if (
    !body.roomCode ||
    (body.mode !== 4 && body.mode !== 6) ||
    (body.winnerTeam !== 0 && body.winnerTeam !== 1)
  ) {
    res.status(400).json({ error: 'Invalid match payload.' });
    return;
  }

  try {
    const supabase = createClient(url, key, {
      auth: { persistSession: false },
    });
    const { error } = await supabase.rpc('record_match_result', {
      p_match_id: crypto.randomUUID(),
      p_room_code: body.roomCode,
      p_mode: body.mode,
      p_winner_team: body.winnerTeam,
      p_team_0_score: Number(body.team0Score ?? 0),
      p_team_1_score: Number(body.team1Score ?? 0),
      p_rounds_played: Number(body.roundsPlayed ?? 1),
      p_players: Array.isArray(body.players) ? body.players : [],
    });

    if (error) {
      res.status(502).json({ saved: false, error: error.message });
      return;
    }

    res.status(200).json({ saved: true });
  } catch (err) {
    res.status(500).json({
      saved: false,
      error: err instanceof Error ? err.message : 'Failed to save match',
    });
  }
}
