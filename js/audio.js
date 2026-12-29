// Sound effects (WebAudio): mostly synthesized, plus a few short recorded samples.
let ctx = null;

// Recorded samples in assets/sounds, loaded once audio is unlocked.
const SAMPLE_FILES = {
  jump: 'assets/sounds/jump.mp3',
  impGrowl: 'assets/sounds/imp_growl.mp3',
  fireballLaunch: 'assets/sounds/fireball_start_launching.mp3',   // leaves the imp's hand (the flight roar is synthesized: Roar)
  fireballHit: 'assets/sounds/fireball_finish_hits.mp3',          // explodes on impact
  // shotgun: the blast with its own tail, and the whole 2.5 s reload (break open, shells out and
  // falling, two shells in, snap shut); the reload animation in js/viewmodel.js follows it
  shotgunFire: 'assets/sounds/shotgun_fire.mp3',
  shotgunReload: 'assets/sounds/shotgun_reload.mp3'
};
const samples = {};

// Browsers only allow audio after a user gesture: call this from a click.
export function unlockAudio() {
  if (!ctx) {
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { ctx = null; }
    if (ctx) loadSamples();
  }
  if (ctx && ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function loadSamples() {
  for (const [name, url] of Object.entries(SAMPLE_FILES)) {
    fetch(url)
      .then(r => r.arrayBuffer())
      .then(data => ctx.decodeAudioData(data))
      .then(buf => { samples[name] = buf; })
      .catch(() => { /* missing sound is not worth breaking the game */ });
  }
}

// Plays a sample once; `from` / `length` (seconds) play only a part of it.
function sample(name, vol, from = 0, length) {
  if (!ctx || !samples[name]) return;
  const src = ctx.createBufferSource(); src.buffer = samples[name];
  src.playbackRate.value = 0.95 + Math.random() * 0.1;   // tiny pitch variation so repeats don't sound copy-pasted
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(g).connect(ctx.destination);
  src.start(0, from, length);
}

// A sample playing on a seamless loop, with volume and stereo position that can change every frame.
// Starts by itself as soon as audio is unlocked and the sample has loaded.
export class LoopSound {
  constructor(name) { this.name = name; this.src = null; }

  set(volume, pan = 0) {
    if (!ctx || !samples[this.name]) return;
    if (!this.src) {
      this.src = ctx.createBufferSource();
      this.src.buffer = samples[this.name];
      this.src.loop = true;
      this.gain = ctx.createGain(); this.gain.gain.value = 0;
      this.panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      let node = this.src.connect(this.gain);
      if (this.panner) node = node.connect(this.panner);
      node.connect(ctx.destination);
      this.src.start(0, Math.random() * this.src.buffer.duration); // random start so it never sounds identical
    }
    // smooth changes (~0.1 s) so movement never produces clicks or zipper noise
    const t = ctx.currentTime;
    this.gain.gain.setTargetAtTime(volume, t, 0.1);
    if (this.panner) this.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.1);
  }
}

// A sample attached to a moving object: plays once (or loops with `loop`), its volume and stereo
// position follow the object every frame (set), and it can be cut short with a quick fade (stop).
export class Voice {
  static has(name) { return !!(ctx && samples[name]); }

  constructor(name, volume = 0, pan = 0, loop = false) {
    if (!ctx || !samples[name]) return;   // not loaded yet: silent, every method is then a no-op
    this.src = ctx.createBufferSource();
    this.src.buffer = samples[name];
    this.src.loop = loop;
    this.gain = ctx.createGain(); this.gain.gain.value = volume;
    this.panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (this.panner) this.panner.pan.value = Math.max(-1, Math.min(1, pan));
    let node = this.src.connect(this.gain);
    if (this.panner) node = node.connect(this.panner);
    node.connect(ctx.destination);
    // a loop starts at a random point so several balls in the air don't sound in unison
    this.src.start(0, loop ? Math.random() * this.src.buffer.duration : 0);
  }

  set(volume, pan = 0) {
    if (!this.src) return;
    const t = ctx.currentTime;
    this.gain.gain.setTargetAtTime(volume, t, 0.05);
    if (this.panner) this.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.05);
  }

  stop() {
    if (!this.src) return;
    const t = ctx.currentTime;
    this.gain.gain.setTargetAtTime(0, t, 0.03);
    try { this.src.stop(t + 0.15); } catch { /* already finished */ }
    this.src = null;
  }
}

