# Browser flight simulator · MVP plan

**The first flight** takes about 8–10 minutes. Start on the runway at Mill Field, fly over patchwork farms, cross a low shoulder of the foothills and follow the river to Pine Bend, 20 km away. A line of snowy peaks stays on the horizon. Finish by bringing the plane to a stop. Retry the approach in seconds, or choose another strip and carry on with the fuel left in the tank.

**Progress.** The [playable build](README.md) covers the milestone 2 trip and parts of milestone 4. Flight physics v2 uses six sections per wing, rigid-body rotation, wheel loads, optional assists and high-altitude stall and spin practice. Wind presets include terrain lift, sink, gusts and a microburst on final. A separate rain slider controls visibility and grip, including per-wheel dynamic aquaplaning. Both strips share a steady water depth. The [separate replay](benchmark.html) preserves the milestone 1 renderer test. The wider world, moving rain cells, drainage, spray, changing light, nonstandard temperatures and device qualification remain open.

**Verification.** The automated trip uses the on-screen guidance and normalized controls to fly 20 km and stop on the destination runway. Results match at 30, 60 and 120 Hz and with time compression. Browser checks covered takeoff, the practice landing, both renderers and phone-sized layouts. Physical phone controls, sustained frame rates and a full manual flight on every target remain open.

**Three decisions shape the build**

- Prove the wet approach on the iPhone 17 Pro, Pixel 10 and 32 GB M1 Pro MacBook Pro before scaling up the scenery. Use sustained 30 fps on each as the release threshold.
- Make the player fly a complete short trip early. Keep auto-trim and coordinated turns on by default, with immediate manual rudder authority and genuine stalls.
- Use one fictional plane and a repeatable region. Spend the art budget on the external view, terrain depth and the final few hundred meters of flight.

## What the player experiences

| Distance along the example leg | What the player does | What makes the world feel real |
|---|---|---|
| 0–2 km | Release the brake, add throttle, steer, rotate and retract the gear after liftoff. | The propeller note rises as the aircraft accelerates. Suspension unloads and the shadow separates from the wheels. |
| 2–7 km | Climb over fields toward the saddle. Use a bend in the river to line up. | Trees, barns and hedges give a sense of speed. Thermals are stronger over sunlit fields than over water. |
| 7–12 km | Cross a low ridge or follow the longer valley route. | In a breeze across the ridge, rising air on one side gives way to sinking air on the other. Reversing the wind reverses the effect. |
| 12–17 km | Begin descent, slow down and extend gear and flaps. | A shower can obscure the strip while sun still catches the peaks. A windsock shows the local crosswind. |
| 17–20 km | Align, flare, touch down, deploy spoilers and brake. | Wheel contact, wet braking, spray, sound and the landing report all reflect the same touchdown. A go-around stays possible. |

**First run.** Start lined up with the engine running, in clear morning light and a mild breeze. Show a bearing, distance and one contextual hint at a time. Let the player fly anywhere. Crossing a checkpoint is never required. Score a trip when the aircraft stops inside the destination strip on intact gear. Report diversions and survivable mishaps separately. Offer the same leg in a breezy afternoon, a passing shower at dusk, or a clear night. Allow custom time, weather, fuel and seed.

