import { Console, Effect, FileSystem, Path, Schema } from "effect"
import { AppFailed, type AppWindow, type Point } from "@camera/app"
import {
  clearClip,
  makeTimeline,
  writeClip,
  type ClipResult,
} from "@camera/clip"
import { aimAt, type Aim } from "@camera/cursor"
import { finishRun } from "@camera/process"
import type { Key, Rect } from "@camera/still"

export interface MacQuery {
  readonly role?: string
  readonly name?: string
  readonly identifier?: string
  readonly value?: string
  readonly exact?: boolean
  readonly index?: number
}

export interface MacElement {
  readonly query: MacQuery
  readonly rect: (timeout?: number) => Promise<Rect>
  readonly press: () => Promise<void>
  readonly focus: () => Promise<void>
  readonly fill: (text: string) => Promise<void>
}

export interface MacApp {
  readonly kind: "mac"
  readonly name: string
  readonly window: AppWindow
  readonly scale: number
  readonly corner: number | undefined
  readonly find: (query: MacQuery) => MacElement
  readonly press: (keys: string) => Promise<void>
  readonly type: (text: string, delay?: number) => Promise<void>
  readonly ask: Ask
}

export interface MacField {
  readonly element: MacElement
  readonly caret?: boolean
  readonly chars?: boolean
}

export interface MacStill {
  readonly id: string
  readonly marks?: Readonly<Record<string, MacElement>>
  readonly field?: MacField
}

export interface MacClipTake {
  readonly app: MacApp
  readonly now: () => number
  readonly wait: (milliseconds: number) => Promise<void>
  readonly moveTo: (element: MacElement, aim?: Aim) => Promise<Rect>
  readonly moveToPoint: (point: Point) => Promise<void>
  readonly click: (
    name: string,
    element: MacElement,
    aim?: Aim,
  ) => Promise<Rect>
  readonly type: (text: string, delay?: number) => Promise<void>
  readonly press: (keys: string) => Promise<void>
  readonly drag: (
    name: string,
    from: Point,
    to: Point,
    milliseconds?: number,
  ) => Promise<void>
  readonly mark: (name: string, rect: Rect) => void
  readonly markOn: (name: string, element: MacElement) => Promise<void>
  readonly loopFrom: (seconds: number) => void
  readonly loopTo: (seconds: number) => void
  readonly offCamera: <A>(run: () => Promise<A>) => Promise<A>
}

export interface MacClip {
  readonly act: (take: MacClipTake) => Promise<void>
  readonly cursorAt?: Point
  readonly notes?: string
}

export interface MacSpec {
  readonly app: string
  readonly args: ReadonlyArray<string>
  readonly window: { readonly width: number; readonly height: number }
  readonly quit: boolean
}

type Ask = <A>(
  op: string,
  schema: Schema.Codec<A, unknown>,
  args?: Readonly<Record<string, unknown>>,
) => Promise<A>

const RectSchema = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
})

const Answer = Schema.Struct({
  id: Schema.optional(Schema.Number),
  ok: Schema.Boolean,
  error: Schema.optional(Schema.String),
})

const Done = Schema.Struct({})

const Launched = Schema.Struct({
  name: Schema.String,
  scale: Schema.Number,
  corner: Schema.NullOr(Schema.Number),
  window: Schema.Struct({ width: Schema.Number, height: Schema.Number }),
})

const Found = Schema.Struct({ rect: RectSchema })

const Measured = Schema.Struct({
  field: RectSchema,
  caret: RectSchema,
  text: Schema.optional(RectSchema),
  chars: Schema.optional(Schema.Array(Schema.Number)),
})

const Frames = Schema.Struct({
  frames: Schema.Array(
    Schema.Struct({ at: Schema.Number, file: Schema.String }),
  ),
})

const decodeAnswer = Schema.decodeUnknownSync(Schema.fromJsonString(Answer))

const failure = (step: string) => (cause: unknown) =>
  cause instanceof AppFailed
    ? cause
    : new AppFailed({
        step,
        message: cause instanceof Error ? cause.message : String(cause),
      })

const fromPromise = <A>(step: string, run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: failure(step) })

const SOURCE = "mac/camera.swift"

