// Railgun beams: a bright green core inside a wider soft glow, drawn from the gun to the hit point.
// Each beam lingers for a moment, the glow widening and everything fading out (Quake 3 style trail).
import * as THREE from '../lib/three.module.js';
import { RAILGUN_BEAM } from './config.js';

// Open tube of length 1 along +Z, starting at the origin: scale.z = beam length. It starts at a
// quarter of its width at the gun, so the beam does not fill the screen right in front of the eye.
const tubeGeometry = new THREE.CylinderGeometry(1, 0.25, 1, 10, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);

function glowMaterial(color) {
  return new THREE.MeshBasicMaterial({
    color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    fog: false,              // the beam stays bright however far it goes
    side: THREE.DoubleSide
  });
}

export class Beams {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
  }

  fire(from, to) {
    const length = from.distanceTo(to);
    const group = new THREE.Group();
    group.position.copy(from);
    group.lookAt(to);   // +Z of the group points at the hit
    const make = (color, radius) => {
      const m = new THREE.Mesh(tubeGeometry, glowMaterial(color));
      m.scale.set(radius, radius, length);
      m.frustumCulled = false;
      group.add(m);
      return m;
    };
    const glow = make(RAILGUN_BEAM.color, RAILGUN_BEAM.glowRadius);
    const core = make(RAILGUN_BEAM.coreColor, RAILGUN_BEAM.coreRadius);
    this.scene.add(group);
    this.items.push({ group, core, glow, age: 0 });
  }

  update(dt) {
    const { life, glowRadius, glowGrowth } = RAILGUN_BEAM;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const b = this.items[i];
      b.age += dt;
      const k = b.age / life;   // 0 fresh .. 1 gone
      if (k >= 1) { this._remove(i); continue; }
      b.core.material.opacity = Math.max(0, 1 - k * 2.5);        // the hot core vanishes first
      b.glow.material.opacity = 0.55 * (1 - k) * (1 - k);
      const r = glowRadius * (1 + glowGrowth * k);                  // glow spreads as it fades
      b.glow.scale.x = b.glow.scale.y = r;
    }
  }

  clear() { for (let i = this.items.length - 1; i >= 0; i--) this._remove(i); }

  _remove(i) {
    const b = this.items[i];
    this.scene.remove(b.group);
    b.core.material.dispose(); b.glow.material.dispose();
    this.items.splice(i, 1);
  }
}
