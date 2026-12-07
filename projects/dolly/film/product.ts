import { decode, settlesAt } from "@/film/decode"
import {
  clamp,
  logMix,
  mix,
  mix3,
  orbit,
  smootherstep,
  smoothstep,
  unmix,
  type Vec3,
} from "@/film/math"
import type { LookKey } from "@/film/look"
import type { Beat, CameraShot, Film, Shot, Title } from "@/film/shot"
import { clipFrameId, type LoadedTake } from "@/film/take"

const FPS = 24
const CLIP_OUT = 22.6
const HEADLINE = 22.9
const ADDRESS = 24.6
const END = 26.4
const DURATION = 27

const LOOK: ReadonlyArray<readonly [LookKey, number]> = [
  ["film.exposure", 1],
  ["film.bloom", 0.22],
  ["film.vignette", 0.3],
  ["film.grain", 0.015],
  ["film.shoulder", 0.92],
  ["pool.low", 0.92],
  ["pool.high", 1.04],
  ["glass.sheen", 0.006],
  ["glass.rim", 0.008],
  ["lens.samples", 160],
]

const HEADLINE_TEXT = "Film your app."
const ADDRESS_TEXT = "Dolly"

interface Anchor {
  readonly at: number
  readonly event: string
  readonly beat: string
}

const ANCHORS: ReadonlyArray<Anchor> = [
  { at: -0.9, event: "play", beat: "Play" },
  { at: 2.6, event: "stage", beat: "Stage" },
  { at: 3.4, event: "orbit", beat: "Orbit" },
  { at: 6.8, event: "scrub", beat: "Scrub" },
  { at: 9.7, event: "split", beat: "Split" },
  { at: 12.3, event: "lens view", beat: "Lens" },
  { at: 14.1, event: "shader", beat: "Shader" },
  { at: 15.4, event: "glass", beat: "Glass" },
  { at: 16.3, event: "code", beat: "Code" },
  { at: 19.4, event: "lens", beat: "Tinted" },
]

const SHOWN = ANCHORS.filter((anchor) => anchor.at >= 0)

const BEATS: ReadonlyArray<Beat> = [
  { at: 0, name: "Open" },
  ...SHOWN.map((anchor) => ({ at: anchor.at, name: anchor.beat })),
  { at: HEADLINE, name: HEADLINE_TEXT },
  { at: ADDRESS, name: ADDRESS_TEXT },
  { at: END, name: "End" },
]

interface View {
  readonly point: readonly [number, number]
  readonly distance: number
  readonly elevation: number
  readonly azimuth: number
}

interface Setup {
  readonly at: number
  readonly move: number
  readonly from: View
  readonly to: View
}

const view = (
  point: readonly [number, number],
  distance: number,
  elevation: number,
  azimuth: number,
): View => ({ point, distance, elevation, azimuth })

const SETUPS: ReadonlyArray<Setup> = [
  {
    at: 0,
    move: 0,
    from: view([560, 380], 1.95, 48, -22),
    to: view([560, 345], 1.4, 55, -12),
  },
  {
    at: 2.8,
    move: 1.1,
    from: view([545, 340], 1.18, 56, 2),
    to: view([545, 340], 1.06, 57, 7),
  },
  {
    at: 6.2,
    move: 1.1,
    from: view([600, 555], 1.45, 50, -8),
    to: view([600, 565], 1.36, 51, -5),
  },
  {
    at: 9.1,
    move: 1.1,
    from: view([650, 300], 1.32, 55, 9),
    to: view([650, 310], 1.22, 56, 12),
  },
  {
    at: 12,
    move: 1,
    from: view([835, 330], 0.96, 52, -10),
    to: view([835, 330], 0.88, 53, -13),
  },
  {
    at: 13.7,
    move: 1,
    from: view([720, 470], 1.75, 60, -6),
    to: view([740, 470], 1.62, 60, -2),
  },
  {
    at: 15.2,
    move: 0.9,
    from: view([1150, 450], 1.02, 56, 12),
    to: view([1150, 460], 0.96, 55, 13),
  },
  {
    at: 16.5,
    move: 1,
    from: view([1160, 430], 0.66, 60, 10),
    to: view([1175, 435], 0.6, 61, 13),
  },
  {
    at: 19,
    move: 1.4,
    from: view([560, 345], 1.26, 54, -10),
    to: view([560, 345], 1.12, 55, -5),
  },
]

const mixView = (from: View, to: View, amount: number): View => ({
  point: [
    mix(from.point[0], to.point[0], amount),
    mix(from.point[1], to.point[1], amount),
  ],
  distance: logMix(from.distance, to.distance, amount),
  elevation: mix(from.elevation, to.elevation, amount),
  azimuth: mix(from.azimuth, to.azimuth, amount),
})

const holdOf = (index: number, time: number): View => {
  const setup = SETUPS[index] ?? SETUPS[0]
  if (setup === undefined) {
    return view([720, 450], 2, 55, 0)
  }
  const until = SETUPS[index + 1]?.at ?? DURATION
  return mixView(
    setup.from,
    setup.to,
    smoothstep(0, 1, unmix(setup.at, until, time)) * 0.5 +
      unmix(setup.at, until, time) * 0.5,
  )
}

