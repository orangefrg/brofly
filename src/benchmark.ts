import { summarize } from './stats.ts'
import { defaultView, LOOP } from './flight.ts'
import type { World } from './world.ts'
import { modeLabel } from './quality.ts'
import { createReplay } from './replay.ts'

export type { World }
export const WARMUP = 4
export type Result = Awaited<ReturnType<typeof measure>>
export type Progress = (t: number, elapsed: number, warming: boolean, interval: number) => void

export function replayTime(elapsed: number, seconds: number) {
  return seconds < LOOP ? (LOOP * elapsed) / seconds : elapsed % LOOP
}

function nextFrame(signal: AbortSignal) {
  return new Promise<number>((resolve, reject) => {
    signal.throwIfAborted()
    const id = requestAnimationFrame((time) => {
      signal.removeEventListener('abort', cancel)
      resolve(time)
    })
    function cancel() {
      cancelAnimationFrame(id)
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
  })
}

// Browser frame pacing, not GPU timers. The interval ending on each callback
// belongs to the frame submitted on the previous callback, including the last.
export async function measure(
  world: World,
  seconds: number,
  signal: AbortSignal,
  drawHUD: Progress,
  replay = createReplay('scripted'),
) {
  if (!replay.scripted && seconds !== replay.duration)
    throw new Error('Use one full flight per capture.')
  const view = defaultView()
  if (!replay.scripted) view.mode = 'Chase'
  const { width, height } = world.canvas
  const intervals: number[] = [],
    submitMs: number[] = []
  const startWarm = await nextFrame(signal)
  let last = startWarm
  while (last - startWarm < WARMUP * 1000) {
    // Prime every material, terrain LOD and camera angle, including touchdown.
    const t = ((last - startWarm) / (WARMUP * 1000)) * replay.duration
    replay.draw(world, t, view)
    drawHUD(t, 0, true, 0)
    last = await nextFrame(signal)
  }
  const begin = last
  let elapsed = 0
  while (elapsed < seconds) {
    const t = replay.scripted ? replayTime(elapsed, seconds) : elapsed
    const workloadStart = performance.now()
    replay.draw(world, t, view)
    const submitDuration = performance.now() - workloadStart
    drawHUD(t, elapsed, false, intervals.at(-1) ?? 0)
    const now = await nextFrame(signal)
    if (width !== world.canvas.width || height !== world.canvas.height)
      throw new Error('Resolution changed. Please retry.')
    if (now <= last) continue
    submitMs.push(submitDuration)
    intervals.push(now - last)
    last = now
    elapsed = (now - begin) / 1000
  }
  return {
    backend: world.api,
    streamlines: world.effects?.streamlines,
    width,
    height,
    quality: modeLabel(world.profile.id),
    requestedMode: world.profile.id,
    scale: 1,
    capture: replay.finish(),
    seconds,
    warmupMs: begin - startWarm,
    stats: summarize(intervals),
    meanSubmitMs: submitMs.reduce((a, b) => a + b, 0) / submitMs.length,
    intervalsMs: intervals,
    submitMs,
  }
}
