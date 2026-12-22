import * as T from 'three/webgpu'
import {
  attribute,
  cos,
  float,
  fract,
  output,
  positionGeometry,
  screenCoordinate,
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
import { rng, terrainAt, type Tree } from './terrain.ts'
import type { SurfaceAir } from './verge.ts'
import { sceneryLayer } from './valley-shadow.ts'
import { instanceStream, instanceTiles } from './scenery.ts'

// Twigs radiate from the branch tip, leaving a transparent margin around
// the entire spray. Keep the woody center opaque for the bark UVs.
function leafSpray(pine: boolean) {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const ctx = c.getContext('2d')!
  const random = rng(pine ? 753 : 129)
  ctx.lineCap = 'round'
  ctx.strokeStyle = '#836d55'
  for (let i = 0; i < 18; i++) {
    const angle = i * 2.4 + random() * 0.42
    const r = 47 + 38 * random()
    const dx = Math.cos(angle) * r
    const dy = Math.sin(angle) * r
    ctx.beginPath()
    ctx.moveTo(128, 128)
    ctx.lineTo(128 + dx, 128 + dy)
    ctx.lineWidth = 2
    ctx.stroke()
    for (let j = 0; j < 8; j++) {
      const t = 0.14 + j * 0.12
      const x = 128 + t * dx
      const y = 128 + t * dy
      const twig = angle + (j % 2 ? 1 : -1) * (0.46 + random() * 0.85)
      const length = 17 + random() * 19 - t * 9
      const ax = Math.cos(twig) * length
      const ay = Math.sin(twig) * length
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + ax, y + ay)
      ctx.lineWidth = 1.1
      ctx.stroke()
      const tone = 141 + 68 * random() + 45 * (1 - y / 256)
      const count = pine ? 28 : 17
      for (let k = 0; k < count; k++) {
        const f = k / count
        const direction = twig + (k % 2 ? 1 : -1) * (0.48 + random() * 0.91)
        const size = (pine ? 5 : 3.4) + 4.5 * random()
        const light = tone * (0.72 + 0.46 * random())
        ctx.fillStyle = `rgb(${light},${light},${light * (0.81 + random() * 0.19)})`
        ctx.beginPath()
        ctx.ellipse(
          x + ax * f + size * Math.cos(direction),
          y + ay * f + size * Math.sin(direction),
          size,
          pine ? 1.3 : size * (0.39 + random() * 0.28),
          direction,
          0,
          Math.PI * 2,
        )
        ctx.fill()
      }
    }
  }
  const map = new T.CanvasTexture(c)
  map.anisotropy = 4
  return map
}

