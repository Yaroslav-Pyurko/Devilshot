// Wires all systems together and runs the main loop.
import * as THREE from '../lib/three.module.js';
import { RENDER, SIM, PLAYER, WEAPON, WEAPONS, ENEMY } from './config.js';
import { reduceMotion } from './utils.js';
import { unlockAudio, LoopSound } from './audio.js';
import { createTextures } from './textures.js';
import { World } from './world.js';
import { Particles } from './particles.js';
import { Fireballs } from './projectiles.js';
import { Player } from './player.js';
import { Weapon } from './weapon.js';
import { Beams } from './beams.js';
import { Imp } from './enemy.js';
import { Hud } from './hud.js';
import { ViewModel } from './viewmodel.js';
import { Input } from './input.js';
import { Overlay } from './overlay.js';

const $ = id => document.getElementById(id);
const TICK = 1 / SIM.tickRate;   // seconds per simulation tick
const TONE_MAPPING = { none: THREE.NoToneMapping, neutral: THREE.NeutralToneMapping, aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping };

export class Game {
  constructor() {
    this.playing = false;
    this.time = 0;
    this.lastFrame = performance.now();
    this.accumulator = 0;   // simulation time owed: real time passed but not yet simulated
    this._view = new THREE.Vector3();

    this._initRenderer();
    const textures = createTextures(this.renderer);

    this.world = new World(this.scene, textures);
    this.particles = new Particles(this.scene, textures.dot);
    this.fireballs = new Fireballs(this.scene, textures.fire, this.world, this.particles);
    this.player = new Player(this.world);
    this.beams = new Beams(this.scene);
    this.weapon = new Weapon(this.camera, this.world, this.particles, this.beams);
    this.enemy = new Imp(this.scene, this.world, this.fireballs, this.player);
    this.enemies = [this.enemy]; // add more imps here later; weapon already takes a list
    this.impGrowl = new LoopSound('impGrowl');
    this.viewModel = new ViewModel(this.renderer, textures.fire);
    this.weapon.muzzleOnScreen = () => this.viewModel.muzzleOnScreen();   // railgun beams leave the drawn muzzle

    this.hud = new Hud($('hud'), { hp: $('hp'), ammo: $('ammo'), kills: $('kills'), ai: $('ai'), fps: $('fps'), flash: $('flash') });
    this.overlay = new Overlay({ root: $('overlay'), title: $('ovTitle'), text: $('ovText'), button: $('goBtn'), sens: $('sens'), sensValue: $('sensValue'), lang: $('lang'), showDamage: $('showDamage') });
    this.input = new Input(this.renderer.domElement);

    this._wireEvents();
    addEventListener('resize', () => this._resize());
    this._resize();
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this._pixelRatio());
    this.renderer.autoClear = false; // world and weapon are drawn in two passes
    // colour pipeline: sRGB textures are decoded to linear, lit in linear HDR, tone mapped, encoded to sRGB
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = TONE_MAPPING[RENDER.toneMapping] ?? THREE.NoToneMapping;
    this.renderer.toneMappingExposure = RENDER.exposure;
    $('stage').appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(RENDER.fogColor, RENDER.fogNear, RENDER.fogFar);
    this.scene.background = new THREE.Color(RENDER.fogColor);

