import { FlightSim, FlightClock, FT, DEG, KT } from './simulation'
import type { Airfoil } from './aerodynamics'
import { groundAt, runway, strips } from './terrain'
import { cloudThickness } from './sky-field'
import {
  defaultSky,
  planingDepthMm,
  rainAt,
  runwayWaterMm,
  Weather,
  type SkySettings,
  type WeatherMode,
} from './weather'
import { configure, guide, navigation } from './guidance'
import { flightControls } from './controls'
import { preferenceKey, reduceFlashes, savedConditions } from './conditions'
import { openDisplay, exportJSON, type Display } from './graphics'
import { initialMode, modeLabel, profiles, saveMode, type GraphicsMode } from './quality'
import { FlightAudio } from './audio'
import { clamp } from './flight'

const el = (id: string) => document.getElementById(id)!
const label = (id: string, text: number | string) => {
  const node = el(id)
  if (node.textContent !== String(text)) node.textContent = String(text)
}
const menu = el('menu') as HTMLDialogElement
const params = new URLSearchParams(location.search)
let mode = initialMode(params.get('quality'))
const graphicsPanel = el('graphics') as HTMLDetailsElement
graphicsPanel.ontoggle = () => {
  if (graphicsPanel.open) graphicsPanel.scrollIntoView({ block: 'nearest' })
}
const modeInputs = document.querySelectorAll<HTMLInputElement>('input[name="quality"]')
function graphicsHint() {
  const text =
    mode === 'auto'
      ? 'Targets 30 fps by adjusting resolution, distant trees and rain detail.'
      : 'Fixed quality · ' +
        (profiles[mode].pixels / 1e6).toFixed(2) +
        ' MP cap · ' +
        profiles[mode].shadow +
        '² shadows'
  label('graphicsHint', text)
  label('graphicsSummary', mode !== display?.mode ? modeLabel(mode) + ' on resume' : display.summary())
  el('applyGraphics').hidden = mode === display?.mode || !!sim.end
  if (display) {
    const { backend, width, height, fps, detail, changes } = display.info()
    const rate = fps ? ' · ' + fps + ' fps' : ''
    label('diagnostics', backend + ' · ' + width + ' × ' + height + rate)
    label(
      'graphicsDetail',
      'Scene detail ' +
        Math.round(detail * 100) +
        '% · ' +
        changes.length +
        (changes.length === 1 ? ' adjustment' : ' adjustments'),
    )
  }
}
for (const input of modeInputs) {
  input.checked = input.value === mode
  input.onchange = () => {
    mode = input.value as GraphicsMode
    saveMode(mode)
    graphicsHint()
  }
}
el('graphicsReport').onclick = () => {
  if (display)
    exportJSON('pine-bend-graphics', {
      ...display.info(),
      flightSeconds: sim.time,
      userAgent: navigator.userAgent,
      viewport: [innerWidth, innerHeight],
      dpr: devicePixelRatio,
    })
}
const clock = (t: number) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')
const heading = (v: number) => String((Math.round(v) + 360) % 360 || 360).padStart(3, '0') + '°'
type Start = 'departure' | 'approach' | 'river' | 'stalls'
let start: Start = 'departure'
let sim = new FlightSim()
let display: Display | undefined
let timer = new FlightClock()
let started = false,
  sound = false,
  last = 0,
  hudTime = 0
let ended = false,
  loading = true
