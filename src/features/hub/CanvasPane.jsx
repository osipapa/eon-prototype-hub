import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeftRight, X } from "lucide-react";
import { PROTOTYPE_SANDBOX, VIEWPORTS } from "./prototypes";
import { StateGrid } from "./PrototypeHub";
import { isBridgeMessage } from "./anchorBridge";
import { startPrototypeDrag } from "./SplitDropZones";
import DeviceShell from "./DeviceShell";

// The bars that float over the bottom of a canvas. The view controls' popover
// opens upward from the same wrapper, so only its zoom cluster counts.
const BAR_SELECTOR = ":scope > .eon-ctlbar-float, :scope > .eon-controls-trigger, :scope > .eon-zoom-float, :scope > .eon-viewctl-float > .eon-zoom";

/* One prototype on the canvas: its frame at the shared device, zoom, and
   theme, or its grid of states. Split view shows two of these, each under a
   header. The active one owns the frame the hub talks to (pins, screenshots,
   the phone mirror); a click anywhere in the other one, the prototype
   included, makes it active. */
export default function CanvasPane({
  c, story, sourceProject, args, html, theme, viewport, zoom, onPinch, media, canvasBg,
  layout, gridBy, setupControlSource, active, frameRef, onScale, renderFrameOverlay,
  pane = null, reloadKey = 0, children,
}) {
  const canvasRef = useRef(null);
  const zoneRef = useRef(null);
  const localFrameRef = useRef(null);
  const [size, setSize] = useState({ width: 960, height: 640 });
  const [barsHeight, setBarsHeight] = useState(56);
  const barsObserver = useRef(null);
  const measureBars = useRef(null);
  const vp = VIEWPORTS[viewport];
  // Listeners bind once; these keep them reading the latest props.
  const onPinchRef = useRef(onPinch);
  onPinchRef.current = onPinch;
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const activateRef = useRef(null);
  activateRef.current = pane && !active ? pane.onActivate : null;

  // Measure before the first paint so a new pane never flashes at a wrong scale.
  useLayoutEffect(() => {
    const node = canvasRef.current;
    if (!node) return undefined;
    const update = (width, height) => setSize((current) => (
      current.width === width && current.height === height ? current : { width, height }));
    const rect = node.getBoundingClientRect();
    update(rect.width, rect.height);
    const observer = new ResizeObserver(([entry]) => update(entry.contentRect.width, entry.contentRect.height));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // The pill bars float over the bottom of the canvas, and the state bar wraps
  // onto more rows as a prototype gains controls, so how much they cover is
  // measured. Sizes that change without a render here (a bar wrapping) come in
  // through the observer.
  useLayoutEffect(() => {
    const zone = zoneRef.current;
    if (!zone) return;
    const bars = zone.querySelectorAll(BAR_SELECTOR);
    const measure = () => {
      const bottom = zone.getBoundingClientRect().bottom;
      let top = bottom;
      zone.querySelectorAll(BAR_SELECTOR).forEach((bar) => { top = Math.min(top, bar.getBoundingClientRect().top); });
      const next = Math.round(bottom - top);
      setBarsHeight((current) => (current === next ? current : next));
    };
    if (!barsObserver.current) barsObserver.current = new ResizeObserver(() => measureBars.current?.());
    measureBars.current = measure;
    bars.forEach((bar) => barsObserver.current.observe(bar));
    measure();
  });
  useEffect(() => () => barsObserver.current?.disconnect(), []);

  // Fit leaves room for what is drawn around the frame: the phone shell, a
  // margin above it, and the pill bars below. Without that the phone starts
  // out clipped at the top, tucked under the bars, and the canvas scrolls at
  // 100%. A split pane sits under a header, so it keeps a little more.
  const shell = viewport === "mobile" ? 34 : 0;
  const padTop = pane ? 32 : 16;
  const padBottom = Math.max(pane ? 96 : 72, barsHeight + 16);
  const scale = Math.min(
    Math.max(0.2, (size.width - 64) / (vp.w + shell)),
    Math.max(0.2, (size.height - padTop - padBottom) / (vp.h + shell)),
    1,
  );
  useEffect(() => { if (active) onScale?.(scale); }, [active, scale, onScale]);

  // Pinching over the canvas around the frame. The frame swallows its own
  // wheel events, so the bridge forwards those (below).
  useEffect(() => {
    const node = canvasRef.current;
    if (!node || layout !== "single") return undefined;
    const onWheel = (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      onPinchRef.current?.(event.deltaY);
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    return () => node.removeEventListener("wheel", onWheel);
  }, [layout]);

  useEffect(() => {
    const onMessage = (event) => {
      if (!isBridgeMessage(event, localFrameRef.current)) return;
      if (event.data.type === "eon-anchor-zoom" && layoutRef.current === "single") onPinchRef.current?.(event.data.delta);
      else if (event.data.type === "eon-frame-pointer") activateRef.current?.();
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  // A pane that stops being active drops the pin mode and tracking the hub
  // turned on in its frame.
  const wasActive = useRef(active);
  useEffect(() => {
    if (wasActive.current && !active) {
      const target = localFrameRef.current?.contentWindow;
      target?.postMessage({ eon: 1, type: "eon-anchor-mode", on: false }, "*");
      target?.postMessage({ eon: 1, type: "eon-anchor-query", targets: [] }, "*");
    }
    wasActive.current = active;
  }, [active]);

  const setFrame = useCallback((node) => {
    localFrameRef.current = node;
    if (frameRef) frameRef.current = node;
  }, [frameRef]);

  const frameScale = scale * zoom;
  const frameWidth = vp.w * frameScale;
  const frameHeight = vp.h * frameScale;
  // The phone shell is drawn outside the frame box, so the stage has to leave
  // room for it or the rail clips against the canvas edge.
  const deviceMargin = viewport === "mobile" ? 34 * frameScale : 0;

  return (
    <div ref={zoneRef} data-pane-id={story.id} className={`eon-canvas-zone${pane ? " is-pane" : ""}${pane && active ? " is-active" : ""}`}
      style={pane ? { flex: `${pane.flex} 1 0%`, order: pane.side === "left" ? 0 : 2 } : undefined}
      onPointerDownCapture={pane && !active
        // The header has its own controls: its title activates, and dragging it
        // swaps sides without changing which pane is active. Zoom, theme, and the
        // screenshot are shared, so using them changes nothing either.
        ? (event) => { if (!event.target.closest(".eon-pane-head, .eon-viewctl-float")) pane.onActivate(); }
        : undefined}>
      {pane && <PaneHeader c={c} story={sourceProject} active={active} pane={pane} />}
      <section data-tutorial={active ? "prototype-canvas" : undefined} ref={canvasRef} className="eon-canvas" tabIndex={-1}
        aria-label={`${story.title} prototype canvas`} style={{ background: canvasBg }}>
        {layout === "single" ? (
          <div className="eon-canvas-stage" style={{
            width: Math.max(size.width, frameWidth + deviceMargin + 64),
            height: Math.max(size.height, frameHeight + deviceMargin + padTop + padBottom),
            paddingTop: padTop + deviceMargin / 2,
            paddingBottom: padBottom + deviceMargin / 2,
          }}>
            <div className={`eon-stage-frame${viewport === "mobile" ? " is-device" : ""}${viewport === "mobile" && media.iPhone ? " has-mockup" : ""}`}
              style={{ width: frameWidth, height: frameHeight, flexShrink: 0, position: "relative", "--device-scale": frameScale }}>
              {viewport === "mobile" && <DeviceShell frame={media.iPhone} scale={frameScale} />}
              <iframe data-tutorial={active ? "prototype-frame" : undefined} ref={setFrame} className="eon-prototype-frame"
                key={`${story.id}-${JSON.stringify(args)}-${theme}-${reloadKey}`}
                title={story.title} srcDoc={html}
                sandbox={PROTOTYPE_SANDBOX}
                referrerPolicy="no-referrer"
                allow="clipboard-read; clipboard-write"
                style={{ width: vp.w, height: vp.h, colorScheme: theme, transform: `scale(${frameScale})`, transformOrigin: "top left" }} />
              {renderFrameOverlay?.({ vp, frameScale })}
            </div>
          </div>
        ) : (
          <div className="eon-grid-stage">
            <StateGrid c={c} story={story} sourceProject={sourceProject} currentArgs={args} controlSource={setupControlSource}
              media={media} theme={theme} viewport={viewport} by={gridBy} />
          </div>
        )}
      </section>
      {children}
    </div>
  );
}

/* A pane's title bar: which prototype it is, whether it is the active one,
   and the two things you do to a pane. Drag it onto the other half to swap. */
function PaneHeader({ c, story, active, pane }) {
  const otherSide = pane.side === "left" ? "right" : "left";
  return (
    <div className={`eon-pane-head${active ? " is-active" : ""}`} draggable
      onDragStart={(event) => { startPrototypeDrag(event, story.id); pane.onDragStart?.(story.id); }}
      onDragEnd={pane.onDragEnd}
      style={{ background: c.nav, borderColor: c.border }}>
      <button type="button" className="eon-buttonish eon-pane-title" onClick={active ? undefined : pane.onActivate}
        aria-current={active ? "true" : undefined}
        aria-label={active ? `${story.title}, active pane` : `Make ${story.title} the active pane`}
        title={active ? "Comments, pins, and shortcuts follow this pane" : "Make this the active pane"}
        style={{ color: active ? c.text : c.muted }}>
        {pane.chip && <span className="eon-issue-chip" aria-hidden="true" style={{ "--status-color": pane.chip.color }}>{pane.chip.identifier}</span>}
        <span className="eon-pane-name">{story.title}</span>
      </button>
      <div className="eon-pane-actions">
        <button type="button" className="eon-buttonish eon-icon-button" onClick={pane.onSwap}
          aria-label={`Move ${story.title} to the ${otherSide}`} title="Swap sides" style={{ color: c.muted }}>
          <ArrowLeftRight size={14} aria-hidden="true" />
        </button>
        <button type="button" className="eon-buttonish eon-icon-button" onClick={pane.onClose}
          aria-label={`Close ${story.title}`} title="Close" style={{ color: c.muted }}>
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
