// Stores over supabase-js with the caller's token: every query is RLS-scoped.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { createHtmlCache, type HtmlCache } from "./cache.ts";
import { sha256Hex } from "./lib.ts";
import { type MediaStore, type ProtoMeta, type PrototypeStore, RevisionNotFound, SlugTaken, VersionConflict } from "./tools.ts";
import type { KbRow, KbStore } from "./kbTools.ts";
import type { Anchor, CommentStore } from "./comments.ts";

// Each query crosses from the function's region to the database's, so the
// stores ask for as little as they can: no HTML when a tool only needs the
// version, and no HTML again when the worker already holds that checksum.
const META_FIELDS = "id,slug,title,html_version,controls,defaults";
const PROTO_FIELDS = `${META_FIELDS},prototype_html`;
const LIBRARY_FOLDER = "library/";

// Per worker, shared by its requests.
const htmlCache = createHtmlCache();
const teamIds = new Map<string, string>();

// A stale team id can't write anywhere it shouldn't: RLS checks every insert.
async function teamId(db: SupabaseClient, userId: string): Promise<string> {
  const known = teamIds.get(userId);
  if (known) return known;
  const { data, error } = await db.from("profiles").select("team_id").eq("id", userId).single();
  if (error) throw error;
  teamIds.set(userId, data.team_id);
  return data.team_id;
}

