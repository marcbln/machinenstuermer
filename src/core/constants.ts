/**
 * Shared core constants for machinenstuermer.
 *
 * PURE MODULE: no PixiJS, no DOM/browser APIs.
 * These contracts are shared by the deterministic simulation and the renderer.
 */

// ---------------------------------------------------------------------------
// Logical viewport and timing
// ---------------------------------------------------------------------------

/** Logical internal width in pixels (16:9). */
export const VIEW_W = 480;
/** Logical internal height in pixels (16:9). */
export const VIEW_H = 270;
/** Tile size for tilemap geometry in pixels. */
export const TILE_SIZE = 16;
/** Fixed simulation timestep in seconds (60 Hz). */
export const FIXED_DT = 1 / 60;
/** Maximum accepted frame delta in seconds before clamping (prevents tunneling). */
export const MAX_FRAME_DT = 0.05;
/** Maximum simulation steps per rendered frame (spiral-of-death guard). */
export const MAX_STEPS_PER_FRAME = 5;

/** Deterministic seed for the Phase 0 test room. */
export const PHASE0_SEED = 0x2026_1201;

// ---------------------------------------------------------------------------
// Player physics tuning
// ---------------------------------------------------------------------------

export const PLAYER_WIDTH = 12;
export const PLAYER_HEIGHT = 22;
export const PLAYER_MAX_HEALTH = 100;
export const PLAYER_START_ARMOR = 0;

export const PLAYER_RUN_SPEED = 122;
export const PLAYER_RUN_ACCEL = 900;
export const PLAYER_AIR_ACCEL = 620;
export const PLAYER_GROUND_FRICTION = 1200;
export const PLAYER_AIR_FRICTION = 160;

export const PLAYER_GRAVITY = 720;
export const PLAYER_MAX_FALL_SPEED = 330;
export const PLAYER_JUMP_SPEED = 232;
/** Upward speed removed when jump is released early (variable jump height). */
export const PLAYER_JUMP_CUT_SPEED = 90;

export const COYOTE_TIME = 0.1; // 6 frames at 60 Hz
export const JUMP_BUFFER_TIME = 0.12; // ~7 frames at 60 Hz

export const DASH_SPEED = 260;
export const DASH_DURATION = 0.14;
export const DASH_COOLDOWN = 0.28;
/** Extra radius beyond player AABB for the dash-deflect hit window. */
export const DASH_DEFLECT_PADDING = 5;

export const PLAYER_INVULN_TIME = 0.8;
export const PLAYER_RESPAWN_DELAY = 0.6;
export const PLAYER_MAX_RECOIL_SPEED = 340;

// ---------------------------------------------------------------------------
// Iron Clog / gear sabotage tuning
// ---------------------------------------------------------------------------

export const CLOG_RADIUS = 4;
export const CLOG_SPEED = 210;
export const CLOG_LIFETIME = 4.0;
export const CLOG_BOUNCE_SPEED = 150;
export const CLOG_CATCH_RADIUS = 10;

export const GEAR_JAM_DURATION = 1.1;
export const GEAR_EXPLOSION_WINDOW = 0.25;
export const GEAR_EXPLOSION_RADIUS = 42;
export const GEAR_EXPLOSION_DAMAGE = 60;

// ---------------------------------------------------------------------------
// Scrap-Whirl grapple tuning
// ---------------------------------------------------------------------------

export const GRAPPLE_RANGE = 110;
export const GRAPPLE_EXTEND_SPEED = 420;
export const GRAPPLE_RETRACT_SPEED = 520;
export const GRAPPLE_COOLDOWN = 0.18;
export const GRAPPLE_YANK_DAMAGE = 25;

// ---------------------------------------------------------------------------
// Hazards
// ---------------------------------------------------------------------------

export const CONVEYOR_SPEED = 45;

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------

/**
 * Reserved threat and bullet colors.
 * These hot values are reserved exclusively for enemy bullets, hazards,
 * and critical threat markers so gameplay reads instantly at 60 fps.
 */
export const THREAT_PALETTE = {
  /** Hot acid-yellow — primary enemy projectile body. */
  acidYellow: 0xf2ff2a,
  /** Electric magenta — secondary enemy projectile / danger accent. */
  electricMagenta: 0xff2bd6,
  /** White core — center highlight of lethal projectiles. */
  whiteCore: 0xffffff,
  /** White-core crimson — lethal high-damage threat / impact. */
  crimson: 0xff2438,
  /** Amber hazard stripe / warning beacon. */
  hazardAmber: 0xff8a1f,
} as const;

/**
 * Winter 2026 twilight palette from the Stage 01 / Phase 0 art direction:
 * velvet indigo sky, drifting snow, amber cabin glow, frosted pines and
 * emerald saucer beams.
 */
