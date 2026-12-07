# AI-native workflow note

## Tools used

- **Claude (Anthropic), in an agentic coding session with a shell and a headless browser.** It wrote the
  first implementation of the backend, front end, tests and docs from the assignment brief, ran the
  tests and the browser checks, and fixed what they caught.
- **Playwright** (driven by the AI) to exercise the real UI and capture screenshots.

## Where AI materially sped things up

- **Scaffolding and boilerplate:** Express routes, the SQLite schema, the React pages and CSS. This went
  from hours of typing to minutes, which left the timebox for the parts that need judgment (save
  pipeline, access rules, scope cuts).
- **Library-specific detail:** TipTap v3's API (`useEditorState`, StarterKit now bundling Underline and
  Link), mammoth for .docx, and Express 5's new wildcard route syntax.
- **Test and fixture generation:** the API test suite, a real `.docx` fixture produced with python-docx,
  and a browser smoke test that ran every main flow, including two users editing the same doc.

## What was changed or rejected

These came from AI-generated code that *ran* but was wrong. Each was caught by a test or by tracing
behavior, not by reading the code:

1. **Opening a document silently saved it.** TipTap's `setEditable()` emits an update event by default,
   so merely opening a doc marked it dirty and autosaved it, bumping the version. When Alice opened a doc
   Bob was editing, Bob got a false "conflict". The Playwright two-user test failed. A request trace
   showed a title-only save carrying `"content":"<p></p>"`. Fix: `setEditable(x, false)`. This kind of
   bug is invisible to unit tests and only shows up with two real users.
2. **A stale closure in autosave.** The editor's `onUpdate` callback is created once, so it captured the
   first-render `save()`, when the editor was still null. Reworked to call the save function through a
   ref.
3. **A circular import** (`main.jsx` ↔ pages via the auth context). Moved auth into its own module.
4. **Replaced the SQLite driver.** The first version used `better-sqlite3`. A clean-install check
   (`npm ci` in an empty folder, as the host would do) showed it compiles native code at install time.
   That passed locally only because of a warm cache, and it would break for any reviewer on Windows
   without C++ build tools. Switched to Node's built-in `node:sqlite`: same SQL, zero native
   dependencies.
5. **Dependency hygiene:** removed two TipTap packages that were installed but unused, and declared
   `@tiptap/extensions` explicitly instead of relying on a transitive install.
6. **Rejected scope:** real-time CRDT co-editing (Yjs + WebSockets) was the "obvious" Google Docs move.
   I rejected it for optimistic locking plus polling, because it would have consumed the timebox and
   added infrastructure the free deploy can't hold reliably. See ARCHITECTURE.md.

## My own review on the live deployment

- **Tested with two real browsers** (Alice in a normal window, Carol in incognito) on the Render deployment: a shared editor typing, the owner seeing the change within about 5 s, and downgrading Carol from editor to viewer, which removed her toolbar without a page refresh.
- **Found a UI bug during that review:** the green "saved" checkmark was showing next to "View only" for viewers. Fixed so the status reads cleanly for read-only users.
- **Deployment tradeoff:** chose the Render free tier (no card, reviewers can test immediately) and accepted that its storage resets after idle, instead of adding a paid database. This is documented in the README so reviewers are not surprised.

## How correctness and quality were verified

- **API tests** (`npm test`, 9 tests): auth, CRUD round-trip with formatting preserved, XSS sanitization,
  409 conflicts, the full share lifecycle and role enforcement, and import for all three file types plus
  rejection paths.
- **Browser end-to-end** (`e2e/smoke.py`): typed formatting via toolbar and shortcuts, reloaded and
  checked the HTML, shared with a viewer and confirmed the editor was not editable with the toolbar
  hidden, imported .md and .docx, rejected a .png, and confirmed Bob's edit appears in Alice's open tab.
  It also fails on any browser console error.
- **UX review** of the screenshots at each step (`docs/screenshots/`). Checked status text, empty states,
  error messages and the owned vs. shared distinction.
- **Rule I followed:** no AI output was accepted on "looks right". Each feature had to pass a check
  that exercised it end to end.
