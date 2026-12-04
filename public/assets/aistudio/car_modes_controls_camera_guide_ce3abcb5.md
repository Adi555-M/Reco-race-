# Car Modes, Controls & Camera Angle Architecture Guide

This document explains in complete technical and visual detail **how the car runs and looks in every game mode**, **how mobile and desktop controls work**, and **how every camera angle and cinematic transition is calculated and rendered**. It is designed as a standalone reference blueprint so another AI Studio project can replicate the exact feel, perspective, and mechanics.

---

## 1. Camera Angles & Visual Perspective System

The renderer uses a lightweight **2D pseudo-3D perspective engine** on an HTML5 `<canvas>` (capped at `dpr <= 1.5` for smooth mobile performance). Instead of WebGL/Three.js, road slices and world objects are projected from `(distance, worldX)` into screen coordinates `(sx, sy, scale)`:

```text
z = objectDistance - camDist              // Forward depth relative to camera
scale = Z_NEAR / max(Z_NEAR * 0.45, z)    // Z_NEAR = 115, Z_FAR = 1650
sy = horizonY + groundH * scale           // groundH = canvasHeight - horizonY
sx = width / 2 + ((worldX - camX) + curveDelta * 2.1) * roadScreenScaleX * scale
```

* `roadScreenScaleX = (width * 0.36) / 172` keeps road width proportional across phones and desktops.
* `curveDelta = roadCenter(d) - roadCenter(camDist)` is multiplied by **`2.1x`** so gentle track bends sweep dramatically toward the horizon.

### Camera Mode Comparison Matrix

| Mode / Phase | Active When | `horizonY` | `camDist` Offset | `camX` Tracking | Self Car Rendered? | HUD / Overlay Shown |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`cockpit`** (Default) | Racing / Countdown | `0.39 * H` + `boostPitchLift` | `+0` (driver eye) | `self.x` (100% locked) | **No** (replaced by interior) | Sculpted hood, A-pillars, wing mirrors, carbon dash, speedo, Nitro pod, turning wheel & hands |
| **`hood`** | Racing / Countdown | `0.365 * H` + `boostPitchLift` | `+8` (over nose) | `self.x` (100% locked) | **No** (replaced by low hood) | Minimal sloped hood + bottom-left compact speed/gear/nitro cluster |
| **`chase`** | Racing / Countdown | `0.39 * H` | `-155` (behind rear) | `0.72 * self.x + 0.28 * roadCenter` | **Yes** (`scale * 1.15`) | Unobstructed road + own rear-perspective car + bottom-left compact cluster |
| **`INTRO` Cinema** | 1.2s Start Grid | `0.39 * H` | Pulls back `-210 * blend` | Glides to `roadCenter` | **Yes** (when `blend > 0.12`) | `28px` letterbox bars, cockpit fades out, both grid cars + P2 `👍 READY` pose |
| **`FINISHED` Cinema** | Post-Finish | `0.39 * H` | `-175` to `-233` sweep | `0.72 * winner.x + 0.28 * roadCenter + sin(t*0.9)*38` | **Yes** (winner focus) | Forced Chase orbit, `24px` letterbox bars, winner banner, fireworks, confetti (Sky View & dash hidden) |
| **`Sky View`** | `INTRO` / `COUNTDOWN` / `RACING` | N/A (2D top-down) | Centered on `self.distance` (`-260` to `+720`) | `0.70 * roadCenter + 0.30 * self.x` | **Yes** (9×15px rotated pill) | Top-left (`12, 52`) mini radar strip with curves, pads, obstacles, P1/P2 cars |

Players cycle between **`cockpit` → `chase` → `hood`** at any time via the top-right **Camera** button or keyboard **`C` / `V`**.

---

### Camera Mode 1: `cockpit` (First-Person Driver Seat)

