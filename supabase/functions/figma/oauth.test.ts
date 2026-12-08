// deno test supabase/functions/figma/oauth.test.ts
import { assertEquals } from "jsr:@std/assert@1";
import { allowedReturn, readState, signState } from "./oauth.ts";

const secret = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
const other = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
const payload = { p: "user-1", r: "https://osipapa.github.io/eon-prototype-hub/", e: Date.now() + 60_000, n: "x" };

Deno.test("a signed state reads back", async () => {
  assertEquals(await readState(secret, await signState(secret, payload)), payload);
});

Deno.test("forged, tampered, other-key, and expired states are refused", async () => {
  const state = await signState(secret, payload);
  const [body, sig] = state.split(".");
  const swapped = btoa(JSON.stringify({ ...payload, p: "attacker" })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  assertEquals(await readState(secret, `${swapped}.${sig}`), null);
  assertEquals(await readState(secret, `${body}.${sig}x`), null);
  assertEquals(await readState(secret, `${body}.${sig}.extra`), null);
  assertEquals(await readState(other, state), null);
  assertEquals(await readState(secret, "garbage"), null);
  assertEquals(await readState(secret, ""), null);
  assertEquals(await readState(secret, state, Date.now() + 120_000), null);
});

Deno.test("return addresses must be a hub origin", () => {
  const origins = ["https://osipapa.github.io", "http://localhost:5173"];
  assertEquals(allowedReturn("https://osipapa.github.io/eon-prototype-hub/?x=1#/p/a", origins), "https://osipapa.github.io/eon-prototype-hub/");
  assertEquals(allowedReturn("http://localhost:5173/eon-prototype-hub/", origins), "http://localhost:5173/eon-prototype-hub/");
  assertEquals(allowedReturn("https://evil.com/eon-prototype-hub/", origins), null);
  assertEquals(allowedReturn("https://osipapa.github.io.evil.com/", origins), null);
  assertEquals(allowedReturn("javascript:alert(1)", origins), null);
});
