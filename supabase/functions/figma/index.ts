// Connect Figma, and render Figma frames for comparisons.
//
// Each person connects their own Figma account through the hub's private
// Figma OAuth app, so files are read with their own Figma permissions. Their
// tokens are stored sealed in figma_connections (see
// supabase/migrations/20261209_figma_connections.sql).
//
// Deploy with verify_jwt off: Figma's redirect (GET) carries no hub session.
// Every POST checks the caller's hub session itself.
//
//   GET  ?code&state          Figma's redirect. Sends the browser back to the hub
//                             with the code; the hub then calls "complete".
//   POST { action: "status" }             → { configured, connected, handle, img }
//   POST { action: "start", return_to }   → { url } to open Figma's consent screen
//   POST { action: "complete", code, state }
//   POST { action: "disconnect" }
//   POST { action: "render", url }        → { render, layers }
//
// Secrets: FIGMA_CLIENT_ID, FIGMA_CLIENT_SECRET, FIGMA_TOKEN_KEY (32 random
// bytes, base64), and optionally HUB_ORIGINS (comma-separated origins the
// hub runs on; defaults to the Pages site and local dev).
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";
import { seal, sealingKey, unseal } from "../claude-tag/task.ts";
import { extractLayers, parseFigmaUrl, renderScale } from "./layers.js";
import { allowedReturn, readState, signState } from "./oauth.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const fail = (error: string, status = 400) => json({ error }, status);

const env = (name: string) => Deno.env.get(name) ?? "";
const SUPABASE_URL = env("SUPABASE_URL");
const CALLBACK = `${SUPABASE_URL}/functions/v1/figma`;
const SCOPES = "current_user:read,file_content:read";
const ORIGINS = (env("HUB_ORIGINS") || "https://osipapa.github.io,http://localhost:5173")
  .split(",").map((item) => item.trim()).filter(Boolean);
const service = () => createClient(SUPABASE_URL, env("SUPABASE_SERVICE_ROLE_KEY"));
const configured = () => Boolean(env("FIGMA_CLIENT_ID") && env("FIGMA_CLIENT_SECRET") && env("FIGMA_TOKEN_KEY"));

// Signed OAuth state: see oauth.ts.
const stateKey = () => env("FIGMA_TOKEN_KEY");

