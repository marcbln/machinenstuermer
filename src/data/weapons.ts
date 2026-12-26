/**
 * Static weapon tuning tables.
 * PURE DATA MODULE: no PixiJS, no DOM/browser APIs.
 */

import type { WeaponId } from '../sim/types';

export interface WeaponTuning {
  id: WeaponId;
  name: string;
  /** Projectiles spawned per trigger pull. */
  pellets: number;
  /** Total cone spread in radians. */
  spreadRad: number;
  /** Damage per pellet. */
  damage: number;
  projectileSpeed: number;
  projectileLifetime: number;
  projectileRadius: number;
  /** Minimum seconds between shots. */
  fireInterval: number;
  /** Gentle base recoil impulse applied opposite the aim direction on every shot. */
  recoilImpulse: number;
  /**
   * Additional upward recoil-surf impulse applied only while airborne and
   * aiming downward past `recoilSurfMinAimY` (scaled by aim dirY).
   */
  recoilSurfImpulse: number;
  /** Minimum normalized downward aim (dirY) required to trigger recoil-surf. */
  recoilSurfMinAimY: number;
  /** Horizontal scale for the surf impulse (keeps diagonal surfs mostly vertical). */
  recoilSurfHorizontalScale: number;
}

/** Phase 0 signature weapon: the Pile-Driver Recoil Shotgun. */
export const PILE_DRIVER: WeaponTuning = Object.freeze({
  id: 'pile_driver',
  name: 'Pile-Driver',
  pellets: 5,
  spreadRad: 0.34,
  damage: 12,
  projectileSpeed: 420,
  projectileLifetime: 0.38,
  projectileRadius: 2,
  fireInterval: 0.32,
  // Gentle kick on every shot: ~85 px/s is easy to counter with run accel.
  recoilImpulse: 85,
  // Strong rocket lift only for airborne downward aim (recoil-surfing).
  recoilSurfImpulse: 255,
  recoilSurfMinAimY: 0.4,
  recoilSurfHorizontalScale: 0.25,
});

/** Fixed capacity of the shared projectile pool (pellets + enemy bolts). */
export const PROJECTILE_POOL_CAPACITY = 64;

/** Reserved weapon slots; only the Pile-Driver is tuned for Phase 0. */
export const WEAPON_TABLE: Readonly<Partial<Record<WeaponId, WeaponTuning>>> =
  Object.freeze({
    pile_driver: PILE_DRIVER,
  });

export function getWeaponTuning(id: WeaponId): WeaponTuning | null {
  return WEAPON_TABLE[id] ?? null;
}
