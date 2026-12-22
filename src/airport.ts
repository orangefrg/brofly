import * as T from 'three/webgpu'
import {
  cameraPosition,
  float,
  materialOpacity,
  modelPosition,
  positionGeometry,
  positionLocal,
  smoothstep,
  vec3,
} from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { random } from './alpine.ts'
import { wheelPoints } from './gear.ts'
import { groundAt } from './terrain.ts'
import { aggregate, wetPavement } from './airport-pavement.ts'
import type { GroundFilm } from './film.ts'
import type { RainLight } from './rain.ts'

// Adjacent planes must meet at the same height, even from a grazing angle.
const pavementHeight = groundAt(0, 0)

function texture(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void, srgb = true) {
  const cvs = document.createElement('canvas')
  cvs.width = w
  cvs.height = h
  paint(cvs.getContext('2d')!)
  const tex = new T.CanvasTexture(cvs)
  if (srgb) tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 8
  return tex
}

function runwayMap(rand: () => number, playable = false) {
  return texture(512, 4096, (c) => {
    c.fillStyle = '#41464a'
    c.fillRect(0, 0, 512, 4096)
    if (playable) {
      // Slightly different paving passes with a narrow joint between them.
      for (let x = 0; x < 512; x += 64) {
        c.fillStyle = 'rgba(255,255,255,' + rand() * 0.038 + ')'
        c.fillRect(x, 0, 64, 4096)
        c.fillStyle = 'rgba(12,14,18,.27)'
        c.fillRect(x, 0, 1, 4096)
      }
    }
    const white = playable ? '#e3e2d9' : '#f7f6f1'
    c.fillStyle = white
    for (const x of [23, 481]) c.fillRect(x, 0, 8, 4096)
    for (let end = 0; end < 2; end++) {
      c.save()
      if (end === 1) {
        c.translate(512, 4096)
        c.rotate(Math.PI)
      }
      for (let j = 0; j < 10; j++) c.fillRect(46 + 43 * j, 3952, 29, 110)
      for (const x of [96, 356]) {
        c.fillRect(x, 3390, 60, 150)
        for (const z of [2880, 3750]) c.fillRect(x, z, 25, 80)
      }
      c.save()
      c.translate(256, 3920)
      c.scale(1, 0.79)
      c.font = '900 150px sans-serif'
      c.textAlign = 'center'
      c.fillText(end ? '18' : '36', 0, 0)
      c.restore()
      for (let i = 0; i < 300; i++) {
        const x = 256 + (rand() < 0.5 ? 1 : -1) * (12 + rand() * 37)
        const y = 3100 + rand() * 580
        c.fillStyle = playable ? 'rgba(14,16,21,.11)' : 'rgba(14,16,21,.052)'
        c.fillRect(x, y, 1 + rand() * 4, 20 + rand() * 280)
      }
      c.restore()
    }
    c.fillStyle = white
    for (let i = 0; i < 25; i++) c.fillRect(249, 426 + 132 * i, 14, 75)
    if (playable) return // Fine wear and exposed aggregate are shaded at metre scale.
    const pixels = c.getImageData(0, 0, 512, 4096)
    for (let i = 0; i < pixels.data.length; i += 4) {
      const delta = (rand() - 0.5) * 18
      for (let k = i; k < i + 3; k++) pixels.data[k] += delta
    }
    c.putImageData(pixels, 0, 0)
  })
}

function runway(material: T.Material) {
  const runway = new T.Mesh(new T.PlaneGeometry(34, 1100), material)
  runway.rotation.x = -Math.PI / 2
  runway.position.set(0, pavementHeight, -550)
  runway.receiveShadow = true
  return runway
}

