import * as T from 'three/webgpu'
import { fwidth, positionLocal, positionView, sin, smoothstep, uniform, vec3 } from 'three/tsl'
import { sceneryLayer } from './valley-shadow.ts'
import type { QualityProfile } from './quality.ts'
import { layout, offset, ridge, rng, TILE, type Point } from './terrain.ts'

// The two pitches meet on local X. Keep the caps closed even at grazing angles.
function gable() {
  const geometry = new T.BufferGeometry()
  geometry.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      [-0.5, -0.5, -0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0, 0.5, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0],
      3,
    ),
  )
  geometry.setIndex([0, 1, 2, 4, 3, 5, 1, 4, 5, 1, 5, 2, 3, 0, 2, 3, 2, 5, 0, 3, 4, 0, 4, 1])
  const roof = geometry.toNonIndexed()
  roof.computeVertexNormals()
  return roof
}

// Each layer fades independently. The house shell remains intact when its
// joinery recedes. The opaque dither avoids sorting transparent windows.
function layer(minimum: number, maximum: number, span: number) {
  const range = uniform(maximum)
  const material = new T.MeshStandardNodeMaterial({ alphaHash: true, roughness: 0.79 })
  material.opacityNode = smoothstep(range.mul(0.74), range, positionView.length()).oneMinus()
  return { minimum, maximum, range, material, span }
}

