import type { IncomingMessage } from "node:http"
import { createServer as createNetServer } from "node:net"
import { BunRuntime } from "@effect/platform-bun"
import * as BunServices from "@effect/platform-bun/BunServices"
import {
  Cause,
  Console,
  Data,
  Effect,
  FileSystem,
  Path,
  Queue,
  Stream,
} from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { chromium } from "playwright"
import { createServer, type Plugin } from "vite"
import { chromiumExecutable } from "@camera/chromium"
import { exitOnFailure } from "@camera/failure"
import { openProduction, openProject } from "@camera/project"

interface RenderOptions {
  readonly project: string | undefined
  readonly film: string | undefined
  readonly take: string | undefined
  readonly from: number
  readonly to: number | undefined
  readonly width: number | undefined
  readonly height: number | undefined
  readonly out: string | undefined
  readonly master: boolean
  readonly publish: boolean
  readonly still: boolean
  readonly step: number
}

interface Outputs {
  readonly videos: ReadonlyArray<string>
  readonly poster: string | undefined
  readonly mask: string | undefined
}

class RenderFailed extends Data.TaggedError("RenderFailed")<{
  readonly step: string
  readonly reason: string
}> {
  override get message() {
    return `${this.step}: ${this.reason}`
  }
}

const VALUED = ["take", "from", "to", "width", "height", "out", "step"]

const option = (args: ReadonlyArray<string>, name: string) => {
  const index = args.indexOf(`--${name}`)
  return index < 0 ? undefined : args[index + 1]
}

const positionals = (args: ReadonlyArray<string>) =>
  args.filter(
    (arg, index) =>
      !arg.startsWith("--") &&
      !VALUED.some((name) => args[index - 1] === `--${name}`),
  )

const numberOption = (args: ReadonlyArray<string>, name: string) => {
  const value = option(args, name)
  return value === undefined ? undefined : Number(value)
}

const parseOptions = (args: ReadonlyArray<string>): RenderOptions => ({
  project: positionals(args)[0],
  film: positionals(args)[1],
  take: option(args, "take"),
  from: numberOption(args, "from") ?? 0,
  to: numberOption(args, "to"),
  width: numberOption(args, "width"),
  height: numberOption(args, "height"),
  out: option(args, "out"),
  master: args.includes("--master"),
  publish: args.includes("--publish"),
  still: args.includes("--still"),
  step: Math.max(1, numberOption(args, "step") ?? 1),
})

const attempt = <A>(step: string, run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => new RenderFailed({ step, reason: String(cause) }),
  })

const freePort = attempt(
  "port",
  () =>
    new Promise<number>((resolve, reject) => {
      const probe = createNetServer()
      probe.once("error", reject)
      probe.listen(0, "127.0.0.1", () => {
        const address = probe.address()
        const port =
          address !== null && address instanceof Object ? address.port : 0
        probe.close(() => resolve(port))
      })
    }),
)

const bodyOf = (request: IncomingMessage) =>
  new Promise<Uint8Array>((resolve, reject) => {
    const chunks: Array<Buffer> = []
    request.on("data", (chunk: Buffer) => chunks.push(chunk))
    request.on("end", () => resolve(new Uint8Array(Buffer.concat(chunks))))
    request.on("error", reject)
  })

const sink = (
  frames: Queue.Queue<Uint8Array, Cause.Done>,
  files: (name: string) => string | undefined,
  write: (path: string, bytes: Uint8Array) => Promise<void>,
): Plugin => ({
  name: "dolly-render-sink",
  configureServer(server) {
    server.middlewares.use("/__film/frame", (request, response) => {
      void bodyOf(request)
        .then((bytes) => Effect.runPromise(Queue.offer(frames, bytes)))
        .then(() => {
          response.statusCode = 204
          response.end()
        })
    })
    server.middlewares.use((request, response, next) => {
      const url = new URL(request.url ?? "", "http://render")
      const name =
        url.pathname === "/__film/score"
          ? "score"
          : url.pathname === "/__film/still"
            ? (url.searchParams.get("name") ?? "")
            : ""
      const target = name === "" ? undefined : files(name)
      if (target === undefined) {
        next()
        return
      }
      void bodyOf(request)
        .then((bytes) => write(target, bytes))
        .then(() => {
          response.statusCode = 204
          response.end()
        })
    })
  },
})

const colour = [
  "-color_primaries",
  "bt709",
  "-color_trc",
  "bt709",
  "-colorspace",
  "bt709",
]

const rawInput = (width: number, height: number, rate: number) => [
  "-f",
  "rawvideo",
  "-pix_fmt",
  "rgba",
  "-s",
  `${width}x${height}`,
  "-r",
  String(rate),
  "-i",
  "pipe:0",
]

