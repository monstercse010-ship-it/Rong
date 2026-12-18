import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  GameMode,
  GlobalPlayerStat,
  LeaderboardPayload,
  MatchPlayerEntry,
  RecentMatchRecord,
  TeamId,
} from '@rong/shared';

export interface CompletedMatchInput {
  roomCode: string;
  mode: GameMode;
  winnerTeam: TeamId;
  team0Score: number;
  team1Score: number;
  roundsPlayed: number;
  players: MatchPlayerEntry[];
}

export class LeaderboardStore {
  private supabase: SupabaseClient | null = null;
  private configured = false;
  private localPlayers = new Map<string, GlobalPlayerStat>();
  private localMatches: RecentMatchRecord[] = [];

  constructor() {
    this.loadRootEnv();
    const url = process.env.SUPABASE_URL?.trim();
    const key = (
      process.env.SUPABASE_PUBLISHABLE_KEY ?? process.env.SUPABASE_ANON_KEY
    )?.trim();

    if (url && key && !url.includes('your-project-ref')) {
      this.supabase = createClient(url, key, {
        auth: { persistSession: false },
      });
      this.configured = true;
    }
  }

  private loadRootEnv(): void {
    const __dirname = path.dirname(fileURLToPath(import.meta.url));
    const candidates = [
      path.resolve(process.cwd(), '.env'),
      path.resolve(__dirname, '../../.env'),
    ];
    for (const envPath of candidates) {
      if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
        try {
          process.loadEnvFile(envPath);
          break;
        } catch {
          // Ignore malformed or already-loaded env
        }
      }
    }
  }

  isConfigured(): boolean {
    return this.configured;
  }

  async recordMatch(input: CompletedMatchInput): Promise<void> {
    const matchId = crypto.randomUUID();
    const nowIso = new Date().toISOString();

    // Update local session cache so UI always reflects recent matches even offline
    this.localMatches.unshift({
      id: matchId,
      roomCode: input.roomCode,
      mode: input.mode,
      winnerTeam: input.winnerTeam,
      team0Score: input.team0Score,
      team1Score: input.team1Score,
      roundsPlayed: input.roundsPlayed,
      players: input.players,
      createdAt: nowIso,
    });
    if (this.localMatches.length > 20) {
      this.localMatches.length = 20;
    }

    for (const player of input.players) {
      if (player.kind !== 'human' || !player.name.trim()) continue;
      const teamScore =
        player.team === 0 ? input.team0Score : input.team1Score;
      const existing = this.localPlayers.get(player.name) ?? {
        playerName: player.name,
        matchesPlayed: 0,
        matchesWon: 0,
        totalPoints: 0,
        updatedAt: nowIso,
      };
      existing.matchesPlayed += 1;
      if (player.team === input.winnerTeam) {
        existing.matchesWon += 1;
      }
      existing.totalPoints += teamScore;
      existing.updatedAt = nowIso;
      this.localPlayers.set(player.name, existing);
    }

    if (!this.supabase) return;

    try {
      const { error } = await this.supabase.rpc('record_match_result', {
        p_match_id: matchId,
        p_room_code: input.roomCode,
        p_mode: input.mode,
        p_winner_team: input.winnerTeam,
        p_team_0_score: input.team0Score,
        p_team_1_score: input.team1Score,
        p_rounds_played: input.roundsPlayed,
        p_players: input.players,
      });
      if (error) {
        console.error('Supabase record_match_result failed:', error.message);
      }
    } catch (err) {
      console.error('Supabase record_match_result error:', err);
    }
  }

  async getLeaderboard(): Promise<LeaderboardPayload> {
    if (this.supabase) {
      try {
        const [playersRes, matchesRes] = await Promise.all([
          this.supabase
            .from('player_leaderboard')
            .select(
              'player_name, matches_played, matches_won, total_points, updated_at',
            )
            .order('matches_won', { ascending: false })
            .order('total_points', { ascending: false })
            .limit(20),
          this.supabase
            .from('match_results')
            .select(
              'id, room_code, mode, winner_team, team_0_score, team_1_score, rounds_played, players, created_at',
            )
            .order('created_at', { ascending: false })
            .limit(15),
        ]);

        if (!playersRes.error && !matchesRes.error) {
          return {
            configured: true,
            players: (playersRes.data ?? []).map((row) => ({
              playerName: row.player_name as string,
              matchesPlayed: row.matches_played as number,
              matchesWon: row.matches_won as number,
              totalPoints: row.total_points as number,
              updatedAt: row.updated_at as string,
            })),
            recentMatches: (matchesRes.data ?? []).map((row) => ({
              id: row.id as string,
              roomCode: row.room_code as string,
              mode: row.mode as GameMode,
              winnerTeam: row.winner_team as TeamId,
              team0Score: row.team_0_score as number,
              team1Score: row.team_1_score as number,
              roundsPlayed: row.rounds_played as number,
              players: (row.players as MatchPlayerEntry[]) ?? [],
              createdAt: row.created_at as string,
            })),
          };
        }
      } catch (err) {
        console.error('Supabase getLeaderboard error:', err);
      }
    }

    const sortedLocalPlayers = [...this.localPlayers.values()].sort(
      (a, b) =>
        b.matchesWon - a.matchesWon || b.totalPoints - a.totalPoints,
    );

    return {
      configured: this.configured,
      players: sortedLocalPlayers,
      recentMatches: [...this.localMatches],
    };
  }
}
