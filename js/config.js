// All tunable numbers in one place. Change gameplay here, not in the systems.

export const RENDER = {
  maxPixelRatio: 1.5,   // render at native resolution up to this devicePixelRatio; lower it if FPS drops
  fovHorizontal: 90,   // degrees, kept constant on any aspect ratio (modern shooters: 90-100)
  // Lighting is computed in linear HDR; tone mapping squeezes it into the screen's range so lava,
  // fireballs and muzzle flashes roll off softly instead of clipping. 'aces' (filmic, contrasty) keeps
  // the dark hellish mood best; 'neutral' (Khronos PBR Neutral) and 'agx' look flatter here; 'none' clips.
  toneMapping: 'aces',
  exposure: 1.3,        // ACES darkens mid-tones; 1.3 brings the scene back to its pre-r187 brightness
  fogColor: 0x3b1a12,
  fogNear: 6,
  fogFar: 80
};

// Simulation clock (js/game.js). Gameplay runs in fixed ticks, like any fps game servers (sv_fps) and
// Unity's FixedUpdate: jump height, friction and air control are identical at 60, 144 or 240 FPS.
// The renderer draws between the last two ticks (interpolation), so motion stays smooth at any FPS.
export const SIM = {
  tickRate: 125,        // ticks per second (Q3 com_maxfps 125 is the classic value movement was tuned at)
  maxFrameTime: 0.1,    // seconds; a longer hitch (tab switch, GC) is not caught up, the game just pauses
  maxTicksPerFrame: 15  // safety cap so a slow machine never falls into a catch-up spiral
};

// Crosshair (js/hud.js)
export const HUD = {
  comfortDot: true,     // fixed dot in the centre: a steady reference point that helps against motion sickness
  crosshairGap: 10,     // distance from the centre to each line, in CSS pixels
  crosshairLength: 7,   // length of each line
  recoilSpread: 6       // how far the lines open up right after a shot
};

// First-person weapon model (js/viewmodel.js)
export const VIEWMODEL = {
  fov: 54,                          // separate from the world FOV so the gun keeps its shape
  bobAmount: 0.012,
  swayAmount: 0.6,
  // per gun: position right of centre, below and in front of the eye (metres), slight turn toward
  // the crosshair, how hard a shot kicks it back, and the reload pose: offset [x, y, z] in metres
  // and turn [pitch, yaw, roll] in radians at the middle of a reload
  // shotgun reload: the whole gun tilts away (reloadPose), the barrels break open on their hinge by
  // breakAngle (radians, muzzles down) and the spent shells fly out at ejectAt. Timings are 0..1 of
  // the reload, matched to shotgun_reload.mp3 (2.5 s): opened by 0.12 (lever and break ~0.2-0.3 s),
  // shells thrown at 0.09 (~0.22 s, on the break-open click), barrels shut between 0.78 and 0.84 (~1.95-2.1 s), gun back up
  // by 0.98 (last click ~2.4 s). pose / barrels: [done opening, start closing, closed]
  shotgun: { position: [0.15, -0.16, -0.38], yaw: -0.07, recoilImpulse: 7, flashSize: 1, reloadPose: [-0.05, -0.03, 0.03, -0.4, 0.3, 0.7],
             breakAngle: 0.6, ejectAt: 0.09, poseTiming: [0.12, 0.84, 0.98], barrelTiming: [0.1, 0.78, 0.84] },
  pistol:  { position: [0.13, -0.13, -0.32], yaw: -0.05, recoilImpulse: 4, flashSize: 0.5, length: 0.21,
             // reload: the gun comes up and turns its left side and the bottom of the grip into view
             reloadPose: [-0.03, 0.135, -0.1, 0.3, 0.7, -0.5], poseTiming: [0.13, 0.84, 0.99],
             // 0..1 of the reload: the old magazine falls out, the new one appears from below, is lined up
             // with the grip, clicks in, and (only if the gun was empty) the locked slide snaps forward
             magazineTiming: { drop: 0.14, enter: 0.28, aligned: 0.56, seated: 0.66, slide: 0.8 },
             seatKick: 3, slideKick: 2.5,   // jolts of the gun, in the units of recoilImpulse
             // aiming (right button): the iron sights line up with the centre of the screen
             aim: { distance: 0.17,    // eye to rear sight, metres: smaller = bigger gun on screen
                    steady: 0.15,      // how much of the walk bob, look sway and landing dip is left
                    recoil: 0.35,      // how much of the recoil kick is left
                    flash: 0.5 } },    // muzzle flash size, so it does not hide the target
  // railgun: no yaw / pitch on purpose: the barrel stays parallel to the view, so on screen it points
  // straight at the crosshair and the beam continues its axis; the side offset shows the flask.
  // It has no iron sights, so aiming only zooms in and steadies it: it stays at the side, with the crosshair on
  railgun: { position: [0.21, -0.19, -0.5], yaw: 0, pitch: 0, recoilImpulse: 9, flashSize: 0.8,
             aim: { steady: 0.3, recoil: 0.6, flash: 0.7 } }   // jar-and-flask model (js/railgunModel.js)
};

