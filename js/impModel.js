// The imp: an original low-poly horned and winged demon built in code, with a procedural skeleton.
//
// Design: broad muscular torso, clawed hands, goat legs with cloven hooves, curved horns,
// bat wings half folded behind the back. Blood-red hide that burns to black towards the hands,
// hooves and wing bones. Faceted (flat shaded) on purpose; every facet gets its own shade.
//
// Orientation: the model faces +Z, Y is up, the origin sits on the ground between the feet.
import * as THREE from '../lib/three.module.js';

const TAU = Math.PI * 2;
const ease = t => t * t * (3 - 2 * t); // smoothstep 0..1

// ---------- look: the knobs to play with ----------

const SKIN_BLACK = new THREE.Color(0x080304);
const SKIN_RED = new THREE.Color(0x860b09);
const FACET_NOISE = 0.36;        // how much neighbouring facets differ in shade
const LIMB_THICKNESS = 1.24;     // how massive the arms and legs are
const HIT_GLOW = 0.9;            // red flare of the whole body when it is hit
const WING_SIZE = 1.05;          // 1 = about 2.6 m from tip to tip when fully spread
const WINGS_CATCH_SHOTS = true;  // false: bullets fly through the wings

function createMaterials() {
  const std = o => new THREE.MeshStandardMaterial({ metalness: 0, flatShading: true, ...o });
  return {
    skin: std({ vertexColors: true, emissive: 0xff2008, emissiveIntensity: 0, roughness: 0.6 }),
    membrane: std({ vertexColors: true, emissive: 0xff2008, emissiveIntensity: 0, roughness: 0.75, side: THREE.DoubleSide }),
    bone: std({ color: 0x2a211e, roughness: 0.42 }),    // horns, claws, hooves: near-black horn
    eye: new THREE.MeshBasicMaterial({ color: 0xffc23a }),
    fire: new THREE.MeshBasicMaterial({ color: 0xffa020, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
  };
}

// ---------- geometry helpers (few sides, staggered rings = faceted look) ----------

// Seeded random: the demon looks the same on every start.
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

// Triangles -> geometry with one colour per facet. shade(x, y, z) says how red it is: 0 black .. 1 red.
function facets(tris, shade) {
  const pos = [], col = [], c = new THREE.Color();
  for (const [a, b, d] of tris) {
    pos.push(...a, ...b, ...d);
    if (!shade) continue;
    const k = shade((a[0] + b[0] + d[0]) / 3, (a[1] + b[1] + d[1]) / 3, (a[2] + b[2] + d[2]) / 3);
    c.lerpColors(SKIN_BLACK, SKIN_RED, THREE.MathUtils.clamp(k + (rnd() - 0.5) * FACET_NOISE, 0, 1));
    for (let i = 0; i < 3; i++) col.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (shade) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// Triangle turned so that it faces away from point o.
function outward([a, b, c], o) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const out = (uy * vz - uz * vy) * ((a[0] + b[0] + c[0]) / 3 - o[0]) + (uz * vx - ux * vz) * ((a[1] + b[1] + c[1]) / 3 - o[1]) + (ux * vy - uy * vx) * ((a[2] + b[2] + c[2]) / 3 - o[2]);
  return out >= 0 ? [a, b, c] : [a, c, b];
}

// Skin over a stack of rings (arrays of points, equal length) with centres; every other ring is
// turned by half a step. Triangles are oriented away from the centre line.
function skinRings(rings, centres) {
  const tris = [], n = rings[0].length;
  const add = (a, b, c, o) => tris.push(outward([a, b, c], o));
  for (let r = 0; r < rings.length - 1; r++) {
    const p = rings[r], q = rings[r + 1], odd = r % 2;
    const mid = centres[r].map((v, k) => (v + centres[r + 1][k]) / 2);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (odd) { add(p[i], p[j], q[j], mid); add(q[i], p[i], q[j], mid); }
      else { add(p[i], p[j], q[i], mid); add(q[i], p[j], q[j], mid); }
    }
  }
  const last = rings.length - 1;
  for (let i = 0; i < n; i++) {   // caps
    add(rings[0][i], rings[0][(i + 1) % n], centres[0], centres[1]);
    add(rings[last][i], rings[last][(i + 1) % n], centres[last], centres[last - 1]);
  }
  return tris;
}

// Body part along Y. rings: [y, radiusX, radiusZ, centreZ = 0, centreX = 0]
function loft(rings, sides, shade) {
  const pts = rings.map(([y, rx, rz, cz = 0, cx = 0], r) => Array.from({ length: sides }, (_, i) => {
    const a = (i + (r % 2) / 2) / sides * TAU;
    return [cx + Math.sin(a) * rx, y, cz + Math.cos(a) * rz];
  }));
  return facets(skinRings(pts, rings.map(([y, , , cz = 0, cx = 0]) => [cx, y, cz])), shade);
}

const limb = (rings, sides, shade) => loft(rings.map(([y, rx, rz, cz = 0]) => [y, rx * LIMB_THICKNESS, rz * LIMB_THICKNESS, cz]), sides, shade);

// Tapered tube through points: horns, wing bones, brows. radii: one per point.
function tube(points, radii, sides, shade) {
  const P = points.map(p => new THREE.Vector3(...p)), u = new THREE.Vector3(), v = new THREE.Vector3();
  const rings = P.map((p, r) => {
    const t = P[Math.min(r + 1, P.length - 1)].clone().sub(P[Math.max(r - 1, 0)]).normalize();
    u.set(0, 0, 1).addScaledVector(t, -t.z).normalize();
    v.crossVectors(t, u);
    return Array.from({ length: sides }, (_, i) => {
      const a = (i + (r % 2) / 2) / sides * TAU;
      return p.clone().addScaledVector(u, Math.cos(a) * radii[r]).addScaledVector(v, Math.sin(a) * radii[r]).toArray();
    });
  });
  return facets(skinRings(rings, points), shade);
}

function blob(r, sx, sy, sz, shade) {
  const p = new THREE.IcosahedronGeometry(r, 1).attributes.position, tris = [];   // not indexed: 3 vertices per facet
  const at = i => [p.getX(i) * sx, p.getY(i) * sy, p.getZ(i) * sz];
  for (let i = 0; i < p.count; i += 3) tris.push([at(i), at(i + 1), at(i + 2)]);
  return facets(tris, shade);
}
// Cone with its base at the origin, pointing along +Y.
function spike(r, len, sides = 5) {
  const g = new THREE.ConeGeometry(r, len, sides, 1);
  g.translate(0, len / 2, 0);
  return g;
}

function joint(parent, x, y, z, rx = 0, ry = 0, rz = 0) {
  const j = new THREE.Group();
  j.position.set(x, y, z);
  j.rotation.set(rx, ry, rz);
  parent.add(j);
  return j;
}
function mesh(parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}

// ---------- the rig ----------

export class ImpRig {
  constructor(height = 1.9) {
    this.m = createMaterials();
    this.root = new THREE.Group();   // world position + facing (set by the enemy)
    this.body = new THREE.Group();   // auto-fit scale, death fall
    this.root.add(this.body);
    this.j = {};                     // joints by name
    this._build();
    this._fit(height);
    this._buildWings();              // after the fit: height is measured from hooves to horns, wings aside
    this.rest = {};
    for (const [k, j] of Object.entries(this.j)) this.rest[k] = { rot: j.rotation.clone(), pos: j.position.clone() };
    this.time = Math.random() * 10;
    this.handFire = this._makeHandFire();
  }

  _build() {
    const { m, j } = this;
    const { skin, bone } = m;
    const torso = (x, y, z) => 0.42 + z * 1.9;             // red front, dark back
    const muscle = () => 0.72;
    const fade = (from, to, len) => (x, y) => THREE.MathUtils.lerp(from, to, Math.min(1, -y / len));   // down a limb

    j.hips = joint(this.body, 0, 1.0, 0);
    mesh(j.hips, loft([[-0.15, 0.05, 0.06, 0.01], [-0.08, 0.13, 0.115], [0.02, 0.165, 0.125], [0.1, 0.15, 0.115]], 8, () => 0.4), skin);

    j.spine = joint(j.hips, 0, 0.06, 0, 0.12);
    mesh(j.spine, loft([[-0.04, 0.15, 0.115], [0.07, 0.148, 0.12], [0.17, 0.17, 0.13], [0.27, 0.2, 0.14]], 8, torso), skin);
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++)   // abs
      mesh(j.spine, blob(0.047, 1.05, 0.85, 0.45, () => 0.62), skin, sx * 0.045, 0.04 + i * 0.075, 0.105 + i * 0.006);

    // chest: a wide V, with slabs of muscle on top of it
    j.chest = joint(j.spine, 0, 0.24, 0, 0.04);
    mesh(j.chest, loft([[-0.03, 0.185, 0.135], [0.08, 0.235, 0.16], [0.2, 0.275, 0.17, -0.01], [0.29, 0.22, 0.14, -0.02], [0.36, 0.1, 0.09, -0.02]], 10, torso), skin);
    for (const sx of [-1, 1]) {
      mesh(j.chest, blob(0.115, 1.12, 0.8, 0.55, muscle), skin, sx * 0.105, 0.165, 0.125, -0.12, sx * 0.3, sx * -0.12);   // pecs
      mesh(j.chest, tube([[sx * 0.06, 0.37, -0.03], [sx * 0.15, 0.325, -0.03], [sx * 0.27, 0.27, -0.02]], [0.06, 0.075, 0.06], 6, () => 0.55), skin); // trapezius
      mesh(j.chest, blob(0.12, 0.8, 1.3, 0.6, () => 0.25), skin, sx * 0.13, 0.12, -0.12);   // back
    }

    j.neck = joint(j.chest, 0, 0.33, 0, -0.02);
    mesh(j.neck, loft([[-0.04, 0.095, 0.095], [0.05, 0.075, 0.08, 0.01], [0.13, 0.07, 0.075, 0.02]], 7, () => 0.5), skin);
    j.head = joint(j.neck, 0, 0.1, 0.03, -0.06);
    j.head.scale.setScalar(1.12);
    // face: one flat mask with shallow eye sockets; no brows, nose or mouth. Left half listed, the right one is mirrored.
    const top = [0, 0.25, -0.01], sideT = [0.082, 0.19, -0.05], backT = [0, 0.2, -0.095], back = [0.068, 0.07, -0.08], backC = [0, 0.07, -0.1];
    const foreI = [0.036, 0.208, 0.09], foreO = [0.074, 0.2, 0.056], temple = [0.099, 0.105, 0], cheek = [0.09, 0.066, 0.06], jawO = [0.068, 0.016, -0.005];
    const front = [0.054, 0.05, 0.106], chin = [0.027, -0.05, 0.094], chinO = [0.044, -0.03, 0.07], throat = [0, -0.02, 0];
    const eyeA = [0.024, 0.14, 0.111], eyeB = [0.09, 0.147, 0.07], eyeC = [0.09, 0.108, 0.07], eyeD = [0.028, 0.102, 0.112], socket = [0.058, 0.124, 0.08];
    const flip = ([x, y, z]) => [-x, y, z];
    const mirrored = half => half.flatMap(t => [t, t.map(flip)]).map(t => outward(t, [0, 0.08, 0]));
    const panel = (...pts) => pts.slice(1).flatMap((q, n) => [[pts[n], flip(pts[n]), q], [flip(pts[n]), q, flip(q)]]).map(t => outward(t, [0, 0.08, 0]));   // flat strip across the middle
    mesh(j.head, facets([
      ...panel(foreI, eyeA, eyeD, front, chin), outward([top, foreI, flip(foreI)], [0, 0.08, 0]), outward([throat, chin, flip(chin)], [0, 0.08, 0]),
      ...mirrored([
        [top, foreI, foreO], [top, foreO, sideT], [top, sideT, backT],
        [foreI, foreO, eyeA], [foreO, eyeB, eyeA], [foreO, sideT, eyeB], [eyeB, sideT, temple], [eyeB, temple, eyeC], [eyeC, temple, cheek],
        [eyeD, eyeC, cheek], [eyeD, cheek, front], [front, cheek, chinO], [front, chinO, chin], [cheek, jawO, chinO], [temple, jawO, cheek],
        [jawO, throat, chinO], [chinO, throat, chin],
        [temple, sideT, back], [sideT, backT, back], [backT, back, backC], [temple, back, jawO], [jawO, back, backC], [jawO, backC, throat]
      ])
    ], (x, y, z) => 0.5 + Math.min(z, 0.08) * 2.2), skin);
    mesh(j.head, facets(mirrored([[eyeA, eyeB, socket], [eyeB, eyeC, socket], [eyeC, eyeD, socket], [eyeD, eyeA, socket]]), () => 0.38), skin);   // eye sockets
    for (const sx of [-1, 1]) {
      mesh(j.head, blob(0.016, 1.5, 0.36, 0.5), m.eye, sx * 0.057, 0.123, 0.086, 0, sx * 0.55, sx * 0.14);   // narrow eyes
      const ear = mesh(j.head, facets([   // pointed ear, a flat pyramid
        [[0, 0.04, 0], [0.16, 0.075, -0.05], [0, 0, 0.03]], [[0, 0, 0.03], [0.16, 0.075, -0.05], [0, -0.035, 0]],
        [[0, -0.035, 0], [0.16, 0.075, -0.05], [0, 0, -0.03]], [[0, 0, -0.03], [0.16, 0.075, -0.05], [0, 0.04, 0]]
      ], x => 0.65 - x * 3), skin, sx * 0.085, 0.105, 0);
      ear.scale.x = sx;
      // horns: out, up and back in
      mesh(j.head, tube([[sx * 0.05, 0.19, 0.02], [sx * 0.115, 0.235, 0.02], [sx * 0.18, 0.29, 0.01], [sx * 0.2, 0.36, 0.015], [sx * 0.18, 0.425, 0.035], [sx * 0.135, 0.475, 0.06]],
        [0.042, 0.042, 0.036, 0.028, 0.017, 0.001], 6), bone);
    }

    // arms: big shoulders and forearms, blackening towards the claws
    for (const [side, sx] of [['L', 1], ['R', -1]]) {
      const sh = joint(j.chest, sx * 0.3, 0.225, -0.01);
      const ua = j['upperArm' + side] = joint(sh, 0, 0, 0, 0.08, 0, sx * 0.3);
      mesh(ua, blob(0.135, 0.95, 1.05, 1, muscle), skin, sx * 0.01, -0.02, 0);                // deltoid
      mesh(ua, limb([[-0.34, 0.058, 0.06], [-0.26, 0.07, 0.076], [-0.16, 0.08, 0.094, 0.008], [-0.03, 0.075, 0.085]], 7, fade(0.66, 0.36, 0.34)), skin);
      const fa = j['forearm' + side] = joint(ua, 0, -0.33, 0, -0.42, 0, -sx * 0.16);
      mesh(fa, limb([[-0.31, 0.044, 0.05], [-0.22, 0.056, 0.064], [-0.1, 0.082, 0.09], [0.0, 0.066, 0.07], [0.035, 0.03, 0.035]], 7, fade(0.4, 0.02, 0.24)), skin);
      mesh(fa, spike(0.026, 0.1, 4), bone, 0, 0.0, -0.045, -2.0);                              // elbow spur
      const hand = j['hand' + side] = joint(fa, 0, -0.31, 0, -0.1);
      mesh(hand, loft([[-0.11, 0.04, 0.058, 0.012], [-0.06, 0.046, 0.068, 0.008], [0.015, 0.036, 0.045]], 6, () => 0.06), skin);
      for (let f = -1; f <= 1; f++) {   // half-curled fingers, front to back
        const fj = joint(hand, 0, -0.1, 0.012 + f * 0.038, f * -0.16, 0, -sx * 0.35);
        mesh(fj, loft([[-0.065, 0.014, 0.014], [0.0, 0.019, 0.019]], 5, () => 0.05), skin);
        mesh(fj, spike(0.015, 0.09, 4), bone, 0, -0.058, 0, Math.PI, 0, -sx * 0.45);
      }
      const th = joint(hand, -sx * 0.02, -0.04, 0.05, -0.75);
      mesh(th, loft([[-0.055, 0.014, 0.014], [0.0, 0.02, 0.02]], 5, () => 0.05), skin);
      mesh(th, spike(0.014, 0.07, 4), bone, 0, -0.05, 0, Math.PI + 0.3);
      j['handTip' + side] = joint(hand, 0, -0.13, 0.05);
    }

    // goat legs: heavy thigh forward, shin back, short hock, cloven hoof
    for (const [side, sx] of [['L', 1], ['R', -1]]) {
      const th = j['thigh' + side] = joint(j.hips, sx * 0.125, -0.03, 0, -0.42, 0, sx * 0.17);
      mesh(th, limb([[-0.43, 0.066, 0.072], [-0.33, 0.082, 0.092], [-0.18, 0.108, 0.13, 0.012], [-0.06, 0.112, 0.128], [0.05, 0.075, 0.085]], 8, fade(0.62, 0.32, 0.42)), skin);
      const kn = j['shin' + side] = joint(th, 0, -0.42, 0, 0.95, 0, -sx * 0.06);
      mesh(kn, blob(0.088, 0.95, 1, 1, () => 0.38), skin, 0, 0, 0.012);
      mesh(kn, limb([[-0.35, 0.042, 0.048], [-0.24, 0.056, 0.066, -0.008], [-0.11, 0.076, 0.094, -0.022], [0.0, 0.062, 0.07]], 7, fade(0.3, 0.02, 0.26)), skin);
      const an = j['foot' + side] = joint(kn, 0, -0.34, 0, -0.78, 0, -sx * 0.05);
      mesh(an, limb([[-0.22, 0.056, 0.062, 0.012], [-0.12, 0.044, 0.05], [0.0, 0.05, 0.06, -0.008], [0.04, 0.025, 0.03, -0.02]], 7, () => 0.05), skin);
      const toes = j['toes' + side] = joint(an, 0, -0.2, 0.01, 0.25);
      for (const f of [-1, 1])
        mesh(toes, loft([[-0.09, 0.043, 0.088, 0.045], [-0.045, 0.038, 0.07, 0.026], [0.01, 0.026, 0.045, 0.004]], 6), bone, f * 0.036, 0, 0, 0, f * 0.12);
    }
  }

  // Bat wings on the shoulder blades. Built once in the XY plane (X outwards, Y up); the right one is mirrored.
  _buildWings() {
    const { m, j } = this;
    const dark = () => 0.08;
    // inner part: arm bone and the membrane down to the body; outer part (behind the wrist): fingers
    const elbow = [0.3, 0.2, -0.03], wrist = [0.52, 0.52, 0];
    const rib = [0.4, -0.34, -0.03], tail = [0.1, -0.12, -0.02];
    // the outer part turns around the rib, so the membrane never tears along it
    const hinge = Math.atan2(rib[0] - wrist[0], wrist[1] - rib[1]), hc = Math.cos(hinge), hs = Math.sin(hinge);
    const rel = ([x, y, z]) => { x -= wrist[0]; y -= wrist[1]; return [x * hc + y * hs, y * hc - x * hs, z - wrist[2]]; };
    const f1 = [[0.8, 0.3, 0.0], [0.93, -0.08, -0.02], [0.86, -0.62, 0.05]];   // leading finger
    const f2 = [[0.66, 0.12, 0.05], [0.64, -0.46, 0.04]];                      // middle finger
    const shade = (x, y) => 0.3 + 0.35 * THREE.MathUtils.clamp(0.45 - y, 0, 1);
    for (const [side, sx] of [['L', 1], ['R', -1]]) {
      const w = j['wing' + side] = joint(j.chest, sx * 0.09, 0.24, -0.14, 0.12, sx * 0.62, 0);
      w.scale.set(sx * WING_SIZE, WING_SIZE, WING_SIZE);
      const inner = mesh(w, facets([
        [[0, 0.02, 0], elbow, tail], [elbow, [0.3, -0.08, -0.07], tail], [elbow, [0.455, 0.06, 0.02], [0.3, -0.08, -0.07]],
        [elbow, wrist, [0.455, 0.06, 0.02]], [tail, [0.3, -0.08, -0.07], [0.22, -0.15, -0.03]],
        [[0.3, -0.08, -0.07], rib, [0.22, -0.15, -0.03]], [[0.3, -0.08, -0.07], [0.455, 0.06, 0.02], rib]
      ], shade), m.membrane);
      const bones = [
        mesh(w, tube([[0, 0, 0], [0.16, 0.13, -0.02], elbow, [0.42, 0.37, -0.015], wrist], [0.045, 0.034, 0.036, 0.026, 0.032], 5, dark), m.skin),
        mesh(w, tube([wrist, [0.455, 0.06, 0.02], rib], [0.02, 0.016, 0.002], 5, dark), m.skin)
      ];
      const o = j['wingTip' + side] = joint(w, ...wrist, 0, 0, hinge);
      o.rotation.order = 'ZYX';   // so that rotation.y folds around the rib itself
      const M1 = [0.62, -0.16, 0], M2 = [0.78, -0.12, -0.06];
      const outer = mesh(o, facets([
        [wrist, f2[0], [0.455, 0.06, 0.02]], [[0.455, 0.06, 0.02], f2[0], M1], [[0.455, 0.06, 0.02], M1, [0.5, -0.24, -0.02]], [[0.455, 0.06, 0.02], [0.5, -0.24, -0.02], rib],
        [f2[0], f2[1], M1], [M1, f2[1], [0.5, -0.24, -0.02]],
        [wrist, f1[0], f2[0]], [f2[0], f1[0], M2], [f1[0], f1[1], M2], [f2[0], M2, f2[1]], [M2, [0.75, -0.36, -0.02], f2[1]], [M2, f1[1], [0.75, -0.36, -0.02]], [f1[1], f1[2], [0.75, -0.36, -0.02]]
      ].map(t => t.map(rel)), shade), m.membrane);
      bones.push(
        mesh(o, tube([wrist, ...f1].map(rel), [0.03, 0.023, 0.018, 0.002], 5, dark), m.skin),
        mesh(o, tube([wrist, ...f2].map(rel), [0.024, 0.017, 0.002], 5, dark), m.skin),
        mesh(o, tube([[0, -0.01, 0], [0, 0.07, 0.02], [0.05, 0.16, 0.05]], [0.03, 0.02, 0.001], 5), m.bone)   // thumb claw
      );
      if (!WINGS_CATCH_SHOTS) for (const part of [inner, outer, ...bones]) part.raycast = () => {};
    }
  }

  // Scale the rest pose to the requested height and stand it on y = 0.
  _fit(height) {
    this.body.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.body);
    const s = height / (box.max.y - box.min.y);
    this.body.scale.setScalar(s);
    this.baseY = -box.min.y * s;
    this.body.position.y = this.baseY;
    this.height = height;
  }

  _makeHandFire() {
    const f = new THREE.Mesh(new THREE.IcosahedronGeometry(0.06, 1), this.m.fire);
    f.visible = false;
    f.raycast = () => {};   // Raycaster ignores `visible`: never let the flame catch bullets
    this.j.handTipR.add(f);
    return f;
  }

  // World position of the throwing hand, where fireballs start.
  handWorldPosition(out) { return this.j.handTipR.getWorldPosition(out); }

  /**
   * Pose the skeleton for this frame.
   * s = { dt, walkPhase, moveSpeed, attackT (0..1 or -1), meleeT, painT, deadT (seconds since death or -1) }
   */
  update(s) {
    const { j, rest } = this;
    this.time += s.dt;
    for (const [k, r] of Object.entries(rest)) { j[k].rotation.copy(r.rot); j[k].position.copy(r.pos); }
    const t = this.time;
    const walk = Math.min(1, s.moveSpeed / 3);       // 0 idle .. 1 full stride
    const ph = s.walkPhase * 2.4;                    // stride cycle
    const idle = 1 - walk;

    // --- locomotion ---
    for (const [side, off] of [['L', 0], ['R', Math.PI]]) {
      const p = ph + off, sw = Math.sin(p), lift = Math.max(0, Math.cos(p));
      j['thigh' + side].rotation.x -= sw * 0.5 * walk;
      j['shin' + side].rotation.x += lift * 0.55 * walk;
      j['foot' + side].rotation.x -= lift * 0.35 * walk;
      j['toes' + side].rotation.x += (sw > 0 ? 0 : -sw * 0.3) * walk;
      // arms swing against the legs; idle arms hang and twitch a little
      j['upperArm' + (side === 'L' ? 'R' : 'L')].rotation.x -= sw * 0.4 * walk;
      j['forearm' + side].rotation.x -= (0.15 + 0.15 * Math.sin(p + 1)) * walk;
    }
    j.hips.position.y -= Math.abs(Math.sin(ph)) * 0.035 * walk;
    j.hips.rotation.y += Math.sin(ph) * 0.12 * walk;
    j.spine.rotation.z += Math.sin(ph) * 0.05 * walk;
    j.spine.rotation.x += 0.1 * walk;                                 // lean into the run
    // idle: breathing, slow head scan, claws flexing
    const breath = Math.sin(t * 2.2);
    j.chest.rotation.x += breath * 0.03 * idle;
    j.head.rotation.y += Math.sin(t * 0.7) * 0.35 * idle;
    j.head.rotation.x += Math.sin(t * 1.3) * 0.05;
    j.upperArmL.rotation.z += Math.sin(t * 1.1) * 0.05 * idle;
    j.upperArmR.rotation.z -= Math.sin(t * 1.2 + 1) * 0.05 * idle;

    // --- fireball throw (right arm): wind up over the head, then whip forward ---
    this.handFire.visible = false;
    if (s.attackT >= 0) {
      const a = s.attackT;
      const up = a < 0.45 ? ease(a / 0.45) : 1 - ease(Math.min(1, (a - 0.45) / 0.2));
      const fwd = a < 0.45 ? 0 : a < 0.65 ? ease((a - 0.45) / 0.2) : 1 - ease((a - 0.65) / 0.35);
      j.upperArmR.rotation.x += up * 2.9 - fwd * 1.5;   // arm swings back and up over the head
      j.upperArmR.rotation.z -= up * 0.25;
      j.forearmR.rotation.x -= up * 0.6;
      j.chest.rotation.y += up * 0.35 - fwd * 0.45;
      j.spine.rotation.x -= up * 0.2 - fwd * 0.25;
      this.handFire.visible = a < 0.47;
      this.handFire.scale.setScalar(0.6 + up * 0.8 + Math.sin(t * 40) * 0.1);
    }

    // --- wings: slow breathing folds, a beat in step with the run, thrown open to attack ---
    const open = s.attackT >= 0 ? Math.sin(Math.PI * Math.min(1, s.attackT * 1.1)) : s.meleeT >= 0 ? Math.sin(Math.PI * Math.min(1, s.meleeT)) : 0;
    const beat = Math.sin(t * 1.6) * 0.07 * idle + Math.sin(ph) * 0.14 * walk;
    for (const [side, sx] of [['L', 1], ['R', -1]]) {
      j['wing' + side].rotation.y += sx * (beat - open * 0.5 + walk * 0.12);
      j['wing' + side].rotation.z += sx * open * 0.18;
      j['wingTip' + side].rotation.y += 0.25 + beat * 1.5 - open * 0.35;   // mirrored with its parent, so no sx
    }

    // --- melee swipe with both claws ---
    if (s.meleeT >= 0) {
      const a = s.meleeT;
      const raise = a < 0.35 ? ease(a / 0.35) : 0;
      const slash = a < 0.35 ? 0 : 1 - ease((a - 0.35) / 0.65);
      for (const side of ['L', 'R']) {
        j['upperArm' + side].rotation.x += raise * 1.9 - slash * 0.6;
        j['forearm' + side].rotation.x -= raise * 0.6;
      }
      j.spine.rotation.x += slash * 0.25;
    }

    // --- flinch when hit ---
    if (s.painT > 0) {
      const k = Math.sin(Math.PI * Math.min(1, s.painT));
      j.spine.rotation.x -= k * 0.4;
      j.head.rotation.x -= k * 0.35;
      j.upperArmL.rotation.x += k * 0.5;
      j.upperArmR.rotation.x += k * 0.5;
    }
    this.m.skin.emissiveIntensity = this.m.membrane.emissiveIntensity = s.deadT < 0 && s.painT > 0 ? HIT_GLOW * s.painT : 0;
    this.m.eye.color.setHex(s.deadT >= 0 ? 0x2a1608 : 0xffc23a);

    // --- death: collapse backwards and lie on the ground ---
    if (s.deadT >= 0) {
      const d = ease(Math.min(1, s.deadT / 0.7));
      this.body.rotation.x = -d * Math.PI * 0.48;
      this.body.position.y = this.baseY * (1 - d) + d * 0.2;
      this.body.position.z = -d * 0.35;
      // limbs go slack: legs half straighten, arms flop out to the sides
      j.thighL.rotation.x += d * 0.25; j.thighR.rotation.x += d * 0.4;
      j.shinL.rotation.x -= d * 0.35; j.shinR.rotation.x -= d * 0.7;
      j.upperArmL.rotation.z += d * 0.9; j.upperArmR.rotation.z -= d * 1.1;
      j.forearmL.rotation.x += d * 0.45; j.forearmR.rotation.x += d * 0.3;
      for (const [side, sx] of [['L', 1], ['R', -1]]) {   // wings spread flat under the body
        j['wing' + side].rotation.y -= sx * d * 0.62; j['wingTip' + side].rotation.y -= d * 0.25;
      }
      j.head.rotation.x -= d * 0.5;
    } else {
      this.body.rotation.x = 0;
      this.body.position.y = this.baseY;
      this.body.position.z = 0;
    }
  }
}
