import { assertEquals } from "jsr:@std/assert@1";
import { createHtmlCache } from "./cache.ts";

Deno.test("keeps HTML by checksum and remembers which slugs it has seen", () => {
  const cache = createHtmlCache();
  assertEquals(cache.seen("home"), false);
  cache.set("home", "sha-a", "<p>a</p>");
  assertEquals(cache.seen("home"), true);
  assertEquals(cache.get("sha-a"), "<p>a</p>");
  assertEquals(cache.get("sha-b"), undefined);
});

Deno.test("drops the least recently used HTML when over budget", () => {
  const cache = createHtmlCache(10);
  cache.set("a", "sha-a", "aaaa");
  cache.set("b", "sha-b", "bbbb");
  cache.get("sha-a"); // a is now the most recently used
  cache.set("c", "sha-c", "cccc");
  assertEquals(cache.get("sha-b"), undefined);
  assertEquals(cache.get("sha-a"), "aaaa");
  assertEquals(cache.get("sha-c"), "cccc");
});

Deno.test("skips HTML larger than the whole budget, and re-setting a checksum doesn't double count", () => {
  const cache = createHtmlCache(10);
  cache.set("big", "sha-big", "x".repeat(11));
  assertEquals(cache.get("sha-big"), undefined);
  cache.set("a", "sha-a", "aaaa");
  cache.set("a", "sha-a", "aaaa");
  cache.set("b", "sha-b", "bbbb");
  assertEquals(cache.get("sha-a"), "aaaa");
  assertEquals(cache.get("sha-b"), "bbbb");
});