// Lava pools in low ground (textures from tools/gen_textures.py lava). The pool radius is found
// automatically: the lava fills the basin up to `depth` above its lowest point.
export const LAVA = {
  pools: [
    { x: 19, z: -41, depth: 0.9 },   // north basin
    { x: -32, z: -26, depth: 0.9 }   // north-west basin, by the brick wall
  ],
  damagePerSecond: 30,  // while standing in it (the imp is a demon: immune)
  damageTick: 1 / 3,    // dealt in 10 HP steps, three times a second
  glow: 1.3,            // brightness of the cracks
  flow: [0.02, 0.008]   // slow drift of the crust (texture tiles per second)
};

// Ground texture repetition breakers (js/antiTiling.js). No fog involved.
export const GROUND_TILING = {
  enabled: true,
  cellScale: 0.35,       // stochastic tiling: how big the areas with one texture offset are (smaller = bigger areas)
  farScale: 0.25,        // far away the texture is also sampled 4x larger...
  farRange: [18, 60],    // ...fading in between these distances (metres)
  macroScale: 1 / 20,    // macro variation: size of the darker / lighter / browner patches (1 / metres)
  macroStrength: 0.35    // how strong those patches are (0 turns them off)
};

// Sky dome (js/sky.js): colours and cloud motion
export const SKY = {
  zenith: 0x2e0e0e,       // overhead: dark crimson
  horizon: 0x5a1c10,      // low sky: smouldering red
  glow: 0x7a2a0c,         // fiery band right at the horizon
  cloudDark: 0x0e0505,    // storm clouds: darker than the sky so they read as silhouettes
  cloudLit: 0xd2561e,     // cloud edges lit by fire from below
  wisp: 0x8a3a24,         // thin fast wisps in the upper layer
  wind: [0.24, 0.1],      // cloud drift direction and base speed (dome units per second)
  speed: 1.0,             // overall cloud speed multiplier: raise it for a wilder sky
  wispSpeedRatio: 1.9     // the upper wisps move this much faster than the main clouds
};

export const ARENA = {
  terrainSize: 170,
  terrainSegments: 256, // mesh density: 170 m / 256 = 0.66 m per quad, so hill crests stay round
  limit: 58,            // hard clamp for the player, boundary walls sit at ±60
  spawnLimit: 54
};

