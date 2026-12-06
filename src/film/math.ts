export type Vec3 = readonly [number, number, number]

export const clamp = (value: number, low: number, high: number) =>
  Math.min(high, Math.max(low, value))

export const mix = (from: number, to: number, amount: number) =>
  from + (to - from) * amount

export const unmix = (from: number, to: number, value: number) =>
  clamp((value - from) / (to - from), 0, 1)

export const smoothstep = (from: number, to: number, value: number) => {
  const x = unmix(from, to, value)
  return x * x * (3 - 2 * x)
}

export const smootherstep = (from: number, to: number, value: number) => {
  const x = unmix(from, to, value)
  return x * x * x * (x * (x * 6 - 15) + 10)
}

export const logMix = (from: number, to: number, amount: number) =>
  Math.exp(mix(Math.log(from), Math.log(to), amount))

export const mix3 = (from: Vec3, to: Vec3, amount: number): Vec3 => [
  mix(from[0], to[0], amount),
  mix(from[1], to[1], amount),
  mix(from[2], to[2], amount),
]

export const hash = (seed: number) => {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453
  return value - Math.floor(value)
}

export const radians = (degrees: number) => (degrees * Math.PI) / 180

export const orbit = (
  target: Vec3,
  distance: number,
  elevation: number,
  azimuth: number,
): Vec3 => {
  const elevationRadians = radians(elevation)
  const azimuthRadians = radians(azimuth)
  const across = Math.cos(elevationRadians) * distance
  return [
    target[0] + across * Math.sin(azimuthRadians),
    target[1] - across * Math.cos(azimuthRadians),
    target[2] + Math.sin(elevationRadians) * distance,
  ]
}
