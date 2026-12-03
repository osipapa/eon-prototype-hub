/* Finds the way back to a pin that isn't on screen when its comment is opened:
   one placed in a popup before taps were recorded, or whose recorded taps no
   longer lead there because the prototype changed.

   It tries clicks in hidden copies of the prototype, so nobody sees the misses.
   Only the path that works is then replayed in the real one. */
import { isBridgeMessage } from "./anchorBridge.js";

const LIMITS = { frames: 5, tries: 24, ms: 8000, depth: 3 };
const SETTLE_MS = 1200;
// Clicks this unlikely aren't worth a copy: the fourth of a kind, far from the pin.
const MIN_RANK = 0.1;

// Best first: the page as it opens, then the last taps before the pin was
// placed, then whatever the page offers. `attempt(steps, sure)` answers whether
// the pin shows after those steps and, if not, what could be clicked from there;
// a sure thing is given longer to appear. Something that only looks like the pin
// is the answer if nothing better turns up soon after. Resolves to { steps,
// guess } or null.
export function searchPath(attempt, trail = [], limits = {}) {
  const { frames, tries, ms, depth, signal } = { ...LIMITS, ...limits };
  const offered = new Set();
  const queue = [{ steps: [], rank: 10 }];
  [...new Set([1, 2, 3, 5, 8, trail.length])]
    .filter((count) => count && count <= trail.length)
    .forEach((count) => queue.push({ steps: trail.slice(-count), rank: 10 - count / 100 }));
  let deadline = Date.now() + ms;
  let running = 0;
  let tried = 0;
  let over = false;
  let guess = null;
  return new Promise((resolve) => {
    const end = (path) => { over = true; resolve(path); };
    const more = () => {
      if (over) return;
      const left = queue.length && tried < tries;
      if (signal?.aborted || Date.now() > deadline || (!left && !running)) { end(signal?.aborted ? null : guess); return; }
      queue.sort((a, b) => b.rank - a.rank);
      while (running < frames && queue.length && tried < tries) {
        const { steps, rank } = queue.shift();
        running += 1;
        tried += 1;
        Promise.resolve(attempt(steps, rank >= 0.6 && steps.length > 0)).then((result) => {
          running -= 1;
          if (over) return;
          if (result?.found) { end({ steps }); return; }
          if (result?.guess && !guess) {
            guess = { steps, guess: true };
            deadline = Math.min(deadline, Date.now() + SETTLE_MS);
          }
          if (steps.length < depth) {
            (result?.options || []).forEach(({ score, ...step }) => {
              // Past the first click, only what that click brought up is new.
              const key = `${step.selector} ${step.name}`;
              if (offered.has(key)) return;
              offered.add(key);
              const rank = score * 0.8 ** steps.length;
              if (rank >= MIN_RANK) queue.push({ steps: [...steps, step], rank });
            });
          }
          more();
        });
      }
    };
    more();
  });
}

// A hidden copy gets clicked at random, so it can't take the keyboard focus or
// send anything anywhere. Its sandbox already blocks popups, dialogs, forms,
// and downloads. Nothing in it animates: a popup is there as soon as it opens.
const GUARD = `<style>*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition-duration:0s!important;transition-delay:0s!important}</style><script>(function(){
var reads=/^(get|head)$/i,ask=window.fetch,x=XMLHttpRequest.prototype,open=x.open,send=x.send;
HTMLElement.prototype.focus=function(){};
navigator.sendBeacon=function(){return true;};
window.fetch=function(url,init){return reads.test((init&&init.method)||(url&&url.method)||"get")?ask.apply(window,arguments):Promise.reject(new TypeError("Off in this copy"));};
x.open=function(method){this.eonReads=reads.test(method);return open.apply(this,arguments);};
x.send=function(){if(this.eonReads)return send.apply(this,arguments);};
})();</script>`;
// Fonts and maps are a download per copy (and a billed map load), and a prototype
// keeps its layout without them.
const EXTRAS = /<link[^>]*(?:fonts\.(?:googleapis|gstatic)|api\.mapbox)\.com[^>]*>|<script[^>]*api\.mapbox\.com[^>]*>\s*<\/script>|@import[^;]*fonts\.googleapis\.com[^;]*;/gi;

export function copyOf(html) {
  const lean = html.replace(EXTRAS, "");
  return /<head[^>]*>/i.test(lean) ? lean.replace(/<head[^>]*>/i, (head) => head + GUARD) : GUARD + lean;
}

function tryInCopy({ html, width, height, target, signal }, steps, sure) {
  return new Promise((resolve) => {
    const frame = document.createElement("iframe");
    const finish = (result) => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      signal.removeEventListener("abort", stop);
      frame.remove();
      resolve(result);
    };
    const stop = () => finish(null);
    const onMessage = (event) => {
      if (!isBridgeMessage(event, frame)) return;
      if (event.data.type === "eon-anchor-ready") frame.contentWindow.postMessage({ eon: 1, type: "eon-pin-seek", steps, target, ms: sure ? 900 : 120 }, "*");
      else if (event.data.type === "eon-pin-seek-result") finish(event.data);
    };
    const timer = setTimeout(stop, 4000 + steps.length * 1500);
    // Loading a second time means a click followed a link out of the prototype.
    let loads = 0;
    frame.addEventListener("load", () => { loads += 1; if (loads > 1) stop(); });
    window.addEventListener("message", onMessage);
    signal.addEventListener("abort", stop);
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    // On screen but invisible: a browser slows frames down once they leave it.
    frame.style.cssText = `position:fixed;left:0;top:0;width:${width}px;height:${height}px;border:0;opacity:0;pointer-events:none;z-index:-1`;
    frame.srcdoc = html;
    document.body.append(frame);
  });
}

// The steps that bring the pin on screen from a fresh load ([] when it is there
// from the start), as { steps, guess }, or null when none were found.
export async function findPath({ html, trail, signal, ...view }) {
  const copies = new AbortController();
  const stop = () => copies.abort();
  signal.addEventListener("abort", stop);
  const copy = { ...view, html: copyOf(html), signal: copies.signal };
  const path = await searchPath((steps, sure) => tryInCopy(copy, steps, sure), trail, { signal });
  signal.removeEventListener("abort", stop);
  stop();
  return path;
}
