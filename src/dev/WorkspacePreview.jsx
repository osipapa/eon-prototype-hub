import { useEffect, useRef, useState } from "react";
import LoadingScreen from "../components/LoadingScreen";
import PrototypeWorkspace from "../features/hub/PrototypeWorkspace";
import FirstRunTutorial from "../features/onboarding/FirstRunTutorial";
import { tagsClaude } from "../../supabase/functions/_shared/mention.js";

// Comparisons live only in memory here, seeded with one before/after pair of
// "Figma frames" (rendered images plus layers), so Inspect has data to show.
const shot = (bg, fg, label, height = 760) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${height}"><rect width="1200" height="${height}" fill="${bg}"/><rect x="80" y="80" width="1040" height="90" rx="20" fill="${fg}" opacity=".35"/><rect x="80" y="220" width="500" height="440" rx="24" fill="${fg}" opacity=".25"/><rect x="620" y="220" width="500" height="200" rx="24" fill="${fg}" opacity=".25"/><text x="600" y="560" font-family="sans-serif" font-size="72" font-weight="700" fill="${fg}" text-anchor="middle">${label}</text></svg>`)}`;
const solid = (hex, extra = {}) => ({ type: "solid", hex, opacity: 1, bound: false, style: null, ...extra });
const frameLayers = (bg, fg, height, tokens) => ({
  width: 1200, height, truncated: false,
  layers: [
    { id: "1:1", name: "Checkout", type: "FRAME", depth: 0, x: 0, y: 0, w: 1200, h: height, fills: [solid(bg, tokens.bg)] },
    { id: "1:2", name: "Header", type: "INSTANCE", component: "Header / Size=Large", depth: 1, x: 80, y: 80, w: 1040, h: 90, radius: 20, fills: [solid(fg, { opacity: 0.35, ...tokens.header })] },
    { id: "1:3", name: "Summary card", type: "FRAME", depth: 1, x: 80, y: 220, w: 500, h: 440, radius: 24, fills: [solid(fg, { opacity: 0.25, ...tokens.card })], strokes: [solid("#C9CED6", { opacity: 0.15 })], strokeWeight: 1 },
    { id: "1:4", name: "Promo card", type: "FRAME", depth: 1, x: 620, y: 220, w: 500, h: 200, radius: 24, fills: [solid(fg, { opacity: 0.25 })] },
    { id: "1:5", name: "Title", type: "TEXT", depth: 1, x: 420, y: 495, w: 360, h: 86, fills: [solid(fg, tokens.title)], text: { font: "DM Sans", size: 72, weight: 700, lineHeight: 86, style: tokens.titleStyle || null } },
    { id: "1:6", name: "Subtitle", type: "TEXT", depth: 1, x: 640, y: 250, w: 300, h: 40, fills: [solid("#FBFBFA", { opacity: 0.64, bound: true })], text: { font: "Funnel Sans", size: 16, weight: 400, lineHeight: 22, style: "Safari/body/regular" } },
  ],
});
function makePreviewComparisonStore() {
  const listeners = new Set();
  const now = new Date().toISOString();
  const figmaRender = (image, height) => ({ kind: "figma", image, width: 1200, height, scale: 2, name: "Checkout", node_id: "1:1", file_key: "preview", fetched_at: now });
  const beforeImage = shot("#E1E3E6", "#0B0D10", "Before");
  const afterImage = shot("#F5D2EC", "#A30FB8", "After", 900);
  let rows = [{
    id: "cmp-1", team_id: "preview-team", title: "Checkout header refresh",
    before_kind: "figma", before_url: "https://www.figma.com/design/preview/Checkout?node-id=1-1",
    after_kind: "figma", after_url: "https://www.figma.com/design/preview/Checkout?node-id=2-1",
    before_render: figmaRender(beforeImage, 760), after_render: figmaRender(afterImage, 900),
    before_layers: frameLayers("#E1E3E6", "#0B0D10", 760, { bg: { style: "Surface/Sunken" }, header: { style: "Neutral/Bold" }, title: { style: "Text/Default" }, titleStyle: "Display/Large" }),
    after_layers: frameLayers("#F5D2EC", "#A30FB8", 900, { bg: { bound: true }, header: { style: "Brand/Bold" }, card: { bound: true }, title: {} }),
    notes: "Bigger title\nPrimary button moved up", created_by: "preview-user", created_at: now, updated_at: now,
  }];
  const emit = () => listeners.forEach((cb) => cb());
  const visible = ({ before_layers, after_layers, ...row }) => row; // eslint-disable-line no-unused-vars
  return {
    list: async () => [...rows].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map(visible),
    create: async (row) => { const item = { ...row, id: `cmp-${Date.now()}`, created_at: new Date().toISOString(), updated_at: new Date().toISOString() }; rows = [item, ...rows]; emit(); return visible(item); },
    update: async (id, patch) => { rows = rows.map((row) => (row.id === id ? { ...row, ...patch, updated_at: new Date().toISOString() } : row)); emit(); return visible(rows.find((row) => row.id === id)); },
    remove: async (id) => { rows = rows.filter((row) => row.id !== id); emit(); },
    subscribe: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    uploadImage: async (file) => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("That image couldn't be read."));
      reader.readAsDataURL(file);
    }),
    removeFile: async () => {},
    layers: async (id, side) => rows.find((row) => row.id === id)?.[`${side}_layers`] || null,
    // Stands in for the figma function: already connected, and any frame link
    // "renders" as the sample frame.
    figma: async (action) => {
      if (action === "status") return { configured: true, connected: true, handle: "Mate" };
      if (action === "render") return { render: figmaRender(shot("#DDE7F7", "#1D4ED8", "Figma"), 760), layers: frameLayers("#DDE7F7", "#1D4ED8", 760, { header: { style: "Info/Bold" } }) };
      throw new Error("Connecting Figma isn't available in the preview.");
    },
  };
}
const previewComparisonStore = makePreviewComparisonStore();