const audio = new FlightAudio()
const conditions = el('conditions') as HTMLDetailsElement
const weather = el('weather') as HTMLSelectElement
const input = (id: string) => el(id) as HTMLInputElement
const speed = input('windSpeed')
const direction = input('windFrom')
const gusts = input('gusts')
const turbulence = input('turbulence')
const rain = input('rain')
const assists = input('assists')
const training = input('streamlines')
const hour = input('hour')
const timePresets = conditions.querySelectorAll<HTMLButtonElement>('[data-hour]')
const cloudCover = input('cloudCover')
const cloudBase = input('cloudBase')
const linked = input('linked')
const clearKm = input('clearKm')
const mist = input('mist')
const mistDepth = input('mistDepth')
const autoHumidity = input('autoHumidity')
const humidity = input('humidity')
const reducedFlash = input('reducedFlash')
const preview = new Weather()
function skySettings(): SkySettings {
  return {
    hour: hour.valueAsNumber,
    cloudCover: cloudCover.valueAsNumber / 100,
    cloudBase: cloudBase.valueAsNumber / FT,
    clearKm: clearKm.valueAsNumber,
    mist: mist.valueAsNumber / 100,
    mistDepth: mistDepth.valueAsNumber,
    humidity: autoHumidity.checked ? null : humidity.valueAsNumber / 100,
    linked: linked.checked,
    reducedFlash: reducedFlash.checked,
  }
}
function restoreSky(settings: Partial<SkySettings>) {
  const number = (value: number | undefined, fallback: number) =>
    value !== undefined && Number.isFinite(value) ? value : fallback
  hour.valueAsNumber = number(settings.hour, defaultSky.hour)
  cloudCover.valueAsNumber = number(settings.cloudCover, defaultSky.cloudCover) * 100
  cloudBase.valueAsNumber = number(settings.cloudBase, defaultSky.cloudBase) * FT
  clearKm.valueAsNumber = number(settings.clearKm, defaultSky.clearKm)
  mist.valueAsNumber = number(settings.mist, defaultSky.mist) * 100
  mistDepth.valueAsNumber = number(settings.mistDepth, defaultSky.mistDepth)
  const override = settings.humidity
  autoHumidity.checked = !Number.isFinite(override)
  if (override != null && Number.isFinite(override)) humidity.valueAsNumber = override * 100
  linked.checked = typeof settings.linked === 'boolean' ? settings.linked : defaultSky.linked
  reducedFlash.checked = reduceFlashes(settings.reducedFlash)
}
const weatherNotes: Record<WeatherMode, string> = {
  steady: 'For a gentle headwind, use 3 kt from 360° with gusts and turbulence at zero.',
  valley: 'Thermals over fields, sink over the river and lift along the hills.',
  microburst:
    'Valley winds plus strong sink and windshear about 1.5 km before Pine Bend. Try Practice approach.',
}
function restoreConditions() {
  const saved = savedConditions()
  restoreSky(saved?.sky ?? {})
  if (!saved) return
  if (typeof saved.mode === 'string' && Object.hasOwn(weatherNotes, saved.mode))
    weather.value = saved.mode
  if (Number.isFinite(saved.speed)) speed.valueAsNumber = saved.speed
  if (Number.isFinite(saved.direction)) direction.valueAsNumber = saved.direction
  if (Number.isFinite(saved.gusts)) gusts.valueAsNumber = saved.gusts
  if (Number.isFinite(saved.turbulence)) turbulence.valueAsNumber = saved.turbulence
  if (Number.isFinite(saved.rain)) rain.valueAsNumber = saved.rain
  if (typeof saved.streamlines === 'boolean') training.checked = saved.streamlines
  if (typeof saved.assists === 'boolean') assists.checked = saved.assists
}
function nearestThreshold() {
  return sim.position.z > (strips[0] + strips[1]) / 2 ? strips[1] : strips[0]
}
function runwayDepth() {
  // Report the worst loaded patch while rolling. In flight, sample the
  // same threshold as the weather preview.
  let depth = -1
  for (const wheel of sim.gearState.wheels) {
    if (sim.time && wheel.paved && wheel.load) depth = Math.max(depth, wheel.waterMm)
  }
  return depth < 0 ? sim.film.depthAt(0, nearestThreshold()) : depth
}
function runwaySurface(depth: number) {
  if (!depth) return 'Dry'
  const surface = depth > planingDepthMm ? 'Standing water' : 'Wet'
  return surface + (depth >= 0.05 ? ' · ' + depth.toFixed(1) + ' mm' : '')
}
function visibility(weather: Weather, x: number, y: number, z: number) {
  const motion = display?.world.chaseState.motion
  const km = weather.visibilityAt(x, y, z, motion?.clouds, motion?.mist)
  return km < 1 ? Math.round(km * 1000) + ' m' : km.toFixed(1) + ' km'
}
function showSky(amount: number, depth: number) {
  preview.rain = amount
  preview.configure(skySettings())
  const env = preview.environment
  const twoDigits = (value: number) => String(value).padStart(2, '0')
  const time = twoDigits(Math.floor(env.hour)) + ':' + twoDigits(Math.round((env.hour % 1) * 60))
  const percent = (value: number) => Math.round(100 * value) + '%'
  const feet = (meters: number) => Math.round(meters * FT).toLocaleString('en-US') + ' ft'
  const readout = (slider: HTMLInputElement, value: string) => {
    label(slider.id + 'Value', value)
    slider.setAttribute('aria-valuetext', value)
  }
  for (const button of timePresets) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.hour) === env.hour))
  }
  readout(hour, time)
  readout(cloudCover, cloudCover.value + '%')
  readout(cloudBase, feet(cloudBase.valueAsNumber / FT))
  readout(clearKm, clearKm.valueAsNumber.toFixed(1) + ' km')
  readout(mist, mist.value + '%')
  readout(mistDepth, mistDepth.value + ' m')
  humidity.disabled = autoHumidity.checked
  if (autoHumidity.checked) humidity.valueAsNumber = Math.round(100 * env.humidity)
  readout(humidity, percent(env.humidity))
  label('skySummary', time + ' · ' + percent(env.cloudCover) + ' cover')
  label('humiditySummary', (autoHumidity.checked ? 'Auto · ' : 'Manual · ') + percent(env.humidity))

  // Preview at eye level on the nearer threshold. Keep the live instruments
  // on the last simulation tick until the pilot applies the new conditions.
  const z = nearestThreshold()
  const ground = groundAt(0, z)
  const field = runway(0, z)
  const range = visibility(preview, 0, ground + 2, z)
  const height = feet(Math.max(0, env.cloudBase - ground))
  const top = feet(env.cloudBase + cloudThickness)
  label(
    'cloudConditions',
    env.cloudCover
      ? percent(env.cloudCover) +
          ' cover · Base ' +
          height +
          ' above ' +
          field +
          '. Tops up to ' +
          top +
          ' MSL.'
      : 'Clear sky over ' + field + '.',
  )
  label(
    'cloudLinkNote',
    env.linked
      ? 'Rain adds cover and lowers the base. Unlink to use the sliders directly.'
      : 'Cloud cover and base follow the sliders independently of rain.',
  )
  label('fogSummary', field + ' · ' + range)
  label('rainConditions', 'Visibility ≈ ' + range + ' at ' + field + ' · ' + runwaySurface(depth))
}
function showConditions() {
  const bearing = direction.valueAsNumber
  const cardinal = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(bearing / 45) % 8]
  const from = heading(bearing) + ' ' + cardinal
  const amount = rain.valueAsNumber / 100
  const shower = amount ? ' · Rain ' + rain.value + '%' : ''
  label(
    'weatherSummary',
    weather.selectedOptions[0].text + shower + (assists.checked ? ' · On' : ' · Off'),
  )
  label('weatherNote', weatherNotes[weather.value as WeatherMode])
  label('speedValue', speed.value + ' kt')
  label('directionValue', from)
  label('gustsValue', gusts.value + '%')
  label('turbulenceValue', turbulence.value + '%')
  const intensity = amount ? rain.value + '%' : 'Off'
  label('rainValue', intensity)
  rain.setAttribute('aria-valuetext', intensity)
  const target = runwayWaterMm(amount)
  const depth = sim.time ? runwayDepth() : target
  showSky(amount, depth)
  const deep = Math.max(target, depth) > planingDepthMm
  el('rainEffect').classList.toggle('caution', deep)
  label(
    'rainEffect',
    depth && !amount
      ? 'Water will drain gradually. ' +
          (deep ? 'Aquaplaning is still possible.' : 'Allow room to stop.')
      : deep
        ? 'Aquaplaning possible. Braking and steering may fade at speed.'
        : amount
          ? 'Less runway grip. Allow more room to stop.'
          : 'Rain reduces visibility and runway grip.',
  )
  speed.setAttribute('aria-valuetext', speed.value + ' knots')
  direction.setAttribute('aria-valuetext', from)
  gusts.setAttribute('aria-valuetext', gusts.value + '%')
  turbulence.setAttribute('aria-valuetext', turbulence.value + '%')
  label(
    'assistNote',
    assists.checked
      ? 'Auto-trim and wings level with the stick centered. Rudder input overrides turn coordination.'
      : 'Manual flight. Manage pitch, bank and rudder together.',
  )
}
function applyAssists() {
  sim.assists = assists.checked
  label('mode', sim.assists ? 'Assisted' : 'Manual')
  el('mode').setAttribute('aria-pressed', String(sim.assists))
}
function applyConditions() {
  sim.weather.mode = weather.value as WeatherMode
  sim.weather.gusts = gusts.valueAsNumber / 100
  sim.weather.turbulence = turbulence.valueAsNumber / 100
  sim.weather.rain = rain.valueAsNumber / 100
  sim.weather.configure(skySettings())
  applyAssists()
  // The menu specifies the source bearing. World wind points toward +X east and +Z south.
  const bearing = (direction.valueAsNumber - 360) / DEG
  const wind = Math.round((speed.valueAsNumber / KT) * 10) / 10
  sim.wind.set(-Math.sin(bearing) * wind, 0, Math.cos(bearing) * wind)
  const { x, y, z } = sim.position
  sim.weather.sample(x, y, z, sim.time, sim.wind, sim.localWind)
}
function saveConditions() {
  showConditions()
  try {
    localStorage.setItem(
      preferenceKey,
      JSON.stringify({
        mode: weather.value,
        speed: speed.valueAsNumber,
        direction: direction.valueAsNumber,
        gusts: gusts.valueAsNumber,
        turbulence: turbulence.valueAsNumber,
        rain: rain.valueAsNumber,
        sky: skySettings(),
        assists: assists.checked,
        streamlines: training.checked,
      }),
    )
  } catch {
    // The browser may have no storage space left.
  }
}
restoreConditions()
showConditions()
applyConditions()
conditions.addEventListener('input', saveConditions)
for (const button of timePresets) {
  button.onclick = () => {
    hour.valueAsNumber = Number(button.dataset.hour)
    saveConditions()
  }
}