export const WINTER_2026_PALETTE = {
  // Sky & atmosphere
  skyTop: 0x0b1021,
  skyMid: 0x1b1f4b,
  skyHorizon: 0x3a2a5e,
  horizonGlow: 0x8a4b63,
  moonGlow: 0xd8e4ff,
  snowLight: 0xe6efff,
  snowShadow: 0x8fa3d9,
  // Winter foliage & structures
  pineDark: 0x0f2a2e,
  pineMid: 0x1a3d3c,
  pineLight: 0x2d5a4e,
  cabinDark: 0x241a1a,
  cabinWindow: 0xffb347,
  cabinRoofSnow: 0xc9d8f0,
  // Saucer / Gray tech
  saucerSteel: 0x7d8aa3,
  saucerDark: 0x363f58,
  beamEmerald: 0x39ff9c,
  beamEmeraldDim: 0x1a8f62,
  // Foreground geometry / playfield
  tileDark: 0x161a2e,
  tileMid: 0x2b3150,
  tileLight: 0x4e5878,
  tileBevel: 0x7f8db0,
  rustDark: 0x5b2c22,
  rustMid: 0x9a4b2f,
  copper: 0xb86b3a,
  moss: 0x3f6b52,
  brass: 0xd9a441,
  steel: 0x9aa7b8,
  // Player
  scarfCrimson: 0xd9364b,
  canvasJacket: 0x6f7d5c,
  goggleGlass: 0x7df9ff,
  // Effects
  muzzleWarm: 0xffd166,
  casingBrass: 0xf0c05a,
  sparkHot: 0xffe37a,
  smokeDim: 0x5d6478,
} as const;

/** Crisp UI / HUD / receipt palette. */
export const UI_PALETTE = {
  text: 0xf2f5ff,
  textDim: 0x8c96b8,
  accentGood: 0x39ff9c,
  accentWarn: 0xffb347,
  accentDanger: 0xff2438,
  panelFill: 0x0b1021,
  panelStroke: 0x4e5878,
  receiptPaper: 0xf4ead2,
  receiptInk: 0x1a1a1a,
  receiptShadow: 0xb9ad95,
} as const;

/**
 * Additive high-density art palette: richer multi-tone ramps derived from the
 * winter-2026 twilight, threat, and UI palettes above. Purely extra tones for
 * procedural shading (no existing palette values are changed).
 */
export const ART_PALETTE = {
  // Night sky / atmosphere
  midnight: 0x050815,
  indigoDeep: 0x0d1330,
  indigoMid: 0x1b2657,
  indigoLight: 0x33427e,
  violetMid: 0x5d4798,
  violetLight: 0x8d6dc4,
  magentaDusk: 0xa04b86,
  roseDusk: 0xd7677e,
  amberHorizon: 0xf09a62,
  amberSoft: 0xffc67a,
  amberHot: 0xffe3a6,
  // Snow & ice tones
  snowWhite: 0xffffff,
  snowIce: 0xf2f7ff,
  snowBlue: 0xc4d7f7,
  snowMid: 0x93aae0,
  snowDeep: 0x657cbb,
  snowDusk: 0x414f86,
  // Steel / machinery
  steelOutline: 0x0c1220,
  steelDark: 0x20283f,
  steelMid: 0x4b5874,
  steelLight: 0x8c9bb8,
  steelHi: 0xd9e4f5,
  // Brass / copper
  brassDark: 0x6a4618,
  brassMid: 0xbb8938,
  brassLight: 0xecc45f,
  brassHi: 0xfff2b8,
  copperDark: 0x592a20,
  copperMid: 0x9c4c2f,
  copperLight: 0xd67e45,
  copperHi: 0xffb680,
  // Wood / rust
  woodDark: 0x281a1a,
  woodMid: 0x563624,
  woodLight: 0x8b5a36,
  woodHi: 0xb98352,
  // Moss
  mossDark: 0x1c3a2e,
  mossMid: 0x3f6b52,
  mossLight: 0x74a67f,
  // Emerald tech
  emeraldDark: 0x0c4638,
  emeraldMid: 0x1a8f62,
  emeraldBright: 0x8affc8,
  // Crimson / cyan hero tones
  crimsonDark: 0x741b2a,
  crimsonMid: 0xb92b3d,
  crimsonBright: 0xff6b7a,
  crimsonHi: 0xffc2c9,
  cyanDark: 0x145c6b,
  cyanMid: 0x36c9d8,
  cyanLight: 0x9ef7ff,
  cyanHi: 0xe8feff,
  // Skin / jacket / leather
  skinDark: 0x9e6547,
  skinMid: 0xd9a077,
  skinLight: 0xffd7b0,
  jacketDark: 0x333f2f,
  jacketLight: 0x98a67f,
  jacketHi: 0xc3cfa5,
  leatherDark: 0x241d22,
  leatherMid: 0x423338,
  leatherLight: 0x6c565a,
  // Threat derived highlights (reserved for enemy shots/hazards only)
  yellowHi: 0xffffc8,
  yellowDark: 0xa89a12,
  magentaHi: 0xffc8f5,
  magentaDark: 0x8a1975,
  crimsonThreatHi: 0xffb0b8,
  crimsonThreatDark: 0x8f0f1d,
} as const;