```text
+-------------------------------------------------------+
| [Sky View]         [Horizon @ 39% H]                  |
| \                                                   / |
|  \ [Left Mirror]                     [Right Mirror]/  |  <- A-Pillars + Mirrors
|   \   (shows rival dot if behind!)                /   |
|----\---------------------------------------------/----|
|     \___________  Sculpted Team Hood  ___________/    |
|   _________________________________________________   |
|  /  [6 Shift LEDs]   (198 km/h G5)   [NITRO / BST] \  |  <- Layered Carbon Dash
| |               \   ___---___   /                   | |
| |               [L] (  GT   ) [R]                   | |  <- Rotating GT Wheel (2.6x)
+-------------------------------------------------------+     & 9-and-3 Gloved Hands
```

* **Camera Position**: `camDist = self.distance`, `camX = self.x`, `horizonY = height * 0.39 + boostPitchLift`.
* **Why `horizonY = 0.39 * H`**: Places the vanishing point slightly above vertical center so the lower ~61% of the screen has generous room for the asphalt road, sculpted hood, dashboard binnacle, and steering wheel without blocking distant obstacles or oncoming curves.
* **Cockpit Layers (`drawDriverCockpit`)**:
  1. **Sculpted Hood & Fender Flares**: Team-colored trapezoid (`#1D4ED8` for P1, `#BE123C` for P2) with specular highlight, dual center racing stripes, and dark air-intake vents. During Nitro/Boost Pad bursts, glowing cyan/emerald energy streaks ripple along the hood seams.
  2. **Upper Sun Visor & A-Pillars**: Subtle top tint strip (`0.22` alpha) and angled side roof pillars (`rgba(15,23,42,0.88)`).
  3. **Live Wing Mirrors**: Mounted at `(0.08 * W, 0.56 * H)` and `(0.92 * W, 0.56 * H)`. When the opponent is behind (`self.distance - opp.distance > 35`), the mirror calculates lateral lane offset and draws **twin rival headlight dots** (`#93C5FD` or `#FDA4AF`) scaled inversely with distance behind you—giving genuine rear-view situational awareness!
  4. **Layered Carbon Dashboard & Binnacle**: Swept dash arc with metallic trim line, hooded instrument cluster, **6 progressive shift-light LEDs** (green → amber → red above 20%–92% speed), analog-style speed needle + digital **`km/h`** + **`G1–G6 / N / P`** gear readout, and right-side digital pod showing **Nitro `%` bar** plus live status badge (`STOP` / `BRK` / `BST` / `DRFT` / `EDGE`).
  5. **Rotating GT Steering Wheel & Gloved Hands**: Centered at `(W * 0.5, H * 0.90)` and rotated by `steerAngle = self.heading * 2.6` (yielding ~`±0.62 rad / ±36°` crisp wheel turn), complete with left/right paddle shifters, team-colored 12-o'clock centering stripe, and 9-and-3 racing gloves that turn physically with the rim.

---

### Camera Mode 2: `hood` (Low Forward Bumper / Hood Cam)

```text
+-------------------------------------------------------+
| [Sky View]     [Higher Horizon @ 36.5% H]             |
|                                                       |
|               Wide Unobstructed Asphalt               |
|           (Ideal for reading tight turns)             |
|                                                       |
| [223 km/h G6]         _______________                 |
| [===NITRO===]       _/  Team Hood &  \_               |  <- Low nose, no dash/pillars
+-------------------------------------------------------+
```

* **Camera Position**: `camDist = self.distance + 8` (pushed 8 units forward past the windshield), `camX = self.x`, `horizonY = height * 0.365 + boostPitchLift`.
* **Visual Effect**: Raising the horizon line from `39%` to `36.5%` tilts the camera slightly downward onto the asphalt ahead. Removing the A-pillars, wing mirrors, dashboard, and steering wheel opens up peripheral road vision while keeping a sleek low-profile team hood (`drawHoodCamOverlay`, bottom 16% of viewport) for speed sensation.
* **HUD**: Uses `drawCompactSpeedCluster` at the bottom-left (`x: 14, y: H - 70`, `144×54px`) showing `km/h`, `G1–G6`, and a color-coded Nitro bar (`#38BDF8` charging → `#10B981` ready → `#F59E0B` firing).

---

### Camera Mode 3: `chase` (Third-Person Arcade Follow Cam)

