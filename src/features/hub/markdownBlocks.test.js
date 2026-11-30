import { assertEquals } from "jsr:@std/assert@1";
import { markdownBlocks } from "./markdownBlocks.js";

const types = (text) => markdownBlocks(text).map((block) => block.type);

Deno.test("headings, lists, quotes, code, and paragraphs become blocks", () => {
  const blocks = markdownBlocks("## Problem\n\nOne line\nsame paragraph\n\n* a\n* b\n\n1. x\n2) y\n\n> said\n> twice\n\n```js\nlet a;\n```\nend");
  assertEquals(blocks.map((block) => block.type), ["heading", "paragraph", "bullets", "ordered", "quote", "code", "paragraph"]);
  assertEquals(blocks[0], { type: "heading", level: 2, text: "Problem", at: 0 });
  assertEquals(blocks[1].text, "One line same paragraph");
  assertEquals(blocks[2].items.map((item) => item.text), ["a", "b"]);
  assertEquals(blocks[3].items.map((item) => item.text), ["x", "y"]);
  assertEquals(blocks[4].text, "said twice");
  assertEquals([blocks[5].language, blocks[5].text], ["js", "let a;"]);
});

// The DES-936 description ended "## \n\n* ": this used to loop forever and
// crash the tab with an out-of-memory error.
Deno.test("a heading or list marker with nothing after it is skipped, not looped on", () => {
  assertEquals(types("## Solution\n\nText\n\n## \n\n* "), ["heading", "paragraph"]);
  for (const marker of ["## ", "# \t", "* ", "- ", "+ ", "1. ", "2) ", "  -  "]) {
    assertEquals(types(marker), [], JSON.stringify(marker));
    assertEquals(types(`before\n${marker}\nafter`), ["paragraph", "paragraph"], JSON.stringify(marker));
  }
});

Deno.test("an empty marker between list items splits the list without losing items", () => {
  const blocks = markdownBlocks("* a\n* \n* b");
  assertEquals(blocks.map((block) => block.items.map((item) => item.text)), [["a"], ["b"]]);
});

Deno.test("empty, missing, and Windows-newline descriptions", () => {
  assertEquals(markdownBlocks(""), []);
  assertEquals(markdownBlocks(null), []);
  assertEquals(types("a\r\n\r\n# b\r\n"), ["paragraph", "heading"]);
});

Deno.test("an unclosed code fence runs to the end", () => {
  assertEquals(markdownBlocks("```\nlet a;"), [{ type: "code", language: undefined, text: "let a;", at: 2 }]);
});
