-- ============================================================================
-- Eon Prototype Hub — Connect Figma, and rendered frames for comparisons.
-- Each person connects their own Figma account (a private Figma OAuth app),
-- so the hub reads files with their own permissions. The access and refresh
-- tokens are credentials: they are stored sealed (AES-GCM, key only in the
-- figma function's secrets, bound to the person's id), and the table has RLS
-- on with no policies and no grants, so only that function (service role)
-- reads or writes it.
--
-- A comparison side that came from a Figma link also keeps what the figma
-- function rendered: the frame as an image at its real size (render) and its
-- layers with their colors, styles, and components (layers), for the
-- inspector. Layers are fetched only when someone inspects.
-- ============================================================================
create table if not exists public.figma_connections (
  profile_id     uuid primary key references public.profiles(id) on delete cascade,
  access_sealed  text not null check (char_length(access_sealed) between 40 and 4000),
  refresh_sealed text not null check (char_length(refresh_sealed) between 40 and 4000),
  expires_at     timestamptz not null,
  figma_user_id  text,
  figma_handle   text,
  figma_img_url  text,
  updated_at     timestamptz not null default now()
);
alter table public.figma_connections enable row level security;
revoke all on public.figma_connections from public, anon, authenticated;

alter table public.comparisons
  add column if not exists before_render jsonb,
  add column if not exists after_render  jsonb,
  add column if not exists before_layers jsonb,
  add column if not exists after_layers  jsonb;

-- Keep a row's layer data to a sensible size (about 2 MB a side).
alter table public.comparisons drop constraint if exists comparisons_layers_size;
alter table public.comparisons add constraint comparisons_layers_size check (
  coalesce(pg_column_size(before_layers), 0) < 2000000
  and coalesce(pg_column_size(after_layers), 0) < 2000000
);