const filmArguments = (
  options: RenderOptions,
  rate: number,
  size: readonly [number, number],
  score: string | undefined,
  output: string,
) => [
  "-hide_banner",
  "-loglevel",
  "error",
  "-y",
  ...rawInput(size[0], size[1], rate),
  ...(score === undefined
    ? []
    : ["-ss", String(options.from / rate / options.step), "-i", score]),
  ...(options.master
    ? ["-c:v", "prores_ks", "-profile:v", "3", "-pix_fmt", "yuv422p10le"]
    : [
        "-c:v",
        "libx264",
        "-preset",
        "slow",
        "-crf",
        "16",
        "-profile:v",
        "high",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
      ]),
  ...(score === undefined
    ? []
    : options.master
      ? ["-c:a", "pcm_s16le"]
      : ["-c:a", "aac", "-b:a", "256k"]),
  ...colour,
  ...(score === undefined ? [] : ["-shortest"]),
  output,
]

const loopArguments = (
  rate: number,
  size: readonly [number, number],
  videos: ReadonlyArray<string>,
) => [
  "-hide_banner",
  "-loglevel",
  "error",
  "-y",
  ...rawInput(size[0], size[1], rate),
  "-map",
  "0",
  "-c:v",
  "libsvtav1",
  "-preset",
  "5",
  "-crf",
  "30",
  "-pix_fmt",
  "yuv420p",
  ...colour,
  "-movflags",
  "+faststart",
  videos[0] ?? "loop.av1.mp4",
  "-map",
  "0",
  "-c:v",
  "libx264",
  "-preset",
  "slow",
  "-crf",
  "20",
  "-profile:v",
  "high",
  "-pix_fmt",
  "yuv420p",
  ...colour,
  "-movflags",
  "+faststart",
  videos[1] ?? "loop.h264.mp4",
]

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  const options = parseOptions(process.argv.slice(2))
  const project = yield* openProject(options.project)
  const entry = project.films.find((candidate) => candidate.id === options.film)
  if (entry === undefined) {
    return yield* new RenderFailed({
      step: "film",
      reason: `${options.film === undefined ? "Name a film" : `${project.id} has no film ${options.film}`}: bun run render ${project.id} <film>, where the films are ${project.films.map((candidate) => candidate.id).join(", ")}.`,
    })
  }
  const dollyRoot = path.resolve(import.meta.dirname, "..")
  const renders = path.join(dollyRoot, "projects", project.id, "renders")
  yield* fs.makeDirectory(renders, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/gu, "-").slice(0, 19)
  const loop = entry.loop
  const publish =
    options.publish && loop !== undefined
      ? (yield* openProduction(project.id)).publish
      : undefined
  if (options.publish && (loop === undefined || publish === undefined))
    return yield* new RenderFailed({
      step: "publish",
      reason:
        loop === undefined
          ? `${entry.id} is not a loop film, so it has nothing to publish.`
          : `${project.id}'s shoot.ts names no publish folder.`,
    })
  const base =
    publish !== undefined && loop !== undefined
      ? path.join(yield* publish, loop.file)
      : path.join(renders, `${entry.id}-${stamp}`)
  const outputs: Outputs =
    loop === undefined
      ? {
          videos: [options.out ?? `${base}.${options.master ? "mov" : "mp4"}`],
          poster: undefined,
          mask: undefined,
        }
      : {
          videos: [`${base}.av1.mp4`, `${base}.h264.mp4`],
          poster: `${base}-poster.webp`,
          mask: loop.flat ? undefined : `${base}-mask.png`,
        }
  const scorePath = `${path.join(renders, `${entry.id}-${stamp}`)}-score.wav`
  const files = (name: string) =>
    name === "score"
      ? scorePath
      : name === "poster"
        ? (outputs.poster ?? `${base}-poster.webp`)
        : name === "mask"
          ? outputs.mask
          : undefined
  const frames = yield* Queue.bounded<Uint8Array, Cause.Done>(3)
  const write = (target: string, bytes: Uint8Array) =>
    Effect.runPromise(
      fs.writeFile(target, bytes).pipe(Effect.provide(BunServices.layer)),
    )

  const port = yield* freePort
  const server = yield* Effect.acquireRelease(
    attempt("vite", () =>
      createServer({
        configFile: path.join(dollyRoot, "vite.config.ts"),
        root: dollyRoot,
        logLevel: "warn",
        server: {
          host: "127.0.0.1",
          port,
          strictPort: true,
          hmr: false,
          watch: null,
        },
        plugins: [sink(frames, files, write)],
      }).then((created) => created.listen()),
    ),
    (created) => Effect.promise(() => created.close()),
  )
  const address = server.resolvedUrls?.local[0] ?? `http://127.0.0.1:${port}/`
  const executablePath = yield* chromiumExecutable
  const browser = yield* Effect.acquireRelease(
    attempt("chromium", () =>
      chromium.launch({
        executablePath,
        args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
      }),
    ),
    (launched) => Effect.promise(() => launched.close()),
  )
  const page = yield* attempt("page", () => browser.newPage())
  page.on("console", (message) => {
    if (message.type() === "error") {
      console.error(`page: ${message.text()}`)
    }
  })
  const size = [
    ["project", project.id],
    ["film", entry.id],
    ...(options.take === undefined ? [] : [["take", options.take]]),
    ...(options.width === undefined ? [] : [["width", String(options.width)]]),
    ...(options.height === undefined
      ? []
      : [["height", String(options.height)]]),
  ]
  yield* attempt("open", () =>
    page.goto(`${address}render.html?${new URLSearchParams(size).toString()}`),
  )
  const ready = yield* attempt("ready", () =>
    page.evaluate(
      () => window.film?.ready ?? Promise.reject(new Error("no film")),
    ),
  )
  const to = Math.min(ready.frames, options.to ?? ready.frames)
  const dimensions = [ready.width, ready.height] as const
  yield* Console.log(
    `Rendering ${ready.film} from take ${ready.take}, frames ${options.from}–${to - 1} at ${ready.width}×${ready.height}, ${ready.fps} fps`,
  )
  if (ready.scored) {
    const loudness = yield* attempt("score", () =>
      page.evaluate(
        () => window.film?.score() ?? Promise.reject(new Error("no film")),
      ),
    )
    yield* Console.log(`Score synthesised at ${loudness.toFixed(1)} LUFS`)
  }
  if (options.still) {
    const poster = outputs.poster ?? `${base}-poster.webp`
    yield* attempt("still", () =>
      page.evaluate(
        (frame) =>
          window.film?.poster(frame) ?? Promise.reject(new Error("no film")),
        options.from,
      ),
    )
    yield* Console.log(`Wrote ${poster}`)
    return [poster]
  }
  const rate = ready.fps / options.step
  const encoder = yield* spawner.spawn(
    ChildProcess.make(
      "ffmpeg",
      loop === undefined
        ? filmArguments(
            options,
            ready.fps,
            dimensions,
            ready.scored ? scorePath : undefined,
            outputs.videos[0] ?? "",
          )
        : loopArguments(rate, dimensions, outputs.videos),
      { stdin: Stream.fromQueue(frames), stdout: "inherit", stderr: "inherit" },
    ),
  )
  const started = performance.now()
  const renderFrames = Effect.gen(function* () {
    for (let index = options.from; index < to; index += options.step) {
      const milliseconds = yield* attempt(`frame ${index}`, () =>
        page.evaluate(
          (frame) =>
            window.film?.frame(frame) ?? Promise.reject(new Error("no film")),
          index,
        ),
      )
      const done = (index - options.from) / options.step + 1
      const total = Math.ceil((to - options.from) / options.step)
      if (done % ready.fps === 0 || done === total) {
        const elapsed = (performance.now() - started) / 1000
        const remaining = (elapsed / done) * (total - done)
        yield* Console.log(
          `frame ${index} · ${milliseconds.toFixed(0)} ms in the page · ${(done / elapsed).toFixed(2)} fps · ${remaining.toFixed(0)} s left`,
        )
      }
    }
  })
  const encoderFailed = encoder.exitCode.pipe(
    Effect.flatMap((code) =>
      Effect.fail(
        new RenderFailed({
          step: "ffmpeg",
          reason: `exit ${code} before the last frame`,
        }),
      ),
    ),
  )
  yield* Effect.raceFirst(renderFrames, encoderFailed)
  yield* Queue.end(frames)
  const code = yield* encoder.exitCode
  if (Number(code) !== 0) {
    return yield* new RenderFailed({ step: "ffmpeg", reason: `exit ${code}` })
  }
  if (outputs.poster !== undefined) {
    yield* attempt("poster", () =>
      page.evaluate(
        (frame) =>
          window.film?.poster(frame) ?? Promise.reject(new Error("no film")),
        options.from,
      ),
    )
  }
  if (outputs.mask !== undefined) {
    yield* attempt("mask", () =>
      page.evaluate(
        (frame) =>
          window.film?.mask(frame) ?? Promise.reject(new Error("no film")),
        options.from,
      ),
    )
  }
  const written = [...outputs.videos, outputs.poster, outputs.mask].filter(
    (file) => file !== undefined,
  )
  yield* Console.log(`Wrote ${written.join(", ")}`)
  return written
})

BunRuntime.runMain(
  exitOnFailure(program.pipe(Effect.scoped)).pipe(
    Effect.provide(BunServices.layer),
  ),
)