const macCamera = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  if (process.platform !== "darwin")
    return yield* new AppFailed({
      step: "mac camera",
      message: "Mac apps are filmed on a Mac.",
    })
  const source = path.join(import.meta.dir, SOURCE)
  const text = yield* fs
    .readFileString(source)
    .pipe(Effect.mapError(failure("mac camera")))
  const hash = new Bun.CryptoHasher("sha256")
    .update(`${process.arch}\n${text}`)
    .digest("hex")
    .slice(0, 16)
  const folder = path.join(
    import.meta.dir,
    "..",
    "node_modules",
    ".cache",
    "dolly",
    "mac-camera",
    hash,
  )
  const binary = path.join(folder, "dolly-camera")
  if (yield* fs.exists(binary).pipe(Effect.orElseSucceed(() => false)))
    return binary
  yield* Console.log("dolly: building the Mac camera")
  yield* fs
    .makeDirectory(folder, { recursive: true })
    .pipe(Effect.mapError(failure("mac camera")))
  const building = `${binary}.${process.pid}`
  const built = yield* finishRun({
    executable: "/usr/bin/xcrun",
    args: ["swiftc", "-O", "-swift-version", "5", "-o", building, source],
    cwd: folder,
  }).pipe(Effect.mapError(failure("mac camera")))
  if (built.code !== 0)
    return yield* new AppFailed({
      step: "mac camera",
      message: `Swift could not build the Mac camera; install Xcode or its command line tools (xcode-select --install).\n${built.stderr.trim()}`,
    })
  yield* fs
    .rename(building, binary)
    .pipe(Effect.mapError(failure("mac camera")))
  return binary
})

interface Helper {
  readonly ask: Ask
  readonly close: () => Promise<void>
}

const startHelper = (binary: string): Helper => {
  const child = Bun.spawn([binary], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "inherit",
  })
  const waiting = new Map<
    number,
    {
      readonly resolve: (line: string) => void
      readonly reject: (cause: Error) => void
    }
  >()
  let next = 1
  let ended = false
  const read = async () => {
    const decoder = new TextDecoder()
    let buffer = ""
    for await (const chunk of child.stdout) {
      buffer += decoder.decode(chunk, { stream: true })
      for (
        let newline = buffer.indexOf("\n");
        newline >= 0;
        newline = buffer.indexOf("\n")
      ) {
        const line = buffer.slice(0, newline)
        buffer = buffer.slice(newline + 1)
        const answer = decodeAnswer(line)
        const pending =
          answer.id === undefined ? undefined : waiting.get(answer.id)
        if (answer.id !== undefined) waiting.delete(answer.id)
        pending?.resolve(line)
      }
    }
  }
  void read()
    .catch(() => undefined)
    .finally(() => {
      ended = true
      for (const pending of waiting.values())
        pending.reject(new Error("The Mac camera stopped."))
      waiting.clear()
    })
  const ask: Ask = (op, schema, args = {}) => {
    if (ended) return Promise.reject(new Error("The Mac camera stopped."))
    const id = next
    next += 1
    const answered = new Promise<string>((resolve, reject) => {
      waiting.set(id, { resolve, reject })
    })
    child.stdin.write(`${JSON.stringify({ ...args, id, op })}\n`)
    void child.stdin.flush()
    return answered.then((line) => {
      const answer = decodeAnswer(line)
      if (!answer.ok)
        throw new AppFailed({
          step: op,
          message: answer.error ?? `The Mac camera could not ${op}.`,
        })
      return Schema.decodeUnknownSync(Schema.fromJsonString(schema))(line)
    })
  }
  const close = async () => {
    await child.stdin.end()
    const quit = await Promise.race([
      child.exited.then(() => true),
      Bun.sleep(3000).then(() => false),
    ])
    if (!quit) child.kill("SIGKILL")
  }
  return { ask, close }
}

const elementOf = (ask: Ask, query: MacQuery): MacElement => ({
  query,
  rect: (timeout) =>
    ask("find", Found, { query, timeout: timeout ?? 10000 }).then(
      (found) => found.rect,
    ),
  press: () => ask("press", Done, { query }).then(() => undefined),
  focus: () => ask("focus", Done, { query }).then(() => undefined),
  fill: async (text) => {
    await ask("focus", Done, { query })
    await ask("key", Done, { keys: "cmd+a" })
    await ask("key", Done, { keys: "backspace" })
    await ask("type", Done, { text, delay: 4 })
  },
})

