import * as T from 'three/webgpu'
import {
  materialColor,
  materialRoughness,
  mix,
  modelWorldMatrixInverse,
  negateOnBackSide,
  normalLocal,
  normalWorldGeometry,
  positionLocal,
  positionWorld,
  smoothstep,
  texture,
  transformNormalToView,
  uniform,
  vec3,
  vec4,
} from 'three/tsl'
import { panelHinge } from './aircraft.ts'
import { dripPoints } from './airframe-points.ts'
import { panelAngle, panelSpan } from './control-surfaces.ts'
import { clamp } from './flight.ts'
import type { QualityProfile } from './quality.ts'
import type { FlightSim } from './simulation.ts'
import { still, type Drift } from './sky-field.ts'
import { fade, rng } from './terrain.ts'
import { rainAt } from './weather.ts'

const shear = 0.005 // fraction of local air velocity carried by the film

// Keep six directional reservoirs in body axes. A turn in rain wets the
// newly exposed side without instantly drying the previous windward side.
function skinFilm(clouds: Drift) {
  const positive = new T.Vector3()
  const negative = new T.Vector3()
  const wind = new T.Vector3()
  const runoff = new T.Vector3()
  const incoming = new T.Vector3()
  const inverse = new T.Quaternion()
  const up = new T.Vector3()
  function advance(sim: FlightSim, t: number, dt: number, reset: boolean) {
    const { x, y, z } = sim.position
    const env = sim.weather.environment
    const rain = rainAt(env, x, y, z, clouds)
    if (sim.time) wind.copy(sim.localWind)
    else sim.weather.sample(x, y, z, t, sim.wind, wind)
    // The same 13 m/s fall speed used by the camera streaks. Runoff is
    // much slower than the incident drops. Gravity still acts in calm air.
    inverse.copy(sim.orientation).invert()
    up.set(0, 1, 0).applyQuaternion(inverse)
    incoming.subVectors(sim.velocity, wind).applyQuaternion(inverse)
    const speed = incoming.length()
    runoff.subVectors(wind, sim.velocity).multiplyScalar(shear)
    runoff.y -= 0.055
    incoming.multiplyScalar(1 / 13).add(up)
    const dry = 0.035 + 0.095 * (1 - env.humidity) + 0.004 * speed
    function collect(previous: number, flux: number, vertical: number) {
      // Some of the film spills onto the flanks. Little reaches the keel.
      const exposure = clamp(flux + 0.33 * (1 - vertical * vertical))
      const target = rain * Math.sqrt(exposure)
      if (reset) return target * 0.7
      const rate = target > previous ? 0.8 + 1.6 * rain : dry
      const next = previous + (target - previous) * -Math.expm1(-rate * dt)
      return next < 0.0001 && !target ? 0 : next
    }
    for (const axis of ['x', 'y', 'z'] as const) {
      positive[axis] = collect(positive[axis], incoming[axis], up[axis])
      negative[axis] = collect(negative[axis], -incoming[axis], up[axis])
    }
  }
  return { positive, negative, wind, runoff, advance }
}

// A tile of spherical caps (RG) plus the cross slopes of two independent
// sets of long, tapered rivulets (BA). Filter signed slopes towards zero
// rather than leaving a sparkling binary mask at chase distance.
function droplets() {
  const size = 256
  const bytes = new Uint8Array(size * size * 4).fill(128)
  const random = rng(687)
  for (let i = 0; i < 870; i++) {
    const drop = i < 730
    const cx = random() * size
    const cy = random() * size
    const width = drop ? 1 + 2.1 * random() ** 2 : 1.5 + 1.3 * random()
    const length = drop ? width : 6 + 21 * random()
    for (let y = Math.floor(cy - length); y <= cy + length; y++) {
      const v = (y - cy) / length
      for (let x = Math.floor(cx - width); x <= cx + width; x++) {
        const u = (x - cx) / (drop ? width : width * (0.76 + v * 0.24))
        const edge = 1 - fade(0.58, 1, u * u + v * v)
        if (!edge) continue
        const k = ((x & 255) + size * (y & 255)) * 4
        if (drop) {
          bytes[k] = 128 + 152 * u * edge
          bytes[k + 1] = 128 + 152 * v * edge
        } else if (i % 2) bytes[k + 2] = 128 + 152 * u * edge
        else bytes[((y & 255) + size * (x & 255)) * 4 + 3] = 128 + 152 * u * edge
      }
    }
  }
  const map = new T.DataTexture(bytes, size, size)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = map.needsUpdate = true
  return map
}

