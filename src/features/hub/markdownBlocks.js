/* Splits a Linear issue description into blocks for the hub's Linear card:
   headings, lists, quotes, code, and paragraphs. Pure, so it is tested
   without React. `at` is the line index after the block: a stable React key. */
const startsBlock = (line) => /^(#{1,6})\s+|^\s*[-*+]\s+|^\s*\d+[.)]\s+|^\s*>\s?|^\s*```/.test(line);
// (\S.*): the text has to start with something visible, so "* \t" is an empty marker too.
const BULLET = /^\s*[-*+]\s+(\S.*)/;
const ORDERED = /^\s*\d+[.)]\s+(\S.*)/;

function listItems(lines, from, pattern) {
  const items = [];
  let index = from;
  while (index < lines.length) {
    const item = lines[index].match(pattern);
    if (!item) break;
    items.push({ text: item[1], at: index });
    index += 1;
  }
  return { items, index };
}

export function markdownBlocks(value) {
  const lines = String(value || "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) { index += 1; continue; }

    const fence = line.match(/^\s*```\s*([^\s]*)/);
    if (fence) {
      const code = [];
      index += 1;
      while (index < lines.length && !/^\s*```/.test(lines[index])) code.push(lines[index++]);
      if (index < lines.length) index += 1;
      blocks.push({ type: "code", language: fence[1] || undefined, text: code.join("\n"), at: index });
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(\S.*)/);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2], at: index });
      index += 1;
      continue;
    }

    if (BULLET.test(line) || ORDERED.test(line)) {
      const type = BULLET.test(line) ? "bullets" : "ordered";
      const list = listItems(lines, index, type === "bullets" ? BULLET : ORDERED);
      index = list.index;
      blocks.push({ type, items: list.items, at: index });
      continue;
    }

    if (/^\s*>/.test(line)) {
      const quote = [];
      while (index < lines.length && /^\s*>/.test(lines[index])) quote.push(lines[index++].replace(/^\s*>\s?/, ""));
      blocks.push({ type: "quote", text: quote.join(" "), at: index });
      continue;
    }

    const paragraph = [];
    while (index < lines.length && lines[index].trim() && !startsBlock(lines[index])) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    // A marker with nothing after it ("## ", "* ", "1. ") looks like the start
    // of a block, so the paragraph leaves it alone, yet no branch above takes
    // it. Step over it: left in place, this loop never ends and the tab runs
    // out of memory.
    if (!paragraph.length) { index += 1; continue; }
    blocks.push({ type: "paragraph", text: paragraph.join(" "), at: index });
  }

  return blocks;
}
