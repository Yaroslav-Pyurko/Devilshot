// First-person pistol: "Animated Pistol" by Quaternius (CC0, assets/models/pistol.glb).
// Loaded with GLTFLoader, turned to point down -Z like the shotgun, scaled to a real pistol size
// and given the viewmodel's reflections. Its own Fire animation (slide and trigger) plays on each shot.
import * as THREE from '../lib/three.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const URL = 'assets/models/pistol.glb';
const MODEL_LENGTH = 9.73;                         // muzzle to back of the grip, in model units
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
 * @returns {Promise<{ object: THREE.Object3D, mixer: THREE.AnimationMixer, fire: THREE.AnimationAction, reload: THREE.AnimationAction, muzzle: THREE.Vector3 }>}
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

      model.traverse(o => {
        if (!o.isMesh) return;
        o.frustumCulled = false;   // skinned and animated, right in front of the camera: never cull
        const look = LOOKS[o.material.name];
        if (look) Object.assign(o.material, look);
        o.material.envMap = envMap;
        o.material.envMapIntensity = 1;
        o.material.needsUpdate = true;
      });

      const mixer = new THREE.AnimationMixer(model);
      const clip = gltf.animations.find(a => /Fire$/.test(a.name));
      const fire = clip ? mixer.clipAction(clip) : null;
      if (fire) { fire.setLoop(THREE.LoopOnce, 1); fire.clampWhenFinished = false; }
      const reloadClip = gltf.animations.find(a => /Reload$/.test(a.name));   // magazine drops out and back in
      const reload = reloadClip ? mixer.clipAction(reloadClip) : null;
      if (reload) { reload.setLoop(THREE.LoopOnce, 1); reload.clampWhenFinished = false; }

      const muzzle = MUZZLE.clone().applyMatrix4(model.matrix);
      muzzle.z -= 0.015;   // flash just past the barrel tip
      resolve({ object: model, mixer, fire, reload, muzzle });
    }, undefined, reject);
  });
}
