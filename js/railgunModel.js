// First-person railgun, built in code like the shotgun. The idea comes from a home-made prop:
// two jars joined by a clear tapered flask. Here the flask is filled with glowing green liquid with
// bubbles rising through it, a corrugated hose runs along the side and three coil rings sit on the
// flask like the rails of a railgun. Units are metres; the barrel points to -Z, the back end
// (the big black cap) is nearest the camera.
import * as THREE from '../lib/three.module.js';

// ---------- helpers ----------

// Cylinder along Z between z0 (back) and z1 (front), radii rBack / rFront.
function cylZ(rBack, rFront, z0, z1, seg = 40, open = false) {
  const g = new THREE.CylinderGeometry(rFront, rBack, Math.abs(z0 - z1), seg, 1, open);
  g.rotateX(-Math.PI / 2);   // cylinder top (+Y) -> -Z (front)
  g.translate(0, 0, (z0 + z1) / 2);
  return g;
}

// Knurled cap: a cylinder whose side is grooved all round (vertical ridges), like a screw lid.
function knurledCap(r, z0, z1, ridges = 48) {
  const g = cylZ(r, r, z0, z1, ridges * 2);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const rr = Math.hypot(v.x, v.y);
    if (rr < r * 0.99) continue;   // caps' centre vertices stay
    const a = Math.atan2(v.y, v.x), k = 1 + 0.012 * Math.cos(a * ridges);
    p.setXY(i, v.x * k, v.y * k);
  }
  g.computeVertexNormals();
  return g;
}

