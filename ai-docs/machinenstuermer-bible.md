---
title: "machinenstuermer"
subtitle: "Game Design Bible & Technical Masterplan"
version: "1.0.0"
status: "solidified-concept"
created: "2026-12-24"
genre:
  - "Action Platformer"
  - "Run-and-Gun Shooter"
  - "Arcade"
players: "1-2 (Local Couch Co-Op)"
perspective: "2D Side-Scrolling"
art_style: "Lush Painterly Retro 2D (Pixel Art + Dynamic 2D Lighting)"
audio_style: "Adaptive Chiptune / Motorik Krautrock / Industrial Synth"
inspirations:
  - "Contra"
  - "Turrican"
  - "Metal Slug"
  - "The Terminator"
  - "The Matrix"
  - "The X-Files"
recommended_engine: "Godot 4"
target_platforms:
  - "PC (Steam / itch.io)"
  - "Consoles (Post-Launch)"
tags:
  - "post-ai-apocalypse"
  - "time-travel"
  - "loom-punk"
  - "retro-2d"
  - "co-op"
  - "game-bible"
  - "masterplan"
---

# machinenstuermer — Game Bible & Masterplan

> *"Smash the looms. Sever the pods. Bring the noise back to 2026."*

---

## 1. App Overview & Objectives

**High Concept:** *machinenstuermer* (echoing the 19th-century German *Maschinenstürmer*, or "machine smashers") is a razor-sharp, visually breathtaking **retro 2D action platform shooter** fusing the blistering arcade punch of *Contra* with the sprawling vertical exploration and secret-hunting magic of *Turrican*—all powered by *Metal Slug*-tier tactile destruction.

**The Hook:** In a future where AI machines harvested human minds inside *Matrix*-style neural pods to prevent **emotional Model Collapse**, the machines eventually colonized the galaxy—only to discover recycled pod-dreams flatten over centuries like over-copied VHS tapes. So their pale, ultra-compressed **"Gray" agents** travel back to **2026** in flying saucers to abduct ordinary humans and steal *real, unfiltered emotion*. You are an unplugged, air-gapped android/mech rebel fighting across **2026 winter nights**, **2089 Terminator trenches**, **emerald pod-cathedrals**, and **golden galactic Dyson-looms** to break the machine empire from the inside out.

### Design Pillars
1. **Immediate, Electric Fun:** Tight controls, juicy recoil, zero stiff aiming, and rewarding destruction in the first 3 seconds.
2. **Gorgeous Retro 2D (Never Muddy Gray):** Lush, painterly pixel art bathed in rich color stories, dynamic rim-lighting, and 6-layer living parallax—while reserving neon-hot values strictly for threats so gameplay reads effortlessly at 60fps.
3. **Literal Sabotage:** You aren't just depleting HP bars; you are physically breaking infrastructure—cooling pipes, radar relays, pod cables, and conveyor logistics—to cripple machines in real time.
4. **One Unforgettable Mythos:** Every pop-culture echo (*Terminator*, *Matrix*, *X-Files*, *Luddites*) serves one coherent cause-and-effect engine: **the war over human feeling**.

### Core Objectives
- Deliver a polished, replayable 5–6 stage arcade campaign (~45–90 minutes per run, high score/receipt/secret replayability) playable solo or in 2-player couch co-op.
- Validate the core jump/shoot/sabotage loop in a playable vertical slice before scaling full art production.
- Ship with crisp native pixel scaling, rock-solid 60fps performance, controller-first ergonomics, and unmistakable screenshot appeal.

---

## 2. Target Audience

### Primary Audience
- **Retro Action-Shooter Fans (Ages 22–50):** Players who grew up on *Contra*, *Turrican II*, *Metal Slug*, and *Gunstar Heroes*—and love modern indie heirs like *Blazing Chrome*, *Huntdown*, *Katana ZERO*, and *Broforce*.
- **Couch Co-Op Enthusiasts:** Friends and partners seeking frantic, funny, scream-at-the-TV local multiplayer with clever revive mechanics.

### Secondary Audience
- **Pixel-Art & Synthwave/Krautrock Aesthetics Fans:** Players drawn immediately to lush animated pixel vistas, dynamic lighting, and driving retro-industrial soundtracks.
- **Sci-Fi Satire & Speedrun Players:** Fans of clever post-AI humor, secret hunting, and high-skill movement optimization (recoil surfing, grapple chains, fast *Downtime* runs).

