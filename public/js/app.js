import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { characters as showcaseChars, statsOf as showcaseStats } from './characters.js';

/* ---------------- Backend (Render) sync ---------------- */
// Same-origin on the Render host; override for GitHub Pages.
const API_BASE = (location.host.includes('onrender.com'))
  ? ''
  : 'https://threed-vault-server.onrender.com';

async function fetchServerModels() {
  try {
    const res = await fetch(`${API_BASE}/api/models`);
    if (!res.ok) return [];
    const data = await res.json();
    return data.models || [];
  } catch {
    return []; // offline / not deployed
  }
}

async function fetchModelBlob(url) {
  const res = await fetch(`${API_BASE}${url}`);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return await res.blob();
}

/* ---------------- IndexedDB storage ---------------- */
const DB_NAME = '3d-vault', DB_VER = 1, STORE = 'models';
let db;
function openDB() {
  return new Promise((res, rej) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: 'id' }); };
    req.onsuccess = () => { db = req.result; res(); };
    req.onerror = () => rej(req.error);
  });
}
function dbAll() {
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readonly');
    const rq = tx.objectStore(STORE).getAll();
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
}
function dbPut(v) {
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(v);
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  });
}
function dbDel(id) {
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    tx.oncomplete = res; tx.onerror = () => rej(tx.error);
  });
}

/* ---------------- utils ---------------- */
const $ = s => document.querySelector(s);
const fmt = n => n >= 1e6 ? (n/1e6).toFixed(2)+'M' : n >= 1000 ? (n/1000).toFixed(1)+'k' : n.toLocaleString();
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,7);

function toast(msg) {
  let t = $('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2400);
}

/* ---------------- GLB/GLTF/OBJ parsing ---------------- */
function extOf(name) {
  const e = (name.split('.').pop() || '').toLowerCase();
  return e === 'glb' ? 'glb' : e === 'gltf' ? 'gltf' : e === 'obj' ? 'obj' : null;
}

function loadModel(blob, ext) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(blob);
    const onDone = gltf => { URL.revokeObjectURL(url); res(gltf); };
    const onErr = e => { URL.revokeObjectURL(url); rej(e); };
    if (ext === 'obj') {
      new OBJLoader().load(url, obj => onDone({ scene: obj, animations: [] }), undefined, onErr);
    } else {
      new GLTFLoader().load(url, onDone, undefined, onErr);
    }
  });
}

/* ---------------- Analyzer ---------------- */
function analyzeScene(scene) {
  const stats = { vertices:0, triangles:0, materials:new Set(), meshes:0, hasMorph:false, hasSkin:false, hasAnimations:false, names:[], bounds:null };
  const box = new THREE.Box3();
  scene.traverse(o => {
    if (o.isMesh) {
      stats.meshes++;
      const g = o.geometry;
      if (g.attributes.position) stats.vertices += g.attributes.position.count;
      if (g.index) stats.triangles += g.index.count / 3;
      else if (g.attributes.position) stats.triangles += g.attributes.position.count / 3;
      if (g.morphAttributes && Object.keys(g.morphAttributes).length) stats.hasMorph = true;
      if (o.isSkinnedMesh) stats.hasSkin = true;
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(mm => { if (mm && mm.name) stats.materials.add(mm.name); else if (mm) stats.materials.add('(material)'); });
      }
      box.expandByObject(o);
    }
  });
  if (!box.isEmpty()) { stats.bounds = box; stats.dims = box.getSize(new THREE.Vector3()); }
  return stats;
}

const BOUNDS = {
  low: { max: 5000 },        // mobile-friendly
  mid: { max: 30000 },       // balanced
  high: { max: 150000 },     // desktop/hero
};
function classifyTriangles(n) {
  if (n <= BOUNDS.low.max) return { lvl:'low', label:'Low (mobile-friendly)', score:3 };
  if (n <= BOUNDS.mid.max) return { lvl:'mid', label:'Medium (balanced)', score:2 };
  if (n <= BOUNDS.high.max) return { lvl:'high', label:'High (desktop/hero)', score:1 };
  return { lvl:'extreme', label:'Extreme (needs optimization)', score:0 };
}

