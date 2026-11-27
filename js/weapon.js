// Hitscan weapons: the pistol (key 1) and the shotgun (key 2) share ammo, sounds and hit effects.
// Holds the selected weapon, switching (lower the old one, raise the new one), cooldown, raycast,
// muzzle flash and recoil state for the HUD and the viewmodel.
import * as THREE from '../lib/three.module.js';
import { WEAPON, WEAPONS } from './config.js';
import { sfx } from './audio.js';

export class Weapon {
  constructor(camera, world, particles) {
    this.camera = camera;
    this.world = world;
    this.particles = particles;
    this.ray = new THREE.Raycaster();
    this.ray.far = WEAPON.range;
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
    this.muzzleLight.intensity = 3.5;
    sfx.shot();

    const s = w.spread;
    this.ray.setFromCamera({ x: (Math.random() - 0.5) * s, y: (Math.random() - 0.5) * s }, this.camera);
    const live = targets.filter(t => t.alive);
    const hits = this.ray.intersectObjects([...this.world.solids, ...live.map(t => t.hitTarget)], true);
    if (!hits.length) return;

    const hit = hits[0];
    const target = live.find(t => isPartOf(hit.object, t.hitTarget));
    if (target) {
      target.takeDamage(w.damage);
      this.particles.burst(hit.point, 0xb01010, 7, 3);
    } else {
      this.particles.burst(hit.point, 0xa89878, 5, 1.6);
    }
  }
}

function isPartOf(obj, root) {
  for (let o = obj; o; o = o.parent) if (o === root) return true;
  return false;
}