export function createVillages(root: T.Group, profile: QualityProfile) {
  const { farms, houses, roadside } = layout(true)
  const random = rng(915)
  const choose = (...colors: number[]) => colors[Math.floor(random() * colors.length)]
  const layers = {
    shell: layer(5200, profile.treeDistance + 2150, TILE * 4),
    street: layer(950, profile.treeDistance * 0.44, TILE * 2),
    trim: layer(360, profile.treeDistance * 0.19, TILE),
  }
  // The walls and pitched roofs share fine overlapping courses. Filter the
  // grooves before individual boards become smaller than a screen pixel.
  const course = positionLocal.y.mul(32)
  const grooves = sin(course)
    .mul(0.5)
    .add(0.5)
    .pow(6)
    .mul(smoothstep(0.7, 3, fwidth(course)).oneMinus())
  layers.shell.material.colorNode = vec3(grooves.mul(-0.21).add(1))
  const shapes = {
    box: new T.BoxGeometry(),
    roof: gable(),
    wheel: new T.CylinderGeometry(0.5, 0.5, 1, 12).rotateX(Math.PI / 2),
  }
  type Layer = keyof typeof layers
  type Shape = keyof typeof shapes
  type Batch = { layer: Layer; shape: Shape; matrices: T.Matrix4[]; colors: number[] }
  const batches = new Map<string, Batch>()
  const transform = new T.Object3D()
  function pieces(lot: Point & { yaw: number }, layer: Layer, shape: Shape = 'box') {
    const { span } = layers[layer]
    const key = [layer, shape, Math.floor(lot.x / span), Math.floor(lot.z / span)].join('/')
    let batch = batches.get(key)
    if (!batch) batches.set(key, (batch = { layer, shape, matrices: [], colors: [] }))
    return (
      color: number,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      slope = 0,
    ) => {
      const p = offset(lot, x, z)
      transform.position.set(p.x, y, p.z)
      transform.scale.set(w, h, d)
      transform.rotation.set(0, lot.yaw, slope, 'YXZ')
      transform.updateMatrix()
      batch.matrices.push(transform.matrix.clone())
      batch.colors.push(color)
    }
  }

  for (const lot of [...farms, ...houses]) {
    const house = 'setback' in lot
    const { width: w, depth: d, bottom, eaves } = lot
    const box = pieces(lot, 'shell')
    const roof = pieces(lot, 'shell', 'roof')
    const trim = pieces(lot, 'trim')
    const wall = house
      ? choose(0xe3d9be, 0xc8bd9c, 0xcfa184, 0xe3d5c4)
      : choose(0x84564a, 0xb6a689, 0xc5bda1, 0x785841)
    const tile = choose(0x904c38, 0xab5b3f, 0x675e58, 0x575d64)
    const timber = choose(0x4c3930, 0x4e5547, 0x5c4845)
    const top = ridge(lot)
    box(wall, 0, (bottom + eaves) / 2, 0, w, eaves - bottom, d)
    roof(tile, 0, top - 0.13 * (d + 1), 0, w + 1, 0.26 * (d + 1), d + 1)
    box(0x78655c, w * 0.29, top + 0.38, 0, 0.73, 1.46, 0.73)
    box(0x93857a, w * 0.29, top + 1.18, 0, 0.8, 0.14, 0.8)
    const floor = eaves - lot.height
    const plinth = floor + 0.45 - bottom
    trim(0x82796c, 0, bottom + plinth / 2, 0, w + 0.04, plinth, d + 0.04)
    // Barn doors face the houses across the lane.
    const front = (d / 2 + 0.06) * (house ? 1 : -1)
    const entrance = house ? 1.35 : w * 0.36
    const lintel = house ? 2.5 : lot.height * 0.75
    trim(timber, 0, floor + (lintel - 0.35) / 2, front, entrance, lintel + 0.35, 0.13)
    trim(0xc4b89f, 0, floor + lintel, front, entrance + 0.35, 0.15, 0.22)
    for (const side of [-1, 1]) {
      trim(timber, 0, eaves - 0.1, side * (d / 2 + 0.1), w + 0.7, 0.22, 0.24)
      for (const x of [-0.32, 0.32]) {
        const height = house ? 1.34 : 1.05
        const levels = house && lot.height > 5 ? [1.85, 4.55] : [lot.height * 0.53]
        for (const y of levels) {
          const z = side * (d / 2 + 0.04)
          trim(0x628096, w * x, floor + y, z, 1.62, height, 0.11)
          if (house && profile.id !== 'low') {
            trim(0xd6cbb5, w * x, floor + y + height / 2, z, 1.88, 0.13, 0.19)
            trim(0xd6cbb5, w * x, floor + y, z, 1.68, 0.075, 0.14)
          }
          if (profile.id === 'high' || profile.id === 'ultra') {
            trim(0xc1b6a4, w * x, floor + y, z, 0.09, height, 0.18)
            trim(timber, w * x, floor + y - height / 2, z, 1.92, 0.14, 0.23)
          }
        }
      }
    }
  }

  for (const prop of roadside) {
    const box = pieces(prop, 'street')
    if (prop.kind === 'fence') {
      for (const [i, y] of prop.posts.entries()) {
        const x = i * 2.5 - 3.75
        box(0x746047, x, y + 0.52, 0, 0.16, 1.44, 0.16)
        if (!i) continue
        const dy = y - prop.posts[i - 1]
        for (const h of [0.45, 1]) {
          box(
            0x9b825f,
            x - 1.25,
            y - dy / 2 + h,
            0,
            Math.hypot(2.5, dy),
            0.12,
            0.09,
            Math.atan2(dy, 2.5),
          )
        }
      }
    } else if (prop.kind === 'lamp') {
      const y = prop.y
      box(0x666c69, 0, y + 2.7, 0, 0.24, 5.8, 0.24)
      box(0x535955, 0, y + 5.53, 0.72, 0.14, 0.14, 1.44)
      box(0x424748, 0, y + 5.49, 1.45, 0.42, 0.22, 0.76)
      box(0xede1c3, 0, y + 5.33, 1.45, 0.36, 0.1, 0.69)
    } else {
      const y = prop.y
      const paint = choose(0x9c3723, 0x506336, 0xae7633)
      const wheel = pieces(prop, 'street', 'wheel')
      box(paint, -0.84, y + 1, 0, 1.74, 0.92, 1.67)
      box(0x314351, -0.84, y + 2, 0, 1.54, 1.32, 1.61)
      box(paint, -0.84, y + 2.75, 0, 1.74, 0.26, 1.84)
      box(paint, 0.96, y + 1.09, 0, 2.3, 0.92, 1.36)
      box(0x3b372f, 2.09, y + 1.1, 0, 0.08, 0.64, 1.21)
      for (const side of [-1, 1]) {
        for (const [x, r] of [
          [-1.22, 0.88],
          [1.36, 0.61],
        ]) {
          wheel(0x2e2b25, x, y + r - 0.09, side * 0.88, r * 2, r * 2, 0.58)
          wheel(0xc1b38a, x, y + r - 0.09, side * 1.15, r, r, 0.06)
        }
      }
    }
  }

  const tiles: { mesh: T.InstancedMesh; layer: Layer }[] = []
  const shade = new T.Color()
  for (const [key, { matrices, colors, shape, layer }] of batches) {
    const mesh = new T.InstancedMesh(shapes[shape], layers[layer].material, matrices.length)
    mesh.name = 'Village ' + key
    matrices.forEach((matrix, i) => {
      mesh.setMatrixAt(i, matrix)
      mesh.setColorAt(i, shade.setHex(colors[i]))
    })
    mesh.computeBoundingBox()
    mesh.castShadow = layer !== 'trim'
    mesh.layers.enable(sceneryLayer)
    mesh.receiveShadow = true
    root.add(mesh)
    tiles.push({ mesh, layer })
  }

  const ranges = Object.values(layers)
  function update(eye: T.Vector3, detail: number) {
    for (const { range, minimum, maximum } of ranges) {
      range.value = T.MathUtils.lerp(minimum, maximum, detail)
    }
    for (const { mesh, layer } of tiles) {
      mesh.visible = mesh.boundingBox!.distanceToPoint(eye) < layers[layer].range.value
    }
  }
  return { update }
}
