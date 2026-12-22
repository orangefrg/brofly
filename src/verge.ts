import * as T from 'three/webgpu'
import {
  attribute,
  cos,
  float,
  mix,
  positionGeometry,
  renderGroup,
  sin,
  smoothstep,
  texture,
  transformNormalToView,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type { QualityProfile } from './quality.ts'
import { onLane, rockBand } from './ground-surface.ts'
import type { FlightSim } from './simulation.ts'
import {
  angle,
  bridgeX,
  bridgeZ,
  fade,
  rng,
  routeLength,
  routeStart,
  SPAN,
  terrainAt,
  WATER,
} from './terrain.ts'
import type { Wake } from './wake.ts'
import { landFilm, wetness } from './wet-ground.ts'

// World-locked texels shared by the grass vertices and the river shader.
// RG is horizontal wind including wake, B the strength of the wake alone.
// A zero border on B prevents clamp-to-edge extending a trail downriver.
const side = 40
const pitch = 1.5
export function surfaceAir(
  offset = new T.Vector2(),
  fill: T.Node<'float'> = float(1),
  transmittance: T.Node<'float'> = float(1),
) {
  const data = new Uint8ClampedArray(side * side * 4)
  const map = new T.DataTexture(new Uint8Array(data.buffer), side, side)
  map.minFilter = map.magFilter = T.LinearFilter
  map.needsUpdate = true
  const center = uniform(new T.Vector2()).setGroup(renderGroup)
  const wind = new T.Vector3()
  const flow = new T.Vector3()
  const time = uniform(0).setGroup(renderGroup)
  const rain = uniform(0).setGroup(renderGroup)
  const film = landFilm()
  const ambient = uniform(new T.Vector2()).setGroup(renderGroup)
  const local = uniform(0).setGroup(renderGroup)
  // The physics clock integrates the low-level wind for mist and
  // vegetation, including during parked preview and seeks.
  const drift = uniform(offset).setGroup(renderGroup)
  let active = false
  function update(t: number, sim: FlightSim, wake: Wake, nearGrass: boolean) {
    time.value = t
    rain.value = sim.weather.rain
    film.update(sim.film)
    const { x, z } = sim.position
    sim.weather.sample(x, terrainAt(x, z) + 8, z, t, sim.wind, wind)
    ambient.value.set(wind.x, wind.z)
    local.value = nearGrass || wake.active ? 1 : 0
    if (!nearGrass && !wake.active) {
      if (active) {
        data.fill(0)
        map.needsUpdate = true
        active = false
      }
      return
    }
    active = true
    const x0 = pitch * Math.round(sim.position.x / pitch)
    const z0 = pitch * Math.round(sim.position.z / pitch)
    center.value.set(x0, z0)
    for (let j = 0, k = 0; j < side; j++) {
      const z = z0 + (j + 0.5 - side / 2) * pitch
      for (let i = 0; i < side; i++, k += 4) {
        const x = x0 + (i + 0.5 - side / 2) * pitch
        sim.weather.sample(x, terrainAt(x, z) + 0.25, z, t, sim.wind, wind)
        if (wake.active && i && j && i < side - 1 && j < side - 1) {
          wake.sample(x, z, flow)
          const edge = fade(0, 4, Math.min(i, j, side - 1 - i, side - 1 - j))
          flow.multiplyScalar(edge)
          wind.add(flow)
          data[k + 2] = flow.length() * 18
        } else data[k + 2] = 0
        data[k] = 128 + 6 * wind.x
        data[k + 1] = 128 + 6 * wind.z
      }
    }
    map.needsUpdate = true
  }
  function at(xz: T.Node<'vec2'>) {
    return texture(
      map,
      xz
        .sub(center)
        .div(side * pitch)
        .add(0.5),
    ).level(float(0))
  }
  // Edge texels of this aircraft-centred patch must never drive an entire
  // distant stand. Blend back to the undisturbed canopy flow at its boundary.
  function windAt(xz: T.Node<'vec2'>, sample = at(xz)) {
    const influence = smoothstep(23, 29, xz.sub(center).length()).oneMinus().mul(local)
    return mix(ambient, sample.rg.mul(255).sub(128).div(6), influence)
  }
  function sweep(xz: T.Node<'vec2'>) {
    // Scale the wind-relative ground plane so the 22–44 m waves still
    // travel at wind speed across both blades and distant fields.
    const q = xz.sub(drift).div(5.5)
    return sin(q.dot(vec2(0.64, 0.47)).add(sin(q.dot(vec2(-0.24, 0.76)))))
      .mul(0.62)
      .add(sin(q.dot(vec2(-0.83, 1.35))).mul(0.38))
  }
  return {
    map,
    time,
    rain,
    depth: film.depth,
    drift,
    fill,
    transmittance,
    update,
    at,
    windAt,
    sweep,
    wind: ambient,
  }
}
export type SurfaceAir = ReturnType<typeof surfaceAir>

// Keep the roots and the spread of a tuft clear of tarmac and roads.
function grassAt(x: number, z: number, spread: number) {
  const dz = z > 10000 ? z - 20000 : z
  if (Math.abs(x) < 19 + spread && Math.abs(dz + 550) < 550 + spread) return false
  if (x > 19 - spread && x < 79 + spread && dz > -482 - spread && dz < -208 + spread) return false
  if (Math.abs(x - 42) < 4.5 + spread && Math.abs(dz + 191) < 4.5 + spread) return false
  if (
    Math.abs(x - bridgeX) < 950 &&
    Math.abs((z - bridgeZ) * Math.cos(angle) - (x - bridgeX) * Math.sin(angle)) < 8 + spread
  )
    return false
  return !onLane(x, z)
}

// A fixed ring of seeded tiles. Refill only incoming rows and columns, so
// doubling back gives the same roots without storing a valley full of grass.
// One jittered root per square avoids the bare patches of random scattering.
export function grassPatch(profile: QualityProfile, fine = false) {
  const cell = fine ? 4 : 8
  const radius = fine
    ? { low: 3, balanced: 5, high: 6, ultra: 7 }[profile.id]
    : { low: 5, balanced: 7, high: 9, ultra: 10 }[profile.id]
  const across = fine
    ? { low: 10, balanced: 16, high: 18, ultra: 20 }[profile.id]
    : { low: 14, balanced: 18, high: 19, ultra: 20 }[profile.id]
  const span = 2 * radius + 1
  const range = radius * cell
  const capacity = across ** 2 * span ** 2
  const roots = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4)
  const slopes = new T.InstancedBufferAttribute(new Int16Array(capacity * 2), 2, true)
  const tiles = Array.from({ length: span ** 2 }, () => ({
    x: Infinity,
    z: Infinity,
    count: 0,
    data: new Float32Array(across ** 2 * 4),
    slope: new Int16Array(across ** 2 * 2),
  }))
  function grow(tile: (typeof tiles)[number], i: number, j: number) {
    tile.x = i
    tile.z = j
    tile.count = 0
    const random = rng(Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ (fine ? 17501 : 8431))
    const step = cell / across
    for (let n = 0; n < across * across; n++) {
      const x = i * cell + ((n % across) + 0.1 + random() * 0.8) * step
      const z = j * cell + (Math.floor(n / across) + 0.1 + random() * 0.8) * step
      const height = (fine ? 0.22 : 0.26) + random() * 0.19
      if (!grassAt(x, z, fine ? 0.18 : 0.42)) continue
      const y = terrainAt(x, z)
      // Leave the low gravel shelf to the separately rooted rushes.
      if (y <= WATER + 1.15 || y >= rockBand[1]) continue
      const k = tile.count++
      tile.data[4 * k] = x
      tile.data[4 * k + 1] = y - (fine ? 0.01 : 0.035)
      tile.data[4 * k + 2] = z
      tile.data[4 * k + 3] = height * fade(1.15, 2.55, y - WATER) * (1 - fade(...rockBand, y))
      // The base of each tuft follows its terrain triangle, even on a bank.
      tile.slope[2 * k] = Math.round(
        32767 * T.MathUtils.clamp(terrainAt(x + 0.5, z) - terrainAt(x - 0.5, z), -1, 1),
      )
      tile.slope[2 * k + 1] = Math.round(
        32767 * T.MathUtils.clamp(terrainAt(x, z + 0.5) - terrainAt(x, z - 0.5), -1, 1),
      )
    }
  }
  const slot = (n: number) => ((n % span) + span) % span
  const rotation = new T.Quaternion()
  const projection = new T.Matrix4()
  const clip = new T.Matrix4()
  const frustum = new T.Frustum()
  const bounds = new T.Sphere()
  let lastY = Infinity
  let cx = Infinity,
    cz = Infinity,
    total = 0,
    activeRadius = 0
  function update(eye: T.Vector3, detail = 1, camera?: T.Camera) {
    const ix = Math.floor(eye.x / cell),
      iz = Math.floor(eye.z / cell)
    const r = Math.ceil(radius * (0.55 + detail * 0.45))
    // The fine layer receives shadows only. Cull whole tiles outside the
    // view, allowing for travel in this cell and up to 6° of camera rotation.
    // Retain the coarse layer behind the eye for the aircraft shadow pass.
    const view = fine ? camera : undefined
    const changed =
      view &&
      (Math.abs(lastY - eye.y) > 1 ||
        rotation.angleTo(view.quaternion) > 0.1 ||
        !projection.equals(view.projectionMatrix))
    if (ix === cx && iz === cz && r === activeRadius && !changed) return total
    if (view) {
      lastY = eye.y
      rotation.copy(view.quaternion)
      projection.copy(view.projectionMatrix)
      view.updateMatrixWorld()
      frustum.setFromProjectionMatrix(
        clip.multiplyMatrices(projection, view.matrixWorldInverse),
        view.coordinateSystem,
      )
      bounds.radius = cell * 2.4 + range * 0.12
    }
    cx = ix
    cz = iz
    activeRadius = r
    total = 0
    for (let i = cx - r; i <= cx + r; i++) {
      for (let j = cz - r; j <= cz + r; j++) {
        if (Math.max(0, Math.abs(i - cx) - 1) ** 2 + Math.max(0, Math.abs(j - cz) - 1) ** 2 > r * r)
          continue
        if (view) {
          const x = (i + 0.5) * cell,
            z = (j + 0.5) * cell
          bounds.center.set(x, terrainAt(x, z), z)
          if (!frustum.intersectsSphere(bounds)) continue
        }
        const tile = tiles[slot(i) + slot(j) * span]
        if (tile.x !== i || tile.z !== j) grow(tile, i, j)
        if (!tile.count) continue
        roots.array.set(tile.data.subarray(0, tile.count * 4), total * 4)
        slopes.array.set(tile.slope.subarray(0, tile.count * 2), total * 2)
        total += tile.count
      }
    }
    for (const attribute of [roots, slopes]) {
      attribute.clearUpdateRanges()
      if (total) {
        attribute.addUpdateRange(0, total * attribute.itemSize)
        attribute.needsUpdate = true
      }
    }
    return total
  }
  return { roots, slopes, range, update }
}

