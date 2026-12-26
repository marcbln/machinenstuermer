/**
 * machinenstuermer Phase 0 bootstrap.
 *
 * Wires PixiJS v8 app + renderer, procedural parallax/particles/effects/HUD,
 * menus, input manager, fixed-step 60 Hz simulation accumulator (with hitstop),
 * Web Audio SFX event mapping, and the title -> play -> receipt -> reset loop.
 * While on the title screen the real simulation runs in attract mode behind
 * the marquee, driven by the title demo director (silent, looping); starting
 * the game resets to a pristine run.
 */

import { Application, TextureStyle } from 'pixi.js';
import type { Ticker } from 'pixi.js';
import {
  FIXED_DT,
  MAX_FRAME_DT,
  MAX_STEPS_PER_FRAME,
  PHASE0_SEED,
  VIEW_H,
  VIEW_W,
} from './core/constants';
import { InputManager, createEmptyInputSnapshot } from './core/input';
import { CHECKPOINT_TUNING } from './data/tuning';
import type { EnemyMode, GearMode, WorldState } from './sim/types';
import { createWorld, resetWorld, step } from './sim/step';
import { createTitleDemo } from './sim/demo';
import { getTextures, destroyTextures } from './render/textures';
import { loadBakedSprites } from './render/bakedSprites';
import type { BakedSpriteSet } from './render/bakedSprites';
import { createParticleSystem, particleTexturesFromAtlas } from './render/particles';
import { createParallax } from './render/parallax';
import { createEffects } from './render/effects';
import { createRenderer } from './render/renderer';
import { createHud, destroyPixelFont, getPixelFont } from './render/hud';
import { createMenus } from './ui/menus';
import {
  SFX,
  attachAudioUnlockListeners,
  destroyAudioSystem,
  getAudioSystem,
} from './audio/audio';
import type { SfxName } from './audio/audio';

type GameState = 'title' | 'playing' | 'paused';

const MAX_DEVICE_PIXEL_RATIO = 2;

interface ViewportMetrics {
  readonly cssW: number;
  readonly cssH: number;
  readonly dpr: number;
  readonly backingW: number;
  readonly backingH: number;
}

function measureViewport(): ViewportMetrics {
  const cssW = Math.max(1, Math.round(window.innerWidth || VIEW_W));
  const cssH = Math.max(1, Math.round(window.innerHeight || VIEW_H));
  const rawDpr = Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1;
  const dpr = Math.max(1, Math.min(MAX_DEVICE_PIXEL_RATIO, rawDpr));
  return {
    cssW,
    cssH,
    dpr,
    backingW: Math.max(1, Math.round(cssW * dpr)),
    backingH: Math.max(1, Math.round(cssH * dpr)),
  };
}

