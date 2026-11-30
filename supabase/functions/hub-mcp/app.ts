// HTTP layer for the hub MCP: protected-resource metadata, the bearer check
// that sends Claude to sign in, and a stateless MCP transport per request.
// Auth and the MCP server are injected, so tests run without Supabase.
import type { McpServer } from "npm:@modelcontextprotocol/sdk@1.25.3/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "npm:@modelcontextprotocol/sdk@1.25.3/server/webStandardStreamableHttp.js";
import { Hono } from "npm:hono@^4.9.7";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, mcp-protocol-version, mcp-session-id",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
};

const withCors = (response: Response) => {
  for (const [key, value] of Object.entries(cors)) response.headers.set(key, value);
  return response;
};

export type AppOptions<Ctx> = {
  functionUrl: string;
  authServerUrl: string;
  // Resolves a bearer token to the caller's context, or null when invalid.
  authenticate: (token: string) => Promise<Ctx | null>;
  buildServer: (ctx: Ctx) => McpServer;
  // One line per MCP request: what was asked and how long each part took.
  log?: (entry: Record<string, unknown>) => void;
};

const keysOf = (value: unknown) => value && typeof value === "object" && !Array.isArray(value) ? Object.keys(value) : [];

// What a rejected request looked like: names only, never values.
function shape(request: Request, body: unknown) {
  const first = Array.isArray(body) ? body[0] : body;
  return {
    headers: [...request.headers.keys()].filter((name) => name !== "authorization" && !name.startsWith("cf-") && !name.startsWith("x-")),
    session: request.headers.has("mcp-session-id"),
    batch: Array.isArray(body) ? body.length : undefined,
    keys: keysOf(first),
    params: keysOf((first as { params?: unknown } | null)?.params),
  };
}

// The JSON-RPC method (and tool name) of a request body, for the log line.
function describe(body: unknown): { rpc: string; tool?: string } {
  const one = (message: unknown) => {
    const m = message as { method?: unknown; params?: { name?: unknown } } | null;
    return { rpc: typeof m?.method === "string" ? m.method : "response", tool: typeof m?.params?.name === "string" ? m.params.name : undefined };
  };
  if (!Array.isArray(body)) return one(body);
  return { rpc: body.map((message) => one(message).rpc).join(",") };
}

export function createApp<Ctx>({ functionUrl, authServerUrl, authenticate, buildServer, log }: AppOptions<Ctx>) {
  const metadataUrl = `${functionUrl}/.well-known/oauth-protected-resource`;

  // Tells Claude where to sign in (RFC 9728 + MCP authorization spec).
  const unauthorized = () =>
    new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401,
      headers: {
        ...cors,
        "Content-Type": "application/json",
        "WWW-Authenticate": `Bearer resource_metadata="${metadataUrl}"`,
      },
    });

  const app = new Hono().basePath("/hub-mcp");

  app.options("*", () => new Response(null, { status: 204, headers: cors }));

  app.get("/.well-known/oauth-protected-resource", (c) =>
    withCors(c.json({
      resource: functionUrl,
      authorization_servers: [authServerUrl],
      bearer_methods_supported: ["header"],
      resource_name: "Eon Prototype Hub",
    })));

  app.all("*", async (c) => {
    const started = performance.now();
    const token = c.req.header("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return unauthorized();
    const ctx = await authenticate(token);
    const authMs = Math.round(performance.now() - started);
    if (!ctx) {
      log?.({ rpc: "unauthorized", status: 401, auth_ms: authMs });
      return unauthorized();
    }

    // Stateless: there is no session to stream to (GET) or end (DELETE). The
    // SDK would hold a GET stream open until the platform kills the worker.
    if (c.req.method !== "POST") {
      return withCors(new Response(
        JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null }),
        { status: 405, headers: { "Content-Type": "application/json", Allow: "POST" } },
      ));
    }

    const server = buildServer(ctx);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // stateless: a fresh server per request
      enableJsonResponse: true,
    });
    await server.connect(transport);

    // Parse the body once: the transport takes it parsed, and the log line
    // needs the method. Invalid JSON goes through as text for the SDK's error.
    const text = await c.req.raw.text();
    let parsedBody: unknown;
    let valid = true;
    try { parsedBody = JSON.parse(text); } catch { valid = false; }
    const response = valid
      ? await transport.handleRequest(c.req.raw, { parsedBody })
      : await transport.handleRequest(new Request(c.req.raw.url, { method: "POST", headers: c.req.raw.headers, body: text }));
    if (log) {
      const entry: Record<string, unknown> = {
        ...(valid ? describe(parsedBody) : { rpc: "invalid-json" }),
        status: response.status,
        protocol: c.req.header("mcp-protocol-version") ?? null,
        // How the token was checked, when the context says ("keys" or "server:<why>").
        auth: (ctx as { auth?: unknown }).auth ?? null,
        auth_ms: authMs,
        ms: Math.round(performance.now() - started),
      };
      if (response.status >= 400) {
        entry.error = (await response.clone().text()).slice(0, 300);
        entry.request = shape(c.req.raw, parsedBody);
      }
      log(entry);
    }
    return withCors(response);
  });

  return app;
}
