// "@claude" in a comment asks Claude to fix it. An address like me@claude.ai
// doesn't. Shared by the hub and its edge functions.
const TAG = /(^|[^\w.@-])(@claude)\b(?!\.\w)/i;

export const tagsClaude = (text) => TAG.test(text || "");

// Text split around its tags: every third piece is one.
export const splitTags = (text) => String(text || "").split(TAG);
