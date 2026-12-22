# A flight model for stalls at Pine Bend

**Implementation update.** [Flight physics v2](README.md) now runs in the playable build. See the [surface solver](src/aerodynamics.ts), [flight integrator](src/simulation.ts) and [wind field](src/weather.ts). The earlier study below records how the decision was made. Its original control mappings and v1 numbers are historical.

**What the new tests measure.** At full mass the settled wing curves give estimated 1 g lift limits of about 49.4 kt clean and 43.8 kt at full flaps. This estimate uses wing lift in a fixed-flow test. The speed at the break in a maneuver depends on loading, angle of attack, power and how quickly the pilot pulls. The [wing tests](tests/aerodynamics.test.ts) also check a 30°/s imposed roll at 30 m/s. The moment damps the roll at 10° and reinforces it at 16° as the descending wing stalls first.

The [spin trials](tests/spins.test.ts) measure rotation from successive quaternions. After entry, the tests hold aft stick for six seconds with rudder and six more with rudder centered, then fly a recovery. They check both directions, both assist settings and a fast descending turn with attached flow. These are gameplay checks. The section polars, lag constants, propeller wake and rotary behavior still need comparison with measured aircraft data for quantitative fidelity.

## Original recommendation

**Recommendation.** Keep the browser game, the 120 Hz clock and the existing route. Replace the attitude controller with control surfaces acting on a six-degree-of-freedom rigid body. Start with six spanwise sections per wing, separate horizontal and vertical tails, and a shared model of the propeller wake. Test a two-section variant alongside it. Adopt a more complex solver only if the simpler model misses a measured behavior.

The [study script](scripts/stall-study.ts) now measures the current build in its first table. Its independent sampling comparison retains the original v1 reference curve.

## What limited the v1 plane

The v1 input mapping gives the down arrow 52% command. Shift plus down and full stick at default sensitivity give 100%. There is an additional reduction to 31% of aft command near the ground at low power with full flaps, unless Shift is held.

The v1 attitude controller converts aft command to a pitch target relative to moving trim. Normal down adds 6.4° and full aft adds 12.3°. These are target offsets, not absolute limits on pitch or angle of attack. As the nose approaches its target the controller backs off the elevator, even if the player keeps pulling. Centering the lateral stick commands wings level. Rudder targets yaw rate.

The v1 wing forces use one angle of attack and one lift curve. A separation latch reduces elevator authority by 92% and inserts a nose-down angular acceleration. The machine can stall and lose height, but the left and right wings have no independent velocities, lift, drag or lever arms. The roll equation uses aileron command and rate damping. The pitch and roll accelerations bypass the aircraft's inertia tensor.

### Measured v1 behavior

Run the following from the project root with Node 24 to repeat the inputs on v2. The current harness stops at impact or after 90 seconds.

```sh
node --experimental-strip-types scripts/stall-study.ts --timing
```

In the original measurements, each run starts from rest with a full tank and uses the game's guidance every second. At 180 seconds the clean airplane is at 107.8 kt indicated, about 369 m above runway elevation and 65% power. The script then holds one input for 90 seconds. Onset means the first tick with the game's stall flag. Peak pitch and sink cover the entire hold.

| Power | Aft input | Time to first stall | IAS there | Peak pitch | Peak sink |
|---|---|---:|---:|---:|---:|
| 65% | ↓ | 66.63 s | 48.60 kt | 18.47° | 9.93 m/s |
| 65% | Shift + ↓ | 21.91 s | 46.77 kt | 24.40° | 13.41 m/s |
| 100% | ↓ | None in 90 s | — | 8.86° | 0.00 m/s |
| 100% | Shift + ↓ | 43.21 s | 47.37 kt | 24.38° | 10.00 m/s |

In a fifth run, two seconds of right rudder at the first full-input stall at 65% power produced **12.4° of sideslip and 0.00° maximum bank** at the reported precision. Increasing the maximum pitch command alone would leave that failure intact.

### What realism means here

