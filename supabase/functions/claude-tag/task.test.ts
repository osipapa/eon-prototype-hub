import { assertEquals, assertNotEquals } from "jsr:@std/assert@1";
import { pickTask, routineId, seal, sealingKey, unseal, validToken } from "./task.ts";

const ID = "trig_01AbCdEfGhIjKlMnOp";

Deno.test("the task id comes from its fire URL or the bare id", () => {
  for (const text of [ID, ` ${ID} `, `https://api.anthropic.com/v1/claude_code/routines/${ID}/fire`, `https://claude.ai/scheduled-task/${ID}`]) assertEquals(routineId(text), ID, text);
  for (const text of ["", "trig_", "trig_short", `${ID}x!`, "https://example.com/fire", null]) assertEquals(routineId(text), null, String(text));
});

Deno.test("only an API trigger token is taken", () => {
  assertEquals(validToken("sk-ant-oat01-AbCdEfGhIjKlMnOpQrStUv_wx-yz"), true);
  for (const text of ["", "sk-ant-short", "Bearer sk-ant-oat01-AbCdEfGhIjKlMnOpQrStUv", "sk-ant-oat01-AbCdEfGhIjKlMnOpQrStUv\nx"]) assertEquals(validToken(text), false, text);
});

Deno.test("someone's own task wins, and the hub's original one only runs for its owner", () => {
  const shared = { id: "trig_shared000", token: "t-shared", owner: "mate" };
  const own = { id: ID, token: "t-own" };
  assertEquals(pickTask(own, shared, "mate"), { ...own, source: "own" });
  assertEquals(pickTask(null, shared, "mate"), { id: "trig_shared000", token: "t-shared", source: "shared" });
  assertEquals(pickTask(null, shared, "priya"), null);
  assertEquals(pickTask(null, { id: "trig_shared000", token: "t-shared" }, "priya")?.source, "shared", "no owner set yet: as before");
  assertEquals(pickTask(null, { id: "trig_shared000" }, "mate"), null);
  assertEquals(pickTask(own, {}, "priya"), { ...own, source: "own" });
});

Deno.test("a sealed token opens only with its key and for its person", async () => {
  const key = (await sealingKey(btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))))!;
  const other = (await sealingKey(btoa(String.fromCharCode(...new Uint8Array(32).fill(8)))))!;
  const sealed = await seal(key, "priya", "sk-ant-oat01-secret");
  assertNotEquals(sealed.includes("secret"), true);
  assertEquals(await unseal(key, "priya", sealed), "sk-ant-oat01-secret");
  assertEquals(await unseal(key, "mate", sealed), null);
  assertEquals(await unseal(other, "priya", sealed), null);
  assertEquals(await unseal(key, "priya", "not base64!"), null);
  assertEquals(await sealingKey(undefined), null);
  assertEquals(await sealingKey(btoa("too short")), null);
});
