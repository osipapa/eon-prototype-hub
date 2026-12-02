import { useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { AlertCircle, Eye, EyeOff, Loader2 } from "lucide-react";
import { EonBlueprintTile } from "../components/EonGlyph";
import { useAuth } from "../lib/auth";
import "./routes.css";

function PasswordVisibilityIcon({ visible }) {
  return (
    <span className="route-visibility-icon" aria-hidden="true">
      <EyeOff className={`route-visibility-glyph ${visible ? "is-visible" : "is-hidden"}`} size={17} />
      <Eye className={`route-visibility-glyph ${visible ? "is-hidden" : "is-visible"}`} size={17} />
    </span>
  );
}

// The drafting sheet behind the card, in the loading screen's vocabulary: the
// page's axes, one dotted guide circle with its bounding square, ticks where
// the circle meets the axes, registration crosses at the square's corners and
// a measure. The small circle and the diagonal sit where the Eon mark's dot
// and cut would be if the guide circle were its ring. Decoration only.
const SHEET_R = 360;
const SHEET_DOT = [226, -249, 87];
function BlueprintSheet() {
  const R = SHEET_R;
  const [dx, dy, dr] = SHEET_DOT;
  return (
    <div className="auth-sheet-clip" aria-hidden="true">
      <svg className="auth-sheet" viewBox="-600 -450 1200 900">
        <path className="auth-sheet-line" d="M-3000 0H3000M0 -3000V3000M-241 224L330 -356" />
        <circle className="auth-sheet-dotted" r={R} />
        <path className="auth-sheet-dotted" d={`M${-R} ${-R}h${R * 2}v${R * 2}h${-R * 2}Z`} />
        <circle className="auth-sheet-dotted" cx={dx} cy={dy} r={dr} />
        <path className="auth-sheet-hair" d={[R, -R].map((x) => `M${x} -6V6M-6 ${x}H6`).join("")} />
        <path className="auth-sheet-hair" d={[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => `M${sx * (R + 20) - 7} ${sy * (R + 20)}h14M${sx * (R + 20)} ${sy * (R + 20) - 7}v14`).join("")} />
        <path className="auth-sheet-hair" d={`M${-R - 40} ${-R}V${R}M${-R - 47} ${-R}h14M${-R - 47} ${R}h14`} />
        <g transform={`rotate(-90 ${-R - 52} 0)`}>
          <text x={-R - 52} y="0" textAnchor="middle">⌀ {R * 2}</text>
        </g>
        <text x={dx + dr + 8} y={dy - dr + 4}>⌀ {dr * 2}</text>
      </svg>
    </div>
  );
}

export default function Login() {
  const { user, configured, signInWithPassword } = useAuth();
  const location = useLocation();
  const from = typeof location.state?.from === "string" && location.state.from.startsWith("/") ? location.state.from : "/";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  if (user) return <Navigate to={from === "/login" ? "/" : from} replace />;

  const submit = async (event) => {
    event.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const { error } = await signInWithPassword(email, password);
      if (error) {
        setErr(error.message === "Invalid login credentials" ? "That email and password don't match." : error.message);
      }
    } catch (error) {
      setErr(error.message || "We couldn't sign you in. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="route-shell auth-shell auth-shell--blueprint">
      <BlueprintSheet />
      <div className="auth-layout">
        <section className="route-card auth-card" aria-labelledby="login-title">
          <div className="auth-card-brand route-brand">
            <EonBlueprintTile size={44} />
            <span>Eon Design</span>
          </div>
          <div className="auth-card-heading">
            <h2 id="login-title">Welcome back</h2>
            <p>Sign in to open your team's shared design workspace.</p>
          </div>

          {!configured ? (
            <div className="route-state route-state--error" role="alert">
              <span className="route-state-icon"><AlertCircle size={18} /></span>
              <div>
                <strong>Workspace isn't configured</strong>
                <p>Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to the environment, then reload.</p>
              </div>
            </div>
          ) : (
            <form className="route-form auth-form" onSubmit={submit} noValidate={false}>
              <div className="route-field">
                <label htmlFor="login-email">Email address</label>
                <input id="login-email" className="route-input" type="email" required autoComplete="email"
                  inputMode="email" placeholder="you@company.com" value={email}
                  aria-describedby={err ? "login-error" : undefined}
                  onChange={(event) => setEmail(event.target.value)} />
              </div>

              <div className="route-field">
                <label htmlFor="login-password">Password</label>
                <div className="route-input-wrap">
                  <input id="login-password" className="route-input route-input--with-action"
                    type={showPassword ? "text" : "password"} required autoComplete="current-password"
                    placeholder="Enter your password" value={password}
                    aria-describedby={err ? "login-error" : undefined}
                    onChange={(event) => setPassword(event.target.value)} />
                  <button className="route-input-action route-pressable" type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}>
                    <PasswordVisibilityIcon visible={showPassword} />
                  </button>
                </div>
              </div>

              {err && (
                <div id="login-error" className="route-inline-error" role="alert">
                  <AlertCircle size={15} aria-hidden="true" />
                  <span>{err}</span>
                </div>
              )}

              <button className="route-button route-button--primary route-button--wide route-pressable" type="submit" disabled={busy}>
                {busy && <Loader2 className="route-spinner" size={17} aria-hidden="true" />}
                <span>{busy ? "Signing in…" : "Sign in"}</span>
              </button>
            </form>
          )}

          {configured && (
            <p className="auth-help">Need access? Ask a workspace admin to create your account.</p>
          )}
        </section>
      </div>
    </main>
  );
}