// Keep the scripted pine-bend-v1 reference independent of playable weather.
function pavement() {
  const rand = random(3128)
  const map = runwayMap(rand)
  const wet = texture(
    512,
    512,
    (c) => {
      const pixels = c.createImageData(512, 512)
      for (let i = 0; i < pixels.data.length; i += 4) {
        const x = (i / 4) % 512,
          y = Math.floor(i / 2048)
        const noise =
          0.24 +
          0.08 * Math.sin(((x + y) * Math.PI) / 64) +
          0.05 * Math.sin(((x - y * 3) * Math.PI) / 32)
        pixels.data[i + 1] = 255 * (0.2 + 0.39 * rand() + noise)
        pixels.data[i + 3] = 255
      }
      c.putImageData(pixels, 0, 0)
    },
    false,
  )
  wet.wrapS = wet.wrapT = T.RepeatWrapping
  wet.repeat.set(1, 32)
  return runway(
    new T.MeshStandardMaterial({
      map,
      roughnessMap: wet,
      roughness: 0.84,
      metalness: 0.23,
      envMapIntensity: 0.28,
    }),
  )
}

function buildings(root: T.Group, playable = false) {
  const lots = new Map<number, T.BufferGeometry[]>()
  function box(
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    l: number,
    tilt = 0,
  ) {
    if (!lots.has(color)) lots.set(color, [])
    lots.get(color)!.push(new T.BoxGeometry(w, h, l).rotateZ(tilt).translate(x, y, z))
  }
  if (!playable) {
    box(0x5b6063, 0, 0.015, -550, 38, 0.025, 1100)
    box(0x606265, 49, 0.023, -345, 60, 0.032, 273)
  }
  for (let i = 0; i < 5; i++) {
    const z = -252 - i * 48,
      roof = i % 2 ? 0x82524b : 0x596470
    box(0xb5b9b7, 62, 4.5, z, 31, 9, 32)
    box(0x383f46, 46.4, 3.7, z, 0.3, 7.4, 26)
    for (let j = -5; j <= 5; j++) box(0x838785, 46.2, 3.7, z + 2.38 * j, 0.08, 7.3, 2.28)
    for (const s of [-1, 1]) box(roof, 62 + 8 * s, 10, z, 16.7, 0.47, 33, -s * 0.138)
    box(0xeac38c, 46, 8.15, z, 0.2, 0.5, 24)
    if (playable) {
      // Close the gable under the roof, then frame the doors and clerestory.
      const gable = new T.BoxGeometry(31, 2.1, 32)
      const p = gable.attributes.position
      for (let j = 0; j < p.count; j++) if (p.getY(j) > 0) p.setX(j, 0)
      lots.get(0xb5b9b7)!.push(gable.translate(62, 10.05, z))
      box(roof, 62, 1.2, z, 31.1, 2.4, 32.1)
      box(0x383f46, 45.9, 7.52, z, 0.72, 0.32, 27)
      for (let j = -5; j <= 5; j++) {
        const panel = z + 2.38 * j
        box(0x354659, 46.13, 4.4, panel, 0.1, 1.05, 2)
        box(0x383f46, 45.87, 8.13, z + 2.2 * j, 0.1, 0.59, 0.15)
      }
      for (const s of [-1, 1]) {
        box(roof, 46.1, 3.75, z + s * 13.45, 0.7, 7.5, 0.66)
        box(0x383f46, 50, 1.35, z + s * 16.08, 1.5, 2.7, 0.1)
        for (let x = 55; x <= 75; x += 4) {
          box(0x354659, x, 5.8, z + s * 16.08, 3.3, 1.5, 0.1)
          box(0x838785, x - 2, 4.5, z + s * 16.1, 0.17, 9, 0.15)
        }
      }
    }
  }
  box(0x8d8a82, 42, 6, -191, 5, 12, 5)
  box(0x354659, 42, 13, -191, 8, 2.6, 8)
  box(0x939da2, 42, 14.5, -191, 9, 0.45, 9)
  box(0x8f9798, 42, 17, -191, 0.18, 5, 0.18)
  box(0x9c9b96, -34, 3, -61, 0.16, 6, 0.16)
  if (playable) {
    box(0x383f46, 42, 11.6, -191, 8.9, 0.4, 8.9)
    for (let x = -4; x <= 4; x += 2)
      for (const s of [-4, 4]) {
        box(0x9c9b96, 42 + x, 13, -191 + s, 0.18, 2.6, 0.18)
        box(0x9c9b96, 42 + s, 13, -191 + x, 0.18, 2.6, 0.18)
      }
    // All static buildings share one draw regardless of trim colour.
    const parts: T.BufferGeometry[] = []
    for (const [color, geos] of lots) {
      const shade = new T.Color(color)
      for (const geo of geos) {
        const colors = new T.BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3)
        for (let j = 0; j < colors.count; j++) colors.setXYZ(j, shade.r, shade.g, shade.b)
        geo.setAttribute('color', colors)
        parts.push(geo)
      }
    }
    const mesh = new T.Mesh(
      mergeGeometries(parts),
      new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.76 }),
    )
    mesh.castShadow = mesh.receiveShadow = true
    root.add(mesh)
    parts.forEach((g) => g.dispose())
    return
  }
  for (let i = 0; i < 5; i++)
    box(
      i % 2 ? 0xf5f5eb : 0xe34a16,
      -34 + i * 0.71,
      6.2 - i * 0.14,
      -61,
      0.74,
      0.8 - 0.09 * i,
      0.82 - 0.09 * i,
      -0.19,
    )
  for (const [color, geos] of lots) {
    const group = new T.Mesh(
      mergeGeometries(geos),
      new T.MeshStandardMaterial({ color, roughness: 0.78, envMapIntensity: 0.2 }),
    )
    root.add(group)
    geos.forEach((g) => g.dispose())
  }
}