function recommend(stats) {
  const checks = [];
  // 1. triangle budget
  const cls = classifyTriangles(stats.triangles);
  if (cls.lvl === 'extreme') {
    checks.push({ s:'bad', title:'Very high triangle count', body:`${fmt(stats.triangles)} triangles. For web/mobile you'll want under ~150k. Consider decimation (e.g. simplify mesh) or retopology.` });
  } else if (cls.lvl === 'high') {
    checks.push({ s:'warn', title:'High triangle count', body:`${fmt(stats.triangles)} triangles — fine for desktop, but heavy for mobile. A decimated LOD would help.` });
  } else {
    checks.push({ s:'good', title:'Triangle budget is good', body:`${fmt(stats.triangles)} triangles (${cls.label}). Performs well in a browser.` });
  }
  // 2. vertices redundant? (degenerate / duplicate-prone)
  if (stats.vertices > 0 && stats.triangles > 0) {
    const ratio = stats.vertices / stats.triangles;
    if (ratio > 2.2) checks.push({ s:'warn', title:'High vertex:triangle ratio', body:`${ratio.toFixed(2)} verts per triangle — suggests lots of split/duplicate vertices. Merge vertices (weld) to cut file size.` });
  }
  // 3. material count
  if (stats.materials.size > 12) {
    checks.push({ s:'warn', title:'Many materials', body:`${stats.materials.size} distinct materials. Each draw call adds overhead — consider atlas textures or fewer materials for performance.` });
  } else if (stats.materials.size >= 2) {
    checks.push({ s:'good', title:'Reasonable material count', body:`${stats.materials.size} materials — fine.` });
  }
  // 4. animations
  if (stats.hasAnimations === false && stats.meshes > 0) {
    // only report as info, not problem
  }
  // 5. skinning / morphs
  if (stats.hasSkin) checks.push({ s:'warn', title:'Skinned mesh detected', body:'Skinning has CPU cost. Fine for characters, but keep bone count lean on mobile.' });
  // 6. geometry centering / origin
  if (stats.dims) {
    const m = Math.max(stats.dims.x, stats.dims.y, stats.dims.z);
    if (m > 10) checks.push({ s:'warn', title:'Very large scale', body:`Model spans ~${m.toFixed(1)} units. For a predictable view, normalize it to ~1-2 units before export.` });
    else if (m < 0.05) checks.push({ s:'warn', title:'Very small scale', body:`Model spans ~${m.toFixed(4)} units, which is tiny. Scale it up to ~1 unit on export.` });
  }
  // 7. dims ratio (wide vs tall)
  if (stats.dims) {
    const { x,y,z } = stats.dims;
    const maxv = Math.max(x,y,z), minv = Math.min(x,y,z);
    if (maxv > 0 && minv / maxv < 0.08) {
      checks.push({ s:'info', title:'Very thin / planar shape', body:'The model is much longer in one axis. That is fine for props like swords, but check it reads well from all angles.' });
    }
  }
  // 8. empty shell confirm
  if (stats.meshes === 0) {
    checks.push({ s:'bad', title:'No mesh geometry found', body:'This file contains no renderable meshes. It may be an animation-only or empty asset.' });
  }
  return checks;
}

/* ---------------- Library render ---------------- */
const grid = $('#grid'), empty = $('#empty-state'), lib = $('#library'), det = $('#detail');
let models = [];
let viewerState = null;

