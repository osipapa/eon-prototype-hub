import { useState } from "react";
import { Check, Diamond } from "lucide-react";
import { BRAND, GREY, STATE, SURFACE, TEXT } from "@kb/tokens.js";

/* Design tokens look like tokens: a tinted chip, with the token's color
   beside the name when it's a color. Used in token tables and wherever a
   page names a token in `--inline-code`. */

// Token name → { dark, light } colors.
const COLORS = new Map([
  ...BRAND.map((t) => [t.token, { dark: t.value, light: t.value }]),
  ...GREY.map((t) => [t.token, { dark: t.value, light: t.value }]),
  ...SURFACE.map((t) => [t.token, { dark: t.dark, light: t.light }]),
  ...TEXT.map((t) => [t.token, { dark: t.dark, light: t.light }]),
  ...STATE.flatMap((t) => {
    const base = t.token.replace("-{light|dark}", "");
    return [[`${base}-light`, { dark: t.light, light: t.light }], [`${base}-dark`, { dark: t.dark, light: t.dark }]];
  }),
]);

export const isToken = (text) => /^--[a-z0-9]+(?:-[a-z0-9]+)*(?:-\{[a-z|]+\})?$/i.test(String(text).trim());
export const isColorValue = (text) => /^(#[0-9a-f]{3,8}|rgba?\([^)]*\))$/i.test(String(text).trim());

// The hub's own theme decides which mode's color a chip shows.
const isDarkTheme = (c) => {
  const hex = /^#([0-9a-f]{6})$/i.exec(c?.bg || "")?.[1];
  if (!hex) return true;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
};

export const Swatch = ({ value, c, size = "sm" }) => (
  <span className={`eon-swatch is-${size}`} aria-hidden="true"
    style={{ background: value, boxShadow: `inset 0 0 0 1px ${c.border}` }} />
);

export function TokenChip({ name, c }) {
  const [copied, setCopied] = useState(false);
  const token = String(name).trim();
  const color = COLORS.get(token);
  const shown = color ? (isDarkTheme(c) ? color.dark : color.light) : null;
  const copy = async () => {
    try { await navigator.clipboard.writeText(token); setCopied(true); setTimeout(() => setCopied(false), 1200); } catch { /* clipboard blocked */ }
  };
  return (
    <button type="button" className="eon-token-chip" onClick={copy}
      title={color ? `${token}\nDark ${color.dark} · Light ${color.light}\nClick to copy` : `${token}\nClick to copy`}
      aria-label={`Design token ${token}${shown ? `, ${shown}` : ""}. Copy`}
      style={{
        color: c.text,
        background: `color-mix(in srgb, ${c.brand} 10%, transparent)`,
        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${c.brand} 28%, transparent)`,
      }}>
      {copied
        ? <Check size={11} aria-hidden="true" style={{ color: c.brand }} />
        : shown ? <Swatch value={shown} c={c} /> : <Diamond size={10} aria-hidden="true" style={{ color: c.brand }} />}
      <span>{token}</span>
    </button>
  );
}

// A hex or rgba value with its color beside it.
export const ColorValue = ({ value, c }) => (
  <span className="eon-color-value"><Swatch value={value} c={c} size="md" /><span>{value}</span></span>
);
