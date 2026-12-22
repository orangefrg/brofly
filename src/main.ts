import {
  bufferSize,
  initialMode,
  modeLabel,
  profiles,
  qualities,
  saveMode,
  type Quality,
  type GraphicsMode,
} from './quality'
import { openDisplay, download, exportJSON, type Display } from './graphics'
import { createReplay, sceneTitles, sceneName } from './replay'
import { reduceFlashes, savedConditions } from './conditions'
import { defaultView, clamp, type View } from './flight'
import { DT, KT } from './simulation'
import { measure, WARMUP, type World, type Result } from './benchmark'

const byId = (id: string) => document.getElementById(id)!
const button = (id: string) => byId(id) as HTMLButtonElement
const select = (id: string) => byId(id) as HTMLSelectElement
const seek = byId('seek') as HTMLInputElement
const panel = byId('panel') as HTMLDialogElement
const sky = byId('sky')
const api = select('api'),
  preset = select('preset'),
  duration = select('duration')
const url = new URLSearchParams(location.search)
let forceGL = url.get('backend') === 'webgl'
let mode = initialMode(url.get('quality'))
const reducedFlash = reduceFlashes(savedConditions()?.sky?.reducedFlash)
const training = byId('streamlines') as HTMLInputElement
training.checked = url.get('streamlines') === '1'
let replay = createReplay(sceneName(url.get('scene')), reducedFlash, training.checked)
let display: Display | undefined
const sceneMenu = select('scene')
for (const [value, title] of Object.entries(sceneTitles)) sceneMenu.add(new Option(title, value))
sceneMenu.value = replay.name
let world: World | undefined,
  loading = false,
  running: AbortController | undefined,
  deviceLost = false
let view = defaultView(),
  playing = true,
  dirty = true,
  time = 0,
  last = 0,
  lastHud = 0
let currentPanel: 'benchmark' | 'display' | 'results' | 'frame' = 'benchmark'
let notice = 0
const clock = (t: number) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')
// Round tick boundaries up so pasting the displayed time into ?at= never
// drops the final physics step (e.g. tick 586 is 4.883333… seconds).
function frameTime(t: number) {
  if (replay.scripted) return t.toFixed(3)
  const tick = Math.floor(t / DT + 1e-8)
  return (Math.ceil(tick * DT * 10000 - 1e-8) / 10000).toFixed(4)
}
function message(s: string) {
  clearTimeout(notice)
  byId('toast').textContent = s
  byId('toast').hidden = false
  notice = window.setTimeout(() => (byId('toast').hidden = true), 4200)
}
function setPlaying(on: boolean) {
  if (on && time >= replay.duration) time = 0
  playing = on
  byId('play').setAttribute('aria-label', on ? 'Pause' : 'Play')
  byId('play').title = (on ? 'Pause' : 'Play') + ' (Space)'
  byId('playIcon').setAttribute('d', on ? 'M5 4h5v16H5zm9 0h5v16h-5z' : 'M6 3l14 9-14 9z')
  dirty = true
  last = 0
}
function setView(v: View) {
  view = v
  select('camera').value = v.mode
  byId('cameraName').textContent = v.mode
  byId('reset').hidden = v.yaw === 0 && v.zoom === 1 && v.elevation === 0
  dirty = true
}