function buildCard(mdl) {
  const card = document.createElement('div');
  card.className = 'card';
  const thumb = document.createElement('div');
  thumb.className = 'card-thumb';
  const label = document.createElement('span');
  label.className = 'card-badge';
  label.textContent = mdl.kind === 'showcase' ? 'built-in' : mdl.ext;
  thumb.appendChild(label);
  const name = document.createElement('div'); name.className='card-name'; name.textContent = mdl.name;
  const meta = document.createElement('div'); meta.className='card-meta';
  meta.textContent = `${fmt(mdl.stats.triangles)} tris · ${fmt(mdl.stats.vertices)} verts`;
  card.append(thumb, name, meta);
  const c = document.createElement('canvas'); c.width=220; c.height=220; thumb.appendChild(c);
  if (mdl.kind === 'showcase') renderThumbShowcase(c, mdl.buildKey, mdl.stats);
  else renderThumb(c, mdl.blob, mdl.ext, mdl.stats);
  card.onclick = () => openDetail(mdl.id);
  return card;
}

function renderThumbShowcase(canvas, buildKey, stats) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias:true });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x161624);
  const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  cam.position.set(2,1.6,2.6);
  scene.add(new THREE.AmbientLight(0x8890c0, 0.8));
  const dl = new THREE.DirectionalLight(0xffffff, 1); dl.position.set(3,5,4); scene.add(dl);
  const pl = new THREE.PointLight(0x7c8cf8, 0.8, 8); pl.position.set(-2,2,2); scene.add(pl);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.02, 4, 32), new THREE.MeshBasicMaterial({ color:0x3a3a55, transparent:true, opacity:0.4 }));
  ring.rotation.x = Math.PI/2; ring.position.y = -0.95; scene.add(ring);

  const grp = showcaseChars[buildKey].build();
  const box = new THREE.Box3().setFromObject(grp);
  const size = box.getSize(new THREE.Vector3());
  const maxd = Math.max(size.x, size.y, size.z) || 1;
  const center = box.getCenter(new THREE.Vector3());
  grp.position.sub(center);
  const s = 1.6 / maxd;
  grp.scale.setScalar(s);
  grp.position.y += -center.y * s;
  grp.rotation.y = 0.6;
  scene.add(grp);
  renderer.render(scene, cam);
}

async function renderLibrary() {
  models = await dbAll();
  grid.innerHTML = '';
  // Showcase section (built-in high-poly characters)
  for (const [key, def] of Object.entries(showcaseChars)) {
    const st = showcaseStats(def.build());
    const mdl = { id: 'sc_' + key, kind: 'showcase', name: def.name, ext: 'showcase', stats: st, buildKey: key };
    grid.appendChild(buildCard(mdl));
  }
  // Server-backed models (from Render backend)
  const serverModels = await fetchServerModels();
  for (const sm of serverModels) {
    try {
      const blob = await fetchModelBlob(sm.url);
      const gltf = await loadModel(blob, extOf(sm.name));
      const stats = analyzeScene(gltf.scene);
      stats.hasAnimations = (gltf.animations && gltf.animations.length) > 0;
      const mdl = { id: 'svr_' + sm.id, kind: 'server', name: sm.name, ext: extOf(sm.name), blob, stats };
      models.push(mdl);
      grid.appendChild(buildCard(mdl));
    } catch {
      // skip unreadable server model
    }
  }
  // Locally uploaded models section
  for (const mdl of models) {
    if (mdl.kind === 'server') continue;
    grid.appendChild(buildCard(mdl));
  }
  empty.classList.toggle('hidden', true);
}

