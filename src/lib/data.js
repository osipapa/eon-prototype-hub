import { supabase } from "./supabase";

/* Projects (stories) --------------------------------------------------------*/
// Every column but prototype_html. The list carries no HTML: each prototype's
// HTML is fetched when it's opened (see projectHtml.js). Add new columns here.
const PROJECT_COLUMNS = "id,team_id,slug,title,group_name,status,controls,defaults,figma_url,issue_id,issue_url,notes,sort_order,created_by,updated_at,html_version,archived_at";

export async function listProjects() {
  const { data, error } = await supabase
    .from("projects").select(PROJECT_COLUMNS).order("sort_order", { ascending: true });
  if (error) throw error;
  return data;
}

export async function patchProject(id, patch) {
  const { data, error } = await supabase
    .from("projects").update(patch).eq("id", id)
    // The HTML comes back only when this save changed it.
    .select("prototype_html" in patch ? "*" : PROJECT_COLUMNS).single();
  if (error) throw error;
  return data;
}

// Publish HTML only if nobody saved since `baseVersion`. Returns the new
// {id, html_version, updated_at}, or null when someone else saved first (a
// linked file then asks).
export async function publishHtmlIfUnchanged(id, html, baseVersion) {
  const { data, error } = await supabase
    .from("projects").update({ prototype_html: html })
    .eq("id", id).eq("html_version", baseVersion)
    // Just the new version: echoing the HTML back would download it again.
    .select("id,html_version,updated_at").maybeSingle();
  if (error) throw error;
  return data;
}

// The server's current HTML and version. Realtime can miss events (sleep,
// reconnects), so conflict handling reads this instead of trusting state.
export async function fetchProjectHtml(id) {
  const { data, error } = await supabase
    .from("projects").select("id,prototype_html,html_version,updated_at")
    .eq("id", id).single();
  if (error) throw error;
  return data;
}

// One prototype by its slug, for pages outside the workspace (the hosted
// Animations page). Null when there's no such prototype.
export async function fetchProjectBySlug(slug) {
  const { data, error } = await supabase
    .from("projects").select("id,slug,title,prototype_html,html_version,updated_at")
    .eq("slug", slug).maybeSingle();
  if (error) throw error;
  return data;
}

export async function createProject(project) {
  const { data, error } = await supabase.from("projects").insert(project).select().single();
  if (error) throw error;
  return data;
}

export async function deleteProject(id) {
  const { error } = await supabase.from("projects").delete().eq("id", id);
  if (error) throw error;
}

// Realtime: fire cb() on any change to projects for this team (RLS-filtered).
export function subscribeProjects(cb) {
  const ch = supabase
    .channel("projects-changes")
    .on("postgres_changes", { event: "*", schema: "public", table: "projects" }, cb)
    .subscribe();
  return () => supabase.removeChannel(ch);
}

/* Prompt library -----------------------------------------------------------*/
export async function listPrompts() {
  const { data, error } = await supabase
    .from("prompts")
    .select("*")
    .order("category", { ascending: true })
    .order("title", { ascending: true });
  if (error) throw error;
  return data;
}

