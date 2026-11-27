// Hitscan weapons: pistol (key 1), shotgun (key 2, 9 pellets of buckshot) and railgun (key 3,
// one heavy shot with a green trail). They share the ammo pool and the hit effects.
// Holds the selected weapon, switching (lower the old one, raise the new one), cooldown, raycast,
// muzzle flash and recoil state for the HUD and the viewmodel.
import * as THREE from '../lib/three.module.js';
import { WEAPON, WEAPONS, RAILGUN_BEAM } from './config.js';
import { sfx } from './audio.js';

export class Weapon {
  constructor(camera, world, particles, beams) {
    this.camera = camera;
    this.world = world;
    this.particles = particles;
    this.beams = beams;
    this.ray = new THREE.Raycaster();
    this.ray.far = WEAPON.range;
    this._fwd = new THREE.Vector3(); this._right = new THREE.Vector3(); this._up = new THREE.Vector3();
    this._dir = new THREE.Vector3(); this._origin = new THREE.Vector3();
    this._end = new THREE.Vector3(); this._start = new THREE.Vector3();
    // Light is created once with intensity 0: adding/removing lights forces shader recompiles.
    this.muzzleLight = new THREE.PointLight(0xffc070, 0, 20);
    this.muzzleLight.position.set(0, 0, -1);
    camera.add(this.muzzleLight);
    this.reset();
  }

  reset() {
    this.current = WEAPON.start;   // name of the weapon in hand, a key of WEAPONS
    this.next = null;              // weapon being switched to
    this.switchTimer = 0;          // counts down through a switch: first half lowers, second half raises
    this.cooldown = 0;
    this.flash = 0;   // seconds the muzzle flash stays visible
    this.recoil = 0;  // 0..1, opens the crosshair
    this.justFired = false; // consumed by the viewmodel to start its recoil animation
  }

  get stats() { return WEAPONS[this.current]; }

  // 0 = weapon up and ready, 1 = fully lowered (the middle of a switch).
  get holster() {
    if (this.switchTimer <= 0) return 0;
    const half = WEAPON.switchTime / 2;
    return this.next ? 1 - (this.switchTimer - half) / half : this.switchTimer / half;
  }

  select(name) {
    if (!WEAPONS[name] || name === (this.next || this.current)) return;
    if (this.next) { this.next = name; return; }          // already lowering: just change the target
    // start lowering from wherever the gun is now (it may still be coming up from a previous switch)
    this.switchTimer = WEAPON.switchTime - this.holster * WEAPON.switchTime / 2;
    this.next = name;
  }

  update(dt) {
    this.cooldown -= dt;
    this.flash -= dt;
    this.recoil = Math.max(0, this.recoil - dt * 5);
    this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - dt * 30);
    if (this.switchTimer > 0) {
      this.switchTimer -= dt;
      // halfway the old gun is out of sight: swap to the new one, which then comes up
      if (this.next && this.switchTimer <= WEAPON.switchTime / 2) { this.current = this.next; this.next = null; }
      if (this.switchTimer < 0) this.switchTimer = 0;
    }
  }

  // Targets are objects that implement { hitTarget (Object3D), alive, takeDamage(n) }.
  tryFire(player, targets) {
    if (this.cooldown > 0 || this.switchTimer > 0 || !player.alive) return;
    if (player.ammo <= 0) { sfx.empty(); this.cooldown = 0.3; return; }

    const w = this.stats;
    player.ammo--;
    this.cooldown = w.cooldown;
    this.flash = 0.07;
    this.recoil = w.crosshairKick;
    this.justFired = true;
    this.muzzleLight.color.setHex(w.light);
    this.muzzleLight.intensity = 3.5;
    sfx[w.sound]();

    // aim frame of the camera; each pellet flies in a random direction inside the spread cone
    this.camera.updateMatrixWorld();
    this.camera.getWorldPosition(this._origin);
    this.camera.matrixWorld.extractBasis(this._right, this._up, this._fwd);
    this._fwd.negate();   // the camera looks down its -Z
    const live = targets.filter(t => t.alive);
    const solids = [...this.world.solids, ...live.map(t => t.hitTarget)];
    const cone = THREE.MathUtils.degToRad(w.spread);
    const damage = new Map();   // target -> total damage of this shot, applied once at the end
    const many = w.pellets > 1;

    for (let i = 0; i < w.pellets; i++) {
      const r = Math.tan(cone * Math.sqrt(Math.random())), a = Math.random() * Math.PI * 2;   // even over the cone
      this._dir.copy(this._fwd).addScaledVector(this._right, r * Math.cos(a)).addScaledVector(this._up, r * Math.sin(a)).normalize();
      this.ray.set(this._origin, this._dir);
      const hit = this.ray.intersectObjects(solids, true)[0];
      if (w.beam) this._trail(hit ? hit.point : this._end.copy(this._dir).multiplyScalar(WEAPON.range).add(this._origin));
      if (!hit) continue;
      const target = live.find(t => isPartOf(hit.object, t.hitTarget));
      if (target) {
        damage.set(target, (damage.get(target) || 0) + w.damage);
        this.particles.burst(hit.point, 0xb01010, many ? 3 : 7, 3);
      } else {
        this.particles.burst(hit.point, 0xa89878, many ? 2 : 5, 1.6);
      }
      if (w.beam) this.particles.burst(hit.point, RAILGUN_BEAM.color, 8, 2.5);   // green sparks where the rail lands
    }
    // one hit per target per shot: pain, alert and death fire once, however many pellets landed
    for (const [target, amount] of damage) target.takeDamage(amount);
  }
}

// The trail leaves from just below and right of the eye, where the gun would be, and ends at `to`.
Weapon.prototype._trail = function (to) {
  const [r, d, f] = RAILGUN_BEAM.start;
  this._start.copy(this._origin).addScaledVector(this._right, r).addScaledVector(this._up, d).addScaledVector(this._fwd, -f);
  this.beams.fire(this._start, to);
};

function isPartOf(obj, root) {
  for (let o = obj; o; o = o.parent) if (o === root) return true;
  return false;
}
