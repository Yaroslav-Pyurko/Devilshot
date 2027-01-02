// HUD: crosshair and floating damage numbers on a native-resolution canvas, plus the DOM status bar.
// The weapon itself is a 3D model (js/viewmodel.js).
import * as THREE from '../lib/three.module.js';
import { HUD } from './config.js';
import { settings } from './settings.js';

// Damage numbers (PUBG training-range style): one per hit, anchored in the world over the enemy's
// head, rising and fading. A killing hit is bigger and red. Toggled by settings.showDamage.
const DAMAGE_LIFE = 0.9;     // seconds on screen
const DAMAGE_RISE = 0.7;     // metres it floats up over its life
const _p = new THREE.Vector3();

export class Hud {
  constructor(canvas, els) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.els = els; // { hp, ammo, kills, ai, fps, flash }
    this.statusTimer = 0;
    this.fpsTime = 0;
    this.fpsFrames = 0;
    this.damage = [];   // { x, y, z, amount, killed, age }
    this.resize();
  }

  resize() {
    this.dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(innerWidth * this.dpr);
    this.canvas.height = Math.round(innerHeight * this.dpr);
    this._drawCrosshair(0);
  }

  addDamage(x, y, z, amount, killed) {
    if (!settings.showDamage) return;
    // a little sideways scatter so quick hits don't stack exactly on top of each other
    this.damage.push({ x: x + (Math.random() - 0.5) * 0.5, y, z: z + (Math.random() - 0.5) * 0.5, amount: Math.round(amount), killed, age: 0 });
  }

  update(dt, player, weapon, enemy, camera) {
    // iron sights replace the crosshair; a gun that zooms without them keeps it
    this._drawCrosshair(weapon.recoil, weapon.stats.ironSights ? 1 - weapon.aimEase : 1);
    if (camera) this._drawDamage(dt, camera);
    this.els.flash.style.opacity = (player.hurtFlash * 0.9).toFixed(2);

    this.statusTimer -= dt;
    if (this.statusTimer <= 0) {
      this.statusTimer = 0.1;
      this.els.hp.textContent = player.hp;
      this.els.hp.classList.toggle('warn', player.hp <= 50 && player.hp > 25);
      // magazine / reserve for guns that reload, just the reserve for the railgun
      const loaded = weapon.loaded;
      this.els.ammo.textContent = loaded === null ? player.ammo : `${weapon.reloading ? '–' : loaded}/${player.ammo}`;
      this.els.ammo.classList.toggle('reloading', weapon.reloading);
      this.els.kills.textContent = player.kills;
      this.els.ai.textContent = enemy.statusLabel;
    }

    this.fpsTime += dt; this.fpsFrames++;
    if (this.fpsTime >= 0.5) {
      this.els.fps.textContent = Math.round(this.fpsFrames / this.fpsTime);
      this.fpsTime = 0; this.fpsFrames = 0;
    }
  }

  _drawDamage(dt, camera) {
    if (!settings.showDamage) { this.damage.length = 0; return; }
    const g = this.ctx, d = this.dpr, w = this.canvas.width, h = this.canvas.height;
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    for (let i = this.damage.length - 1; i >= 0; i--) {
      const n = this.damage[i];
      n.age += dt;
      if (n.age >= DAMAGE_LIFE) { this.damage.splice(i, 1); continue; }
      const k = n.age / DAMAGE_LIFE;
      _p.set(n.x, n.y + DAMAGE_RISE * (1 - (1 - k) * (1 - k)), n.z).project(camera);   // eases out as it rises
      if (_p.z > 1) continue;   // behind the camera
      const sx = (_p.x + 1) / 2 * w, sy = (1 - _p.y) / 2 * h;
      const pop = 1 + 0.5 * Math.max(0, 1 - n.age / 0.08);   // starts big, snaps to size
      const size = (n.killed ? 30 : 22) * pop * d;
      g.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      g.font = `700 ${size.toFixed(1)}px Rubik, sans-serif`;
      g.strokeStyle = 'rgba(0,0,0,0.75)'; g.lineWidth = 4 * d;
      g.strokeText(n.amount, sx, sy);
      g.fillStyle = n.killed ? '#ff4a2a' : '#ffffff';
      g.fillText(n.amount, sx, sy);
    }
    g.globalAlpha = 1;
  }

  // Four short lines with a centre gap that opens up briefly after each shot, plus a centre dot.
  _drawCrosshair(recoil, opacity = 1) {
    const g = this.ctx, d = this.dpr;
    const w = this.canvas.width, h = this.canvas.height, cx = w / 2, cy = h / 2;
    g.clearRect(0, 0, w, h);
    if (opacity <= 0) return;
    g.globalAlpha = opacity;
    const gap = (HUD.crosshairGap + recoil * HUD.recoilSpread) * d, len = HUD.crosshairLength * d;
    g.lineCap = 'round';
    for (const [stroke, width] of [['rgba(0,0,0,0.6)', 4 * d], ['#ffe2a8', 2 * d]]) {
      g.strokeStyle = stroke; g.lineWidth = width;
      g.beginPath();
      g.moveTo(cx - gap - len, cy); g.lineTo(cx - gap, cy);
      g.moveTo(cx + gap, cy); g.lineTo(cx + gap + len, cy);
      g.moveTo(cx, cy - gap - len); g.lineTo(cx, cy - gap);
      g.moveTo(cx, cy + gap); g.lineTo(cx, cy + gap + len);
      g.stroke();
    }
    // centre dot never moves, even while the lines open up after a shot
    if (HUD.comfortDot) {
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.beginPath(); g.arc(cx, cy, 2.6 * d, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffe2a8';
      g.beginPath(); g.arc(cx, cy, 1.6 * d, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
  }
}
