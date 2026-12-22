import * as THREE from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { dripPoints, exhaustPoints, wingtipPoints } from './airframe-points.ts'
import { panelAngle, panelSpan, rudderTravel } from './control-surfaces.ts'
import { travel as stroke, wheelPoints, wheelRadius } from './gear.ts'

// Piston tourer. Local origin near the CG, meters, +Y up, -Z forward.
type Point = [x: number, y: number, z: number, u?: number, v?: number]
type Rect = [x: number, y: number, width: number, height: number]
const { sin, cos, PI, sqrt, abs, sign } = Math
const { lerp, smoothstep } = THREE.MathUtils
const V = THREE.Vector3
const sides = [-1, 1]
const ivory = '#fff9ea'
const orange = '#ff4815'
const navy = '#102642'
const portWing: Rect = [8, 8, 1008, 382]
const starboardWing: Rect = [1032, 8, 1008, 382]
const stabilizer: Rect = [8, 410, 712, 448]
const fin: Rect = [750, 410, 750, 448]
const portBody: Rect = [8, 882, 2032, 558]
const starboardBody: Rect = [8, 1460, 2032, 558]

function canvasTexture(size: number, draw: (c: CanvasRenderingContext2D) => void) {
  // Rig and contact checks in Node only need the mesh.
  if (typeof document === 'undefined') return new THREE.Texture()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  draw(canvas.getContext('2d')!)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

// One paint atlas. Wing coordinates run from root to tip and leading to trailing
// edge, fuselage coordinates from nose to tail and crown to keel.
function livery() {
  return canvasTexture(2048, (c) => {
    c.fillStyle = ivory
    c.fillRect(0, 0, 2048, 2048)
    function panel(rect: Rect, draw: () => void) {
      const [x, y, w, h] = rect
      c.save()
      c.translate(x, y)
      c.scale(w / 1000, h / 400)
      c.beginPath()
      c.rect(-3, -3, 1006, 406)
      c.clip()
      draw()
      c.restore()
    }
    function shape(color: string, d: string) {
      c.fillStyle = color
      c.fill(new Path2D(d))
    }
    function seam(d: string, width = 1.2, alpha = 0.25) {
      const path = new Path2D(d)
      c.save()
      c.globalAlpha = alpha
      c.strokeStyle = navy
      c.lineWidth = width
      c.stroke(path)
      c.translate(0, 2)
      c.strokeStyle = '#ffffff'
      c.stroke(path)
      c.restore()
    }
    function registration(x: number, y: number, width: number, height: number, mirror: boolean) {
      c.save()
      c.translate(x, y)
      c.font = 'italic 800 100px Arial, sans-serif'
      c.textBaseline = 'middle'
      c.textAlign = 'center'
      c.fillStyle = navy
      c.scale(((mirror ? -1 : 1) * width) / c.measureText('N62PB').width, height / 73)
      c.fillText('N62PB', 0, 0)
      c.restore()
    }
    for (const rect of [portWing, starboardWing, stabilizer]) {
      panel(rect, () => {
        shape(navy, 'M570 -4 L666 -4 L848 404 L787 404 Z')
        shape(orange, 'M675 -4 H1005 V404 H868 Z')
        shape(orange, 'M540 -4 H555 L769 404 H759 Z')
        shape(navy, 'M944 -4 H964 L996 404 H988 Z')
        if (rect === starboardWing) registration(367, 167, 420, 86, false)
        if (rect !== stabilizer) {
          // Fuel filler plate, nonslip walk strip and inspection panels.
          shape(navy, 'M-4 184 H90 V304 H-4 Z')
          c.fillStyle = '#8e999d'
          c.beginPath()
          c.ellipse(245, 103, 12, 14, 0, 0, 2 * PI)
          c.fill()
          seam('M235 103 h20 M160 86 h33 v35 h-33 Z', 2)
        }
        seam('M0 302 H973 M0 9 H942 M0 56 H964 M973 15 V368', 2.3, 0.45)
        seam('M0 247 H986 M0 105 H984 M0 396 H970')
        for (let x = 70; x < 960; x += 72) {
          seam('M' + x + ' 12 V300', 1, 0.19)
          c.fillStyle = 'rgba(40,50,60,.25)'
          for (let y = 16; y < 300; y += 9) c.fillRect(x + 4, y, 1.55, 1.55)
        }
        for (let x = 19; x < 970; x += 18) seam('M' + x + ' 322 v64', 0.9, 0.2)
        const occlusion = c.createLinearGradient(0, 0, 129, 0)
        occlusion.addColorStop(0, 'rgba(35,25,25,.6)')
        occlusion.addColorStop(0.46, 'rgba(43,30,27,.19)')
        occlusion.addColorStop(1, 'rgba(42,35,32,0)')
        c.fillStyle = occlusion
        c.fillRect(0, 0, 130, 400)
      })
    }
    panel(fin, () => {
      shape(orange, 'M-4 -4 H1004 V404 H-4 Z')
      shape(navy, 'M-4 207 L484 404 H-4 Z M-4 165 L566 404 H520 L-4 189 Z')
      shape(ivory, 'M337 78 L767 249 L464 232 L599 305 L307 206 L570 214 Z')
      seam('M0 303 H1000 M0 29 H994', 2, 0.46)
      for (let x = 52; x < 1000; x += 153) seam('M' + x + ' 12 V301')
      for (let x = 16; x < 998; x += 30) seam('M' + x + ' 323 v68')
    })
    for (const rect of [portBody, starboardBody]) {
      panel(rect, () => {
        shape(orange, 'M-4 119 Q180 198 414 193 T1004 19 V404 H-4 Z')
        shape(ivory, 'M-4 201 C330 268 810 265 1004 163 V404 H-4 Z')
        shape(navy, 'M-4 182 C315 255 855 202 1004 62 V140 C723 232 286 259 -4 196 Z')
        shape(navy, 'M-4 217 C347 272 856 247 1004 172 V184 C792 254 303 271 -4 226 Z')
        shape(orange, 'M-4 -3 H36 L18 404 H-4 Z')
        registration(641, 105, 162, 52, rect === starboardBody)
        seam('M135 0 V400 M172 0 V400 M217 48 L204 170 V299 H389 V15 M515 0 V404 M830 0 V404', 0.74)
        seam('M0 160 H173 M0 350 H1000 M269 0 V38 M381 160 h-14 v4 h14 z', 1.1, 0.5)
        for (let x = 445; x < 831; x += 75) seam('M' + x + ' 0 V400', 0.38, 0.16)
        for (const x of [42, 138, 169, 202, 389, 517, 832]) {
          c.fillStyle = 'rgba(30,39,57,.35)'
          for (let y = 2; y < 400; y += 9) c.fillRect(x, y, 0.95, 1.56)
        }
      })
    }
  })
}

function surface(
  cols: number,
  rows: number,
  sample: (u: number, v: number) => Point,
  reverse: boolean,
  rect?: Rect,
) {
  const positions: number[] = [],
    uvs: number[] = [],
    indices: number[] = []
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const u = i / cols,
        v = j / rows
      const [x, y, z, s = u, t = v] = sample(u, v)
      positions.push(x, y, z)
      if (rect) uvs.push((rect[0] + s * rect[2]) / 2048, 1 - (rect[1] + t * rect[3]) / 2048)
      else uvs.push(s, t)
      if (i === cols || j === rows) continue
      const a = j * (cols + 1) + i,
        b = a + cols + 1
      if (reverse) indices.push(a, b, a + 1, b, b + 1, a + 1)
      else indices.push(a, a + 1, b, b, a + 1, b + 1)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

// Longitudinal stations [z, half beam, crown, keel]. Interpolate tangent slopes
// for a continuous highlight from the cowling over the cabin and down the spine.
const stations = [
  [-2.8, 0.33, 0.33, -0.32],
  [-2.69, 0.457, 0.407, -0.415],
  [-2.41, 0.51, 0.43, -0.506],
  [-1.6, 0.601, 0.49, -0.57],
  [-1.39, 0.625, 0.547, -0.586],
  [-0.76, 0.666, 0.932, -0.602],
  [-0.48, 0.679, 1.013, -0.606],
  [0.29, 0.675, 1.002, -0.592],
  [0.79, 0.635, 0.93, -0.543],
  [1.61, 0.497, 0.637, -0.404],
  [2.39, 0.354, 0.441, -0.24],
  [3.58, 0.2, 0.333, 0.002],
  [4.37, 0.121, 0.292, 0.093],
  [4.61, 0.048, 0.256, 0.158],
  [4.67, 0.008, 0.215, 0.2],
]
function section(z: number, a: number, side: number, offset = 0): Point {
  let index = 1
  while (index < stations.length - 1 && z > stations[index][0]) index++
  const p = stations[Math.max(0, index - 2)],
    q = stations[index - 1]
  const r = stations[index],
    s = stations[Math.min(index + 1, stations.length - 1)]
  const span = r[0] - q[0],
    t = (z - q[0]) / span
  function cubic(k: number) {
    const m0 = (r[k] - p[k]) / (r[0] - p[0])
    const m1 = (s[k] - q[k]) / (s[0] - q[0])
    return lerp(q[k], r[k], t * t * (3 - 2 * t)) + span * t * (1 - t) * ((1 - t) * m0 - t * m1)
  }
  const width = cubic(1),
    top = cubic(2),
    bottom = cubic(3)
  const square = 1 - 0.17 * smoothstep(width, 0.3, 0.67)
  const round = (n: number) => sign(n) * abs(n) ** square
  return [
    side * round(sin(a)) * (width + offset),
    (top + bottom) / 2 + round(cos(a)) * ((top - bottom) / 2 + offset),
    z,
    (z + 2.8) / 7.47,
    a / PI,
  ]
}

// Port and starboard share the same tapered airfoil. The fin uses a vertical span.
type Foil = 'wing' | 'tail' | 'fin'
function foil(
  kind: Foil,
  side: number,
  face: number,
  u: number,
  t: number,
  flap = false,
  raised = 0,
): Point {
  const main = kind === 'wing',
    upright = kind === 'fin'
  const span = main ? lerp(0.41, 5.5, u) : upright ? lerp(0.26, 2.01, u) : lerp(0.06, 1.96, u)
  const tip = smoothstep(u, 0.935, 1)
  const lead = main
    ? -1.17 + 0.49 * u + 0.21 * tip
    : upright
      ? 2.27 + 1.48 * u - 0.175 * (1 - cos(2 * u)) + 0.54 * (1 - Math.exp(-9 * u)) + 0.1 * tip
      : 3.04 + 0.65 * u + 0.11 * tip
  const trailing = main
    ? 0.89 - 0.5 * u - 0.08 * tip
    : upright
      ? 4.574 + 0.19 * u - 0.048 * tip
      : 4.52 + 0.01 * u - 0.06 * tip
  const chord = trailing - lead
  const profile = 0.2969 * sqrt(t) - 0.126 * t - 0.3516 * t ** 2 + 0.2843 * t ** 3 - 0.1036 * t ** 4
  const thickness = 5 * (main ? 0.131 : 0.105) * profile * chord * sqrt(Math.max(0, 1 - tip))
  const z = lead + t * chord
  if (upright) return [face * thickness, span, z, u, t]
  const y = main ? -0.316 + 0.48 * u + 0.126 * tip : 0.173 + 0.088 * u
  const camber = main ? chord * (0.076 * t * (1 - t) - 0.031 * (t - 0.5)) : 0
  const deflection = flap ? (t - 0.75) * chord : 0
  return [
    side * span,
    y + camber + face * thickness - deflection * 0.324 + raised,
    z - deflection * 0.054,
    u,
    t,
  ]
}

export function panelHinge(kind: Foil, side: number, start: number, end: number) {
  const at = (u: number) => {
    const [x, y, z] = foil(kind, side, 0, u, 0.75)
    return new V(x, y, z)
  }
  const origin = at(start)
  return { origin, axis: at(end).sub(origin).normalize() }
}

/** Actual actuator positions. Positive inputs command right roll, nose up and nose right. */
export type AircraftControls = {
  aileron: number
  elevator: number
  rudder: number
  steering: number
  flaps: number
  gear: number
  spoilers: number
  rpm: number
}

type WheelMotion = { compression: number; angle: number; steering: number }

export function createAircraft(playable = false) {
  const root = new THREE.Group()
  root.name = 'N62PB'
  const paint = new THREE.MeshStandardMaterial({ map: livery(), roughness: 0.29, metalness: 0.1 })
  const glass = new THREE.MeshStandardMaterial({ color: '#274456', roughness: 0.125, metalness: 0.48 })
  const trim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.24 })
  const lamps = new THREE.MeshBasicMaterial({ vertexColors: true })
  // From the chase camera the underside is visible after deployment.
  const spoilerPaint = paint.clone()
  spoilerPaint.side = THREE.DoubleSide
  paint.name = 'Paint'
  spoilerPaint.name = 'Spoiler'
  glass.name = 'Glass'
  const skins: THREE.BufferGeometry[] = [],
    windows: THREE.BufferGeometry[] = []
  const fittings: THREE.BufferGeometry[] = [],
    bulbs: THREE.BufferGeometry[] = []
  const spoilerSkins: THREE.BufferGeometry[] = []
  // Keep locked surfaces inside the original draw batches during benchmark
  // playback. Live flight substitutes rigid panels driven by their own hinges.
  const lockedSkins: THREE.BufferGeometry[] = [],
    lockedFittings: THREE.BufferGeometry[] = []
  const rig = new THREE.Group()
  rig.visible = false
  root.add(rig)
  const actuators: ((controls: AircraftControls) => void)[] = []
  function hinge(name: string, parts: THREE.BufferGeometry[], material: THREE.Material, origin: Point) {
    const mesh = batch(parts, material)
    mesh.name = name
    mesh.geometry.translate(-origin[0], -origin[1], -origin[2])
    mesh.position.set(origin[0], origin[1], origin[2])
    rig.add(mesh)
    return mesh
  }

  const liveSkins: THREE.BufferGeometry[] = []
  // Resolve each pivot from the local chord, including taper and dihedral.
  function panel(
    kind: Foil,
    side: number,
    start: number,
    end: number,
    count: number,
    name: string,
    angle: (controls: AircraftControls) => number,
  ) {
    const fixed = kind === 'wing' ? skins : liveSkins
    const movable: THREE.BufferGeometry[] = []
    const flap = name === 'Flap'
    const vertical = kind === 'fin'
    const sample = (u: number, face: number, chord: number, deployed = false) =>
      foil(kind, side, face, lerp(start, end, u), chord, deployed)
    for (const face of sides) {
      const mat = vertical
        ? fin
        : kind === 'tail'
          ? stabilizer
          : side * face < 0
            ? portWing
            : starboardWing
      const reverse = vertical ? face < 0 : face * side > 0
      fixed.push(surface(count, 13, (u, v) => sample(u, face, 0.75 * v * v), reverse, mat))
      const trailing = (deployed: boolean) =>
        surface(count, 5, (u, v) => sample(u, face, lerp(0.75, 1, v), deployed), reverse, mat)
      const neutral = trailing(false)
      if (kind === 'wing') lockedSkins.push(flap ? trailing(true) : neutral)
      movable.push(neutral)
    }
    // Cap both sides of the hinge and the moving panel's outboard edges.
    const mat = vertical ? fin : kind === 'tail' ? stabilizer : side < 0 ? portWing : starboardWing
    for (const u of [0, 1]) {
      movable.push(
        surface(
          1,
          5,
          (v, t) => sample(u, 2 * v - 1, lerp(0.75, 1, t)),
          vertical ? u === 1 : side > 0 ? u === 0 : u === 1,
          mat,
        ),
      )
    }
    const cap = (u: number, v: number) => sample(u, 2 * v - 1, 0.75)
    movable.push(surface(count, 1, cap, !vertical && side > 0, mat))
    liveSkins.push(surface(count, 1, cap, vertical || side < 0, mat))
    const { origin, axis } = panelHinge(kind, side, start, end)
    const mesh = hinge(name + (vertical ? '' : side < 0 ? ' L' : ' R'), movable, paint, origin.toArray())
    actuators.push((c) => mesh.quaternion.setFromAxisAngle(axis, THREE.MathUtils.degToRad(angle(c))))
  }
  function colorize(geo: THREE.BufferGeometry, color: string, into = fittings) {
    const rgb = new THREE.Color(color)
    const colors = new Float32Array(geo.getAttribute('position').count * 3)
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i)
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    into.push(geo)
  }
  function ellipse(
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    color: string,
    lit = false,
  ) {
    colorize(
      new THREE.SphereGeometry(1, 16, 10).scale(rx, ry, rz).translate(x, y, z),
      color,
      lit ? bulbs : fittings,
    )
  }
  function rod(a: Point, b: Point, radius: number, color: string, endRadius = radius, into = fittings) {
    const dir = new V(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    const g = new THREE.CylinderGeometry(endRadius, radius, dir.length(), 12)
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), dir.normalize()))
    colorize(g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), color, into)
  }

  for (const side of sides) {
    const skin = side < 0 ? portBody : starboardBody
    skins.push(surface(104, 36, (u, v) => section(lerp(-2.8, 4.67, u), PI * v, side), side < 0, skin))
    // The glazing conforms to the loft. The slightly larger dark layer around
    // each pane provides a continuous recessed seal on the compound curves.
    function pane(bounds: (v: number) => [number, number, number]) {
      for (const border of [true, false]) {
        const g = surface(
          14,
          16,
          (u, v) => {
            const [front, back, angle] = bounds(border ? v : lerp(0.027, 0.973, v))
            return section(
              lerp(front, back, border ? u : lerp(0.026, 0.974, u)),
              angle,
              side,
              border ? 0.011 : 0.019,
            )
          },
          side < 0,
        )
        if (border) colorize(g, '#101829')
        else windows.push(g)
      }
    }
    pane((v) => [-1.403 + 0.083 * v, -0.59 - 0.636 * smoothstep(v, 0.39, 1), 1.2 * v])
    pane((v) => [-0.55 - 0.627 * smoothstep(v, 0, 1), 0.11 + 0.026 * v, 0.47 + 0.73 * v])
    pane((v) => [0.178 + 0.025 * v, 0.826 - 0.022 * v, 0.47 + 0.714 * v])
    pane((v) => [0.897 - 0.022 * v, 1.567 - 0.506 * v * v, 1.11 * v])
    rod([side * 0.7, 0.31, -0.049], [side * 0.7, 0.31, 0.064], 0.013, '#acb2b9')
    // Segments along the wing separate the flaps, ailerons and tip caps.
    const { flap, aileron, elevator } = panelSpan
    const segments: [number, number][] = [
      [0, flap[0]],
      [aileron[1], 1],
    ]
    // The mesh hinge axes point outboard, so their signs differ across the fuselage.
    panel('wing', side, ...flap, 16, 'Flap', (c) => side * panelAngle('flap', side, c))
    panel('wing', side, ...aileron, 12, 'Aileron', (c) => side * panelAngle('aileron', side, c))
    panel('tail', side, ...elevator, 24, 'Elevator', (c) => side * panelAngle('elevator', side, c))
    for (const face of sides) {
      const mat = side * face < 0 ? portWing : starboardWing
      for (const [i, j] of segments) {
        const n = i > 0.9 ? 10 : Math.ceil((j - i) * 32)
        skins.push(
          surface(
            n,
            13,
            (u, v) => foil('wing', side, face, lerp(i, j, u), 0.75 * v * v),
            face * side > 0,
            mat,
          ),
        )
        skins.push(
          surface(
            n,
            5,
            (u, v) => foil('wing', side, face, lerp(i, j, u), lerp(0.75, 1, v)),
            face * side > 0,
            mat,
          ),
        )
      }
      lockedSkins.push(
        surface(24, 18, (u, v) => foil('tail', side, face, u, v * v), face * side > 0, stabilizer),
      )
    }
    lockedSkins.push(surface(26, 18, (u, v) => foil('fin', 1, side, u, v * v), side < 0, fin))
    for (const u of [flap[0], flap[1], aileron[1]]) {
      const p = foil('wing', side, 1, u, 0.75)
      const q = foil('wing', side, 1, u, 0.998, u < aileron[1])
      rod(p, q, 0.008, navy, 0.008, lockedFittings)
    }
    // Wing-root fillet, pitot, vents and retractable gear doors.
    ellipse(side * 0.558, -0.238, -0.159, 0.202, 0.186, 1.023, ivory)
    ellipse(side * 0.272, 0.062, -2.769, 0.126, 0.086, 0.056, '#18202c')
    rod([side * 0.34, -0.4, -2.003], exhaustPoints[side < 0 ? 0 : 1], 0.055, '#604d48')
    for (let i = 0; i < 4; i++)
      ellipse(side * (0.536 + i * 0.009), -0.105, -2.178 + i * 0.082, 0.023, 0.107, 0.026, navy)
    if (side < 0) rod([-3.97, 0.026, -0.65], [-3.97, 0.026, -1.21], 0.014, '#78838a')
    const spoilerAt = (u: number, v: number) =>
      foil('wing', side, 1, lerp(0.125, 0.533, u), lerp(0.443, 0.633, v), false, 0.006)
    const panelSkin = surface(8, 4, spoilerAt, side > 0, side < 0 ? portWing : starboardWing)
    spoilerSkins.push(panelSkin)
    const spoiler = hinge(
      side < 0 ? 'Spoiler L' : 'Spoiler R',
      [panelSkin],
      spoilerPaint,
      spoilerAt(0, 0),
    )
    const tip = spoilerAt(1, 0)
    const axis = new V(tip[0], tip[1], tip[2]).sub(spoiler.position).normalize()
    actuators.push((c) => spoiler.quaternion.setFromAxisAngle(axis, -side * 0.86 * c.spoilers))
  }
  panel('fin', 1, 0, 1, 26, 'Rudder', (c) => c.rudder * rudderTravel)
  rig.add(batch(liveSkins, paint))

  // Keep the scripted benchmark's rigid gear in its original draw batch.
  for (const side of [-1, 0, 1]) {
    const first = fittings.length
    const main = side !== 0
    const radius = main ? 0.252 : 0.195,
      tube = main ? 0.073 : 0.057
    const x = side * 1.55,
      y = -1.35 + radius,
      z = main ? 0.41 : -2.02
    const metal = '#9ca7b4'
    const yTop = main ? -0.256 : -0.439
    rod([x * 0.907, yTop, z - 0.03], [x * 0.974, y + 0.295, z], 0.061, ivory, 0.052)
    rod([x * 0.974, y + 0.295, z], [x, y + 0.126, z], 0.041, metal)
    rod([x * 0.935, y + 0.45, z], [x, y + 0.223, z + 0.118], 0.015, metal)
    rod([x, y + 0.223, z + 0.118], [x, y + 0.103, z], 0.015, metal)
    if (main) {
      rod([x * 0.675, yTop, z - 0.198], [x * 0.95, y + 0.315, z], 0.032, metal, 0.032, lockedFittings)
      colorize(
        new THREE.BoxGeometry(0.042, 0.57, 0.278)
          .rotateZ(side * 0.2)
          .translate(x * 0.935 + side * 0.106, -0.569, z),
        ivory,
      )
      rod([x - side * 0.089, y + 0.142, z], [x - side * 0.09, y, z], 0.048, metal)
    } else {
      for (const s of sides) rod([x, y + 0.276, z], [s * 0.073, y, z], 0.028, metal)
    }
    const tire = new THREE.TorusGeometry(radius - tube, tube, 10, 36).rotateY(PI / 2).translate(x, y, z)
    colorize(tire, '#171c22')
    rod([x - tube, y, z], [x + tube, y, z], radius * 0.492, '#464a50')
    rod([x - tube - 0.006, y, z], [x + tube + 0.006, y, z], radius * 0.412, ivory)
    rod([x - tube - 0.012, y, z], [x + tube + 0.012, y, z], radius * 0.169, metal)
    lockedFittings.push(...fittings.splice(first))
  }

  // The three live wheels share one unit-radius mesh. A sidewall balance mark
  // and recessed hub holes make spin and a locked brake visible at low speed.
  const wheelParts: THREE.BufferGeometry[] = []
  const profile = [
    [0.45, -0.21],
    [0.55, -0.28],
    [0.71, -0.29],
    [0.88, -0.265],
    [0.97, -0.2],
    [1, -0.13],
    [0.97, -0.11],
    [1, -0.09],
  ].map(([r, x]) => new THREE.Vector2(r, x))
  const tire = new THREE.LatheGeometry(
    [
      ...profile,
      ...profile
        .slice()
        .reverse()
        .map((p) => new THREE.Vector2(p.x, -p.y)),
    ],
    48,
  ).rotateZ(-PI / 2)
  colorize(tire, '#171c22', wheelParts)
  const marker = new THREE.Color('#ff8b4a')
  const rubber = tire.getAttribute('position')
  for (let i = 0; i < rubber.count; i++) {
    if (abs(rubber.getZ(i)) < 0.04 && rubber.getY(i) > 0.5 && abs(rubber.getX(i)) > 0.27)
      tire.getAttribute('color').setXYZ(i, marker.r, marker.g, marker.b)
  }
  const hub = (extent: number, radius: number, color: string, y = 0, z = 0) =>
    rod([-extent, y, z], [extent, y, z], radius, color, radius, wheelParts)
  hub(0.247, 0.502, '#59616a')
  hub(0.265, 0.439, ivory)
  hub(0.317, 0.163, '#9ca7b4')
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * PI) / 5
    hub(0.27, 0.077, '#3e4752', 0.303 * cos(a), 0.303 * sin(a))
  }
  const tires = new THREE.InstancedMesh(mergeGeometries(wheelParts), trim, 3)
  tires.name = 'Wheels'
  tires.castShadow = tires.receiveShadow = true
  tires.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  tires.boundingSphere = new THREE.Sphere(new V(), 3)
  rig.add(tires)

  const wheelMatrix = new THREE.Matrix4()
  const gearLegs = wheelPoints.map(([x, bottom, z], index) => {
    const side = Math.sign(x)
    const main = side !== 0
    const radius = wheelRadius(!main)
    const y = bottom + radius
    const top = main ? -0.256 : -0.439
    const pivotX = x * 0.907
    const column = x - side * 0.118
    const sleeve = y + (main ? 0.39 : 0.48)
    const fork = main ? 0.12 : 0.245
    const metal = '#9ca7b4'
    // Build both ends of the oleo travel with identical topology. Only the
    // piston, fork and torque links move. The upper sleeve and door stay fixed.
    function strut(travel: number) {
      const parts: THREE.BufferGeometry[] = []
      const tube = (a: Point, b: Point, r: number, c = metal, end = r) => rod(a, b, r, c, end, parts)
      const axle = y + travel
      const upper: Point = [column, sleeve + 0.065, z + 0.036]
      const lower: Point = [column, axle + fork, z + 0.036]
      const gap = (upper[1] - lower[1]) / 2
      const lengthSq = ((upper[1] - y - fork) / 2) ** 2 + 0.09 ** 2
      const elbow: Point = [column, lower[1] + gap, upper[2] + sqrt(lengthSq - gap * gap)]
      tube([pivotX, top, z], [column, sleeve, z], 0.062, ivory, 0.052)
      tube([column, sleeve + 0.018, z], [column, sleeve - 0.008, z], 0.059, '#5a6573')
      tube([column, sleeve, z], [column, axle + fork, z], 0.036, '#d3dfed')
      tube(upper, elbow, 0.014)
      tube(elbow, lower, 0.014)
      tube([column - 0.024, elbow[1], elbow[2]], [column + 0.024, elbow[1], elbow[2]], 0.017)
      if (main) {
        tube([pivotX, top, z - 0.36], [column, sleeve + 0.06, z], 0.032)
        colorize(
          new THREE.BoxGeometry(0.032, 0.465, 0.27)
            .rotateZ(side * 0.06)
            .translate(x - side * 0.19, -0.49, z),
          ivory,
          parts,
        )
        tube([column, axle + fork + 0.02, z], [column, axle, z], 0.043)
        tube([column, axle, z], [x, axle, z], 0.041)
      } else {
        for (const s of sides) {
          tube([0, axle + fork, z], [s * 0.089, axle + 0.2, z], 0.025)
          tube([s * 0.089, axle + 0.2, z], [s * 0.089, axle, z], 0.023)
        }
        tube([-0.09, axle, z], [0.09, axle, z], 0.028)
      }
      return parts
    }
    const name = main ? (side < 0 ? 'Main gear L' : 'Main gear R') : 'Nose gear'
    const leg = hinge(name, strut(0), trim, [pivotX, top, z])
    const compressed = mergeGeometries(strut(stroke)).translate(-pivotX, -top, -z)
    leg.geometry.morphAttributes.position = [compressed.getAttribute('position')]
    leg.geometry.morphAttributes.normal = [compressed.getAttribute('normal')]
    leg.updateMorphTargets()
    const scale = new V(radius, radius, radius)
    return (controls: AircraftControls, wheel?: WheelMotion) => {
      leg.visible = tires.visible
      if (!leg.visible) return
      const travel = THREE.MathUtils.clamp(wheel?.compression ?? 0, 0, stroke)
      leg.morphTargetInfluences![0] = travel / stroke
      // Main wheels fold inboard. The nose folds aft and steers about the axle centerline.
      if (main) leg.rotation.z = -side * (1 - controls.gear) * 1.74
      else {
        leg.rotation.x = -(1 - controls.gear) * 1.72
        leg.rotation.y =
          -(wheel?.steering ?? controls.steering * 0.39) * smoothstep(controls.gear, 0.85, 1)
      }
      leg.updateMatrix()
      // Forward is -Z, so a rolling wheel turns about -X.
      wheelMatrix
        .makeRotationX(-(wheel?.angle ?? 0))
        .scale(scale)
        .setPosition(x - pivotX, y + travel - top, 0)
        .premultiply(leg.matrix)
      tires.setMatrixAt(index, wheelMatrix)
    }
  })
  if (playable) {
    // Inner covers clear the wheels early on extension. The outer main
    // doors are fixed to the upper sleeves and follow each leg throughout.
    for (const side of sides) {
      const suffix = side < 0 ? ' L' : ' R'
      for (const main of [true, false]) {
        const width = main ? 0.52 : 0.156
        const origin: Point = main ? [side * 1.22, -0.32, 0.31] : [side * 0.156, -0.525, -1.82]
        const parts: THREE.BufferGeometry[] = []
        colorize(
          new THREE.BoxGeometry(width, 0.02, main ? 0.47 : 0.77).translate(
            origin[0] - (side * width) / 2,
            origin[1],
            origin[2],
          ),
          ivory,
          parts,
        )
        const door = hinge((main ? 'Main door' : 'Nose door') + suffix, parts, trim, origin)
        actuators.push((c) => {
          const open = smoothstep(c.gear, 0, 0.24)
          door.rotation.z = side * (main ? 1.33 : 1.41) * open
        })
      }
    }
    for (const [i, suffix] of [' L', ' R'].entries()) {
      socket('Exhaust' + suffix, exhaustPoints[i])
      socket('Vortex' + suffix, wingtipPoints[i])
    }
    for (const [i, point] of dripPoints.entries()) {
      const kind = (abs(point[0]) - 0.41) / 5.09 <= panelSpan.flap[1] ? 'Flap' : 'Aileron'
      const panel = rig.getObjectByName(kind + (point[0] < 0 ? ' L' : ' R'))!
      const anchor = new THREE.Object3D()
      anchor.name = 'Drip ' + i
      anchor.position.fromArray(point).sub(panel.position)
      panel.add(anchor)
    }
  }
  function socket(name: string, point: Point) {
    const anchor = new THREE.Object3D()
    anchor.name = name
    anchor.position.set(point[0], point[1], point[2])
    rig.add(anchor)
  }
  function light(
    name: string,
    point: [number, number, number],
    radius: [number, number, number],
    color: string,
  ) {
    if (playable) socket(name, point)
    ellipse(...point, ...radius, color, true)
  }
  // Spinner, roof antennae, rear tie-down and light housings.
  rod([0, 0.005, -2.803], [0, 0.005, -2.77], 0.331, navy)
  ellipse(0, 0.023, -2.79, 0.275, 0.275, 0.12, navy)
  ellipse(0, 0.023, -2.89, 0.222, 0.222, 0.302, orange)
  ellipse(0, 1.022, 0.199, 0.048, 0.046, 0.134, ivory)
  rod([0, 0.746, 1.17], [0, 1.128, 1.38], 0.022, ivory, 0.008)
  rod([0, 0.418, 2.48], [0, 0.698, 2.63], 0.018, navy, 0.006)
  light('Tail light', [0, 0.212, 4.649], [0.04, 0.034, 0.046], ivory)
  light('Beacon', [0, 2.017, 4.55], [0.043, 0.047, 0.066], '#ff1704')
  for (const side of sides) {
    const suffix = side < 0 ? ' L' : ' R'
    light(
      'Position light' + suffix,
      [side * 5.442, 0.238, -0.247],
      [0.079, 0.049, 0.095],
      side < 0 ? '#ff1809' : '#1dffa1',
    )
    light('Landing light' + suffix, [side * 2.05, -0.14, -0.993], [0.097, 0.054, 0.04], '#fff6d7')
  }
  function batch(parts: THREE.BufferGeometry[], material: THREE.Material) {
    const merged = mergeGeometries(parts)
    const mesh = new THREE.Mesh(merged, material)
    mesh.castShadow = material !== lamps
    mesh.receiveShadow = material !== lamps
    root.add(mesh)
    return mesh
  }
  function lockable(fixed: THREE.BufferGeometry[], locked: THREE.BufferGeometry[], mat: THREE.Material) {
    const mesh = batch([...fixed, ...locked], mat)
    const count = fixed.reduce((sum, g) => sum + g.index!.count, 0)
    return (live: boolean) => mesh.geometry.setDrawRange(0, live ? count : Infinity)
  }
  const setSkins = lockable(skins, lockedSkins, paint)
  batch(windows, glass)
  const setFittings = lockable(fittings, lockedFittings, trim)
  batch(bulbs, lamps)
  const spoilerHinge = -0.26
  const spoilers = batch(spoilerSkins, spoilerPaint)
  spoilers.geometry.translate(0, 0, -spoilerHinge)
  spoilers.position.z = spoilerHinge

  // A translucent disc with a pair of broad exposure arcs avoids temporal
  // aliasing of a fast two-blade propeller at different display refresh rates.
  const propMap = canvasTexture(256, (c) => {
    c.translate(128, 128)
    if (playable) {
      // Feather the tips across a few texels and integrate a full exposure
      // arc so fast blades cannot strobe against a bright sky.
      const disc = c.createRadialGradient(0, 0, 0, 0, 0, 128)
      disc.addColorStop(0, 'rgba(22,32,45,.28)')
      disc.addColorStop(0.45, 'rgba(22,32,45,.14)')
      disc.addColorStop(0.91, 'rgba(22,32,45,.07)')
      disc.addColorStop(0.95, 'rgba(255,248,228,.13)')
      disc.addColorStop(1, 'rgba(255,248,228,0)')
      c.fillStyle = disc
      c.fillRect(-128, -128, 256, 256)
      return
    }
    c.fillStyle = 'rgba(25,33,43,.13)'
    c.beginPath()
    c.arc(0, 0, 127, 0, 2 * PI)
    c.fill()
    for (let i = 0; i < 2; i++) {
      c.rotate(PI)
      for (let k = 0; k < 40; k++) {
        c.rotate(0.028)
        c.globalAlpha = k / 210
        c.fillStyle = '#182233'
        c.fillRect(22, 0, 96, 3)
        c.fillStyle = ivory
        c.fillRect(118, 0, 9, 3)
      }
      c.rotate(-1.12)
    }
  })
  const prop = new THREE.Mesh(
    new THREE.PlaneGeometry(2.08, 2.08),
    new THREE.MeshBasicMaterial({
      map: propMap,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  )
  prop.position.set(0, 0.023, -2.921)
  root.add(prop)

  // At low RPM the individual blades become visible. Integrate the phase
  // across speed changes so cutting the engine won't snap them back to zero.
  const firstBlade = fittings.length
  for (const side of sides) {
    ellipse(0, side * 0.56, 0, 0.078, 0.48, 0.016, navy)
    ellipse(0, side * 0.99, 0, 0.041, 0.052, 0.017, ivory)
  }
  const bladeMaterial = trim.clone()
  bladeMaterial.transparent = true
  const blades = batch(fittings.splice(firstBlade), bladeMaterial)
  blades.name = 'Propeller blades'
  blades.position.copy(prop.position)
  rig.add(blades)
  let lastTime = 0

  const glow = canvasTexture(64, (c) => {
    const gradient = c.createRadialGradient(32, 32, 0, 32, 32, 32)
    gradient.addColorStop(0, 'rgba(255,255,255,1)')
    gradient.addColorStop(0.25, 'rgba(255,255,255,.3)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    c.fillStyle = gradient
    c.fillRect(0, 0, 64, 64)
  })
  function halo(x: number, y: number, z: number, color: string) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glow,
        blending: THREE.AdditiveBlending,
        color,
        depthWrite: false,
        transparent: true,
      }),
    )
    sprite.position.set(x, y, z)
    sprite.scale.setScalar(0.68)
    root.add(sprite)
    return sprite
  }
  const beacon = halo(0, 2.05, 4.58, '#ff1c0c')
  halo(-5.51, 0.243, -0.213, '#ff2414')
  halo(5.51, 0.243, -0.213, '#14ff99')
  return {
    root,
    update(
      time: number,
      rollout: number,
      controls?: AircraftControls,
      wheels?: readonly WheelMotion[],
      phase?: number,
    ) {
      if (rig.visible !== !!controls) {
        rig.visible = !!controls
        spoilers.visible = !rig.visible
        setSkins(rig.visible)
        setFittings(rig.visible)
        lastTime = time
      }
      if (controls) {
        for (const move of actuators) move(controls)
        tires.visible = controls.gear > 0.001
        for (let i = 0; i < gearLegs.length; i++) gearLegs[i](controls, wheels?.[i])
        if (tires.visible) tires.instanceMatrix.needsUpdate = true
        const rpm = Math.max(0, controls.rpm)
        const dt = Math.max(0, time - lastTime)
        lastTime = time
        prop.rotation.z = phase ?? (prop.rotation.z - (dt * rpm * PI) / 30) % (2 * PI)
        blades.rotation.z = prop.rotation.z
        prop.material.opacity = smoothstep(rpm, 180, 680)
        bladeMaterial.opacity = 1 - prop.material.opacity
        blades.visible = bladeMaterial.opacity > 0
        prop.visible = prop.material.opacity > 0
      } else {
        prop.visible = true
        prop.material.opacity = 1
        prop.rotation.z = time * 165 - rollout * 12
      }
      spoilers.rotation.x = -0.86 * rollout
      beacon.material.opacity = 0.1 + 0.9 * Math.pow(Math.max(0, cos(time * 5.7)), 14)
    },
  }
}
