-- ============================================================================
-- Eon Prototype Hub — each person's own @claude cloud task.
-- Tagging @claude starts a scheduled task the tagger made at claude.ai/code,
-- through its API trigger, so the session runs on their own Claude plan and
-- edits through their own Eon Hub connector. The trigger token is a credential:
-- it is stored sealed (AES-GCM, key only in the claude-tag function's secrets,
-- bound to the person's id), and the table has RLS on with no policies and no
-- grants, so only that function (service role) reads or writes it.
-- ============================================================================
create table if not exists public.claude_tasks (
  profile_id   uuid primary key references public.profiles(id) on delete cascade,
  routine_id   text not null check (routine_id ~ '^trig_[A-Za-z0-9]{8,64}$'),
  token_sealed text not null check (char_length(token_sealed) between 40 and 1000),
  token_hint   text not null check (char_length(token_hint) = 4),
  updated_at   timestamptz not null default now()
);
alter table public.claude_tasks enable row level security;
revoke all on public.claude_tasks from public, anon, authenticated;