function lampMap() {
  return texture(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.09, 'rgba(255,255,255,.88)')
    g.addColorStop(0.2, 'rgba(255,255,255,.25)')
    g.addColorStop(0.48, 'rgba(255,255,255,.048)')
    g.addColorStop(1, 'rgba(255,255,255,0)')
    c.fillStyle = g
    c.fillRect(0, 0, 64, 64)
  })
}

function lampMaterial(map: T.Texture, transmittance: T.Node<'float'>, reflection?: T.Node<'float'>) {
  const material = new T.MeshBasicNodeMaterial({
    map,
    fog: false,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    side: T.DoubleSide,
    forceSinglePass: true,
  })
  // Additive blending already sees the haze behind the glow. Fade only
  // the extra light, and break up each streak where the pavement is dry.
  const intensity = reflection ? materialOpacity.min(reflection) : materialOpacity
  material.opacityNode = intensity.mul(transmittance)
  // The instances translate a unit quad. Face each lamp toward the eye, then
  // project the virtual bulb 0.48 m below the film onto the runway plane.
  const center = positionLocal.sub(positionGeometry)
  const eye = cameraPosition.sub(modelPosition).sub(center)
  const distance = eye.xz.length().max(0.001)
  const across = vec3(eye.z, 0, eye.x.negate()).div(distance).mul(positionGeometry.x)
  if (reflection) {
    const offset = distance.mul(0.48).div(eye.y.add(0.48)).min(20)
    const along = vec3(eye.x, 0, eye.z).div(distance)
    // Keep the bright core at the mirror point. Stretch only the near
    // half of the streak so it fades toward the eye at shallow angles.
    const smear = positionGeometry.y
      .mul(offset.mul(2).add(1.7))
      .add(positionGeometry.y.max(0).mul(offset).mul(2.7))
    material.positionNode = center.add(across.mul(2)).add(along.mul(offset.add(smear)))
    material.maskNode = positionLocal.x
      .abs()
      .lessThan(19)
      .and(positionLocal.z.add(550).abs().lessThan(550))
  } else {
    // Limit the halo's angular size when the chase camera passes through
    // the row of threshold lights at eye level.
    const scale = smoothstep(0, 9, eye.length()).mul(0.92).add(0.08)
    const halo = across.mul(2.7).add(vec3(0, positionGeometry.y.mul(2.35), 0))
    material.positionNode = center.add(halo.mul(scale))
  }
  return material
}

