-- ============================================================================
-- Eon Prototype Hub — Supabase schema
-- Run in the Supabase SQL editor, or as a migration:
--   supabase db push   (with the CLI and a linked project)
-- Model: one team, role-based access. Every authenticated user gets a profile
-- with role 'member' by default; 'admin' manages roles and can delete content.
-- ============================================================================

-- Extensions
create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  role text not null default 'member' check (role in ('admin', 'member')),
  tutorial_persona text check (tutorial_persona in ('designer', 'operations', 'engineer')),
  tutorial_requested_at timestamptz,
  tutorial_completed_at timestamptz,
  team_id uuid references public.teams(id) on delete set null,
  created_at timestamptz not null default now()
);

-- A "story" / prototype.
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  slug text not null,
  title text not null,
  group_name text not null default 'General',
  status text not null default 'Exploration'
    check (status in ('Exploration', 'In review', 'Handoff', 'Shipped')),
  prototype_html text,                 -- self-contained HTML source of the prototype
  controls jsonb not null default '[]'::jsonb,   -- [{key,label,options}]
  defaults jsonb not null default '{}'::jsonb,   -- {key: value}
  figma_url text,
  issue_id text,
  issue_url text,
  notes text default '',
  sort_order int not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (team_id, slug)
);

-- Shared media library (logos, placeholders). Files live in Storage; this row
-- carries the metadata + public URL.
create table if not exists public.assets (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  key text not null,                   -- e.g. 'eonLogo', 'acmeLogo'
  name text not null,
  type text not null default 'image',
  url text not null,                   -- public URL or data URI
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (team_id, key)
);

-- Shared prompt reference library. Prompt bodies use {{variable_name}}
-- placeholders; variables describes the copy-time input contract.
create table if not exists public.prompts (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  slug text not null,
  title text not null,
  summary text not null default '',
  category text not null default 'General',
  status text not null default 'draft'
    check (status in ('draft', 'published', 'deprecated')),
  prompt_body text not null,
  variables jsonb not null default '[]'::jsonb
    check (jsonb_typeof(variables) = 'array'),
  usage_notes text not null default '',
  avoid_notes text not null default '',
  expected_output text not null default '',
  examples jsonb not null default '[]'::jsonb
    check (jsonb_typeof(examples) = 'array'),
  tags text[] not null default '{}',
  model_hint text,
  tools text[] not null default '{}',
  version int not null default 1 check (version > 0),
  created_by uuid references public.profiles(id) on delete set null,
  updated_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (team_id, slug)
);

create index if not exists prompts_team_category_title_idx
  on public.prompts (team_id, category, title);

-- Team-managed categories remain visible even when they contain no prompts.
create table if not exists public.prompt_categories (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  sort_order int not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (team_id, name)
);

create unique index if not exists prompt_categories_team_name_ci_idx
  on public.prompt_categories (team_id, lower(name));

-- Keep the standard library categories available for existing and new teams.
insert into public.prompt_categories (team_id, name, sort_order)
select teams.id, category.name, category.sort_order
from public.teams
cross join (values
  ('General', 0),
  ('Image generation', 10),
  ('Research & discovery', 20),
  ('UI & interaction', 30),
  ('Prototyping', 40),
  ('Critique & QA', 50),
  ('Content & UX writing', 60),
  ('Analytics & tracking', 70),
  ('Handoff & documentation', 80)
) as category(name, sort_order)
on conflict (team_id, name) do nothing;

create or replace function public.seed_prompt_categories_for_team()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.prompt_categories (team_id, name, sort_order)
  values
    (new.id, 'General', 0),
    (new.id, 'Image generation', 10),
    (new.id, 'Research & discovery', 20),
    (new.id, 'UI & interaction', 30),
    (new.id, 'Prototyping', 40),
    (new.id, 'Critique & QA', 50),
    (new.id, 'Content & UX writing', 60),
    (new.id, 'Analytics & tracking', 70),
    (new.id, 'Handoff & documentation', 80)
  on conflict (team_id, name) do nothing;
  return new;
end;
$$;

drop trigger if exists teams_seed_prompt_categories on public.teams;
create trigger teams_seed_prompt_categories
  after insert on public.teams
  for each row execute function public.seed_prompt_categories_for_team();

