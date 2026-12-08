import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Copy, Diamond, Layers, Link2, Palette, X } from "lucide-react";
import { listKbEntries } from "@/lib/data";
import { allTokens, learnTokensFromMarkdown, onTokensChange } from "@/lib/tokenRegistry";

/* Aligned sides ----------------------------------------------------------------
   A side with a render ({ image, width, height }) can sit on a shared scale.
   Figma renders report the frame's size in Figma pixels. A screenshot reports
   its pixel size, which is 2x or 3x when exported that way, so next to a
   Figma frame it's brought back to the frame's density. */
function density(side, other) {
  if (side.kind !== "image" || !other || other.kind === "image") return 1;
  const ratio = side.width / other.width;
  const whole = Math.round(ratio);
  return whole >= 2 && whole <= 4 && Math.abs(ratio - whole) < 0.06 ? whole : 1;
}

export function alignedSides(before, after) {
  const ok = (side) => side?.image && side.width > 0 && side.height > 0;
  if (!ok(before) || !ok(after)) return null;
  const sized = (side, other) => {
    const d = density(side, other);
    return { ...side, w: side.width / d, h: side.height / d };
  };
  const b = sized(before, after);
  const a = sized(after, before);
  return { before: b, after: a, width: Math.max(b.w, a.w), height: Math.max(b.h, a.h) };
}

// The innermost layer under (x, y), in frame pixels. The frame itself only
// when nothing inside it is there.
export function hitTest(layers, x, y) {
  let best = null;
  for (const layer of layers || []) {
    if (x < layer.x || y < layer.y || x > layer.x + layer.w || y > layer.y + layer.h) continue;
    if (!best || layer.depth > best.depth || (layer.depth === best.depth && layer.w * layer.h <= best.w * best.h)) best = layer;
  }
  return best;
}

/* The stage ----------------------------------------------------------------------
   Both sides at one scale (fit to width), lined up top-left, scrolling together.
   The divider (children) sits over the scroller so it stays in view. */
