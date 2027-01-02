// First-person weapons rendered in their own pass: a procedural chrome double-barrel shotgun and
// the pistol model (js/pistolModel.js) and the jar-and-flask railgun (js/railgunModel.js). Only the gun in hand is shown; switching lowers one gun
// out of view and raises the other.
//
// The guns live in a separate scene with their own camera and are drawn after the world
// with the depth buffer cleared, so they never clip into walls (standard FPS "viewmodel").
import * as THREE from '../lib/three.module.js';
import { VIEWMODEL } from './config.js';
import { reduceMotion } from './utils.js';
import { loadPistol } from './pistolModel.js';
import { buildRailgun, animateRailgun } from './railgunModel.js';

// ---------- materials ----------

// Small studio-like environment for reflections: chrome is only as good as what it reflects.
function createEnvironment(renderer) {
  const env = new THREE.Scene();
  const g = new THREE.SphereGeometry(10, 32, 16), p = g.attributes.position, cols = [];
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / 10; // -1 bottom .. 1 top
    // mostly neutral studio greys so chrome reads as chrome, with a faint warm bias from the hellish sky
    const sky = new THREE.Color(0.9, 0.88, 0.86), horizon = new THREE.Color(0.32, 0.27, 0.25), ground = new THREE.Color(0.05, 0.04, 0.04);
    const c = t > 0 ? horizon.clone().lerp(sky, Math.pow(t, 0.6)) : horizon.clone().lerp(ground, Math.pow(-t, 0.5));
    cols.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  env.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  // bright "softbox" panels give the chrome its crisp highlight streaks
  const panel = (w, h, color, x, y, z) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m);
  };
  panel(7, 1.4, 0xffffff, 0, 7, -3);
  panel(1.6, 6, 0xf4f0ea, -7, 2, 2);
  panel(3, 3, 0xffb070, 6, 1, -5);   // one warm panel = glow of the fiery world

  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(env, 0.02).texture;
  pmrem.dispose();
  return tex;
}

function woodTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#5a2c14'; g.fillRect(0, 0, 512, 128);
  // grain: wavy dark and light streaks along the length
  for (let i = 0; i < 90; i++) {
    const y0 = Math.random() * 128, amp = 2 + Math.random() * 5, freq = 0.005 + Math.random() * 0.01, ph = Math.random() * 6;
    g.strokeStyle = Math.random() < 0.6 ? `rgba(40,16,6,${0.15 + Math.random() * 0.35})` : `rgba(150,82,40,${0.15 + Math.random() * 0.3})`;
    g.lineWidth = 0.6 + Math.random() * 2.2;
    g.beginPath();
    for (let x = 0; x <= 512; x += 8) g.lineTo(x, y0 + Math.sin(x * freq + ph) * amp);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2.5, 7); // extrusion UVs are in metres, so tile the grain densely
  t.anisotropy = 4;
  return t;
}

function createMaterials(envMap) {
  const wood = woodTexture();
  return {
    chrome: new THREE.MeshStandardMaterial({ color: 0xe6e8ec, metalness: 1, roughness: 0.1, envMap, envMapIntensity: 1.3 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x6c7078, metalness: 1, roughness: 0.32, envMap, envMapIntensity: 1 }),
    blued: new THREE.MeshStandardMaterial({ color: 0x23262c, metalness: 0.9, roughness: 0.38, envMap, envMapIntensity: 0.8 }),
    bore: new THREE.MeshBasicMaterial({ color: 0x050505 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xd8a84a, metalness: 1, roughness: 0.25, envMap }),
    wood: new THREE.MeshPhysicalMaterial({ map: wood, color: 0xffffff, roughness: 0.55, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.25, envMap, envMapIntensity: 0.6 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x18120f, roughness: 0.9 }),
    hull: new THREE.MeshStandardMaterial({ color: 0xa8141a, roughness: 0.45, metalness: 0, envMap, envMapIntensity: 0.4 }),   // red plastic shell
    hullDark: new THREE.MeshStandardMaterial({ color: 0x6e0c10, roughness: 0.6 })   // folded crimp at the mouth
  };
}

// ---------- geometry helpers ----------

// Box with rounded long edges: rounded-rect cross-section (w x h) extruded along Z by `len`.
function roundedBox(w, h, len, r, bevel = 0.003) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: len - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 6 });
  g.translate(0, 0, -len / 2 + bevel);
  return g;
}

