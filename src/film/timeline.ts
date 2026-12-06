import {
  clamp,
  hash,
  logMix,
  mix,
  mix3,
  orbit,
  smootherstep,
  smoothstep,
  unmix,
  type Vec3,
} from "@/film/math"
import type {
  Beat,
  CameraShot,
  CaretTiming,
  Cue,
  Film,
  ScreenShot,
  Shot,
  Title,
} from "@/film/shot"
import {
  clipFrameId,
  findKey,
  findMark,
  type LoadedTake,
  type Rect,
} from "@/film/take"

export const MESSAGE = "Ship the beta tonight."

export const LAUNCH_DURATION = 30

const TYPE_FROM = 3
const TYPE_STEP = 0.11
const SEND = 6
const TOUR_START = 8.4
const SWITCHES: ReadonlyArray<number> = [9.9, 11.9, 13.9, 15.9]
const TOUR_END = 17.4
const DONE = 20
const LAST_SHOT_END = 21.9
const HEADLINE = 22.4
const ADDRESS = 25.4
const END = 28.2
const CROSS = 0.25

export interface Cut {
  readonly at: number
  readonly strength: number
}

export const CUTS: ReadonlyArray<Cut> = [
  { at: SEND, strength: 1 },
  { at: 7.3, strength: 0.6 },
  { at: TOUR_START, strength: 0.9 },
  ...SWITCHES.map((at) => ({ at, strength: 0.7 })),
  { at: TOUR_END, strength: 0.9 },
  { at: DONE, strength: 0.6 },
  { at: HEADLINE, strength: 0.4 },
  { at: ADDRESS, strength: 0.4 },
]

const BEATS: ReadonlyArray<Beat> = [
  { at: 0.5, name: "Caret" },
  { at: TYPE_FROM, name: "Typing" },
  { at: SEND, name: "Sent" },
  { at: 7.3, name: "Window" },
  { at: TOUR_START, name: "Dev" },
  { at: 9.9, name: "Design System" },
  { at: 11.9, name: "Marketing" },
  { at: 13.9, name: "Personal" },
  { at: 15.9, name: "Dev" },
  { at: TOUR_END, name: "Away" },
  { at: DONE, name: "Done" },
  { at: HEADLINE, name: "It works for you." },
  { at: ADDRESS, name: "URL" },
  { at: END, name: "End" },
]

export const TICKS: ReadonlyArray<number> = Array.from(
  { length: 21 },
  (_, index) => index + 1,
)

const LEAD_CUES: ReadonlyArray<Cue> = [
  { at: 0, key: "empty" },
  { at: TYPE_FROM, key: "typed" },
  { at: SEND, key: "sent" },
  { at: 7, key: "started" },
  { at: 8, key: "children" },
]

const STILL_TOUR: ReadonlyArray<Cue> = [
  { at: 9.9, key: "design" },
  { at: 11.9, key: "marketing" },
  { at: 13.9, key: "personal" },
  { at: 15.9, key: "back" },
]

const TAIL_CUES: ReadonlyArray<Cue> = [
  { at: TOUR_END, key: "closing" },
  { at: 18.6, key: "away" },
  { at: DONE, key: "done" },
]

type View = readonly [number, number, number]

interface Setup {
  readonly at: number
  readonly key: string
  readonly mark: string
  readonly reach: number
  readonly nudge: readonly [number, number]
  readonly from: View
  readonly to: View
}

const setup = (
  at: number,
  place: readonly [string, string, number],
  nudge: readonly [number, number],
  from: View,
  to: View,
): Setup => ({
  at,
  key: place[0],
  mark: place[1],
  reach: place[2],
  nudge,
  from,
  to,
})

const PANEL = ["children", "panel", 1] as const

