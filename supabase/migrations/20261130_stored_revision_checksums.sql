-- ============================================================================
-- Eon Prototype Hub — stored SHA-256 for prototype revisions.
-- The Claude connector's list_prototypes and list_revisions made Postgres hash
-- every prototype's (or revision's) HTML on each call: about 270 ms and 740 ms.
-- A revision now stores its checksum when it is written, and a prototype's
-- checksum is read from its current revision.
-- ============================================================================

-- convert_to() is only STABLE (conversions can be redefined). In this UTF8
-- database the result for a given text never changes, which is what a
-- generated column needs.
create or replace function public.text_sha256(t text)
returns text language sql immutable strict parallel safe set search_path = '' as $$
  select encode(sha256(convert_to(t, 'UTF8')), 'hex')
$$;
revoke execute on function public.text_sha256(text) from public, anon;
grant execute on function public.text_sha256(text) to authenticated, service_role;

alter table public.prototype_revisions
  add column if not exists sha256 text generated always as (public.text_sha256(html)) stored;

-- Same computed columns the connector already selects, now cheap.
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