-- Threaded-by-project team comments. Messages are immutable in the first
-- version; authors (or admins) may remove their own messages.
create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  body text not null,
  -- Public URL of an attached screenshot in the `media` bucket, under comments/.
  image_url text,
  -- What the comment is attached to. A pin on the rendered prototype:
  -- { selector, text, heading, rel_x, rel_y, x_pct, y_pct, viewport, args, theme, version, trail }
  -- (trail: the taps that opened what the pin sits on, replayed to get back there;
  -- version: the html_version it was placed on. Older pins have neither.)
  -- A reply: { reply_to: <comment id>, via?: "claude" }.
  anchor jsonb,
  -- Resolution is a team action (see set_comment_resolved below).
  resolved_at timestamptz,
  resolved_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- An attachment is a complete comment on its own, so the body may be empty
  -- when there is an image.
  constraint comments_body_check check (
    char_length(trim(body)) <= 4000
    and (char_length(trim(body)) >= 1 or image_url is not null)
  )
);

create index if not exists comments_project_created_idx
  on public.comments (project_id, created_at);

-- Team activity log powering the History tab and live change toasts. Rows are
-- self-contained: actor_name and project_title are snapshotted and project_id
-- carries no FK, so history reads correctly even after a prototype is deleted.
create table if not exists public.activity (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  project_id uuid,
  project_title text,
  actor_id uuid references public.profiles(id) on delete set null,
  actor_name text,
  action text not null,                -- created | deleted | uploaded_html | updated_html
                                       -- removed_html | status_changed | renamed
                                       -- edited_figma | edited_linear | edited_notes | moved_group
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists activity_team_created_idx on public.activity (team_id, created_at desc);
create index if not exists activity_project_created_idx on public.activity (project_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.current_team_id()
returns uuid language sql stable security definer set search_path = public as $$
  select team_id from public.profiles where id = auth.uid();
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'admin' from public.profiles where id = auth.uid()), false);
$$;

-- Invite-gated signup: strangers who sign up get a profile with no team,
-- which RLS resolves to zero data access. Admins pre-approve emails here.
create table if not exists public.invites (
  email text primary key,
  team_id uuid not null references public.teams(id) on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  invited_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Auto-create a profile on signup. First user becomes admin of the default
-- team; later signups only join a team if their email was invited.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  default_team uuid;
  user_count int;
  inv record;
begin
  select count(*) into user_count from public.profiles;

  if user_count = 0 then
    select id into default_team from public.teams order by created_at asc limit 1;
    if default_team is null then
      insert into public.teams (name) values ('Design') returning id into default_team;
    end if;
    insert into public.profiles (id, email, full_name, role, team_id)
    values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', new.email), 'admin', default_team);
    return new;
  end if;

  select * into inv from public.invites where lower(email) = lower(new.email);

  insert into public.profiles (id, email, full_name, role, team_id)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.email),
    coalesce(inv.role, 'member'),
    inv.team_id  -- null when not invited
  );

  if inv.email is not null then
    delete from public.invites where lower(email) = lower(new.email);
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end;
$$;