// Synthesized rocket-style roar for things in flight (fireballs), in the spirit of the Quake 3 rocket:
// a low rumble, a hot hiss on top and an irregular flame flutter. It is built from long noise, so
// unlike a short recorded loop it never repeats audibly. set() also takes a Doppler factor:
// above 1 while the source comes at you (higher pitch), below 1 as it flies away.
const noiseBanks = new WeakMap();
function noiseBank(ac) {   // 4 s of white and brown noise per audio context, shared by all roars
  let bank = noiseBanks.get(ac);
  if (bank) return bank;
  const len = ac.sampleRate * 4;
  const white = ac.createBuffer(1, len, ac.sampleRate), brown = ac.createBuffer(1, len, ac.sampleRate);
  const w = white.getChannelData(0), b = brown.getChannelData(0);
  let last = 0, peak = 0;
  for (let i = 0; i < len; i++) {
    w[i] = Math.random() * 2 - 1;
    last = (last + 0.02 * w[i]) / 1.02; b[i] = last; peak = Math.max(peak, Math.abs(last));
  }
  for (let i = 0; i < len; i++) b[i] /= peak;
  bank = { white, brown }; noiseBanks.set(ac, bank);
  return bank;
}

export class Roar {
  constructor(volume = 0, pan = 0, ac = ctx, out = ac && ac.destination) {
    if (!ac) return;   // audio not unlocked yet: silent no-op
    this.ac = ac;
    const { white, brown } = noiseBank(ac);
    const src = (buf, rate = 1) => {
      const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate;
      s.start(0, Math.random() * buf.duration); return s;   // random offset: no two roars alike
    };
    const filter = (type, f, q = 0.7) => { const n = ac.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; };
    const gain = v => { const g = ac.createGain(); g.gain.value = v; return g; };

    // flame flutter: the overall level wobbles irregularly (noise slowed far down, not a sine)
    this.flutter = gain(0.4);
    const wobble = src(white, 0.002), wobbleLp = filter('lowpass', 12), wobbleDepth = gain(0.17);
    wobble.connect(wobbleLp).connect(wobbleDepth).connect(this.flutter.gain);

    // body: deep rumble
    this.bodySrc = src(brown);
    this.bodyLp = filter('lowpass', 420, 1.1);
    this.bodySrc.connect(this.bodyLp).connect(gain(1.6)).connect(this.flutter);
    // roar: mid "fwoosh"
    this.midSrc = src(white);
    this.midBp = filter('bandpass', 650, 0.9);
    this.midSrc.connect(this.midBp).connect(gain(0.32)).connect(this.flutter);
    // hiss: hot sizzle on top
    this.hiss = filter('bandpass', 3200, 0.6);
    const hissSrc = src(white);
    hissSrc.connect(this.hiss).connect(gain(0.05)).connect(this.flutter);

    this.out = gain(volume);
    this.panner = ac.createStereoPanner ? ac.createStereoPanner() : null;
    if (this.panner) this.panner.pan.value = Math.max(-1, Math.min(1, pan));
    let node = this.flutter.connect(this.out);
    if (this.panner) node = node.connect(this.panner);
    node.connect(out);
    this.sources = [wobble, this.bodySrc, this.midSrc, hissSrc];
    this.alive = true;
  }

  set(volume, pan = 0, doppler = 1) {
    if (!this.alive) return;
    const t = this.ac.currentTime, k = 0.05;
    this.out.gain.setTargetAtTime(volume, t, k);
    if (this.panner) this.panner.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, k);
    this.bodyLp.frequency.setTargetAtTime(420 * doppler, t, k);
    this.midBp.frequency.setTargetAtTime(650 * doppler, t, k);
    this.hiss.frequency.setTargetAtTime(3200 * doppler, t, k);
  }

  stop() {
    if (!this.alive) return;
    const t = this.ac.currentTime;
    this.out.gain.setTargetAtTime(0, t, 0.03);
    for (const s of this.sources) { try { s.stop(t + 0.15); } catch { /* already stopped */ } }
    this.alive = false;
  }
}