// Cylinder lying along Z.
function tube(r, len, seg = 32, rTop = r) {
  const g = new THREE.CylinderGeometry(rTop, r, len, seg, 1);
  g.rotateX(Math.PI / 2);
  return g;
}

// Side-profile shape (s = distance backwards, y = up) extruded to `thick` across X.
function profile(points, thick, bevel = 0.004) {
  const s = new THREE.Shape();
  s.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    if (p.length === 4) s.quadraticCurveTo(p[0], p[1], p[2], p[3]); else s.lineTo(p[0], p[1]);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: thick - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 12 });
  g.translate(0, 0, -thick / 2 + bevel);
  g.rotateY(-Math.PI / 2); // shape X (backwards) -> world +Z, extrusion -> world X
  return g;
}

// ---------- the shotgun ----------
// Units are metres. Origin = centre of the receiver, barrels point to -Z.

function buildShotgun(m) {
  const gun = new THREE.Group();
  const add = (geo, mat, x = 0, y = 0, z = 0) => { const mesh = new THREE.Mesh(geo, mat); mesh.position.set(x, y, z); gun.add(mesh); return mesh; };

  const BARREL_R = 0.0175, BARREL_LEN = 0.62, BX = 0.0182, BY = 0.012;
  const front = -0.06, muzzleZ = front - BARREL_LEN;

  // receiver (action) and its darker side plates
  add(roundedBox(0.068, 0.062, 0.13, 0.012), m.chrome, 0, -0.004, 0.005);
  add(roundedBox(0.07, 0.03, 0.09, 0.008), m.steel, 0, -0.012, 0.012);
  // screws on both side plates
  for (const sx of [-0.0352, 0.0352]) {
    for (const [sy, sz] of [[-0.004, -0.025], [-0.018, 0.04], [0.012, 0.045]]) {
      const screw = add(new THREE.CylinderGeometry(0.0035, 0.0035, 0.002, 16), m.brass, sx, sy, sz);
      screw.rotation.z = Math.PI / 2;
    }
  }
  // hinge pin
  const HINGE_Y = -0.028, HINGE_Z = front + 0.008;
  const pin = add(tube(0.009, 0.074, 20), m.steel, 0, HINGE_Y, HINGE_Z);
  pin.rotation.y = Math.PI / 2;
  // everything in front of the action pivots on the hinge pin: the gun "breaks open" to reload
  const barrels = new THREE.Group();
  barrels.position.set(0, HINGE_Y, HINGE_Z);
  gun.add(barrels);
  const addB = (geo, mat, x = 0, y = 0, z = 0) => { const mesh = new THREE.Mesh(geo, mat); mesh.position.set(x, y - HINGE_Y, z - HINGE_Z); barrels.add(mesh); return mesh; };
  // top lever right behind the breech, safety slide further back on the tang (as on a real side-by-side)
  const lever = add(roundedBox(0.012, 0.008, 0.05, 0.003, 0.0015), m.chrome, 0.012, 0.03, 0.002);
  lever.rotation.y = -0.35;
  add(roundedBox(0.01, 0.006, 0.018, 0.0025, 0.001), m.blued, 0, 0.029, 0.05);

  // barrels side by side, with a breech step and a muzzle band
  for (const sx of [-BX, BX]) {
    addB(tube(BARREL_R, BARREL_LEN), m.chrome, sx, BY, front - BARREL_LEN / 2);
    addB(tube(BARREL_R * 1.12, 0.07), m.chrome, sx, BY, front - 0.035);       // thicker chamber end
    addB(tube(BARREL_R * 1.06, 0.018), m.steel, sx, BY, muzzleZ + 0.009);     // muzzle band
    addB(tube(BARREL_R * 0.72, 0.004), m.bore, sx, BY, muzzleZ - 0.0005);     // dark bore
    addB(tube(BARREL_R * 0.72, 0.003), m.bore, sx, BY, front - 0.0012);       // open chamber, seen when broken open
  }
  // rib between the barrels on top, and the lower filler rib
  addB(roundedBox(0.012, 0.006, BARREL_LEN, 0.002, 0.001), m.steel, 0, BY + BARREL_R * 0.95, front - BARREL_LEN / 2);
  addB(roundedBox(0.01, 0.012, BARREL_LEN - 0.12, 0.002, 0.001), m.blued, 0, BY - BARREL_R * 0.8, front - (BARREL_LEN - 0.12) / 2 - 0.12);
  // front bead sight
  addB(new THREE.SphereGeometry(0.0035, 16, 12), m.brass, 0, BY + BARREL_R + 0.006, muzzleZ + 0.012);

  // wooden fore-end under the barrels, with a steel latch
  addB(roundedBox(0.058, 0.032, 0.21, 0.013), m.wood, 0, BY - 0.025, front - 0.14);
  addB(roundedBox(0.018, 0.006, 0.03, 0.002, 0.001), m.chrome, 0, BY - 0.047, front - 0.04);

  // trigger guard and trigger
  const guard = add(new THREE.TorusGeometry(0.022, 0.0035, 10, 24, Math.PI * 1.1), m.chrome, 0, -0.04, 0.035);
  guard.rotation.set(0, Math.PI / 2, Math.PI * 0.95);
  const trigger = add(roundedBox(0.006, 0.026, 0.006, 0.002, 0.001), m.steel, 0, -0.048, 0.032);
  trigger.rotation.x = 0.35;

  // stock with a pistol-grip wrist (side profile, s = backwards from the receiver)
  const stock = add(profile([
    [0.06, 0.024],
    [0.2, 0.012, 0.42, -0.006],
    [0.43, -0.012],
    [0.43, -0.12],
    [0.3, -0.112, 0.18, -0.072],
    [0.14, -0.06, 0.12, -0.082],
    [0.1, -0.09, 0.075, -0.066],
    [0.062, -0.034]
  ], 0.046), m.wood, 0, 0, 0);
  stock.position.z = 0.005;
  add(roundedBox(0.048, 0.11, 0.014, 0.008, 0.002), m.rubber, 0, -0.066, 0.443); // butt pad

  // muzzle points (in gun space) for the flash: right barrel first, it fires first
  gun.userData.muzzles = [new THREE.Vector3(BX, BY, muzzleZ - 0.02), new THREE.Vector3(-BX, BY, muzzleZ - 0.02)];
  // breech face of each chamber (in hinge space), same order: where the spent shells leave
  gun.userData.barrels = barrels;
  gun.userData.chambers = [new THREE.Vector3(BX, BY - HINGE_Y, front - HINGE_Z), new THREE.Vector3(-BX, BY - HINGE_Y, front - HINGE_Z)];
  return gun;
}