const startMac = (quit: boolean) =>
  Effect.gen(function* () {
    const binary = yield* macCamera
    const helper = yield* Effect.acquireRelease(
      Effect.sync(() => startHelper(binary)),
      (opened) => Effect.promise(() => opened.close()),
    )
    const { ask } = helper
    yield* Effect.addFinalizer(() =>
      Effect.promise(() =>
        ask("quit", Done, { app: quit }).catch(() => undefined),
      ),
    )
    return ask
  })

const macAppOf = (ask: Ask, launched: typeof Launched.Type): MacApp => ({
  kind: "mac",
  name: launched.name,
  window: launched.window,
  scale: launched.scale,
  corner: launched.corner ?? undefined,
  find: (query) => elementOf(ask, query),
  press: (keys) => ask("key", Done, { keys }).then(() => undefined),
  type: (text, delay) =>
    ask("type", Done, { text, delay: delay ?? 55 }).then(() => undefined),
  ask,
})

export const openMac = (spec: MacSpec) =>
  Effect.gen(function* () {
    const ask = yield* startMac(spec.quit)
    const launched = yield* fromPromise("open", () =>
      ask("launch", Launched, {
        app: spec.app,
        args: ["-ApplePersistenceIgnoreState", "YES", ...spec.args],
        width: spec.window.width,
        height: spec.window.height,
      }),
    )
    if (launched.corner !== null)
      yield* Console.log(
        `dolly: ${launched.name}'s window has ${launched.corner} pt corners; a film of it matches them with glass.corner at ${launched.corner}`,
      )
    return macAppOf(ask, launched)
  })

export const openScreen = Effect.gen(function* () {
  const ask = yield* startMac(false)
  const screen = yield* fromPromise("screen", () => ask("screen", Launched))
  return macAppOf(ask, screen)
})

export const isMacApp = (app: object): app is MacApp =>
  "kind" in app && app.kind === "mac"

const SETTLE = 700

export const macStill = (app: MacApp, folder: string, spec: MacStill) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const { ask } = app
    yield* fromPromise("front", () => ask("front", Done))
    yield* fromPromise("rest", () => ask("rest", Done))
    yield* Effect.sleep(`${SETTLE} millis`)
    const marks: Record<string, Rect> = {}
    const field = spec.field
    const measured =
      field === undefined
        ? undefined
        : yield* fromPromise("measure the field", () =>
            ask("text", Measured, {
              query: field.element.query,
              chars: field.chars ?? false,
            }),
          )
    if (measured !== undefined) {
      marks.field = measured.field
      if (field?.caret !== false) marks.caret = measured.caret
      if (field?.chars === true && measured.text !== undefined)
        marks.text = measured.text
    }
    for (const [name, element] of Object.entries(spec.marks ?? {}))
      marks[name] = yield* fromPromise(`mark ${name}`, () => element.rect())
    yield* Console.log(`dolly: still ${spec.id}`)
    const image = `${spec.id}.png`
    yield* fromPromise("still", () =>
      ask("still", Done, { file: path.join(folder, image) }),
    )
    const key: Key = {
      id: spec.id,
      image,
      marks,
      ...(field?.chars === true ? { chars: measured?.chars ?? [] } : {}),
    }
    return key
  })

export interface MacClipSpec {
  readonly app: MacApp
  readonly folder: string
  readonly name: string
  readonly notes: string
  readonly cursorAt: Point
  readonly act: (take: MacClipTake) => Promise<void>
}

