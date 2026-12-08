# Contributing — connect and push from your own Claude Code session

This is a shared team hub. Everyone works against the **same** Supabase backend
(the same prototypes, media, and accounts), and the site auto-deploys to GitHub
Pages when changes land on `main`. Here's how to get connected and ship a change.

Live app: **https://osipapa.github.io/eon-prototype-hub/**
Repo: **https://github.com/osipapa/eon-prototype-hub**

## 1. Get access (one-time, from an admin)

Ask a current admin for two things:

- **A hub account** — an admin creates it for you at the app's `/admin` page
  (Add account → your email + a password). There is no self-signup. You'll use
  that email + password to sign in to the live app and your local copy.
- **Repo write access** — the repo owner adds you as a collaborator at
  `https://github.com/osipapa/eon-prototype-hub/settings/access`. (No access?
  You can still fork the repo and open pull requests instead — see step 5.)

## 2. Clone and open in Claude Code

```bash
git clone https://github.com/osipapa/eon-prototype-hub.git
cd eon-prototype-hub
claude            # or open the folder in the Claude Code app / IDE extension
```

Claude Code reads `CLAUDE.md` (project overview) and this file automatically.

## 3. One-command setup

```bash
npm run setup
```

This writes a `.env` pointed at the shared Supabase backend and installs
dependencies. The only Supabase value in the client is the **public anon key**
(it already ships in the deployed bundle and is protected by row-level security),
so there's no secret to request — the script has what it needs.

## 4. Run it

```bash
npm run dev      # → http://localhost:5173/eon-prototype-hub/
```

Sign in with the email + password your admin created. You'll see the same
prototypes as everyone else; edits you make (comments, links, uploaded HTML, media)
save to Supabase and appear live for teammates via realtime.

## 5. Make a change and push it

The site deploys from `main`, so don't commit straight to it. Branch, push, PR:

```bash
git checkout -b your-name/short-description
# ...make changes (or let Claude Code make them)...
git add -A
git commit -m "Describe the change"
git push -u origin your-name/short-description
gh pr create --fill      # opens a pull request
```

When the PR merges to `main`, the GitHub Actions workflow
(`.github/workflows/deploy.yml`) builds and redeploys the live site
automatically — usually within a minute or two.

**Forking instead of collaborator access:** `gh repo fork --clone`, push to your
fork, then `gh pr create` against `osipapa/eon-prototype-hub`.

## Connect your Claude to the hub

Use your own Claude app, claude.ai, or Claude Code to read and edit prototypes as you.
Open **Connect Claude** (the plug in the sidebar footer) for the URL and steps:

- **Claude app or claude.ai:** Settings → Connectors → Add custom connector →
  `https://ytysycblrxehxebgctbk.supabase.co/functions/v1/hub-mcp` → Connect →
  sign in with your hub account → Allow.
- **Claude Code:** `claude mcp add --transport http eon-hub https://ytysycblrxehxebgctbk.supabase.co/functions/v1/hub-mcp`,
  then `/mcp` → eon-hub → sign in.

Tools: `list_prototypes`, `read_prototype`, `search_prototype`, `edit_prototype`
(exact-text replace, safe alongside a teammate's edits), `multi_edit_prototype`
(many replacements in order, saved as one version), `write_prototype`
(whole file, rejected if someone saved since your `base_version`),
`list_revisions`, `restore_revision`, `create_prototype`, `get_states` /
`set_states` (State options), `check_prototype` (the file against the setup
guide), `preview_links` (hub links per state, theme, and screen size),
`list_comments` (feedback with what each pin points at) / `update_comments`
(⏳ while working, ✅ when done, replies), `upload_media` / `extract_media` (media
library files used as `{{key}}`), the `kb_*` knowledge base tools, and `whoami`. Every save returns the HTML's
SHA-256, the same value as `shasum -a 256` on a local copy.
The server is `supabase/functions/hub-mcp` (deploy with `verify_jwt: false`).

**Fix comments with your own Claude** (anyone): once connected, ask "Use Eon Hub to fix
the open comments on <prototype>". Claude marks each ⏳, makes the change, then ✅ with a
reply; people resolve after checking. Connect Claude → Comments walks through it.

**@claude in a comment** (anyone) starts the tagger's own Claude cloud task, so it runs
on their Claude plan and edits as them, one session per person per prototype. Each person
sets it up once in Connect Claude → @claude. They send Claude the setup message
(`SETUP_MESSAGE` in `src/lib/claudeConnect.js`), which creates a scheduled task with the
same instructions (`TASK_INSTRUCTIONS`) and Eon Hub as its only connector, then paste the
task's fire URL and API token into the hub. `supabase/functions/claude-tag` keeps the token
sealed (AES-GCM, key `CLAUDE_TASK_KEY`, bound to the person) in `claude_tasks`, a table only
that function can read. The original task (`CLAUDE_ROUTINE_ID` / `CLAUDE_ROUTINE_TOKEN`) runs
only for its owner, `CLAUDE_ROUTINE_OWNER` (a profile id), or for admins until that is set.
It never runs for members.

## Connect Figma (Comparison → Inspect)

Each person connects their own Figma account from the Comparison view, so the hub
reads files with their own Figma permissions. `supabase/functions/figma` keeps their
tokens sealed (AES-GCM, key `FIGMA_TOKEN_KEY`, bound to the person) in
`figma_connections`, a table only that function can read. With a connection, a frame
link is rendered at its real size (so both sides share a scale) and its layers are
saved for Inspect: fills, strokes, and text with their style names, the component,
and a flag on colors that use no style or variable. Variable names need Figma's
Enterprise plan; on other plans Inspect shows "Variable" for a bound color.

One-time setup (an admin):

1. Run `supabase/migrations/20261209_figma_connections.sql` in the SQL editor.
2. At https://www.figma.com/developers/apps create an app associated with the Eon team.
   Redirect URL: `https://<project-ref>.supabase.co/functions/v1/figma`. Scopes:
   `current_user:read`, `file_content:read`. Publish it as a **private** app (no
   Figma review).
3. Set the function's secrets: `FIGMA_CLIENT_ID`, `FIGMA_CLIENT_SECRET`, and
   `FIGMA_TOKEN_KEY` (`openssl rand -base64 32`). Optional `HUB_ORIGINS`: the hub's
   origins, comma-separated (default `https://osipapa.github.io,http://localhost:5173`).
4. Deploy with JWT verification off (Figma's redirect has no hub session; the function
   checks it on every POST): `npx supabase functions deploy figma --no-verify-jwt`.

Until then the Comparison view works as before, without Connect Figma.

## Guardrails

- Only the **public anon key** belongs in the client. Never add the Supabase
  `service_role` key or any private token to the repo or `.env`. `.env` is
  gitignored regardless.
- All data access is enforced by row-level security (RLS). Don't disable it.
  Test with a **member** account, not just an admin, when changing access rules.
- Keep the Eon palette in `src/index.css` and DM Sans as the app font.
- Schema and edge functions live in `supabase/`. Changing the database means
  updating `supabase/schema.sql` and applying it to the shared project — coordinate
  with an admin before running migrations against shared data.

## Where things live

- `src/routes/` — Login, Hub, Admin pages
- `src/features/hub/PrototypeHub.jsx` — the main hub UI (canvas, controls, links)
- `src/features/hub/prototypes.js` — built-in prototype builders, palette, render
- `src/lib/` — Supabase client, auth context, data access helpers
- `supabase/schema.sql` — tables, RLS, triggers; `supabase/functions/` — edge functions