function renderThumb(canvas, blob, ext, stats) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias:true });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x161624);
  const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  cam.position.set(2,1.6,2.6);
  scene.add(new THREE.AmbientLight(0x8890c0, 0.8));
  const dl = new THREE.DirectionalLight(0xffffff, 1); dl.position.set(3,5,4); scene.add(dl);
  const pl = new THREE.PointLight(0x7c8cf8, 0.8, 8); pl.position.set(-2,2,2); scene.add(pl);

  // add a subtle ground ring
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.02, 4, 32), new THREE.MeshBasicMaterial({ color:0x3a3a55, transparent:true, opacity:0.4 }));
  ring.rotation.x = Math.PI/2; ring.position.y = -0.95; scene.add(ring);

  loadModel(blob, ext).then(({ scene: objs }) => {
    const grp = new THREE.Group();
    // center + normalize
    const box = new THREE.Box3().setFromObject(objs);
    const size = box.getSize(new THREE.Vector3());
    const maxd = Math.max(size.x, size.y, size.z) || 1;
    const center = box.getCenter(new THREE.Vector3());
    objs.position.sub(center);
    const s = 1.6 / maxd;
    objs.scale.setScalar(s);
    grp.add(objs);
    scene.add(grp);
    grp.rotation.y = 0.6;
    renderer.render(scene, cam);
    // cleanup on card gc: renderer.dispose()
  }).catch(() => {
    const ctx = canvas.getContext('2d');
    if (ctx) { ctx.fillStyle = '#161624'; ctx.fillRect(0,0,220,220); ctx.fillStyle='#5a5a7a'; ctx.font='12px sans-serif'; ctx.fillText('preview failed', 60, 110); }
  });
}

/* ---------------- Detail view ---------------- */
function openDetail(id) {
  const mdl = models.find(m => m.id === id);
  if (!mdl) return;
  lib.classList.add('hidden'); det.classList.remove('hidden');
  buildViewer(mdl);
  buildPanel(mdl);
}
function showLibrary() {
  det.classList.add('hidden'); lib.classList.remove('hidden');
  if (viewerState) { viewerState.renderer.dispose(); viewerState = null; }
}
$('#back-btn').onclick = showLibrary;

function buildViewer(mdl) {
  const wrap = $('#viewer');
  wrap.innerHTML = '';
  const renderer = new THREE.WebGLRenderer({ antialias:true });
  renderer.setSize(wrap.clientWidth, wrap.clientWidth);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  wrap.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x161624);
  const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  cam.position.set(2.4,1.8,3.2);
  scene.add(new THREE.AmbientLight(0x8890c0, 0.7));
  const dl = new THREE.DirectionalLight(0xffffff, 1); dl.position.set(3,5,4); scene.add(dl);
  const pl = new THREE.PointLight(0x7c8cf8, 0.9, 8); pl.position.set(-2,2,2); scene.add(pl);
  const fill = new THREE.DirectionalLight(0x5eead4, 0.25); fill.position.set(-3,-2,3); scene.add(fill);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.02, 4, 32), new THREE.MeshBasicMaterial({ color:0x3a3a55, transparent:true, opacity:0.4 }));
  ring.rotation.x = Math.PI/2; ring.position.y = -1.1; scene.add(ring);

  const controls = new OrbitControls(cam, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.minDistance = 0.5; controls.maxDistance = 20;

  const loadPromise = mdl.kind === 'showcase'
    ? Promise.resolve({ scene: showcaseChars[mdl.buildKey].build(), animations: [] })
    : loadModel(mdl.blob, mdl.ext);

  loadPromise.then(({ scene: objs, animations }) => {
    const box = new THREE.Box3().setFromObject(objs);
    const size = box.getSize(new THREE.Vector3());
    const maxd = Math.max(size.x, size.y, size.z) || 1;
    const center = box.getCenter(new THREE.Vector3());
    objs.position.sub(center);
    const s = 1.7 / maxd;
    objs.scale.setScalar(s);
    objs.position.y += -center.y * s;
    scene.add(objs);
    if (animations && animations.length) {
      const mixer = new THREE.AnimationMixer(objs);
      animations.forEach(clip => mixer.clipAction(clip).play());
      viewerState = { renderer, mixer, clock: new THREE.Clock() };
    } else {
      viewerState = { renderer, mixer:null, clock: new THREE.Clock() };
    }
    animate();
  }).catch(() => {
    wrap.innerHTML = '<div style="padding:40px;text-align:center;color:#8a8aa5">Failed to load model</div>';
    viewerState = null;
  });

  function animate() {
    if (!viewerState) return;
    const dt = viewerState.clock.getDelta();
    if (viewerState.mixer) viewerState.mixer.update(dt);
    controls.update();
    renderer.render(scene, cam);
    requestAnimationFrame(animate);
  }
}