export async function createPrompt(prompt) {
  const { data, error } = await supabase
    .from("prompts")
    .insert(prompt)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function updatePrompt(id, patch) {
  const { data, error } = await supabase
    .from("prompts")
    .update(patch)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deletePrompt(id) {
  const { error } = await supabase.from("prompts").delete().eq("id", id);
  if (error) throw error;
}

export function subscribePrompts(cb) {
  const ch = supabase
    .channel("prompts-changes")
    .on("postgres_changes", { event: "*", schema: "public", table: "prompts" }, cb)
    .subscribe();
  return () => supabase.removeChannel(ch);
}

/* Prompt categories ---------------------------------------------------------*/
export async function listPromptCategories() {
  const { data, error } = await supabase
    .from("prompt_categories")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("name", { ascending: true });
  if (error) throw error;
  return data;
}

export async function createPromptCategory(category) {
  const { data, error } = await supabase
    .from("prompt_categories")
    .insert(category)
    .select()
    .single();
  if (error) throw error;
  return data;
}

// The RPC keeps deletion atomic: prompts in the removed category are moved to
// another team category before the category row disappears.
export async function deletePromptCategory(id) {
  const { error } = await supabase.rpc("delete_prompt_category", { p_category_id: id });
  if (error) throw error;
}

export function subscribePromptCategories(cb) {
  const ch = supabase
    .channel("prompt-categories-changes")
    .on("postgres_changes", { event: "*", schema: "public", table: "prompt_categories" }, cb)
    .subscribe();
  return () => supabase.removeChannel(ch);
}

/* Comments ---------------------------------------------------------------*/
const COMMENT_SELECT =
  "*, author:profiles!comments_author_id_fkey(id,email,full_name,avatar_url), reactions:comment_reactions(emoji,profile_id)";

export async function listComments() {
  const { data, error } = await supabase
    .from("comments")
    .select(COMMENT_SELECT)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data;
}

export async function createComment(comment) {
  const { data, error } = await supabase
    .from("comments")
    .insert(comment)
    .select(COMMENT_SELECT)
    .single();
  if (error) throw error;
  return data;
}

export async function addCommentReaction(reaction) {
  const { error } = await supabase.from("comment_reactions").insert(reaction);
  if (error) throw error;
}

export async function removeCommentReaction(commentId, profileId, emoji) {
  const { error } = await supabase
    .from("comment_reactions")
    .delete()
    .match({ comment_id: commentId, profile_id: profileId, emoji });
  if (error) throw error;
}

// Resolving is a team action, not an author edit, so it goes through an RPC
// (row updates are author-only under RLS). Returns the updated row.
export async function setCommentResolved(commentId, resolved) {
  const { data, error } = await supabase
    .rpc("set_comment_resolved", { comment_id: commentId, resolved })
    .single();
  if (error) throw error;
  return data;
}

// Authors edit and delete their own comments (admins may delete any); RLS enforces it.
export async function updateCommentBody(commentId, body) {
  const { data, error } = await supabase
    .from("comments").update({ body }).eq("id", commentId).select().single();
  if (error) throw error;
  return data;
}

export async function deleteComment(commentId) {
  const { error } = await supabase.from("comments").delete().eq("id", commentId);
  if (error) throw error;
}

// "@claude" in a comment (the claude-tag edge function): a Claude session starts
// on that prototype, or the one already there takes it next. Resolves to
// { state: "started" | "queued" | "off", url?, message?, retry? }.
export async function tagClaude(commentId) {
  const { data, error } = await supabase.functions.invoke("claude-tag", { body: { comment_id: commentId } });
  if (error) throw error;
  return data;
}

// Your own @claude cloud task (claude-tag): action "status", "save" (fire_url,
// token) or "remove". Resolves to { ready, source: "own" | "shared" | null,
// hint, saved_at, unreadable }. The token itself never comes back.
export async function claudeTask(action = "status", fields = {}) {
  const { data, error } = await supabase.functions.invoke("claude-tag", { body: { action, ...fields } });
  if (error) {
    const detail = await error.context?.json?.().catch(() => null);
    throw new Error(detail?.error || error.message);
  }
  return data;
}

export function subscribeComments(cb) {
  const ch = supabase
    .channel("comments-changes")
    .on("postgres_changes", { event: "*", schema: "public", table: "comments" }, cb)
    .on("postgres_changes", { event: "*", schema: "public", table: "comment_reactions" }, cb)
    .subscribe();
  return () => supabase.removeChannel(ch);
}

/* Activity (history + live change toasts) -----------------------------------
   Rows are self-contained (actor_name / project_title snapshotted, project_id
   carries no FK), so the History tab and toasts render without joins and keep
   working after a prototype is deleted. Written only by the projects trigger. */
export async function listActivity() {
  const { data, error } = await supabase
    .from("activity")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) throw error;
  return data;
}

export function subscribeActivity(cb) {
  const ch = supabase
    .channel("activity-changes")
    .on("postgres_changes", { event: "*", schema: "public", table: "activity" }, cb)
    .subscribe();
  return () => supabase.removeChannel(ch);
}

/* Assets (media library) ----------------------------------------------------*/
export async function listAssets() {
  const { data, error } = await supabase.from("assets").select("*");
  if (error) throw error;
  return data;
}

// The sign-in screen has no authenticated team context yet, so it reads only
// the one asset intentionally exposed as public workspace branding.
export async function getPublicEonLogo() {
  const { data, error } = await supabase.rpc("get_public_eon_logo");
  if (error) throw error;
  return data || "";
}

export async function upsertAsset(teamId, asset) {
  const { data, error } = await supabase
    .from("assets").upsert({ team_id: teamId, ...asset }, { onConflict: "team_id,key" })
    .select().single();
  if (error) throw error;
  return data;
}

export async function deleteAsset(key) {
  const { error } = await supabase.from("assets").delete().eq("key", key);
  if (error) throw error;
}

// Keep every open workspace in sync when a teammate changes shared media.
export function subscribeAssets(cb) {
  const ch = supabase
    .channel("assets-changes")
    .on("postgres_changes", { event: "*", schema: "public", table: "assets" }, cb)
    .subscribe();
  return () => supabase.removeChannel(ch);
}

const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
// 50 MB is the storage upload ceiling on the free plan.
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const MEDIA_IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml", "image/avif"];
export const MEDIA_VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];
const LIBRARY_FOLDER = "library/";

