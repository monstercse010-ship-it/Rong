-- Rong Card Game: Persistent Leaderboard & Match History Schema
-- Run this in your Supabase Dashboard -> SQL Editor.

create table if not exists public.match_results (
  id uuid primary key,
  room_code text not null,
  mode integer not null check (mode in (4, 6)),
  winner_team integer not null check (winner_team in (0, 1)),
  team_0_score integer not null,
  team_1_score integer not null,
  rounds_played integer not null,
  players jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_match_results_created_at
  on public.match_results (created_at desc);

create table if not exists public.player_leaderboard (
  player_name text primary key,
  matches_played integer not null default 0,
  matches_won integer not null default 0,
  total_points integer not null default 0,
  updated_at timestamptz not null default now()
);

create index if not exists idx_player_leaderboard_rank
  on public.player_leaderboard (matches_won desc, total_points desc);

alter table public.match_results enable row level security;
alter table public.player_leaderboard enable row level security;

drop policy if exists "Allow public read match_results" on public.match_results;
create policy "Allow public read match_results"
  on public.match_results for select
  using (true);

drop policy if exists "Allow public read player_leaderboard" on public.player_leaderboard;
create policy "Allow public read player_leaderboard"
  on public.player_leaderboard for select
  using (true);

-- Atomic RPC called by the game server when a match finishes.
create or replace function public.record_match_result(
  p_match_id uuid,
  p_room_code text,
  p_mode integer,
  p_winner_team integer,
  p_team_0_score integer,
  p_team_1_score integer,
  p_rounds_played integer,
  p_players jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  p jsonb;
  p_name text;
  p_team integer;
  p_kind text;
  p_team_score integer;
begin
  insert into public.match_results (
    id, room_code, mode, winner_team, team_0_score, team_1_score, rounds_played, players
  ) values (
    p_match_id, p_room_code, p_mode, p_winner_team, p_team_0_score, p_team_1_score, p_rounds_played, p_players
  )
  on conflict (id) do nothing;

  for p in select * from jsonb_array_elements(p_players)
  loop
    p_kind := coalesce(p->>'kind', 'bot');
    if p_kind = 'human' then
      p_name := trim(coalesce(p->>'name', ''));
      if length(p_name) > 0 then
        p_team := (p->>'team')::integer;
        p_team_score := case when p_team = 0 then p_team_0_score else p_team_1_score end;

        insert into public.player_leaderboard (
          player_name, matches_played, matches_won, total_points, updated_at
        ) values (
          p_name,
          1,
          case when p_team = p_winner_team then 1 else 0 end,
          p_team_score,
          now()
        )
        on conflict (player_name) do update set
          matches_played = public.player_leaderboard.matches_played + 1,
          matches_won = public.player_leaderboard.matches_won + (case when p_team = p_winner_team then 1 else 0 end),
          total_points = public.player_leaderboard.total_points + p_team_score,
          updated_at = now();
      end if;
    end if;
  end loop;
end;
$$;

grant execute on function public.record_match_result(uuid, text, integer, integer, integer, integer, integer, jsonb) to anon, authenticated;
