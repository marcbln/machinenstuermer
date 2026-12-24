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
  /** Velocity impulse applied opposite the aim direction. */
  recoilImpulse: number;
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
  recoilImpulse: 265,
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
