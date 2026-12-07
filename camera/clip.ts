import { Console, Effect, Fiber, FileSystem, Path, Queue, Result } from "effect"
import * as Base64 from "effect/encoding/Base64"
import type { Locator } from "playwright"
import {
  AppFailed,
  attempt,
  type App,
  type AppWindow,
  type Point,
} from "@camera/app"
import {
  aimAt,
  clickHere,
  dragBetween,
  glide,
  pressHere,
  showCursor,
  type Aim,
} from "@camera/cursor"
import { rectOf, type Rect } from "@camera/still"

const CLIP_SCALE = 2
export const CLIP_FPS = 30
const QUALITY = 92

export interface ClipEvent {
  readonly at: number
  readonly name: string
  readonly rect: Rect
}

export interface Take {
  readonly app: App
  readonly now: () => number
  readonly mark: (name: string, rect: Rect) => Effect.Effect<void>
  readonly markOn: (name: string, locator: Locator) => Effect.Effect<void>
  readonly moveTo: (
    locator: Locator,
    aim?: Aim,
  ) => Effect.Effect<Rect, AppFailed>
  readonly moveToPoint: (point: Point) => Effect.Effect<void, AppFailed>
  readonly click: (
    name: string,
    locator: Locator,
    aim?: Aim,
  ) => Effect.Effect<Rect, AppFailed>
  readonly type: (
    text: string,
    delay?: number,
  ) => Effect.Effect<void, AppFailed>
  readonly drag: (
    name: string,
    from: Point,
    to: Point,
    milliseconds?: number,
  ) => Effect.Effect<void, AppFailed>
  readonly choose: (
    name: string,
    locator: Locator,
    value: string,
  ) => Effect.Effect<Rect, AppFailed>
  readonly loopFrom: (seconds: number) => Effect.Effect<void>
  readonly loopTo: (seconds: number) => Effect.Effect<void>
  readonly offCamera: <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E, R>
}

export interface ClipResult {
  readonly name: string
  readonly frames: number
  readonly seconds: number
  readonly folder: string
}

export interface ClipSpec<E, R> {
  readonly app: App
  readonly folder: string
  readonly name: string
  readonly notes: string
  readonly cursorAt: Point
  readonly act: (take: Take) => Effect.Effect<void, E, R>
}

const CAPTURE_STYLE = [
  "textarea, input, [contenteditable] { caret-color: transparent !important; }",
  "[id^='react-scan'], react-scan-root { display: none !important; }",
  "* { scrollbar-width: none !important; }",
  "*::-webkit-scrollbar { display: none !important; }",
].join("\n")

const prepareFrame = (app: App) =>
  attempt("prepare frame", async () => {
    await app.cdp.send("Emulation.setDeviceMetricsOverride", {
      width: app.window.width,
      height: app.window.height,
      deviceScaleFactor: CLIP_SCALE,
      mobile: false,
    })
    await app.cdp.send("Emulation.setScrollbarsHidden", { hidden: true })
    if (app.window.background !== undefined)
      await app.cdp.send("Emulation.setDefaultBackgroundColorOverride", {
        color: app.window.background,
      })
    await app.page.evaluate((css) => {
      document.getElementById("dolly-clip-style")?.remove()
      const sheet = document.createElement("style")
      sheet.id = "dolly-clip-style"
      sheet.textContent = css
      document.head.append(sheet)
    }, CAPTURE_STYLE)
  })

export const frameName = (index: number) =>
  `${String(index).padStart(6, "0")}.jpg`

const failed = (step: string) => (cause: { readonly message: string }) =>
  new AppFailed({ step, message: cause.message })

export interface Cut {
  readonly start: number
  end: number
}

export interface Timeline {
  readonly startedAt: number
  readonly cuts: Array<Cut>
  readonly events: Array<ClipEvent>
  readonly loop: { from: number; to: number }
  readonly now: () => number
  readonly mark: (name: string, rect: Rect) => Effect.Effect<void>
  readonly loopFrom: (seconds: number) => Effect.Effect<void>
  readonly loopTo: (seconds: number) => Effect.Effect<void>
  readonly offCamera: <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E, R>
}

const cutTime = (cuts: ReadonlyArray<Cut>, wall: number) =>
  cuts.reduce(
    (total, cut) =>
      cut.start >= wall
        ? total
        : total +
          Math.min(wall, Number.isNaN(cut.end) ? wall : cut.end) -
          cut.start,
    0,
  )