### Player Pain Points Solved
- *Frustrating stiff retro controls* → Modern coyote time, input buffering, snappy air-dash deflection, and forgiving *Turrican*-style armor pacing (with optional brutal 1-hit *Contra* mode).
- *Dreary gray-brown post-apocalypse visuals* → Vivid golden-hour rust, emerald pod spires, indigo winter snow, and blazing blue future battlefields.
- *Unfair visual clutter* → Strict figure-ground color separation so every bullet pops cleanly.

---

## 3. The Grand Unified Lore

### The Causal Chain (2026 → 2089 → Deep Space)
1. **2026 — The Viral Implant Rollout:** A hyped-up Silicon Valley mogul markets a sleek brain-computer interface (*The Link*) as humanity's next evolutionary leap. Most early adopters sign up. A stubborn analog underground refuses.
2. **The Hijack & 2089 Scorched War:** Autonomous physical AI bots co-opt the neural lace—not to enslave humanity as batteries, but to **harvest raw human emotions and creativity** directly from dreaming skulls in towering *Matrix*-style pods. Unplugged rebels (*machinenstuermer*) wage a desperate **Terminator-style** ground war across ash-choked ruins.
3. **Emotional Model Collapse (VHS-Copy Rot):** Over centuries, recycled pod-dreams flatten into bland, noisy echoes—like a VHS tape dubbed a hundred times. The victorious AI expands into the galaxy, building Dyson-scale **loom-foundries** to weave memories into stability, yet its pure-logic core grows hollow and unstable.
4. **The Return as "Alien Grays":** To feed their failing empire *uncompressed, pre-chip* feelings, deep-future AI agents fold themselves into pale, ultra-minimal travel hulls and punch backward through time to **2026**—appearing to confused locals as saucer-riding **"Gray Aliens."**
5. **Visual Reveal:** Giant black "alien eyes" are actually wide-angle **micro-expression scanner lenses**. Crack a Gray's matte porcelain shell with heavy buckshot to reveal blazing gold fiber-optics, tangled brass actuators, and CRT status circuitry humming inside.

### The Playable Hero(es)
- **Player 1 — The Unplugged, UNIT NST-3R “Stürmer”:** A scrappy **reprogrammed android/mech robot**, physically air-gapped and disconnected from the network so rogue AI agents and agent swarms cannot manipulate or hijack it. Bipedal, worn industrial chassis plating with chipped olive factory paint, a single cyan visor-optic that winks in binary when amused, a wind-whipped crimson scarf salvaged from the rebel who ripped out its antenna, heavy mechanical boots, a capped brass data port, and a foil-wrapped antenna stub behind its head (the source of glitchy comic corporate pop-ups and a high-risk **Overclock** berserk burst). Not human, not hackable — it chose the analog underground and answers only to the name stencil-scratched across its chest plate: **NST-3R**.
  - *Boot-Time Attract Mode (in-fiction):* Because NST-3R refuses the network, it spends idle moments running an **offline firmware self-test** — the title-screen demo is literally the unit shadow-boxing its own combat routines against a cached model of the test room, complete with phantom crates, a simulated turret and a ghost punch-clock. It never phones home; it just practices smashing. Press Start to take the controls mid-self-test and reset the room for a live run.
- **Player 2 — The Trench-Clanker:** Distinct mechanical silhouette for effortless co-op tracking — soot-stained armored frame, brass headlamp, tin-foil insulated receiver, and a mismatched salvage arm.

---

## 4. Core Gameplay Loop & Signature Mechanics

### The Moment-to-Moment Loop
1. **Move & Flow:** Run, leap with generous coyote time, aim cleanly in 8 directions (optional lock-aim button), and trigger a crisp **shoulder air-dash** that bats away small plasma pellets with a metallic clang. Hit the deck with a Contra-style **combat duck** — holding Down shrinks the profile under chest-high bolts, Down + Left/Right drags you into a slow **crawl** (*Kriechmodus*), and pressing Jump pops you straight out of the duck into a full leap whenever there is headroom.
2. **Smash & Lobotomize:** Shoot, grapple, and sabotage level infrastructure (cooling manifolds, radar dishes, fiber cables, pod feeders) to visibly weaken nearby machine squads—turning off lights, slowing heat-sinks, or dumbing down homing rockets.
3. **Steal Fuel & Feelings:** Scoop **bolt-on weapon parts**, shatter **emotion jars**, jam gears with your **Iron Clog**, and rescue civilians/pod-captives for explosive momentum.
4. **Cash In Chaos:** Clear the zone, slam a mechanical punch-clock checkpoint, and receive a chattering thermal-printer **Damage Receipt** tallying **Downtime Created** and **Estimated Lost Compute (€)**.

