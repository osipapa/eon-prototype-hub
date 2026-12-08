import { BRAND, GREY, STATE, SURFACE, TEXT } from "@kb/tokens.js";
import { SAFARI_COLOR_TOKENS } from "@/features/hub/safariTokens";

/* Every color token the hub knows, with its light and dark value, so a page
   (or Inspect) can show a token's color. Seeded from the built-in token data
   and the Safari tokens, then kept current from Eon Design pages: any table
   with a Token column and Light / Dark columns of hex values adds or updates
   its tokens. One name, several spellings:
     color.text.subtle · color/text/subtle · var(--color-text-subtle) · --color-text-subtle
   and a trailing "default" is optional (color.background.brand.bold/default). */

const tokens = new Map(); // key → { name, light, dark }
const listeners = new Set();

export function tokenKey(text) {
  let value = String(text ?? "").trim();
  const wrapped = /^var\(\s*(--[a-z0-9-]+)\s*\)$/i.exec(value);
  if (wrapped) value = wrapped[1];
  if (value.startsWith("--")) return value.slice(2).toLowerCase().replace(/-default$/, "");
  if (!/^[a-z][a-z0-9]*(?:[./][a-z0-9-]+)+$/i.test(value)) return null;
  return value.toLowerCase().replace(/[./]/g, "-").replace(/-default$/, "");
}

const HEX = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;
function add(name, light, dark) {
  const key = tokenKey(name);
  if (!key || !HEX.test(light) || !HEX.test(dark)) return false;
  tokens.set(key, { name, light: light.toUpperCase(), dark: dark.toUpperCase() });
  return true;
}

BRAND.forEach((t) => add(t.token, t.value, t.value));
GREY.forEach((t) => add(t.token, t.value, t.value));
SURFACE.forEach((t) => add(t.token, t.light, t.dark));
TEXT.forEach((t) => add(t.token, t.light, t.dark));
STATE.forEach((t) => {
  const base = t.token.replace("-{light|dark}", "");
  add(`${base}-light`, t.light, t.light);
  add(`${base}-dark`, t.dark, t.dark);
});
SAFARI_COLOR_TOKENS.forEach((t) => add(t.name, t.light, t.dark));

export const lookupToken = (text) => {
  const key = tokenKey(text);
  return key ? tokens.get(key) || null : null;
};
export const allTokens = () => [...tokens.values()];

// Reads token tables out of a page's markdown.
export function learnTokensFromMarkdown(markdown) {
  let changed = false;
  let header = null;
  for (const raw of String(markdown || "").split("\n")) {
    const line = raw.trim();
    if (!line.startsWith("|")) { header = null; continue; }
    const cells = line.replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim().replace(/^`|`$/g, ""));
    if (!header) { header = cells.map((cell) => cell.toLowerCase()); continue; }
    if (cells.every((cell) => /^:?-+:?$/.test(cell))) continue;
    const at = (label) => header.indexOf(label);
    const name = cells[Math.max(0, at("token"))];
    const light = cells[at("light")];
    const dark = cells[at("dark")];
    if (at("light") >= 0 && at("dark") >= 0 && add(name, light, dark)) changed = true;
  }
  if (changed) listeners.forEach((cb) => cb());
  return changed;
}

export function onTokensChange(cb) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