const viewAt = (time: number): View => {
  const index = Math.max(
    0,
    SETUPS.findLastIndex((setup) => setup.at <= time),
  )
  const setup = SETUPS[index]
  const held = holdOf(index, time)
  if (setup === undefined || index === 0 || setup.move <= 0) {
    return held
  }
  return mixView(
    holdOf(index - 1, time),
    held,
    smootherstep(setup.at, setup.at + setup.move, time),
  )
}

const beatAt = (time: number) =>
  BEATS.filter((beat) => beat.at <= time).at(-1)?.name ?? "Open"

const fadeAt = (time: number) =>
  Math.min(
    1,
    1 - smoothstep(0, 0.8, time) + smoothstep(CLIP_OUT - 0.6, CLIP_OUT, time),
  )

const titleAt = (time: number): Title | undefined => {
  const opacity = 1 - smoothstep(END, END + 0.6, time)
  if (time < HEADLINE || opacity <= 0) {
    return undefined
  }
  return time < ADDRESS
    ? {
        text: decode("", HEADLINE_TEXT, HEADLINE, time),
        span: HEADLINE_TEXT.length,
        opacity,
      }
    : {
        text: decode(HEADLINE_TEXT, ADDRESS_TEXT, ADDRESS, time),
        span: mix(
          HEADLINE_TEXT.length,
          ADDRESS_TEXT.length,
          smoothstep(ADDRESS, ADDRESS + 1.1, time),
        ),
        opacity,
      }
}

const piecewise = (
  value: number,
  stops: ReadonlyArray<readonly [number, number]>,
) => {
  const after = stops.findIndex(([at]) => at > value)
  const upper = stops[after < 0 ? stops.length - 1 : after]
  const lower = stops[after < 0 ? stops.length - 2 : Math.max(0, after - 1)]
  if (upper === undefined || lower === undefined || upper[0] === lower[0]) {
    return value
  }
  return mix(lower[1], upper[1], (value - lower[0]) / (upper[0] - lower[0]))
}

export const productFilm = (source: LoadedTake, lift: number): Film => {
  const width = source.take.window.width
  const height = source.take.window.height
  const clip = source.clip
  const fps = clip?.fps ?? 30
  const frames = Math.max(1, clip?.frames ?? 1)
  const length = frames / fps
  const events = clip?.events ?? []
  const eventAt = (name: string) =>
    events.find((event) => event.name === name)?.at
  const anchored = ANCHORS.flatMap((anchor) => {
    const at = eventAt(anchor.event)
    return at === undefined ? [] : [[anchor.at, at] as const]
  })
  const first = anchored[0] ?? [0, 0]
  const last = anchored.at(-1) ?? [CLIP_OUT, CLIP_OUT]
  const warp: ReadonlyArray<readonly [number, number]> = [
    ...(first[0] > 0 ? [[0, Math.max(0, first[1] - first[0])] as const] : []),
    ...anchored,
    [CLIP_OUT, Math.min(length, last[1] + (CLIP_OUT - last[0]))],
  ]
  const clipTime = (time: number) =>
    clamp(piecewise(Math.min(time, CLIP_OUT), warp), 0, length)
  const frameAt = (time: number) =>
    clipFrameId(clamp(Math.round(clipTime(time) * fps), 0, frames - 1))

  const world = (x: number, y: number): Vec3 => [
    x - width / 2,
    height / 2 - y,
    lift,
  ]

  const cameraAt = (time: number): CameraShot => {
    const shown = viewAt(time)
    const target = world(shown.point[0], shown.point[1])
    const distance = shown.distance * height
    const position = orbit(target, distance, shown.elevation, shown.azimuth)
    return {
      target,
      position,
      distance,
      elevation: shown.elevation,
      azimuth: shown.azimuth,
      roll: -1.5,
      focal: 38,
      focus: distance,
      aperture: 0.8,
      exposure: 1,
    }
  }

  const shotAt = (time: number): Shot => ({
    time,
    beat: beatAt(time),
    camera: cameraAt(time),
    screen: {
      from: frameAt(time),
      to: frameAt(time),
      mix: 1,
      display: 1,
      reveal: undefined,
      caret: undefined,
      pointer: undefined,
    },
    fade: fadeAt(time),
    title: titleAt(time),
    glitch: 0,
    glitchSeed: 0,
  })

  return {
    id: "product",
    title: "Dolly, filmed with Dolly",
    fps: FPS,
    duration: DURATION,
    output: { width: 1920, height: 1080 },
    width,
    height,
    beats: BEATS,
    points: [
      ...SHOWN.map((anchor) => anchor.at),
      ...Array.from(HEADLINE_TEXT, (_, index) => settlesAt(HEADLINE, index)),
    ],
    accents: [CLIP_OUT],
    segments: [
      { at: 0, key: "studio" },
      { at: CLIP_OUT, key: "titles" },
    ],
    curve: { label: "DOLLY", at: (time) => Math.log(cameraAt(time).distance) },
    caret: undefined,
    surface: false,
    deepen: true,
    look: LOOK,
    shotAt,
    cameraAt,
    keysAround: (time) =>
      [0, 1, 2, 3, 4, 5, 6, 7, 8].map((ahead) =>
        frameAt(Math.min(time, CLIP_OUT) + ahead / FPS),
      ),
  }
}
