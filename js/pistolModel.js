// First-person pistol: "Animated Pistol" by Quaternius (CC0, assets/models/pistol.glb).
// Loaded with GLTFLoader, turned to point down -Z like the shotgun, scaled to a real pistol size
// and given the viewmodel's reflections. Its own Fire animation (slide and trigger) plays on each shot.
// For the reload the magazine is also baked into a loose mesh: js/viewmodel.js drops one copy out of
// the grip and pushes another one in, and holds the slide back on an empty gun.
import * as THREE from '../lib/three.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const URL = 'assets/models/pistol.glb';
const MODEL_LENGTH = 9.73;                         // muzzle to back of the grip, in model units
// iron sights of the 0.21 m gun, metres from its middle: top of the rear notch's ears and top of the front blade
const SIGHTS = { length: 0.21, rear: new THREE.Vector3(0, 0.068, 0.0669), front: new THREE.Vector3(0, 0.0666, -0.0891) };
const FRONT_SIGHT_TINT = [0.05, 2.6, 0.15];   // the front blade glows green (over 1 on purpose: the metal under it is dark)
const MUZZLE = new THREE.Vector3(4.95, 2.42, 0);   // muzzle point in model space (barrel points +X)

// The model ships with flat Phong-style colours; give them proper metal / wood looks.
const LOOKS = {
  Metal:          { metalness: 0.9, roughness: 0.35 },
  DarkerMetal:    { metalness: 0.95, roughness: 0.22 },
  'Material.003': { metalness: 0.9, roughness: 0.4 },
  Magazine:       { metalness: 0.7, roughness: 0.5 },
  Wood:           { metalness: 0, roughness: 0.55 }
};

/**
 * @param {THREE.Texture} envMap  reflections shared with the rest of the viewmodel
 * @param {number} length         pistol length in metres
 * @returns {Promise<{ object: THREE.Object3D, mixer: THREE.AnimationMixer, fire: THREE.AnimationAction, magazine: object, slide: object, frame: object, muzzle: THREE.Vector3, sights: { rear: THREE.Vector3, front: THREE.Vector3 } }>}
 *   magazine: { inGun, loose, rest, axis, length }, see bakeMagazine(); slide: { bone, rest, back, backTime } or null;
 *   frame: { bone, position, quaternion } of the whole gun at rest
 */
export function loadPistol(envMap, length) {
  return new Promise((resolve, reject) => {
    new GLTFLoader().load(URL, gltf => {
      const model = gltf.scene;
      model.rotation.y = Math.PI / 2;                 // barrel from +X to -Z
      model.scale.setScalar(length / MODEL_LENGTH);
      model.updateMatrixWorld(true);
      // centre the gun on its own bounding box, so `position` in the config is the gun's middle
      const centre = new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3());
      model.position.sub(centre);
      model.updateMatrix();

      const k = length / SIGHTS.length;
      const sights = { rear: SIGHTS.rear.clone().multiplyScalar(k), front: SIGHTS.front.clone().multiplyScalar(k) };

      model.traverse(o => {
        if (!o.isMesh) return;
        o.frustumCulled = false;   // skinned and animated, right in front of the camera: never cull
        const look = LOOKS[o.material.name];
        if (look) Object.assign(o.material, look);
        o.material.envMap = envMap;
        o.material.envMapIntensity = 1;
        o.material.needsUpdate = true;
      });

      paintFrontSight(model, sights);

      const mixer = new THREE.AnimationMixer(model);
      const clip = gltf.animations.find(a => /Fire$/.test(a.name));
      const fire = clip ? mixer.clipAction(clip) : null;
      if (fire) { fire.setLoop(THREE.LoopOnce, 1); fire.clampWhenFinished = false; }
      // the bone the whole gun hangs on: the Fire animation flips the muzzle up with it
      const control = model.getObjectByName('Control');
      const frame = control && { bone: control, position: control.position.clone(), quaternion: control.quaternion.clone() };
      const slide = clip ? slideTravel(model, clip) : null;
      model.updateMatrixWorld(true);
      const magazine = bakeMagazine(model, gltf.animations.find(a => /Reload$/.test(a.name)));

      const muzzle = MUZZLE.clone().applyMatrix4(model.matrix);
      muzzle.z -= 0.015;   // flash just past the barrel tip
      resolve({ object: model, mixer, fire, magazine, slide, frame, muzzle, sights });
    }, undefined, reject);
  });
}

// Tints the vertices around the top of the front blade, so it stands out against the slide when aiming.
function paintFrontSight(model, { front }) {
  model.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  model.traverse(o => {
    if (!o.isMesh || o.material.name !== 'DarkerMetal') return;
    const n = o.geometry.attributes.position.count, colors = new Float32Array(n * 3).fill(1);
    for (let i = 0; i < n; i++) {
      o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld);
      if (Math.abs(v.x) < 0.0012 && v.y > front.y - 0.0025 && Math.abs(v.z - front.z) < 0.008) colors.set(FRONT_SIGHT_TINT, i * 3);
    }
    o.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    o.material.vertexColors = true;
  });
}

// Translation keys of one bone in a clip: { bone, rest, far, farTime }, `far` = the key furthest from the first one.
function boneTravel(model, clip, boneName) {
  const track = clip && clip.tracks.find(t => t.name === `${boneName}.position`);
  const bone = model.getObjectByName(boneName);
  if (!track || !bone) return null;
  const key = i => new THREE.Vector3().fromArray(track.values, i * 3);
  const rest = key(0);
  let best = 0;
  for (let i = 1; i < track.times.length; i++) if (key(i).distanceTo(rest) > key(best).distanceTo(rest)) best = i;
  return { bone, rest, far: key(best), farTime: track.times[best] };
}

// Where the slide sits fully back (the peak of the Fire animation) and when the animation gets there.
function slideTravel(model, clip) {
  const t = boneTravel(model, clip, 'Slide');
  return t && { bone: t.bone, rest: t.rest, back: t.far, backTime: t.farTime };
}

// The magazine as a plain mesh centred on its own middle, in the space of the model's parent:
//   inGun  - the skinned original, part of the gun     loose - the free copy, hidden until a reload
//   rest   - where the copy sits when it is home       axis  - unit vector out of the grip
//   length - how far along the axis it has to travel to be clear of the grip
function bakeMagazine(model, reloadClip) {
  let inGun = null;
  model.traverse(o => { if (o.isMesh && o.material.name === 'Magazine') inGun = o; });
  const travel = boneTravel(model, reloadClip, 'Magazine');   // the model's own reload knows which way it slides
  if (!inGun || !travel) return null;

  const geometry = inGun.geometry.clone();
  geometry.deleteAttribute('skinIndex');
  geometry.deleteAttribute('skinWeight');
  const pos = geometry.attributes.position, v = new THREE.Vector3(), pts = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) inGun.getVertexPosition(i, v).applyMatrix4(inGun.matrixWorld).toArray(pts, i * 3);
  geometry.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  const rest = geometry.boundingBox.getCenter(new THREE.Vector3());
  geometry.translate(-rest.x, -rest.y, -rest.z);

  const parent = travel.bone.parent;
  const axis = parent.localToWorld(travel.far.clone()).sub(parent.localToWorld(travel.rest.clone())).normalize();
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < pos.count; i++) { const d = v.fromArray(pts, i * 3).dot(axis); min = Math.min(min, d); max = Math.max(max, d); }

  const loose = new THREE.Mesh(geometry, inGun.material);
  loose.position.copy(rest);
  loose.frustumCulled = false;
  loose.visible = false;
  return { inGun, loose, rest, axis, length: max - min };
}
