import { AutoQuality, chooseProfile } from './auto-quality'
import { allocationLimit, modeLabel, profiles, type GraphicsMode, type Quality } from './quality'
import { buildWorld, type World } from './world'

type Samples = { intervalsMs: number[]; submitMs: number[]; gpuMs: number[] }
const nextFrame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve))

// Keep queries asynchronous. Missing extensions, disjoint queries and a device
// lost during readback must not prevent flight or hold up the next frame.
function timeGpu(world: World, draw: () => void, done: (ms?: number) => void) {
  world.gpuTimer.begin()
  try {
    draw()
  } finally {
    void world.gpuTimer.end().then(
      (result) => done(result?.delta),
      () => done(),
    )
  }
}

async function calibrate(world: World, draw: () => void) {
  const samples: Samples = { intervalsMs: [], submitMs: [], gpuMs: [] }
  for (let i = 0; i < 5; i++) {
    await nextFrame()
    draw()
  }
  let last = await nextFrame()
  const start = last
  for (let i = 0; i < 24 && (i < 12 || last - start < 350); i++) {
    const cpu = performance.now()
    timeGpu(world, draw, (ms) => {
      if (ms && ms > 0) samples.gpuMs.push(ms)
    })
    samples.submitMs.push(performance.now() - cpu)
    const now = await nextFrame()
    samples.intervalsMs.push(now - last)
    last = now
  }
  // Outstanding queries may finish after the profile decision.
  return { ...samples, gpuMs: samples.gpuMs.slice() }
}

// The only expensive profile change in Auto takes place behind the loading
// screen. Neither the calibration draws nor a user-initiated reload tick physics.
export async function openDisplay(
  host: HTMLElement,
  mode: GraphicsMode,
  forceGL: boolean,
  playable: boolean,
  lost: () => void,
  warm: (world: World) => void,
) {
  async function create(quality: Quality) {
    const canvas = document.createElement('canvas')
    host.replaceChildren(canvas)
    return buildWorld(canvas, profiles[quality], forceGL, lost, playable)
  }
  let world = await create(mode === 'auto' ? 'low' : mode)
  let preflight: Samples | undefined
  let disposed = false
  try {
    if (mode === 'auto') {
      const maximum = allocationLimit(
        matchMedia('(pointer: coarse)').matches,
        (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
      )
      preflight = await calibrate(world, () => warm(world))
      const chosen = chooseProfile(preflight.intervalsMs, preflight.submitMs, maximum, preflight.gpuMs)
      if (chosen !== world.profile.id) {
        // Reuse preflight's fallback if WebGPU was unavailable.
        forceGL = world.api === 'WebGL 2'
        disposed = true
        await world.dispose()
        world = await create(chosen)
        disposed = false
      } else {
        // Rotation during calibration happens before the resize handler
        // has a display to update.
        world.resize()
      }
    }
    warm(world)
  } catch (error) {
    if (!disposed) await world.dispose()
    throw error
  }
  const quality = new AutoQuality(mode, world.profile.id)
  let previousCpu = 0
  let gpu: number | undefined
  let freshGpu: number | undefined
  let generation = 0,
    frames = 0,
    pending = false
  function reset() {
    quality.reset()
    previousCpu = frames = 0
    gpu = freshGpu = undefined
    pending = false
    generation++
  }
  // The preceding frame's submission produced the current interval.
  function frame(interval: number, draw: () => void) {
    const { scale, detail } = quality
    // Each query supplies one sample, even when diagnostics keep showing
    // the latest result until the next asynchronous readback.
    if (interval > 0 && frames > 0) quality.sample(interval, previousCpu, freshGpu)
    freshGpu = undefined
    if (scale !== quality.scale) world.resize(quality.scale)
    if (detail !== quality.detail) world.setDetail(quality.detail)
    const start = performance.now()
    if (mode === 'auto' && frames % 8 === 0 && !pending) {
      const epoch = generation
      pending = true
      timeGpu(world, draw, (ms) => {
        if (epoch !== generation) return
        gpu = freshGpu = ms
        pending = false
      })
    } else draw()
    previousCpu = performance.now() - start
    frames++
  }
  function info() {
    return {
      requested: mode,
      profile: world.profile.id,
      backend: world.api,
      effects: world.effects,
      width: world.canvas.width,
      height: world.canvas.height,
      scale: quality.scale,
      detail: quality.detail,
      fps: quality.fps,
      submitMs: previousCpu,
      gpuMs: gpu ?? null,
      preflight,
      changes: quality.changes,
    }
  }
  function summary() {
    const name = modeLabel(world.profile.id)
    return (mode === 'auto' ? 'Auto · ' + name : name) + ' · ' + Math.round(quality.scale * 100) + '%'
  }
  return { world, mode, quality, summary, info, frame, reset }
}
export type Display = Awaited<ReturnType<typeof openDisplay>>

export function download(name: string, data: Blob) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(data)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}

export function exportJSON(name: string, data: unknown) {
  download(name + '.json', new Blob([JSON.stringify(data)], { type: 'application/json' }))
}
