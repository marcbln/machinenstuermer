# Feature Specification: Phase 0 — Kinetic Graybox Prototype

**Feature Branch**: `001-phase0-kinetic-prototype`

**Created**: 2026-12-24

**Status**: Draft

**Input**: User description: "Phase 0 kinetic graybox prototype with 480x270 PixiJS v8 renderer, pure 60Hz sim, Pile-Driver recoil shotgun, Iron Clog gear-jamming, Scrap-Whirl grapple, test room hazards, procedural winter parallax, and Web Audio SFX"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Tight Run, Jump, Aim, and Dash-Deflect (Priority: P1)

As a player, I want immediate, precise control of my rebel — running, jumping with forgiving timing, aiming in eight directions, and dashing through small enemy fire — so that simply moving through the test room feels electric.

**Why this priority**: Responsive movement and aiming are the foundation every other Phase 0 verb builds upon. If this is not fun, no weapon or hazard can save the prototype.

**Independent Test**: Launch the test room and verify that a player can run, change direction, jump after leaving a ledge (coyote time), buffer a jump before landing, aim in eight directions, and dash-deflect a small incoming projectile with a visible metallic clang.

**Acceptance Scenarios**:

1. **Given** the player is standing on a platform, **When** jump is pressed, **Then** the player leaps immediately with a crisp, readable arc.
2. **Given** the player has just walked off a ledge within a short grace window, **When** jump is pressed, **Then** the jump still executes.
3. **Given** the player is falling toward the ground, **When** jump is pressed shortly before landing, **Then** the jump executes on landing without requiring a second press.
4. **Given** the player is aiming in any of eight directions, **When** fire or aim is held, **Then** the facing/aim indicator clearly reflects that direction.
5. **Given** an enemy pellet overlaps the player during a dash window, **When** the dash active frames make contact, **Then** the pellet is deflected away with a clang and no damage is taken.
6. **Given** the player presses against a wall or stomps into a hazard, **When** movement resolves, **Then** the player never tunnels through solid tiles or gets stuck in geometry.

---

### User Story 2 - Pile-Driver Recoil Shotgun (Priority: P1)

As a player, I want the Pile-Driver to kick gently on normal shots but launch me upward when I fire downward while airborne, so I can recoil-surf across shafts without fighting the gun on every shot, while shredding breakable test targets.

**Why this priority**: The Pile-Driver is the signature "unplugged rebellion" weapon and the clearest proof that recoil can be a mobility verb, not just a stat penalty.

**Independent Test**: In the test room, fire the Pile-Driver while grounded and airborne near breakable crates and turrets. Confirm pellets visibly damage/destroy targets, the player is pushed opposite the firing direction, and repeated upward shots lift the player across a vertical gap without external platforms.

**Acceptance Scenarios**:

1. **Given** the player faces a breakable test crate, **When** the Pile-Driver fires, **Then** a multi-pellet blast hits the crate and visibly damages or destroys it.
2. **Given** the player is airborne and fires downward, **When** the recoil impulse applies, **Then** the player is launched upward (recoil-surf) by a meaningful amount.
3. **Given** the player fires horizontally while airborne or grounded, **When** the shot fires, **Then** the player receives a clear opposite-direction impulse without losing control of subsequent movement.
4. **Given** a blast destroys a target, **When** the destruction resolves, **Then** debris/sparks and a tactile hit response are visible and the receipt score reflects damage created.
5. **Given** the player fires repeatedly, **When** fire rate limits apply, **Then** shots obey a consistent cadence and never spawn unbounded objects or stall the frame rate.

---

### User Story 3 - Iron Clog (*Sabot*) Gear-Jamming (Priority: P1)

As a player, I want to throw an indestructible iron-shod clog into spinning machinery so that it jams gears mid-spin, sparks, swells, and chain-explodes — turning industrial hazards into weapons.

**Why this priority**: Literal sabotage is the game's identity; a gear that visibly jams and pops proves the world reacts physically to the player's signature verb.

**Independent Test**: Throw the Iron Clog at a rotating test gear obstacle. Verify the gear stops/jams, emits sparks and swelling feedback, then detonates after a short delay and damages nearby breakables. Verify catching the clog off a surface returns it to the player or allows reuse without breaking.

**Acceptance Scenarios**:

1. **Given** a spinning gear obstacle in the test room, **When** the Iron Clog strikes it, **Then** the gear jams immediately with sparks and visible strain feedback.
2. **Given** a jammed gear, **When** the jam timer elapses, **Then** it chain-explodes and damages nearby breakables/turrets.
3. **Given** the Iron Clog is thrown into open space or a wall, **When** it bounces, **Then** it remains indestructible, ricochets clearly, and can be caught/returned to the player.
4. **Given** the player has no clog in hand, **When** they attempt to throw, **Then** no duplicate clog is spawned and the HUD/feedback communicates the unavailable state.
5. **Given** a jammed gear touches the player, **When** collision resolves, **Then** the interaction is readable and does not trap or soft-lock the player.

