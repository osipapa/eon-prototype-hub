import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fetchLinearIssue, uploadCommentImage, MAX_COMMENT_IMAGE_BYTES } from "@/lib/data";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FigmaIcon, LinearIcon } from "@/components/BrandIcons";
import DesignHubSwitcher from "@/components/DesignHubSwitcher";
import { HubChangelogDialog, useHubChangelog } from "@/components/HubChangelog";
import HubSidebarFooter from "@/components/HubSidebarFooter";
import LiquidSegmentedControl from "@/components/LiquidSegmentedControl";
import AssetsList, { assetsSummary } from "./AssetsPanel";
import ComparisonView, { liveComparisonStore, useComparisons } from "./ComparisonView";
import { extractAnimations } from "./animations";
import { stageDevice } from "./DeviceStage";
import ProfileIcon from "@/components/ProfileIcon";
import PeekSegmented from "@/components/PeekSegmented";
import SidebarResizeHandle, { useResizableSidebar } from "@/components/SidebarResizeHandle";
import { Liquid } from "liquid-gooey";
import {
  AlertCircle, Archive, ArchiveRestore, ArrowDown, ArrowUp, Camera, Check, ChevronDown, ChevronLeft, Circle, Copy,
  Download, ExternalLink, FolderInput, History, ImagePlus, LayoutGrid, Loader2,
  Pin, Maximize2, Minimize2, MessageSquare, Minus, Monitor, Laptop, Columns2,
  Menu, MoreHorizontal, Package, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Pencil, Plus, Search, Send, SlidersHorizontal, Smartphone, SmilePlus, Square, SquareCheck, SquareMinus,
  Tablet, Trash2, Upload, X,
} from "lucide-react";
import {
  HUB, PROTOTYPE_SANDBOX, VIEWPORTS, currentArgs,
  effectiveStory, insetCropStyle, menuShadow, parsePrototypeConfig, renderStory, stateCombos, tabsStyle,
} from "./prototypes";
import {
  LinearCard, MediaManager,
  UploadPanel,
} from "./PrototypeHub";
import { buildSetupPrompt } from "./setupPrompt";
import CanvasPane from "./CanvasPane";
import SplitDropZones, { startPrototypeDrag } from "./SplitDropZones";
import { buildSections, mergeStatusCache, readStatusCache } from "./statusGroups";
import PhoneMirrorButton from "./PhoneMirror";
import { fullViewUrl } from "@/lib/mirror";
import PrototypeSwitcher, { SHORTCUT_MOD, rememberRecent } from "./PrototypeSwitcher";
import { isForeignChange, reconnectPlan } from "./fileSyncGuard";
import {
  anchorMatchesState, anchorPoint, anchorStateLabel, anchorTarget, injectAnchorBridge, injectFullViewExit, isBridgeMessage, suggestionBody, threadComments, trailOf,
} from "./anchorBridge";
import { findPath } from "./pinPath";
import { splitTags, tagBeingTyped, tagsClaude } from "../../../supabase/functions/_shared/mention.js";
import {
  ensureReadPermission, ensureWritePermission, forgetFileLink, pickHtmlFile, recallFileLink,
  rememberFileLink, supportsFileLink, watchFile, writeFileText,
} from "@/lib/localFile";
import { useSystemTheme } from "@/lib/systemTheme";
import { copyText, useStoredState } from "@/lib/uiState";
import { htmlNeeded, htmlPending } from "@/lib/projectHtml";

const VP_ICON = { desktop: Monitor, laptop: Laptop, tablet: Tablet, mobile: Smartphone };

// Mouse or trackpad. Touch screens get tap wording, and Return starts a new
// line there because a phone keyboard has no Shift+Return.
const hasFinePointer = () => window.matchMedia?.("(hover: hover) and (pointer: fine)").matches ?? true;

const VIEWPORT_BY_PROTOTYPE = "eon-viewport-by-prototype";
function readViewportMemory() {
  try { return JSON.parse(window.localStorage.getItem(VIEWPORT_BY_PROTOTYPE) || "{}"); }
  catch { return {}; }
}

export function linearIdentifier(project) {
  return project?.issue_url?.match(/\/issue\/([A-Za-z][A-Za-z0-9]*-\d+)/i)?.[1] || project?.issue_id || null;
}

function linearTeamKey(issue, identifier) {
  return issue?.team?.key?.toUpperCase()
    || String(identifier || "").split("-")[0]?.toUpperCase()
    || "";
}

function linearConnectionState(issue, identifier, c) {
  const team = linearTeamKey(issue, identifier);
  // No linked issue is a normal state, not an error: stay quiet about it.
  if (!identifier) return { kind: "none", label: "No Linear issue", color: c.muted };
  if (issue?.state) {
    return {
      kind: "connected",
      label: `${issue.state.name}${team ? ` · ${team}` : ""}`,
      color: issue.state.color || c.text,
    };
  }
  if (issue === undefined) {
    return {
      kind: "loading",
      label: `Connecting Linear${team ? ` · ${team}` : ""}`,
      color: c.muted,
    };
  }
  return {
    kind: "error",
    label: `Linear unavailable${team ? ` · ${team}` : ""}`,
    color: c.danger,
  };
}

// What a pane that isn't the active one shows: the prototype as it renders
// (stored or declared states, a live-linked file), its state, and its HTML.
function usePaneModel(project, { localHtml, linkedId, liveArgs, theme, media }) {
  const live = Boolean(project && localHtml != null && linkedId === project.id);
  const story = useMemo(
    () => (project ? effectiveStory(live ? { ...project, prototype_html: localHtml } : project) : null),
    [project, live, localHtml],
  );
  const override = story ? liveArgs[story.id] : undefined;
  const args = useMemo(() => (story ? currentArgs(story, override) : {}), [story, override]);
  const html = useMemo(
    () => (story ? injectAnchorBridge(renderStory(story, theme, media, args)) : ""),
    [story, theme, media, args],
  );
  return story ? { story, args, html } : null;
}

const flipSide = (side) => (side === "left" ? "right" : "left");

// Put a prototype on one side of the split. `first` is the pane that comes
// first in the page: a new pane mounts where it is seen, and a pane already on
// screen never moves in the page (that would reload its frame), so only a
// swap leaves the page order and the screen order apart.
function placePane(current, side, id) {
  const next = { ...current, [side]: id };
  return { ...next, first: next.left };
}

// Where a prototype's states come from, as the setup prompt explains it.
function controlSourceOf(project, effective) {
  if (project?.controls?.length) return "stored project controls (these override embedded eon-config controls)";
  return effective?.controls?.length ? "embedded eon-config" : "none";
}

