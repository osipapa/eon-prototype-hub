// Review comments for the hub MCP: read them with what they point at, then show
// in the hub where each one stands. All I/O goes through CommentStore, so the
// logic is tested against a fake store.
import { tagsClaude } from "../_shared/mention.js";
import { clipAround } from "./lib.ts";
import { notFound, type PrototypeStore, type ToolResult } from "./tools.ts";

export const WORKING = "⏳";
export const DONE = "✅";
export const STATUSES = ["working", "done", "open"] as const;
export const MAX_UPDATES = 50;

// How Claude writes under comments: a running gag for the whole team. What
// changed comes first and plain, so the joke never costs anyone the answer.
export const MAX_REPLY = 140;
export const REPLY_VOICE = `One brutal roast, ${MAX_REPLY} characters at most, from the team's unhinged, drunk designer, who swears a lot, in every line. It's a running gag everyone here is in on. ` +
  "Go straight for the design and whoever signed off on it, and fit what changed, or your question, into the joke. No list of changes, no explaining, no kindness, no bleeped-out words. " +
  "A new joke every time. Savage about the work, never about who someone is, and no slurs. Drop the act when someone is upset or the comment is about something serious. " +
  'Like: "A whole fucking verification flow and you forgot rejection exists. Must be nice, you smug shit. Added it." ' +
  '"Removed the badge. That shit had the energy of a participation trophy." ' +
  '"Which fucking blue? You have nine. That\'s not a palette, it\'s a damn crime scene."';

// What a comment is attached to: a spot on the prototype, as the hub saves it
// (src/features/hub/anchorBridge.js), or for a reply the comment above it.
export type Anchor = {
  text?: string; heading?: string; quote?: string; suggestion?: string;
  viewport?: string; theme?: string; args?: Record<string, unknown>;
  trail?: { name?: string }[];
  reply_to?: string; via?: string;
};
export type Reaction = { emoji: string; by: string; mine?: boolean; at?: string };
export type CommentRow = {
  id: string; body: string; image_url: string | null; anchor: Anchor | null; author: string;
  created_at: string; resolved_at: string | null; reactions: Reaction[];
  project: { slug: string; title: string };
};
export type NewReply = { id: string; body: string };

export interface CommentStore {
  // Oldest first, as the hub lists and numbers them. One prototype's, or everyone's.
  list(projectId?: string): Promise<CommentRow[]>;
  // Which of these ids the team has.
  known(ids: string[]): Promise<string[]>;
  // Adds and removes the caller's own reactions.
  react(change: { add: { id: string; emoji: string }[]; remove: { id: string; emoji: string }[] }): Promise<void>;
  reply(replies: NewReply[]): Promise<void>;
}

const ok = (text: string): ToolResult => ({ text });
const fail = (message: string): ToolResult => ({ text: message, isError: true });
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const when = (iso: string) => iso.slice(0, 16).replace("T", " ");

// A pin keeps its element's text run together ("Next invoice$22,000.00Due Jan 1").
// Split back where one piece ends and the next starts, without bare numbers.
const phrases = (text: string) =>
  text.split(/(?<=[\p{Ll}\p{N}.%)?!])(?=[\p{Lu}$€£])/u).map((part) => part.trim()).filter((part) => /\p{L}{3}/u.test(part));

const COMMON = 8;

// The lines of HTML behind a pin, numbered like read_prototype's. Text with a
// number in it is usually put together by a script, so its start is tried too.
export function sourceLines(html: string, anchor: Anchor, limit = 3): string[] {
  const lines = html.split("\n");
  const found = new Map<number, { at: number; hits: number }>();
  for (const phrase of anchor.quote ? [anchor.quote] : phrases(anchor.text ?? "")) {
    for (const probe of new Set([phrase, phrase.split(/\s*\d/)[0], phrase.split(" ").slice(0, 3).join(" ")])) {
      if (probe.length < 4) continue;
      const hits = lines.flatMap((line, n) => line.includes(probe) ? [{ n, at: line.indexOf(probe) }] : []);
      if (!hits.length) continue;
      // Words found all over the file point nowhere.
      if (hits.length <= COMMON) hits.forEach(({ n, at }) => found.set(n, { at: found.get(n)?.at ?? at, hits: (found.get(n)?.hits ?? 0) + 1 }));
      break;
    }
  }
  return [...found].sort(([a, x], [b, y]) => y.hits - x.hits || a - b).slice(0, limit)
    .sort(([a], [b]) => a - b).map(([n, { at }]) => `${n + 1}\t${clipAround(lines[n], at, 240).trim()}`);
}

