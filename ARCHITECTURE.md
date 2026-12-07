# Architecture note

## Shape of the system

```
Browser (React + TipTap)  ──JSON/HTTPS──▶  Express API  ──▶  SQLite (node:sqlite, built in)
        │  autosave (debounced PATCH + baseVersion)          users · sessions · documents · document_shares
        │  poll GET every 5 s when the editor is clean
        └─ multipart upload ─▶ /api/documents/import ─▶ mammoth (.docx) / marked (.md) / text → sanitize-html
```

One Node process serves both the API and the built front end. That means one deploy and one URL, with no
CORS to configure.

## What I prioritized, and why

1. **The editing loop has to feel trustworthy.** A doc editor fails if people lose work. So I put depth
   into the save pipeline rather than into extra features:
   - Saves are debounced and **serialized**: there's never more than one PATCH in flight, and edits made
     while a save is running are queued.
   - Each save sends `baseVersion`. The server updates only `WHERE version = ?`. A stale write gets a
     **409** carrying the newer document, and the UI asks the user what to do (load theirs / keep mine).
     This is optimistic concurrency: cheap, honest about conflicts, and correct for a small team.
   - A visible save status, a *Retry* button on failure, and a `beforeunload` guard while unsaved.
2. **Access control is enforced on the server, in one place.** `access(docId, user, neededRole)` is the
   only path to a document. Owner > editor > viewer. A document you can't access returns **404, not
   403**, so IDs don't leak whether a doc exists. Only the owner can share, change roles or delete.
3. **Stored content is always safe and always renders.** Everything that reaches the database, whether
   typed or imported, goes through one sanitizer allowlist. That list contains exactly the tags the editor
   supports, so it blocks XSS and guarantees imported content round-trips through the editor.
4. **Reviewers can test sharing in 30 seconds.** Seeded users, one-click demo logins, and a seeded doc
   that is already shared.

## Key decisions and tradeoffs

| Decision | Why | Tradeoff accepted |
|---|---|---|
| **TipTap (ProseMirror)** for the editor | Mature schema-based rich text. Formatting and keyboard shortcuts work out of the box, so my time went into the product, not `contenteditable` bugs. | A ~215 KB gzipped bundle. Fine for an internal tool. |
| **Store HTML**, not ProseMirror JSON | Imports produce HTML, HTML is human-readable in the DB, and it's easy to export later. | Needs sanitization (done). JSON would be more precise for future features like comments anchored to positions. |
| **SQLite** via Node's built-in `node:sqlite` | Zero setup and **no native build step** (so `npm install` works the same on Windows, macOS, Linux and Render), real SQL constraints (FKs, CHECK on roles, unique shares), synchronous and simple. | A single writer. Free hosting has an ephemeral disk, so the demo re-seeds on restart (documented). Postgres is a contained change behind `db.js`. |
| **Mock auth**: seeded users, scrypt-hashed passwords, random bearer tokens in a `sessions` table | Shows a real auth boundary without building sign-up and password reset. | No registration, no session expiry, token in `localStorage`. With more time I'd use httpOnly cookies and expiry. |
| **Optimistic locking + 5 s polling** instead of real-time CRDT (Yjs/WebSockets) | Real co-editing is a project in itself. Versioning gives correctness, and polling gives "I can see Bob's edit" with no extra infrastructure. | Two people typing at once get a conflict prompt rather than a live merge. |
| **Import creates a new document** rather than attaching a file | It's the most useful upload behavior for a doc editor, and it reuses the whole editing and sharing flow. | No binary attachments or images. Tables and images inside .docx are dropped (the editor schema has neither). |
| **Viewer/editor roles** (the optional stretch) | Small to add once access checks are centralized, and it's the first thing a real team asks for. | No per-document link sharing or groups. |

## Intentionally deprioritized

Real-time co-editing and cursors, comments, version history, export, images and tables, sign-up and
password reset, document search, pagination of the doc list, mobile-optimized toolbar, rate limiting.

## What's next (another 2–4 hours)

1. **Version history:** a `document_versions` table written on each save, plus a "restore" panel. The
   `version` column is already there.
2. **Export to Markdown and PDF** (turndown for Markdown, print stylesheet for PDF).
3. **httpOnly-cookie sessions with expiry**, plus basic rate limiting on login.
4. **Postgres** (Neon or Supabase free tier) so the hosted demo keeps data across restarts.
5. **Presence indicator** ("Bob is viewing") using a heartbeat on the existing poll.