function lighting(
  root: T.Group,
  bloom: T.Texture,
  transmittance?: T.Node<'float'>,
  reflection?: T.Node<'float'>,
) {
  const playable = transmittance !== undefined
  // Two instanced batches for all lamps and their wet reflections.
  const lights: { x: number; z: number; color: number; mirror: boolean }[] = []
  function lamp(x: number, z: number, color: number, mirror = true) {
    lights.push({ x, z, color, mirror })
  }
  for (let z = -20; z >= -1100; z -= 40) for (const x of [-17.4, 17.4]) lamp(x, z, 0xffd49b)
  for (let x = -16; x <= 16; x += 2) {
    lamp(x, -1, 0x38ff9e)
    lamp(x, -1099, 0xff310a)
  }
  for (let z = 32; z < 360; z += 32) {
    for (let j = -1; j <= 1; j++) lamp(j * 1.75, z, 0xffbe7c, false)
    if (z === 160)
      for (let i = 2; i < 7; i++) for (const s of [-1, 1]) lamp(i * s * 2, z, 0xffe5b8, false)
  }
  const glowM = playable
    ? lampMaterial(bloom, transmittance)
    : new T.MeshBasicMaterial({
        map: bloom,
        transparent: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
        side: T.DoubleSide,
      })
  const glows = new T.InstancedMesh(new T.PlaneGeometry(), glowM, lights.length)
  const mirrors = new T.InstancedMesh(
    new T.PlaneGeometry(1, 1, 1, playable ? 2 : 1),
    playable ? lampMaterial(bloom, transmittance, reflection) : glowM,
    lights.length,
  )
  const m = new T.Matrix4(),
    c = new T.Color()
  let k = 0
  lights.forEach(({ x, z, color, mirror }, i) => {
    glows.setColorAt(i, c.setHex(color).multiplyScalar(5))
    glows.setMatrixAt(
      i,
      playable ? m.makeTranslation(x, 0.55, z) : m.makeScale(3, 2.35, 1).setPosition(x, 0.55, z),
    )
    if (mirror) {
      mirrors.setMatrixAt(
        k,
        playable
          ? m.makeTranslation(x, 0.07, z)
          : m
              .makeRotationX(-Math.PI / 2)
              .scale(new T.Vector3(1.7, 24, 1))
              .setPosition(x * 0.96, 0.085, z + 5),
      )
      mirrors.setColorAt(k++, c.multiplyScalar(playable ? 0.64 : 0.22))
    }
  })
  mirrors.count = k
  root.add(glows, mirrors)
  return mirrors
}

export function airport() {
  const root = new T.Group()
  root.add(pavement())
  buildings(root)
  lighting(root, lampMap())
  return root
}

function windsock(map: T.Texture) {
  const sides = 12,
    segments = 15
  const geometry = new T.CylinderGeometry(0.42, 0.18, 3.5, sides, segments, true)
  const cloth = new T.Mesh(geometry, new T.MeshStandardMaterial({ map, side: T.DoubleSide }))
  cloth.name = 'Windsock'
  cloth.position.set(-34, 6.1, -61)
  geometry.boundingSphere = new T.Sphere(new T.Vector3(), 4)
  const p = geometry.getAttribute('position')
  if (p instanceof T.BufferAttribute) p.setUsage(T.DynamicDrawUsage)
  function update(time: number, wind: T.Vector3) {
    const speed = Math.hypot(wind.x, wind.z)
    const fill = Math.min(1, speed / 7.7)
    cloth.rotation.y = -Math.atan2(wind.z, wind.x)
    // March along the cloth in fixed-length spans. The rigid mouth stays
    // put while the slack tail droops and a ripple travels downwind.
    let x = 0,
      y = 0
    for (let i = 0; i <= segments; i++) {
      const t = i / segments
      const ripple = t * fill * Math.sin(11 * t - 9 * time)
      const drop = (1.45 - 1.36 * fill) * Math.min(1, t * 4) + 0.19 * ripple
      const c = Math.cos(drop),
        s = Math.sin(drop)
      if (i) {
        x += (c * 3.5) / segments
        y -= (s * 3.5) / segments
      }
      const r = 0.42 - 0.24 * t
      for (let j = 0; j <= sides; j++) {
        const angle = (j * 2 * Math.PI) / sides
        const radial = r * Math.sin(angle)
        p.setXYZ(
          i * (sides + 1) + j,
          x + radial * s,
          y + radial * c,
          r * Math.cos(angle) + 0.11 * ripple,
        )
      }
    }
    p.needsUpdate = true
    geometry.computeVertexNormals()
  }
  return { cloth, update }
}

