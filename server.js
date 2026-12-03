import express from 'express';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;
const UPLOADS = process.env.DATA_DIR || path.join(__dirname, 'uploads');

// ensure upload dir exists
fs.mkdirSync(UPLOADS, { recursive: true });

// keep a sidecar index of original names (stored-filename -> original name)
const INDEX_FILE = path.join(UPLOADS, '.names.json');
function loadIndex() {
  try { return JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8')); }
  catch { return {}; }
}
function saveIndex(idx) {
  fs.writeFileSync(INDEX_FILE, JSON.stringify(idx), 'utf8');
}

// multer: disk storage, keep original filename, timestamp prefix
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const base = path.basename(file.originalname, ext).replace(/[^\w\-]+/g, '-');
    const stored = `${Date.now()}-${base}${ext}`;
    const idx = loadIndex();
    idx[stored] = file.originalname;
    saveIndex(idx);
    cb(null, stored);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 200 * 1024 * 1024 }, // 200MB
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.glb', '.gltf', '.obj'].includes(ext)) cb(null, true);
    else cb(new Error('Unsupported file type. Use .glb, .gltf, or .obj'));
  },
});

// static frontend (built from the 3d-vault project)
app.use(express.static(path.join(__dirname, 'public')));

// list models: committed static models + user uploads
app.get('/api/models', (req, res) => {
  try {
    // committed static models (survive deploys)
    const staticModels = [];
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'models', 'index.json'), 'utf8'));
      if (Array.isArray(manifest.models)) staticModels.push(...manifest.models);
    } catch { /* no static models */ }
    // user-uploaded models
    const names = loadIndex();
    const files = fs.readdirSync(UPLOADS).filter(f => !f.startsWith('.') && f !== '.names.json');
    const uploads = files.map(f => {
      const st = fs.statSync(path.join(UPLOADS, f));
      return { id: f, name: names[f] || f, url: `/uploads/${encodeURIComponent(f)}`, size: st.size, added: st.mtimeMs };
    });
    res.json({ models: [...staticModels, ...uploads] });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// upload one model
app.post('/api/upload', upload.single('model'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file provided (field name: model)' });
  res.status(201).json({
    id: req.file.filename,
    name: req.file.originalname,
    url: `/uploads/${encodeURIComponent(req.file.filename)}`,
    size: req.file.size,
  });
});

// delete a model
app.delete('/api/models/:id', (req, res) => {
  const target = path.join(UPLOADS, path.basename(req.params.id));
  if (!fs.existsSync(target)) return res.status(404).json({ error: 'not found' });
  fs.unlinkSync(target);
  const idx = loadIndex();
  delete idx[path.basename(req.params.id)];
  saveIndex(idx);
  res.json({ ok: true });
});

// serve uploads
app.use('/uploads', express.static(UPLOADS));

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`3D Vault server listening on :${PORT} (uploads: ${UPLOADS})`);
});