```text
+-------------------------------------------------------+
| [Sky View]         [Horizon @ 39% H]                  |
|                                                       |
|                  /    Road     \                      |
|                 /               \                     |
|                /    [P1 CAR]     \  <- 155 units ahead|
| [223 km/h G6] /   (tilts & jumps) \                   |
| [===NITRO===]/                     \                  |
+-------------------------------------------------------+
```

* **Camera Position**: `camDist = self.distance - 155`, `camX = self.x * 0.72 + roadCenter * 0.28`, `horizonY = height * 0.39`.
* **Why `72% self.x + 28% roadCenter`?** Instead of rigidly gluing the car to the horizontal dead-center of the screen, blending 28% toward `roadCenter` makes the car visibly dart left and right across the frame when changing lanes while still keeping the road centered comfortably on bends.
* **Car Rendering**: Own car is drawn via `drawRearPerspectiveCar` at `scale * 1.15` (so its tires, spoiler, taillights, exhaust flames, steering tilt, and airborne stunts are fully visible), paired with `drawCompactSpeedCluster` in the bottom-left.

---

### Dynamic Cinematography & Special Mode Cameras

1. **Turn Banking & Boost Pitch Lift (During `RACING`)**:
   * **Camera Roll Banking**: Target roll = `clamp(self.heading * 0.048, -0.018, +0.018)` radians, smoothed at `exp(-8 * dt)`. The world canvas rotates around `(width / 2, horizonY)` and scales by **`1.035x`** so tilted edges never reveal blank canvas corners.
   * **Boost Hop Pitch**: In `cockpit` and `hood` modes, hitting a green Boost Pad sets `boostPitchLift = selfStunt.jumpY * 0.35` (up to `+7.7px` horizon shift), creating a tactile nose-lift feeling over launch pads.
   * **Radial Speed Lines & Particles**: Boost-pad triggers fire 16 radial cyan/emerald speed lines around the screen perimeter plus pooled spark particles.
   * *Note*: World banking is `ctx.restore()`'d before drawing cockpit overlays, HUD badges, confetti, and letterbox bars so UI text stays razor-sharp.

2. **Start-Line `INTRO` Cinema Sweep (`1.2s` before Countdown)**:
   * A smoothstep `introCamBlend` curve ramps `0 → 1` over the first `0.30s`, holds at `1` until `0.86s`, then smoothly returns `1 → 0` by `1.20s`.
   * Pulls the camera back `-210 * introCamBlend` behind the grid and slides `camX` onto `roadCenter`.
   * Top & bottom **`28px` cinema letterbox bars** slide in; cockpit/hood HUD fades out whenever `introCamBlend >= 0.75` so both grid cars are clearly framed side-by-side.
   * Shows P1 & P2 drivers turning helmets toward each other, with **P2 raising a thumb** and displaying a floating `[Name] 👍 READY` callout badge.

3. **`FINISHED` Victory Hero Orbit Cinema**:
   * Forces `viewMode = 'chase'` regardless of the player's previous camera selection and focuses on the **winning car** (or center lane in a `DRAW`).
   * **Camera Orbit**: Pulls back to `-175` (dipping out to `-233` via `-58 * sin(...)` during the opening jump) and glides laterally with a gentle sinusoidal orbit (`sin(finishT * 0.9) * 38`) and matching hero banking (`±0.022 rad`).
   * **Clean Frame**: Hides cockpit/hood overlays, compact speed cluster, and `Sky View` mini-cam. Slides in **`24px` letterbox bars**, bursts pooled confetti + flat 2D sky fireworks, and renders a clean centered victory banner (no stat comparison popup).

4. **`Sky View` Mini-Cam (Top-Left Overhead Radar)**:
   * Positioned at `(x: 12, y: 52)`, dynamically sized `108–138px` wide × `84–108px` tall (`min(138, max(108, W * 0.17))` × `min(108, max(84, H * 0.27))`).
   * Uses `miniScale = 0.16`, anchoring the player at `72%` height and previewing `720` units ahead / `260` units behind.
   * Renders the map turf, Coastal beach/ocean strip, upcoming curves, dashed centerline, emerald Boost Pads (`8×8px`), amber Obstacles (`8×4px`), and both cars as heading-rotated `9×15px` colored pills.

