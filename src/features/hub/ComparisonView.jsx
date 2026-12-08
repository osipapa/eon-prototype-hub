import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ChevronLeft, ChevronRight, Crosshair, ExternalLink, Figma, ImagePlus, Maximize2, Minimize2, Pencil, Plus, RefreshCw, ScanSearch, Trash2, X } from "lucide-react";
import {
  createComparison, deleteComparison, figmaRequest, getComparisonLayers, listComparisons, removeComparisonFile,
  subscribeComparisons, updateComparison, uploadComparisonImage,
} from "@/lib/data";
import { useFigmaConnection } from "@/lib/figmaConnect";
import { AlignedStage, LayerPanel, alignedSides } from "./ComparisonInspect";

// The shared store. The dev preview passes an in-memory one with the same shape.
export const liveComparisonStore = {
  list: listComparisons,
  create: createComparison,
  update: updateComparison,
  remove: deleteComparison,
  subscribe: subscribeComparisons,
  uploadImage: uploadComparisonImage,
  removeFile: removeComparisonFile,
  layers: getComparisonLayers,
  figma: figmaRequest,
};
const noFigma = async () => ({ configured: false });

// An image's pixel size, so screenshots can share a scale too.
const imageSize = (src) => new Promise((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
  image.onerror = () => reject(new Error("That image couldn't be read."));
  image.src = src;
});

export const isFigmaUrl = (value) => /^https:\/\/([\w-]+\.)?figma\.com\//.test(value || "");

// Figma Embed Kit 2.0: frame the linked node, fitted and centered, without the footer.
export function figmaEmbedUrl(value) {
  try {
    const url = new URL(value);
    const match = url.pathname.match(/^\/(design|file|proto|board)\/([^/]+)(\/[^/]*)?/);
    if (!match) throw new Error("not a Figma file link");
    const type = match[1] === "file" ? "design" : match[1];
    const query = new URLSearchParams({ "embed-host": "share", footer: "false" });
    const node = url.searchParams.get("node-id");
    if (node) query.set("node-id", node);
    if (type === "proto") {
      query.set("scaling", "contain");
      query.set("content-scaling", "fixed");
      query.set("hide-ui", "1");
      const start = url.searchParams.get("starting-point-node-id");
      if (start) query.set("starting-point-node-id", start);
    } else {
      query.set("page-selector", "false");
    }
    return `https://embed.figma.com/${type}/${match[2]}${match[3] || ""}?${query}`;
  } catch {
    return `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(value)}`;
  }
}

// Loads the team's comparisons and keeps them live. The workspace owns this, so
// the sidebar list and the viewer share one copy.
export function useComparisons(store = liveComparisonStore, enabled = true) {
  const [items, setItems] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const refresh = useCallback(() => store.list()
    .then((rows) => { setItems(rows || []); setLoadError(""); })
    .catch((error) => setLoadError(
      // PGRST205 / 42P01: the comparisons table isn't in the database yet.
      ["PGRST205", "42P01"].includes(error?.code)
        ? "Comparisons aren't set up yet. An admin needs to run supabase/migrations/20261208_comparisons.sql."
        : error?.message || "Comparisons couldn't load."))
    .finally(() => setLoaded(true)), [store]);
  useEffect(() => {
    if (!enabled) return undefined;
    refresh();
    return store.subscribe(() => { refresh(); });
  }, [enabled, refresh, store]);
  return { items, loaded, loadError, setLoadError, refresh };
}

const fullDate = (iso) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const EMPTY_SIDE = { link: "", file: null, existing: null };