    this.camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 500);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.scene.add(new THREE.HemisphereLight(0xffc8a0, 0x2a0e06, 0.75 * Math.PI));
    const sun = new THREE.DirectionalLight(0xffa070, 0.85 * Math.PI);
    sun.position.set(40, 60, 20);
    this.scene.add(sun);
  }

  _wireEvents() {
    const { input, overlay, player } = this;

    overlay.onActivate = () => {
      unlockAudio();
      if (!player.alive) this.reset();
      input.requestLock();
    };

    input.onLockChange = locked => {
      if (locked) { overlay.hide(); this._setPlaying(true); }
      else if (player.alive) this._pause('pause');
      else this._pause('dead');
    };
    input.onPauseRequested = () => this._pause('pause');
    // zoomed in, the mouse turns slower by the same factor: the picture moves at the usual pace
    input.onLook = (dx, dy) => player.look(dx / this.weapon.zoom, dy / this.weapon.zoom);
    input.onFirePressed = () => this.weapon.tryFire(player, this._targets());
    input.onAltFirePressed = () => {
      if (this.weapon.stats.zoom) this.weapon.pressAim();       // pistol: look through the sights
      else this.weapon.tryFire(player, this._targets(), true);   // shotgun: both barrels
    };
    input.onAltFireReleased = () => this.weapon.releaseAim();

    player.onDeath = () => {
      this._pause('dead');
      input.exitLock();
    };
    for (const e of this.enemies) {   // damage numbers pop up over the imp's head
      e.onDamaged = (amount, killed) => this.hud.addDamage(e.pos.x, e.pos.y + ENEMY.height + 0.25, e.pos.z, amount, killed);
    }
    this.enemy.onKilled = () => {
      player.kills++;
      player.ammo += WEAPON.ammoPerKill;
    };
  }

  // Everything a shot can hit: the imps and their fireballs in flight.
  _targets() { return [...this.enemies, ...this.fireballs.targets]; }

  _setPlaying(on) {
    this.playing = on;
    this.input.enabled = on;
    if (!on) { this.input.releaseAll(); this.weapon.stopAiming(); }
  }

  _pause(kind) {
    this._setPlaying(false);
    this.overlay.show(kind, { kills: this.player.kills });
  }

  reset() {
    this.accumulator = 0;
    this.player.reset();
    this.weapon.reset();
    this.fireballs.clear();
    this.particles.clear();
    this.beams.clear();
    for (const e of this.enemies) e.reset();
  }

  // Native resolution, capped so 4K / high-DPI screens keep a steady frame rate.
  _pixelRatio() { return Math.min(devicePixelRatio || 1, RENDER.maxPixelRatio); }

  _resize() {
    this.renderer.setPixelRatio(this._pixelRatio());
    this.renderer.setSize(innerWidth, innerHeight);
    this.camera.aspect = innerWidth / innerHeight;
    // Three.js takes a vertical FOV; derive it so the horizontal FOV stays fixed.
    const h = THREE.MathUtils.degToRad(RENDER.fovHorizontal);
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(h / 2) / this.camera.aspect));
    this.camera.updateProjectionMatrix();
    if (this.viewModel) this.viewModel.resize(this.camera.aspect);
    this.hud.resize();
  }

  // Fixed timestep with interpolation (Glenn Fiedler, "Fix Your Timestep!"): the simulation always
  // advances in TICK steps, as many as real time allows; the frame is then drawn between the last two
  // ticks, `alpha` of the way, so nothing judders when the frame rate and tick rate don't line up.
  start() {
    const loop = now => {
      requestAnimationFrame(loop);
      const frameDt = Math.min(SIM.maxFrameTime, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      this.accumulator += frameDt;
      let ticks = 0;
      while (this.accumulator >= TICK && ticks < SIM.maxTicksPerFrame) {
        this.update(TICK);
        this.accumulator -= TICK;
        ticks++;
      }
      if (ticks === SIM.maxTicksPerFrame) this.accumulator = Math.min(this.accumulator, TICK);   // too slow: drop the debt
      // paused: nothing moves, so draw the last state exactly instead of between two ticks
      // visual springs and effects were tuned with frame time capped at 50 ms; keep them stable on hitches
      this.render(Math.min(frameDt, 0.05), this.playing ? this.accumulator / TICK : 1);
    };
    requestAnimationFrame(loop);
  }

  // One fixed simulation tick (dt = TICK): all gameplay, movement, AI, damage.
  update(dt) {
    this.weapon.update(dt, this.player, this.playing);
    if (!this.playing) {
      this.player.hurtFlash = Math.max(0, this.player.hurtFlash - dt);
      // frozen: previous tick = current tick, so resuming does not replay a fraction of the last move
      this.player.settle();
      for (const e of this.enemies) e.settle();
      this.fireballs.settle();
      return;
    }
    this.time += dt;
    this.player.update(dt, this.input);
    for (const [name, w] of Object.entries(WEAPONS)) if (this.input.down(w.key)) this.weapon.select(name);   // 1, 2, 3
    if (this.input.down(WEAPON.reloadKey)) this.weapon.reload(this.player);
    // holding the button repeats only for automatic guns; semi-auto ones fire on the click itself
    if (this.input.fireHeld && !this.weapon.stats.semiAuto) this.weapon.tryFire(this.player, this._targets());
    for (const e of this.enemies) e.update(dt);
    this.fireballs.update(dt, this.time, this.player);
  }

  // Every displayed frame: dt is the real frame time, alpha (0..1) how far we are between the last two ticks.
  render(dt, alpha) {
    const p = this.player;
    // head bob scales with actual speed, so it fades in and out with acceleration
    const speedK = Math.min(1, p.speed / PLAYER.runSpeed);
    const headBob = reduceMotion || !p.ground ? 0 : Math.sin(p.viewBob(alpha)) * PLAYER.headBob * speedK;
    p.viewPosition(this.camera.position, alpha).y += headBob;
    this.camera.rotation.set(p.pitch, p.yaw, 0);
    if (this.camera.zoom !== this.weapon.zoom) { this.camera.zoom = this.weapon.zoom; this.camera.updateProjectionMatrix(); }
    // entities between ticks; short-lived visual effects simply run on frame time (frozen while paused)
    for (const e of this.enemies) e.render(dt, alpha);
    this.fireballs.render(alpha);
    const fxDt = this.playing ? dt : 0;
    this.particles.update(fxDt);
    this.beams.update(fxDt);
    this.world.update(dt, this.camera);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.viewModel.update(dt, p, this.weapon, alpha);
    this.viewModel.render(this.renderer);
    this.hud.update(dt, p, this.weapon, this.enemy, this.camera);
    this._updateEnemyAudio();
  }

  // The imp growls all the time: louder as it gets closer, panned to the side it is on.
  // Silent while dead or while the game is paused.
  _updateEnemyAudio() {
    const e = this.enemy, p = this.player;
    this.fireballs.updateAudio(p, this.playing);   // each fireball carries its own whoosh
    if (!this.playing || !e.alive) { this.impGrowl.set(0); return; }
    const { volume, pan } = p.hear(e.pos, ENEMY.growlRange);
    this.impGrowl.set(ENEMY.growlVolume * volume, pan);
  }
}
