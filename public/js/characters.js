import * as THREE from 'three';

/* ------------------------------------------------------------------ */
/*  Material helpers  */
/* ------------------------------------------------------------------ */
function mat(color, { metal = 0.1, rough = 0.55, emissive = 0x000000, emissiveIntensity = 0, sheen = 0 } = {}) {
  const m = new THREE.MeshStandardMaterial({ color, metalness: metal, roughness: rough, emissive, emissiveIntensity, });
  if (sheen > 0) { m.sheen = sheen; }
  return m;
}
const M = {
  skin:  () => mat(0xd6a37a, { rough: 0.72 }),
  skinDark: () => mat(0x9a6238, { rough: 0.72 }),
  armor:  () => mat(0x8b93a8, { metal: 0.72, rough: 0.32 }),
  armorDark: () => mat(0x3a3d4d, { metal: 0.6, rough: 0.4 }),
  gold:   () => mat(0xd4af5a, { metal: 0.85, rough: 0.28 }),
  steel:  () => mat(0xb9c2d4, { metal: 0.85, rough: 0.3 }),
  darkSteel: () => mat(0x4a5164, { metal: 0.7, rough: 0.42 }),
  cloth:  (c) => mat(c, { rough: 0.9 }),
  leather: () => mat(0x5a3f2e, { rough: 0.85 }),
  glow:   (c, i = 1.4) => mat(c, { emissive: c, emissiveIntensity: i, rough: 0.5 }),
  obsidian: () => mat(0x171a22, { metal: 0.5, rough: 0.4 }),
};

/* ------------------------------------------------------------------ */
/*  Shared humanoid body builder (parameterized for each class)  */
/* ------------------------------------------------------------------ */
// Returns a group with named part references we can decorate onto.
function buildBody(p = {}) {
  const {
    skin = M.skin(), cloth = M.cloth(0x3a3f55), dark = M.armorDark(),
    torsoH = 1.05, torsoW = 0.52, torsoD = 0.34,
    shoulderW = 0.62, armL = 0.62, armR = 0.09,
    legL = 0.72, legR = 0.11, neckL = 0.16, headR = 0.145,
  } = p;
  const g = new THREE.Group();
  g.userData.parts = {};

  // torso (smooth capsule, angled to suggest posture)
  const torso = new THREE.Mesh(
    new THREE.CapsuleGeometry(torsoW * 0.5, torsoH - torsoW, 8, 24),
    cloth
  );
  torso.position.y = 1.05 + torsoH * 0.5;
  g.add(torso); g.userData.parts.torso = torso;

  // belt
  const belt = new THREE.Mesh(new THREE.TorusGeometry(torsoW * 0.55, 0.05, 10, 32), M.leather());
  belt.rotation.x = Math.PI / 2; belt.position.y = 1.0; g.add(belt);

  // shoulders
  for (const s of [-1, 1]) {
    const sh = new THREE.Mesh(new THREE.SphereGeometry(shoulderW * 0.32, 24, 18), M.armor());
    sh.position.set(s * shoulderW * 0.62, 1.55 + torsoH * 0.3, 0);
    g.add(sh);
    // upper arm
    const ua = new THREE.Mesh(new THREE.CylinderGeometry(armR * 1.15, armR * 0.85, armL * 0.5, 18, 6), M.armor());
    ua.position.set(s * shoulderW * 0.82, 1.55 + torsoH * 0.3 - armL * 0.35, 0);
    g.add(ua);
    // forearm
    const fa = new THREE.Mesh(new THREE.CylinderGeometry(armR * 0.8, armR * 0.7, armL * 0.45, 16, 5), dark);
    fa.position.set(s * shoulderW * 0.86, 1.55 + torsoH * 0.3 - armL * 0.78, 0);
    g.add(fa);
    // hand
    const hand = new THREE.Mesh(new THREE.SphereGeometry(armR * 0.8, 16, 14), skin);
    hand.position.set(s * shoulderW * 0.88, 1.55 + torsoH * 0.3 - armL * 1.02, 0);
    g.add(hand);
  }
  // hips / legs
  for (const s of [-1, 1]) {
    // thigh
    const th = new THREE.Mesh(new THREE.CapsuleGeometry(legR, legL * 0.42, 6, 16), dark);
    th.position.set(s * 0.18, 0.55 - legL * 0.18, 0);
    th.rotation.z = s * 0.04; g.add(th);
    // shin
    const sh = new THREE.Mesh(new THREE.CapsuleGeometry(legR * 0.85, legL * 0.4, 6, 16), M.armorDark());
    sh.position.set(s * 0.17, 0.18 - legL * 0.5, 0); g.add(sh);
    // foot (boot)
    const ft = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.28), M.leather());
    ft.position.set(s * 0.17, -0.08, 0.05); g.add(ft);
  }
  // neck + head
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, neckL, 12), skin);
  neck.position.y = 1.55 + torsoH * 0.5 + neckL * 0.5; g.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(headR, 40, 34), skin);
  head.position.y = 1.55 + torsoH * 0.5 + neckL + headR * 0.86; g.add(head);
  g.userData.parts.head = head; g.userData.parts.neck = neck;

  return g;
}

