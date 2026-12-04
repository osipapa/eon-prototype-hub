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

const branches = (query) => query.split(",").filter((branch) => !/\bnot\b/i.test(branch));
const conditions = (branch) => [...branch.matchAll(/\(([^)]*)\)/g)].map((match) => match[1].trim());

// A query whose every branch waits for a window wider than the crop's own
// breakpoint can never apply where the crop runs, so what it reserves there
// says nothing about the phone. `not` turns the test around, so leave those in.
function neverOnPhone(query) {
  const reachable = branches(query);
  return reachable.length > 0 && reachable.every((branch) => [
    ...branch.matchAll(/(?:min-width\s*:|width\s*>=)\s*(\d+(?:\.\d+)?)px/gi),
  ].some((match) => Number(match[1]) > CROP_MAX_WIDTH));
}

// A query that holds wherever the crop runs. Full view only crops a phone, so
// a coarse pointer and a width under the breakpoint are given; a min-width is
// not, since phones come narrower than most of them.
function alwaysOnPhone(query) {
  return branches(query).some((branch) => {
    const parts = conditions(branch);
    return parts.length > 0 && parts.every((condition) => {
      const width = condition.match(/^(?:max-width\s*:|width\s*<=)\s*(\d+(?:\.\d+)?)px$/i);
      if (width) return Number(width[1]) >= CROP_MAX_WIDTH;
      return /^pointer\s*:\s*coarse$/i.test(condition) || /^hover\s*:\s*none$/i.test(condition);
    });
  });
}

// The selector a declaration sits under, read back from the brace that opens
// its block: whatever follows the rule before it, the at-rule around it, or
// the <style> tag the sheet opens with.
function selectorFor(html, index) {
  const open = html.lastIndexOf("{", index);
  if (open < 0) return "";
  const start = Math.max(
    html.lastIndexOf("}", open),
    html.lastIndexOf("{", open - 1),
    html.lastIndexOf(";", open),
    html.lastIndexOf(">", open),
  );
  return html.slice(start + 1, open).replace(/\/\*[\s\S]*?\*\//g, "").trim();
}

// A page's own reserve is set on the root. A declaration behind a state that
// may never be on — html[data-runtime="standalone"] in one prototype, where
// nothing ever sets the attribute — can only say less than the root does.
const ROOT_SELECTOR = /^(?::root|html|body|\*)$/;
const onRoot = (selector) => selector.split(",").every((part) => ROOT_SELECTOR.test(part.trim()));

const floorPattern = (side, flags) => new RegExp(
  `max\\(\\s*(\\d+(?:\\.\\d+)?)px\\s*,\\s*(?:calc\\(\\s*)?env\\(\\s*safe-area-inset-${side}`,
  flags,
);

// What a value leaves blank: a max() floor over the inset, or a plain length.
// Anything else the crop can't read, and reading it as nothing only costs a
// band — reading it as more than it is costs content.
function floorOf(value, side) {
  const floor = value.match(floorPattern(side, "i"));
  if (floor) return Number(floor[1]);
  const length = value.trim().match(/^(\d+(?:\.\d+)?)px$/);
  return length ? Number(length[1]) : 0;
}

// The floor a prototype reserves is not always the one written at the top of
// the file: media queries move it either way. One prototype starts at the
// device's own inset and raises it to the mockup's at phone size; another
// started at the mockup's and dropped it to 12px on touch, which the hub read
// as 59px and cut 47px off the top of every screen.
//
// So where the root holds the reserve in a custom property, follow that
// property down the document: a query that holds wherever the crop runs
// settles the value, and one that merely might lowers it if it is smaller.
export function insetCropStyle(html = "") {
  const blocks = mediaBlocks(html);
  const around = (index) => blocks.filter((block) => index >= block.start && index < block.end);
  const scopeOf = (match) => {
    const enclosing = around(match.index);
    return {
      reachable: !enclosing.some((block) => neverOnPhone(block.query)),
      settles: enclosing.every((block) => alwaysOnPhone(block.query)),
    };
  };
  const rootDeclarations = (pattern) => [...html.matchAll(pattern)]
    .filter((match) => onRoot(selectorFor(html, match.index)))
    .map((match) => ({ match, ...scopeOf(match) }))
    .filter((declaration) => declaration.reachable);

  const cropFor = (side, inset) => {
    // The properties the root sets to the whole strip somewhere: one of them
    // is this side's reserve.
    const held = new Set(rootDeclarations(new RegExp(`(--[a-z0-9-]+)\\s*:\\s*${floorPattern(side, "").source}`, "gi"))
      .filter(({ match }) => Number(match[2]) >= inset)
      .map(({ match }) => match[1]));
    const floors = [...held].map((property) => {
      let settled = 0;
      let perhaps = [];
      rootDeclarations(new RegExp(`${property}\\s*:\\s*([^;}]*)`, "gi")).forEach(({ match, settles }) => {
        const floor = floorOf(match[1], side);
        if (settles) { settled = floor; perhaps = []; } else perhaps.push(floor);
      });
      return Math.min(settled, ...perhaps);
    });
    if (floors.length) return Math.min(inset, ...floors);
    // No property holds it: any floor deep in the page will do, as before.
    return [...html.matchAll(floorPattern(side, "gi"))]
      .some((match) => Number(match[1]) >= inset && !around(match.index).some((block) => neverOnPhone(block.query)))
      ? inset : 0;
  };
  return {
    "--crop-top": `${cropFor("top", MOBILE_SAFE_AREA.top)}px`,
    "--crop-bottom": `${cropFor("bottom", MOBILE_SAFE_AREA.bottom)}px`,
  };
}