---

### User Story 4 - Scrap-Whirl Grapple Chain (Priority: P1)

As a player, I want an eight-direction tow-chain grapple to swing across gaps and yank light machines boot-first into range, so traversal and aggression feel connected.

**Why this priority**: The grapple gives the test room verticality and a distinct traversal hook; it proves the sim can handle anchored chain constraints deterministically.

**Independent Test**: From a marked test anchor across a gap, fire the grapple in an eight-way direction. Verify the chain attaches, the player swings/pulls across the gap, releasing carries momentum, and grappling a light test drone/turret yanks it toward the player and damages it.

**Acceptance Scenarios**:

1. **Given** a grapple anchor exists in aim range, **When** grapple is fired toward it, **Then** the chain attaches and is visibly drawn taut.
2. **Given** the player is attached and swinging, **When** they move/jump and then release, **Then** they detach cleanly and keep momentum in the travel direction.
3. **Given** no valid anchor or target is in aim range, **When** grapple is fired, **Then** the chain retracts cleanly with no state lock.
4. **Given** a light test target is grappled, **When** the yank completes, **Then** the target is pulled boot-first into the player/range and takes damage.
5. **Given** the player releases or the anchor becomes invalid, **When** the chain state updates, **Then** the player returns to normal movement without residual forces.

---

### User Story 5 - Living Test Room, Hazards, and Downtime Receipt (Priority: P2)

As a player, I want a single compact test room filled with conveyor hazards, breakable crates, test turrets, anchors, and a punch-clock checkpoint, ending with a thermal receipt that tallies the Downtime I created, so that I can loop movement and destruction for ten minutes and measure my chaos.

**Why this priority**: The test room is the sandbox for all P1 verbs and the exit-gate playground. The receipt gives destructive play a playful score and proves the sim's tallies are deterministic.

**Independent Test**: Play the test room long enough to activate a conveyor hazard, destroy crates and test turrets, jam a gear, grapple a target, and punch the checkpoint clock. Verify the receipt snapshot shows Uptime %, System Latency, and Estimated Damage (€) consistent with the destroyed items.

**Acceptance Scenarios**:

1. **Given** the test room loads, **When** the player moves through it, **Then** conveyor hazards carry or threaten the player as readable industrial logistics rather than static spikes.
2. **Given** a breakable crate or test turret is destroyed, **When** the destruction resolves, **Then** the item disappears from collision, leaves debris, and updates the damage tally.
3. **Given** the player reaches the mechanical punch-clock checkpoint, **When** interacted with, **Then** the clock stamps a checkpoint *ka-CHUNK* and captures a receipt snapshot.
4. **Given** the player takes damage or dies, **When** the room resets, **Then** the player respawns cleanly at the checkpoint with no stuck or duplicated entities.
5. **Given** the receipt snapshot is displayed, **When** the player reviews it, **Then** Downtime Created, System Latency, and Estimated Damage (€) are legible and internally consistent with the run.

---

### User Story 6 - Procedural Winter Night Presentation and Audio Feedback (Priority: P2)

As a player, I want the graybox test room to already feel like a vivid 2026 winter night — crisp pixel scaling, layered indigo winter parallax, glowing muzzle flashes, pooled brass casings, and punchy synthesized SFX — so that the prototype has unmistakable mood without waiting for final art.

**Why this priority**: Presentation sells the feel tests and catches rendering/audio regressions early, but it follows the core P1 verbs so gameplay tuning is never blocked by visuals.

**Independent Test**: Run the built game at 1280×720, start play, and verify crisp pixelated rendering, layered winter parallax, visible pooled shell casings and sparks, hot high-contrast enemy bullets above smoky effects, a readable HUD, and audible synthesized SFX after the first user gesture.

**Acceptance Scenarios**:

1. **Given** the game loads, **When** it renders at 1280×720, **Then** the 480×270 logical playfield fits fully within the viewport with crisp nearest-neighbor pixels (never blurry interpolation), while the backdrop fills the entire browser viewport edge-to-edge with no black bars.
2. **Given** the player presses Play or any key, **When** audio unlocks, **Then** shoot, shotgun blast, clog clang/jam, explosion, jump, and punch-clock SFX are audible and distinct.
3. **Given** many bullets, casings, and sparks are active, **When** frames advance, **Then** effects are recycled/pooled and no frame stalls or runaway object counts occur.
4. **Given** enemy bullets and smoky FX overlap on screen, **When** rendered, **Then** bullets use the reserved hot acid-yellow/magenta/crimson hierarchy and always draw clearly above smoky FX.
5. **Given** the HUD is visible, **When** gameplay state changes, **Then** HP/armor, active weapon, clog state, Uptime %, and Downtime (€) update legibly.

