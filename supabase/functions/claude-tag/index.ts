// Someone tagged @claude in a comment. Starts a Claude cloud session that works
// through that prototype's tagged comments with the hub connector, or lets the
// session already there pick this one up. The hub calls it after a tagged
// comment is saved.
//
// The session runs on one person's Claude plan and acts as them, so only admins
// can start one, and only from their own comments. Queries run as the caller.
import { createClient } from "npm:@supabase/supabase-js@2";
import { tagsClaude } from "../_shared/mention.js";
import { DONE, sessionRunning, type TaggedComment, threads, WORKING } from "./queue.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const off = (message: string, retry = false) => json({ state: "off", message, retry });

// The cloud task Claude runs, and the token that may start it (claude.ai/code/routines).
async function startSession(slug: string): Promise<string | null> {
  const response = await fetch(`https://api.anthropic.com/v1/claude_code/routines/${Deno.env.get("CLAUDE_ROUTINE_ID")}/fire`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${Deno.env.get("CLAUDE_ROUTINE_TOKEN")}`,
      "anthropic-beta": "experimental-cc-routine-2026-04-01",
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text: slug }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    console.error("claude-tag", response.status, (await response.text()).slice(0, 300));
    return null;
  }
  return (await response.json()).claude_code_session_url ?? "";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: { user } } = await db.auth.getUser();
  if (!user) return json({ error: "not signed in" }, 401);

  const { comment_id } = await req.json().catch(() => ({}));
  const [{ data: profile }, { data: comment }] = await Promise.all([
    db.from("profiles").select("role,team_id").eq("id", user.id).single(),
    db.from("comments").select("id,body,anchor,author_id,project_id,project:projects(slug)").eq("id", comment_id ?? "").maybeSingle(),
  ]);
  if (!comment || comment.author_id !== user.id || !tagsClaude(comment.body)) return json({ error: "no such tag" }, 404);
  if (profile?.role !== "admin") return off("Only admins can tag Claude for now.");
  if (!Deno.env.get("CLAUDE_ROUTINE_ID") || !Deno.env.get("CLAUDE_ROUTINE_TOKEN")) return off("@claude isn't connected yet.");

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

  const url = await startSession((comment.project as unknown as { slug: string }).slug).catch((error) => {
    console.error("claude-tag", String(error));
    return null;
  });
  if (url !== null) return json({ state: "started", url });
  await unmark(WORKING);
  return off("Claude couldn't start.", true);
});
