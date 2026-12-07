import { decode } from "@/film/decode"
import {
  mix,
  mix3,
  orbit,
  smootherstep,
  smoothstep,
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
} from "@/film/shot"
import { findKey, findMark, type LoadedTake, type Rect } from "@/film/take"
import { NOTE } from "@projects/notes/note"

const NOTE_LENGTH = NOTE.length
const TITLE_TEXT = "Shot with Dolly."

const TYPE_FROM = 1.4
const TYPE_STEP = 0.075
const ADD = 4.4
const TITLE = 6.4
const END = 8.6

const typedAt = (index: number) => TYPE_FROM + index * TYPE_STEP
const TYPE_END = typedAt(NOTE_LENGTH - 1)

const CUES: ReadonlyArray<Cue> = [
  { at: 0, key: "empty" },
  { at: TYPE_FROM, key: "typed" },
  { at: ADD, key: "added" },
]

const BEATS: ReadonlyArray<Beat> = [
  { at: 0.3, name: "Caret" },
  { at: TYPE_FROM, name: "Typing" },
  { at: ADD, name: "Added" },
  { at: TITLE, name: "Title" },
]

const TICKS = [0, 1, 2, 3, 4, 5]

const charsTyped = (time: number) =>
  Array.from({ length: NOTE_LENGTH }).filter(
    (_, index) => typedAt(index) <= time,
  ).length

const caretLevel = (time: number, timing: CaretTiming) => {
  if (time >= TYPE_FROM - 0.2 && time < TYPE_END + 0.4) return 1
  const tick = Math.floor(time)
  if (!TICKS.includes(tick)) return 0
  const since = time - tick
  if (since < timing.hold) return 1
  return timing.afterglow > 0
    ? Math.exp(-(since - timing.hold) / timing.afterglow)
    : 0
}

const fadeAt = (time: number) =>
  Math.min(
    1,
    1 - smoothstep(0, 0.8, time) + smoothstep(TITLE - 0.5, TITLE, time),
  )

export const typingFilm = (source: LoadedTake, lift: number): Film => {
  const take = source.take
  const width = take.window.width
  const height = take.window.height
  const world = (x: number, y: number): Vec3 => [
    x - width / 2,
    height / 2 - y,
    lift,
  ]
  const centreOf = (rect: Rect): Vec3 =>
    world(rect.x + rect.width / 2, rect.y + rect.height / 2)
  const field = findMark(take, "empty", "field") ?? {
    x: width / 4,
    y: height / 6,
    width: width / 2,
    height: 100,
  }
  const caretStart = findMark(take, "empty", "caret") ?? field
  const typedKey = findKey(take, "typed")
  const chars = typedKey?.chars ?? []
  const typedCaret = typedKey?.marks["caret"] ?? caretStart
  const revealRect = typedKey?.marks["text"]
  const note = findMark(take, "added", "note") ?? field

  const charX = (index: number) =>
    chars[Math.max(0, Math.min(index, chars.length - 1))] ?? caretStart.x

  const followX = (time: number) => {
    const progress = Array.from({ length: NOTE_LENGTH }).reduce<number>(
      (sum, _, index) =>
        sum + smoothstep(typedAt(index) - 0.03, typedAt(index) + 0.2, time),
      0,
    )
    const lower = Math.floor(progress)
    return mix(charX(lower), charX(lower + 1), progress - lower)
  }

  const caretPoint = (time: number) =>
    world(followX(time), typedCaret.y + typedCaret.height / 2)

  const view = (time: number) => {
    if (time < ADD) {
      const typing = smootherstep(TYPE_FROM - 0.4, TYPE_FROM + 0.6, time)
      return {
        target: mix3(centreOf(caretStart), caretPoint(time), typing),
        distance: mix(260, 760, smootherstep(0.6, TYPE_END + 0.3, time)),
        elevation: 62 - 6 * smoothstep(0, ADD, time),
        azimuth: -20 + 8 * smoothstep(0, ADD, time),
      }
    }
    const away = smootherstep(ADD, TITLE - 0.2, time)
    const between = mix3(centreOf(field), centreOf(note), 0.5)
    return {
      target: mix3(caretPoint(ADD), between, away),
      distance: mix(760, 1500, away),
      elevation: 56 - 8 * away,
      azimuth: -12 - 6 * away,
    }
  }

  const cameraAt = (time: number): CameraShot => {
    const shot = view(time)
    const position = orbit(
      shot.target,
      shot.distance,
      shot.elevation,
      shot.azimuth,
    )
    const focused = time < ADD ? shot.target : centreOf(note)
    return {
      target: shot.target,
      position,
      distance: shot.distance,
      elevation: shot.elevation,
      azimuth: shot.azimuth,
      roll: -2,
      focal: 50,
      focus: Math.hypot(
        focused[0] - position[0],
        focused[1] - position[1],
        focused[2] - position[2],
      ),
      aperture: mix(2.2, 1.2, smoothstep(260, 900, shot.distance)),
      exposure: 1,
    }
  }

  const screenAt = (time: number, timing: CaretTiming): ScreenShot => {
    const index = Math.max(
      0,
      CUES.findLastIndex((cue) => cue.at <= time),
    )
    const cue = CUES[index] ?? { at: 0, key: "empty" }
    const previous = CUES[index - 1]
    const typing = cue.key === "typed" && typedKey !== undefined
    const typedX = charX(charsTyped(time))
    const caretRect = typing
      ? { ...typedCaret, x: typedX }
      : findMark(take, cue.key, "caret")
    return {
      from: previous?.key ?? cue.key,
      to: cue.key,
      mix:
        previous === undefined
          ? 1
          : smoothstep(cue.at, cue.at + (typing ? 0.08 : 0.3), time),
      display: 1,
      reveal:
        typing && revealRect !== undefined
          ? { key: "typed", under: "blank", rect: revealRect, x: typedX }
          : undefined,
      caret:
        caretRect === undefined
          ? undefined
          : { rect: caretRect, level: caretLevel(time, timing) },
      pointer: undefined,
    }
  }

  const shotAt = (time: number, timing: CaretTiming): Shot => ({
    time,
    beat: BEATS.findLast((beat) => beat.at <= time)?.name ?? "Caret",
    camera: cameraAt(time),
    screen: screenAt(time, timing),
    fade: fadeAt(time),
    title:
      time < TITLE
        ? undefined
        : {
            text: decode("", TITLE_TEXT, TITLE, time),
            span: TITLE_TEXT.length,
            opacity: 1 - smoothstep(END - 0.7, END - 0.1, time),
          },
    glitch: 0,
    glitchSeed: 0,
  })

  const stills = take.keys.map((key) => key.id)

  return {
    id: "typing",
    title: "Typing a note",
    fps: 24,
    duration: END,
    output: { width: 1920, height: 1080 },
    width,
    height,
    beats: BEATS,
    points: TICKS,
    accents: [ADD],
    segments: CUES,
    curve: { label: "DOLLY", at: (time) => Math.log(cameraAt(time).distance) },
    caret: caretLevel,
    surface: true,
    deepen: false,
    look: [],
    shotAt,
    cameraAt,
    keysAround: () => stills,
  }
}
