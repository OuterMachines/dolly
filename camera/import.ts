import { Console, Effect, FileSystem, Path, Schema } from "effect"
import { AppFailed } from "@camera/app"
import {
  CLIP_FPS,
  clearClip,
  writeClipDocument,
  type ClipResult,
} from "@camera/clip"
import { finishRun } from "@camera/process"

export interface ImportSpec {
  readonly file: string
  readonly folder: string
  readonly name: string
  readonly notes: string
  readonly scale: number
}

const Probe = Schema.Struct({
  streams: Schema.Array(
    Schema.Struct({ width: Schema.Number, height: Schema.Number }),
  ),
})

const decodeProbe = Schema.decodeUnknownEffect(Schema.fromJsonString(Probe))

const failed = (step: string) => (cause: { readonly message: string }) =>
  new AppFailed({ step, message: cause.message })

export const importClip = (spec: ImportSpec) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const file = path.resolve(spec.file)
    if (!(yield* fs.exists(file).pipe(Effect.orElseSucceed(() => false))))
      return yield* new AppFailed({
        step: "import",
        message: `There is no recording at ${file}.`,
      })
    const probed = yield* finishRun({
      executable: "ffprobe",
      args: [
        "-v",
        "error",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=width,height",
        "-of",
        "json",
        file,
      ],
      cwd: spec.folder,
    }).pipe(Effect.mapError(failed("import")))
    if (probed.code !== 0)
      return yield* new AppFailed({
        step: "import",
        message: `ffprobe could not read ${file}: ${probed.stderr.trim()}`,
      })
    const video = (yield* decodeProbe(probed.stdout).pipe(
      Effect.mapError(failed("import")),
    )).streams[0]
    if (video === undefined)
      return yield* new AppFailed({
        step: "import",
        message: `${file} holds no video.`,
      })
    const raw = yield* clearClip(spec.folder)
    yield* fs
      .remove(raw, { recursive: true, force: true })
      .pipe(Effect.mapError(failed("import")))
    const frames = path.join(spec.folder, "frames")
    const converted = yield* finishRun({
      executable: "ffmpeg",
      args: [
        "-v",
        "error",
        "-i",
        file,
        "-vf",
        `fps=${CLIP_FPS}`,
        "-q:v",
        "2",
        "-start_number",
        "0",
        path.join(frames, "%06d.jpg"),
      ],
      cwd: spec.folder,
    }).pipe(Effect.mapError(failed("import")))
    if (converted.code !== 0)
      return yield* new AppFailed({
        step: "import",
        message: `ffmpeg could not read the frames of ${file}: ${converted.stderr.trim()}`,
      })
    const count = (yield* fs
      .readDirectory(frames)
      .pipe(Effect.mapError(failed("import")))).filter((name) =>
      name.endsWith(".jpg"),
    ).length
    const seconds = yield* writeClipDocument({
      folder: spec.folder,
      window: {
        width: Math.round(video.width / spec.scale),
        height: Math.round(video.height / spec.scale),
      },
      scale: spec.scale,
      frames: count,
      loop: { from: 0, to: Number.NaN },
      events: [],
      notes: spec.notes,
    })
    yield* Console.log(
      `dolly: clip ${spec.name}: ${count} frames, ${seconds.toFixed(1)} s, from ${path.basename(file)}`,
    )
    const result: ClipResult = {
      name: spec.name,
      frames: count,
      seconds,
      folder: spec.folder,
    }
    return result
  })
