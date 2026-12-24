import { describe, expect, it } from 'vitest';
import { FIXED_DT } from '../../src/core/constants';
import {
  CHECKPOINT_TUNING,
  CLOG_TUNING,
  COMBAT_FX_TUNING,
  ENEMY_TUNING,
  GRAPPLE_TUNING,
  RECEIPT_TUNING,
} from '../../src/data/tuning';
import {
  buildReceipt,
  computeDowntimeCreated,
  computeEstimatedDamageEur,
  computeSystemLatencyMs,
  computeUptimePct,
  createStats,
  rankForDowntime,
} from '../../src/sim/receipt';
import { flatRoom } from './mapUtils';
import { makeWorld } from './worldUtils';

describe('receipt — derived metrics', () => {
  it('freezes shared tuning tables including nested enemy entries', () => {
    expect(Object.isFrozen(ENEMY_TUNING)).toBe(true);
    expect(Object.isFrozen(ENEMY_TUNING.turret)).toBe(true);
    expect(Object.isFrozen(ENEMY_TUNING.drone)).toBe(true);
    expect(Object.isFrozen(GRAPPLE_TUNING)).toBe(true);
    expect(Object.isFrozen(CHECKPOINT_TUNING)).toBe(true);
    expect(Object.isFrozen(RECEIPT_TUNING)).toBe(true);
    expect(Object.isFrozen(COMBAT_FX_TUNING)).toBe(true);
    expect(Object.isFrozen(CLOG_TUNING)).toBe(true);
  });

  it('creates zeroed run stats', () => {
    const stats = createStats();
    for (const value of Object.values(stats)) {
      expect(value).toBe(0);
    }
  });

  it('computes Uptime % clamped to [0, 100]', () => {
    const stats = createStats();
    expect(computeUptimePct(stats)).toBe(100);
    stats.ticksTotal = 100;
    stats.ticksAlive = 75;
    expect(computeUptimePct(stats)).toBeCloseTo(75, 6);
    stats.ticksAlive = 150;
    expect(computeUptimePct(stats)).toBe(100);
    stats.ticksAlive = -20;
    expect(computeUptimePct(stats)).toBe(0);
    stats.ticksAlive = 0;
    expect(computeUptimePct(stats)).toBe(0);
  });

  it('computes deterministic System Latency (ms)', () => {
    const stats = createStats();
    const base = computeSystemLatencyMs(stats);
    expect(Number.isFinite(base)).toBe(true);
    expect(base).toBeGreaterThan(0);
    expect(Number.isInteger(base)).toBe(true);
    expect(computeSystemLatencyMs(stats)).toBe(base);

    const damaged = createStats();
    damaged.damageTaken = 50;
    damaged.deaths = 1;
    expect(computeSystemLatencyMs(damaged)).toBeGreaterThan(base);

    const destroyed = createStats();
    destroyed.gearsDestroyed = 1;
    destroyed.turretsDestroyed = 1;
    expect(computeSystemLatencyMs(destroyed)).toBeGreaterThanOrEqual(base);
  });

  it('computes Estimated Damage (€) exactly from destroyed-item tallies', () => {
    const stats = createStats();
    stats.cratesDestroyed = 3;
    stats.turretsDestroyed = 2;
    stats.gearsDestroyed = 1;
    stats.yankedTargets = 1;
    const expected =
      3 * RECEIPT_TUNING.crateEur +
      2 * RECEIPT_TUNING.turretEur +
      RECEIPT_TUNING.gearEur +
      RECEIPT_TUNING.yankedEur;
    expect(computeEstimatedDamageEur(stats)).toBe(expected);
    expect(Number.isInteger(computeEstimatedDamageEur(stats))).toBe(true);
  });

  it('computes deterministic Downtime score', () => {
    const stats = createStats();
    stats.cratesDestroyed = 2;
    stats.turretsDestroyed = 1;
    stats.gearsDestroyed = 1;
    stats.yankedTargets = 1;
    const score = computeDowntimeCreated(stats);
    expect(Number.isInteger(score)).toBe(true);
    expect(score).toBeGreaterThan(0);
    expect(computeDowntimeCreated(stats)).toBe(score);
  });

  it('assigns rank boundaries S/A/B/C deterministically', () => {
    const { rankS, rankA, rankB } = RECEIPT_TUNING;
    expect(rankS).toBeGreaterThan(rankA);
    expect(rankA).toBeGreaterThan(rankB);
    expect(rankB).toBeGreaterThan(0);
    expect(rankForDowntime(rankS)).toBe('S');
    expect(rankForDowntime(rankS + 100)).toBe('S');
    expect(rankForDowntime(rankS - 1)).toBe('A');
    expect(rankForDowntime(rankA)).toBe('A');
    expect(rankForDowntime(rankA - 1)).toBe('B');
    expect(rankForDowntime(rankB)).toBe('B');
    expect(rankForDowntime(rankB - 1)).toBe('C');
    expect(rankForDowntime(0)).toBe('C');
    expect(rankForDowntime(-10)).toBe('C');
  });
});

