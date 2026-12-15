// Enemy fireballs: straight-flying sprites that explode on walls, ground or the player.
// They can also be shot down: each ball is a weapon target (see targets) that bursts when hit.
import * as THREE from '../lib/three.module.js';
import { FIREBALL } from './config.js';
import { sfx, Voice, Roar } from './audio.js';

export class Fireballs {
  constructor(scene, texture, world, particles) {
    this.scene = scene;
    this.texture = texture;
    this.world = world;
    this.particles = particles;
    this.items = [];
    this._eye = new THREE.Vector3();
    this._toBall = new THREE.Vector3();
    // one invisible sphere shared by all balls' hitboxes; the weapon raycasts against it
    this._hitGeo = new THREE.SphereGeometry(FIREBALL.shootRadius, 10, 8);
    this._hitMat = new THREE.MeshBasicMaterial({ visible: false });
  }

  // Live balls as weapon targets: { hitTarget, alive, takeDamage, hitColor }.
  get targets() {
    // the weapon may fire before the next render: bring the hitboxes to where the balls are now
    for (const fb of this.items) fb.sprite.updateMatrixWorld(true);
    return this.items.map(fb => fb.target);
  }

  spawn(from, target, volume = 1) {
    const vel = target.clone().sub(from).normalize().multiplyScalar(FIREBALL.speed);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthWrite: false, fog: false }));
    sprite.scale.setScalar(0.9);
    sprite.position.copy(from);
    this.scene.add(sprite);
    // Three sounds per fireball: launch at the imp's hand, a synthesized roar that flies with the ball, a hit.
    if (Voice.has('fireballLaunch') && this._player) {
      const { volume: v, pan } = this._player.hear(from, FIREBALL.soundRange);
      new Voice('fireballLaunch', FIREBALL.launchVolume * v, pan);
    } else sfx.fireball(volume);   // samples not loaded yet: old synthesized whoosh
    const voice = new Roar(0);   // volume, pan and pitch follow the ball (updateAudio)
    const hitbox = new THREE.Mesh(this._hitGeo, this._hitMat);
    sprite.add(hitbox);
    hitbox.scale.setScalar(1 / sprite.scale.x);   // the sprite pulses; keep the hitbox its own size
    const fb = { sprite, hitbox, vel, life: FIREBALL.lifetime, voice, pos: from.clone(), prev: from.clone() };
    fb.target = {
      hitTarget: hitbox, alive: true, hitColor: 0xff8a20,
      takeDamage: () => { fb.shot = true; fb.target.alive = false; }   // bursts on the next update
    };
    this.items.push(fb);
  }

  // Called every rendered frame: each ball's sound follows its position; muted while paused.
  updateAudio(player, audible) {
    this._player = player;   // remembered so spawn() can place the launch sound
    for (const fb of this.items) {
      const p = fb.sprite.position;
      const { volume, pan } = player.hear(p, FIREBALL.soundRange);
      // Doppler: pitch rises while the ball comes at you and drops once it has flown past
      const d = this._toBall.subVectors(p, player.pos), len = d.length() || 1;
      const approach = -fb.vel.dot(d) / len / FIREBALL.speed;   // +1 straight at you, -1 straight away
      fb.voice.set(audible ? FIREBALL.flightVolume * volume : 0, pan, 1 + FIREBALL.doppler * approach);
    }
  }

  settle() { for (const fb of this.items) fb.prev.copy(fb.pos); }

  // Every rendered frame: draw each ball `alpha` of the way from the previous tick to this one.
  render(alpha) {
    for (const fb of this.items) fb.sprite.position.lerpVectors(fb.prev, fb.pos, alpha);
  }

  // One fixed simulation tick: flight and collisions use the simulated position fb.pos.
  update(dt, time, player) {
    const eye = player.eye(this._eye);
    for (let i = this.items.length - 1; i >= 0; i--) {
      const fb = this.items[i], p = fb.pos;
      fb.prev.copy(p);
      fb.life -= dt;
      p.addScaledVector(fb.vel, dt);
      const s = 0.85 + Math.sin(time * 40 + i) * 0.12;
      fb.sprite.scale.setScalar(s);
      fb.hitbox.scale.setScalar(1 / s);

      if (fb.shot) {   // shot down: a bigger burst in mid-air, no damage to anyone
        this.particles.burst(p, 0xff8a20, FIREBALL.shotBurst, 5);
        this.particles.burst(p, 0xffe070, 8, 3);
        this._hitSound(p, player);
        this._remove(i);
        continue;
      }

      let hit = false;
      if (player.alive && p.distanceTo(eye) < FIREBALL.hitRadius) { player.hurt(FIREBALL.damage); hit = true; }
      else if (p.y < this.world.heightAt(p.x, p.z) || this.world.insideWall(p)) hit = true;

      if (hit) {
        this.particles.burst(p, 0xff8a20, 8, 3);
        this._hitSound(p, player);
      }
      if (hit || fb.life <= 0) this._remove(i);
    }
  }

  _hitSound(p, player) {
    if (Voice.has('fireballHit')) {
      const { volume: v, pan } = player.hear(p, FIREBALL.soundRange);
      new Voice('fireballHit', FIREBALL.hitVolume * Math.max(v, 0.04), pan);   // a faint thud even far away
    } else sfx.explode(player.volumeAt(p));
  }

  clear() { for (let i = this.items.length - 1; i >= 0; i--) this._remove(i); }

  _remove(i) {
    const fb = this.items[i];
    fb.voice.stop();
    fb.target.alive = false;
    this.scene.remove(fb.sprite);
    fb.sprite.material.dispose();
    this.items.splice(i, 1);
  }
}
