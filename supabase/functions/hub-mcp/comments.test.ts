import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { type CommentRow, type CommentStore, createCommentTools, DONE, sourceLines, WORKING } from "./comments.ts";
import type { ProtoRow, ProtoSummary } from "./tools.ts";

const HTML = [
  "<h2>Credits</h2>",
  '<span class="k">Unassigned credits</span><span class="s">Ready to assign</span>',
  `body: '<b>All accepted employees</b><small>Split evenly across ' + n + ' people</small>',`,
  "<button>Remove</button>",
].join("\n");

const row = (id: string, patch: Partial<CommentRow> = {}): CommentRow => ({
  id, body: `Body of ${id}`, image_url: null, anchor: null, author: "Ana", created_at: "2026-12-02T21:46:00+00:00",
  resolved_at: null, reactions: [], project: { slug: "teams", title: "Teams" }, ...patch,
});

function fake(rows: CommentRow[]) {
  const calls: { react: unknown[]; reply: unknown[] } = { react: [], reply: [] };
  const store: CommentStore = {
    list: () => Promise.resolve(rows),
    known: (ids) => Promise.resolve(ids.filter((id) => rows.some((item) => item.id === id))),
    react: (change) => { calls.react.push(change); return Promise.resolve(); },
    reply: (replies) => { calls.reply.push(replies); return Promise.resolve(); },
  };
  const proto = { id: "p1", slug: "teams", title: "Teams", prototype_html: HTML, html_version: 7 } as ProtoRow;
  const prototypes = {
    get: (slug: string) => Promise.resolve(slug === "teams" ? proto : null),
    list: () => Promise.resolve([{ slug: "teams" }] as ProtoSummary[]),
  };
  return { tools: createCommentTools(prototypes, store, { hubUrl: "https://hub.test/" }), calls };
}

Deno.test("sourceLines finds run-together text, quotes, and text with a number from a script", () => {
  assertEquals(sourceLines(HTML, { quote: "Ready to assign", text: "whatever" }).map((line) => line.split("\t")[0]), ["2"]);
  assertEquals(sourceLines(HTML, { text: "All accepted employeesSplit evenly across 110 people" }).map((line) => line.split("\t")[0]), ["3"]);
  assertEquals(sourceLines(HTML, { text: "Something else entirely" }), []);
});

Deno.test("list_comments numbers open pins like the hub and gives each one its context", async () => {
  const { tools } = fake([
    row("gone", { anchor: { text: "Old" }, resolved_at: "2026-12-03T00:00:00Z" }),
    row("plain"),
    row("copy", {
      body: "“Ready to assign” → “remove”",
      anchor: { quote: "Ready to assign", suggestion: "remove", text: "Unassigned creditsReady to assign", heading: "Credits", viewport: "desktop", theme: "dark", args: { dialog: "none" } },
    }),
    row("popup", { anchor: { text: "All accepted employees", heading: "Buy credits", trail: [{ name: "Buy credits" }, {}] }, reactions: [{ emoji: WORKING, by: "Mate" }, { emoji: "👍", by: "Ana" }] }),
    row("answer", { body: "On it", author: "Mate", anchor: { reply_to: "popup", via: "claude" } }),
  ]);
  const { text } = await tools.list_comments({ slug: "teams" });
  assertStringIncludes(text, "Teams (teams) · version 7 · 3 open, 1 resolved");
  assertStringIncludes(text, "https://hub.test/#/p/teams?comment=<id>");
  assertStringIncludes(text, "No pin · open · Ana · 2026-12-02 21:46\nid: plain\nBody of plain");
  assertStringIncludes(text, 'id: copy\nCopy: "Ready to assign" → "remove"\nOn: "Ready to assign", under "Credits" (desktop, dark, dialog none)\nSource:\n2\t');
  assertStringIncludes(text, "#2 · ⏳ in progress (Mate) · Ana");
  assertStringIncludes(text, "Reached by clicking: Buy credits");
  assertStringIncludes(text, "Reactions: 👍 Ana");
  assertStringIncludes(text, "Reply from Mate via Claude, 2026-12-02 21:46: On it");
  assert(!text.includes("id: gone") && !text.includes("id: answer") && !text.includes("“Ready"));
  assertStringIncludes((await tools.list_comments({ slug: "teams", include_resolved: true })).text, "No pin · resolved · Ana");
});

