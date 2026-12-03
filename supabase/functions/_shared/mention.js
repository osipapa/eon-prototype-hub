// "@claude" in a comment asks Claude to fix it. An address like me@claude.ai
// doesn't. Shared by the hub and its edge functions.
const TAG = /(^|[^\w.@-])(@claude)\b(?!\.\w)/i;

export const tagsClaude = (text) => TAG.test(text || "");

// Text split around its tags: every third piece is one.
export const splitTags = (text) => String(text || "").split(TAG);

// How much of "@claude" is typed right before the caret: 3 for "make it blue @cl".
// 0 when that isn't a tag, or all of it is there.
export function tagBeingTyped(text, caret) {
  const typed = /^\w/.test(text.slice(caret)) ? "" : /(?:^|[^\w.@-])(@\w*)$/.exec(text.slice(0, caret))?.[1] || "";
  return typed.length < "@claude".length && "@claude".startsWith(typed.toLowerCase()) ? typed.length : 0;
}
