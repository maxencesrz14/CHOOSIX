-- ============================================================
--  CHOOSIX — Supabase Schema v2
--  Run this in your Supabase SQL editor
--  If you already ran v1, use the ALTER TABLE section at the bottom
-- ============================================================

-- 1. EVENTS
create table if not exists public.events (
  id              uuid primary key default gen_random_uuid(),
  dj_name         text not null,
  event_name      text not null,
  status          text not null default 'live',      -- 'pre_event' | 'live' | 'finished'
  voting_open     boolean not null default true,
  dj_message      text,                              -- message shown on voting page
  now_playing_id  uuid,                              -- track currently playing
  timer_end       timestamptz,                       -- countdown target
  created_at      timestamptz not null default now()
);

-- 2. TRACKS
create table if not exists public.tracks (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events(id) on delete cascade,
  title       text not null,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- 3. VOTES
create table if not exists public.votes (
  id          uuid primary key default gen_random_uuid(),
  track_id    uuid not null references public.tracks(id) on delete cascade,
  voter_name  text,
  created_at  timestamptz not null default now()
);

-- 4. REACTIONS
create table if not exists public.reactions (
  id          uuid primary key default gen_random_uuid(),
  track_id    uuid not null references public.tracks(id) on delete cascade,
  type        text not null,   -- 'fire' | 'heart' | 'skull'
  created_at  timestamptz not null default now()
);

-- ============================================================
--  Row Level Security
-- ============================================================
alter table public.events    enable row level security;
alter table public.tracks    enable row level security;
alter table public.votes     enable row level security;
alter table public.reactions enable row level security;

-- Events
create policy "Public read events"    on public.events for select using (true);
create policy "Public insert events"  on public.events for insert with check (true);
create policy "Public update events"  on public.events for update using (true);

-- Tracks
create policy "Public read tracks"    on public.tracks for select using (true);
create policy "Public insert tracks"  on public.tracks for insert with check (true);
create policy "Public update tracks"  on public.tracks for update using (true);
create policy "Public delete tracks"  on public.tracks for delete using (true);

-- Votes
create policy "Public read votes"     on public.votes for select using (true);
create policy "Public insert votes"   on public.votes for insert with check (true);

-- Reactions
create policy "Public read reactions"   on public.reactions for select using (true);
create policy "Public insert reactions" on public.reactions for insert with check (true);

-- ============================================================
--  Realtime
-- ============================================================
alter publication supabase_realtime add table public.votes;
alter publication supabase_realtime add table public.tracks;
alter publication supabase_realtime add table public.events;
alter publication supabase_realtime add table public.reactions;

-- ============================================================
--  IF YOU ALREADY HAVE v1 — run these ALTER TABLE instead:
-- ============================================================
-- alter table public.events add column if not exists status text not null default 'live';
-- alter table public.events add column if not exists voting_open boolean not null default true;
-- alter table public.events add column if not exists dj_message text;
-- alter table public.events add column if not exists now_playing_id uuid;
-- alter table public.events add column if not exists timer_end timestamptz;
-- alter table public.tracks add column if not exists active boolean not null default true;
-- alter table public.votes  add column if not exists voter_name text;
-- create table if not exists public.reactions ( ... see above ... );