export function AlignedStage({ c, sides, pos, inspect, layersFor, picked, onPick, children, stageRef, dragging, scrollRef }) {
  const scroller = useRef(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState(null);
  const [layerSets, setLayerSets] = useState({});

  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return undefined;
    const measure = () => setWidth(node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { if (scrollRef) scrollRef.current = scroller.current; }, [scrollRef]);

  // Load each side's layers the first time someone inspects.
  useEffect(() => {
    if (!inspect) return;
    for (const side of ["before", "after"]) {
      if (layerSets[side] !== undefined) continue;
      setLayerSets((current) => ({ ...current, [side]: null }));
      layersFor(side).then((data) => setLayerSets((current) => ({ ...current, [side]: data?.layers || [] })))
        .catch(() => setLayerSets((current) => ({ ...current, [side]: [] })));
    }
  }, [inspect, layersFor, layerSets]);

  const scale = width ? width / sides.width : 0;
  const locate = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - rect.left;
    const side = (px / rect.width) * 100 < pos ? "before" : "after";
    return { side, x: px / scale, y: (event.clientY - rect.top) / scale };
  };
  const find = (event) => {
    const { side, x, y } = locate(event);
    const layers = layerSets[side];
    return { side, layer: layers ? hitTest(layers, x, y) : null, loading: layers === null || layers === undefined, inspectable: Boolean(layers?.length) };
  };

  const box = (target, tone) => target?.layer && (
    <span className={`eon-ba-hit is-${tone}`} aria-hidden="true" style={{
      left: target.layer.x * scale, top: target.layer.y * scale,
      width: Math.max(1, target.layer.w * scale), height: Math.max(1, target.layer.h * scale),
      borderColor: c.brand, background: tone === "picked" ? `color-mix(in srgb, ${c.brand} 12%, transparent)` : "transparent",
    }} />
  );

  return (
    <div ref={stageRef} className={`eon-ba-stage is-aligned${dragging ? " is-dragging" : ""}${inspect ? " is-inspecting" : ""}`}
      style={{ "--pos": `${pos}%`, background: c.panel, borderColor: c.border }}>
      <div ref={scroller} className="eon-ba-scroller">
        <div className="eon-ba-canvas" style={{ height: sides.height * scale || 0 }}
          onPointerMove={inspect ? (event) => setHover(find(event)) : undefined}
          onPointerLeave={inspect ? () => setHover(null) : undefined}
          onClick={inspect ? (event) => onPick(find(event)) : undefined}>
          {scale > 0 && (
            <>
              <div className="eon-ba-layer" data-side="before">
                <img src={sides.before.image} alt="" draggable={false} style={{ width: sides.before.w * scale, height: sides.before.h * scale }} />
              </div>
              <div className="eon-ba-layer" data-side="after">
                <img src={sides.after.image} alt="" draggable={false} style={{ width: sides.after.w * scale, height: sides.after.h * scale }} />
              </div>
              {inspect && hover?.layer && hover.layer.id !== picked?.layer?.id && box(hover, "hover")}
              {inspect && box(picked, "picked")}
            </>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}

/* Naming a color ------------------------------------------------------------------
   Figma shares variable names only on Enterprise plans, so a color is named by
   matching its value (hex and opacity) to the design system's tokens, in
   either mode: the Safari tokens, kept current from Eon Design pages. */
const cssVarOf = (name) => (name.startsWith("--") ? name : `--${name.replace(/[./]/g, "-")}`);
const tokenIndex = () => allTokens().filter((token) => !token.name.startsWith("--")).flatMap((token) => ["light", "dark"].map((mode) => {
  const hex = token[mode];
  return { name: token.name, cssVar: cssVarOf(token.name), mode, rgb: hex.slice(0, 7), alpha: hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1 };
}));

// Learn the tokens on Eon Design pages once, so Inspect names what they list.
let kbLoaded = false;
export function useDesignTokens() {
  const [, setVersion] = useState(0);
  useEffect(() => {
    const off = onTokensChange(() => setVersion((value) => value + 1));
    if (!kbLoaded) {
      kbLoaded = true;
      listKbEntries().then((rows) => (rows || []).forEach((row) => learnTokensFromMarkdown(row.body_md))).catch(() => { kbLoaded = false; });
    }
    return off;
  }, []);
}

// Which token families suit where the color sits, best first.
const PREFER = {
  text: ["color.text."],
  stroke: ["color.border."],
  fill: ["color.background.", "elevation.surface", "color.icon.", "color.overlay"],
};
const rank = (name, where) => {
  const list = PREFER[where] || [];
  const at = list.findIndex((prefix) => `${name}.`.startsWith(prefix) || name.startsWith(prefix));
  return at < 0 ? list.length : at;
};

export function matchTokens(paint, where = "fill") {
  if (paint?.type !== "solid") return [];
  const matches = tokenIndex().filter((entry) => entry.rgb === paint.hex && Math.abs(entry.alpha - (paint.opacity ?? 1)) <= 0.006);
  // One row per token; note both modes when a token has the same value in each.
  const byName = new Map();
  for (const entry of matches) {
    const seen = byName.get(entry.name);
    byName.set(entry.name, seen ? { ...seen, mode: "both" } : entry);
  }
  return [...byName.values()].sort((a, b) => rank(a.name, where) - rank(b.name, where) || a.name.length - b.name.length);
}

function TokenName({ c, match, extra, others }) {
  return (
    <span className="eon-ba-token" title={`${match.cssVar}${match.mode === "both" ? "" : ` · ${match.mode} mode`}${others?.length ? `\nAlso matches: ${others.join(", ")}` : ""}\nMatched by value: Figma shares variable names only on Enterprise plans.`}
      style={{ color: c.text, background: `color-mix(in srgb, ${c.brand} 10%, transparent)`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${c.brand} 28%, transparent)` }}>
      <Diamond size={10} aria-hidden="true" style={{ color: c.brand }} />
      <span>{match.name}</span>
      {match.mode !== "both" && <span className="eon-ba-token-mode" style={{ color: c.muted }}>{match.mode}</span>}
      {extra > 0 && <span className="eon-ba-token-mode" style={{ color: c.muted }}>+{extra}</span>}
    </span>
  );
}

/* The inspector panel ---------------------------------------------------------- */
const pct = (value) => `${Math.round((value ?? 1) * 100)}%`;

function CopyHex({ c, hex }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="eon-buttonish eon-ba-hex" title="Copy" style={{ color: c.text }}
      onClick={async () => { try { await navigator.clipboard.writeText(hex); setCopied(true); setTimeout(() => setCopied(false), 1200); } catch { /* clipboard blocked */ } }}>
      {hex} {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
    </button>
  );
}

// Where a color comes from: a style, a variable, or nothing (hardcoded).
function Source({ c, paint, where }) {
  if (paint.type === "image" || paint.type === "video") return null;
  const matches = matchTokens(paint, where);
  const token = matches[0] && <TokenName c={c} match={matches[0]} extra={matches.length - 1} others={matches.slice(1).map((m) => m.name)} />;
  if (paint.style) {
    return (
      <span className="eon-ba-sources">
        <span className="eon-ba-src-tag" style={{ color: c.text, background: c.active }}><Palette size={11} aria-hidden="true" /> {paint.style}</span>
        {token}
      </span>
    );
  }
  if (paint.bound) {
    return token || <span className="eon-ba-src-tag" style={{ color: c.text, background: c.active }} title="Bound to a variable that isn't a Safari token. Figma shares variable names only on Enterprise plans."><Link2 size={11} aria-hidden="true" /> Variable</span>;
  }
  return (
    <span className="eon-ba-sources">
      <span className="eon-ba-src-tag is-warn" style={{ color: c.danger, background: c.dangerSoft }}>
        <AlertTriangle size={11} aria-hidden="true" /> {token ? "Not bound to the token" : "No style or variable"}
      </span>
      {token}
    </span>
  );
}

function PaintRow({ c, paint, where }) {
  if (paint.type === "gradient") {
    return (
      <li className="eon-ba-paint">
        <span className="eon-ba-swatch" style={{ background: `linear-gradient(90deg, ${paint.stops.map((stop) => `${stop.hex} ${Math.round(stop.at * 100)}%`).join(", ")})` }} />
        <span className="eon-ba-paint-main">
          <span style={{ color: c.text }}>{paint.kind} gradient</span>
          <span className="eon-ba-stops">{paint.stops.map((stop, index) => <CopyHex key={index} c={c} hex={stop.hex} />)}</span>
        </span>
        <Source c={c} paint={paint} where={where} />
      </li>
    );
  }
  if (paint.type !== "solid") {
    return <li className="eon-ba-paint"><span className="eon-ba-swatch is-image" style={{ borderColor: c.border }} /><span className="eon-ba-paint-main" style={{ color: c.text }}>{paint.type === "video" ? "Video" : "Image"} fill</span></li>;
  }
  return (
    <li className="eon-ba-paint">
      <span className="eon-ba-swatch" style={{ background: paint.hex, opacity: paint.opacity, borderColor: c.border }} />
      <span className="eon-ba-paint-main">
        <CopyHex c={c} hex={paint.hex} />
        {paint.opacity < 1 && <span style={{ color: c.muted }}>{pct(paint.opacity)}</span>}
      </span>
      <Source c={c} paint={paint} where={where} />
    </li>
  );
}

const TYPE_LABEL = { FRAME: "Frame", GROUP: "Group", INSTANCE: "Instance", COMPONENT: "Component", TEXT: "Text", RECTANGLE: "Rectangle", ELLIPSE: "Ellipse", VECTOR: "Vector", LINE: "Line", BOOLEAN_OPERATION: "Boolean", SECTION: "Section" };

export function LayerPanel({ c, pick, onClose }) {
  useDesignTokens();
  const layer = pick?.layer;
  return (
    <aside className="eon-ba-panel" aria-label="Layer details" style={{ background: c.panel, borderColor: c.border, color: c.text }}>
      <header>
        <strong><Layers size={14} aria-hidden="true" /> Inspect</strong>
        {layer && <button type="button" className="eon-buttonish eon-icon-button" onClick={onClose} aria-label="Clear the selection" style={{ color: c.muted }}><X size={14} /></button>}
      </header>
      {!layer && (
        <p style={{ color: c.muted }}>
          {pick && !pick.loading && !pick.inspectable
            ? `The ${pick.side} side is a screenshot. Link a Figma frame to inspect it.`
            : "Click anything on either side to see its colors and where they come from."}
        </p>
      )}
      {layer && (
        <>
          <div className="eon-ba-panel-title">
            <span className="eon-ba-side-tag" style={{ background: pick.side === "before" ? c.text : c.brand, color: pick.side === "before" ? c.bg : "#FFFFFF" }}>{pick.side === "before" ? "Before" : "After"}</span>
            <strong title={layer.name}>{layer.name}</strong>
          </div>
          <dl className="eon-ba-facts" style={{ color: c.muted }}>
            <dt>Type</dt><dd style={{ color: c.text }}>{TYPE_LABEL[layer.type] || layer.type}</dd>
            {layer.component && <><dt>Component</dt><dd style={{ color: c.text }}>{layer.component}</dd></>}
            <dt>Size</dt><dd style={{ color: c.text }}>{Math.round(layer.w)} × {Math.round(layer.h)}</dd>
            {layer.radius ? <><dt>Radius</dt><dd style={{ color: c.text }}>{layer.radius}</dd></> : null}
            {layer.opacity != null && <><dt>Opacity</dt><dd style={{ color: c.text }}>{pct(layer.opacity)}</dd></>}
          </dl>
          {layer.text && (
            <section>
              <h4 style={{ color: c.muted }}>Text</h4>
              <p className="eon-ba-type" style={{ color: c.text }}>
                {[layer.text.font, layer.text.weight, layer.text.size && `${layer.text.size}px`, layer.text.lineHeight && `/ ${layer.text.lineHeight}px`].filter(Boolean).join(" ")}
              </p>
              {layer.text.style
                ? <span className="eon-ba-src-tag" style={{ color: c.text, background: c.active }}><Palette size={11} aria-hidden="true" /> {layer.text.style}</span>
                : <span className="eon-ba-src-tag is-warn" style={{ color: c.danger, background: c.dangerSoft }}><AlertTriangle size={11} aria-hidden="true" /> No text style</span>}
            </section>
          )}
          {layer.fills?.length > 0 && (
            <section>
              <h4 style={{ color: c.muted }}>{layer.type === "TEXT" ? "Text color" : "Fill"}</h4>
              <ul>{layer.fills.map((paint, index) => <PaintRow key={index} c={c} paint={paint} where={layer.type === "TEXT" ? "text" : "fill"} />)}</ul>
            </section>
          )}
          {layer.strokes?.length > 0 && (
            <section>
              <h4 style={{ color: c.muted }}>Stroke{layer.strokeWeight ? ` · ${layer.strokeWeight}px` : ""}</h4>
              <ul>{layer.strokes.map((paint, index) => <PaintRow key={index} c={c} paint={paint} where="stroke" />)}</ul>
            </section>
          )}
          {!layer.fills?.length && !layer.strokes?.length && !layer.text && <p style={{ color: c.muted }}>No fills or strokes on this layer.</p>}
        </>
      )}
    </aside>
  );
}