// Both arrays start at the root. CSS reverses the left row to read tip to tip.
const panels = Array.from({ length: 12 }, (_, i) => {
  const panel = document.createElement('i')
  el(i < 6 ? 'leftWing' : 'rightWing').append(panel)
  return panel
})
function separationLevel({ speed, critical, alpha, separation }: Airfoil) {
  const proximity = speed > 8 ? clamp((Math.abs(alpha) - critical + 0.043) / 0.043) : 0
  return Math.max(Math.round(proximity * 4), Math.round(clamp(separation) * 8))
}
function airData() {
  const { x, y, z } = !started && display ? display.world.chaseState.motion.wind : sim.localWind
  const kt = Math.round(Math.hypot(x, z) * KT)
  const from = Math.atan2(-x, z)
  const vertical = Math.round(y * 10) / 10
  const wind = kt ? heading(from * DEG) + ' ' + kt + ' kt' : 'Calm'
  label('wind', wind)
  label('verticalWind', (vertical > 0 ? '+' : '') + vertical.toFixed(1))
  const arrow = el('windArrow')
  arrow.style.transform = 'rotate(' + (from - sim.heading) + 'rad)'
  arrow.style.visibility = kt ? 'visible' : 'hidden'
  el('windHud').classList.toggle('danger', sim.shear)
  el('windHud').classList.toggle('rising', vertical > 0.1)
  el('windHud').classList.toggle('sinking', vertical < -0.1)
  const angle = (Math.round(sim.alpha * DEG * 10) / 10).toFixed(1) + '°'
  label('alpha', angle)
  let left = 0,
    right = 0
  for (let i = 0; i < panels.length; i++) {
    // Each bar covers the fixed strip and any panel hinged to it.
    const strip = sim.sections[i]
    const stalled = strip.stalled || strip.panel?.stalled
    const bar = panels[i]
    const level = Math.max(separationLevel(strip), strip.panel ? separationLevel(strip.panel) : 0)
    const state = stalled ? 'stalled' : level ? 'separating' : ''
    if (bar.className !== state) bar.className = state
    bar.style.height = 4 + Math.max(level, stalled ? 5 : 0) + 'px'
    if (stalled) {
      if (i < 6) left++
      else right++
    }
  }
  const meter = el('wingHud')
  meter.classList.toggle('danger', sim.spinning || sim.stall)
  meter.setAttribute(
    'aria-label',
    `Angle of attack ${angle}. Stalled sections on left wing ${left} of 6, right wing ${right} of 6.`,
  )
}
let noticeId = 0
function notice(message: string) {
  clearTimeout(noticeId)
  label('notice', message)
  el('notice').hidden = false
  noticeId = window.setTimeout(() => (el('notice').hidden = true), 2300)
}
const active = () => !loading && !menu.open && !sim.end
function toggleAssists() {
  if (!active()) return
  assists.checked = !assists.checked
  applyAssists()
  saveConditions()
  hudTime = 0
  notice(sim.assists ? 'Assisted flight' : 'Manual flight')
}
el('mode').onclick = toggleAssists

