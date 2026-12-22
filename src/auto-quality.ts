import type { GraphicsMode, Quality } from './quality.ts'

const interruptionMs = 550 // Match the playable clock's long-frame pause.
const frameMs = 1000 / 30
const budgetMs = 28
const epsilon = 1e-6

function p90(samples: number[]) {
  const sorted = samples.slice().sort((a, b) => a - b)
  return sorted[Math.ceil(sorted.length * 0.9) - 1]
}

/** Pick the initial allocations from a warmed Low run, within the device's memory cap. */
export function chooseProfile(
  samples: number[],
  cpu: number[],
  maximum: Quality,
  gpu: number[] = [],
): Quality {
  if (
    maximum === 'low' ||
    samples.length < 8 ||
    cpu.length < 8 ||
    samples.some((ms) => !Number.isFinite(ms) || ms <= 0 || ms > interruptionMs) ||
    cpu.some((ms) => !Number.isFinite(ms) || ms < 0)
  )
    return 'low'

  const interval = p90(samples)
  const submit = p90(cpu)
  const timings = gpu.filter((ms) => Number.isFinite(ms) && ms > 0)
  // Frame pacing alone cannot reveal spare GPU capacity. When available, also
  // budget measured GPU time against each preset's pixel cap relative to Low.
  const render = timings.length ? p90(timings) : 0
  if (maximum === 'ultra' && interval <= 10 && submit <= 6 && render <= 4) return 'ultra'
  if (maximum !== 'balanced' && interval <= 18 && submit <= 10 && render <= 7) return 'high'
  if (interval <= 26 && submit <= 17 && render <= 16) return 'balanced'
  return 'low'
}

type Setting = 'scale' | 'detail'
type Change = {
  atMs: number
  profile: Quality
  fps: number
  scale: number
  detail: number
  reason: 'overload' | 'probe' | 'rollback'
}

function emptyWindow() {
  return { ms: 0, work: 0, frames: 0, misses: 0, longest: 0, gpu: 0, queries: 0, gpuMisses: 0 }
}

/** Only adjusts live controls. Profile, flight time and simulation inputs stay fixed. */
export class AutoQuality {
  private mode: GraphicsMode
  private profile: Quality
  private cuts = { scale: 0, detail: 0 }
  private log: Change[] = []
  private activeMs = 0
  private window = emptyWindow()
  private rate = 0
  private headroomMs = 0
  private beforeScale = 0
  private probe?: { setting: Setting; interval: number; until: number }
  private retryAt = 0

  constructor(mode: GraphicsMode, profile: Quality) {
    this.mode = mode
    this.profile = profile
  }

  get scale() {
    return (10 - this.cuts.scale) / 10
  }

  get detail() {
    return (4 - this.cuts.detail) / 4
  }

  get fps() {
    const { frames, ms } = this.window
    return this.rate || (frames >= 3 ? Math.round((1000 * frames) / ms) : 0)
  }

  get changes(): readonly Change[] {
    return this.log
  }

  /** Discard timing history across interruptions, retaining live settings and telemetry. */
  reset() {
    this.window = emptyWindow()
    this.rate = this.headroomMs = this.beforeScale = this.retryAt = 0
    this.probe = undefined
  }

  sample(intervalMs: number, cpuMs: number, gpuMs = 0) {
    if (
      !Number.isFinite(intervalMs) ||
      intervalMs <= 0 ||
      intervalMs > interruptionMs ||
      !Number.isFinite(cpuMs) ||
      cpuMs < 0
    ) {
      this.reset()
      return
    }
    const w = this.window
    this.activeMs += intervalMs
    w.ms += intervalMs
    w.longest = Math.max(w.longest, intervalMs)
    w.frames++
    w.work += cpuMs
    if (intervalMs > 34 || cpuMs > budgetMs) w.misses++
    // GPU readbacks are sparse. Divide GPU time only by completed queries.
    if (Number.isFinite(gpuMs) && gpuMs > 0) {
      w.gpu += gpuMs
      w.queries++
      if (gpuMs > budgetMs) w.gpuMisses++
    }
    if (w.ms < 1000 - epsilon) return
    this.window = emptyWindow()
    const interval = w.ms / w.frames
    const work = Math.max(w.work / w.frames, w.gpu / Math.max(1, w.queries))
    const cost = Math.max(interval, work)
    this.rate = Math.round(1000 / interval)
    if (this.mode !== 'auto') return

    // Discount the worst interval for overload and rollback decisions. A single
    // hitch still affects reported FPS and restarts the headroom countdown.
    const sustained = (w.ms - w.longest) / (w.frames - 1)
    const overloaded =
      sustained > frameMs + 0.1 ||
      (w.misses >= 2 && w.misses >= w.frames * 0.1) ||
      (w.gpuMisses >= 2 && w.gpuMisses >= w.queries * 0.1)
    if (this.probe) {
      const regressed = sustained > budgetMs && sustained > this.probe.interval * 1.25
      if (overloaded || regressed) {
        this.adjust(this.probe.setting, 'rollback')
        this.probe = undefined
        this.retryAt = this.activeMs + 30000
        return
      }
      if (this.activeMs >= this.probe.until - epsilon) this.probe = undefined
    }

    if (overloaded) {
      this.headroomMs = 0
      const ineffective = this.beforeScale > 0 && cost >= 0.95 * this.beforeScale
      if (this.detail > 0 && (ineffective || this.scale === 0.6)) {
        this.adjust('detail', 'overload')
      } else if (this.scale > 0.6) {
        this.adjust('scale', 'overload')
        this.beforeScale = cost
      }
      return
    }
    this.beforeScale = 0
    const capped30 = Math.abs(interval - frameMs) < 0.6
    const spare = !w.misses && !w.gpuMisses && work <= 22 && (interval <= 25 || capped30)
    this.headroomMs = spare ? this.headroomMs + w.ms : 0
    if (this.headroomMs < 10000 - epsilon || this.activeMs < this.retryAt - epsilon) return
    if (this.scale === 1 && this.detail === 1) return
    const setting = this.scale < 1 ? 'scale' : 'detail'
    this.probe = { setting, interval, until: this.activeMs + 2000 }
    this.adjust(setting, 'probe')
  }

  private adjust(setting: Setting, reason: Change['reason']) {
    this.cuts[setting] += reason === 'probe' ? -1 : 1
    this.headroomMs = 0
    this.log.push({
      atMs: Math.round(this.activeMs),
      profile: this.profile,
      fps: this.fps,
      scale: this.scale,
      detail: this.detail,
      reason,
    })
  }
}
