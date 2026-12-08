// The OAuth state for Connect Figma. It carries who started the connection
// and where to send them back, signed with an HMAC key derived from
// FIGMA_TOKEN_KEY. "complete" only accepts it from that same signed-in person,
// so nobody can link their Figma account to someone else's hub profile.

const encoder = new TextEncoder();
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));

export type State = { p: string; r: string; e: number; n?: string };

async function hmacKey(secret: string) {
  const raw = Uint8Array.from(atob(secret), (char) => char.charCodeAt(0));
  const derived = await crypto.subtle.digest("SHA-256", new Uint8Array([...encoder.encode("figma-oauth-state:"), ...raw]));
  return crypto.subtle.importKey("raw", derived, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

export async function signState(secret: string, payload: State): Promise<string> {
  const body = b64url(encoder.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(body)));
  return `${body}.${b64url(sig)}`;
}

// null when it's forged, tampered with, malformed, or expired.
export async function readState(secret: string, state: string, now = Date.now()): Promise<State | null> {
  const [body, sig, extra] = String(state || "").split(".");
  if (!body || !sig || extra !== undefined) return null;
  try {
    const ok = await crypto.subtle.verify("HMAC", await hmacKey(secret), fromB64url(sig), encoder.encode(body));
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromB64url(body)));
    if (typeof payload?.p !== "string" || typeof payload?.r !== "string" || typeof payload?.e !== "number") return null;
    return payload.e > now ? payload : null;
  } catch {
    return null;
  }
}

// Where Figma may send someone back: only a hub origin, and only origin + path.
export function allowedReturn(value: string, origins: string[]): string | null {
  try {
    const url = new URL(value);
    return origins.includes(url.origin) ? `${url.origin}${url.pathname}` : null;
  } catch {
    return null;
  }
}
