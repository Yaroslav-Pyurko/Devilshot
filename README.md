# Devilshot

DOOM-style 3D shooter spike in the browser. Three.js r187, plain ES modules with an import map, no build step.

## Run

ES modules don't load from `file://`, so the game must be served over http:

- **Windows:** double-click `start.cmd`. It starts a tiny PowerShell server on http://localhost:8080 (or the next free port if 8080 is busy) and opens the browser. Close the window to stop it.
- **Alternatives:** VS Code "Live Server", `npx serve .`, or `python -m http.server 8080`.

Everything (Three.js, fonts) is in the repo, so it works offline.

## Controls

WASD move, mouse look, LMB shoot (hold for auto fire), RMB pistol: aim down the sights at 1.5x, railgun: 2x zoom (tap to toggle or hold), shotgun: both barrels at once, 1 pistol, 2 shotgun, 3 railgun, R reload, Shift walk (running is the default), Ctrl or C crouch, Space jump, Esc pause.

## Structure

```
index.html          page shell, HUD and overlay markup
css/style.css       UI styles, local @font-face
js/main.js          entry point
js/game.js          wires the systems, owns renderer/scene/camera and the main loop
js/config.js        all tunable numbers and the wall layout
js/world.js         terrain (dense mesh, analytic normals and raycast), walls, concrete bridges and ramps; 3D box collision with ramps, floors, ceilings, line of sight
js/antiTiling.js    hides ground texture repetition: stochastic tiling, distance blend, macro variation (shader patch)
js/sky.js           Quake 3 style sky dome: two layers of fast scrolling procedural clouds (shader)
js/player.js        movement, gravity, jumping, health
js/weapon.js        hitscan pistol, shotgun (9 pellets) and railgun: switching, magazines and reloads, muzzle flash, recoil
js/beams.js         railgun trail: green core and glow that widens and fades
js/viewmodel.js     first-person guns (chrome double-barrel + pistol): own render pass, switching, recoil, sway, bob, muzzle flash
js/pistolModel.js   loads the pistol glTF (Quaternius, CC0), materials, its Fire animation, the loose magazine for the reload
js/railgunModel.js  procedural railgun: two jars and a glowing green flask, coil rings, corrugated hose, bubbles
js/enemy.js         Imp AI state machine (wander, chase, search), attack timing
js/impModel.js      original low-poly red-and-black winged demon built in code: skeleton, walk/throw/melee/pain/death and wing animations; colours, limb and wing size are constants at the top
js/projectiles.js   enemy fireballs
js/particles.js     hit puffs, blood, explosion sparks
js/hud.js           crosshair canvas, floating damage numbers (menu option), status bar
js/input.js         keyboard, mouse, pointer lock
js/overlay.js       start / pause / death screen, mouse sensitivity slider
js/settings.js      player settings saved in the browser (localStorage)
js/i18n.js          interface translations (English, Ukrainian, Polish, Hebrew with RTL)
js/textures.js      texture loading/filtering, particle sprites
js/audio.js         WebAudio: recorded samples, positional voices, synthesized roar and effects
js/utils.js         small helpers
lib/three.module.js Three.js r187 (+ three.core.js; MIT, see lib/three.LICENSE.txt). Linear colour pipeline:
                    sRGB textures, ACES tone mapping (RENDER.toneMapping / exposure in js/config.js)
lib/addons/         Three.js r187 addons, unmodified: GLTFLoader + the utils it imports ('three' via the import map in index.html)
assets/fonts/       Rubik (display) and IBM Plex Sans (+ Hebrew), split by script; OFL licences included
assets/textures/    512px seamless albedo + normal maps: sand, lava (+ glow map), bricks, concrete (generated)
assets/models/      pistol.glb: "Animated Pistol" by Quaternius, CC0 (public domain)
assets/sounds/      recorded samples: jump.mp3 (~2 KB), imp_growl.mp3 (3 s seamless loop, positional: louder as the imp gets closer), fireball_start_launching.mp3, fireball_finish_hits.mp3 (the flight roar between them is synthesized, Quake 3 rocket style, with Doppler), shotgun_fire.mp3, shotgun_reload.mp3 (2.5 s: break open, shells out and falling, two shells in, snap shut; the reload animation is timed to it); other effects are synthesized in js/audio.js
tools/gen_textures.py  regenerates assets/textures (Python, numpy + pillow)
```

## Textures

World textures are procedural and generated offline:

```
pip install numpy pillow
python tools/gen_textures.py
```

Tweak colors, noise and brick layout in the script, rerun, refresh the browser.

## Where to extend

- Gameplay tuning: `js/config.js`.
- Weapons: stats and keys in `WEAPONS`, first-person placement in `VIEWMODEL` (`js/config.js`).
- More enemies: create more `Imp` instances in `Game` and push them to `this.enemies`.
- Level layout: `WALLS` and `STRUCTURES` (bridges, ramps) in `js/config.js`, terrain shape in `heightAt()` in `js/world.js`.
- Ground texture repetition: `GROUND_TILING` in `js/config.js` (`applyAntiTiling()` works on any MeshStandardMaterial).
- Lava pools and their damage: `LAVA` in `js/config.js` (pools sit in terrain basins, radius is found automatically).
- Better pathfinding: replace `Imp._move()` steering with A* over a grid built from `world.blocked()`.
