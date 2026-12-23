# Pine Bend · Graphics baselines

## Stage 7

### Water contact and recovery

**The right main touches at tick 587 and the aircraft flies clear.** The new river recording keeps the original entry and adds two seconds for recovery. Both mains are wet at 5.1 s, with zero suspension load. In the pond recordings, lowering the gear more than halves the run and roughly quadruples peak deceleration. See [how to inspect the water](README.md#inspect-the-water) for the replay controls and units.

The skim is more sensitive to step size than the pond entries. At 120 and 240 Hz the right main entered first at 4.892 s. Upward impulse fell from 416 to 398 N·s at the finer step. The two aircraft positions at 7 s differed by about 4 cm.

| WebGPU · High | Time | Frame | State | What to compare |
|---|---:|---|---|---|
| River skim | 5.10 s | [PNG](baselines/stage7/skim.png) | [JSON](baselines/stage7/skim.json) | Two wheel plumes and no runway touchdown |
| Pond · gear up | 0.70 s | [PNG](baselines/stage7/ditch-up.png) | [JSON](baselines/stage7/ditch-up.json) | The belly carries the load and the engine runs |
| Pond · gear down | 0.70 s | [PNG](baselines/stage7/ditch-down.png) | [JSON](baselines/stage7/ditch-down.json) | The wheels and nose are in the water and the engine has stopped |
| Pond · severe impact | 0.55 s | [PNG](baselines/stage7/water-impact.png) | [JSON](baselines/stage7/water-impact.json) | The splash has advanced 0.30 s beyond the crash at tick 30 |

### Matched pond entries

The [paired test](tests/hydrodynamics.test.ts) starts the 1,050 kg N62PB at 56 kt horizontal speed, 1.5 m/s descent and 8° nose up in still air over calm water. Both runs use full flaps (30°), neutral stick, idle throttle and manual controls. Starting the centre of gravity 0.66 m above the pond with gear up and 1.41 m with gear down brings first contact to tick 2 in both 120 Hz runs.

| Gear | Step rate | Time from start to ditching | Forward run | Minimum pitch | Peak deceleration |
|---|---:|---:|---:|---:|---:|
| Up | 120 Hz | 8.958 s | 117.89 m | −2.11° | 0.558 g |
| Up | 240 Hz | 8.946 s | 117.38 m | −2.07° | 0.546 g |
| Down | 120 Hz | 3.908 s | 49.49 m | −18.80° | 2.294 g |
| Down | 240 Hz | 3.908 s | 49.62 m | −18.78° | 2.263 g |

Run is the forward distance from the first wet tick to the ditching outcome. Both flights ended when all wet sections were moving below 3 m/s relative to the water. Peak deceleration measures the largest one-step loss of forward speed at the centre of gravity along the initial track. Halving the step changed run by at most 0.51 m and minimum pitch by at most 0.04°. The separate 12 m/s descent crashed at 0.250 s at both rates. Steep entries use internal steps of at most 1/480 s. Reproduce with `node --experimental-strip-types --test tests/hydrodynamics.test.ts`.

For a trend check against the [NACA model investigations](https://ntrs.nasa.gov/citations/19930092335), the undamaged Northrop C-125 model entered calm water at 56 kt and 8° with full flaps (55°). With gear removed it pitched up and ran smoothly for 458 ft (139.6 m full scale). With fixed gear it dipped less than 15°, decelerated more sharply and ran 169 ft (51.5 m), peaking at 2 g. See [Fisher and Windham, Table I](https://ntrs.nasa.gov/api/citations/20050030016/downloads/20050030016.pdf#page=8).

The N62PB reproduces the shorter, harder gear-down run. Its nose dips even with the gear up, the gear-down dive is deeper and both runs are shorter. The aircraft differ in size, wing placement and flaps. The [NACA cockpit instrument](https://ntrs.nasa.gov/api/citations/20050030016/downloads/20050030016.pdf#page=4) had an estimated reading accuracy of ±0.5 g. These comparisons establish broad trends only. The game approximates entry pressure, breaking waves and sealed volumes, with no structural breakup or flooding. Aircraft-specific loads remain unverified.

### Gear-up ditching on both renderers

**All four passes met the 30 FPS target and exported identical flight data.** The production build ran in the Codex in-app browser on Mac at 1280 × 720 CSS pixels, 2× display scale and 2150 × 1209 rendered pixels. Each pass included the complete 12 s recording after about 4 s of warmup. The final seconds include the settling wake and frozen report.

| Export | Order | Renderer | Average FPS | Lowest 5 s FPS | p95 / p99 interval | Mean CPU submission | Hitches over 100 ms |
|---|---:|---|---:|---:|---:|---:|---:|
| [High](baselines/ditch-up-high-v7.json.gz) | 1 | WebGPU | 108.94 | 93.8 | 16.7 / 17.6 ms | 4.55 ms | 0 |
| High | 2 | WebGL 2 | 66.58 | 58.2 | 17.6 / 25.0 ms | 6.01 ms | 0 |
| [High reversed](baselines/ditch-up-high-reverse-v7.json.gz) | 1 | WebGL 2 | 66.51 | 58.2 | 17.6 / 25.1 ms | 6.05 ms | 0 |
| High reversed | 2 | WebGPU | 110.92 | 98.4 | 16.6 / 16.7 ms | 4.64 ms | 0 |

Recompute with `npm run report -- baselines/ditch-up-high*-v7.json.gz`. These short desktop runs leave sustained performance and physical phones untested.

## Stage 6

### Wet takeoff and gear cycle

**Both renderers met the 30 FPS target in both orders.** All four passes produced identical flight data. Each pass covered the full 30-second replay with the original N62PB on High, with training streamlines off. The production build ran in the Codex in-app browser on Mac at 1280 × 720 CSS pixels, 2× display scale and 2150 × 1209 rendered pixels. Warmup took 4.0–4.9 s outside the measured interval.

| Export | Order | Renderer | Average FPS | Lowest 5 s FPS | p95 / p99 interval | Mean CPU submission | Hitches over 100 ms |
|---|---:|---|---:|---:|---:|---:|---:|
| [High](baselines/wet-takeoff-high-v6.json.gz) | 1 | WebGPU | 117.97 | 107.8 | 9.1 / 9.3 ms | 3.78 ms | 2 |
| High | 2 | WebGL 2 | 90.00 | 78.8 | 16.8 / 17.5 ms | 4.36 ms | 0 |
| [High reversed](baselines/wet-takeoff-high-reverse-v6.json.gz) | 1 | WebGL 2 | 88.13 | 78.4 | 16.8 / 17.4 ms | 4.23 ms | 0 |
| High reversed | 2 | WebGPU | 119.08 | 114.4 | 9.2 / 9.4 ms | 3.61 ms | 0 |

The first and third measured WebGPU frames took 265.7 and 258.0 ms. The cause is unresolved. Neither hitch recurred in the reverse run. These short desktop runs leave sustained performance and physical phones untested. Recompute the timings with `npm run report -- baselines/wet-takeoff-high*-v6.json.gz`.

### Aircraft, rain and airflow

Use the [inspection flights](README.md#inspect-the-aircraft-and-airflow) to reproduce these views. The three stall frames use Balanced at 1366 × 769. The other frames use High. Each JSON export includes the camera, controls, engine, wheel state and effects. Particle counts depend on the graphics preset and do not measure water volume.

| View | Time | Renderer | Frame | State |
|---|---:|---|---|---|
| Rainy walkaround | 5.75 s | WebGPU | [PNG](baselines/stage6/walkaround.png) | [JSON](baselines/stage6/walkaround.json) |
| Rainy walkaround | 5.75 s | WebGL 2 | [PNG](baselines/stage6/walkaround-gl.png) | [JSON](baselines/stage6/walkaround-gl.json) |
| Stopped propeller | 31 s | WebGPU | [PNG](baselines/stage6/stopped.png) | [JSON](baselines/stage6/stopped.json) |
| Takeoff roll | 15 s | WebGPU | [PNG](baselines/stage6/wet-takeoff.png) | [JSON](baselines/stage6/wet-takeoff.json) |
| Gear retracting | 20 s | WebGPU | [PNG](baselines/stage6/gear.png) | [JSON](baselines/stage6/gear.json) |
| Low pass with gear up | 8 s | WebGPU | [PNG](baselines/stage6/low-pass.png) | [JSON](baselines/stage6/low-pass.json) |
| Dry stall | 6.75 s | WebGPU | [PNG](baselines/stage6/stall-dry.png) | [JSON](baselines/stage6/stall-dry.json) |
| Humid stall | 6.75 s | WebGPU | [PNG](baselines/stage6/stall-humid.png) | [JSON](baselines/stage6/stall-humid.json) |
| Dry stall with training streamlines | 6.75 s | WebGPU | [PNG](baselines/stage6/training.png) | [JSON](baselines/stage6/training.json) |

Both walkaround frames show 1,533 RPM, 279 exhaust particles, 434 propeller spray particles and seven drips. By 31 s the propeller has stopped and the exhaust and spray have cleared. Eight drips remain. The [rig tests](tests/aircraft.test.ts) place all three parked tires within 1 mm of the pavement.

At 15 s the rolling wheels throw 4,503 particles, the propeller 349 and the wings 798. All three sources have cleared by 20 s. During the gear-up pass, the wings still throw 838 particles with no wheel contact.

At tick 810 all three stall frames have the same position, attitude and wing separation. The left tip is 92.06% separated and the right tip 0.13%. The humid run retains a trail on the right with 284 condensation particles across the aircraft. Both dry frames have zero. The training overlay marks attached flow in cyan and separated flow in amber.

## Stage 5

### River skim on both renderers

**All eight passes met the 30 FPS target and produced identical flight data.** Each row covers a five-second production replay in the Codex in-app browser on Mac at 1280 × 720 CSS pixels and 2× display scale. Balanced drew 1366 × 769 pixels. High drew 2150 × 1209 and included nearby reflections. The presets differ in several other settings, so these runs measure the whole scene.

| Preset and export | Order | Renderer | Average FPS | Lowest 5 s FPS | p95 / p99 interval | Mean CPU submission | Hitches over 100 ms |
|---|---:|---|---:|---:|---:|---:|---:|
| [Balanced](baselines/skim-balanced-v5.json.gz) | 1 | WebGPU | 105.40 | 105.4 | 9.1 / 9.4 ms | 3.19 ms | 2 |
| Balanced | 2 | WebGL 2 | 120.00 | 120.0 | 8.5 / 9.2 ms | 3.98 ms | 0 |
| [Balanced reversed](baselines/skim-balanced-reverse-v5.json.gz) | 1 | WebGL 2 | 120.00 | 119.8 | 9.3 / 9.4 ms | 3.94 ms | 0 |
| Balanced reversed | 2 | WebGPU | 119.98 | 119.8 | 9.1 / 9.4 ms | 3.04 ms | 0 |
| [High](baselines/skim-high-v5.json.gz) | 1 | WebGPU | 114.00 | 114.0 | 10.0 / 10.2 ms | 4.29 ms | 1 |
| High | 2 | WebGL 2 | 87.20 | 87.2 | 16.8 / 17.6 ms | 5.42 ms | 0 |
| [High reversed](baselines/skim-high-reverse-v5.json.gz) | 1 | WebGL 2 | 77.94 | 78.0 | 17.3 / 17.7 ms | 5.58 ms | 0 |
| High reversed | 2 | WebGPU | 119.80 | 119.6 | 9.1 / 9.3 ms | 4.82 ms | 0 |

With WebGPU first, Balanced recorded frame intervals of 441 and 174.9 ms and High recorded 249.9 ms. Their cause remains unresolved. Neither reverse run repeated them. Display refresh limits the fastest results. Sustained performance and physical phones remain untested for this stage. Recompute the table with `npm run report -- baselines/skim-*-v5.json.gz`.

### Water and wheel contact

Use the [water replays](README.md#inspect-the-water) to revisit these frames. The [contact test](tests/water-mesh.test.ts) measured a peak difference of **1.071 mm** between the rendered triangles and sampled water height at 129 wheel positions. The target is 20 mm. In the skim, the right main clears the moving surface by 0.684 mm at tick 586 and crosses it on tick 587. At Stage 5, water contact ended the flight. The suspension receives no load from the free surface.

| High view | Time | Frame | Flight state |
|---|---:|---|---|
| Skim · WebGPU | 4.883 s | [PNG](baselines/stage5/skim.png) | [JSON](baselines/stage5/skim.json) |
| Skim · WebGL 2 | 4.883 s | [PNG](baselines/stage5/skim-gl.png) | [JSON](baselines/stage5/skim-gl.json) |
| Bridge piers · WebGPU | 3.3 s | [PNG](baselines/stage5/river-bend.png) | [JSON](baselines/stage5/river-bend.json) |
| Pond in calm air · WebGPU | 2 s | [PNG](baselines/stage5/pond-calm.png) | [JSON](baselines/stage5/pond-calm.json) |
| Pond in 8 m/s wind · WebGPU | 2 s | [PNG](baselines/stage5/pond-wind.png) | [JSON](baselines/stage5/pond-wind.json) |
| Pond in 65% rain · WebGPU | 2 s | [PNG](baselines/stage5/pond-rain.png) | [JSON](baselines/stage5/pond-rain.json) |

The [flow and wave tests](tests/water.test.ts) track a marker within 0.5 m of the centreline over 28 km and check six sections within 1% of the prescribed 950 m³/s. The undisturbed pond has zero drift. With an 11 m/s wind, the measured periods were 1.92 s in the deep pond, 2.70 s in the shallows and 1.42 s in a following current. All three were within 4% of the dominant wave prediction.

### Drying at Pine Bend

Heavy rain stops at 60 s. The aircraft stays parked while the film drains. These Balanced WebGPU frames show how the last puddle under the right main outlasts the other two wet patches.

| Time | Left main | Right main | Nose | Frame | Flight state |
|---|---:|---:|---:|---|---|
| 61 s | 3.30 mm | 5.35 mm | 4.93 mm | [PNG](baselines/stage5/drying-61.png) | [JSON](baselines/stage5/drying-61.json) |
| 80 s | 0.19 mm | 1.09 mm | 0.74 mm | [PNG](baselines/stage5/drying-80.png) | [JSON](baselines/stage5/drying-80.json) |
| 100 s | Dry | 0.28 mm | Dry | [PNG](baselines/stage5/drying-100.png) | [JSON](baselines/stage5/drying-100.json) |
| 115 s | Dry | Dry | Dry | [PNG](baselines/stage5/drying-115.png) | [JSON](baselines/stage5/drying-115.json) |

The [moving tire tests](tests/film.test.ts) check when each wheel regains dry grip and stops throwing spray. At 30 m/s the [braking test](tests/wet-gear.test.ts) measured 126.92, 176.62 and 297.38 m at 0%, 50% and 100% rain. Uniform depth reproduced 126.92, 176.89 and 297.95 m.

## Stage 4

### Night approach at 100% rain

**Both renderers passed the 30 FPS target.** The [120-second production comparison](baselines/storm-100-v4.json.gz) ran on Mac in the Codex in-app browser at Balanced, 1366 × 769 pixels. WebGPU ran first. The export recorded 7.165 s of warmup on WebGPU and 4.000 s on WebGL 2, outside the timed passes.

| Backend | Average FPS | Lowest 5 s FPS | p95 / p99 interval | Mean CPU submission | Hitches over 100 ms |
|---|---:|---:|---:|---:|---:|
| WebGPU | 119.98 | 119.4 | 9.2 / 9.4 ms | 2.07 ms | 0 |
| WebGL 2 | 120.00 | 119.6 | 9.1 / 9.3 ms | 2.51 ms | 0 |

Both exports contain identical flight data and end with **Arrived** at tick 13,934. Run `npm run report -- baselines/storm-100-v4.json.gz` to recompute the timings. Display refresh limits the comparison. Sustained performance on a physical phone remains unmeasured.

### Cloud climb and night approach

These [recorded flights](README.md#fly-through-the-weather) use the production build in the Codex in-app browser on Mac. The viewport was 1280 × 720 at 2×. High drew 2150 × 1209 pixels and Balanced drew 1366 × 769. Each image has a matching export of the aircraft, camera, weather and lighting event. Range is local to the aircraft.

| View | Time | Range | Renderer and preset | Frame | State |
|---|---:|---:|---|---|---|
| Below the cloud base | 2 s | 10.5 km | WebGPU High | [Fields and mist](baselines/stage4/below-deck.png) | [JSON](baselines/stage4/below-deck.json) |
| Inside the deck | 20 s | 122 m | WebGPU High | [Cloud entry](baselines/stage4/in-cloud.png) | [JSON](baselines/stage4/in-cloud.json) |
| Above the deck | 80 s | 10.5 km | WebGPU High | [Cloud tops](baselines/stage4/cloud-tops.png) | [JSON](baselines/stage4/cloud-tops.json) |
| In ground mist | 166 s | 647 m | WebGL 2 Balanced | [Runway threshold](baselines/stage4/runway-mist.png) | [JSON](baselines/stage4/runway-mist.json) |
| 70% rain | 9.7167 s | 2.13 km | WebGPU Balanced | [Dark approach](baselines/stage4/storm-70.png) | [JSON](baselines/stage4/storm-70.json) |
| 71% rain | 9.7167 s | 2.08 km | WebGPU Balanced | [First flash](baselines/stage4/storm-71.png) | [JSON](baselines/stage4/storm-71.json) |
| 100% rain | 104.075 s | 1.17 km | WebGPU Balanced | [Flash on rollout](baselines/stage4/rollout-flash.png) | [JSON](baselines/stage4/rollout-flash.json) |
| 100% rain | 106 s | 1.17 km | WebGPU Balanced | [Landing lights and spray](baselines/stage4/rollout-night.png) | [JSON](baselines/stage4/rollout-night.json) |

At tick 1166 the two threshold runs use the same aircraft position and camera. Lightning reveals the fields in the 71% run. The 100% pair follows one landing through a later flash and back into darkness. Both use 4 mm of runway water. The recorded frames have flash reduction off.

## Stage 3

### Grass and tree motion

The [west wind recording](http://127.0.0.1:4173/benchmark.html?scene=grove-west&quality=balanced) keeps the plane parked for 30 seconds near the alders. The riverbank flight moves the camera along the shore for eight seconds. The production build ran in the Codex in-app browser on Mac. Balanced used a 1147 × 914 viewport at 2× and drew 1148 × 915 pixels. Runs are listed in order with four seconds of warmup per pass.

| Recording | Backend | Average FPS | Lowest 5 s FPS | p95 / p99 interval | Mean CPU submission | Hitches over 100 ms |
|---|---|---:|---:|---:|---:|---:|
| [Grove, west wind](baselines/grove-west-v3.json.gz) | WebGPU | 120.00 | 119.8 | 9.2 / 9.3 ms | 1.93 ms | 0 |
| Grove, west wind | WebGL 2 | 120.00 | 119.8 | 8.5 / 9.3 ms | 2.04 ms | 0 |
| [Riverbank, east wind](baselines/bank-east-wind-v3.json.gz) | WebGL 2 | 120.00 | 119.8 | 9.2 / 9.3 ms | 2.12 ms | 0 |
| Riverbank, east wind | WebGPU | 120.00 | 119.8 | 9.2 / 9.3 ms | 2.03 ms | 0 |

Both renderers returned identical flight data for each recording. Recompute the timings with `npm run report -- baselines/grove-west-v3.json.gz baselines/bank-east-wind-v3.json.gz`. Display refresh limits these short desktop tests. Sustained phone performance remains unmeasured.

Compare the tips of the foreground grass and the crown above the cabin. All three frames use the same WebGPU camera at tick 480, four seconds into each recording.

| Condition | Frame | State |
|---|---|---|
| 5 m/s from the west, 25% gusts | [West wind](baselines/stage3/grove-west.png) | [JSON](baselines/stage3/grove-west.json) |
| Still air | [Calm](baselines/stage3/grove-calm.png) | [JSON](baselines/stage3/grove-calm.json) |
| 5 m/s from the east, 25% gusts | [East wind](baselines/stage3/grove-east.png) | [JSON](baselines/stage3/grove-east.json) |

### Valley flights before the denser grass and stronger tree motion

**Both renderers passed the riverbank and valley flights.** The production build ran in the Codex in-app browser on Mac with a 1280 × 720 viewport at 2×. Balanced drew 1366 × 769 pixels. Each renderer warmed up for four seconds before each timed pass. The table lists the runs in order. The two renderers exported identical end-of-flight data for each recording.

| Flight | Backend | Average FPS | Lowest 5 s FPS | p95 / p99 interval | Mean CPU submission | Hitches over 100 ms |
|---|---|---:|---:|---:|---:|---:|
| [Riverbank, east wind](baselines/bank-east-v3.json.gz) · 8 s | WebGPU | 120.00 | 119.8 | 9.1 / 9.3 ms | 1.96 ms | 0 |
| Riverbank, east wind · 8 s | WebGL 2 | 120.00 | 119.8 | 9.1 / 9.3 ms | 2.17 ms | 0 |
| [Valley turn](baselines/valley-v3.json.gz) · 14 s | WebGL 2 | 119.92 | 119.6 | 9.2 / 9.3 ms | 2.07 ms | 0 |
| Valley turn · 14 s | WebGPU | 119.93 | 119.6 | 9.2 / 9.4 ms | 1.71 ms | 0 |

Run `npm run report -- baselines/bank-east-v3.json.gz baselines/valley-v3.json.gz` to recompute the table. Display refresh limits these short, dry desktop runs. The heavy-rain result below, sustained 15-minute flight and physical phone performance still need separate checks.

### Valley reference frames

These Balanced chase views came from the development build at the same resolution. Each JSON file includes the camera, graphics settings and flight state. Follow the [replay instructions](README.md#inspect-the-valley) to repeat them or reverse the riverbank wind.

| Recording | Time | Renderer | Frame | State |
|---|---:|---|---|---|
| Valley turn | 8.5 s | WebGL 2 | [Fields and ridge](baselines/stage3/valley.png) | [JSON](baselines/stage3/valley.json) |
| Village flyover | 4.5 s | WebGPU | [Roofs and shadows](baselines/stage3/village.png) | [JSON](baselines/stage3/village.json) |
| Riverbank, east wind | 4 s | WebGPU | [Shore and canopy](baselines/stage3/bank-east.png) | [JSON](baselines/stage3/bank-east.json) |

## Stage 2

### Denser rain and spray

At [102 s in heavy rain](http://127.0.0.1:4173/benchmark.html?scene=west-100&quality=balanced&at=reference), the Balanced chase camera at 1366 × 769 now contains about 1,460 streak centres above the pavement plane, up from about 67. This estimate counts projected points before fading and occlusion. The same frame submits 3,107 wheel spray quads, up from 449. The dry replay draws neither effect.

**The new WebGL 2 run missed the 30 FPS target.** WebGPU initialization stalled before creation of the scene, including on the scripted route. The preview recovered via WebGL 2. These are rounded results from the production build in the same in-app browser at Balanced, 1366 × 769. The unchanged scripted workload also ran significantly slower than in the earlier session. The two routes and durations differ, so the measurements cannot isolate the cost of the added particles.

| WebGL 2 run | Average FPS | Lowest 5 s FPS | p95 / p99 interval | Mean CPU submission | Hitches over 100 ms |
|---|---:|---:|---:|---:|---:|
| West wind, 100% rain, 120 s | 25.6 | 20.4 | 116.5 / 183.4 ms | 1.43 ms | 236 |
| Original scripted quick scan, 15 s | 25.1 | 24.0 | 108.4 / 174.2 ms | 0.92 ms | 32 |

### Before increasing particle density

**Both renderers passed the wet approach.** The [paired trace](baselines/west-100-v2.json.gz) covers the [westerly crosswind in 100% rain](http://127.0.0.1:4173/benchmark.html?scene=west-100&quality=balanced&at=reference). On the M1 Pro, the production build ran WebGPU first and WebGL 2 second in the Codex in-app browser. Each pass ran the full 120-second recording after four seconds of warmup. Balanced used a 1366 × 769 viewport and drawing buffer at 1×. The original scripted benchmark follows a different flight path.

| Backend | Average FPS | Lowest 5 s FPS | p95 / p99 interval | Mean CPU submission | Hitches over 100 ms |
|---|---:|---:|---:|---:|---:|
| WebGPU | 119.67 | 110.6 | 9.2 / 9.4 ms | 1.63 ms | 2 |
| WebGL 2 | 120.22 | 119.8 | 9.2 / 9.3 ms | 1.59 ms | 0 |

WebGPU had a 391.7 ms frame interval starting at 68.025 s on final and a 191.7 ms interval starting at 105.384 s on rollout. CPU work on those frames took 1.5 and 1.9 ms respectively. These samples cannot isolate the cause. Both renderers produced identical flight data at the stop on tick 13,939. Run `npm run report -- baselines/west-100-v2.json.gz` to reproduce the table.

The WebGPU-only repeat showed **no hitches over 100 ms**. The results screen reported 120.0 FPS on average, a five-second floor of 118.4 FPS, p95 and p99 of 9.2 and 9.3 ms, and mean CPU submission of 1.68 ms. Both runs preceded the final alignment of the shoulder and apron with the runway. The Low WebGL 2 layout was checked at 844 × 390 and 390 × 844 on desktop.

### Crosswind landings

The [six fixed-input replays](README.md#compare-the-wet-approach) use the same 1.5 m/s headwind and opposite 3 m/s crosswinds. Each pair below gives landing roll and final lateral position in metres. Positive positions are right of the centreline looking north. All six runs ended with **Arrived**.

| Rain | Water | East wind roll | East wind position | West wind roll | West wind position |
|---|---:|---:|---:|---:|---:|
| 0% | 0 mm | 241.29 | +2.54 | 241.03 | −0.96 |
| 50% | 1 mm | 253.59 | +1.06 | 253.37 | +0.31 |
| 100% | 4 mm | 269.70 | −4.90 | 269.50 | +6.43 |

At 100.825 s only the left main bears load in the east wind and only the right main in the west wind. By 102 s all three wheels carry load. The [wheel tests](tests/wake.test.ts) check emission on the first contact tick, drift, decay and backward seeks. [Propwash on grass](http://127.0.0.1:4173/benchmark.html?scene=verge&quality=balanced&at=reference) isolates the effect of throttle with the brakes held. Physical phone measurements remain open.

## Stage 1

**Both renderers passed** on the M1 Pro in the Codex in-app browser at 1280 × 720 CSS pixels and 2× device pixel ratio. The 90-second repeat ran WebGL 2 first and WebGPU second, reversing the original order. The earlier 358 ms WebGL 2 hitch did not recur. The 120 FPS ceiling limits what these results tell us about available GPU capacity.

| Scene and drawing buffer | Backend | Average FPS | Lowest 5 s FPS | p95 / p99 interval | Mean CPU submission | Hitches over 100 ms |
|---|---|---:|---:|---:|---:|---:|
| Scripted, 90 s, Balanced, 1366 × 769 | WebGL 2 | 120.0 | 119.8 | 9.2 / 9.3 ms | 1.10 ms | 0 |
| | WebGPU | 120.0 | 119.8 | 9.1 / 9.3 ms | 1.25 ms | 0 |
| [River skim](baselines/skim-v1.json.gz), 5 s, Balanced, 1366 × 769 | WebGL 2 | 120.0 | 119.8 | 9.2 / 9.3 ms | 1.15 ms | 0 |
| | WebGPU | 120.0 | 120.0 | 8.4 / 8.8 ms | 1.01 ms | 0 |
| [Scripted quick scan](baselines/ultra-scan-v1.json.gz), 15 s, Ultra, 2560 × 1440 | WebGPU | 120.0 | 119.8 | 8.8 / 9.3 ms | 1.42 ms | 0 |
| | WebGL 2 | 120.0 | 119.8 | 9.2 / 9.3 ms | 1.31 ms | 0 |

The 90-second repeat uses rounded readings from the results screen. The two shorter comparisons include raw samples. The skim runs the 120 Hz flight model at normal speed. The Ultra scan plays the scripted route at 6× speed. Run `npm run report -- baselines/*.json.gz` to recompute the archived results.

### Reference frames

These are unmodified PNG exports at Balanced, 1366 × 769, with camera and flight data beside each image. Use the [replay links](README.md#explore-the-graphics-benchmark) to return to these views. Compare at the same viewport, pixel ratio and camera settings.

| View | Frame | Data |
|---|---|---|
| Mill Field, brakes held | [2 s](baselines/stage1/departure.png) | [Tick 240](baselines/stage1/departure.json) |
| Wet landing, all three wheels aquaplaning | [101 s](baselines/stage1/approach.png) | [Tick 12,120](baselines/stage1/approach.json) |
| Asymmetric stall | [7 s](baselines/stage1/stall.png) | [Tick 840](baselines/stage1/stall.json) |
| River skim, WebGPU | [Last airborne frame](baselines/stage1/skim.png) | [Tick 586](baselines/stage1/skim.json) |
| River skim, WebGL 2 | [Last airborne frame](baselines/stage1/skim-gl.png) | [Tick 586](baselines/stage1/skim-gl.json) |
| Scripted fields | [2 s](baselines/stage1/scripted-2.png) | [Pose](baselines/stage1/scripted-2.json) |
| Scripted river | [38.55 s](baselines/stage1/scripted-38.55.png) | [Pose](baselines/stage1/scripted-38.55.json) |
| Scripted touchdown | [78 s](baselines/stage1/scripted-78.png) | [Pose](baselines/stage1/scripted-78.json) |
| Scripted rollout | [80.5 s](baselines/stage1/scripted-80.5.png) | [Pose](baselines/stage1/scripted-80.5.json) |

Both renderer exports agree on all flight fields at tick 586 and at the final tick. Right main clearance changes from +1.74 mm to −2.06 mm on tick 587. The left main and nose remain above the river. This triggered a crash in the original build, which recorded no water impulses. Both images show a horizontal seam across the foreground water, a useful check for the Stage 5 river material.

Auto was checked separately in the game with WebGPU and forced WebGL 2. Switching to Low during a practice approach preserved the flight. Portrait and landscape checks used resized desktop viewports. Physical phone qualification remains open.

## Before the graphics changes

Both renderers passed the 30 FPS floor and 34 ms p95 limit on the scripted approach at Balanced and High. **WebGL 2 had one 358.3 ms hitch during the Balanced rollout.** Throughput near 120 FPS is consistent with a display refresh limit, so these runs cannot establish which renderer has more GPU headroom.

The paired runs used the Codex in-app browser on the same M1 Pro MacBook Pro with 32 GB of memory and a 1280 × 720 viewport. Each pair ran WebGPU first, then forced WebGL 2. Each pass used a fresh renderer, about four seconds of unmeasured warmup and the same 90-second wet approach in real time.

### Balanced replay · 1366 × 769 drawing pixels

The [archived v1 trace](baselines/balanced-v1.json.gz) records a device pixel ratio of 2 and a UTC start time of 23:38:56 on 21 December 2026. Recomputing the statistics from all 21,548 frame intervals and matching CPU samples reproduced both exported summaries. Run `npm run report -- baselines/balanced-v1.json.gz` to inspect each flight phase.

| Metric | WebGPU | WebGL 2 |
|---|---:|---:|
| Frames | 10,800 | 10,748 |
| Average FPS | 120.00 | 119.42 |
| Slowest rolling five seconds, FPS | 119.8 | 111.2 |
| 95th percentile frame interval | 9.2 ms | 9.1 ms |
| 99th percentile frame interval | 9.3 ms | 9.3 ms |
| Longest frame interval | 9.4 ms | 358.3 ms |
| Mean CPU update and submission | 1.05 ms | 1.04 ms |
| Frame intervals over 100 ms | 0 | 1 |

The long WebGL 2 interval began 86.743 seconds into the replay and ended at 87.101 seconds. The measured scene update and render submission took 0.9 ms for that frame. Rollout averaged 116.4 FPS. A separate 75.0 ms gap occurred at 37.626 seconds during the camera orbit. These measurements cover the time between browser animation callbacks and the CPU work of submitting each frame. They do not isolate GPU execution or explain either gap.

### High replay · 2150 × 1209 drawing pixels

The first production comparison on 21 December 2026 used Three.js 0.188.0. The table preserves rounded readings from the results screen. Its JSON export timed out, so the raw High trace is unavailable.

| Metric | WebGPU | WebGL 2 |
|---|---:|---:|
| Average FPS | 120.1 | 120.0 |
| Slowest rolling five seconds, FPS | 119.8 | 119.8 |
| 95th percentile frame interval | 9.2 ms | 9.1 ms |
| 99th percentile frame interval | 9.3 ms | 9.3 ms |
| Mean CPU update and submission | 1.24 ms | 1.09 ms |
| Frame intervals over 100 ms | 0 | 0 |

### Playable flight · two spot readings

The HUD showed **120 FPS** while parked and again about three seconds into Practice approach. Each reading covered only the preceding 1.5 seconds. The playable scene used WebGPU, Balanced, a 1280 × 720 viewport at 2× device pixel ratio and a 1366 × 769 drawing buffer. Rain was at 100%, assists were off and the saved wind mode was Steady. The displayed wind varied. These brief readings cannot establish sustained performance for the playable terrain and flight model.

## Remaining checks

Repeat High in reverse order and profile the WebGL 2 rollout if the hitch recurs. Test Safari and Edge on the Mac, Safari on the iPhone 17 Pro and Chrome on the Pixel 10. Confirm automatic fallback on a browser without WebGPU and run sustained 15-minute tests on physical devices. The [benchmark guide](README.md#compare-renderers) describes the procedure.
