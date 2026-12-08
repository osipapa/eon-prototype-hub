-- ============================================================================
-- Eon Prototype Hub — before/after comparisons.
-- The sidebar's Comparison view shows two designs under a draggable slider.
-- Each side is a Figma link or a screenshot uploaded to the media bucket under
-- comparisons/. Shared with the whole team, like the media library.
-- ============================================================================
create table if not exists public.comparisons (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams(id) on delete cascade,
  title       text not null default 'Untitled comparison' check (char_length(title) between 1 and 200),
  before_kind text not null check (before_kind in ('figma', 'image')),
  before_url  text not null check (char_length(before_url) between 1 and 2000),
  after_kind  text not null check (after_kind in ('figma', 'image')),
  after_url   text not null check (char_length(after_url) between 1 and 2000),
  notes       text not null default '' check (char_length(notes) <= 4000),
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists comparisons_team_updated on public.comparisons (team_id, updated_at desc);

alter table public.comparisons enable row level security;

-- Anyone on the team can read, add, and edit. Deleting is for the person who
-- made it, or an admin.
drop policy if exists "team read comparisons" on public.comparisons;
create policy "team read comparisons" on public.comparisons for select
  using (team_id = public.current_team_id());
drop policy if exists "team insert comparisons" on public.comparisons;
create policy "team insert comparisons" on public.comparisons for insert
  with check (team_id = public.current_team_id() and created_by = auth.uid());
drop policy if exists "team update comparisons" on public.comparisons;
create policy "team update comparisons" on public.comparisons for update
  using (team_id = public.current_team_id())
  with check (team_id = public.current_team_id());
drop policy if exists "owner or admin delete comparisons" on public.comparisons;
create policy "owner or admin delete comparisons" on public.comparisons for delete
  using (team_id = public.current_team_id() and (created_by = auth.uid() or public.is_admin()));

alter publication supabase_realtime add table public.comparisons;

-- Comparison screenshots (comparisons/) can be removed when their comparison
-- is edited or deleted, like media library uploads (library/).
drop policy if exists "auth delete comparison media" on storage.objects;
create policy "auth delete comparison media" on storage.objects for delete
  using (
    bucket_id = 'media'
    and auth.role() = 'authenticated'
    and (storage.foldername(name))[1] = 'comparisons'
  );
