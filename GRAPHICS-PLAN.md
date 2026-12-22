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
| 6. Aircraft and airflow | Finished exterior, animated rig, rain on the airframe, condensation and exhaust | Start art in 1, integrate with 2 and 4 | 5–9 |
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

## 3. Extend the scene across the valley

Keep the seeded [terrain and obstacle layout](src/terrain.ts). The current playable route contains 67,676 trees and 471 farm structures. Group instances by tile, stream ahead with bounded uploads, and fade between detailed nearby geometry, simplified meshes and distant silhouettes. Preserve the 32 m collision grid and runway clearances. Give new solid props matching collision shapes.

- Separate soil, crop, road and shore masks from the directional shadows baked into [the field atlas](src/landscape.ts). Blend real-scale color, normal and roughness maps with broad variation. Break up repetitive river edges with gravel, exposed rock, reeds and wet lines. Add fences, farm equipment, village houses and lamps along existing roads. Keep the runway approaches clear.
- Give near trees trunks and branching crowns. Anchor grass roots and tree bases, bend stems and branches at different rates, and vary leaf flutter per instance. Rain darkens leaves, adds droop and small impact motions. Propwash moves grass behind a stationary plane. A low pass produces a traveling disturbance and gradual recovery. Use [instanced vertex animation](https://developer.nvidia.com/gpugems/gpugems3/part-iii-rendering/chapter-16-vegetation-procedural-animation-and-shading-crysis) and update the matching shadow shapes.
- Retain the slope and elevation snow mask in [alpine.ts](src/alpine.ts). Remove baked sunset lighting and haze. Add textured rock, broad snow highlights and fine, filtered sun glints that fade with distance. Rain makes exposed rocks glossy in patches. Anchor drifting mist to ridge contours. Keep the distant mountain ring scenic until the region includes flyable terrain there.

**Pass** — Inspect the runway at eye level, fields from 300 m and the ridge in a banked turn. No seams, hovering props, flickering snow, synchronized tree motion or disappearing obstacles. Repeat with the wind reversed and after flying back over the same tiles.

## 4. Make weather visible from the ground and in flight

Keep weather controls independent of graphics quality. Save them with the scenario and show the resulting visibility and surface state in the pause menu.

| Control | Proposed behavior |
|---|---|
| Time of day | Day, dusk and night shortcuts plus a starting hour. Move sun, moon, shadows and reflections together. |
| Cloud cover and base | 0–100% cover and base altitude in feet above mean sea level, with height above the selected strip alongside. Move the cloud field with wind at cloud altitude. |
| Fog | Set clear-air visibility in km. Combine extinction with rain and cloud immersion, and use the same contrast model for the instruments. |
| Ground mist | Independent density and layer depth above local terrain. Collect in hollows, along the river and against slopes. Let wind pull wisps across the runway. |
| Rain and wind | Retain the existing 0–100% rain control, wind direction, speed, gusts and turbulence. Offer linked storm conditions for a coherent overcast while retaining manual controls. |
| Humidity | Derive a default from weather and expose an advanced override for testing wing vapor in dry and humid air. |

Use one world-space cloud density field for the view from below, inside and above the deck, its shadows and the loss of visibility. Approximate it with layers and in-cloud fog on Low. On High and Ultra, sample the volume along view rays at reduced resolution, reuse previous frames and reject stale samples during fast rolls. Blend smoothly into terrain and mountain mist.

Extend the [nearby rain streaks](src/rain.ts) with middle-distance droplets, distant rain curtains and surface impacts. Account for camera orbit in streak appearance and use world velocity for impacts. At 100%, include backlit drops and spray in landing lights. Maintain the apparent density on Low with cheaper layers. Avoid drawing through roofs or the airframe. Preserve the scripted benchmark’s [original rain lines](src/alpine.ts).

For rain **above 70%**, schedule seeded storm flashes and distance-delayed thunder in [audio.ts](src/audio.ts), day or night. Illuminate clouds, terrain, water and the aircraft from the same flash. Respect mute, pause and a reduced-flash option. Use the [National Weather Service timing reference](https://www.weather.gov/safety/lightning-science-overview) for the delay.

**Pass** — Climb through a low cloud deck, then descend into valley mist. Change wind direction without teleporting clouds or shadows. Check 0%, 70%, 71% and 100% rain. At or below 70% no new thunder events start. Verify shadow, reflection and fog transitions through 80% rain.

## 5. Separate the river, still water and thin films

The current [river mesh](src/landscape.ts) is a flat strip with scrolling normals. [Terrain](src/terrain.ts) clamps the bed to a constant water level for surface queries. Split the solid bed, open water and wet-ground film into separate queries. Keep the existing flat mean level for the first route and explicitly prescribe downstream flow. A later drainage model can supply a varying level.

1. **River.** Build a flow map from the channel tangent, width, cross-section and a chosen discharge. Slow the flow near banks. Advect streaks, foam and eddies around bends and bridge piers. Use the triangulated bed to position the shoreline, tint shallows and attenuate waves near dry land. Add angle-dependent sky reflections, sun and moon glint and depth-dependent absorption. Limit expensive local reflections to visible water.
2. **Wind waves.** Share a seeded water query returning body ID, bed depth, surface height, normal and water velocity at a position and time. Drive a small set of wave components with local wind, unobstructed upwind distance and depth. For locally uniform flow, use `(ω − k·U)² = g |k| tanh(|k| h)`, with wave vector `k`, current `U` and depth `h`. Preserve continuous phase across tiles and wind changes. See [finite-depth wave theory](https://uhslc.soest.hawaii.edu/ocn620/notes/surface-waves-1.html) and [waves on a current](https://swanmodel.sourceforge.io/online_doc/swantech/node33.html).
3. **Contact surface.** Use identical long waves and local wake state for the near mesh and the 120 Hz solver. Apply rain and propwash impulses to the local surface independently of the number of rendered particles. A low pass can ruffle the surface without creating a hull wake. Subdivide near the aircraft, simplify distant geometry and reserve the finest ripples, raindrop rings and foam detail for shading. Keep the physics independent of GPU readback.
4. **Ponds and puddles.** Any pond has zero imposed current and settles flat in calm, dry conditions. Wind, rain and nearby aircraft can disturb it. Treat shallow puddles as stationary pools within the ground film. Confine moving runoff to gradients and drains.
5. **Wet land.** Initialize each strip from the existing steady rain depth. Add deterministic accumulation, drainage, infiltration, drying and shallow channels. Supply a drainage slope for the level pavement. Feed the same local depth to tire grip, aquaplaning, spray, reflections and the weather readout. Keep a uniform-depth test mode to reproduce today's braking distances. Wet grass, soil and rocks shed and retain water differently.

**Pass** — Track a floating marker around each bend and verify a calm test pond has no drift. Compare wave periods at two depths against the formula. Target agreement within 2 cm between near-mesh and sampled contact height at the wheels. Check that stopping rain leaves shrinking puddles and that each tire regains dry grip as its patch of pavement dries.

## 6. Finish the airplane and its effects

**Aircraft decision** — Keep the fictional N62PB and its flight model. Adapt a suitable licensed exterior in Blender to match the aircraft’s 11 m span, fixed-pitch propeller, retractable tricycle gear and orange and navy livery. Compare it with [the existing model](src/aircraft.ts) at the closest orbit and normal chase distances. Retain the procedural plane as a loading fallback and a reference for pivot placement.

- In Blender, align the center of gravity, +Y up and −Z forward in the exported scene. Match the wheels, belly, nose and wingtip contact probes. Separate flaps, ailerons, spoilers, elevator, rudder, propeller, gear doors, steering and suspension. Add named points for lights, exhaust, wingtip vortices and trailing-edge drips. Drive animation from actual actuator positions, RPM, tire angles and compression.
- Author paint, panel seams, glazing, seals, rubber and exposed metal. Map rain exposure, sheltered areas and runoff directions across the skin. Accumulate beads at rest, pull them downhill under gravity, streak them aft under local airflow and shed drops from trailing edges. Fade to a wet sheen at distance. Let the fuselage dry after leaving rain.
- Use lift, local speed, separation and deflection from the twelve wing sections to place short-lived condensation near tips, flaps and heavily loaded surfaces in humid conditions. Break up trails as flow separates near stall. Offer distinct optional training streamlines for dry-air stall and control-surface inspection. Emit subtle exhaust smoke at the outlets, scaled by combustion and power, then disperse it with propwash and wind.
- Emit wheel spray from displaced film volume using tire width, contact load, depth and ground speed, including free-rolling wheels. Add separate propwash and wing-driven sheets of water on wet pavement, grass, soil and open water. Pool particles, retain larger droplets on ballistic paths and drift fine mist with the air.

**Pass** — Cycle every moving part, steer, compress the gear, stop the engine and orbit in rain. Verify the tires meet the pavement, the beads stay on the skin and the exhaust ends at fuel cutoff. Compare a dry stall, a humid asymmetric stall, a wet takeoff and a low pass with no wheel contact.

## 7. Couple the airplane to the water

**Water interaction decision** — Model skimming, spray, drag and ditching for the wheeled N62PB. A brief skim can lead back to flight. A ditching ends the flight with a distinct outcome, and a severe impact counts as a crash. Floatplanes, water taxi and water takeoffs are outside this plan.

The current [simulation](src/simulation.ts) ends on the first water probe, while [gear](src/gear.ts) can already have applied a solid reaction at the free surface. Change both paths together.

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

These are research leads. No external model has been imported or inspected in Blender. Compare each candidate against the baseline on both renderers before adopting it.

| Area | First trial | Decision |
|---|---|---|
| Aircraft, first choice | [Low Wing Retractable Single](https://3dassets.dev/assets/aircraft-fleet-and-airfield-low-wing-single-10e05d5a) lists a 10.86 m span, retractable tricycle gear and named pivots. CC0, about 20,100 triangles. | Align the +Z nose and ground origin to N62PB, adapt the propeller and check wheel locations. Add spoilers if absent. The flat materials need a detailed paint and panel pass. |
| Aircraft, alternate | [Piper PA-28 by INGSOC1984](https://sketchfab.com/3d-models/piper-pa-28-cherokee-general-aviation-aircraft-0c65c2677bbc463787905434544f035f) lists about 5,900 triangles and CC Attribution. | Lower geometry cost, with extra work to replace the wheel fairings and three-blade propeller and rig retractable gear. Keep N62PB’s identity and dynamics with either exterior. |
| Scenery | Try Poly Haven's [Asphalt 04](https://polyhaven.com/a/asphalt_04), [Sparse Grass](https://polyhaven.com/a/sparse_grass), [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock) and [Pine Tree 01](https://polyhaven.com/a/pine_tree_01) under its [CC0 asset license](https://polyhaven.com/license). | Bake compact material sets, tree cards and wind weights in Blender. Check scale, tiling and texture memory at runway height and from above. |
| Sky | Prototype daylight with [Three.js SkyMesh](https://threejs.org/docs/pages/SkyMesh.html). Study [Eanpa Sky](https://github.com/SkyeShark/Eanpa-Sky) for cloud shadows, storms and lower-cost cloud rendering. | Use the existing Three.js r188 installation. Eanpa's demo uses a patched r186. Require wind in two dimensions, an altitude in meters, cloud penetration and a tested fallback before adopting code. |
| Water | Compare the installed Three.js `objects/Water2Mesh.js` flow map and reflection code against the current river shader. | Borrow the useful shading techniques. Keep timing, curved flow, displaced geometry, forces and wakes under simulator control. Profile the extra reflection pass over the valley. |
| Asset delivery | Use [GLTFLoader](https://threejs.org/docs/pages/GLTFLoader.html) for local GLB files and [KTX2Loader](https://threejs.org/docs/pages/KTX2Loader.html) for compressed textures. | Keep Blender sources separate from shipped files. Record source, author, license, redistribution rights, edits and credits for each asset. Package decoders locally and check that a missing optional model falls back cleanly. |