// A spray of tapered ribbons. Each blade has its own bend, height, width and
// twist. The middle pair of vertices lets the tips fold over in a gust.
export function grassFibres() {
  const random = rng(3571)
  const positions: number[] = [],
    coords: number[] = [],
    indices: number[] = []
  for (let k = 0; k < 16; k++) {
    const angle = k * 2.4 + random() * 0.52
    const dx = Math.cos(angle),
      dz = Math.sin(angle)
    const radius = 0.153 * Math.sqrt(random())
    const width = 0.006 + random() * 0.009
    const h = 0.65 + 0.49 * random() - radius * 0.88
    const bend = 0.03 + radius * 0.42
    const twist = random() * 2 - 1
    const start = positions.length / 3
    function vertex(t: number, w: number) {
      const axis = angle + twist * t
      const r = radius + bend * t * t
      positions.push(dx * r + w * Math.sin(axis), h * t, dz * r - w * Math.cos(axis))
      coords.push(k / 16, t)
    }
    vertex(0, -width)
    vertex(0, width)
    vertex(0.55, -width * 0.67)
    vertex(0.55, width * 0.67)
    vertex(1, 0)
    for (const i of [0, 1, 2, 1, 3, 2, 2, 3, 4]) indices.push(start + i)
  }
  const g = new T.InstancedBufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(coords, 2))
  g.setIndex(indices)
  return g
}

