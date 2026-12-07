# Submission — Ajaia Docs (Sri Harshitha)

## Links

- **Live app:** https://ajaia-docs-xr22.onrender.com
- **Walkthrough video:** _<paste YouTube/Loom URL>_ (also in `VIDEO_URL.txt`)
- **Source:** this folder (Google Drive) · https://github.com/HruthikKumarRudravaram/Ajaia_Docs

## Test accounts (password for all: `ajaia-demo`)

| User | Email | Starting state |
|---|---|---|
| Alice | alice@ajaia.test | Owns "Welcome to Ajaia Docs" |
| Bob | bob@ajaia.test | Editor on Alice's welcome doc |
| Carol | carol@ajaia.test | No access (use to test sharing) |

The login page has one-click buttons for each account. Sample files for import are in `samples/`.

> The free hosting tier re-seeds the demo data after ~15 min idle. Data persists across refreshes and
> logins while the instance is running.

## What's included

| Path | Contents |
|---|---|
| `README.md` | Overview, features, local setup/run, tests, deployment |
| `ARCHITECTURE.md` | Architecture, priorities, tradeoffs, what's next |
| `AI_WORKFLOW.md` | AI tools used, where they helped, what was changed or rejected, verification |
| `SUBMISSION.md` | This file |
| `VIDEO_URL.txt` | Walkthrough video link |
| `server/` | Express + SQLite API (`app.js`, `db.js`, `auth.js`, `importer.js`) |
| `server/test/` | Automated API tests (9) and a `.docx` fixture |
| `client/` | React + TipTap front end (Vite) |
| `e2e/smoke.py` | Optional Playwright browser test of the main flows |
| `samples/` | `.md`, `.txt`, `.docx` files to try the importer |
| `docs/screenshots/` | Screenshots of each main screen |
| `render.yaml`, `Dockerfile` | Deployment config (Render blueprint; portable container) |
| `package.json`, `package-lock.json` | Dependencies and scripts (`npm run dev`, `npm test`, `npm start`) |

`node_modules/` and build output are excluded. Run `npm install` first.

## Status

**Working end to end**
- Create, rename, edit, autosave, reopen and delete documents. Formatting persists across refresh.
- Rich text: bold, italic, underline, strikethrough, H1–H3, bulleted and numbered lists, quote,
  undo/redo.
- Import .txt / .md / .docx (≤ 2 MB) as a new editable document. Unsupported types are rejected with a
  message.
- Sharing by email with **Can edit / Can view** roles (stretch). Owner can change or revoke access.
  **My documents** and **Shared with me** are listed separately. Viewers get read-only.
- Conflict-safe saving (version check → 409 → user chooses). Collaborators' edits appear within ~5 s.
- 9 automated API tests and a browser end-to-end smoke test.

**Intentionally not built**
Real-time co-editing and cursors, comments, version history, export, images and tables, sign-up and
password reset.

**Known limitations**
- Mocked auth (seeded users, bearer token in localStorage, no expiry).
- Images and tables inside .docx files are dropped on import.
- Hosted demo storage is ephemeral (see note above).

**Next 2–4 hours**
Version history (the `version` column already exists) → Markdown/PDF export → httpOnly-cookie sessions
with expiry → Postgres for durable hosted data → "who's viewing" presence.