**Visual direction.** In [Salmon Run](https://salmon.petergostev.chatgpt.site/), the moving highlights on the water and haze behind the subject give the scene depth. [−34°](https://imperatoranton.github.io/severny-les/minus-34.html) uses light scattered through precipitation to convey visibility. Apply those ideas at flying scale. Give the player a glinting river to navigate by, clouds casting moving shadows across fields, and a wet runway that catches approaching lights. Keep the center of the view clear.

## Build order and estimates

Assume one experienced full-time browser graphics and gameplay engineer, access to all three devices and part-time help with 3D art and audio. These are engineering effort ranges. Asset creation, device access and performance surprises can change elapsed time. Re-estimate after the first two milestones.

| Milestone | Engineering days | Playable result or decision to make before continuing |
|---|---:|---|
| 1. Prove the hardest view | 5–8 | Run a repeatable 90-second approach over fields, trees and water to a wet runway at dusk, with a representative detailed aircraft, camera orbit and terrain tile change. Compare WebGPU with forced WebGL 2 at identical settings. Verify automatic fallback, image quality and frame times on all targets. Establish a viable minimum visual tier. |
| 2. Fly the first trip | 10–15 | Two fixed strips, a simple heightfield, wind, flight and wheel physics, all controls, assists, fuel, chase camera, basic landing outcomes, HUD and immediate retry. Complete a full calm flight on touch and mouse. This is the first playable build. |
| 3. Generate the region | 8–12 | Replace the fixed layout with seeded terrain, drainage, fields, tree belts, connected strips and streaming. Freeze a good seed for the first route. Validate strip placement and approach clearance over 100 seeds. |
| 4. Connect weather and aircraft | 8–12 | Add moving rain, gusts, ridge and thermal lift, sink, changing light and temperature, night aids and wet surfaces. Finish stall, fuel, crosswind, ground handling and impact tuning. Pass the physical comparisons below. |
| 5. Finish the look and feel | 10–15 | Integrate final art, sound, camera tuning, quality adaptation, scenario setup and landing report. Compare matching shots on every tier. Give first-time players the trip without coaching. |
| 6. Qualify and ship | 5–8 | Run flight replays, long device tests, failure cases, cold starts and pause/resume checks on the production build. Deliver a versioned static web build, source, asset credits, seed list, test fixtures and device results. |

**Total estimate** is 46–70 engineering days, roughly 9–14 full-time weeks before contingency. The first playable trip should take 15–23 engineering days. Start the airplane model and material work in week one so milestone 1 tests representative costs. Reserve a separate art allowance of roughly 10–20 artist days if suitable source assets are available.

**Next checks.** Fly the route using a mouse and two thumbs on the target devices, including an interrupted approach and a go-around. Record sustained frame times and review any slow sections before increasing scenery density. Compare stopping distance and lateral drift on dry and wet approaches in the same crosswind.

## Flying with two thumbs or a mouse

| Action | Desktop | Phone in landscape |
|---|---|---|
| Ailerons and elevator | Left-drag from a floating center. Pull back to pitch up. Release to center. | Spring-centered right thumbstick with a visible center and travel limit. |
| Throttle and rudder | W/S, wheel or onscreen throttle. A/D or a draggable rudder bar. | Left thumb moves vertically for persistent throttle and horizontally for spring-centered rudder. Separate dead zones prevent throttle drift while steering. |
| Flaps, spoilers, gear and brakes | Clickable controls plus F / Shift-F, B, G and hold Space to brake. | Large buttons cycle flap detents and toggle spoilers and gear. Pull below the idle detent to brake while retaining left-right steering. Release to idle. |
| Third-person camera | Right-drag to orbit, Shift-wheel to zoom, C to recenter. | Drag unused scenery, pinch there to zoom and tap recenter. Stick touches keep their assignment. |

Use one normalized input frame for all devices. Add a soft response curve near center, sensitivity and pitch inversion. Capture each pointer for its entire gesture. On interruption, neutralize spring axes, keep throttle latched and pause on lost focus. Keep critical controls inside screen safe areas.

**Assistance.** Auto-trim slowly relieves sustained elevator effort during stable flight. Limit trim rate and authority, freeze it near stall and during flare, and let pilot input take priority. Coordinate turns with bounded rudder assistance that yields immediately to manual input and fades back in on release. Use rudder for nosewheel steering at low speed. Provide a stall warning and buffet while preserving the actual loss of lift and recovery.

**View and instruments.** Smooth the chase camera with a damped spring, partial horizon stabilization and terrain clearance. Allow distance, height and orbit adjustment. Keep the runway visible above the nose during flare. Show indicated airspeed, bank, altitude, climb rate, bearing, distance, power, RPM, fuel and configuration. Emphasize height above ground, sink rate and gear state on final. Put temperature and wind in the weather readout. Display actual gear lock and flap position during transit. Explain the cause of a failed landing and offer a stable pre-approach restart with restored weather and fuel.

## Flight model

Keep **N62PB**, the fictional four-seat light tourer with one naturally aspirated piston engine, a fixed-pitch propeller, retractable tricycle gear, flaps and symmetric spoilers. Adapt the exterior model in Blender to match the existing flight model and contact points. All numbers here are game targets for this design.

| Parameter | Initial value and reason |
|---|---|
| Weight | 930 kg including people and payload before fuel, plus 120 kg usable fuel. Full mass is 1,050 kg, or 99.1% of a 1,060 kg maximum takeoff weight. |
| Wing | 16 m² area. Target peak lift coefficients of 1.6 clean and 2.1 at full flaps. At full fuel these imply roughly 50 and 43.5 kt indicated at a 1 g stall under reference conditions. |
| Engine and cruise | Start at 180 hp and tune for 110 kt cruise and about 24 kg/h fuel flow there. Show fuel in percent and estimated endurance, with a low-fuel warning. |

1. **Integrate forces and moments.** Run a six-degree-of-freedom rigid body at a fixed 120 Hz with SI units and quaternion orientation. Subtract local three-dimensional wind from ground velocity. Compute angle of attack, sideslip, dynamic pressure, lift, drag, side force, rate damping and control moments. Use smooth coefficient curves through and beyond the stall. Add a modest near-ground reduction in induced drag. [NASA’s lift equation](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/lift-equation/) supplies the reference calculation.
2. **Let RPM emerge.** Compute engine torque from throttle, RPM and density. Use a propeller table for thrust and resisting torque versus RPM and forward airflow, including static thrust and windmilling. Integrate shaft inertia. The engine can spin up during the takeoff roll at constant throttle. Drive prop blur and engine audio from the same RPM. See the [FAA explanation of fixed-pitch behavior](https://www.faa.gov/sites/faa.gov/files/regulations_policies/handbooks_manuals/aviation/airplane_handbook/13_afh_ch12.pdf#page=8).
3. **Spend real fuel.** Integrate idle and power-dependent flow, update mass every step and place the tank near the center of gravity. At zero, cut combustion torque and allow a glide. A 20 km cruise-only comparison takes 5.9 minutes and burns about 2.36 kg, just 2% of a full tank. Keep realistic burn. Make starting fuel selectable, carry fuel between legs and offer refueling at rest.
4. **Model moving surfaces.** Rate-limit all actuators. Flaps at 0°, 15° and 30° change lift, drag and pitching moment. Spoilers reduce lift and add drag in flight and on rollout. Extended gear adds drag. Only locked gear supports the plane. Prevent retraction under load. Drive visible hinges, sounds and status from the physical states.

### Contact and landing outcomes

Sample three spring-damper wheels with steering, lateral grip, rolling resistance and brakes. Sweep belly, wingtip and nose probes between steps against the same terrain and runway surface used by the renderer. Include simplified solid obstacles and water. Compute each point's velocity before impact, including rotation, relative to the surface normal. Consider load, bank, nose angle and sideways speed. Preserve the worst contact across bounces.

| Controlled test on level pavement | Expected result |
|---|---|
| Gear locked, 1 m/s downward | Normal touchdown and steerable rollout |
| Gear locked, 3 m/s | Hard landing warning, possible bounce, gear intact |
| Gear locked, 5 m/s | Overloaded gear collapses, engine cuts and the aircraft slides to a stop |
| Gear up or unlocked, shallow 1 m/s contact | Belly landing, engine cuts and scraping slide. Report a survivable mishap. |
| Brief wheel skim on open water | Apply drag and spray at the contact point. Allow flight to continue if the aircraft clears the surface intact. |
| Ditching without a destructive impact | End the flight with a ditching report and retry option. Floatplane operations are outside scope. |
| 9 m/s normal impact on land, severe nose or wing strike, or destructive water impact | Game over with a specific cause and a retry option |

These cases calibrate the fictional aircraft. Tune the boundaries with recorded landings. Check slopes, asymmetric touchdown, repeated bounces and high horizontal speed independently. Skip structural breakup and detailed damage simulation.

## Procedural geography and weather

Generate a **64 × 64 km region per seed**. Build a coarse elevation grid with a broad plain, rolling foothills and high ridges. Resolve drainage basins, trace downstream flow, carve riverbeds and reserve floodplains. Align irregular field parcels, lanes, windbreaks and farm buildings with slope and water. Use height and exposure to blend rock and snow at the peaks. Give the edge a distant scenery skirt, an early turn-back cue and a return option.

Select dry, low-slope sites for at least six strips. Target 18–22 km to each nearest neighbor, with a connected network of short legs. Orient runways for terrain and prevailing wind. Grade and blend 900–1,200 m strips, clear vegetation, add markings, lights and windsocks. Reserve a 3° approach corridor at each end, exclude trees and buildings from it, then check it again with all obstacles in place. Reject blocked sites or repair the layout deterministically. For the first trip, select a pair with a low crossing and an easier valley option.

Create one time-varying weather field, sampled by the aircraft, visuals, instruments and surface model at the same world coordinates.

| Driver | Physical response and visible cue |
|---|---|
| Wind and relief | Combine background wind, altitude variation and spatially smooth gusts. Use wind across the terrain slope to produce updrafts on the windward side and downdrafts on the lee side. Limit their strength and fade them with height. Add valley channeling. Windsocks, trees and rain lean consistently. |
| Sun, land and water | Heat dry fields more than water during daylight. Add gradual thermal lift and compensating sink, weakened by cloud and night. Let cool, humid river valleys collect morning mist. |
| Rain cells | Advect patches of cloud and precipitation with the wind. Increase haze, local downdrafts, rain sound, spray and accumulated runway wetness. Reduce wheel grip and let the ground dry gradually. |
| Clock and temperature | Start at a chosen hour and advance continuously. Change sky, exposure, shadows, aircraft lights and runway lights together. Calculate local air temperature from elevation, daylight and weather, then derive air density from pressure and temperature. Hot or high departures lose engine power and climb performance. |

Use the [National Weather Service description of thermal and mountain turbulence](https://www.weather.gov/source/zhu/ZHU_Training_Page/turbulence_stuff/turbulence/turbulence.htm) as qualitative guidance. Keep the model bounded and reproducible. Weather presets set initial conditions, so flying out of a rain cell changes both the view and the forces.

## Browser architecture and graphics

Stages 1 and 2 of the [graphics plan](GRAPHICS-PLAN.md) are implemented. **Pause → Graphics** offers Auto and four fixed presets. The [benchmark](BENCHMARK.md) preserves the original scripted run and includes the river skim, stationary propwash and [six crosswind landings](README.md#compare-the-wet-approach). Check the wet approach on phones before increasing scenery density.

- **Runtime.** Use TypeScript and Vite, [Three.js WebGPURenderer](https://threejs.org/manual/pages/webgpurenderer) with WebGPU preferred and automatic WebGL 2 fallback, Web Audio and a native-resolution HTML overlay. Run on HTTPS or localhost. Package for static hosting. Save preferences and the last scenario locally. Keep simulation modules independent of the renderer.
- **Backend parity.** Keep common materials and custom shaders in Three.js node materials and TSL. Keep the same terrain, weather, controls and camera path on both backends. Any later WebGPU compute acceleration must have a working fallback. Inspect the initialized backend and surface failures. Rebuild on a fresh canvas after a device loss, invalidate the active benchmark and offer a retry.
- **Timing.** Feed timestamped commands to fixed steps and interpolate the two most recent states for display. Use [browser frame timestamps](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame). Pause on backgrounding, discard stale wall time on resume and stop for recovery after a long interruption. Never slow flight or reduce contact accuracy to raise FPS.
- **Streaming.** Precompute region data in a worker. Generate finer tiles and vegetation ahead of the aircraft, upload within a per-frame budget and evict distant resources. Use camera-relative GPU coordinates, stitched terrain levels and blended transitions. Keep collision heights and runway geometry available independently of visible detail. Reuse buffers and warm shaders before releasing the brakes.
- **Aircraft and scenery.** Author or license a detailed exterior with separate wheel, gear, surface and propeller pivots. Use [glTF](https://threejs.org/docs/pages/GLTFLoader.html) and [KTX2 textures](https://threejs.org/docs/pages/KTX2Loader.html). Combine measured-scale materials, broad field variation and close ground detail. Instance trees and buildings. Keep a license manifest. Review the plane at close orbit before investing in distant detail.
- **Atmosphere.** Prioritize plausible exposure, sky color, distance haze, directional light, aircraft contact shadow, cloud shadows and sun glint. Use flowing river normals, wetness-dependent roughness and local rain streaks. Richer tiers add longer shadows, denser canopy, finer cloud lighting and reflections. Keep visible weather and approach lighting on every tier.

### Sustained 30 fps release gate

**Benchmark protocol.** Run a short preview comparison to verify both paths, then replay the same 90 seconds separately on WebGPU and forced WebGL 2. Test both run orders. Lock preset, render dimensions and camera for both passes. Exclude initialization and warmup, cancel on hidden tabs or viewport changes, and export the raw frame intervals and actual backend with the summary. If only WebGL 2 initializes, report just that measurement. Browser frame intervals include CPU work, display cadence and GPU stalls. They do not measure GPU execution time in isolation. Compare matched frames as well as timing. Re-enable adaptive quality for the subsequent sustained tests.

| Physical device | Browsers and checks |
|---|---|
| iPhone 17 Pro | Safari, landscape, safe areas, two-thumb flight, pinch, interruption and thermal test |
| Pixel 10 | Chrome, landscape, simultaneous control inputs, orientation recovery and thermal test |
| MacBook Pro, M1 Pro, 32 GB | Safari and Edge on the built-in display, mouse and trackpad, resizing, full screen and richer graphics |

**Automatic quality.** Start conservatively after a short preflight calibration. Target a frame cost below 28 ms to leave headroom within 33.3 ms. Measure actual frame intervals, CPU work and GPU timing where available. Under sustained pressure for about a second, step down 3D render scale, shadow distance, cloud samples, reflections and distant foliage. Start with 60–100% of a capped render width and height. If resolution changes do little, reduce scene submissions and tile uploads. Restore one step after ten seconds of headroom. Where refresh limits conceal spare capacity, try a reversible step and roll back on regression. Protect HUD sharpness, runway visibility, local obstacles, weather forces and flight updates. See [MDN’s WebGL performance guidance](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices).

**Measure on real hardware.** Record browser and OS versions, viewport, pixel scale, power mode, frame intervals, tier changes, simulation cost and dropped time. Warm up before the player gains control. Run the complete trip and loop the 90-second rainy approach for 15 minutes without reloading. Include camera turns, tile boundaries and touchdown. Repeat in clear daylight and at night. Test cold load separately.

**Pass criteria.** Require at least 30 rendered frames per second averaged over every rolling five-second foreground window, a 95th-percentile frame interval at or below 34 ms and no simulation time loss. Report the 99th percentile and investigate every hitch over 100 ms. A browser can still delay an individual frame. A run below the floor at minimum detail fails qualification on that device. Optimize and repeat before claiming support.

**Visual review.** Compare the same camera and seed at runway height, 300 m above farmland and in the wet dusk flare on every device. Require recognizable field scale, a stable horizon, coherent shadows and rain, no cracks or distracting detail jumps, and a readable runway at the intended visibility. Judge both stills and motion. The art goal is photorealism, with richer detail on desktop. Confirm the minimum acceptable look during milestone 1.

## Release checklist

- [ ] Replay identical inputs at 30, 60 and 120 Hz display cadences. Match fuel, stall and landing outcomes, with position within 1 m on the same engine after a scripted leg. Record the scenario seed, time, weather, aircraft setup and inputs for every regression.
- [ ] At full fuel, reproduce both target stall speeds within 2 kt. At 25% fuel the aircraft is 90 kg lighter and stalls more slowly. Verify stall recovery, manual sideslip against the assist, a longer full-weight takeoff and a power-off glide.
- [ ] At the reference cruise setting, spend about 4 kg in ten minutes. At equal indicated airspeed, a steady headwind reduces ground speed. Raising temperature at the same airport reduces climb. Reverse ridge wind and confirm lift and sink swap sides.
- [ ] On the same approach, verify flap lift, spoiler lift loss, gear drag, a longer wet stop and every impact outcome. Check that quality changes never move the runway or alter contact timing.
- [ ] Validate the generated regions for spacing, connectivity, downhill rivers, clear approaches and matching collision heights. Cross tile seams at low altitude and revisit the same strip without memory growth.
- [ ] Complete the route on every target. On phones, steer and brake together in a crosswind while retaining elevator authority. Verify all controls without a keyboard, no camera gesture stealing a stick and no hidden gear state. Aim for at least four of five new players to stop safely within three tries on the calm route.
- [ ] Archive device traces and matched screenshots with the build. Confirm that a new player can retry, change weather and start another leg without a page reload.

**Scope boundary.** Ship one aircraft, one landscape family with multiple seeds and the complete takeoff-to-stop loop. Leave a cockpit, live weather feeds, global terrain, multiplayer, engine maintenance, icing and structural destruction for later.