---

## 2. How the Car Runs & Looks in Every Mode & Stunt

### Car Identity & Visual Anatomy (`drawRearPerspectiveCar`)

* **Team Liveries**:
  * **P1 (Host — Cobalt Blue)**: Body `#2563EB`, Roof/Hood `#1D4ED8`, Dark Accent `#1E40AF`, Racing Stripe `#93C5FD`.
  * **P2 (Challenger — Vermilion Crimson)**: Body `#E11D48`, Roof/Hood `#BE123C`, Dark Accent `#9F1239`, Racing Stripe `#FDA4AF`.
* **Proportions & Detail**: Ground shadow ellipse shrinks dynamically as `stunt.jumpY` rises; wide rubber tires (`w * 0.20`) with dark rims; lower rear bumper & dual exhaust pipes; tapered cabin + tinted rear windshield; rear spoiler wing (`1.04 * w` wide); twin brake/taillight clusters.
* **Dynamic Live Feedback on the Car**:
  * **Steering Lean**: Visual body tilts (`roll = heading * 0.24`, up to `±0.24 rad`), and front/rear drift feels snappy without blurring.
  * **Braking**: Rear taillights switch from subtle crimson (`#EF4444`, `0.55` alpha) to bright glowing red (`#FF1E42`) with soft outer bloom.
  * **Nitro vs. Boost Pad Exhaust**: Nitro shoots **amber-gold flames** (`#F59E0B` / `#FEF08A`); green Boost Pads shoot **emerald-cyan flames** (`#10B981` / `#6EE7B7`) plus an electric aura arc and vertical speed lines around the chassis.
  * **Hazard Blink**: During `hitCooldown > 0` after hitting a bumper or oil slick, the car pulses opacity (`0.68` alpha at `18 Hz`) and displays a crisp player name pill floating above the roof/jump arc.

### How the Car Runs (Physics & Speed Tiers — `src/shared/raceEngine.ts`)

Cars use **arcade auto-acceleration**—players focus on steering, braking, and Nitro timing rather than holding a gas button:

| State / Condition | Target Speed (Engine Units) | Display Speed (`speed * 0.36`) | Notes |
| :--- | :--- | :--- | :--- |
| **Braking (`brake = true`)** | `0` | `0 km/h` | Decelerates at `880 u/s²`; immediately cancels active Nitro |
| **Off-Road (`|x - roadCenter| >= halfW - 10`)** | `360` | `~130 km/h` | Grass/sand drag caps speed & slows steering (`vx ±270`) |
| **Normal On-Road Cruise** | `620` | `~223 km/h` | Accelerates automatically (`accel = 290 u/s²`) |
| **Slipstream Drafting** | `+65` (`685`) | `~247 km/h` | Active on-road when `35 < rivalGap < 210` and aligned (`|dx| < 48`) |
| **Nitro Active** | `860` | `~310 km/h` | Fires when `nitro >= 100` (starts at `65%`, charges `+22%/s`, drains `-62%/s`) |
| **Speed Boost Pad** | `930` | `~335 km/h` | Grants `1.6s` overdrive, snaps `speed >= 760`, adds `+25%` Nitro |
| **Oil Slick Hit** | `max(150, speed * 0.45)` | `45%` drop | Lateral skid impulse (`vx ±280`), `0.85s` hit cooldown |
| **Road Bumper Hit** | `0` (Full Stop) | `0 km/h` | Freezes throttle for `2.0s` (`stopTimer`), `2.85s` hit cooldown |

* **Steering & Guardrails**: Input `steer (-1..+1)` drives lateral velocity smoothly (`steerResponse = 14`) up to `±410 u/s` on-road (`±270 u/s` off-road). Car `x` is clamped at `±(roadHalfWidth + 8)`. Side-by-side car bumps (`|Δd| < 52`, `|Δx| < 44`) push both cars apart (`±155 vx`) with minimal momentum loss (`0.96x`).