// Corrugated hose along a curve: a tube whose radius ripples `ribsPerMetre` times per metre.
function corrugatedHose(curve, r, ribsPerMetre = 160) {
  const seg = 260, radial = 14;
  const g = new THREE.TubeGeometry(curve, seg, r, radial, false);
  const p = g.attributes.position, length = curve.getLength(), c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const u = i / seg;
    curve.getPointAt(u, c);
    const k = 1 + 0.22 * Math.sin(u * length * ribsPerMetre * Math.PI * 2);
    for (let j = 0; j <= radial; j++) {
      const idx = i * (radial + 1) + j;
      v.fromBufferAttribute(p, idx).sub(c).multiplyScalar(k).add(c);
      p.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

// Label on the front jar: pink-red with rows of tiny "small print" and a darker band (no brand).
function labelTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#e2475e'; g.fillRect(0, 0, 512, 256);
  g.fillStyle = '#b82d44'; g.fillRect(0, 0, 512, 34); g.fillRect(0, 222, 512, 34);
  g.fillStyle = 'rgba(70, 10, 20, 0.55)';
  for (let row = 0; row < 14; row++) {
    let x = 18 + Math.random() * 10;
    const y = 48 + row * 12;
    while (x < 495) { const w = 6 + Math.random() * 26; g.fillRect(x, y, Math.min(w, 495 - x), 4); x += w + 5; }
  }
  g.fillStyle = '#111'; g.fillRect(380, 60, 90, 90);          // a black warning square
  g.fillStyle = '#4dff7a'; g.beginPath(); g.moveTo(425, 72); g.lineTo(462, 138); g.lineTo(388, 138); g.closePath(); g.fill();
  g.fillStyle = '#111'; g.fillRect(421, 95, 8, 24); g.fillRect(421, 124, 8, 8);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

// ---------- the railgun ----------

export function buildRailgun(envMap) {
  const gun = new THREE.Group();
  const add = (geo, mat) => { const m = new THREE.Mesh(geo, mat); gun.add(m); return m; };

  const blackPlastic = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.32, metalness: 0.1, envMap, envMapIntensity: 0.9 });
  const matteBlack = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.75, metalness: 0, envMap, envMapIntensity: 0.4 });
  const label = new THREE.MeshStandardMaterial({ map: labelTexture(), roughness: 0.45, metalness: 0, envMap, envMapIntensity: 0.5 });
  const glass = new THREE.MeshStandardMaterial({
    color: 0xdfffe8, roughness: 0.05, metalness: 0.2, envMap, envMapIntensity: 1.6,
    transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide
  });
  const liquid = new THREE.MeshStandardMaterial({
    color: 0x0a4a18, emissive: 0x1fd04a, emissiveIntensity: 1, roughness: 0.25, metalness: 0,
    transparent: true, opacity: 0.88
  });
  const coil = new THREE.MeshStandardMaterial({ color: 0xc9783a, metalness: 1, roughness: 0.28, envMap });   // copper
  const glowing = new THREE.MeshBasicMaterial({ color: 0x8dffad });

  // back: the big black cap with its rim, nearest the camera
  add(knurledCap(0.066, 0.13, 0.065, 90), blackPlastic);
  add(cylZ(0.07, 0.07, 0.065, 0.045, 64), blackPlastic);                // rim
  add(cylZ(0.062, 0.062, 0.045, 0.035, 48), matteBlack);                // thread collar

  // the clear tapered flask and the green liquid inside it
  const FLASK_BACK = 0.035, FLASK_FRONT = -0.23;
  add(cylZ(0.058, 0.043, FLASK_BACK, FLASK_FRONT, 48, true), glass);
  const fluid = add(cylZ(0.053, 0.039, FLASK_BACK - 0.004, FLASK_FRONT + 0.004, 40), liquid);
  fluid.renderOrder = -1;   // liquid first, the glass over it

  // copper coil rings around the flask, the "rails"
  for (const [z, r] of [[-0.02, 0.0565], [-0.09, 0.0525], [-0.16, 0.048]]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.0035, 10, 64), coil);
    ring.position.z = z;
    gun.add(ring);
  }

  // front: neck ring, the labelled jar, the knurled lid, and a glowing emitter in the muzzle
  add(cylZ(0.047, 0.047, FLASK_FRONT, -0.248, 48), blackPlastic);
  add(cylZ(0.0395, 0.0395, -0.248, -0.37, 48, true), label);
  add(cylZ(0.041, 0.041, -0.248, -0.256, 48), blackPlastic);            // label seams
  add(cylZ(0.041, 0.041, -0.362, -0.37, 48), blackPlastic);
  add(knurledCap(0.0375, -0.37, -0.398, 40), blackPlastic);
  const emitter = add(cylZ(0.018, 0.018, -0.396, -0.401, 24), glowing);
  add(new THREE.TorusGeometry(0.022, 0.003, 8, 32).translate(0, 0, -0.4), blackPlastic);

  // black corrugated hose from the back cap, bowing out to the right, into the front neck ring
  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.052, 0.03, 0.085),
    new THREE.Vector3(0.085, 0.045, 0.02),
    new THREE.Vector3(0.09, 0.04, -0.1),
    new THREE.Vector3(0.068, 0.03, -0.2),
    new THREE.Vector3(0.036, 0.02, -0.24)
  ]);
  add(corrugatedHose(hoseCurve, 0.0105), matteBlack);
  // hose clamps at both ends
  for (const u of [0.02, 0.98]) {
    const clamp = new THREE.Mesh(new THREE.TorusGeometry(0.0125, 0.0028, 8, 24), coil);
    clamp.position.copy(hoseCurve.getPointAt(u));
    clamp.lookAt(clamp.position.clone().add(hoseCurve.getTangentAt(u)));
    gun.add(clamp);
  }

  // bubbles rising forward through the liquid
  const bubbleMat = new THREE.MeshBasicMaterial({ color: 0xc8ffd6, transparent: true, opacity: 0.7 });
  const bubbles = [];
  for (let i = 0; i < 14; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.0035 + Math.random() * 0.003, 8, 6), bubbleMat);
    b.userData = { a: Math.random() * Math.PI * 2, r: Math.random() * 0.03, speed: 0.05 + Math.random() * 0.08, z: FLASK_BACK - Math.random() * 0.26 };
    gun.add(b);
    bubbles.push(b);
  }

  // green light inside the flask: makes the coils, hose and caps glow
  const light = new THREE.PointLight(0x40ff70, 1.2 * Math.PI, 0.5, 2);
  light.position.set(0, 0, -0.1);
  gun.add(light);

  gun.userData = {
    muzzles: [new THREE.Vector3(0, 0, -0.42)],
    liquid, emitter, bubbles, light, flaskBack: FLASK_BACK, flaskFront: FLASK_FRONT
  };
  return gun;
}

// Every frame: bubbles drift forward, the liquid shimmers; `charge` (0 just fired .. 1 ready) dims
// the glow right after a shot and brings it back as the railgun recharges.
export function animateRailgun(gun, dt, time, charge) {
  const u = gun.userData;
  const shimmer = 0.92 + 0.08 * Math.sin(time * 7) * Math.sin(time * 3.1);
  const glow = (0.25 + 0.95 * charge * charge) * shimmer;
  u.liquid.emissiveIntensity = glow;
  u.light.intensity = 1.4 * Math.PI * glow;
  u.emitter.material.color.setHSL(0.37, 1, 0.35 + 0.4 * charge);
  for (const b of u.bubbles) {
    const d = b.userData;
    d.z -= d.speed * dt * (0.4 + charge);
    if (d.z < u.flaskFront + 0.01) d.z = u.flaskBack - 0.005;
    const t = (u.flaskBack - d.z) / (u.flaskBack - u.flaskFront);   // 0 back .. 1 front, the flask narrows
    const rr = d.r * (1 - 0.3 * t);
    d.a += dt * 0.8;
    b.position.set(Math.cos(d.a) * rr, Math.sin(d.a) * rr, d.z);
  }
}