async function boot(): Promise<void> {
  TextureStyle.defaultOptions.scaleMode = 'nearest';

  const host = document.getElementById('game');
  if (!host) throw new Error('machinenstuermer: missing #game host');

  // Canvas CSS fills the viewport (100vw x 100vh); backing store matches CSS
  // pixels x devicePixelRatio (capped at 2) so the browser never upscales a
  // low-res bitmap. Renderer viewports use the hybrid layout: cover-scaled
  // sky/parallax backdrop filling the whole canvas, fit-scaled + masked
  // 480x270 playfield scene, and fit-scaled HUD safe area (dims cover the
  // full backing canvas via setDimExtent).
  const initialMetrics = measureViewport();
  const app = new Application();
  await app.init({
    width: initialMetrics.backingW,
    height: initialMetrics.backingH,
    antialias: false,
    roundPixels: true,
    resolution: 1,
    autoDensity: false,
    preference: 'webgl',
    background: '#0b1021',
  });

  const canvasEl = app.canvas as HTMLCanvasElement;
  host.appendChild(canvasEl);
  canvasEl.style.width = '100vw';
  canvasEl.style.height = '100vh';

  // -------------------------------------------------------------------------
  // Scene systems (textures -> particles/effects/parallax -> renderer -> HUD)
  // -------------------------------------------------------------------------
  const textures = getTextures();
  // Preload spriteforge schema-2 atlases from public/baked/ before the first
  // frame. Any missing/invalid atlas degrades silently to procedural art; the
  // loader never rejects, so boot works offline and from dist/ alike.
  let baked: BakedSpriteSet | null = null;
  try {
    baked = await loadBakedSprites();
  } catch {
    baked = null;
  }
  // Falling snow disabled: no snow particles emitted/pre-filled and no
  // foreground parallax snow sheets (all other pools and parallax layers stay).
  const particles = createParticleSystem({
    textures: particleTexturesFromAtlas(textures),
    snowRate: 0,
    snowPrefill: 0,
  });
  const parallax = createParallax({ snowIntensity: 0, autoDriftSpeed: 0 });
  const effects = createEffects({ textures, particles });
  const renderer = createRenderer(app, { textures, particles, parallax, effects, baked });

  const font = getPixelFont();
  const hud = createHud({ font });
  const menus = createMenus(font);
  renderer.layers.hud.addChild(hud.root, menus.root);

  const applyBackingResize = (): void => {
    const metrics = measureViewport();
    renderer.resize(metrics.backingW, metrics.backingH);
    // Full-canvas dim extents in HUD-local (480x270 fit) units so title/pause/
    // receipt dims cover the outer backdrop strips on non-16:9 viewports too.
    const fit = Math.min(metrics.backingW / VIEW_W, metrics.backingH / VIEW_H);
    hud.setDimExtent(metrics.backingW / fit, metrics.backingH / fit);
    menus.setDimExtent(metrics.backingW / fit, metrics.backingH / fit);
  };
  const onResize = (): void => applyBackingResize();
  window.addEventListener('resize', onResize);
  applyBackingResize();

  // -------------------------------------------------------------------------
  // Audio + input
  // -------------------------------------------------------------------------
  const audio = getAudioSystem();
  attachAudioUnlockListeners();
  // `gameState` lives up here so playSfx can mute the attract-mode self-test:
  // the title demo runs the real sim silently (audio also stays locked until
  // the first user gesture); gameplay/pause SFX are unchanged.
  let gameState: GameState = 'title';
  const playSfx = (name: SfxName): void => {
    if (gameState === 'title') return;
    audio.playSfx(name);
  };

  const input = new InputManager({ autoAttach: true, enableGamepad: true });
  const inputSnapshot = createEmptyInputSnapshot();
  // Attract-mode title demo: director drives a reused input snapshot (no
  // per-tick allocations) while gameState === 'title'.
  const titleDemo = createTitleDemo();
  const demoInput = createEmptyInputSnapshot();

  // -------------------------------------------------------------------------
  // Simulation + event diff tracking
  // -------------------------------------------------------------------------
  const world: WorldState = createWorld(PHASE0_SEED);

  let prevShotsFired = 0;
  let prevCrateDestroyed: boolean[] = [];
  let prevEnemyMode: EnemyMode[] = [];
  let prevGearMode: GearMode[] = [];
  let prevDeflected = new Uint8Array(0);
  let prevClogPresent = false;
  let prevGrapplePhase: string = 'idle';
  let prevPunchTick: number | null = null;
  let prevJumpHeld = false;
  let prevDashActive = false;
  let prevPlayerAlive = true;
  let prevVital = 0;

  let accumulator = 0;
  let hitstopFrames = 0;
  let demoHoldTicks = 0;
  let pointerAction = false;
  let spaceAction = false;
  let destroyed = false;

  /** Fixed-step ticks to hold the finished demo moment before looping (~0.8 s). */
  const TITLE_DEMO_HOLD_TICKS = 48;

  const resetTracking = (): void => {
    prevShotsFired = world.stats.shotsFired;
    prevCrateDestroyed = world.crates.map((crate) => crate.destroyed);
    prevEnemyMode = world.enemies.map((enemy) => enemy.mode);
    prevGearMode = world.gears.map((gear) => gear.mode);
    prevDeflected = new Uint8Array(world.projectiles.length);
    for (let i = 0; i < world.projectiles.length; i++) {
      const p = world.projectiles[i];
      if (p && p.active && p.deflected) prevDeflected[i] = 1;
    }
    prevClogPresent = world.clog !== null;
    prevGrapplePhase = world.player.grapple.phase;
    prevPunchTick = world.checkpoint.punchedAtTick;
    prevJumpHeld = world.player.jumpHeld;
    prevDashActive = world.player.dashTimer > 0;
    prevPlayerAlive = world.player.alive;
    prevVital = Math.max(0, Math.ceil(world.player.health)) + Math.max(0, Math.round(world.player.armor));
  };
  resetTracking();

  const resetDemoInput = (): void => {
    demoInput.moveX = 0;
    demoInput.moveY = 0;
    demoInput.aimX = 1;
    demoInput.aimY = 0;
    demoInput.fire = false;
    demoInput.jump = false;
    demoInput.dash = false;
    demoInput.clog = false;
    demoInput.grapple = false;
    demoInput.lockAim = false;
    demoInput.jumpPressed = false;
    demoInput.dashPressed = false;
    demoInput.clogPressed = false;
    demoInput.grapplePressed = false;
    demoInput.interactPressed = false;
  };

  /**
   * Reset the attract-mode loop (and any finished/partial run) to a pristine
   * room: world, event trackers, pools/effects/renderer/hud, demo director
   * and demo input, plus hold/hitstop timers. Shared by the title loop reset
   * and startGame() so a run started from the title always begins clean.
   */
  const resetTitleDemo = (): void => {
    resetWorld(world, PHASE0_SEED);
    resetTracking();
    particles.reset();
    effects.reset();
    renderer.reset();
    hud.reset();
    titleDemo.reset();
    resetDemoInput();
    demoHoldTicks = 0;
    hitstopFrames = 0;
  };

  const triggerHitstop = (frames: number): void => {
    const clamped = Math.min(5, Math.max(0, Math.floor(frames)));
    if (clamped > hitstopFrames) hitstopFrames = clamped;
  };

  const processStepEvents = (): void => {
    const p = world.player;
    const stats = world.stats;

    // Shots: muzzle flash/casing/smoke + Pile-Driver blast SFX + micro-shake.
    if (stats.shotsFired > prevShotsFired) {
      effects.shot(world);
      playSfx(p.weapon === 'rivet' ? SFX.shoot : SFX.shotgun);
      renderer.triggerShake(-p.aimX, -p.aimY, 1.8, 0.09);
    }
    prevShotsFired = stats.shotsFired;

    // Jump + dash start.
    if (p.jumpHeld && !prevJumpHeld && p.alive && p.vy < 0) {
      effects.jump(world);
      playSfx(SFX.jump);
    }
    prevJumpHeld = p.jumpHeld;

    const dashActive = p.dashTimer > 0;
    if (dashActive && !prevDashActive && p.alive) {
      effects.dash(world);
      renderer.triggerShake(-p.dashDirX, -p.dashDirY, 1.2, 0.1);
    }
    prevDashActive = dashActive;

    // Player damage / respawn feedback.
    const vital =
      Math.max(0, Math.ceil(p.health)) + Math.max(0, Math.round(p.armor));
    if (vital < prevVital) {
      effects.playerHit(p.x, p.y);
      renderer.triggerShake(0, 1, 2.4, 0.2);
    }
    prevVital = vital;
    if (p.alive && !prevPlayerAlive) {
      effects.respawn(p.x, p.y);
    }
    prevPlayerAlive = p.alive;

    // Crate destruction bursts.
    for (let i = 0; i < world.crates.length; i++) {
      const crate = world.crates[i];
      if (!crate) continue;
      const wasDestroyed = prevCrateDestroyed[i] === true;
      if (!wasDestroyed && crate.destroyed) {
        effects.crateDestroyed(crate.x, crate.y, crate.width, crate.height);
        triggerHitstop(1);
        renderer.triggerShake(crate.x - p.x, crate.y - p.y, 1.9, 0.13);
      }
      prevCrateDestroyed[i] = crate.destroyed;
    }

    // Gear jam / chain explosion transitions.
    for (let i = 0; i < world.gears.length; i++) {
      const gear = world.gears[i];
      if (!gear) continue;
      const previous = prevGearMode[i];
      if (gear.mode !== previous) {
        if (gear.mode === 'jammed' && previous === 'spinning') {
          effects.gearJammed(gear.x, gear.y);
          playSfx(SFX.clogClang);
          triggerHitstop(2);
          renderer.triggerShake(gear.x - p.x, gear.y - p.y, 2.6, 0.16);
        } else if (gear.mode === 'exploding') {
          const radius = gear.explosionRadius > 0 ? gear.explosionRadius : 42;
          effects.gearExplosion(gear.x, gear.y, radius);
          playSfx(SFX.explosion);
          triggerHitstop(4);
          renderer.triggerShake(gear.x - p.x, gear.y - p.y, 4.8, 0.3);
        }
      }
      prevGearMode[i] = gear.mode;
    }

    // Enemy deaths (turrets shot / drones yanked).
    for (let i = 0; i < world.enemies.length; i++) {
      const enemy = world.enemies[i];
      if (!enemy) continue;
      const previous = prevEnemyMode[i];
      if (enemy.mode === 'dead' && previous !== 'dead') {
        effects.enemyDestroyed(enemy.x, enemy.y, enemy.width, enemy.height, enemy.kind);
        playSfx(SFX.explosion);
        triggerHitstop(enemy.kind === 'turret' ? 3 : 2);
        renderer.triggerShake(enemy.x - p.x, enemy.y - p.y, 3.2, 0.22);
      }
      prevEnemyMode[i] = enemy.mode;
    }

    // Dash-deflect clang events.
    for (let i = 0; i < world.projectiles.length; i++) {
      const projectile = world.projectiles[i];
      const wasDeflected = prevDeflected[i] === 1;
      const isDeflected = projectile !== undefined && projectile.active && projectile.deflected;
      if (isDeflected && !wasDeflected && projectile) {
        effects.deflect(projectile.x, projectile.y);
        playSfx(SFX.dashDeflect);
        triggerHitstop(1);
        renderer.triggerShake(p.facing, 0, 1.4, 0.1);
      }
      prevDeflected[i] = isDeflected ? 1 : 0;
    }

    // Iron Clog throw / phase changes.
    const hasClog = world.clog !== null;
    if (hasClog && !prevClogPresent) {
      effects.clogThrown(world);
    }
    prevClogPresent = hasClog;

    // Grapple attach / release feedback.
    const grapplePhase = p.grapple.phase;
    if (grapplePhase !== prevGrapplePhase) {
      if (grapplePhase === 'attached' || grapplePhase === 'yanking') {
        effects.grappleAttached(p.grapple.tipX, p.grapple.tipY);
      } else if (
        (prevGrapplePhase === 'attached' ||
          prevGrapplePhase === 'yanking' ||
          prevGrapplePhase === 'extending') &&
        (grapplePhase === 'retracting' || grapplePhase === 'idle')
      ) {
        effects.grappleRelease(p.grapple.tipX, p.grapple.tipY);
      }
      prevGrapplePhase = grapplePhase;
    }

    // Punch-clock checkpoint ka-CHUNK + receipt reveal.
    const punchTick = world.checkpoint.punchedAtTick;
    if (punchTick !== null && punchTick !== prevPunchTick) {
      effects.checkpointPunch(world);
      playSfx(SFX.punchClock);
      triggerHitstop(2);
      renderer.triggerShake(0, -1, 2.2, 0.18);
    }
    prevPunchTick = punchTick;
  };

  // -------------------------------------------------------------------------
  // Menu / flow actions
  // -------------------------------------------------------------------------
  const startGame = (): void => {
    if (gameState !== 'title') return;
    gameState = 'playing';
    // Starting from the attract loop always begins a pristine run: clear the
    // demo world/pools/director state (spawn, full HP, unpunched clock, zero
    // stats, no leftover FX/shake) before the first play tick.
    resetTitleDemo();
    menus.setMode('none');
    hud.root.visible = true;
    accumulator = 0;
    hitstopFrames = 0;
    // Flush menu key presses / pad latches so starting does not jump or punch.
    input.pollInto(inputSnapshot);
    void audio.unlock();
  };

  const pauseGame = (): void => {
    if (gameState !== 'playing') return;
    if (world.phase === 'receipt') return;
    gameState = 'paused';
    menus.setMode('pause');
    hud.root.visible = false;
    accumulator = 0;
  };

  const resumeGame = (): void => {
    if (gameState !== 'paused') return;
    gameState = 'playing';
    menus.setMode('none');
    hud.root.visible = true;
    accumulator = 0;
    input.pollInto(inputSnapshot);
  };

  const resetRoom = (): void => {
    resetWorld(world, PHASE0_SEED);
    resetTracking();
    particles.reset();
    effects.reset();
    renderer.reset();
    hud.reset();
    accumulator = 0;
    hitstopFrames = 0;
    if (gameState === 'paused') {
      gameState = 'playing';
      menus.setMode('none');
    }
    hud.root.visible = true;
    input.pollInto(inputSnapshot);
  };

  // -------------------------------------------------------------------------
  // DOM gesture listeners (start click, Space, audio unlock, zero-scroll)
  // -------------------------------------------------------------------------
  const onWindowKeyDown = (event: KeyboardEvent): void => {
    if (event.code === 'Space' && !event.repeat) {
      spaceAction = true;
      if (gameState !== 'playing' || world.phase === 'receipt') {
        void audio.unlock();
      }
    }
  };
  window.addEventListener('keydown', onWindowKeyDown);

  const onCanvasPointerDown = (event: PointerEvent): void => {
    event.preventDefault();
    pointerAction = true;
    void audio.unlock();
  };
  canvasEl.addEventListener('pointerdown', onCanvasPointerDown);
  const onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };
  canvasEl.addEventListener('contextmenu', onContextMenu);

  hud.root.visible = false;
  menus.setMode('title');

  // -------------------------------------------------------------------------
  // Fixed-step accumulator + single render per animation frame
  // -------------------------------------------------------------------------
  const onTick = (ticker: Ticker): void => {
    if (destroyed) return;
    const rawFrameDt = Math.min(ticker.deltaMS / 1000, MAX_FRAME_DT);

    // Poll the gamepad once per rendered frame so pad UI actions work in
    // title/pause/receipt states too (does not consume latches; edge-safe
    // alongside the per-fixed-tick pollInto sampling).
    input.sampleUiFrame();

    // Consume menu/UI latches (once per rendered frame; gameplay snapshot
    // polling happens once per fixed sim tick below). Keyboard Enter sets
    // start + interact; pad Start sets start + pause; pad A sets jump + start
    // + interact. startLatched is consumed here (so an A/Enter punch cannot
    // also dismiss the receipt next frame), while interactPressed is consumed
    // by pollInto on the fixed sim tick.
    const startPressed = input.consumeStartPressed();
    const pausePressed = input.consumePausePressed();
    const resetPressed = input.consumeResetPressed();
    const spacePressed = spaceAction;
    spaceAction = false;
    const clicked = pointerAction;
    pointerAction = false;

    if (gameState === 'title') {
      if (startPressed || spacePressed || clicked) {
        startGame();
      } else {
        // Attract mode: run the real 60 Hz simulation behind the title
        // marquee, driven by the title demo director (SFX suppressed above).
        // Effects/particles/shake/parallax all work so the self-test looks
        // alive; hitstop freezes the sim exactly like gameplay.
        accumulator += rawFrameDt;
        let steps = 0;
        while (accumulator >= FIXED_DT && steps < MAX_STEPS_PER_FRAME) {
          accumulator -= FIXED_DT;
          steps += 1;
          if (demoHoldTicks > 0) {
            // Hold the completed moment (punch/receipt FX) briefly, then
            // reset the attract loop and start over.
            demoHoldTicks -= 1;
            if (demoHoldTicks <= 0) {
              resetTitleDemo();
              accumulator = 0;
              break;
            }
            continue;
          }
          if (hitstopFrames > 0) {
            hitstopFrames -= 1;
            continue;
          }
          titleDemo.poll(world, demoInput);
          step(world, demoInput, FIXED_DT);
          processStepEvents();
          if (titleDemo.isComplete(world) || world.phase === 'receipt') {
            demoHoldTicks = TITLE_DEMO_HOLD_TICKS;
          }
        }
        if (steps >= MAX_STEPS_PER_FRAME) {
          accumulator = Math.min(accumulator, FIXED_DT);
        }
      }
    } else if (gameState === 'paused') {
      if (pausePressed || clicked || startPressed) {
        resumeGame();
      } else if (resetPressed) {
        resetRoom();
      }
    } else {
      if (world.phase === 'receipt') {
        if (resetPressed || startPressed || spacePressed || clicked) {
          resetRoom();
        }
      } else if (resetPressed) {
        resetRoom();
      } else if (pausePressed) {
        pauseGame();
      }

      if (gameState === 'playing' && world.phase !== 'receipt') {
        accumulator += rawFrameDt;
        let steps = 0;
        while (accumulator >= FIXED_DT && steps < MAX_STEPS_PER_FRAME) {
          accumulator -= FIXED_DT;
          steps += 1;
          if (hitstopFrames > 0) {
            hitstopFrames -= 1;
            continue;
          }
          input.pollInto(inputSnapshot);
          // A = jump + punch: when the punch is in reach, consume the press
          // as a pure interact (no jump) so the jump displacement can never
          // carry the player out of the checkpoint radius before step()'s
          // post-movement punch check. Away from the clock A still jumps.
          if (
            inputSnapshot.interactPressed === true &&
            world.player.alive &&
            Math.hypot(
              world.player.x - world.checkpoint.x,
              world.player.y - world.checkpoint.y,
            ) <= CHECKPOINT_TUNING.interactRadius
          ) {
            inputSnapshot.jumpPressed = false;
          }
          step(world, inputSnapshot, FIXED_DT);
          processStepEvents();
        }
        if (steps >= MAX_STEPS_PER_FRAME) {
          accumulator = Math.min(accumulator, FIXED_DT);
        }
      }
    }

    // Render the latest snapshot. Pause freezes animation (dt = 0); title and
    // receipt keep the ambient parallax/particles alive.
    const renderDt = gameState === 'paused' ? 0 : rawFrameDt;
    renderer.render(world, renderDt);
    hud.update(world);
    menus.update(rawFrameDt);
  };
  app.ticker.add(onTick);

  // -------------------------------------------------------------------------
  // Cleanup
  // -------------------------------------------------------------------------
  const cleanup = (): void => {
    if (destroyed) return;
    destroyed = true;
    try {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onWindowKeyDown);
      canvasEl.removeEventListener('pointerdown', onCanvasPointerDown);
      canvasEl.removeEventListener('contextmenu', onContextMenu);
      input.detach();
      audio.detachUnlockListeners();
      app.ticker.remove(onTick);
      renderer.reset();
      app.destroy({ releaseGlobalResources: true });
      baked?.destroy();
      destroyTextures();
      destroyPixelFont();
      destroyAudioSystem();
    } catch {
      // Teardown must never produce page errors.
    }
  };
  window.addEventListener('pagehide', cleanup, { once: true });
}

boot().catch((error: unknown) => {
  console.error('machinenstuermer failed to start', error);
});