// Broader combs fill the spaces under the close ribbons and carry the same
// motion past the point where a single blade becomes smaller than a pixel.
function grassFans() {
  const g = new T.InstancedBufferGeometry()
  const pos: number[] = [],
    coords: number[] = [],
    indices: number[] = []
  for (const sign of [-1, 1]) {
    for (const h of [0, 0.54, 1]) {
      const k = pos.length / 3
      for (const x of [-1, 1]) {
        pos.push(x * 0.405, h, sign * (0.116 + x * 0.135 + h * h * 0.084))
        coords.push((1 + x) / 2, h)
      }
      if (h < 1) indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3)
    }
  }
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(coords, 2))
  g.setIndex(indices)
  return g
}

function blades() {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 128
  const ctx = c.getContext('2d')!
  const random = rng(3771)
  for (let i = 0; i < 126; i++) {
    const x = 9 + random() * 238
    const dx = (x - 128) * 0.073 + (random() - 0.5) * 44
    const tip = 3 + random() * 81 + Math.abs(x - 128) * 0.1
    const width = 1.7 + 2 * random()
    const brightness = Math.round(145 + random() * 110)
    ctx.fillStyle = 'rgb(' + brightness + ',' + brightness + ',' + brightness + ')'
    ctx.beginPath()
    ctx.moveTo(x - width, 128)
    ctx.quadraticCurveTo(x - width + dx * 0.18, tip + 26, x + dx, tip)
    ctx.quadraticCurveTo(x + width + dx * 0.18, tip + 26, x + width, 128)
    ctx.fill()
  }
  const map = new T.CanvasTexture(c)
  map.anisotropy = 2
  return map
}