// A tapered central stem carries helical boughs. Each cluster has three
// overlapping, tilted fans so it also has an outline from directly above.
export function treeShape(pine: boolean, detailed: boolean) {
  const random = rng(pine ? 840 : 361)
  const positions: number[] = [],
    colors: number[] = [],
    normals: number[] = []
  const coords: number[] = [],
    boughs: number[] = [],
    indices: number[] = []
  const up = new T.Vector3(0, 1, 0)
  function vertex(
    p: T.Vector3,
    n: T.Vector3,
    pigment: T.Color,
    u: number,
    v: number,
    leaf: number,
    bough = 0,
  ) {
    positions.push(p.x, p.y, p.z)
    normals.push(n.x, n.y, n.z)
    colors.push(pigment.r, pigment.g, pigment.b, leaf)
    coords.push(u, v)
    boughs.push(bough)
  }
  const bark = new T.Color(0x98775a)
  function branch(a: T.Vector3, b: T.Vector3, r: number, tip: number, sides: number, bough = 0) {
    const axis = b.clone().sub(a).normalize()
    const tangent = new T.Vector3(1, 0, 0).cross(axis).normalize()
    const start = positions.length / 3
    for (let j = 0; j < sides; j++) {
      const n = tangent.clone().applyAxisAngle(axis, (j * 2 * Math.PI) / sides)
      vertex(a.clone().addScaledVector(n, r), n, bark, 0.5, 0.5, 0)
      vertex(b.clone().addScaledVector(n, tip), n, bark, 0.5, 0.5, 0, bough)
      const i = start + j * 2,
        k = start + ((j + 1) % sides) * 2
      indices.push(i, k, i + 1, k, k + 1, i + 1)
    }
  }
  // Subdivide the stem so branch joints follow its curve under load.
  const segments = detailed ? 5 : 2
  const height = pine ? 0.9 : 0.79
  const girth = (t: number) => (pine ? 0.016 : 0.022) * (1 - t) + 0.003 * t
  for (let i = 0; i < segments; i++) {
    const a = i / segments,
      b = (i + 1) / segments
    branch(
      new T.Vector3(0, height * a, 0),
      new T.Vector3(0, height * b, 0),
      girth(a),
      girth(b),
      detailed ? 7 : 4,
    )
  }
  const count = detailed ? 21 : 9
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1)
    const a = i * 2.4 + random() * 0.4
    const radial = new T.Vector3(Math.cos(a), 0, Math.sin(a))
    const y = pine ? 0.225 + t * 0.69 : 0.43 + t * 0.425
    const distance =
      (pine ? 0.1 * (1 - t) : 0.136 * Math.sin((0.22 + 0.78 * t) * Math.PI)) * (0.82 + 0.31 * random())
    const center = radial.clone().multiplyScalar(distance).addScaledVector(up, y)
    const radius = (pine ? 0.051 + 0.099 * (1 - t) : 0.139) * (detailed ? 1 : 1.17)
    if (detailed) {
      const joint = new T.Vector3(0, pine ? y + 0.035 - t * 0.05 : y - 0.195, 0)
      branch(joint, center, (pine ? 0.0045 : 0.007) * (1 - t * 0.35), 0.0013, 3, i + 1)
    }
    const color = new T.Color(pine ? 0x537248 : 0x81a04c).multiplyScalar(
      0.76 + t * 0.33 + random() * 0.24,
    )
    for (let j = 0; j < (detailed ? 3 : 2); j++) {
      const az = a + j * 2.09 + 0.28 * Math.sin(3 * a + j)
      const right = new T.Vector3(-Math.sin(az), 0, Math.cos(az))
      const dir = new T.Vector3(Math.cos(az), 0, Math.sin(az))
      const tilt = j === 2 ? 2.1 : pine ? -0.94 : 0.32
      const vertical = up
        .clone()
        .addScaledVector(dir, tilt + Math.sin(az * 2.7) * 0.28)
        .normalize()
      // Cup each close spray around its tip. A flat sheet seen edge-on
      // would cut a straight line through the rest of the crown.
      const bulge = vertical
        .clone()
        .cross(right)
        .multiplyScalar(detailed ? radius * 0.068 : 0)
      const start = positions.length / 3
      function fan(u: number, v: number, depth: number) {
        const offset = right
          .clone()
          .multiplyScalar((u * 2 - 1) * radius)
          .addScaledVector(vertical, (v * 2 - 1) * radius * (pine ? 0.88 : 1.15))
          .addScaledVector(bulge, depth)
        const n = offset
          .clone()
          .normalize()
          .addScaledVector(up, 1.42)
          .addScaledVector(radial, 0.52)
          .normalize()
        vertex(center.clone().add(offset), n, color, (i + j) % 2 ? u : 1 - u, v, 1, i + 1)
      }
      fan(0, 0, -1)
      fan(1, 0, -1)
      fan(1, 1, -1)
      fan(0, 1, -1)
      if (detailed) {
        fan(0.5, 0.5, 4)
        for (let k = 0; k < 4; k++) indices.push(start + k, start + ((k + 1) % 4), start + 4)
      } else {
        indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
      }
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  g.setAttribute('pigment', new T.Float32BufferAttribute(colors, 4))
  g.setAttribute('bough', new T.Float32BufferAttribute(boughs, 1))
  g.setAttribute('uv', new T.Float32BufferAttribute(coords, 2))
  g.setIndex(indices)
  return g
}

type Cards = (pine: boolean) => { geom: T.BufferGeometry; map: T.Texture }

