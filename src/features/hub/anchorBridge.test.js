import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { injectAnchorBridge, threadComments, trailOf } from "./anchorBridge.js";

Deno.test("the injected bridge is valid script, whatever it contains", () => {
  const html = injectAnchorBridge("<html><body><p>Hi</p></body></html>");
  const script = /<script>([\s\S]*)<\/script><\/body>/.exec(html)[1];
  new Function(script); // throws on a syntax error
  assertStringIncludes(script, '"$1 "'); // not swallowed as a replacement pattern
});

Deno.test("a pin's trail keeps the known fields only, and an empty one means no taps needed", () => {
  const long = "x".repeat(900);
  assertEquals(trailOf({ trail: [
    { kind: "click", selector: "button", name: "Buy credits", extra: 1 },
    { kind: "value", selector: "input", value: long },
    { kind: "key", selector: "body", key: "Tab" },
    { kind: "run", selector: "a" },
    null,
  ] }), { trail: [
    { kind: "click", selector: "button", name: "Buy credits" },
    { kind: "value", selector: "input", value: "x".repeat(200) },
    { kind: "key", selector: "body", key: "Enter" },
  ] });
  assertEquals(trailOf({ trail: [] }), { trail: [] });
  assertEquals(trailOf({}), {}); // saved before taps were recorded
});

Deno.test("replies group under their comment; one left without it stands alone", () => {
  const pin = { selector: "main" };
  assertEquals(threadComments([
    { id: "a", anchor: pin },
    { id: "r1", anchor: { reply_to: "a", via: "claude" } },
    { id: "b", anchor: null },
    { id: "r2", anchor: { reply_to: "deleted" } },
  ]), [
    { id: "a", anchor: pin, replies: [{ id: "r1", anchor: null, via: "claude" }] },
    { id: "b", anchor: null },
    { id: "r2", anchor: null, via: undefined },
  ]);
});