Pitch describes where the nose points relative to the horizon. Angle of attack describes where a wing chord points relative to its local airflow. A fast pull can stall a wing in a turn or with the nose below the horizon. The [FAA Airplane Flying Handbook, chapter 5](https://www.faa.gov/sites/faa.gov/files/regulations_policies/handbooks_manuals/aviation/airplane_handbook/06_afh_ch5.pdf#page=12) explains the distinction.

For our conventional-tail tourer I would aim for a clear loss of lift, reduced control effectiveness, a nose break or sustained sink, and possible wing drop under asymmetric loading. A locked **deep stall** is a different case. A high-angle equilibrium with poor pitch recovery authority can occur when the wing wake blankets the tail. The [FAA discussion of tail layout](https://www.faa.gov/regulations_policies/handbooks_manuals/aviation/faa-h-8083-25c.pdf#page=154) and [NASA T-tail research](https://ntrs.nasa.gov/citations/20190000434) describe this behavior. A dramatic dive on every stall would also be misleading. [NASA's low-wing flight tests](https://ntrs.nasa.gov/citations/19870007382) show the importance of configuration. [Outboard wing modifications](https://ntrs.nasa.gov/citations/19870014181) changed departure behavior on another research airplane.

## Options

| Model | What it can resolve | Cost or limitation | Decision |
|---|---|---|---|
| Whole-aircraft force and moment tables, for example [JSBSim](https://jsbsim-team.github.io/jsbsim-reference-manual/user/concepts/forces-and-moments/) | Can reproduce measured stalls and roll-off if the aircraft tables include the relevant angles, rates, sideslip and controls. | Hard to obtain full post-stall data for a fictional airplane. The [C172X configuration](https://github.com/JSBSim-Team/jsbsim/blob/master/aircraft/c172x/c172x.xml#L496-L585) computes a tip angle, but its main lift table uses global angle and hysteresis. A [community WASM wrapper](https://github.com/0x62/jsbsim-wasm) supports browsers and describes itself as early in development. | Useful reference or alternative for a specific aircraft with good data. The engine alone cannot supply missing wing physics. |
| Two independently sampled wings | Different separation on each side produces roll and yaw moments with low complexity. | A single state per side mixes wing root, aileron, tip and propeller wake. A [TU Delft flight-data study](https://repository.tudelft.nl/file/File_aa48def0-54ff-4ffc-9c0a-3f1a8f0653b6?preview=1#page=2) improved lateral results but worsened longitudinal results with a common parameter fit. Its jet parameters are unsuitable for direct transfer. | Build as a comparison using the same solver. |
| Nonlinear strips with local airflow | Progressive stall, differential drag, roll damping changes, control surfaces and localized gusts. [X-Plane](https://www.x-plane.com/desktop/how-x-plane-works/) and FlightGear's YASim illustrate the approach. See [segmentation](https://github.com/FlightGear/flightgear/blob/next/src/FDM/YASim/Wing.cpp#L244-L330), [local forces](https://github.com/FlightGear/flightgear/blob/next/src/FDM/YASim/Model.cpp#L274-L291) and [stall curves](https://github.com/FlightGear/flightgear/blob/next/src/FDM/YASim/Surface.cpp#L264-L303). | Requires airfoil curves and corrections for the finite wing, downwash and wake. The elements alone do not predict spanwise flow. | **Best fit.** Implement directly in TypeScript using our geometry, engine and renderer interfaces. |
| Nonlinear lifting line coupled to sections | Calculates induced flow across the span and interaction with the tail. [Ananda and Selig](https://experts.illinois.edu/en/publications/stallpost-stall-modeling-of-the-longitudinal-characteristics-of-a/) compared a steady longitudinal model with wind-tunnel data for a low-wing light airplane. | More calibration and numerical work beyond peak lift. Static longitudinal validation leaves asymmetric departures and spins unproven. | Use offline to improve the simpler model if needed. |

## What the sampling experiment establishes

The harness holds forward flight at 30 m/s through still air with sea-level density. It uses an idealized 11 m, 16 m² wing with 2:1 linear taper and no twist. Each strip samples its area centroid. A right roll moves the right wing down, increasing its local angle of attack. Before stall the extra lift mainly opposes roll. Past peak lift, the descending wing can lose enough lift to reinforce the roll.

To isolate **sampling**, all resolutions reuse the game's clean whole-wing lift and drag curves as proxy section data. The test sums the local forces normal to the wing plane times their lateral arms. It excludes the existing bank controller, tail, fuselage, propeller, wake and unsteady effects. A single sample at the center produces zero rolling moment from this mechanism. The existing controller still has its own roll damping.

| Total samples across both wings | Rolling moment at 14° | At 16° | RMS difference from dense integration |
|---:|---:|---:|---:|
| 1 | 0 N·m | 0 N·m | 4,107 N·m |
| 2 | −2,065 N·m | +2,683 N·m | 1,023 N·m |
| 8 | −1,739 N·m | +2,635 N·m | 58 N·m |
| 12 | −1,737 N·m | +2,650 N·m | 26 N·m |
| 16 | −1,736 N·m | +2,649 N·m | 14 N·m |
| 24 | −1,738 N·m | +2,652 N·m | 6 N·m |

The example columns impose a 30°/s right roll. Positive reinforces the roll. RMS covers 324 cases at 6–26° in 0.25° steps and roll rates of 10, 20, 30 and 40°/s. The reference uses 384 strips and the same assumptions. This measures numerical convergence only. The actual onset, moment magnitude and sign change require independent data.

On the local arm64 Mac, Node 24.22 measured roughly 0.4 µs per 12-section snapshot, the median of seven warmed batches of 30,000 calls. This is only the frozen wing calculation. It excludes state integration, induced flow, the browser and rendering. It cannot predict frame rates on the iPhone 17 Pro, Pixel 10 or M1 Pro.

## Implementation sequence

1. **Give the pilot authority.** The stick should command elevator and aileron deflection, with rate limits and gentle response near center. Let every device reach the full range without a modifier. Use a progressive keyboard ramp. Keep auto-trim slow and bounded. Freeze it during deliberate pulls and near separation. Fade turn coordination and wings-level help as flow breaks down. Manual rudder takes priority. Add a raw-controls option for comparisons. Keep flare assistance optional.
2. **Integrate actual moments.** Preserve the quaternion, fixed step and contact probes. Use body angular velocity and a positive-definite inertia tensor. Accumulate forces and torques about the center of gravity. For each section use body-frame air-relative velocity at the center plus angular velocity crossed with the section offset, corrected for local wind and induced air motion. Use the component perpendicular to the span to calculate section angle and dynamic pressure. Preserve signed forward velocity through high angles. Include section pitching moment and the force lever arm. Apply tire forces at wheel locations so rotation on takeoff also follows moments.
3. **Use the actual control layout.** The [rendered geometry](src/aircraft.ts#L415) already separates flaps, ailerons and a tip cap. Start at normalized half-wing boundaries 0, .076, .32, .57, .76, .944 and 1. Account for partial spoiler overlap and refine around the propeller wake. Model the horizontal tail, elevator, fin and rudder separately. Include thrust offset, engine reaction torque and propwash over the inboard wing and tail. Specify section incidence and test modest tip washout as a design choice. Avoid arbitrary random wing drops.
4. **Calibrate before adding time history.** Use measured lift, drag and pitching-moment polars through stall, including negative angles and a bounded high-angle extension. [NASA CR-3530](https://ntrs.nasa.gov/citations/19840020667) contains useful section measurements near Reynolds number 2.2 million. Compare the complete aircraft with [NASA full-scale low-wing data](https://ntrs.nasa.gov/citations/19700022370). Correct finite-wing lift and induced drag once. Do not reuse the whole-aircraft drag term on every surface.
5. **Add separation history if needed.** Give each section a persistent attached-flow fraction. A [Goman–Khrabrov model](https://www.cambridge.org/core/journals/journal-of-fluid-mechanics/article/all-you-need-is-time-to-generalise-the-gomankhrabrov-dynamic-stall-model/5DAFFF508F0811B159C53499531D1BDB) lets this fraction lag a static curve with a rate-dependent onset. Use it to distinguish a rapid pull from a gradual deceleration. Fit the lag to data and check the quasi-steady limit. Keep buffet a consequence of separation. Developed spins require additional rotary data, as illustrated by [NASA's spinning-airplane study](https://ntrs.nasa.gov/citations/19880003074).

### Acceptance checks

- Retain the existing fictional full-mass 1 g targets near 50 kt clean and 43.5 kt with full flaps. In a controlled 2 g test, the same configuration should reach its lift limit at approximately √2 times the 1 g speed, allowing for unsteady effects. Measure load factor, not bank alone.
- Record pilot input, actual deflections, angle of attack and separation per section, body rates, moments, normal load, sink, peak bank and altitude lost. Test power-on and idle, slow and rapid entry, sustained aft input and unloading. Inspect both the motion and the chase-camera cues.
- Disable propeller asymmetries and gusts for symmetry tests. Equal left/right inputs must give zero net roll under mirror symmetry. Reverse an imposed roll or localized gust and check mirrored responses. Compare inboard and outboard separation with ailerons and flaps. Re-enable propeller effects and check for physically consistent biases.
- Repeat takeoff, approach, flare, go-around and hard landings. Retain deterministic 30/60/120 Hz replay and 4× time tests with a retuned pilot. Profile the full 120 Hz simulation in the target browsers. Keep physics resolution fixed across graphics tiers.
