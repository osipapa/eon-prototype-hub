/* What the hub's full view crops off a prototype on a real phone.

   On a phone the browser's own status bar and toolbar already sit outside the
   page, so the strips a prototype reserves for the mockup's hardware read as
   empty bands. Full view slides them out of view instead. Kept apart from the
   builders so the rule can be read, and tested, on its own. */

// What the mobile mockup's hardware covers, in points: the Dynamic Island strip
// on top and the home indicator below. Prototypes keep clear of them with
// max(59px, env(safe-area-inset-top)) and max(34px, env(safe-area-inset-bottom)).
export const MOBILE_SAFE_AREA = { top: 59, bottom: 34 };

// The stylesheet applies the crop at phone widths only; this mirrors that
// breakpoint (.eon-touch-full-frame / .eon-mirror-frame in index.css), so keep
// the two in step.
const CROP_MAX_WIDTH = 500;

// Every @media block, as a [start, end) range over the source with its query.
// Matching braces forward from the block's own opening brace keeps the walk
// inside the stylesheet, even though the document also holds script.
function mediaBlocks(html) {
  const blocks = [];
  const open = /@media([^{]*)\{/gi;
  let match = open.exec(html);
  while (match) {
    let depth = 1;
    let index = open.lastIndex;
    while (index < html.length && depth > 0) {
      if (html[index] === "{") depth += 1;
      else if (html[index] === "}") depth -= 1;
      index += 1;
    }
    blocks.push({ query: match[1], start: open.lastIndex, end: index });
    match = open.exec(html);
  }
  return blocks;
}

// A query whose every branch waits for a window wider than the crop's own
// breakpoint can never apply where the crop runs, so what it reserves there
// says nothing about the phone.
function tooWideForCrop(query) {
  return query.split(",").every((branch) => [
    ...branch.matchAll(/(?:min-width\s*:|width\s*>=)\s*(\d+(?:\.\d+)?)px/gi),
  ].some((match) => Number(match[1]) > CROP_MAX_WIDTH));
}

// The floor a prototype reserves is not always the one written at the top of
// the file: a media query can redefine the custom property that holds it, and
// then the hub cropped a strip the prototype no longer leaves blank — 47px off
// the top of every screen, in the case this guards against. So a property's
// smallest definition is all the crop may take. A floor written straight into
// a declaration has no such second reading, and still counts as it did.
export function insetCropStyle(html = "") {
  const wide = mediaBlocks(html).filter((block) => tooWideForCrop(block.query));
  const onPhone = (index) => !wide.some((block) => index >= block.start && index < block.end);
  const cropFor = (side, inset) => {
    const floors = [...html.matchAll(new RegExp(
      `(?:(--[a-z0-9-]+)\\s*:\\s*)?max\\(\\s*(\\d+(?:\\.\\d+)?)px\\s*,\\s*(?:calc\\(\\s*)?env\\(\\s*safe-area-inset-${side}`,
      "gi",
    ))].filter((match) => onPhone(match.index));
    const byProperty = new Map();
    floors.forEach(([, property, floor]) => {
      if (property) byProperty.set(property, [...(byProperty.get(property) || []), Number(floor)]);
    });
    // Only a property that reserves the whole strip somewhere is holding it.
    const reserves = [...byProperty.values()].filter((values) => Math.max(...values) >= inset);
    if (reserves.length) return Math.min(inset, ...reserves.map((values) => Math.min(...values)));
    return floors.some(([, , floor]) => Number(floor) >= inset) ? inset : 0;
  };
  return {
    "--crop-top": `${cropFor("top", MOBILE_SAFE_AREA.top)}px`,
    "--crop-bottom": `${cropFor("bottom", MOBILE_SAFE_AREA.bottom)}px`,
  };
}
