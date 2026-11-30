// Checks a Supabase access token against the project's public signing keys
// (JWKS) inside the function, so a request doesn't wait on the auth server.
// Anything it can't decide is "unknown": the caller falls back to
// auth.getUser(), which is slower but always right.

export type LocalAuth =
  | { status: "ok"; claims: Record<string, unknown> }
  | { status: "expired" }
  // `reason` names the check that couldn't settle it, for the log line.
  | { status: "unknown"; reason: string };

type KeyAlg = { importParams: EcKeyImportParams | RsaHashedImportParams; verifyParams: AlgorithmIdentifier | EcdsaParams };
const ALGS: Record<string, KeyAlg> = {
  ES256: { importParams: { name: "ECDSA", namedCurve: "P-256" }, verifyParams: { name: "ECDSA", hash: "SHA-256" } },
  RS256: { importParams: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, verifyParams: { name: "RSASSA-PKCS1-v1_5" } },
};

export const JWKS_TTL_MS = 10 * 60_000;
// How soon an unknown key id may trigger another JWKS fetch.
export const JWKS_RETRY_MS = 30_000;
// A token this close to expiry would fail at the database anyway.
export const EXPIRY_LEEWAY_S = 5;

const unknown = (reason: string): LocalAuth => ({ status: "unknown", reason });

function b64url(part: string): Uint8Array<ArrayBuffer> {
  const binary = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const json = (part: string): Record<string, unknown> | null => {
  try {
    const value = JSON.parse(new TextDecoder().decode(b64url(part)));
    return value && typeof value === "object" && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
};

export type VerifierOptions = {
  jwksUrl: string;
  // The `iss` every accepted token must carry.
  issuer: string;
  fetch?: typeof fetch;
  now?: () => number;
};

export function createVerifier({ jwksUrl, issuer, fetch: fetcher = fetch, now = Date.now }: VerifierOptions) {
  let keys = new Map<string, { alg: string; key: CryptoKey }>();
  let fetchedAt = -Infinity;
  let loading: Promise<void> | null = null;

  // One fetch at a time; a failed fetch keeps the keys already held.
  const load = () => loading ??= (async () => {
    try {
      const response = await fetcher(jwksUrl, { signal: AbortSignal.timeout(3000) });
      if (!response.ok) throw new Error(`JWKS HTTP ${response.status}`);
      const body = await response.json() as { keys?: (JsonWebKey & { kid?: string })[] };
      const next = new Map<string, { alg: string; key: CryptoKey }>();
      for (const jwk of body.keys ?? []) {
        const alg = jwk.alg ? ALGS[jwk.alg] : undefined;
        if (!alg || !jwk.kid) continue;
        try {
          next.set(jwk.kid, { alg: jwk.alg!, key: await crypto.subtle.importKey("jwk", jwk, alg.importParams, false, ["verify"]) });
        } catch { /* a key this runtime can't import: its tokens fall back */ }
      }
      keys = next;
    } catch { /* keep what we have */ } finally {
      fetchedAt = now();
      loading = null;
    }
  })();

  async function verify(token: string): Promise<LocalAuth> {
    const parts = token.split(".");
    if (parts.length !== 3) return unknown("not-a-jwt");
    const [head, payload, signature] = parts;
    const header = json(head);
    const claims = json(payload);
    if (!header || !claims) return unknown("not-a-jwt");
    const alg = typeof header.alg === "string" ? ALGS[header.alg] : undefined;
    if (!alg || typeof header.kid !== "string") return unknown(`alg-${String(header.alg).slice(0, 12)}`);

    const age = now() - fetchedAt;
    if (age > JWKS_TTL_MS || (!keys.has(header.kid) && age > JWKS_RETRY_MS)) await load();
    const entry = keys.get(header.kid);
    if (!entry || entry.alg !== header.alg) return unknown(keys.size ? "unknown-key" : "no-keys");

    let valid = false;
    try {
      valid = await crypto.subtle.verify(alg.verifyParams, entry.key, b64url(signature), new TextEncoder().encode(`${head}.${payload}`));
    } catch {
      return unknown("signature");
    }
    if (!valid) return unknown("signature");
    if (claims.iss !== issuer) return unknown("issuer");
    if (claims.role !== "authenticated") return unknown("role");
    if (typeof claims.sub !== "string" || !claims.sub || typeof claims.exp !== "number") return unknown("claims");
    if (claims.exp - EXPIRY_LEEWAY_S <= now() / 1000) return { status: "expired" };
    return { status: "ok", claims };
  }

  // Starts the key fetch at boot, so the first request doesn't wait for it.
  verify.warm = () => { load(); };
  return verify;
}
