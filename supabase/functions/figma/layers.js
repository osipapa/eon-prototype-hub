// Pure helpers for the figma function: reading Figma links, and turning a
// Figma node tree into the flat layer list the hub's inspector hit-tests.
// Plain JS so Deno (the function) and Node (tests) both run it.

// https://www.figma.com/design/<key>/<name>?node-id=12-34 → { fileKey, nodeId: "12:34" }.
// Branch links (/design/<key>/branch/<branchKey>/…) read the branch.
export function parseFigmaUrl(value) {
  let url;
  try { url = new URL(String(value || "").trim()); } catch { return null; }
  if (!/^([\w-]+\.)?figma\.com$/.test(url.hostname)) return null;
  const match = url.pathname.match(/^\/(design|file|proto)\/([A-Za-z0-9]+)(?:\/branch\/([A-Za-z0-9]+))?/);
  if (!match) return null;
  const raw = url.searchParams.get("node-id") || url.searchParams.get("starting-point-node-id");
  if (!raw) return { fileKey: match[3] || match[2], nodeId: null };
  const nodeId = decodeURIComponent(raw).replace("-", ":");
  if (!/^[A-Za-z0-9]+:[A-Za-z0-9]+$/.test(nodeId)) return null;
  return { fileKey: match[3] || match[2], nodeId };
}

const channel = (value) => Math.round(Math.max(0, Math.min(1, value ?? 0)) * 255).toString(16).padStart(2, "0");
export const toHex = (color) => `#${channel(color.r)}${channel(color.g)}${channel(color.b)}`.toUpperCase();
const round = (value) => Math.round(value * 100) / 100;

// One paint (fill or stroke) as the inspector shows it.
function paint(raw, styleName) {
  if (!raw || raw.visible === false) return null;
  const opacity = round((raw.opacity ?? 1) * (raw.color?.a ?? 1));
  const bound = Boolean(raw.boundVariables?.color);
  if (raw.type === "SOLID") return { type: "solid", hex: toHex(raw.color), opacity, bound, style: styleName || null };
  if (raw.type?.startsWith("GRADIENT_")) {
    return {
      type: "gradient", kind: raw.type.slice(9).toLowerCase(), opacity,
      stops: (raw.gradientStops || []).map((stop) => ({ hex: toHex(stop.color), opacity: round(stop.color?.a ?? 1), at: round(stop.position) })),
      bound: (raw.gradientStops || []).some((stop) => stop.boundVariables?.color), style: styleName || null,
    };
  }
  if (raw.type === "IMAGE" || raw.type === "VIDEO") return { type: raw.type.toLowerCase(), opacity, bound: false, style: styleName || null };
  return null;
}

// The component an instance comes from: "Button / Size=Large, State=Hover".
function componentName(node, components, componentSets) {
  if (node.type !== "INSTANCE" || !node.componentId) return null;
  const component = components?.[node.componentId];
  if (!component) return null;
  const set = component.componentSetId ? componentSets?.[component.componentSetId] : null;
  return set ? `${set.name} / ${component.name}` : component.name;
}

const MAX_LAYERS = 4000;

// Flattens the frame at `document` into layers positioned relative to the
// frame's top-left, in frame pixels. Order is paint order (parents first), and
// depth lets the inspector pick the innermost layer under the pointer.
export function extractLayers(document, { styles = {}, components = {}, componentSets = {} } = {}) {
  const root = document?.absoluteBoundingBox;
  if (!root) return { width: 0, height: 0, layers: [], truncated: false };
  const layers = [];
  let truncated = false;
  const styleName = (node, kind) => {
    const id = node.styles?.[kind] || node.styles?.[`${kind}s`];
    return id ? styles[id]?.name || null : null;
  };
  const walk = (node, depth) => {
    if (!node || node.visible === false) return;
    if (layers.length >= MAX_LAYERS) { truncated = true; return; }
    const box = node.absoluteBoundingBox;
    if (box) {
      const fills = (node.fills || []).map((item) => paint(item, styleName(node, "fill"))).filter(Boolean);
      const strokes = (node.strokes || []).map((item) => paint(item, styleName(node, "stroke"))).filter(Boolean);
      const layer = {
        id: node.id, name: node.name, type: node.type, depth,
        x: round(box.x - root.x), y: round(box.y - root.y), w: round(box.width), h: round(box.height),
      };
      if (fills.length) layer.fills = fills;
      if (strokes.length) { layer.strokes = strokes; if (node.strokeWeight) layer.strokeWeight = node.strokeWeight; }
      if (node.cornerRadius) layer.radius = node.cornerRadius;
      if (node.opacity != null && node.opacity < 1) layer.opacity = round(node.opacity);
      const component = componentName(node, components, componentSets);
      if (component) layer.component = component;
      if (node.type === "TEXT" && node.style) {
        layer.text = {
          font: node.style.fontFamily, size: node.style.fontSize, weight: node.style.fontWeight,
          lineHeight: node.style.lineHeightPx ? round(node.style.lineHeightPx) : null,
          style: styleName(node, "text"),
        };
      }
      layers.push(layer);
    }
    for (const child of node.children || []) walk(child, depth + 1);
  };
  walk(document, 0);
  return { width: round(root.width), height: round(root.height), layers, truncated };
}

// Render scale: 2x for crisp frames, 1x for very large ones (Figma caps renders).
export const renderScale = (width, height) => (width * height * 4 <= 30_000_000 ? 2 : 1);