-- Deleting a category is one atomic operation: keep its prompts and move them
-- to the next available category before removing the category itself.
create or replace function public.delete_prompt_category(p_category_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  target public.prompt_categories%rowtype;
  fallback_name text;
begin
  select * into target
  from public.prompt_categories
  where id = p_category_id;

  if target.id is null or target.team_id is distinct from public.current_team_id() then
    raise exception 'Category not found';
  end if;
  select name into fallback_name
  from public.prompt_categories
  where team_id = target.team_id and id <> target.id
  order by sort_order asc, name asc
  limit 1;

  if fallback_name is null then
    raise exception 'Create another category before deleting the last category';
  end if;

  update public.prompts
  set category = fallback_name, updated_by = auth.uid()
  where team_id = target.team_id and lower(category) = lower(target.name);

  delete from public.prompt_categories where id = target.id;
end;
$$;

-- The signed-out login can read only the logo URL, not the asset row or any
-- other team media. The fixed search path keeps this security-definer helper
-- from resolving attacker-controlled objects.
create or replace function public.get_public_eon_logo()
returns text language sql stable security definer set search_path = public as $$
  select url from public.assets where key = 'eonLogo' order by created_at asc limit 1;
$$;
revoke all on function public.get_public_eon_logo() from public;
grant execute on function public.get_public_eon_logo() to anon, authenticated;

-- Trigger functions never need to be client-callable via PostgREST RPC.
revoke execute on function public.handle_new_user() from anon, authenticated;
revoke execute on function public.guard_profile_privileges() from anon, authenticated;
revoke execute on function public.touch_updated_at() from anon, authenticated;
revoke execute on function public.seed_prompt_categories_for_team() from public, anon, authenticated;
revoke all on function public.delete_prompt_category(uuid) from public;
grant execute on function public.delete_prompt_category(uuid) to authenticated;

drop trigger if exists projects_touch on public.projects;
create trigger projects_touch before update on public.projects
  for each row execute function public.touch_updated_at();

drop trigger if exists prompts_touch on public.prompts;
create trigger prompts_touch before update on public.prompts
  for each row execute function public.touch_updated_at();

drop trigger if exists prompt_categories_touch on public.prompt_categories;
create trigger prompt_categories_touch before update on public.prompt_categories
  for each row execute function public.touch_updated_at();

drop trigger if exists comments_touch on public.comments;
create trigger comments_touch before update on public.comments
  for each row execute function public.touch_updated_at();

-- Members may edit their own profile, but only admins may change role/team.
-- Without this, the "update own profile" policy lets a member set their own
-- role to admin. auth.uid() is null for server-side access, which stays allowed.
create or replace function public.guard_profile_privileges()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null
     and not public.is_admin()
     and (new.role is distinct from old.role or new.team_id is distinct from old.team_id) then
    raise exception 'only admins can change roles or teams';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_privileges on public.profiles;
create trigger profiles_guard_privileges before update on public.profiles
  for each row execute function public.guard_profile_privileges();

-- Activity writers. record_activity inserts a row, or (when coalescing) folds
-- the change into the caller's most recent same-action row on the same project
-- within 5 minutes — so debounced text edits don't flood the timeline.
create or replace function public.record_activity(
  p_team uuid, p_project uuid, p_title text, p_actor uuid, p_actor_name text,
  p_action text, p_detail jsonb, p_coalesce boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if p_coalesce then
    select id into v_id from public.activity
      where project_id = p_project
        and actor_id is not distinct from p_actor
        and action = p_action
        and created_at > now() - interval '5 minutes'
      order by created_at desc
      limit 1;
    if v_id is not null then
      update public.activity
        set created_at = now(), detail = p_detail, project_title = p_title
        where id = v_id;
      return;
    end if;
  end if;

  insert into public.activity(team_id, project_id, project_title, actor_id, actor_name, action, detail)
    values (p_team, p_project, p_title, p_actor, p_actor_name, p_action, p_detail);
end;
$$;

create or replace function public.log_project_activity()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_actor_name text;
begin
  select coalesce(full_name, email) into v_actor_name from public.profiles where id = v_actor;

  if TG_OP = 'INSERT' then
    insert into public.activity(team_id, project_id, project_title, actor_id, actor_name, action)
      values (NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name, 'created');
    return NEW;
  elsif TG_OP = 'DELETE' then
    insert into public.activity(team_id, project_id, project_title, actor_id, actor_name, action)
      values (OLD.team_id, OLD.id, OLD.title, v_actor, v_actor_name, 'deleted');
    return OLD;
  end if;

  -- UPDATE: one row per changed field. sort_order / updated_at churn is ignored
  -- so drag-to-reorder never lands in the timeline. The chatty fields (rename,
  -- links, notes, and repeated HTML updates from live file sync) coalesce;
  -- discrete events (first upload, removal) do not.
  if NEW.prototype_html is distinct from OLD.prototype_html then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      case when NEW.prototype_html is null then 'removed_html'
           when OLD.prototype_html is null then 'uploaded_html'
           else 'updated_html' end,
      '{}'::jsonb,
      NEW.prototype_html is not null and OLD.prototype_html is not null);
  end if;
  if NEW.status is distinct from OLD.status then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'status_changed', jsonb_build_object('from', OLD.status, 'to', NEW.status), false);
  end if;
  if NEW.title is distinct from OLD.title then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'renamed', jsonb_build_object('from', OLD.title, 'to', NEW.title), true);
  end if;
  if NEW.figma_url is distinct from OLD.figma_url then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'edited_figma', jsonb_build_object('to', NEW.figma_url), true);
  end if;
  if (NEW.issue_url is distinct from OLD.issue_url) or (NEW.issue_id is distinct from OLD.issue_id) then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'edited_linear', jsonb_build_object('to', coalesce(NEW.issue_url, NEW.issue_id)), true);
  end if;
  if NEW.notes is distinct from OLD.notes then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'edited_notes', '{}'::jsonb, true);
  end if;
  if NEW.group_name is distinct from OLD.group_name then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'moved_group', jsonb_build_object('to', NEW.group_name), false);
  end if;

  return NEW;
