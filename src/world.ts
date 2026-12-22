import * as T from 'three/webgpu'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { mountains, playableMountains, shower } from './alpine'
import { daylightAt } from './daylight'
import { reflectionLayer } from './river'
import { createLandscape } from './landscape'
import { createAircraft } from './aircraft'
import { createAirflow } from './airflow'
import { createAirframeRain, type AirframeRainSnapshot } from './airframe-rain'
import { airport, contactShadow, playableAirport } from './airport'
import { createSky } from './clouds'
import { FlightMotion } from './flight-motion'
import { createSpray } from './spray'
import { createFlightRain } from './rain'
import { createSkidMarks } from './skid-marks'
import { clamp, flightAt, type View } from './flight'
import { terrainAt } from './terrain'
import { fogDensity, rainAt } from './weather'
import { bufferSize, type QualityProfile } from './quality'
import type { FlightSim } from './simulation'

export type API = 'WebGPU' | 'WebGL 2'
export type World = Awaited<ReturnType<typeof buildWorld>>

let skyData: Promise<T.DataTexture> | undefined

async function startRenderer(canvas: HTMLCanvasElement, antialias: boolean, forceWebGL: boolean) {
  const renderer = new T.WebGPURenderer({ canvas, antialias, alpha: false, forceWebGL })
  const ready = renderer.init()
  if (forceWebGL) return ready
  // Three falls back on a rejected device request. An unanswered request
  // must also leave a way to fly. Only time device setup, never asset loads.
  let timer: number | undefined
  const stalled = new Promise<undefined>((resolve) => {
    timer = window.setTimeout(resolve, 6000)
  })
  try {
    if (await Promise.race([ready, stalled])) return renderer
  } finally {
    clearTimeout(timer)
  }
  // A late WebGPU device must not bind to the fallback canvas.
  void ready.then(() => renderer.dispose()).catch(() => {})
  const fallback = document.createElement('canvas')
  canvas.replaceWith(fallback)
  return new T.WebGPURenderer({ canvas: fallback, antialias, alpha: false, forceWebGL: true }).init()
}

