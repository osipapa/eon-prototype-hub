import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Copy, Plug, X } from "lucide-react";
import { tabsStyle } from "@/features/hub/prototypes";
import { copyText } from "@/lib/uiState";
import { CLAUDE_CODE_COMMAND, CONNECTOR_URL, SETUP_MESSAGE, TASK_NAME, fetchSignInStatus } from "@/lib/claudeConnect";
import { claudeTask } from "@/lib/data";

const PLATFORMS = [
  { key: "app", label: "Claude app" },
  { key: "code", label: "Claude Code" },
  { key: "comments", label: "Comments" },
  { key: "tag", label: "@claude" },
];
const FIX_PROMPT = "Use Eon Hub to fix the open comments on [prototype name]";

function CopyField({ c, label, value, display }) {
  const [copied, setCopied] = useState(false);
  const buttonRef = useRef(null);
  const copy = async () => {
    try {
      await copyText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch { /* clipboard blocked: the text stays selectable */ }
    // The copy fallback selects a hidden field; keep focus in the dialog.
    buttonRef.current?.focus();
  };
  return (
    <div className="eon-connect-field" style={{ background: c.raised, borderColor: c.border }}>
      {display
        ? <span className="eon-connect-field-label" style={{ color: c.secondary }}>{display}</span>
        : <code style={{ color: c.text }}>{value}</code>}
      <button ref={buttonRef} className="eon-buttonish eon-icon-button" type="button" onClick={copy}
        aria-label={copied ? `${label} copied` : `Copy ${label}`} title={copied ? "Copied" : "Copy"}
        style={{ color: copied ? c.brand : c.muted }}>
        {copied ? <Check size={15} /> : <Copy size={15} />}
      </button>
    </div>
  );
}

/* ---- Step illustrations: small drawn stand-ins for each screen, not
   screenshots, so they stay true when Claude's own UI shifts. ---- */
function SettingsArt({ c }) {
  return (
    <div className="eon-art-window">
      <div className="eon-art-side">
        {["General", "Connectors", "Account"].map((item) => (
          <span key={item} style={item === "Connectors" ? { background: c.active, color: c.brand } : { color: c.muted }}>{item}</span>
        ))}
      </div>
      <div className="eon-art-main">
        <span className="eon-art-line" style={{ background: c.border }} />
        <span className="eon-art-line is-short" style={{ background: c.border }} />
        <span className="eon-art-pill" style={{ borderColor: c.brand, color: c.brand }}>+ Add custom connector</span>
      </div>
    </div>
  );
}

function FormArt({ c }) {
  return (
    <div className="eon-art-form">
      <span style={{ color: c.muted }}>Name</span>
      <span className="eon-art-input" style={{ borderColor: c.border, color: c.text }}>Eon Hub</span>
      <span style={{ color: c.muted }}>URL</span>
      <span className="eon-art-input" style={{ borderColor: c.brand, color: c.text }}>…/functions/v1/hub-mcp</span>
      <span className="eon-art-button" style={{ background: c.text, color: c.nav }}>Add</span>
    </div>
  );
}

function ConsentArt({ c }) {
  return (
    <div className="eon-art-consent">
      <strong style={{ color: c.text }}>Connect Claude?</strong>
      <span className="eon-art-line" style={{ background: c.border }} />
      <span className="eon-art-button is-wide" style={{ background: c.text, color: c.nav }}>Allow</span>
      <span className="eon-art-button is-wide is-ghost" style={{ borderColor: c.border, color: c.muted }}>Deny</span>
    </div>
  );
}

function ChatArt({ c }) {
  return (
    <div className="eon-art-chat">
      <span className="eon-art-bubble is-me" style={{ background: c.active, color: c.text }}>Use Eon Hub to list prototypes</span>
      <span className="eon-art-bubble" style={{ background: c.panel, color: c.secondary }}>Here are your prototypes…</span>
    </div>
  );
}

function ConnectedArt({ c }) {
  return (
    <div className="eon-art-consent">
      <span className="eon-art-row" style={{ borderColor: c.border, color: c.text }}>
        Eon Hub
        <span className="eon-art-toggle" style={{ background: "#40C65A" }} />
      </span>
      <span style={{ color: c.muted }}>Connected as you</span>
    </div>
  );
}

function PinArt({ c }) {
  return (
    <div className="eon-art-pinned">
      <span className="eon-art-line" style={{ background: c.border }} />
      <span className="eon-art-cta" style={{ borderColor: c.border, color: c.muted }}>Continue</span>
      <span className="eon-art-pin" style={{ background: c.brand, color: "#fff" }}>1</span>
      <span className="eon-art-bubble" style={{ background: c.panel, color: c.text }}>Make this the primary button</span>
    </div>
  );
}

function FixChatArt({ c }) {
  return (
    <div className="eon-art-chat">
      <span className="eon-art-bubble is-me" style={{ background: c.active, color: c.text }}>Fix the open comments on Sign in</span>
      <span className="eon-art-bubble" style={{ background: c.panel, color: c.secondary }}>Working on 3 comments…</span>
    </div>
  );
}

function DoneArt({ c }) {
  return (
    <div className="eon-art-chat">
      <span className="eon-art-bubble" style={{ background: c.panel, color: c.text }}>Make this the primary button  ✅</span>
      <span className="eon-art-bubble is-reply" style={{ background: c.active, color: c.secondary }}>
        <strong style={{ color: c.brand }}>Claude</strong> Made Continue the primary button.
      </span>
    </div>
  );
}

function SetupChatArt({ c }) {
  return (
    <div className="eon-art-chat">
      <span className="eon-art-bubble is-me" style={{ background: c.active, color: c.text }}>Set up my @claude task for the Eon Prototype Hub…</span>
      <span className="eon-art-bubble" style={{ background: c.panel, color: c.secondary }}>Created {TASK_NAME}</span>
    </div>
  );
}

function TriggerArt({ c }) {
  return (
    <div className="eon-art-form">
      <span style={{ color: c.muted }}>Fire URL</span>
      <span className="eon-art-input" style={{ borderColor: c.brand, color: c.text }}>…/routines/trig_…/fire</span>
      <span style={{ color: c.muted }}>Token</span>
      <span className="eon-art-input" style={{ borderColor: c.brand, color: c.text }}>sk-ant-•••••••</span>
      <span className="eon-art-button" style={{ background: c.text, color: c.nav }}>Regenerate</span>
    </div>
  );
}

function TagArt({ c }) {
  return (
    <div className="eon-art-chat">
      <span className="eon-art-bubble" style={{ background: c.panel, color: c.text }}>
        <strong style={{ color: c.brand }}>@claude</strong> make Continue the primary button  ⏳
      </span>
      <span className="eon-art-bubble is-reply" style={{ background: c.active, color: c.secondary }}>Runs on your plan</span>
    </div>
  );
}

const savedOn = (iso) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });

