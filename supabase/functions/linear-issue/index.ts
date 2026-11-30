// Reads a Linear issue server-side so the Linear API token never reaches the
// client. Callers must be signed-in team members. The key lives in Supabase
// Vault (or a LINEAR_API_KEY env secret).
//
// Looks the issue up by its key (e.g. "DES-418"). When an issue moves to
// another team its key changes (DES-418 becomes ENG-1052), but Linear keeps
// resolving the old one, so the hub keeps following the issue. Prototypes
// that still store the old key are then repointed at the new key and URL.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

type Linked = { id: string; issue_url: string | null; issue_id: string | null };

// Same rule as the hub: the issue URL wins, then the stored key.
const storedKey = (project: Linked) =>
  (project.issue_url?.match(/\/issue\/([A-Za-z][A-Za-z0-9]*-\d+)/i)?.[1] || project.issue_id || "").toUpperCase();

// Runs as the caller, so RLS keeps it to their team's prototypes. `from` is a
// validated TEAM-123 key, safe inside the filter. Best effort.
async function repoint(db: SupabaseClient, from: string, issue: { identifier: string; url: string }): Promise<number> {
  const { data } = await db.from("projects").select("id,issue_url,issue_id")
    .or(`issue_id.ilike.${from},issue_url.ilike.*/issue/${from}*`);
  const ids = ((data ?? []) as Linked[]).filter((project) => storedKey(project) === from).map((project) => project.id);
  if (!ids.length) return 0;
  const { error } = await db.from("projects").update({ issue_url: issue.url, issue_id: issue.identifier }).in("id", ids);
  return error ? 0 : ids.length;
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  try {
    const body = await req.json();
    const id = body.identifier || body.issueId;
    if (!id || typeof id !== "string") return json({ error: "identifier required" }, 400);
    const m = id.match(/^([A-Za-z][A-Za-z0-9]*)-(\d+)$/);
    if (!m) return json({ error: "identifier must look like TEAM-123" }, 400);
    const requested = id.toUpperCase();

    const caller = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } },
    );
    const { data: { user } } = await caller.auth.getUser();
    if (!user) return json({ error: "not signed in" }, 401);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const { data: profile } = await admin
      .from("profiles").select("team_id").eq("id", user.id).single();
    if (!profile?.team_id) return json({ error: "no team" }, 403);

    // Prefer an env secret; otherwise read the key from Supabase Vault.
    let token = Deno.env.get("LINEAR_API_KEY");
    if (!token) {
      const { data: vaultKey } = await admin.rpc("get_app_secret", { secret_name: "LINEAR_API_KEY" });
      token = vaultKey ?? undefined;
    }
    if (!token) return json({ error: "LINEAR_API_KEY not configured" }, 501);

    const res = await fetch("https://api.linear.app/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: token },
      body: JSON.stringify({
        // issue(id:) takes a key, including one the issue had before it moved
        // teams. A team + number filter only finds the current key.
        query: `query Issue($id: String!) {
          issue(id: $id) {
            identifier title description url updatedAt priorityLabel
            team { key name }
            state { name color type }
            assignee { name displayName avatarUrl }
            labels { nodes { name color } }
          }
        }`,
        variables: { id: requested },
      }),
    });
    const payload = await res.json();
    const issue = payload?.data?.issue;
    if (!issue) return json({ error: payload?.errors?.[0]?.message ?? "issue not found" }, 404);
    // Flatten labels for the client.
    issue.labels = (issue.labels?.nodes ?? []).map((l: { name: string; color: string }) => ({ name: l.name, color: l.color }));

    const moved = typeof issue.identifier === "string" && issue.identifier.toUpperCase() !== requested;
    if (!moved) return json({ issue });
    const repointed = await repoint(caller, requested, issue).catch(() => 0);
    return json({ issue, moved_from: requested, repointed });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
