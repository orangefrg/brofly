# Pine Bend graphics plan

**First playable milestone** — Fly the last 3 km into Pine Bend twice in the same crosswind, once dry and once in heavy rain. From the same chase view, watch a cloud shadow cross the fields, the grass bend behind the propeller, and the wheels throw separate fans of spray. The wet runway should reflect the sky the pilot sees. The dry runway should show its aggregate and tire wear.

Build this on the existing 20 km route, with both strips and both river crossings. Keep the external camera, the 120 Hz flight model and the [WebGPU renderer with WebGL 2 fallback](https://threejs.org/manual/pages/webgpurenderer). Work on the aircraft and water physics can start while the first approach takes shape.

**Art direction** — Judge photorealism at three distances. At wheel height, compare the size of asphalt grains, paint wear and contact shadows with airfield photographs. At treetop height, look for depth in the canopy, irregular banks and buildings that sit firmly on the ground. At cruise altitude, prioritize field scale, atmospheric depth and a stable snow line. Review these views in motion and in stills with exposure locked.

## Delivery order

| Stage | Playable result | Depends on | Engineering days |
|---|---|---|---:|
| 1. Baseline and settings | Four fixed presets, Auto and repeatable gameplay captures | Current build | 3–5 |
| 2. Wet approach | Synchronized weather, light, wet pavement, moving grass and wheel spray at Pine Bend | 1 | 6–10 |
| 3. Valley and peaks | Detailed ground, villages, trees, rocks, reflective snow and mountain mist across the route | 2 | 8–14 |
| 4. Sky and storms | Adjustable clouds, fog and ground mist, dense rain, lightning and thunder | 2 | 7–12 |
| 5. River and wet ground | Moving river, wind waves, still pools, runoff and local wetness | 2 | 8–14 |
| 6. Aircraft and airflow | Existing N62PB, animated rig, rain on the airframe, condensation and exhaust | 2, 4 and 5 | 5–9 |
| 7. Aircraft on water | Water forces, disturbed surface, wakes, spray and impact outcomes | Prototype in 1, integrate with 5 and 6 | 10–18 |
| 8. Night flight | Moonlit valley, village and approach lighting, working PAPI and aircraft lights | 3, 4 and 6 | 5–9 |
| 9. Qualification | Tuned Auto, device reports and matched visual comparisons | All stages | 5–9 |

**Planning estimate** — 9–15 engineering days to the wet approach and 57–100 for the full plan. These are rough effort ranges for one experienced engineer working from this build, with another 10–20 artist days in parallel if suitable models exist. Re-estimate after stage 2 and the first water-entry tests. These estimates overlap the graphics work in the [MVP plan](MVP-PLAN.md). They exclude a larger region, a second aircraft and high-fidelity structural damage.

## 1. Establish the baseline and controls · implemented

The original [90-second replay](benchmark.html) remains `pine-bend-v1`. The [recorded flights](src/capture.ts) use the playable landscape, aircraft rig, weather and physics under `pine-bend-flight-v1`. See the [fixed camera references and Mac results](BENCHMARK.md) and [instructions for repeating each shot](README.md#explore-the-graphics-benchmark).

| Reference view | What to preserve or improve |
|---|---|
| Mill Field, brakes held | Scale of the markings, shadows under the tires, hangar depth, grass at the verge, windsock response |
| Replay at 2 s and 38.55 s | Readable field boundaries and mountain layers, broken river highlights, varied banks and trees |
| Replay at 78 s and 80.5 s | Contact timing, separate wheel plumes, readable markings through glare, apron and runway surface differences |
| Practice approach, stall practice and a new river skim | Run the real simulation with recorded inputs. Compare wind, separation, wheel loads, water impulses and outcomes with the image. |

The [game](src/game.ts), [world](src/world.ts), [replay UI](src/main.ts) and [benchmark export](src/benchmark.ts) share [quality profiles](src/quality.ts). **Pause → Graphics** shows requested mode, effective profile, scale, backend and FPS. The saved mode is separate from weather and can be overridden by URL. Comparisons lock the preset.

### Quality presets

Stage 1 sets the pixel and shadow caps below and scales terrain resolution, field textures, mountain geometry, forest range and rain streaks. The last two columns describe the target appearance as the later stages land.

| Preset | Pixel cap / pixel ratio | Near shadow | Scene detail | Sky, water and effects |
|---|---|---|---|---|
| Low | 0.65 MP / 1× | 512² | Tree cards, short grass strip, small texture set | Layered clouds, height fog, sky reflections, contact waves, compact spray and rain |
| Balanced | 1.05 MP / 1.35× | 512² | Nearby 3D trees, grass clumps, detailed pavement | Moving cloud shadows, ripple normals, foam, beads and broader spray |
| High | 2.60 MP / 2× | 1,024² | Longer vegetation range, detailed buildings and plane | Reduced-resolution volumetric clouds, local reflections, visible rivulets and wake detail |
| Ultra | 4.15 MP / 2× | 2,048² | Longer stable shadows, dense foliage, finer surface textures | Extra cloud and mist samples, higher reflection resolution, finer droplets, foam and snow glints |

**Auto** is the default. The [preflight](src/graphics.ts) warms up on Low and samples 12–24 frames. The [controller](src/auto-quality.ts) picks a preset within a memory cap. It targets 30 fps with about 28 ms of work per frame using frame intervals, CPU submission times and GPU timings when available.

1. After about one second of sustained overload, reduce one expensive setting at a time. Start with 3D scale between 100% and 60% per axis. At the floor or when resolution barely helps, reduce distant trees and rain detail. Add reflection updates, cloud samples, shadow range and tile uploads as those features become available.
2. Restore one step after ten seconds of headroom. When refresh limits hide spare capacity, try a reversible increase and undo it on regression. Clear timing history after pause, resize or device recovery.
3. Prewarm live choices. Defer texture packs and other large reallocations to loading or restart. Keep the HUD sharp and preserve nearby obstacles, approach lights, cloud boundaries, visibility, water displacement and all physical forces at every level.

**Checks** — [Controller tests](tests/auto-quality.test.ts) exercise slow, fast, capped, interrupted and sparsely timed runs. [Replay tests](tests/replay.test.ts) check renderer replacement, seeks, warmup and export. The [headless water-entry test](tests/capture.test.ts) reproduces first contact and the current impact outcome. Both backends passed the fixed-size Mac comparison. See the [aircraft shortlist](#ready-made-components-to-evaluate) below.

## 2. Build the wet approach · implemented

- [Weather.sampleEnvironment](src/weather.ts) combines light, precipitation, humidity, visibility and surface water with the solver’s local wind. [Propwash and wing lift](src/aerodynamics.ts) feed a [short wake](src/wake.ts) that drifts with the wind and weakens with age and height. Grass, spray, mist and river ripples sample the trail.
- [Flight motion](src/flight-motion.ts) follows each 120 Hz step, including at 4× speed. The parked preview has its own clock. Pause freezes the scene. A backward seek rebuilds motion, camera, wake and tire history from the recording.
- [Clouds](src/clouds.ts) move over the fields. Sky, direct and ambient light, reflections, fog and exposure change continuously with rain. The playable scene uses filtered runway markings, softened tree edges and a rotating propeller disc. High and Ultra add multisampling.
- Both strips share the [pavement material](src/airport-pavement.ts), hangar details and animated windsocks. Water depth controls roughness and broken lamp reflections over paint, rubber and aggregate. The [verge](src/verge.ts) bends with local airflow. [Wheel spray](src/spray.ts) depends on load, speed, surface and water depth.
- The GPU draws [wind-driven rain streaks](src/rain.ts) in a moving volume ahead of the camera. The spray fans follow the lateral ejection seen in [NASA’s tire study](https://ntrs.nasa.gov/citations/19870015025). Visual references include [Cessna ground roll, figure 7](https://www.atsb.gov.au/investigations/ao-2025-002), a [Sydney landing photo](https://commons.wikimedia.org/wiki/File:Fiji_airlines_plane_landing_with_spray_from_wet_tarmac.jpg) and [Zurich touchdown footage](https://www.youtube.com/watch?v=5iAf2lVtcvU&t=16s). Use the larger aircraft as references for shape and timing. Scale the effect to the tourer’s tires and speed.

**Checks** — [Six landings](README.md#compare-the-wet-approach) cover both crosswind directions at 0%, 50% and 100% rain. [Spray tests](tests/wake.test.ts) verify 0, 1 and 4 mm of runway water, dry contact, independent wheel emission, drift and fade after liftoff. [Clock tests](tests/flight-motion.test.ts) cover preview and 4× flight. See the [wet braking tests](tests/wet-gear.test.ts) and [renderer results](BENCHMARK.md#stage-2). Physical phone measurements are still due before increasing density.

## 3. Extend the scene across the valley · implemented

The [seeded route](src/terrain.ts) retains the original 67,676 trees, 471 farm sites, 32 m terrain grid and runway clearances. The playable scenery uses the same placements and collision data at every quality level. The original scripted benchmark keeps its own appearance.

- [Fields](src/fields.ts) blend soil, crops, roads and river gravel with metre-scale surface detail. Road edges and normals agree across tiles. Moving cloud shade and [live shadows](src/valley-shadow.ts) follow the light. The [riverbanks](src/banks.ts) follow the waterline on the collision triangles, with wet edges, reeds, gravel and 3,075 solid rocks.
- [Villages](src/villages.ts) add 399 houses, 638 fence runs, 284 lamps and 67 tractors along existing lanes. Roofs, chimneys, fence rails, lamp arms and machinery share their dimensions with the collision model.
- [Trees](src/forest.ts) stream from [256 m tiles](src/scenery.ts) into fixed buffers. Nearby trunks and branches fade into simpler crowns and distant silhouettes. Low uses animated tree cards throughout. Gusts travel with the prevailing wind. Stems lean downwind, branches sway and leaves flutter independently. Rain darkens foliage, weighs down branches and shakes leaf tips.
- [Grass](src/verge.ts) uses curved ribbons close to the viewer and wider clumps farther out. Both layers follow terrain slopes, bend under local wind and propwash, and stay planted when tiles change. [Grass tests](tests/verge.test.ts) check density, culling, root positions and wake reset. The [stationary grove comparison](README.md#inspect-the-valley) isolates the motion in calm air and opposite crosswinds.
- The [mountain ring](src/alpine.ts) remains scenic. The original slope and elevation mask separates rock from snow. The sky and sun light the ridges, wet rock catches reflections, and filtered snow glints fade with distance. Mist drifts along the contours.

**Checks** — Inspect the runway at eye level, the fields from 300 m, a banked turn, a village and both crosswinds using the [recorded flights](README.md#inspect-the-valley). Tests cover [tile revisits and grounded plants](tests/scenery.test.ts), [field seams](tests/fields.test.ts), [obstacle geometry and clearances](tests/villages.test.ts), [ridge continuity](tests/alpine.test.ts) and [flight replay](tests/capture.test.ts). See the [desktop results and reference frames](BENCHMARK.md#stage-3). Sustained phone performance remains open.

## 4. Make weather visible from the ground and in flight · implemented

[Weather & assists](README.md#sky-and-storms) saves time, cloud cover and base, clear-air range, mist, humidity, rain and wind independently of the graphics preset. The menu shows cloud height, visibility and water depth for the nearer runway. The instruments sample the air at the aircraft. Linking clouds to rain lowers the deck and increases cover while preserving the manual settings.

- The [sky clock](src/daylight.ts) moves the sun and moon, shadows and reflections with flight time. The [cloud field](src/sky-field.ts) supplies density to the renderer and the local visibility probe. [Flight motion](src/flight-motion.ts) integrates wind separately at cloud base and near the ground, so wind changes preserve the positions of clouds, their shadows and wisps of mist.
- [Cloud rendering](src/cloud-volume.ts) uses two layers on Low and four on Balanced. High and Ultra integrate up to 20 and 32 samples per ray at one third and one half of the drawing dimensions, respectively. They reuse cloud samples after accounting for wind and camera motion. Seeks, camera cuts and rapid rolls discard history and double the sample budget for the first frame. [Reflections and shadows](src/clouds.ts) use filtered samples of the same field.
- [Ground mist](src/ground-mist.ts) follows a terrain grid with extra density in hollows, beside slopes and over the river. The renderer estimates extinction along the view. [Visibility](src/weather.ts) reports the distance to 5% contrast if conditions at the aircraft continued along the whole line of sight. Distant patches of denser fog can hide a landmark sooner.
- [Rain](src/rain.ts) combines near and middle-distance streaks with distant curtains. Camera motion affects streak length and angle. [Impacts](src/rain-impacts.ts) follow world velocity and exclude sheltered areas. The landing beam picks out drops, spray and wet pavement. The [scripted benchmark](src/alpine.ts) retains its original rain.
- [Storms](src/storm.ts) start above 70% rain and stop at or below that threshold. A seeded pulse lights the clouds, terrain, water and aircraft. [Thunder](src/audio.ts) follows the [National Weather Service timing reference](https://www.weather.gov/safety/lightning-science-overview). Pause freezes the timeline. Mute silences thunder. The reduced-flash setting suppresses illumination in both the game and recorded flights.

**Checks** — [Recorded flights](README.md#fly-through-the-weather) cover cloud entry, a climb above the deck, a descent into mist and matching approaches at 70%, 71% and 100% rain. Tests cover [wind changes and immersion](tests/sky.test.ts), [lighting and fog through 80% rain](tests/weather.test.ts), [streaks and impacts](tests/rain.test.ts), [storm timing](tests/storm.test.ts) and [replay settings](tests/replay.test.ts). See the [desktop results and reference frames](BENCHMARK.md#stage-4). Full airfield lighting and approach indicators remain in stage 8.

## 5. Separate the river, still water and thin films · implemented

- [Terrain](src/terrain.ts) exposes the triangulated bed and the solid surface under the tires. [Water](src/water.ts) returns the body, mean depth, displaced height, normal and fluid velocity. The river keeps its flat mean level. A prescribed 950 m³/s flows toward Pine Bend along the local channel tangent. Sections spaced 8 m apart account for width, depth and slower banks. The meadow pond has zero imposed current.
- Eight seeded wave trains respond to local wind, upwind fetch up to 256 m and depth. Overlapping groups keep phases continuous as winds change. The local relation is `(ω − k·U)² = g |k| tanh(|k| h)` for wave vector `k`, current `U` and depth `h`. See [finite-depth wave theory](https://uhslc.soest.hawaii.edu/ocn620/notes/surface-waves-1.html) and [waves on a current](https://swanmodel.sourceforge.io/online_doc/swantech/node33.html).
- The [near mesh](src/water-mesh.ts) samples a 32 m square at 0.5 m spacing. It shares the 120 Hz contact model, rain impulses and [aircraft wake](src/wake.ts) on every preset. The edge fades to the distant mean plane. The [shader](src/river.ts) uses signed depth for the shoreline and absorption, carries foam and streaks around piers and adds fine ripples, sky reflections and glints. High and Ultra reflect nearby scenery and the aircraft over visible water at 33% and 50% per axis.
- [Ground film](src/film.ts) starts both strips at the selected steady depth. A virtual crown feeds gutters and drains while low spots hold still water. Grass, soil and rock have distinct drainage and infiltration rates. This approximates storage and runoff using local slopes and rates. [Pavement](src/airport-pavement.ts), [tires](src/gear.ts), [spray](src/spray.ts) and [instruments](src/game.ts) use the local depth. Set `sim.film.uniform = true` before stepping to reproduce the original braking tests.

**Checks** — A [floating marker](tests/water.test.ts) follows 28 km of bends through both crossings. The calm pond stays flat. Measured periods at two depths and in flowing water agree within 4%. [Wheel probes](tests/water-mesh.test.ts) show at most 1.071 mm of height error against a 20 mm target. [Drying tests](tests/film.test.ts) check shrinking pools and independent tire grip. See the [water replays](README.md#inspect-the-water) and [two-way renderer comparisons](BENCHMARK.md#stage-5).

## 6. Show airflow and rain on the N62PB · implemented with the existing plane

**Aircraft decision** — Keep the [procedural N62PB](src/aircraft.ts), including its 11 m wing, fixed-pitch propeller, retractable gear and orange and navy livery. The Blender exterior is deferred. No external aircraft files ship with the game.

- **Rig** — The control surfaces follow the actuators. The inner gear doors open early, the outer covers follow the sleeves, and each tire follows its own axle, compression and spin. The rig has named light, exhaust, vortex and moving drip points. The parked engine now comes to rest after fuel exhaustion in light wind. Airborne windmilling is unchanged.
- **Wet skin** — [Directional wetness](src/airframe-rain.ts) accumulates with local rain and dries with airspeed and humidity. Surface orientation and shelter under the wing roots limit exposure. Low shows a sheen and drips. Balanced adds fixed beads. High and Ultra add streaks driven by gravity, aircraft rotation, airflow and propwash. Beads and streaks fade with viewing distance. Droplets leave the moving flap and aileron edges.
- **Airflow** — [Condensation](src/airflow.ts) depends on local speed, lift per unit area, panel deflection, humidity and separation at each of the twelve wing sections. Tip trails break up as lift falls. The optional training view also shows flow over the tail. Engine power controls smoke from both exhausts. Fuel cutoff stops emission even with the shaft still turning.
- **Spray** — [Wheel fans](src/spray.ts) scale with contact load and displaced film volume, including free rolling. The same pool draws separate sheets where the propeller and wings disturb wet pavement, grass, soil or open water. Larger droplets carry momentum longer than mist. The effects are visual approximations. Water contact forces remain in stage 7.

**Checks** — The [rig tests](tests/aircraft.test.ts) check pivot travel, steering, tire contact, suspension and propeller phase. Tests also cover [drying across a renderer change](tests/airframe-rain.test.ts), [stall asymmetry and exhaust cutoff](tests/airflow.test.ts), [spray with and without wheel contact](tests/wake.test.ts) and [recorded inputs](tests/capture.test.ts). Compare the [inspection flights](README.md#inspect-the-aircraft-and-airflow) with the [desktop results](BENCHMARK.md#stage-6).

## 7. Couple the airplane to the water

**Water interaction decision** — Model skimming, spray, drag and ditching for the wheeled N62PB. A brief skim can lead back to flight. A ditching ends the flight with a distinct outcome, and a severe impact counts as a crash. Floatplanes, water taxi and water takeoffs are outside this plan.

The [simulation](src/simulation.ts) still ends on the first probe crossing the displaced free surface. [Gear](src/gear.ts) already restricts spring reactions and tire grip to solid surfaces. Replace the water crash trigger with the entry model below.

1. Sweep the actual gear and simplified watertight airframe sections through the moving surface each fixed step. Resolve crossing time and submerged volume. Use point velocity including rotation relative to the local fluid. Only solid terrain or riverbed can supply a tire spring reaction or brake grip.
2. Apply buoyancy at the displaced volume center, drag against relative motion, planing lift and transient water-entry loads at the wetted parts. Integrate forces and moments with aerodynamics. Substep violent entries if convergence tests require it. Separate a glancing touch from engine immersion, asymmetric wing strikes, ditching and destructive impact. A water stop cannot score a runway arrival.
3. Transfer the reaction impulse into a bounded local water grid for the wake, with absorbing outer edges, current, damping and shoreline boundaries. Feed the disturbed surface back into subsequent contacts. Use spray, ripples and foam for finer detail. [Chentanez and Müller](https://matthias-research.github.io/pages/publications/hfFluid.pdf) offer a reference for combining a surface grid with particles.
4. Let the wake and splash finish briefly after a terminal impact. Freeze the recorded outcome, allow immediate retry and clear all water history on reset.

**Pass** — Test hydrostatic balance, drag direction, equal and opposite impulse, calm-water decay, a single wheel touching, gear-up and gear-down entries, one low wing, a crest versus a trough, and transition to the bank. Re-run at half the physics step to check convergence. Compare pitch, deceleration and stopping trends with [NACA model ditching investigations](https://ntrs.nasa.gov/citations/19930092335). Record discrepancies. The reduced model approximates breaking water and impact loads. Exact N62PB performance remains unverified without aircraft-specific data.

## 8. Fly the same route at night

- Add moonlight, a star field attenuated by cloud, slow exposure adaptation and restrained bloom. Retain dark areas between villages. Place varied warm windows, streetlights, intersections and pools of light along village roads. Batch distant lights and reserve dynamic illumination for nearby surfaces.
- Upgrade both airfields' edge, threshold, end and approach lights with directional visibility, fog attenuation, wet reflections and day/night intensity. Add landing and taxi beams, red and green position lights, a white tail light, strobes and a beacon. Keep their timing and visibility consistent from all cameras.
- Add four-light precision approach path indicators (PAPI). Share the runway approach geometry with [guidance](src/guidance.ts), including Pine Bend's existing approximately 3° path and 165 m aim offset. Calibrate the virtual pilot eye to the guidance datum. Calculate the indication from that eye, independent of the orbit camera. Follow the [FAA light patterns](https://www.faa.gov/air_traffic/publications/media/AIM_Basic_w_Chg_1_and_2_dtd_1-22-26_FINAL.pdf#page=112).

**Pass** — Fly high, slightly high, on path, slightly low and low. The four lights progress from all white through two white and two red to all red. Zoom and orbit without changing the indication. Repeat in clear moonlight, overcast and a storm. Check terrain occlusion, readable lamp colors and reflections that disappear on dry ground.

## 9. Qualify the complete route

- **Correctness.** Run `npm test` and `npm run build`. Extend the [terrain](tests/terrain.test.ts), [weather](tests/weather.test.ts), [ground effect](tests/ground-effect.test.ts), [trip](tests/trip.test.ts) and [benchmark](tests/benchmark.test.ts) suites. Replay identical commands at 30, 60 and 120 Hz display rates and at 4× where allowed. Match fuel, contact order, forces and outcomes across presets and Auto changes. Keep end positions within 1 m on the same engine.
- **Fixed comparison.** Capture dry daylight, wet dusk and a 100% rain night approach, a river skim and a humid stall. Include low camera sweeps, cloud entry, terrain seams and touchdown. Keep the original replay separate. Use four seconds of warmup for the 90-second comparison, both run orders and equal drawing dimensions. Save JSON, matching frames and short motion clips. Record actual backend and any feature fallback.
- **Sustained Auto.** Run a full flight and a 15-minute looping approach on iPhone 17 Pro Safari, Pixel 10 Chrome and M1 Pro Safari and Edge. Exercise WebGPU where available and force WebGL 2. Check cold load, thermals, memory growth, repeated retries, pause, resize and device loss. Record frame intervals, simulation time, CPU submission, graphics changes and asset memory estimates.
- **Release gate.** Apply [the existing frame criteria](src/stats.ts) to every target in Auto. Every rolling five seconds must average at least 30 fps, with p95 frame interval at most 34 ms and no lost simulation time. Report p99 and investigate each hitch over 100 ms. A failure at Low requires optimization. Report Ultra results separately. Review screenshots and motion for glints that flicker, ghosting, cloud seams, missing contacts and unreadable lights.

## Ready-made components to evaluate

These are research leads. The low-wing single was inspected in Blender and set aside. If revisiting an exterior, compare it with the current N62PB at closest orbit and normal chase distances on both renderers.

| Area | First trial | Decision |
|---|---|---|
| Aircraft, first choice | [Low Wing Retractable Single](https://3dassets.dev/assets/aircraft-fleet-and-airfield-low-wing-single-10e05d5a) lists a 10.86 m span, retractable tricycle gear and named pivots. CC0, about 20,100 triangles. | Align the +Z nose and ground origin to N62PB, adapt the propeller and check wheel locations. Add spoilers if absent. The flat materials need a detailed paint and panel pass. |
| Aircraft, alternate | [Piper PA-28 by INGSOC1984](https://sketchfab.com/3d-models/piper-pa-28-cherokee-general-aviation-aircraft-0c65c2677bbc463787905434544f035f) lists about 5,900 triangles and CC Attribution. | Lower geometry cost, with extra work to replace the wheel fairings and three-blade propeller and rig retractable gear. Keep N62PB’s identity and dynamics with either exterior. |
| Scenery | Try Poly Haven's [Asphalt 04](https://polyhaven.com/a/asphalt_04), [Sparse Grass](https://polyhaven.com/a/sparse_grass), [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock) and [Pine Tree 01](https://polyhaven.com/a/pine_tree_01) under its [CC0 asset license](https://polyhaven.com/license). | Bake compact material sets, tree cards and wind weights in Blender. Check scale, tiling and texture memory at runway height and from above. |
| Sky | Prototype daylight with [Three.js SkyMesh](https://threejs.org/docs/pages/SkyMesh.html). Study [Eanpa Sky](https://github.com/SkyeShark/Eanpa-Sky) for cloud shadows, storms and lower-cost cloud rendering. | Use the existing Three.js r188 installation. Eanpa's demo uses a patched r186. Require wind in two dimensions, an altitude in meters, cloud penetration and a tested fallback before adopting code. |
| Water | The [river shader](src/river.ts) uses two overlapping phases of flow as in Three.js `objects/Water2Mesh.js` and the Three.js planar reflector. | Keep flow, timing, displacement and wake state in the simulator. Limit the extra pass to nearby visible reaches on High and Ultra. The [skim runs](BENCHMARK.md#stage-5) measure complete presets. |
| Asset delivery | Use [GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html) for local GLB files and [KTX2Loader](https://threejs.org/docs/pages/KTX2Loader.html) for compressed textures. | Keep Blender sources separate from shipped files. Record source, author, license, redistribution rights, edits and credits for each asset. Package decoders locally and check that a missing optional model falls back cleanly. |