const SETUPS: ReadonlyArray<Setup> = [
  setup(SEND, ["sent", "latest", 1], [0, 0], [0.3, 57, -18], [0.26, 57, -15]),
  setup(
    7.3,
    ["children", "latest", 0.15],
    [0, 0],
    [1.6, 46, -6],
    [1.5, 47, -4],
  ),
  setup(TOUR_START, PANEL, [0, 210], [0.82, 52, -12], [0.76, 52, -9]),
  setup(9.9, PANEL, [0, -60], [0.62, 44, 10], [0.58, 45, 12]),
  setup(11.9, PANEL, [0, -170], [0.78, 55, -16], [0.72, 55, -13]),
  setup(13.9, PANEL, [0, -80], [0.6, 41, -3], [0.56, 42, -1]),
  setup(15.9, PANEL, [0, 200], [0.8, 50, -10], [0.74, 50, -8]),
  setup(
    TOUR_END,
    ["closing", "composer", 0.85],
    [0, -90],
    [0.95, 49, -2],
    [0.9, 49, 0],
  ),
  setup(DONE, ["done", "latest", 0.9], [0, 0], [0.78, 47, 0], [0.7, 47, 2]),
]

export const typedAt = (index: number) =>
  TYPE_FROM + index * TYPE_STEP + (index === 0 ? 0 : (hash(index) - 0.5) * 0.05)

const TYPE_END = typedAt(MESSAGE.length - 1)

const charsTyped = (time: number) =>
  Array.from(MESSAGE).filter((_, index) => typedAt(index) <= time).length

const cursorLevel = (time: number, timing: CaretTiming) => {
  if (time >= TYPE_FROM - 0.25 && time < TYPE_END + 0.5) {
    return 1
  }
  const tick = Math.floor(time)
  if (!TICKS.includes(tick)) {
    return 0
  }
  const since = time - tick
  if (since < timing.hold) {
    return 1
  }
  return timing.afterglow > 0
    ? Math.exp(-(since - timing.hold) / timing.afterglow)
    : 0
}

const frameFade = (time: number) =>
  Math.min(1, 1 - smoothstep(0, 1, time) + smoothstep(21.8, HEADLINE, time))

const HEADLINE_TEXT = "It works for you."
const ADDRESS_TEXT = "outer.computer"
const SCRAMBLE =
  "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz0123456789#%&*+=/<>"

const beginsAt = (start: number, index: number) => start + index * 0.035

const settlesAt = (start: number, index: number) =>
  beginsAt(start, index) + 0.22 + hash(index + 50) * 0.25

const glyph = (index: number, time: number) =>
  SCRAMBLE[
    Math.floor(
      hash(index * 31.7 + Math.floor(time * 24) * 7.3) * SCRAMBLE.length,
    )
  ] ?? "#"

const decode = (from: string, to: string, start: number, time: number) =>
  Array.from({ length: Math.max(from.length, to.length) }, (_, index) =>
    time < beginsAt(start, index)
      ? (from[index] ?? " ")
      : time < settlesAt(start, index)
        ? glyph(index, time)
        : (to[index] ?? " "),
  ).join("")

export const DECODE_TICKS: ReadonlyArray<number> = [
  ...Array.from(HEADLINE_TEXT, (_, index) => settlesAt(HEADLINE, index)),
  ...Array.from(HEADLINE_TEXT, (_, index) => settlesAt(ADDRESS, index)),
]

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

const beatAt = (time: number) =>
  BEATS.filter((beat) => beat.at <= time).at(-1)?.name ?? BEATS[0]?.name ?? ""

const glitchAt = (time: number) =>
  CUTS.reduce(
    (state, cut, index) => {
      const offset = time - cut.at
      const amount =
        offset < -1 / 24 || offset > 4 / 24
          ? 0
          : cut.strength *
            (offset < 0 ? 1 + offset * 24 : 1 - (offset * 24) / 4.5)
      return amount > state.amount
        ? { amount, seed: index * 13.7 + Math.floor(time * 24) }
        : state
    },
    { amount: 0, seed: 0 },
  )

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