export function verge(
  profile: QualityProfile,
  air: SurfaceAir,
  atlas: T.Texture,
  shadow?: T.Node<'float'>,
) {
  const mesh = new T.Group()
  mesh.name = 'Windblown grass'
  const viewer = uniform(new T.Vector3())

  function layer(fine: boolean) {
    const patch = grassPatch(profile, fine)
    const range = uniform(patch.range)
    const g = fine ? grassFibres() : grassFans()
    g.setAttribute('root', patch.roots)
    g.setAttribute('slope', patch.slopes)
    const m = new T.MeshLambertNodeMaterial({ side: T.DoubleSide })
    const root = attribute('root', 'vec4')
    const slope = attribute('slope', 'vec2')
    const wet = wetness(air.depth(slope.length()).x)
    const v = uv().y
    const phase = root.w.mul(152)
    const p = positionGeometry
    const xz = p.xz.mul(cos(phase)).add(p.zx.mul(vec2(1, -1)).mul(sin(phase)))

    // Sample the same crop/soil mix as the ground beneath the roots.
    const fieldUV = vec2(root.x.div(SPAN).add(0.5), root.z.sub(routeStart).div(routeLength).oneMinus())
    const cover = texture(atlas, fieldUV).level(float(0))
    const crop = cover.r.div(cover.rgb.dot(vec3(1)).max(0.01))
    const growth = smoothstep(0.06, 0.58, crop)
    const extent = root.xyz.sub(viewer).length()
    // Stagger the last visible row over many metres to avoid a circular
    // edge where the grass gives way to the field texture.
    const stop = fine ? range : range.mul(sin(phase.mul(2.64)).mul(0.18).add(0.82))
    const fadeOut = smoothstep(stop.mul(0.64), stop, extent).oneMinus()
    const h = root.w.mul(p.y).mul(fadeOut).mul(growth.mul(0.86).add(0.14))

    // Broad gusts move across the meadow. Tip vibration and propwash are
    // local. Bend grows quadratically, with no horizontal motion at the soil.
    const flow = air.at(root.xz)
    const wind = air.windAt(root.xz, flow)
    const speed = wind.length()
    const gust = air.sweep(root.xz)
    const id = fine ? phase.add(uv().x.mul(71)) : phase
    const ripple = sin(air.time.mul(7.2).add(id).add(gust))
    const flutter = sin(air.time.mul(16).sub(root.z.mul(2.7)).add(id)).mul(flow.b)
    const push = gust.mul(0.46).add(ripple.mul(0.18)).add(flutter.mul(0.32)).add(1)
    const lean = wind.mul(push).div(speed.mul(push).add(3.1))
    const impact = sin(air.time.mul(23).add(id).add(root.z)).max(0).pow(10).mul(air.rain)
    const bend = lean.add(vec2(flutter.mul(0.19), impact.mul(0.08)))
    const tip = xz.add(bend.mul(h).mul(v.mul(0.86).add(0.14)))
    const upright = lean.dot(lean).mul(0.67).add(wet.mul(0.13)).oneMinus().max(0.38)
    const height = h.mul(upright.sub(impact.mul(0.09))).add(slope.dot(xz))
    m.positionNode = root.xyz.add(vec3(tip.x, height, tip.y))

    // Dark bases, sunlit tips. As adjacent blades bend, their broad sides
    // briefly catch the light together, even when viewed along the wind.
    const tipColor = mix(vec3(0.57, 0.36, 0.106), vec3(0.345, 0.53, 0.126), crop)
    const baseColor = mix(vec3(0.135, 0.093, 0.03), vec3(0.056, 0.117, 0.025), crop)
    const tint = sin(id)
      .mul(0.19)
      .add(cos(phase.mul(0.17)).mul(0.11))
      .add(1)
    const sheen = gust
      .mul(0.4)
      .add(ripple.mul(0.14))
      .mul(speed.div(speed.add(2)))
      .add(1)
    const light = tint.mul(sheen).mul(wet.mul(-0.21).add(1)).mul(cover.a.mul(0.48).add(0.52))
    const farColor = mix(vec3(0.38, 0.27, 0.11), vec3(0.22, 0.28, 0.109), crop)
    const distant = fine ? float(0) : smoothstep(range.mul(0.39), range.mul(0.88), extent)
    const pigment = varying(mix(mix(baseColor, tipColor, v), farColor, distant).mul(light))
    const n = lean.mul(v).mul(0.32).sub(slope)
    m.normalNode = transformNormalToView(varying(vec3(n.x, 1, n.y)).normalize())
    // Light transmitted through thin leaves also reaches their backs. Keep
    // the valley shadow lookup out of the cutout used in the depth pass.
    const transmission = varying(mix(0.31, 0.55, distant))
    const transmitted = pigment.mul(transmission).mul(air.fill)
    const fill = shadow ? transmitted.mul(shadow) : transmitted
    if (fine) {
      m.colorNode = vec4(pigment, 1)
      m.emissiveNode = fill
    } else {
      m.map = blades()
      m.alphaTest = 0.31
      m.alphaToCoverage = profile.id === 'high' || profile.id === 'ultra'
      const texel = texture(m.map)
      m.colorNode = vec4(pigment.mul(texel.r), 1)
      m.emissiveNode = fill.mul(texel.r.mul(0.45).add(0.55))
      m.opacityNode = texel.a
    }
    const batch = new T.Mesh(g, m)
    batch.name = fine ? 'Individual grass blades' : 'Grass clumps'
    batch.frustumCulled = false
    batch.castShadow = !fine
    batch.receiveShadow = true
    mesh.add(batch)
    return (camera: T.Camera, height: number, detail: number) => {
      range.value = patch.range * (0.55 + detail * 0.45)
      g.instanceCount = height < range.value ? patch.update(camera.position, detail, camera) : 0
      batch.visible = g.instanceCount > 0
      return batch.visible
    }
  }
  const fibres = layer(true)
  const fans = layer(false)
  function update(camera: T.Camera, detail: number) {
    const eye = camera.position
    viewer.value.copy(eye)
    const height = eye.y - terrainAt(eye.x, eye.z)
    const close = fibres(camera, height, detail)
    const distant = fans(camera, height, detail)
    return close || distant
  }
  return { mesh, update }
}
