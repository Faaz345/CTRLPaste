# Refactor: genuine volumetric CSS 3D world

## Root-cause diagnosis
The perspective plumbing is **already correct** and does NOT need replacing:
- `.world-viewport` sets `perspective: 1200px` (world-canvas.tsx:298)
- A tilt wrapper applies `rotateX(46deg)` + `preserve-3d` (world-canvas.tsx:344-351)
- The world plane carries `preserve-3d` + `scale3d` so Z scales with zoom (world-canvas.tsx:352-354, 288)

The failure is entirely in the **object layer**: every object except the house is a flat sprite that gets **counter-rotated `rotateX(-TILT_DEG)` to face the camera** = billboarding. Even the house counter-rotates (`rotateX(-(tilt-16)) rotateZ(-26)`) to a shallow lean instead of sitting in the world.

**The rule that fixes everything:** a volumetric object must sit flat on the ground plane and build its height along the plane's local **+Z (translateZ)**. The world's `rotateX(46°)` is then what reveals its walls/roof. Any `rotateX(-tilt)` on an object cancels the world tilt = billboard. So: **remove all counter-rotation from world objects; build them as +Z solids.**

## Approach
Keep the camera/tilt/plane architecture. Rewrite only how objects are built. Introduce one shared primitive — a `<Box3D>` helper (6 faces via translateZ/rotateX/rotateY under preserve-3d) — and compose every object from boxes. No sprite+counter-rotate anywhere.

## Changes

### 1. `components/ctrlpaste/box3d.tsx` (NEW) — shared volumetric primitives
- `Box3D({ w, d, h, faces })` — a cuboid: bottom at z=0, rising +z to h. Renders top + 4 sides (bottom face omitted, never seen). Per-face gradients so one side catches light, opposite is shaded → free directional lighting. Faces built with the same face-math already proven in `houseFaces`.
- `Pyramid3D` / roof helper — 4 triangular slopes meeting at an apex (real hip/gable roof), reused by house roofs and tree canopies.
- All faces get a thin dark edge for the toy-model outline in the reference.

### 2. `components/ctrlpaste/hub-building.tsx` — real building on a plinth
- Replace `Hub3DHouse`'s counter-rotation. The solid sits flat on the plane: `translateZ` up from z=0, **no `rotateX(-tilt)`, no yaw** — the world tilt reveals it.
- Compose: **grass plinth** (short wide `Box3D`, cylinder-ish via border-radius, green top + darker rim = the island in the reference) → **walls** `Box3D` (windows/door on the front +y face, lit from one side) → **pitched roof** (Pyramid3D) → **chimney + ridge flag** as small boxes. Windows glow via box-shadow.
- Contact shadow: a blurred dark ellipse laid **flat on the plane at z=0** (no counter-rotation) so it sits under the house like the reference.
- The name/status label keeps its `rotateX(-tiltDeg)` billboard — that is correct for UI text (must face the reader), and is the ONLY thing allowed to counter-rotate.
- Flat (2D) mode path unchanged.

### 3. `components/ctrlpaste/world-decor.tsx` (NEW) — volumetric trees/rocks/clouds
Move decoration rendering out of world-canvas into typed components, each a +Z solid with **no billboarding**:
- **Tree**: `Box3D`/cylinder trunk rising +z, then 1–3 stacked foliage volumes (rounded `Box3D`s or a `Pyramid3D` cone for pines) at the top. Real depth; the tilt shows the canopy from the front-top.
- **Rock/stone**: a squat multi-face `Box3D` with irregular clip-paths per face → faceted boulder with depth, sitting on the ground.
- **Bush**: 2–3 small overlapping foliage boxes at low z.
- **Pond**: stays **flat on the plane** (z=0) — water lying flat is physically correct, not a billboard. Keep as-is.
- **Clouds**: replace the single billboarded sprite with **3 offset puff volumes at different translateZ** (e.g. z=240/300/360) so they occupy real 3D space and parallax against each other and the world. No counter-rotation.

### 4. `components/ctrlpaste/world-canvas.tsx`
- Replace the inline decoration/cloud `.map` sprite blocks with the new `<Tree>`, `<Rock>`, `<Bush>`, `<Pond>`, `<Cloud3D>` components.
- Delete the `stands`/`rotateX(-TILT_DEG)` billboard logic for decorations and clouds.
- Keep `TILT_DEG` (single source of truth) but bump to ~52° so walls read more like Crossy Road (tunable). Pass it to objects only so they know world scale, NOT to counter-rotate.
- **Do NOT touch** birds/particles now (per your instruction) — but stop billboarding is moot for them; leave them until the core world is signed off.

### 5. `app/globals.css`
- Remove the flat `.decoration-*` sprite rules and the billboard-oriented `.cloud`/`.world-cloud` shadow sprite (superseded by real geometry). Keep `.decoration-pond` (flat water).
- Add `.contact-shadow` (flat blurred ellipse) and any shared face-edge vars.
- Keep `.low-power` fallbacks; ensure low-power still hides the heavier volumes (already gated by `world3d` being off on low-power).

## Non-goals this pass (your instruction)
Birds, particles, transfer-flight polish, aurora — untouched until the core 3D world is approved.

## Verification
`npm run build` + `npm run dev`, toggle the 3D button (`Box` icon), confirm at the real camera: houses sit on grass islands and rise straight up with visible walls+roof+depth+lit/shadowed sides+glowing windows; trees have trunks + volumetric canopies; rocks have faceted depth; clouds are layered puffs at different depths; nothing flips to face the camera when panning/zooming (the billboard tell). Compare against `Reference Images/Frontend Design.png`.
