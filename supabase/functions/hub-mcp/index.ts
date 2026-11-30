// Hub MCP: lets each teammate's Claude (claude.ai, desktop, Claude Code) work
// on prototype HTML as that teammate. Sign-in is Supabase Auth's OAuth 2.1
// server; every query runs under RLS with the caller's own token.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { createApp } from "./app.ts";
import { createVerifier } from "./auth.ts";
import { decodeJwtPayload } from "./lib.ts";
import { buildServer } from "./server.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const AUTH_URL = `${SUPABASE_URL}/auth/v1`;

// The function usually runs far from the auth server and database, so a
// token is checked here against the project's public keys. The database
// still checks it on every query (RLS); a token the keys can't settle goes
// to the auth server as before.
const verifyToken = createVerifier({ jwksUrl: `${AUTH_URL}/.well-known/jwks.json`, issuer: AUTH_URL });
verifyToken.warm();

const app = createApp({
  functionUrl: `${SUPABASE_URL}/functions/v1/hub-mcp`,
  authServerUrl: AUTH_URL,
  authenticate: async (token) => {
    const db = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const local = await verifyToken(token);
    if (local.status === "expired") return null;
    if (local.status === "ok" && typeof local.claims.email === "string") {
      return { db, user: { id: local.claims.sub as string, email: local.claims.email }, claims: local.claims, auth: "keys" };
    }
    // "server:<why>" in the log shows when, and why, the slow path ran.
    const why = local.status === "ok" ? "no-email" : local.reason;
    const { data, error } = await db.auth.getUser(token);
    if (error || !data?.user) return null;
    return { db, user: { id: data.user.id, email: data.user.email ?? null }, claims: decodeJwtPayload(token), auth: `server:${why}` };
  },
  buildServer: ({ db, user, claims }) => buildServer(db, user, claims),
  log: (entry) => console.log(JSON.stringify(entry)),
});

Deno.serve(app.fetch);
