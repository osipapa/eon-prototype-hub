import { useState } from "react";
import { Check, Diamond } from "lucide-react";
import { lookupToken } from "@/lib/tokenRegistry";

/* Design tokens look like tokens: a tinted chip, with the token's color
   beside the name when it's a color. Used in token tables, in table cells,
   and wherever a page names a token in `inline code`. */

// A known color token, any CSS custom property, or a Safari-style role name.
const TOKEN_SHAPE = /^(?:var\(--[a-z0-9-]+\)|--[a-z0-9]+(?:-[a-z0-9]+)*(?:-\{[a-z|]+\})?|(?:color|elevation|chart|font|space|spacing|radius)(?:[./][a-z0-9-]+)+)$/i;
export const isToken = (text) => {
  const value = String(text ?? "").trim();
  return Boolean(lookupToken(value)) || TOKEN_SHAPE.test(value);
};
export const isColorValue = (text) => /^(#[0-9a-f]{3,8}|rgba?\([^)]*\))$/i.test(String(text ?? "").trim());

// The hub's own theme decides which mode's color a chip shows.
export const isDarkTheme = (c) => {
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
  const color = lookupToken(token);
  const shown = color ? (isDarkTheme(c) ? color.dark : color.light) : null;
  const copy = async () => {
    try { await navigator.clipboard.writeText(token); setCopied(true); setTimeout(() => setCopied(false), 1200); } catch { /* clipboard blocked */ }
  };
  return (
    <button type="button" className="eon-token-chip" onClick={copy}
      title={color ? `${token}\nLight ${color.light} · Dark ${color.dark}\nClick to copy` : `${token}\nClick to copy`}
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

// A hex or rgba value with its color beside it. "#6B7280 20%" shows at 20%.
export function ColorValue({ value, c }) {
  const match = /^(#[0-9a-f]{6})\s+(\d{1,3})%$/i.exec(String(value).trim());
  const color = match ? `${match[1]}${Math.round(Math.min(100, Number(match[2])) * 2.55).toString(16).padStart(2, "0")}` : value;
  return <span className="eon-color-value"><Swatch value={color} c={c} size="md" /><span>{value}</span></span>;
}

/* Table cells ----------------------------------------------------------------- */
const CELL_PARTS = /(var\(--[a-z0-9-]+\)|--[a-z0-9]+(?:-[a-z0-9]+)+|\b(?:color|elevation|chart)(?:[./][a-z0-9-]+)+|#(?:[0-9a-f]{8}|[0-9a-f]{6})\b(?:\s+\d{1,3}%)?)/gi;

// Plain text in a table cell, with its tokens as chips and its hex values with swatches.
export function richCellText(text, c) {
  const parts = String(text).split(CELL_PARTS);
  if (parts.length === 1) return null;
  return parts.map((part, index) => {
    if (!part) return null;
    if (index % 2 === 0) return part;
    return part.startsWith("#") ? <ColorValue key={index} value={part} c={c} /> : <TokenChip key={index} name={part} c={c} />;
  });
}

/* A rehype plugin for markdown tables: in a row that starts with a known token,
   the Light and Dark cells learn that token's value, so a cell written as
   "ink 68%" still gets the right swatch. */
const textOfNode = (node) => (node.type === "text" ? node.value : (node.children || []).map(textOfNode).join(""));
export function rehypeTokenRows() {
  const visit = (node) => {
    if (node.tagName === "table") {
      const rows = [];
      const collect = (n) => { if (n.tagName === "tr") rows.push(n); (n.children || []).forEach(collect); };
      collect(node);
      const [head, ...body] = rows;
      const headers = (head?.children || []).filter((cell) => cell.tagName).map((cell) => textOfNode(cell).trim().toLowerCase());
      for (const row of body) {
        const cells = row.children.filter((cell) => cell.tagName);
        const tokenCell = cells[Math.max(0, headers.indexOf("token"))];
        const token = tokenCell && lookupToken(textOfNode(tokenCell).split(" / ")[0].trim());
        if (!token) continue;
        cells.forEach((cell, index) => {
          const mode = headers[index];
          if (mode === "light" || mode === "dark") cell.properties = { ...cell.properties, dataSwatch: token[mode] };
        });
      }
      return;
    }
    (node.children || []).forEach(visit);
  };
  return (tree) => visit(tree);
}