// A non-modal panel leaves the throttle and stick available to other fingers.
const trims = el('trims')
const trimPanel = el('trimPanel')
const trimFeedback = el('trimFeedback')
let trimFeedbackId = 0
function showTrims(open: boolean, keyboard = false) {
  trimFeedback.hidden = true
  trimPanel.hidden = !open
  trims.setAttribute('aria-expanded', String(open))
  if (keyboard) (open ? el('pitchTrim') : trims).focus({ preventScroll: true })
}
trims.onclick = (event) => {
  if (active()) showTrims(trimPanel.hidden, event.detail === 0)
}
el('closeTrim').onclick = (event) => showTrims(false, event.detail === 0)
const trimRows = (['pitch', 'roll', 'yaw'] as const).map((axis) => {
  const slider = el(axis + 'Trim') as HTMLInputElement
  slider.oninput = () => {
    sim.setTrim(axis, slider.valueAsNumber / 100)
    updateTrims()
  }
  // Return arrow keys to flight after a drag. Tab users retain slider focus.
  slider.onpointerup = slider.onpointercancel = () => slider.blur()
  const center = el(axis + 'Center')
  center.onclick = () => {
    sim.setTrim(axis, 0)
    updateTrims()
  }
  return { axis, slider, center, previous: NaN }
})
function updateTrims(message?: string) {
  if (message && trimPanel.hidden) {
    clearTimeout(trimFeedbackId)
    trimFeedback.textContent = message
    trimFeedback.hidden = false
    trimFeedbackId = window.setTimeout(() => (trimFeedback.hidden = true), 1800)
  }
  let changed = false
  for (const row of trimRows) {
    const { axis, slider, center } = row
    const value = Math.round(sim.trim[axis] * 100)
    if (value === row.previous) continue
    changed = true
    row.previous = value
    if (slider.valueAsNumber !== value) slider.valueAsNumber = value
    const signed = (value > 0 ? '+' : '') + value + '%'
    const direction =
      axis === 'pitch' ? (value > 0 ? 'nose up' : 'nose down') : value > 0 ? 'right' : 'left'
    slider.setAttribute('aria-valuetext', value ? signed + ' ' + direction : 'Centered')
    label(axis + 'Value', signed)
    center.classList.toggle('trimmed', value !== 0)
  }
  if (changed) {
    trims.classList.toggle(
      'trimmed',
      trimRows.some((row) => row.previous !== 0),
    )
    trims.title =
      'Trims · ' + trimRows.map(({ axis }) => axis + ' ' + el(axis + 'Value').textContent).join(' · ')
  }
}
updateTrims()
const controls = flightControls(() => sim, active, notice, pause, toggleAssists, updateTrims)
function soundState() {
  el('sound').setAttribute('aria-pressed', String(sound))
  el('soundPath').setAttribute('d', sound ? 'M15 8q4 4 0 8M18 5q7 7 0 14' : 'm16 10 5 5m0-5-5 5')
  if (!sound || menu.open) audio.mute()
  else
    void audio.enable().catch(() => {
      sound = false
      soundState()
      notice('Sound unavailable in this browser')
    })
}
el('sound').onclick = () => {
  sound = !sound
  soundState()
}

