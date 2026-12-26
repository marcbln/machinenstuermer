import { describe, expect, it } from 'vitest';
import { FIXED_DT, PHASE0_SEED, PLAYER_HEIGHT } from '../../src/core/constants';
import { createEmptyInputSnapshot } from '../../src/core/input';
import { CHECKPOINT_TUNING } from '../../src/data/tuning';
import { createTitleDemo } from '../../src/sim/demo';
import type { TitleDemoDirector } from '../../src/sim/demo';
import { createWorld, resetWorld, step } from '../../src/sim/step';
import type { InputSnapshot, WorldState } from '../../src/sim/types';
import { stateHash } from './worldUtils';

const MAX_COMPLETION_TICKS = 900;

function serializeSnapshot(s: InputSnapshot): string {
  return [
    s.moveX,
    s.moveY,
    s.aimX,
    s.aimY,
    s.fire ? 1 : 0,
    s.jump ? 1 : 0,
    s.dash ? 1 : 0,
    s.clog ? 1 : 0,
    s.grapple ? 1 : 0,
    s.lockAim ? 1 : 0,
    s.jumpPressed ? 1 : 0,
    s.dashPressed ? 1 : 0,
    s.clogPressed ? 1 : 0,
    s.grapplePressed ? 1 : 0,
    s.interactPressed === true ? 1 : 0,
  ].join(',');
}

/** Dirty every snapshot field to prove `poll` overwrites all of them. */
function poisonSnapshot(s: InputSnapshot): void {
  s.moveX = 0.77;
  s.moveY = -0.5;
  s.aimX = -0.3;
  s.aimY = 0.9;
  s.fire = true;
  s.jump = true;
  s.dash = true;
  s.clog = true;
  s.grapple = true;
  s.lockAim = true;
  s.jumpPressed = true;
  s.dashPressed = true;
  s.clogPressed = true;
  s.grapplePressed = true;
  s.interactPressed = true;
}

function runDemo(
  director: TitleDemoDirector,
  world: WorldState,
  snap: InputSnapshot,
  dirty: boolean,
): { trace: string[]; ticks: number } {
  const trace: string[] = [];
  let ticks = 0;
  while (!director.isComplete(world) && ticks < MAX_COMPLETION_TICKS) {
    if (dirty) poisonSnapshot(snap);
    director.poll(world, snap);
    trace.push(serializeSnapshot(snap));
    step(world, snap, FIXED_DT);
    ticks += 1;
  }
  return { trace, ticks };
}