### Behavior & Stunts Across Every Phase

1. **`WAITING`**: Grid positioned at `distance = 0`, P1 on left (`-44` or `-roadHalfWidth * 0.25`), P2 on right (`+44`). Idle cockpit view ready.
2. **`INTRO` (1.2s)**: Cars stationary on grid while camera pulls back `-210` units; both cockpit helmets turn toward each other (`lookToward`), and **P2 waves a gloved thumbs-up** (`👍 READY`).
3. **`COUNTDOWN` (`3 → 2 → 1 → GO`)**: Camera settles smoothly back into the player's chosen view (`cockpit`, `hood`, or `chase`); start poses settle cleanly to race stance.
4. **`RACING` (Active Duel + Mid-Race Stunts)**:
   * **Boost-Pad Launch Hop (`0.42s`)**: Crossing a green chevron pad triggers a `22px` parabolic hop (`sin(u * π) * 22`) and amplified body roll (`heading * 0.28`), lifting the horizon slightly in `cockpit`/`hood` views.
   * **Bumper Spin-Bounce (`0.65s`)**: Hitting a yellow/black road bumper freezes forward progress for `2.0s` and immediately launches a `28px` airborne **360° spin bounce** (`spinPhase 0 → 1`) during the first `0.65s` of impact (`stopTimer > 1.35`).
