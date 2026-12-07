import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { openDb, SEED_PASSWORD } from '../db.js';
import { createApp } from '../app.js';

let app;

async function login(email) {
  const res = await request(app).post('/api/auth/login').send({ email, password: SEED_PASSWORD }).expect(200);
  return { Authorization: `Bearer ${res.body.token}` };
}

beforeEach(() => {
  app = createApp(openDb(':memory:'));
});

test('rejects unauthenticated requests and bad credentials', async () => {
  await request(app).get('/api/documents').expect(401);
  const res = await request(app).post('/api/auth/login').send({ email: 'alice@ajaia.test', password: 'nope' }).expect(401);
  assert.match(res.body.error, /incorrect/i);
});

test('create, rename, edit and reopen a document with formatting preserved', async () => {
  const alice = await login('alice@ajaia.test');
  const created = await request(app).post('/api/documents').set(alice).send({}).expect(201);
  const { id, version } = created.body.document;
  assert.equal(created.body.document.title, 'Untitled document');

  const html = '<h2>Plan</h2><p><strong>Bold</strong> <em>it</em> <u>u</u></p><ul><li>one</li></ul>';
  await request(app).patch(`/api/documents/${id}`).set(alice)
    .send({ title: '  Q1   Plan ', content: html, baseVersion: version }).expect(200);

  const reopened = await request(app).get(`/api/documents/${id}`).set(alice).expect(200);
  assert.equal(reopened.body.document.title, 'Q1 Plan');
  assert.equal(reopened.body.document.content, html);
  assert.equal(reopened.body.document.version, version + 1);
});

test('strips unsafe HTML on save', async () => {
  const alice = await login('alice@ajaia.test');
  const { body } = await request(app).post('/api/documents').set(alice).send({ title: 'x' });
  const res = await request(app).patch(`/api/documents/${body.document.id}`).set(alice)
    .send({ content: '<p onclick="x()">hi<script>alert(1)</script></p>', baseVersion: 1 }).expect(200);
  assert.equal(res.body.document.content, '<p>hi</p>');
});

test('stale saves get 409 instead of silently overwriting', async () => {
  const alice = await login('alice@ajaia.test');
  const { body } = await request(app).post('/api/documents').set(alice).send({ title: 'x' });
  const id = body.document.id;
  await request(app).patch(`/api/documents/${id}`).set(alice).send({ content: '<p>first</p>', baseVersion: 1 }).expect(200);
  const conflict = await request(app).patch(`/api/documents/${id}`).set(alice)
    .send({ content: '<p>stale</p>', baseVersion: 1 }).expect(409);
  assert.equal(conflict.body.document.content, '<p>first</p>');
});

test('sharing: owner grants access, roles are enforced, owned vs shared lists differ', async () => {
  const alice = await login('alice@ajaia.test');
  const bob = await login('bob@ajaia.test');
  const carol = await login('carol@ajaia.test');
  const { body } = await request(app).post('/api/documents').set(alice).send({ title: 'Roadmap' });
  const id = body.document.id;

  // Not shared yet: Carol cannot see it (404, so existence doesn't leak)
  await request(app).get(`/api/documents/${id}`).set(carol).expect(404);

  // Non-owners cannot share
  await request(app).put(`/api/documents/${id}/shares`).set(bob).send({ email: 'carol@ajaia.test' }).expect(404);

  // Owner shares: Carol as viewer
  await request(app).put(`/api/documents/${id}/shares`).set(alice).send({ email: 'carol@ajaia.test', role: 'viewer' }).expect(200);
  const carolView = await request(app).get(`/api/documents/${id}`).set(carol).expect(200);
  assert.equal(carolView.body.document.role, 'viewer');
  await request(app).patch(`/api/documents/${id}`).set(carol).send({ content: '<p>x</p>', baseVersion: 1 }).expect(403);

  // Carol's list shows it under "shared", not "owned"
  const lists = await request(app).get('/api/documents').set(carol).expect(200);
  assert.ok(lists.body.shared.some((d) => d.id === id && d.owner_name === 'Alice Owner'));
  assert.ok(!lists.body.owned.some((d) => d.id === id));

  // Upgrade to editor, then Carol can edit but still not delete
  await request(app).put(`/api/documents/${id}/shares`).set(alice).send({ email: 'carol@ajaia.test', role: 'editor' }).expect(200);
  await request(app).patch(`/api/documents/${id}`).set(carol).send({ content: '<p>edit</p>', baseVersion: 1 }).expect(200);
  await request(app).delete(`/api/documents/${id}`).set(carol).expect(403);

  // Revoke
  const users = await request(app).get('/api/users').set(alice).expect(200);
  const carolId = users.body.users.find((u) => u.email === 'carol@ajaia.test').id;
  await request(app).delete(`/api/documents/${id}/shares/${carolId}`).set(alice).expect(200);
  await request(app).get(`/api/documents/${id}`).set(carol).expect(404);
});