describe('title demo — full deterministic attract loop', () => {
  it('completes the showcase and exercises every Phase 0 feature', () => {
    const world = createWorld(PHASE0_SEED);
    const director = createTitleDemo();
    const snap = createEmptyInputSnapshot();

    let ticks = 0;
    let sawCrouch = false;
    let sawDash = false;
    let sawJump = false;
    let sawClogProjectile = false;
    let sawClogJammedPhase = false;
    let sawJammed = false;
    let sawExploding = false;
    let sawDestroyed = false;
    let sawAttached = false;
    let sawYanking = false;
    let sawCrateDestroyed = false;
    let sawTurretDestroyed = false;
    let sawReceiptEarly = false;
    let minGearMode = 0; // 0 spinning, 1 jammed, 2 exploding, 3 destroyed

    let sawCrawlMove = false;
    let crawlTick = -1;
    let crawlMinX = Infinity;
    let crawlMaxX = -Infinity;
    let sawPopJump = false;
    let popJumpTick = -1;
    let sawRecoilSurf = false;
    let surfTick = -1;
    let surfMinY = Infinity;
    let surfTracking = false;

    while (!director.isComplete(world) && ticks < MAX_COMPLETION_TICKS) {
      const wasPlaying = world.phase === 'playing';
      const pBefore = world.player;
      const wasCrouched = pBefore.crouched;
      const wasGrounded = pBefore.grounded;
      const vyBefore = pBefore.vy;
      director.poll(world, snap);
      step(world, snap, FIXED_DT);
      ticks += 1;

      const p = world.player;
      if (!wasPlaying) sawReceiptEarly = true;
      if (p.crouched) sawCrouch = true;
      if (p.dashTimer > 0) sawDash = true;
      if (!p.grounded || p.vy < 0) sawJump = true;
      if (p.crouched && Math.abs(p.vx) > 8) {
        if (!sawCrawlMove) crawlTick = ticks;
        sawCrawlMove = true;
        crawlMinX = Math.min(crawlMinX, p.x);
        crawlMaxX = Math.max(crawlMaxX, p.x);
      }
      if (
        wasCrouched &&
        wasGrounded &&
        snap.moveY > 0.5 &&
        snap.jump &&
        !p.grounded &&
        p.crouched === false &&
        p.height === PLAYER_HEIGHT &&
        p.vy < 0
      ) {
        if (!sawPopJump) popJumpTick = ticks;
        sawPopJump = true;
      }
      if (
        !wasGrounded &&
        snap.aimX === 0 &&
        snap.aimY === 1 &&
        snap.fire &&
        !snap.jumpPressed &&
        p.vy <= -150 &&
        p.vy - vyBefore <= -120
      ) {
        if (!sawRecoilSurf) surfTick = ticks;
        sawRecoilSurf = true;
        surfTracking = true;
        surfMinY = Math.min(surfMinY, p.y);
      } else if (surfTracking) {
        surfMinY = Math.min(surfMinY, p.y);
        if (p.grounded) surfTracking = false;
      }
      if (world.clog !== null) {
        sawClogProjectile = true;
        if (world.clog.phase === 'jammed') sawClogJammedPhase = true;
      }
      for (const gear of world.gears) {
        if (gear.mode === 'jammed') sawJammed = true;
        if (gear.mode === 'exploding') sawExploding = true;
        if (gear.mode === 'destroyed') sawDestroyed = true;
        const rank = gear.mode === 'spinning' ? 0 : gear.mode === 'jammed' ? 1 : gear.mode === 'exploding' ? 2 : 3;
        minGearMode = Math.max(minGearMode, rank);
      }
      if (p.grapple.phase === 'attached') sawAttached = true;
      if (p.grapple.phase === 'yanking') sawYanking = true;
      if (world.stats.cratesDestroyed > 0) sawCrateDestroyed = true;
      if (world.stats.turretsDestroyed > 0) sawTurretDestroyed = true;
    }

    expect(ticks).toBeLessThan(MAX_COMPLETION_TICKS);
    expect(ticks).toBeLessThanOrEqual(700);
    expect(director.isComplete(world)).toBe(true);
    expect(sawReceiptEarly).toBe(false);

    // Receipt state at loop end.
    expect(world.phase).toBe('receipt');
    expect(world.checkpoint.punched).toBe(true);
    expect(world.checkpoint.punchedAtTick).toBe(world.tick);
    expect(world.receipt).not.toBeNull();
    expect(world.receipt!.roomId).toBe('room0');
    expect(world.receipt!.tick).toBe(world.tick);

    // Survival and showcase breakdown.
    expect(world.player.alive).toBe(true);
    expect(world.player.health).toBe(world.player.maxHealth);
    expect(world.stats.deaths).toBe(0);
    expect(world.stats.shotsFired).toBe(4);
    expect(world.stats.cratesDestroyed).toBe(2);
    expect(world.stats.turretsDestroyed).toBe(1);
    expect(world.stats.gearsDestroyed).toBe(1);
    expect(world.stats.yankedTargets).toBe(1);

    expect(sawJump).toBe(true);
    expect(sawDash).toBe(true);
    expect(sawCrouch).toBe(true);
    expect(sawClogProjectile).toBe(true);
    expect(sawClogJammedPhase).toBe(true);
    expect(sawJammed).toBe(true);
    expect(sawExploding).toBe(true);
    expect(sawDestroyed).toBe(true);
    expect(sawAttached).toBe(true);
    expect(sawYanking).toBe(true);
    expect(sawCrateDestroyed).toBe(true);
    expect(sawTurretDestroyed).toBe(true);
    expect(minGearMode).toBe(3);

    // New mobility beats: crawl -> pop-jump out of crouch -> recoil surf.
    expect(sawCrawlMove).toBe(true);
    expect(crawlTick).toBeGreaterThan(0);
    expect(crawlMaxX - crawlMinX).toBeGreaterThan(2);
    expect(sawPopJump).toBe(true);
    expect(popJumpTick).toBeGreaterThan(crawlTick);
    expect(sawRecoilSurf).toBe(true);
    expect(surfTick).toBeGreaterThan(popJumpTick);
    // Surf stays visible in the playfield below the title band (y ~= 111).
    expect(surfMinY).toBeGreaterThan(111);

    // Receipt reconciles with the run tallies.
    const receipt = world.receipt!;
    expect(receipt.cratesDestroyed).toBe(world.stats.cratesDestroyed);
    expect(receipt.turretsDestroyed).toBe(world.stats.turretsDestroyed);
    expect(receipt.gearsDestroyed).toBe(world.stats.gearsDestroyed);
    expect(receipt.yankedTargets).toBe(world.stats.yankedTargets);
    expect(receipt.deaths).toBe(0);

    // isComplete is stable and polling after completion emits neutral input.
    const hashAtEnd = stateHash(world);
    for (let i = 0; i < 30; i++) {
      poisonSnapshot(snap);
      director.poll(world, snap);
      expect(director.isComplete(world)).toBe(true);
      expect(snap.moveX).toBe(0);
      expect(snap.moveY).toBe(0);
      expect(snap.aimX).toBe(1);
      expect(snap.aimY).toBe(0);
      expect(snap.fire).toBe(false);
      expect(snap.jump).toBe(false);
      expect(snap.dash).toBe(false);
      expect(snap.clog).toBe(false);
      expect(snap.grapple).toBe(false);
      expect(snap.lockAim).toBe(false);
      expect(snap.jumpPressed).toBe(false);
      expect(snap.dashPressed).toBe(false);
      expect(snap.clogPressed).toBe(false);
      expect(snap.grapplePressed).toBe(false);
      expect(snap.interactPressed).toBe(false);
    }
    expect(stateHash(world)).toBe(hashAtEnd);
  });

  it('runs two fresh worlds identically and leaks no snapshot state', () => {
    const aWorld = createWorld(PHASE0_SEED);
    const aDirector = createTitleDemo();
    const aSnap = createEmptyInputSnapshot();
    const a = runDemo(aDirector, aWorld, aSnap, false);

    const bWorld = createWorld(PHASE0_SEED);
    const bDirector = createTitleDemo();
    const bSnap = createEmptyInputSnapshot();
    const b = runDemo(bDirector, bWorld, bSnap, false);

    // Third run reuses a snapshot that is poisoned before every poll; poll
    // must overwrite every field (including optional edge latches).
    const cWorld = createWorld(PHASE0_SEED);
    const cDirector = createTitleDemo();
    const cSnap = createEmptyInputSnapshot();
    const c = runDemo(cDirector, cWorld, cSnap, true);

    expect(a.ticks).toBe(b.ticks);
    expect(a.ticks).toBe(c.ticks);
    expect(a.trace).toEqual(b.trace);
    expect(a.trace).toEqual(c.trace);
    expect(stateHash(aWorld)).toBe(stateHash(bWorld));
    expect(stateHash(aWorld)).toBe(stateHash(cWorld));

    // Explicit final fields match across runs.
    for (const world of [aWorld, bWorld, cWorld]) {
      expect(world.phase).toBe('receipt');
      expect(world.checkpoint.punched).toBe(true);
      expect(world.checkpoint.punchedAtTick).toBe(aWorld.checkpoint.punchedAtTick);
      expect(world.player.x).toBe(aWorld.player.x);
      expect(world.player.y).toBe(aWorld.player.y);
      expect(world.player.health).toBe(aWorld.player.health);
      expect(world.stats).toEqual(aWorld.stats);
    }
    expect(aWorld.stats.ticksTotal).toBe(a.ticks);
  });

  it('loops cleanly across resetWorld + director.reset', () => {
    const world = createWorld(PHASE0_SEED);
    const director = createTitleDemo();
    const snap = createEmptyInputSnapshot();

    const loop1 = runDemo(director, world, snap, false);
    expect(director.isComplete(world)).toBe(true);
    const hash1 = stateHash(world);
    const punchedAt1 = world.checkpoint.punchedAtTick;
    const receipt1 = world.receipt;

    resetWorld(world, PHASE0_SEED);
    director.reset();
    expect(world.tick).toBe(0);
    expect(world.phase).toBe('playing');
    expect(world.checkpoint.punched).toBe(false);
    expect(world.checkpoint.punchedAtTick).toBeNull();
    expect(world.receipt).toBeNull();
    expect(director.isComplete(world)).toBe(false);

    // Reuse the exact same (now stale, last tick had interactPressed=true)
    // snapshot object for loop two.
    const loop2 = runDemo(director, world, snap, false);
    expect(director.isComplete(world)).toBe(true);
    expect(loop2.ticks).toBe(loop1.ticks);
    expect(loop2.trace).toEqual(loop1.trace);
    expect(stateHash(world)).toBe(hash1);
    expect(world.checkpoint.punchedAtTick).toBe(punchedAt1);
    expect(world.receipt).toEqual(receipt1);
    expect(world.phase).toBe('receipt');

    // And a third pristine world started after reset matches too.
    resetWorld(world, PHASE0_SEED);
    director.reset();
    const loop3 = runDemo(director, world, snap, false);
    expect(loop3.trace).toEqual(loop1.trace);
    expect(stateHash(world)).toBe(hash1);
  });
});

