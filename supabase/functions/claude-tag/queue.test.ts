import { assertEquals } from "jsr:@std/assert@1";
import { splitTags, tagBeingTyped, tagsClaude } from "../_shared/mention.js";
import { DONE, QUIET_MS, sessionRunning, type TaggedComment, threads, WORKING } from "./queue.ts";

const NOW = Date.parse("2026-12-03T12:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const tagged = (id: string, marks: Record<string, number>, body = "@claude fix this", by = "me"): TaggedComment => ({
  id, body, reactions: Object.entries(marks).map(([emoji, minutes]) => ({ emoji, profile_id: by, created_at: ago(minutes) })),
});

Deno.test("only a real tag counts, wherever it sits", () => {
  for (const text of ["@claude fix this", "can you, @Claude?", "(@claude)", "thanks\n@claude."]) assertEquals(tagsClaude(text), true, text);
  for (const text of ["claude", "me@claude.ai", "ask @claude.ai", "@claudette", "", null]) assertEquals(tagsClaude(text), false, String(text));
  assertEquals(splitTags("Hey @claude go").filter((_: string, index: number) => index % 3 === 2), ["@claude"]);
});

Deno.test("a tag is offered while it's being typed, and only then", () => {
  // "|" is the caret.
  const typed = (text: string) => tagBeingTyped(text.replace("|", ""), text.indexOf("|"));
  for (const [text, length] of [["@|", 1], ["@cl|", 3], ["make it blue @Cl|", 3], ["@cl| make it blue", 3], ["first line\n(@claud|)", 6]] as const) assertEquals(typed(text), length, text);
  for (const text of ["|", "cl|", "@claude|", "@clau|de", "@clara|", "me@cl|", "@cl |", "@@|", "@cl ok|"]) assertEquals(typed(text), 0, text);
});

Deno.test("the first tag on a prototype starts a session", () => {
  assertEquals(sessionRunning([tagged("a", { [WORKING]: 0 })], "a", "me", false, NOW), false);
});

Deno.test("a tag sent while another one is waiting joins that session", () => {
  assertEquals(sessionRunning([tagged("a", { [WORKING]: 5 }), tagged("b", { [WORKING]: 0 })], "b", "me", false, NOW), true);
});

Deno.test("two tags at the same moment start one session, not two or none", () => {
  const both = [tagged("a", { [WORKING]: 0 }), tagged("b", { [WORKING]: 0 })];
  assertEquals([sessionRunning(both, "a", "me", false, NOW), sessionRunning(both, "b", "me", false, NOW)], [false, true]);
});

Deno.test("a finished comment isn't a running session", () => {
  assertEquals(sessionRunning([tagged("a", { [DONE]: 1 }), tagged("b", { [WORKING]: 0 })], "b", "me", false, NOW), false);
});

Deno.test("a session that went quiet doesn't block the next tag, one still finishing comments does", () => {
  const stuck = tagged("a", { [WORKING]: QUIET_MS / 60_000 + 1 });
  const next = tagged("c", { [WORKING]: 0 });
  assertEquals(sessionRunning([stuck, next], "c", "me", false, NOW), false);
  assertEquals(sessionRunning([stuck, tagged("b", { [DONE]: 2 }), next], "c", "me", false, NOW), true);
});

Deno.test("someone else's hourglass, or a comment without a tag, doesn't count", () => {
  const next = tagged("c", { [WORKING]: 0 });
  assertEquals(sessionRunning([tagged("a", { [WORKING]: 5 }, "@claude hi", "ana"), next], "c", "me", false, NOW), false);
  assertEquals(sessionRunning([tagged("a", { [WORKING]: 5 }, "no tag here"), next], "c", "me", false, NOW), false);
});

Deno.test("a tag in a reply counts for the comment above it", () => {
  const rows = [
    { ...tagged("a", { [WORKING]: 5 }, "Make it shorter") },
    { ...tagged("r", {}, "@claude too short"), anchor: { reply_to: "a" } },
    tagged("b", { [WORKING]: 0 }),
  ];
  assertEquals(threads(rows).map(({ id }) => id), ["a", "b"]);
  assertEquals(sessionRunning(threads(rows), "b", "me", false, NOW), true);
});

Deno.test("tagging again in a comment Claude is on joins that session, unless it went quiet", () => {
  assertEquals(sessionRunning([tagged("a", { [WORKING]: 5 })], "a", "me", true, NOW), true);
  assertEquals(sessionRunning([tagged("a", { [WORKING]: QUIET_MS / 60_000 + 1 })], "a", "me", true, NOW), false);
});