// Capture a single physics tick so fuel, speeds and strut loads agree, even
// if a settings change is pending while the simulation is paused.
function flightData() {
  const speed = Math.hypot(sim.velocity.x, sim.velocity.z)
  const power = sim.powerKW.toFixed(1) + ' kW'
  label('powerSummary', power + ' · ' + sim.flow.toFixed(1) + ' kg/h')
  label('msl', Math.round(sim.position.y * FT).toLocaleString('en-US') + ' ft')
  label('atmosphere', sim.temperature.toFixed(1) + ' °C · ' + sim.density.toFixed(3) + ' kg/m³')
  const { x, y, z } = sim.position
  label('visibility', visibility(sim.weather, x, y, z))
  const amount = rainAt(sim.weather.environment, x, y, z, display?.world.chaseState.motion.clouds)
  label('localRain', amount ? Math.max(1, Math.round(100 * amount)) + '%' : 'None')
  label('relativeHumidity', Math.round(100 * sim.weather.environment.humidity) + '%')
  label('runwaySurface', runwaySurface(runwayDepth()))
  label('airspeeds', started ? Math.round(sim.ias) + ' / ' + Math.round(sim.airspeed * KT) + ' kt' : '—')
  label('groundspeed', Math.round(speed * KT) + ' kt')
  label('shaft', power + ' · ' + Math.round(sim.surfaces.rpm) + ' RPM')
  label('fuelFlow', sim.flow.toFixed(1) + ' kg/h')
  label('consumption', speed > 1 ? ((100 * sim.flow) / (3.6 * speed)).toFixed(1) + ' kg' : '—')
  const gear = sim.gearState
  for (const [index, w] of gear.wheels.entries()) {
    const cell = (row: string, value: number | string) => {
      el(row).children[index + 1].textContent = String(value)
    }
    cell('travel', Math.round(w.compression * 1000))
    cell('peakTravel', Math.round(w.peakCompression * 1000))
    cell('wheelSpeed', Math.round((Math.abs(w.omega) * 30) / Math.PI))
    cell('wheelSlip', w.load && speed > 1 ? Math.round(Math.abs(w.slip) * 100) + '%' : '—')
    cell('wheelFilm', w.load ? (sim.time ? w.waterMm : runwayDepth()).toFixed(2) : '—')
    cell('waterLift', w.load ? Math.round(w.aquaplaning * 100) + '%' : '—')
  }
  label('skidDistance', Math.round(gear.skidDistance) + ' m')
  label('aquaplaneDistance', Math.round(gear.aquaplaneDistance) + ' m')
  label('rolloutDistance', sim.touchdown ? Math.round(gear.rolloutDistance) + ' m' : '—')
}