Deno.test("list_comments without a slug counts open comments, not replies", async () => {
  const { tools } = fake([row("a"), row("b"), row("c", { anchor: { reply_to: "a" } }), row("d", { project: { slug: "cars", title: "Cars" } })]);
  assertStringIncludes((await tools.list_comments({})).text, "teams (Teams): 2 open\ncars (Cars): 1 open");
  assertEquals((await fake([]).tools.list_comments({})).text, "No open comments on any prototype.");
  assertStringIncludes((await tools.list_comments({ slug: "team" })).text, "Did you mean: teams?");
});

Deno.test("update_comments swaps the hourglass for a check mark and replies", async () => {
  const { tools, calls } = fake([row("a"), row("b"), row("c")]);
  const { text } = await tools.update_comments({ updates: [{ id: "a", status: "working" }, { id: "b", status: "done", reply: " Removed it. " }, { id: "c", reply: "Which one?" }] });
  assertEquals(calls.react, [{
    add: [{ id: "a", emoji: WORKING }, { id: "b", emoji: DONE }],
    remove: [{ id: "b", emoji: WORKING }, { id: "a", emoji: DONE }],
  }]);
  assertEquals(calls.reply, [[{ id: "b", body: "Removed it." }, { id: "c", body: "Which one?" }]]);
  assertStringIncludes(text, "⏳ on 1 comment, ✅ on 1 comment, replied to 2 comments");
});

Deno.test("update_comments changes nothing when an id is wrong or an update is empty", async () => {
  const { tools, calls } = fake([row("a")]);
  const wrong = await tools.update_comments({ updates: [{ id: "a", status: "done" }, { id: "zz", status: "done" }] });
  assert(wrong.isError);
  assertStringIncludes(wrong.text, "No comment with id zz. Nothing was changed.");
  assert((await tools.update_comments({ updates: [{ id: "a", reply: "  " }] })).isError);
  assertEquals(calls, { react: [], reply: [] });
});

const asked = (id: string, patch: Partial<CommentRow> = {}) =>
  row(id, { body: "@claude make it shorter", reactions: [{ emoji: WORKING, by: "Mate", mine: true }], ...patch });

Deno.test("list_comments can show only what was tagged for this person's Claude", async () => {
  const { tools } = fake([
    asked("mine"),
    asked("done", { reactions: [{ emoji: DONE, by: "Mate", mine: true }] }),
    asked("theirs", { reactions: [{ emoji: WORKING, by: "Ana", mine: false }] }),
    asked("closed", { resolved_at: "2026-12-03T00:00:00Z" }),
    row("plain"),
  ]);
  const { text } = await tools.list_comments({ slug: "teams", tagged: true });
  assertEquals(text.match(/^id: .*$/gm), ["id: mine"]);
  assertStringIncludes(text, "⏳ tagged @claude, waiting for you");
  assertStringIncludes((await fake([row("plain")]).tools.list_comments({ slug: "teams", tagged: true })).text, "Nothing is waiting for you");
});

Deno.test("finishing a comment says what else was tagged on that prototype meanwhile", async () => {
  const elsewhere = asked("cars-1", { project: { slug: "cars", title: "Cars" } });
  const { tools } = fake([row("a"), asked("b"), elsewhere]);
  const { text } = await tools.update_comments({ updates: [{ id: "a", status: "done" }] });
  assertStringIncludes(text, "1 more comment tagged @claude on teams: b.");
  assert(!text.includes("cars-1"));
  assert(!(await tools.update_comments({ updates: [{ id: "a", status: "working" }] })).text.includes("more comment"));
});

Deno.test("a tag in a reply makes its comment wait for Claude again", async () => {
  const { tools } = fake([
    row("a", { body: "Make it shorter", reactions: [{ emoji: WORKING, by: "Mate", mine: true }] }),
    row("r", { body: "@claude too short now", anchor: { reply_to: "a" } }),
  ]);
  const { text } = await tools.list_comments({ slug: "teams", tagged: true });
  assertEquals(text.match(/^id: .*$/gm), ["id: a"]);
  assertStringIncludes(text, "Reply from Ana, 2026-12-02 21:46: @claude too short now");
});

Deno.test("ending on a question still passes on what else was tagged, and what was added meanwhile", async () => {
  const { tools } = fake([
    asked("a", { reactions: [{ emoji: WORKING, by: "Mate", mine: true, at: "2026-12-02T21:40:00Z" }] }),
    row("late", { body: "@claude no, make it 16", anchor: { reply_to: "a" } }),
    asked("b"),
  ]);
  const { text } = await tools.update_comments({ updates: [{ id: "a", status: "open", reply: "Which one?" }] });
  assertStringIncludes(text, 'a got a newer message: "@claude no, make it 16"');
  assertStringIncludes(text, "1 more comment tagged @claude on teams: b.");
});