function buildPanel(mdl) {
  const p = $('#panel');
  const st = mdl.stats;
  const cls = classifyTriangles(st.triangles);
  const checks = recommend(mdl.stats);
  const dims = st.dims ? `${st.dims.x.toFixed(2)} × ${st.dims.y.toFixed(2)} × ${st.dims.z.toFixed(2)}` : '—';

  p.innerHTML = `
    <div class="dpanel">
      <h3>${esc(mdl.name)}</h3>
      <div class="stat-grid">
        <div class="stat"><div class="v">${fmt(st.triangles)}</div><div class="l">Triangles</div></div>
        <div class="stat"><div class="v">${fmt(st.vertices)}</div><div class="l">Vertices</div></div>
        <div class="stat"><div class="v">${st.meshes}</div><div class="l">Meshes</div></div>
        <div class="stat"><div class="v">${st.materials.size}</div><div class="l">Materials</div></div>
        <div class="stat"><div class="v">${dims.split('×')[0]}</div><div class="l">Width</div></div>
        <div class="stat"><div class="v">${Math.round((st.triangles && st.vertices ? st.vertices/st.triangles : 0) * 100)/100}</div><div class="l">Verts/tri</div></div>
      </div>
    </div>
    <div class="dpanel">
      <h3>Improvement analysis</h3>
      <div class="health">
        ${checks.map(c => `
          <div class="health-item ${c.s}">
            <span class="dot"></span>
            <div class="txt"><b>${esc(c.title)}</b>${esc(c.body)}</div>
          </div>`).join('') || '<div class="health-item good"><span class="dot"></span><div class="txt"><b>Looks healthy</b>No major issues found.</div></div>'}
      </div>
    </div>
    <div class="dpanel">
      <h3>Actions</h3>
      <div class="actions">
        <button class="btn primary" id="dl-btn">Download .glb</button>
        ${(mdl.kind === 'showcase' || mdl.kind === 'server') ? '' : '<button class="btn danger" id="del-btn">Delete</button>'}
      </div>
    </div>
  `;
  const delBtn = $('#del-btn');
  if (delBtn) delBtn.onclick = async () => {
    if (!confirm('Delete this model from the vault?')) return;
    await dbDel(mdl.id); toast('Model deleted'); showLibrary(); renderLibrary();
  };
  $('#dl-btn').onclick = () => {
    if (mdl.kind === 'showcase') {
      // export built-in character to GLB
      import('./vendor/three/addons/exporters/GLTFExporter.js').then(({ GLTFExporter }) => {
        const grp = showcaseChars[mdl.buildKey].build();
        const exporter = new GLTFExporter();
        exporter.parse(grp, gltf => {
          const blob = new Blob([gltf], { type: 'model/gltf-binary' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = mdl.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.glb';
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        }, err => toast('Export failed: ' + err.message), { binary: true });
      });
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(mdl.blob);
    a.download = mdl.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
}
function esc(s){ return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'"',"'":'&#39;'}[c])); }

/* ---------------- Upload ---------------- */
$('#file-input').addEventListener('change', async e => {
  const files = Array.from(e.target.files);
  e.target.value = '';
  if (!files.length) return;
  let done = 0;
  for (const f of files) {
    const ext = extOf(f.name);
    if (!ext) { toast(`Skipped ${f.name}: unsupported type`); continue; }
    try {
      const blob = f;
      const gltf = await loadModel(blob, ext);
      const stats = analyzeScene(gltf.scene);
      stats.hasAnimations = (gltf.animations && gltf.animations.length) > 0;
      const id = uid();
      await dbPut({ id, name: f.name, ext, blob, stats, added: Date.now() });
      done++;
    } catch (err) {
      toast(`Failed to load ${f.name}: ${err.message || err}`);
    }
  }
  if (done) toast(`Imported ${done} model${done>1?'s':''}`);
  await renderLibrary();
});

/* ---------------- init ---------------- */
(async () => {
  await openDB();
  await renderLibrary();
})();
