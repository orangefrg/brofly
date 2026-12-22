import * as T from 'three/webgpu'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
import { mountains, shower } from './alpine'
import { createLandscape } from './landscape'
import { createAircraft } from './aircraft'
import { airport, contactShadow } from './airport'
import { createSkidMarks } from './skid-marks'
import { clamp, flightAt, type View } from './flight'
import { terrainAt } from './terrain'
import { fogDensity } from './weather'
import { bufferSize, type QualityProfile } from './quality'
import type { FlightSim } from './simulation'

export type API = 'WebGPU' | 'WebGL 2'
export type World = Awaited<ReturnType<typeof buildWorld>>

let skyData: Promise<T.DataTexture> | undefined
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
  const renderer = new T.WebGPURenderer({ canvas, antialias: false, alpha: false, forceWebGL: forceGL })
  await renderer.init()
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
  const sun = new T.DirectionalLight(0xffd2a0, 2.05)
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(profile.shadow)
  sun.shadow.normalBias = 0.013
  sun.shadow.bias = -0.0004
  Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 82 })
  sun.shadow.camera.updateProjectionMatrix()
  const gl = api === 'WebGL 2' ? canvas.getContext('webgl2') : null
  const landscape = createLandscape(profile, playable, gl?.getParameter(gl.MAX_TEXTURE_SIZE)),
    peaks = mountains(profile),
    rain = shower(profile),
    plane = createAircraft()
  const contact = contactShadow()
  const marks = playable ? createSkidMarks() : null
  if (marks) scene.add(marks.mesh)
  scene.add(
    landscape.root,
    plane.root,
    airport(),
    rain.mesh,
    peaks,
    sun,
    sun.target,
    contact,
    new T.HemisphereLight(0xfff6ee, 0xbaa996, 0.65),
  )
  if (playable) {
    const departure = airport()
    departure.position.z = 20000
    scene.add(departure)
    rain.mesh.visible = false
    // Keep distant ridges outside the collision region. A fog-colored
    // apron joins the last rolling hills to the base of the range.
    peaks.scale.setScalar(1.62)
    const apron = new T.Mesh(
      new T.PlaneGeometry(38000, 56000),
      new T.MeshBasicMaterial({ color: 0x798785 }),
    )
    apron.rotation.x = -Math.PI / 2
    apron.position.set(0, -34, 10000)
    scene.add(apron)
  }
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
    rain.update(t, camera, f.speed)
    renderer.render(scene, camera)
    return f
  }
  let chaseHeading = 0,
    chaseTilt = 0
  function restoreChase(state: { heading: number; tilt: number }) {
    chaseHeading = state.heading
    chaseTilt = state.tilt
  }
  function chase(sim: FlightSim, dt: number) {
    const blend = sim.time < 0.1 ? 1 : 1 - Math.exp(-6 * dt)
    const delta = sim.heading - chaseHeading
    // Looking down a vertical flight path makes Euler heading ambiguous.
    // Hold the horizon during autorotation so the wing drop remains visible.
    const follow = sim.spinning ? 0 : clamp((Math.cos(sim.pitch) - 0.12) / 0.35)
    const slew = sim.time < 0.1 ? Math.PI : 1.75 * dt
    chaseHeading += clamp(Math.atan2(Math.sin(delta), Math.cos(delta)) * blend, -slew, slew) * follow
    chaseTilt += (sim.pitch - chaseTilt) * blend
  }
  // Scrubbing must reconstruct the camera, propeller and tire history even
  // if the replay skips straight from the runway to the last recorded tick.
  let recording: FlightSim | undefined
  let recordedTime = 0,
    recordedPhase = 0
  function captureStep(sim: FlightSim) {
    if (sim !== recording) {
      recording = sim
      chaseHeading = chaseTilt = recordedTime = recordedPhase = 0
    }
    const dt = sim.time - recordedTime
    recordedTime = sim.time
    recordedPhase = (recordedPhase + (dt * sim.surfaces.rpm * Math.PI) / 30) % (2 * Math.PI)
    chase(sim, dt)
    marks?.update(sim)
  }
  function fly(sim: FlightSim, view: View, dt: number, captured = false) {
    const ac = plane.root
    const { x, y, z } = sim.position
    ac.position.copy(sim.position)
    ac.quaternion.copy(sim.orientation)
    if (captured) {
      if (recording !== sim) captureStep(sim)
    } else {
      marks?.update(sim)
      chase(sim, dt)
    }
    plane.update(sim.time, 0, sim.surfaces, sim.gearState.wheels, captured ? recordedPhase : undefined)
    peaks.position.set(x * 0.66, 0, z - 1620)
    sun.target.position.copy(sim.position)
    sun.position.set(x + 16, y + 9, z - 38)
    const h = sim.height
    contact.visible = h < 16
    contact.position.set(x, terrainAt(x, z) + 0.104, z)
    contact.rotation.set(-Math.PI / 2, -sim.heading, 0, 'YXZ')
    contact.material.opacity = 0.69 * Math.exp(-0.53 * h)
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
      10,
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
    const amount = sim.weather.rain
    fog.density = sim.weather.fogDensity
    sun.intensity = 2.05 * (1 - 0.78 * amount)
    // In a downpour the sunset is obscured, including above the ridgeline.
    scene.background = amount >= 0.8 ? fog.color : sky
    scene.backgroundIntensity = 0.24 * (1 - 0.45 * amount)
    // The distant peaks have dry haze baked into their colors. Apply only
    // the extra loss of contrast from rain at the nearest ridge (~8 km).
    const contrast = Math.exp((clearDensity ** 2 - fog.density ** 2) * 8000 ** 2)
    peaks.visible = contrast > 0.01
    peaks.material.opacity = contrast
    const fading = contrast < 1
    if (peaks.material.transparent !== fading) {
      peaks.material.transparent = fading
      peaks.material.needsUpdate = true
    }
    rain.fly(dt, camera, amount, sim.localWind, sim.velocity, captured ? sim.time : undefined)
    landscape.update(sim.time, camera, fog.density / clearDensity)
    renderer.render(scene, camera)
  }
  async function dispose() {
    renderer.onDeviceLost = () => {}
    landscape.dispose()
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
    landscape.setDetail(detail)
    rain.setDetail(detail)
  }
  const gpuTimer = new T.GPUTimer(renderer)
  return {
    api,
    canvas,
    dispose,
    render,
    fly,
    get chaseState() {
      return { heading: chaseHeading, tilt: chaseTilt }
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
