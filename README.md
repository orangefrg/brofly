# Pine Bend

[Fly the 20 km route](http://127.0.0.1:4173/) from Mill Field to Pine Bend in a single-engine tourer. The two strips face north, with a low ridge and two river crossings between them. A flight takes about eight minutes. For a shorter session, open **Pause → Practice approach** to start 3 km out with the gear down. The [graphics benchmark](http://127.0.0.1:4173/benchmark.html) includes a scripted replay and recorded flights, including [the same landing in dry weather and rain](#compare-the-wet-approach).

## Graphics settings

Press **P → Graphics** to see the current renderer, preset, resolution, scale, FPS and adjustments. Choose **Auto** (default), **Low**, **Balanced**, **High** or **Ultra**. Changes take effect on resume and preserve your flight. The browser saves the choice separately from weather. **Export JSON** records the active settings, preflight samples and adjustments since the renderer loaded.

Auto samples a warmed Low scene and caps the initial preset according to available memory and input device. It aims for 30 FPS with a 28 ms work budget. After sustained overload, it reduces 3D resolution in 10% steps down to 60% per axis. If that helps little or reaches the floor, it trims distant trees, rain streaks, spray particles and cloud samples. It can also disable local water reflections on High and Ultra. After ten seconds of headroom it tries restoring one step and reverts if performance drops. The instruments remain sharp and the simulation stays at 120 Hz.

Fixed presets keep resolution and detail locked for a given viewport. Use `?quality=auto`, `low`, `balanced`, `high` or `ultra` to override the saved mode on load. Add `&backend=webgl` to force WebGL 2.

## Try the new flight model

- **Water contact** — choose **Pause → Practice over water**. You start at idle about 6 m above the river with the wheels down. With default weather, fuel and assists, leave the stick centred for a ditching or tap **Go around** immediately to climb clear. The practice flight uses your saved conditions. **Retry flight** starts another pass even while the splash is still visible.
- **Rain** — tap the wind display or open **Pause → Weather & assists**. Move **Rain** to preview visibility and runway water depth. Try **Practice approach** at 0%, 50% and 100% with the same wind. Compare **Landing roll** in **Flight data** after each stop. Rain works with every wind preset, defaults to off and is saved locally.
- **Aquaplaning** — at high groundspeed in standing water, a wheel can lose braking and steering grip even with the brakes released. During rollout, use spoilers and ease off the brakes while the warning is active. **Water lift** shows the fraction of each wheel’s load supported by water. **Distance aquaplaning** includes takeoff and landing, while **Landing roll** starts at touchdown.
- **Flight data** — pause with **P** and open **Flight data**. Compare altitude above sea level, air density, outside temperature, indicated and true airspeed, engine output, fuel flow and fuel per 100 km. Consumption uses the current groundspeed, so a headwind increases it. Compare a normal cruise with **Practice stalls & spins** at 2,250 m using the same throttle and a steady wind.
- **Landing gear** — watch each leg compress on touchdown and extend at liftoff. Heavy braking can lock the main wheels while the nosewheel keeps rolling. If **Skid** lights up, ease off the brakes to regain grip. Look behind the plane for tire marks on the runway. **Flight data** shows current and peak travel, wheel RPM, longitudinal slip and distance traveled during sustained skids.
- **Field landings** — pick a long, level patch clear of trees and fences. With full fuel, full flaps and still air, aim to settle onto the mains near **45 kt** in the flare. Keep the wings level and ease the nose down. A soft touchdown at runway speed can still break the gear a few metres later. A safe field stop earns **Off field**.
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

## Sky and storms

Tap the wind display or open **Pause → Weather & assists**. The game saves these choices locally. Switching graphics presets keeps the same weather.

- **Time & clouds** lets you start at noon, dusk, night or any quarter hour. Time advances with the flight. Set cloud cover and base in feet above mean sea level. The preview also shows height above the nearer strip. **Link clouds to rain** adds cover and lowers the deck as rain increases. Switch it off to use the manual values.
- **Fog & mist** sets clear-air visibility and a separate layer that follows the ground. Try 80% mist with a depth of 50 m, then climb above the river. Rain continues above the mist and fades near the local cloud tops. **Flight data** shows local rain and visibility at the aircraft. The weather menu previews runway conditions.
- **Humidity** follows rain and mist by default. Turn off **Use weather estimate** to set it independently.
- Above 70% rain, lightning can light up the valley. Enable sound to hear thunder after about [five seconds per mile](https://www.weather.gov/safety/lightning-science-overview). **Reduce lightning flashes** suppresses the light while leaving thunder available. Pause freezes the storm clock.

## Rain and braking

The [wet runway test](tests/wet-gear.test.ts) starts at 30 m/s groundspeed (58 kt) with a 1 m/s descent, still air, full fuel, idle power, full brakes and spoilers selected. The measured distances are specific to this simulated aircraft. The visibility column gives the range at 5% contrast below the clouds with default clear-air visibility and ground mist off.

| Rain | Visibility | Initial water on pavement | Landing roll |
|---|---|---|---|
| Off | 10.5 km | Dry | 127 m |
| 50% | 3.5 km | 1.0 mm | 177 m |
| 100% | 1.2 km | 4.0 mm | 297 m |

Both strips start at the selected depth. During flight, rain feeds a thin moving layer that drains toward the runway edges. Puddles linger in low spots after rain stops. Wind and humidity affect how fast they dry. **Weather & assists** shows the deepest patch under a loaded tire on pavement, or the nearer runway threshold when no tire is on pavement. Open **Flight data → Water (mm)** to check each loaded wheel. Each tire regains grip as its own patch dries.

Grass loses grip in rain, with dynamic aquaplaning confined to pavement. The model starts building water lift above 2.54 mm, based on the [FAA discussion of dynamic hydroplaning](https://www.faa.gov/sites/faa.gov/files/regulations_policies/handbooks_manuals/aviation/airplane_handbook/10_afh_ch9.pdf#page=37). It interpolates between [NASA’s spin-up and spin-down speeds](https://ntrs.nasa.gov/api/citations/19830019708/downloads/19830019708.pdf#page=9) using each wheel’s rotation. The assumed tire pressures are 30 psi for the mains and 36 psi for the nose. At full water lift only displacement drag remains at that wheel. Partial lift, friction and drag are tuned approximations. The [film model](src/film.ts) approximates runoff and infiltration. It omits heat from prolonged skids.

## Scope of this build

- The [simulation](src/simulation.ts) integrates six degrees of freedom at 120 Hz. It updates body rates from moments and inertia, integrates orientation as a quaternion and applies each wheel’s load at its contact point. The full tank adds 120 kg to 930 kg dry loaded mass.
- The engine responds to throttle with a 0.25 s time constant. The difference between shaft torque and propeller load accelerates the engine and fixed-pitch propeller together. Their combined inertia is set to 1.5 kg·m². The prop spins clockwise from the pilot’s seat. Reaction torque tends to roll the aircraft left. Gyroscopic precession adds right yaw during a pull and pitches the nose down during right yaw. The [propulsion tests](tests/propulsion.test.ts) check both effects, spool time and local propwash.
- The [dry standard atmosphere](src/atmosphere.ts) uses height above sea level for temperature and density, following the [standard atmosphere model](https://www.grc.nasa.gov/www/K-12/BGP/atmosmet.html). The naturally aspirated engine uses the [SFTE full-throttle density correction](https://society-of-flight-test-engineers.github.io/quarto-handbook/10-reciprocating-engines.html) at fixed RPM. Part throttle uses the same fractional loss as an approximation. Mixture is automatic. In the [cruise test](tests/altitude.test.ts), at 65% throttle in still air, the plane settles at 107 kt true and 11.7 kg/100 km near 370 m, versus 98 kt and 9.1 kg/100 km near 3,000 m. These figures exclude the climb.
- Each [gear leg](src/gear.ts) has 160 mm of spring travel, rebound damping and a progressive stop. A hard secondary strike can damage the aircraft even after the mains touch down. Braking and cornering share each tire’s grip, which falls beyond peak slip as in [NASA tire tests](https://ntrs.nasa.gov/citations/19720016364). Grip, inertia and spring constants are tuned for this fictional airplane. The [gear tests](tests/gear.test.ts) cover static hold, hard impacts, asymmetric loads, wheel lock, recovery and dry pavement versus grass.
- Each wheel follows its own track over [small bumps](src/ground-surface.ts) fixed to the landscape. Runways are nearly smooth. Roads and mowed turf give way to bumpier sand, snow and gravel shores. Fields are rougher still, with the largest bumps on uncultivated hills and exposed rock. Faster travel over a bump loads the strut more abruptly and can lift a wheel clear. The [surface tests](tests/ground-surface.test.ts) compare gentle and firm field landings and a faster rollout over the same ground.
- [Aerodynamics](src/aerodynamics.ts) models six strips per wing, three per horizontal stabilizer and three up the vertical fin. Each strip samples the [wind field](src/weather.ts) at its own position and accounts for aircraft rotation, propwash and flow separation over time. The horizontal tail also sees downwash from both wings, with more influence from the nearer wing. The [vertical tail](tests/vertical-tail.test.ts) has one rigid rudder with 28° of travel each way. A gust can stall part of the tail independently of the main wing stall warning.
- Propwash follows actual thrust, airspeed and air density. It reaches the wing roots, the inner part of each flap and the tail. The lower fin gets a stronger stream than the tip. Throttle changes reach these surfaces as the propeller speeds up or slows down.
- The spiraling slipstream carries air to the right above the propeller shaft. Each fin strip and the rudder sample this sideways flow, which pushes the tail right and yaws the nose left even at zero angle of attack. P-factor adds a separate yaw moment at positive angle of attack. In manual flight, use right rudder at high power and low speed. Assists apply that correction through the rudder alone until you use the pedals or set yaw trim.
- Each side has one rigid flap, aileron and elevator. Each panel samples the air and applies lift and drag at its moving center. The panel takes up the trailing quarter of the chord, so the solver subtracts that area from the fixed strips. Each wing bar shows the worse airflow condition of the fixed strip and its hinged panel. The [shared hinge settings](src/control-surfaces.ts) give the raised aileron 22° of travel and the lowered one 15°. The [surface tests](tests/control-surfaces.test.ts) check local gusts, control response, pitch damping and propwash across the tail.
- Ground effect uses each wing section’s height over terrain, water or pavement. The reduction in induced drag follows the height-to-span examples in the [FAA Pilot’s Handbook of Aeronautical Knowledge](https://www.faa.gov/sites/faa.gov/files/2022-03/pilot_handbook.pdf#page=110). Lift and tail downwash changes are tuned approximations for this aircraft. The [ground-effect tests](tests/ground-effect.test.ts) check banked wings, stalls and float at fixed control positions.
- With assists on, releasing the stick lets trim settle toward a power-dependent flight path through the air. Pitch input freezes trim and full stick reaches the stops. Aileron or rudder input cancels wing leveling, manual rudder overrides coordination, and corrections fade near stall. Shortcuts operate the same controls as the pilot.
- This fictional aircraft uses tuned aerodynamic curves and an approximate propeller wake. Stall and spin behavior has not been validated against flight-test data. The weather is a repeatable local model. The sun and moon follow a simplified daily cycle. Full night approach lighting remains in the [graphics plan](GRAPHICS-PLAN.md).
- The seeded valley uses the same terrain and collision data at all quality levels. Wheel, fuselage, nose and wingtip probes distinguish normal and hard landings, gear collapse, belly landings and obstacle strikes.
- [Water contact](src/hydrodynamics.ts) uses the moving gear and sealed sections of the airframe. Buoyancy, drag, planing and entry loads change both speed and attitude. Only the bed or bank can support the suspension or give the brakes grip. Submerging the nose can stop the engine. A skim can return to flight, a ditching ends the flight off runway and a severe strike counts as a crash. The [pond comparisons](BENCHMARK.md#stage-7) show the limits of this model. It omits flooding, structural breakup and water taxi.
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
| [Wet landing](http://127.0.0.1:4173/benchmark.html?scene=approach&quality=balanced&at=reference) | 120 s | Rollout at 101 s in 100% rain |
| [Rainy walkaround](http://127.0.0.1:4173/benchmark.html?scene=walkaround&quality=high&at=reference) | 32 s | Steering, control travel, wet skin, exhaust cutoff and propeller stop |
| [Wet takeoff](http://127.0.0.1:4173/benchmark.html?scene=wet-takeoff&quality=high&at=reference) | 30 s | Three sources of spray at 15 s, then gear retraction and extension |
| [Low pass](http://127.0.0.1:4173/benchmark.html?scene=low-pass&quality=high&at=reference) | 12 s | Wing-driven spray at 8 s with all wheels retracted |
| Stall · [Dry](http://127.0.0.1:4173/benchmark.html?scene=stall&quality=balanced&at=6.75) · [Humid](http://127.0.0.1:4173/benchmark.html?scene=stall-humid&quality=balanced&at=6.75) · [Training](http://127.0.0.1:4173/benchmark.html?scene=stall&quality=balanced&at=6.75&streamlines=1) | 12 s | Compare the same wing drop with and without condensation and the training overlay |
| [River skim](http://127.0.0.1:4173/benchmark.html?scene=skim&quality=balanced&at=reference) | 7 s | Tick 586, one step before the right main touches, then the recovery |
| Ditching · [Gear up](http://127.0.0.1:4173/benchmark.html?scene=ditch-up&quality=high&at=reference) · [Gear down](http://127.0.0.1:4173/benchmark.html?scene=ditch-down&quality=high&at=reference) | 12 s | Compare the nose angle, spray and remaining speed at 0.7 s |
| [Severe impact](http://127.0.0.1:4173/benchmark.html?scene=water-impact&quality=high&at=reference) | 3 s | At 0.55 s the flight has stopped and the splash is still rising |
| [River bend](http://127.0.0.1:4173/benchmark.html?scene=river-bend&quality=high&at=reference) | 9 s | Watch the current divide around the bridge piers at 3.3 s |
| Meadow pond · [Calm](http://127.0.0.1:4173/benchmark.html?scene=pond-calm&quality=high&at=reference) · [Wind](http://127.0.0.1:4173/benchmark.html?scene=pond-wind&quality=high&at=reference) · [Rain](http://127.0.0.1:4173/benchmark.html?scene=pond-rain&quality=high&at=reference) | 6 s | Compare still water, an 8 m/s wind and 65% rain at 2 s |
| [Drying runway](http://127.0.0.1:4173/benchmark.html?scene=drying&quality=balanced&at=reference) | 120 s | Rain stops at 60 s. Compare puddle edges and tire depths at 61, 80, 100 and 115 s |
| [Propwash on grass](http://127.0.0.1:4173/benchmark.html?scene=verge&quality=balanced&at=reference) | 8 s | Watch the verge behind the parked plane as power rises at 1.5 s and falls at 5 s |
| Grove · [West wind](http://127.0.0.1:4173/benchmark.html?scene=grove-west&quality=balanced) · [Calm](http://127.0.0.1:4173/benchmark.html?scene=grove-calm&quality=balanced) · [East wind](http://127.0.0.1:4173/benchmark.html?scene=grove-east&quality=balanced) | 30 s | Watch the trees sway and waves move across the grass from a parked plane |
| [Valley turn](http://127.0.0.1:4173/benchmark.html?scene=valley&quality=balanced&at=reference) | 14 s | Fields from 300 m at 2 s, snow and mist in the bank at 8.5 s, exit at 12 s |
| [Village flyover](http://127.0.0.1:4173/benchmark.html?scene=village&quality=balanced&at=reference) | 9 s | At 4.5 s, check roofs, fence posts, lamps and shadows on the slope |
| Riverbank · [East wind](http://127.0.0.1:4173/benchmark.html?scene=bank-east&quality=balanced&at=reference) · [West wind](http://127.0.0.1:4173/benchmark.html?scene=bank-west&quality=balanced&at=reference) | 8 s | Compare reeds, gravel and tree crowns at 4 s |
| [Cloud climb and valley mist](http://127.0.0.1:4173/benchmark.html?scene=cloud-pass&quality=high&at=reference) | 176 s | Inside the deck at 20 s, above it at 80 s and in runway mist at 166 s |
| Night approach · [70%](http://127.0.0.1:4173/benchmark.html?scene=storm-70&quality=balanced&at=reference) · [71%](http://127.0.0.1:4173/benchmark.html?scene=storm-71&quality=balanced&at=reference) · [100%](http://127.0.0.1:4173/benchmark.html?scene=storm-100&quality=balanced&at=reference) | 120 s | Compare the lightning threshold and wet landing roll |
| Crosswind from the east · [Dry](http://127.0.0.1:4173/benchmark.html?scene=east-0&quality=balanced&at=reference) · [50%](http://127.0.0.1:4173/benchmark.html?scene=east-50&quality=balanced&at=reference) · [100%](http://127.0.0.1:4173/benchmark.html?scene=east-100&quality=balanced&at=reference) | 120 s | Left main touches first |
| Crosswind from the west · [Dry](http://127.0.0.1:4173/benchmark.html?scene=west-0&quality=balanced&at=reference) · [50%](http://127.0.0.1:4173/benchmark.html?scene=west-50&quality=balanced&at=reference) · [100%](http://127.0.0.1:4173/benchmark.html?scene=west-100&quality=balanced&at=reference) | 120 s | Right main touches first |

### Inspect the aircraft and airflow

The original orange and navy N62PB is still the playable aircraft. On the **rainy walkaround**, press **Restart** to orbit the plane. The controls move in both directions while the brakes hold. Zoom in on a wing to see beads and trailing-edge drips. High and Ultra also show rivulets. The recording starts with just 20 g of fuel. At 9.45 s combustion stops. The last exhaust disperses while the propeller coasts to a stop at 18.07 s. **Capture frame → Go to 31s** shows the stopped blades from the front.

For a closer look at a stall, turn on **Pause → Weather & assists → Training streamlines**. Cyan follows attached flow. Amber shows separation. The overlay is a visual guide to the wing and tail sections and has no effect on flight. In recorded flights use **V**, **Capture frame → Training streamlines** or `&streamlines=1`. The replay setting is independent of the saved game preference.

Switch between the two stall recordings while paused to keep the camera and tick. In saturated air both tips trail condensation at 5.8 s. At 6.75 s the left trail has broken up while the right persists. Use the dry run to see the same maneuver without condensation.

During the wet takeoff, watch the wheel fans fade after liftoff and the gear fold beneath the wings at 20 s. Compare the low pass with the tires retracted. **Capture frame → Export JSON** includes the wheel angles, compression, steering and engine state. The `graphics.effects` counts distinguish wheel, propeller and wing spray, condensation, exhaust and drips. Counts depend on the graphics preset. Compare the [saved frames and timing traces](BENCHMARK.md#stage-6).

### Inspect the water

Open [River skim on High](http://127.0.0.1:4173/benchmark.html?scene=skim&quality=high&at=reference) and orbit the plane to see its reflection. The right main clears a wave by less than a millimetre. Press **Play** to reach first contact one simulation step later. At [5.1 s](http://127.0.0.1:4173/benchmark.html?scene=skim&quality=high&at=5.1) both mains throw spray. The plane lifts clear by the end of the run.

Switch between **Ditching · gear up** and **Ditching · gear down** to keep the same camera and time. With the wheels down the nose pitches deeper, the engine stops and the run is shorter. After a terminal water impact the aircraft and flight clock freeze. The wake and spray continue for two seconds. Compare the [saved frames, loads and stopping distances](BENCHMARK.md#stage-7).

**Capture frame → Export JSON** includes per-section `waterContacts` with the fraction of the tick at entry, surface point, velocity relative to the water and impulse. `waterForceN` and `displacedM3` are tick averages. `waterMomentNm` is the mean moment in body axes. `waterImpulseNs` and `waterReactionNs` accumulate the opposing aircraft and water impulses in world axes. `engineImmersed` records the cutoff and `waterTime` includes any splash time after the flight ends.

The river flows toward Pine Bend. The pond east of the approach has no current. Switch among the three pond recordings to keep the same time and camera as conditions change. A low pass can ruffle either surface before a wheel touches. All presets share these waves. High and Ultra add reflections of the plane and nearby scenery.

In [Drying runway at 100 s](http://127.0.0.1:4173/benchmark.html?scene=drying&quality=balanced&at=100), only the right main tire is still wet. Choose **Capture frame → Export JSON**. Each loaded wheel reports `filmMm`. The nearer threshold reports `thresholdWaterMm`, while `runwayWaterMm` gives the nominal depth for the selected rain. Over open water, `waterBelow` and each extended wheel’s `water` describe the local surface. Positive `waterClearanceM` means the wheel is clear. Compare the [saved frames and values](BENCHMARK.md#stage-5).

### Inspect the valley

For a close look at wind, open [Grove · west wind](http://127.0.0.1:4173/benchmark.html?scene=grove-west&quality=balanced). Watch the crown above the cabin and the grass in the foreground. Switch to **Grove · calm** or **Grove · east wind** under **Pine Bend**. The plane stays parked and the replay keeps the same camera and time. The windy recordings use a 5 m/s crosswind and 25% gusts. Pause at [4 seconds](http://127.0.0.1:4173/benchmark.html?scene=grove-west&quality=balanced&at=reference) to compare the direction of the lean.

On Balanced the [grass](src/verge.ts) has 256 individual tapered blades per square metre of open turf near the camera. Clumps carry the motion farther out, and the field material picks up the same moving highlights. Each preset limits the draw distance. Auto can shorten it during flight. WebGPU and WebGL 2 use the same animation.

Start [above the fields](http://127.0.0.1:4173/benchmark.html?scene=valley&quality=balanced&at=2) and press **Play** to bank toward the ridge. Use **Capture frame** to revisit the three reference times. Compare them with the [saved frames and renderer timings](BENCHMARK.md#stage-3).

Switch between the two riverbank flights under **Pine Bend** to reverse the 4 m/s crosswind while keeping the same time, camera angle and playback state. The plane starts pointed slightly into the wind so it follows the same bank. Balanced and higher draw branching crowns up close and cast moving shadows across the ground. Low uses animated tree cards. All presets share the same terrain and obstacles.

### Compare the wet approach

Open [West wind in heavy rain](http://127.0.0.1:4173/benchmark.html?scene=west-100&quality=balanced&at=reference) and switch among the six crosswind scenes under **Pine Bend**. The replay keeps your time, camera angle and playback state. Each run starts 3 km out with a 3 m/s crosswind and 1.5 m/s headwind. Each wind direction uses the same controls at all three rain settings.

Use **Capture frame** to compare the fields at 60 s, one loaded main wheel at 100.825 s, all three wheels at 102 s and the slowing aircraft at 106 s. Look for the sky and lamps reflected in broken patches on wet asphalt. The three rain settings start with 0, 1 and 4 mm of water. Local depth changes as the pavement drains. Only the wet runs produce spray.

Frame exports include engine response, shaft power, torque, thrust and local airflow. The `sectionPropwashMps` and separation arrays run from root to tip, left side first for paired surfaces and base to tip for the fin. The `tailSwirlMps` field gives rightward slipstream speed in m/s at each fin strip and the rudder. Each `controlPanels` entry gives lift and drag in newtons, added axial airspeed and the separated fraction. Rudder lift is positive to the left. Wing lift already includes its flap and aileron.

Switch to **Side** to see the low fans from the tire edges. Larger droplets arc outward while the finer mist drifts downwind and thins as it spreads. At 100% rain the Balanced preset draws 12,000 nearby streaks and 6,240 middle-distance streaks, with rain curtains farther out.

### Fly through the weather

The [cloud flight](http://127.0.0.1:4173/benchmark.html?scene=cloud-pass&quality=high&at=reference) starts below a broken deck. Use **Capture frame** to compare the climb at 2 s and 20 s, the cloud tops at 80 s, the descent at 120 s and the runway mist at 166 s. Try Low for layered clouds or High and Ultra for a view through the volume.

In the [heavy-rain climb](http://127.0.0.1:4173/benchmark.html?scene=cloud-rain&quality=balanced&at=10), the aircraft clears the 80 m mist layer before it reaches cloud base at 150 m above sea level. Rain continues in the gap at 10 s. At 30.65 s lightning illuminates the cloud. At 81.95 s the aircraft is above the deck and a strike below leaves the sky unchanged. The storm clock keeps running, so thunder still follows the strike in the game.

The [70% night approach](http://127.0.0.1:4173/benchmark.html?scene=storm-70&quality=balanced&at=reference) starts paused at the first flash in the matching **71%** recording. Switch between them to compare the same view. At [100% rain](http://127.0.0.1:4173/benchmark.html?scene=storm-100&quality=balanced&at=104.075), look for backlit drops and tire spray during the landing roll. Compare 104.075 s with 106 s to see the lighting return to normal. Replays respect the game's saved **Reduce lightning flashes** setting, which defaults to the system preference for reduced motion. See the [reference frames](BENCHMARK.md#stage-4).

### Replay controls

- Pause and scrub the timeline to inspect a frame. Restart resets the camera and the flight. Space toggles playback when focus is on the scene.
- Drag to orbit and scroll or pinch to zoom. The camera selector offers Chase and Side views, plus Director for the script. The crosshair resets manual adjustments. Press C to restore the default camera.
- Choose **Capture frame** to jump to a reference, then reopen it for **Save PNG** and **Export JSON**. The image excludes controls. The JSON includes camera and rendering settings plus the recorded inputs, wind, wing separation, wheel loads, water contacts and outcome for gameplay. Use `at=reference` or `at=<seconds>` in the URL to load a paused frame.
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

| Preset | Drawing buffer cap | Pixel ratio cap | Shadow map | Nearby flight streaks at 100% rain | Scripted streaks |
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
