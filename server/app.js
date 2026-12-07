import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { createSession, requireAuth, verifyPassword } from './auth.js';
import { HttpError } from './errors.js';
import { fileToDocument, sanitizeContent, MAX_UPLOAD_BYTES } from './importer.js';

const MAX_TITLE = 200;
const MAX_CONTENT_BYTES = 1024 * 1024; // 1 MB of HTML is plenty for this scope
const ROLES = ['viewer', 'editor'];
const RANK = { viewer: 1, editor: 2, owner: 3 };

function cleanTitle(raw) {
  if (typeof raw !== 'string') throw new HttpError(400, 'Title must be text.');
  const title = raw.trim().replace(/\s+/g, ' ');
  if (!title) throw new HttpError(400, 'Title cannot be empty.');
  if (title.length > MAX_TITLE) throw new HttpError(400, `Title must be ${MAX_TITLE} characters or fewer.`);
  return title;
}

function parseId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, 'Document not found.');
  return id;
}

export function createApp(db, { staticDir } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));

  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });
  const auth = requireAuth(db);

  const q = {
    userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    doc: db.prepare(`SELECT d.*, u.name AS owner_name, u.email AS owner_email, ub.name AS updated_by_name
                     FROM documents d JOIN users u ON u.id = d.owner_id
                     LEFT JOIN users ub ON ub.id = d.updated_by WHERE d.id = ?`),
    shareRole: db.prepare('SELECT role FROM document_shares WHERE document_id = ? AND user_id = ?'),
    owned: db.prepare(`SELECT id, title, updated_at, 'owner' AS role FROM documents
                       WHERE owner_id = ? ORDER BY updated_at DESC, id DESC`),
    shared: db.prepare(`SELECT d.id, d.title, d.updated_at, s.role, u.name AS owner_name
                        FROM document_shares s JOIN documents d ON d.id = s.document_id
                        JOIN users u ON u.id = d.owner_id
                        WHERE s.user_id = ? ORDER BY d.updated_at DESC, d.id DESC`),
    shares: db.prepare(`SELECT u.id AS user_id, u.name, u.email, s.role FROM document_shares s
                        JOIN users u ON u.id = s.user_id WHERE s.document_id = ? ORDER BY u.name`),
    insertDoc: db.prepare('INSERT INTO documents (title, content, owner_id, updated_by) VALUES (?, ?, ?, ?)'),
  };

  /** Returns { doc, role } or throws. Unknown/inaccessible docs are both 404 so IDs don't leak. */
  function access(docId, user, needed = 'viewer') {
    const doc = q.doc.get(docId);
    if (!doc) throw new HttpError(404, 'Document not found.');
    const role = doc.owner_id === user.id ? 'owner' : q.shareRole.get(docId, user.id)?.role;
    if (!role) throw new HttpError(404, 'Document not found.');
    if (RANK[role] < RANK[needed]) {
      throw new HttpError(403, needed === 'owner' ? 'Only the owner can do that.' : 'You have view-only access to this document.');
    }
    return { doc, role };
  }

  function present(doc, role) {
    return {
      id: doc.id,
      title: doc.title,
      content: doc.content,
      version: doc.version,
      role,
      owner: { id: doc.owner_id, name: doc.owner_name, email: doc.owner_email },
      createdAt: doc.created_at,
      updatedAt: doc.updated_at,
      updatedBy: doc.updated_by_name,
    };
  }

  // ---------- auth ----------
  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
      throw new HttpError(400, 'Email and password are required.');
    }
    const user = q.userByEmail.get(email.trim());
    if (!user || !verifyPassword(password, user.password_hash)) throw new HttpError(401, 'Incorrect email or password.');
    const token = createSession(db, user.id);
    res.json({ token, user: { id: user.id, email: user.email, name: user.name } });
  });

  app.post('/api/auth/logout', auth, (req, res) => {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(req.token);
    res.status(204).end();
  });

  app.get('/api/auth/me', auth, (req, res) => res.json({ user: req.user }));

  app.get('/api/users', auth, (req, res) => {
    res.json({ users: db.prepare('SELECT id, name, email FROM users WHERE id != ? ORDER BY name').all(req.user.id) });
  });

  // ---------- documents ----------
  app.get('/api/documents', auth, (req, res) => {
    res.json({ owned: q.owned.all(req.user.id), shared: q.shared.all(req.user.id) });
  });

  app.post('/api/documents', auth, (req, res) => {
    const title = req.body?.title === undefined ? 'Untitled document' : cleanTitle(req.body.title);
    const id = q.insertDoc.run(title, '', req.user.id, req.user.id).lastInsertRowid;
    res.status(201).json({ document: present(q.doc.get(id), 'owner') });
  });

  app.post('/api/documents/import', auth, (req, res, next) => {
    upload.single('file')(req, res, async (err) => {
      try {
        if (err?.code === 'LIMIT_FILE_SIZE') throw new HttpError(413, 'File is too large (max 2 MB).');
        if (err) throw new HttpError(400, 'Upload failed. Please try again.');
        if (!req.file) throw new HttpError(400, 'Choose a file to upload.');
        const { title, html } = await fileToDocument(req.file.originalname, req.file.buffer);
        const id = q.insertDoc.run(title, html, req.user.id, req.user.id).lastInsertRowid;
        res.status(201).json({ document: present(q.doc.get(id), 'owner') });
      } catch (e) {
        next(e);
      }
    });
  });

  app.get('/api/documents/:id', auth, (req, res) => {
    const { doc, role } = access(parseId(req.params.id), req.user);
    res.json({ document: present(doc, role) });
  });

  /**
   * Partial update. `baseVersion` implements optimistic concurrency: if someone
   * else saved since the client loaded the doc, we return 409 instead of silently
   * overwriting their work.
   */
  app.patch('/api/documents/:id', auth, (req, res) => {
    const id = parseId(req.params.id);
    const { doc } = access(id, req.user, 'editor');
    const { title, content, baseVersion } = req.body || {};
    if (title === undefined && content === undefined) throw new HttpError(400, 'Nothing to update.');
    if (!Number.isInteger(baseVersion)) throw new HttpError(400, 'baseVersion is required.');

    const next = {
      title: title === undefined ? doc.title : cleanTitle(title),
      content: doc.content,
    };
    if (content !== undefined) {
      if (typeof content !== 'string') throw new HttpError(400, 'Content must be HTML text.');
      if (Buffer.byteLength(content) > MAX_CONTENT_BYTES) throw new HttpError(413, 'Document is too large to save (max 1 MB).');
      next.content = sanitizeContent(content);
    }

    const result = db
      .prepare(`UPDATE documents SET title = ?, content = ?, version = version + 1,
                updated_at = datetime('now'), updated_by = ? WHERE id = ? AND version = ?`)
      .run(next.title, next.content, req.user.id, id, baseVersion);
    if (result.changes === 0) {
      const current = q.doc.get(id);
      throw new HttpError(409, `${current.updated_by_name || 'Someone'} saved a newer version of this document.`, {
        document: present(current, access(id, req.user).role),
      });
    }
    res.json({ document: present(q.doc.get(id), access(id, req.user).role) });
  });

  app.delete('/api/documents/:id', auth, (req, res) => {
    const id = parseId(req.params.id);
    access(id, req.user, 'owner');
    db.prepare('DELETE FROM documents WHERE id = ?').run(id);
    res.status(204).end();
  });

  // ---------- sharing ----------
  app.get('/api/documents/:id/shares', auth, (req, res) => {
    const id = parseId(req.params.id);
    access(id, req.user);
    res.json({ shares: q.shares.all(id) });
  });

  app.put('/api/documents/:id/shares', auth, (req, res) => {
    const id = parseId(req.params.id);
    const { doc } = access(id, req.user, 'owner');
    const { email, role = 'editor' } = req.body || {};
    if (typeof email !== 'string' || !email.trim()) throw new HttpError(400, 'Enter an email address to share with.');
    if (!ROLES.includes(role)) throw new HttpError(400, `Role must be one of: ${ROLES.join(', ')}.`);
    const target = q.userByEmail.get(email.trim());
    if (!target) throw new HttpError(404, `No user found with email ${email.trim()}.`);
    if (target.id === doc.owner_id) throw new HttpError(400, 'The owner already has full access.');
    db.prepare(`INSERT INTO document_shares (document_id, user_id, role) VALUES (?, ?, ?)
                ON CONFLICT(document_id, user_id) DO UPDATE SET role = excluded.role`).run(id, target.id, role);
    res.json({ shares: q.shares.all(id) });
  });

  app.delete('/api/documents/:id/shares/:userId', auth, (req, res) => {
    const id = parseId(req.params.id);
    access(id, req.user, 'owner');
    db.prepare('DELETE FROM document_shares WHERE document_id = ? AND user_id = ?').run(id, Number(req.params.userId));
    res.json({ shares: q.shares.all(id) });
  });

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found.')));

  // ---------- static frontend (production) ----------
  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get('/{*splat}', (_req, res) => res.sendFile(path.join(staticDir, 'index.html')));
  }

  // ---------- errors ----------
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on our side.' : err.message, ...err.extra });
  });

  return app;
}
