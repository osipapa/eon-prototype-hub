import { assertEquals } from "jsr:@std/assert@1";
import { createVerifier, JWKS_RETRY_MS, JWKS_TTL_MS } from "./auth.ts";

const ISSUER = "https://example.supabase.co/auth/v1";
const JWKS_URL = `${ISSUER}/.well-known/jwks.json`;
const NOW = 1_800_000_000_000;

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const part = (value: unknown) => b64url(new TextEncoder().encode(JSON.stringify(value)));

async function keyPair(kid: string) {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid, alg: "ES256", use: "sig", key_ops: ["verify"] };
  const sign = async (claims: Record<string, unknown>, header: Record<string, unknown> = {}) => {
    const input = `${part({ alg: "ES256", kid, typ: "JWT", ...header })}.${part(claims)}`;
    const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(input));
    return `${input}.${b64url(new Uint8Array(signature))}`;
  };
  return { jwk, sign };
}

const claims = (extra: Record<string, unknown> = {}) => ({
  iss: ISSUER, sub: "user-1", role: "authenticated", email: "a@example.com", exp: NOW / 1000 + 3600, ...extra,
});

function setup(jwks: unknown[], { fail = false } = {}) {
  const state = { fetches: 0, now: NOW, jwks, fail };
  const verify = createVerifier({
    jwksUrl: JWKS_URL,
    issuer: ISSUER,
    now: () => state.now,
    fetch: ((url: string) => {
      state.fetches += 1;
      assertEquals(url, JWKS_URL);
      return Promise.resolve(state.fail ? new Response("down", { status: 503 }) : Response.json({ keys: state.jwks }));
    }) as typeof fetch,
  });
  return { verify, state };
}

Deno.test("a token signed by a JWKS key is accepted, and the keys are fetched once", async () => {
  const key = await keyPair("k1");
  const { verify, state } = setup([key.jwk]);
  const first = await verify(await key.sign(claims()));
  assertEquals(first.status, "ok");
  assertEquals(first.status === "ok" && first.claims.sub, "user-1");
  assertEquals((await verify(await key.sign(claims({ sub: "user-2" })))).status, "ok");
  assertEquals(state.fetches, 1);
});

Deno.test("an expired token is reported as expired, with a few seconds of leeway", async () => {
  const key = await keyPair("k1");
  const { verify } = setup([key.jwk]);
  assertEquals((await verify(await key.sign(claims({ exp: NOW / 1000 - 1 })))).status, "expired");
  assertEquals((await verify(await key.sign(claims({ exp: NOW / 1000 + 2 })))).status, "expired");
  assertEquals((await verify(await key.sign(claims({ exp: NOW / 1000 + 60 })))).status, "ok");
});

Deno.test("a tampered payload, another issuer, or a non-user role is left to the fallback", async () => {
  const key = await keyPair("k1");
  const { verify } = setup([key.jwk]);
  const token = await key.sign(claims());
  const [head, , signature] = token.split(".");
  assertEquals((await verify(`${head}.${part(claims({ sub: "admin" }))}.${signature}`)).status, "unknown");
  assertEquals(await verify(await key.sign(claims({ iss: "https://evil.example/auth/v1" }))), { status: "unknown", reason: "issuer" });
  assertEquals(await verify(await key.sign(claims({ role: "anon" }))), { status: "unknown", reason: "role" });
  assertEquals((await verify(await key.sign(claims({ sub: undefined })))).status, "unknown");
  assertEquals((await verify("not-a-jwt")).status, "unknown");
});

Deno.test("a key from another project is rejected even with the same key id", async () => {
  const ours = await keyPair("k1");
  const theirs = await keyPair("k1");
  const { verify } = setup([ours.jwk]);
  assertEquals(await verify(await theirs.sign(claims())), { status: "unknown", reason: "signature" });
});

Deno.test("HS256 tokens skip the keys entirely", async () => {
  const key = await keyPair("k1");
  const { verify, state } = setup([key.jwk]);
  assertEquals(await verify(await key.sign(claims(), { alg: "HS256" })), { status: "unknown", reason: "alg-HS256" });
  assertEquals(state.fetches, 0);
});

Deno.test("an unknown key id refetches the keys, but not on every request", async () => {
  const old = await keyPair("k1");
  const rotated = await keyPair("k2");
  const { verify, state } = setup([old.jwk]);
  assertEquals((await verify(await old.sign(claims()))).status, "ok");
  assertEquals((await verify(await rotated.sign(claims()))).status, "unknown");
  assertEquals(state.fetches, 1);

  state.jwks = [old.jwk, rotated.jwk];
  state.now += JWKS_RETRY_MS + 1;
  assertEquals((await verify(await rotated.sign(claims()))).status, "ok");
  assertEquals(state.fetches, 2);
});

Deno.test("keys are refreshed after the TTL, so a revoked key stops working", async () => {
  const key = await keyPair("k1");
  const { verify, state } = setup([key.jwk]);
  assertEquals((await verify(await key.sign(claims()))).status, "ok");
  state.jwks = [];
  state.now += JWKS_TTL_MS + 1;
  assertEquals((await verify(await key.sign(claims({ exp: state.now / 1000 + 3600 })))).status, "unknown");
});

Deno.test("when the keys can't be fetched, tokens fall back instead of failing", async () => {
  const key = await keyPair("k1");
  const { verify } = setup([key.jwk], { fail: true });
  assertEquals(await verify(await key.sign(claims())), { status: "unknown", reason: "no-keys" });
});

Deno.test("concurrent first requests share one key fetch", async () => {
  const key = await keyPair("k1");
  const { verify, state } = setup([key.jwk]);
  const token = await key.sign(claims());
  const results = await Promise.all([verify(token), verify(token), verify(token)]);
  assertEquals(results.map((result) => result.status), ["ok", "ok", "ok"]);
  assertEquals(state.fetches, 1);
});
