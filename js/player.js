// Player state, first-person movement, gravity and damage.
import * as THREE from '../lib/three.module.js';
import { ARENA, PLAYER, LAVA } from './config.js';
import { clamp } from './utils.js';
import { sfx } from './audio.js';
import { settings } from './settings.js';
import { BODY_HEIGHT } from './world.js';

export class Player {
  constructor(world) {
    this.world = world;
    this.pos = new THREE.Vector3();
    this.prevPos = new THREE.Vector3();   // position at the start of the last tick, for render interpolation
    this.onDeath = () => {};
    this.reset();
  }

  reset() {
    const { x, z } = PLAYER.start;
    this.pos.set(x, this.world.heightAt(x, z), z);
    this.vel = new THREE.Vector3(); // horizontal velocity lives in x/z
    this.vy = 0;
    this.speed = 0;
    this.ground = true;
    this.landOffset = 0; // camera dip after landing (metres, negative = down)
    this.landVel = 0;
    this.lavaTimer = 0;  // time until the next lava damage step
    this.yaw = 0;
    this.pitch = 0;
    this.hp = PLAYER.maxHp;
    this.ammo = PLAYER.startAmmo;
    this.kills = 0;
    this.alive = true;
    this.bob = 0;        // walk cycle phase, drives head and weapon bob
    this.hurtFlash = 0;  // seconds of red screen left
    this.noiseTimer = 0; // jumps and landings stay audible for a moment
    this.jumpHeld = true;  // Space must be released before the next jump (Q3 PMF_JUMP_HELD)
    this.jumpTimer = 0;    // counts down after takeoff; while > 0 we cannot land
    this.crouching = false;
    this.eyeHeight = PLAYER.eyeHeight;   // eases between standing and crouching eye level
    this.settle();
  }

  // Remember this tick's state: the renderer draws between it and the next one.
  settle() {
    this.prevPos.copy(this.pos);
    this.prevEyeHeight = this.eyeHeight;
    this.prevLandOffset = this.landOffset;
    this.prevBob = this.bob;
  }

  // Camera height and position for drawing, `alpha` (0..1) of the way from the previous tick to this one.
  // Yaw and pitch are not interpolated: mouse look is applied the moment the mouse moves.
  viewPosition(out, alpha) {
    out.lerpVectors(this.prevPos, this.pos, alpha);
    out.y += THREE.MathUtils.lerp(this.prevEyeHeight, this.eyeHeight, alpha)
           + THREE.MathUtils.lerp(this.prevLandOffset, this.landOffset, alpha);
    return out;
  }
  viewBob(alpha) { return THREE.MathUtils.lerp(this.prevBob, this.bob, alpha); }
  viewLandOffset(alpha) { return THREE.MathUtils.lerp(this.prevLandOffset, this.landOffset, alpha); }

  // Collision height: shorter while crouching.
  get height() { return this.crouching ? PLAYER.crouchHeight : BODY_HEIGHT; }

  eye(out) { return out.set(this.pos.x, this.pos.y + this.eyeHeight, this.pos.z); }

  // Can the imp hear us? Running footsteps, jumps and landings are loud; walking (Shift) is silent.
  get loud() {
    if (!this.alive) return false;
    if (this.noiseTimer > 0) return true;
    return this.ground && this.speed > PLAYER.walkSpeed + PLAYER.quietMargin;
  }

  look(dx, dy) {
    const k = PLAYER.mouseSensitivity * settings.sensitivity;
    this.yaw -= dx * k;
    this.pitch = clamp(this.pitch - dy * k, -PLAYER.maxPitch, PLAYER.maxPitch);
  }

