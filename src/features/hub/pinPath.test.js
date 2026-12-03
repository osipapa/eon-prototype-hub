import { assertEquals } from "jsr:@std/assert@1";
import { searchPath } from "./pinPath.js";

const click = (name, score = 0.3) => ({ kind: "click", selector: name, name, score });
// A prototype as a map: the clicks that lead somewhere, joined by ">", to what
// can be clicked there. `at` is where the pin is.
const prototype = (pages, at, tries = []) => (steps) => {
  const here = steps.map((step) => step.name).join(">");
  tries.push(here);
  return Promise.resolve({ found: here === at, options: pages[here] || [] });
};
const names = (path) => path && path.steps.map((step) => step.name);

Deno.test("a pin that is there from the start needs no clicks", async () => {
  assertEquals(names(await searchPath(prototype({}, ""))), []);
});

Deno.test("the likeliest click goes first", async () => {
  const tries = [];
  const pages = { "": [click("Log out"), click("Buy credits", 1), click("Invite")] };
  assertEquals(names(await searchPath(prototype(pages, "Buy credits", tries), [], { frames: 1 })), ["Buy credits"]);
  assertEquals(tries, ["", "Buy credits"]);
});

Deno.test("a pin two clicks in is found through what the first click brought up", async () => {
  const pages = { "": [click("Help"), click("Continue")], Continue: [click("Help"), click("Pay")] };
  assertEquals(names(await searchPath(prototype(pages, "Continue>Pay"))), ["Continue", "Pay"]);
});

Deno.test("the last recorded taps are tried before anything else, shortest first", async () => {
  const tries = [];
  const trail = [click("Open menu"), click("Settings"), click("Save")];
  const path = await searchPath(prototype({ "": [click("Help")] }, "Settings>Save", tries), trail, { frames: 1 });
  assertEquals(names(path), ["Settings", "Save"]);
  assertEquals(tries, ["", "Save", "Settings>Save"]);
});

Deno.test("a look-alike is the answer only when nothing better turns up", async () => {
  const pages = { "": [click("Status", 0.5), click("Team")] };
  const looks = (at) => (steps) => {
    const here = steps.map((step) => step.name).join(">");
    return Promise.resolve({ found: here === at, guess: here === "Status", options: pages[here] || [] });
  };
  assertEquals(await searchPath(looks("nowhere")).then((path) => [names(path), path.guess]), [["Status"], true]);
  assertEquals(await searchPath(looks("Team"), [], { frames: 1 }).then((path) => [names(path), path.guess]), [["Team"], undefined]);
});

Deno.test("gives up on a pin that is gone, and when asked to stop", async () => {
  const endless = (steps) => Promise.resolve({ found: false, options: [click(`Next ${steps.length}`), click(`More ${steps.length}`)] });
  assertEquals(await searchPath(endless, [], { tries: 6 }), null);
  assertEquals(await searchPath(endless, [], { signal: AbortSignal.abort() }), null);
});

Deno.test("a copy that fails to answer doesn't stop the search", async () => {
  const pages = { "": [click("Broken", 0.9), click("Works")] };
  const attempt = prototype(pages, "Works");
  assertEquals(names(await searchPath((steps) => (steps[0]?.name === "Broken" ? Promise.resolve(null) : attempt(steps)))), ["Works"]);
});