// Dev preview: ?claude-task=own|shared|none shows that state without the server.
const PREVIEW_TASKS = {
  own: { ready: true, source: "own", hint: "Q7xa", saved_at: "2026-12-07T10:00:00Z", can_save: true },
  shared: { ready: true, source: "shared", can_save: true },
  none: { ready: false, source: null, can_save: true },
  nokey: { ready: true, source: "shared", can_save: false },
};
const previewTask = () => (import.meta.env.DEV ? PREVIEW_TASKS[new URLSearchParams(window.location.search).get("claude-task")] : null);

// Where your own @claude task stands, and the fields to paste it into. The
// token goes to the hub's server once and is never shown again.
function TaskSetup({ c, task, setTask }) {
  const [replacing, setReplacing] = useState(false);
  const [fireUrl, setFireUrl] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (action, fields) => {
    setBusy(true);
    setError("");
    try {
      setTask(await claudeTask(action, fields));
      setFireUrl("");
      setToken("");
      setReplacing(false);
    } catch (problem) {
      setError(problem.message || "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const own = task?.ready && task.source === "own";
  const showForm = task && (!own || replacing);
  const dot = (color) => <span className="eon-connect-dot" style={{ background: color }} aria-hidden="true" />;
  let state = null;
  if (!task) state = <p style={{ color: c.muted }}>Checking…</p>;
  else if (own) state = <p className="eon-connect-status">{dot("#40C65A")}Set up. Token ending {task.hint}, saved {savedOn(task.saved_at)}.</p>;
  else if (task.source === "shared") state = <p className="eon-connect-status">{dot("#40C65A")}Set up with your first @claude task.</p>;
  else if (task.unreadable) state = <p className="eon-connect-status">{dot("#F69800")}Paste your token again.</p>;
  else if (task.failed) state = <p className="eon-connect-status">{dot("#F69800")}Couldn't check. You can still save.</p>;

  return (
    <div className="eon-task-setup" aria-live="polite">
      {state}
      {own && !replacing && (
        <div className="eon-task-actions">
          <button type="button" className="eon-buttonish eon-task-button" disabled={busy} onClick={() => setReplacing(true)}
            style={{ background: c.raised, borderColor: c.border, color: c.text }}>Replace</button>
          <button type="button" className="eon-buttonish eon-task-button" disabled={busy} onClick={() => run("remove")}
            style={{ background: "transparent", borderColor: c.border, color: c.muted }}>Remove</button>
        </div>
      )}
      {showForm && (
        <form className="eon-task-form" onSubmit={(event) => { event.preventDefault(); run("save", { fire_url: fireUrl, token }); }}>
          <label style={{ color: c.secondary }}>
            Fire URL
            <input className="eon-task-input" required value={fireUrl} onChange={(event) => setFireUrl(event.target.value)}
              placeholder="https://api.anthropic.com/v1/claude_code/routines/trig_…/fire" autoComplete="off" spellCheck={false}
              style={{ background: c.raised, borderColor: c.border, color: c.text }} />
          </label>
          <label style={{ color: c.secondary }}>
            Token
            <input className="eon-task-input" required type="password" value={token} onChange={(event) => setToken(event.target.value)}
              placeholder="sk-ant-…" autoComplete="off" spellCheck={false}
              style={{ background: c.raised, borderColor: c.border, color: c.text }} />
          </label>
          {error && <p role="alert" style={{ color: "#F69800" }}>{error}</p>}
          <div className="eon-task-actions">
            <button type="submit" className="eon-buttonish eon-task-button is-primary" disabled={busy || task.can_save === false}
              style={{ background: c.text, borderColor: c.text, color: c.nav }}>{busy ? "Saving…" : "Save"}</button>
            {replacing && (
              <button type="button" className="eon-buttonish eon-task-button" disabled={busy} onClick={() => { setReplacing(false); setError(""); setToken(""); }}
                style={{ background: "transparent", borderColor: c.border, color: c.muted }}>Cancel</button>
            )}
          </div>
        </form>
      )}
      <p style={{ color: c.muted }}>Your tags run on your own Claude plan. The hub stores your token encrypted.</p>
    </div>
  );
}

function TerminalArt({ c, lines }) {
  return (
    <div className="eon-art-terminal">
      {lines.map(([text, highlight], index) => (
        <span key={index} style={{ color: highlight ? c.brand : "#A1A7B3" }}>{text}</span>
      ))}
    </div>
  );
}

const STEPS = {
  app: [
    { title: "Open Settings → Connectors", art: SettingsArt, body: () => <p>In the Claude app or claude.ai. Choose Add custom connector.</p> },
    {
      title: "Paste the Eon Hub URL",
      art: FormArt,
      body: (c) => (
        <>
          <p>Name it Eon Hub and paste this URL:</p>
          <CopyField c={c} label="connector URL" value={CONNECTOR_URL} />
        </>
      ),
    },
    { title: "Connect, then Allow", art: ConsentArt, body: () => <p>Sign in if asked, then press Allow.</p> },
    { title: "Ask Claude", art: ChatArt, body: () => <p>Try "Use Eon Hub to list prototypes". Then ask for a change.</p> },
  ],
  code: [
    {
      title: "Add the server",
      art: (props) => <TerminalArt {...props} lines={[["$ claude mcp add --transport http", false], ["  eon-hub …/hub-mcp", true], ["Added eon-hub", false]]} />,
      body: (c) => (
        <>
          <p>Run this once in your terminal:</p>
          <CopyField c={c} label="command" value={CLAUDE_CODE_COMMAND} />
        </>
      ),
    },
    {
      title: "Sign in with /mcp",
      art: (props) => <TerminalArt {...props} lines={[["> /mcp", false], ["  eon-hub · needs sign-in", false], ["  ❯ Authenticate", true]]} />,
      body: () => <p>Start claude, run /mcp, pick eon-hub, and choose Authenticate.</p>,
    },
    { title: "Allow in the browser", art: ConsentArt, body: () => <p>Sign in if asked, then press Allow.</p> },
    {
      title: "Ask Claude",
      art: (props) => <TerminalArt {...props} lines={[["> use eon-hub to list", false], ["  prototypes", false], ["● eon-hub · list_prototypes", true]]} />,
      body: () => <p>Try "use eon-hub to list prototypes". Then ask for a change.</p>,
    },
  ],
  comments: [
    { title: "Connect Claude", art: ConnectedArt, body: () => <p>Do the Claude app or Claude Code tab first.</p> },
    { title: "Leave comments", art: PinArt, body: () => <p>Pin them on the prototype. One change per comment.</p> },
    {
      title: "Ask Claude to fix them",
      art: FixChatArt,
      body: (c) => (
        <>
          <p>Send Claude this, with the prototype's name:</p>
          <CopyField c={c} label="prompt" value={FIX_PROMPT} />
        </>
      ),
    },
    { title: "Check, then resolve", art: DoneArt, body: () => <p>⏳ means Claude is on it. ✅ and a reply mean it's done. Check the change, then resolve.</p> },
  ],
  tag: [
    { title: "Connect on claude.ai", art: ConnectedArt, body: () => <p>Do the Claude app tab first.</p> },
    {
      title: "Send Claude this message",
      art: SetupChatArt,
      body: (c) => (
        <>
          <p>Paste it into Claude Code. It sets up @claude on your account.</p>
          <CopyField c={c} label="setup message" value={SETUP_MESSAGE} display="Setup message" />
          <p>
            No Claude Code? Use <a href="https://claude.ai/code/routines" target="_blank" rel="noreferrer" style={{ color: c.brand }}>Scheduled tasks</a> on
            claude.ai, then New task → Create with Claude.
          </p>
        </>
      ),
    },
    {
      title: "Copy the fire URL and token",
      art: TriggerArt,
      body: () => <p>Open the new task and press Edit. Both are under API. Token hidden? Press Regenerate. No API section? Add it with + next to Trigger.</p>,
    },
    { title: "Paste them here", art: TagArt, body: (c, ctx) => <TaskSetup c={c} task={ctx.task} setTask={ctx.setTask} /> },
  ],
};

function SignInStatus({ c, status, isAdmin }) {
  if (status === "ready") {
    return (
      <p className="eon-connect-status" style={{ color: c.secondary }}>
        <span className="eon-connect-dot" style={{ background: "#40C65A" }} aria-hidden="true" />
        Claude sign-in is on.
      </p>
    );
  }
  if (status !== "off" && status !== "no-registration") return null;
  const title = status === "off" ? "Claude sign-in is off." : "Claude can't register yet.";
  const adminFix = status === "off"
    ? "In Supabase, open Authentication → OAuth Server, turn it on, set the authorization path to /oauth/consent/, and allow dynamic client registration."
    : "In Supabase, open Authentication → OAuth Server and turn on dynamic client registration.";
  return (
    <div className="eon-connect-status is-off" role="status" style={{ background: c.raised, borderColor: c.border, color: c.secondary }}>
      <span className="eon-connect-dot" style={{ background: "#F69800" }} aria-hidden="true" />
      <p>
        <strong style={{ color: c.text }}>{title}</strong>{" "}
        {isAdmin ? adminFix : "Ask a hub admin to finish setup."}
      </p>
    </div>
  );
}

function ConnectClaudeDialog({ c, isAdmin, initialPlatform, onClose }) {
  const dialogRef = useRef(null);
  const [platform, setPlatform] = useState(initialPlatform);
  const [status, setStatus] = useState("unknown");
  // Your own @claude task, fetched when the @claude tab first opens.
  const [task, setTask] = useState(previewTask);
  // Held in a ref so a parent re-render (realtime, presence) can't re-run the
  // mount effect and yank focus back to Close.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const returnFocusTo = document.activeElement;
    dialogRef.current?.querySelector("button")?.focus();
    const onKey = (event) => { if (event.key === "Escape") onCloseRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      returnFocusTo?.focus?.();
    };
  }, []);

  useEffect(() => {
    let stale = false;
    const forced = import.meta.env.DEV && new URLSearchParams(window.location.search).get("connect-status");
    if (forced) setStatus(forced);
    else fetchSignInStatus().then((value) => { if (!stale) setStatus(value); });
    return () => { stale = true; };
  }, []);

  useEffect(() => {
    if (platform !== "tag" || task) return undefined;
    let stale = false;
    claudeTask().then((value) => { if (!stale) setTask(value); })
      .catch(() => { if (!stale) setTask({ ready: false, source: null, failed: true }); });
    return () => { stale = true; };
  }, [platform, task]);

  return (
    <div className="eon-modal-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="eon-connect-title"
        className="eon-modal eon-connect-dialog" style={{ background: c.panel, borderColor: c.border }}>
        <div className="eon-modal-head" style={{ borderColor: c.border }}>
          <span className="eon-changelog-mark eon-accent-icon" style={{ background: c.active, color: c.brand }}>
            <Plug size={15} />
          </span>
          <div className="eon-changelog-heading">
            <strong id="eon-connect-title" style={{ color: c.text }}>Connect Claude</strong>
            <span style={{ color: c.muted }}>Use your Claude to edit prototypes.</span>
          </div>
          <button className="eon-buttonish eon-icon-button eon-changelog-close" type="button" onClick={onClose}
            aria-label="Close" style={{ background: c.raised, color: c.muted, boxShadow: "var(--shadow-surface)" }}>
            <X size={16} />
          </button>
        </div>
        <div className="eon-modal-body eon-connect-body" style={{ color: c.secondary }}>
          <SignInStatus c={c} status={status} isAdmin={isAdmin} />
          <div className="eon-tabs" role="tablist" aria-label="Setup guides" style={tabsStyle(c)}>
            {PLATFORMS.map((item) => (
              <button key={item.key} type="button" role="tab" id={`eon-connect-tab-${item.key}`}
                aria-selected={platform === item.key} aria-controls="eon-connect-steps"
                className="eon-buttonish" onClick={() => setPlatform(item.key)}>
                {item.label}
              </button>
            ))}
          </div>
          {platform === "tag" && task?.can_save === false && (
            <div className="eon-connect-status is-off" role="status" style={{ background: c.raised, borderColor: c.border, color: c.secondary }}>
              <span className="eon-connect-dot" style={{ background: "#F69800" }} aria-hidden="true" />
              <p>
                <strong style={{ color: c.text }}>Not ready yet.</strong>{" "}
                {isAdmin ? "Set the CLAUDE_TASK_KEY secret first." : "Ask a hub admin to finish setup."}
              </p>
            </div>
          )}
          <ol id="eon-connect-steps" className="eon-connect-steps" role="tabpanel" aria-labelledby={`eon-connect-tab-${platform}`}>
            {STEPS[platform].map((step, index) => {
              const Art = step.art;
              return (
                <li key={step.title} className="eon-connect-step">
                  <div className="eon-connect-art" style={{ background: c.raised, borderColor: c.border }} aria-hidden="true">
                    <Art c={c} />
                  </div>
                  <div className="eon-connect-copy">
                    <strong style={{ color: c.text }}>
                      <span className="eon-connect-num" style={{ background: c.active, color: c.brand }}>{index + 1}</span>
                      {step.title}
                    </strong>
                    {step.body(c, { task, setTask })}
                  </div>
                </li>
              );
            })}
          </ol>
          {platform === "comments" && (
            <p className="eon-connect-note" style={{ background: c.raised, borderColor: c.border, color: c.secondary }}>
              Or tag @claude in a comment and it fixes it for you.{" "}
              <button type="button" className="eon-buttonish eon-inline-link" onClick={() => setPlatform("tag")} style={{ color: c.brand }}>Set up @claude</button>
            </p>
          )}
          <p style={{ color: c.muted }}>
            Claude can read and edit prototypes, fix comments, and use the Eon Design pages. Everyone sees its edits live, and you can restore the last 30 versions.
          </p>
        </div>
      </div>
    </div>
  );
}

export function ConnectClaudeButton({ c, isAdmin = false }) {
  // Dev preview: ?connect-claude[=code|comments|tag] opens the dialog, for screenshots.
  const previewParam = import.meta.env.DEV ? new URLSearchParams(window.location.search).get("connect-claude") : null;
  const [open, setOpen] = useState(previewParam !== null);
  return (
    <>
      <button className="eon-buttonish eon-icon-button" type="button" onClick={() => setOpen(true)}
        aria-label="Connect Claude" title="Connect Claude"
        style={{ color: c.muted, boxShadow: "var(--shadow-surface)" }}>
        <Plug size={15} />
      </button>
      {/* Portaled: the footer can sit inside the phone nav drawer, whose
          transform would otherwise trap the fixed overlay at drawer width. */}
      {open && createPortal(
        <ConnectClaudeDialog c={c} isAdmin={isAdmin} initialPlatform={STEPS[previewParam] ? previewParam : "app"}
          onClose={() => setOpen(false)} />,
        document.body,
      )}
    </>
  );
}