  // Quake 3 style movement (PM_Friction / PM_Accelerate / PM_AirMove), in metres.
  // Called once per fixed simulation tick, so dt is always the same (SIM.tickRate).
  update(dt, input) {
    this.settle();
    this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    this.noiseTimer = Math.max(0, this.noiseTimer - dt);
    this.jumpTimer = Math.max(0, this.jumpTimer - dt);
    this._updateLanding(dt);
    if (!this.alive) return;

    // wish direction from keys, relative to where we look (flattened to XZ)
    const f = (input.down('KeyW') ? 1 : 0) - (input.down('KeyS') ? 1 : 0);
    const s = (input.down('KeyD') ? 1 : 0) - (input.down('KeyA') ? 1 : 0);
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    let wx = -sy * f + cy * s, wz = -cy * f - sy * s;
    const wl = Math.hypot(wx, wz);
    if (wl > 0) { wx /= wl; wz /= wl; }
    this._updateCrouch(dt, PLAYER.crouchKeys.some(k => input.down(k)));
    // always run, like Quake 3 (cl_run 1); holding Shift walks, holding Ctrl crouches
    const walking = input.down('ShiftLeft') || input.down('ShiftRight');
    const pace = this.crouching ? PLAYER.crouchSpeed : walking ? PLAYER.walkSpeed : PLAYER.runSpeed;
    const wishSpeed = wl > 0 ? pace : 0;

    const space = input.down('Space');
    const jumpPressed = space && !this.jumpHeld;
    if (!space) this.jumpHeld = false;

    if (this.ground) {
      this._friction(dt);
      this._accelerate(wx, wz, wishSpeed, PLAYER.groundAccel, dt);
      // one jump per press: holding Space does not bunny-hop up a slope
      if (jumpPressed) {
        this.vy = PLAYER.jumpSpeed; this.ground = false; this.jumpHeld = true;
        this.jumpTimer = PLAYER.jumpLockTime; this.noiseTimer = PLAYER.noiseTime; sfx.jump();
      }
    } else {
      this._accelerate(wx, wz, wishSpeed, PLAYER.airAccel, dt);
    }

    // move horizontally; hitting a wall kills the velocity into it so we slide along it
    const dx = this.vel.x * dt, dz = this.vel.z * dt, r = PLAYER.radius, feet = this.pos.y, h = this.height;
    this.world.pushOut(this.pos, r, h);
    if (this.world.blocked(this.pos.x + dx, this.pos.z, r, feet, h)) this.vel.x = 0; else this.pos.x += dx;
    if (this.world.blocked(this.pos.x, this.pos.z + dz, r, feet, h)) this.vel.z = 0; else this.pos.z += dz;
    if (Math.abs(this.pos.x) > ARENA.limit) { this.pos.x = clamp(this.pos.x, -ARENA.limit, ARENA.limit); this.vel.x = 0; }
    if (Math.abs(this.pos.z) > ARENA.limit) { this.pos.z = clamp(this.pos.z, -ARENA.limit, ARENA.limit); this.vel.z = 0; }

    this.speed = Math.hypot(this.vel.x, this.vel.z);
    if (this.ground) this.bob += dt * this.speed * 1.1; // step cycle follows actual speed

    // vertical: gravity, head bumps, landing on terrain, ramps and bridges
    const wasGround = this.ground, fallSpeed = this.vy;
    this.vy -= PLAYER.gravity * dt;
    const ceiling = this.world.ceilingAt(this.pos.x, this.pos.z, this.pos.y, PLAYER.radius);
    this.pos.y += this.vy * dt;
    if (this.vy > 0 && this.pos.y + h > ceiling) { this.pos.y = ceiling - h; this.vy = 0; }
    const floor = this.world.floorAt(this.pos.x, this.pos.z, this.pos.y, PLAYER.radius);
    // Still rising or just took off: a slope under us pushes us up but does not count as landing,
    // otherwise running uphill turns one jump into a string of tiny ones.
    const canLand = this.vy <= 0 && this.jumpTimer <= 0;
    if (!this.ground && !canLand && this.pos.y <= floor) {
      this.pos.y = floor;
    } else if (this.pos.y <= floor || (this.ground && this.pos.y - floor < 0.5 && this.vy <= 0)) {
      this.pos.y = floor; this.vy = 0; this.ground = true;
      if (!wasGround) { this._land(fallSpeed); this.noiseTimer = PLAYER.noiseTime; }
    } else this.ground = false;

    // lava burns while you stand in it: first step right away, then every damageTick
    if (this.world.lavaAt(this.pos)) {
      this.lavaTimer -= dt;
      if (this.lavaTimer <= 0) {
        this.lavaTimer += LAVA.damageTick;
        this.hurt(Math.round(LAVA.damagePerSecond * LAVA.damageTick));
      }
    } else this.lavaTimer = 0;
  }