test('share validation: unknown user, bad role, owner self-share', async () => {
  const alice = await login('alice@ajaia.test');
  const { body } = await request(app).post('/api/documents').set(alice).send({ title: 'x' });
  const url = `/api/documents/${body.document.id}/shares`;
  await request(app).put(url).set(alice).send({ email: 'ghost@ajaia.test' }).expect(404);
  await request(app).put(url).set(alice).send({ email: 'bob@ajaia.test', role: 'admin' }).expect(400);
  await request(app).put(url).set(alice).send({ email: 'alice@ajaia.test' }).expect(400);
});

test('import: markdown becomes a formatted, owned document; unsupported types are rejected', async () => {
  const alice = await login('alice@ajaia.test');
  const md = '# Launch notes\n\nSome **bold** text.\n\n- a\n- b\n';
  const res = await request(app).post('/api/documents/import').set(alice)
    .attach('file', Buffer.from(md), 'launch-notes.md').expect(201);
  assert.equal(res.body.document.title, 'launch-notes');
  assert.equal(res.body.document.role, 'owner');
  assert.match(res.body.document.content, /<h1>Launch notes<\/h1>/);
  assert.match(res.body.document.content, /<strong>bold<\/strong>/);
  assert.match(res.body.document.content, /<ul>/);

  const txt = await request(app).post('/api/documents/import').set(alice)
    .attach('file', Buffer.from('line <one>\n\npara two'), 'notes.txt').expect(201);
  assert.equal(txt.body.document.content, '<p>line &lt;one&gt;</p><p>para two</p>');

  const bad = await request(app).post('/api/documents/import').set(alice)
    .attach('file', Buffer.from('x'), 'photo.png').expect(400);
  assert.match(bad.body.error, /Unsupported file type/);

  await request(app).post('/api/documents/import').set(alice)
    .attach('file', Buffer.alloc(0), 'empty.txt').expect(400);
});

test('seed data demonstrates sharing out of the box', async () => {
  const bob = await login('bob@ajaia.test');
  const { body } = await request(app).get('/api/documents').set(bob).expect(200);
  assert.equal(body.shared.length, 1);
  assert.equal(body.shared[0].role, 'editor');
});

test('import: .docx keeps headings, bold/italic and lists', async () => {
  const fs = await import('node:fs');
  const alice = await login('alice@ajaia.test');
  const buf = fs.readFileSync(new URL('./fixtures/sample.docx', import.meta.url));
  const res = await request(app).post('/api/documents/import').set(alice).attach('file', buf, 'Ops Review.docx').expect(201);
  const html = res.body.document.content;
  assert.equal(res.body.document.title, 'Ops Review');
  assert.match(html, /<h1>Quarterly Ops Review<\/h1>/);
  assert.match(html, /<strong>on time<\/strong>/);
  assert.match(html, /<em>97%<\/em>/);
  assert.match(html, /<ul><li>Automate dock scheduling<\/li>/);
});
