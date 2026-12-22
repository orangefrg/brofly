const windowMs = 5000
const epsilonMs = 1e-6 // One nanosecond of tolerance for repeated fractional frame times.

/**
 * Each interval ends at a rendered frame. Count completions in (start, start + 5s]
 * for every complete window. The count can only drop when a frame leaves the
 * left edge, so checking time zero and each completion covers all possible minima.
 */
function slowestWindow(intervals: number[]): number | null {
  let end = 0
  let span = 0
  let fewest = Infinity
  for (let start = 0; start < intervals.length; start++) {
    while (end < intervals.length && span + intervals[end] <= windowMs + epsilonMs) {
      span += intervals[end++]
    }
    if (end === intervals.length && span < windowMs - epsilonMs) break
    if (end === start) return 0 // A single stall outlasted the entire window.
    fewest = Math.min(fewest, end - start)
    span -= intervals[start]
  }
  return fewest === Infinity ? null : (fewest * 1000) / windowMs
}

/**
 * Summarize one uninterrupted foreground capture in milliseconds. Percentiles
 * use nearest rank. The caller owns warmup exclusion and simulation integrity.
 */
export function summarize(intervals: number[]) {
  const frames = intervals.length
  let durationMs = 0
  let hitches = 0
  for (const ms of intervals) {
    if (!Number.isFinite(ms) || ms <= 0) {
      throw new RangeError('Frame intervals must be finite and positive')
    }
    durationMs += ms
    if (ms > 100) hitches++
  }

  const sorted = intervals.slice().sort((a, b) => a - b)
  const percentile = (p: number) => sorted[Math.ceil((frames * p) / 100) - 1] ?? 0
  const p95 = percentile(95)
  const min5s = slowestWindow(intervals)

  return {
    frames,
    durationMs,
    fps: durationMs ? (frames * 1000) / durationMs : 0,
    p50: percentile(50),
    p95,
    p99: percentile(99),
    worstMs: sorted[frames - 1] ?? 0,
    hitches,
    min5s,
    passed: min5s !== null && min5s >= 30 && p95 <= 34,
  }
}

export type FrameStats = ReturnType<typeof summarize>