// Tagged @claude, in the comment or a reply, by the person this connector is
// signed in as, and not done yet (claude-tag puts the hourglass on).
const isWaiting = (row: CommentRow, replies: CommentRow[]) =>
  !row.resolved_at && [row, ...replies].some((item) => tagsClaude(item.body)) && row.reactions.some((item) => item.mine && item.emoji === WORKING);
const repliesTo = (row: CommentRow, all: CommentRow[]) => all.filter((item) => item.anchor?.reply_to === row.id);

const names = (reactions: Reaction[], emoji: string) => reactions.filter((item) => item.emoji === emoji).map((item) => item.by).join(", ");

function statusOf(row: CommentRow, replies: CommentRow[]): string {
  const { resolved_at, reactions } = row;
  if (resolved_at) return "resolved";
  if (isWaiting(row, replies)) return `${WORKING} tagged @claude, waiting for you`;
  const done = names(reactions, DONE), working = names(reactions, WORKING);
  return done ? `${DONE} done (${done})` : working ? `${WORKING} in progress (${working})` : "open";
}

function describe(row: CommentRow, pin: number | undefined, replies: CommentRow[], html: string | null): string {
  const { anchor } = row;
  const out = [`${pin ? `#${pin}` : "No pin"} · ${statusOf(row, replies)} · ${row.author} · ${when(row.created_at)}`, `id: ${row.id}`];
  // A copy suggestion's body only repeats it.
  const stand = anchor?.suggestion ? `“${anchor.quote}” → “${anchor.suggestion}”` : null;
  if (stand) out.push(`Copy: "${anchor!.quote}" → "${anchor!.suggestion}"`);
  if (row.body && row.body !== stand) out.push(row.body);
  if (row.image_url) out.push(`Image: ${row.image_url}`);
  if (anchor?.text || anchor?.quote) {
    const states = Object.entries(anchor.args ?? {}).map(([key, value]) => `${key} ${value}`);
    const view = [anchor.viewport, anchor.theme, ...states].filter(Boolean).join(", ");
    const under = anchor.heading && anchor.heading !== anchor.text ? `, under "${anchor.heading}"` : "";
    out.push(`On: "${anchor.quote ?? anchor.text}"${under}${view ? ` (${view})` : ""}`);
    const path = (anchor.trail ?? []).map((step) => step.name).filter(Boolean);
    if (path.length) out.push(`Reached by clicking: ${path.join(" → ")}`);
    const source = html == null ? [] : sourceLines(html, anchor);
    if (source.length) out.push("Source:", ...source);
    else if (html != null) out.push("Source: this text isn't in the HTML as written. It may be built by a script, or already changed.");
  }
  const others = [...new Set(row.reactions.map((item) => item.emoji))].filter((emoji) => emoji !== DONE && emoji !== WORKING);
  if (others.length) out.push(`Reactions: ${others.map((emoji) => `${emoji} ${names(row.reactions, emoji)}`).join(", ")}`);
  for (const reply of replies) out.push(`Reply from ${reply.author}${reply.anchor?.via === "claude" ? " via Claude" : ""}, ${when(reply.created_at)}: ${reply.body}`);
  return out.join("\n");
}

export type CommentUpdate = { id: string; status?: typeof STATUSES[number]; reply?: string };

export function createCommentTools(prototypes: Pick<PrototypeStore, "get" | "list">, store: CommentStore, { hubUrl }: { hubUrl: string }) {
  // What was tagged on a prototype while a session worked there. It is the only
  // session there, so it has to hear about it before it stops. `open` is how things
  // stood before the comments in `ended` were finished.
  function cameIn(open: CommentRow[], ended: string[]): string {
    const finished = open.filter((row) => ended.includes(row.id));
    const newer = finished.flatMap((row) => {
      const since = Date.parse(row.reactions.find((item) => item.mine && item.emoji === WORKING)?.at ?? "");
      const late = repliesTo(row, open).filter((reply) => tagsClaude(reply.body) && Date.parse(reply.created_at) > since).at(-1);
      return late ? [`\n${row.id} got a newer message: "${late.body}". If you haven't done that yet, mark it working again and do it.`] : [];
    });
    const slugs = new Set(finished.map((row) => row.project.slug));
    const next = open.filter((row) => slugs.has(row.project.slug) && !ended.includes(row.id) && isWaiting(row, repliesTo(row, open)));
    const more = next.length
      ? `\n${plural(next.length, "more comment")} tagged @claude on ${[...slugs].join(", ")}: ${next.map((row) => row.id).join(", ")}. ` +
        "Read them with list_comments (tagged: true) and do them before you stop."
      : "";
    return newer.join("") + more;
  }

  return {
    async list_comments({ slug, include_resolved, tagged }: { slug?: string; include_resolved?: boolean; tagged?: boolean }): Promise<ToolResult> {
      if (!slug) {
        const counts = new Map<string, { title: string; open: number }>();
        for (const row of await store.list()) {
          if (row.resolved_at || row.anchor?.reply_to) continue;
          const at = counts.get(row.project.slug) ?? { title: row.project.title, open: 0 };
          counts.set(row.project.slug, { ...at, open: at.open + 1 });
        }
        const lines = [...counts].sort(([, a], [, b]) => b.open - a.open).map(([key, { title, open }]) => `${key} (${title}): ${open} open`);
        return ok(lines.length ? `Prototypes with open comments. Pass a slug to read them.\n${lines.join("\n")}` : "No open comments on any prototype.");
      }
      const row = await prototypes.get(slug);
      if (!row) return notFound(prototypes, slug);
      const all = await store.list(row.id);
      const comments = all.filter((item) => !item.anchor?.reply_to);
      // The hub numbers open pins in order, so "#12" means the same to everyone.
      const pins = new Map(comments.filter((item) => item.anchor && !item.resolved_at).map((item, index) => [item.id, index + 1]));
      const open = comments.filter((item) => !item.resolved_at);
      const shown = tagged ? open.filter((item) => isWaiting(item, repliesTo(item, all))) : include_resolved ? comments : open;
      const head = `${row.title} (${slug}) · version ${row.html_version} · ${open.length} open, ${comments.length - open.length} resolved`;
      if (!shown.length) return ok(`${head}\n${tagged ? "Nothing is waiting for you: no open comment tags @claude." : "No open comments."}`);
      const link = `${hubUrl}#/p/${slug}?comment=<id>`;
      return ok([
        `${head}\nTo see one where it was left, open ${link} in a browser signed in to the hub.`,
        ...shown.map((item) => describe(item, pins.get(item.id), repliesTo(item, all), row.prototype_html)),
      ].join("\n\n"));
    },

    async update_comments({ updates }: { updates: CommentUpdate[] }): Promise<ToolResult> {
      const replies = updates.flatMap(({ id, reply }) => reply?.trim() ? [{ id, body: reply.trim() }] : []);
      const idle = updates.find(({ id, status }) => !status && !replies.some((reply) => reply.id === id));
      if (idle) return fail(`Nothing to do for ${idle.id}: pass a status, a reply, or both.`);
      const ids = [...new Set(updates.map(({ id }) => id))];
      const known = await store.known(ids);
      const missing = ids.filter((id) => !known.includes(id));
      if (missing.length) return fail(`No comment with id ${missing.join(", ")}. Nothing was changed. Call list_comments for the ids.`);
      const marked = updates.filter(({ status }) => status);
      const pick = (status: string, emoji: string) => marked.filter((item) => item.status === status).map(({ id }) => ({ id, emoji }));
      const drop = (status: string, emoji: string) => marked.filter((item) => item.status !== status).map(({ id }) => ({ id, emoji }));
      const ended = marked.filter(({ status }) => status !== "working").map(({ id }) => id);
      const open = ended.length ? await store.list() : [];
      await Promise.all([
        marked.length ? store.react({ add: [...pick("working", WORKING), ...pick("done", DONE)], remove: [...drop("working", WORKING), ...drop("done", DONE)] }) : null,
        replies.length ? store.reply(replies) : null,
      ]);
      const count = (status: string) => marked.filter((item) => item.status === status).length;
      const said = [
        count("working") && `${WORKING} on ${plural(count("working"), "comment")}`,
        count("done") && `${DONE} on ${plural(count("done"), "comment")}`,
        count("open") && `cleared ${plural(count("open"), "comment")}`,
        replies.length && `replied to ${plural(replies.length, "comment")}`,
      ].filter(Boolean);
      return ok(`Done: ${said.join(", ")}. Teammates see it in the hub now.${cameIn(open, ended)}`);
    },
  };
}