export const launchFilm = (source: LoadedTake, lift: number): Film => {
  const take = source.take
  const clip = source.clip
  const width = take.window.width
  const height = take.window.height
  const cues = [
    ...LEAD_CUES,
    ...(clip === undefined ? STILL_TOUR : []),
    ...TAIL_CUES,
  ]
  const world = (x: number, y: number): Vec3 => [
    x - width / 2,
    height / 2 - y,
    lift,
  ]
  const centreOf = (rect: Rect): Vec3 =>
    world(rect.x + rect.width / 2, rect.y + rect.height / 2)
  const windowCentre = world(width / 2, height / 2)
  const caretStart: Rect = findMark(take, "empty", "caret") ?? {
    x: width * 0.4,
    y: height * 0.95,
    width: 1.6,
    height: 14,
  }
  const typedKey = findKey(take, "typed")
  const chars = typedKey?.chars ?? []
  const typedCaret = typedKey?.marks["caret"] ?? caretStart
  const revealRect = typedKey?.marks["text"]

  const charX = (index: number) =>
    chars[Math.max(0, Math.min(index, chars.length - 1))] ?? caretStart.x

  const followX = (time: number) => {
    const progress = Array.from(MESSAGE).reduce(
      (sum, _, index) =>
        sum + smoothstep(typedAt(index) - 0.04, typedAt(index) + 0.26, time),
      0,
    )
    const lower = Math.floor(progress)
    return mix(charX(lower), charX(lower + 1), progress - lower)
  }

  const switchTimes = (clip?.events ?? [])
    .filter((event) => event.name.startsWith("switch-"))
    .map((event) => event.at)
  const clipLength = clip === undefined ? 0 : clip.frames / clip.fps
  const warp: ReadonlyArray<readonly [number, number]> =
    switchTimes.length === SWITCHES.length
      ? [
          [TOUR_START, 0],
          ...SWITCHES.map(
            (at, index) => [at, switchTimes[index] ?? 0] as const,
          ),
          [
            TOUR_END,
            Math.min(clipLength, (switchTimes.at(-1) ?? 0) + (TOUR_END - 15.9)),
          ],
        ]
      : [
          [TOUR_START, 0],
          [TOUR_END, TOUR_END - TOUR_START],
        ]
  const clipTime = (time: number) => piecewise(time, warp)

  const setupPoint = (shot: Setup) => {
    const rect =
      findMark(take, shot.key, shot.mark) ?? findMark(take, shot.key, "latest")
    if (rect === undefined) {
      return windowCentre
    }
    const centre = centreOf(rect)
    return mix3(
      windowCentre,
      [centre[0] + shot.nudge[0], centre[1] - shot.nudge[1], centre[2]],
      shot.reach,
    )
  }

  const focusPoint = (time: number, target: Vec3) => {
    if (clip === undefined || time < TOUR_START || time >= TOUR_END) {
      return target
    }
    const now = clipTime(time)
    const since = clipTime(
      SETUPS.filter((shot) => shot.at <= time).at(-1)?.at ?? TOUR_START,
    )
    const panel = findMark(take, "children", "panel")
    return clip.events
      .filter(
        (event) =>
          event.name !== "panel" &&
          event.name !== "switch-dev" &&
          !event.name.startsWith("opens ") &&
          event.at >= since - 0.2 &&
          (panel === undefined || event.rect.x >= panel.x - 8),
      )
      .reduce(
        (point, event) =>
          mix3(
            point,
            centreOf(event.rect),
            smootherstep(event.at - 0.1, event.at + 0.4, now),
          ),
        target,
      )
  }

  const typingCamera = (time: number) => {
    const typing = smootherstep(2.6, 3.5, time)
    const target = mix3(
      centreOf(caretStart),
      [
        followX(time) - width / 2,
        height / 2 - (typedCaret.y + typedCaret.height / 2),
        lift,
      ],
      typing,
    )
    const distance =
      time < 3
        ? mix(30, 34, smoothstep(0, 3, time))
        : mix(34, 120, smoothstep(3, SEND, time))
    return {
      target,
      distance,
      elevation: 64 - 4 * smoothstep(3, SEND, time),
      azimuth: -24 + 6 * smoothstep(0, SEND, time),
    }
  }

  const setupCamera = (time: number) => {
    const index = Math.max(
      0,
      SETUPS.findLastIndex((shot) => shot.at <= time),
    )
    const shot = SETUPS[index] ?? SETUPS[0]
    const until = SETUPS[index + 1]?.at ?? LAST_SHOT_END
    if (shot === undefined) {
      return typingCamera(time)
    }
    const progress = smoothstep(0, 1, unmix(shot.at, until, time))
    return {
      target: setupPoint(shot),
      distance: logMix(shot.from[0] * height, shot.to[0] * height, progress),
      elevation: mix(shot.from[1], shot.to[1], progress),
      azimuth: mix(shot.from[2], shot.to[2], progress),
    }
  }

  const cameraAt = (time: number): CameraShot => {
    const view = time < SEND ? typingCamera(time) : setupCamera(time)
    const position = orbit(
      view.target,
      view.distance,
      view.elevation,
      view.azimuth,
    )
    const focused = focusPoint(time, view.target)
    return {
      target: view.target,
      position,
      distance: view.distance,
      elevation: view.elevation,
      azimuth: view.azimuth,
      roll: time < SEND ? -4 : -1.5,
      focal: time < SEND ? 46 : 38,
      focus: Math.hypot(
        focused[0] - position[0],
        focused[1] - position[1],
        focused[2] - position[2],
      ),
      aperture: mix(2.6, 1.2, smoothstep(60, 500, view.distance)),
      exposure: mix(0.34, 1, smoothstep(60, 420, view.distance)),
    }
  }

  const tourFrame = (time: number) =>
    clip === undefined
      ? undefined
      : clipFrameId(
          clamp(Math.round(clipTime(time) * clip.fps), 0, clip.frames - 1),
        )

  const cueAt = (time: number) => {
    const index = Math.max(
      0,
      cues.findLastIndex((cue) => cue.at <= time),
    )
    return {
      cue: cues[index] ?? { at: 0, key: "empty" },
      previous: cues[index - 1],
    }
  }

  const screenAt = (time: number, timing: CaretTiming): ScreenShot => {
    const tour = tourFrame(Math.min(time, TOUR_END))
    if (tour !== undefined && time >= TOUR_START && time < TOUR_END) {
      return {
        from: tour,
        to: tour,
        mix: 1,
        display: 1,
        reveal: undefined,
        caret: undefined,
        pointer: undefined,
      }
    }
    const { cue, previous } = cueAt(time)
    const typing = cue.key === "typed" && typedKey !== undefined
    const typedX = charX(charsTyped(time))
    const caretRect = typing
      ? { ...typedCaret, x: typedX }
      : findMark(take, cue.key, "caret")
    const cutIn = CUTS.some((cut) => cut.at === cue.at)
    return {
      from: previous?.key ?? cue.key,
      to: cue.key,
      mix:
        previous === undefined || cutIn
          ? 1
          : smoothstep(
              cue.at,
              cue.at + (cue.at === TOUR_END ? CROSS : 0.08),
              time,
            ),
      display: 1,
      reveal:
        typing && revealRect !== undefined
          ? { key: "typed", under: "blank", rect: revealRect, x: typedX }
          : undefined,
      caret:
        caretRect === undefined
          ? undefined
          : { rect: caretRect, level: cursorLevel(time, timing) },
      pointer: undefined,
    }
  }

  const shotAt = (time: number, timing: CaretTiming): Shot => {
    const glitch = glitchAt(time)
    return {
      time,
      beat: beatAt(time),
      camera: cameraAt(time),
      screen: screenAt(time, timing),
      fade: frameFade(time),
      title: titleAt(time),
      glitch: glitch.amount,
      glitchSeed: glitch.seed,
    }
  }

  const stills = take.keys.map((key) => key.id)

  return {
    id: "launch",
    title: "Launch film",
    fps: 24,
    duration: LAUNCH_DURATION,
    output: { width: 3840, height: 2160 },
    width,
    height,
    beats: BEATS,
    points: TICKS,
    accents: CUTS.map((cut) => cut.at),
    segments: [
      ...cues,
      ...(clip === undefined ? [] : [{ at: TOUR_START, key: "tour" }]),
    ].sort((left, right) => left.at - right.at),
    curve: { label: "DOLLY", at: (time) => Math.log(cameraAt(time).distance) },
    caret: cursorLevel,
    scored: true,
    surface: true,
    deepen: false,
    look: [],
    shotAt,
    cameraAt,
    keysAround: (time) => {
      const tour = tourFrame(time)
      return tour === undefined ||
        time < TOUR_START - 1 ||
        time > TOUR_END + 0.5
        ? stills
        : [
            ...stills,
            ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map(
              (ahead) =>
                tourFrame(Math.max(time, TOUR_START) + ahead / 24) ?? tour,
            ),
          ]
    },
  }
}