function pause(help = false) {
  if (loading) return
  if (menu.open) {
    if (!sim.end) resume()
    return
  }
  controls.clear()
  showTrims(false)
  audio.mute()
  const used = (sim.initialFuel - sim.fuel).toFixed(2)
  const { end } = sim
  label(
    'kicker',
    start === 'river'
      ? 'Practice · River crossing'
      : sim.spinPractice
        ? 'Practice · Stalls & spins'
        : sim.practice
          ? 'Practice · Pine Bend'
          : 'Mill Field → Pine Bend',
  )
  label('title', end?.title ?? (help ? 'Flight guide' : 'Flight paused'))
  label(
    'detail',
    end?.detail ??
      (sim.spinPractice
        ? Math.round(sim.height * FT).toLocaleString('en-US') + ' ft AGL'
        : 'Runway 36 · ' + (sim.distance / 1000).toFixed(1) + ' km to go') +
        ' · Wind ' +
        el('wind').textContent,
  )
  label(
    'report',
    clock(sim.time) +
      ' elapsed · ' +
      used +
      ' kg fuel used' +
      (sim.touchdown ? ' · ' + sim.impact.toFixed(1) + ' m/s impact' : '') +
      (!end && sim.flow > 0
        ? ' · ' + (sim.fuel / sim.flow).toFixed(1) + ' h fuel at current power'
        : ''),
  )
  el('resume').hidden = !!end
  el('apply').hidden = !!end
  conditions.open = false
  showConditions()
  flightData()
  label('resume', started ? 'Resume flight' : 'Back to runway')
  graphicsPanel.open = false
  graphicsHint()
  const guidePanel = el('guide') as HTMLDetailsElement
  guidePanel.open = help
  el('retry').hidden = !sim.settling
  menu.classList.toggle('settling', sim.settling)
  menu.showModal()
  menu.scrollTop = 0
  if (help) guidePanel.focus({ preventScroll: true })
}
menu.addEventListener('cancel', (e) => e.preventDefault())
function resume() {
  applyConditions()
  menu.close()
  menu.classList.remove('settling')
  last = 0
  hudTime = 0
  if (mode !== display?.mode) {
    void load(params.get('backend') === 'webgl')
    return
  }
  display.reset()
  soundState()
}
function restart(from: Start) {
  controls.clear()
  controls.center()
  ended = false
  start = from
  started = from !== 'departure'
  const fuel = Number((el('quantity') as HTMLSelectElement).value)
  sim =
    from === 'river'
      ? FlightSim.riverApproach(fuel)
      : new FlightSim(from === 'approach', fuel, from === 'stalls')
  updateTrims()
  timer = new FlightClock()
  el('notice').hidden = true
  resume()
}
el('help').onclick = () => pause(true)
el('pause').onclick = () => pause()
el('resume').onclick = resume
el('retry').onclick = () => restart(start)
el('restart').onclick = () => restart('departure')
el('practice').onclick = () => restart('approach')
el('stalls').onclick = () => restart('stalls')
el('riverPractice').onclick = () => restart('river')
el('apply').onclick = el('applyGraphics').onclick = resume
el('windHud').onclick = () => {
  if (!active()) return
  pause()
  conditions.open = true
  conditions.scrollIntoView({ block: 'nearest' })
  weather.focus({ preventScroll: true })
}
el('fullscreen').hidden = !document.fullscreenEnabled
el('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await document.documentElement.requestFullscreen()
    label('fullscreen', document.fullscreenElement ? 'Exit full screen' : 'Full screen')
  } catch {
    label('fullscreen', 'Full screen unavailable')
  }
}
function suspend() {
  if (active() && (started || sound)) pause()
  else controls.clear()
  last = 0
}
window.addEventListener('blur', suspend)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) suspend()
})
window.addEventListener('resize', () => {
  display?.world.resize()
  display?.reset()
  if (menu.open) graphicsHint()
  last = 0
  hudTime = 0
})
const ticks = el('ticks')
for (let j = -42; j <= 42; j++) {
  const item = document.createElement('span')
  item.style.left = j * 25 + 'px'
  if (j % 3 === 0) {
    item.className = 'major'
    const value = (j * 5 + 360) % 360
    item.textContent =
      value % 90 === 0 ? ['N', 'E', 'S', 'W'][value / 90] : String(value).padStart(3, '0')
  }
  ticks.append(item)
}
let action: ReturnType<typeof guide>[2]
el('assist').onclick = () => {
  if (!action || !active()) return
  if (action === '4× time' || action === '1× time') timer.fast = !timer.fast && sim.canSkip
  else configure(sim, action)
  hudTime = 0
}

