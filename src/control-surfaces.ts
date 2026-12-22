// Fraction of the exposed wing or stabilizer span, from root to tip.
export const panelSpan = {
  flap: [0.076, 0.57],
  aileron: [0.57, 0.944],
  elevator: [0, 1],
} as const

export type PanelKind = keyof typeof panelSpan

export const rudderTravel = 28 // degrees, positive trailing edge right

// Degrees of actual travel, positive trailing edge down on either side.
export function panelAngle(
  kind: PanelKind,
  side: number,
  controls: { flaps: number; aileron: number; elevator: number },
) {
  if (kind === 'flap') return 30 * controls.flaps
  if (kind === 'elevator') return -24 * controls.elevator
  // The raised aileron travels further to limit adverse yaw.
  const roll = side * controls.aileron
  return -roll * (roll > 0 ? 22 : 15)
}
