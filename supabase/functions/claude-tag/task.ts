// Which cloud task a tag starts, and how its token is kept. Each person who
// tags @claude has their own scheduled task, on their own Claude plan. Its API
// trigger token is a credential, so it is stored sealed with AES-GCM: the key
// lives only in this function's secrets, and the person's id is bound in, so a
// sealed token can't be read from the database or moved to someone else's row.

export type Task = { id: string; token: string; source: "own" | "shared" };
type SharedTask = { id?: string; token?: string; owner?: string };

// The task's id, from its fire URL (…/routines/trig_…/fire) or the bare id.
export function routineId(input: unknown): string | null {
  return /(?:^|\/)(trig_[A-Za-z0-9]{8,64})(?=$|[/?#])/.exec(String(input ?? "").trim())?.[1] ?? null;
}

export const validToken = (token: string) => /^sk-ant-[A-Za-z0-9_-]{20,400}$/.test(token);

// Someone's own task first. The original task (function secrets) is signed in
// as its owner, so it runs only for CLAUDE_ROUTINE_OWNER. Until that secret is
// set it runs for admins, as it always did. It never runs for a member.
export function pickTask(own: { id: string; token: string } | null, shared: SharedTask, userId: string, isAdmin = false): Task | null {
  if (own) return { ...own, source: "own" };
  const allowed = shared.owner ? shared.owner === userId : isAdmin;
  if (shared.id && shared.token && allowed) return { id: shared.id, token: shared.token, source: "shared" };
  return null;
}

const utf8 = (text: string) => new TextEncoder().encode(text);
const toBase64 = (data: Uint8Array) => btoa(String.fromCharCode(...data));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

// CLAUDE_TASK_KEY: 32 random bytes, base64.
export async function sealingKey(secret: string | undefined): Promise<CryptoKey | null> {
  const raw = secret ? fromBase64(secret) : null;
  if (raw?.length !== 32) return null;
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function seal(key: CryptoKey, profileId: string, token: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: utf8(profileId) }, key, utf8(token)));
  const out = new Uint8Array(iv.length + sealed.length);
  out.set(iv);
  out.set(sealed, iv.length);
  return toBase64(out);
}

// null when it can't be opened: another key, another person, or tampered with.
export async function unseal(key: CryptoKey, profileId: string, sealed: string): Promise<string | null> {
  try {
    const data = fromBase64(sealed);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(0, 12), additionalData: utf8(profileId) }, key, data.slice(12));
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}