function instruments() {
  airData()
  const { input: i, surfaces: s, position: p } = sim
  const { delta, altitude, error } = navigation(sim)
  const final = !sim.spinPractice && sim.airborne && (p.z < 6500 || (i.flaps === 1 && p.z < 10000))
  const distance = sim.distance
  const remaining =
    p.z < 0 && p.z >= -1100 && Math.abs(p.x) < 20
      ? Math.max(0, Math.round(1100 + p.z)) + ' m left'
      : distance < 1000
        ? Math.round(distance) + ' m'
        : (distance / 1000).toFixed(1) + ' km'
  el('lesson').hidden = !sim.spinPractice
  el('route').hidden = sim.spinPractice
  label('remaining', sim.spinPractice ? 'Practice' : remaining)
  el('runway').hidden = sim.spinPractice
  label('elapsed', clock(sim.time) + (timer.fast ? ' · 4×' : ''))
  label('heading', heading(sim.heading * DEG))
  ticks.style.transform = 'translateX(' + -sim.heading * DEG * 5 + 'px)'
  const marker = el('bearing')
  marker.style.left =
    'calc(50% + ' +
    clamp(delta * 5, -ticks.parentElement!.clientWidth * 0.41, ticks.parentElement!.clientWidth * 0.41) +
    'px)'
  marker.hidden = p.z < 0 || sim.spinPractice
  el('nav').hidden = sim.spinPractice || !sim.airborne || p.z < 0 || (!!sim.touchdown && sim.grounded)
  label(
    'course',
    final
      ? Math.abs(p.x) < 2
        ? 'Aligned'
        : Math.round(Math.abs(p.x)) + ' m ' + (p.x > 0 ? 'right' : 'left')
      : 'To strip ' + heading(sim.heading * DEG + delta),
  )
  label(
    'glide',
    final
      ? Math.abs(error) < 6
        ? 'On slope'
        : Math.round(Math.abs(error) * FT) + ' ft ' + (error > 0 ? 'high' : 'low')
      : Math.round(sim.height * FT) + ' ft AGL',
  )
  label('ias', Math.round(sim.ias))
  const agl = final || sim.spinPractice
  label('altLabel', agl ? 'Height AGL' : 'Altitude')
  label('alt', Math.round(Math.max(0, agl ? sim.height : altitude) * FT).toLocaleString('en-US'))
  const climb = sim.grounded ? 0 : Math.round(sim.velocity.y * FT * 6) * 10
  label('vs', (climb > 0 ? '+' : '') + climb)
  label('fuel', Number((sim.fuel / 1.2).toFixed(1)))
  el('fuel').classList.toggle('low', sim.fuel < 6)
  label('percent', Math.round(i.throttle * 100))
  label('rpm', Math.round(s.rpm / 10) * 10)
  label('degrees', Math.round(s.flaps * 30) + '°')
  label(
    'lock',
    sim.damage ? 'Failed' : sim.wheels ? 'Down' : s.gear > 0.001 ? (i.gear ? '↓' : '↑') : 'Up',
  )
  label('spoilerState', s.spoilers === 1 ? 'On' : s.spoilers > 0 ? 'Moving' : 'Off')
  const skidding = sim.grounded && sim.gearState.skidding
  label('brakeState', skidding ? 'Skid' : i.brake > 0 ? 'On' : 'Hold')
  el('brake').classList.toggle('skid', skidding)
  el('gear').classList.toggle('locked', sim.wheels)
  el('gear').classList.toggle('active', !sim.wheels && (s.gear > 0 || final))
  el('spoilers').classList.toggle('active', !!i.spoilers)
  el('flaps').classList.toggle('active', !!i.flaps)
  el('brake').classList.toggle('pressed', !!i.brake)
  el('horizon').style.transform = 'rotate(' + -sim.bank + 'rad)'
  label('bank', 'Bank ' + Math.abs(Math.round(sim.bank * DEG)) + '°')
  const [phase, hint, button, alert] = guide(sim, timer.fast)
  label('phase', phase)
  label('hint', hint)
  el('cue').classList.toggle('alert', !!alert)
  if (alert) el('notice').hidden = true
  action = button
  el('assist').hidden = !button
  label('assist', button ?? '')
}