export default function PrototypeWorkspace({
  projects, assets = {}, comments = [], activity = [], coViewers = [],
  toasts = [], onDismissToast, isAdmin, profile, userEmail,
  activeId, onSelectStory,
  onPatchProject, onPublishHtml, onFetchHtml, onNeedHtml, onSetAsset, onDeleteAsset, onNewProject, onDeleteProject, onReorder, initialView = "stories", comparisonStore,
  onCreateComment, onResolveComment, onEditComment, onDeleteComment, onToggleReaction, claudeRuns, onAskClaude, onOpenDesign, onOpenPrompts, onOpenTracking, onOpenAdmin, onSignOut,
  saveState = "idle", onRetrySave, loadError, onRetryLoad,
  mirrorTransport = "supabase", loadLinearIssue = fetchLinearIssue,
}) {
  const hubTheme = useSystemTheme();
  const [protoTheme, setProtoTheme] = useStoredState("eon-prototype-theme", "dark");
  const [view, setView] = useState(initialView);
  // A first visit from a phone starts on the phone frame: a laptop frame
  // shrunk to fit a phone is too small to read.
  const [viewport, setViewportState] = useStoredState("eon-viewport", window.matchMedia("(max-width: 680px)").matches ? "mobile" : "laptop");
  // Every viewport change is remembered for the prototype on screen, so each
  // one reopens in the frame it was last looked at in.
  const storyIdRef = useRef(null);
  const setViewport = useCallback((next) => {
    setViewportState(next);
    if (!storyIdRef.current) return;
    try {
      window.localStorage.setItem(VIEWPORT_BY_PROTOTYPE, JSON.stringify({ ...readViewportMemory(), [storyIdRef.current]: next }));
    } catch { /* Storage can be unavailable; the global choice still applies. */ }
  }, [setViewportState]);
  const [layout, setLayout] = useStoredState("eon-layout", "single");
  const [gridBy, setGridBy] = useState("states");
  const [query, setQuery] = useState("");
  // "auto" is the default surface of the prototype's theme, so a prototype never
  // opens on a colour it was not designed against. Picking a swatch pins it;
  // picking the default hands it back, so it keeps following the theme.
  const defaultCanvasBg = HUB[protoTheme].bg;
  const [storedCanvasBg, setStoredCanvasBg] = useStoredState("eon-canvas", "auto");
  const canvasBg = storedCanvasBg === "auto" ? defaultCanvasBg : storedCanvasBg;
  const setCanvasBg = useCallback((next) => setStoredCanvasBg(next === defaultCanvasBg ? "auto" : next), [defaultCanvasBg, setStoredCanvasBg]);
  const [liveArgs, setLiveArgs] = useState({});
  const [showUpload, setShowUpload] = useState(false);
  const [dragId, setDragId] = useState(null);
  const [dropTargetId, setDropTargetId] = useState(null);
  const [renamingId, setRenamingId] = useState(null);
  const [renamingGroup, setRenamingGroup] = useState(null);
  const [storyMenuId, setStoryMenuId] = useState(null);
  const [editLinear, setEditLinear] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [linearByProject, setLinearByProject] = useState({});
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [showNewDialog, setShowNewDialog] = useState(false);
  const [errorToasts, setErrorToasts] = useState([]);
  const changelog = useHubChangelog();
  const sidebarResize = useResizableSidebar("eon-sidebar-width");
  const inspectorResize = useResizableSidebar(
    "eon-review-sidebar-width",
    { initial: 380, min: 320, max: 560, edge: "left" },
  );
  const [navOpen, setNavOpen] = useState(() => window.innerWidth > 900);
  // Desktop only: a collapsed sidebar leaves the canvas and waits at the left
  // edge, where hovering slides it back over the canvas.
  const [navCollapsedValue, setNavCollapsedValue] = useStoredState("eon-sidebar-collapsed", "open");
  const [groupBy, setGroupBy] = useStoredState("eon-sidebar-group-by", "status");
  // Desktop: the context panel can be collapsed too, and the choice is remembered.
  // Comparisons: listed in the sidebar, shown in the main area.
  const comparisonSource = comparisonStore || liveComparisonStore;
  const comparisons = useComparisons(comparisonSource, view === "compare");
  const [comparisonId, setComparisonId] = useState(null);
  const [newComparisonRequest, setNewComparisonRequest] = useState(0);
  const activeComparisonId = comparisons.items.some((item) => item.id === comparisonId) ? comparisonId : comparisons.items[0]?.id || null;
  const [inspectorCollapsedValue, setInspectorCollapsedValue] = useStoredState("eon-inspector-collapsed", "open");
  const inspectorCollapsedRef = useRef(inspectorCollapsedValue === "collapsed");
  inspectorCollapsedRef.current = inspectorCollapsedValue === "collapsed";
  const [inspectorOpen, setInspectorOpen] = useState(() => window.innerWidth > 1180 && inspectorCollapsedValue !== "collapsed");
  // Split view: which prototype sits on each side. The active pane is the one
  // showing the prototype in the address bar. Sides are stored, not derived,
  // because the router updates the address in a transition: a pane switch is
  // only a navigation, and nothing on screen moves while it lands.
  const [panes, setPanes] = useState(null); // { left: id, right: id, first: id }
  const [paneDragId, setPaneDragId] = useState(null);
  const [activeScale, setActiveScale] = useState(1);
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [splitDragging, setSplitDragging] = useState(false);
  // The prototype a pane switch is moving to. Leaving a pane for the other one
  // is not a new visit, so it keeps full view and the shared device.
  const paneSwitchRef = useRef(null);
  // The active pane being closed: the split stays until the address bar has
  // moved to the other prototype, so its frame never reloads.
  const closingPaneRef = useRef(null);
  const [inspectorTab, setInspectorTab] = useState("comments");
  // Which context row is unfurled. One at a time keeps the panel a list.
  const [openContextRow, setOpenContextRow] = useState(null);
  // Full view keeps the prototype and drops the chrome. The panels are still
  // there; they slide back in when the pointer reaches an edge.
  const [focusMode, setFocusMode] = useState(false);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [touchFull, setTouchFull] = useState(false);
  const touchFullRef = useRef(null);
  const [peek, setPeek] = useState(null); // "nav" | "inspector" | null
  const [reviewLocationKey, setReviewLocationKey] = useState(() => window.location.hash);
  const [linkedCommentId, setLinkedCommentId] = useState(null);
  const [breakpoints, setBreakpoints] = useState({ navDrawer: false, inspectorDrawer: false, noCompare: false, compactControls: false });
  const [anchorMode, setAnchorMode] = useState(false);
  const [pendingAnchor, setPendingAnchor] = useState(null);
  // Text selected in the prototype outside pin mode: offers "Suggest copy".
  const [textSelection, setTextSelection] = useState(null);
  const [ringOpen, setRingOpen] = useState(false);
  const [pinWriteOpen, setPinWriteOpen] = useState(false);
  const [anchorRects, setAnchorRects] = useState({});
  const [anchorScroll, setAnchorScroll] = useState({ x: 0, y: 0 });
  const [activeAnchorId, setActiveAnchorId] = useState(null);
  // A reveal the frame hasn't answered yet. One that is still loading, or about to
  // remount into the pin's canvas state, gets it once it says "ready".
  const pendingRevealRef = useRef(null);
  // The reveal under way: a pin that isn't on screen takes a few rounds.
  const revealRef = useRef(null);
  // Bumped per prototype to remount its frame for a clean replay.
  const [frameReload, setFrameReload] = useState({});
  // A comment whose spot is being looked for, or ({ lost }) wasn't found.
  const [seeking, setSeeking] = useState(null);
  const seekRef = useRef(null);
  const foundPaths = useRef(new Map());
  const frameRef = useRef(null);
  const seenStorageKey = `eon-review-seen:${profile?.id || "anonymous"}`;
  const [seenComments, setSeenComments] = useState(() => readStoredJson(seenStorageKey));
  // Live local file link: one at a time, tied to the prototype it was linked
  // from. File handles last for the current session and cannot survive a reload.
  const [fileLink, setFileLink] = useState(null); // {handle, name, projectId, baseVersion, lastModified, lastSyncAt}
  const [autoPublish, setAutoPublish] = useState(true);
  const [localHtml, setLocalHtml] = useState(null);
  const [fileLinkError, setFileLinkError] = useState("");
  // A handle kept from a previous session. Reconnecting needs a click, because
  // the browser only regrants file access inside a user gesture.
  const [rememberedLink, setRememberedLink] = useState(null);
  // What the live link is doing right now, so the Source row can say so.
  const [fileSync, setFileSync] = useState(null); // { phase: "syncing"|"synced"|"local"|"conflict", at }
  const publishTimerRef = useRef(0);
  const pendingPublishRef = useRef(null);
  const autoPublishRef = useRef(autoPublish);
  autoPublishRef.current = autoPublish;
  const publishHtmlRef = useRef(onPublishHtml);
  publishHtmlRef.current = onPublishHtml;
  const readyStoryIdRef = useRef(null);
  const fetchHtmlRef = useRef(onFetchHtml);
  fetchHtmlRef.current = onFetchHtml;
  const fileLinkRef = useRef(null);
  fileLinkRef.current = fileLink;
  const fileSyncRef = useRef(null);
  fileSyncRef.current = fileSync;
  // Versions this browser published, so their realtime echoes never conflict.
  const ownVersionsRef = useRef(new Set());
  // Publishes still awaiting a response; conflicts aren't judged meanwhile.
  const publishingRef = useRef(0);
  const compareRef = useRef(null);
  const newDialogReturnFocusRef = useRef(null);
  const [statusCache, setStatusCache] = useState(readStatusCache);

  const c = HUB[hubTheme];
  const wantedStory = projects.find((item) => item.id === activeId)
    || projects.find((item) => !item.archived_at) || projects[0];
  // A prototype's HTML loads when it's opened. Switching waits for it and keeps
  // showing the current one meanwhile: the device, the states and the linked
  // file all read their setup from that HTML when the open prototype changes.
  if (wantedStory && !htmlPending(wantedStory)) readyStoryIdRef.current = wantedStory.id;
  const story = (htmlPending(wantedStory) && projects.find((item) => item.id === readyStoryIdRef.current))
    || wantedStory;
  const storyPending = htmlPending(story);
  storyIdRef.current = story?.id || null;
  const media = assets;
  const navCollapsed = navCollapsedValue === "collapsed" && !breakpoints.navDrawer;
  const setNavCollapsed = (collapsed) => setNavCollapsedValue(collapsed ? "collapsed" : "open");
  const leftProject = panes ? projects.find((item) => item.id === panes.left) : null;
  const rightProject = panes ? projects.find((item) => item.id === panes.right) : null;
  // Split view needs the room of a desktop; narrower screens keep one pane.
  const splitOpen = Boolean(story && leftProject && rightProject && leftProject.id !== rightProject.id && !breakpoints.noCompare);
  const activeSide = !splitOpen ? null
    : panes.left === story.id ? "left"
    : panes.right === story.id ? "right"
    : null;
  const otherProject = activeSide === "left" ? rightProject : activeSide === "right" ? leftProject : null;

  useEffect(() => {
    // Only the moment a panel *becomes* a drawer should close it. Reacting to
    // every resize would slam the drawer shut as mobile browser chrome moves.
    const wasDrawer = { nav: false, inspector: false };
    const update = () => {
      const navDrawer = window.matchMedia("(max-width: 900px)").matches;
      const inspectorDrawer = window.matchMedia("(max-width: 1180px)").matches;
      setBreakpoints({
        navDrawer,
        inspectorDrawer,
        noCompare: window.matchMedia("(max-width: 899px)").matches,
        compactControls: window.matchMedia("(max-width: 680px)").matches,
      });
      if (!navDrawer) setNavOpen(true);
      else if (!wasDrawer.nav) setNavOpen(false);
      if (!inspectorDrawer) { if (!inspectorCollapsedRef.current) setInspectorOpen(true); }
      else if (!wasDrawer.inspector) setInspectorOpen(false);
      wasDrawer.nav = navDrawer;
      wasDrawer.inspector = inspectorDrawer;
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  // While the linked prototype is active, render straight from the local file
  // (every editor save shows instantly, publish toggle or not).
  const isLiveLinked = Boolean(fileLink && localHtml != null && fileLink.projectId === story?.id);
  const sourceHtml = isLiveLinked ? localHtml : story?.prototype_html;
  const cfg = useMemo(() => parsePrototypeConfig(sourceHtml), [sourceHtml]);
  const effStory = useMemo(() => {
    if (!story) return story;
    const controls = story.controls?.length ? story.controls : (cfg.controls || []);
    return {
      ...story,
      ...(isLiveLinked ? { prototype_html: localHtml } : {}),
      controls,
      defaults: { ...(cfg.defaults || {}), ...(story.defaults || {}) },
    };
  }, [story, cfg, isLiveLinked, localHtml]);
  const isBuiltIn = ["signin", "dashboard"].includes(story?.slug);
  const setupControlSource = controlSourceOf(story, effStory);
  const args = useMemo(
    () => (effStory ? currentArgs(effStory, liveArgs[effStory.id]) : {}),
    [effStory, liveArgs],
  );
  useEffect(() => {
    if (!story?.id || storyPending) return;
    // Both panes share the device, so while split view is open (or a pane is
    // handing over to the other one) the device only changes when asked.
    if (splitOpen || paneSwitchRef.current === story.id) return;
    const phone = window.matchMedia("(max-width: 680px)").matches;
    const next = readViewportMemory()[story.id] || (phone ? null : cfg.viewport);
    if (VIEWPORTS[next]) setViewportState(next);
  }, [story?.id, storyPending]);
  // Ask for the HTML of whatever is on screen that isn't loaded or is behind
  // the server. The hub sends one request per prototype, so every render can ask.
  useEffect(() => {
    [wantedStory, splitOpen && leftProject, splitOpen && rightProject].forEach((item) => {
      if (item && htmlNeeded(item)) onNeedHtml?.(item.id);
    });
  });

  const vp = VIEWPORTS[viewport];
  const html = useMemo(
    () => (effStory ? injectAnchorBridge(renderStory(effStory, protoTheme, media, args)) : ""),
    [effStory, args, protoTheme, media],
  );
  // A pane that isn't active renders exactly like the active one would, so
  // making it active later leaves its frame untouched instead of reloading it.
  const paneRender = { localHtml, linkedId: fileLink?.projectId, liveArgs, theme: protoTheme, media };
  const leftModel = usePaneModel(splitOpen && leftProject.id !== story.id ? leftProject : null, paneRender);
  const rightModel = usePaneModel(splitOpen && rightProject.id !== story.id ? rightProject : null, paneRender);

  const unreadByProject = useMemo(() => {
    const counts = {};
    comments.forEach((comment) => {
      if (comment.author_id === profile?.id) return;
      if (new Date(comment.created_at).getTime() > Number(seenComments[comment.project_id] || 0)) {
        counts[comment.project_id] = (counts[comment.project_id] || 0) + 1;
      }
    });
    return counts;
  }, [comments, profile?.id, seenComments]);

  const commentCountByProject = useMemo(() => comments.reduce((counts, comment) => {
    counts[comment.project_id] = (counts[comment.project_id] || 0) + 1;
    return counts;
  }, {}), [comments]);

  const linearProjectKey = useMemo(
    () => projects.map((item) => `${item.id}:${linearIdentifier(item) || ""}`).join("|"),
    [projects],
  );

  const sections = useMemo(() => buildSections(projects, {
    by: groupBy === "groups" ? "groups" : "status",
    query,
    issuesByProject: linearByProject,
    statusCache,
    identifierFor: linearIdentifier,
  }), [projects, query, groupBy, linearByProject, statusCache]);
  const allGroups = useMemo(
    () => [...new Set(projects.map((item) => item.group_name || "General"))],
    [projects],
  );

  useEffect(() => {
    const next = mergeStatusCache(statusCache, projects, linearByProject, linearIdentifier);
    if (next !== statusCache) setStatusCache(next);
  }, [linearByProject]);

  const storyComments = useMemo(
    () => threadComments(comments.filter((comment) => comment.project_id === story?.id)),
    [comments, story?.id],
  );

  const storyActivity = useMemo(
    () => activity.filter((item) => item.project_id === story?.id),
    [activity, story?.id],
  );

  /* ---- Anchored comments: pins on the prototype canvas ---- */

  // Open anchored comments get stable numbers in thread order; the canvas
  // shows the subset placed in the state currently on screen.
  const anchoredPins = useMemo(() => {
    let number = 0;
    return storyComments
      .filter((comment) => comment.anchor && !comment.resolved_at)
      .map((comment) => ({ comment, number: ++number }));
  }, [storyComments]);
  const pinNumberById = useMemo(
    () => Object.fromEntries(anchoredPins.map(({ comment, number }) => [comment.id, number])),
    [anchoredPins],
  );
  const visiblePins = useMemo(
    () => anchoredPins.filter(({ comment }) => anchorMatchesState(comment.anchor, viewport, args, protoTheme)),
    [anchoredPins, viewport, args, protoTheme],
  );
  // Each pin is tracked on its own (keyed by comment), so two pins on one node
  // in different steps of a flow don't share a position.
  const watchedTargets = useMemo(() => [
    ...visiblePins.map(({ comment }) => comment.anchor.selector && {
      ...anchorTarget(comment.id, comment.anchor),
      // Its exact text may have been changed since, so near enough will do.
      edited: comment.anchor.version ? comment.anchor.version !== story?.html_version
        : Date.parse(story?.updated_at) > Date.parse(comment.created_at),
    }),
    pendingAnchor?.selector && { ...anchorTarget(PENDING_PIN_KEY, pendingAnchor), placing: true },
  ].filter(Boolean), [visiblePins, pendingAnchor, story?.updated_at, story?.html_version]);
  const postToFrame = (message) => frameRef.current?.contentWindow?.postMessage({ eon: 1, ...message }, "*");
  const pinchZoom = (delta) => setZoom((value) => Math.min(4, Math.max(0.25, +(value * Math.exp(-delta / 240)).toFixed(3))));

  // One listener covers the active frame's pin vocabulary (each pane handles
  // its own pinch zoom). The iframe remounts on state changes, so "ready"
  // re-syncs mode + watched selectors every time.
  useEffect(() => {
    const onMessage = (event) => {
      if (!isBridgeMessage(event, frameRef.current)) return;
      const message = event.data;
      if (message.type === "eon-anchor-ready") {
        postToFrame({ type: "eon-anchor-mode", on: anchorMode });
        postToFrame({ type: "eon-anchor-query", targets: watchedTargets });
        // A page that is only waiting for its HTML has nothing to reveal yet.
        if (pendingRevealRef.current && !canvasRef.current.pending) postToFrame(pendingRevealRef.current);
      } else if (message.type === "eon-anchor-rects") {
        setAnchorRects(message.rects || {});
        setAnchorScroll(message.scroll || { x: 0, y: 0 });
      } else if (message.type === "eon-anchor-cancel") {
        setAnchorMode(false);
      } else if (message.type === "eon-anchor-reload") {
        // The steps start from a fresh page, and this one has been used.
        if (revealRef.current?.id !== message.id || !story) return;
        pendingRevealRef.current = revealRef.current;
        setFrameReload((current) => ({ ...current, [story.id]: (current[story.id] || 0) + 1 }));
      } else if (["eon-anchor-found", "eon-anchor-lost"].includes(message.type)) {
        if (revealRef.current?.id !== message.id) return;
        pendingRevealRef.current = null;
        if (message.type === "eon-anchor-lost") findPin();
        else if (revealRef.current.stage !== "gone") setSeeking(null);
      } else if (message.type === "eon-anchor-click") {
        setPendingAnchor({
          selector: message.selector || null,
          // The variation the pin sits on: the element's text and nearest heading.
          ...(message.selector && typeof message.text === "string"
            ? { text: message.text, heading: typeof message.heading === "string" ? message.heading : "" } : {}),
          ...(message.selector && typeof message.quote === "string" && message.quote ? { quote: message.quote } : {}),
          rel_x: message.rel_x, rel_y: message.rel_y,
          x_pct: message.x_pct, y_pct: message.y_pct,
          doc_x: message.doc_x, doc_y: message.doc_y,
          ...trailOf(message), version: story?.html_version,
          viewport, args, theme: protoTheme,
        });
        setAnchorMode(false);
        setTextSelection(null);
        // The quick-comment ring opens at the pin; "Write…" swaps it for an
        // inline composer in place. Selected text goes straight to the
        // composer, which suggests new copy for it.
        setPinWriteOpen(Boolean(message.quote));
        setRingOpen(!message.quote);
      } else if (message.type === "eon-anchor-select") {
        setTextSelection(message.quote && message.selector && message.rect ? {
          rect: message.rect,
          anchor: {
            selector: message.selector, text: message.text, heading: message.heading || "", quote: message.quote,
            rel_x: message.rel_x, rel_y: message.rel_y,
            x_pct: message.x_pct, y_pct: message.y_pct,
            doc_x: message.doc_x, doc_y: message.doc_y,
            ...trailOf(message), version: story?.html_version,
            viewport, args, theme: protoTheme,
          },
        } : null);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [anchorMode, watchedTargets, viewport, args, protoTheme, story?.id, story?.html_version]);

  // A pane switch hands the pins to a frame that is already loaded and will
  // not say "ready" again, so the new active frame is told directly.
  useEffect(() => { postToFrame({ type: "eon-anchor-mode", on: anchorMode }); }, [anchorMode, story?.id]);
  useEffect(() => { postToFrame({ type: "eon-anchor-query", targets: watchedTargets }); }, [watchedTargets, story?.id]);

  // Placement is a single-view affair; leaving it cancels cleanly.
  const canPlacePin = view === "stories" && layout === "single";
  useEffect(() => { if (!canPlacePin) setAnchorMode(false); }, [canPlacePin]);
  useEffect(() => {
    if (!anchorMode && !ringOpen && !pinWriteOpen) return undefined;
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      setAnchorMode(false);
      if (ringOpen || pinWriteOpen) {
        setRingOpen(false);
        setPinWriteOpen(false);
        setPendingAnchor(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [anchorMode, ringOpen, pinWriteOpen]);

  // Ring choices: post the preset instantly at the pin, or write in place.
  const quickComment = (body, anchor = pendingAnchor) => {
    setRingOpen(false);
    setPinWriteOpen(false);
    setPendingAnchor(null);
    Promise.resolve(onCreateComment(story.id, body, null, anchor)).catch(() => {
      // Keep the pin and fall back to the composer so it can show the posting error.
      setPendingAnchor(anchor);
      setInspectorTab("comments");
      setInspectorOpen(true);
    });
  };
  const writeComment = () => {
    setRingOpen(false);
    setPinWriteOpen(true);
  };
  // A copy suggestion: the pin carries the original text and its replacement.
  const suggestCopy = (suggestion) => {
    const anchor = { ...pendingAnchor, suggestion };
    quickComment(suggestionBody(anchor), anchor);
  };
  // "Change copy" on the ring: suggest new copy for the pinned element's text.
  // Text cut short when it was captured can't be matched, so it stays a note.
  const pinnedText = pendingAnchor?.text && pendingAnchor.text.length < 120 ? pendingAnchor.text : "";
  const suggestForPin = pinnedText && !pendingAnchor.quote ? () => {
    setPendingAnchor((current) => (current ? { ...current, quote: current.text } : current));
    writeComment();
  } : null;
  // "Suggest copy" next to text selected in the prototype.
  const suggestForSelection = () => {
    if (!textSelection) return;
    setPendingAnchor(textSelection.anchor);
    setTextSelection(null);
    writeComment();
  };
  // Once a suggestion is sent or dropped, the prototype lets go of the selection.
  const pendingQuoteRef = useRef(false);
  useEffect(() => {
    if (pendingQuoteRef.current && !pendingAnchor?.quote) postToFrame({ type: "eon-anchor-deselect" });
    pendingQuoteRef.current = Boolean(pendingAnchor?.quote);
  }, [pendingAnchor]);
  const cancelRing = () => {
    setRingOpen(false);
    setPinWriteOpen(false);
    setPendingAnchor(null);
  };

  // A pending pin describes one exact canvas state; changing state discards it.
  useEffect(() => {
    setPendingAnchor((current) =>
      current && !anchorMatchesState(current, viewport, args, protoTheme) ? null : current);
    setTextSelection(null);
  }, [viewport, args, protoTheme]);
  useEffect(() => {
    setPendingAnchor(null);
    setTextSelection(null);
    setActiveAnchorId(null);
    setAnchorMode(false);
    setAnchorRects({});
    setAnchorScroll({ x: 0, y: 0 });
    pendingRevealRef.current = null;
    revealRef.current = null;
    seekRef.current?.abort();
    setSeeking(null);
  }, [story?.id]);
  useEffect(() => () => seekRef.current?.abort(), []);

  // Restore the exact canvas state a pin was placed in, then scroll the
  // prototype so the pinned spot is actually on screen.
  const jumpToAnchor = (comment) => {
    const anchor = comment.anchor;
    if (!anchor) return;
    setLayout("single");
    if (VIEWPORTS[anchor.viewport]) setViewport(anchor.viewport);
    if (["light", "dark"].includes(anchor.theme)) setProtoTheme(anchor.theme);
    if (anchor.args && story) setLiveArgs((current) => ({ ...current, [story.id]: { ...current[story.id], ...anchor.args } }));
    setActiveAnchorId(comment.id);
    seekRef.current?.abort();
    setSeeking(null);
    const reveal = {
      type: "eon-anchor-reveal", ...anchorTarget(comment.id, anchor), id: comment.id, doc_x: anchor.doc_x, doc_y: anchor.doc_y,
      // The taps that opened what the pin sits on (a popup, a sheet, a step).
      ...(anchor.trail ? { steps: anchor.trail } : {}),
    };
    revealRef.current = reveal;
    // Theme and argument changes remount the iframe because its key includes both,
    // and the state grid has no frame until single view mounts one. Wait for the
    // new frame's "ready" before revealing. Otherwise post now, or once a new
    // viewport has laid out, since that can change what is visible.
    const willRemount = layout !== "single"
      || (anchor.theme && anchor.theme !== protoTheme)
      || Object.entries(anchor.args || {}).some(([key, value]) => String(value) !== String(args[key]));
    pendingRevealRef.current = reveal;
    if (willRemount || storyPending) return;
    if (VIEWPORTS[anchor.viewport] && anchor.viewport !== viewport) setTimeout(() => postToFrame(reveal), 150);
    else postToFrame(reveal);
  };

  // The frame couldn't get to the pin. Look for a way there in hidden copies of
  // the prototype and replay it; failing that, show its hidden screen by hand;
  // failing that, go to where it was on the page.
  const canvasRef = useRef(null);
  canvasRef.current = { html, width: vp.w, height: vp.h, pending: storyPending };
  const findPin = async () => {
    const { stage, steps: trail, ...pin } = revealRef.current;
    if (stage === "searching") return;
    let path = null;
    if (!stage) {
      const copy = canvasRef.current;
      revealRef.current.stage = "searching";
      const known = foundPaths.current.get(pin.id);
      if (known?.html === copy.html) path = known.path;
      else {
        const search = new AbortController();
        seekRef.current = search;
        setSeeking({ id: pin.id });
        path = await findPath({ ...copy, target: pin, trail, signal: search.signal });
        if (search.signal.aborted) return;
        foundPaths.current.set(pin.id, { html: copy.html, path });
      }
    }
    if (path) revealRef.current = { ...pin, ...path, stage: "found" };
    else if (stage !== "forced") revealRef.current = { ...pin, force: true, stage: "forced" };
    else {
      setSeeking({ id: pin.id, lost: true });
      revealRef.current = { ...pin, selector: null, steps: [], stage: "gone" };
    }
    pendingRevealRef.current = revealRef.current;
    postToFrame(revealRef.current);
  };

  // ?comment=<id> (a comment's timestamp link): open the thread on it and, for
  // a pin, restore the view it was left in. Waits until the comment has loaded.
  useEffect(() => {
    if (!linkedCommentId) return;
    const comment = storyComments.find((item) => item.id === linkedCommentId);
    if (!comment) return;
    setLinkedCommentId(null);
    setInspectorTab("comments");
    setInspectorOpen(true);
    if (comment.anchor) jumpToAnchor(comment);
    else setActiveAnchorId(comment.id);
  }, [linkedCommentId, storyComments]);

  useEffect(() => {
    if (!story?.id || !inspectorOpen || inspectorTab !== "comments" || storyComments.length === 0) return;
    const latest = Math.max(...storyComments.flatMap((comment) => [comment, ...(comment.replies || [])])
      .map((comment) => new Date(comment.created_at).getTime()));
    setSeenComments((current) => {
      if (Number(current[story.id] || 0) >= latest) return current;
      const next = { ...current, [story.id]: latest };
      window.localStorage.setItem(seenStorageKey, JSON.stringify(next));
      return next;
    });
  }, [story?.id, storyComments, inspectorOpen, inspectorTab, seenStorageKey]);

  useEffect(() => {
    if (!storyMenuId) return undefined;
    const dismiss = (event) => {
      if (event.key === "Escape") setStoryMenuId(null);
      if (event.type === "pointerdown" && !event.target.closest(`[data-story-menu="${storyMenuId}"]`)) setStoryMenuId(null);
    };
    document.addEventListener("keydown", dismiss);
    document.addEventListener("pointerdown", dismiss);
    return () => {
      document.removeEventListener("keydown", dismiss);
      document.removeEventListener("pointerdown", dismiss);
    };
  }, [storyMenuId]);

  useEffect(() => {
    if (!focusMode) return undefined;
    const exit = (event) => { if (event.key === "Escape") { setFocusMode(false); setPeek(null); } };
    window.addEventListener("keydown", exit);
    return () => window.removeEventListener("keydown", exit);
  }, [focusMode]);

  // A window that loses its hovering pointer (or is resized down to a touch
  // layout) would strand the panels off screen with no way to reveal them.
  useEffect(() => {
    if (!focusMode) return undefined;
    const query = window.matchMedia("(hover: hover) and (pointer: fine)");
    const check = () => { if (!query.matches) { setFocusMode(false); setPeek(null); } };
    check();
    query.addEventListener("change", check);
    return () => query.removeEventListener("change", check);
  }, [focusMode]);

  // Full view is about what's on screen, so opening another prototype leaves
  // it. Moving between the two panes of a split does not.
  useEffect(() => {
    if (paneSwitchRef.current === story?.id) return;
    setFocusMode(false);
    setPeek(null);
  }, [story?.id]);
  useEffect(() => { if (view !== "stories") { setFocusMode(false); setPeek(null); } }, [view]);

  // Keep the split pointing at something real. A prototype opened some other
  // way (a link, Back) takes the side of the one it replaced; one opened from
  // the other pane just makes that pane active.
  const previousStoryIdRef = useRef(story?.id);
  useEffect(() => {
    const previous = previousStoryIdRef.current;
    previousStoryIdRef.current = story?.id;
    if (closingPaneRef.current) {
      if (closingPaneRef.current === story?.id) return;
      closingPaneRef.current = null;
      setPanes(null);
      return;
    }
    setPanes((current) => {
      if (!current || !story) return current;
      const exists = (id) => projects.some((item) => item.id === id);
      if (!exists(current.left) || !exists(current.right)) return null;
      if (current.left === story.id || current.right === story.id || previous === story.id) return current;
      const side = current.left === previous ? "left" : current.right === previous ? "right" : null;
      return side ? placePane(current, side, story.id) : null;
    });
  }, [story?.id, projects]);
  // Runs after every effect that asks whether this was a pane switch.
  useEffect(() => { paneSwitchRef.current = null; }, [story?.id]);

  useEffect(() => {
    if (!(breakpoints.navDrawer || breakpoints.inspectorDrawer)) return undefined;
    const closeOnEscape = (event) => {
      if (event.key !== "Escape" || coveredAtEscape(null)) return;
      if (breakpoints.inspectorDrawer && inspectorOpen) setInspectorOpen(false);
      else if (breakpoints.navDrawer && navOpen) setNavOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [breakpoints, inspectorOpen, navOpen]);

  useEffect(() => {
    const revealTutorialTarget = (event) => {
      const { panel, tab, row } = event.detail || {};
      if (panel === "library") {
        setNavOpen(true);
        setNavCollapsedValue("open");
        if (breakpoints.navDrawer) setInspectorOpen(false);
      }
      if (panel === "review") {
        setInspectorOpen(true);
        if (breakpoints.inspectorDrawer) setNavOpen(false);
      }
      if (row) setOpenContextRow(row);
      if (["details", "linear"].includes(tab)) setOpenContextRow("linear");
      else if (["comments", "history"].includes(tab)) setInspectorTab(tab);
    };
    window.addEventListener("eon:tutorial:reveal", revealTutorialTarget);
    return () => window.removeEventListener("eon:tutorial:reveal", revealTutorialTarget);
  }, [breakpoints.inspectorDrawer, breakpoints.navDrawer]);

  useEffect(() => {
    const syncLocation = () => setReviewLocationKey(window.location.hash);
    window.addEventListener("hashchange", syncLocation);
    return () => window.removeEventListener("hashchange", syncLocation);
  }, []);

  useEffect(() => {
    if (!story?.id) return;
    const raw = window.location.hash.split("?")[1];
    if (!raw) return;
    const params = new URLSearchParams(raw);
    const nextViewport = params.get("viewport");
    const nextTheme = params.get("theme");
    const nextLayout = params.get("layout");
    const nextGrid = params.get("grid");
    const nextCanvas = params.get("canvas");
    const nextZoom = Number(params.get("zoom"));
    const nextTab = params.get("inspect");
    if (VIEWPORTS[nextViewport]) setViewport(nextViewport);
    if (["light", "dark"].includes(nextTheme)) setProtoTheme(nextTheme);
    if (["single", "grid"].includes(nextLayout)) setLayout(nextLayout);
    if (["states", "themes", "screens"].includes(nextGrid)) setGridBy(nextGrid);
    if (/^#[0-9a-f]{6}$/i.test(nextCanvas || "")) setCanvasBg(nextCanvas);
    if (Number.isFinite(nextZoom) && nextZoom >= 0.25 && nextZoom <= 4) setZoom(nextZoom);
    if (["details", "linear"].includes(nextTab)) { setOpenContextRow("linear"); setInspectorOpen(true); }
    else if (["comments", "history"].includes(nextTab)) { setInspectorTab(nextTab); setInspectorOpen(true); }
    const linkedArgs = {};
    params.forEach((value, key) => {
      if (!key.startsWith("arg.")) return;
      try { linkedArgs[key.slice(4)] = JSON.parse(value); }
      catch { linkedArgs[key.slice(4)] = value; }
    });
    if (Object.keys(linkedArgs).length) {
      setLiveArgs((current) => ({ ...current, [story.id]: { ...current[story.id], ...linkedArgs } }));
    }
    const linkedComment = params.get("comment");
    if (linkedComment) setLinkedCommentId(linkedComment);
    // ?split=<slug>: that prototype opens beside this one, on the right unless
    // split-side says left.
    const linkedSplit = projects.find((item) => item.slug === params.get("split"));
    if (linkedSplit && linkedSplit.id !== story.id) {
      const side = params.get("split-side") === "left" ? "left" : "right";
      setPanes((current) => {
        const next = placePane({ [flipSide(side)]: story.id }, side, linkedSplit.id);
        const samePair = current && [current.left, current.right].includes(next.left)
          && [current.left, current.right].includes(next.right);
        return samePair ? { ...next, first: current.first } : next;
      });
    }
  }, [story?.id, reviewLocationKey]);

  // Keep the address bar in step with the view, so a copied URL opens exactly
  // what's on screen. replaceState fires no hashchange, so the reader above
  // doesn't loop.
  useEffect(() => {
    if (view !== "stories" || !effStory) return;
    const [path] = window.location.hash.slice(1).split("?");
    if (path !== "/" && path !== `/p/${effStory.slug}`) return;
    const params = new URLSearchParams({ viewport, theme: protoTheme });
    if (layout === "grid") params.set("layout", "grid");
    Object.entries(args).forEach(([key, value]) => {
      // Plain strings stay readable in the link; the reader falls back to the raw value.
      if (String(value) !== String(effStory.defaults?.[key])) params.set(`arg.${key}`, typeof value === "string" ? value : JSON.stringify(value));
    });
    if (otherProject) {
      params.set("split", otherProject.slug);
      if (activeSide === "right") params.set("split-side", "left");
    }
    const next = `#${path}?${params}`;
    if (window.location.hash !== next) window.history.replaceState(window.history.state, "", next);
  }, [view, effStory, viewport, protoTheme, layout, args, otherProject?.slug, activeSide]);

  useEffect(() => {
    const linkedProjects = projects
      .map((item) => ({ projectId: item.id, identifier: linearIdentifier(item) }))
      .filter((item) => item.identifier);
    let stale = false;
    setLinearByProject({});
    if (!linkedProjects.length) return () => { stale = true; };

    Promise.all(linkedProjects.map(async ({ projectId, identifier }) => [
      projectId,
      await loadLinearIssue(identifier),
    ])).then((entries) => {
      if (!stale) setLinearByProject(Object.fromEntries(entries));
    });
    return () => { stale = true; };
  }, [linearProjectKey]);

  useEffect(() => {
    setStoryMenuId(null);
    setEditLinear(false);
    setOpenContextRow(null);
    setShowUpload(false);
  }, [story?.id]);

  // Watch the linked file. Keeps running (and publishing) even while another
  // prototype is selected, so background syncs aren't lost.
  // Publish the linked file's HTML, but only over the version it last synced
  // against. If a teammate (or their Claude) saved since, pause and ask.
  const publishGuarded = async (projectId, content) => {
    const baseVersion = fileLinkRef.current?.projectId === projectId ? fileLinkRef.current.baseVersion : undefined;
    if (baseVersion == null) return;
    setFileSync({ phase: "syncing", at: Date.now() });
    publishingRef.current += 1;
    try {
      const result = await publishHtmlRef.current(projectId, content, baseVersion);
      if (result?.conflict) {
        setFileSync({ phase: "conflict", at: Date.now() });
        // Our state missed their save; catch up so the banner acts on it.
        fetchHtmlRef.current?.(projectId).catch(() => {});
        return;
      }
      ownVersionsRef.current.add(result.version);
      setFileLink((current) => (current?.projectId === projectId ? { ...current, baseVersion: result.version } : current));
      const link = fileLinkRef.current;
      if (link?.projectId === projectId) rememberFileLink(projectId, link.handle, link.name, result.version);
      setFileSync({ phase: "synced", at: Date.now() });
    } catch (error) {
      setFileLinkError(error?.message || "Couldn't publish the file. It still renders here.");
      setFileSync({ phase: "local", at: Date.now() });
    } finally {
      publishingRef.current -= 1;
    }
  };

  // A burst of saves (format-on-save, a build writing twice) should reach the
  // team as one write, not one per keystroke.
  const queuePublish = (projectId, content) => {
    pendingPublishRef.current = { projectId, content };
    if (publishTimerRef.current) return;
    publishTimerRef.current = window.setTimeout(() => {
      publishTimerRef.current = 0;
      const pending = pendingPublishRef.current;
      pendingPublishRef.current = null;
      if (!pending) return;
      publishGuarded(pending.projectId, pending.content);
    }, 700);
  };
  useEffect(() => () => window.clearTimeout(publishTimerRef.current), []);

  useEffect(() => {
    if (!fileLink?.handle) return undefined;
    const { handle, projectId, lastModified, size } = fileLink;
    return watchFile(
      handle,
      { lastModified, size },
      (content, mtime) => {
        setFileLinkError("");
        setLocalHtml(content);
        setFileLink((current) => (current?.handle === handle
          ? { ...current, lastModified: mtime, lastSyncAt: Date.now() }
          : current));
        // A paused (conflicted) link keeps rendering saves but stops publishing.
        if (fileSyncRef.current?.phase === "conflict") return;
        setFileSync({ phase: "syncing", at: Date.now() });
        if (autoPublishRef.current) queuePublish(projectId, content);
        else setFileSync({ phase: "local", at: Date.now() });
      },
      (error) => {
        setFileLinkError(error.message);
        setFileLink(null);
        setLocalHtml(null);
        setFileSync(null);
      },
    );
  }, [fileLink?.handle]);

  // A teammate's save while our file is linked: pause before our next save
  // would overwrite theirs.
  const linkedProject = fileLink ? projects.find((item) => item.id === fileLink.projectId) : null;
  useEffect(() => {
    if (!fileLink || !linkedProject) return;
    if (isForeignChange(linkedProject.html_version, fileLink.baseVersion, ownVersionsRef.current, publishingRef.current > 0)) {
      setFileSync((current) => (current?.phase === "conflict" ? current : { phase: "conflict", at: Date.now() }));
    }
    // fileSync.at changes when a publish settles, so a change that arrived
    // while it was in flight is judged then.
  }, [linkedProject?.html_version, fileLink?.baseVersion, fileSync?.at]);

  useEffect(() => {
    if (fileSync?.phase === "conflict") setOpenContextRow("source");
  }, [fileSync?.phase]);

  // Offer to pick the previous session's file back up.
  useEffect(() => {
    if (!story?.id || !supportsFileLink()) return undefined;
    let stale = false;
    setRememberedLink(null);
    recallFileLink(story.id).then((saved) => {
      if (!stale && saved?.handle) setRememberedLink(saved);
    });
    return () => { stale = true; };
  }, [story?.id]);

  const openLinearContext = () => {
    setOpenContextRow("linear");
    setInspectorOpen(true);
    if (breakpoints.inspectorDrawer) setNavOpen(false);
  };

  // A fresh link publishes over whatever is there (the user chose this file).
  // A reconnect passes `plan` from reconnectPlan, which may pause instead.
  const adoptFile = (handle, name, file, content, plan = null) => {
    const baseVersion = plan?.baseVersion ?? story.html_version ?? 0;
    setLocalHtml(content);
    const link = {
      handle, name, projectId: story.id, baseVersion,
      lastModified: file.lastModified, size: file.size, lastSyncAt: Date.now(),
    };
    setFileLink(link);
    fileLinkRef.current = link;
    setRememberedLink({ handle, name, baseVersion });
    rememberFileLink(story.id, handle, name, baseVersion);
    if (plan?.conflict) {
      setFileSync({ phase: "conflict", at: Date.now() });
      return;
    }
    setFileSync({ phase: autoPublishRef.current ? "syncing" : "local", at: Date.now() });
    if (autoPublishRef.current) publishGuarded(story.id, content);
  };

  const linkLocalFile = async () => {
    setFileLinkError("");
    try {
      const picked = await pickHtmlFile();
      if (!picked) return;
      adoptFile(picked.handle, picked.name, picked, picked.content);
    } catch (error) {
      setFileLinkError(error?.message || "Couldn't read that file.");
    }
  };

  const reconnectLocalFile = async () => {
    const saved = rememberedLink;
    if (!saved?.handle) return;
    setFileLinkError("");
    let file;
    let content;
    try {
      if (!(await ensureReadPermission(saved.handle))) {
        setFileLinkError("The browser did not grant access to that file. Link it again.");
        return;
      }
      file = await saved.handle.getFile();
      content = await file.text();
    } catch {
      setFileLinkError("That file is no longer reachable. Link it again.");
      setRememberedLink(null);
      forgetFileLink(story.id);
      return;
    }
    // Someone may have saved while we were away: compare before publishing.
    try {
      const server = await fetchHtmlRef.current(story.id);
      const plan = reconnectPlan({
        storedBase: saved.baseVersion, fileContent: content,
        serverHtml: server.prototype_html, serverVersion: server.html_version,
      });
      adoptFile(saved.handle, saved.name || file.name, file, content, plan);
    } catch (error) {
      setFileLinkError(error?.message || "Couldn't reach the hub. Try again.");
    }
  };

  const unlinkLocalFile = () => {
    setFileLink(null);
    setLocalHtml(null);
    setFileLinkError("");
    setRememberedLink(null);
    setFileSync(null);
    forgetFileLink(story.id);
  };
  const publishLocalFile = () => {
    if (fileLink && localHtml != null) publishGuarded(fileLink.projectId, localHtml);
  };

  // Conflict: write the team's version into the linked file, then resume.
  // Reads the server first: local state may have missed their save.
  const pullIntoFile = async () => {
    const link = fileLink;
    if (!link?.handle) return;
    setFileLinkError("");
    try {
      // Ask first, while the click still counts as a user gesture.
      if (!(await ensureWritePermission(link.handle))) {
        setFileLinkError("The browser did not allow writing to that file.");
        return;
      }
      const project = await fetchHtmlRef.current(link.projectId);
      if (project?.prototype_html == null) return;
      const written = await writeFileText(link.handle, project.prototype_html);
      setLocalHtml(project.prototype_html);
      const next = { ...link, baseVersion: project.html_version, lastModified: written.lastModified, size: written.size, lastSyncAt: Date.now() };
      setFileLink(next);
      fileLinkRef.current = next;
      rememberFileLink(link.projectId, link.handle, link.name, project.html_version);
      setFileSync({ phase: "synced", at: Date.now() });
    } catch (error) {
      setFileLinkError(error?.message || "Couldn't write to that file.");
    }
  };

  // Conflict: publish the linked file over the team's newer version, using
  // the server's current version rather than what state last heard.
  const overwriteWithFile = async () => {
    const link = fileLink;
    if (!link || localHtml == null) return;
    setFileLinkError("");
    try {
      const project = await fetchHtmlRef.current(link.projectId);
      const next = { ...link, baseVersion: project.html_version };
      setFileLink(next);
      fileLinkRef.current = next;
      await publishGuarded(link.projectId, localHtml);
    } catch (error) {
      setFileLinkError(error?.message || "Couldn't reach the hub. Try again.");
    }
  };

  // A row that re-renders into another section mid-drag (a Linear status
  // landing, a teammate regrouping) never gets its dragend, which would leave
  // the drop halves over the canvas. Pointer events pause during a drag, so
  // the first one after it ends the drag here too.
  useEffect(() => {
    if (!dragId && !paneDragId) return undefined;
    const end = () => {
      setDragId(null);
      setDropTargetId(null);
      setPaneDragId(null);
    };
    window.addEventListener("pointermove", end);
    window.addEventListener("drop", end);
    return () => {
      window.removeEventListener("pointermove", end);
      window.removeEventListener("drop", end);
    };
  }, [dragId, paneDragId]);

  // The button that was pressed disappears with the sidebar (or the toolbar
  // slot), so focus moves to the one that brings it back.
  const navToggledRef = useRef(false);
  useEffect(() => {
    if (!navToggledRef.current) return;
    navToggledRef.current = false;
    const selector = navCollapsed ? ".eon-toolbar [data-sidebar-toggle]" : ".eon-sidebar [data-sidebar-toggle]";
    document.querySelector(selector)?.focus({ preventScroll: true });
  }, [navCollapsed]);

  // Escape puts a peeking sidebar away.
  useEffect(() => {
    if (peek !== "nav" || !navCollapsed) return undefined;
    const onKey = (event) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      setPeek(null);
      if (document.activeElement?.closest(".eon-sidebar")) {
        document.querySelector(".eon-toolbar [data-sidebar-toggle]")?.focus({ preventScroll: true });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [peek, navCollapsed]);

  if (!story) {
    return (
      <div className={`${hubTheme === "dark" ? "" : "light"} eon-empty-workspace`} style={{ background: c.bg, color: c.text }}>
        <div className="eon-empty-workspace-card" style={{ background: c.panel, boxShadow: hubShadow(c) }}>
          <span className="eon-empty-workspace-icon eon-accent-icon" style={{ background: c.active, color: c.brand }}><Plus size={20} /></span>
          <h1>No prototypes yet</h1>
          <p style={{ color: c.muted }}>Create the first shared review space for your team.</p>
          <Button className="eon-buttonish" onClick={(event) => { newDialogReturnFocusRef.current = event.currentTarget; setShowNewDialog(true); }} style={{ minHeight: 40, background: c.primary, color: c.primaryText }}>New prototype</Button>
        </div>
        {showNewDialog && (
          <NewPrototypeDialog c={c} groups={[]} restoreFocus={newDialogReturnFocusRef.current} onClose={() => setShowNewDialog(false)} onCreate={onNewProject} />
        )}
      </div>
    );
  }

  // States always leads; StateGrid explains itself when none are declared.
  const gridOptions = ["states", "themes", "screens"];
  const effGridBy = gridOptions.includes(gridBy) ? gridBy : gridOptions[0];
  const linearId = linearIdentifier(story);
  const liveLinear = linearByProject[story.id];

  const setArgFor = (id) => (key, value) => setLiveArgs((previous) => ({
    ...previous,
    [id]: { ...previous[id], [key]: value },
  }));
  const setArg = setArgFor(story.id);

  /* ---- Split view ---- */

  // Moving to the other pane is a navigation that swaps nothing on screen, so
  // it replaces the history entry instead of adding one.
  const activatePane = (id) => {
    if (!splitOpen || id === story.id || (panes.left !== id && panes.right !== id)) return;
    const project = projects.find((item) => item.id === id);
    if (!project) return;
    paneSwitchRef.current = id;
    onSelectStory(project, { replace: true });
  };
  const closePane = (id) => {
    if (!splitOpen) return;
    const remaining = id === panes.left ? rightProject : leftProject;
    // The Close button goes away with its pane; the canvas left behind takes focus.
    window.setTimeout(() => document.querySelector(`[data-pane-id="${remaining.id}"] .eon-canvas`)?.focus({ preventScroll: true }), 0);
    if (id !== story.id) { setPanes(null); return; }
    paneSwitchRef.current = remaining.id;
    closingPaneRef.current = id;
    onSelectStory(remaining, { replace: true });
  };
  const swapPanes = () => setPanes((current) => current && { ...current, left: current.right, right: current.left });
  // Opening a prototype from the sidebar or ⌘K replaces the active pane. The
  // one already in the other pane just becomes active.
  const selectStory = (project) => {
    if (splitOpen && project && (panes.left === project.id || panes.right === project.id)) {
      activatePane(project.id);
      return;
    }
    if (splitOpen && project && activeSide) setPanes((current) => placePane(current, activeSide, project.id));
    onSelectStory(project);
  };
  const openInSplit = (project) => {
    if (!project || project.id === story.id) return;
    setView("stories");
    if (splitOpen && activeSide) setPanes((current) => placePane(current, flipSide(activeSide), project.id));
    else setPanes(placePane({ left: story.id }, "right", project.id));
  };
  const endDrags = () => {
    setDragId(null);
    setDropTargetId(null);
    setPaneDragId(null);
  };
  // A drop puts the prototype on that side. Dropping one that is already on
  // screen onto the other half swaps the panes.
  const dropOnSide = (id, side) => {
    const draggedId = id || dragId || paneDragId;
    endDrags();
    setPeek(null);
    const project = projects.find((item) => item.id === draggedId);
    if (!project) return;
    if (!splitOpen) {
      if (project.id !== story.id) setPanes(placePane({ [flipSide(side)]: story.id }, side, project.id));
      return;
    }
    const occupant = panes[side];
    if (occupant === project.id) return;
    if (panes[flipSide(side)] === project.id) { swapPanes(); return; }
    setPanes((current) => placePane(current, side, project.id));
    if (occupant === story.id) onSelectStory(project);
  };
  // What each half of the canvas says while a prototype is dragged over it.
  const draggingId = dragId || paneDragId;
  const dropHalves = (() => {
    if (!draggingId || view !== "stories" || breakpoints.noCompare) return null;
    if (!splitOpen) {
      if (draggingId === story.id) return null;
      return { left: "Open on the left", right: "Open on the right" };
    }
    const onScreen = panes.left === draggingId ? "left" : panes.right === draggingId ? "right" : null;
    if (onScreen) return { [onScreen]: null, [flipSide(onScreen)]: "Swap sides" };
    const titleOf = (side) => (side === "left" ? leftProject : rightProject).title;
    return { left: `Replace ${titleOf("left")}`, right: `Replace ${titleOf("right")}` };
  })();
  const setNavCollapsedFromUser = (collapsed) => {
    navToggledRef.current = true;
    setNavCollapsed(collapsed);
    setPeek(null);
  };
  const toggleNav = () => {
    if (breakpoints.navDrawer) {
      if (!navOpen) setInspectorOpen(false);
      setNavOpen(!navOpen);
      return;
    }
    setNavCollapsedFromUser(!navCollapsed);
  };
  const patch = (field, value) => onPatchProject(story.id, { [field]: value });
  // One desktop-size prototype on a desktop: Full view is its own tab.
  const fullOpensTab = Boolean(effStory) && layout === "single" && !splitOpen && (viewport === "desktop" || viewport === "laptop");
  const openFull = () => {
    // Focus mode reveals the panels on edge hover. Without a hovering pointer
    // that's a trap, so touch gets the prototype alone, full screen, left with
    // a double-tap or the back gesture (a history entry catches the latter).
    if (!hasFinePointer()) {
      window.history.pushState({ ...window.history.state, eonFull: true }, "");
      setTouchFull(true);
      return;
    }
    // A desktop prototype in the hub is a fixed frame scaled to fit. Its own
    // tab lets it fill the window and lay out at the real screen size.
    if (fullOpensTab) {
      // Only what differs from the defaults, so the link stays short.
      const changed = Object.fromEntries(Object.entries(args).filter(([key, value]) => String(value) !== String(effStory.defaults?.[key])));
      window.open(fullViewUrl({ slug: effStory.slug, args: changed }, { preview: mirrorTransport === "local" }), "_blank", "noopener");
      return;
    }
    setFocusMode(true);
    setPeek(null);
  };
  const closeTouchFull = useCallback(() => {
    if (window.history.state?.eonFull) window.history.back();
    else setTouchFull(false);
  }, []);
  useEffect(() => {
    if (!touchFull) return undefined;
    const onPop = () => { if (!window.history.state?.eonFull) setTouchFull(false); };
    const onMessage = (event) => {
      if (event.source === touchFullRef.current?.contentWindow && event.data?.eon === 1 && event.data.type === "eon-full-exit") closeTouchFull();
    };
    const onKey = (event) => { if (event.key === "Escape") closeTouchFull(); };
    window.addEventListener("popstate", onPop);
    window.addEventListener("message", onMessage);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("message", onMessage);
      window.removeEventListener("keydown", onKey);
    };
  }, [touchFull, closeTouchFull]);
  const touchFullCrop = useMemo(() => insetCropStyle(effStory?.prototype_html || ""), [effStory?.prototype_html]);

  useEffect(() => { if (story?.id) rememberRecent(story.id); }, [story?.id]);

  // Copy what's on the canvas as a PNG. html-to-image loads on first use and
  // runs inside the prototype frame, the only place its DOM can be read.
  const [shotState, setShotState] = useState(null);
  const renderShot = () => import("html-to-image/dist/html-to-image.js?raw").then(({ default: code }) => new Promise((resolve, reject) => {
    const frame = frameRef.current;
    if (!frame) { reject(new Error("No prototype on screen")); return; }
    const onMessage = (event) => {
      if (!isBridgeMessage(event, frame) || event.data.type !== "eon-shot-result") return;
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      if (event.data.blob) resolve(event.data.blob);
      else reject(new Error(event.data.error || "Couldn't render the prototype"));
    };
    const timer = window.setTimeout(() => {
      window.removeEventListener("message", onMessage);
      reject(new Error("The prototype took too long to render"));
    }, 15000);
    window.addEventListener("message", onMessage);
    postToFrame({ type: "eon-shot", code, scale: 2 });
  }));
  const copyScreenshot = () => {
    setShotState("working");
    const blob = renderShot();
    // The clipboard takes the promise, so the click still counts as the user's gesture.
    const copied = window.ClipboardItem && navigator.clipboard?.write
      ? navigator.clipboard.write([new window.ClipboardItem({ "image/png": blob })])
      : blob.then((png) => {
        const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(png), download: `${story.slug}.png` });
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      });
    copied.then(() => setShotState("done"), (error) => {
      console.warn("Couldn't copy the screenshot.", error);
      setShotState("error");
    }).finally(() => window.setTimeout(() => setShotState(null), 2000));
  };

  // Flip through the declared states like slides; false when there's nothing to flip.
  const stepState = (direction) => {
    const combos = stateCombos(effStory);
    if (!combos || combos.length < 2) return false;
    const at = combos.findIndex((combo) => Object.entries(combo).every(([key, value]) => String(args[key]) === String(value)));
    const next = combos[(at + direction + combos.length) % combos.length];
    setLiveArgs((current) => ({ ...current, [effStory.id]: { ...current[effStory.id], ...next } }));
    return true;
  };

  // Keyboard: ⌘K jumps anywhere; [ shows or hides the sidebar; on the canvas,
  // arrows step through states, 1–4 pick the device, G the grid, T the theme,
  // F full view, C the comment tool (Comments panel plus pin placement; C or Esc
  // again cancels it). Nothing fires while typing, under a dialog, or when a
  // focused control uses the arrows.
  const shortcutRef = useRef(null);
  shortcutRef.current = (event) => {
    if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
      event.preventDefault();
      setSwitcherOpen((open) => !open);
      return;
    }
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("input, textarea, select, [contenteditable='true'], [contenteditable='']")) return;
    if (document.querySelector("[aria-modal='true'], .eon-coach-root")) return;
    if (event.key === "[" && !focusMode) {
      event.preventDefault();
      toggleNav();
      return;
    }
    if (view !== "stories") return;
    const arrow = event.key === "ArrowLeft" || event.key === "ArrowRight";
    if (arrow && target?.closest("[role=group], [role=menu], [role=tablist], [role=listbox], [role=radiogroup], [role=slider]")) return;
    const devices = { 1: "desktop", 2: "laptop", 3: "tablet", 4: "mobile" };
    if (arrow) { if (layout !== "single" || !stepState(event.key === "ArrowRight" ? 1 : -1)) return; }
    else if (devices[event.key]) setViewport(devices[event.key]);
    else if (event.key === "g" || event.key === "G") setLayout((current) => (current === "grid" ? "single" : "grid"));
    else if (event.key === "t" || event.key === "T") setProtoTheme((current) => (current === "dark" ? "light" : "dark"));
    else if (event.key === "f" || event.key === "F") { if (focusMode) { setFocusMode(false); setPeek(null); } else openFull(); }
    else if (event.key === "c" || event.key === "C") {
      if (anchorMode) setAnchorMode(false);
      else {
        // A drawer would cover the prototype, so there C only starts the pin.
        if (!breakpoints.inspectorDrawer || !canPlacePin) { setInspectorTab("comments"); setInspectorOpen(true); }
        if (canPlacePin) setAnchorMode(true);
      }
    }
    else return;
    event.preventDefault();
  };
  useEffect(() => {
    const onKeyDown = (event) => shortcutRef.current?.(event);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const commitRename = (id, value) => {
    const title = value.trim();
    const previous = projects.find((item) => item.id === id)?.title;
    if (title && title !== previous) onPatchProject(id, { title });
    setRenamingId(null);
  };
  // Renaming a group moves every prototype in it to the new group name.
  const commitGroupRename = (group, value) => {
    const name = value.trim();
    if (name && name !== group) {
      projects
        .filter((item) => (item.group_name || "General") === group)
        .forEach((item) => onPatchProject(item.id, { group_name: name }));
    }
    setRenamingGroup(null);
  };
  const copySetupPrompt = async () => {
    try {
      await copyText(buildSetupPrompt({
        project: story,
        controls: effStory?.controls,
        defaults: effStory?.defaults,
        currentArgs: args,
        assets,
        theme: protoTheme,
        viewport,
        controlSource: setupControlSource,
      }));
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 1600);
    } catch { /* Clipboard may be blocked by the browser. */ }
  };
  // By group, a prototype dropped into another group joins it. By status, the
  // section comes from Linear, so a drop only changes the order.
  const handleDrop = (targetId) => {
    setDropTargetId(null);
    if (!dragId || dragId === targetId || !onReorder) return;
    const ordered = projects.map((item) => item.id).filter((id) => id !== dragId);
    ordered.splice(ordered.indexOf(targetId), 0, dragId);
    const targetGroup = projects.find((item) => item.id === targetId)?.group_name;
    onReorder(ordered, targetGroup && groupBy === "groups" ? { [dragId]: targetGroup } : {});
    setDragId(null);
  };
  const sectionById = Object.fromEntries(
    sections.flatMap((section) => section.items.map((item) => [item.id, section.key])));
  const inArchive = (id) => sectionById[id] === "archived";
  const canDropOn = (targetId) => Boolean(dragId) && inArchive(dragId) === inArchive(targetId)
    && (groupBy === "groups" || sectionById[dragId] === sectionById[targetId]);
  // Prototypes moved to a group land at the end of it, in their current
  // order; a new group starts at the bottom of the list.
  const moveToGroup = (ids, group) => {
    const name = group.trim();
    const groupOf = (itemId) => projects.find((item) => item.id === itemId)?.group_name || "General";
    const moving = projects.map((item) => item.id).filter((itemId) => ids.includes(itemId) && groupOf(itemId) !== name);
    if (!name || !moving.length || !onReorder) return;
    const ordered = projects.map((item) => item.id).filter((itemId) => !moving.includes(itemId));
    const last = ordered.findLastIndex((itemId) => groupOf(itemId) === name);
    ordered.splice(last === -1 ? ordered.length : last + 1, 0, ...moving);
    onReorder(ordered, Object.fromEntries(moving.map((itemId) => [itemId, name])));
  };
  const showError = (message) =>
    setErrorToasts((current) => [...current, { toastId: `error-${Date.now()}`, kind: "error", message }].slice(-2));
  // Deleting asks nothing; archiving is the way to keep something out of sight.
  const deleteProjects = async (ids) => {
    const results = await Promise.allSettled(ids.map((id) => onDeleteProject?.(id)));
    const failed = results.filter((result) => result.status === "rejected").length;
    if (!failed) return;
    showError(ids.length === 1 ? "Couldn't delete that prototype. Try again." : `Couldn't delete ${failed} of ${ids.length} prototypes. Try again.`);
  };
  // The … menu's Download: the prototype's HTML exactly as saved, so it uploads
  // back unchanged. Read fresh, since a teammate may have saved since this
  // tab last heard. A built-in with no upload downloads as rendered.
  const downloadStory = async (item) => {
    let html = item.prototype_html;
    try {
      const fresh = await fetchHtmlRef.current?.(item.id);
      if (typeof fresh?.prototype_html === "string") html = fresh.prototype_html;
    } catch (error) {
      console.warn("Couldn't refresh the prototype before downloading.", error);
    }
    if (!html && !htmlPending(item)) html = renderStory(effectiveStory(item), protoTheme, media);
    if (!html) { showError("Couldn't download that prototype. Try again."); return; }
    const link = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(new Blob([html], { type: "text/html" })),
      download: `${item.slug || "prototype"}.html`,
    });
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  const archiveProjects = (ids, archive) => {
    const archived_at = archive ? new Date().toISOString() : null;
    projects
      .filter((item) => ids.includes(item.id) && Boolean(item.archived_at) !== archive)
      .forEach((item) => onPatchProject(item.id, { archived_at }));
  };
  // Move up / down steps past the neighbour in the section on screen, which
  // under status grouping is rarely the neighbour in the saved order.
  const moveStory = (id, direction) => {
    const items = sections.find((section) => section.items.some((item) => item.id === id))?.items || [];
    const neighbour = items[items.findIndex((item) => item.id === id) + direction];
    if (!neighbour || !onReorder) return;
    const ordered = projects.map((item) => item.id).filter((itemId) => itemId !== id);
    const at = ordered.indexOf(neighbour.id);
    ordered.splice(direction < 0 ? at : at + 1, 0, id);
    onReorder(ordered);
  };

  // Divider drag for split view; iframes get pointer-events:none while
  // dragging (via .is-dragging) so the drag survives crossing them.
  const startSplitDrag = (event) => {
    event.preventDefault();
    const rect = compareRef.current?.getBoundingClientRect();
    if (!rect) return;
    setSplitDragging(true);
    const move = (pointer) => {
      const ratio = (pointer.clientX - rect.left) / rect.width;
      setSplitRatio(Math.min(0.75, Math.max(0.25, ratio)));
    };
    const up = () => {
      setSplitDragging(false);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const nudgeSplit = (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    setSplitRatio((value) => Math.min(0.75, Math.max(0.25, value + (event.key === "ArrowRight" ? 0.05 : -0.05))));
  };

  const segmented = (options, value, onPick, disabled = false, ariaLabel) => (
    <LiquidSegmentedControl
      options={options}
      value={value}
      onValueChange={onPick}
      c={c}
      className="eon-segmented"
      ariaLabel={ariaLabel}
      disabled={disabled}
    />
  );

  // One pane, or two in split view, in page order (see placePane). Each takes
  // its side from CSS order, so no swap or pane switch moves a frame, which
  // would reload it.
  const paneViews = (splitOpen
    ? [["left", leftProject, leftModel], ["right", rightProject, rightModel]]
    : [[null, story, null]])
    .map(([side, project, model]) => {
      const active = project.id === story.id;
      return {
        side, project, active,
        story: active ? effStory : model.story,
        args: active ? args : model.args,
        html: active ? html : model.html,
      };
    })
    .sort((a, b) => (a.project.id === panes?.first ? -1 : b.project.id === panes?.first ? 1 : 0));

  return (
    <div data-tutorial="workspace" className={`${hubTheme === "dark" ? "" : "light"} eon-workspace${focusMode ? " is-focus" : ""}${navCollapsed ? " is-nav-collapsed" : ""}`} style={{ background: c.nav, color: c.text }}>
      {(focusMode || navCollapsed) && (
        <div className={`eon-peek-zone is-left${focusMode ? "" : " is-below-toolbar"}`} onMouseEnter={() => setPeek("nav")} aria-hidden="true" />
      )}
      {focusMode && (
        <>
          <div className="eon-peek-zone is-right" onMouseEnter={() => setPeek("inspector")} aria-hidden="true" />
          <button className={`eon-buttonish eon-focus-exit${splitOpen ? " is-split" : ""}`} onClick={() => { setFocusMode(false); setPeek(null); }}
            aria-label="Exit full view" title="Exit full view (Esc)"
            style={{ background: c.panel, borderColor: c.border, color: c.secondary, boxShadow: c.float }}>
            <Minimize2 size={15} aria-hidden="true" /> <span>Exit full view</span>
          </button>
        </>
      )}
      {((breakpoints.navDrawer && navOpen) || (breakpoints.inspectorDrawer && inspectorOpen)) && (
        <button className="eon-drawer-scrim" aria-label="Close open panel" onClick={() => {
          if (breakpoints.inspectorDrawer && inspectorOpen) setInspectorOpen(false);
          else setNavOpen(false);
        }} />
      )}

      {(navOpen || focusMode) && (
        <WorkspaceSidebar
          c={c} media={media} view={view} setView={setView} query={query} setQuery={setQuery}
          sections={sections} groupBy={groupBy === "groups" ? "groups" : "status"} setGroupBy={setGroupBy}
          activeId={wantedStory.id} splitId={otherProject?.id || null} onSelect={selectStory} isAdmin={isAdmin}
          canSplit={!breakpoints.noCompare} onOpenSplit={openInSplit}
          onNewProject={(event) => { newDialogReturnFocusRef.current = event.currentTarget; setShowNewDialog(true); }} dragId={dragId} setDragId={setDragId}
          dropTargetId={dropTargetId} setDropTargetId={setDropTargetId} handleDrop={handleDrop} canDropOn={canDropOn} onDragEnd={endDrags}
          renamingId={renamingId} setRenamingId={setRenamingId} commitRename={commitRename}
          renamingGroup={renamingGroup} setRenamingGroup={setRenamingGroup} commitGroupRename={commitGroupRename}
          storyMenuId={storyMenuId} setStoryMenuId={setStoryMenuId}
          deleteProjects={deleteProjects} archiveProjects={archiveProjects} downloadStory={downloadStory}
          moveStory={moveStory}
          moveToGroup={moveToGroup} allGroups={allGroups}
          copiedPrompt={copiedPrompt} copySetupPrompt={copySetupPrompt} userEmail={userEmail}
          onOpenDesign={onOpenDesign} onOpenPrompts={onOpenPrompts} onOpenTracking={onOpenTracking} onOpenAdmin={onOpenAdmin} onSignOut={onSignOut}
          changelog={changelog}
          linearByProject={linearByProject}
          unreadByProject={unreadByProject}
          resize={sidebarResize}
          isDrawer={breakpoints.navDrawer && !focusMode} onClose={() => setNavOpen(false)}
          collapsed={navCollapsed}
          onToggleCollapse={focusMode || breakpoints.navDrawer ? null : () => setNavCollapsedFromUser(!navCollapsed)}
          peeking={focusMode || navCollapsed ? peek === "nav" : null} onPeekEnd={() => setPeek(null)} onPeekStart={() => setPeek("nav")}
          comparisons={comparisons.items} comparisonsLoaded={comparisons.loaded} activeComparisonId={activeComparisonId}
          onSelectComparison={setComparisonId} onNewComparison={() => setNewComparisonRequest((n) => n + 1)}
        />
      )}

      <main className="eon-workspace-main">
        {!focusMode && <WorkspaceToolbar
          c={c} view={view} story={story} liveLinear={liveLinear} linearId={linearId} coViewers={coViewers}
          navDrawer={breakpoints.navDrawer} navOpen={navOpen} onOpenNav={() => {
            setNavOpen(true);
            setInspectorOpen(false);
          }}
          navCollapsed={navCollapsed} onExpandNav={() => setNavCollapsedFromUser(false)}
          inspectorDrawer={breakpoints.inspectorDrawer} inspectorOpen={inspectorOpen}
          onToggleInspector={() => {
            const opening = !inspectorOpen;
            setInspectorOpen(opening);
            if (breakpoints.inspectorDrawer) { if (opening) setNavOpen(false); }
            else setInspectorCollapsedValue(opening ? "open" : "collapsed");
          }}
          openFull={openFull} fullOpensTab={fullOpensTab && hasFinePointer()}
          viewport={viewport} setViewport={setViewport} layout={layout} setLayout={setLayout}
          saveState={saveState} onRetrySave={onRetrySave}
          onOpenLinear={openLinearContext}
          // A phone has nothing to mirror to, and the QR needs a desktop to scan from.
          showMirror={view === "stories" && hasFinePointer() && !breakpoints.compactControls}
          mirrorView={{ slug: story.slug, args, theme: protoTheme }}
          mirrorTransport={mirrorTransport}
          frameRef={frameRef}
        />}

        {loadError && (
          <div className="eon-inline-alert" role="alert" style={{ background: c.panel, color: c.secondary, borderColor: c.border }}>
            <AlertCircle size={15} />
            <span>{loadError}</span>
            {onRetryLoad && <button className="eon-buttonish eon-text-button" onClick={onRetryLoad} style={{ color: c.brand }}>Retry</button>}
          </div>
        )}

        {view === "media" ? (
          <div className="eon-media-scroll"><MediaManager c={c} assets={assets} onSetAsset={onSetAsset} onDeleteAsset={onDeleteAsset} /></div>
        ) : view === "compare" ? (
          <div className="eon-media-scroll"><ComparisonView c={c} profile={profile} isAdmin={isAdmin} store={comparisonSource}
            comparisons={comparisons} currentId={activeComparisonId} onSelect={setComparisonId} newRequest={newComparisonRequest} /></div>
        ) : (
          <div ref={compareRef} className={`eon-compare${splitDragging ? " is-dragging" : ""}`}>
            {paneViews.map((pane) => {
              const identifier = splitOpen ? linearIdentifier(pane.project) : null;
              return (
                <CanvasPane key={pane.project.id}
                  c={c} story={pane.story} sourceProject={pane.project} args={pane.args} html={pane.html}
                  theme={protoTheme} viewport={viewport} zoom={zoom} onPinch={pinchZoom} media={media} canvasBg={canvasBg}
                  layout={layout} gridBy={effGridBy} setupControlSource={controlSourceOf(pane.project, pane.story)}
                  active={pane.active} frameRef={pane.active ? frameRef : undefined} onScale={setActiveScale}
                  reloadKey={frameReload[pane.project.id] || 0}
                  renderFrameOverlay={pane.active ? ({ frameScale }) => (
                    <PinOverlay
                      c={c} pins={visiblePins} pendingAnchor={pendingAnchor} scroll={anchorScroll}
                      // A pin whose element is gone has no tracked place, so it falls back to its saved one.
                      rects={seeking?.lost ? { ...anchorRects, [seeking.id]: null } : anchorRects}
                      vp={vp} frameScale={frameScale} activeAnchorId={activeAnchorId} currentUserId={profile?.id} canTag={Boolean(profile)}
                      ringOpen={ringOpen} pinWriteOpen={pinWriteOpen} onQuickComment={(body) => quickComment(body)}
                      onWriteComment={writeComment} onCancelRing={cancelRing}
                      onSuggestCopy={suggestCopy} onSuggestForPin={suggestForPin}
                      textSelection={canPlacePin && !anchorMode && !pendingAnchor ? textSelection : null}
                      onSuggestForSelection={suggestForSelection}
                      onPickPin={(comment) => {
                        setActiveAnchorId((current) => (current === comment.id ? null : comment.id));
                        setInspectorTab("comments");
                        setInspectorOpen(true);
                      }} />
                  ) : undefined}
                  pane={splitOpen ? {
                    side: pane.side,
                    flex: pane.side === "left" ? splitRatio : 1 - splitRatio,
                    chip: identifier ? { identifier, color: linearConnectionState(linearByProject[pane.project.id], identifier, c).color } : null,
                    onActivate: () => activatePane(pane.project.id),
                    onClose: () => closePane(pane.project.id),
                    onSwap: swapPanes,
                    onDragStart: setPaneDragId,
                    onDragEnd: endDrags,
                  } : null}>
                  <CanvasControlBar
                    c={c} layout={layout} effStory={pane.story} args={pane.args} setArg={setArgFor(pane.project.id)}
                    gridOptions={gridOptions} effGridBy={effGridBy} setGridBy={setGridBy}
                    protoTheme={protoTheme} setProtoTheme={setProtoTheme} canvasBg={canvasBg}
                    setCanvasBg={setCanvasBg} segmented={segmented} compact={breakpoints.compactControls}
                  />
                  {/* Zoom, theme, and background are shared, so they live once, bottom right. */}
                  {!breakpoints.compactControls && (!splitOpen || pane.side === "right") && (
                    <CanvasViewControls
                      c={c} scale={activeScale} zoom={zoom} setZoom={setZoom} layout={layout} effGridBy={effGridBy}
                      protoTheme={protoTheme} setProtoTheme={setProtoTheme}
                      canvasBg={canvasBg} setCanvasBg={setCanvasBg} segmented={segmented}
                      onScreenshot={copyScreenshot} shotState={shotState}
                    />
                  )}
                  {breakpoints.compactControls && layout === "single" && (
                    <div className="eon-zoom eon-zoom-float" style={{ background: c.panel, border: `1px solid ${c.border}`, boxShadow: c.float }}>
                      <button className="eon-buttonish eon-icon-button" onClick={() => setZoom((value) => Math.max(0.25, +(value - 0.1).toFixed(2)))} aria-label="Zoom out" style={{ color: c.muted }}><Minus size={15} /></button>
                      <button className="eon-buttonish eon-zoom-value" onClick={() => setZoom(1)} title="Fit prototype to canvas" aria-label={`Zoom ${Math.round(activeScale * zoom * 100)}%. Fit prototype to canvas`} style={{ color: c.text }}>{Math.round(activeScale * zoom * 100)}%</button>
                      <button className="eon-buttonish eon-icon-button" onClick={() => setZoom((value) => Math.min(4, +(value + 0.1).toFixed(2)))} aria-label="Zoom in" style={{ color: c.muted }}><Plus size={15} /></button>
                    </div>
                  )}
                </CanvasPane>
              );
            })}
            {splitOpen && (
              <div className="eon-compare-divider" role="separator" tabIndex={0} onPointerDown={startSplitDrag} onKeyDown={nudgeSplit}
                onDoubleClick={() => setSplitRatio(0.5)}
                aria-orientation="vertical" aria-label="Resize the split view" title="Drag to resize, double-click to even out"
                aria-valuemin={25} aria-valuemax={75} aria-valuenow={Math.round(splitRatio * 100)}
                style={{ color: c.border, order: 1 }} />
            )}
            {dropHalves && (
              <SplitDropZones c={c} halves={dropHalves} onDrop={dropOnSide}
                onDragEnter={() => { if (peek === "nav") setPeek(null); }} />
            )}
          </div>
        )}
      </main>

      {view === "stories" && (inspectorOpen || focusMode) && (
        <ReviewInspector
          c={c} story={story} html={sourceHtml} protoTheme={protoTheme} comments={storyComments} activity={storyActivity} profile={profile}
          tab={inspectorTab} setTab={setInspectorTab}
          onCreateComment={onCreateComment} patch={patch}
          anchors={{
            pinNumberById, activeAnchorId, setActiveAnchorId, onResolveComment, onToggleReaction,
            onEditComment, onDeleteComment,
            commentHref: (id) => `#/p/${story.slug}?comment=${id}`,
            jumpToAnchor, seeking, claudeRuns, onAskClaude, anchorMode, setAnchorMode, canPlacePin, pendingAnchor,
            clearPendingAnchor: () => setPendingAnchor(null),
            canvasState: { viewport, args, theme: protoTheme },
            currentUserId: profile?.id,
          }}
          editLinear={editLinear} setEditLinear={setEditLinear}
          liveLinear={liveLinear} linearId={linearId}
          isLiveLinked={isLiveLinked} fileLink={fileLink?.projectId === story.id ? fileLink : null} isBuiltIn={isBuiltIn}
          fileSync={fileSync} autoPublish={autoPublish}
          conflictBy={fileSync?.phase === "conflict"
            ? (activity.find((item) => item.project_id === story.id && item.action?.endsWith("_html") && item.actor_id !== profile?.id)?.actor_name || "A teammate")
            : null}
          onPullTheirs={pullIntoFile} onOverwriteTheirs={overwriteWithFile}
          onOpenSource={() => setShowUpload(true)}
          rememberedLink={supportsFileLink() && !isLiveLinked ? rememberedLink : null}
          onReconnect={reconnectLocalFile} fileLinkError={fileLinkError}
          openRow={openContextRow} setOpenRow={setOpenContextRow}
          resize={inspectorResize}
          isDrawer={breakpoints.inspectorDrawer && !focusMode} onClose={() => setInspectorOpen(false)}
          peeking={focusMode ? peek === "inspector" : null} onPeekEnd={() => setPeek(null)} onPeekStart={() => setPeek("inspector")}
        />
      )}

      {activeAnchorId && view === "stories" && layout === "single" && (
        <AnchorLeaderLine c={c} commentId={activeAnchorId} />
      )}

      {showUpload && view === "stories" && !storyPending && (
        <SourceSheet c={c} story={story} onClose={() => setShowUpload(false)}>
          <UploadPanel key={story.id} c={c} story={story}
            onSave={(source) => { patch("prototype_html", source); setShowUpload(false); }}
            onClear={() => { patch("prototype_html", null); setShowUpload(false); }}
            onCancel={() => setShowUpload(false)}
            canLinkFile={supportsFileLink()}
            fileLink={fileLink?.projectId === story.id ? fileLink : null}
            fileLinkError={fileLinkError}
            autoPublish={autoPublish} onToggleAutoPublish={() => setAutoPublish((value) => !value)}
            onLinkFile={linkLocalFile} onUnlinkFile={unlinkLocalFile} onPublishFile={publishLocalFile} />
        </SourceSheet>
      )}

      {showNewDialog && (
        <NewPrototypeDialog c={c} groups={allGroups} restoreFocus={newDialogReturnFocusRef.current} onClose={() => setShowNewDialog(false)} onCreate={onNewProject} />
      )}
      <HubChangelogDialog c={c} open={changelog.isOpen} onClose={changelog.close} newSince={changelog.newSince} />
      {touchFull && effStory && (
        <div className="eon-touch-full" style={{ background: canvasBg }}>
          <iframe ref={touchFullRef} className="eon-touch-full-frame" style={touchFullCrop} title={`${effStory.title}, full screen`}
            sandbox={PROTOTYPE_SANDBOX} srcDoc={injectFullViewExit(renderStory(effStory, protoTheme, media, args))} />
          <p className="eon-mirror-notice" role="status">Double-tap to exit</p>
        </div>
      )}
      {switcherOpen && (
        <PrototypeSwitcher c={c} projects={projects} identifierFor={linearIdentifier}
          onPick={(project) => { setSwitcherOpen(false); setView("stories"); selectStory(project); }}
          onClose={() => setSwitcherOpen(false)} />
      )}
      <ToastHost c={c} toasts={[...toasts, ...errorToasts]} onDismiss={(toastId) => {
        if (errorToasts.some((toast) => toast.toastId === toastId)) setErrorToasts((current) => current.filter((toast) => toast.toastId !== toastId));
        else onDismissToast?.(toastId);
      }} />
    </div>
  );
}

function WorkspaceSidebar({
  c, media, view, setView, query, setQuery, sections, groupBy, setGroupBy, activeId, splitId, onSelect, isAdmin,
  canSplit, onOpenSplit,
  onNewProject, dragId, setDragId, dropTargetId, setDropTargetId, handleDrop, canDropOn, onDragEnd,
  renamingId, setRenamingId, commitRename,
  renamingGroup, setRenamingGroup, commitGroupRename,
  storyMenuId, setStoryMenuId,
  deleteProjects, archiveProjects, downloadStory, moveStory, moveToGroup, allGroups, copiedPrompt, copySetupPrompt, userEmail, onOpenAdmin, onSignOut,
  onOpenDesign, onOpenPrompts, onOpenTracking,
  changelog,
  linearByProject,
  unreadByProject,
  resize,
  isDrawer, onClose, collapsed = false, onToggleCollapse, peeking = null, onPeekStart, onPeekEnd,
  comparisons = [], comparisonsLoaded = false, activeComparisonId = null, onSelectComparison, onNewComparison,
}) {
  const hasResults = sections.length > 0;
  const [collapsedGroups, setCollapsedGroups] = useState({});
  // Archived stays folded until opened, searched, or holding the open prototype.
  const isCollapsed = (section) => collapsedGroups[section.key]
    ?? (section.kind === "archived" && !query.trim() && !section.items.some((item) => item.id === activeId));
  const itemsById = Object.fromEntries(sections.flatMap((section) => section.items.map((item) => [item.id, item])));
  // Bulk selection: a row's Select, or Cmd/Ctrl- or Shift-click, gives every
  // row a checkbox and docks a bar of actions above the footer.
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const anchorRef = useRef(null);
  const selected = [...selectedIds].filter((id) => itemsById[id]);
  const allArchived = selected.length > 0 && selected.every((id) => itemsById[id].archived_at);
  const visibleIds = sections.flatMap((section) => (isCollapsed(section) ? [] : section.items.map((item) => item.id)));
  const toggleSelected = (id, range) => {
    const anchor = anchorRef.current ?? (selecting ? null : activeId);
    setSelectedIds((current) => {
      const next = new Set(selecting ? current : []);
      if (range && visibleIds.includes(anchor)) {
        const [from, to] = [visibleIds.indexOf(anchor), visibleIds.indexOf(id)].sort((a, b) => a - b);
        visibleIds.slice(from, to + 1).forEach((itemId) => next.add(itemId));
      } else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    if (!range) anchorRef.current = id;
    setSelecting(true);
  };
  const toggleSection = (section) => {
    const ids = section.items.map((item) => item.id);
    const all = ids.every((id) => selectedIds.has(id));
    setSelectedIds((current) => {
      const next = new Set(current);
      ids.forEach((id) => (all ? next.delete(id) : next.add(id)));
      return next;
    });
  };
  const exitSelecting = () => {
    setSelecting(false);
    setSelectedIds(new Set());
    anchorRef.current = null;
    if (storyMenuId === "bulk") setStoryMenuId(null);
  };
  // Escape ends selecting before anything else, a drawer included. Shift-click
  // keeps focus where it was, so this listens on the document, not the list.
  useEffect(() => {
    if (!selecting) return undefined;
    const onKeyDown = (event) => {
      if (event.key !== "Escape" || storyMenuId || event.target.closest?.("input, textarea")) return;
      event.preventDefault();
      event.stopPropagation();
      exitSelecting();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [selecting, storyMenuId]);
  const [menuRect, setMenuRect] = useState(null);
  // Which face of the row menu is showing: its actions, or the group picker.
  const [menuPanel, setMenuPanel] = useState("actions");
  const menuTriggerRef = useRef(null);
  const listRef = useRef(null);
  const drawerRef = useDrawerFocus(isDrawer, onClose);

  // The menu is fixed to where the trigger was, so scrolling the list would
  // leave it stranded. Close instead of chasing.
  useEffect(() => {
    setMenuPanel("actions");
    if (!storyMenuId) { setMenuRect(null); return undefined; }
    const node = listRef.current;
    const close = () => setStoryMenuId(null);
    node?.addEventListener("scroll", close, { passive: true });
    window.addEventListener("resize", close);
    return () => {
      node?.removeEventListener("scroll", close);
      window.removeEventListener("resize", close);
    };
  }, [storyMenuId, setStoryMenuId]);

  // The group list both a row's menu and the bulk bar move prototypes with.
  const groupPicker = (ids, onDone) => <>
    <div className="eon-menu-groups">
      {allGroups.map((group) => {
        const isCurrent = ids.every((id) => (itemsById[id]?.group_name || "General") === group);
        return (
          <button key={group} className="eon-buttonish" role="menuitemradio" aria-checked={isCurrent}
            onClick={() => { moveToGroup(ids, group); onDone(); }} style={{ color: c.text }}>
            <span className="eon-menu-check">{isCurrent && <Check size={14} />}</span>
            <span className="eon-menu-label">{group}</span>
          </button>
        );
      })}
    </div>
    {menuPanel === "new-group" ? (
      <input autoFocus className="eon-menu-input" placeholder="Group name" aria-label="New group name"
        onKeyDown={(event) => {
          if (event.key === "Enter" && event.currentTarget.value.trim()) { moveToGroup(ids, event.currentTarget.value); onDone(); }
          if (event.key === "Escape") { event.stopPropagation(); setMenuPanel("groups"); }
        }}
        style={{ background: c.raised, borderColor: c.brand, color: c.text }} />
    ) : (
      <button className="eon-buttonish" role="menuitem" onClick={() => setMenuPanel("new-group")} style={{ color: c.text }}><Plus size={14} /> New group…</button>
    )}
  </>;

  return (
    <aside
      data-tutorial="prototype-library"
      ref={drawerRef}
      className={`eon-sidebar${peeking === null ? "" : peeking ? " is-peeking" : " is-peek"}`}
      role={isDrawer ? "dialog" : "navigation"}
      aria-modal={isDrawer || undefined}
      aria-label="Prototype navigation"
      onMouseEnter={peeking === null ? undefined : onPeekStart}
      onMouseLeave={peeking === null ? undefined : onPeekEnd}
      onFocusCapture={peeking === null ? undefined : onPeekStart}
      onBlurCapture={peeking === null ? undefined : (event) => endPeekOnBlur(event, onPeekEnd)}
      style={{
        background: c.nav,
        borderColor: c.border,
        ...(!isDrawer ? { width: resize.width, flexBasis: resize.width } : {}),
      }}
    >
      {!isDrawer && <SidebarResizeHandle resize={resize} label="Resize prototype navigation" />}
      <div className="eon-sidebar-head" style={{ borderColor: c.border }}>
        <div className="eon-brand-row">
          <DesignHubSwitcher
            active="prototypes"
            c={c}
            onSelect={(product) => {
              if (product === "design") onOpenDesign?.();
              if (product === "prompts") onOpenPrompts?.();
              if (product === "tracking") onOpenTracking?.();
            }}
          />
          {isDrawer && <button data-drawer-close className="eon-buttonish eon-icon-button" onClick={onClose} aria-label="Close prototype navigation" style={{ color: c.muted }}><X size={17} /></button>}
          {!isDrawer && onToggleCollapse && (
            <button data-sidebar-toggle className="eon-buttonish eon-icon-button" onClick={onToggleCollapse}
              aria-label={collapsed ? "Keep the sidebar open" : "Collapse the sidebar"}
              title={collapsed ? "Keep the sidebar open ([)" : "Collapse the sidebar ([)"}
              style={{ color: c.muted }}>
              {collapsed ? <PanelLeftOpen size={17} aria-hidden="true" /> : <PanelLeftClose size={17} aria-hidden="true" />}
            </button>
          )}
        </div>
        <Tabs value={view} onValueChange={(item) => { setView(item); if (isDrawer) onClose(); }}>
          <TabsList variant="line" className="eon-tabs" aria-label="Prototype library view" style={tabsStyle(c)}>
            <TabsTrigger variant="line" value="stories">Prototypes</TabsTrigger>
            <TabsTrigger variant="line" value="media">Media</TabsTrigger>
            <TabsTrigger variant="line" value="compare">Comparison</TabsTrigger>
          </TabsList>
        </Tabs>
        {view === "stories" && (
          <div className="eon-sidebar-search-row">
            <div className="eon-sidebar-search">
              <Search aria-hidden="true" />
              <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search prototypes" aria-label="Search prototypes"
                style={{ minHeight: 40, paddingLeft: 34, background: c.raised, borderColor: c.border, color: c.text }} />
              {!query && <kbd className="eon-search-kbd" title="Jump to any prototype" style={{ color: c.muted, borderColor: c.border }}>{SHORTCUT_MOD}K</kbd>}
            </div>
            <Button className="eon-buttonish eon-sidebar-new" type="button" onClick={onNewProject}
              title="New prototype" aria-label="New prototype"
              style={{ background: c.primary, color: c.primaryText }}>
              <Plus size={16} aria-hidden="true" />
            </Button>
          </div>
        )}
        {view === "compare" && (
          <div className="eon-sidebar-search-row">
            <Button className="eon-buttonish eon-sidebar-new-wide" type="button" onClick={() => { onNewComparison(); if (isDrawer) onClose(); }}
              style={{ flex: 1, minHeight: 40, background: c.primary, color: c.primaryText, borderRadius: "var(--radius-md)", fontSize: 13, fontWeight: 600 }}>
              <Plus size={15} aria-hidden="true" /> New comparison
            </Button>
          </div>
        )}
        {view === "stories" && (
          <div className="eon-sidebar-tools">
            <button data-tutorial="setup-prompt" className="eon-buttonish eon-sidebar-setup" type="button" onClick={copySetupPrompt}
              title="Copy the prompt that teaches Claude to build for this hub"
              style={{ color: copiedPrompt ? c.brand : c.muted }}>
              {copiedPrompt ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              {copiedPrompt ? "Copied setup prompt" : "Copy setup prompt"}
            </button>
          </div>
        )}
      </div>

      {view === "stories" && (
        <div className="eon-sidebar-group-by">
          <LiquidSegmentedControl
            options={[{ value: "status", label: "Status" }, { value: "groups", label: "Groups" }]}
            value={groupBy}
            onValueChange={setGroupBy}
            c={c}
            className="eon-group-by"
            ariaLabel="Organize prototypes by"
          />
        </div>
      )}

      <div ref={listRef} className="eon-story-list">
        {view === "stories" ? <>
          {!hasResults && (
            <div className="eon-sidebar-empty" style={{ color: c.muted }}>
              <Search size={18} />
              <strong style={{ color: c.text }}>No prototypes found</strong>
              <span>Try a different name or group.</span>
            </div>
          )}
          {sections.map((section) => (
          <div key={section.key} style={{ marginBottom: 10 }}>
            {section.kind === "group" && renamingGroup === section.label ? (
              <div className="eon-group-label">
                <ChevronDown size={13} color={c.muted} />
                <input autoFocus defaultValue={section.label} aria-label={`Rename group ${section.label}`} className="eon-group-rename"
                  onBlur={(event) => commitGroupRename(section.label, event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                    if (event.key === "Escape") setRenamingGroup(null);
                  }}
                  style={{ background: c.raised, borderColor: c.brand, color: c.text }} />
              </div>
            ) : (
              <div className="eon-group-label-row">
                {selecting && (() => {
                  const count = section.items.filter((item) => selectedIds.has(item.id)).length;
                  const all = count === section.items.length;
                  const SectionCheck = all ? SquareCheck : count ? SquareMinus : Square;
                  return (
                    <button className="eon-buttonish eon-section-check" onClick={() => toggleSection(section)} aria-pressed={all}
                      aria-label={`${all ? "Deselect" : "Select"} every prototype in ${section.label}`} style={{ color: count ? c.brand : c.muted }}>
                      <SectionCheck size={15} aria-hidden="true" />
                    </button>
                  );
                })()}
                <button className="eon-buttonish eon-group-toggle" onClick={() => setCollapsedGroups((current) => ({ ...current, [section.key]: !isCollapsed(section) }))}
                  aria-expanded={!isCollapsed(section)} style={{ color: c.muted }}>
                  <ChevronDown size={13} className={isCollapsed(section) ? "is-collapsed" : ""} />
                  {section.kind === "archived" && <Archive size={12} aria-hidden="true" />}
                  {section.kind === "status" && (
                    <span className={`eon-status-dot${section.empty ? " is-empty" : ""}`} aria-hidden="true"
                      style={{ "--status-color": section.color || c.muted }} />
                  )}
                  {section.label}
                </button>
                {/* Statuses come from Linear, so only the team's own groups can be renamed. */}
                {section.kind === "group" && (
                  <button className="eon-buttonish eon-group-edit" onClick={() => setRenamingGroup(section.label)} aria-label={`Rename group ${section.label}`} title="Rename group" style={{ color: c.muted }}>
                    <Pencil size={12} />
                  </button>
                )}
              </div>
            )}
            {!isCollapsed(section) && section.items.map((item, itemIndex) => {
              const active = activeId === item.id;
              const checked = selecting && selectedIds.has(item.id);
              const inSplit = splitId === item.id;
              const identifier = linearIdentifier(item);
              const connection = linearConnectionState(linearByProject[item.id], identifier, c);
              return (
                <div className={`eon-story-row${checked ? " is-selected" : ""}${activeId && !active && !inSplit && !selecting ? " is-dim" : ""}`} key={item.id} draggable data-story-menu={item.id}
                  onDragStart={(event) => { startPrototypeDrag(event, item.id); setDragId(item.id); }}
                  onDragEnd={onDragEnd}
                  onDragOver={(event) => { if (canDropOn(item.id)) { event.preventDefault(); setDropTargetId(item.id); } }}
                  onDragLeave={() => setDropTargetId((current) => current === item.id ? null : current)}
                  onDrop={() => handleDrop(item.id)}
                  style={{ "--row-selected": `color-mix(in srgb, ${c.brand} 14%, transparent)`, background: active ? c.active : "transparent", borderTopColor: dropTargetId === item.id && dragId !== item.id ? c.brand : "transparent", opacity: dragId === item.id ? 0.45 : undefined }}>
                  {renamingId === item.id ? (
                    <div className="eon-story-rename">
                      <Circle size={13} color={c.brand} />
                      <input autoFocus defaultValue={item.title} aria-label={`Rename ${item.title}`}
                        onBlur={(event) => commitRename(item.id, event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") event.currentTarget.blur();
                          if (event.key === "Escape") setRenamingId(null);
                        }}
                        style={{ background: c.raised, borderColor: c.brand, color: c.text }} />
                    </div>
                  ) : (
                    <button className="eon-buttonish eon-story-select"
                      onMouseDown={(event) => { if (event.shiftKey) event.preventDefault(); }}
                      onClick={(event) => {
                        if (selecting || event.metaKey || event.ctrlKey || event.shiftKey) { toggleSelected(item.id, event.shiftKey); return; }
                        onSelect(item); setView("stories"); setStoryMenuId(null); if (isDrawer) onClose();
                      }}
                      onDoubleClick={selecting ? undefined : () => setRenamingId(item.id)}
                      title={selecting ? undefined : `Double-click to rename · ${SHORTCUT_MOD.trim()}-click to select${canSplit ? " · drag onto the canvas to open side by side" : ""}`}
                      aria-pressed={selecting ? checked : undefined}
                      aria-label={`${item.title}, ${identifier ? `${identifier}, ` : ""}${connection.label}${item.archived_at ? ", archived" : ""}${inSplit ? ", open in split view" : ""}`} aria-current={active ? "page" : undefined}
                      style={{ color: active ? c.text : item.archived_at ? c.muted : c.secondary, fontWeight: active ? 600 : 400 }}>
                      {selecting && (
                        <span className="eon-story-check" aria-hidden="true" style={{ color: checked ? c.brand : c.muted }}>
                          {checked ? <SquareCheck size={15} /> : <Square size={15} />}
                        </span>
                      )}
                      {identifier && <span className="eon-issue-chip" aria-hidden="true" style={{ "--status-color": connection.color }}>{identifier}</span>}
                      <span className="eon-story-title">{item.title}</span>
                      {inSplit && <Columns2 className="eon-story-split" size={13} aria-hidden="true" style={{ color: c.muted }} />}
                      {unreadByProject[item.id] > 0 && <span className="eon-unread-count" style={{ background: c.brand, color: c.primaryText }}>{unreadByProject[item.id]}</span>}
                    </button>
                  )}
                  {renamingId !== item.id && !selecting && (
                    <div style={{ position: "relative", flexShrink: 0 }}>
                      <button ref={(node) => { if (storyMenuId === item.id) menuTriggerRef.current = node; }}
                        className="eon-buttonish eon-icon-button"
                        onClick={(event) => {
                          const opening = storyMenuId !== item.id;
                          menuTriggerRef.current = event.currentTarget;
                          setMenuRect(opening ? event.currentTarget.getBoundingClientRect() : null);
                          setStoryMenuId(opening ? item.id : null);
                        }}
                        aria-label={`Actions for ${item.title}`} aria-expanded={storyMenuId === item.id} aria-haspopup="menu" style={{ color: c.muted }}>
                        <MoreHorizontal size={16} />
                      </button>
                      {storyMenuId === item.id && menuRect && (
                        <FloatingMenu c={c} anchor={menuRect} storyId={item.id} triggerRef={menuTriggerRef} onClose={() => setStoryMenuId(null)}
                          itemCount={menuPanel === "actions" ? (canSplit ? 9 : 8) : Math.min(allGroups.length, 6) + 2}>
                          {menuPanel === "actions" ? <>
                            {canSplit && (
                              <button className="eon-buttonish" role="menuitem" disabled={active || inSplit}
                                onClick={() => { onOpenSplit(item); setStoryMenuId(null); if (isDrawer) onClose(); }} style={{ color: c.text }}>
                                <Columns2 size={14} /> Open in split view
                              </button>
                            )}
                            <button className="eon-buttonish" role="menuitem" onClick={() => { setRenamingId(item.id); setStoryMenuId(null); }} style={{ color: c.text }}><Pencil size={14} /> Rename</button>
                            <button className="eon-buttonish" role="menuitem" disabled={itemIndex === 0} onClick={() => { moveStory(item.id, -1); setStoryMenuId(null); }} style={{ color: c.text }}><ArrowUp size={14} /> Move up</button>
                            <button className="eon-buttonish" role="menuitem" disabled={itemIndex === section.items.length - 1} onClick={() => { moveStory(item.id, 1); setStoryMenuId(null); }} style={{ color: c.text }}><ArrowDown size={14} /> Move down</button>
                            <button className="eon-buttonish" role="menuitem" aria-haspopup="menu" onClick={() => setMenuPanel("groups")} style={{ color: c.text }}><FolderInput size={14} /> Move to group</button>
                            <button className="eon-buttonish" role="menuitem" onClick={() => { setStoryMenuId(null); toggleSelected(item.id, false); }} style={{ color: c.text }}><SquareCheck size={14} /> Select</button>
                            <button className="eon-buttonish" role="menuitem" onClick={() => { setStoryMenuId(null); downloadStory(item); }} style={{ color: c.text }}><Download size={14} /> Download</button>
                            <button className="eon-buttonish" role="menuitem" onClick={() => { archiveProjects([item.id], !item.archived_at); setStoryMenuId(null); }} style={{ color: c.text }}>
                              {item.archived_at ? <><ArchiveRestore size={14} /> Restore</> : <><Archive size={14} /> Archive</>}
                            </button>
                            <button className="eon-buttonish" role="menuitem" onClick={() => { setStoryMenuId(null); deleteProjects([item.id]); }} style={{ color: c.danger }}><Trash2 size={14} /> Delete</button>
                          </> : <>
                            <button autoFocus className="eon-buttonish eon-menu-back" role="menuitem" onClick={() => setMenuPanel("actions")} style={{ color: c.muted }}><ChevronLeft size={14} /> Move to group</button>
                            {groupPicker([item.id], () => setStoryMenuId(null))}
                          </>}
                        </FloatingMenu>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          ))}
        </> : view === "compare" && comparisons.length > 0 ? (
          <div role="list" aria-label="Comparisons">
            {comparisons.map((item) => {
              const active = activeComparisonId === item.id;
              return (
                <div role="listitem" className="eon-story-row" key={item.id}
                  style={{ background: active ? c.active : "transparent", borderTopColor: "transparent" }}>
                  <button className="eon-buttonish eon-story-select" aria-current={active ? "page" : undefined}
                    onClick={() => { onSelectComparison(item.id); if (isDrawer) onClose(); }}
                    style={{ color: active ? c.text : c.secondary, fontWeight: active ? 600 : 400 }}>
                    <Columns2 size={13} aria-hidden="true" style={{ color: active ? c.brand : c.muted, flexShrink: 0 }} />
                    <span className="eon-story-title">{item.title}</span>
                    <span className="eon-compare-row-meta" style={{ color: c.muted }}>
                      {new Date(item.updated_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        ) : view === "compare" ? (
          <div className="eon-sidebar-mode-info" style={{ color: c.muted }}>
            <span className="eon-sidebar-mode-icon eon-accent-icon" style={{ background: c.active, color: c.brand }}><Columns2 size={18} /></span>
            <strong style={{ color: c.text }}>Before and after</strong>
            <span>{comparisonsLoaded ? "Put two designs side by side and drag the handle to compare. Shared with the team." : "Loading comparisons…"}</span>
          </div>
        ) : (
          <div className="eon-sidebar-mode-info" style={{ color: c.muted }}>
            <span className="eon-sidebar-mode-icon eon-accent-icon" style={{ background: c.active, color: c.brand }}><Upload size={18} /></span>
            <strong style={{ color: c.text }}>Shared media</strong>
            <span>Logos, images, and tokens stay in sync across every prototype.</span>
          </div>
        )}
      </div>

      {selecting && view === "stories" && (
        <div className="eon-bulk-bar" role="toolbar" aria-label="Selected prototypes" style={{ background: c.panel, borderColor: c.border, boxShadow: hubShadow(c) }}>
          <div className="eon-bulk-head">
            <span aria-live="polite" style={{ color: c.text }}>{selected.length ? `${selected.length} selected` : "Select prototypes"}</span>
            <button className="eon-buttonish eon-bulk-done" onClick={exitSelecting} title="Done (Esc)" style={{ color: c.brand }}>Done</button>
          </div>
          <div className="eon-bulk-actions">
            <button className="eon-buttonish" data-story-menu="bulk" disabled={!selected.length}
              onClick={(event) => {
                const opening = storyMenuId !== "bulk";
                menuTriggerRef.current = event.currentTarget;
                setMenuRect(opening ? event.currentTarget.getBoundingClientRect() : null);
                setStoryMenuId(opening ? "bulk" : null);
              }}
              aria-haspopup="menu" aria-expanded={storyMenuId === "bulk"} style={{ borderColor: c.border, color: c.text }}>
              <FolderInput size={14} aria-hidden="true" /> Move
            </button>
            <button className="eon-buttonish" disabled={!selected.length} onClick={() => { archiveProjects(selected, !allArchived); exitSelecting(); }}
              style={{ borderColor: c.border, color: c.text }}>
              {allArchived ? <><ArchiveRestore size={14} aria-hidden="true" /> Restore</> : <><Archive size={14} aria-hidden="true" /> Archive</>}
            </button>
            <button className="eon-buttonish" disabled={!selected.length} onClick={() => { deleteProjects(selected); exitSelecting(); }}
              style={{ borderColor: c.border, color: c.danger }}>
              <Trash2 size={14} aria-hidden="true" /> Delete
            </button>
          </div>
          {storyMenuId === "bulk" && menuRect && (
            <FloatingMenu c={c} anchor={menuRect} storyId="bulk" triggerRef={menuTriggerRef} onClose={() => setStoryMenuId(null)}
              itemCount={Math.min(allGroups.length, 6) + 1}>
              {groupPicker(selected, exitSelecting)}
            </FloatingMenu>
          )}
        </div>
      )}

      <HubSidebarFooter
        c={c}
        userEmail={userEmail}
        isAdmin={isAdmin}
        onOpenAdmin={onOpenAdmin}
        onSignOut={onSignOut}
        changelog={changelog}
      />
    </aside>
  );
}

/* ---- One row. Identity on the left, how-you-are-looking on the right.
   Anything that edits the prototype's source or its links lives in the
   context panel, not up here. ---- */
function WorkspaceToolbar({
  c, view, story, liveLinear, linearId, coViewers = [],
  navDrawer, navOpen, onOpenNav, navCollapsed, onExpandNav, inspectorDrawer, inspectorOpen, onToggleInspector,
  openFull, fullOpensTab, viewport, setViewport, layout, setLayout,
  saveState, onRetrySave, onOpenLinear,
  showMirror, mirrorView, mirrorTransport, frameRef,
}) {
  const linearConnection = linearConnectionState(liveLinear, linearId, c);
  return (
    <header className="eon-toolbar" style={{ background: c.bg, borderColor: c.border }}>
      <div className="eon-toolbar-primary">
        {navDrawer && !navOpen && (
          <button
            data-tutorial="nav-toggle"
            className="eon-buttonish eon-icon-button"
            onClick={onOpenNav}
            aria-label="Open prototype navigation"
            style={{ color: c.muted, boxShadow: hubShadow(c) }}
          >
            <Menu size={17} />
          </button>
        )}
        {!navDrawer && navCollapsed && (
          <button
            data-tutorial="nav-toggle"
            data-sidebar-toggle
            className="eon-buttonish eon-icon-button"
            onClick={onExpandNav}
            aria-label="Show the sidebar"
            title="Show the sidebar ([)"
            style={{ color: c.muted }}
          >
            <PanelLeftOpen size={17} />
          </button>
        )}
        <div data-tutorial="prototype-title" className="eon-toolbar-title">
          <span>{view === "media" ? "Shared media" : view === "compare" ? "Before and after" : story.title}</span>
          {view === "stories" && (
            <button
              data-tutorial="review-status"
              className={`eon-buttonish eon-status-button${linearId ? "" : " is-unlinked"}`}
              onClick={onOpenLinear}
              aria-label={`${linearConnection.label}. Open the Linear issue in the context panel`}
            >
              <Badge
                className="eon-story-status"
                title={linearConnection.kind === "connected" ? "Synced from Linear" : linearConnection.label}
                style={{
                  background: `color-mix(in srgb, ${linearConnection.color} 15%, transparent)`,
                  color: linearConnection.color,
                  border: 0,
                  fontWeight: 600,
                  gap: 5,
                }}
              >
                {linearConnection.kind === "error" && <AlertCircle size={12} aria-hidden="true" />}
                <span className="eon-story-status-label">{linearConnection.label}</span>
                {linearId && <span className="eon-story-status-id">{linearId}</span>}
              </Badge>
            </button>
          )}
        </div>
        {view === "stories" && <PresenceAvatars c={c} viewers={coViewers} />}
        <div className="eon-toolbar-spacer" style={{ flex: 1 }} />
        {view === "stories" && (
          <>
            <SaveIndicator c={c} state={saveState} onRetry={onRetrySave} />
            <div className="eon-toolbar-views">
              <LiquidSegmentedControl
                options={Object.keys(VIEWPORTS).map((key) => ({
                  value: key,
                  Icon: VP_ICON[key],
                  title: `${VIEWPORTS[key].label} (${Object.keys(VIEWPORTS).indexOf(key) + 1})`,
                  ariaLabel: `${VIEWPORTS[key].label} viewport`,
                  tutorial: key === "mobile" ? "viewport-mobile" : undefined,
                }))}
                value={viewport}
                onValueChange={setViewport}
                c={c}
                className="eon-icon-segment"
                ariaLabel="Prototype viewport"
                variant="icon"
                tutorial="viewports"
              />
              <LiquidSegmentedControl
                options={[["single", Square, "One screen"], ["grid", LayoutGrid, "Every state"]].map(([key, Icon, label]) => ({ value: key, Icon, title: `${label} (G)`, ariaLabel: label, tutorial: key === "grid" ? "layout-grid" : undefined }))}
                value={layout}
                onValueChange={setLayout}
                c={c}
                className="eon-icon-segment"
                ariaLabel="Canvas layout"
                variant="icon"
              />
            </div>
            {showMirror && <PhoneMirrorButton c={c} view={mirrorView} frameRef={frameRef} transport={mirrorTransport} />}
            <button className="eon-buttonish eon-secondary-button eon-full-button" onClick={openFull}
              aria-label={fullOpensTab ? "Open prototype at full size in a new tab" : "Open prototype in full view"}
              title={fullOpensTab ? "Open at full size in a new tab (F)" : "Open prototype in full view (F)"}
              style={{ borderColor: c.border, background: c.panel, color: c.secondary }}>
              {fullOpensTab ? <ExternalLink size={15} /> : <Maximize2 size={15} />} <span>Full view</span>
            </button>
            <button
              data-tutorial="review-toggle"
              className="eon-buttonish eon-icon-button"
              onClick={onToggleInspector}
              aria-label={inspectorOpen ? (inspectorDrawer ? "Close the context panel" : "Collapse the context panel") : "Open the context panel"}
              aria-pressed={inspectorOpen}
              title={inspectorOpen ? "Hide context panel" : "Show context panel"}
              style={{ color: inspectorOpen ? c.brand : c.muted, boxShadow: hubShadow(c) }}
            >
              {inspectorDrawer ? <MessageSquare size={16} /> : inspectorOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
            </button>
          </>
        )}
      </div>
    </header>
  );
}


/* ---- Floating pill bar over the canvas: prototype state pills, grid fan-out,
   prototype theme, canvas background. Zoom floats separately, bottom-right. ---- */
function CanvasControlBar({
  c, layout, effStory, args, setArg, gridOptions, effGridBy, setGridBy,
  protoTheme, setProtoTheme, canvasBg, setCanvasBg, segmented, compact,
}) {
  const [open, setOpen] = useState(false);
  const [stateExpanded, setStateExpanded] = useState(false);
  const sheetRef = useDrawerFocus(compact && open, () => setOpen(false));
  const firstControl = layout === "single" ? (effStory.controls || [])[0] : null;
  const activeSummary = firstControl ? args[firstControl.key] : (layout === "grid" ? effGridBy : protoTheme);
  const stateControls = layout === "single" ? (effStory.controls || []) : [];
  const hasStateControls = layout === "grid" || stateControls.length > 0;

  // On the canvas the control floats with no surface behind it, so a bare text
  // label would sit on whatever background the user picked. The sheet has a
  // panel under it and keeps its labels.
  const stateContent = (labelled) => (
    <>
      {stateControls.map((control) => {
        const control_ = segmented(control.options, args[control.key], (value) => setArg(control.key, value), false, control.label);
        // The sheet lays every option out at full width, so only the floating
        // bar needs the peek window. Its max-content track would shrink the
        // sheet's grid to the width of its labels.
        return labelled
          ? <ToolGroup key={control.key} label={control.label} c={c}>{control_}</ToolGroup>
          : (
            <PeekSegmented key={control.key} value={args[control.key]} optionsKey={control.options.join("\u0000")}
              surface={c.raised} onOpenChange={setStateExpanded}>
              {control_}
            </PeekSegmented>
          );
      })}
      {layout === "grid" && (labelled
        ? <ToolGroup key="grid" label="Lay out by" c={c}>{segmented(gridOptions, effGridBy, setGridBy)}</ToolGroup>
        : segmented(gridOptions, effGridBy, setGridBy, false, "Lay out by"))}
    </>
  );
  const appearanceContent = (
    <>
      {!(layout === "grid" && effGridBy === "themes") && <ToolGroup label="Theme" c={c}>{segmented(["light", "dark"], protoTheme, setProtoTheme)}</ToolGroup>}
      <ToolGroup label="Background" c={c}>
        <CanvasSwatches c={c} theme={protoTheme} value={canvasBg} onChange={setCanvasBg} />
      </ToolGroup>
    </>
  );

  useEffect(() => {
    if (!compact) setOpen(false);
  }, [compact]);

  // Narrow screens have no room for two clusters, so one sheet carries both.
  if (compact) {
    return (
      <div className="eon-mobile-controls">
        <button data-tutorial="canvas-controls" className="eon-buttonish eon-controls-trigger" onClick={() => setOpen(true)}
          aria-expanded={open} aria-haspopup="dialog" aria-controls="eon-mobile-controls-sheet"
          style={{ background: c.panel, color: c.text, boxShadow: c.float }}>
          <SlidersHorizontal size={16} aria-hidden="true" />
          <span>Controls</span>
          <span className="eon-controls-trigger-value" style={{ color: c.muted }}>{String(activeSummary || "")}</span>
        </button>
        {open && (
          <>
            <button className="eon-controls-scrim" onClick={() => setOpen(false)} aria-label="Close prototype controls" />
            <section ref={sheetRef} id="eon-mobile-controls-sheet" className="eon-controls-sheet" role="dialog" aria-modal="true" aria-labelledby="eon-mobile-controls-title"
              style={{ background: c.panel, color: c.text, boxShadow: "0 -20px 60px rgba(0,0,0,.32)" }}>
              <div className="eon-controls-sheet-head" style={{ borderColor: c.border }}>
                <div>
                  <strong id="eon-mobile-controls-title">Controls</strong>
                  <span style={{ color: c.muted }}>Prototype state and canvas appearance</span>
                </div>
                <button data-drawer-close className="eon-buttonish eon-icon-button" onClick={() => setOpen(false)} aria-label="Close prototype controls" style={{ color: c.muted }}><X size={17} /></button>
              </div>
              <div className="eon-controls-sheet-body">{stateContent(true)}{appearanceContent}</div>
            </section>
          </>
        )}
      </div>
    );
  }

  // Nothing to show when the prototype declares no states: an empty pill bar
  // reads as a broken control, not as an absent one.
  if (!hasStateControls) return null;

  return (
    <div data-tutorial="canvas-controls" className={`eon-ctlbar eon-ctlbar-float${stateExpanded ? " is-expanded" : ""}`}>
      {stateContent(false)}
    </div>
  );
}

/* ---- Bottom-right cluster: how you are looking at the prototype. Zoom is
   always out, theme and background sit one tap behind it. ---- */
function CanvasViewControls({
  c, scale, zoom, setZoom, layout, effGridBy, protoTheme, setProtoTheme,
  canvasBg, setCanvasBg, segmented, onScreenshot, shotState,
}) {
  // false, "hover" or "click". Resting on the button opens the options and moving
  // off closes them; a click keeps them open.
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const hoverTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  const onHover = (next, delay) => (event) => {
    if (event.pointerType !== "mouse") return;
    window.clearTimeout(hoverTimer.current);
    hoverTimer.current = window.setTimeout(() => setOpen((now) => (
      // The colour picker is a window of its own, so using it isn't leaving.
      now === "click" || (!next && document.activeElement?.type === "color") ? now : next
    )), delay);
  };

  useEffect(() => {
    if (!open) return undefined;
    const dismiss = (event) => {
      if (event.key === "Escape") { setOpen(false); return; }
      if (event.type === "pointerdown" && !wrapRef.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("keydown", dismiss);
    document.addEventListener("pointerdown", dismiss);
    return () => {
      document.removeEventListener("keydown", dismiss);
      document.removeEventListener("pointerdown", dismiss);
    };
  }, [open]);

  const surface = {
    background: c.panel,
    border: `1px solid ${c.border}`,
    boxShadow: c.float,
  };

  return (
    <>
    {/* The prototype is a frame of its own and swallows the pointer, so while the
        options are open this catches it leaving, and the click that closes them. */}
    {open && <div className="eon-viewctl-shield" aria-hidden="true" />}
    <div ref={wrapRef} className="eon-viewctl-float">
      {open && (
        <div className="eon-viewctl-popover" role="group" aria-label="Canvas appearance" style={surface}
          onPointerEnter={onHover("hover", 0)} onPointerLeave={onHover(false, 200)}>
          {!(layout === "grid" && effGridBy === "themes") && (
            <ToolGroup label="Theme" c={c}>{segmented(["light", "dark"], protoTheme, setProtoTheme)}</ToolGroup>
          )}
          <ToolGroup label="Background" c={c}>
            <CanvasSwatches c={c} theme={protoTheme} value={canvasBg} onChange={setCanvasBg} />
          </ToolGroup>
        </div>
      )}
      <div className="eon-zoom" style={surface}>
        {layout === "single" && (
          <>
            <button className="eon-buttonish eon-icon-button" onClick={() => setZoom((value) => Math.max(0.25, +(value - 0.1).toFixed(2)))} aria-label="Zoom out" style={{ color: c.muted }}><Minus size={15} /></button>
            <button className="eon-buttonish eon-zoom-value" onClick={() => setZoom(1)} title="Fit prototype to canvas" aria-label={`Zoom ${Math.round(scale * zoom * 100)}%. Fit prototype to canvas`} style={{ color: c.text }}>{Math.round(scale * zoom * 100)}%</button>
            <button className="eon-buttonish eon-icon-button" onClick={() => setZoom((value) => Math.min(4, +(value + 0.1).toFixed(2)))} aria-label="Zoom in" style={{ color: c.muted }}><Plus size={15} /></button>
            <span className="eon-viewctl-divider" style={{ background: c.border }} aria-hidden="true" />
          </>
        )}
        {layout === "single" && (
          <button className="eon-buttonish eon-icon-button" onClick={onScreenshot} disabled={shotState === "working"}
            aria-label={shotState === "done" ? "Screenshot copied" : shotState === "error" ? "Couldn't copy the screenshot" : "Copy a screenshot of the prototype"}
            title={shotState === "error" ? "Couldn't copy the screenshot" : "Copy screenshot"}
            style={{ color: shotState === "done" ? c.brand : shotState === "error" ? c.danger : c.muted }}>
            {shotState === "working" ? <Loader2 size={15} className="eon-spin" />
              : shotState === "done" ? <Check size={15} />
              : shotState === "error" ? <AlertCircle size={15} />
              : <Camera size={15} />}
          </button>
        )}
        <button className="eon-buttonish eon-icon-button" onClick={() => { window.clearTimeout(hoverTimer.current); setOpen((now) => (now === "click" ? false : "click")); }}
          onPointerEnter={onHover("hover", 80)} onPointerLeave={onHover(false, 200)}
          aria-label="Theme and background" aria-expanded={Boolean(open)}
          style={{ color: open ? c.brand : c.muted }}>
          <SlidersHorizontal size={15} />
        </button>
      </div>
    </div>
    </>
  );
}


function ToolGroup({ label, c, children }) {
  return <div className="eon-tool-group"><span style={{ color: c.muted }}>{label}</span>{children}</div>;
}

/* ---- Context panel: everything that is true about this prototype. Readiness
   and the three links stay visible without a tab; the tabs below hold only the
   two things that stream in over time. ---- */
function ReviewInspector({
  c, story, html, protoTheme, comments, activity = [], profile, tab, setTab, onCreateComment, patch,
  anchors, editLinear, setEditLinear,
  liveLinear, linearId, isLiveLinked, fileLink, isBuiltIn, fileSync, autoPublish,
  conflictBy, onPullTheirs, onOverwriteTheirs,
  onOpenSource,
  rememberedLink, onReconnect, fileLinkError,
  openRow, setOpenRow,
  resize, isDrawer, onClose, peeking = null, onPeekStart, onPeekEnd,
}) {
  const drawerRef = useDrawerFocus(isDrawer, onClose);
  const linearConnection = linearConnectionState(liveLinear, linearId, c);
  const toggleRow = (key) => setOpenRow((current) => (current === key ? null : key));

  const sourceValue = isLiveLinked ? fileLink?.name
    : story.prototype_html ? "Uploaded HTML"
    : isBuiltIn ? "Built-in demo"
    : "Nothing uploaded";

  const syncedAt = fileSync?.at || fileLink?.lastSyncAt;
  const syncLabel = fileSync?.phase === "conflict" ? "Paused"
    : fileSync?.phase === "syncing" ? "Syncing"
    : !autoPublish ? "Local only"
    : syncedAt ? `Synced ${new Date(syncedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
    : "Watching";

  const hasResolved = comments.some((comment) => comment.resolved_at);
  const animations = useMemo(() => extractAnimations(html), [html]);
  return (
    <aside
      data-tutorial="review-panel"
      ref={drawerRef}
      className={`eon-inspector${peeking === null ? "" : peeking ? " is-peeking" : " is-peek"}`}
      role={isDrawer ? "dialog" : undefined}
      aria-modal={isDrawer || undefined}
      aria-label="Prototype context"
      onMouseEnter={peeking === null ? undefined : onPeekStart}
      onMouseLeave={peeking === null ? undefined : onPeekEnd}
      onFocusCapture={peeking === null ? undefined : onPeekStart}
      onBlurCapture={peeking === null ? undefined : (event) => endPeekOnBlur(event, onPeekEnd)}
      style={{
        background: c.nav,
        borderColor: c.border,
        ...(!isDrawer ? { width: resize.width, flexBasis: resize.width } : {}),
      }}
    >
      {!isDrawer && <SidebarResizeHandle resize={resize} label="Resize the context panel" />}
      {isDrawer && (
        <div className="eon-inspector-mobile-head" style={{ borderColor: c.border }}>
          <strong>{story.title}</strong>
          <button data-drawer-close className="eon-buttonish eon-icon-button" onClick={onClose} aria-label="Close the context panel" style={{ color: c.muted }}><X size={17} /></button>
        </div>
      )}

      <div className="eon-context" style={{ borderColor: c.border }}>
        <ContextRow
          c={c} rowKey="assets" icon={Package} label="Assets" value={assetsSummary(animations)}
          valueTone={animations.length ? undefined : c.muted}
          open={openRow === "assets"} onToggle={() => toggleRow("assets")}
        >
          <AssetsList c={c} animations={animations} story={story} theme={protoTheme} device={stageDevice(html)} />
        </ContextRow>

        <ContextRow
          c={c} rowKey="source" icon={Upload} label="Source"
          valueText={isLiveLinked ? `${sourceValue}, ${syncLabel}` : sourceValue}
          value={isLiveLinked ? (
            <>
              {sourceValue}
              <span className={`eon-sync-chip${fileSync?.phase === "syncing" ? " is-syncing" : ""}`}
                style={{ background: c.raised, color: fileSync?.phase === "syncing" ? c.brand : c.muted }}>
                {syncLabel}
              </span>
            </>
          ) : sourceValue}
          valueTone={isLiveLinked ? c.brand : undefined} live={isLiveLinked}
          open={openRow === "source"} onToggle={() => toggleRow("source")}
          actions={(
            <>
              {rememberedLink && (
                <button className="eon-buttonish eon-context-action" onClick={onReconnect}
                  title={`Reconnect ${rememberedLink.name}`} style={{ borderColor: c.border, color: c.brand }}>
                  Reconnect
                </button>
              )}
              <button className="eon-buttonish eon-context-action" onClick={onOpenSource} style={{ borderColor: c.border, color: c.secondary }}>
                {story.prototype_html || isLiveLinked ? "Replace" : "Upload"}
              </button>
            </>
          )}
        >
          <p className="eon-context-note" style={{ color: c.muted }}>
            {isLiveLinked
              ? fileSync?.phase === "conflict"
                ? `Watching ${fileLink?.name} on your machine. Saves render here but aren't published.`
                : autoPublish
                ? `Watching ${fileLink?.name} on your machine. Every save renders here and publishes to your team.`
                : `Watching ${fileLink?.name} on your machine. Saves render here only until you publish.`
              : rememberedLink
                ? `${rememberedLink.name} was linked here before. Reconnect to resume live sync.`
                : story.prototype_html
                  ? "Rendering the HTML saved on this prototype. Your team sees the same file."
                  : isBuiltIn
                    ? "Rendering the built-in demo for this slug. Upload HTML to replace it."
                    : "Upload an HTML file to render this prototype."}
          </p>
          {fileLinkError && <p className="eon-context-note" role="alert" style={{ color: c.danger }}>{fileLinkError}</p>}
          {isLiveLinked && fileSync?.phase === "conflict" && (
            <div className="eon-sync-conflict" role="alert">
              <p className="eon-context-note" style={{ color: c.text }}>
                {conflictBy} changed this since your last sync. Publishing is paused.
              </p>
              <div className="eon-sync-conflict-actions">
                <button className="eon-buttonish eon-context-action" onClick={onPullTheirs} style={{ borderColor: c.border, color: c.brand }}>
                  Pull theirs into my file
                </button>
                <button className="eon-buttonish eon-context-action" onClick={onOverwriteTheirs} style={{ borderColor: c.border, color: c.secondary }}>
                  Overwrite with mine
                </button>
              </div>
            </div>
          )}
        </ContextRow>

        <ContextRow
          c={c} rowKey="linear" icon={LinearIcon} label="Linear" value={linearId || "Not linked"}
          valueTone={linearId ? undefined : c.muted}
          open={openRow === "linear"} onToggle={() => toggleRow("linear")}
          actions={story.issue_url ? (
            <a className="eon-buttonish eon-icon-button eon-context-icon" href={story.issue_url} target="_blank" rel="noreferrer"
              aria-label="Open in Linear" title="Open in Linear" style={{ color: c.muted }}>
              <ExternalLink size={14} />
            </a>
          ) : null}
        >
          <ContextLinkField
            c={c} label="Linear issue URL" value={story.issue_url || ""} placeholder="Paste a Linear issue URL"
            hasValue={Boolean(story.issue_url)} editing={editLinear} setEditing={setEditLinear}
            onChange={(value) => patch("issue_url", value)}
          />
          {linearId && <LinearCard c={c} story={story} live={liveLinear} identifier={linearId} issueUrl={story.issue_url} />}
          {!linearId && (
            <p className="eon-context-note" style={{ color: c.muted }}>
              {linearConnection.kind === "none" ? "Paste an issue URL to pull its status, assignee, and description." : linearConnection.label}
            </p>
          )}
        </ContextRow>

      </div>

      <Tabs value={tab} onValueChange={setTab} className="eon-inspector-tabs">
        <TabsList variant="line" className="eon-tabs eon-review-tabs" aria-label="Review" style={tabsStyle(c)}>
          <TabsTrigger variant="line" data-tutorial="comments-tab" value="comments">Comments</TabsTrigger>
          {(hasResolved || tab === "resolved") && <TabsTrigger variant="line" value="resolved">Resolved</TabsTrigger>}
          <TabsTrigger variant="line" data-tutorial="history-tab" value="history">History</TabsTrigger>
        </TabsList>
        {/* Comments and Resolved share one thread, so a draft survives switching between them. */}
        <TabsContent data-tutorial="comments-thread" value={tab === "resolved" ? "resolved" : "comments"} className="eon-inspector-content">
          <CommentThread c={c} comments={comments} profile={profile} projectId={story.id} onCreateComment={onCreateComment} anchors={anchors}
            filter={tab === "resolved" ? "resolved" : "open"} onFilterChange={(next) => setTab(next === "resolved" ? "resolved" : "comments")} />
        </TabsContent>
        <TabsContent data-tutorial="history-thread" value="history" className="eon-inspector-content">
          <HistoryTimeline c={c} activity={activity} currentUserId={profile?.id} />
        </TabsContent>
      </Tabs>
    </aside>
  );
}

function CanvasSwatches({ c, theme, value, onChange }) {
  return (
    <div className="eon-swatches">
      {[["Default", HUB[theme].bg], ["White", "#FFFFFF"], ["Black", "#000000"]].map(([name, background]) => (
        <button className="eon-buttonish eon-swatch-hit" key={name} onClick={() => onChange(background)} title={`${name} canvas`} aria-label={`${name} canvas`} aria-pressed={value === background}>
          <span style={{ background, boxShadow: value === background ? `0 0 0 2px ${c.brand}` : `0 0 0 1px ${c.border}` }} />
        </button>
      ))}
      <label className="eon-swatch-hit" title="Custom canvas color">
        <span className="eon-color-swatch" />
        <input type="color" value={value} onChange={(event) => onChange(event.target.value)} aria-label="Custom canvas background color" />
      </label>
    </div>
  );
}

/* ---- A row menu inside a scrolling, transformed panel cannot escape its
   clipping with z-index alone, so it renders in a portal, fixed to where the
   trigger was, and flips above the trigger when the bottom is close. ---- */
function FloatingMenu({ c, anchor, storyId, itemCount, triggerRef, onClose, children }) {
  const menuRef = useRef(null);
  // The menu lives at the end of <body>, far from its button in tab order, so
  // it takes focus itself: the first item on open and after a panel switch,
  // arrows to move, Escape or Tab to close back onto the button.
  useEffect(() => {
    const menu = menuRef.current;
    if (menu && !menu.contains(document.activeElement)) {
      menu.querySelector('[role^="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
    }
  });
  const onKeyDown = (event) => {
    if (event.key === "Escape" || event.key === "Tab") {
      // Only the menu closes; the drawer around it stays open.
      event.preventDefault();
      event.stopPropagation();
      onClose();
      triggerRef.current?.focus();
      return;
    }
    if (event.target.tagName === "INPUT") return;
    const items = [...menuRef.current.querySelectorAll('[role^="menuitem"]:not(:disabled)')];
    const index = items.indexOf(document.activeElement);
    const next = { ArrowDown: (index + 1) % items.length, ArrowUp: (index - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[event.key];
    if (next === undefined || !items.length) return;
    event.preventDefault();
    items[next].focus();
  };
  const WIDTH = 172;
  const height = 10 + itemCount * 40;
  const margin = 8;
  const gap = 6;
  const flipUp = anchor.bottom + gap + height > window.innerHeight - margin
    && anchor.top - gap - height > margin;
  const top = flipUp ? anchor.top - gap - height : anchor.bottom + gap;
  const left = Math.min(
    window.innerWidth - WIDTH - margin,
    Math.max(margin, anchor.right - WIDTH),
  );

  return createPortal(
    <div
      ref={menuRef}
      className="eon-story-menu is-floating"
      role="menu"
      data-story-menu={storyId}
      onKeyDown={onKeyDown}
      style={{
        top: Math.max(margin, top),
        left,
        width: WIDTH,
        transformOrigin: flipUp ? "bottom right" : "top right",
        background: c.panel,
        boxShadow: menuShadow(c),
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

/* ---- Prototype source lives behind a sheet: it is a setup task, and setup
   tasks must not permanently shrink the thing under review. ---- */
function SourceSheet({ c, story, onClose, children }) {
  const sheetRef = useDrawerFocus(true, onClose);
  return (
    <>
      <button className="eon-sheet-scrim" aria-label="Close prototype source" onClick={onClose} />
      <section ref={sheetRef} className="eon-sheet" role="dialog" aria-modal="true" aria-labelledby="eon-source-title"
        style={{ background: c.panel, borderColor: c.border, color: c.text, boxShadow: c.float }}>
        <div className="eon-sheet-head" style={{ borderColor: c.border }}>
          <div>
            <strong id="eon-source-title">Prototype source</strong>
            <span style={{ color: c.muted }}>{story.title}</span>
          </div>
          <button data-drawer-close className="eon-buttonish eon-icon-button" onClick={onClose} aria-label="Close prototype source" style={{ color: c.muted }}><X size={17} /></button>
        </div>
        <div className="eon-sheet-body">{children}</div>
      </section>
    </>
  );
}

/* ---- One fact about the prototype: label, current value, the actions that
   change it. Collapsed by default so the panel reads as a list, not a form. ---- */
function ContextRow({ c, rowKey, icon: Icon, label, value, valueText, valueTone, live, open, onToggle, actions, children }) {
  const bodyId = `eon-context-${rowKey}`;
  return (
    <div className="eon-context-row" data-tutorial={`context-${rowKey}`}>
      <div className="eon-context-row-head">
        <button className="eon-buttonish eon-context-row-main" onClick={onToggle} aria-expanded={open} aria-controls={bodyId} aria-label={`${label}: ${valueText ?? value}`}>
          <Icon size={14} style={{ color: c.muted }} aria-hidden="true" />
          <span className="eon-context-row-label" style={{ color: c.muted }}>{label}</span>
          <span className="eon-context-row-value" style={{ color: valueTone || c.text }}>
            {live && <span className="eon-live-dot" aria-hidden="true" />}
            {value}
          </span>
          <ChevronDown size={13} className={open ? "" : "is-collapsed"} style={{ color: c.muted }} aria-hidden="true" />
        </button>
        {actions && <div className="eon-context-row-actions">{actions}</div>}
      </div>
      {open && <div id={bodyId} className="eon-context-row-body">{children}</div>}
    </div>
  );
}

/* ---- A link is either shown with an Edit affordance or being edited. ---- */
function ContextLinkField({ c, label, value, placeholder, hasValue, editing, setEditing, onChange }) {
  if (hasValue && !editing) {
    return (
      <button className="eon-buttonish eon-text-button eon-context-edit" onClick={() => setEditing(true)} style={{ color: c.secondary }}>
        <Pencil size={12} aria-hidden="true" /> Edit link
      </button>
    );
  }
  return (
    <div className="eon-context-field">
      <Input aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder}
        style={{ minHeight: 40, background: c.raised, borderColor: c.border, color: c.text, borderRadius: "var(--radius-md)" }} />
      {hasValue && (
        <button className="eon-buttonish eon-text-button" onClick={() => setEditing(false)} style={{ color: c.brand }}>Done</button>
      )}
    </div>
  );
}


function CommentThread({ c, comments, profile, projectId, onCreateComment, anchors = {}, filter = "open", onFilterChange: setFilter = () => {} }) {
  const [draft, setDraft] = useState("");
  const [attachment, setAttachment] = useState(null); // { file, previewUrl }
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const scrollRef = useRef(null);
  const fileInputRef = useRef(null);
  const initialScroll = useRef(true);

  const openComments = comments.filter((comment) => !comment.resolved_at);
  const resolvedComments = comments.filter((comment) => comment.resolved_at);
  const shown = filter === "resolved" ? resolvedComments : openComments;

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const nearBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 160;
    const newestIsMine = comments.at(-1)?.author_id === profile?.id;
    if (initialScroll.current || nearBottom || newestIsMine) node.scrollTop = node.scrollHeight;
    initialScroll.current = false;
  }, [comments.length]);

  // A pin picked on the canvas brings its comment into view.
  useEffect(() => {
    if (!anchors.activeAnchorId) return;
    if (comments.find((comment) => comment.id === anchors.activeAnchorId)?.resolved_at) setFilter("resolved");
    const node = scrollRef.current?.querySelector(`[data-comment-id="${anchors.activeAnchorId}"]`);
    node?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [anchors.activeAnchorId]);

  const toggleResolved = async (comment) => {
    if (!anchors.onResolveComment) return;
    setError("");
    try {
      await anchors.onResolveComment(comment.id, !comment.resolved_at);
      if (anchors.activeAnchorId === comment.id) anchors.setActiveAnchorId?.(null);
    } catch (err) {
      setError(err.message || "Couldn't update the comment.");
    }
  };

  // Errors surface in the thread; the bubble stays in edit mode to retry.
  const editComment = async (comment, body) => {
    setError("");
    try { await anchors.onEditComment(comment.id, body); }
    catch (err) { setError(err.message || "Couldn't save your edit."); throw err; }
  };
  const deleteComment = async (comment) => {
    setError("");
    try { await anchors.onDeleteComment(comment.id); }
    catch (err) { setError(err.message || "Couldn't delete the comment."); }
  };

  const replyTo = async (comment, body) => {
    setError("");
    try { await onCreateComment(projectId, body, null, { reply_to: comment.id }); }
    catch (err) { setError(err.message || "Couldn't send your reply."); throw err; }
  };
  // What a tagged comment or reply says about Claude, until Claude is done with it.
  const runOf = (comment, id) => (comment.reactions?.some((item) => item.emoji === "✅") ? null : anchors.claudeRuns?.[id]);

  const toggleReaction = async (comment, emoji) => {
    if (!anchors.onToggleReaction) return;
    setError("");
    try {
      await anchors.onToggleReaction(comment.id, emoji);
    } catch (err) {
      setError(err.message || "Couldn't save the reaction.");
    }
  };

  // The preview is an object URL, so it has to be released by hand.
  useEffect(() => () => { if (attachment) URL.revokeObjectURL(attachment.previewUrl); }, [attachment]);

  const attach = (file) => {
    if (!file) return;
    if (!file.type?.startsWith("image/")) { setError("That file isn't an image."); return; }
    if (file.size > MAX_COMMENT_IMAGE_BYTES) { setError("Images need to be under 5 MB."); return; }
    setError("");
    setAttachment((current) => {
      if (current) URL.revokeObjectURL(current.previewUrl);
      return { file, previewUrl: URL.createObjectURL(file) };
    });
  };

  const clearAttachment = () => {
    setAttachment((current) => {
      if (current) URL.revokeObjectURL(current.previewUrl);
      return null;
    });
  };

  const onPaste = (event) => {
    const file = [...(event.clipboardData?.items || [])]
      .find((item) => item.kind === "file" && item.type.startsWith("image/"))?.getAsFile();
    if (!file) return; // Let plain text paste through untouched.
    event.preventDefault();
    attach(file);
  };

  const onDrop = (event) => {
    event.preventDefault();
    setDragging(false);
    attach([...(event.dataTransfer?.files || [])].find((file) => file.type.startsWith("image/")));
  };

  const submit = async () => {
    const body = draft.trim();
    if ((!body && !attachment && !anchors.pendingAnchor) || sending) return;
    if (!body && !attachment) return; // a bare pin still needs words or a picture
    const pendingAttachment = attachment;
    const anchor = anchors.pendingAnchor || null;
    setSending(true);
    setError("");
    setDraft("");
    setAttachment(null);
    try {
      const imageUrl = pendingAttachment ? await uploadCommentImage(pendingAttachment.file) : null;
      await onCreateComment(projectId, body, imageUrl, anchor);
      anchors.clearPendingAnchor?.();
      setFilter("open");
      if (pendingAttachment) URL.revokeObjectURL(pendingAttachment.previewUrl);
    } catch (err) {
      setDraft(body);
      setAttachment(pendingAttachment);
      setError(err.message || "Couldn't send your comment.");
    } finally {
      setSending(false);
    }
  };

  const canSend = Boolean(draft.trim() || attachment) && !sending;
  const finePointer = hasFinePointer();
  const canTag = Boolean(profile);
  const status = sending
    ? (attachment ? "Uploading image…" : "Sending comment…")
    : anchors.anchorMode ? (finePointer ? "Click the prototype to place the pin · Esc to cancel" : "Tap the prototype to place the pin")
    : tagsClaude(draft) && canTag ? "Claude starts on this once you send it"
    : !finePointer ? ""
    : canTag ? "Enter to send · tag @claude to get it fixed" : "Enter to send · paste or drop an image";

  return (
    <div className="eon-comments">
      <div ref={scrollRef} className="eon-comment-list" aria-live="polite">
        {shown.length === 0 ? (
          <div className="eon-comment-empty" style={{ color: c.muted }}>
            <span className="eon-comment-empty-icon eon-accent-icon" style={{ background: c.raised, color: c.brand }}>
              {filter === "resolved" ? <Check size={20} /> : <MessageSquare size={20} />}
            </span>
            <strong style={{ color: c.text }}>{filter === "resolved" ? "Nothing resolved yet" : "Start the conversation"}</strong>
          </div>
        ) : shown.map((comment) => (
          <CommentBubble key={comment.id} c={c} comment={comment} currentUserId={profile?.id} canTag={canTag}
            pinNumber={anchors.pinNumberById?.[comment.id]}
            active={anchors.activeAnchorId === comment.id}
            onSelect={() => (anchors.activeAnchorId === comment.id
              ? anchors.setActiveAnchorId?.(null)
              : anchors.jumpToAnchor?.(comment))}
            stateMismatch={Boolean(comment.anchor && anchors.canvasState
              && !anchorMatchesState(comment.anchor, anchors.canvasState.viewport, anchors.canvasState.args, anchors.canvasState.theme))}
            onJump={() => anchors.jumpToAnchor?.(comment)}
            seeking={anchors.seeking?.id === comment.id ? anchors.seeking : null}
            claude={runOf(comment, comment.id)} onAskClaude={() => anchors.onAskClaude?.(comment.id)}
            onReply={comment.resolved_at || comment.pending ? null : (body) => replyTo(comment, body)}
            onToggleResolved={anchors.onResolveComment ? () => toggleResolved(comment) : null}
            onToggleReaction={anchors.onToggleReaction ? (emoji) => toggleReaction(comment, emoji) : null}
            onEdit={anchors.onEditComment ? (body) => editComment(comment, body) : null}
            onDelete={anchors.onDeleteComment ? () => deleteComment(comment) : null}
            href={anchors.commentHref?.(comment.id)}>
            {comment.replies?.map((reply) => (
              <CommentBubble key={reply.id} isReply c={c} comment={reply} currentUserId={profile?.id} canTag={canTag}
                claude={runOf(comment, reply.id)} onAskClaude={() => anchors.onAskClaude?.(reply.id)}
                onEdit={anchors.onEditComment ? (body) => editComment(reply, body) : null}
                onDelete={anchors.onDeleteComment ? () => deleteComment(reply) : null} />
            ))}
          </CommentBubble>
        ))}
      </div>
      <div className="eon-comment-composer" style={{ borderColor: c.border }}
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
        onDrop={onDrop}>
        {anchors.pendingAnchor && (
          <div className="eon-composer-pin" style={{ borderColor: c.border, background: c.raised, color: c.secondary }}>
            <span className="eon-pin-dot" style={{ background: c.brand, color: c.primaryText }}><Pin size={11} /></span>
            <span>{anchors.pendingAnchor.quote ? `“${anchors.pendingAnchor.quote}”` : `Pinned · ${anchorStateLabel(anchors.pendingAnchor)}`}</span>
            <button type="button" className="eon-buttonish eon-text-button" onClick={() => anchors.clearPendingAnchor?.()}
              aria-label="Remove pin" style={{ color: c.muted }}><X size={13} /></button>
          </div>
        )}
        {attachment && (
          <div className="eon-composer-attachment" style={{ borderColor: c.border, background: c.raised }}>
            <img src={attachment.previewUrl} alt={`Attached image: ${attachment.file.name}`} />
            <button type="button" className="eon-buttonish eon-attachment-remove" onClick={clearAttachment}
              aria-label="Remove attached image" style={{ background: c.panel, borderColor: c.border, color: c.secondary }}>
              <X size={13} />
            </button>
          </div>
        )}
        <CommentInput c={c} canTag={canTag} value={draft} maxLength={4000} onChange={(event) => setDraft(event.target.value)} onPaste={onPaste}
          onKeyDown={(event) => { if (finePointer && event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); } }}
          placeholder={anchors.pendingAnchor ? "Describe what the pin points at…" : "Write a comment…"} aria-label="Write a comment"
          style={{ minHeight: 76, maxHeight: 180, resize: "vertical", background: c.raised, borderColor: error ? c.danger : dragging ? c.brand : c.border, color: c.text, borderRadius: "var(--radius-md)", fontSize: 14, lineHeight: 1.5 }} />
        <div className="eon-composer-meta">
          <input ref={fileInputRef} type="file" accept="image/*" hidden
            onChange={(event) => { attach(event.target.files?.[0]); event.target.value = ""; }} />
          {anchors.setAnchorMode && (
            <button type="button" className="eon-buttonish eon-attach-button" onClick={() => anchors.setAnchorMode(!anchors.anchorMode)}
              disabled={sending || !anchors.canPlacePin} aria-pressed={anchors.anchorMode}
              aria-label={anchors.anchorMode ? "Cancel pin placement" : "Pin this comment to the prototype"}
              title={anchors.canPlacePin ? "Pin this comment to a spot on the prototype" : "Pins are placed in single view"}
              style={{ borderColor: anchors.anchorMode ? c.brand : c.border, background: c.panel, color: anchors.anchorMode ? c.brand : c.secondary, opacity: sending || !anchors.canPlacePin ? 0.5 : 1 }}>
              <Pin size={15} />
            </button>
          )}
          <button type="button" className="eon-buttonish eon-attach-button" onClick={() => fileInputRef.current?.click()}
            disabled={sending} aria-label="Attach an image" title="Attach an image"
            style={{ borderColor: c.border, background: c.panel, color: c.secondary, opacity: sending ? 0.5 : 1 }}>
            <ImagePlus size={15} />
          </button>
          <span role={error ? "alert" : "status"} style={{ color: error ? c.danger : anchors.anchorMode ? c.brand : c.muted }}>{error || status}</span>
          <Button className="eon-buttonish" onClick={submit} disabled={!canSend}
            style={{ minWidth: 40, minHeight: 40, padding: 0, borderRadius: "var(--radius-md)", background: c.primary, color: c.primaryText, opacity: canSend ? 1 : 0.5 }} aria-label="Send comment">
            <Send size={15} />
          </Button>
        </div>
      </div>
    </div>
  );
}

const REACTION_EMOJI = ["👍", "❤️", "🔥", "🎉", "👀", "😕"];

// What a comment says after someone tags @claude in it.
const CLAUDE_RUN = {
  starting: "Calling Claude…",
  started: "Claude is on it.",
  queued: "Claude is already on this prototype. This one's next.",
};

// Claude's replies are saved under a teammate's account but shown as Claude.
const ClaudeIcon = ({ size, className }) => (
  <svg className={className} width={size} height={size} viewBox="0 0 100 100" fill="#D97757" aria-hidden="true">
    <path d="m19.6 66.5 19.7-11 .3-1-.3-.5h-1l-3.3-.2-11.2-.3L14 53l-9.5-.5-2.4-.5L0 49l.2-1.5 2-1.3 2.9.2 6.3.5 9.5.6 6.9.4L38 49.1h1.6l.2-.7-.5-.4-.4-.4L29 41l-10.6-7-5.6-4.1-3-2-1.5-2-.6-4.2 2.7-3 3.7.3.9.2 3.7 2.9 8 6.1L37 36l1.5 1.2.6-.4.1-.3-.7-1.1L33 25l-6-10.4-2.7-4.3-.7-2.6c-.3-1-.4-2-.4-3l3-4.2L28 0l4.2.6L33.8 2l2.6 6 4.1 9.3L47 29.9l2 3.8 1 3.4.3 1h.7v-.5l.5-7.2 1-8.7 1-11.2.3-3.2 1.6-3.8 3-2L61 2.6l2 2.9-.3 1.8-1.1 7.7L59 27.1l-1.5 8.2h.9l1-1.1 4.1-5.4 6.9-8.6 3-3.5L77 13l2.3-1.8h4.3l3.1 4.7-1.4 4.9-4.4 5.6-3.7 4.7-5.3 7.1-3.2 5.7.3.4h.7l12-2.6 6.4-1.1 7.6-1.3 3.5 1.6.4 1.6-1.4 3.4-8.2 2-9.6 2-14.3 3.3-.2.1.2.3 6.4.6 2.8.2h6.8l12.6 1 3.3 2 1.9 2.7-.3 2-5.1 2.6-6.8-1.6-16-3.8-5.4-1.3h-.8v.4l4.6 4.5 8.3 7.5L89 80.1l.5 2.4-1.3 2-1.4-.2-9.2-7-3.6-3-8-6.8h-.5v.7l1.8 2.7 9.8 14.7.5 4.5-.7 1.4-2.6 1-2.7-.6-5.8-8-6-9-4.7-8.2-.5.4-2.9 30.2-1.3 1.5-3 1.2-2.5-2-1.4-3 1.4-6.2 1.6-8 1.3-6.4 1.2-7.9.7-2.6v-.2H49L43 72l-9 12.3-7.2 7.6-1.7.7-3-1.5.3-2.8L24 86l10-12.8 6-7.9 4-4.6-.1-.5h-.3L17.2 77.4l-4.7.6-2-2 .2-3 1-1 8-5.5Z" />
  </svg>
);

// A comment's text box. Typing "@" offers Claude to anyone who can tag it: Enter,
// Tab or a click fills it in. The menu is portalled because some of these boxes
// sit in panels that scroll and clip.
function CommentInput({ c, canTag, inputRef, onChange, onKeyDown, ...props }) {
  const ownRef = useRef(null);
  const ref = inputRef || ownRef;
  const id = useId();
  const [menu, setMenu] = useState(null); // how much of the tag is typed, and where the box is
  const look = () => {
    const box = ref.current;
    const typed = canTag && box.selectionStart === box.selectionEnd ? tagBeingTyped(box.value, box.selectionStart) : 0;
    if (!typed) { setMenu(null); return; }
    const { left, top, bottom, width } = (box.closest(".eon-pin-composer") || box).getBoundingClientRect();
    setMenu({ typed, left, top, bottom, width });
  };
  // It follows the box. Closing here would let the next Enter send a half-typed tag.
  useEffect(() => {
    if (!menu) return undefined;
    window.addEventListener("scroll", look, true);
    return () => window.removeEventListener("scroll", look, true);
  }, [menu]);
  // Typed in rather than set, so undo still works and the caret stays put.
  const pick = () => {
    const box = ref.current;
    const caret = box.selectionStart;
    box.setSelectionRange(caret - menu.typed, box.value[caret] === " " ? caret + 1 : caret);
    document.execCommand("insertText", false, "@claude ");
  };
  return (
    <>
      <Textarea {...props} ref={ref} onSelect={look} onBlur={() => setMenu(null)}
        onChange={(event) => { onChange(event); look(); }}
        onKeyDown={(event) => {
          const takes = menu && !event.nativeEvent.isComposing && !event.shiftKey && ["Enter", "Tab", "Escape"].includes(event.key);
          if (!takes) { onKeyDown?.(event); return; }
          event.preventDefault();
          event.stopPropagation();
          if (event.key === "Escape") setMenu(null); else pick();
        }}
        aria-autocomplete={canTag ? "list" : undefined} aria-controls={menu ? id : undefined} aria-activedescendant={menu ? `${id}-claude` : undefined} />
      {menu && createPortal(
        <div id={id} className="eon-tag-menu" role="listbox" aria-label="Tag"
          style={{
            left: menu.left, width: menu.width, background: c.panel, boxShadow: menuShadow(c),
            ...(menu.top > 60 ? { top: menu.top - 6, translate: "0 -100%" } : { top: menu.bottom + 6 }),
          }}>
          <button id={`${id}-claude`} type="button" className="eon-buttonish" role="option" aria-selected="true" tabIndex={-1}
            onMouseDown={(event) => event.preventDefault()} onClick={pick} style={{ background: c.raised, color: c.text }}>
            <ClaudeIcon size={16} /> Claude <span style={{ color: c.muted }}>Fixes it for you</span>
          </button>
        </div>,
        document.body,
      )}
    </>
  );
}

function CommentBubble({
  c, comment, currentUserId, canTag, pinNumber, active, onSelect, stateMismatch, onJump, seeking, claude, onAskClaude, onToggleResolved,
  onToggleReaction, onReply, onEdit, onDelete, href, isReply = false, children,
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  // null, "reply", "edit", or "delete": an author's own comment can be changed in place.
  const [mode, setMode] = useState(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const author = comment.author || {};
  const name = author.full_name || author.email?.split("@")[0] || "Teammate";
  const mine = comment.author_id === currentUserId;
  const byClaude = comment.via === "claude";
  const resolved = Boolean(comment.resolved_at);
  const canChange = mine && !comment.pending && onEdit && onDelete;
  // A copy suggestion shows as old → new. Its stand-in body says the same thing
  // in plain text, so it is only shown once the author writes a note over it.
  const suggestion = comment.anchor?.quote && comment.anchor?.suggestion ? comment.anchor : null;
  const bodyIsSuggestion = Boolean(suggestion) && comment.body === suggestionBody(suggestion);
  const [copiedSuggestion, setCopiedSuggestion] = useState(false);
  const copySuggestion = () => {
    navigator.clipboard?.writeText(suggestion.suggestion).then(() => {
      setCopiedSuggestion(true);
      window.setTimeout(() => setCopiedSuggestion(false), 1600);
    }, () => {});
  };
  const replying = mode === "reply";
  const canSave = !saving && (replying ? Boolean(draft.trim()) : Boolean(draft.trim() || comment.image_url) && draft.trim() !== comment.body);
  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try { await (replying ? onReply : onEdit)(draft.trim()); setMode(null); }
    catch { /* The thread shows the error; keep the draft to retry. */ }
    finally { setSaving(false); }
  };
  const reactionGroups = useMemo(() => {
    const groups = new Map();
    (comment.reactions || []).forEach((reaction) => {
      const group = groups.get(reaction.emoji) || { emoji: reaction.emoji, count: 0, mine: false };
      group.count += 1;
      if (reaction.profile_id === currentUserId) group.mine = true;
      groups.set(reaction.emoji, group);
    });
    return [...groups.values()];
  }, [comment.reactions, currentUserId]);
  const editor = (
    <div className="eon-comment-edit">
      <CommentInput c={c} canTag={canTag} value={draft} autoFocus maxLength={4000} aria-label={replying ? "Write a reply" : "Edit your comment"} placeholder={replying ? "Reply…" : undefined}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") { event.stopPropagation(); setMode(null); }
          if (hasFinePointer() && event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); save(); }
        }}
        style={{ minHeight: replying ? 44 : 64, background: c.raised, borderColor: c.border, color: c.text, borderRadius: "var(--radius-md)", fontSize: 13, lineHeight: 1.5 }} />
      <div className="eon-comment-edit-actions">
        <button type="button" className="eon-buttonish eon-text-button" onClick={() => setMode(null)} style={{ color: c.muted }}>Cancel</button>
        <button type="button" className="eon-buttonish eon-comment-save" onClick={save} disabled={!canSave}
          style={{ background: c.primary, color: c.primaryText, opacity: canSave ? 1 : 0.5 }}>{replying ? (saving ? "Sending…" : "Reply") : (saving ? "Saving…" : "Save")}</button>
      </div>
    </div>
  );
  return (
    <article className="eon-comment" data-comment-id={comment.id}
      onClick={comment.anchor && onJump
        ? (event) => { if (!event.target.closest("button, a, textarea, input")) onJump(); }
        : undefined}
      style={{ opacity: comment.pending ? 0.6 : resolved ? 0.75 : 1, boxShadow: active ? `inset 2px 0 0 ${c.brand}` : "none", cursor: comment.anchor && onJump ? "pointer" : undefined }}>
      {byClaude
        ? <ClaudeIcon size={isReply ? 20 : 32} className="eon-comment-avatar" />
        : <ProfileIcon email={author.email} name={name} src={author.avatar_url} size={isReply ? 20 : 32} className="eon-comment-avatar" />}
      <div className="eon-comment-body">
        <div className="eon-comment-meta">
          {comment.anchor && (
            <button type="button" className="eon-buttonish eon-pin-dot" onClick={onSelect}
              aria-label={`Show pin ${pinNumber || ""} on the prototype`} aria-pressed={active}
              style={{ background: active ? c.brand : c.raised, color: active ? c.primaryText : c.brand, border: `1px solid ${active ? c.brand : c.border}` }}>
              {pinNumber || <Pin size={10} />}
            </button>
          )}
          <strong title={byClaude ? `From ${mine ? "your" : `${name}'s`} Claude` : undefined}>{byClaude ? "Claude" : mine ? "You" : name}</strong>
          {href && !comment.pending ? (
            <a className="eon-comment-time" href={href} title="Link to this comment" style={{ color: c.muted }}>
              <time dateTime={comment.created_at}>{relativeTime(comment.created_at)}</time>
            </a>
          ) : (
            <time style={{ color: c.muted }} dateTime={comment.created_at}>{relativeTime(comment.created_at)}</time>
          )}
          {comment.pending && <span className="eon-pending-label" style={{ color: c.muted }}>Sending…</span>}
          {canChange && !mode && (
            <span className="eon-comment-actions">
              <button type="button" className="eon-buttonish eon-comment-action" onClick={() => { setDraft(bodyIsSuggestion ? "" : comment.body || ""); setMode("edit"); }}
                aria-label={bodyIsSuggestion ? "Add a note" : "Edit comment"} title={bodyIsSuggestion ? "Add a note" : "Edit"} style={{ color: c.muted }}><Pencil size={13} /></button>
              <button type="button" className="eon-buttonish eon-comment-action" onClick={() => setMode("delete")}
                aria-label="Delete comment" title="Delete" style={{ color: c.muted }}><Trash2 size={13} /></button>
            </span>
          )}
          {!comment.pending && onToggleResolved && (
            <button type="button" className="eon-buttonish eon-resolve-button" onClick={onToggleResolved}
              aria-label={resolved ? "Reopen comment" : "Resolve comment"} title={resolved ? "Reopen" : "Resolve"}
              style={{ color: resolved ? c.brand : c.muted }}>
              <Check size={14} />
            </button>
          )}
        </div>
        {mode === "edit" ? editor : comment.body && !bodyIsSuggestion && (
          <p style={{ color: c.secondary }}>
            {splitTags(comment.body).map((part, index) => (index % 3 === 2 ? <span key={index} style={{ color: c.brand }}>{part}</span> : part))}
          </p>
        )}
        {suggestion && (
          <div className="eon-copy-suggestion" style={{ borderColor: c.border, background: c.raised }}>
            <del style={{ color: c.muted }}>{suggestion.quote}</del>
            <ins style={{ color: c.text }}>{suggestion.suggestion}</ins>
            <button type="button" className="eon-buttonish eon-comment-action" onClick={copySuggestion}
              aria-label="Copy the suggested copy" title={copiedSuggestion ? "Copied" : "Copy"} style={{ color: copiedSuggestion ? c.brand : c.muted }}>
              {copiedSuggestion ? <Check size={13} /> : <Copy size={13} />}
            </button>
          </div>
        )}
        {mode === "delete" && (
          <div className="eon-comment-edit-actions" role="group" aria-label="Delete this comment?">
            <span style={{ color: c.secondary }}>Delete this comment?</span>
            <button type="button" className="eon-buttonish eon-text-button" onClick={() => setMode(null)} style={{ color: c.muted }}>Cancel</button>
            <button type="button" className="eon-buttonish eon-comment-save" onClick={() => { setMode(null); onDelete(); }}
              style={{ background: c.danger, color: c.dangerText }}>Delete</button>
          </div>
        )}
        {comment.image_url && (
          <a className="eon-comment-image" href={comment.image_url} target="_blank" rel="noreferrer"
            style={{ borderColor: c.border }} aria-label="Open image full size">
            <img src={comment.image_url} alt={comment.body || `Image shared by ${mine ? "you" : name}`} loading="lazy" />
          </a>
        )}
        {comment.anchor && stateMismatch && !resolved && (
          <button type="button" className="eon-buttonish eon-anchor-context" onClick={onJump}
            title="Show the prototype exactly as it looked when this pin was placed"
            style={{ borderColor: c.border, background: c.raised, color: c.secondary }}>
            <Pin size={11} /> {anchorStateLabel(comment.anchor)}
          </button>
        )}
        {seeking && (
          <span className="eon-resolved-label eon-seek-label" role="status" style={{ color: c.muted }}>
            {seeking.lost ? "Changed since this comment. The pin is where it was."
              : <><Loader2 size={11} className="eon-spin" aria-hidden="true" /> Finding this spot…</>}
          </span>
        )}
        {claude && (
          <span className="eon-resolved-label" role="status" style={{ color: c.muted }}>
            {CLAUDE_RUN[claude.state] || claude.message}
            {claude.url && <a href={claude.url} target="_blank" rel="noreferrer" style={{ color: c.brand }}>Watch</a>}
            {claude.retry && <button type="button" className="eon-buttonish eon-inline-link" onClick={onAskClaude} style={{ color: c.brand }}>Try again</button>}
          </span>
        )}
        {(reactionGroups.length > 0 || (onToggleReaction && !comment.pending)) && (
          <div className="eon-reactions">
            {reactionGroups.map((group) => (
              <button key={group.emoji} type="button" className="eon-buttonish eon-reaction-chip"
                onClick={onToggleReaction ? () => onToggleReaction(group.emoji) : undefined}
                aria-pressed={group.mine} aria-label={`Toggle ${group.emoji} reaction. ${group.count} total`}
                style={{ borderColor: group.mine ? c.brand : c.border, background: group.mine ? c.active : c.raised, color: c.secondary }}>
                {group.emoji} <span style={{ color: group.mine ? c.brand : c.muted }}>{group.count}</span>
              </button>
            ))}
            {onToggleReaction && !comment.pending && (
              <button type="button" className="eon-buttonish eon-reaction-add" onClick={() => setPickerOpen((open) => !open)}
                aria-label="Add reaction" aria-expanded={pickerOpen}
                style={{ borderColor: c.border, background: c.raised, color: c.muted }}>
                <SmilePlus size={12} />
              </button>
            )}
            {onReply && !mode && (
              <button type="button" className="eon-buttonish eon-reply-button" onClick={() => { setDraft(""); setMode("reply"); }} style={{ color: c.muted }}>Reply</button>
            )}
            {pickerOpen && (
              <div className="eon-reaction-picker" role="menu" style={{ background: c.panel, borderColor: c.border, boxShadow: c.float }}>
                {REACTION_EMOJI.map((emoji) => (
                  <button key={emoji} type="button" role="menuitem" className="eon-buttonish"
                    onClick={() => { onToggleReaction(emoji); setPickerOpen(false); }} aria-label={`React with ${emoji}`}>
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {resolved && <span className="eon-resolved-label" style={{ color: c.muted }}><Check size={11} /> Resolved</span>}
        {children}
        {replying && editor}
      </div>
    </article>
  );
}

/* ---- Quick-comment ring: the most common feedback, one click after pinning.
   Emoji options post as-is; labeled options post their body; Write… falls
   through to the composer. ---- */
const QUICK_PIN_OPTIONS = [
  { key: "copy",  icon: "✏️", label: "Change copy", body: "✏️ Change copy", suggest: true },
  { key: "slop",  icon: "🤖", label: "AI slop", body: "This reads like AI. Give it a human pass." },
  { key: "up",    icon: "👍", label: "Like", body: "👍" },
  { key: "love",  icon: "❤️", label: "Love", body: "❤️" },
  { key: "fire",  icon: "🔥", label: "Fire", body: "🔥" },
  { key: "hmm",   icon: "😕", label: "Not sure", body: "😕" },
  { key: "write", icon: null, label: "Write…", write: true },
];

function PinRing({ c, x, y, onPick, onWrite, onSuggest, onCancel }) {
  const radius = 74;
  const size = 188;
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setExpanded(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <Liquid
      className="eon-pin-ring"
      style={{ left: x - size / 2, top: y - size / 2, width: size, height: size }}
      role="menu"
      aria-label="Quick comment"
      blur={8}
      contrast={20}
      fill={c.panel}
      shadow="0 4px 14px rgba(0,0,0,.3)"
      filterPadding={28}
    >
      {QUICK_PIN_OPTIONS.map((option, index) => {
        const angle = ((index * 360) / QUICK_PIN_OPTIONS.length - 90) * (Math.PI / 180);
        const targetX = Math.cos(angle) * radius;
        const targetY = Math.sin(angle) * radius;
        return (
          <Liquid.Item
            key={option.key}
            className="eon-pin-ring-liquid-item"
            x={expanded ? targetX : 0}
            y={expanded ? targetY : 0}
            transition={{ stiffness: 430, damping: 24, mass: 0.82 }}
            delay={index * 22}
            radius={20}
          >
            <button type="button" role="menuitem" className="eon-buttonish eon-pin-ring-item"
              style={{ borderColor: c.border, color: c.text }}
              onClick={() => (option.write ? onWrite() : option.suggest && onSuggest ? onSuggest() : onPick(option.body))}
              aria-label={option.label}>
              {option.icon || <MessageSquare size={15} />}
              <span className="eon-ring-label" style={{ background: c.panel, borderColor: c.border, color: c.secondary }}>{option.label}</span>
            </button>
          </Liquid.Item>
        );
      })}
      <button type="button" className="eon-buttonish eon-pin-ring-center" onClick={onCancel} aria-label="Cancel pin"
        style={{ background: c.raised, borderColor: c.border, color: c.secondary }}>
        <X size={13} />
      </button>
    </Liquid>
  );
}

/* ---- Inline composer at the pin: type, Enter posts the anchored comment ---- */
function PinComposer({ c, x, y, frameWidth, quote = "", below = null, canTag, onSubmit, onCancel }) {
  // With a quote this suggests copy: it starts from the original text, and
  // sends once the text is different.
  const [draft, setDraft] = useState(quote);
  const inputRef = useRef(null);
  useEffect(() => {
    inputRef.current?.focus();
    if (quote) inputRef.current?.select();
  }, []);
  const ready = Boolean(draft.trim()) && draft.trim() !== quote;
  // Flip to the left of the pin when the panel would spill past the frame.
  const width = quote ? 272 : 232;
  const flip = x + 16 + width > frameWidth;
  const finePointer = hasFinePointer();
  return (
    <div className="eon-pin-composer"
      style={below == null
        ? { left: flip ? x - 16 - width : x + 16, top: y, width, background: c.panel, borderColor: c.border }
        // A copy suggestion sits under the text it rewrites, so both stay in view.
        : { left: Math.max(4, Math.min(x, frameWidth - width - 4)), top: below, translate: "none", width, background: c.panel, borderColor: c.border }}>
      {quote && <del className="eon-pin-composer-quote" style={{ color: c.muted }}>{quote}</del>}
      <CommentInput c={c} canTag={canTag} inputRef={inputRef} value={draft} maxLength={quote ? 1000 : 4000} rows={2}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (finePointer && event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (ready) onSubmit(draft.trim());
          }
        }}
        placeholder={quote ? "Suggested copy…" : "Comment…"} aria-label={quote ? "Suggest new copy" : "Write a pinned comment"}
        style={{ minHeight: 54, maxHeight: 120, resize: "none", background: c.raised, borderColor: c.border, color: c.text, borderRadius: "var(--radius-md)", fontSize: 13, lineHeight: 1.45 }} />
      <div className="eon-pin-composer-meta">
        <span style={{ color: c.muted }}>{quote ? "Suggest copy" : finePointer ? "Enter to send" : ""}</span>
        <button type="button" className="eon-buttonish eon-pin-composer-send" onClick={() => ready && onSubmit(draft.trim())}
          disabled={!ready} aria-label={quote ? "Send copy suggestion" : "Send pinned comment"}
          style={{ background: c.primary, color: c.primaryText, opacity: ready ? 1 : 0.5 }}>
          <Send size={13} />
        </button>
      </div>
    </div>
  );
}

// A comment containing one emoji uses that emoji as its pin.
function emojiOnlyBody(body) {
  const text = (body || "").trim();
  if (!text || /\s/.test(text) || [...text].length > 3) return null;
  return /^\p{Extended_Pictographic}/u.test(text) ? text : null;
}

/* ---- Pins on the canvas: dots over the iframe at each anchored comment ---- */
const PENDING_PIN_KEY = "pending";
function PinOverlay({
  c, pins, pendingAnchor, rects, scroll, vp, frameScale, activeAnchorId, currentUserId, canTag, onPickPin,
  ringOpen, pinWriteOpen, onQuickComment, onWriteComment, onCancelRing,
  onSuggestCopy, onSuggestForPin, textSelection, onSuggestForSelection,
}) {
  // Highlight boxes over the text a copy suggestion (or pinned quote) covers.
  const marks = (key, strong) => (rects?.[key]?.marks || []).map((mark, index) => (
    <span key={`${key}-${index}`} className="eon-copy-mark" data-strong={strong || undefined}
      style={{ left: mark.x * frameScale, top: mark.y * frameScale, width: mark.w * frameScale, height: mark.h * frameScale, background: c.brand }} />
  ));
  const selectionRect = textSelection?.rect;
  const place = (anchor, key) => {
    const point = anchorPoint(anchor, rects?.[key], vp.w, vp.h, scroll);
    if (!point) return null;
    // Clamp inside the frame so pins on scrolled-away elements stay reachable.
    return {
      left: Math.min(Math.max(point.x * frameScale, 10), vp.w * frameScale - 10),
      top: Math.min(Math.max(point.y * frameScale, 10), vp.h * frameScale - 10),
    };
  };
  const pendingPoint = pendingAnchor ? place(pendingAnchor, PENDING_PIN_KEY) : null;
  const pendingMarks = rects?.[PENDING_PIN_KEY]?.marks;
  const pendingBelow = pendingAnchor?.quote && pendingMarks?.length
    ? Math.max(...pendingMarks.map((mark) => mark.y + mark.h)) * frameScale + 10 : null;
  return (
    <div className="eon-pin-overlay" aria-hidden={pins.length === 0 && !pendingPoint && !selectionRect}>
      {pins.map(({ comment }) => marks(comment.id, comment.id === activeAnchorId))}
      {pendingAnchor && marks(PENDING_PIN_KEY, true)}
      {selectionRect && (
        <button type="button" className="eon-buttonish eon-copy-chip" onClick={onSuggestForSelection}
          style={{
            left: Math.min(Math.max(selectionRect.x * frameScale, 4), Math.max(4, vp.w * frameScale - 128)),
            top: Math.min((selectionRect.y + selectionRect.h) * frameScale + 6, vp.h * frameScale - 34),
            background: c.panel, borderColor: c.border, color: c.text,
          }}>
          <Pencil size={12} aria-hidden="true" /> Suggest copy
        </button>
      )}
      {pins.map(({ comment, number }) => {
        const point = place(comment.anchor, comment.id);
        if (!point) return null;
        const active = comment.id === activeAnchorId;
        // Quick emoji takes wear the emoji itself; everything else is numbered.
        const emoji = emojiOnlyBody(comment.body);
        const author = comment.author || {};
        const name = comment.author_id === currentUserId ? "You" : (author.full_name || author.email?.split("@")[0] || "Teammate");
        return (
          <button key={comment.id} type="button" data-pin-id={comment.id}
            className={`eon-buttonish eon-canvas-pin${emoji ? " eon-canvas-pin-emoji" : ""}`}
            onClick={() => onPickPin(comment)}
            aria-label={`Comment pin ${number} by ${name}: ${comment.body || "image"}`} aria-pressed={active}
            style={{ left: point.left, top: point.top, background: active ? c.brand : c.panel, color: active ? c.primaryText : c.brand, borderColor: c.brand, transform: active ? "scale(1.15)" : undefined }}>
            {emoji || number}
            <span className="eon-pin-card" data-below={point.top < 130 || undefined} aria-hidden="true"
              style={{ background: c.panel, borderColor: c.border, boxShadow: c.float }}>
              <span className="eon-pin-card-meta"><strong style={{ color: c.text }}>{name}</strong><span style={{ color: c.muted }}>{relativeTime(comment.created_at)}</span></span>
              {comment.body && <span className="eon-pin-card-body" style={{ color: c.secondary }}>{comment.body}</span>}
              {comment.image_url && <img src={comment.image_url} alt="" loading="lazy" />}
            </span>
          </button>
        );
      })}
      {pendingPoint && (
        <span className="eon-canvas-pin eon-canvas-pin-pending" style={{ left: pendingPoint.left, top: pendingPoint.top, background: c.brand, color: c.primaryText, borderColor: c.brand }}>
          <Pin size={12} />
        </span>
      )}
      {pendingPoint && (ringOpen || pinWriteOpen) && (
        <>
          <div className="eon-ring-backdrop" onClick={onCancelRing} aria-hidden="true" />
          {ringOpen && (
            <PinRing c={c} x={pendingPoint.left} y={pendingPoint.top}
              onPick={onQuickComment} onWrite={onWriteComment} onSuggest={onSuggestForPin} onCancel={onCancelRing} />
          )}
          {pinWriteOpen && (
            <PinComposer key={pendingAnchor.quote || ""} c={c} x={pendingPoint.left} y={pendingPoint.top} frameWidth={vp.w * frameScale}
              quote={pendingAnchor.quote || ""} below={pendingBelow} canTag={canTag && !pendingAnchor.quote}
              onSubmit={pendingAnchor.quote ? onSuggestCopy : onQuickComment} onCancel={onCancelRing} />
          )}
        </>
      )}
    </div>
  );
}

/* ---- Leader line from the selected comment card to its pin on the canvas ---- */
function AnchorLeaderLine({ c, commentId }) {
  const [line, setLine] = useState(null);
  useEffect(() => {
    if (!commentId) { setLine(null); return undefined; }
    // The pin tracks its element while the card scrolls in the thread.
    // Measure both endpoints every frame while a comment is selected.
    let frame = 0;
    const measure = () => {
      const pin = document.querySelector(`[data-pin-id="${commentId}"]`);
      const card = document.querySelector(`[data-comment-id="${commentId}"]`);
      if (!pin || !card) {
        setLine(null);
      } else {
        const pinRect = pin.getBoundingClientRect();
        const cardRect = card.getBoundingClientRect();
        const next = {
          x1: pinRect.left + pinRect.width / 2, y1: pinRect.top + pinRect.height / 2,
          x2: cardRect.left, y2: cardRect.top + Math.min(cardRect.height / 2, 26),
        };
        setLine((current) => (
          current && ["x1", "y1", "x2", "y2"].every((key) => current[key] === next[key]) ? current : next));
      }
      frame = requestAnimationFrame(measure);
    };
    frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [commentId]);
  if (!line) return null;
  return (
    <svg className="eon-leader-line" aria-hidden="true">
      <line x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} stroke={c.brand} strokeWidth="1.5" strokeDasharray="5 4" />
      <circle cx={line.x2} cy={line.y2} r="3" fill={c.brand} />
    </svg>
  );
}

/* ---- Activity: shared vocabulary for the History timeline and change toasts.
   Each entry maps a stored action to an icon and a human phrase (the actor is
   rendered separately). detail carries {from,to} for the changes that have one. ---- */
const ACTIVITY_META = {
  created:        { icon: Plus,          text: () => "created this prototype" },
  deleted:        { icon: Trash2,        text: () => "deleted this prototype" },
  uploaded_html:  { icon: Upload,        text: (d) => (d?.via === "claude" ? "uploaded prototype HTML via Claude" : "uploaded prototype HTML") },
  updated_html:   { icon: Upload,        text: (d) => (d?.via === "claude" ? "updated the prototype HTML via Claude" : "updated the prototype HTML") },
  removed_html:   { icon: Trash2,        text: () => "removed the uploaded HTML" },
  status_changed: { icon: Circle,        text: (d) => (d?.to ? `set status to ${d.to}` : "changed the status") },
  renamed:        { icon: Pencil,        text: (d) => (d?.to ? `renamed it to "${d.to}"` : "renamed the prototype") },
  // Figma links are gone, but older history still has these.
  edited_figma:   { icon: FigmaIcon,     text: (d) => (d?.to ? "updated the Figma link" : "cleared the Figma link") },
  edited_linear:  { icon: LinearIcon,    text: (d) => (d?.to ? "updated the Linear link" : "cleared the Linear link") },
  moved_group:    { icon: LayoutGrid,    text: (d) => (d?.to ? `moved it to "${d.to}"` : "moved it to another group") },
  archived:       { icon: Archive,       text: () => "archived this prototype" },
  unarchived:     { icon: ArchiveRestore, text: () => "restored it from the archive" },
};

function activityMeta(action) {
  return ACTIVITY_META[action] || { icon: Circle, text: () => action };
}

function isDangerAction(action) {
  return action === "deleted" || action === "removed_html";
}

function HistoryTimeline({ c, activity, currentUserId }) {
  if (!activity.length) {
    return (
      <div className="eon-comment-empty" style={{ color: c.muted }}>
        <span className="eon-comment-empty-icon eon-accent-icon" style={{ background: c.raised, color: c.brand }}><History size={20} /></span>
        <strong style={{ color: c.text }}>No history yet</strong>
        <span style={{ fontSize: 12 }}>Uploads, status changes, and link edits show up here.</span>
      </div>
    );
  }
  return (
    <div className="eon-history" aria-live="polite">
      {activity.map((item) => {
        const meta = activityMeta(item.action);
        const Icon = meta.icon;
        const name = item.actor_id === currentUserId ? "You" : (item.actor_name || "A teammate");
        return (
          <article key={item.id} className="eon-history-item">
            <span className={`eon-history-icon${isDangerAction(item.action) ? "" : " eon-accent-icon"}`} style={{ background: c.raised, color: isDangerAction(item.action) ? c.danger : c.brand }}>
              <Icon size={13} />
            </span>
            <div className="eon-history-body">
              <p style={{ color: c.secondary }}><strong style={{ color: c.text }}>{name}</strong> {meta.text(item.detail)}</p>
              <time style={{ color: c.muted }} dateTime={item.created_at}>{relativeTime(item.created_at)}</time>
            </div>
          </article>
        );
      })}
    </div>
  );
}

/* ---- Presence: profile icons of teammates viewing the same prototype,
   fed by the shared realtime presence channel. ---- */
function PresenceAvatars({ c, viewers }) {
  if (!viewers.length) return null;
  const shown = viewers.slice(0, 3);
  const extra = viewers.length - shown.length;
  const label = `${viewers.length} teammate${viewers.length > 1 ? "s" : ""} viewing this prototype`;
  return (
    <div className="eon-presence" title={label} aria-label={label}>
      {shown.map((viewer) => (
        <span key={viewer.id} className="eon-presence-avatar" title={viewer.name} style={{ background: c.bg, borderColor: c.bg }}>
          <ProfileIcon email={viewer.email} name={viewer.name} src={viewer.avatar_url} size={22} />
        </span>
      ))}
      {extra > 0 && (
        <span className="eon-presence-avatar eon-presence-more" style={{ background: c.raised, color: c.muted, borderColor: c.bg }}>+{extra}</span>
      )}
    </div>
  );
}

/* ---- Toasts: a teammate's change, surfaced from the same activity stream that
   feeds History. Each auto-dismisses; the host keeps at most a short stack. ---- */
function ToastHost({ c, toasts, onDismiss }) {
  if (!toasts.length) return null;
  return (
    <div className="eon-toast-host" role="status" aria-live="polite">
      {toasts.map((toast) => <Toast key={toast.toastId} c={c} toast={toast} onDismiss={onDismiss} />)}
    </div>
  );
}

function Toast({ c, toast, onDismiss }) {
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  useEffect(() => {
    const timer = setTimeout(() => dismissRef.current?.(toast.toastId), 6000);
    return () => clearTimeout(timer);
  }, [toast.toastId]);
  const error = toast.kind === "error";
  const danger = error || isDangerAction(toast.action);
  const Icon = error ? AlertCircle : activityMeta(toast.action).icon;
  return (
    <div className="eon-toast" style={{ background: c.panel, borderColor: c.border, boxShadow: c.float }}>
      <span className={`eon-toast-icon${danger ? "" : " eon-accent-icon"}`} style={{ background: c.raised, color: danger ? c.danger : c.brand }}>
        <Icon size={14} />
      </span>
      <div className="eon-toast-body">
        <p style={{ color: c.text }}>{error ? toast.message : <><strong>{toast.actor_name || "A teammate"}</strong> {activityMeta(toast.action).text(toast.detail)}</>}</p>
        {toast.project_title && <span style={{ color: c.muted }}>{toast.project_title}</span>}
      </div>
      <button className="eon-buttonish eon-icon-button" onClick={() => onDismiss?.(toast.toastId)} aria-label="Dismiss notification" style={{ color: c.muted }}><X size={14} /></button>
    </div>
  );
}

/* ---- New-prototype dialog replaces the old window.prompt flow.
   It collects a name, the Linear ticket (required), a group, and optional
   prototype HTML by drop or browse. onCreate handles creation and the dialog
   shows errors inline. ------ */
const NEW_GROUP = "\u0000new-group";

// A Linear issue URL, or just its key (DES-712).
function parseLinearTicket(value) {
  const text = value.trim();
  const fromUrl = text.match(/linear\.app\/.+\/issue\/([A-Za-z][A-Za-z0-9]*-\d+)/i)?.[1];
  if (fromUrl) return { issue_url: text, issue_id: fromUrl.toUpperCase() };
  if (/^[A-Za-z][A-Za-z0-9]*-\d+$/.test(text)) return { issue_url: null, issue_id: text.toUpperCase() };
  return null;
}

function NewPrototypeDialog({ c, groups, restoreFocus, onClose, onCreate }) {
  const [title, setTitle] = useState("");
  const [group, setGroup] = useState(() => (groups.includes("General") || !groups.length ? "General" : groups[0]));
  // With no groups yet there's nothing to pick, so the name field shows straight away.
  const [namingGroup, setNamingGroup] = useState(!groups.length);
  const [ticket, setTicket] = useState("");
  const [html, setHtml] = useState("");
  const [fileName, setFileName] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef(null);
  const fileInputRef = useRef(null);
  const busyRef = useRef(busy);
  const closeRef = useRef(onClose);
  busyRef.current = busy;
  closeRef.current = onClose;

  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  const issue = parseLinearTicket(ticket);
  const ready = Boolean(title.trim() && issue);

  // Runs once: onClose is a new function on every parent render, and
  // re-running this would hand focus back to the opener mid-typing.
  useEffect(() => {
    const returnFocusTo = restoreFocus || document.activeElement;
    const onKey = (event) => {
      if (event.key === "Escape" && !busyRef.current) closeRef.current?.();
      if (event.key !== "Tab") return;
      const focusable = dialogRef.current?.querySelectorAll('button:not(:disabled), input:not(:disabled):not([tabindex="-1"]), select:not(:disabled), [tabindex="0"]');
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      returnFocusTo?.focus?.();
    };
  }, []);

  const readFile = (file) => {
    if (!file) return;
    if (!/\.html?$/i.test(file.name) && file.type !== "text/html") {
      setError("Drop an HTML file. Other formats aren't supported.");
      return;
    }
    setError("");
    const reader = new FileReader();
    reader.onload = () => { setHtml(String(reader.result)); setFileName(file.name); };
    reader.readAsText(file);
  };

  const submit = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError("");
    try {
      await onCreate({ title: title.trim(), group: group.trim() || "General", html: html.trim() || null, issue });
      onClose();
    } catch (err) {
      setError(err.message || "Couldn't create the prototype.");
      setBusy(false);
    }
  };

  const fieldStyle = { minHeight: 40, background: c.raised, borderColor: c.border, color: c.text, borderRadius: "var(--radius-md)", fontSize: 13 };
  const stepBadge = { display: "grid", width: 22, height: 22, flexShrink: 0, placeItems: "center", borderRadius: 100, background: c.active, color: c.brand, fontSize: 11, fontWeight: 700 };
  const stepHead = { display: "flex", alignItems: "center", gap: 9, fontSize: 13, fontWeight: 600 };

  return (
    <div className="eon-modal-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div ref={dialogRef} className="eon-modal" role="dialog" aria-modal="true" aria-labelledby="eon-new-prototype-title" style={{ background: c.panel, borderColor: c.border }}>
        <div className="eon-modal-head" style={{ borderColor: c.border }}>
          <strong id="eon-new-prototype-title">New prototype</strong>
          <button className="eon-buttonish eon-icon-button" onClick={onClose} disabled={busy} aria-label="Close dialog" style={{ color: c.muted }}><X size={16} /></button>
        </div>
        <div className="eon-modal-body">
          <div className="eon-modal-step">
            <div style={stepHead}><span style={stepBadge}>1</span> Name it</div>
            <Input autoFocus value={title} onChange={(event) => setTitle(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") submit(); }}
              placeholder="e.g. Trips checkout" aria-label="Prototype name" style={fieldStyle} />
            {slug && <span style={{ fontSize: 11, color: c.muted }}>Will live at <code style={{ color: c.text }}>#/p/{slug}</code></span>}
          </div>
          <div className="eon-modal-step">
            <div style={stepHead}><span style={stepBadge}>2</span> Link the Linear ticket</div>
            <Input value={ticket} onChange={(event) => setTicket(event.target.value)} required aria-required="true"
              aria-invalid={Boolean(ticket.trim() && !issue)} aria-describedby="eon-new-ticket-hint"
              onKeyDown={(event) => { if (event.key === "Enter") submit(); }}
              placeholder="Paste the issue URL or DES-123" aria-label="Linear ticket" style={fieldStyle} />
            <span id="eon-new-ticket-hint" style={{ fontSize: 11, color: ticket.trim() && !issue ? c.danger : c.muted }}>
              {ticket.trim() && !issue ? "That isn't a Linear issue URL or key." : issue ? <>Linked to <code style={{ color: c.text }}>{issue.issue_id}</code></> : "Required. Every prototype tracks a ticket."}
            </span>
          </div>
          <div className="eon-modal-step">
            <div style={stepHead}><span style={stepBadge}>3</span> Pick a group</div>
            {/* A real list: a datalist only suggests matches as you type, and Safari shows no arrow. */}
            {groups.length > 0 && (
              <select className="eon-group-select" value={namingGroup ? NEW_GROUP : group} aria-label="Prototype group"
                onChange={(event) => {
                  const next = event.target.value;
                  setNamingGroup(next === NEW_GROUP);
                  setGroup(next === NEW_GROUP ? "" : next);
                }}
                style={fieldStyle}>
                {groups.map((name) => <option key={name} value={name}>{name}</option>)}
                <option value={NEW_GROUP}>New group…</option>
              </select>
            )}
            {namingGroup && (
              <Input autoFocus={groups.length > 0} value={group} onChange={(event) => setGroup(event.target.value)}
                placeholder="General" aria-label="New group name" style={fieldStyle} />
            )}
          </div>
          <div className="eon-modal-step">
            <div style={stepHead}><span style={stepBadge}>4</span> Add the prototype HTML <span style={{ fontSize: 11, fontWeight: 400, color: c.muted }}>optional, you can upload it later</span></div>
            <div className="eon-dropzone"
              onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(event) => { event.preventDefault(); setDragOver(false); readFile(event.dataTransfer.files?.[0]); }}
              style={{ borderColor: dragOver ? c.brand : c.border, background: dragOver ? c.active : "transparent" }}>
              <Upload size={15} color={c.muted} aria-hidden="true" />
              <span style={{ fontSize: 13, color: c.secondary, flex: 1 }}>
                {fileName ? <>Loaded <code style={{ color: c.text }}>{fileName}</code></> : "Drag & drop a .html file here, or"}
              </span>
              <label tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); fileInputRef.current?.click(); } }}
                style={{ fontSize: 13, color: c.brand, cursor: "pointer", textDecoration: "underline" }}>
                browse
                <input ref={fileInputRef} type="file" accept=".html,.htm,text/html" aria-label="Choose an HTML file"
                  onChange={(event) => readFile(event.target.files?.[0])} className="eon-visually-hidden" tabIndex={-1} />
              </label>
            </div>
            <span style={{ fontSize: 11, color: c.muted, lineHeight: 1.5 }}>
              "Copy setup prompt" gives Claude the theming rules, states, and media tokens like <code style={{ color: c.text }}>{"{{heroImage}}"}</code>.
            </span>
          </div>
        </div>
        <div className="eon-modal-foot" style={{ borderColor: c.border }}>
          <span role="alert" style={{ flex: 1, fontSize: 12, color: c.danger }}>{error}</span>
          <button className="eon-buttonish eon-secondary-button" onClick={onClose} disabled={busy} style={{ borderColor: c.border, background: "transparent", color: c.secondary }}>Cancel</button>
          <Button className="eon-buttonish" onClick={submit} disabled={!ready || busy}
            style={{ minHeight: 40, padding: "0 16px", borderRadius: "var(--radius-md)", background: c.primary, color: c.primaryText, fontSize: 13, fontWeight: 600, opacity: !ready || busy ? 0.5 : 1 }}>
            {busy ? "Creating…" : "Create prototype"}
          </Button>
        </div>
      </div>
    </div>
  );
}

/* Escape closes one layer at a time: a drawer or sheet stays while a dialog,
   sheet, or menu opened over it is still up. That layer's own handler can run
   first and take it out of the page, so what is open is read on the way down,
   before any handler has run. */
const ESCAPE_LAYERS = ".eon-modal-overlay, .eon-sheet, .eon-design-switcher-menu";
let layersAtEscape = [];
if (typeof window !== "undefined") {
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") layersAtEscape = [...document.querySelectorAll(ESCAPE_LAYERS)];
  }, true);
}
const coveredAtEscape = (panel) => layersAtEscape.some((layer) => layer !== panel);

function useDrawerFocus(active, onClose) {
  const panelRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!active || !panelRef.current) return undefined;
    const previousFocus = document.activeElement;
    const panel = panelRef.current;
    const selector = 'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex="0"]';
    panel.querySelector("[data-drawer-close]")?.focus();

    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        if (!coveredAtEscape(panel)) closeRef.current?.();
        return;
      }
      if (event.key !== "Tab") return;
      const controls = [...panel.querySelectorAll(selector)].filter((element) => element.offsetParent !== null);
      if (!controls.length) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus?.();
    };
  }, [active]);

  return panelRef;
}

function SaveIndicator({ c, state, onRetry, compact = false }) {
  if (!state || state === "idle") return null;
  const content = {
    saving: { icon: <Loader2 size={13} className="eon-spin" />, label: "Saving…", color: c.muted },
    saved: { icon: <Check size={13} />, label: "Saved", color: c.muted },
    error: { icon: <AlertCircle size={13} />, label: "Save failed", color: c.danger },
  }[state];
  if (!content) return null;
  const Tag = state === "error" && onRetry ? "button" : "span";
  return (
    <Tag className={`eon-save-state${compact ? " is-compact" : ""}`} onClick={state === "error" ? onRetry : undefined}
      role={state === "saving" ? "status" : undefined} aria-live="polite"
      title={state === "error" && onRetry ? "Retry saving" : undefined}
      style={{ color: content.color, background: c.raised }}>
      {content.icon}<span>{content.label}</span>{state === "error" && onRetry && !compact ? <span>· Retry</span> : null}
    </Tag>
  );
}

function readStoredJson(key) {
  try { return JSON.parse(window.localStorage.getItem(key) || "{}"); }
  catch { return {}; }
}

function relativeTime(value) {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 10) return "now";
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

// A peeking edge panel opened by focus closes when Tab takes focus somewhere
// else. Row menus render in a portal, so moving into one counts as staying.
function endPeekOnBlur(event, onPeekEnd) {
  const next = event.relatedTarget;
  if (!next || event.currentTarget.contains(next) || next.closest?.("[data-story-menu]")) return;
  onPeekEnd?.();
}

function hubShadow() {
  return "var(--shadow-surface)";
}