// Railgun shot, fully synthesized and layered like a film gunshot:
//   crack  - a few milliseconds of bright noise: the supersonic snap
//   blast  - a wide noise burst whose filter closes from bright to dull: the muzzle blast
//   body   - a band of noise around 230 Hz: the boxy BOOM that laptop speakers can still play
//   thump  - a falling sub-bass sine you feel more than hear: the punch in the chest
//   grit   - soft saturation over all of it, like a recording pushed into the red
//   echo   - a short generated reverb tail: the shot rolling off the arena walls
// Takes the audio context and output as arguments so it can also be rendered offline.
const irCache = new WeakMap();
function arenaEcho(ac) {   // impulse response: 1.4 s of decaying, darkening stereo noise with a slap-back
  let ir = irCache.get(ac);
  if (ir) return ir;
  const len = Math.floor(ac.sampleRate * 1.4);
  ir = ac.createBuffer(2, len, ac.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch); let lp = 0;
    for (let i = 0; i < len; i++) {
      const t = i / ac.sampleRate;
      lp += (Math.random() * 2 - 1 - lp) * (0.5 - 0.4 * Math.min(1, t / 0.8));   // later = darker
      const slap = t > 0.09 && t < 0.13 ? 2.2 : 1;                                // the far wall answers
      d[i] = lp * Math.exp(-t * 3.2) * slap;
    }
  }
  irCache.set(ac, ir);
  return ir;
}

export function railgunBlast(ac = ctx, out = ac && ac.destination, vol = 1) {
  if (!ac) return;
  const t = ac.currentTime + 0.005, pitch = 0.94 + Math.random() * 0.12;
  const { white } = noiseBank(ac);
  const noiseSrc = () => { const s = ac.createBufferSource(); s.buffer = white; s.playbackRate.value = pitch; return s; };
  const env = (g, peak, attack, tau, end) => {
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setTargetAtTime(0, t + attack, tau); return end;
  };

  // shared chain: saturation -> limiter -> out, plus a send to the echo
  const drive = ac.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; curve[i] = Math.tanh(2.6 * x) / Math.tanh(2.6); }
  drive.curve = curve; drive.oversample = '2x';
  const limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -8; limiter.knee.value = 2; limiter.ratio.value = 14;
  limiter.attack.value = 0.001; limiter.release.value = 0.15;
  const master = ac.createGain(); master.gain.value = vol;
  drive.connect(limiter).connect(master).connect(out);
  const echo = ac.createConvolver(); echo.buffer = arenaEcho(ac);
  const echoLevel = ac.createGain(); echoLevel.gain.value = 0.22;
  limiter.connect(echo).connect(echoLevel).connect(out);
  const stops = [];

  // crack
  const crack = noiseSrc(), crackHp = ac.createBiquadFilter(), crackG = ac.createGain();
  crackHp.type = 'highpass'; crackHp.frequency.value = 1500;
  crack.connect(crackHp).connect(crackG).connect(drive);
  env(crackG, 1.4, 0.0005, 0.012); stops.push([crack, 0.1]);

  // blast: filter sweeps 5 kHz -> 450 Hz
  const blast = noiseSrc(), blastLp = ac.createBiquadFilter(), blastG = ac.createGain();
  blastLp.type = 'lowpass'; blastLp.Q.value = 0.9;
  blastLp.frequency.setValueAtTime(5000 * pitch, t);
  blastLp.frequency.exponentialRampToValueAtTime(450, t + 0.3);
  blast.connect(blastLp).connect(blastG).connect(drive);
  env(blastG, 1.5, 0.002, 0.075); stops.push([blast, 0.7]);

  // body: the boxy mid-range "BOOM" that small speakers can still play
  const body = noiseSrc(), bodyBp = ac.createBiquadFilter(), bodyG = ac.createGain();
  bodyBp.type = 'bandpass'; bodyBp.frequency.value = 230 * pitch; bodyBp.Q.value = 0.8;
  body.connect(bodyBp).connect(bodyG).connect(drive);
  env(bodyG, 3.2, 0.003, 0.07); stops.push([body, 0.6]);

  // thump: 120 Hz falling to 38 Hz
  const thump = ac.createOscillator(), thumpG = ac.createGain();
  thump.frequency.setValueAtTime(120 * pitch, t);
  thump.frequency.exponentialRampToValueAtTime(38, t + 0.22);
  thump.connect(thumpG).connect(drive);
  env(thumpG, 0.5, 0.004, 0.08); stops.push([thump, 0.6]);

  for (const [s, len] of stops) {
    s.start(t, s.buffer ? Math.random() * 3 : undefined);
    s.stop(t + len);
  }
}