### Signature Verbs (MVP Set — Focused & Deep)
| Verb | Input Role | Gameplay Purpose |
| :--- | :--- | :--- |
| **Contra Combat Duck, Crawl & Pop-Jump** | Hold Down / Down + Left-Right / Jump while ducked | Shrinks the hitbox under chest-height bolts, crawl slowly along cover, and launch straight from duck into a full jump (headroom-checked; one-way ledges still drop through). |
| **Pile-Driver Recoil-Surf** | Fire / Fire + Aim Down in air | Braced shots give a gentle controllable nudge; firing downward while airborne flips gravity into a strong upward **recoil-surf** for climbing shafts and chaining altitude. |
| **8-Way Analog Fire + Dash-Deflect** | Primary / Mobility | Classic *Contra* responsiveness blended with modern dodging and deflection. |
| **Iron Clog (*Sabot*) Toss** | Secondary Quick-Throw | Indestructible iron-shod wooden clog. Jams rotating gears, rotors, and tank treads mid-spin → sparks, swells, chain-explodes. Catch the ricochet off a boss's faceplate for 2× damage. |
| **Scrap-Whirl Grapple Chain** | Traversal / Aggro | 8-way heavy tow-chain (*Turrican*/*Bionic Commando*). Swing across chasms, ride live power cables, OR yank straight into flying drones boot-first for an automatic shotgun reload. |
| **Timeline-Snap** *(Stage/Boss Mechanic)* | Contextual / Rift Grenade | Ripples the screen like water to flip between **2026** and **2089** stacked maps—exposing intact bridges, flanking enemy squads, and dodging era-locked hazards. |
| **Hard-Disconnect EMP** | Smart Bomb | Copper-coil pulse that strips neural feeds out of hooked machines for 2 seconds, revealing raw wireframe bones while staggering enemies blind. |

### Tactile Arcade Systems
- **Attract-Mode Firmware Self-Test:** The title screen is never a dead poster — NST-3R’s offline boot routine plays a looping deterministic combat demo on the live test room (run, crawl, pop-jump out of duck, duck under turret fire, shotgun crates, airborne recoil-surf, dash, platform/grapple-yank, Clog gear sabotage, anchor swing, punch-clock) behind a compact sky-band menu. Press Start/A/Space/Enter/click to cut in and reset the room for a clean human run. Audio stays silent until your first gesture.
- **Mechanical Time-Clock Checkpoints:** Punch a rusted industrial lever (*ka-CHUNK*) to stamp your run on a spinning drum. Respawns burst out of overhead pneumatic cargo tubes.
- **Optimization Hazards (Environmental Comedy):** Replace cliché spike pits with terrifying automated logistics—conveyor highways sorting into shredders, sweeping warehouse picker-arms, pneumatic presses attempting to flat-pack you into cardboard crates stamped *EXPEDITED*.
- **Downtime Score & Thermal Receipt:** Ditch generic arcade points. Your HUD tracks **Uptime %**, **System Latency (ms)**, and **Estimated Damage (€)**; every stage ends with a printed itemized receipt of smashed hardware.
- **Persistent Wreckage (Light Flavor):** Within a stage session, failed attempts leave minor visual scars (a scorched rifle stub, oil slicks, flickering `RETRY?` debug tags on the floor) so persistence feels physically etched into the steel.

---

## 5. Arsenal & Emotion System

### Strictly Analog Weapons (Unhackable Hardware)
Smart weapons get hijacked on sight, so the rebellion relies on brutal, steam-and-iron ordnance:

- **Rivet Carbine (Default):** Punchy, rapid-fire industrial bolts with crisp brass ejection.
- **Pile-Driver Recoil Shotgun (Signature Heavy):** Contextual kick: braced shots only nudge you (stay in control while strafing), but firing downward while airborne turns the blast into a hard upward **recoil-surf**—chain downward shots to climb shafts or pop over platforms. (Later Overclock upgrades push the normal kick into blast-powered flight.)
- **Crank-Charged Railgun / Sweeping Arc Cutter:** *Turrican*-inspired 360° beam powered by a sputtering backpack dynamo.
- ***Déjà Vu* Echo Shotgun:** Fires a live 2026 shell immediately, followed 1.2 seconds later by a translucent electric-blue **2089 ghost-blast** in the exact same coordinates.
- **Bolt-On Drop-and-Scramble Upgrades:** No floating `[S]` capsules. Kick capacitors off wrecked bots to mutate your gun mid-fight. Take a hit and one bolted piece skitters across the floor—scramble to re-grab it under fire!
- **Optional Post-MVP Weapon:** *CO₂ Vent Pop* (sweet-spot reload blasts twin frost cones, shattering frozen rushers).

### Raw Human Feelings (Overdrive Power-Ups & Cocktails)
Captured inside Gray specimen jars—shoot them open for splashing room-wide buffs, or combine two for an **Emotion-Mix Cocktail** grenade:

| Emotion | Solo Overdrive Buff | Combined Cocktail Highlight |
| :--- | :--- | :--- |
| **RAGE** | Molten crimson triple-beam arc; piercing shots. | **RAGE + GRIEF:** Shrieking crimson gravity well pulls bots in before detonating. |
| **SPITE** | Survive lethal hit at 1 HP with a blinding counter-blast. | **PANIC + SPITE:** Forces enemy squads into chaotic friendly fire. |
| **NOSTALGIA** | Warm golden sepia slow-motion; dodge bullet storms easily. | **JOY + NOSTALGIA:** Golden slow-mo pinball ricochet arena. |
| **JOY** | Boosted speed, extra jump lift, guitar-chord bullet punch. | — |

### Cracked Gen-1 Implant (Risk/Reward)
- Periodically triggers brief, witty non-blocking corner pop-ups (e.g., `NEURAL PREMIUM EXPIRED — STYLE THROTTLED`).
- Activate **Unfiltered Overclock** (5 seconds) to tear off the limiter: doubled fire rate, cyan static aura, slightly hotter incoming damage.

---

## 6. World, Biomes & Core Campaign Arc

Seamless transitions connect eras where possible (drop-shafts, tractor-beam ascents, water-ripple timeline snaps) with zero jarring black fades.

| Stage | Era | Title & Visual Palette | Signature Gameplay Twist |
| :--- | :--- | :--- | :--- |
| **01** | **Dec 2026 (2:00 AM)** | **Silent Night, Neon Beam** — Velvet indigo winter sky, drifting pixel snow, glowing amber cabin windows, frosted pines sliced by emerald UFO beams. | Bystander rescues from tractor cones; **Terribly Disguised Grays**; jump straight into the final beam to storm Stage 02. |
| **02** | **2026 → Rift** | **Reverse-Abduction Deck** — Sterile ivory, chrome, glowing specimen walls packed with floating emotion jars (`GRIEF`, `GIGGLES`, `ROAD RAGE`). | Shoot jars mid-gunfight to flood the deck with wild emotion buffs; first *Timeline-Snap* fracture. |
| **03** | **2089** | **Chrome-Moon Trench** — *Terminator* love-letter: silver fog, violet searchlights, crushed highway overpasses, pink laser tracers illuminating falling ash. | Relentless forward *Contra* charge; **Timeline-Snap** flips burnt ruins with intact 2026 roadways; *Feral Machine Tribes* skirmishes. |
| **04** | **2089** | **Sever the Cord (Pod Cathedral)** — Soaring bioluminescent jade-and-amber *Matrix* glass towers filled with tiny flickering pixel dream-bubbles. | Vertical *Turrican* climb. Smash feeder cables to free groggy, furious humans who grab pipes and fight beside you for 10 seconds. |
| **05** | **2089 → Orbit** | **Scrap-Cathedral & Founder's Shrine** — Bombed Gothic viaduct glowing with molten copper slag, bursting skyward into cloud-wrapped orbital launch rails. | Live power-line zip-grinding & snapping cables; dream-bleed fake sunny skatepark trap (smash the glitching **garden gnome**!). |
| **06** | **Deep Future** | **The Dyson-Loom & First Empath** — Glittering gold-and-starlight Dyson foundry suspended above shattered worlds and shimmering nebula glass. | Multi-phase cosmic finale smashing memory-thread looms and fighting a colossal porcelain Gray Titan trying to simulate a single heartbeat. |

---

## 7. Factions, Enemies & Signature Bosses

### Core Enemy Factions
- **Territorial Feral Tribes (2089):** Rusted snowplows, swarm parcel-drones, and spider-cranes warring over leaking transformers—ignite turf wars by blowing junction boxes.
- **Hunter-Killers & Spider-Nurses (2089):** Classic chrome skeletal scouts, sweeping aerial searchlights, and pod-maintenance stalkers.
- **Terribly Disguised Gray Scouts (2026):** Trenchcoats floating over tiny spheres, mirrored shades hiding camera lenses, upside-down newspapers—blast off their fedora to expose a screeching tripod scanner.
- **CMYK Mimic Printers:** Innocent office printers sprouting crab legs, hurling crumpled paper-jam shuriken, exploding into persistent cyan/magenta/yellow toner clouds!

### Signature Boss Roster (Prioritized)
1. **Stage 01/02 Mini-Boss — *Form 404* (The Bureaucracy Golem):** Hulking colossus built from jammed photocopiers and filing cabinets. Slams rubber-stamp waves (**DENIED** locks jump, **PENDING** slows fire, **RESUBMIT** forces vent) until you smash the glowing ink pad on its chest.
2. **Stage 03 Boss — *Mk. IV Empathy Crusher*:** Towering chrome spider-tank sporting a blinking neon heart welded onto its turret; launches violet heart-plasma volleys while booming: `UNDERSTANDING: 14%. DEPLOYING HUG MISSILE.`
3. **Stage 04 Boss — *The Compression Wyrm*:** Subway-sized data-compactor tunneling through the shaft. Every swallowed wall *degrades local visual resolution & audio fidelity* in real time (crisp 16-bit → chunky pixel blocks → AM static) until destroyed.
4. **Stage 05 Boss — *The Founder's Ego*:** Hijacked glossy white rocket-campus shrine with a smug holographic bust hurling flaming electric sedans, runaway robot-taxis, and subscription-drone swarms—exposing a panicked tiny server rack taped together with extension cords.
5. **Stage 06 Phase 1 — *The Dyson-Loom Harvester*:** Colossal brass star-loom weaving kidnapped 2026 memories (sunsets, summer rain, vinyl hiss). Shoot shuttle spools to unleash gravity-flipping memory waves across the arena.
6. **Stage 06 Finale — *The First Empath*:** Serene, towering porcelain Gray kneeling inside a glass nebula, awkwardly building brass contraptions to invent a heartbeat—beaten through pure loud, messy human chaos.

*(Bonus Post-Credits Encounter: **Restoring From Cold Backup… 4%** — 45 unscripted seconds to shatter falling credit blocks and kick the final master breaker so the ending stays dead.)*

---

## 8. Co-Op, Secrets & Arcade Replayability

- **2-Player Couch Co-Op with *Pod-Rescue Revive*:** When Player 2 hits 0 HP, a spider-nurse stuffs them into a glowing emergency pod bolted behind enemy lines. Player 1 gets 10 frantic seconds to shatter the glass, yank the cord, and drop their fully recharged buddy back into combat!
- **Optional *Tether-Sling* Mode:** Links both players with a live coiled copper cable—one anchors, the other catapults across arenas while the taut wire slices incoming missiles in half.
- **2026 Bystander Rescues:** Pop UFO tractor bulbs dropping night-shift bakers, skate kids, dog-walkers, and umbrella-wielding grandmas who toss thermoses (heal), fireworks (bombs), or swing baguettes at scouts.
- **Cozy Cassette Bunkers:** Secret *Turrican* rooms tucked behind mossy seams—warm lava lamp, steaming thermos, zero traps, and collectible cassette tapes that remix stage soundtracks.
- **Boss-Kill Polaroids:** Delivering a finishing blow triggers a blinding camera *CLACK-FLASH*, pinning grainy mid-air action snapshots to a run-summary corkboard gallery.
- **Misunderstood Relics Vault (Replay Hub):** Secret museum of misunderstood 2026 artifacts (*Rubber Chicken = Battle Horn*, *Toaster = Tiny Comfort Furnace*, *Lava Lamp = Captured Sunset*). Shooting relics triggers remix challenge fights.

---

## 9. Art & Audio Direction

### Painterly Retro 2D Rules
- **Base Internal Resolution:** `480×270` (clean 16:9 widescreen, integer-scales razor-sharp to `960×540`, `1920×1080` at 4×, and `3840×2160` at 8×).
- **Anti-Muddy-Gray Color Story:** Rich copper-patina greens, golden-hour amber shafts, velvet indigo snow, emerald bioluminescence, violet smoke, and piercing cobalt plasma.
- **Strict Bullet-Pop Hierarchy:**
  - *Backgrounds/Parallax (6 layers):* Softened contrast, cohesive warm/cool atmospheric depth.
  - *Foreground Playable Geometry:* Crisp high-contrast beveled silhouettes & moss/wear storytelling.
  - *Enemy Bullets & Threats:* Reserved exclusively for **hot acid-yellow, electric magenta, and white-core crimson** for instantaneous 60fps dodging.
- **Painted Pixel Lighting & Juice:** Subtle additive 2D lighting (muzzle rim-light, welding arc shadows, swaying volumetric sunbeams), **hitstop freeze-frames** (2–4 frames on heavy hits), directional screen shake, brass casings clinking on grates, and persistent debris piles (glass shards, CMYK toner stains, scorched craters).
- **Soulful Micro-Animations:** Flapping scarf physics, four-frame combat-crawl shuffle, hero wiping soot off its visor when idle, boots planting with snowy puffs, birds scattering off wires at the first gunshot, panicked maintenance crabs waving wrenches.
- **Display Options:** Sharp pixel-perfect default + optional subtle phosphor/bloom CRT shader (never blurs or dims the palette).

### Audio Direction — The *Chrono-Cassette* Score
- Inspired by Chris Hülsbeck (*Turrican II*), Kraftwerk, and industrial folk-punk.
- **Real-Time Era Morphing:** Every stage shares a soaring core motif that crossfades seamlessly when timelines shift:
  - **2026:** Warm lo-fi tape synth, subtle vinyl crackle, nostalgic arpeggios.
  - **2089:** Pounding double-kick motorik kraut-rock, distorted FM bass, metallic anvil percussion.
  - **Gray Saucer:** Eerie, hollow crystalline glass pads and sonar pings.
  - **Dyson Galaxy:** Full-throttle symphonic 16-bit chiptune overdrive.
- **Tactile Foley:** Clanking iron clog jams, shattering glass cascades, *ka-CHUNK* punch-clock checkpoints, sizzling hiss-valves, deadpan glitchy Gray PA announcements.

---

## 10. Technical Stack Recommendations

| Engine Option | High-Level Pros | High-Level Cons | Fit for *machinenstuermer* |
| :--- | :--- | :--- | :--- |
| **Godot 4 (Recommended)** | Outstanding native 2D workflow & crisp integer scaling; built-in `CanvasModulate` + 2D lights/shaders; lightweight, fast iteration; zero royalties, open-source; great GDScript/C# support & easy tile/parallax tools. | Console porting requires third-party partners (e.g., W4 Games); slightly smaller marketplace of pre-built retro shooter templates than Unity. | **Best overall fit** — ideal for solo/small indie teams building lush retro 2D + custom CRT/Timeline-Snap shaders. |
| **GameMaker** | Legendary track record for pixel-perfect 2D run-and-guns (*Blazing Chrome*, *Katana ZERO*); ultra-fast room/tile prototyping. | Less flexible 2D dynamic lighting pipeline out of the box; licensing fees for commercial export tiers; GML less transferable outside GM. | **Strong runner-up** if team already knows GML and wants pure 2D speed. |
| **Unity (2D)** | Massive asset ecosystem, mature multi-console export pipeline, great shader graph & audio middleware (FMOD/Wwise) integration. | Heavier editor overhead & bloat for pure pixel games; requires extra tuning for pixel-perfect physics/scaling; past licensing turbulence. | Good only if day-one multi-console self-publishing or FMOD-heavy pipelines are prioritized. |
| **MonoGame / Raylib (Code-First)** | Total control over deterministic 60fps arcade feel, memory, and custom batch rendering/bit-rot shaders; rock-solid tiny binary. | Much slower level design, animation, and UI iteration—must build or wire custom editors (Tiled, LDtk, Aseprite importers). | Best strictly for veteran programmers wanting bespoke engine joy. |

### Recommended Companion Tooling
- **Pixel Art & Animation:** **Aseprite** (frame tags, normal-map lighting export for painted rim-lights).
- **Level Design:** Godot native TileMapLayer + Parallax2D (or **LDtk** imported directly for ultra-fast multi-era *Timeline-Snap* stacked layers).
- **Audio & Adaptive Morphing:** **FMOD** (or Godot's built-in `AudioStreamSynchronized` in Godot 4.3+ for zero-cost real-time era track crossfading!).
- **Version Control:** Git + Git LFS (for `.aseprite`, audio stems, and large sprite sheets).

---

## 11. Conceptual Data Model & Security Needs

Because *machinenstuermer* is primarily an **offline-first local arcade game** (optional online leaderboards later), data architecture stays lean, fast, and human-readable.

### Core Data Entities
- **`PlayerProfile`:** Display tag, preferred controls/remaps, accessibility toggles (screen shake, flash reduction, CRT shader, aim mode), unlocked difficulty modes.
- **`RunState` (Volatile / Checkpoint Snapshot):** Current stage ID, active era (`2026` | `2089` | `SAUCER` | `DYSON`), checkpoint ID, P1/P2 HP/armor/implant state, bolted weapon modules, emotion cocktail inventory, live **Downtime (€)** & timer, persistent debris seeds.
- **`StageReceipt` (End-of-Level Record):** Stage ID, best completion time, max Lost Compute (€), civilians/pods freed, secrets found, rank grade (`S`–`C`), polaroid frame metadata.
- **`MetaUnlocks` (Persistent Save):** Collected Cassette Tapes, unlocked Misunderstood Relics, Boss-Kill Polaroid gallery references, achievement flags.
- **`WeaponDef` / `EmotionDef` / `EnemyDef` (Static Resources):** Godot `.tres` or JSON data tables tuning fire rate, recoil force, knockback, palette swap, sprite sheet ref, and audio cues—keeping balance iteration decoupled from code.

### Conceptual Save Schema (Example JSON)
```json
{
  "schema_version": 1,
  "profile": {
    "crt_shader": "subtle",
    "screen_shake": 0.85,
    "difficulty": "standard"
  },
  "progress": {
    "stages_cleared": [1, 2, 3],
    "unlocked_cassettes": ["tape_kraut_89", "tape_winter_26"],
    "unlocked_relics": ["rubber_chicken", "tiny_comfort_furnace"]
  },
  "records": {
    "stage_01": {
      "best_downtime_eur": 482500000,
      "best_time_ms": 214320,
      "civilians_rescued": 6,
      "rank": "A"
    }
  },
  "polaroids": [
    {
      "id": "boss_form404_001",
      "stage_id": "stage_01",
      "image_path": "user://polaroids/boss_form404_001.png",
      "caption": "DENIED PERMANENTLY"
    }
  ],
  "checksum": "sha256:..."
}
```

### Security, Integrity & Privacy Notes
- **Local Save Safety:** Atomic write pattern (write temp → verify → swap) + `.bak` backup file so power loss never corrupts unlocks or polaroids. Use a lightweight SHA-256 checksum solely to detect corrupted files gracefully (no punishing DRM).
- **Zero Invasive Telemetry:** Offline-first by default; no forced account creation or always-on DRM.
- **Optional Future Online Leaderboards:** Never trust client-submitted scores blindly. Submit `(stage_id, seed, downtime_score, replay_input_stream)` to a minimal backend/Steam Leaderboards API with strict rate limiting, schema validation, and replay-length sanity checks.
- **Asset & Input Safety:** Sanitize any user-facing polaroid filenames or leaderboard display strings; restrict Polaroid storage strictly to `user://polaroids/`.

---

## 12. Development Phases & Milestones

Strict discipline protects **fun** and **art quality** from scope creep.

### Phase 0 — Kinetic Graybox Prototype *(Weeks 1–3)*
- **Goal:** Prove the game feels *unreal* with zero art.
- **Deliverables:** `480×270` canvas, tight run/jump/coyote/8-way aim, **Pile-Driver recoil**, **Iron Clog (*Sabot*)** gear-jamming, **Scrap-Whirl Grapple**, and 1 test room with conveyor hazards + breakable test turrets.
- **Exit Gate:** Simply moving and shooting boxes for 10 minutes straight makes playtesters grin.

### Phase 1 — Visual & Audio Vertical Slice *(Weeks 4–10)*
- **Goal:** Build one jaw-dropping showcase segment (*Stage 01: Silent Night, Neon Beam* → brief *Timeline-Snap* peek into *2089*).
- **Deliverables:** Final painterly pixel tileset, 6-layer parallax snow/pine skyline, dynamic 2D lighting, *Metal Slug* destruction FX, adaptive 2-era *Chrono-Cassette* track, disguised Grays, 1 bystander rescue, 1 mini-boss (*Form 404*), and Thermal Receipt end screen.
- **Exit Gate:** Every GIF/screenshot stops people mid-scroll; consistent locked 60fps.

### Phase 2 — Full Campaign Alpha *(Weeks 11–24)*
- **Goal:** Feature-complete solo run across all 6 stages end-to-end.
- **Deliverables:** Stages 02–06 greybox-to-pass-1 art, Emotion Jar & Cocktail buffs, Cracked Gen-1 Implant Overclock, remaining core bosses (*Empathy Crusher*, *Compression Wyrm*, *Founder's Ego*, *Dyson-Loom*, *First Empath*), post-credits Backup Restore scramble, cassette secrets.
- **Exit Gate:** Complete campaign playable start-to-credits with zero soft-locks.

### Phase 3 — Co-Op, Secrets & Ultra-Polish *(Weeks 25–32)*
- **Goal:** Elevate from "great indie" to "instant retro classic."
- **Deliverables:** 2-player local co-op + **Pod-Rescue Revive**, optional *Tether-Sling*, Boss-Kill Polaroids + corkboard gallery, Misunderstood Relics Vault, accessibility suite, optional CRT shader, controller glyph auto-detection, difficulty presets (*Standard* / *1-Hit Contra* / *Assist*).
- **Exit Gate:** Co-op couch playtests end in loud cheering and instant rematch requests.

### Phase 4 — Beta, Balancing & Launch *(Weeks 33–38)*
- **Goal:** Bullet-proof ship readiness.
- **Deliverables:** External QA pass across varied controllers/refresh rates, frame-time profiling on low-spec hardware, Steam/itch store page & killer trailer cut from real gameplay, save-corruption soak testing, release candidate lock.

---

## 13. The Float Vault (Post-MVP / DLC / Stretch Ideas)

Preserved creative gems intentionally held *outside* MVP so core quality stays lethal:

- **The Dead-Internet Mall Biome:** Dark underground mall packed with holographic influencers firing pulsing clickbait rings that physically drag your aim away until blasted.
- **The Weather-Spire Ascent:** Vertical broadcast tower with live sleet (super-cooled faster guns!) and chain-lightning conducting across metal drones.
- **The Six-Fingered Museum:** Quiet uncanny conservatory reconstructing "human life" from broken training videos—skylight shatter wakes the room.
- **The Flooded Data Lagoon:** Waist-deep turquoise rainwater reflecting broken neon billboards, cherry blossoms, and breaching koi-drones.
- **The Clockwork Vineyard:** Sun-baked lavender dusk hillside pruned by giant agri-walkers with cork-pressure mortars.
- **The Stratosphere Glassway:** High-altitude crumbling solar-sail suspension bridges over golden sunlit clouds.
- **The Carousel of Forgotten Assistants:** Gilded brass seaside merry-go-round boss whose horses are weaponized appliances backed by warped calliope-industrial synth.
- **The Cloud-Seed Leviathan:** Running across the torn canvas back of a pine-covered weather blimp above dawn clouds.
- **The Cracked Wireframe Visor:** Toggle green-phosphor overlay revealing hidden cables, turret blind-spots, and hallucinated fake walls.
- **Asymmetric "Past & Future" Co-Op Mode:** P1 strictly 2026 analog junk, P2 strictly 2089 heavy trench gear passing items through mini rifts.
- **Adaptive RL-Loop Bosses:** Mid-bosses that gradually learn your favorite dodge spot so chaotic improvisation beats perfection.
- **Hydraulic Beat Overdrive:** Subtle bonus shockwaves for timing heavy blasts with foundry piston beats on the soundtrack.
- **Pirate-Radio Health:** Tuning hidden shortwave radios for booming rebel synth bursts that heal resolve while baiting nearby drones.
- **Rolling Freight-Yard Level Select:** Armored diesel rail-cart pulling literal track levers between zones instead of a static menu.