// Why a file can't go in the media library, or "" when it can.
export function mediaFileProblem(file) {
  if (MEDIA_VIDEO_TYPES.includes(file?.type)) {
    return file.size > MAX_VIDEO_BYTES ? "Videos need to be under 50 MB." : "";
  }
  if (!MEDIA_IMAGE_TYPES.includes(file?.type)) return "Use an image (PNG, JPG, GIF, WebP, SVG, AVIF) or a video (MP4, WebM, MOV).";
  if (file.size > MAX_MEDIA_BYTES) return "Images need to be under 10 MB.";
  return "";
}

// Upload an image or video for the media library and return its public URL. Library
// files sit under their own prefix so removing an asset can remove its file
// without touching comment screenshots.
export async function uploadMedia(file) {
  const problem = mediaFileProblem(file);
  if (problem) throw new Error(problem);
  const safeName = (file.name || "media").replace(/[^\w.-]+/g, "-");
  const path = `${LIBRARY_FOLDER}${crypto.randomUUID()}-${safeName}`;
  const { error } = await supabase.storage
    .from("media").upload(path, file, { contentType: file.type, cacheControl: "31536000" });
  if (error) throw error;
  const { data } = supabase.storage.from("media").getPublicUrl(path);
  return data.publicUrl;
}

// Delete a library upload once no asset points at it. Anything else (CDN
// links, presets, comment screenshots) is not ours to remove and is ignored.
export async function removeMediaFile(url) {
  const base = supabase.storage.from("media").getPublicUrl("").data.publicUrl;
  if (typeof url !== "string" || !url.startsWith(base + LIBRARY_FOLDER)) return;
  const path = decodeURI(url.slice(base.length).split(/[?#]/)[0]);
  const { error } = await supabase.storage.from("media").remove([path]);
  if (error) throw error;
}

export const MAX_COMMENT_IMAGE_BYTES = 5 * 1024 * 1024;

// Comment screenshots share the media bucket but sit under their own prefix so
// they never show up alongside curated logos in the media library.
export async function uploadCommentImage(file) {
  if (!file.type?.startsWith("image/")) throw new Error("That file isn't an image.");
  if (file.size > MAX_COMMENT_IMAGE_BYTES) throw new Error("Images need to be under 5 MB.");
  // Pasted screenshots arrive as a generic "image.png", and arbitrary filenames
  // can carry characters that make awkward storage keys.
  const safeName = (file.name || "screenshot.png").replace(/[^\w.-]+/g, "-");
  const path = `comments/${crypto.randomUUID()}-${safeName}`;
  const { error } = await supabase.storage
    .from("media").upload(path, file, { contentType: file.type });
  if (error) throw error;
  const { data } = supabase.storage.from("media").getPublicUrl(path);
  return data.publicUrl;
}

/* Profiles (admin dashboard) ------------------------------------------------*/
export async function listProfiles() {
  const { data, error } = await supabase
    .from("profiles").select("*").order("created_at", { ascending: true });
  if (error) throw error;
  return data;
}

export async function setProfileRole(id, role) {
  const { error } = await supabase.from("profiles").update({ role }).eq("id", id);
  if (error) throw error;
}

export async function requestProfileTutorial(id, persona) {
  if (!["designer", "operations", "engineer"].includes(persona)) {
    throw new Error("Choose a valid tutorial track.");
  }
  const requestedAt = new Date().toISOString();
  const { data, error } = await supabase
    .from("profiles")
    .update({ tutorial_persona: persona, tutorial_requested_at: requestedAt })
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

/* Account management (admin) --------------------------------------------------
   Admins create and manage accounts. The app has no self-signup.
   The admin-users edge function holds the service_role key server-side. */
async function adminUsers(body) {
  const { data, error } = await supabase.functions.invoke("admin-users", { body });
  if (error) {
    // FunctionsHttpError hides the response body; surface the real message.
    const detail = await error.context?.json?.().catch(() => null);
    throw new Error(detail?.error || error.message);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

export const createAccount = (email, password, role = "member") =>
  adminUsers({ action: "create", email, password, role });
export const setAccountPassword = (userId, password) =>
  adminUsers({ action: "set_password", userId, password });
export const deleteAccount = (userId) =>
  adminUsers({ action: "delete", userId });

/* Linear ----------------------------------------------------------------------
   Server-side read via the linear-issue edge function (token stays in Supabase
   secrets). Returns null when the function isn't configured or the issue isn't
   found, so callers can fall back to the static preview. */
export async function fetchLinearIssue(identifier) {
  const { data, error } = await supabase.functions.invoke("linear-issue", {
    body: { identifier },
  });
  if (error || data?.error) return null;
  return data?.issue ?? null;
}

// Linear can't embed hub pages, so a prototype shows up on its Linear issue as
// a link (the linear-attach edge function), moved when the issue changes and
// removed when it's unlinked or deleted. Reads the saved row. Best effort.
export async function syncLinearAttachment(slug, { deleted = false } = {}) {
  const { data, error } = await supabase.functions.invoke("linear-attach", { body: { slug, deleted } });
  if (error || data?.error) return null;
  return data;
}

/* Knowledge base (Eon Design pages) ----------------------------------------*/
const KB_FIELDS = "id,slug,type,title,summary,group_path,status,body_md,refs,sort_order,version,updated_at,updated_by";

export async function listKbEntries() {
  const { data, error } = await supabase
    .from("kb_entries")
    .select(KB_FIELDS)
    .order("sort_order", { ascending: true })
    .order("title", { ascending: true });
  if (error) throw error;
  return data;
}

export async function createKbEntry(entry) {
  const { data, error } = await supabase.from("kb_entries").insert(entry).select(KB_FIELDS).single();
  if (error) throw error;
  return data;
}

// Saves only if nobody saved since baseVersion. Returns the row, or null on conflict.
export async function updateKbEntry(id, patch, baseVersion) {
  const { data, error } = await supabase
    .from("kb_entries")
    .update(patch)
    .eq("id", id)
    .eq("version", baseVersion)
    .select(KB_FIELDS);
  if (error) throw error;
  return data?.[0] ?? null;
}

// Fills a team's empty knowledge base with the bundled pages; existing slugs are kept.
export async function seedKbEntries(rows) {
  const { error } = await supabase.from("kb_entries").upsert(rows, { onConflict: "team_id,slug", ignoreDuplicates: true });
  if (error) throw error;
}

export async function deleteKbEntry(id) {
  const { error } = await supabase.from("kb_entries").delete().eq("id", id);
  if (error) throw error;
}

export function subscribeKb(cb) {
  const ch = supabase
    .channel("kb-changes")
    .on("postgres_changes", { event: "*", schema: "public", table: "kb_entries" }, cb)
    .subscribe();
  return () => supabase.removeChannel(ch);
}

/* Comparisons (before/after) ------------------------------------------------*/
// Each side is { kind: "figma" | "image", url }. Screenshots live in the media
// bucket under comparisons/, so they never show up in the media library.
// Every column but the layer data, which is fetched only to inspect.
const BASE_COMPARISON_COLUMNS = "id,team_id,title,before_kind,before_url,after_kind,after_url,notes,created_by,created_at,updated_at";
const COMPARISON_COLUMNS = `${BASE_COMPARISON_COLUMNS},before_render,after_render`;
const RENDER_FIELDS = ["before_render", "after_render", "before_layers", "after_layers"];
// Until supabase/migrations/20261209_figma_connections.sql runs, the render
// columns don't exist (42703 / PGRST204): carry on without them.
let hasRenderColumns = true;
const missingColumn = (error) => ["42703", "PGRST204"].includes(error?.code);
const withoutRenders = (row) => Object.fromEntries(Object.entries(row).filter(([key]) => !RENDER_FIELDS.includes(key)));
async function comparisonQuery(run) {
  const result = await run(hasRenderColumns ? COMPARISON_COLUMNS : BASE_COMPARISON_COLUMNS, hasRenderColumns);
  if (!result.error || !hasRenderColumns || !missingColumn(result.error)) return result;
  hasRenderColumns = false;
  return run(BASE_COMPARISON_COLUMNS, false);
}

export async function listComparisons() {
  const { data, error } = await comparisonQuery((columns) => supabase
    .from("comparisons").select(columns).order("updated_at", { ascending: false }));
  if (error) throw error;
  return data;
}

export async function createComparison(comparison) {
  const { data, error } = await comparisonQuery((columns, renders) => supabase
    .from("comparisons").insert(renders ? comparison : withoutRenders(comparison)).select(columns).single());
  if (error) throw error;
  return data;
}

export async function updateComparison(id, patch) {
  const { data, error } = await comparisonQuery((columns, renders) => supabase
    .from("comparisons").update({ ...(renders ? patch : withoutRenders(patch)), updated_at: new Date().toISOString() })
    .eq("id", id).select(columns).single());
  if (error) throw error;
  return data;
}

// The layers of one side ("before" | "after"), for the inspector.
export async function getComparisonLayers(id, side) {
  const column = side === "after" ? "after_layers" : "before_layers";
  const { data, error } = await supabase.from("comparisons").select(column).eq("id", id).single();
  if (error) throw error;
  return data?.[column] || null;
}

export async function deleteComparison(id) {
  const { error } = await supabase.from("comparisons").delete().eq("id", id);
  if (error) throw error;
}

export function subscribeComparisons(cb) {
  const ch = supabase
    .channel("comparisons-changes")
    .on("postgres_changes", { event: "*", schema: "public", table: "comparisons" }, cb)
    .subscribe();
  return () => supabase.removeChannel(ch);
}

const COMPARISON_FOLDER = "comparisons/";

export async function uploadComparisonImage(file) {
  if (!MEDIA_IMAGE_TYPES.includes(file?.type)) throw new Error("Use an image (PNG, JPG, GIF, WebP, SVG, AVIF).");
  if (file.size > MAX_MEDIA_BYTES) throw new Error("Images need to be under 10 MB.");
  const safeName = (file.name || "screenshot.png").replace(/[^\w.-]+/g, "-");
  const path = `${COMPARISON_FOLDER}${crypto.randomUUID()}-${safeName}`;
  const { error } = await supabase.storage
    .from("media").upload(path, file, { contentType: file.type, cacheControl: "31536000" });
  if (error) throw error;
  const { data } = supabase.storage.from("media").getPublicUrl(path);
  return data.publicUrl;
}

// Remove a comparison screenshot we uploaded. Anything else is ignored.
export async function removeComparisonFile(url) {
  const base = supabase.storage.from("media").getPublicUrl("").data.publicUrl;
  if (typeof url !== "string" || !url.startsWith(base + COMPARISON_FOLDER)) return;
  const path = decodeURI(url.slice(base.length).split(/[?#]/)[0]);
  const { error } = await supabase.storage.from("media").remove([path]);
  if (error) throw error;
}

/* Figma (each person's own connection) --------------------------------------*/
// Actions: status, start (→ consent URL), complete (code + state), disconnect,
// render (a frame link → its image at real size, plus its layers).
export async function figmaRequest(action, fields = {}) {
  const { data, error } = await supabase.functions.invoke("figma", { body: { action, ...fields } });
  if (error) {
    const detail = await error.context?.json?.().catch(() => null);
    // The function isn't deployed yet.
    if (error.context?.status === 404 && !detail?.error) throw new Error("Figma isn't set up for the hub yet.");
    throw new Error(detail?.error || error.message);
  }
  return data;
}