const latest: number[] = []
function hud(t: number, position: number, total: number, interval: number, force = false) {
  if (interval > 0) {
    latest.push(interval)
    if (latest.length > 42) latest.shift()
  }
  const now = performance.now()
  if (!force && now - lastHud < 100) return
  lastHud = now
  const f = replay.readings(t)
  byId('speed').textContent = Math.round(f.speed * KT).toString()
  byId('height').textContent = Math.round(f.height * 3.28084).toString()
  byId('distanceLabel').textContent = f.z > 0 ? 'To runway' : 'Remaining'
  const meters = f.z > 0 ? f.z : 1100 + f.z
  byId('distance').textContent =
    meters >= 1200 ? (meters / 1000).toFixed(2) : Math.round(meters).toString()
  byId('distUnit').textContent = meters >= 1200 ? 'km' : 'm'
  byId('clock').textContent = !playing && !running ? frameTime(position) + 's' : clock(position)
  byId('length').textContent = clock(total)
  seek.max = String(total)
  seek.value = String(position)
  seek.style.setProperty('--progress', (position / total) * 100 + '%')
  const avg = latest.reduce((a, b) => a + b, 0) / latest.length
  byId('fps').textContent = Number.isFinite(avg) ? String(Math.round(1000 / avg)) : '–'
  const spark = latest
    .map(
      (ms, i) => (i === 0 ? 'M' : 'L') + (i * 1.5).toFixed(1) + ' ' + clamp(ms * 0.49, 1, 24).toFixed(2),
    )
    .join(' ')
  byId('spark').setAttribute('d', spark || 'M0 13H62')
}
function abort(reason: string) {
  running?.abort(new Error(reason))
}
async function load(gl: boolean, detail: GraphicsMode) {
  if (loading) throw new Error('Renderer initialization already in progress.')
  loading = true
  sceneMenu.disabled = true
  deviceLost = false
  byId('loader').hidden = false
  byId('recover').hidden = true
  byId('loading').textContent = gl ? 'Preparing WebGL 2…' : 'Preparing Pine Bend…'
  try {
    const old = world
    world = undefined
    if (old) await old.dispose()
    display = undefined
    const lose = () => {
      if (!world) return
      deviceLost = true
      abort('Graphics device lost. Run interrupted.')
      message('Graphics device lost. Rebuilding the scene.')
      forceGL = true
      setTimeout(() => void load(true, mode).catch(showFailure), 0)
    }
    display = await openDisplay(sky, detail, gl, !replay.scripted, lose, (w) =>
      replay.draw(w, running ? 0 : time, view),
    )
    world = display.world
    byId('backend').textContent = world.api
    if (!gl && world.api === 'WebGL 2') message('WebGPU unavailable. Using WebGL 2.')
    latest.length = 0
    last = 0
    dirty = true
    byId('loader').hidden = true
    return world
  } finally {
    loading = false
    sceneMenu.disabled = !!running
  }
}
function showFailure(error: unknown) {
  console.error(error)
  byId('loader').hidden = false
  byId('loading').textContent =
    'Could not load the scene. ' + (error instanceof Error ? error.message : String(error))
  byId('recover').hidden = false
}
byId('recover').onclick = () => {
  forceGL = true
  mode = 'balanced'
  void load(true, mode).catch(showFailure)
}

