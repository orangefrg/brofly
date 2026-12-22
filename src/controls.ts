import { clamp, defaultView } from './flight'
import { analogResponse, PilotKeys, type Axis } from './pilot'
import type { FlightSim } from './simulation'

const el = (id: string) => document.getElementById(id)!
export function flightControls(
  current: () => FlightSim,
  active: () => boolean,
  notice: (s: string) => void,
  togglePause: (guide?: boolean) => void,
  toggleAssists: () => void,
  updateTrims: (message?: string) => void,
) {
  const view = defaultView()
  view.mode = 'Chase'
  const keys = new PilotKeys()
  const cameras = new Map<number, { x: number; y: number }>()
  let stickId = -1,
    powerId = -1,
    brakeId = -1,
    stickX = 0,
    stickY = 0,
    radius = 1
  let roll = 0,
    pitch = 0,
    yaw = 0,
    brake = 0,
    yawStart = 0,
    powerStart = 0,
    initial = 0,
    vertical = false
  const floating = el('floating'),
    knob = el('knob'),
    stick = el('stick'),
    power = el('power'),
    rail = el('rail')
  const reverse = el('reverse') as HTMLInputElement,
    sensitivity = el('sensitivity') as HTMLInputElement
  const center = () => Object.assign(view, defaultView(), { mode: 'Chase' })
  el('camera').onclick = center
  const throttle = (f: number) => {
    current().input.throttle = clamp(f)
  }
  const gear = () => {
    if (!current().toggleGear()) notice('Gear locked on the ground')
  }
  const flaps = (back = false) => {
    const i = current().input
    i.flaps = (i.flaps + (back ? 1 : 0.5)) % 1.5
  }
  const spoilers = () => {
    const i = current().input
    i.spoilers = 1 - i.spoilers
  }
  el('flaps').onclick = (e) => flaps(e.shiftKey)
  el('gear').onclick = gear
  el('spoilers').onclick = spoilers
  const commands = [
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'KeyW',
    'KeyS',
    'KeyA',
    'KeyD',
    'Space',
    'Digit0',
    'Digit1',
    'KeyC',
    'KeyG',
    'KeyF',
    'KeyB',
    'KeyH',
    'KeyT',
    'ShiftLeft',
    'ShiftRight',
  ]
  function nudgeTrim(axis: Axis, direction: number) {
    const sim = current()
    const step = axis === 'pitch' && reverse.checked ? -direction : direction
    sim.setTrim(axis, (Math.round(100 * sim.trim[axis]) + step) / 100)
    const value = Math.round(sim.trim[axis] * 100)
    const name = axis === 'yaw' ? 'Yaw' : axis === 'pitch' ? 'Pitch' : 'Roll'
    updateTrims(name + ' trim ' + (value > 0 ? '+' : '') + value + '%')
  }
  function resetTrim() {
    keys.clearTrim()
    current().resetTrim()
    updateTrims('Trim centered')
  }
  el('resetTrim').onclick = resetTrim
  window.addEventListener('keydown', (e) => {
    if (e.altKey || e.metaKey) return
    // X also works by itself where the browser reserves Ctrl+X for Cut.
    if (active() && e.code === 'KeyX') {
      e.preventDefault()
      if (!e.repeat) resetTrim()
      return
    }
    if (active() && (e.ctrlKey || keys.trimModifier)) {
      if (keys.pressTrim(e.code, nudgeTrim, e.repeat)) {
        e.preventDefault()
        return
      }
    }
    if (e.ctrlKey) return
    // A focused slider owns its own arrow keys for keyboard navigation.
    if (e.target instanceof HTMLInputElement && e.target.type === 'range' && e.code.startsWith('Arrow'))
      return
    if (['KeyP', 'Escape', 'Slash'].includes(e.code) && !e.repeat) {
      e.preventDefault()
      togglePause(e.code === 'Slash')
      return
    }
    if (!active() || !commands.includes(e.code)) return
    if (document.activeElement === rail && ['ArrowUp', 'ArrowDown'].includes(e.code)) {
      throttle(current().input.throttle + (e.code === 'ArrowUp' ? 0.05 : -0.05))
      e.preventDefault()
      return
    }
    if (!e.code.startsWith('Shift')) e.preventDefault()
    if (e.repeat) return
    keys.press(e.code)
    switch (e.code) {
      case 'KeyG':
        gear()
        break
      case 'KeyF':
        flaps(e.shiftKey)
        break
      case 'KeyB':
        spoilers()
        break
      case 'KeyH':
        toggleAssists()
        break
      case 'KeyC':
        center()
        break
      case 'Digit1':
        throttle(1)
        break
      case 'Digit0':
        throttle(0)
        break
    }
  })
  window.addEventListener('keyup', (e) => keys.release(e.code))
  function moveStick(e: PointerEvent) {
    let x = (e.clientX - stickX) / radius,
      y = (e.clientY - stickY) / radius
    const max = Math.max(1, Math.hypot(x, y))
    x /= max
    y /= max
    const gain = Number(sensitivity.value) / 100
    roll = analogResponse(x, 0.135, gain)
    pitch = analogResponse(y, 0.1, gain)
    const indicator = floating.firstElementChild as HTMLElement
    indicator.style.transform = 'translate(-50%,-50%) translate(' + x * 57 + 'px,' + y * 57 + 'px)'
  }
  function beginStick(e: PointerEvent, mouse: boolean) {
    if (stickId !== -1) return
    stickId = e.pointerId
    const rect = stick.getBoundingClientRect()
    stickX = mouse ? e.clientX : rect.x + rect.width / 2
    stickY = mouse ? e.clientY : rect.y + rect.height / 2
    radius = mouse ? 90 : rect.width * 0.35
    if (mouse) {
      floating.style.left = stickX - 84 + 'px'
      floating.style.top = stickY - 84 + 'px'
      floating.hidden = false
    }
    moveStick(e)
  }
  const pinch = () => {
    const [a, b] = Array.from(cameras.values())
    return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
  }
  function movePower(e: PointerEvent) {
    const rect = rail.getBoundingClientRect()
    yaw = analogResponse((e.clientX - yawStart) / 55, 0.19, 0.75)
    if (Math.abs(e.clientY - powerStart) > 8) vertical = true
    if (!vertical) return
    const value = initial + (powerStart - e.clientY) / rect.height
    throttle(value)
    brake = clamp(-value * 6)
  }
  for (const id of ['stick', 'sky', 'power', 'brake']) {
    const node = el(id)
    node.addEventListener('pointerdown', (e) => {
      if (!active()) return
      e.preventDefault()
      node.setPointerCapture(e.pointerId)
      if (id === 'brake') {
        brakeId = e.pointerId
        return
      }
      if (id === 'power') {
        if (powerId !== -1) return
        powerId = e.pointerId
        yawStart = e.clientX
        powerStart = e.clientY
        const r = rail.getBoundingClientRect()
        const position = (r.bottom - e.clientY) / r.height
        initial = current().input.throttle
        vertical = position >= 0 && position <= 1 && Math.abs(initial - position) > 0.1
        if (vertical) initial = position
        movePower(e)
      } else if (id === 'stick') beginStick(e, false)
      else if (e.pointerType === 'mouse' && e.button === 0) beginStick(e, true)
      else cameras.set(e.pointerId, { x: e.clientX, y: e.clientY })
    })
    node.addEventListener('pointermove', (e) => {
      if (e.pointerId === stickId) moveStick(e)
      else if (e.pointerId === powerId) movePower(e)
      else {
        const prev = cameras.get(e.pointerId)
        if (!prev) return
        const before = cameras.size === 2 ? pinch() : 0
        if (!before) {
          view.yaw -= (e.clientX - prev.x) * 0.006
          view.elevation = clamp(view.elevation + (e.clientY - prev.y) * 0.006, -0.62, 1.08)
        }
        prev.x = e.clientX
        prev.y = e.clientY
        if (before) view.zoom = clamp((view.zoom * before) / pinch(), 0.335, 2.4)
      }
    })
    node.addEventListener('contextmenu', (e) => e.preventDefault())
    node.addEventListener('lostpointercapture', (e) => {
      if (e.pointerId === stickId) {
        stickId = -1
        roll = pitch = 0
        floating.hidden = true
      }
      if (e.pointerId === brakeId) brakeId = -1
      if (e.pointerId === powerId) {
        powerId = -1
        brake = yaw = 0
      }
      cameras.delete(e.pointerId)
    })
  }
  window.addEventListener(
    'wheel',
    (e) => {
      if (!active()) return
      e.preventDefault()
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : 1)
      if (e.shiftKey || e.ctrlKey)
        view.zoom = clamp(view.zoom * Math.exp((delta || e.deltaX) * 0.002), 0.335, 2.4)
      else throttle(current().input.throttle - clamp(delta * 0.0009, -0.08, 0.08))
    },
    { passive: false },
  )
  function clear() {
    keys.clear()
    cameras.clear()
    powerId = brakeId = stickId = -1
    brake = yaw = roll = pitch = 0
    floating.hidden = true
    Object.assign(current().input, { pitch: 0, yaw: 0, roll: 0, brake: 0 })
  }
  function sample(dt: number) {
    const i = current().input
    keys.repeatTrim(dt, nudgeTrim)
    const elevator = keys.sample('pitch', dt) || pitch
    i.pitch = reverse.checked ? -elevator : elevator
    i.roll = keys.sample('roll', dt) || roll
    i.yaw = keys.sample('yaw', dt) || yaw
    i.brake = keys.brake || brakeId !== -1 ? 1 : brake
    throttle(i.throttle + keys.throttleDirection * dt * 0.46)
  }
  function paint() {
    const { roll, pitch, yaw, throttle } = current().input
    const y = reverse.checked ? -pitch : pitch
    knob.style.transform = 'translate(-50%,-50%) translate(' + roll * 104 + '%,' + y * 104 + '%)'
    el('pedal').style.left = 50 + yaw * 41 + '%'
    el('handle').style.bottom = el('level').style.height = throttle * 100 + '%'
    rail.setAttribute('aria-valuenow', String(Math.round(throttle * 100)))
  }
  return { view, sample, paint, center, clear }
}