// ---------- 12 gauge shell ----------
// Red plastic hull, brass head with a rim and a primer. Base at the origin facing +Z (as it sits in
// the chamber, toward the shooter), mouth with a folded crimp toward -Z. Sized to the model's bore.

function buildShell(m) {
  const shell = new THREE.Group();
  const add = (geo, mat, z) => { const mesh = new THREE.Mesh(geo, mat); mesh.position.z = z; shell.add(mesh); };
  const R = 0.0122, HEAD = 0.016, HULL = 0.058;
  add(tube(R * 1.13, 0.0022, 24), m.brass, -0.0011);                     // rim
  add(tube(R * 1.02, HEAD, 24), m.brass, -HEAD / 2);                      // brass head
  add(tube(0.0036, 0.0008, 12), m.steel, 0.0003);                         // primer
  add(tube(R, HULL, 24), m.hull, -0.004 - HULL / 2);                      // hull
  add(tube(R * 0.55, 0.004, 24, R), m.hullDark, -0.004 - HULL - 0.002);  // crimp, narrowing to the mouth
  return shell;
}

// 0 -> 1 -> 0 over t in 0..1: rises until `rise`, holds, falls between `fallStart` and `fallEnd`.
function holdCurve(t, rise, fallStart, fallEnd) {
  const ss = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
  return ss(t / rise) * (1 - ss((t - fallStart) / (fallEnd - fallStart)));
}

// Position and pitch of a gun that put its sights on the view axis (the camera sits at the origin and
// looks down -Z): the front sight right behind the rear one, the rear one `distance` from the eye.
function sightPose({ rear, front }, distance) {
  const pitch = -Math.atan2(front.y - rear.y, rear.z - front.z);
  const p = rear.clone().applyAxisAngle(new THREE.Vector3(1, 0, 0), pitch);
  return { x: -p.x, y: -p.y, z: -distance - p.z, pitch, yaw: 0 };
}