function animate(now: number) {
  requestAnimationFrame(animate)
  if (!world || !display || loading || deviceLost || running || document.hidden || panel.open) {
    last = 0
    return
  }
  if (!dirty && !playing) return
  const dt = last ? now - last : 0
  if (!last) display.reset()
  if (playing) {
    time += Math.max(0, dt) / 1000
    if (time >= replay.duration) {
      if (replay.scripted) time %= replay.duration
      else {
        time = replay.duration
        setPlaying(false)
      }
    }
  }
  const activeWorld = world
  display.frame(playing ? dt : 0, () => replay.draw(activeWorld, time, view))
  hud(time, time, replay.duration, playing ? dt : 0, dirty)
  last = playing ? now : 0
  dirty = false
}
function configureReplay(keepView = false) {
  byId('trainingField').hidden = byId('flowKey').hidden = replay.scripted
  const director = select('camera').options[0]
  director.disabled = director.hidden = !replay.scripted
  const name = sceneTitles[replay.name]
  seek.step = replay.scripted ? '0.05' : String(DT)
  seek.setAttribute('aria-label', replay.scripted ? 'Approach timeline' : name + ' timeline')
  sky.setAttribute('aria-label', name + '. Drag to orbit, pinch or scroll to zoom.')
  if (!keepView) setView({ ...defaultView(), mode: replay.scripted ? 'Director' : 'Chase' })
}
sceneMenu.onchange = () => {
  const previous = replay
  replay = createReplay(sceneName(sceneMenu.value), reducedFlash, training.checked)
  const compare = replay.comparison !== null && previous.comparison === replay.comparison
  configureReplay(compare)
  const link = new URL(location.href)
  link.searchParams.set('scene', replay.name)
  // Compare the same tick and orbit while changing crosswind or rainfall.
  if (compare) {
    if (!playing) link.searchParams.set('at', frameTime(time))
    else link.searchParams.delete('at')
    dirty = true
    last = 0
  } else {
    link.searchParams.delete('at')
    time = 0
    setPlaying(true)
  }
  history.replaceState(null, '', link)
  if (!compare || !world) void load(forceGL, mode).catch(showFailure)
}
byId('play').onclick = () => setPlaying(!playing)
byId('restart').onclick = () => {
  time = 0
  configureReplay()
  setPlaying(true)
}
seek.oninput = () => {
  setPlaying(false)
  time = seek.valueAsNumber
  dirty = true
  last = 0
}
seek.onpointerdown = () => setPlaying(false)
select('camera').onchange = () =>
  setView({ ...defaultView(), mode: select('camera').value as View['mode'] })
byId('reset').onclick = () => setView({ ...defaultView(), mode: view.mode })
const points = new Map<number, PointerEvent>()
sky.onpointerdown = (e) => {
  if (running) return
  sky.setPointerCapture(e.pointerId)
  points.set(e.pointerId, e)
}
sky.onpointermove = (e) => {
  const old = points.get(e.pointerId)
  if (!old || running) return
  const other = [...points.values()].find((p) => p !== old)
  if (other) {
    const dist = (a: PointerEvent) =>
      Math.max(1, Math.hypot(other.clientX - a.clientX, other.clientY - a.clientY))
    view.zoom = clamp((view.zoom * dist(old)) / dist(e), replay.scripted ? 0.62 : 0.335, 2)
  } else {
    view.yaw -= (e.clientX - old.clientX) * 0.006
    view.elevation = clamp(view.elevation + (e.clientY - old.clientY) * 0.005, -0.48, 1.1)
  }
  points.set(e.pointerId, e)
  setView(view)
}
sky.onlostpointercapture = (e) => {
  points.delete(e.pointerId)
}
sky.onwheel = (e) => {
  e.preventDefault()
  if (!running) {
    view.zoom = clamp(view.zoom * Math.exp(e.deltaY * 0.001), replay.scripted ? 0.62 : 0.335, 2)
    setView(view)
  }
}
function applyTraining() {
  replay.setTraining(training.checked)
  const link = new URL(location.href)
  if (training.checked) link.searchParams.set('streamlines', '1')
  else link.searchParams.delete('streamlines')
  history.replaceState(null, '', link)
  dirty = true
}
training.onchange = applyTraining
document.onkeydown = (e) => {
  if (panel.open || running || loading) return
  if (
    e.code === 'Space' &&
    !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLSelectElement)
  ) {
    e.preventDefault()
    setPlaying(!playing)
  }
  if (e.key.toLowerCase() === 'c') configureReplay()
  if (!replay.scripted && e.code === 'KeyV' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
    training.checked = !training.checked
    applyTraining()
    message(
      training.checked
        ? 'Cyan · attached flow   /   Amber · separated flow'
        : 'Training streamlines off',
    )
  }
}
if (!document.fullscreenEnabled) byId('full').hidden = true
byId('full').onclick = () =>
  void (document.fullscreenElement ? document.exitFullscreen() : byId('app').requestFullscreen()).catch(
    () => message('Full screen is unavailable.'),
  )
window.addEventListener('resize', () => {
  abort('Viewport changed. Discarded the interrupted comparison.')
  if (!loading) world?.resize()
  dirty = true
  last = 0
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) abort('Tab hidden. Discarded the interrupted comparison.')
  last = 0
  dirty = true
  latest.length = 0
})

