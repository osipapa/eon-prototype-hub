import { lookupToken } from "@/lib/tokenRegistry";
import { isDarkTheme, TokenChip } from "./TokenChip";

/* Some markdown tables read better as color cards, the way the Safari design
   site shows them. The page text stays a table (the agent reads it as one);
   only the hub draws it differently.
     Scale:  | Step | Hex | Step | Hex |            → a swatch grid, light to dark
     Roles:  | Token | Light | Dark | Use for |      → role cards with the token tag
   Anything else stays a table. */

const textOf = (node) => (node?.type === "text" ? node.value : (node?.children ?? []).map(textOf).join(""));
function readTable(node) {
  const rows = [];
  const collect = (n) => { if (n.tagName === "tr") rows.push(n); (n.children || []).forEach(collect); };
  collect(node);
  const cells = (row) => row.children.filter((cell) => cell.tagName).map((cell) => textOf(cell).trim());
  const [head, ...body] = rows;
  return head ? { headers: cells(head).map((h) => h.toLowerCase()), rows: body.map(cells) } : null;
}

const HEX = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;
const withAlpha = (text) => {
  const match = /^(#[0-9a-f]{6})\s+(\d{1,3})%$/i.exec(text);
  return match ? `${match[1]}${Math.round(Math.min(100, Number(match[2])) * 2.55).toString(16).padStart(2, "0")}` : text;
};

function Scale({ steps, c }) {
  const first = steps[0]?.hex;
  const last = steps[steps.length - 1]?.hex;
  return (
    <div className="eon-scale">
      <div className="eon-scale-hint" style={{ color: c.muted }}>
        <span>Lighter</span>
        <span className="eon-scale-bar" style={{ background: `linear-gradient(90deg, ${first}, ${last})`, boxShadow: `inset 0 0 0 1px ${c.border}` }} />
        <span>Darker</span>
      </div>
      <div className="eon-ramp">
        {steps.map((step) => (
          <div key={step.label} className={`eon-ramp-chip${step.badge ? " is-key" : ""}`}
            style={{ borderColor: c.border, background: c.panel, outlineColor: step.badge ? c.brand : undefined }}>
            <div className="eon-ramp-fill" style={{ background: step.hex }} />
            <div className="eon-ramp-meta">
              <div className="eon-ramp-name" style={{ color: c.text }}>
                {step.step}
                {step.badge && <span className="eon-ramp-badge" style={{ background: c.text, color: c.bg }}>{step.badge}</span>}
              </div>
              <div className="eon-ramp-hex" style={{ color: c.muted }}>{step.hex}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Roles({ roles, c }) {
  const dark = isDarkTheme(c);
  return (
    <div className="eon-roles">
      {roles.map((role) => {
        const token = lookupToken(role.token);
        const fallback = withAlpha(dark ? role.dark : role.light);
        const swatch = token ? (dark ? token.dark : token.light) : HEX.test(fallback) ? fallback : null;
        return (
          <div key={role.tokenText} className="eon-role-card" style={{ borderColor: c.border, background: c.panel }}>
            <span className="eon-role-swatch" style={{ background: swatch || "transparent", boxShadow: `inset 0 0 0 1px ${c.border}` }} />
            <span className="eon-role-text">
              <span className="eon-role-head">
                <b style={{ color: c.text }}>{role.use || role.token}</b>
                <span className="eon-role-values" style={{ color: c.muted }}>{role.light} / {role.dark}</span>
              </span>
              <span className="eon-role-tokens">
                <TokenChip name={role.token} c={c} />
                {role.extra && <span style={{ color: c.muted }}>{role.extra}</span>}
              </span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function ColorTable({ node, c }) {
  const table = node && readTable(node);
  if (!table || !table.rows.length) return null;
  const { headers, rows } = table;

  // Step | Hex, repeated: a color scale.
  const pairs = headers.length % 2 === 0 && headers.every((h, i) => (i % 2 ? h === "hex" : h === "step"));
  if (pairs) {
    const steps = rows.flatMap((row) => row.flatMap((cell, i) => (i % 2 === 0 && HEX.test(row[i + 1] || "") ? [{ label: cell, hex: row[i + 1].toUpperCase() }] : [])))
      .map((step) => {
        const match = /^(\d+)\s*(?:\((.+)\))?$/.exec(step.label);
        const badge = match?.[2] ? match[2].replace(/^\w/, (ch) => ch.toUpperCase()) : null;
        return { ...step, step: match ? match[1] : step.label, badge, order: match ? Number(match[1]) : 0 };
      })
      .sort((a, b) => a.order - b.order);
    return steps.length ? <Scale steps={steps} c={c} /> : null;
  }

  // Token | Light | Dark | Use for: role cards.
  const at = (label) => headers.indexOf(label);
  if (at("token") === 0 && at("light") > 0 && at("dark") > 0 && at("use for") > 0) {
    const roles = rows.map((row) => {
      const [token, ...rest] = row[0].split(" / ");
      return { tokenText: row[0], token: token.trim(), extra: rest.length ? `/ ${rest.join(" / ")}` : "", light: row[at("light")], dark: row[at("dark")], use: row[at("use for")] };
    });
    return <Roles roles={roles} c={c} />;
  }
  return null;
}