// Shotgun blast (shotgun_fire.mp3). The file is mastered hot: its peaks reach ~+3 dBFS, which the
// browser would clip into a crackle at the output. WebAudio decodes to floats, so nothing is lost
// yet: a gain brings it back under full scale, a 25 Hz high-pass takes out its slight DC offset
// and a limiter catches a double (two blasts summed). `delay` offsets the second barrel of a double
// a hair, so the pair sounds thick instead of just louder.
const SHOTGUN_FIRE_GAIN = 0.68;
function shotgunBlast(vol = 1, delay = 0) {
  if (!ctx || !samples.shotgunFire) { sfx.shot(); return; }   // not loaded yet: the old synth shot
  const src = ctx.createBufferSource();
  src.buffer = samples.shotgunFire;
  src.playbackRate.value = 0.97 + Math.random() * 0.06;   // a touch of variety, not enough to change the gun
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 25;
  const g = ctx.createGain(); g.gain.value = SHOTGUN_FIRE_GAIN * vol;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3; limiter.knee.value = 2; limiter.ratio.value = 20;
  limiter.attack.value = 0.001; limiter.release.value = 0.1;
  src.connect(hp).connect(g).connect(limiter).connect(ctx.destination);
  src.start(ctx.currentTime + delay);
}

function noise(dur, freq, vol) {
  if (!ctx) return;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(ctx.destination);
  src.start();
}

// Short mechanical click: a burst of noise ringing around one frequency, `delay` seconds from now.
function click(freq, dur, vol, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay, src = ctx.createBufferSource();
  src.buffer = noiseBank(ctx).white;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2.5;
  f.frequency.value = freq * (0.95 + Math.random() * 0.1);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol * 2, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(t, Math.random() * 3, dur);
}

function tone(f1, f2, dur, type, vol) {
  if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
  o.type = type;
  o.frequency.setValueAtTime(f1, t);
  o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t); o.stop(t + dur);
}

// v = 0..1 distance attenuation where it matters.
export const sfx = {
  jump: () => sample('jump', 0.7),
  shot: () => { noise(0.28, 1600, 0.55); tone(140, 40, 0.16, 'square', 0.18); },   // pistol
  shotgun: (barrel = 0) => shotgunBlast(1, barrel * 0.012),   // barrel = index within a double shot
  shotgunReload: () => new Voice('shotgunReload', 0.65),        // returns the Voice: stop() if the reload is cancelled
  railgun: () => railgunBlast(ctx, ctx && ctx.destination, 1.1),
  empty: () => tone(900, 700, 0.04, 'square', 0.05),
  reloadStart: () => { tone(420, 260, 0.06, 'square', 0.07); noise(0.05, 2500, 0.12); },                 // magazine out / gun broken open
  reloadEnd: () => { tone(260, 520, 0.05, 'square', 0.08); setTimeout(() => noise(0.04, 3000, 0.16), 70); },  // in, and the click
  // pistol reload, one sound per moment (WEAPONS.pistol.reloadCues)
  magOut: () => { click(3200, 0.02, 0.35); click(1500, 0.09, 0.14, 0.03); },                               // catch, then the magazine sliding out
  magFloor: () => { for (const [d, v] of [[0, 0.16], [0.09, 0.09], [0.15, 0.05]]) { click(2100, 0.05, v, d); click(900, 0.06, v, d); } },   // clatters on the ground
  magTouch: () => click(1800, 0.05, 0.14),                                                                 // finds the mouth of the grip
  magIn: () => { click(700, 0.05, 0.5); click(2600, 0.025, 0.4, 0.02); },                                  // slapped home, latched
  slideForward: () => { click(2400, 0.03, 0.35); click(1000, 0.07, 0.5, 0.025); click(4200, 0.03, 0.2, 0.03); },   // runs forward and slams shut
  fireball: (v = 1) => tone(320, 90, 0.45, 'sawtooth', 0.12 * v),
  explode: (v = 1) => noise(0.35, 500, 0.3 * v),
  enemyPain: () => tone(520, 170, 0.18, 'sawtooth', 0.12),
  enemyAlert: () => tone(180, 420, 0.3, 'sawtooth', 0.1),
  death: () => tone(320, 40, 0.8, 'sawtooth', 0.16),
  playerHurt: () => tone(220, 90, 0.22, 'square', 0.16)
};