export const recordMacClip = (spec: MacClipSpec) =>
  Effect.gen(function* () {
    const { app } = spec
    const { ask } = app
    const raw = yield* clearClip(spec.folder)
    yield* fromPromise("front", () => ask("front", Done))
    yield* fromPromise("show cursor", () =>
      ask("cursor.show", Done, { at: spec.cursorAt }),
    )
    yield* fromPromise("start the clip", () =>
      ask("clip.start", Done, { folder: raw }),
    )
    const timeline = makeTimeline(Date.now() / 1000)
    const mark = (name: string, rect: Rect) =>
      Effect.runSync(timeline.mark(name, rect))
    const glide = (to: Point, milliseconds?: number) =>
      ask("cursor.glide", Done, {
        to,
        ...(milliseconds === undefined ? {} : { milliseconds }),
      }).then(() => undefined)
    const moveTo = async (element: MacElement, aim?: Aim) => {
      const rect = await element.rect()
      await glide(aimAt(rect, aim))
      return rect
    }
    const take: MacClipTake = {
      app,
      now: timeline.now,
      wait: (milliseconds) => Bun.sleep(milliseconds),
      moveTo,
      moveToPoint: (point) => glide(point),
      click: async (name, element, aim) => {
        const rect = await moveTo(element, aim)
        mark(name, rect)
        await ask("click", Done, { at: aimAt(rect, aim) })
        return rect
      },
      type: app.type,
      press: app.press,
      drag: async (name, from, to, milliseconds) => {
        mark(name, {
          x: Math.min(from.x, to.x),
          y: Math.min(from.y, to.y),
          width: Math.max(1, Math.abs(to.x - from.x)),
          height: Math.max(1, Math.abs(to.y - from.y)),
        })
        await ask("drag", Done, {
          from,
          to,
          milliseconds: milliseconds ?? 900,
        })
      },
      mark,
      markOn: async (name, element) => {
        await element.rect(6000).then(
          (rect) => mark(name, rect),
          (cause: unknown) =>
            console.log(
              `dolly: no mark for ${name}: ${cause instanceof Error ? cause.message : String(cause)}`,
            ),
        )
      },
      loopFrom: (seconds) => Effect.runSync(timeline.loopFrom(seconds)),
      loopTo: (seconds) => Effect.runSync(timeline.loopTo(seconds)),
      offCamera: (run) =>
        Effect.runPromise(timeline.offCamera(fromPromise("off camera", run))),
    }
    const acted = yield* fromPromise("act", () => spec.act(take)).pipe(
      Effect.result,
    )
    const endedAt = Date.now() / 1000
    yield* fromPromise("hide cursor", () => ask("cursor.hide", Done))
    const stopped = yield* fromPromise("stop the clip", () =>
      ask("clip.stop", Frames),
    )
    if (acted._tag === "Failure") return yield* acted.failure
    const result: ClipResult = yield* writeClip({
      folder: spec.folder,
      name: spec.name,
      notes: spec.notes,
      window: app.window,
      scale: app.scale,
      frames: stopped.frames,
      endedAt,
      timeline,
    })
    return result
  })

export interface MacRecordSpec {
  readonly app: MacApp
  readonly folder: string
  readonly name: string
  readonly notes: string
  readonly seconds: number | undefined
}

const enterPressed = Effect.promise(async () => {
  for await (const line of console) return line
  return ""
})

export const recordMac = (spec: MacRecordSpec) =>
  Effect.gen(function* () {
    const { app } = spec
    const { ask } = app
    const terminal = process.stdin.isTTY === true
    if (spec.seconds === undefined && !terminal)
      return yield* new AppFailed({
        step: "record",
        message:
          "This shoot has no terminal to press Enter in: give the recording a length with seconds.",
      })
    const raw = yield* clearClip(spec.folder)
    yield* fromPromise("start the recording", () =>
      ask("clip.start", Done, { folder: raw, person: true }),
    )
    const timeline = makeTimeline(Date.now() / 1000)
    const what = app.name === "Screen" ? "the screen" : `${app.name}'s window`
    const until = [
      ...(spec.seconds === undefined ? [] : [`for ${spec.seconds} s`]),
      ...(terminal ? ["until you press Enter"] : []),
    ].join(" or ")
    yield* Console.log(
      `dolly: recording ${what} ${until}: use it yourself, and Dolly films your real cursor`,
    )
    const stops = [
      ...(spec.seconds === undefined
        ? []
        : [Effect.sleep(`${spec.seconds} seconds`)]),
      ...(terminal ? [Effect.asVoid(enterPressed)] : []),
    ]
    yield* Effect.raceAll(stops)
    const endedAt = Date.now() / 1000
    const stopped = yield* fromPromise("stop the recording", () =>
      ask("clip.stop", Frames),
    )
    const result: ClipResult = yield* writeClip({
      folder: spec.folder,
      name: spec.name,
      notes: spec.notes,
      window: app.window,
      scale: app.scale,
      frames: stopped.frames,
      endedAt,
      timeline,
    })
    return result
  })