5. **`FINISHED` (Victory Celebration & 360° Flip Choreography)**:
   * Winner coasts past the finish arch up to `+580` units (`min(580, finishT * 200)`) while the runner-up coasts smoothly alongside behind (`-70` max lead offset).
   * **Phase A (`0.15s – 1.15s`) — Victory 360° Air Spin**: Winner launches `62px` high (`sin(u * π) * 62`) and completes a full `spinPhase = 0 → 1` horizontal 360° spin (`cos(spinPhase * 2π)` width compression reveals the car's **front grille and glowing white headlights** mid-turn when `cos < 0`!). Landing at `1.12s` triggers a second confetti wave + burst of spark particles.
   * **Phase B (`1.15s – 2.95s`) — Victory Zig-Zag Drift**: Car carves smooth celebratory S-curves (`±64px` or `0.38 * roadHalfWidth`) with matching `±0.13 rad` chassis roll.
   * **Phase C (`1.25s+`) — Driver Celebration Wave**: Driver stands slightly higher in the open cockpit and waves **both arms rhythmically overhead** (`celebrate` ramps `0 → 1` over `0.45s`), continuing into a gentle celebratory bounce cruise after `2.95s`.

---

## 3. How Controls Work (Mobile Touch & Desktop Keyboard)

### Mobile Auto-Landscape & Orientation Mapping (`src/components/GameView.tsx`)

Because phone racing is designed for **two-thumb landscape ergonomics**:
* `GameView` tracks viewport dimensions and automatically enters landscape mode when `window.innerHeight > window.innerWidth`:
  * Attempts native `screen.orientation.lock('landscape')` when supported.
  * Falls back seamlessly to a **CSS `rotate(90deg)` full-viewport wrapper** (`width: 100dvh, height: 100vw`) so players never get stuck in cramped portrait mode even in mobile browsers that block orientation lock.
* **Touch Coordinate Remapping (`getVisualSteerCoord`)**: When CSS `90deg` rotation is active, raw screen touches still report portrait `clientX / clientY`. `GameView` reads `clientY` as the visual horizontal axis (`visualX = clientY`, `visualWidth = window.innerHeight`) so left/right steering always matches what the player sees on screen.

### Touch Steering (Dual-Mode: Zone Tap + Tap-and-Drag)

A full-screen transparent touch layer covers `top-14 bottom-0` (leaving the top header bar and Camera button clickable) using Pointer Events (`touch-none`, multi-touch via `steerPointersRef` map):

1. **Tap-to-Steer Zones**: Touching the left half of the screen sets `steer = -1`; touching the right half sets `steer = +1`.
2. **Tap-and-Drag Steering**: Moving a finger horizontally **`>= 10px`** from its `anchorX` switches seamlessly to drag direction (`dx < 0 → -1`, `dx > 0 → +1`) and slides `anchorX` smoothly when reversing direction beyond `22px` (`anchorX = x ∓ 10`). This lets a player steer anywhere on the screen with tiny thumb swipes without lifting their finger.
3. **Pointer Safety**: Releasing a finger removes only its `pointerId`; `blur` or exiting `RACING` status automatically resets `steer = 0`, `brake = false`, `nitro = false`.

### Dedicated Action Buttons (Bottom-Right Ergonomics)

Placed cleanly in the bottom-right thumb cluster with `pointerCapture` + `stopPropagation` so pressing them never triggers steering:

* **`BRAKE` Button** (`right-[196px] sm:right-[212px] bottom-6`, `52×52px` circular):
  * Press and hold sets `brake = true` (illuminates crimson `#E11D48` with border glow, slows car at `880 u/s²`, lights up rear brake lights & cockpit `BRK` badge). Release restores auto-acceleration.
* **`NITRO` Button** (`right-28 sm:right-32 bottom-6`, `64×64px` circular with SVG progress ring):
  * Outer SVG ring fills smoothly from `0%` to `100%` (`#38BDF8` charging → glowing `#10B981` pulse when `100% READY` → `#F59E0B` flame glow while `BOOST` active).
  * Triggering sets `nitro = true` (stays latched server-side once `nitro >= 100` until empty or brake is pressed).

### Desktop Keyboard Bindings

| Action | Primary Keys | Alternate Keys | Behavior |
| :--- | :--- | :--- | :--- |
| **Steer Left** | `A` | `ArrowLeft` | Hold (`steer = -1`) |
| **Steer Right** | `D` | `ArrowRight` | Hold (`steer = +1`) |
| **Brake** | `S` | `ArrowDown` | Hold (`brake = true`, cuts Nitro) |
| **Activate Nitro** | `Space` | `W` / `ArrowUp` | Press when `nitro >= 100` |
| **Cycle Camera View** | `C` | `V` | Cycles `cockpit` → `chase` → `hood` |

### Input Sync & 60 FPS Client Smoothing

* Inputs are emitted **only on state change** (`steer`, `brake`, or `nitro` differs from last sent snapshot), keeping bandwidth minimal during `30 Hz` WebSocket / WebRTC P2P multiplayer.
* Between network snapshots, `RaceCanvas` runs **60 fps dead-reckoning interpolation**: extrapolating `distance += speed * dt` and `x += vx * dt`, applying exponential error correction (`1 - exp(-14 * dt)` if drift `<= 260`, hard-snap if `> 260`), and smoothing steering/heading/speed at `1 - exp(-16 * dt)`.

---

## 4. Quick Checklist for Building This in Another AI Studio Project

1. **Camera Projection**: Keep `Z_NEAR = 115`, `Z_FAR = 1650`, `horizonY = 0.39 * H` (`0.365 * H` for hood), and multiply curve offset by `2.1x` for arcade horizon feel.
2. **Three Camera Offsets**:
   * `cockpit`: `camDist = dist`, `camX = self.x`, render interior + live wing-mirror rival headlights + `2.6x` rotating wheel.
   * `hood`: `camDist = dist + 8`, `camX = self.x`, render low hood + compact speed cluster.
   * `chase`: `camDist = dist - 155`, `camX = 0.72 * self.x + 0.28 * roadCenter`, render `drawRearPerspectiveCar` at `1.15x` scale.
3. **Cinematography**: Add `±0.018 rad` world-only turn banking with `1.035x` zoom, a `1.2s` smoothstep `-210` intro pull-back with letterbox bars, and a `FINISHED` forced-chase orbit with `360°` spin jump (`spinPhase`), zig-zag drift, driver double-arm wave, fireworks, and confetti.
4. **Controls**: Use auto-acceleration + `CSS 90°` mobile landscape fallback with `clientY → visualX` touch remapping + dual zone-tap & `10px` sliding-anchor drag steering + separate `BRAKE` and `NITRO` ring buttons.
