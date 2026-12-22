export const preferenceKey = 'pine-bend.conditions.v2'

export function savedConditions() {
  try {
    return JSON.parse(localStorage.getItem(preferenceKey) ?? 'null')
  } catch {
    // Storage may be unavailable in a private window.
    return null
  }
}

// Accessibility preferences apply even when a recording fixes the weather.
export function reduceFlashes(value: unknown) {
  return typeof value === 'boolean' ? value : matchMedia('(prefers-reduced-motion: reduce)').matches
}