interface Report {
  scene: string
  created: string
  userAgent: string
  dpr: number
  viewport: number[]
  requested: string
  results: Result[]
  skipped: string[]
}
let report: Report | undefined
let runNumber = 0
function showPanel(which: typeof currentPanel) {
  if (running || loading) return
  currentPanel = which
  byId('panelTitle').textContent = {
    benchmark: 'Run benchmark',
    display: 'Graphics',
    results: 'Benchmark results',
    frame: 'Capture frame',
  }[which]
  byId('form').hidden = which === 'results' || which === 'frame'
  byId('framePanel').hidden = which !== 'frame'
  byId('results').hidden = which !== 'results'
  if (which === 'display' || which === 'benchmark') {
    const compare = which === 'benchmark'
    api.replaceChildren(
      ...(compare
        ? [
            new Option('WebGPU → WebGL 2', 'both'),
            new Option('WebGL 2 → WebGPU', 'reverse'),
            new Option('WebGPU only', 'gpu'),
            new Option('WebGL 2 only', 'gl'),
          ]
        : [new Option('WebGPU · Auto fallback', 'gpu'), new Option('WebGL 2', 'gl')]),
    )
    api.value = compare ? (runNumber % 2 ? 'reverse' : 'both') : forceGL ? 'gl' : 'gpu'
    byId('apiLabel').textContent = compare ? 'Run order' : 'Preferred API'
    byId('durationField').hidden = !compare || !replay.scripted
    byId('previous').hidden = !report
    preset.replaceChildren(...qualities.map((id) => new Option(modeLabel(id), id)))
    if (!compare) preset.add(new Option('Auto', 'auto'), 0)
    preset.value = compare ? (world?.profile.id ?? 'balanced') : mode
    refreshHint()
  }
  if (!panel.open) panel.showModal()
}
function refreshHint() {
  const compare = currentPanel === 'benchmark'
  const requested = preset.value as GraphicsMode
  const [w, h] = bufferSize(
    sky.clientWidth,
    sky.clientHeight,
    devicePixelRatio,
    profiles[requested === 'auto' ? (world?.profile.id ?? 'low') : requested],
  )
  const both = api.value === 'both' || api.value === 'reverse'
  byId('go').textContent = compare ? (both ? 'Run comparison' : 'Start benchmark') : 'Apply'
  const target = requested === 'auto' ? 'Auto targets 30 fps.' : w + ' × ' + h + ' px.'
  const pass = replay.scripted
    ? duration.value === '15'
      ? '6× quick scan.'
      : 'Fixed camera and resolution.'
    : sceneTitles[replay.name] + ' · ' + replay.duration + 's per pass.'
  byId('hint').textContent = compare
    ? target +
      ' ' +
      pass +
      ' ' +
      WARMUP +
      's warmup per renderer. Keep the tab visible and at the same size.'
    : 'Active · ' +
      display?.summary() +
      ' · ' +
      world?.canvas.width +
      ' × ' +
      world?.canvas.height +
      ' px. ' +
      target +
      ' Comparisons use a fixed preset.'
}
api.onchange = preset.onchange = duration.onchange = refreshHint
byId('perf').onclick = () => showPanel('display')
byId('benchmark').onclick = byId('again').onclick = () => showPanel('benchmark')
byId('previous').onclick = () => showPanel('results')
byId('close').onclick = () => panel.close()
panel.onclose = () => {
  last = 0
  dirty = true
}
panel.onclick = (e) => {
  if (e.target !== panel) return
  const r = panel.getBoundingClientRect()
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
    panel.close()
}
byId('cancel').onclick = () => abort('Benchmark stopped. Partial results discarded.')
byId('go').onclick = () => {
  panel.close()
  if (currentPanel === 'display') {
    mode = preset.value as GraphicsMode
    saveMode(mode)
    forceGL = api.value === 'gl'
    void load(forceGL, mode).catch(showFailure)
  } else
    void benchmark(
      api.value,
      replay.scripted ? Number(duration.value) : replay.duration,
      preset.value as Quality,
    )
}

