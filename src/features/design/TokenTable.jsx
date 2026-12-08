import { RADIUS, SPACE, TOKEN_SETS, TYPE, WEIGHTS } from "@kb/tokens.js";
import { ColorValue, TokenChip, isColorValue, isToken } from "./TokenChip";

/* A ```tokens:<set>``` fence: the token table, drawn from the same data the
   agent reads as a plain table. Tokens show as token chips and every color
   value carries its swatch; sizes and type get a visual column. */

const VISUALS = {
  space: (i, c) => <span className="eon-token-bar" style={{ width: SPACE[i].px, background: c.brand }} />,
  radius: (i, c) => <span className="eon-token-radius" style={{ borderTopLeftRadius: Math.min(RADIUS[i].px, 40), borderColor: c.brand, background: `${c.brand}1f` }} />,
  type: (i) => <span className="eon-token-type" style={{ fontSize: TYPE[i].px }}>Aa</span>,
  weight: (i) => <span className="eon-token-type" style={{ fontSize: 20, fontWeight: WEIGHTS[i].value }}>Aa</span>,
};

export default function TokenTable({ set, c }) {
  const table = TOKEN_SETS[set];
  if (!table) return <p className="eon-docs-unknown" style={{ color: c.muted }}>Unknown token set “{set}”.</p>;
  const visual = VISUALS[set];
  return (
    <div className="eon-token-table-wrap" style={{ borderColor: c.border }}>
      <table className="eon-token-table">
        <thead>
          <tr style={{ color: c.text }}>
            {table.columns.map((column) => <th key={column} style={{ borderColor: c.border }}>{column}</th>)}
            {visual && <th style={{ borderColor: c.border }}>Visual</th>}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, index) => (
            <tr key={row[0] + index}>
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} style={{ borderColor: c.border, color: cellIndex ? c.secondary : c.text }}>
                  {isToken(cell) ? <TokenChip name={cell} c={c} /> : isColorValue(cell) ? <ColorValue value={cell} c={c} /> : cell}
                </td>
              ))}
              {visual && <td className="eon-token-visual" style={{ borderColor: c.border }}>{visual(index, c)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