function mapsForFlight() {
  const apron = texture(512, 2048, (c) => {
    const rand = random(1235)
    c.scale(512 / 60, 2048 / 273)
    c.translate(-19, 481.5)
    c.fillStyle = '#484a49'
    c.fillRect(19, -482, 60, 274)
    for (let x = 19; x < 79; x += 6)
      for (let z = -482; z < -208; z += 6) {
        c.fillStyle = 'rgba(255,247,230,' + (0.2 + 0.07 * rand()) + ')'
        c.fillRect(x, z, 5.94, 5.94)
      }
    c.fillStyle = '#dfae40'
    c.fillRect(28, -461, 0.22, 227)
    for (let z = -252; z >= -444; z -= 48) {
      c.fillRect(28, z - 0.11, 13, 0.22)
      c.fillRect(41, z - 1.5, 0.22, 3)
      // Contact darkening follows the footprint, independent of sunlight.
      c.save()
      c.shadowBlur = 24
      c.shadowColor = 'rgba(10,16,20,.96)'
      c.fillStyle = '#242932'
      c.fillRect(46, z - 16, 31.5, 32)
      c.restore()
    }
  })
  const fabric = texture(16, 160, (c) => {
    for (let i = 0; i < 5; i++) {
      c.fillStyle = i % 2 ? '#fffcef' : '#ff5017'
      c.fillRect(0, i * 32, 16, 32)
    }
  })
  return { apron, fabric, markings: runwayMap(random(3128), true), grain: aggregate(), bloom: lampMap() }
}

// Both strips can share the texture allocation. Weather and cloth are local.
export function playableAirport(
  shared?: { maps: ReturnType<typeof mapsForFlight> },
  light?: RainLight,
  transmittance: T.Node<'float'> = float(1),
) {
  const maps = shared?.maps ?? mapsForFlight()
  const root = new T.Group()
  const pavement = wetPavement(maps, light)
  // Leave the centre open to avoid overdraw and depth fighting at altitude.
  const margins = [-18, 18].map((x) => new T.PlaneGeometry(2, 1100).translate(x, 0, 0))
  const shoulder = new T.Mesh(mergeGeometries(margins), pavement.shoulder)
  margins.forEach((g) => g.dispose())
  shoulder.rotation.x = -Math.PI / 2
  shoulder.position.set(0, pavementHeight, -550)
  const apron = new T.Mesh(new T.PlaneGeometry(60, 273), pavement.apron)
  apron.rotation.x = -Math.PI / 2
  apron.position.set(49, pavementHeight, -345)
  apron.receiveShadow = shoulder.receiveShadow = true
  const sock = windsock(maps.fabric)
  root.add(runway(pavement.runway), shoulder, apron, sock.cloth)
  buildings(root, true)
  const mirrors = lighting(root, maps.bloom, transmittance, pavement.reflection)
  mirrors.name = 'Lamp reflections'
  mirrors.visible = false
  function update(time: number, water: GroundFilm | number, wind: T.Vector3) {
    const film = pavement.setWater(time, water)
    mirrors.visible = film > 0
    mirrors.material.opacity = film
    sock.update(time, wind)
  }
  return { root, maps, update }
}

export function contactShadow(playable = false) {
  const map = texture(256, 256, (c) => {
    c.filter = playable ? 'blur(13px)' : 'blur(6px)'
    c.fillStyle = '#000'
    c.fillRect(18, 109, 220, 30)
    c.beginPath()
    c.ellipse(128, 128, 17, 75, 0, 0, 2 * Math.PI)
    c.fill()
    c.fillRect(85, 197, 86, 13)
    if (playable) {
      c.filter = 'blur(2px)'
      // Tight occlusion where the tires meet the ground at full extension.
      for (const [x, , z] of wheelPoints) {
        c.beginPath()
        c.ellipse(128 + (x * 256) / 13, 128 + (z * 256) / 13, 6, 9, 0, 0, Math.PI * 2)
        c.fill()
      }
    }
  })
  const shadow = new T.Mesh(
    new T.PlaneGeometry(13, 13),
    new T.MeshBasicMaterial({ transparent: true, map, depthWrite: false }),
  )
  shadow.rotation.x = -Math.PI / 2
  return shadow
}
