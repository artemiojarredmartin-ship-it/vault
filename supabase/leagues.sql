-- Vault — real leagues (Phase 1). Run once on a fresh Supabase project.
-- Friends sign in anonymously (no email needed), pick a name, and join by invite code.
-- Scores are derived from proofs: a day with no proof for a habit counts as a miss,
-- so no cron job is needed. Row Level Security keeps every league private to its members.

create extension if not exists pgcrypto;

-- ---------- tables ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 30),
  color text not null default '#c99a3a' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now()
);

create table if not exists public.leagues (
  id uuid primary key default gen_random_uuid(),
  code text not null unique default upper(substr(md5(gen_random_uuid()::text), 1, 6)),
  name text not null check (char_length(btrim(name)) between 1 and 40),
  tier text not null check (tier in ('mild', 'medium', 'spicy')),
  weeks int not null check (weeks between 1 and 5),
  tz text not null default 'America/New_York',
  starts_on date,                       -- null while friends are still joining (the lobby)
  created_by uuid not null default auth.uid() references auth.users on delete cascade,
  result jsonb,                         -- { loser, punishment, tier, vetoUsed, proved }
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  league_id uuid not null references public.leagues on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  habits jsonb not null default '[]'::jsonb check (jsonb_typeof(habits) = 'array' and jsonb_array_length(habits) between 1 and 3),
  joined_at timestamptz not null default now(),
  primary key (league_id, user_id)
);

create table if not exists public.entries (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in ('proof', 'chat')),
  habit_id text,
  day int,
  challenge text check (char_length(challenge) <= 200),
  photo_path text,
  body text check (char_length(body) <= 280),
  created_at timestamptz not null default now(),
  check (kind = 'chat' or (habit_id is not null and day is not null))
);
create unique index if not exists entries_one_proof_per_day on public.entries (league_id, user_id, habit_id, day) where kind = 'proof';
create index if not exists entries_by_league on public.entries (league_id, created_at desc);

create table if not exists public.sus_votes (
  entry_id uuid not null references public.entries on delete cascade,
  voter_id uuid not null default auth.uid() references auth.users on delete cascade,
  fake boolean not null,
  created_at timestamptz not null default now(),
  primary key (entry_id, voter_id)
);

create table if not exists public.reactions (
  entry_id uuid not null references public.entries on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  emoji text not null check (emoji in ('🔥', '😂', '👀', '💪')),
  primary key (entry_id, user_id, emoji)
);

