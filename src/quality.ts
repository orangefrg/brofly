export const qualities = ['low', 'balanced', 'high', 'ultra'] as const
export type Quality = (typeof qualities)[number]
export type GraphicsMode = Quality | 'auto'
export const graphicsKey = 'pine-bend.graphics.v1'

export function graphicsMode(value: string | null): GraphicsMode | undefined {
  return value === 'auto' ? value : qualities.find((name) => name === value)
}

export function initialMode(
  override: string | null,
  read = () => localStorage.getItem(graphicsKey),
): GraphicsMode {
  const requested = graphicsMode(override)
  if (requested) return requested
  try {
    return graphicsMode(read()) ?? 'auto'
  } catch {
    return 'auto'
  }
}

export function saveMode(mode: GraphicsMode) {
  try {
    localStorage.setItem(graphicsKey, mode)
  } catch {
    // Storage may be disabled. Keep the active choice for this page.
  }
}

export function modeLabel(mode: GraphicsMode) {
  return mode[0].toUpperCase() + mode.slice(1)
}

// Only affects Auto. Browsers can withhold memory information, so avoid
// assuming an unmeasured device has room for Ultra's larger render targets.
export function allocationLimit(touch: boolean, memoryGB?: number): Quality {
  if (memoryGB && memoryGB <= 2) return 'low'
  if (touch || (memoryGB && memoryGB <= 4)) return 'balanced'
  return memoryGB && memoryGB >= 8 ? 'ultra' : 'high'
}

// These allocations are fixed for the lifetime of a world. Only scale and
// draw ranges can change in flight. Balanced and High preserve replay v1.
export const profiles = {
  low: {
    id: 'low',
    pixels: 650000,
    dpr: 1,
    shadow: 512,
    rainDrops: 900,
    flightDrops: 6400,
    peakCols: 576,
    peakRows: 48,
    atlasSide: 1536,
    routeAtlasWidth: 768,
    routeAtlasHeight: 2048,
    denseSegments: 48,
    denseRadius: 900,
    fullForest: false,
    treeDistance: 3300,
  },
  balanced: {
    id: 'balanced',
    pixels: 1050000,
    dpr: 1.35,
    shadow: 512,
    rainDrops: 1750,
    flightDrops: 12000,
    peakCols: 832,
    peakRows: 64,
    atlasSide: 2048,
    routeAtlasWidth: 1152,
    routeAtlasHeight: 3072,
    denseSegments: 64,
    denseRadius: 1190,
    fullForest: false,
    treeDistance: 4350,
  },
  high: {
    id: 'high',
    pixels: 2600000,
    dpr: 2,
    shadow: 1024,
    rainDrops: 3700,
    flightDrops: 20000,
    peakCols: 1344,
    peakRows: 110,
    atlasSide: 3072,
    routeAtlasWidth: 1536,
    routeAtlasHeight: 4096,
    denseSegments: 96,
    denseRadius: 1690,
    fullForest: true,
    treeDistance: 5750,
  },
  ultra: {
    id: 'ultra',
    pixels: 4150000,
    dpr: 2,
    shadow: 2048,
    rainDrops: 6400,
    flightDrops: 28000,
    peakCols: 1792,
    peakRows: 144,
    atlasSide: 4096,
    routeAtlasWidth: 1920,
    routeAtlasHeight: 5120,
    denseSegments: 128,
    denseRadius: 2150,
    fullForest: true,
    treeDistance: 7000,
  },
} as const
export type QualityProfile = (typeof profiles)[Quality]

export function atlasSize(profile: QualityProfile, playable: boolean, limit: number) {
  if (playable) {
    const height = Math.min(profile.routeAtlasHeight, Math.floor(limit / 8) * 8)
    return [Math.min(profile.routeAtlasWidth, (height * 3) / 8), height] as const
  }
  const side = Math.min(profile.atlasSide, limit)
  return [side, side] as const
}

export function bufferSize(width: number, height: number, dpr: number, profile: QualityProfile) {
  const ratio = Math.min(dpr, Math.sqrt(profile.pixels / (width * height)), profile.dpr)
  return [Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio))] as const
}
