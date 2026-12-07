import { DatabaseSync } from 'node:sqlite'; // built into Node ≥22.13: no native build step
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from './auth.js';

export const SEED_PASSWORD = 'ajaia-demo';
export const SEED_USERS = [
  { email: 'alice@ajaia.test', name: 'Alice Owner' },
  { email: 'bob@ajaia.test', name: 'Bob Teammate' },
  { email: 'carol@ajaia.test', name: 'Carol Reviewer' },
];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS documents (
  id         INTEGER PRIMARY KEY,
  title      TEXT NOT NULL,
  content    TEXT NOT NULL DEFAULT '',
  owner_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version    INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by INTEGER REFERENCES users(id)
);
CREATE TABLE IF NOT EXISTS document_shares (
  document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('viewer', 'editor')),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (document_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_documents_owner ON documents(owner_id);
CREATE INDEX IF NOT EXISTS idx_shares_user ON document_shares(user_id);
`;

const WELCOME_HTML = `<h1>Welcome to Ajaia Docs</h1>
<p>This document is <strong>owned by Alice</strong> and <em>shared with Bob</em> as an editor.</p>
<h2>Try these</h2>
<ul>
  <li>Format text with <strong>bold</strong>, <em>italic</em> and <u>underline</u></li>
  <li>Use headings and lists from the toolbar</li>
  <li>Click <strong>Share</strong> to give Carol access</li>
</ul>
<ol><li>Edits autosave</li><li>Refresh the page and everything is still here</li></ol>`;

export function openDb(file = process.env.DB_PATH || path.resolve('data/ajaia.db')) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  seed(db);
  return db;
}

/** Idempotent: only seeds an empty database, so restarts never duplicate data. */
function seed(db) {
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (count > 0) return;
  const insertUser = db.prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)');
  db.exec('BEGIN');
  try {
    const ids = SEED_USERS.map((u) => insertUser.run(u.email, u.name, hashPassword(SEED_PASSWORD)).lastInsertRowid);
    const docId = db
      .prepare('INSERT INTO documents (title, content, owner_id, updated_by) VALUES (?, ?, ?, ?)')
      .run('Welcome to Ajaia Docs', WELCOME_HTML, ids[0], ids[0]).lastInsertRowid;
    db.prepare('INSERT INTO document_shares (document_id, user_id, role) VALUES (?, ?, ?)').run(docId, ids[1], 'editor');
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
