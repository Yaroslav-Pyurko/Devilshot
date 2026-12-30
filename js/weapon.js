// Hitscan weapons: pistol (key 1), shotgun (key 2, 9 pellets of buckshot) and railgun (key 3,
// one heavy shot with a green trail). They share the hit effects and one reserve of ammo
// (player.ammo). Pistol and shotgun fire from a magazine and reload from that reserve
// (automatically when it runs dry, or with R); the railgun fires straight from the reserve.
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
    this.muzzleLight = new THREE.PointLight(0xffc070, 0, 20, 1)   // decay 1: the r128 default it was tuned with;
    this.muzzleLight.position.set(0, 0, -1);
    camera.add(this.muzzleLight);
    this.reset();
  }

  reset() {
    this._stopReloadSound();
    this.current = WEAPON.start;   // name of the weapon in hand, a key of WEAPONS
    this.next = null;              // weapon being switched to
    this.switchTimer = 0;          // counts down through a switch: first half lowers, second half raises
    this.cooldown = 0;
    this.aim = 0;            // 0 = from the hip, 1 = looking through the sights
    this.stopAiming();
    this.flash = 0;   // seconds the muzzle flash stays visible
    this.recoil = 0;  // 0..1, opens the crosshair
    this.justFired = false; // consumed by the viewmodel to start its recoil animation
    this.reloadTimer = 0;   // > 0 while reloading the weapon in hand
    this.justReloaded = false; // consumed by the viewmodel to start its reload animation
    this.reloadSpent = 0;      // shells fired since the last reload: the shotgun ejects that many
    this.lastBarrel = 0;       // which barrel the last shot came from (guns with `barrels`), -1 = all
    this.lastShots = 1;        // barrels fired by the last shot: a double kicks harder
    // rounds in each magazine; every gun starts loaded and keeps its rounds while holstered
    this.mags = {};
    for (const [name, w] of Object.entries(WEAPONS)) if (w.magazine) this.mags[name] = w.magazine;
  }

  _stopReloadSound() {
    if (this.reloadVoice) { this.reloadVoice.stop(); this.reloadVoice = null; }
  }

  get reloading() { return this.reloadTimer > 0; }
  // 0..1 through the current reload, 0 when not reloading
  get reloadProgress() { return this.reloading ? 1 - this.reloadTimer / this.stats.reloadTime : 0; }
  // rounds left in the magazine of the gun in hand (null for guns without one)
  get loaded() { return this.stats.magazine ? this.mags[this.current] : null; }

  // Aiming, PUBG style: a short press of the right button toggles it, a longer one aims while held.
  // A reload lowers the sights for its duration; switching guns or pausing the game ends aiming.
  pressAim() {
    if (!this.stats.zoom || this.switchTimer > 0) return;
    this.aimWasOn = this.aiming;
    this.aiming = true;
    this.aimHeld = 0;   // seconds the button is down, null = released
  }

  releaseAim() {
    if (this.aimHeld === null) return;
    if (this.aimWasOn || this.aimHeld > WEAPON.aimTapTime) this.aiming = false;
    this.aimHeld = null;
  }

  stopAiming() { this.aiming = false; this.aimWasOn = false; this.aimHeld = null; }

  // `aim` with a soft start and stop, and the magnification it gives right now
  get aimEase() { return this.aim * this.aim * (3 - 2 * this.aim); }
  get zoom() { return 1 + ((this.stats.zoom || 1) - 1) * this.aimEase; }

  _updateAim(dt, player) {
    if (this.aimHeld !== null) this.aimHeld += dt;
    const up = this.aiming && !this.reloading && this.switchTimer <= 0 && player.alive;
    const step = dt / WEAPON.aimTime;
    this.aim = up ? Math.min(1, this.aim + step) : Math.max(0, this.aim - step);
  }

  // Start reloading the gun in hand, if it has a magazine that is not full and there is ammo left.
  reload(player) {
    const w = this.stats;
    if (!w.magazine || this.reloading || this.switchTimer > 0) return;
    if (this.mags[this.current] >= w.magazine || player.ammo <= 0) return;
    this.reloadTimer = w.reloadTime;
    this.reloadSpent = w.magazine - this.mags[this.current];
    this.justReloaded = true;
    if (w.reloadSound) this.reloadVoice = sfx[w.reloadSound](); else if (!w.reloadCues) sfx.reloadStart();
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
    this.reloadTimer = 0;                                    // switching away cancels a reload
    this._stopReloadSound();
    this.stopAiming();
    // start lowering from wherever the gun is now (it may still be coming up from a previous switch)
    this.switchTimer = WEAPON.switchTime - this.holster * WEAPON.switchTime / 2;
    this.next = name;
  }

  // `active` is false while the game is paused: reloads wait too.
  update(dt, player, active = true) {
    this.cooldown -= dt;
    this.flash -= dt;
    this.recoil = Math.max(0, this.recoil - dt * 5);
    this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - dt * 30 * Math.PI);
    if (this.switchTimer > 0) {
      this.switchTimer -= dt;
      // halfway the old gun is out of sight: swap to the new one, which then comes up
      if (this.next && this.switchTimer <= WEAPON.switchTime / 2) { this.current = this.next; this.next = null; this.aim = 0; }
      if (this.switchTimer < 0) this.switchTimer = 0;
    }
    if (!active) return;
    this._updateAim(dt, player);
    if (this.reloading) {
      const before = this.reloadProgress;
      this.reloadTimer -= dt;
      const now = 1 - this.reloadTimer / this.stats.reloadTime;
      for (const [at, sound, emptyOnly] of this.stats.reloadCues || []) {
        if (before < at && now >= at && !(emptyOnly && this.mags[this.current] > 0)) sfx[sound]();
      }
      if (this.reloadTimer <= 0) {   // done: fill the magazine from the reserve
        this.reloadTimer = 0;
        const take = Math.min(this.stats.magazine - this.mags[this.current], player.ammo);
        this.mags[this.current] += take;
        player.ammo -= take;
        this.reloadVoice = null;   // played to its end
        if (!this.stats.reloadSound && !this.stats.reloadCues) sfx.reloadEnd();
      }
    } else if (this.loaded === 0 && this.cooldown <= 0 && this.switchTimer <= 0 && player.alive) {
      this.reload(player);   // magazine ran dry: reload by itself once the last shot is done
    }
  }

  // Targets are objects that implement { hitTarget (Object3D), alive, takeDamage(n) } and optionally
  // hearShot(position, range), called for those the shot missed.
  // `allBarrels` (right mouse button): a gun with `barrels` fires every loaded barrel at once.
  tryFire(player, targets, allBarrels = false) {
    if (this.cooldown > 0 || this.switchTimer > 0 || this.reloading || !player.alive) return;
    const w = this.stats;
    if (allBarrels && !w.barrels) return;   // other guns have no alternate fire
    const rounds = w.magazine ? this.mags[this.current] : player.ammo;
    if (rounds <= 0) { sfx.empty(); this.cooldown = 0.3; return; }   // nothing left at all

    const shots = allBarrels ? Math.min(rounds, w.barrels) : 1;   // a double shot with one barrel left fires just that one
    this.lastShots = shots;
    // which barrel fired (right first, then left); -1 = all of them
    this.lastBarrel = shots > 1 ? -1 : w.barrels ? (w.magazine - rounds) % w.barrels : 0;
    if (w.magazine) this.mags[this.current] -= shots; else player.ammo--;
    this.cooldown = w.cooldown;
    this.flash = 0.07;
    this.recoil = w.crosshairKick;
    this.justFired = true;
    this.muzzleLight.color.setHex(w.light);
    this.muzzleLight.intensity = 3.5 * Math.PI;
    for (let i = 0; i < shots; i++) sfx[w.sound](i);   // both barrels: two blasts, the second a hair later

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

    for (let i = 0; i < w.pellets * shots; i++) {
      const r = Math.tan(cone * Math.sqrt(Math.random())), a = Math.random() * Math.PI * 2;   // even over the cone
      this._dir.copy(this._fwd).addScaledVector(this._right, r * Math.cos(a)).addScaledVector(this._up, r * Math.sin(a)).normalize();
      this.ray.set(this._origin, this._dir);
      const hit = this.ray.intersectObjects(solids, true)[0];
      if (w.beam) this._trail(hit ? hit.point : this._end.copy(this._dir).multiplyScalar(WEAPON.range).add(this._origin));
      if (!hit) continue;
      const target = live.find(t => isPartOf(hit.object, t.hitTarget));
      if (target) {
        damage.set(target, (damage.get(target) || 0) + w.damage);
        this.particles.burst(hit.point, target.hitColor ?? 0xb01010, many ? 3 : 7, 3);   // blood, or sparks for a fireball
      } else {
        this.particles.burst(hit.point, 0xa89878, many ? 2 : 5, 1.6);
      }
      if (w.beam) this.particles.burst(hit.point, RAILGUN_BEAM.color, 8, 2.5);   // green sparks where the rail lands
    }
    // one hit per target per shot: pain, alert and death fire once, however many pellets landed
    for (const [target, amount] of damage) target.takeDamage(amount);
    // the shot is loud: everyone it missed may hear it
    for (const t of live) if (!damage.has(t) && t.hearShot) t.hearShot(player.pos, w.noiseRange);
  }
}

// The trail leaves from the gun's muzzle and ends at `to`. The gun is drawn with its own camera, so
// the muzzle's spot on screen (from the viewmodel) is turned back into a point in the world, at the
// same distance from the eye: the beam starts exactly where it is seen to.
Weapon.prototype._trail = function (to) {
  const m = this.muzzleOnScreen && this.muzzleOnScreen();   // { x, y } in -1..1 and distance (m), or null
  if (m) {
    this._start.set(m.x, m.y, 0.5).unproject(this.camera).sub(this._origin).normalize()
      .multiplyScalar(m.distance).add(this._origin);
  } else {
    const [r, d, f] = RAILGUN_BEAM.start;   // fallback: a fixed spot below and right of the eye
    this._start.copy(this._origin).addScaledVector(this._right, r).addScaledVector(this._up, d).addScaledVector(this._fwd, -f);
  }
  this.beams.fire(this._start, to);
};

function isPartOf(obj, root) {
  for (let o = obj; o; o = o.parent) if (o === root) return true;
  return false;
}
