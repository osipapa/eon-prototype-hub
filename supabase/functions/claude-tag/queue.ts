// One Claude session per person per prototype. A tagged comment gets an hourglass when it
// is sent and a check mark when Claude is done with it (hub-mcp swaps them). An
// older one still waiting means a session is already there, and that session
// comes to the newer ones before it stops.
import { tagsClaude } from "../_shared/mention.js";

export const WORKING = "⏳";
export const DONE = "✅";

// A session that hasn't finished a comment in this long has stopped.
export const QUIET_MS = 30 * 60_000;

export type TaggedComment = {
  id: string; body: string; anchor?: { reply_to?: string } | null;
  reactions: { emoji: string; profile_id: string; created_at: string }[];
};

// A tag can be in a reply. The comment above carries the marks for both, so each
// comment is read together with what was said under it.
export function threads(comments: TaggedComment[]): TaggedComment[] {
  return comments.filter((comment) => !comment.anchor?.reply_to).map((comment) => ({
    ...comment,
    body: [comment, ...comments.filter((reply) => reply.anchor?.reply_to === comment.id)].map(({ body }) => body).join("\n"),
  }));
}

// `again`: this comment already had its hourglass, from an earlier tag in it.
export function sessionRunning(comments: TaggedComment[], id: string, me: string, again = false, now = Date.now()): boolean {
  const at = (comment: TaggedComment, emoji: string) =>
    Date.parse(comment.reactions.find((item) => item.emoji === emoji && item.profile_id === me)?.created_at ?? "");
  const others = comments.filter((comment) => comment.id !== id && tagsClaude(comment.body));
  const mine = comments.find((comment) => comment.id === id);
  const since = mine ? at(mine, WORKING) : NaN;
  // Two tags sent at once each see the other: the older one starts the session.
  const ahead = again || others.some((comment) => {
    const waiting = at(comment, WORKING);
    return waiting < since || (waiting === since && comment.id < id);
  });
  const signs = (again && mine ? [...others, mine] : others).flatMap((comment) => [at(comment, WORKING), at(comment, DONE)]).filter((time) => !Number.isNaN(time));
  return ahead && now - Math.max(...signs) < QUIET_MS;
}
