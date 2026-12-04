import { assertEquals } from "jsr:@std/assert@1";
import { insetCropStyle } from "./insetCrop.js";

const crop = (html) => {
  const style = insetCropStyle(html);
  return [style["--crop-top"], style["--crop-bottom"]];
};
// Prototypes are one document, so a rule only means something inside a sheet.
const sheet = (css) => `<!doctype html><html><head><style>${css}</style></head><body></body></html>`;

Deno.test("a prototype that reserves nothing is not cropped", () => {
  assertEquals(crop(sheet(".page { padding-top: 20px }")), ["0px", "0px"]);
});

Deno.test("the strips the mockup covers are cropped away", () => {
  assertEquals(crop(sheet(`
    .page { padding-top: max(59px, env(safe-area-inset-top)); }
    .dock { padding-bottom: max(34px, env(safe-area-inset-bottom)); }
  `)), ["59px", "34px"]);
});

Deno.test("a floor under the mockup's own leaves that side alone", () => {
  assertEquals(crop(sheet(".page { padding-top: max(20px, env(safe-area-inset-top)) }")), ["0px", "0px"]);
});

Deno.test("the compact and calc() spellings count too", () => {
  assertEquals(crop(sheet(`
    :root{--safe-top:max(59px,env(safe-area-inset-top,0px))}
    .dock{padding-bottom:max(34px, calc(env(safe-area-inset-bottom) + 0px))}
  `)), ["59px", "34px"]);
});

// The bug this guards against: the hub cropped 59/34 while the prototype had
// dropped its own reserve to 12px on touch, so 47px of every screen went.
Deno.test("a media query that lowers the reserve lowers the crop", () => {
  assertEquals(crop(sheet(`
    :root {
      --safe-top: max(59px, env(safe-area-inset-top));
      --safe-bottom: max(34px, env(safe-area-inset-bottom));
    }
    @media (pointer: coarse) {
      :root {
        --safe-top: max(12px, env(safe-area-inset-top));
        --safe-bottom: max(12px, env(safe-area-inset-bottom));
      }
    }
  `)), ["12px", "12px"]);
});

Deno.test("a reserve only a wide window sees is not what the phone gets", () => {
  assertEquals(crop(sheet(`
    :root{--safe-top:max(59px,env(safe-area-inset-top,0px));--safe-bottom:max(34px,env(safe-area-inset-bottom,0px))}
    @media(min-width:700px){
      :root{--safe-top:max(24px,env(safe-area-inset-top,0px));--safe-bottom:max(24px,env(safe-area-inset-bottom,0px))}
    }
  `)), ["59px", "34px"]);
});

Deno.test("a narrow breakpoint the phone does meet still counts", () => {
  assertEquals(crop(sheet(`
    :root { --safe-top: max(59px, env(safe-area-inset-top)); }
    @media (min-width: 390px) { :root { --safe-top: max(16px, env(safe-area-inset-top)); } }
  `)), ["16px", "0px"]);
});

Deno.test("a query that reaches the phone through any branch counts", () => {
  assertEquals(crop(sheet(`
    :root { --safe-bottom: max(34px, env(safe-area-inset-bottom)); }
    @media (min-width: 700px), (pointer: coarse) {
      :root { --safe-bottom: max(10px, env(safe-area-inset-bottom)); }
    }
  `)), ["0px", "10px"]);
});

Deno.test("a nested query is read through its outer one", () => {
  assertEquals(crop(sheet(`
    :root { --safe-top: max(59px, env(safe-area-inset-top)); }
    @media (min-width: 700px) {
      .wide { color: red }
      @media (pointer: coarse) { :root { --safe-top: max(8px, env(safe-area-inset-top)); } }
    }
  `)), ["59px", "0px"]);
});

// A sheet's own padding is its own; it says nothing about the screen's reserve.
Deno.test("a smaller floor on another property does not lower the crop", () => {
  assertEquals(crop(sheet(`
    .page { padding-bottom: max(34px, env(safe-area-inset-bottom)); }
    .sheet { --sheet-pad: max(16px, env(safe-area-inset-bottom)); }
  `)), ["0px", "34px"]);
});

Deno.test("a property that never reserves the whole strip is not the reserve", () => {
  assertEquals(crop(sheet(`
    :root { --chip-gap: max(8px, env(safe-area-inset-bottom)); }
    .page { padding-bottom: max(34px, env(safe-area-inset-bottom)); }
  `)), ["0px", "34px"]);
});

Deno.test("a reserve well over the mockup's is still cropped by the mockup's", () => {
  assertEquals(crop(sheet(":root { --gen-top: max(138px, calc(env(safe-area-inset-top) + 79px)); }")), ["59px", "0px"]);
});

Deno.test("empty HTML asks for no crop", () => {
  assertEquals(crop(""), ["0px", "0px"]);
  assertEquals(crop(undefined), ["0px", "0px"]);
});

Deno.test("a plain length on the root lowers the crop too", () => {
  assertEquals(crop(sheet(`
    :root { --safe-top: max(59px, env(safe-area-inset-top)); }
    @media (pointer: coarse) { :root { --safe-top: 12px; } }
  `)), ["12px", "0px"]);
});

Deno.test("a reserve the root drops to the bare inset crops nothing", () => {
  assertEquals(crop(sheet(`
    :root { --safe-bottom: max(34px, env(safe-area-inset-bottom)); }
    @media (pointer: coarse) { :root { --safe-bottom: env(safe-area-inset-bottom, 0px); } }
  `)), ["0px", "0px"]);
});

// One prototype lowers its reserve under html[data-runtime="standalone"] and
// never sets the attribute. A state that may not be on can only say less.
Deno.test("a reserve lowered behind a state the page may not be in is left out", () => {
  assertEquals(crop(sheet(`
    :root{--safe-top:max(59px,env(safe-area-inset-top,0px));--safe-bottom:max(34px,env(safe-area-inset-bottom,0px))}
    @media(max-width:699px){
      html[data-runtime="standalone"]{--safe-top:env(safe-area-inset-top,0px);--safe-bottom:env(safe-area-inset-bottom,0px)}
    }
  `)), ["59px", "34px"]);
});

Deno.test("a negated width query still reaches the phone", () => {
  assertEquals(crop(sheet(`
    :root { --safe-top: max(59px, env(safe-area-inset-top)); }
    @media not all and (min-width: 700px) { :root { --safe-top: 10px; } }
  `)), ["10px", "0px"]);
});

Deno.test("the reserve is read off the root, not off a component", () => {
  assertEquals(crop(sheet(`
    :root { --safe-bottom: max(34px, env(safe-area-inset-bottom)); }
    .sheet { --safe-bottom: 4px; }
  `)), ["0px", "34px"]);
});

// Three prototypes start from the device's own inset and raise it to the
// mockup's at phone size. The crop runs inside that query, so the raise is
// what applies there.
Deno.test("a query that raises the reserve where the crop runs raises the crop", () => {
  assertEquals(crop(sheet(`
    :root{--safe-top:env(safe-area-inset-top,0px);--safe-bottom:env(safe-area-inset-bottom,0px)}
    @media(max-width:600px){
      :root{--safe-top:max(59px,env(safe-area-inset-top,0px));--safe-bottom:max(34px,env(safe-area-inset-bottom,0px))}
    }
  `)), ["59px", "34px"]);
});

Deno.test("a raise the phone may miss is not counted on", () => {
  assertEquals(crop(sheet(`
    :root { --safe-top: 10px; }
    @media (min-width: 430px) { :root { --safe-top: max(59px, env(safe-area-inset-top)); } }
  `)), ["10px", "0px"]);
});