// A small clickable flow, so the preview can exercise interaction mirroring.
export const CHECKOUT_DEMO = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{margin:0;font:15px/1.45 system-ui,sans-serif;background:#0b0b0c;color:#fafafa}
.screen{display:none;padding:28px 22px}.screen.on{display:block;animation:screen-in .28s cubic-bezier(.2,.8,.2,1)}
@keyframes screen-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
h1{margin:0 0 6px;font-size:24px}p{margin:0 0 18px;color:#a1a1aa}
button{min-height:48px;padding:0 20px;border:0;border-radius:12px;background:#e8e8e8;color:#141414;font:inherit;font-weight:600}
input{box-sizing:border-box;width:100%;min-height:48px;margin:0 0 14px;padding:0 14px;border:1px solid #333;border-radius:12px;background:#161616;color:inherit;font:inherit;font-size:16px}
.list{height:240px;margin:0 0 16px;overflow:auto;border:1px solid #333;border-radius:12px}.list div{padding:14px 16px;border-bottom:1px solid #222}
</style></head><body>
<section class="screen on" id="plan"><h1>Checkout</h1><p>Pick a plan and continue.</p><button onclick="go('details')">Continue</button></section>
<section class="screen" id="details"><h1>Your details</h1><p>Where should the receipt go?</p><input aria-label="Email" placeholder="you@example.com">
<div class="list">${Array.from({ length: 14 }, (_, index) => `<div>Saved card ${index + 1}</div>`).join("")}</div><button onclick="go('paid')">Pay $24.00</button></section>
<section class="screen" id="paid"><h1>Paid</h1><p>Receipt sent.</p><button onclick="go('plan')">Start over</button></section>
<script>function go(id){document.querySelectorAll(".screen").forEach(function(s){s.classList.toggle("on",s.id===id);});}</script>
<template data-eon-animation="screen-in" data-name="Step enter" data-trigger="Each checkout step opens" data-duration="280ms" data-easing="cubic-bezier(.2, .8, .2, 1)" data-reduced-motion="Appears without moving">
  <style>
    .card{width:220px;padding:22px;border-radius:16px;background:#161616;color:#fafafa;font:600 15px system-ui;animation:screen-in .28s cubic-bezier(.2,.8,.2,1) both}
    @keyframes screen-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
  </style>
  <div class="card">Your details</div>
</template>
<template data-eon-animation="paid-check" data-name="Paid check" data-trigger="Payment succeeds" data-duration="420ms" data-easing="ease-out" data-reduced-motion="Shows the check fully drawn">
  <style>
    svg{width:88px;height:88px}circle{fill:#1f3a2a}path{fill:none;stroke:#8fe0a8;stroke-width:6;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:60;stroke-dashoffset:60;animation:draw .42s ease-out .1s forwards}
    @keyframes draw{to{stroke-dashoffset:0}}
  </style>
  <svg viewBox="0 0 88 88" aria-hidden="true"><circle cx="44" cy="44" r="44"/><path d="M26 45l12 12 24-26"/></svg>
</template>
</body></html>`;

// A popup that walks through steps by swapping the text of the same nodes, so
// the preview can check that a pin stays with the step it was placed on.
export const STEPPED_POPUP_DEMO = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.45 system-ui,sans-serif;background:#0b0b0c;color:#fafafa}
.card{box-sizing:border-box;width:min(360px,calc(100vw - 32px));padding:24px;border:1px solid #2a2a2e;border-radius:20px;background:#161618}
h2{margin:0 0 6px;font-size:20px}p{margin:0 0 20px;color:#a1a1aa}
.row{display:flex;gap:10px;justify-content:flex-end}
button{min-height:44px;padding:0 18px;border:0;border-radius:12px;background:#e8e8e8;color:#141414;font:inherit;font-weight:600}
button.ghost{background:transparent;color:#a1a1aa}
</style></head><body>
<div class="overlay"><div class="card" role="dialog" aria-labelledby="popup-title">
<h2 id="popup-title">Add a payment method</h2><p id="popup-body">Pick how you want to pay for this trip.</p>
<div class="row"><button class="ghost" id="popup-back" onclick="step(-1)">Back</button><button id="popup-next" onclick="step(1)">Continue</button></div>
</div></div>
<script>var steps=[["Add a payment method","Pick how you want to pay for this trip."],["Confirm your card","We'll place a temporary hold of $1."],["You're all set","Your card is saved for next time."]],at=0;
function step(by){at=Math.max(0,Math.min(steps.length-1,at+by));document.getElementById("popup-title").textContent=steps[at][0];document.getElementById("popup-body").textContent=steps[at][1];}
/* Preview only: the sandbox keeps the hub out of this page, so a message
   stands in for dragging over text. { demoSelect: { id, from, to } } */
addEventListener("message",function(e){var m=e.data&&e.data.demoSelect;if(!m)return;var n=document.getElementById(m.id).firstChild,r=document.createRange();r.setStart(n,m.from);r.setEnd(n,m.to);var s=getSelection();s.removeAllRanges();s.addRange(r);dispatchEvent(new MouseEvent("mouseup",{bubbles:true,clientX:400,clientY:400}));});</script>
</body></html>`;

// Stands in for the linear-issue edge function, so status sections render.
const PREVIEW_ISSUES = {
  // The description ends the way a real ticket did: an empty heading and an
  // empty bullet. That once sent the Linear card into an endless loop.
  "DES-706": {
    title: "Rate your trip", state: { name: "In Review", color: "#4CB782", type: "started" },
    description: "## Problem\n\nRenters skip the review after a trip.\n\n## Solution\n\n* Ask once, right after drop-off\n* One tap to rate\n\n## \n\n* ",
  },
  "DES-712": { title: "Checkout concept", state: { name: "In Progress", color: "#F2C94C", type: "started" } },
};
const loadPreviewIssue = (identifier) => new Promise((resolve) => {
  window.setTimeout(() => {
    const issue = PREVIEW_ISSUES[identifier];
    resolve(issue ? { identifier, updatedAt: new Date().toISOString(), description: "", labels: [], ...issue } : null);
  }, 250);
});

export const initialProjects = [
  {
    id: "preview-dashboard",
    slug: "dashboard",
    title: "Customer dashboard",
    group_name: "Core product",
    status: "In review",
    controls: [
      { key: "plan", label: "Plan", options: ["free", "pro"] },
      { key: "state", label: "State", options: ["default", "empty", "loading"] },
    ],
    defaults: { plan: "pro", state: "default" },
    issue_id: "",
    issue_url: "",
    notes: "Validate the empty and loading states with Product before handoff.",
    sort_order: 0,
  },
  {
    id: "preview-signin",
    slug: "signin",
    title: "Sign in",
    group_name: "Core product",
    status: "Handoff",
    controls: [{ key: "state", label: "State", options: ["default", "error", "loading"] }],
    defaults: { state: "default" },
    issue_id: "",
    issue_url: "https://linear.app/eon/issue/DES-706/rate-your-trip",
    notes: "",
    sort_order: 1,
  },
  {
    id: "preview-checkout",
    slug: "checkout-concept",
    title: "Checkout concept",
    group_name: "Growth experiments",
    status: "In review",
    prototype_html: CHECKOUT_DEMO,
    issue_url: "https://linear.app/eon/issue/DES-712/checkout-concept",
    // Three controls, one deliberately long, so the preview exercises the
    // collapsed state control inside a bar that wraps.
    controls: [
      { key: "page", label: "Page", options: ["listing", "car-settings"] },
      { key: "state", label: "State", options: [
        "trip-details", "free-slots", "last-free", "first-paid", "mixed",
        "duplicate", "at-limit", "declined", "sent",
      ] },
      { key: "tab", label: "Tab", options: ["calendar", "settings", "settings-error"] },
    ],
    defaults: { page: "car-settings", state: "mixed", tab: "calendar" },
    issue_id: "",
    notes: "",
    sort_order: 2,
  },
  {
    id: "preview-popup",
    slug: "stepped-popup",
    title: "Payment popup",
    group_name: "Growth experiments",
    status: "In review",
    prototype_html: STEPPED_POPUP_DEMO,
    issue_id: "",
    issue_url: "",
    notes: "",
    sort_order: 3,
  },
];

const initialComments = [
  {
    id: "comment-1",
    project_id: "preview-dashboard",
    author_id: "teammate-1",
    body: "The hierarchy is much clearer. Can we verify the mobile table state before approval?",
    created_at: new Date(Date.now() - 48 * 60 * 1000).toISOString(),
    author: { id: "teammate-1", full_name: "Alex Chen", email: "alex@example.com" },
  },
  {
    id: "comment-2",
    project_id: "preview-dashboard",
    author_id: "preview-user",
    body: "Yes. I'll add the narrow viewport to this review pass.",
    created_at: new Date(Date.now() - 19 * 60 * 1000).toISOString(),
    author: { id: "preview-user", full_name: "Mate", email: "mate@example.com" },
  },
  {
    id: "comment-anchored",
    project_id: "preview-dashboard",
    author_id: "teammate-1",
    body: "This table needs more breathing room above it.",
    // Placed against the preview's default canvas state (laptop / dark / pro).
    anchor: {
      selector: "main", rel_x: 0.5, rel_y: 0.55, x_pct: 60, y_pct: 55,
      viewport: "laptop", args: { plan: "pro", state: "default" }, theme: "dark",
    },
    created_at: new Date(Date.now() - 12 * 60 * 1000).toISOString(),
    author: { id: "teammate-1", full_name: "Alex Chen", email: "alex@example.com" },
    reactions: [
      { emoji: "👍", profile_id: "teammate-2" },
      { emoji: "👍", profile_id: "preview-user" },
      { emoji: "🔥", profile_id: "teammate-2" },
      { emoji: "✅", profile_id: "preview-user" },
    ],
  },
  // What Claude leaves through the hub connector: a reply under the comment.
  {
    id: "comment-reply",
    project_id: "preview-dashboard",
    author_id: "preview-user",
    body: "Added 24px. That table had less breathing room than a damn clown car.",
    anchor: { reply_to: "comment-anchored", via: "claude" },
    created_at: new Date(Date.now() - 4 * 60 * 1000).toISOString(),
    author: { id: "preview-user", full_name: "Mate", email: "mate@example.com" },
  },
  {
    id: "comment-anchored-mobile",
    project_id: "preview-dashboard",
    author_id: "teammate-2",
    body: "Canceled rows read as disabled. Can we soften this pill?",
    // Pinned to the Hooli table row in the mobile layout. Clicking this
    // comment exercises the jump's state restore across viewport + theme.
    anchor: {
      selector: "div:nth-of-type(1) > div:nth-of-type(1) > main:nth-of-type(1) > div:nth-of-type(3) > table:nth-of-type(1) > tbody:nth-of-type(1) > tr:nth-of-type(5)",
      rel_x: 0.5, rel_y: 0.5, x_pct: 50, y_pct: 90,
      viewport: "mobile", args: { plan: "pro", state: "default" }, theme: "dark",
    },
    reactions: [{ emoji: "⏳", profile_id: "preview-user" }],
    created_at: new Date(Date.now() - 9 * 60 * 1000).toISOString(),
    author: { id: "teammate-2", full_name: "Priya Nair", email: "priya@example.com" },
  },
  // Two pins on the popup's one title node, each placed on a different step.
  // Only the pin for the step on screen shows.
  ...[["Add a payment method", "Should this say \"Choose\" instead of \"Add\"?"], ["Confirm your card", "Mention the hold amount in the title?"]].map(([title, body], index) => ({
    id: `comment-popup-step-${index + 1}`,
    project_id: "preview-popup",
    author_id: "teammate-1",
    body,
    anchor: {
      selector: "div:nth-of-type(1) > div:nth-of-type(1) > h2:nth-of-type(1)", text: title, heading: title,
      rel_x: 0.5, rel_y: 0.5, x_pct: 50, y_pct: 45,
      viewport: "laptop", args: {}, theme: "dark",
    },
    created_at: new Date(Date.now() - (8 - index) * 60 * 1000).toISOString(),
    author: { id: "teammate-1", full_name: "Alex Chen", email: "alex@example.com" },
  })),
  {
    id: "comment-resolved",
    project_id: "preview-dashboard",
    author_id: "preview-user",
    body: "The logo was fuzzy on Retina displays. I swapped the asset.",
    resolved_at: new Date(Date.now() - 30 * 60 * 1000).toISOString(),
    resolved_by: "teammate-1",
    created_at: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
    author: { id: "preview-user", full_name: "Mate", email: "mate@example.com" },
  },
  {
    id: "comment-3",
    project_id: "preview-dashboard",
    author_id: "teammate-2",
    body: "Here's the overflow I hit at 360px:",
    // Inline so the preview renders without network or a seeded storage object.
    image_url: "data:image/svg+xml;utf8," + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#2B2F36"/><rect x="16" y="16" width="180" height="18" rx="4" fill="#5B6472"/><rect x="16" y="48" width="288" height="10" rx="3" fill="#414852"/><rect x="16" y="68" width="240" height="10" rx="3" fill="#414852"/><rect x="16" y="112" width="120" height="34" rx="8" fill="#7C5CFF"/></svg>`),
    created_at: new Date(Date.now() - 6 * 60 * 1000).toISOString(),
    author: { id: "teammate-2", full_name: "Priya Nair", email: "priya@example.com" },
  },
];

const initialActivity = [
  { id: "act-1", project_id: "preview-dashboard", project_title: "Customer dashboard", actor_id: "teammate-1", actor_name: "Alex Chen", action: "uploaded_html", detail: {}, created_at: new Date(Date.now() - 52 * 60 * 1000).toISOString() },
  { id: "act-2", project_id: "preview-dashboard", project_title: "Customer dashboard", actor_id: "teammate-1", actor_name: "Alex Chen", action: "status_changed", detail: { from: "Backlog", to: "In review" }, created_at: new Date(Date.now() - 40 * 60 * 1000).toISOString() },
  { id: "act-3", project_id: "preview-dashboard", project_title: "Customer dashboard", actor_id: "preview-user", actor_name: "Mate", action: "edited_notes", detail: {}, created_at: new Date(Date.now() - 22 * 60 * 1000).toISOString() },
  { id: "act-4", project_id: "preview-dashboard", project_title: "Customer dashboard", actor_id: "teammate-2", actor_name: "Priya Nair", action: "updated_html", detail: null, created_at: new Date(Date.now() - 8 * 60 * 1000).toISOString() },
];

export default function WorkspacePreview() {
  const tutorialParams = new URLSearchParams(window.location.search);
  // ?workspace-preview&loading opens the QA view of the app loading screen.
  if (tutorialParams.has("loading")) return <LoadingScreen>Loading prototypes…</LoadingScreen>;
  const [projects, setProjects] = useState(initialProjects);
  const [comments, setComments] = useState(initialComments);
  // Stands in for the claude-tag edge function.
  const [claudeRuns, setClaudeRuns] = useState({});
  const askClaude = (id) => setClaudeRuns((runs) => ({ ...runs, [id]: Object.keys(runs).length ? { state: "queued" } : { state: "started", url: "#" } }));
  // The real workspace gets this from the media library; seeding it here lets
  // the preview exercise the mobile mockup.
  const [assets, setAssets] = useState({
    iPhone: "https://cdn.prod.website-files.com/663a718629c975b39d9e15fa/6a90931064d7dc0b26811064_iPhone%2017%20Pro%20-%20Deep%20Blue%20-%20Portrait.png",
    "Model-Y": "https://cdn.prod.website-files.com/663a718629c975b39d9e15fa/6ab2c01dfd68dc2efa29b489_tesla-modelY-2026-grey-dark-front-1280x720.webp",
    "tesla-logo": "https://cdn.prod.website-files.com/663a718629c975b39d9e15fa/68769781d3ab1aefe8ec85f6_tesla-logo-dark.avif",
    "tesla-models": "https://cdn.prod.website-files.com/663a718629c975b39d9e15fa/68d2e3b895888fe9ebd8810a_tesla-model3-2024-grey-light-side-2560x1440.webp",
  });
  const [activity] = useState(initialActivity);
  const [toasts, setToasts] = useState([
    { toastId: "t1", actor_name: "Priya Nair", action: "updated_html", detail: null, project_title: "Customer dashboard" },
  ]);
  const coViewers = [
    { id: "teammate-1", name: "Alex Chen", email: "alex@example.com", project_id: "preview-dashboard" },
    { id: "teammate-2", name: "Priya Nair", email: "priya@example.com", project_id: "preview-dashboard" },
  ];
  const [activeId, setActiveId] = useState(initialProjects[0].id);
  const [tutorialOpen, setTutorialOpen] = useState(() => tutorialParams.get("tutorial") === "1");

  const patchProject = (id, patch) => {
    setProjects((items) => items.map((item) => item.id === id ? { ...item, ...patch } : item));
  };

  // The "server": what Supabase holds, which can run ahead of what this hub
  // has heard (a missed realtime event). Seeded lazily from the preview rows.
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const serverRef = useRef({});
  const serverRow = (id) => {
    if (!serverRef.current[id]) {
      const row = projectsRef.current.find((item) => item.id === id);
      serverRef.current[id] = { prototype_html: row?.prototype_html ?? null, html_version: row?.html_version ?? 0 };
    }
    return serverRef.current[id];
  };
  // Stand-in for Hub's guarded publish: same compare-and-swap on html_version.
  const publishHtml = async (id, html, baseVersion) => {
    const current = serverRow(id);
    if (current.html_version !== baseVersion) return { conflict: true };
    serverRef.current[id] = { prototype_html: html, html_version: baseVersion + 1 };
    // Like Supabase at its worst: the realtime echo lands before the response.
    setProjects((items) => items.map((item) => (item.id === id ? { ...item, ...serverRef.current[id] } : item)));
    await new Promise((resolve) => { window.setTimeout(resolve, 250); });
    return { version: baseVersion + 1 };
  };
  // Stand-in for Hub's onFetchHtml: read the server copy and catch the hub up.
  const fetchHtml = async (id) => {
    const row = serverRow(id);
    setProjects((items) => items.map((item) => (item.id === id ? { ...item, ...row } : item)));
    return { id, ...row };
  };

  // Dev only: simulate a teammate's save, to exercise the linked-file guard.
  // { missed: true } skips telling the hub, like a dropped realtime event.
  useEffect(() => {
    window.__eonPreviewTeammateSave = (slug, { missed = false } = {}) => {
      const item = projectsRef.current.find((row) => row.slug === slug);
      if (!item) return;
      const current = serverRow(item.id);
      serverRef.current[item.id] = {
        prototype_html: `${current.prototype_html || ""}\n<!-- teammate edit -->`,
        html_version: current.html_version + 1,
      };
      if (!missed) setProjects((items) => items.map((row) => (row.id === item.id ? { ...row, ...serverRef.current[item.id] } : row)));
    };
    return () => { delete window.__eonPreviewTeammateSave; };
  }, []);

  return (
    <>
      <PrototypeWorkspace
        projects={projects}
        assets={assets}
        comments={comments}
        activity={activity}
        mirrorTransport="local"
        loadLinearIssue={loadPreviewIssue}
        coViewers={coViewers}
        toasts={toasts}
        onDismissToast={(toastId) => setToasts((items) => items.filter((item) => item.toastId !== toastId))}
        isAdmin
        profile={{ id: "preview-user", team_id: "preview-team", full_name: "Mate", role: "admin" }}
        userEmail="mate@example.com"
        activeId={activeId}
        onSelectStory={(project) => setActiveId(project?.id)}
        onPatchProject={patchProject}
        onPublishHtml={publishHtml}
        onFetchHtml={fetchHtml}
        onSetAsset={(key, url) => setAssets((current) => ({ ...current, [key]: url }))}
        onDeleteAsset={(key) => setAssets((current) => {
          const next = { ...current };
          delete next[key];
          return next;
        })}
        onNewProject={async () => {}}
        onDeleteProject={(id) => setProjects((items) => items.filter((item) => item.id !== id))}
        initialView={tutorialParams.has("media") ? "media" : tutorialParams.has("compare") ? "compare" : "stories"}
        comparisonStore={previewComparisonStore}
        onReorder={(orderedIds, groupById = {}) => setProjects((items) => orderedIds.map((id, index) => {
          const item = items.find((project) => project.id === id);
          return { ...item, sort_order: index, group_name: groupById[id] ?? item.group_name };
        }))}
        onCreateComment={async (projectId, body, imageUrl = null, anchor = null) => {
          const id = `preview-${Date.now()}`;
          if (tagsClaude(body)) askClaude(id);
          setComments((items) => [...items, {
            id,
            project_id: projectId,
            author_id: "preview-user",
            body,
            image_url: imageUrl,
            anchor,
            created_at: new Date().toISOString(),
            author: { id: "preview-user", full_name: "Mate", email: "mate@example.com" },
          }]);
        }}
        onEditComment={async (commentId, body) => {
          setComments((items) => items.map((item) => item.id === commentId ? { ...item, body } : item));
        }}
        onDeleteComment={async (commentId) => {
          setComments((items) => items.filter((item) => item.id !== commentId));
        }}
        onResolveComment={async (commentId, resolved) => {
          setComments((items) => items.map((item) => item.id === commentId
            ? { ...item, resolved_at: resolved ? new Date().toISOString() : null, resolved_by: resolved ? "preview-user" : null }
            : item));
        }}
        onToggleReaction={async (commentId, emoji) => {
          setComments((items) => items.map((item) => {
            if (item.id !== commentId) return item;
            const mine = (item.reactions || []).some((r) => r.profile_id === "preview-user" && r.emoji === emoji);
            return {
              ...item,
              reactions: mine
                ? (item.reactions || []).filter((r) => !(r.profile_id === "preview-user" && r.emoji === emoji))
                : [...(item.reactions || []), { emoji, profile_id: "preview-user" }],
            };
          }));
        }}
        claudeRuns={claudeRuns}
        onAskClaude={askClaude}
        onOpenDesign={() => {}}
        onOpenPrompts={() => {}}
        onOpenTracking={() => {}}
        onOpenAdmin={() => {}}
        onSignOut={() => {}}
      />
      {tutorialOpen && <FirstRunTutorial isQa onExit={() => setTutorialOpen(false)} />}
    </>
  );
}