end;
$$;

-- Internal helpers only; revoke the default PUBLIC grant so neither is callable
-- via PostgREST RPC (record_activity is a writer — leaving it exposed would let
-- a signed-in user forge activity rows).
revoke execute on function public.record_activity(uuid, uuid, text, uuid, text, text, jsonb, boolean) from public, anon, authenticated;
revoke execute on function public.log_project_activity() from public, anon, authenticated;

drop trigger if exists projects_activity on public.projects;
create trigger projects_activity
  after insert or update or delete on public.projects
  for each row execute function public.log_project_activity();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------

alter table public.teams    enable row level security;
alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.assets   enable row level security;
alter table public.prompts  enable row level security;
alter table public.prompt_categories enable row level security;
alter table public.comments enable row level security;
alter table public.invites  enable row level security;
alter table public.activity enable row level security;

-- invites: team members read; admins manage.
create policy "team read invites" on public.invites for select
  using (team_id = public.current_team_id());
create policy "admin insert invites" on public.invites for insert
  with check (public.is_admin() and team_id = public.current_team_id());
create policy "admin delete invites" on public.invites for delete
  using (public.is_admin() and team_id = public.current_team_id());

-- teams: members can read their own team; admins can update it.
create policy "read own team" on public.teams for select
  using (id = public.current_team_id());
create policy "admin update team" on public.teams for update
  using (public.is_admin() and id = public.current_team_id());

-- profiles: read teammates; update self; admins manage roles within team.
create policy "read team profiles" on public.profiles for select
  using (team_id = public.current_team_id());
create policy "update own profile" on public.profiles for update
  using (id = auth.uid());
create policy "admin manage profiles" on public.profiles for update
  using (public.is_admin() and team_id = public.current_team_id());
create policy "admin delete profiles" on public.profiles for delete
  using (public.is_admin() and team_id = public.current_team_id() and id <> auth.uid());

-- projects: any team member reads, writes, and deletes.
create policy "team read projects" on public.projects for select
  using (team_id = public.current_team_id());
create policy "team insert projects" on public.projects for insert
  with check (team_id = public.current_team_id());
create policy "team update projects" on public.projects for update
  using (team_id = public.current_team_id());
create policy "team delete projects" on public.projects for delete
  using (team_id = public.current_team_id());

-- assets: same pattern.
create policy "team read assets" on public.assets for select
  using (team_id = public.current_team_id());
create policy "team upsert assets" on public.assets for insert
  with check (team_id = public.current_team_id());
create policy "team update assets" on public.assets for update
  using (team_id = public.current_team_id());
create policy "team delete assets" on public.assets for delete
  using (team_id = public.current_team_id());

-- prompts: every teammate reads and contributes; creators/admins delete.
create policy "team read prompts" on public.prompts for select
  using (team_id = public.current_team_id());
create policy "team insert prompts" on public.prompts for insert
  with check (
    team_id = public.current_team_id()
    and (created_by is null or created_by = auth.uid())
  );
create policy "team update prompts" on public.prompts for update
  using (team_id = public.current_team_id())
  with check (team_id = public.current_team_id());
create policy "creator or admin delete prompts" on public.prompts for delete
  using (
    team_id = public.current_team_id()
    and (public.is_admin() or created_by = auth.uid())
  );

-- prompt categories: teammates can add categories. Deletes intentionally have
-- no table policy and must use the RPC that preserves prompts in another category.
create policy "team read prompt categories" on public.prompt_categories for select
  using (team_id = public.current_team_id());
create policy "team insert prompt categories" on public.prompt_categories for insert
  with check (
    team_id = public.current_team_id()
    and created_by = auth.uid()
  );

-- comments: teammates read and participate; authors or admins may clean up.
create policy "team read comments" on public.comments for select
  using (team_id = public.current_team_id());
create policy "team insert comments" on public.comments for insert
  with check (
    team_id = public.current_team_id()
    and author_id = auth.uid()
    and exists (
      select 1 from public.projects p
      where p.id = project_id and p.team_id = public.current_team_id()
    )
  );
create policy "author update comments" on public.comments for update
  using (author_id = auth.uid() and team_id = public.current_team_id())
  with check (author_id = auth.uid() and team_id = public.current_team_id());