function frame(now: number) {
  requestAnimationFrame(frame)
  if (!display || loading || document.hidden) return
  const elapsed = last ? (now - last) * 0.001 : 0
  if (menu.open) {
    if (sim.settling) {
      last = now
      sim.advanceWater(Math.min(0.55, elapsed))
      display.world.fly(sim, controls.view, 0, false, training.checked)
      if (!sim.settling) menu.classList.remove('settling')
    }
    return
  }
  if (elapsed > 0.55 && started) {
    pause()
    return
  }
  if (!last) display.reset()
  last = now
  const dt = Math.min(0.55, elapsed)
  const screen = display
  screen.frame(elapsed * 1000, () => {
    if (!started) {
      controls.sample(dt)
      started = sim.input.throttle > 0
      if (!started) sim.actuate(dt, true)
    }
    if (started) {
      const wasFast = timer.fast
      timer.advance(dt, sim, controls.sample, screen.world.captureStep)
      if (wasFast && !timer.fast) notice('Back to real time')
    }
    screen.world.fly(sim, controls.view, started ? 0 : dt, false, training.checked)
    audio.storm(screen.world.chaseState.motion.storm)
    controls.paint()
  })
  if (now - hudTime >= 70 || !hudTime || sim.end) {
    hudTime = now
    instruments()
    audio.update({
      rpm: sim.surfaces.rpm,
      throttle: sim.engineThrottle,
      airspeed: sim.airspeed,
      groundSpeed: Math.hypot(sim.velocity.x, sim.velocity.z),
      skid: sim.gearState.skid,
      rumble: sim.gearState.rumble,
      grounded: sim.grounded,
      stall: sim.warning,
      separation: sim.aero.separated,
      brake: sim.input.brake,
    })
  }
  if (sim.end && !ended) {
    ended = true
    pause()
  }
}

function failure() {
  loading = true
  menu.close()
  audio.mute()
  el('load').hidden = false
  el('load').querySelector('span')!.textContent = 'Graphics interrupted. Reload with WebGL 2 to retry.'
  el('recover').hidden = false
}
el('recover').onclick = () => location.assign('?backend=webgl&quality=balanced')
async function load(gl: boolean, chase = display?.world.chaseState) {
  loading = true
  el('load').hidden = false
  el('recover').hidden = true
  el('load').querySelector('span')!.textContent =
    mode === 'auto' ? 'Calibrating graphics…' : 'Preparing the valley…'
  const old = display
  display = undefined
  try {
    await old?.world.dispose()
    display = await openDisplay(el('sky'), mode, gl, true, failure, (world) => {
      if (chase) world.restoreChase(chase)
      world.fly(sim, controls.view, 0, false, training.checked)
    })
    instruments()
    last = 0
    el('load').hidden = true
    loading = false
    if (document.hidden) suspend()
    else soundState()
  } catch (error) {
    console.error(error)
    if (!gl) void load(true, chase)
    else failure()
  }
}
requestAnimationFrame(frame)
void load(params.get('backend') === 'webgl')