export function supabaseStore(db: SupabaseClient, userId: string, cache: HtmlCache = htmlCache): PrototypeStore {
  const slugOf = new Map<string, string>(); // project id to slug, for rows this request has read

  async function meta(slug: string): Promise<ProtoMeta | null> {
    const { data, error } = await db.from("projects").select(`${META_FIELDS},html_bytes,html_sha256`).eq("slug", slug).maybeSingle();
    if (error) throw error;
    if (!data) return null;
    slugOf.set(data.id, data.slug);
    return {
      id: data.id, slug: data.slug, title: data.title, html_version: data.html_version, controls: data.controls, defaults: data.defaults,
      size: data.html_bytes ?? 0, sha256: data.html_sha256 ?? null,
    };
  }

  return {
    meta,

    async list() {
      const { data, error } = await db.from("projects")
        .select("slug,title,group_name,status,html_version,updated_at,html_bytes,html_sha256")
        .order("sort_order", { ascending: true });
      if (error) throw error;
      return (data ?? []).map((row) => ({
        slug: row.slug, title: row.title, group_name: row.group_name, status: row.status,
        html_version: row.html_version, size: row.html_bytes ?? 0, sha256: row.html_sha256 ?? null, updated_at: row.updated_at,
      }));
    },

    async get(slug) {
      // Already holding HTML for this slug: ask for the checksum (small) and
      // skip the download when it still matches.
      if (cache.seen(slug)) {
        const row = await meta(slug);
        if (!row) return null;
        const html = row.sha256 == null ? null : cache.get(row.sha256);
        if (html !== undefined) {
          return {
            id: row.id, slug: row.slug, title: row.title, prototype_html: html, html_version: row.html_version,
            controls: row.controls, defaults: row.defaults, sha256: row.sha256,
          };
        }
      }
      const { data, error } = await db.from("projects").select(`${PROTO_FIELDS},html_sha256`).eq("slug", slug).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const { html_sha256: sha256, ...row } = data;
      slugOf.set(row.id, row.slug);
      if (row.prototype_html != null && sha256) cache.set(row.slug, sha256, row.prototype_html);
      return { ...row, sha256: sha256 ?? null };
    },

    async swap(id, html, baseVersion) {
      const { data, error } = await db.from("projects")
        .update({ prototype_html: html })
        .eq("id", id)
        .eq("html_version", baseVersion)
        .select("html_version");
      if (error) throw error;
      if (!data?.length) return null;
      // The next read or edit of this prototype starts from what was just saved.
      const slug = slugOf.get(id);
      if (slug) cache.set(slug, await sha256Hex(html), html);
      return data[0].html_version;
    },

    async revisions(projectId) {
      const { data, error } = await db.from("prototype_revisions")
        .select("version,kind,source,created_at,bytes,sha256:revision_sha256,author:profiles!prototype_revisions_author_id_fkey(full_name,email)")
        .eq("project_id", projectId)
        .order("version", { ascending: false });
      if (error) throw error;
      return (data ?? []).map((row) => {
        const author = row.author as { full_name?: string; email?: string } | null;
        return {
          version: row.version, kind: row.kind, source: row.source, created_at: row.created_at, size: row.bytes,
          sha256: row.sha256 ?? null, author: author?.full_name || author?.email || null,
        };
      });
    },

    async restore(projectId, version, baseVersion) {
      const { data, error } = await db.rpc("restore_prototype_revision", {
        p_project: projectId, p_version: version, p_base_version: baseVersion,
      });
      if (error) {
        if (error.message?.includes("version_conflict")) throw new VersionConflict(Number(error.details) || -1);
        if (error.message?.includes("revision_not_found")) throw new RevisionNotFound();
        throw error;
      }
      return data as number;
    },

    // Same row the hub's new-prototype dialog inserts (src/routes/Hub.jsx).
    async create(input) {
      const [team, { count, error: countError }] = await Promise.all([
        teamId(db, userId),
        db.from("projects").select("id", { count: "exact", head: true }),
      ]);
      if (countError) throw countError;
      // The HTML was just sent: don't ask for it back.
      const { data, error } = await db.from("projects")
        .insert({ ...input, team_id: team, controls: [], defaults: {}, sort_order: count ?? 0, created_by: userId })
        .select(META_FIELDS)
        .single();
      if (error) {
        if (error.code === "23505") throw new SlugTaken();
        throw error;
      }
      return { ...data, prototype_html: input.prototype_html };
    },

    async setStates(id, controls, defaults) {
      const { data, error } = await db.from("projects").update({ controls, defaults }).eq("id", id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("the prototype couldn't be updated.");
    },
  };
}

// The media library the hub's Media tab manages: files in the public media
// bucket under library/, keys in assets (src/lib/data.js does the same).
export function supabaseMediaStore(db: SupabaseClient, userId: string): MediaStore {
  const bucket = () => db.storage.from("media");
  return {
    async assets() {
      const { data, error } = await db.from("assets").select("key,url");
      if (error) throw error;
      return Object.fromEntries((data ?? []).map((row) => [row.key, row.url]));
    },

    async upload(bytes, type, filename) {
      const path = `${LIBRARY_FOLDER}${crypto.randomUUID()}-${filename}`;
      const { error } = await bucket().upload(path, bytes, { contentType: type, cacheControl: "31536000" });
      if (error) throw error;
      return bucket().getPublicUrl(path).data.publicUrl;
    },

    async saveAsset(key, url) {
      const team_id = await teamId(db, userId);
      const { error } = await db.from("assets").upsert({ team_id, key, name: key, url }, { onConflict: "team_id,key" });
      if (error) throw error;
    },

    async removeFile(url) {
      const base = bucket().getPublicUrl("").data.publicUrl;
      if (!url.startsWith(base + LIBRARY_FOLDER)) return;
      const path = decodeURI(url.slice(base.length).split(/[?#]/)[0]);
      const { error } = await bucket().remove([path]);
      if (error) throw error;
    },
  };
}

type Person = { full_name?: string | null; email?: string | null } | null;
const nameOf = (person: unknown) => (person as Person)?.full_name || (person as Person)?.email?.split("@")[0] || "Teammate";

export function supabaseCommentStore(db: SupabaseClient, userId: string): CommentStore {
  return {
    async list(projectId) {
      const query = db.from("comments").select(
        "id,body,image_url,anchor,created_at,resolved_at,project:projects(slug,title),author:profiles!comments_author_id_fkey(full_name,email)," +
          "reactions:comment_reactions(emoji,profile_id,created_at,profile:profiles(full_name,email))",
      ).order("created_at", { ascending: true });
      const { data, error } = await (projectId ? query.eq("project_id", projectId) : query.is("resolved_at", null));
      if (error) throw error;
      // deno-lint-ignore no-explicit-any
      return ((data ?? []) as any[]).map((row) => ({
        id: row.id, body: row.body, image_url: row.image_url, anchor: row.anchor as Anchor | null, created_at: row.created_at,
        resolved_at: row.resolved_at, project: row.project, author: nameOf(row.author),
        reactions: (row.reactions ?? []).map((item: { emoji: string; profile_id: string; created_at: string; profile: unknown }) =>
          ({ emoji: item.emoji, by: nameOf(item.profile), mine: item.profile_id === userId, at: item.created_at })),
      }));
    },

    async known(ids) {
      const { data, error } = await db.from("comments").select("id").in("id", ids);
      if (error) throw error;
      return (data ?? []).map((row) => row.id);
    },

    async react({ add, remove }) {
      const team_id = await teamId(db, userId);
      const emojis = [...new Set(remove.map((item) => item.emoji))];
      const results = await Promise.all([
        ...emojis.map((emoji) => db.from("comment_reactions").delete().eq("profile_id", userId).eq("emoji", emoji)
          .in("comment_id", remove.filter((item) => item.emoji === emoji).map((item) => item.id))),
        ...(add.length
          ? [db.from("comment_reactions").upsert(
            add.map(({ id, emoji }) => ({ team_id, comment_id: id, profile_id: userId, emoji })),
            { onConflict: "comment_id,profile_id,emoji", ignoreDuplicates: true },
          )]
          : []),
      ]);
      const failed = results.find(({ error }) => error);
      if (failed) throw failed.error;
    },

    async reply(replies) {
      const [team_id, { data: parents, error }] = await Promise.all([
        teamId(db, userId),
        db.from("comments").select("id,project_id").in("id", replies.map(({ id }) => id)),
      ]);
      if (error) throw error;
      const projectOf = new Map((parents ?? []).map((row) => [row.id, row.project_id]));
      const { error: failed } = await db.from("comments").insert(replies.map(({ id, body }) => ({
        team_id, project_id: projectOf.get(id), author_id: userId, body, anchor: { reply_to: id, via: "claude" },
      })));
      if (failed) throw failed;
    },
  };
}

const KB_FIELDS = "id,slug,type,title,summary,group_path,status,body_md,refs,sort_order,version,updated_at";

// KbStore over supabase-js with the caller's token: RLS scopes it to their team.
export function supabaseKbStore(db: SupabaseClient, userId: string): KbStore {
  return {
    async list() {
      const { data, error } = await db.from("kb_entries").select(KB_FIELDS)
        .order("sort_order", { ascending: true }).order("title", { ascending: true });
      if (error) throw error;
      return (data ?? []) as KbRow[];
    },

    async get(slug) {
      const { data, error } = await db.from("kb_entries").select(KB_FIELDS).eq("slug", slug).maybeSingle();
      if (error) throw error;
      return data as KbRow | null;
    },

    async search(query) {
      const { data, error } = await db.from("kb_entries").select("slug")
        .textSearch("search", query, { type: "websearch", config: "english" })
        .limit(25);
      if (error) throw error;
      return (data ?? []).map((row) => row.slug);
    },

    async insert(row) {
      const team_id = await teamId(db, userId);
      const { data, error } = await db.from("kb_entries")
        .insert({ ...row, team_id, created_by: userId })
        .select(KB_FIELDS).single();
      if (error) throw error;
      return data as KbRow;
    },

    async swap(id, patch, baseVersion) {
      const { data, error } = await db.from("kb_entries").update(patch)
        .eq("id", id).eq("version", baseVersion).select(KB_FIELDS);
      if (error) throw error;
      return (data?.[0] as KbRow) ?? null;
    },
  };
}