  // Q3 PM_CheckDuck: crouch while the key is held; stand up only when there is room above the head.
  // The body shrinks at once, the camera eases down / up over crouchTime.
  _updateCrouch(dt, held) {
    if (held) this.crouching = true;
    else if (this.crouching) {
      const ceiling = this.world.ceilingAt(this.pos.x, this.pos.z, this.pos.y, PLAYER.radius);
      if (ceiling - this.pos.y >= BODY_HEIGHT) this.crouching = false;
    }
    const target = this.crouching ? PLAYER.crouchEyeHeight : PLAYER.eyeHeight;
    const step = (PLAYER.eyeHeight - PLAYER.crouchEyeHeight) * dt / PLAYER.crouchTime;
    this.eyeHeight += clamp(target - this.eyeHeight, -step, step);
  }

  // Q3 PM_Friction: slow down proportionally, but never slower than stopSpeed allows.
  _friction(dt) {
    const speed = Math.hypot(this.vel.x, this.vel.z);
    if (speed < 0.01) { this.vel.x = this.vel.z = 0; return; }
    const control = Math.max(speed, PLAYER.stopSpeed);
    const k = Math.max(speed - control * PLAYER.friction * dt, 0) / speed;
    this.vel.x *= k; this.vel.z *= k;
  }

  // Q3 PM_Accelerate: only add speed along the wish direction, up to wishSpeed.
  _accelerate(wx, wz, wishSpeed, accel, dt) {
    if (wishSpeed <= 0) return;
    const current = this.vel.x * wx + this.vel.z * wz;
    const add = wishSpeed - current;
    if (add <= 0) return;
    const step = Math.min(accel * wishSpeed * dt, add);
    this.vel.x += step * wx; this.vel.z += step * wz;
  }

  // Camera dip on hard landings: a damped spring, deeper for longer falls.
  _land(fallSpeed) {
    if (!PLAYER.landDip || fallSpeed > -4) return;
    this.landVel -= Math.min(1.2, -fallSpeed * 0.12);
  }

  _updateLanding(dt) {
    const k = 120, damp = 18;
    this.landVel += (-k * this.landOffset - damp * this.landVel) * dt;
    this.landOffset += this.landVel * dt;
  }

  hurt(amount) {
    if (!this.alive) return;
    this.hp = Math.max(0, this.hp - amount);
    this.hurtFlash = 0.45;
    sfx.playerHurt();
    if (this.hp <= 0) {
      this.alive = false;
      sfx.death();
      this.onDeath();
    }
  }

  // 0..1 loudness for a sound at point p.
  volumeAt(p) { return clamp(1 - p.distanceTo(this.pos) / 60, 0.08, 1); }

  // How a sound at point p is heard: volume 0..1 (silent beyond `range` metres, rising smoothly as it
  // comes closer) and stereo pan -1..1 (how far to the right of where we look).
  hear(p, range) {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    const k = Math.max(0, 1 - Math.hypot(dx, p.y - this.pos.y, dz) / range);
    const flat = Math.hypot(dx, dz) || 1;
    const pan = ((dx * Math.cos(this.yaw) - dz * Math.sin(this.yaw)) / flat) * 0.8;
    return { volume: k * k, pan };
  }
}