---

### Edge Cases

- Player dashes into a solid wall or corner: movement clamps cleanly, no tunneling, no permanent dash state.
- Tab switch or frame hitch: accumulated time is clamped so physics does not tunnel or spiral.
- Iron Clog thrown off-screen or into a pit: clog returns/resets after a bounded time so the player is never permanently disarmed.
- Grapple fired while already grappled or at the exact frame an anchor is destroyed: state cancels safely with no dangling chain or stuck velocity.
- Recoil-surf fired into a ceiling: vertical impulse clamps against the ceiling without clipping through tiles.
- Conveyor carries a breakable or player into a gear/solid wall: resolution is stable and never soft-locks.
- All breakables destroyed and checkpoint punched: receipt still displays consistent totals; room can reset for repeated loops.
- Audio context blocked before first gesture: game remains fully playable and silent until the first click/keypress; no errors thrown.
- Window resize or different aspect ratios (4:3, 21:9): the full 480×270 playfield remains fully visible and crisp (fit-scaled), the backdrop/parallax fills any extra viewport area with no black bars, and input coordinates stay aligned.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The game MUST present a fixed logical 480×270 (16:9) pixel-art playfield scaled crisply (nearest-neighbor, no interpolation blur) to fit fully inside the browser viewport, with the backdrop filling the whole viewport edge-to-edge (no letterbox bars) and the HUD inside a fit-scaled safe area.
- **FR-002**: The game MUST run player movement and hazards in deterministic fixed 60 Hz simulation steps, independent of render frame rate, with frame-delta clamping to prevent tunneling.
- **FR-003**: The player MUST be able to run, jump, aim in eight directions (with a Contra-style duck/crawl that shrinks the hitbox, moves slowly when Down + Left/Right is held, and can pop-jump straight out of duck with headroom checks), use a snappy air/ground dash with a brief pellet-deflection window, and benefit from coyote time and jump buffering.
- **FR-004**: The player MUST be able to fire the Pile-Driver Recoil Shotgun with a multi-pellet blast that damages breakable targets and applies a gentle, controllable opposite-aim base recoil plus a strong upward surf impulse when airborne and aiming downward, enabling upward recoil-surfing without losing normal movement control.
- **FR-005**: The player MUST be able to throw an indestructible Iron Clog that bounces, can be caught/reused, jams rotating gears on impact, then after a short delayed jam triggers sparks/swelling and a damaging chain explosion.
- **FR-006**: The player MUST be able to fire an eight-direction Scrap-Whirl tow-chain grapple that attaches to valid anchors, supports swing/pull movement with clean release momentum, and yanks light test machines into damage range.
- **FR-007**: The game MUST include one playable test room containing solid platforms/one-way ledges, a conveyor hazard, a rotating gear obstacle, breakable crates, at least one test turret/shooter, at least one light grapple-yank target, and a punch-clock checkpoint.
- **FR-008**: Enemy/test projectiles MUST be readable in the reserved hot-threat palette and MUST NOT damage the player while actively dash-deflected.
- **FR-009**: Destroying crates, turrets, jammed gears, or yanked machines MUST update deterministic destruction tallies; the punch-clock checkpoint MUST produce a receipt snapshot including Uptime %, System Latency, and Estimated Damage (€).
- **FR-010**: Dying or resetting the test room MUST restore the player and room deterministically from the checkpoint without duplicated, orphaned, or stuck entities.
- **FR-011**: The renderer MUST draw layered procedural winter-2026 twilight parallax (static while idle, subtly movement-driven; falling snow deferred, polygon crystals if enabled), pooled brass casings, sparks, and destruction FX, with bullets always drawn above smoky FX.
- **FR-012**: High-churn effects and projectiles MUST use pooled/recycled objects; no unbounded per-frame allocation or entity growth.
- **FR-013**: The game MUST synthesize and play distinct Web Audio SFX for shooting, shotgun blast, clog clang/jam, explosion, jump, dash-deflect, and punch-clock, unlocking cleanly on the first user gesture and never throwing when audio is unavailable.
- **FR-014**: The game MUST display a crisp HUD showing player health/armor, active weapon, Iron Clog availability, Uptime %, and Downtime (€).
- **FR-015**: The game MUST start from a title screen playing a deterministic, looping attract-mode demo of the test room (the hero's offline firmware self-test, silent until first gesture), reset to a clean run when Start/A/click/Space/Enter is pressed, and support the documented keyboard and gamepad-only controls for P1 (movement/aim, duck/crawl/pop-jump, fire, jump, dash, clog, grapple, lock-aim, punch clock; no Select button required) with page-scroll prevention for arrow/space keys.
- **FR-016**: The production build MUST work as a purely client-side static bundle with relative asset paths, zero backend, zero analytics, and zero console/page errors in a headless browser smoke run.
- **FR-017**: The game MUST reset/loop the test room cleanly so a player can repeatedly move, destroy, jam, grapple, and re-punch the clock for extended playtesting.

### Key Entities

- **Player**: The playable rebel; position, velocity, facing/aim direction, grounded/coyote/buffer timers, dash state, health/armor, active weapon, held/active clog state, and grapple state.
- **Pile-Driver Shot**: A high-impact multi-pellet blast with cadence, pellet spread, damage, and recoil impulse.
- **Iron Clog**: Indestructible thrown projectile with bounce/return state and gear-jamming impact behavior.
- **Gear Obstacle**: Rotating machinery that can be spinning, jammed, or chain-exploding, with nearby damage linkage.
- **Clog Projectile / Jam State**: The flying/returning clog and the timed jam applied to a gear.
- **Grapple**: Tow-chain state linking player to an anchor or light target, including travel/swing/yank and release.
- **EnemyState / Test Turret / Target**: Hostile or target entities with health, behavior/aim, and destructible state.
- **TileMap**: Solid tiles, one-way ledges, slopes, spawn points, anchors, hazards, and room bounds.
- **Conveyor Hazard**: Moving floor/mechanism that imparts directional motion or threat to entities on it.
- **Checkpoint / ReceiptSnapshot**: Punch-clock interaction state and the recorded Uptime %, System Latency, Downtime score, Estimated Damage (€), and destruction counts.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A new player can start the game and perform run, jump, 8-way aim, dash-deflect, Pile-Driver recoil-surf, Iron Clog gear-jam, and grapple within 60 seconds without reading a manual.
- **SC-002**: Firing the Pile-Driver downward while airborne launches the player upward enough to climb the test room's vertical test shaft in at least two consecutive recoil-surfs.
- **SC-003**: Throwing the Iron Clog at the test gear always jams it on first impact and produces a visible spark/swell/chain-explosion sequence ending within 1.5 seconds of impact.
- **SC-004**: Grappling a marked anchor across the test gap transports the player across it and releasing preserves directional momentum; grappling the light target yanks and damages it.
- **SC-005**: Destroying crates/turrets/gears and punching the punch-clock produces a receipt whose Estimated Damage (€) matches the destroyed-item tally with zero discrepancy.
- **SC-006**: A 10-minute continuous play loop (movement, shooting, clog, grapple, hazard dodging, resets) runs at a steady 60 fps feel with no unbounded memory/object growth and no soft-locks.
- **SC-007**: The built game passes a headless browser smoke run at 1280×720 with zero `console.error`/`pageerror` events and captured screenshots showing crisp full-bleed pixel presentation, layered winter parallax, readable HUD, and high-contrast bullets above smoky FX.
- **SC-009**: The title screen runs a deterministic attract-mode demo (~10 s) showing run, crawl, pop-jump, duck-fire, airborne recoil-surf, dash, Iron Clog/gear sabotage, grapple and punch-clock, looping cleanly; pressing Start/A/Space/Enter/click yields a fresh run (spawn, full HP, unpunched clock, zero stats) with no demo state carried over.
- **SC-008**: All simulation physics, weapon, jam, grapple, hazard, and receipt logic is covered by automated unit tests with a passing suite.

## Assumptions

- Phase 0 intentionally uses procedural pixel textures and synthesized audio; final painted assets, music stems, and external tools (Aseprite/Godot/FMOD) are out of scope until Phase 1.
- Only Player 1 solo play is required for Phase 0; local co-op, extra weapons, emotion buffs, Timeline-Snap, bosses, and stages 02–06 are deferred behind Phase 0 exit approval.
- Gamepad input (A/B/X/Y face buttons + Start, no Select) is the primary Phase 0 playtest path; keyboard controls are fully supported as an equivalent path.
- Entity/prop sprites come from sibling `../spriteforge` recipes baked into `public/baked/` (schema-2 atlases, deterministic re-bake); backgrounds, tiles, FX, and HUD remain procedural and every baked asset has a procedural fallback.
- The game targets modern desktop browsers (Chrome/Chromium for verification) and static hosting with relative paths.
- The Phase 0 test room is a single looping graybox arena, not a finished stage with authored progression or narrative.