export async function buildWorld(
  canvas: HTMLCanvasElement,
  profile: QualityProfile,
  forceGL: boolean,
  lost: () => void,
  playable = false,
) {
  const hdr = await (skyData ??= new HDRLoader()
    .loadAsync(import.meta.env.BASE_URL + 'qwantani_sunset_puresky_2k.hdr')
    .catch((error) => {
      skyData = undefined
      throw error
    }))
  const antialias = playable && (profile.id === 'high' || profile.id === 'ultra')
  const renderer = await startRenderer(canvas, antialias, forceGL)
  canvas = renderer.domElement as HTMLCanvasElement
  const api: API =
    'isWebGPUBackend' in renderer.backend && renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2'
  renderer.onDeviceLost = lost
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.94
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(45, 1, 0.44, playable ? 34000 : 23500)
  const sky = hdr.clone()
  sky.mapping = T.EquirectangularReflectionMapping
  scene.background = scene.environment = sky
  scene.backgroundIntensity = 0.24
  scene.environmentIntensity = 0.4
  scene.backgroundRotation.y = scene.environmentRotation.y = 1.797
  const clearDensity = fogDensity(0)
  const fog = new T.FogExp2(0x919aaa, clearDensity)
  scene.fog = fog
  const motion = new FlightMotion()
  const clouds = playable
    ? createSky(scene, sky, fog, motion.clouds, motion.mist, profile.id)
    : undefined
  const ambient = new T.HemisphereLight(0xfff6ee, 0xbaa996, 0.65)
  const overcast = new T.Color(0xcadbf1)
  const wetGround = new T.Color(0x818d94)
  const moon = new T.Color(0x9fbeff)
  const dusk = new T.Color(0xffa968)
  const sun = new T.DirectionalLight(0xffd2a0, 2.05)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(profile.shadow)
  sun.shadow.normalBias = 0.013
  sun.shadow.bias = -0.0004
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 82 })
  sun.shadow.camera.updateProjectionMatrix()
  const gl = api === 'WebGL 2' ? canvas.getContext('webgl2') : null
  const landscape = createLandscape(profile, playable, gl?.getParameter(gl.MAX_TEXTURE_SIZE), clouds),
    peaks = clouds ? playableMountains(profile, clouds, sun) : mountains(profile),
    rain = playable ? createFlightRain(profile) : shower(profile),
    plane = createAircraft(playable)
  const airflow = playable ? createAirflow(profile) : null
  const skin = playable ? createAirframeRain(profile, plane.root, motion.clouds) : null
  if (airflow && skin) scene.add(airflow.root, skin.root)
  const contact = contactShadow(playable)
  const marks = playable ? createSkidMarks() : null
  const spray = 'fly' in rain ? createSpray(profile, rain.light) : null
  const windsockWind = new T.Vector3()
  const strips: ReturnType<typeof playableAirport>[] = []
  scene.add(landscape.root, plane.root, rain.mesh, peaks, sun, sun.target, contact, ambient)
  if (marks && spray && 'fly' in rain) {
    sun.layers.enable(reflectionLayer)
    ambient.layers.enable(reflectionLayer)
    plane.root.traverse((part) => part.layers.enable(reflectionLayer))
    const arrival = playableAirport(undefined, rain.light, clouds?.transmittance)
    const departure = playableAirport(arrival, rain.light, clouds?.transmittance)
    departure.root.position.z = 20000
    strips.push(arrival, departure)
    scene.add(arrival.root, departure.root, marks.mesh, spray.mesh)
    rain.mesh.visible = false
    // Keep distant ridges outside the collision region. A fog-colored
    // apron joins the last rolling hills to the base of the range.
    const apron = new T.Mesh(
      new T.PlaneGeometry(38000, 56000),
      new T.MeshBasicMaterial({ color: 0x798785 }),
    )
    apron.rotation.x = -Math.PI / 2
    apron.position.set(0, -34, 10000)
    scene.add(apron)
  } else scene.add(airport())
  let scale = 1
  function resize(newScale = scale) {
    scale = newScale
    const { clientWidth: w, clientHeight: h } = canvas
    const [width, height] = bufferSize(w, h, window.devicePixelRatio, profile)
    renderer.setSize(
      Math.max(1, Math.round(width * scale)),
      Math.max(1, Math.round(height * scale)),
      false,
    )
    camera.aspect = w && h ? w / h : 1
    camera.fov = T.MathUtils.radToDeg(
      2 * Math.atan(Math.tan(Math.PI / 8) * Math.max(1, 1.17 / camera.aspect)),
    )
    camera.updateProjectionMatrix()
  }
  resize()
  function render(t: number, view: View) {
    const f = flightAt(t)
    const ac = plane.root
    ac.position.set(f.x, f.y + 0.06, f.z)
    ac.rotation.set(f.pitch, f.yaw, f.bank, 'YXZ')
    plane.update(t, f.rollout)
    sun.target.position.copy(ac.position)
    sun.position.set(f.x + 16, f.y + 9, f.z - 38)
    const az = view.yaw + (view.mode === 'Director' ? f.camYaw : view.mode === 'Side' ? 1.203 : 0)
    const radius = clamp(
      16.2 * view.zoom * Math.max(1, 1.46 / camera.aspect) * Math.min(1, camera.aspect / 1.17),
      9,
      38,
    )
    const pitch = clamp(0.195 + view.elevation + 0.043 * Math.abs(Math.sin(az)), -0.33, 1.365)
    const dist = Math.cos(pitch) * radius
    camera.position.set(
      f.x + dist * Math.sin(az),
      Math.max(1.1, ac.position.y + radius * Math.sin(pitch)),
      f.z + dist * Math.cos(az),
    )
    camera.lookAt(f.x, ac.position.y + 0.065 * radius, f.z)
    contact.visible = f.height < 20
    contact.position.set(f.x, 0.103, f.z)
    contact.material.opacity = 0.69 * Math.exp(-0.53 * f.height)
    landscape.update(t, camera)
    if ('update' in rain) rain.update(t, camera, f.speed)
    renderer.render(scene, camera)
    return f
  }
  let chaseHeading = 0,
    chaseTilt = 0
  function restoreChase(state: {
    heading: number
    tilt: number
    motion: FlightMotion
    skin?: AirframeRainSnapshot
  }) {
    chaseHeading = state.heading
    chaseTilt = state.tilt
    motion.copy(state.motion)
    skin?.restore(state.skin)
  }
  function chase(sim: FlightSim, dt: number) {
    if (sim.time < 0.1) {
      chaseHeading = sim.heading
      chaseTilt = sim.pitch
      return
    }
    const blend = 1 - Math.exp(-6 * dt)
    const delta = sim.heading - chaseHeading
    // Looking down a vertical flight path makes Euler heading ambiguous.
    // Hold the horizon during autorotation so the wing drop remains visible.
    const follow = sim.spinning ? 0 : clamp((Math.cos(sim.pitch) - 0.12) / 0.35)
    const slew = 1.75 * dt
    chaseHeading += clamp(Math.atan2(Math.sin(delta), Math.cos(delta)) * blend, -slew, slew) * follow
    chaseTilt += (sim.pitch - chaseTilt) * blend
  }
  // Both the live clock and recorded input stream call this after every
  // solver tick, including the intervening ticks on a long forward seek.
  function captureStep(sim: FlightSim) {
    const dt = motion.advance(sim)
    chase(sim, dt)
    marks?.update(sim)
    spray?.step(sim)
    airflow?.step(sim, motion.time)
    skin?.step(sim, motion.time)
  }
  function fly(sim: FlightSim, view: View, previewDt: number, captured = false, training = false) {
    const ac = plane.root
    const { x, y, z } = sim.position
    ac.position.copy(sim.position)
    ac.quaternion.copy(sim.orientation)
    if (sim.time === 0) {
      motion.advance(sim, captured ? 0 : previewDt)
      chase(sim, 0)
      marks?.update(sim)
    }
    const { time } = motion
    plane.update(time, 0, sim.surfaces, sim.gearState.wheels, motion.phase)
    peaks.position.set(x * 0.66, 0, z - 1000 * peaks.scale.z)
    sun.target.position.copy(sim.position)
    const env = sim.weather.environment
    const clock = daylightAt(env.hour, time)
    sun.position.copy(sim.position).addScaledVector(clock.direction, 42)
    const h = sim.height
    contact.visible = h < 16
    contact.position.set(x, terrainAt(x, z) + 0.104, z)
    contact.rotation.set(-Math.PI / 2, -sim.heading, 0, 'YXZ')
    contact.material.opacity = 0.44 * Math.exp(-0.75 * h)
    const az = view.yaw - chaseHeading + (view.mode === 'Side' ? 1.203 : 0)
    // Leave room for a vertical wingspan between the cue and the instruments.
    // Keep a fixed distance through the maneuver so a wing drop never pumps the zoom.
    const practiceFraming =
      sim.spinPractice && camera.aspect > 1 ? 1.22 + 0.33 * clamp((600 - canvas.clientHeight) / 200) : 1
    const radius = clamp(
      19.8 *
        view.zoom *
        practiceFraming *
        Math.max(1, 1.46 / camera.aspect) *
        Math.min(1, camera.aspect / 1.17),
      6.6,
      48,
    )
    const tilt = clamp(
      0.238 + view.elevation - chaseTilt * 0.32 + 0.04 * Math.abs(Math.sin(az)),
      -0.45,
      1.35,
    )
    const d = radius * Math.cos(tilt)
    const cx = x + d * Math.sin(az),
      cz = z + d * Math.cos(az)
    camera.position.set(cx, Math.max(terrainAt(cx, cz) + 0.85, y + radius * Math.sin(tilt)), cz)
    // Leave room for the control deck on shorter displays.
    const lift = clamp((canvas.clientHeight - 535) / 300)
    camera.lookAt(x, y + radius * (0.008 + 0.044 * lift), z)
    // A paused weather edit can be painted before the next physics tick.
    motion.updateStorm(sim, camera.position)
    const pulse = motion.storm.flash
    clouds?.update(env, clock, pulse, camera, renderer, time, motion.rain)
    sun.intensity = env.direct * clock.direct + 1.8 * pulse
    sun.color
      .setHex(0xfff4df)
      .lerp(dusk, clock.twilight)
      .lerp(moon, 1 - clock.daylight)
      .lerp(overcast, Math.max(env.cover, pulse))
    ambient.intensity = env.ambient * (0.18 + 0.82 * clock.daylight) + 2.6 * pulse
    ambient.color
      .setHex(0xfff6ee)
      .lerp(overcast, env.cover)
      .lerp(moon, 1 - clock.daylight)
    ambient.groundColor
      .setHex(0xbaa996)
      .lerp(wetGround, env.cover)
      .lerp(moon, 1 - clock.daylight)
    renderer.toneMappingExposure = env.exposure
    for (const strip of strips) {
      sim.weather.sample(-34, 6.1, strip.root.position.z - 61, time, sim.wind, windsockWind)
      strip.update(time, sim.film, windsockWind)
    }
    if ('fly' in rain) {
      const eye = camera.position
      rain.fly(
        camera,
        rainAt(env, eye.x, eye.y, eye.z, motion.clouds),
        motion.wind,
        sim.velocity,
        motion.rain,
        sim,
        time,
        clock.direction,
        clock.daylight,
        pulse,
      )
    }
    spray?.update(sim, camera, time)
    airflow?.update(sim, camera, time, training)
    skin?.update(sim, camera, time)
    landscape.update(time, camera, sim, spray?.wake)
    renderer.render(scene, camera)
  }
  async function dispose() {
    renderer.onDeviceLost = () => {}
    landscape.dispose()
    clouds?.dispose()
    skin?.dispose()
    const resources = new Set<T.Material | T.BufferGeometry | T.Texture>()
    scene.traverse((obj) => {
      if ('geometry' in obj && obj.geometry instanceof T.BufferGeometry) resources.add(obj.geometry)
      if ('material' in obj && obj.material instanceof T.Material) {
        resources.add(obj.material)
        for (const value of Object.values(obj.material))
          if (value instanceof T.Texture) resources.add(value)
      }
      if (obj instanceof T.InstancedMesh) obj.dispose()
    })
    resources.forEach((r) => r.dispose())
    sun.shadow.dispose()
    sky.dispose()
    await renderer.dispose()
    // Three leaves the context on an externally supplied canvas alive.
    if (api === 'WebGL 2') canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
  }
  function setDetail(detail: number) {
    clouds?.setDetail(detail)
    landscape.setDetail(detail)
    rain.setDetail(detail)
    spray?.setDetail(detail)
    airflow?.setDetail(detail)
    skin?.setDetail(detail)
  }
  const gpuTimer = new T.GPUTimer(renderer)
  return {
    api,
    get effects() {
      if (!airflow || !skin || !spray) return undefined
      return {
        streamlines: airflow.training.visible,
        airflow: { ...airflow.counts },
        spray: { ...spray.counts },
        droplets: skin.root.count,
        wetness: { positive: skin.film.positive.toArray(), negative: skin.film.negative.toArray() },
      }
    },
    canvas,
    dispose,
    render,
    fly,
    get chaseState() {
      return {
        heading: chaseHeading,
        tilt: chaseTilt,
        motion,
        // The HUD only reads motion. Copy the droplet pool on a renderer change.
        get skin() {
          return skin?.snapshot()
        },
      }
    },
    restoreChase,
    captureStep,
    resize,
    setDetail,
    profile,
    gpuTimer,
    info: renderer.info,
  }
}