describe('receipt — buildReceipt snapshot', () => {
  function sampleWorld() {
    const world = makeWorld(flatRoom());
    world.tick = 120;
    world.time = 120 * FIXED_DT;
    world.stats.ticksTotal = 120;
    world.stats.ticksAlive = 90;
    world.stats.cratesDestroyed = 2;
    world.stats.turretsDestroyed = 1;
    world.stats.gearsDestroyed = 1;
    world.stats.yankedTargets = 1;
    world.stats.deaths = 1;
    world.stats.shotsFired = 7;
    world.stats.damageDealt = 150;
    world.stats.damageTaken = 30;
    return world;
  }

  it('derives a deterministic receipt matching stats without mutating state', () => {
    const world = sampleWorld();
    const statsBefore = JSON.stringify(world.stats);
    const rngBefore = world.rng.state;
    const tickBefore = world.tick;
    const receipt = buildReceipt(world);
    expect(JSON.stringify(world.stats)).toBe(statsBefore);
    expect(world.rng.state).toBe(rngBefore);
    expect(world.tick).toBe(tickBefore);
    expect(world.receipt).toBeNull();

    expect(receipt.roomId).toBe(world.roomId);
    expect(receipt.tick).toBe(120);
    expect(receipt.elapsedMs).toBe(Math.round(120 * FIXED_DT * 1000));
    expect(receipt.uptimePct).toBeCloseTo(75, 6);
    expect(receipt.systemLatencyMs).toBe(computeSystemLatencyMs(world.stats));
    expect(receipt.downtimeCreated).toBe(computeDowntimeCreated(world.stats));
    expect(receipt.estimatedDamageEur).toBe(
      computeEstimatedDamageEur(world.stats),
    );
    expect(receipt.cratesDestroyed).toBe(2);
    expect(receipt.turretsDestroyed).toBe(1);
    expect(receipt.gearsDestroyed).toBe(1);
    expect(receipt.yankedTargets).toBe(1);
    expect(receipt.deaths).toBe(1);
    expect(receipt.rank).toBe(rankForDowntime(receipt.downtimeCreated));

    const receipt2 = buildReceipt(world);
    expect(receipt2).toEqual(receipt);

    // Snapshot is detached from later stat mutations.
    world.stats.cratesDestroyed = 99;
    expect(buildReceipt(world).cratesDestroyed).toBe(99);
    expect(receipt.cratesDestroyed).toBe(2);
  });

  it('reconciles destruction counts and clamps uptime in the snapshot', () => {
    const world = sampleWorld();
    world.stats.ticksAlive = 9999;
    const receipt = buildReceipt(world);
    expect(receipt.uptimePct).toBe(100);
    expect(receipt.uptimePct).toBeGreaterThanOrEqual(0);
    expect(receipt.uptimePct).toBeLessThanOrEqual(100);
    expect(receipt.cratesDestroyed).toBe(world.stats.cratesDestroyed);
    expect(receipt.turretsDestroyed).toBe(world.stats.turretsDestroyed);
    expect(receipt.gearsDestroyed).toBe(world.stats.gearsDestroyed);
    expect(receipt.yankedTargets).toBe(world.stats.yankedTargets);
    expect(receipt.deaths).toBe(world.stats.deaths);
  });
});