function results(data: Report) {
  const captures = data.results
  const first = captures[0]
  const header = document.createElement('tr')
  function cell(row: HTMLTableRowElement, text: string, head = false) {
    const td = document.createElement(head ? 'th' : 'td')
    td.textContent = text
    row.append(td)
    return td
  }
  cell(header, 'Frame pacing', true)
  captures.forEach((r) => cell(header, r.backend, true))
  byId('head').replaceChildren(header)
  byId('rows').replaceChildren()
  const entries: [string, (r: Result) => string][] = [
    ['Average FPS', (r) => r.stats.fps.toFixed(1)],
    ['Lowest 5s FPS', (r) => r.stats.min5s?.toFixed(1) ?? '–'],
    ['95th percentile', (r) => r.stats.p95.toFixed(1) + ' ms'],
    ['99th percentile', (r) => r.stats.p99.toFixed(1) + ' ms'],
    ['CPU submit · mean', (r) => r.meanSubmitMs.toFixed(2) + ' ms'],
    ['Hitches over 100 ms', (r) => String(r.stats.hitches)],
    ['30 FPS target', (r) => (r.stats.passed ? 'Pass' : 'Miss')],
  ]
  for (const [title, formatter] of entries) {
    const row = document.createElement('tr')
    cell(row, title)
    captures.forEach((r) => {
      const td = cell(row, formatter(r))
      if (title === '30 FPS target') td.className = r.stats.passed ? 'good' : 'warn'
    })
    byId('rows').append(row)
  }
  byId('specs').textContent = [
    first.capture ? sceneTitles[first.capture.name] : sceneTitles.scripted,
    first.quality,
    first.width + ' × ' + first.height,
    first.seconds === 15 ? '15s scan · 6× speed' : clock(first.seconds) + ' per pass',
  ].join('  ·  ')
  byId('explain').textContent =
    data.skipped.join(' ') +
    (first.seconds === 15 ? ' Quick scan only.' : '') +
    ' Target is 30+ FPS in every 5s window and p95 ≤ 34 ms. CPU time includes scene updates and submission. Display refresh can limit FPS.'
  report = data
  showPanel('results')
}
byId('download').onclick = () => {
  if (!report) return
  exportJSON('pine-bend-' + report.created.replace(/[:.]/g, '-'), report)
}

function frameName() {
  return [
    'pine-bend',
    replay.name,
    frameTime(time),
    world?.api.replaceAll(' ', ''),
    world?.profile.id,
  ].join('-')
}
byId('capture').onclick = () => {
  if (!world || !display || loading || running) return
  setPlaying(false)
  replay.draw(world, time, view)
  const info = display.info()
  byId('frameSpec').textContent =
    sceneTitles[replay.name] +
    ' · ' +
    frameTime(time) +
    's\n' +
    info.backend +
    ' · ' +
    display.summary() +
    ' · ' +
    info.width +
    ' × ' +
    info.height
  const snapshot = replay.snapshot(time)
  const stats =
    'tick' in snapshot
      ? 'Tick ' +
        snapshot.tick +
        ' · ' +
        (snapshot.outcome?.title ??
          (snapshot.stall ? 'Stalled' : snapshot.touchdown ? 'Rollout' : 'In progress')) +
        '. JSON includes inputs, weather, wing separation and wheel loads.'
      : 'Scripted approach v1. JSON includes the aircraft pose and camera settings.'
  byId('frameDetails').textContent = stats + ' Save PNG for a view without controls.'
  byId('referenceTimes').replaceChildren(
    ...replay.references.map((t) => {
      const reference = document.createElement('button')
      reference.textContent = 'Go to ' + Number(frameTime(t)) + 's'
      reference.onclick = () => {
        time = t
        configureReplay()
        panel.close()
      }
      return reference
    }),
  )
  showPanel('frame')
}
byId('frameImage').onclick = () => {
  if (!world) return
  const name = frameName()
  // Read immediately after submission, before the back buffer is discarded.
  replay.draw(world, time, view)
  world.canvas.toBlob((blob) => {
    if (blob) download(name + '.png', blob)
    else message('Could not capture this frame.')
  }, 'image/png')
}
byId('frameData').onclick = () => {
  if (!display || !world) return
  replay.draw(world, time, view)
  exportJSON(frameName(), {
    scene: replay.scene,
    recording: replay.name,
    seconds: time,
    view: replay.camera(view),
    graphics: display.info(),
    viewport: [sky.clientWidth, sky.clientHeight],
    dpr: devicePixelRatio,
    frame: replay.snapshot(time),
  })
}

