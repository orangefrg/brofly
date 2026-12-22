# Pine Bend · Graphics baselines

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

Both renderer exports agree on all flight fields at tick 586 and at the final tick. Right main clearance changes from +1.74 mm to −2.06 mm on tick 587. The left main and nose remain above the river. This triggers the existing water-impact crash. Water impulse is unavailable until Stage 7. Both images show a horizontal seam across the foreground water, a useful check for the Stage 5 river material.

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