export const PLAYER = {
  start: { x: 0, z: 24 },
  eyeHeight: 1.75,     // modern eye level; classic DOOM feel was ~1.6 with a 2.3 m imp
  radius: 0.4,
  // Quake 3 style movement: velocity with acceleration and friction instead of instant moves.
  // For reference Q3 runs at 320 units/s ~ 8 m/s; human walking pace is ~1.4 m/s.
  runSpeed: 15,         // default pace (m/s): always run, as in Quake 3
  walkSpeed: 8.5,       // while holding Shift: silent, the imp only notices you by sight (ENEMY.closeSenseRange)
  crouchSpeed: 4.5,     // while holding Ctrl (or C): slow and silent, like walking (Q3 ducks at 1/4 speed)
  crouchKeys: ['ControlLeft', 'ControlRight', 'KeyC'],   // C as a spare: Ctrl+W closes the browser tab
  crouchEyeHeight: 1.05,  // eye level while crouching
  crouchHeight: 1.25,   // collision height while crouching (standing: BODY_HEIGHT in js/world.js)
  crouchTime: 0.12,     // seconds for the camera to go down or come back up
  quietMargin: 0.5,     // still slowing down from a run: footsteps count as quiet below walkSpeed + this
  noiseTime: 0.5,       // seconds a jump or a landing stays audible
  groundAccel: 10,      // Q3 pm_accelerate: how fast you reach top speed (~0.1 s)
  airAccel: 1,          // Q3 pm_airaccelerate: weak air control, enough for strafe-jumping
  friction: 6,          // Q3 pm_friction: how fast you stop (~0.15 s)
  stopSpeed: 2.5,       // below this speed friction acts as if at this speed, so you stop cleanly
  jumpSpeed: 6.8,       // Q3 270 u/s
  jumpLockTime: 0.4,    // seconds after takeoff when touching the ground does not count as landing
  gravity: 20,          // Q3 800 u/s^2
  headBob: 0.012,       // camera bob height in metres; 0 disables it (comfort)
  landDip: true,        // short camera dip on hard landings
  maxHp: 100,
  startAmmo: 40,
  mouseSensitivity: 0.0022,
  maxPitch: 1.45
};

// Shared by all weapons (js/weapon.js). All guns reload from one reserve of ammo (PLAYER.startAmmo).
export const WEAPON = {
  start: 'shotgun',     // weapon in hand at spawn
  aimTime: 0.15,        // seconds to bring the sights up to the eye or back down
  aimTapTime: 0.2,      // right button: a press shorter than this toggles aiming, a longer one aims while held (PUBG)
  switchTime: 0.35,     // seconds to lower one gun and raise the other
  range: 220,
  ammoPerKill: 12,
  reloadKey: 'KeyR'
};

// Per weapon: number key, pellets per shot, damage per pellet, seconds between shots,
// spread (cone half-angle in degrees: pellets land anywhere inside it), crosshair kick (0..1),
// sound (a name in `sfx`, js/audio.js), light (colour of the muzzle light), beam (draw a rail trail),
// magazine (shots before a reload; none = fires straight from the reserve), reloadTime (seconds),
// noiseRange (metres: a shot is heard this far, and the imp comes to check where it came from),
// semiAuto (one shot per click, holding the button does not repeat), barrels (each shot fires the next
// barrel; its muzzle flashes alone), reloadSound (a recorded sound as long as reloadTime, in `sfx`;
// it stops if the reload is cancelled by switching guns), reloadCues (separate sounds instead:
// [0..1 of the reload, name in `sfx`, true = only when reloading an empty gun]), zoom (the right mouse
// button aims with this magnification), ironSights (aiming looks through them: the crosshair fades out).
// Shotgun: one barrel per click, 9 pellets of buckshot each: 9 x 15 = 135 point-blank, more than the
// imp's 100 HP. The tight cone keeps most pellets on the imp out to ~10 m, so a right-left pair kills there.
export const WEAPONS = {
  pistol:  { key: 'Digit1', pellets: 1, damage: 20, cooldown: 0.28, zoom: 1.5, ironSights: true, spread: 0.3, crosshairKick: 0.55, sound: 'shot', light: 0xffc070, magazine: 15, reloadTime: 2, noiseRange: 25,
             // matched to VIEWMODEL.pistol.magazineTiming; the magazine reaches the floor about half a second after it drops
             reloadCues: [[0.14, 'magOut'], [0.46, 'magFloor'], [0.56, 'magTouch'], [0.66, 'magIn'], [0.8, 'slideForward', true]] },
  shotgun: { key: 'Digit2', pellets: 9, damage: 15, cooldown: 0.1, spread: 2.5, crosshairKick: 1, sound: 'shotgun', light: 0xffc070, magazine: 2, reloadTime: 2.5,
             reloadSound: 'shotgunReload', noiseRange: 45, semiAuto: true, barrels: 2 },
  railgun: { key: 'Digit3', pellets: 1, damage: 200, cooldown: 1.5, spread: 0, crosshairKick: 1, zoom: 2, sound: 'railgun', light: 0x50ff70, beam: true, noiseRange: 45 }
};