export function createForest(
  root: T.Group,
  trees: Tree[],
  profile: QualityProfile,
  air: SurfaceAir,
  cards: Cards,
) {
  const near = { low: 0, balanced: 145, high: 225, ultra: 310 }[profile.id]
  const middle = { low: 0, balanced: 520, high: 760, ultra: 1020 }[profile.id]
  const range = uniform(profile.treeDistance as number)
  // Use the same viewer in the shadow and main passes.
  const viewer = uniform(new T.Vector3())
  const updates: ((frame: number) => void)[] = []
  for (const pine of [true, false]) {
    const tiles = instanceTiles((add) => {
      for (const t of trees) if (t.pine === pine) add(t.x, terrainAt(t.x, t.z) - 0.8, t.z, t.size)
    })
    const spray = near ? leafSpray(pine) : null
    function band(start: number, end: number) {
      const far = end === profile.treeDistance
      const close = !far && start === 0
      const card = far ? cards(pine) : null
      const shape = card?.geom ?? treeShape(pine, close)
      const map = card?.map ?? spray!
      const m = far ? new T.MeshBasicNodeMaterial() : new T.MeshLambertNodeMaterial()
      m.side = T.DoubleSide
      m.alphaTest = profile.fullForest ? 0.2 : 0.32
      m.alphaToCoverage = profile.fullForest
      m.map = map
      const anchor = attribute('anchor', 'vec4')
      const size = anchor.w
      const phase = size.mul(7.3).add(anchor.x.mul(0.31)).add(anchor.z.mul(0.43))
      const turn = size.mul(4.36)
      const rotate = (p: T.Node<'vec2'>) => p.mul(cos(turn)).add(p.yx.mul(vec2(1, -1)).mul(sin(turn)))
      const p = positionGeometry
      const pigment = attribute('pigment', 'vec4')
      const leaves = far ? p.y : pigment.a
      const wind = close || !middle ? air.windAt(anchor.xz) : air.wind
      // Two overlapping gusts travel with the integrated wind. All levels,
      // including the crossed cards, use the same tree's phase and response.
      const q = anchor.xz.sub(air.drift)
      const gust = sin(q.dot(vec2(0.142, 0.116)))
        .mul(0.62)
        .add(sin(q.dot(vec2(-0.172, 0.235))).mul(0.38))
      const sway = air.time.mul(float(3.52).sub(size.mul(0.063)))
      const rock = sin(sway.add(phase).add(gust.mul(0.7)))
      const recoil = sin(sway.mul(0.82).add(phase.mul(0.68)).add(gust))
      // Limit the excursion in strong wind and propwash. The lateral
      // oscillation stays visible when looking straight into the wind.
      const flow = wind.div(wind.length().add(pine ? 3.4 : 2.9))
      const across = flow.yx.mul(vec2(1, -1))
      const along = gust.mul(0.054).add(rock.mul(0.066)).add(0.105)
      const bend = flow.mul(along).add(across.mul(recoil.mul(0.068)))
      const flex = p.y.mul(p.y.mul(0.55).add(0.45))
      const stem = bend.mul(flex)
      const spread = sin(phase.mul(0.69)).mul(0.11).add(1)
      let xz = rotate(p.xz).mul(spread).add(stem)
      let droop = bend.dot(bend).mul(flex).mul(0.5).add(air.rain.mul(leaves).mul(p.y).mul(0.018))
      let shimmer = gust.mul(0.46).add(rock.mul(0.25))
      if (!far) {
        // Branch tips and their leaf fans move together. The trunk and
        // the fixed end of every branch have a zero bough index.
        const index = attribute('bough', 'float')
        const bough = sin(phase.add(sway.mul(2.19)).add(index.mul(2.4)).add(gust)).mul(index.min(1))
        const flutter = sin(phase.mul(2.07).add(sway.mul(6.3)).add(p.x.mul(31)).add(p.z.mul(19)))
        const ripple = flutter.mul(leaves)
        xz = xz
          .add(flow.mul(bough.mul(0.033).add(ripple.mul(0.01))))
          .add(across.mul(bough.mul(0.022).sub(ripple.mul(0.008))))
        shimmer = shimmer.add(bough.mul(0.28)).add(ripple.mul(0.39))
        const impact = flutter.max(0).pow(8).mul(0.006)
        droop = droop
          .add(
            p.xz
              .length()
              .mul(air.rain)
              .mul(0.095)
              .mul(smoothstep(0, 0.2, p.y)),
          )
          .add(leaves.mul(impact.mul(air.rain)))
          .add(bough.mul(0.014).add(ripple.mul(0.007)).mul(flow.length()))
      }
      const distance = anchor.xyz.sub(viewer).length()
      const inside = start ? smoothstep(start * 0.7, start, distance) : float(1)
      const outside = far
        ? smoothstep(range.mul(0.77), range, distance)
        : smoothstep(end * 0.7, end, distance)
      // Complementary screen-door coverage avoids sorting overlapping crowns.
      // Collapse fully hidden geometry before rasterization.
      const coverage = inside.sub(outside)
      const scale = size.mul(coverage.greaterThan(0).select(1, 0))
      m.positionNode = anchor.xyz.add(vec3(xz.x, p.y.sub(droop), xz.y).mul(scale))
      const dither = fract(fract(screenCoordinate.dot(vec2(0.06711056, 0.00583715))).mul(52.982))
      m.maskNode = dither.greaterThanEqual(varying(outside)).and(dither.lessThan(varying(inside)))
      const tint = varying(
        vec3(0.95, sin(phase).mul(0.13).add(1), cos(phase).mul(0.16).add(1))
          .mul(cos(turn).mul(0.21).add(0.85))
          .mul(shimmer.mul(flow.length()).mul(leaves).add(1).clamp(0.47, 1.72))
          .mul(air.rain.mul(-0.29).add(1)),
      )
      const texel = texture(map, uv())
      // Replace transparent black in the filtered footprint with a leaf
      // midtone to keep a thin shoot from acquiring a black outline.
      const base = far
        ? texel.rgb.mul(0.78).mul(air.fill)
        : texel.rgb.add(texel.a.oneMinus().mul(0.78)).min(1).mul(pigment.rgb)
      // Three multiplies map alpha by colorNode.a in the shadow pass.
      // Apply the cutout once in each pass, including the thin leaf tips.
      m.colorNode = vec4(base.mul(tint), 1)
      m.opacityNode = texel.a
      // Partially covered samples also carry alpha into the final color
      // transform. Keep that alpha from tracing a crown through solid fog.
      if (m.alphaToCoverage)
        m.outputNode = vec4(output.rgb, smoothstep(0.005, 0.14, air.transmittance).mix(1, output.a))
      if (m instanceof T.MeshLambertNodeMaterial) {
        // Transmitted skylight gives the shaded side of thin leaves a little fill.
        m.emissiveNode = base
          .mul(tint)
          .mul(pigment.a)
          .mul(air.fill)
          .mul(vec3(0.31, 0.255, 0.17))
        const n = attribute('normal', 'vec3')
        const normal = rotate(n.xz)
        m.normalNode = transformNormalToView(varying(vec3(normal.x, n.y, normal.y)).normalize())
      }
      const slices = far ? 8 : 1
      for (let i = 0; i < slices; i++) {
        const batch = tiles.filter((_, k) => k % slices === i)
        const stream = instanceStream(batch, start * 0.7, end, far ? 320 : close ? 42 : 96)
        const g = new T.InstancedBufferGeometry()
        g.setIndex(shape.index)
        for (const [name, attr] of Object.entries(shape.attributes)) g.setAttribute(name, attr)
        g.setAttribute('anchor', stream.roots)
        const mesh = new T.Mesh(g, m)
        mesh.name =
          (pine ? 'Pines' : 'Alders') + (far ? ' · silhouettes' : close ? ' · branches' : ' · crowns')
        mesh.frustumCulled = false
        mesh.receiveShadow = start === 0
        mesh.castShadow = !far || !middle
        if (!far) mesh.layers.enable(sceneryLayer)
        root.add(mesh)
        updates.push((frame) => {
          g.instanceCount = stream.update(viewer.value, far ? range.value : end, frame % slices === i)
          mesh.visible = g.instanceCount > 0
        })
      }
    }
    if (near) {
      band(0, near)
      band(near, middle)
    }
    band(middle, profile.treeDistance)
  }
  let frame = 0
  return (eye: T.Vector3, detail: number) => {
    viewer.value.copy(eye)
    range.value = T.MathUtils.lerp(2400, profile.treeDistance, detail)
    for (const update of updates) update(frame)
    frame++
  }
}