// ---------- viewmodel controller ----------

export class ViewModel {
  constructor(renderer, fireTexture) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(VIEWMODEL.fov, innerWidth / innerHeight, 0.01, 10);

    const envMap = createEnvironment(renderer);
    this.materials = createMaterials(envMap);

    // lighting tuned to match the hellish world: warm key from above, dim red fill from below
    this.scene.add(new THREE.HemisphereLight(0xfff0e6, 0x2a0c06, 0.55 * Math.PI));
    const key = new THREE.DirectionalLight(0xffffff, 1.0 * Math.PI);
    key.position.set(-1, 2, 1);
    this.scene.add(key);
    this.flashLight = new THREE.PointLight(0xffb050, 0, 1.6, 2);
    this.scene.add(this.flashLight);

    this.root = new THREE.Group();   // animated: bob, sway, recoil, switching
    this.scene.add(this.root);
    this.fireTexture = fireTexture;

    // one entry per weapon: { group, cfg, flashes, mixer?, fire? }
    this.guns = {};
    const shotgun = buildShotgun(this.materials);
    this.guns.shotgun = this._addGun(shotgun, VIEWMODEL.shotgun, shotgun.userData.muzzles);
    // the pistol is a glTF model: its slot stays empty until the file has loaded
    this.guns.pistol = this._addGun(new THREE.Group(), VIEWMODEL.pistol, []);
    const railgun = buildRailgun(envMap);
    this.guns.railgun = this._addGun(railgun, VIEWMODEL.railgun, railgun.userData.muzzles);
    for (const f of this.guns.railgun.flashes) f.material.color.setHex(0x60ff80);   // green muzzle flash
    this.time = 0;
    loadPistol(envMap, VIEWMODEL.pistol.length).then(p => {
      const gun = this.guns.pistol;
      gun.group.add(p.object);
      gun.flashes = this._makeFlashes(gun.group, [p.muzzle]);
      gun.mixer = p.mixer;
      gun.fire = p.fire;
      gun.slide = p.slide;
      gun.frame = p.frame;
      gun.aimPose = sightPose(p.sights, gun.cfg.aim.distance);
      gun.magazine = p.magazine;
      if (p.magazine) gun.group.add(p.magazine.loose);
    }).catch(err => console.error('Pistol model failed to load', err));

    this.sway = new THREE.Vector2();
    this.lastYaw = null;
    this.lastPitch = 0;
    this.kick = 0;        // spring-driven recoil, 0 = rest
    this.kickVel = 0;

    // spent shotgun shells in flight: { mesh, vel, axis, spin, life }
    this.shellTemplate = buildShell(this.materials);
    this.shells = [];
    this.ejectPending = 0;   // shells to throw out once the barrels are open
    this._q = new THREE.Quaternion();

