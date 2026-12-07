const express = require('express');
const Database = require('better-sqlite3');
const multer = require('multer');
const mammoth = require('mammoth');
const { marked } = require('marked');
const sanitizeHtml = require('sanitize-html');
const path = require('path');

const SEED_USERS = [
  ['alice@example.com', 'Alice'],
  ['bob@example.com', 'Bob'],
  ['carol@example.com', 'Carol'],
];
const ALLOWED_UPLOADS = ['.txt', '.md', '.docx'];
const MAX_UPLOAD = 2 * 1024 * 1024;

const clean = (html) =>
  sanitizeHtml(html || '', {
    allowedTags: ['h1', 'h2', 'h3', 'p', 'div', 'br', 'b', 'strong', 'i', 'em', 'u',
      'ul', 'ol', 'li', 'blockquote', 'span'],
    allowedAttributes: {},
  });
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function createApp(dbFile = process.env.DB_FILE || path.join(__dirname, 'data.db')) {
  const db = new Database(dbFile);
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS docs(
      id INTEGER PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL DEFAULT '',
      owner_id INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS shares(
      doc_id INTEGER NOT NULL REFERENCES docs(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      role TEXT NOT NULL CHECK(role IN ('view','edit')),
      PRIMARY KEY(doc_id, user_id));
  `);
  const ins = db.prepare('INSERT OR IGNORE INTO users(email,name) VALUES (?,?)');
  SEED_USERS.forEach((u) => ins.run(...u));

  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use(express.static(path.join(__dirname, 'public')));

  // --- mock auth: signed-in user id kept in a cookie (demo only, documented) ---
  app.use((req, res, next) => {
    const m = /(?:^|;\s*)uid=(\d+)/.exec(req.headers.cookie || '');
    req.user = m ? db.prepare('SELECT * FROM users WHERE id=?').get(+m[1]) : null;
    next();
  });
  const need = (req, res, next) => (req.user ? next() : res.status(401).json({ error: 'Not signed in' }));

  const access = (doc, uid) => {
    if (!doc) return null;
    if (doc.owner_id === uid) return 'owner';
    const s = db.prepare('SELECT role FROM shares WHERE doc_id=? AND user_id=?').get(doc.id, uid);
    return s ? s.role : null;
  };
  const load = (req, res, minRole) => {
    const doc = db.prepare('SELECT * FROM docs WHERE id=?').get(+req.params.id);
    const role = access(doc, req.user.id);
    if (!doc || !role) { res.status(404).json({ error: 'Document not found' }); return null; }
    const rank = { view: 1, edit: 2, owner: 3 };
    if (rank[role] < rank[minRole]) { res.status(403).json({ error: 'You do not have permission to do that' }); return null; }
    return { doc, role };
  };
  const validTitle = (t) => typeof t === 'string' && t.trim().length > 0 && t.length <= 200;

  app.get('/api/users', (req, res) => res.json(db.prepare('SELECT id,email,name FROM users').all()));
  app.get('/api/me', (req, res) => res.json(req.user));
  app.post('/api/login', (req, res) => {
    const u = db.prepare('SELECT * FROM users WHERE email=?').get(String(req.body.email || '').toLowerCase());
    if (!u) return res.status(400).json({ error: 'Unknown user. Use one of the seeded accounts.' });
    res.setHeader('Set-Cookie', `uid=${u.id}; Path=/; HttpOnly; SameSite=Lax`);
    res.json(u);
  });
  app.post('/api/logout', (req, res) => {
    res.setHeader('Set-Cookie', 'uid=; Path=/; Max-Age=0');
    res.json({ ok: true });
  });

  app.get('/api/docs', need, (req, res) => {
    const owned = db.prepare(`SELECT id,title,updated_at FROM docs WHERE owner_id=? ORDER BY updated_at DESC, id DESC`).all(req.user.id);
    const shared = db.prepare(`SELECT d.id,d.title,d.updated_at,s.role,u.name AS owner_name FROM shares s
      JOIN docs d ON d.id=s.doc_id JOIN users u ON u.id=d.owner_id WHERE s.user_id=? ORDER BY d.updated_at DESC`).all(req.user.id);
    res.json({ owned, shared });
  });

  const createDoc = (uid, title, content) =>
    db.prepare('INSERT INTO docs(title,content,owner_id) VALUES (?,?,?)').run(title, clean(content), uid).lastInsertRowid;

  app.post('/api/docs', need, (req, res) => {
    const title = req.body.title === undefined ? 'Untitled document' : req.body.title;
    if (!validTitle(title)) return res.status(400).json({ error: 'Title must be 1-200 characters' });
    res.status(201).json({ id: createDoc(req.user.id, title.trim(), '<p><br></p>') });
  });

  app.get('/api/docs/:id', need, (req, res) => {
    const r = load(req, res, 'view'); if (!r) return;
    const owner = db.prepare('SELECT name FROM users WHERE id=?').get(r.doc.owner_id);
    const shares = r.role === 'owner'
      ? db.prepare('SELECT u.id,u.email,u.name,s.role FROM shares s JOIN users u ON u.id=s.user_id WHERE s.doc_id=?').all(r.doc.id) : [];
    res.json({ ...r.doc, role: r.role, owner_name: owner.name, shares });
  });

  app.patch('/api/docs/:id', need, (req, res) => {
    const r = load(req, res, 'edit'); if (!r) return;
    const { title, content } = req.body;
    if (title !== undefined && !validTitle(title)) return res.status(400).json({ error: 'Title must be 1-200 characters' });
    if (content !== undefined && typeof content !== 'string') return res.status(400).json({ error: 'Invalid content' });
    db.prepare(`UPDATE docs SET title=?, content=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`)
      .run(title !== undefined ? title.trim() : r.doc.title, content !== undefined ? clean(content) : r.doc.content, r.doc.id);
    res.json({ ok: true });
  });

  app.delete('/api/docs/:id', need, (req, res) => {
    const r = load(req, res, 'owner'); if (!r) return;
    db.prepare('DELETE FROM docs WHERE id=?').run(r.doc.id);
    res.json({ ok: true });
  });

  app.post('/api/docs/:id/share', need, (req, res) => {
    const r = load(req, res, 'owner'); if (!r) return;
    const role = req.body.role === 'edit' ? 'edit' : req.body.role === 'view' ? 'view' : null;
    if (!role) return res.status(400).json({ error: "Role must be 'view' or 'edit'" });
    const target = db.prepare('SELECT * FROM users WHERE email=?').get(String(req.body.email || '').toLowerCase());
    if (!target) return res.status(404).json({ error: 'No user with that email' });
    if (target.id === req.user.id) return res.status(400).json({ error: 'You already own this document' });
    db.prepare('INSERT INTO shares(doc_id,user_id,role) VALUES (?,?,?) ON CONFLICT(doc_id,user_id) DO UPDATE SET role=excluded.role')
      .run(r.doc.id, target.id, role);
    res.json({ ok: true });
  });

  app.delete('/api/docs/:id/share/:userId', need, (req, res) => {
    const r = load(req, res, 'owner'); if (!r) return;
    db.prepare('DELETE FROM shares WHERE doc_id=? AND user_id=?').run(r.doc.id, +req.params.userId);
    res.json({ ok: true });
  });

  // Upload .txt/.md/.docx -> new editable document
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD } });
  app.post('/api/upload', need, upload.single('file'), async (req, res, next) => {
    try {
      if (!req.file) return res.status(400).json({ error: 'No file provided' });
      const ext = path.extname(req.file.originalname).toLowerCase();
      if (!ALLOWED_UPLOADS.includes(ext)) return res.status(400).json({ error: `Unsupported file type. Allowed: ${ALLOWED_UPLOADS.join(', ')}` });
      let html;
      if (ext === '.docx') html = (await mammoth.convertToHtml({ buffer: req.file.buffer })).value;
      else if (ext === '.md') html = marked.parse(req.file.buffer.toString('utf8'));
      else html = req.file.buffer.toString('utf8').split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
      const title = path.basename(req.file.originalname, ext).slice(0, 200) || 'Imported document';
      res.status(201).json({ id: createDoc(req.user.id, title, html || '<p><br></p>') });
    } catch (e) { next(e); }
  });

  app.use((err, req, res, next) => {
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'File too large (max 2 MB)' });
    console.error(err);
    res.status(500).json({ error: err.message?.includes('docx') || err.message?.includes('zip') ? 'Could not read that file' : 'Server error' });
  });
  app.db = db;
  return app;
}

module.exports = { createApp };
if (require.main === module) {
  const port = process.env.PORT || 3000;
  createApp().listen(port, () => console.log(`Running on http://localhost:${port}`));
}