/* ------------------------------------------------------------------ */
/*  Character builders  */
/* ------------------------------------------------------------------ */
export const characters = {
  knight: {
    name: 'Aegis Knight',
    tag: 'Heavy Plate · Greatsword',
    build() {
      const g = buildBody({ cloth: M.cloth(0x2a2d3a), armor: M.steel(), dark: M.darkSteel() });
      const P = g.userData.parts;
      // full helm
      const helm = new THREE.Mesh(new THREE.SphereGeometry(0.155, 40, 34), M.steel());
      helm.position.copy(P.head.position); helm.position.y += 0.01;
      g.add(helm);
      const visor = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.035, 10, 28), M.darkSteel());
      visor.rotation.y = Math.PI / 2; visor.position.copy(P.head.position); visor.position.y -= 0.02; visor.position.z += 0.06;
      g.add(visor);
      // plume
      const plume = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.4, 10, 8), M.cloth(0xb03a3a));
      plume.position.copy(P.head.position); plume.position.y += 0.3; plume.rotation.z = 0.5; g.add(plume);
      // pauldrons
      for (const s of [-1, 1]) {
        const pa = new THREE.Mesh(new THREE.SphereGeometry(0.2, 28, 20), M.steel());
        pa.position.set(s * 0.5, 1.95, -0.02); g.add(pa);
      }
      // chest plate
      const plate = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.09, 12, 30), M.steel());
      plate.rotation.x = -0.3; plate.position.set(0, 1.62, 0.06); g.add(plate);
      // greatsword in right hand (pose: planted)
      const sword = new THREE.Group();
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.5, 0.02), M.steel());
      blade.position.y = 0.75; sword.add(blade);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.5, 0.015), M.darkSteel());
      edge.position.x = 0.05; edge.position.y = 0.75; sword.add(edge);
      const guard = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.04, 16), M.gold());
      guard.rotation.x = Math.PI / 2; guard.position.y = -0.02; sword.add(guard);
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.3, 12), M.leather());
      grip.position.y = -0.22; sword.add(grip);
      const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), M.gold());
      pommel.position.y = -0.4; sword.add(pommel);
      sword.position.set(0.62, 1.0, 0.12); sword.rotation.z = -0.15;
      g.add(sword);
      return g;
    }
  },

  ranger: {
    name: 'Night Ranger',
    tag: 'Cloak · Longbow',
    build() {
      const g = buildBody({ skin: M.skinDark(), cloth: M.cloth(0x28382e), dark: M.armorDark() });
      const P = g.userData.parts;
      // hood
      const hood = new THREE.Mesh(new THREE.SphereGeometry(0.165, 36, 30), M.cloth(0x28382e));
      hood.position.copy(P.head.position); hood.position.y += 0.02; g.add(hood);
      const hoodBack = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.28, 24), M.cloth(0x1e2a22));
      hoodBack.position.copy(P.head.position); hoodBack.position.y += 0.08; hoodBack.position.z -= 0.1;
      hoodBack.rotation.x = -0.3; g.add(hoodBack);
      // cloak (cone skirt)
      const cloak = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.42, 1.4, 40, 12, true), M.cloth(0x1e2a22));
      cloak.position.y = 0.95; g.add(cloak);
      // chest strap
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.03, 8, 28), M.leather());
      strap.rotation.x = Math.PI / 2; strap.position.set(0, 1.45, 0); g.add(strap);
      // bow in left hand
      const bow = new THREE.Group();
      const bowArc = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.03, 8, 40, Math.PI * 1.1), mat(0x6b4a2e, { rough: 0.8 }));
      bowArc.rotation.y = Math.PI / 2; bowArc.rotation.z = Math.PI / 2;
      bow.add(bowArc);
      const string = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1.05, 6), M.cloth(0xcccccc));
      string.position.y = -0.1; bow.add(string);
      bow.position.set(-0.6, 1.3, 0.1); bow.rotation.z = 0.2; g.add(bow);
      // quiver on back
      const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.05, 0.55, 20), M.leather());
      quiver.position.set(0, 1.6, -0.3); quiver.rotation.x = 0.15; g.add(quiver);
      const arrows = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.5, 6), M.cloth(0xc9b48a));
      arrows.position.set(0, 1.9, -0.28); arrows.rotation.x = 0.15; g.add(arrows);
      return g;
    }
  },

  mage: {
    name: 'Azure Mage',
    tag: 'Robes · Arcane Staff',
    build() {
      const g = buildBody({ cloth: M.cloth(0x2b3a8a), dark: M.cloth(0x1c2a66) });
      const P = g.userData.parts;
      // wide-brim staff hat
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.02, 36), M.cloth(0x2b3a8a));
      brim.position.copy(P.head.position); brim.position.y += 0.18; g.add(brim);
      const crown = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.4, 32), M.cloth(0x2b3a8a));
      crown.position.copy(P.head.position); crown.position.y += 0.38; g.add(crown);
      // robes (skirt)
      const robes = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.5, 1.3, 40, 12), M.cloth(0x2b3a8a));
      robes.position.y = 0.9; g.add(robes);
      const trim = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.03, 8, 40), M.gold());
      trim.rotation.x = Math.PI / 2; trim.position.y = 0.25; g.add(trim);
      // staff
      const staff = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.0, 14), mat(0x4a321f, { rough: 0.8 }));
      pole.position.y = 1.0; staff.add(pole);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 28, 22), M.glow(0x7cc0ff, 1.6));
      orb.position.y = 2.08; staff.add(orb);
      const crownR = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.015, 8, 28), M.gold());
      crownR.position.y = 1.98; staff.add(crownR);
      staff.position.set(0.62, 0.55, 0.2); staff.rotation.z = -0.08; g.add(staff);
      // floating runes
      const runes = new THREE.Group();
      for (let i = 0; i < 4; i++) {
        const r = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.012, 6, 20), M.glow(0x7cc0ff, 2.0));
        r.position.set(Math.cos(i / 4 * Math.PI * 2) * 0.34, 1.5 + Math.sin(i) * 0.1, Math.sin(i / 4 * Math.PI * 2) * 0.34);
        r.rotation.x = Math.PI / 2; runes.add(r);
      }
      g.add(runes); g.userData.parts.runes = runes;
      return g;
    }
  },

  assassin: {
    name: 'Shadow Assassin',
    tag: 'Cloth · Dual Daggers',
    build() {
      const g = buildBody({ skin: M.skin(), cloth: M.cloth(0x2a2c36), dark: M.obsidian(), torsoW: 0.46, shoulderW: 0.55, legR: 0.1 });
      const P = g.userData.parts;
      // hood + mask
      const hood = new THREE.Mesh(new THREE.SphereGeometry(0.16, 34, 28), M.cloth(0x2a2c36));
      hood.position.copy(P.head.position); hood.position.y += 0.02; g.add(hood);
      const mask = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 18), M.obsidian());
      mask.position.copy(P.head.position); mask.position.z += 0.09; mask.rotation.y = Math.PI; g.add(mask);
      // twin daggers (both hands)
      const dagger = (side) => {
        const d = new THREE.Group();
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.6, 0.015), M.steel());
        blade.position.y = 0.3; d.add(blade);
        const guard = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.02, 8, 20), M.obsidian());
        guard.rotation.y = Math.PI / 2; d.add(guard);
        const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 10), M.leather());
        grip.position.y = -0.12; d.add(grip);
        d.position.set(side * 0.5, 1.35, 0.14); d.rotation.x = -0.7; d.rotation.z = side * 0.4;
        return d;
      };
      g.add(dagger(-1)); g.add(dagger(1));
      // belt sash
      const sash = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.04, 8, 28), M.cloth(0x7a2a2a));
      sash.rotation.x = Math.PI / 2; sash.position.y = 1.05; g.add(sash);
      return g;
    }
  },

  berserker: {
    name: 'Iron Berserker',
    tag: 'Dual Axes · Horned Helm',
    build() {
      const g = buildBody({ skin: mat(0xc98a5e, { rough: 0.7 }), cloth: M.cloth(0x3a2f26), dark: M.armorDark(), torsoW: 0.6, shoulderW: 0.68, armR: 0.105, legR: 0.13 });
      const P = g.userData.parts;
      // bare chest plate (leather cuirass)
      const chest = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.1, 12, 32), M.leather());
      chest.rotation.x = -0.25; chest.position.set(0, 1.6, 0.05); g.add(chest);
      // horned helm (no visor, open)
      const helm = new THREE.Mesh(new THREE.SphereGeometry(0.16, 36, 30), M.armorDark());
      helm.position.copy(P.head.position); helm.position.y += 0.02; g.add(helm);
      for (const s of [-1, 1]) {
        const horn = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.34, 16), mat(0xb8bdc9, { metal: 0.8, rough: 0.3 }));
        horn.position.copy(P.head.position); horn.position.x += s * 0.1; horn.position.y += 0.2;
        horn.rotation.z = s * -0.55; g.add(horn);
      }
      // battle axe
      const axe = () => {
        const a = new THREE.Group();
        const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.9, 14), mat(0x5a3d26, { rough: 0.85 }));
        handle.position.y = 0.45; a.add(handle);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.05), M.steel());
        head.position.set(0.05, 0.85, 0); head.rotation.z = 0.15; a.add(head);
        const edge = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.3, 0.03), M.darkSteel());
        edge.position.set(0.24, 0.8, 0); edge.rotation.z = 0.15; a.add(edge);
        return a;
      };
      g.add(axe());
      return g;
    }
  },
};

/* ------------------------------------------------------------------ */
/*  Stats  */
/* ------------------------------------------------------------------ */
export function statsOf(group) {
  let tris = 0, verts = 0, meshes = 0;
  const mats = new Set();
  group.traverse(o => {
    if (o.isMesh) {
      meshes++;
      const pos = o.geometry.attributes.position;
      if (pos) {
        verts += pos.count;
        tris += (o.geometry.index ? o.geometry.index.count : pos.count) / 3;
      }
      const ml = Array.isArray(o.material) ? o.material : [o.material];
      ml.forEach(mm => mm && mats.add(mm.type));
    }
  });
  return { triangles: Math.round(tris), vertices: verts, meshes, materials: mats.size };
}