    this.droppedMags = [];   // empty pistol magazines on their way down: { mesh, axis, slid, speed, vel, spin, life }
    this.dip = 0;            // 0..1, how far the gun is in its reload pose
    this.lastReload = 0;     // reload progress on the previous frame, to catch the moments in between
  }

  _addGun(group, cfg, muzzles) {
    group.visible = false;
    this.root.add(group);
    return { group, cfg, flashes: this._makeFlashes(group, muzzles) };
  }

  _makeFlashes(group, muzzles) {
    return muzzles.map(p => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.fireTexture, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      s.position.copy(p);
      s.visible = false;
      group.add(s);
      return s;
    });
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  update(dt, player, weapon, alpha = 1) {
    // look sway: the gun lags behind fast mouse movement, then settles
    if (this.lastYaw === null) { this.lastYaw = player.yaw; this.lastPitch = player.pitch; }
    const dYaw = player.yaw - this.lastYaw, dPitch = player.pitch - this.lastPitch;
    this.lastYaw = player.yaw; this.lastPitch = player.pitch;
    const S = VIEWMODEL.swayAmount;
    this.sway.x = THREE.MathUtils.clamp(this.sway.x + dYaw * S, -0.04, 0.04);
    this.sway.y = THREE.MathUtils.clamp(this.sway.y + dPitch * S, -0.04, 0.04);
    const settle = 1 - Math.exp(-dt * 9);
    this.sway.multiplyScalar(1 - settle);

    // only the gun in hand is visible
    const gun = this.guns[weapon.current];
    if (gun !== this.active) this.dip = this.lastReload = 0;
    this.active = gun;
    for (const g of Object.values(this.guns)) g.group.visible = g === gun;
    if (gun.mixer) gun.mixer.update(dt);
    this.time += dt;
    if (gun === this.guns.railgun) {   // glow dims after a shot and comes back as it recharges
      const charge = 1 - THREE.MathUtils.clamp(weapon.cooldown / weapon.stats.cooldown, 0, 1);
      animateRailgun(gun.group, dt, this.time, charge);
    }

    // reload: the gun moves into its reload pose (VIEWMODEL.*.reloadPose) and back
    if (weapon.justReloaded) {
      weapon.justReloaded = false;
      if (gun.cfg.breakAngle) this.ejectPending = weapon.reloadSpent;
    }

    // recoil spring: a shot injects velocity, the spring pulls back to rest
    if (weapon.justFired) {
      this.kickVel += gun.cfg.recoilImpulse * (1 + 0.6 * (weapon.lastShots - 1));   // a double kicks harder
      weapon.justFired = false;
      // the pistol's own animation: slide back and trigger; sped up to fit between shots
      if (gun.fire) { gun.fire.timeScale = Math.max(1, gun.fire.getClip().duration / weapon.stats.cooldown); gun.fire.reset().play(); }
    }
    this._updatePistol(dt, weapon);
    const k = 160, damp = 16;
    this.kickVel += (-k * this.kick - damp * this.kickVel) * dt;
    this.kick += this.kickVel * dt;

    // walk bob: figure-eight, damped when standing or airborne
    const moving = Math.min(1, player.speed / 8) * (player.ground ? 1 : 0.2);
    const bobAmt = reduceMotion ? 0 : VIEWMODEL.bobAmount * moving;
    const bob = player.viewBob(alpha);   // between the last two simulation ticks, like the camera
    const bx = Math.cos(bob * 0.5) * bobAmt;
    const by = -Math.abs(Math.sin(bob * 0.5)) * bobAmt * 0.7;

    const [px, py, pz] = gun.cfg.position;
    // the gun also dips a little on landing, slightly more than the camera
    const land = player.viewLandOffset(alpha) * 0.3;
    // switching: the gun drops down and tilts away, eased so it starts and stops softly
    const h = weapon.holster, drop = h * h * (3 - 2 * h);
    const rl = weapon.reloadProgress;
    // snap into the pose, hold it while loading, come back at the end; a cancelled reload eases out of it
    this.dip = rl > 0 && gun.cfg.poseTiming ? holdCurve(rl, ...gun.cfg.poseTiming) : this.dip * Math.exp(-dt * 18);
    const dip = this.dip;
    const [rx, ry, rz, ra, rb, rc] = gun.cfg.reloadPose || [0, 0, 0, 0, 0, 0];   // offset and turn at the height of a reload
    // aiming: the gun steadies, and one with iron sights slides from the hip pose onto the line of sight
    const aim = gun.cfg.aim ? weapon.aimEase : 0;
    const steady = aim ? THREE.MathUtils.lerp(1, gun.cfg.aim.steady, aim) : 1;
    const kick = aim ? this.kick * THREE.MathUtils.lerp(1, gun.cfg.aim.recoil, aim) : this.kick;
    const sx = this.sway.x * steady, sy = this.sway.y * steady;
    const pose = gun.aimPose || { x: px, y: py, z: pz, pitch: gun.cfg.pitch || 0, yaw: gun.cfg.yaw };   // no sights: stays at the hip
    const mix = (hip, aimed) => hip + (aimed - hip) * aim;
    this.root.position.set(
      mix(px, pose.x) + bx * steady - sx * 0.6 + dip * rx,
      mix(py, pose.y) + (by + land) * steady + sy * 0.4 - kick * 0.02 - drop * 0.3 + dip * ry,
      mix(pz, pose.z) + kick * 0.09 + dip * rz);
    this.root.rotation.set(
      mix(gun.cfg.pitch || 0, pose.pitch) + sy * 0.5 + kick * 0.35 - drop * 0.7 + dip * ra,
      mix(gun.cfg.yaw, pose.yaw) + sx + dip * rb,
      -sx * 0.8 + dip * rc);

    // the barrels swing down on the hinge (they close a little before the gun comes back up)
    const barrels = gun.group.userData.barrels;
    if (barrels) barrels.rotation.x = rl > 0 ? -gun.cfg.breakAngle * holdCurve(rl, ...gun.cfg.barrelTiming) : 0;
    if (this.ejectPending && (!weapon.reloading || weapon.current !== 'shotgun')) this.ejectPending = 0;   // reload cancelled
    if (this.ejectPending && rl >= gun.cfg.ejectAt) { this._ejectShells(gun, this.ejectPending); this.ejectPending = 0; }
    this._updateShells(dt);

    // the muzzle flip inside the Fire animation is damped by the same amount as the kick
    if (aim && gun.frame && gun.fire && gun.fire.isRunning()) {
      const { bone, position, quaternion } = gun.frame, still = aim * (1 - gun.cfg.aim.recoil);
      bone.position.lerp(position, still);
      bone.quaternion.slerp(quaternion, still);
    }

    // muzzle flash
    const flashing = weapon.flash > 0;
    const oneBarrel = weapon.stats.barrels === gun.flashes.length;   // only the barrel that fired flashes
    for (const [i, f] of gun.flashes.entries()) {
      f.visible = flashing && (!oneBarrel || weapon.lastBarrel < 0 || i === weapon.lastBarrel);
      if (flashing) {
        f.material.rotation = Math.random() * Math.PI * 2;
        f.scale.setScalar((0.09 + Math.random() * 0.05) * gun.cfg.flashSize * (aim ? THREE.MathUtils.lerp(1, gun.cfg.aim.flash, aim) : 1));
      }
    }
    this.flashLight.intensity = flashing ? 3 * Math.PI : 0;
    if (flashing) this.flashLight.position.set(this.root.position.x, this.root.position.y + 0.05, this.root.position.z - 0.5);
  }

  // Pistol reload, driven by the reload progress (VIEWMODEL.pistol.magazineTiming): the old magazine
  // falls out of the grip, a fresh one comes up from below, lines up and is pushed home. An empty gun
  // stands with its slide locked back until the new magazine is in.
  _updatePistol(dt, weapon) {
    const gun = this.guns.pistol, { slide, magazine: mag, cfg } = gun, t = cfg.magazineTiming;
    this._updateDroppedMags(dt);
    if (weapon.current !== 'pistol') return;
    const rl = weapon.reloadProgress, was = this.lastReload;
    this.lastReload = rl;
    const passed = at => was < at && rl >= at;

    if (mag) {
      if (passed(t.drop)) this._dropMagazine(gun);
      if (passed(t.seated)) this.kickVel += cfg.seatKick;   // the slap that seats it
      // a reload cancelled by switching guns: whatever was missing stays missing until the gun is out of sight
      if (rl > 0 || !weapon.next) {
        mag.inGun.visible = rl <= 0 || rl < t.drop || rl >= t.seated;
        mag.loose.visible = rl >= t.enter && rl < t.seated;
      }
      if (mag.loose.visible) {
        const come = THREE.MathUtils.smoothstep(rl, t.enter, t.aligned);          // up to the mouth of the grip...
        const push = Math.pow(THREE.MathUtils.clamp((rl - t.aligned) / (t.seated - t.aligned), 0, 1), 1.6);   // ...and in, faster and faster
        const away = 1 - come;
        mag.loose.position.copy(mag.rest).addScaledVector(mag.axis, mag.length * (1.05 * (1 - push) + 1.6 * away));
        mag.loose.position.x -= 0.05 * away;
        mag.loose.rotation.set(0.5 * away, 0, -0.5 * away);
      }
    }

    if (slide) {
      const empty = weapon.mags.pistol === 0;
      if (empty && passed(t.slide)) this.kickVel += cfg.slideKick;
      const forward = rl > 0 ? THREE.MathUtils.clamp((rl - t.slide) / 0.02, 0, 1) : 0;   // snaps shut in ~40 ms
      // the last shot's own animation takes the slide back; from its peak on it stays there
      const firing = gun.fire && gun.fire.isRunning();
      if (empty && !(firing && gun.fire.time < slide.backTime)) slide.bone.position.lerpVectors(slide.back, slide.rest, forward);
      else if (!firing) slide.bone.position.copy(slide.rest);
    }
  }

  // Lets go of the magazine in the grip: from here on it lives in the viewmodel scene, on its own.
  _dropMagazine(gun) {
    const { loose, rest, axis, length } = gun.magazine;
    this.root.updateMatrixWorld(true);
    const mesh = loose.clone();
    mesh.visible = true;
    mesh.position.copy(rest).applyMatrix4(gun.group.matrixWorld);
    gun.group.getWorldQuaternion(mesh.quaternion);
    this.scene.add(mesh);
    this.droppedMags.push({
      mesh, length, slid: 0, speed: 0.1, life: 1.5,
      axis: axis.clone().transformDirection(gun.group.matrixWorld),
      vel: new THREE.Vector3(),
      spin: new THREE.Vector3(2.5 + Math.random() * 2, (Math.random() - 0.5) * 3, 2 + Math.random() * 2)   // lazy tumble
    });
  }

  _updateDroppedMags(dt) {
    for (let i = this.droppedMags.length - 1; i >= 0; i--) {
      const m = this.droppedMags[i], p = m.mesh.position;
      if (m.slid < m.length) {   // still inside the grip: slides along it, held back by friction
        m.speed += 3 * dt;
        m.slid += m.speed * dt;
        p.addScaledVector(m.axis, m.speed * dt);
        m.vel.copy(m.axis).multiplyScalar(m.speed);
      } else {                   // clear of it: free fall
        m.vel.y -= 9.8 * dt;
        p.addScaledVector(m.vel, dt);
        m.mesh.rotation.x += m.spin.x * dt; m.mesh.rotation.y += m.spin.y * dt; m.mesh.rotation.z += m.spin.z * dt;
      }
      m.life -= dt;
      if (m.life <= 0 || p.y < -1) { this.scene.remove(m.mesh); this.droppedMags.splice(i, 1); }
    }
  }

  // The ejectors throw the spent shells out of the open chambers. Most of them arc up and across
  // the whole screen to the left; now and then one comes straight back into the shooter's face.
  // The viewmodel camera sits at the origin looking down -Z, so +Z is toward the eye.
  _ejectShells(gun, count) {
    const { barrels, chambers } = gun.group.userData;
    this.root.updateMatrixWorld(true);
    barrels.getWorldQuaternion(this._q);
    for (let i = 0; i < Math.min(count, chambers.length); i++) {
      const mesh = this.shellTemplate.clone();
      mesh.position.copy(chambers[i]).applyMatrix4(barrels.matrixWorld);
      mesh.quaternion.copy(this._q);
      this.scene.add(mesh);
      const r = Math.random;
      const vel = r() < 0.75
        ? new THREE.Vector3(-1.3 - r() * 0.6, 1.45 + r() * 0.75, 0.1 + r() * 0.3)  // across the screen, up and left (~0.3 s)
        : new THREE.Vector3(-0.2 - r() * 0.3, 1.5 + r() * 0.35, 1.9 + r() * 0.4);  // into the face
      if (i === 1) vel.y -= 0.25;   // the left barrel's shell a little lower, so the pair spreads
      this.shells.push({
        mesh,
        vel,
        axis: new THREE.Vector3(1, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6).normalize(),
        spin: (14 + Math.random() * 10) * (Math.random() < 0.5 ? -1 : 1),
        delay: i * 0.03,   // the second ejector kicks a hair later
        life: 1.6
      });
    }
  }

  _updateShells(dt) {
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      if (s.delay > 0) { s.delay -= dt; continue; }
      s.vel.y -= 9.8 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotateOnAxis(s.axis, s.spin * dt);
      s.life -= dt;
      const p = s.mesh.position;
      if (s.life <= 0 || p.z > 0.4 || p.y < -1 || p.x < -1.5) {   // gone behind us, below or off to the left
        this.scene.remove(s.mesh);
        this.shells.splice(i, 1);
      }
    }
  }

  // Where the active gun's muzzle is on screen ({ x, y } in -1..1) and how far from the eye (m).
  muzzleOnScreen() {
    const gun = this.active, f = gun && gun.flashes[0];
    if (!f) return null;
    this.root.updateMatrixWorld();
    const p = f.getWorldPosition(new THREE.Vector3());   // the viewmodel camera sits at the origin
    const distance = p.length();
    p.project(this.camera);
    return { x: p.x, y: p.y, distance };
  }

  render(renderer) {
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }
}