create policy "author delete comments" on public.comments for delete
  using ((author_id = auth.uid() or public.is_admin()) and team_id = public.current_team_id());

-- Emoji reactions on comments. One row per person per emoji per comment;
-- toggling off deletes the row.
create table if not exists public.comment_reactions (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  comment_id uuid not null references public.comments(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  unique (comment_id, profile_id, emoji)
);

create index if not exists comment_reactions_comment_idx
  on public.comment_reactions (comment_id);

alter table public.comment_reactions enable row level security;

create policy "team read reactions" on public.comment_reactions for select
  using (team_id = public.current_team_id());
create policy "own insert reactions" on public.comment_reactions for insert
  with check (
    team_id = public.current_team_id()
    and profile_id = auth.uid()
    and exists (
      select 1 from public.comments cm
      where cm.id = comment_id and cm.team_id = public.current_team_id()
    )
  );
create policy "own delete reactions" on public.comment_reactions for delete
  using (profile_id = auth.uid() and team_id = public.current_team_id());

alter publication supabase_realtime add table public.comment_reactions;

-- Row updates are author-only, but resolving is a team action, so it goes
-- through a definer function that only touches the resolved fields.
create or replace function public.set_comment_resolved(comment_id uuid, resolved boolean)
returns setof public.comments
language sql security definer set search_path = public as $$
  update public.comments
     set resolved_at = case when resolved then now() else null end,
         resolved_by = case when resolved then auth.uid() else null end
   where id = comment_id and team_id = public.current_team_id()
  returning *;
$$;

revoke all on function public.set_comment_resolved(uuid, boolean) from anon, public;
grant execute on function public.set_comment_resolved(uuid, boolean) to authenticated;

-- activity: teammates read; rows are written only by the projects trigger.
create policy "team read activity" on public.activity for select
  using (team_id = public.current_team_id());

-- Automatic checks: the latest results per prototype. Whichever teammate's
-- browser runs the checks writes the row; the whole team reads it. `hash`
-- fingerprints the HTML, the states, and the checker version measured.
create table if not exists public.prototype_checks (
  project_id uuid primary key references public.projects(id) on delete cascade,
  team_id uuid not null references public.teams(id) on delete cascade,
  hash text not null,
  results jsonb not null default '{}'::jsonb,
  checked_by uuid references public.profiles(id) on delete set null,
  checked_at timestamptz not null default now()
);

alter table public.prototype_checks enable row level security;

create policy "team read prototype checks" on public.prototype_checks for select
  using (team_id = public.current_team_id());
create policy "team insert prototype checks" on public.prototype_checks for insert
  with check (
    team_id = public.current_team_id()
    and checked_by = auth.uid()
    and exists (
      select 1 from public.projects p
      where p.id = project_id and p.team_id = public.current_team_id()
    )
  );
create policy "team update prototype checks" on public.prototype_checks for update
  using (team_id = public.current_team_id())
  with check (team_id = public.current_team_id() and checked_by = auth.uid());

-- ---------------------------------------------------------------------------
-- Realtime: postgres_changes only fires for tables in this publication.
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.projects;
alter publication supabase_realtime add table public.assets;
alter publication supabase_realtime add table public.prompts;
alter publication supabase_realtime add table public.prompt_categories;
alter publication supabase_realtime add table public.comments;
alter publication supabase_realtime add table public.prototype_checks;
alter publication supabase_realtime add table public.profiles;
alter publication supabase_realtime add table public.activity;

-- ---------------------------------------------------------------------------
-- Storage bucket for media (public read, authenticated write)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('media', 'media', true)
on conflict (id) do nothing;

-- Objects in a public bucket are reachable by URL without a SELECT policy;
-- limiting SELECT keeps anonymous clients from listing the bucket.
create policy "auth read media" on storage.objects for select
  using (bucket_id = 'media' and auth.role() = 'authenticated');
create policy "auth upload media" on storage.objects for insert
  with check (bucket_id = 'media' and auth.role() = 'authenticated');
create policy "auth update media" on storage.objects for update
  using (bucket_id = 'media' and auth.role() = 'authenticated');
-- Media library uploads (library/) can be removed along with their asset;
-- comment screenshots (comments/) cannot.
create policy "auth delete library media" on storage.objects for delete
  using (
    bucket_id = 'media'
    and auth.role() = 'authenticated'
    and (storage.foldername(name))[1] = 'library'
  );

-- Images (10 MB, enforced by the client) and videos up to 50 MB.
-- Mirrors supabase/migrations/20261105_media_library_videos.sql.
update storage.buckets
set file_size_limit = 52428800,
    allowed_mime_types = array['image/*', 'video/mp4', 'video/webm', 'video/quicktime']
where id = 'media';

-- ---------------------------------------------------------------------------
-- Prototype HTML versions and revisions (Claude connector, 2026-09-25).
-- Mirrors supabase/migrations/20260925_prototype_revisions.sql.
-- ---------------------------------------------------------------------------
-- ============================================================================
-- Eon Prototype Hub — prototype HTML versions and revisions (Claude connector)
--   1. projects.html_version: bumped by trigger on every HTML change, so any
--      writer can compare-and-swap. Clients cannot set it.
--   2. prototype_revisions: trigger-written snapshots; bursts by one author
--      and source coalesce (5 min, sliding); 30 kept per prototype.
--   3. restore_prototype_revision: guarded restore, recorded as its own row.
--   4. Activity marks HTML changes made through Claude (OAuth client_id).
-- ============================================================================

alter table public.projects add column if not exists html_version int not null default 0;
-- Backfill without firing triggers, so updated_at (recency order) is untouched.
alter table public.projects disable trigger user;
update public.projects set html_version = 1 where prototype_html is not null and html_version = 0;
alter table public.projects enable trigger user;

create or replace function public.bump_html_version()
returns trigger language plpgsql set search_path = public as $$
begin
  if TG_OP = 'INSERT' then
    NEW.html_version := case when NEW.prototype_html is null then 0 else 1 end;
  elsif NEW.prototype_html is distinct from OLD.prototype_html then
    NEW.html_version := OLD.html_version + 1;
  else
    NEW.html_version := OLD.html_version;
  end if;
  return NEW;
end;
$$;
revoke execute on function public.bump_html_version() from public, anon, authenticated;

drop trigger if exists projects_html_version on public.projects;
create trigger projects_html_version
  before insert or update on public.projects
  for each row execute function public.bump_html_version();

-- Size without shipping the HTML: select=html_bytes through PostgREST.
create or replace function public.html_bytes(p public.projects)
returns int language sql stable set search_path = public as $$
  select coalesce(octet_length(p.prototype_html), 0)
$$;

-- SHA-256 of HTML as hex, the same value as `shasum -a 256` on a local copy.
-- convert_to() is only STABLE; in this UTF8 database the result for a given
-- text never changes, which is what the generated column below needs.
create or replace function public.text_sha256(t text)
returns text language sql immutable strict parallel safe set search_path = '' as $$
  select encode(sha256(convert_to(t, 'UTF8')), 'hex')
$$;
revoke execute on function public.text_sha256(text) from public, anon;
grant execute on function public.text_sha256(text) to authenticated, service_role;

create table if not exists public.prototype_revisions (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  version int not null,
  html text not null,
  sha256 text generated always as (public.text_sha256(html)) stored,
  bytes int not null,
  author_id uuid references public.profiles(id) on delete set null,
  source text not null check (source in ('hub', 'claude')),
  kind text not null default 'save' check (kind in ('initial', 'save', 'restore')),
  created_at timestamptz not null default now()
);
-- For a database whose table predates the stored checksum.
alter table public.prototype_revisions
  add column if not exists sha256 text generated always as (public.text_sha256(html)) stored;
-- Versions only grow per prototype, so version order is recency order, even
-- for several saves inside one transaction (where now() is constant).
create index if not exists prototype_revisions_project_version_idx
  on public.prototype_revisions (project_id, version desc);

alter table public.prototype_revisions enable row level security;
drop policy if exists "team read prototype revisions" on public.prototype_revisions;
create policy "team read prototype revisions" on public.prototype_revisions for select
  using (team_id = public.current_team_id());
-- No insert/update/delete policies: only the trigger below writes.

-- Checksums for the Claude connector, as computed columns like html_bytes:
-- select=html_sha256 on projects, select=revision_sha256 on revisions.
create or replace function public.revision_sha256(r public.prototype_revisions)
returns text language sql stable set search_path = public as $$
  select r.sha256
$$;

-- Every HTML change writes (or folds into) a revision at the new html_version,
-- so that revision's checksum is the prototype's. Hashes the HTML itself only
-- when that revision is missing.
create or replace function public.html_sha256(p public.projects)
returns text language sql stable set search_path = public as $$
  select case when p.prototype_html is null then null else coalesce(
    (select r.sha256 from public.prototype_revisions r
      where r.project_id = p.id and r.version = p.html_version
      order by r.created_at desc
      limit 1),
    public.text_sha256(p.prototype_html)) end
$$;

create or replace function public.record_prototype_revision()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_author uuid := auth.uid();
  v_source text := case when coalesce(auth.jwt() ->> 'client_id', '') <> '' then 'claude' else 'hub' end;
  v_kind text := coalesce(nullif(current_setting('eon.revision_kind', true), ''), 'save');
  v_latest public.prototype_revisions%rowtype;
begin
  if NEW.prototype_html is null then return NEW; end if;
  if TG_OP = 'UPDATE' and NEW.prototype_html is not distinct from OLD.prototype_html then return NEW; end if;

  select * into v_latest from public.prototype_revisions
    where project_id = NEW.id
    order by version desc
    limit 1;

  if v_kind = 'save'
     and v_latest.id is not null
     and v_latest.kind = 'save'
     and v_latest.author_id is not distinct from v_author
     and v_latest.source = v_source
     and v_latest.created_at > now() - interval '5 minutes' then
    update public.prototype_revisions
      set html = NEW.prototype_html, bytes = octet_length(NEW.prototype_html),
          version = NEW.html_version, created_at = now()
      where id = v_latest.id;
  else
    insert into public.prototype_revisions(team_id, project_id, version, html, bytes, author_id, source, kind)
      values (NEW.team_id, NEW.id, NEW.html_version, NEW.prototype_html, octet_length(NEW.prototype_html),
              v_author, v_source, v_kind);
    delete from public.prototype_revisions
      where project_id = NEW.id
        and id not in (
          select id from public.prototype_revisions
            where project_id = NEW.id
            order by version desc
            limit 30);
  end if;
  return NEW;
end;
$$;
revoke execute on function public.record_prototype_revision() from public, anon, authenticated;

drop trigger if exists projects_revision on public.projects;
create trigger projects_revision
  after insert or update of prototype_html on public.projects
  for each row execute function public.record_prototype_revision();

-- Guarded restore. Runs as the caller (RLS applies). The transaction-local
-- flag makes the trigger record a fresh 'restore' row instead of coalescing.
create or replace function public.restore_prototype_revision(p_project uuid, p_version int, p_base_version int)
returns int language plpgsql security invoker set search_path = public as $$
declare
  v_html text;
  v_new int;
  v_current int;
begin
  select html into v_html from public.prototype_revisions
    where project_id = p_project and version = p_version
    limit 1;
  if v_html is null then
    raise exception 'revision_not_found';
  end if;

  perform set_config('eon.revision_kind', 'restore', true);
  update public.projects set prototype_html = v_html
    where id = p_project and html_version = p_base_version
    returning html_version into v_new;
  perform set_config('eon.revision_kind', '', true);

  if v_new is null then
    select html_version into v_current from public.projects where id = p_project;
    raise exception 'version_conflict' using detail = coalesce(v_current, -1)::text;
  end if;
  return v_new;
end;
$$;
revoke execute on function public.restore_prototype_revision(uuid, int, int) from public, anon;
grant execute on function public.restore_prototype_revision(uuid, int, int) to authenticated;

-- Seed: today's HTML becomes each prototype's restorable starting point.
insert into public.prototype_revisions(team_id, project_id, version, html, bytes, author_id, source, kind)
  select p.team_id, p.id, p.html_version, p.prototype_html, octet_length(p.prototype_html), null, 'hub', 'initial'
  from public.projects p
  where p.prototype_html is not null
    and not exists (select 1 from public.prototype_revisions r where r.project_id = p.id);

-- Activity: mark HTML changes made through Claude. Redefines
-- log_project_activity from 20260717_coalesce_updated_html_activity.sql; only
-- the prototype_html branch's detail changes.
create or replace function public.log_project_activity()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_actor_name text;
  v_html_detail jsonb := case when coalesce(auth.jwt() ->> 'client_id', '') <> ''
                              then jsonb_build_object('via', 'claude') else '{}'::jsonb end;
begin
  select coalesce(full_name, email) into v_actor_name from public.profiles where id = v_actor;

  if TG_OP = 'INSERT' then
    insert into public.activity(team_id, project_id, project_title, actor_id, actor_name, action)
      values (NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name, 'created');
    return NEW;
  elsif TG_OP = 'DELETE' then
    insert into public.activity(team_id, project_id, project_title, actor_id, actor_name, action)
      values (OLD.team_id, OLD.id, OLD.title, v_actor, v_actor_name, 'deleted');
    return OLD;
  end if;

  if NEW.prototype_html is distinct from OLD.prototype_html then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      case when NEW.prototype_html is null then 'removed_html'
           when OLD.prototype_html is null then 'uploaded_html'
           else 'updated_html' end,
      v_html_detail,
      NEW.prototype_html is not null and OLD.prototype_html is not null);
  end if;

  if NEW.status is distinct from OLD.status then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'status_changed', jsonb_build_object('from', OLD.status, 'to', NEW.status), false);
  end if;

  if NEW.title is distinct from OLD.title then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'renamed', jsonb_build_object('from', OLD.title, 'to', NEW.title), true);
  end if;

  if NEW.figma_url is distinct from OLD.figma_url then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'edited_figma', jsonb_build_object('to', NEW.figma_url), true);
  end if;

  if (NEW.issue_url is distinct from OLD.issue_url) or (NEW.issue_id is distinct from OLD.issue_id) then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'edited_linear', jsonb_build_object('to', coalesce(NEW.issue_url, NEW.issue_id)), true);
  end if;

  if NEW.notes is distinct from OLD.notes then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'edited_notes', '{}'::jsonb, true);
  end if;

  if NEW.group_name is distinct from OLD.group_name then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'moved_group', jsonb_build_object('to', NEW.group_name), false);
  end if;

  return NEW;