create table if not exists public.punishments (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues on delete cascade,
  text text not null check (char_length(btrim(text)) between 4 and 120),
  tier text not null check (tier in ('mild', 'medium', 'spicy')),
  proposed_by uuid not null default auth.uid() references auth.users on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.punishment_votes (
  punishment_id uuid not null references public.punishments on delete cascade,
  voter_id uuid not null default auth.uid() references auth.users on delete cascade,
  yes boolean not null,
  primary key (punishment_id, voter_id)
);

-- ---------- helpers ----------
create or replace function public.is_member(l uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where league_id = l and user_id = auth.uid())
$$;

create or replace function public.shares_league(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from members a join members b on a.league_id = b.league_id
    where a.user_id = auth.uid() and b.user_id = other)
$$;

-- Today's day number in the league's time zone (0 = first day). Null before the start.
create or replace function public.league_day(l uuid) returns int
language sql stable security definer set search_path = public as $$
  select ((now() at time zone tz)::date - starts_on) from leagues where id = l and starts_on is not null
$$;

create or replace function public.entry_league(e uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select league_id from entries where id = e
$$;

create or replace function public.punishment_league(p uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select league_id from punishments where id = p
$$;

-- A proof is only accepted for one of your own habits, on today's league day, during the season.
create or replace function public.can_post_proof(l uuid, h text, d int) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from leagues g join members m on m.league_id = g.id and m.user_id = auth.uid()
    where g.id = l and g.starts_on is not null and g.result is null
      and d = ((now() at time zone g.tz)::date - g.starts_on)
      and d between 0 and g.weeks * 7 - 1
      and exists (select 1 from jsonb_array_elements(m.habits) x where x->>'id' = h))
$$;

-- ---------- RPCs (league lifecycle) ----------
create or replace function public.create_league(p_name text, p_tier text, p_weeks int, p_habits jsonb, p_tz text default 'America/New_York')
returns public.leagues language plpgsql security definer set search_path = public as $$
declare g leagues;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into leagues (name, tier, weeks, tz, created_by) values (btrim(p_name), p_tier, p_weeks, coalesce(p_tz, 'America/New_York'), auth.uid()) returning * into g;
  insert into members (league_id, user_id, habits) values (g.id, auth.uid(), p_habits);
  return g;
end $$;

create or replace function public.join_league(p_code text, p_habits jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare g leagues; n int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into g from leagues where code = upper(btrim(p_code));
  if g.id is null then raise exception 'No league with that code'; end if;
  if g.starts_on is not null then raise exception 'That season already started'; end if;
  select count(*) into n from members where league_id = g.id;
  if n >= 12 then raise exception 'That league is full'; end if;
  insert into members (league_id, user_id, habits) values (g.id, auth.uid(), p_habits)
    on conflict (league_id, user_id) do update set habits = excluded.habits;
  return g.id;
end $$;

-- Only the creator can start the season; it starts today in the league's time zone.
create or replace function public.start_league(p_league uuid) returns public.leagues
language plpgsql security definer set search_path = public as $$
declare g leagues; n int;
begin
  select * into g from leagues where id = p_league;
  if g.created_by is distinct from auth.uid() then raise exception 'Only the league creator can start it'; end if;
  if g.starts_on is not null then raise exception 'Already started'; end if;
  select count(*) into n from members where league_id = g.id;
  if n < 2 then raise exception 'Invite at least one friend first'; end if;
  update leagues set starts_on = (now() at time zone tz)::date where id = g.id returning * into g;
  return g;
end $$;

-- League preview by invite code (name, tier, punishment level) so people see what they're joining.
create or replace function public.preview_league(p_code text)
returns table (name text, tier text, weeks int, members int, started boolean, host text)
language sql stable security definer set search_path = public as $$
  select g.name, g.tier, g.weeks,
         (select count(*)::int from members m where m.league_id = g.id),
         g.starts_on is not null,
         (select p.name from profiles p where p.id = g.created_by)
  from leagues g where g.code = upper(btrim(p_code)) limit 1;
$$;
-- Invite links show this preview (name, host's first name, size) before the friend signs in.
revoke all on function public.preview_league(text) from public;
grant execute on function public.preview_league(text) to anon, authenticated;

-- ---------- row level security ----------
alter table public.profiles enable row level security;
alter table public.leagues enable row level security;
alter table public.members enable row level security;
alter table public.entries enable row level security;
alter table public.sus_votes enable row level security;
alter table public.reactions enable row level security;
alter table public.punishments enable row level security;
alter table public.punishment_votes enable row level security;

create policy "profiles: read self and league-mates" on public.profiles for select to authenticated using (id = auth.uid() or public.shares_league(id));
create policy "profiles: create own" on public.profiles for insert to authenticated with check (id = auth.uid());
create policy "profiles: update own" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "leagues: members read" on public.leagues for select to authenticated using (public.is_member(id));
create policy "leagues: creator updates result" on public.leagues for update to authenticated using (created_by = auth.uid()) with check (created_by = auth.uid());

create policy "members: read league-mates" on public.members for select to authenticated using (public.is_member(league_id));
create policy "members: edit own habits in lobby" on public.members for update to authenticated
  using (user_id = auth.uid() and exists (select 1 from public.leagues g where g.id = league_id and g.starts_on is null))
  with check (user_id = auth.uid());
create policy "members: leave" on public.members for delete to authenticated using (user_id = auth.uid());

create policy "entries: members read" on public.entries for select to authenticated using (public.is_member(league_id));
create policy "entries: post own" on public.entries for insert to authenticated with check (
  user_id = auth.uid() and public.is_member(league_id)
  and (kind = 'chat' or public.can_post_proof(league_id, habit_id, day)));
create policy "entries: delete own chat" on public.entries for delete to authenticated using (user_id = auth.uid() and kind = 'chat');

create policy "sus: members read" on public.sus_votes for select to authenticated using (public.is_member(public.entry_league(entry_id)));
create policy "sus: vote on others' proofs" on public.sus_votes for insert to authenticated with check (
  voter_id = auth.uid() and public.is_member(public.entry_league(entry_id))
  and exists (select 1 from public.entries e where e.id = entry_id and e.kind = 'proof' and e.user_id <> auth.uid()));

create policy "reactions: members read" on public.reactions for select to authenticated using (public.is_member(public.entry_league(entry_id)));
create policy "reactions: add own" on public.reactions for insert to authenticated with check (user_id = auth.uid() and public.is_member(public.entry_league(entry_id)));
create policy "reactions: remove own" on public.reactions for delete to authenticated using (user_id = auth.uid());

create policy "punishments: members read" on public.punishments for select to authenticated using (public.is_member(league_id));
create policy "punishments: members suggest" on public.punishments for insert to authenticated with check (proposed_by = auth.uid() and public.is_member(league_id));
create policy "punishment votes: members read" on public.punishment_votes for select to authenticated using (public.is_member(public.punishment_league(punishment_id)));
create policy "punishment votes: members vote" on public.punishment_votes for insert to authenticated with check (voter_id = auth.uid() and public.is_member(public.punishment_league(punishment_id)));

-- ---------- proof photos (private bucket: <league_id>/<user_id>/<file>.jpg) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('proofs', 'proofs', false, 2097152, array['image/jpeg'])
on conflict (id) do nothing;

create policy "proofs: upload own" on storage.objects for insert to authenticated with check (
  bucket_id = 'proofs' and (storage.foldername(name))[2] = auth.uid()::text
  and public.is_member(((storage.foldername(name))[1])::uuid));
create policy "proofs: league-mates view" on storage.objects for select to authenticated using (
  bucket_id = 'proofs' and public.is_member(((storage.foldername(name))[1])::uuid));

-- ---------- live updates for the group feed ----------
alter publication supabase_realtime add table public.entries, public.sus_votes, public.reactions;

-- =====================================================================
-- Follow-up 1 (vault_leagues_lock_functions): keep helpers out of the public API.
-- =====================================================================
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
alter function public.is_member(uuid) set schema private;
alter function public.shares_league(uuid) set schema private;
alter function public.league_day(uuid) set schema private;
alter function public.entry_league(uuid) set schema private;
alter function public.punishment_league(uuid) set schema private;
alter function public.can_post_proof(uuid, text, int) set schema private;
revoke execute on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;
revoke execute on function public.create_league(text, text, int, jsonb, text) from public, anon;
revoke execute on function public.join_league(text, jsonb) from public, anon;
revoke execute on function public.start_league(uuid) from public, anon;
revoke execute on function public.preview_league(text) from public, anon;
grant execute on function public.create_league(text, text, int, jsonb, text) to authenticated;
grant execute on function public.join_league(text, jsonb) to authenticated;
grant execute on function public.start_league(uuid) to authenticated;
grant execute on function public.preview_league(text) to authenticated;

-- =====================================================================
-- Follow-up 2 (vault_leagues_finale): finale RPCs; the host can no longer edit league rows directly.
-- See the Supabase migration of the same name for set_result / use_veto / mark_served.
-- =====================================================================
drop policy if exists "leagues: creator updates result" on public.leagues;
alter publication supabase_realtime add table public.leagues, public.members;

-- =====================================================================
-- v1.0 (vault_v2_consequence_and_chips + vault_proofs_delete_own)
-- Chips: 10 a day split across 1–3 habits (private.valid_habits checks the split on create/join).
-- The group votes on one consequence in the lobby (consequence_votes); start_league requires
-- everyone to have voted and locks the top pick into leagues.consequence.
-- mark_served(p_league): after the season, a player adds themself to result.served.
-- Players can delete their own proof photos.
-- See those Supabase migrations for the exact SQL.
-- =====================================================================

-- =====================================================================
-- v3.0 (migrations vault_v3_table_rules + vault_v3_preview_anon_and_search_path)
-- Leagues of any length, 1–15 habits, creator-set stakes, replies + photos in chat.
-- Old leagues stay rules = 1; new ones are rules = 2 (daily matchups, chips scored client-side in League.tableFromCloud).
-- =====================================================================
alter table public.leagues add column if not exists rules int not null default 1 check (rules in (1, 2));
alter table public.leagues add column if not exists days int check (days between 1 and 366);
alter table public.leagues add column if not exists habit_count int check (habit_count between 1 and 15);
alter table public.leagues add column if not exists punish_tier text check (punish_tier in ('mark', 'reckoning', 'ruin'));
alter table public.leagues add column if not exists punish_text text check (char_length(btrim(punish_text)) between 2 and 120);
alter table public.leagues add column if not exists reward_tier text check (reward_tier in ('laurel', 'gilded', 'sovereign'));
alter table public.leagues add column if not exists reward_text text check (char_length(btrim(reward_text)) between 2 and 120);
alter table public.leagues drop constraint if exists leagues_weeks_check;
alter table public.leagues add constraint leagues_weeks_check check (weeks between 1 and 53);

alter table public.members drop constraint if exists members_habits_check;
alter table public.members add constraint members_habits_check check (jsonb_typeof(habits) = 'array' and jsonb_array_length(habits) between 1 and 15);

alter table public.entries add column if not exists reply_to uuid references public.entries on delete set null;

-- season length in days for either rule set
create or replace function private.league_days(g public.leagues) returns int
language sql immutable set search_path = '' as $$ select coalesce(g.days, g.weeks * 7) $$;

create or replace function private.valid_habits_v2(h jsonb, n int) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(h) = 'array' and jsonb_array_length(h) = n
    and not exists (select 1 from jsonb_array_elements(h) x where char_length(btrim(coalesce(x->>'title', ''))) not between 1 and 60)
$$;
alter function private.valid_habits(jsonb) set search_path = '';

create or replace function private.can_post_proof(l uuid, h text, d integer) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from leagues g join members m on m.league_id = g.id and m.user_id = auth.uid()
    where g.id = l and g.starts_on is not null and g.result is null
      and d = ((now() at time zone g.tz)::date - g.starts_on)
      and d between 0 and private.league_days(g) - 1
      and exists (select 1 from jsonb_array_elements(m.habits) x where x->>'id' = h))
$$;

create or replace function public.create_league_v2(p_name text, p_days int, p_habit_count int,
  p_punish_tier text, p_punish_text text, p_reward_tier text, p_reward_text text, p_habits jsonb, p_tz text default 'America/New_York')
returns public.leagues language plpgsql security definer set search_path to 'public' as $$
declare g leagues;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_days is null or p_days not between 1 and 366 then raise exception 'Pick a length between 1 day and 12 months'; end if;
  if p_habit_count is null or p_habit_count not between 1 and 15 then raise exception 'Pick between 1 and 15 habits'; end if;
  if not private.valid_habits_v2(p_habits, p_habit_count) then raise exception 'Pick exactly % habits', p_habit_count; end if;
  if (p_punish_tier is null) <> (nullif(btrim(coalesce(p_punish_text, '')), '') is null) then raise exception 'Say what the punishment is'; end if;
  if (p_reward_tier is null) <> (nullif(btrim(coalesce(p_reward_text, '')), '') is null) then raise exception 'Say what the reward is'; end if;
  insert into leagues (name, tier, weeks, days, habit_count, rules, punish_tier, punish_text, reward_tier, reward_text, tz, created_by)
  values (btrim(p_name), 'medium', greatest(1, ceil(p_days / 7.0)::int), p_days, p_habit_count, 2,
          p_punish_tier, nullif(btrim(coalesce(p_punish_text, '')), ''), p_reward_tier, nullif(btrim(coalesce(p_reward_text, '')), ''),
          coalesce(p_tz, 'America/New_York'), auth.uid())
  returning * into g;
  insert into members (league_id, user_id, habits) values (g.id, auth.uid(), p_habits);
  return g;
end $$;

create or replace function public.join_league_v2(p_code text, p_habits jsonb) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare g leagues; n int;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into g from leagues where code = upper(btrim(p_code));
  if g.id is null then raise exception 'No league with that code'; end if;
  if g.starts_on is not null then raise exception 'That season already started'; end if;
  if g.rules = 2 then
    if not private.valid_habits_v2(p_habits, g.habit_count) then raise exception 'Pick exactly % habits', g.habit_count; end if;
  elsif not private.valid_habits(p_habits) then raise exception 'Split exactly 10 chips across 1 to 3 habits';
  end if;
  select count(*) into n from members where league_id = g.id;
  if n >= 12 and not exists (select 1 from members where league_id = g.id and user_id = auth.uid()) then raise exception 'That league is full'; end if;
  insert into members (league_id, user_id, habits) values (g.id, auth.uid(), p_habits)
    on conflict (league_id, user_id) do update set habits = excluded.habits;
  return g.id;
end $$;

-- rules = 2 leagues have creator-set stakes, so there is no consequence vote before the start
create or replace function public.start_league(p_league uuid) returns public.leagues
language plpgsql security definer set search_path to 'public' as $$
declare g leagues; n int; v int; pick text;
begin
  select * into g from leagues where id = p_league;
  if g.created_by is distinct from auth.uid() then raise exception 'Only the league creator can start it'; end if;
  if g.starts_on is not null then raise exception 'Already started'; end if;
  select count(*) into n from members where league_id = g.id;
  if n < 2 then raise exception 'Invite at least one friend first'; end if;
  if g.rules = 2 then
    update leagues set starts_on = (now() at time zone tz)::date where id = g.id returning * into g;
    return g;
  end if;
  select count(*) into v from consequence_votes c join members m on m.league_id = c.league_id and m.user_id = c.user_id where c.league_id = g.id;
  if v < n then raise exception 'Everyone has to vote on the consequence first'; end if;
  select choice into pick from consequence_votes where league_id = g.id
    group by choice order by count(*) desc, min(created_at) asc limit 1;
  update leagues set starts_on = (now() at time zone tz)::date, consequence = pick where id = g.id returning * into g;
  return g;
end $$;

create or replace function public.preview_league_v2(p_code text)
returns table (name text, days int, habit_count int, rules int, punish_tier text, punish_text text, reward_tier text, reward_text text, members int, started boolean, host text)
language sql stable security definer set search_path to 'public' as $$
  select g.name, private.league_days(g), coalesce(g.habit_count, 3), g.rules, g.punish_tier, g.punish_text, g.reward_tier, g.reward_text,
         (select count(*)::int from members m where m.league_id = g.id), g.starts_on is not null,
         (select p.name from profiles p where p.id = g.created_by)
  from leagues g where g.code = upper(btrim(p_code)) limit 1;
$$;

revoke execute on function public.create_league_v2(text, int, int, text, text, text, text, jsonb, text) from public, anon;
revoke execute on function public.join_league_v2(text, jsonb) from public, anon;
revoke execute on function public.preview_league_v2(text) from public;
grant execute on function public.create_league_v2(text, int, int, text, text, text, text, jsonb, text) to authenticated;
grant execute on function public.join_league_v2(text, jsonb) to authenticated;
grant execute on function public.preview_league_v2(text) to anon, authenticated; -- invite pages show the league before sign-in
revoke execute on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

-- =====================================================================
-- v3.10: league minimum difficulty (applied as migration league_min_level)
-- =====================================================================
alter table public.leagues add column if not exists min_level int not null default 1 check (min_level between 1 and 4);
create or replace function private.habits_meet_level(h jsonb, lvl int) returns boolean
language sql immutable set search_path = '' as $$
  select not exists (select 1 from jsonb_array_elements(h) x
    where (case when coalesce(x->>'level', '') ~ '^[1-4]$' then (x->>'level')::int else 1 end) < coalesce(lvl, 1))
$$;
-- create_league_v2 gains p_min_level int default 1 (stored on the league, checked with habits_meet_level);
-- join_league_v2 checks habits_meet_level(p_habits, g.min_level) for rules = 2;
-- preview_league_v2 also returns min_level. Full bodies: see the migration in Supabase.

-- v3.52 Daily Drop: one photo per player per campaign day, social only (no credits)
alter table public.entries drop constraint entries_kind_check;
alter table public.entries add constraint entries_kind_check check (kind = any (array['proof','chat','drop']));
alter table public.entries drop constraint entries_check;
alter table public.entries add constraint entries_check check (kind = 'chat' or (kind = 'drop' and day is not null and photo_path is not null) or (habit_id is not null and day is not null));
create unique index if not exists entries_one_drop_per_day on public.entries (league_id, user_id, day) where kind = 'drop';
create or replace function private.can_post_drop(l uuid, d integer) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (
    select 1 from leagues g join members m on m.league_id = g.id and m.user_id = auth.uid()
    where g.id = l and g.starts_on is not null and g.result is null
      and d = ((now() at time zone g.tz)::date - g.starts_on)
      and d between 0 and private.league_days(g) - 1)
$$;
revoke all on function private.can_post_drop(uuid, integer) from public;
grant execute on function private.can_post_drop(uuid, integer) to authenticated;
drop policy "entries: post own" on public.entries;
create policy "entries: post own" on public.entries for insert to authenticated with check (
  user_id = auth.uid() and private.is_member(league_id)
  and ((kind = 'chat')
    or (kind = 'proof' and private.can_post_proof(league_id, habit_id, day))
    or (kind = 'drop' and private.can_post_drop(league_id, day))));

-- v3.54 9 PM last-call alerts (migration last_call_push + cron job last-call).
-- Phones save a web-push subscription in push_subs; the Edge Function supabase/functions/last-call
-- runs every 15 min, asks last_call_due() who still has habits open at 9 PM campaign time,
-- logs each (player, campaign, day) in push_log so nobody is told twice, and sends the alert.
-- The push key pair is made by the function on first run and kept in Supabase Vault (never in git).
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create table if not exists public.push_subs (
  endpoint text primary key check (char_length(endpoint) < 1000 and endpoint like 'https://%'),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  p256dh text not null check (char_length(p256dh) < 200),
  auth text not null check (char_length(auth) < 100),
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on public.push_subs (user_id);
alter table public.push_subs enable row level security;
create policy "push: read own" on public.push_subs for select to authenticated using (user_id = auth.uid());
create policy "push: add own" on public.push_subs for insert to authenticated with check (user_id = auth.uid());
create policy "push: update own" on public.push_subs for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "push: remove own" on public.push_subs for delete to authenticated using (user_id = auth.uid());
create table if not exists public.push_log (
  user_id uuid not null references auth.users on delete cascade,
  league_id uuid not null references public.leagues on delete cascade,
  day int not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, league_id, day)
);
alter table public.push_log enable row level security;  -- no policies: server only
create or replace function public.last_call_due()
returns table (user_id uuid, league_id uuid, day int, league_name text, left_titles text[], subs jsonb)
language sql stable security definer set search_path = public as $$
  with live as (
    select g.id, g.name, ((now() at time zone g.tz)::date - g.starts_on) as d, coalesce(g.days, g.weeks * 7) as n
    from leagues g
    where g.starts_on is not null and g.result is null
      and extract(hour from (now() at time zone g.tz)) = 21
  ), todo as (
    select m.user_id, l.id as league_id, l.d as day, l.name,
      array(select x->>'title' from jsonb_array_elements(m.habits) x
        where not exists (select 1 from entries e where e.league_id = l.id and e.user_id = m.user_id
          and e.kind = 'proof' and e.day = l.d and e.habit_id = x->>'id')) as left_titles
    from live l join members m on m.league_id = l.id
    where l.d between 0 and l.n - 1
  )
  select t.user_id, t.league_id, t.day, t.name, t.left_titles,
    (select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)) from push_subs s where s.user_id = t.user_id)
  from todo t
  where cardinality(t.left_titles) > 0
    and exists (select 1 from push_subs s where s.user_id = t.user_id)
    and not exists (select 1 from push_log p where p.user_id = t.user_id and p.league_id = t.league_id and p.day = t.day)
$$;
revoke all on function public.last_call_due() from public, anon, authenticated;
grant execute on function public.last_call_due() to service_role;
create or replace function public.push_keys() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_object_agg(name, decrypted_secret) from vault.decrypted_secrets where name in ('vapid_public', 'vapid_private')
$$;
create or replace function public.push_keys_set(p_public text, p_private text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from vault.secrets where name = 'vapid_private') then return; end if;
  perform vault.create_secret(p_public, 'vapid_public');
  perform vault.create_secret(p_private, 'vapid_private');
end $$;
revoke all on function public.push_keys() from public, anon, authenticated;
revoke all on function public.push_keys_set(text, text) from public, anon, authenticated;
grant execute on function public.push_keys() to service_role;
grant execute on function public.push_keys_set(text, text) to service_role;
-- every 15 minutes (the function only sends during the 9 PM hour of each campaign's time zone)
select cron.schedule('last-call', '*/15 * * * *', $$
  select net.http_post(url := 'https://yqkzpiobjjvgxakggjee.supabase.co/functions/v1/last-call',
    headers := '{"Content-Type": "application/json"}'::jsonb, body := '{"mode": "cron"}'::jsonb, timeout_milliseconds := 30000)
$$);

-- ---------- v3.56: the host can edit a campaign until it starts ----------
-- Host only, lobby only. Friends who joined keep their picks; if the new habit count or minimum no longer
-- fits them they re-pick (join_league_v2 already replaces a member's habits), and start_league waits for that.
alter table public.leagues add column if not exists edited_at timestamptz;
create or replace function public.update_lobby(p_league uuid, p_name text, p_days int, p_habit_count int,
  p_punish_tier text, p_punish_text text, p_reward_tier text, p_reward_text text, p_habits jsonb, p_min_level int)
returns public.leagues language plpgsql security definer set search_path to 'public' as $$
declare g leagues;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into g from leagues where id = p_league for update;
  if g.id is null or g.created_by is distinct from auth.uid() then raise exception 'Only the host can edit this campaign'; end if;
  if g.starts_on is not null then raise exception 'This campaign already started, so it can''t be changed'; end if;
  if g.rules is distinct from 2 then raise exception 'This older campaign can''t be edited'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 40 then raise exception 'Give it a name'; end if;
  if p_days is null or p_days not between 1 and 366 then raise exception 'Pick a length between 1 day and 12 months'; end if;
  if p_habit_count is null or p_habit_count not between 1 and 15 then raise exception 'Pick between 1 and 15 habits'; end if;
  if p_min_level is null or p_min_level not between 1 and 4 then raise exception 'Pick a minimum difficulty'; end if;
  if private.valid_habits_v2(p_habits, p_habit_count) is not true then raise exception 'Pick exactly % habits', p_habit_count; end if;
  if not private.habits_meet_level(p_habits, p_min_level) then raise exception 'Every habit has to meet the league minimum'; end if;
  if (p_punish_tier is null) <> (nullif(btrim(coalesce(p_punish_text, '')), '') is null) then raise exception 'Say what the punishment is'; end if;
  if (p_reward_tier is null) <> (nullif(btrim(coalesce(p_reward_text, '')), '') is null) then raise exception 'Say what the reward is'; end if;
  update leagues set name = btrim(p_name), days = p_days, weeks = greatest(1, ceil(p_days / 7.0)::int), habit_count = p_habit_count,
    min_level = p_min_level, punish_tier = p_punish_tier, punish_text = nullif(btrim(coalesce(p_punish_text, '')), ''),
    reward_tier = p_reward_tier, reward_text = nullif(btrim(coalesce(p_reward_text, '')), ''), edited_at = now()
    where id = g.id returning * into g;
  update members set habits = p_habits where league_id = g.id and user_id = auth.uid();
  return g;
end $$;
revoke execute on function public.update_lobby(uuid, text, int, int, text, text, text, text, jsonb, int) from public, anon;
grant execute on function public.update_lobby(uuid, text, int, int, text, text, text, text, jsonb, int) to authenticated;

create or replace function public.start_league(p_league uuid) returns public.leagues
language plpgsql security definer set search_path to 'public' as $$
declare g leagues; n int; v int; pick text;
begin
  select * into g from leagues where id = p_league for update;
  if g.created_by is distinct from auth.uid() then raise exception 'Only the league creator can start it'; end if;
  if g.starts_on is not null then raise exception 'Already started'; end if;
  select count(*) into n from members where league_id = g.id;
  if n < 2 then raise exception 'Invite at least one friend first'; end if;
  if g.rules = 2 then
    if exists (select 1 from members m where m.league_id = g.id
      and (private.valid_habits_v2(m.habits, g.habit_count) is not true or not private.habits_meet_level(m.habits, g.min_level)))
      then raise exception 'Someone still has to pick their habits again'; end if;
    update leagues set starts_on = (now() at time zone tz)::date where id = g.id returning * into g;
    return g;
  end if;
  select count(*) into v from consequence_votes c join members m on m.league_id = c.league_id and m.user_id = c.user_id where c.league_id = g.id;
  if v < n then raise exception 'Everyone has to vote on the consequence first'; end if;
  select choice into pick from consequence_votes where league_id = g.id
    group by choice order by count(*) desc, min(created_at) asc limit 1;
  update leagues set starts_on = (now() at time zone tz)::date, consequence = pick where id = g.id returning * into g;
  return g;
end $$;
