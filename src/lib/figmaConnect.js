import { useCallback, useEffect, useState } from "react";

// Connect Figma opens Figma's consent screen in a popup. Figma sends the popup
// back to the hub with ?figma_code&figma_state (via the figma function). The
// popup hands those to the hub tab that opened it and closes; that tab, signed
// in as the person who started, finishes the connection. Without a popup
// (blocked, or on a phone) the same tab goes to Figma and back, and the code
// waits in sessionStorage until the Comparison view picks it up.
const MESSAGE = "eon-figma-return";
const PENDING = "eon-figma-pending";

// Runs before the app renders. True when this window is the popup and is closing.
export function captureFigmaReturn() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("figma_code");
  const state = params.get("figma_state");
  const error = params.get("figma_error");
  if (!code && !error) return false;
  ["figma_code", "figma_state", "figma_error"].forEach((key) => params.delete(key));
  const query = params.toString();
  window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  const payload = { type: MESSAGE, code, state, error };
  try {
    if (window.opener && window.opener.location.origin === window.location.origin) {
      window.opener.postMessage(payload, window.location.origin);
      window.close();
      return true;
    }
  } catch { /* opener is another site, or gone */ }
  try { sessionStorage.setItem(PENDING, JSON.stringify(payload)); } catch { /* storage blocked */ }
  return false;
}

// The signed-in person's Figma connection. `request(action, fields)` calls the
// figma function (or the preview's stand-in).
export function useFigmaConnection(request, enabled = true) {
  const [status, setStatus] = useState({ loaded: false, configured: false, connected: false, handle: null, img: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(() => request("status")
    .then((data) => setStatus({ loaded: true, configured: data.configured !== false, connected: Boolean(data.connected), handle: data.handle ?? null, img: data.img ?? null }))
    .catch(() => setStatus((current) => ({ ...current, loaded: true, configured: false }))), [request]);

  const complete = useCallback(async (payload) => {
    if (payload.error || !payload.code) {
      setError(payload.error === "access_denied" || payload.error === "cancelled" ? "" : "Figma didn't connect. Try again.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await request("complete", { code: payload.code, state: payload.state });
      await refresh();
    } catch (err) {
      setError(err?.message || "Figma didn't connect. Try again.");
    } finally {
      setBusy(false);
    }
  }, [request, refresh]);

  useEffect(() => {
    if (!enabled) return undefined;
    refresh();
    let pending = null;
    try { pending = JSON.parse(sessionStorage.getItem(PENDING) || "null"); sessionStorage.removeItem(PENDING); } catch { /* storage blocked */ }
    if (pending) complete(pending);
    const onMessage = (event) => {
      if (event.origin !== window.location.origin || event.data?.type !== MESSAGE) return;
      complete(event.data);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [enabled, refresh, complete]);

  const connect = useCallback(async () => {
    setError("");
    setBusy(true);
    // Open the popup first, in the click, so it isn't blocked; point it at Figma once we have the URL.
    const popup = window.open("", "eon-figma", "popup,width=560,height=760");
    try {
      const { url } = await request("start", { return_to: `${window.location.origin}${window.location.pathname}` });
      if (popup && !popup.closed) popup.location.href = url;
      else window.location.assign(url);
    } catch (err) {
      popup?.close();
      setError(err?.message || "Figma didn't connect. Try again.");
    } finally {
      setBusy(false);
    }
  }, [request]);

  const disconnect = useCallback(async () => {
    setBusy(true);
    try { await request("disconnect"); await refresh(); } catch (err) { setError(err?.message || "Figma didn't disconnect. Try again."); } finally { setBusy(false); }
  }, [request, refresh]);

  return { ...status, busy, error, connect, disconnect, refresh };
}