// Railgun trail (js/beams.js)
export const RAILGUN_BEAM = {
  color: 0x30ff60,      // outer glow
  coreColor: 0xd8ffe0,  // hot, almost white centre line
  coreRadius: 0.01,     // metres (at the far end; the beam is thinner where it leaves the gun)
  glowRadius: 0.04,
  glowGrowth: 1.5,      // the glow widens to 2.5x while it fades
  life: 0.9,            // seconds until the trail is gone
  start: [0.14, -0.12, -0.88]  // fallback start (right, down, forward of the eye); normally the beam leaves the model's muzzle
};

export const ENEMY = {
  start: { x: 0, z: -32 },
  maxHp: 100,
  radius: 0.6,
  height: 1.9,         // imp height in metres (model is auto-scaled to it)
  eyeHeight: 1.6,      // where it looks from and throws fireballs
  sightRange: 50,
  closeSenseRange: 10,  // hears your running steps, jumps and landings from any direction inside this radius
  quietSenseRange: 2,   // walking (Shift) you can sneak up from behind until this close
  viewConeDot: -0.35,   // ~140° cone while wandering
  losInterval: 0.15,
  attackRange: 30,
  attackCooldown: [1.5, 2.8],
  keepDistance: 7,
  chaseSpeed: 4.3,
  strafeSpeed: 2.6,
  searchSpeed: 2.8,
  searchTime: 4,
  wanderSpeed: 2,
  meleeRange: 1.6,
  meleeDamage: 10,
  meleeCooldown: 0.9,
  respawnDelay: 5,
  respawnDistance: [28, 48],
  growlVolume: 0.85,    // the imp's constant growl (assets/sounds/imp_growl.mp3) at point-blank range
  growlRange: 40        // metres: beyond this it is silent; it gets louder smoothly as the imp comes closer
};

export const FIREBALL = {
  speed: 15,
  damage: 15,
  lifetime: 4,
  hitRadius: 0.9,
  shootRadius: 0.6,     // metres: size of the ball for bullets; any hit makes it explode in mid-air
  shotBurst: 22,        // sparks when a ball is shot down (a normal impact makes 8)
  // Sounds (assets/sounds). Volumes are at point-blank range; all of them fade out over soundRange.
  launchVolume: 0.8,    // fireball_start_launching.mp3: leaves the imp's hand
  flightVolume: 0.3,    // synthesized roar (Roar in js/audio.js) that flies with the ball until it explodes
  doppler: 0.2,         // pitch shift as the ball flies at you (+20%) or away (-20%); 0 turns it off
  hitVolume: 1,         // fireball_finish_hits.mp3: explosion on impact
  soundRange: 45        // metres: beyond this it is silent; louder as the ball comes at you
};

// [centerX, centerZ, width (X), depth (Z), height above terrain]
export const WALLS = [
  [0, -60, 122, 2, 7], [0, 60, 122, 2, 7], [-60, 0, 2, 122, 7], [60, 0, 2, 122, 7],
  [-8, -6, 10, 1.5, 4], [8, 6, 10, 1.5, 4], [0, -16, 1.5, 10, 4],
  [14, -12, 6, 6, 5], [-15, 12, 6, 6, 5], [25, 20, 1.5, 14, 5], [-28, -24, 14, 1.5, 5],
  [-40, 8, 1.5, 12, 5], [40, 4, 10, 1.5, 5]   // (-40, 8) moved off the bridge line
];

// Concrete bridges and ramps in the Quake 3 spirit: no railings, run straight up and across.
// Points are [x, z] in metres, heights are absolute. Bridges and ramps must be axis-aligned.
export const STRUCTURES = {
  bridges: [
    // `from` / `to` are the centres of the two ends of the deck
    // decks must only touch, never overlap: two coplanar tops in the same spot flicker (z-fighting)
    { from: [-52, -6], to: [10, -6], width: 4, top: 7.5, supportEvery: 16 },   // across the map, ends at the north bridge's edge
    { from: [12, -8], to: [12, 52], width: 4, top: 7.5, supportEvery: 16 }     // turns north at the corner
  ],
  ramps: [
    // `from` is the low end on the ground, `to` the high end touching a bridge edge
    { from: [-24, 14], to: [-24, -4], width: 4, top: 7.5 },   // south side, up to the long bridge (~30°)
    { from: [-4, 18], to: [10, 18], width: 4, top: 7.5 }      // west side, up to the north bridge (~27°)
  ]
};
