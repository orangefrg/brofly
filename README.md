# Pine Bend

[Fly the 20 km route](http://127.0.0.1:4173/) from Mill Field to Pine Bend in a single-engine tourer. The two strips face north, with a low ridge and two river crossings between them. A flight takes about eight minutes. For a shorter session, open **Pause → Practice approach** to start 3 km out with the gear down. The [graphics benchmark](http://127.0.0.1:4173/benchmark.html) includes a scripted replay and recorded flights, including [the same landing in dry weather and rain](#compare-the-wet-approach).

## Graphics settings

Press **P → Graphics** to see the current renderer, preset, resolution, scale, FPS and adjustments. Choose **Auto** (default), **Low**, **Balanced**, **High** or **Ultra**. Changes take effect on resume and preserve your flight. The browser saves the choice separately from weather. **Export JSON** records the active settings, preflight samples and adjustments since the renderer loaded.

Auto samples a warmed Low scene and caps the initial preset according to available memory and input device. It aims for 30 FPS with a 28 ms work budget. After sustained overload, it reduces 3D resolution in 10% steps down to 60% per axis. If that helps little or reaches the floor, it trims distant trees, rain streaks and spray particles. After ten seconds of headroom it tries restoring one step and reverts if performance drops. The instruments remain sharp and the simulation stays at 120 Hz.

Fixed presets keep resolution and detail locked for a given viewport. Use `?quality=auto`, `low`, `balanced`, `high` or `ultra` to override the saved mode on load. Add `&backend=webgl` to force WebGL 2.

## Try the new flight model

- **Rain** — tap the wind display or open **Pause → Weather & assists**. Move **Rain** to preview visibility and runway water depth. Try **Practice approach** at 0%, 50% and 100% with the same wind. Compare **Landing roll** in **Flight data** after each stop. Rain works with every wind preset, defaults to off and is saved locally.
- **Aquaplaning** — at high groundspeed in standing water, a wheel can lose braking and steering grip even with the brakes released. During rollout, use spoilers and ease off the brakes while the warning is active. **Water lift** shows the fraction of each wheel’s load supported by water. **Distance aquaplaning** includes takeoff and landing, while **Landing roll** starts at touchdown.
- **Flight data** — pause with **P** and open **Flight data**. Compare altitude above sea level, air density, outside temperature, indicated and true airspeed, engine output, fuel flow and fuel per 100 km. Consumption uses the current groundspeed, so a headwind increases it. Compare a normal cruise with **Practice stalls & spins** at 2,250 m using the same throttle and a steady wind.
- **Landing gear** — watch each leg compress on touchdown and extend at liftoff. Heavy braking can lock the main wheels while the nosewheel keeps rolling. If **Skid** lights up, ease off the brakes to regain grip. Look behind the plane for tire marks on the runway. **Flight data** shows current and peak travel, wheel RPM, longitudinal slip and distance traveled during sustained skids.
- **Stalls and spins** — choose **Pause → Practice stalls & spins**. Select **Idle** and hold ↓. Watch the angle of attack and six bars on each wing. Amber means near stall, red means stalled. Taller red bars indicate more separation. To try a spin, add **A** or **D** as the warning appears and keep pulling. You can also use the stick and drag the throttle sideways.
- **Recovery in this game** — leave power at idle, center the ailerons and use the rudder shown by the spin prompt. Ease off the pull in a positive stall or the push in a negative stall. As rotation stops, center the rudder, roll upright and pull out gently. The camera stops following rapid heading changes during a spin.
- **Wind** — click the wind readout to adjust the direction, speed and assists. **Steady** defaults to 3 kt from 360°. **Gusts** shifts the wind over the whole aircraft. **Turbulence** adds smaller eddies that can load each wing differently. Both sliders start at zero, work with any preset and are saved locally. **Valley winds** adds thermal lift over fields, sink over water and terrain-driven lift and downdrafts. For **Microburst**, choose **Practice approach**. Expect a changing headwind, strong sink and a tailwind near 1.5 km from the runway. The signed m/s readout measures vertical air movement. The vertical-speed instrument measures the airplane’s climb or descent over the ground.
- **Manual flight** — tap **Assisted** above the stick or press **H** to switch off auto-trim, wing leveling, heading corrections and coordinated turns. Centering the stick returns the control surfaces to neutral. The plane can still pitch as airspeed and angle of attack change. Tap **Manual** or press **H** again to restore assistance. The weather and assist settings persist locally.
- **Trim** — open **Trims** above the throttle and adjust pitch, roll or yaw while flying. Tap the signed percentage to center one axis or use **Reset all**. A nonzero pitch setting suspends automatic flight-path corrections, roll trim suspends leveling and yaw trim suspends turn coordination. The stick and pedals keep full control travel. Trim resets on a new flight.
- **Inverted flight** — in high-altitude practice, roll through 90° and push to generate negative lift relative to the wing. Upright assist corrections fade to zero by 90° bank. A negative angle of attack can stall the wing if you push too far. The rudder cue follows yaw relative to the airplane.
- **Flap retraction** — on a steady practice approach, press **Shift+F** to retract one stage. Watch the nose and vertical speed drop initially. With assists enabled, auto-trim then adjusts to the reduced lift. The first-flight steps below assume steady wind and assists on.

## Your first flight

1. Select **Full power**. At **55 kt**, press the down arrow for about **one second**, or pull gently on the stick. Release as the nose rises. Keep full power for the climb. Use **Clean up** when prompted to retract the gear and flaps.
2. At **1,200 ft**, select **Cruise** for 65% power. Stay on heading 360°. Use small banks toward the orange bearing marker if you drift. **4× time** speeds up the simulation on safe segments and switches off before critical phases.
3. At about **7 km** remaining, use **Configure**. This selects gear down, 30° flaps and 43% power. Neutral stick now gives a shallow descent. Aim for **60–70 kt**, with the runway straight ahead. Make brief pitch corrections if the guide says high or low. The main altitude readout switches to height above ground on approach.
4. At **7 ft**, select **Idle**. At **3 ft**, tap back lightly for about half a second. Expect a little float as the wings approach the runway. Deploy spoilers and brake once the tires have grip. Both touchdown and the stop must be on the pavement at Pine Bend.
5. If the stall warning appears during a pull, ease the stick forward to reduce angle of attack. A failed landing gives the reason and offers a fresh start. The game pauses when you leave the tab.

## Controls

| Action | Mouse and keyboard | Touch |
|---|---|---|
| Pitch and bank | Left-drag anywhere on the scenery or use the arrows. ↓ raises the nose. Tap for fine adjustments. Hold to reach full travel or use Shift for immediate full input. | Move the right stick. Pull down to raise the nose. |
| Power | W / S, scroll, or drag the power lever. 1 selects full and 0 idle. | Slide the left power lever up or down. |
| Rudder and ground steering | Tap A / D for small corrections, hold for 1.5 s for full travel or press Shift + A / D for an immediate full command. | Drag sideways on the power control. |
| Pitch, roll and yaw trim | Hold Ctrl or T with ↑ / ↓ for pitch, ← / → for roll or A / D for yaw. Tap for a 1% step or hold to repeat. Use T if system shortcuts intercept Ctrl. | Open Trims and drag the corresponding slider. |
| Center all trim | X | Tap Reset all. |
| Flaps, gear and spoilers | F cycles 0° / 15° / 30°, Shift F reverses, G toggles gear, B toggles spoilers. | Tap the corresponding buttons. |
| Brakes | Hold Space or the Brake button. | Hold Brake or pull the power lever below idle. |
| Camera | Right-drag, Shift-scroll, C to recenter | Drag outside the controls, pinch, tap the camera to recenter. |
| Toggle flight assists | H or click the mode above the stick | Tap Assisted or Manual above the stick. |
| Pause, help and settings | P, Esc or ? | Tap pause or help. |

Sound starts muted. Flight options include pitch reversal, stick sensitivity and fuel on restart. The plane starts with a full tank and 15° flaps. Choose 1% fuel to try a power-off glide partway through the trip.

## Rain and braking

The [wet runway test](tests/wet-gear.test.ts) starts at 30 m/s groundspeed (58 kt) with a 1 m/s descent, still air, full fuel, idle power, full brakes and spoilers selected. The measured distances are specific to this simulated aircraft. The visibility estimate uses the distance at which the scene fog leaves 5% contrast.

| Rain | Visibility | Water on pavement | Landing roll |
|---|---|---|---|
| Off | 10.5 km | Dry | 125 m |
| 50% | 3.5 km | 1.0 mm | 175 m |
| 100% | 1.2 km | 4.0 mm | 295 m |

Both strips immediately take on the selected water depth. Grass loses grip in rain, with dynamic aquaplaning confined to pavement. The model starts building water lift above 2.54 mm, based on the [FAA discussion of dynamic hydroplaning](https://www.faa.gov/sites/faa.gov/files/regulations_policies/handbooks_manuals/aviation/airplane_handbook/10_afh_ch9.pdf#page=37). It interpolates between [NASA’s spin-up and spin-down speeds](https://ntrs.nasa.gov/api/citations/19830019708/downloads/19830019708.pdf#page=9) using each wheel’s rotation. The assumed tire pressures are 30 psi for the mains and 36 psi for the nose. At full water lift only displacement drag remains at that wheel. Partial lift, friction and drag are tuned approximations. Local puddles, gradual drainage and heat effects from prolonged skids remain out of scope.

## Scope of this build

- The [simulation](src/simulation.ts) integrates six degrees of freedom at 120 Hz. It updates body rates from moments and inertia, integrates orientation as a quaternion and applies each wheel’s load at its contact point. The full tank adds 120 kg to 930 kg dry loaded mass.
- The engine responds to throttle with a 0.25 s time constant. The difference between shaft torque and propeller load accelerates the engine and fixed-pitch propeller together. Their combined inertia is set to 1.5 kg·m². The prop spins clockwise from the pilot’s seat. Reaction torque tends to roll the aircraft left. Gyroscopic precession adds right yaw during a pull and pitches the nose down during right yaw. The [propulsion tests](tests/propulsion.test.ts) check both effects, spool time and local propwash.
- The [dry standard atmosphere](src/atmosphere.ts) uses height above sea level for temperature and density, following the [standard atmosphere model](https://www.grc.nasa.gov/www/K-12/BGP/atmosmet.html). The naturally aspirated engine uses the [SFTE full-throttle density correction](https://society-of-flight-test-engineers.github.io/quarto-handbook/10-reciprocating-engines.html) at fixed RPM. Part throttle uses the same fractional loss as an approximation. Mixture is automatic. In the [cruise test](tests/altitude.test.ts), at 65% throttle in still air, the plane settles at 107 kt true and 11.7 kg/100 km near 370 m, versus 98 kt and 9.1 kg/100 km near 3,000 m. These figures exclude the climb.
- Each [gear leg](src/gear.ts) has 160 mm of spring travel, rebound damping and a progressive stop. A hard secondary strike can damage the aircraft even after the mains touch down. Braking and cornering share each tire’s grip, which falls beyond peak slip as in [NASA tire tests](https://ntrs.nasa.gov/citations/19720016364). Grip, inertia and spring constants are tuned for this fictional airplane. The [gear tests](tests/gear.test.ts) cover static hold, hard impacts, asymmetric loads, wheel lock, recovery and dry pavement versus grass.
- [Aerodynamics](src/aerodynamics.ts) models six strips per wing, three per horizontal stabilizer and three up the vertical fin. Each strip samples the [wind field](src/weather.ts) at its own position and accounts for aircraft rotation, propwash and flow separation over time. The horizontal tail also sees downwash from both wings, with more influence from the nearer wing. The [vertical tail](tests/vertical-tail.test.ts) has one rigid rudder with 28° of travel each way. A gust can stall part of the tail independently of the main wing stall warning.
- Propwash follows actual thrust, airspeed and air density. It reaches the wing roots, the inner part of each flap and the tail. The lower fin gets a stronger stream than the tip. Throttle changes reach these surfaces as the propeller speeds up or slows down.
- The spiraling slipstream carries air to the right above the propeller shaft. Each fin strip and the rudder sample this sideways flow, which pushes the tail right and yaws the nose left even at zero angle of attack. P-factor adds a separate yaw moment at positive angle of attack. In manual flight, use right rudder at high power and low speed. Assists apply that correction through the rudder alone until you use the pedals or set yaw trim.
- Each side has one rigid flap, aileron and elevator. Each panel samples the air and applies lift and drag at its moving center. The panel takes up the trailing quarter of the chord, so the solver subtracts that area from the fixed strips. Each wing bar shows the worse airflow condition of the fixed strip and its hinged panel. The [shared hinge settings](src/control-surfaces.ts) give the raised aileron 22° of travel and the lowered one 15°. The [surface tests](tests/control-surfaces.test.ts) check local gusts, control response, pitch damping and propwash across the tail.
- Ground effect uses each wing section’s height over terrain, water or pavement. The reduction in induced drag follows the height-to-span examples in the [FAA Pilot’s Handbook of Aeronautical Knowledge](https://www.faa.gov/sites/faa.gov/files/2022-03/pilot_handbook.pdf#page=110). Lift and tail downwash changes are tuned approximations for this aircraft. The [ground-effect tests](tests/ground-effect.test.ts) check banked wings, stalls and float at fixed control positions.
- With assists on, releasing the stick lets trim settle toward a power-dependent flight path through the air. Pitch input freezes trim and full stick reaches the stops. Aileron or rudder input cancels wing leveling, manual rudder overrides coordination, and corrections fade near stall. Shortcuts operate the same controls as the pilot.
- This fictional aircraft uses tuned aerodynamic curves and an approximate propeller wake. Stall and spin behavior has not been validated against flight-test data. The weather is a repeatable local model. Lighting stays at dusk. The wider world, moving rain cells, nonstandard temperatures and night flying remain in the [MVP plan](MVP-PLAN.md).
- The seeded valley uses the same terrain and collision data at all quality levels. Wheel, fuselage, nose and wingtip probes distinguish normal and hard landings, gear collapse, belly landings, water, obstacle and severe impacts.
- The playable view prefers WebGPU, with [forced WebGL 2](http://127.0.0.1:4173/?backend=webgl) available. Sustained 30 fps and physical two-thumb controls still need qualification on the target phones.
- [Trip tests](tests/trip.test.ts) fly from rest to a full stop by following the same cues as the player at 30, 60 and 120 Hz, in accelerated time and with different reactions, stick travel and fuel. [Wing tests](tests/aerodynamics.test.ts) check stall progression, reattachment, peak lift and roll damping reversal. [Spin tests](tests/spins.test.ts) distinguish an accelerating spiral from sustained autorotation and fly recoveries with assists on and off. [Wind tests](tests/wind-flight.test.ts) cover one-wing gusts and a microburst crossing. [Dynamics tests](tests/dynamics.test.ts) cover controls, power loss and impact outcomes. [Handling tests](tests/handling.test.ts) cover manual dives, flap retraction, inverted flight, roll-out and negative stall cues.

## Run locally

Use Node.js 24 and npm. From this folder run the following commands for a production comparison.

```sh
npm ci
npm test
npm run build
npm run preview -- --host 127.0.0.1
```

Open the address printed by Vite, normally [localhost on port 4173](http://127.0.0.1:4173/). For development use `npm run dev`. The production site is the contents of `dist/`. All fonts, meshes, shaders and textures run locally. For a phone test, serve the build at the root of an HTTPS origin trusted by the phone. A laptop's plain HTTP LAN address can prevent [WebGPU initialization](https://developer.mozilla.org/en-US/docs/Web/API/WebGPU_API).

## Explore the graphics benchmark

Open [the replay](http://127.0.0.1:4173/benchmark.html) to benchmark the original 90-second wet approach. Choose a scene under **Pine Bend** to switch to a [recorded flight](src/capture.ts). These use the same flight model, aircraft and terrain as the game, with fixed inputs and weather. See the [baseline results](BENCHMARK.md).

| Reference | Duration | What to check |
|---|---:|---|
| [Scripted approach](http://127.0.0.1:4173/benchmark.html?quality=balanced&at=2) | 90 s | Fields at 2 s, river at 38.55 s, touchdown at 78 s and rollout at 80.5 s |
| [Mill Field](http://127.0.0.1:4173/benchmark.html?scene=departure&quality=balanced&at=reference) | 8 s | At 2 s the brakes are held and all three wheels carry load |
| [Wet landing](http://127.0.0.1:4173/benchmark.html?scene=approach&quality=balanced&at=reference) | 120 s | Rollout at 101 s with 4 mm of runway water |
| [Stall and recovery](http://127.0.0.1:4173/benchmark.html?scene=stall&quality=balanced&at=reference) | 12 s | Asymmetric wing separation at 7 s |
| [River skim](http://127.0.0.1:4173/benchmark.html?scene=skim&quality=balanced&at=reference) | 5 s | Tick 586, one step before the right wheel touches water |
| [Propwash on grass](http://127.0.0.1:4173/benchmark.html?scene=verge&quality=balanced&at=reference) | 8 s | Watch the verge behind the parked plane as power rises at 1.5 s and falls at 5 s |
| Crosswind from the east · [Dry](http://127.0.0.1:4173/benchmark.html?scene=east-0&quality=balanced&at=reference) · [50%](http://127.0.0.1:4173/benchmark.html?scene=east-50&quality=balanced&at=reference) · [100%](http://127.0.0.1:4173/benchmark.html?scene=east-100&quality=balanced&at=reference) | 120 s | Left main touches first |
| Crosswind from the west · [Dry](http://127.0.0.1:4173/benchmark.html?scene=west-0&quality=balanced&at=reference) · [50%](http://127.0.0.1:4173/benchmark.html?scene=west-50&quality=balanced&at=reference) · [100%](http://127.0.0.1:4173/benchmark.html?scene=west-100&quality=balanced&at=reference) | 120 s | Right main touches first |

### Compare the wet approach

Open [West wind in heavy rain](http://127.0.0.1:4173/benchmark.html?scene=west-100&quality=balanced&at=reference) and switch among the six crosswind scenes under **Pine Bend**. The replay keeps your time, camera angle and playback state. Each run starts 3 km out with a 3 m/s crosswind and 1.5 m/s headwind. Each wind direction uses the same controls at all three rain settings.

Use **Capture frame** to compare the fields at 60 s, one loaded main wheel at 100.825 s, all three wheels at 102 s and the slowing aircraft at 106 s. Look for the sky and lamps reflected in broken patches on wet asphalt. The three rain settings give 0, 1 and 4 mm of water. Only the wet runs produce spray.

Frame exports include engine response, shaft power, torque, thrust and local airflow. The `sectionPropwashMps` and separation arrays run from root to tip, left side first for paired surfaces and base to tip for the fin. The `tailSwirlMps` field gives rightward slipstream speed in m/s at each fin strip and the rudder. Each `controlPanels` entry gives lift and drag in newtons, added axial airspeed and the separated fraction. Rudder lift is positive to the left. Wing lift already includes its flap and aileron.

Switch to **Side** to see the low fans from the tire edges. Larger droplets arc outward while the finer mist drifts downwind and thins as it spreads. At 100% rain the Balanced preset draws 12,000 rain streaks around and ahead of the camera, up from 2,265 at 50%. The rain slider still uses the same visibility, water depth and braking curves.

### Replay controls

- Pause and scrub the timeline to inspect a frame. Restart resets the camera and the flight. Space toggles playback when focus is on the scene.
- Drag to orbit and scroll or pinch to zoom. The camera selector offers Chase and Side views, plus Director for the script. The crosshair resets manual adjustments. Press C to restore the default camera.
- Choose **Capture frame** to jump to a reference, then reopen it for **Save PNG** and **Export JSON**. The image excludes controls. The JSON includes camera and rendering settings plus the recorded inputs, wind, wing separation, wheel loads and outcome for gameplay. Use `at=reference` or `at=<seconds>` in the URL to load a paused frame. The river test records today's water-impact crash. Water impulse stays `null` until Stage 7.
- Click the FPS display to change quality or renderer. The live label shows the active backend. The graph plots recent frame intervals. A downward spike means a longer frame.
- [Prefer WebGPU](http://127.0.0.1:4173/benchmark.html) or [force WebGL 2](http://127.0.0.1:4173/benchmark.html?backend=webgl). If WebGPU initialization stays pending for six seconds, the game and preview switch to WebGL 2. The preview shares the game's graphics preference. Comparisons always use a fixed preset and leave that preference intact.

## Compare renderers

1. Open **Benchmark**, choose the run order and preset, and select **Run comparison**. Each backend gets a new canvas and a four-second warmup covering the whole route. The app uses [Three.js WebGPURenderer](https://threejs.org/manual/pages/webgpurenderer) for both. If WebGPU is unavailable, the normal preview falls back to WebGL 2. A comparison skips an unavailable WebGPU pass and labels the WebGL 2 result.
2. Keep the tab visible and the viewport fixed. Hiding the tab, resizing, losing the device or choosing Stop discards the interrupted run. Camera input and the resolution are locked during measurement. Both passes use identical scene seeds, route, lens and quality settings.
3. Read **Benchmark results**, then use **Export JSON** to keep the raw samples. Last results remain available in the current page until reload. The next comparison defaults to the reverse order. Repeat to check for heat, caching and run-order effects.

Recorded flights run once in real time per renderer. The scripted approach has three duration options.

| Duration per renderer | Purpose |
|---|---|
| 15 seconds | Quick check of both backends. Plays the entire route at 6× speed. |
| 90 seconds | Real-time baseline with one landing. |
| 15 minutes | Ten consecutive approaches per backend to reveal sustained slowdowns. |

| Preset | Drawing buffer cap | Pixel ratio cap | Shadow map | Flight streaks at 100% rain | Scripted streaks |
|---|---:|---:|---:|---:|---:|
| Low | 0.65 megapixels | 1× | 512² | 6,400 | 900 |
| Balanced | 1.05 megapixels | 1.35× | 512² | 12,000 | 1,750 |
| High | 2.60 megapixels | 2× | 1,024² | 20,000 | 3,700 |
| Ultra | 4.15 megapixels | 2× | 2,048² | 28,000 | 6,400 |

The presets also change terrain, vegetation, field texture and mountain detail. The drawing buffer respects the screen's pixel ratio up to both caps. Use the exact displayed dimensions for comparisons.

### Reading the results

The primary metric is the interval between [browser animation callbacks](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame) with one scene render per callback. Average FPS divides total frames by elapsed time. The slowest moving five-second window must sustain at least 30 FPS, and the 95th-percentile interval must be at most 34 ms to pass. A quick scan can pass those checks without qualifying a device for the game. Record OS, browser, power mode, temperature conditions and device model alongside each export.

The report includes browser user agent, viewport, pixel ratio, quality, actual renderer, warmup duration, raw frame intervals and per-frame CPU submission durations. CPU submit measures scene updates and the call to render. GPU execution can continue asynchronously. Neither measurement isolates GPU execution or confirms how many frames reached the panel. A refresh-limited tie gives little information about spare GPU capacity.

To find where a renderer slowed down, run `npm run report -- path/to/pine-bend.json` on a benchmark export. It reports the five phases of the scripted approach separately and labels a gameplay run by its recording. You can supply multiple JSON or gzipped JSON benchmark files. For example, run `npm run report -- baselines/*.json.gz`.

## Implementation and assets

- [Timing and sampling](src/benchmark.ts) and [frame statistics](src/stats.ts) are independent of the interactive preview.
- [Scripted benchmark path](src/flight.ts) is evaluated directly from elapsed time so a dropped frame never changes the flight.
- [World setup](src/world.ts) assembles the [aircraft](src/aircraft.ts), [landscape](src/landscape.ts), [mountains and precipitation](src/alpine.ts) and [airfield](src/airport.ts).
- The scene uses [Qwantani Sunset (Pure Sky)](https://polyhaven.com/a/qwantani_sunset_puresky) by Greg Zaal and Jarod Guest, released under CC0. The sky is a 2K HDR environment for the background and reflections. The other scene art is generated by code.
- [Three.js license](public/licenses/three.txt) and [Inter license](public/licenses/inter.txt) ship with the build.