async function benchmark(order: string, seconds: number, detail: Quality) {
  const controller = (running = new AbortController())
  const { signal } = controller
  const data: Report = {
    scene: replay.scene,
    created: new Date().toISOString(),
    userAgent: navigator.userAgent,
    dpr: devicePixelRatio,
    viewport: [sky.clientWidth, sky.clientHeight],
    requested: order,
    results: [],
    skipped: [],
  }
  const sequence =
    order === 'both' ? [false, true] : order === 'reverse' ? [true, false] : [order === 'gl']
  const playingBefore = playing
  const beforeView = view
  const beforeAPI = world?.api
  let done = false
  byId('app').classList.add('running')
  byId('passText').hidden = byId('cancel').hidden = false
  seek.disabled = button('perf').disabled = true
  configureReplay()
  try {
    if (document.hidden) throw new Error('Keep the tab visible to benchmark.')
    for (const [index, gl] of sequence.entries()) {
      const w = await load(gl, detail)
      signal.throwIfAborted()
      if (!gl && w.api === 'WebGL 2') {
        data.skipped.push('WebGPU unavailable on this device. Only WebGL 2 can be measured here.')
        continue
      }
      const first = data.results[0]
      if (first && (w.canvas.width !== first.width || w.canvas.height !== first.height))
        throw new Error('Resolution changed. Please retry.')
      const tag = index + 1 + '/' + sequence.length + ' · ' + w.api
      const result = await measure(
        w,
        seconds,
        signal,
        (t, elapsed, warm, dt) => {
          const label = tag + (warm ? ' · Warmup' : '')
          if (byId('passText').textContent !== label) byId('passText').textContent = label
          hud(t, elapsed, seconds, dt)
        },
        replay,
      )
      data.results.push(result)
    }
    if (!data.results.length) throw new Error(data.skipped.join(' ') || 'No renderer initialized.')
    if (sequence.length === 2) runNumber++
    done = true
  } catch (error) {
    if (!world) showFailure(error)
    else message(error instanceof Error ? error.message : String(error))
  } finally {
    running = undefined
    setView(beforeView)
    setPlaying(playingBefore)
    byId('app').classList.remove('running')
    byId('passText').hidden = byId('cancel').hidden = true
    sceneMenu.disabled = seek.disabled = button('perf').disabled = false
    latest.length = 0
    hud(time, time, replay.duration, 0, true)
    if (
      world &&
      !loading &&
      !deviceLost &&
      (world.api !== beforeAPI || display?.mode !== mode || !replay.scripted)
    ) {
      await load(forceGL, mode).catch(showFailure)
    }
    if (done) results(data)
  }
}
configureReplay()
if (url.has('at')) {
  const at = url.get('at') === 'reference' ? replay.references[0] : Number(url.get('at'))
  if (Number.isFinite(at)) {
    time = clamp(at, 0, replay.duration)
    setPlaying(false)
  }
}
requestAnimationFrame(animate)
void load(forceGL, mode).catch(showFailure)