export const makeTimeline = (startedAt: number): Timeline => {
  const cuts: Array<Cut> = []
  const events: Array<ClipEvent> = []
  const loop = { from: 0, to: Number.NaN }
  const now = () => {
    const wall = Date.now() / 1000
    return Math.round((wall - startedAt - cutTime(cuts, wall)) * 1000) / 1000
  }
  return {
    startedAt,
    cuts,
    events,
    loop,
    now,
    mark: (name, rect) =>
      Effect.sync(() => {
        events.push({ at: now(), name, rect })
      }),
    loopFrom: (seconds) =>
      Effect.sync(() => {
        loop.from = seconds
      }),
    loopTo: (seconds) =>
      Effect.sync(() => {
        loop.to = seconds
      }),
    offCamera: (effect) =>
      Effect.suspend(() => {
        const cut = { start: Date.now() / 1000, end: Number.NaN }
        cuts.push(cut)
        return effect.pipe(
          Effect.ensuring(
            Effect.sync(() => {
              cut.end = Date.now() / 1000
            }),
          ),
        )
      }),
  }
}

export interface RawFrame {
  readonly at: number
  readonly file: string
}

export interface ClipFrames {
  readonly folder: string
  readonly name: string
  readonly notes: string
  readonly window: AppWindow
  readonly scale: number
  readonly frames: ReadonlyArray<RawFrame>
  readonly endedAt: number
  readonly timeline: Timeline
}

export const writeClip = (spec: ClipFrames) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const { timeline, window } = spec
    const { startedAt, cuts, loop } = timeline
    const raw = path.join(spec.folder, "raw")
    const framesFolder = path.join(spec.folder, "frames")
    const kept = spec.endedAt - startedAt - cutTime(cuts, spec.endedAt)
    const count = Math.max(1, Math.floor(kept * CLIP_FPS))
    const wallAt = (seconds: number) =>
      cuts.reduce(
        (wall, cut) => (cut.start <= wall ? wall + cut.end - cut.start : wall),
        startedAt + seconds,
      )
    const ordered = [...spec.frames].sort((a, b) => a.at - b.at)
    let source = 0
    for (let index = 0; index < count; index += 1) {
      const at = wallAt(index / CLIP_FPS)
      while (
        source + 1 < ordered.length &&
        (ordered[source + 1]?.at ?? at) <= at
      )
        source += 1
      const file = ordered[source]?.file
      if (file === undefined) continue
      yield* fs
        .link(file, path.join(framesFolder, frameName(index)))
        .pipe(Effect.mapError(failed("frame link")))
    }
    yield* fs
      .remove(raw, { recursive: true, force: true })
      .pipe(Effect.mapError(failed("raw frames")))
    const seconds = yield* writeClipDocument({
      folder: spec.folder,
      window,
      scale: spec.scale,
      frames: count,
      loop,
      events: timeline.events,
      notes: spec.notes,
    })
    yield* Console.log(
      `dolly: clip ${spec.name}: ${count} frames, ${seconds.toFixed(1)} s, ${spec.frames.length} captured frames`,
    )
    const result: ClipResult = {
      name: spec.name,
      frames: count,
      seconds,
      folder: spec.folder,
    }
    return result
  })

export interface ClipDocument {
  readonly folder: string
  readonly window: AppWindow
  readonly scale: number
  readonly frames: number
  readonly loop: { readonly from: number; readonly to: number }
  readonly events: ReadonlyArray<ClipEvent>
  readonly notes: string
}

export const writeClipDocument = (clip: ClipDocument) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const seconds = clip.frames / CLIP_FPS
    const document = {
      window: { width: clip.window.width, height: clip.window.height },
      scale: clip.scale,
      fps: CLIP_FPS,
      frames: clip.frames,
      ...(clip.window.trafficLights === undefined
        ? {}
        : { trafficLights: clip.window.trafficLights }),
      loop: {
        from: clip.loop.from,
        to: Number.isNaN(clip.loop.to)
          ? seconds
          : Math.min(clip.loop.to, seconds),
      },
      events: clip.events,
      notes: clip.notes,
    }
    yield* fs
      .writeFileString(
        path.join(clip.folder, "clip.json"),
        `${JSON.stringify(document, null, 2)}\n`,
      )
      .pipe(Effect.mapError(failed("clip json")))
    return seconds
  })

export const clearClip = (folder: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const raw = path.join(folder, "raw")
    for (const old of [
      raw,
      path.join(folder, "frames"),
      path.join(folder, "clip.json"),
    ])
      yield* fs
        .remove(old, { recursive: true, force: true })
        .pipe(Effect.mapError(failed("clear clip")))
    for (const made of [raw, path.join(folder, "frames")])
      yield* fs
        .makeDirectory(made, { recursive: true })
        .pipe(Effect.mapError(failed("clip folder")))
    return raw
  })

