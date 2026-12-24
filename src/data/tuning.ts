/**
 * Static tuning tables for machinenstuermer Phase 0.
 * PURE DATA MODULE: no PixiJS, no DOM/browser APIs, no nondeterministic randomness.
 *
 * All tuning objects are frozen (including nested entries) so shared tuning
 * cannot be mutated by reference across worlds.
 */

const TURRET_TUNING = Object.freeze({
  width: 14,
  height: 14,
  hp: 45,
  fireInterval: 1.6,
  boltSpeed: 140,
  boltDamage: 12,
  boltRadius: 2.5,
  boltLife: 3.0,
  range: 240,
  aimJitterRad: 0.05,
} as const);

const DRONE_TUNING = Object.freeze({
  width: 12,
  height: 10,
  hp: 25,
} as const);

export const ENEMY_TUNING = Object.freeze({
  turret: TURRET_TUNING,
  drone: DRONE_TUNING,
} as const);

export const GRAPPLE_TUNING = Object.freeze({
  anchorCaptureRadius: 10,
  yankCaptureRadius: 6,
  minLength: 12,
  yankSpeed: 300,
  yankReach: 16,
} as const);

export const CHECKPOINT_TUNING = Object.freeze({
  interactRadius: 16,
  repunchCooldownTicks: 30,
} as const);

export const RECEIPT_TUNING = Object.freeze({
  crateEur: 250,
  turretEur: 1200,
  gearEur: 1800,
  yankedEur: 900,
  crateDowntime: 10,
  turretDowntime: 50,
  gearDowntime: 75,
  yankedDowntime: 35,
  deathDowntime: 20,
  rankS: 180,
  rankA: 100,
  rankB: 40,
} as const);

export const COMBAT_FX_TUNING = Object.freeze({
  hitFlashSeconds: 0.12,
  gearHitFlashSeconds: 0.2,
} as const);

export const CLOG_TUNING = Object.freeze({
  angularVelocity: 14,
} as const);
