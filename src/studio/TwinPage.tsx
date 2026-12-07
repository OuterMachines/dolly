import {
  clipFrameId,
  clipFrameKey,
  takeImageUrl,
  type LoadedTake,
  type Rect,
  type TakeKey,
} from "@/film/take"
import type { Cue } from "@/film/shot"
import { useEngine } from "@/studio/context"

const MARK_COLOURS = ["#78c8f5", "#e9d9b0", "#7fc49a", "#e5675c", "#b28cf0"]

interface Plate {
  readonly key: TakeKey
  readonly label: string
  readonly detail: string
  readonly marks: ReadonlyArray<readonly [string, Rect]>
}

const stillPlates = (take: LoadedTake, segments: ReadonlyArray<Cue>) =>
  take.take.keys.map((key): Plate => {
    const cues = segments.filter(
      (cue) =>
        cue.key === key.id || (cue.key === "typed" && key.id === "blank"),
    )
    const marks = Object.entries(key.marks)
    return {
      key,
      label: key.id,
      detail: `${cues.length === 0 ? "underlay" : cues.map((cue) => `${cue.at.toFixed(2)}s`).join(", ")} · ${marks.map(([name]) => name).join(", ") || "no marks"}${key.chars === undefined ? "" : ` · ${key.chars.length - 1} chars`}`,
      marks,
    }
  })

const clipPlates = (take: LoadedTake) => {
  const clip = take.clip
  if (clip === undefined) {
    return []
  }
  return Array.from({ length: 9 }, (_, index): Plate | undefined => {
    const frame = Math.round((index / 8) * (clip.frames - 1))
    const key = clipFrameKey(clipFrameId(frame))
    const seconds = frame / clip.fps
    const events = clip.events.filter(
      (event) => Math.abs(event.at - seconds) < 0.9,
    )
    return key === undefined
      ? undefined
      : {
          key,
          label: `${seconds.toFixed(2)}s`,
          detail: `frame ${frame} · ${events.map((event) => event.name).join(", ") || "no event"}`,
          marks: events.map((event) => [event.name, event.rect] as const),
        }
  }).filter((plate) => plate !== undefined)
}

export const TwinView = () => {
  const engine = useEngine()
  const take = engine.take
  const size = take.take.window
  const plates =
    take.clip === undefined
      ? stillPlates(take, engine.film.segments)
      : clipPlates(take)
  return (
    <div className="twin">
      <div className="twin-grid">
        {plates.map((plate) => (
          <div
            key={plate.key.id}
            className="twin-key"
            data-current={engine.shot.screen.to === plate.key.id}
          >
            <img src={takeImageUrl(take, plate.key)} alt={plate.label} />
            <svg
              viewBox={`0 0 ${size.width} ${size.height}`}
              style={{ aspectRatio: `${size.width} / ${size.height}` }}
            >
              {plate.marks.map(([name, rect], index) => (
                <rect
                  key={name}
                  x={rect.x - 3}
                  y={rect.y - 3}
                  width={rect.width + 6}
                  height={rect.height + 6}
                  rx={4}
                  fill="none"
                  stroke={MARK_COLOURS[index % MARK_COLOURS.length]}
                  strokeWidth={size.width / 480}
                />
              ))}
            </svg>
            <div className="twin-key-caption">
              <b>{plate.label}</b>
              <span title={plate.detail}>{plate.detail}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

export const TwinCaption = () => {
  const engine = useEngine()
  const take = engine.take
  return (
    <>
      the real {engine.project.app} app ·{" "}
      {take.clip === undefined
        ? `${take.take.keys.length} keys at ${take.take.scale}×`
        : `${take.clip.frames} frames at ${take.clip.fps} fps, ${take.take.scale}×`}{" "}
      · take {take.name}
    </>
  )
}
