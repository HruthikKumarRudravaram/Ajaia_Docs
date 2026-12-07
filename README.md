# Ajaia Docs — a lightweight collaborative document editor

A small full-stack document editor inspired by Google Docs. You can create, format, rename and reopen
documents, import `.txt` / `.md` / `.docx` files as new editable documents, and share documents with
teammates as **editors** or **viewers**. Everything is stored in SQLite.

**Live demo:** https://ajaia-docs-xr22.onrender.com (see [Deploying](#deploying))

## Demo accounts

All seeded users share the password **`ajaia-demo`**. The login page also has one-click buttons for each.

| User  | Email              | Starting state                                       |
|-------|--------------------|------------------------------------------------------|
| Alice | `alice@ajaia.test` | Owns "Welcome to Ajaia Docs"                          |
| Bob   | `bob@ajaia.test`   | Has **editor** access to Alice's welcome doc          |
| Carol | `carol@ajaia.test` | No access to anything (use her to test sharing)       |

**Fastest way to review sharing:** sign in as Alice and open the welcome doc. Click **Share**, then add
`carol@ajaia.test` as *Can view*. Open a private window, sign in as Carol, and open **Shared with me**.
The doc is listed there and opens read-only.

## Features

| Area | What works |
|------|------------|
| Documents | Create, rename (click the title), edit, delete (owner only), reopen. Changes autosave about 0.8 s after you stop typing, and a status indicator shows *Unsaved → Saving → All changes saved*. |
| Formatting | Bold, italic, underline, strikethrough, Heading 1–3, bulleted and numbered lists, quote, clear formatting, undo/redo, standard keyboard shortcuts. |
| File import | Upload **.txt, .md/.markdown or .docx (max 2 MB)** from the home page. Each upload becomes a new editable document you own. Headings, bold/italic and lists carry over. Other file types are rejected with a clear message. |
| Sharing | The owner grants access by email as **Can edit** or **Can view**, and can change the role or remove access. The home page separates **My documents** from **Shared with me**. Viewers get a read-only editor with no toolbar. |
| Collaboration safety | Every save carries the version it was based on. If someone else saved first, you get a conflict banner (*Load their version* / *Keep mine*) instead of silently losing work. When you have no unsaved changes, other people's edits appear within about 5 s. |
| Persistence | SQLite. Content is stored as sanitized HTML, so formatting survives refresh and re-login. |

## Running locally

Requirements: **Node 22.13+** (uses the built-in `node:sqlite`, so there are no native modules to compile). No paid services or API keys.

```bash
npm install
npm run dev          # API on :3001 and Vite on :5173 (open http://localhost:5173)
```

Production-style (single server):

```bash
npm run build        # builds the React app into client/dist
npm start            # serves API + app on http://localhost:3001
```

The database is created at `data/ajaia.db` and seeded on first start. Delete that file to reset the demo.
Set `DB_PATH` to put it somewhere else, and `PORT` to change the port.

## Tests

```bash
npm test             # 9 API tests (node:test + supertest, in-memory SQLite)
```

The tests cover auth, create → rename → edit → reopen with formatting preserved, HTML sanitization,
conflict detection (409), the full sharing lifecycle (no access → viewer can't edit → editor can edit
but can't delete → revoke), share validation, and `.md` / `.txt` / `.docx` import, including rejected
file types.

An optional browser smoke test drives the real UI with Playwright. It covers login, formatting, reload
persistence, sharing, import, the viewer view, and a live update between two users. It also captures the
screenshots in `docs/screenshots/`.

```bash
pip install playwright && python -m playwright install chromium
npm run build && npm start          # in one terminal
npm run test:e2e                    # in another
```

## Deploying

**Render (free, used for the live demo):** push this folder to a GitHub repo. In Render, choose
**New → Blueprint** and pick the repo. `render.yaml` sets up the build (`npm ci && npm run build`), the
start command (`npm start`) and the health check (`/api/health`).

> ⚠️ Render's free tier has no persistent disk. Data lasts while the instance is running, and the demo
> re-seeds itself when the instance restarts (after about 15 min idle, or on redeploy). Persistence
> across refreshes and sessions works normally while it's up. For durable hosting, use the `Dockerfile`
> on any host with a volume mounted at `/data`.

## Project layout

```
server/            Express API
  app.js           routes, access control, validation (createApp(db) so tests use in-memory DB)
  db.js            schema + idempotent seed
  auth.js          scrypt password hashing, bearer-token sessions
  importer.js      .txt/.md/.docx → sanitized HTML
  test/            API tests + .docx fixture
client/src/        React + TipTap front end
  pages/           Login, DocList, Editor (autosave / conflict / polling logic)
  components/      Header, Toolbar, ShareDialog
samples/           Files to try the importer with
e2e/smoke.py       Optional Playwright browser test
docs/screenshots/  UI screenshots
```

More detail: [ARCHITECTURE.md](ARCHITECTURE.md) · [AI_WORKFLOW.md](AI_WORKFLOW.md) · [SUBMISSION.md](SUBMISSION.md)