/* Figma tokens ----------------------------------------------------------------*/
const basicAuth = () => `Basic ${btoa(`${env("FIGMA_CLIENT_ID")}:${env("FIGMA_CLIENT_SECRET")}`)}`;
async function tokenRequest(path: string, form: Record<string, string>) {
  const response = await fetch(`https://api.figma.com/v1/oauth/${path}`, {
    method: "POST",
    headers: { Authorization: basicAuth(), "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error(data.message || data.error || `Figma said ${response.status}`);
  return data as { access_token: string; refresh_token?: string; expires_in?: number; user_id_string?: string; user_id?: string };
}

async function saveConnection(profileId: string, tokens: { access: string; refresh: string; expiresIn?: number }, me?: Record<string, string>) {
  const key = await sealingKey(env("FIGMA_TOKEN_KEY"));
  if (!key) throw new Error("FIGMA_TOKEN_KEY isn't set up.");
  const row: Record<string, unknown> = {
    profile_id: profileId,
    access_sealed: await seal(key, profileId, tokens.access),
    refresh_sealed: await seal(key, profileId, tokens.refresh),
    expires_at: new Date(Date.now() + (tokens.expiresIn ?? 90 * 86400) * 1000).toISOString(),
    updated_at: new Date().toISOString(),
  };
  if (me) Object.assign(row, { figma_user_id: me.id ?? null, figma_handle: me.handle ?? null, figma_img_url: me.img_url ?? null });
  const { error } = await service().from("figma_connections").upsert(row);
  if (error) throw error;
}

// The person's Figma access token, refreshed when it's within a day of expiring.
async function accessToken(profileId: string, force = false): Promise<string | null> {
  const { data } = await service().from("figma_connections").select("*").eq("profile_id", profileId).maybeSingle();
  if (!data) return null;
  const key = await sealingKey(env("FIGMA_TOKEN_KEY"));
  if (!key) return null;
  const access = await unseal(key, profileId, data.access_sealed);
  const refresh = await unseal(key, profileId, data.refresh_sealed);
  if (!access || !refresh) return null;
  if (!force && new Date(data.expires_at).getTime() - Date.now() > 86400_000) return access;
  try {
    const fresh = await tokenRequest("refresh", { refresh_token: refresh });
    await saveConnection(profileId, { access: fresh.access_token, refresh: fresh.refresh_token || refresh, expiresIn: fresh.expires_in });
    return fresh.access_token;
  } catch {
    return null;
  }
}

class FigmaError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
async function figmaGet(profileId: string, path: string) {
  // A 401 means the token went stale early: refresh once and retry.
  for (const force of [false, true]) {
    const token = await accessToken(profileId, force);
    if (!token) throw new FigmaError("Your Figma connection expired. Connect Figma again.", 401);
    const response = await fetch(`https://api.figma.com${path}`, { headers: { Authorization: `Bearer ${token}` } });
    if (response.status === 401) continue;
    const data = await response.json().catch(() => ({}));
    if (response.ok) return data;
    if (response.status === 403) throw new FigmaError("Your Figma account can't open that file. Ask for access in Figma, then try again.", 403);
    if (response.status === 404) throw new FigmaError("Figma couldn't find that frame. Copy the link from the frame again.", 404);
    if (response.status === 429) throw new FigmaError("Figma is rate limiting requests. Try again in a minute.", 429);
    throw new FigmaError(data.err || data.message || `Figma said ${response.status}.`, 502);
  }
  throw new FigmaError("Your Figma connection expired. Connect Figma again.", 401);
}

/* Render a frame --------------------------------------------------------------*/
async function render(db: SupabaseClient, profileId: string, link: string) {
  const parsed = parseFigmaUrl(link);
  if (!parsed) throw new FigmaError("That isn't a Figma link.", 400);
  if (!parsed.nodeId) throw new FigmaError("Copy the link from a frame (right-click the frame → Copy link), so it points at that frame.", 400);
  const { fileKey, nodeId } = parsed;
  const nodes = await figmaGet(profileId, `/v1/files/${fileKey}/nodes?ids=${encodeURIComponent(nodeId)}`);
  const entry = nodes.nodes?.[nodeId];
  if (!entry?.document) throw new FigmaError("Figma couldn't find that frame. Copy the link from the frame again.", 404);
  const { width, height, layers, truncated } = extractLayers(entry.document, entry);
  if (!width || !height) throw new FigmaError("That layer has no size to render. Link a frame instead.", 400);

  const scale = renderScale(width, height);
  const images = await figmaGet(profileId, `/v1/images/${fileKey}?ids=${encodeURIComponent(nodeId)}&format=png&scale=${scale}`);
  const source = images.images?.[nodeId];
  if (!source) throw new FigmaError("Figma couldn't render that frame. Try again.", 502);
  const png = await fetch(source);
  if (!png.ok) throw new FigmaError("Figma's render didn't download. Try again.", 502);
  const bytes = new Uint8Array(await png.arrayBuffer());
  if (bytes.length > 10 * 1024 * 1024) throw new FigmaError("That frame renders larger than 10 MB. Link a smaller frame.", 400);

  // Uploaded as the person, like any other comparison screenshot.
  const path = `comparisons/${crypto.randomUUID()}-figma.png`;
  const { error } = await db.storage.from("media").upload(path, bytes, { contentType: "image/png", cacheControl: "31536000" });
  if (error) throw error;
  const image = db.storage.from("media").getPublicUrl(path).data.publicUrl;
  return {
    render: { image, width, height, scale, name: entry.document.name, file: entry.name ?? null, node_id: nodeId, file_key: fileKey, fetched_at: new Date().toISOString() },
    layers: { width, height, layers, truncated },
  };
}

/* Requests --------------------------------------------------------------------*/
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });

  // Figma sends the browser here after the consent screen.
  if (req.method === "GET") {
    const url = new URL(req.url);
    const state = await readState(stateKey(), url.searchParams.get("state") ?? "");
    if (!state) return new Response("This Figma sign-in link has expired. Go back to the hub and try Connect Figma again.", { status: 400 });
    const back = new URL(state.r);
    const code = url.searchParams.get("code");
    if (code) {
      back.searchParams.set("figma_code", code);
      back.searchParams.set("figma_state", url.searchParams.get("state")!);
    } else {
      back.searchParams.set("figma_error", url.searchParams.get("error") || "cancelled");
    }
    return new Response(null, { status: 302, headers: { Location: back.toString() } });
  }
  if (req.method !== "POST") return fail("POST only", 405);

  const db = createClient(SUPABASE_URL, env("SUPABASE_ANON_KEY"), {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await db.auth.getUser();
  if (!user) return fail("Sign in to the hub first.", 401);
  const { data: profile } = await db.from("profiles").select("id,team_id").eq("id", user.id).single();
  if (!profile?.team_id) return fail("No hub profile.", 403);

  const body = await req.json().catch(() => ({}));
  if (!configured()) {
    return body.action === "status" ? json({ configured: false, connected: false }) : fail("Figma isn't set up for the hub yet. An admin needs to add the Figma app's secrets.", 503);
  }

  try {
    if (body.action === "status") {
      const { data } = await service().from("figma_connections").select("figma_handle,figma_img_url").eq("profile_id", user.id).maybeSingle();
      return json({ configured: true, connected: Boolean(data), handle: data?.figma_handle ?? null, img: data?.figma_img_url ?? null });
    }
    if (body.action === "start") {
      const back = allowedReturn(String(body.return_to ?? ""), ORIGINS);
      if (!back) return fail("Unknown hub address.");
      const state = await signState(stateKey(), { p: user.id, r: back, e: Date.now() + 10 * 60_000, n: crypto.randomUUID() });
      const url = new URL("https://www.figma.com/oauth");
      url.search = new URLSearchParams({ client_id: env("FIGMA_CLIENT_ID"), redirect_uri: CALLBACK, scope: SCOPES, state, response_type: "code" }).toString();
      return json({ url: url.toString() });
    }
    if (body.action === "complete") {
      const state = await readState(stateKey(), String(body.state ?? ""));
      if (!state || state.p !== user.id) return fail("That Figma sign-in was started by someone else, or has expired. Try Connect Figma again.", 403);
      const tokens = await tokenRequest("token", { redirect_uri: CALLBACK, code: String(body.code ?? ""), grant_type: "authorization_code" });
      const me: Record<string, string> = await fetch("https://api.figma.com/v1/me", { headers: { Authorization: `Bearer ${tokens.access_token}` } })
        .then((response) => (response.ok ? response.json() : {})).catch(() => ({}));
      await saveConnection(user.id, { access: tokens.access_token, refresh: tokens.refresh_token ?? "", expiresIn: tokens.expires_in }, me);
      return json({ connected: true, handle: me.handle ?? null, img: me.img_url ?? null });
    }
    if (body.action === "disconnect") {
      await service().from("figma_connections").delete().eq("profile_id", user.id);
      return json({ connected: false });
    }
    if (body.action === "render") return json(await render(db, user.id, String(body.url ?? "")));
    return fail("Unknown action.");
  } catch (error) {
    const status = error instanceof FigmaError ? error.status : 500;
    return fail(error instanceof Error ? error.message : "Something went wrong.", status);
  }
});