function SideField({ c, side, label, value, onChange, disabled }) {
  const fileRef = useRef(null);
  const [over, setOver] = useState(false);
  const preview = useMemo(() => (value.file ? URL.createObjectURL(value.file) : ""), [value.file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const imageShown = preview || (value.existing?.kind === "image" ? value.existing.url : "");
  const pickFile = (file) => { if (file) onChange({ link: "", file, existing: null }); };

  return (
    <div className={`eon-ba-src${over ? " is-over" : ""}`}
      onDragOver={(event) => { event.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => { event.preventDefault(); setOver(false); pickFile(event.dataTransfer.files?.[0]); }}
      style={{ borderColor: over ? c.brand : c.border, background: c.panel }}>
      <label className="eon-ba-label" htmlFor={`compare-${side}`} style={{ color: c.text }}>{label}</label>
      <div className="eon-ba-src-row">
        <Input id={`compare-${side}`} value={value.link} disabled={disabled}
          onChange={(event) => onChange({ link: event.target.value, file: null, existing: null })}
          placeholder="Paste a Figma frame link"
          style={{ minHeight: 40, background: c.raised, borderColor: c.border, color: c.text }} />
        <button type="button" className="eon-buttonish eon-secondary-button" disabled={disabled} onClick={() => fileRef.current?.click()}
          style={{ borderColor: c.border, color: c.secondary, background: "transparent" }}>
          <ImagePlus size={15} aria-hidden="true" /> Upload
        </button>
        <input ref={fileRef} type="file" accept="image/*" hidden
          onChange={(event) => { pickFile(event.target.files?.[0]); event.target.value = ""; }} />
      </div>
      {imageShown && (
        <div className="eon-ba-src-file" style={{ color: c.muted }}>
          <img src={imageShown} alt="" />
          <span>{value.file ? value.file.name : "Screenshot added"}</span>
          <button type="button" className="eon-buttonish eon-icon-button" aria-label={`Remove the ${label.toLowerCase()} screenshot`}
            onClick={() => onChange(EMPTY_SIDE)} style={{ color: c.muted }}><X size={14} /></button>
        </div>
      )}
    </div>
  );
}

function Frame({ side }) {
  if (!side) return null;
  return side.kind === "figma"
    ? <iframe src={figmaEmbedUrl(side.url)} title="Figma design" allowFullScreen />
    : <img src={side.url} alt="" draggable={false} />;
}

export default function ComparisonView({
  c, profile, isAdmin, store = liveComparisonStore, comparisons, currentId: wantedId, onSelect, newRequest = 0,
}) {
  const { items, loaded, loadError, setLoadError, refresh } = comparisons;
  const setCurrentId = (id) => onSelect?.(id);
  const [editing, setEditing] = useState(null); // null | "new" | comparison id
  const [form, setForm] = useState({ title: "", before: EMPTY_SIDE, after: EMPTY_SIDE, notes: "" });
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pos, setPos] = useState(50);
  const [dragging, setDragging] = useState(false);
  const [snapKey, setSnapKey] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const stageRef = useRef(null);
  const viewerRef = useRef(null);
  const scrollRef = useRef(null);
  const [inspect, setInspect] = useState(false);
  const [picked, setPicked] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [viewError, setViewError] = useState("");
  const figma = useFigmaConnection(store.figma || noFigma, Boolean(store.figma));

  const current = items.find((item) => item.id === wantedId) || items[0] || null;
  useEffect(() => { if (loaded && !items.length && !loadError) setEditing((value) => value || "new"); }, [loaded, items.length, loadError]);
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === viewerRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const clamp = (value) => Math.max(0, Math.min(100, value));
  const fromPointer = (event) => {
    const rect = stageRef.current.getBoundingClientRect();
    return clamp(((event.clientX - rect.left) / rect.width) * 100);
  };

  // The sidebar's New button asks for a fresh editor.
  useEffect(() => { if (newRequest) openEditor(null); }, [newRequest]); // eslint-disable-line react-hooks/exhaustive-deps
  // Picking a comparison in the sidebar closes any open editor or delete prompt.
  useEffect(() => { setEditing((value) => (value === "new" && !items.length ? value : null)); setConfirmDelete(false); setPos(50); setPicked(null); setInspect(false); setViewError(""); }, [wantedId]); // eslint-disable-line react-hooks/exhaustive-deps

  const sideFrom = (row, side) => ({ kind: row[`${side}_kind`], url: row[`${side}_url`] });
  const openEditor = (row) => {
    setFormError("");
    setConfirmDelete(false);
    if (!row) {
      setForm({ title: "", before: EMPTY_SIDE, after: EMPTY_SIDE, notes: "" });
      setEditing("new");
      return;
    }
    const toField = (side) => {
      const value = sideFrom(row, side);
      return value.kind === "figma" ? { link: value.url, file: null, existing: null } : { link: "", file: null, existing: value };
    };
    setForm({ title: row.title, before: toField("before"), after: toField("after"), notes: row.notes || "" });
    setEditing(row.id);
  };

  // A side as it's saved: the link or screenshot, plus a render (the image at
  // its real size) when there is one, and layers for Figma frames. `keep`
  // leaves an unchanged side's render and layers as they are.
  const renderFigma = async (link) => {
    const out = await store.figma("render", { url: link });
    return { render: { kind: "figma", ...out.render }, layers: out.layers };
  };
  const resolveSide = async (field, label, side, previous) => {
    const link = field.link.trim();
    if (link) {
      if (!isFigmaUrl(link)) throw new Error(`${label}: use a figma.com link, or upload a screenshot.`);
      const unchanged = previous && previous[`${side}_kind`] === "figma" && previous[`${side}_url`] === link;
      if (unchanged && (previous[`${side}_render`] || !figma.connected)) return { kind: "figma", url: link, keep: true };
      if (figma.connected) {
        try {
          return { kind: "figma", url: link, ...(await renderFigma(link)) };
        } catch (error) {
          throw new Error(`${label}: ${error.message}`);
        }
      }
      return { kind: "figma", url: link, render: null, layers: null };
    }
    if (field.file) {
      const url = await store.uploadImage(field.file);
      const size = await imageSize(url).catch(() => null);
      return { kind: "image", url, render: size ? { kind: "image", image: url, ...size } : null, layers: null };
    }
    if (field.existing) {
      if (previous?.[`${side}_render`]) return { ...field.existing, keep: true };
      const size = await imageSize(field.existing.url).catch(() => null);
      return { ...field.existing, render: size ? { kind: "image", image: field.existing.url, ...size } : null, layers: null };
    }
    throw new Error("Add both a Before and an After.");
  };

  // Files a comparison owns: its screenshots and Figma renders.
  const filesOf = (row, side) => [row?.[`${side}_kind`] === "image" ? row[`${side}_url`] : null, row?.[`${side}_render`]?.image].filter(Boolean);
  const dropReplaced = (previous, next) => {
    if (!previous) return;
    const kept = new Set(["before", "after"].flatMap((side) => filesOf(next, side)));
    new Set(["before", "after"].flatMap((side) => filesOf(previous, side)))
      .forEach((url) => { if (!kept.has(url)) store.removeFile(url).catch(() => {}); });
  };

  const save = async (event) => {
    event.preventDefault();
    setFormError("");
    setSaving(true);
    try {
      const previous = editing === "new" ? null : items.find((item) => item.id === editing);
      const before = await resolveSide(form.before, "Before", "before", previous);
      const after = await resolveSide(form.after, "After", "after", previous);
      const row = { title: form.title.trim() || "Untitled comparison", notes: form.notes.trim() };
      for (const [side, value] of [["before", before], ["after", after]]) {
        row[`${side}_kind`] = value.kind;
        row[`${side}_url`] = value.url;
        if (!value.keep) {
          row[`${side}_render`] = value.render ?? null;
          row[`${side}_layers`] = value.layers ?? null;
        }
      }
      if (editing === "new") {
        const created = await store.create({ ...row, team_id: profile?.team_id, created_by: profile?.id });
        setCurrentId(created.id);
      } else {
        const saved = await store.update(editing, row);
        setCurrentId(editing);
        dropReplaced(previous, saved || { ...previous, ...row });
      }
      setEditing(null);
      setPos(50);
      refresh();
    } catch (error) {
      setFormError(error?.message || "The comparison couldn't be saved.");
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!current) return;
    try {
      await store.remove(current.id);
      new Set(["before", "after"].flatMap((side) => filesOf(current, side))).forEach((url) => store.removeFile(url).catch(() => {}));
      setConfirmDelete(false);
      setCurrentId(null);
      refresh();
    } catch (error) {
      setLoadError(error?.message || "The comparison couldn't be deleted.");
    }
  };

  // Re-render the Figma sides, for frames that changed or were saved before Figma was connected.
  const refreshFromFigma = async () => {
    if (!current) return;
    setRefreshing(true);
    setViewError("");
    try {
      const patch = {};
      for (const side of ["before", "after"]) {
        if (current[`${side}_kind`] !== "figma") continue;
        const out = await renderFigma(current[`${side}_url`]).catch((error) => { throw new Error(`${side === "before" ? "Before" : "After"}: ${error.message}`); });
        patch[`${side}_render`] = out.render;
        patch[`${side}_layers`] = out.layers;
      }
      for (const side of ["before", "after"]) {
        if (current[`${side}_kind`] === "image" && !current[`${side}_render`]) {
          const size = await imageSize(current[`${side}_url`]).catch(() => null);
          if (size) patch[`${side}_render`] = { kind: "image", image: current[`${side}_url`], ...size };
        }
      }
      const saved = await store.update(current.id, patch);
      dropReplaced(current, saved || { ...current, ...patch });
      setPicked(null);
      refresh();
    } catch (error) {
      setViewError(error?.message || "Figma couldn't render those frames.");
    } finally {
      setRefreshing(false);
    }
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else viewerRef.current?.requestFullscreen?.();
  };

  const canDelete = current && (isAdmin || current.created_by === profile?.id);
  const sides = current ? alignedSides(current.before_render, current.after_render) : null;
  const hasFigmaSide = Boolean(current && (current.before_kind === "figma" || current.after_kind === "figma"));
  const canInspect = Boolean(sides && ["before", "after"].some((side) => current[`${side}_kind`] === "figma" && current[`${side}_render`]));
  const layersFor = useCallback((side) => (current?.[`${side}_kind`] === "figma" && store.layers
    ? store.layers(current.id, side)
    : Promise.resolve({ layers: [] })), [current?.id, current?.updated_at, store]); // eslint-disable-line react-hooks/exhaustive-deps
  const notes = (current?.notes || "").split("\n").map((line) => line.trim()).filter(Boolean);
  const btnStyle = { borderColor: c.border, color: c.secondary, background: "transparent" };

  const handle = (
    <div className="eon-ba-handle" role="slider" tabIndex={0}
      aria-label="Before and after divider" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pos)}
      onPointerDown={(event) => { setDragging(true); event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); }}
      onPointerMove={(event) => { if (dragging) setPos(fromPointer(event)); }}
      onPointerUp={() => setDragging(false)} onPointerCancel={() => setDragging(false)}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 10 : 2;
        if (event.key === "ArrowLeft") { setPos((value) => clamp(value - step)); event.preventDefault(); }
        if (event.key === "ArrowRight") { setPos((value) => clamp(value + step)); event.preventDefault(); }
        if (event.key === "Home") { setPos(0); event.preventDefault(); }
        if (event.key === "End") { setPos(100); event.preventDefault(); }
      }}>
      <span className="eon-ba-line" style={{ background: c.panel, boxShadow: `0 0 0 1px ${c.border}` }} />
      <span className="eon-ba-knob" style={{ background: c.panel, color: c.text, boxShadow: c.float }}>
        <ChevronLeft size={14} aria-hidden="true" /><ChevronRight size={14} aria-hidden="true" />
      </span>
    </div>
  );

  return (
    <div className="eon-media-page eon-ba-page">
      <header className="eon-media-head">
        <div className="eon-ba-pick">
          {current && !editing && <h2 className="eon-ba-title" style={{ color: c.text }}>{current.title}</h2>}
          {editing && <h2 className="eon-ba-title" style={{ color: c.text }}>{editing === "new" ? "New comparison" : "Edit comparison"}</h2>}
          {current && !editing && <span style={{ color: c.muted }}>Last updated {fullDate(current.updated_at)}</span>}
        </div>
        {!editing && (
          <div className="eon-media-head-actions">
            {current && (
              <>
                <button type="button" className="eon-buttonish eon-secondary-button" onClick={() => { setPos(50); setSnapKey((key) => key + 1); scrollRef.current?.scrollTo({ top: 0 }); }} style={btnStyle}
                  title="Reload both sides at their fitted view and center the handle">
                  <Crosshair size={15} aria-hidden="true" /> Snap to center
                </button>
                {canInspect && (
                  <button type="button" className={`eon-buttonish eon-secondary-button${inspect ? " is-on" : ""}`} aria-pressed={inspect}
                    onClick={() => { setInspect((value) => !value); setPicked(null); }}
                    style={inspect ? { ...btnStyle, background: c.selected, color: c.selectedText, borderColor: c.text } : btnStyle}
                    title="Click layers on either side to see their colors">
                    <ScanSearch size={15} aria-hidden="true" /> Inspect
                  </button>
                )}
                {hasFigmaSide && sides && figma.connected && (
                  <button type="button" className="eon-buttonish eon-secondary-button" onClick={refreshFromFigma} disabled={refreshing} style={btnStyle}
                    title="Render the Figma frames again, after the design changed">
                    <RefreshCw size={15} aria-hidden="true" className={refreshing ? "eon-spin" : undefined} /> {refreshing ? "Refreshing…" : "Refresh from Figma"}
                  </button>
                )}
                <button type="button" className="eon-buttonish eon-secondary-button" onClick={() => openEditor(current)} style={btnStyle}>
                  <Pencil size={15} aria-hidden="true" /> Edit
                </button>
                <button type="button" className="eon-buttonish eon-secondary-button" onClick={toggleFullscreen} style={btnStyle}>
                  <Maximize2 size={15} aria-hidden="true" /> Full screen
                </button>
                {canDelete && (
                  <button type="button" className="eon-buttonish eon-secondary-button" onClick={() => setConfirmDelete(true)} style={btnStyle}
                    aria-label="Delete this comparison" title="Delete this comparison">
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                )}
              </>
            )}
            <Button type="button" className="eon-buttonish" onClick={() => openEditor(null)}
              style={{ minHeight: 40, background: c.primary, color: c.primaryText, borderRadius: "var(--radius-md)", fontSize: 13, fontWeight: 600 }}>
              <Plus size={15} aria-hidden="true" /> New comparison
            </Button>
          </div>
        )}
      </header>

      {loadError && <div className="eon-inline-alert" role="alert" style={{ background: c.panel, color: c.secondary, borderColor: c.border }}>{loadError}</div>}

      {confirmDelete && current && (
        <div className="eon-media-draft" role="alertdialog" aria-label="Delete comparison" style={{ borderColor: c.border, background: c.panel, color: c.text }}>
          <span style={{ flex: 1 }}>Delete “{current.title}” for everyone? This can’t be undone.</span>
          <div className="eon-media-draft-actions">
            <button type="button" className="eon-buttonish eon-secondary-button" onClick={() => setConfirmDelete(false)} style={btnStyle}>Cancel</button>
            <Button type="button" className="eon-buttonish" onClick={remove}
              style={{ minHeight: 40, background: c.danger, color: c.dangerText, borderRadius: "var(--radius-md)", fontSize: 13, fontWeight: 600 }}>Delete</Button>
          </div>
        </div>
      )}

      {editing && (
        <form className="eon-ba-editor" onSubmit={save} style={{ borderColor: c.border, background: c.panel }}>
          <label className="eon-ba-label" htmlFor="compare-title" style={{ color: c.text }}>Title</label>
          <Input id="compare-title" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })}
            placeholder="Untitled comparison" maxLength={200} disabled={saving}
            style={{ minHeight: 40, background: c.raised, borderColor: c.border, color: c.text }} />
          <div className="eon-ba-sides">
            <SideField c={c} side="before" label="Before" value={form.before} disabled={saving} onChange={(value) => setForm((f) => ({ ...f, before: value }))} />
            <SideField c={c} side="after" label="After" value={form.after} disabled={saving} onChange={(value) => setForm((f) => ({ ...f, after: value }))} />
          </div>
          {figma.configured && (
            <div className="eon-ba-figma" style={{ borderColor: c.border, color: c.muted }}>
              <Figma size={15} aria-hidden="true" style={{ color: c.text }} />
              {figma.connected ? (
                <>
                  <span>Connected to Figma{figma.handle ? ` as ${figma.handle}` : ""}. Frame links line up exactly and can be inspected.</span>
                  <button type="button" className="eon-buttonish eon-text-button" onClick={figma.disconnect} disabled={figma.busy || saving} style={{ color: c.muted }}>Disconnect</button>
                </>
              ) : (
                <>
                  <span>Connect Figma so frame links line up exactly and you can inspect their colors.</span>
                  <button type="button" className="eon-buttonish eon-secondary-button" onClick={figma.connect} disabled={figma.busy || saving} style={btnStyle}>
                    {figma.busy ? "Connecting…" : "Connect Figma"}
                  </button>
                </>
              )}
            </div>
          )}
          {figma.error && <p className="eon-ba-error" role="alert" style={{ color: c.danger }}>{figma.error}</p>}
          <label className="eon-ba-label" htmlFor="compare-notes" style={{ color: c.text }}>What changed (optional, one per line)</label>
          <Textarea id="compare-notes" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })}
            rows={3} maxLength={4000} disabled={saving}
            style={{ background: c.raised, borderColor: c.border, color: c.text }} />
          {formError && <p className="eon-ba-error" role="alert" style={{ color: c.danger }}>{formError}</p>}
          <div className="eon-media-draft-actions">
            {items.length > 0 && (
              <button type="button" className="eon-buttonish eon-secondary-button" disabled={saving} onClick={() => setEditing(null)} style={btnStyle}>Cancel</button>
            )}
            <Button type="submit" className="eon-buttonish" disabled={saving}
              style={{ minHeight: 40, background: c.primary, color: c.primaryText, borderRadius: "var(--radius-md)", fontSize: 13, fontWeight: 600 }}>
              {saving ? "Saving…" : "Compare"}
            </Button>
          </div>
          <p className="eon-ba-fine" style={{ color: c.muted }}>
            For the best match, copy each link from a frame in Figma (right-click the frame → Copy link) so both sides open fitted to that frame. If both frames are the same size, they line up exactly. Figma frames load for people who can open the file.
          </p>
        </form>
      )}

      {!editing && current && (
        <div ref={viewerRef} className="eon-ba-viewer" style={{ background: c.bg }}>
          {fullscreen && (
            <div className="eon-ba-fs-bar" style={{ color: c.text }}>
              <strong>{current.title}</strong>
              <button type="button" className="eon-buttonish eon-secondary-button" onClick={toggleFullscreen} style={btnStyle}>
                <Minimize2 size={15} aria-hidden="true" /> Exit full screen
              </button>
            </div>
          )}
          <div className="eon-ba-tags">
            <span style={{ background: c.text, color: c.bg }}><ChevronLeft size={13} aria-hidden="true" /> Before</span>
            <span style={{ background: c.brand, color: "#FFFFFF" }}>After <ChevronRight size={13} aria-hidden="true" /></span>
          </div>
          {viewError && <div className="eon-inline-alert" role="alert" style={{ background: c.panel, color: c.secondary, borderColor: c.border }}>{viewError}</div>}
          {!sides && hasFigmaSide && figma.configured && !fullscreen && (
            <div className="eon-ba-figma" style={{ borderColor: c.border, color: c.muted }}>
              <Figma size={15} aria-hidden="true" style={{ color: c.text }} />
              {figma.connected ? (
                <>
                  <span>These sides aren't lined up yet. Render them from Figma to match their scale and inspect colors.</span>
                  <button type="button" className="eon-buttonish eon-secondary-button" onClick={refreshFromFigma} disabled={refreshing} style={btnStyle}>
                    {refreshing ? "Rendering…" : "Line up from Figma"}
                  </button>
                </>
              ) : (
                <>
                  <span>Connect Figma to line these frames up exactly and inspect their colors.</span>
                  <button type="button" className="eon-buttonish eon-secondary-button" onClick={figma.connect} disabled={figma.busy} style={btnStyle}>
                    {figma.busy ? "Connecting…" : "Connect Figma"}
                  </button>
                </>
              )}
            </div>
          )}
          {figma.error && !editing && <p className="eon-ba-error" role="alert" style={{ color: c.danger }}>{figma.error}</p>}
          <div className={`eon-ba-body${inspect && sides ? " is-inspecting" : ""}`}>
          {sides ? (
            <AlignedStage key={`${current.id}-${current.updated_at}`} c={c} sides={sides} pos={pos} inspect={inspect && canInspect}
              layersFor={layersFor} picked={picked} onPick={setPicked} stageRef={stageRef} dragging={dragging} scrollRef={scrollRef}>
              {handle}
            </AlignedStage>
          ) : (
          <div ref={stageRef} className={`eon-ba-stage${dragging ? " is-dragging" : ""}`}
            style={{ "--pos": `${pos}%`, background: c.panel, borderColor: c.border }}>
            <div className="eon-ba-layer" data-side="before"><Frame key={`b-${snapKey}`} side={sideFrom(current, "before")} /></div>
            <div className="eon-ba-layer" data-side="after"><Frame key={`a-${snapKey}`} side={sideFrom(current, "after")} /></div>
            {handle}
          </div>
          )}
          {inspect && sides && <LayerPanel c={c} pick={picked} onClose={() => setPicked(null)} />}
          </div>
          {!fullscreen && (
            <div className="eon-ba-foot" style={{ color: c.muted }}>
              <span>Drag the handle, or click it and use ← → keys. Panned or zoomed? Use Snap to center to line them up again.</span>
              <span className="eon-ba-links">
                {current.before_kind === "figma" && <a href={current.before_url} target="_blank" rel="noreferrer" style={{ color: c.brand }}>Open before in Figma <ExternalLink size={12} aria-hidden="true" /></a>}
                {current.after_kind === "figma" && <a href={current.after_url} target="_blank" rel="noreferrer" style={{ color: c.brand }}>Open after in Figma <ExternalLink size={12} aria-hidden="true" /></a>}
              </span>
            </div>
          )}
          {!fullscreen && notes.length > 0 && (
            <section className="eon-ba-notes" style={{ borderColor: c.border, background: c.panel, color: c.text }}>
              <h3>What changed</h3>
              <ul>{notes.map((note, index) => <li key={index}>{note}</li>)}</ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