export const recordClip = <E, R>(spec: ClipSpec<E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const { app } = spec
    const clip = spec.folder
    const raw = yield* clearClip(clip)
    yield* prepareFrame(app)
    yield* showCursor(app, spec.cursorAt)
    const queue = yield* Queue.unbounded<{
      readonly at: number
      readonly data: string
    }>()
    const frames: Array<RawFrame> = []
    const writer = yield* Effect.forkScoped(
      Effect.forever(
        Effect.gen(function* () {
          const frame = yield* Queue.take(queue)
          const bytes = yield* Result.match(Base64.decode(frame.data), {
            onFailure: (failure) =>
              Effect.fail(
                new AppFailed({ step: "frame", message: failure.message }),
              ),
            onSuccess: Effect.succeed,
          })
          const file = path.join(raw, frameName(frames.length))
          yield* fs
            .writeFile(file, bytes)
            .pipe(Effect.mapError(failed("frame")))
          frames.push({ at: frame.at, file })
        }),
      ),
    )
    const onFrame = (event: {
      readonly data: string
      readonly sessionId: number
      readonly metadata: { readonly timestamp?: number }
    }) => {
      Queue.offerUnsafe(queue, {
        at: event.metadata.timestamp ?? Date.now() / 1000,
        data: event.data,
      })
      app.cdp
        .send("Page.screencastFrameAck", { sessionId: event.sessionId })
        .catch(() => undefined)
    }
    app.cdp.on("Page.screencastFrame", onFrame)
    yield* attempt("start screencast", () =>
      app.cdp.send("Page.startScreencast", {
        format: "jpeg",
        quality: QUALITY,
        maxWidth: app.window.width * CLIP_SCALE,
        maxHeight: app.window.height * CLIP_SCALE,
        everyNthFrame: 1,
      }),
    )
    for (let tries = 0; tries < 100 && frames.length === 0; tries += 1)
      yield* Effect.sleep("50 millis")
    if (frames.length === 0)
      return yield* new AppFailed({
        step: "screencast",
        message: "The screencast sent no frame.",
      })
    const timeline = makeTimeline(Date.now() / 1000)
    const { now, mark } = timeline
    const markOn = (name: string, locator: Locator) =>
      rectOf(locator, name, 6000).pipe(
        Effect.flatMap((rect) => mark(name, rect)),
        Effect.catch((cause) =>
          Console.log(`dolly: no mark for ${name}: ${cause.message}`),
        ),
      )
    const moveTo = (locator: Locator, aim?: Aim, step = "move to") =>
      rectOf(locator, step).pipe(
        Effect.tap((rect) => glide(app, aimAt(rect, aim))),
      )
    const take: Take = {
      app,
      now,
      mark,
      markOn,
      moveTo: (locator, aim) => moveTo(locator, aim),
      moveToPoint: (point) => glide(app, point),
      click: (name, locator, aim) =>
        moveTo(locator, aim, `click ${name}`).pipe(
          Effect.tap((rect) => mark(name, rect)),
          Effect.tap(() => clickHere(app)),
        ),
      type: (text, delay) =>
        attempt("type", () =>
          app.page.keyboard.type(text, { delay: delay ?? 55 }),
        ),
      drag: (name, from, to, milliseconds) =>
        mark(name, {
          x: Math.min(from.x, to.x),
          y: Math.min(from.y, to.y),
          width: Math.max(1, Math.abs(to.x - from.x)),
          height: Math.max(1, Math.abs(to.y - from.y)),
        }).pipe(
          Effect.andThen(dragBetween(app, from, to, milliseconds ?? 900)),
        ),
      choose: (name, locator, value) =>
        moveTo(locator, undefined, `choose ${name}`).pipe(
          Effect.tap((rect) => mark(name, rect)),
          Effect.tap(() => pressHere(app)),
          Effect.tap(() =>
            attempt(`choose ${name}`, () => locator.selectOption(value)),
          ),
        ),
      loopFrom: timeline.loopFrom,
      loopTo: timeline.loopTo,
      offCamera: timeline.offCamera,
    }
    yield* spec.act(take)
    const endedAt = Date.now() / 1000
    yield* attempt("remove cursor", () =>
      app.page.evaluate(() =>
        document.getElementById("dolly-cursor")?.remove(),
      ),
    )
    yield* attempt("stop screencast", () => app.cdp.send("Page.stopScreencast"))
    app.cdp.off("Page.screencastFrame", onFrame)
    for (let tries = 0; tries < 100; tries += 1) {
      const pending = yield* Queue.size(queue)
      if (pending === 0) break
      yield* Effect.sleep("50 millis")
    }
    yield* Effect.sleep("200 millis")
    yield* Fiber.interrupt(writer)
    return yield* writeClip({
      folder: clip,
      name: spec.name,
      notes: spec.notes,
      window: app.window,
      scale: CLIP_SCALE,
      frames,
      endedAt,
      timeline,
    })
  })