end;
$$;
revoke execute on function public.log_project_activity() from public, anon, authenticated;

-- Archive: a prototype the team wants to keep but not see. It leaves the
-- library for a collapsed Archived section, keeping its feedback, history,
-- and links. Null means active. Redefines log_project_activity from
-- 20260925_prototype_revisions.sql; only the archived_at branch is new.
alter table public.projects add column if not exists archived_at timestamptz;

create or replace function public.log_project_activity()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_actor_name text;
  v_html_detail jsonb := case when coalesce(auth.jwt() ->> 'client_id', '') <> ''
                              then jsonb_build_object('via', 'claude') else '{}'::jsonb end;
begin
  select coalesce(full_name, email) into v_actor_name from public.profiles where id = v_actor;

  if TG_OP = 'INSERT' then
    insert into public.activity(team_id, project_id, project_title, actor_id, actor_name, action)
      values (NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name, 'created');
    return NEW;
  elsif TG_OP = 'DELETE' then
    insert into public.activity(team_id, project_id, project_title, actor_id, actor_name, action)
      values (OLD.team_id, OLD.id, OLD.title, v_actor, v_actor_name, 'deleted');
    return OLD;
  end if;

  if NEW.prototype_html is distinct from OLD.prototype_html then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      case when NEW.prototype_html is null then 'removed_html'
           when OLD.prototype_html is null then 'uploaded_html'
           else 'updated_html' end,
      v_html_detail,
      NEW.prototype_html is not null and OLD.prototype_html is not null);
  end if;

  if NEW.status is distinct from OLD.status then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'status_changed', jsonb_build_object('from', OLD.status, 'to', NEW.status), false);
  end if;

  if NEW.title is distinct from OLD.title then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'renamed', jsonb_build_object('from', OLD.title, 'to', NEW.title), true);
  end if;

  if NEW.figma_url is distinct from OLD.figma_url then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'edited_figma', jsonb_build_object('to', NEW.figma_url), true);
  end if;

  if (NEW.issue_url is distinct from OLD.issue_url) or (NEW.issue_id is distinct from OLD.issue_id) then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'edited_linear', jsonb_build_object('to', coalesce(NEW.issue_url, NEW.issue_id)), true);
  end if;

  if NEW.notes is distinct from OLD.notes then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'edited_notes', '{}'::jsonb, true);
  end if;

  if NEW.group_name is distinct from OLD.group_name then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      'moved_group', jsonb_build_object('to', NEW.group_name), false);
  end if;

  if NEW.archived_at is distinct from OLD.archived_at then
    perform public.record_activity(NEW.team_id, NEW.id, NEW.title, v_actor, v_actor_name,
      case when NEW.archived_at is null then 'unarchived' else 'archived' end, '{}'::jsonb, false);
  end if;

  return NEW;
end;
$$;
revoke execute on function public.log_project_activity() from public, anon, authenticated;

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
