/**
 * Downtime receipt derivation and rank calculation.
 *
 * PURE MODULE. `buildReceipt` is a read-only derivation from RunStats and
 * fixed timestep state; it never mutates gameplay state.
 */

import { RECEIPT_TUNING } from '../data/tuning';
import type {
  ReceiptRank,
  ReceiptSnapshot,
  RunStats,
  WorldState,
} from './types';

export function createStats(): RunStats {
  return {
    ticksTotal: 0,
    ticksAlive: 0,
    cratesDestroyed: 0,
    turretsDestroyed: 0,
    gearsDestroyed: 0,
    yankedTargets: 0,
    deaths: 0,
    shotsFired: 0,
    damageDealt: 0,
    damageTaken: 0,
  };
}

/** Uptime % = ticksAlive / ticksTotal * 100, clamped to [0, 100]. */
export function computeUptimePct(stats: RunStats): number {
  if (stats.ticksTotal <= 0) return 100;
  const pct = (stats.ticksAlive / stats.ticksTotal) * 100;
  if (pct <= 0) return 0;
  if (pct >= 100) return 100;
  return pct;
}

/** Deterministic response-proxy latency in whole milliseconds. */
export function computeSystemLatencyMs(stats: RunStats): number {
  return Math.round(
    16 +
      stats.deaths * 45 +
      stats.damageTaken * 0.12 +
      stats.gearsDestroyed * 12 +
      stats.turretsDestroyed * 8 +
      stats.yankedTargets * 4,
  );
}

/** Deterministic Downtime score derived from destruction and deaths. */
export function computeDowntimeCreated(stats: RunStats): number {
  return (
    stats.cratesDestroyed * RECEIPT_TUNING.crateDowntime +
    stats.turretsDestroyed * RECEIPT_TUNING.turretDowntime +
    stats.gearsDestroyed * RECEIPT_TUNING.gearDowntime +
    stats.yankedTargets * RECEIPT_TUNING.yankedDowntime +
    stats.deaths * RECEIPT_TUNING.deathDowntime
  );
}

/** Estimated Damage (€) reconciled exactly against destroyed-item tallies. */
export function computeEstimatedDamageEur(stats: RunStats): number {
  return (
    stats.cratesDestroyed * RECEIPT_TUNING.crateEur +
    stats.turretsDestroyed * RECEIPT_TUNING.turretEur +
    stats.gearsDestroyed * RECEIPT_TUNING.gearEur +
    stats.yankedTargets * RECEIPT_TUNING.yankedEur
  );
}

export function rankForDowntime(downtimeCreated: number): ReceiptRank {
  if (downtimeCreated >= RECEIPT_TUNING.rankS) return 'S';
  if (downtimeCreated >= RECEIPT_TUNING.rankA) return 'A';
  if (downtimeCreated >= RECEIPT_TUNING.rankB) return 'B';
  return 'C';
}

/** Pure read-only snapshot derived from WorldState at the current tick. */
export function buildReceipt(world: WorldState): ReceiptSnapshot {
  const stats = world.stats;
  const downtimeCreated = computeDowntimeCreated(stats);
  return {
    roomId: world.roomId,
    tick: world.tick,
    elapsedMs: Math.round(world.time * 1000),
    uptimePct: computeUptimePct(stats),
    systemLatencyMs: computeSystemLatencyMs(stats),
    downtimeCreated,
    estimatedDamageEur: computeEstimatedDamageEur(stats),
    cratesDestroyed: stats.cratesDestroyed,
    turretsDestroyed: stats.turretsDestroyed,
    gearsDestroyed: stats.gearsDestroyed,
    yankedTargets: stats.yankedTargets,
    deaths: stats.deaths,
    rank: rankForDowntime(downtimeCreated),
  };
}
