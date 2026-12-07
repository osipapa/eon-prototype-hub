// Someone tagged @claude in a comment. Starts that person's own Claude cloud
// task, which works through their tagged comments on that prototype with the
// hub connector, or lets the session already there pick this one up. The hub
// calls it after a tagged comment is saved.
//
// Anyone on the team sets up their own task (Connect Claude → @claude). The
// session runs on their Claude plan and acts as them. Actions: "status", "save" and "remove"
// for that setup; a comment_id alone is a tag. Queries about comments run as the
// caller; only the claude_tasks table is read with the service role.
import { createClient } from "npm:@supabase/supabase-js@2";
import { tagsClaude } from "../_shared/mention.js";
import { DONE, sessionRunning, type TaggedComment, threads, WORKING } from "./queue.ts";
import { pickTask, routineId, seal, sealingKey, type Task, unseal, validToken } from "./task.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const off = (message: string, retry = false) => json({ state: "off", message, retry });

const service = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const shared = () => ({
  id: Deno.env.get("CLAUDE_ROUTINE_ID"),
  token: Deno.env.get("CLAUDE_ROUTINE_TOKEN"),
  owner: Deno.env.get("CLAUDE_ROUTINE_OWNER"),
});

type Saved = { routine_id: string; token_sealed: string; token_hint: string; updated_at: string };
async function saved(userId: string): Promise<Saved | null> {
  const { data, error } = await service().from("claude_tasks")
    .select("routine_id,token_sealed,token_hint,updated_at").eq("profile_id", userId).maybeSingle();
  if (error) throw error;
  return data;
}

// The task a tag from this person starts, and what the setup screen shows.
async function lookup(userId: string, isAdmin: boolean) {
  const row = await saved(userId);
  const key = await sealingKey(Deno.env.get("CLAUDE_TASK_KEY"));
  const token = row && key ? await unseal(key, userId, row.token_sealed) : null;
  const task = pickTask(row && token ? { id: row.routine_id, token } : null, shared(), userId, isAdmin);
  const status = {
    ready: Boolean(task),
    source: task?.source ?? null,
    hint: task?.source === "own" ? row!.token_hint : null,
    saved_at: task?.source === "own" ? row!.updated_at : null,
    // Saved, but this key can't open it (the key changed): paste it again.
    unreadable: Boolean(row && !token),
    // No CLAUDE_TASK_KEY yet: nothing can be saved, so don't make a token.
    can_save: Boolean(key),
  };
  return { task, status };
}

// The person's cloud task, given the prototype. The session link, or the
// HTTP status when it didn't start.
async function startSession(task: Task, slug: string): Promise<{ url?: string; status: number }> {
  const response = await fetch(`https://api.anthropic.com/v1/claude_code/routines/${task.id}/fire`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${task.token}`,
      "anthropic-beta": "experimental-cc-routine-2026-04-01",
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text: slug }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    console.error("claude-tag", task.source, response.status, (await response.text()).slice(0, 300));
    return { status: response.status };
  }
  return { status: response.status, url: (await response.json()).claude_code_session_url ?? "" };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await db.auth.getUser();
  if (!user) return json({ error: "not signed in" }, 401);

  const body = await req.json().catch(() => ({}));
  const { data: profile } = await db.from("profiles").select("role,team_id").eq("id", user.id).single();
  if (!profile) return json({ error: "no hub profile" }, 403);
  const isAdmin = profile.role === "admin";

  if (body.action === "status") return json((await lookup(user.id, isAdmin)).status);
  if (body.action === "save") {
    const id = routineId(body.fire_url);
    if (!id) return json({ error: "That isn't a fire URL. Copy it from the task's API trigger." }, 400);
    const token = String(body.token ?? "").trim();
    if (!validToken(token)) return json({ error: "That isn't an API trigger token. It starts with sk-ant-." }, 400);
    const key = await sealingKey(Deno.env.get("CLAUDE_TASK_KEY"));
    if (!key) return json({ error: "The hub can't store tokens yet. A hub admin needs to set CLAUDE_TASK_KEY." }, 503);
    const { error } = await service().from("claude_tasks").upsert({
      profile_id: user.id,
      routine_id: id,
      token_sealed: await seal(key, user.id, token),
      token_hint: token.slice(-4),
      updated_at: new Date().toISOString(),
    });
    if (error) {
      console.error("claude-tag save", error.message);
      return json({ error: "Couldn't save it. Try again." }, 500);
    }
    return json((await lookup(user.id, isAdmin)).status);
  }
  if (body.action === "remove") {
    const { error } = await service().from("claude_tasks").delete().eq("profile_id", user.id);
    if (error) return json({ error: "Couldn't remove it. Try again." }, 500);
    return json((await lookup(user.id, isAdmin)).status);
  }

  const { data: comment } = await db.from("comments").select("id,body,anchor,author_id,project_id,project:projects(slug)")
    .eq("id", body.comment_id ?? "").maybeSingle();
  if (!comment || comment.author_id !== user.id || !tagsClaude(comment.body)) return json({ error: "no such tag" }, 404);
  const { task } = await lookup(user.id, isAdmin);
  if (!task) return off("Set up @claude first. Open Connect Claude (the plug in the sidebar), then @claude.");
  // The hourglass goes on first: it is also this comment's place in the queue. A
  // reply to something already done opens it again.
  const thread: string = comment.anchor?.reply_to ?? comment.id;
  const mine = { comment_id: thread, profile_id: user.id };
  const unmark = (emoji: string) => db.from("comment_reactions").delete().match({ ...mine, emoji });
  const mark = () =>
    db.from("comment_reactions").upsert({ ...mine, team_id: profile.team_id, emoji: WORKING }, { onConflict: "comment_id,profile_id,emoji", ignoreDuplicates: true })
      .select("id");
  await unmark(DONE);
  const again = !(await mark()).data?.length;
  const { data: open } = await db.from("comments").select("id,body,anchor,reactions:comment_reactions(emoji,profile_id,created_at)")
    .eq("project_id", comment.project_id).is("resolved_at", null);
  if (sessionRunning(threads((open ?? []) as TaggedComment[]), thread, user.id, again)) return json({ state: "queued" });
  // An hourglass left by a session that stopped: this one starts its own clock.
  if (again) {
    await unmark(WORKING);
    await mark();
  }

  const started = await startSession(task, (comment.project as unknown as { slug: string }).slug).catch((error) => {
    console.error("claude-tag", String(error));
    return { status: 0, url: undefined };
  });
  if (started.url !== undefined) return json({ state: "started", url: started.url });
  await unmark(WORKING);
  // The task or its token is gone (deleted, regenerated): only a new one helps.
  if ([401, 403, 404].includes(started.status)) return off("Your @claude task didn't accept its token. Paste a new one in Connect Claude, then @claude.");
  return off("Claude couldn't start.", true);
});