describe('title demo — snapshot edge safety and purity', () => {
  it('sets every snapshot field and pulses edge latches for one tick only', () => {
    const world = createWorld(PHASE0_SEED);
    const director = createTitleDemo();
    const snap = createEmptyInputSnapshot();

    const edges = {
      jumpPressed: 0,
      dashPressed: 0,
      clogPressed: 0,
      grapplePressed: 0,
      interactPressed: 0,
    };
    const prevEdges = {
      jumpPressed: false,
      dashPressed: false,
      clogPressed: false,
      grapplePressed: false,
      interactPressed: false,
    };
    let interactTick = -1;

    let ticks = 0;
    while (!director.isComplete(world) && ticks < MAX_COMPLETION_TICKS) {
      // Poison every field before poll: any field not written by poll would
      // leak through as stale/poisoned input.
      poisonSnapshot(snap);
      director.poll(world, snap);

      // All fields are explicitly written with valid values every tick.
      expect(typeof snap.moveX).toBe('number');
      expect(typeof snap.moveY).toBe('number');
      expect(typeof snap.aimX).toBe('number');
      expect(typeof snap.aimY).toBe('number');
      expect(typeof snap.fire).toBe('boolean');
      expect(typeof snap.jump).toBe('boolean');
      expect(typeof snap.dash).toBe('boolean');
      expect(typeof snap.clog).toBe('boolean');
      expect(typeof snap.grapple).toBe('boolean');
      expect(typeof snap.lockAim).toBe('boolean');
      expect(typeof snap.jumpPressed).toBe('boolean');
      expect(typeof snap.dashPressed).toBe('boolean');
      expect(typeof snap.clogPressed).toBe('boolean');
      expect(typeof snap.grapplePressed).toBe('boolean');
      expect(typeof snap.interactPressed).toBe('boolean');
      expect(snap.moveX).toBeGreaterThanOrEqual(-1);
      expect(snap.moveX).toBeLessThanOrEqual(1);
      expect(snap.moveY).toBeGreaterThanOrEqual(-1);
      expect(snap.moveY).toBeLessThanOrEqual(1);
      expect(snap.lockAim).toBe(false);

      // Edge latches are single-tick pulses: never true two ticks in a row.
      expect(snap.jumpPressed && prevEdges.jumpPressed).toBe(false);
      expect(snap.dashPressed && prevEdges.dashPressed).toBe(false);
      expect(snap.clogPressed && prevEdges.clogPressed).toBe(false);
      expect(snap.grapplePressed && prevEdges.grapplePressed).toBe(false);
      expect(snap.interactPressed && prevEdges.interactPressed).toBe(false);

      if (snap.interactPressed === true) {
        interactTick = ticks;
        // Interact only fires in reach of the punch clock.
        const dist = Math.hypot(
          world.player.x - world.checkpoint.x,
          world.player.y - world.checkpoint.y,
        );
        expect(dist).toBeLessThanOrEqual(CHECKPOINT_TUNING.interactRadius);
        expect(world.phase).toBe('playing');
      }

      if (snap.jumpPressed) edges.jumpPressed += 1;
      if (snap.dashPressed) edges.dashPressed += 1;
      if (snap.clogPressed) edges.clogPressed += 1;
      if (snap.grapplePressed) edges.grapplePressed += 1;
      if (snap.interactPressed) edges.interactPressed += 1;

      prevEdges.jumpPressed = snap.jumpPressed;
      prevEdges.dashPressed = snap.dashPressed;
      prevEdges.clogPressed = snap.clogPressed;
      prevEdges.grapplePressed = snap.grapplePressed;
      prevEdges.interactPressed = snap.interactPressed === true;

      step(world, snap, FIXED_DT);
      ticks += 1;
    }

    expect(director.isComplete(world)).toBe(true);
    expect(world.phase).toBe('receipt');
    expect(world.checkpoint.punched).toBe(true);
    expect(edges.jumpPressed).toBeGreaterThanOrEqual(1);
    expect(edges.dashPressed).toBe(1);
    expect(edges.clogPressed).toBe(1);
    expect(edges.grapplePressed).toBeGreaterThanOrEqual(2);
    expect(edges.interactPressed).toBe(1);
    expect(interactTick).toBe(ticks - 1);

    // After the loop, polled flags are clean (no stuck interact/jump edge).
    director.poll(world, snap);
    expect(snap.interactPressed).toBe(false);
    expect(snap.jumpPressed).toBe(false);
    expect(snap.dashPressed).toBe(false);
    expect(snap.clogPressed).toBe(false);
    expect(snap.grapplePressed).toBe(false);
    expect(snap.jump).toBe(false);
    expect(snap.fire).toBe(false);
    expect(snap.moveX).toBe(0);
    expect(snap.moveY).toBe(0);
    expect(director.isComplete(world)).toBe(true);
  });

  it('runs without DOM globals, Math.random, or Date.now', () => {
    expect(typeof globalThis.window).toBe('undefined');
    expect(typeof globalThis.document).toBe('undefined');

    const origRandom = Math.random;
    const origNow = Date.now;
    let completed = false;
    let phase: string = '';
    let error: unknown = null;
    Math.random = () => {
      throw new Error('Math.random must not be used by the demo');
    };
    Date.now = () => {
      throw new Error('Date.now must not be used by the demo');
    };
    try {
      const world = createWorld(PHASE0_SEED);
      const director = createTitleDemo();
      const snap = createEmptyInputSnapshot();
      let ticks = 0;
      while (!director.isComplete(world) && ticks < MAX_COMPLETION_TICKS) {
        director.poll(world, snap);
        step(world, snap, FIXED_DT);
        ticks += 1;
      }
      completed = director.isComplete(world);
      phase = world.phase;
    } catch (err) {
      error = err;
    } finally {
      Math.random = origRandom;
      Date.now = origNow;
    }
    expect(error).toBeNull();
    expect(completed).toBe(true);
    expect(phase).toBe('receipt');
  });
});
