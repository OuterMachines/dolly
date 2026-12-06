import { Data, Effect, Schema } from "effect"

export const Rect = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
})
export type Rect = typeof Rect.Type

export const TakeKey = Schema.Struct({
  id: Schema.String,
  image: Schema.String,
  marks: Schema.Record(Schema.String, Rect),
  chars: Schema.optional(Schema.Array(Schema.Number)),
})
export type TakeKey = typeof TakeKey.Type

export const Take = Schema.Struct({
  window: Schema.Struct({ width: Schema.Number, height: Schema.Number }),
  scale: Schema.Number,
  trafficLights: Schema.optional(
    Schema.Struct({ x: Schema.Number, y: Schema.Number }),
  ),
  keys: Schema.Array(TakeKey),
})
export type Take = typeof Take.Type

const ClipEvent = Schema.Struct({
  at: Schema.Number,
  name: Schema.String,
  rect: Rect,
})

const Clip = Schema.Struct({
  window: Schema.Struct({ width: Schema.Number, height: Schema.Number }),
  scale: Schema.Number,
  fps: Schema.Number,
  frames: Schema.Number,
  trafficLights: Schema.optional(
    Schema.Struct({ x: Schema.Number, y: Schema.Number }),
  ),
  loop: Schema.optional(
    Schema.Struct({ from: Schema.Number, to: Schema.Number }),
  ),
  events: Schema.Array(ClipEvent),
  notes: Schema.optional(Schema.String),
})
export type Clip = typeof Clip.Type

export interface LoadedTake {
  readonly name: string
  readonly take: Take
  readonly clip: Clip | undefined
}

class TakeUnavailable extends Data.TaggedError("TakeUnavailable")<{
  readonly name: string
  readonly reason: string
}> {}

const fetchText = (name: string, file: string) =>
  Effect.tryPromise({
    try: () =>
      fetch(`/takes/${name}/${file}`).then((response) =>
        response.ok
          ? response.text()
          : Promise.reject(new Error(`${file}: ${response.status}`)),
      ),
    catch: (cause) => new TakeUnavailable({ name, reason: String(cause) }),
  })

const fetchClipDocument = (name: string) =>
  fetchText(name, "clip.json").pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(Clip))),
  )

const fetchStills = (name: string) =>
  fetchText(name, "take.json").pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(Take))),
    Effect.flatMap((take) =>
      fetchClipDocument(name).pipe(
        Effect.map((clip): LoadedTake => ({ name, take, clip })),
        Effect.orElseSucceed(
          (): LoadedTake => ({ name, take, clip: undefined }),
        ),
      ),
    ),
  )

const fetchClip = (name: string) =>
  fetchClipDocument(name).pipe(
    Effect.map(
      (clip): LoadedTake => ({
        name,
        take: {
          window: clip.window,
          scale: clip.scale,
          trafficLights: clip.trafficLights,
          keys: [],
        },
        clip,
      }),
    ),
  )

export const loadTake = (name: string) =>
  Effect.firstSuccessOf([fetchStills(name), fetchClip(name)])

const CLIP_FRAME = "frame:"

export const clipFrameId = (frame: number) => `${CLIP_FRAME}${frame}`

export const clipFrameKey = (id: string): TakeKey | undefined => {
  const frame = Number(id.slice(CLIP_FRAME.length))
  return id.startsWith(CLIP_FRAME) && Number.isInteger(frame)
    ? {
        id,
        image: `frames/${String(frame).padStart(6, "0")}.jpg`,
        marks: {},
      }
    : undefined
}

export const takeImageUrl = (name: string, key: TakeKey) =>
  `/takes/${name}/${key.image}`

export const findKey = (take: Take, id: string) =>
  take.keys.find((key) => key.id === id)

export const findMark = (take: Take, id: string, mark: string) =>
  findKey(take, id)?.marks[mark]
