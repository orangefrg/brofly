import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { replayTime, type Result } from '../src/benchmark.ts'
import { summarize } from '../src/stats.ts'

/** Assign each sample to the point on the replay when rendering started.
 * Joining separate laps would create artificial five-second windows, so
 * keep the rolling floor in the whole-run summary only. */
export function breakdown(result: Result) {
  const phases = (
    result.capture
      ? [{ label: result.capture.name, end: result.seconds }]
      : [
          { label: 'Fields', end: 14 },
          { label: 'Orbit', end: 38 },
          { label: 'River and alignment', end: 55 },
          { label: 'Final and flare', end: 78 },
          { label: 'Rollout', end: 90 },
        ]
  ).map((p) => ({ ...p, intervals: [] as number[], cpu: 0 }))
  let timestamp = 0
  if (result.submitMs.length !== result.intervalsMs.length)
    throw new Error('Missing CPU or frame intervals')
  for (const [i, ms] of result.intervalsMs.entries()) {
    const t = result.capture ? timestamp / 1000 : replayTime(timestamp / 1000, result.seconds)
    const phase = phases.find((phase) => t < phase.end) ?? phases.at(-1)!
    phase.intervals.push(ms)
    phase.cpu += result.submitMs[i]
    timestamp += ms
  }
  return phases
    .filter((p) => p.intervals.length)
    .map((p) => {
      const { frames, fps, p95, p99, worstMs, hitches } = summarize(p.intervals)
      return {
        phase: p.label,
        frames,
        fps: +fps.toFixed(1),
        p95: +p95.toFixed(2),
        p99: +p99.toFixed(2),
        worstMs: +worstMs.toFixed(2),
        hitches,
        meanCpuMs: +(p.cpu / frames).toFixed(2),
      }
    })
}

if (import.meta.main) {
  if (process.argv.length < 3) throw new Error('Specify a Pine Bend JSON report path.')
  for (const path of process.argv.slice(2)) {
    const raw = readFileSync(path)
    const data = JSON.parse((path.endsWith('.gz') ? gunzipSync(raw) : raw).toString('utf8'))
    if (!['pine-bend-v1', 'pine-bend-flight-v1'].includes(data.scene) || !Array.isArray(data.results))
      throw new Error('Unsupported report format')
    console.log(path, data.created)
    for (const result of data.results as Result[]) {
      const stats = summarize(result.intervalsMs)
      console.log(
        result.backend,
        result.quality,
        result.width + '×' + result.height,
        result.seconds + 's',
        '· average',
        stats.fps.toFixed(2),
        'FPS · five-second floor',
        stats.min5s,
        'FPS ·',
        stats.passed ? 'PASS' : 'MISS',
      )
      console.table(breakdown(result))
    }
  }
}