function coat(profile: QualityProfile, plane: T.Group, film: ReturnType<typeof skinFilm>) {
  const positive = uniform(film.positive)
  const negative = uniform(film.negative)
  const toBody = uniform(new T.Matrix3())
  const wash = uniform(new T.Vector3())
  const spin = uniform(new T.Vector3())
  const center = uniform(new T.Vector3())
  const runoff = uniform(film.runoff)
  const time = uniform(0)
  const detail = uniform(1)
  const n = toBody.mul(negateOnBackSide(normalWorldGeometry))
  // The wing root shields the lower cabin sides from direct rain.
  // Leave a little spill from above and fade the mask beyond the fairing.
  const offset = positionWorld.sub(center)
  const body = toBody.mul(offset)
  const shelter = smoothstep(0.66, 0.93, body.x.abs())
    .oneMinus()
    .mul(smoothstep(0.76, 1.12, body.z.add(0.14).abs()).oneMinus())
    .mul(smoothstep(-0.38, -0.21, body.y).oneMinus())
  const wet = n
    .max(0)
    .mul(n)
    .dot(positive)
    .add(n.min(0).mul(n).dot(negative))
    .saturate()
    .mul(shelter.mul(-0.85).add(1))
  const map = profile.id === 'low' ? null : droplets()
  const local = normalLocal.normalize()
  function relief(tile: T.Texture) {
    // Project in local metres on each moving part. Neither orbiting the
    // camera nor rotating a hinge changes the attachment of a pinned bead.
    const scale = profile.id === 'ultra' ? 1.18 : profile.id === 'high' ? 0.9 : 0.71
    const p = positionLocal.mul(scale)
    const weight = local.mul(local)
    function project(u: T.Node<'vec3'>, speed?: T.Node<'vec3'>) {
      const sample = (uv: T.Node<'vec2'>) => {
        const value = texture(tile, uv)
        return (speed ? value.ba : value.rg).sub(128 / 255)
      }
      const xy = sample(u.xy).mul(weight.z)
      const xz = sample(u.xz).mul(weight.y)
      const yz = sample(u.yz).mul(weight.x)
      if (speed) {
        // The transverse gradient of a streak running along Y is in X
        // or Z. Its longitudinal gradient is negligible by comparison.
        return vec3(
          xy.x.mul(speed.y).add(xz.x.mul(speed.z)),
          xy.y.mul(speed.x).add(yz.x.mul(speed.z)),
          xz.y.mul(speed.x).add(yz.y.mul(speed.y)),
        )
      }
      return vec3(xy.x.add(xz.x), xy.y.add(yz.x), xz.y.add(yz.y))
    }
    const pinned = project(p)
    if (profile.id === 'balanced') return pinned
    const radial = body.xy.length()
    const velocity = runoff
      .sub(spin.cross(offset))
      .add(wash.mul(smoothstep(0.58, 1.45, radial).oneMinus()))
    const v = modelWorldMatrixInverse.mul(vec4(velocity, 0)).xyz
    const flow = v.sub(local.mul(local.dot(v)))
    // Overlap two short advection windows to hide the reset and avoid
    // stretching the pattern as flow turns around the curved glazing.
    const speed = flow.abs().mul(16).min(1)
    const slide = (t: T.Node<'float'>) => project(p.sub(flow.mul(t.sub(0.5)).mul(scale)), speed)
    const runs = mix(slide(time), slide(time.add(0.5).fract()), time.mul(2).sub(1).abs())
    return pinned.mul(flow.length().mul(2).min(0.6).oneMinus()).add(runs.mul(1.5))
  }
  const slope = map ? relief(map).mul(detail).mul(wet) : null
  const materials = new Map<T.Material, T.MeshStandardNodeMaterial>()
  plane.traverse((part) => {
    if (!(part instanceof T.Mesh)) return
    const base = part.material
    if (!(base instanceof T.MeshStandardMaterial) || !['Paint', 'Glass', 'Spoiler'].includes(base.name))
      return
    let material = materials.get(base)
    if (!material) {
      material = new T.MeshStandardNodeMaterial({
        name: base.name,
        map: base.map,
        color: base.color,
        vertexColors: base.vertexColors,
        side: base.side,
        transparent: base.transparent,
        opacity: base.opacity,
        depthWrite: base.depthWrite,
        forceSinglePass: base.forceSinglePass,
        metalness: base.metalness,
        roughness: base.roughness,
      })
      const tint = wet.mul(-0.08).add(1)
      material.roughnessNode = mix(materialRoughness, base.name === 'Glass' ? 0.055 : 0.107, wet)
      if (slope) {
        material.normalNode = negateOnBackSide(transformNormalToView(local.add(slope.mul(1.8))))
        material.colorNode = materialColor.rgb.mul(tint.sub(slope.length().mul(0.42)))
      } else material.colorNode = materialColor.rgb.mul(tint)
      materials.set(base, material)
    }
    part.material = material
  })
  const rotation = new T.Matrix4()
  function update(sim: FlightSim, t: number, amount: number) {
    toBody.value.setFromMatrix4(rotation.makeRotationFromQuaternion(sim.orientation)).transpose()
    wash.value.set(0, 0, sim.propwash * shear).applyQuaternion(sim.orientation)
    spin.value.copy(sim.omega).applyQuaternion(sim.orientation).multiplyScalar(shear)
    center.value.copy(sim.position)
    time.value = t % 1
    detail.value = amount
  }
  return { update, dispose: () => map?.dispose() }
}

