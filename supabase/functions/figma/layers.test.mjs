// node --test supabase/functions/figma/layers.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { extractLayers, parseFigmaUrl, renderScale, toHex } from "./layers.js";

test("parses design, proto, and branch links", () => {
  assert.deepEqual(parseFigmaUrl("https://www.figma.com/design/AbC123/My-File?node-id=12-34&t=x"), { fileKey: "AbC123", nodeId: "12:34" });
  assert.deepEqual(parseFigmaUrl("https://figma.com/proto/AbC123/My?starting-point-node-id=5%3A6"), { fileKey: "AbC123", nodeId: "5:6" });
  assert.deepEqual(parseFigmaUrl("https://www.figma.com/design/AbC123/branch/Br9/My?node-id=1-2"), { fileKey: "Br9", nodeId: "1:2" });
  assert.deepEqual(parseFigmaUrl("https://www.figma.com/file/AbC123/My"), { fileKey: "AbC123", nodeId: null });
  assert.equal(parseFigmaUrl("https://evil.com/design/AbC123/x?node-id=1-2"), null);
  assert.equal(parseFigmaUrl("https://www.figma.com/design/AbC123/x?node-id=1-2;drop"), null);
  assert.equal(parseFigmaUrl("not a url"), null);
});

test("hex", () => {
  assert.equal(toHex({ r: 1, g: 0, b: 0.5 }), "#FF0080");
  assert.equal(toHex({ r: 0.0431, g: 0.051, b: 0.0627 }), "#0B0D10");
});

test("flattens a frame relative to its origin, with styles, variables, components", () => {
  const document = {
    id: "1:1", name: "Screen", type: "FRAME", absoluteBoundingBox: { x: 100, y: 200, width: 390, height: 844 },
    fills: [{ type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 } }],
    children: [
      { id: "1:2", name: "Hidden", type: "RECTANGLE", visible: false, absoluteBoundingBox: { x: 100, y: 200, width: 10, height: 10 } },
      {
        id: "1:3", name: "CTA", type: "INSTANCE", componentId: "C1", absoluteBoundingBox: { x: 116, y: 900, width: 358, height: 48 },
        fills: [{ type: "SOLID", color: { r: 0.639, g: 0.059, b: 0.722, a: 1 }, boundVariables: { color: { type: "VARIABLE_ALIAS", id: "V1" } } }],
        styles: { fill: "S1" }, cornerRadius: 16,
        children: [{
          id: "1:4", name: "Label", type: "TEXT", absoluteBoundingBox: { x: 150, y: 912, width: 80, height: 24 },
          fills: [{ type: "SOLID", color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 0.5 }],
          style: { fontFamily: "DM Sans", fontSize: 16, fontWeight: 600, lineHeightPx: 24 }, styles: { text: "T1" },
        }],
      },
    ],
  };
  const out = extractLayers(document, {
    styles: { S1: { name: "Brand/Bold" }, T1: { name: "Body/Strong" } },
    components: { C1: { name: "Size=Large", componentSetId: "CS1" } },
    componentSets: { CS1: { name: "Button" } },
  });
  assert.equal(out.width, 390);
  assert.equal(out.layers.length, 3);
  assert.deepEqual(out.layers.map((l) => l.name), ["Screen", "CTA", "Label"]);
  const cta = out.layers[1];
  assert.deepEqual([cta.x, cta.y, cta.depth], [16, 700, 1]);
  assert.equal(cta.component, "Button / Size=Large");
  assert.deepEqual(cta.fills[0], { type: "solid", hex: "#A30FB8", opacity: 1, bound: true, style: "Brand/Bold" });
  assert.equal(out.layers[2].fills[0].opacity, 0.5);
  assert.equal(out.layers[2].text.style, "Body/Strong");
});

test("render scale", () => {
  assert.equal(renderScale(390, 844), 2);
  assert.equal(renderScale(4000, 4000), 1);
});