// Hinge pivot, taper and dihedral match the live rig. Resolve attachment
// from the current 120 Hz actuator pose even between widely spaced renders.
function outlet(point: (typeof dripPoints)[number]) {
  const side = Math.sign(point[0])
  const span = (Math.abs(point[0]) - 0.41) / 5.09
  const kind = span <= panelSpan.flap[1] ? 'flap' : 'aileron'
  const [start, end] = panelSpan[kind]
  const { origin, axis } = panelHinge('wing', side, start, end)
  const offset = new T.Vector3(...point).sub(origin)
  return (sim: FlightSim, out: T.Vector3) => {
    const angle = side * T.MathUtils.degToRad(panelAngle(kind, side, sim.surfaces))
    return out.copy(offset).applyAxisAngle(axis, angle).add(origin)
  }
}

// Use the emission index as the only source of random state. A replacement
// renderer can resume the sequence without replaying the flight.
const choose = rng(963)
const order = Uint8Array.from({ length: 4096 }, () => Math.floor(choose() * dripPoints.length))

export function createAirframeRain(profile: QualityProfile, plane: T.Group, clouds = still) {
  const film = skinFilm(clouds)
  const skin = coat(profile, plane, film)
  const outlets = dripPoints.map(outlet)
  const drops = Array.from({ length: 64 }, () => ({
    born: -Infinity,
    origin: new T.Vector3(),
    velocity: new T.Vector3(),
    wind: new T.Vector3(),
  }))
  const root = new T.InstancedMesh(
    new T.SphereGeometry(1, 6, 4),
    new T.MeshBasicMaterial({ color: 0xc4d3dc, transparent: true, depthWrite: false, opacity: 0.57 }),
    drops.length,
  )
  root.instanceMatrix.setUsage(T.DynamicDrawUsage)
  root.name = 'Trailing edge runoff'
  root.frustumCulled = root.visible = false
  root.renderOrder = 12
  root.count = 0
  let detail = 1
  let last = 0
  let flight: FlightSim | undefined
  let preview = false
  let cursor = 0
  let amount = 0
  const offset = new T.Vector3()

  function snapshot() {
    return {
      flight,
      preview,
      last,
      cursor,
      amount,
      positive: film.positive.clone(),
      negative: film.negative.clone(),
      runoff: film.runoff.clone(),
      wind: film.wind.clone(),
      drops: drops.map((p) => ({
        born: p.born,
        origin: p.origin.clone(),
        velocity: p.velocity.clone(),
        wind: p.wind.clone(),
      })),
    }
  }
  function restore(state?: ReturnType<typeof snapshot>) {
    if (!state) return
    ;({ flight, preview, last, cursor, amount } = state)
    for (const key of ['positive', 'negative', 'runoff', 'wind'] as const) film[key].copy(state[key])
    drops.forEach((p, i) => {
      const value = state.drops[i]
      p.born = value.born
      p.origin.copy(value.origin)
      p.velocity.copy(value.velocity)
      p.wind.copy(value.wind)
    })
  }

  function step(sim: FlightSim, time = sim.time) {
    const reset = flight !== sim || time < last || (preview && sim.time > 0)
    if (reset) {
      for (const p of drops) p.born = -Infinity
      cursor = amount = 0
      flight = sim
      last = 0
    } else if (time === last) return
    const dt = time - last
    last = time
    preview = !sim.time
    film.advance(sim, time, dt, reset)
    // A thin residual film sticks. As the film thickens, runoff collects
    // on trailing edges and separates more often in the slipstream.
    const wet = Math.max(film.positive.y, film.negative.y)
    amount += Math.min(dt, 0.5) * fade(0.12, 1, wet) * (24 + 100 * clamp(sim.airspeed / 45))
    while (amount >= 1) {
      amount--
      const p = drops[cursor % drops.length]
      p.born = time
      outlets[order[cursor++ % order.length]](sim, offset)
      p.velocity.crossVectors(sim.omega, offset).applyQuaternion(sim.orientation).add(sim.velocity)
      p.velocity.y -= 0.09
      p.origin.copy(offset).applyQuaternion(sim.orientation).add(sim.position)
      const { x, y, z } = p.origin
      sim.weather.sample(x, y, z, time, sim.wind, p.wind)
    }
  }

  const matrix = new T.Matrix4()
  const rotation = new T.Quaternion()
  const up = new T.Vector3(0, 1, 0)
  const size = new T.Vector3()
  const stretch = new T.Vector3()
  function update(sim: FlightSim, camera: T.Camera, time = sim.time) {
    step(sim, time)
    const close = 1 - fade(10, 26, camera.position.distanceTo(sim.position))
    skin.update(sim, time, detail * close)
    root.count = 0
    for (const p of drops) {
      const age = time - p.born
      if (age >= 0.42 || !close) continue
      // Analytic linear drag in the air at release. Stretch the drop
      // along its motion relative to the aircraft over a short exposure.
      const tau = 0.29
      const travel = -tau * Math.expm1(-age / tau)
      offset
        .copy(p.origin)
        .addScaledVector(p.velocity, travel)
        .addScaledVector(p.wind, age - travel)
      offset.y -= 9.81 * tau * (age - travel)
      stretch
        .copy(p.velocity)
        .lerp(p.wind, travel / tau)
        .sub(sim.velocity)
      stretch.y -= 9.81 * travel
      const length = stretch.length()
      const radius = 0.008 * (1 - fade(0.19, 0.42, age)) * detail * close
      size.set(radius, radius * (1 + 0.22 * length), radius)
      rotation.setFromUnitVectors(up, stretch.normalize())
      root.setMatrixAt(root.count++, matrix.compose(offset, rotation, size))
    }
    root.visible = root.count > 0
    if (root.visible) root.instanceMatrix.needsUpdate = true
  }
  function setDetail(value: number) {
    detail = 0.5 + 0.5 * clamp(value)
  }
  return { root, film, step, update, snapshot, restore, setDetail, dispose: skin.dispose }
}

export type AirframeRainSnapshot = ReturnType<ReturnType<typeof createAirframeRain>['snapshot']>
