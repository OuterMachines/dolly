import { Console, Effect, Fiber, FileSystem, Path, Queue, Result } from "effect"
import * as Base64 from "effect/encoding/Base64"
import type { Locator } from "playwright"
import {
  AppFailed,
  TRAFFIC_LIGHTS,
  VIEWPORT,
  attempt,
  type App,
} from "@stage/app"
import type { Rect } from "@stage/capture"
import {
  aimAt,
  clickHere,
  glide,
  rectOf,
  showCursor,
  type Aim,
  type Point,
} from "@stage/cursor"

const CLIP_SCALE = 2
const CLIP_FPS = 30
const QUALITY = 92
const BACKGROUND = { r: 30, g: 30, b: 32, a: 1 }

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
  readonly loopFrom: (seconds: number) => Effect.Effect<void>
  readonly loopTo: (seconds: number) => Effect.Effect<void>
  readonly offCamera: <A, E, R>(
    effect: Effect.Effect<A, E, R>,
  ) => Effect.Effect<A, E, R>
}

interface RawFrame {
  readonly at: number
  readonly file: string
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
      ...VIEWPORT,
      deviceScaleFactor: CLIP_SCALE,
      mobile: false,
    })
    await app.cdp.send("Emulation.setScrollbarsHidden", { hidden: true })
    await app.cdp.send("Emulation.setDefaultBackgroundColorOverride", {
      color: BACKGROUND,
    })
    await app.page.evaluate((css) => {
      document.getElementById("film-clip-style")?.remove()
      const sheet = document.createElement("style")
      sheet.id = "film-clip-style"
      sheet.textContent = css
      document.head.append(sheet)
    }, CAPTURE_STYLE)
  })

const frameName = (index: number) => `${String(index).padStart(6, "0")}.jpg`

const failed = (step: string) => (cause: { readonly message: string }) =>
  new AppFailed({ step, message: cause.message })

export const recordClip = <E, R>(spec: ClipSpec<E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const { app } = spec
    const clip = spec.folder
    const raw = path.join(clip, "raw")
    const framesFolder = path.join(clip, "frames")
    for (const old of [raw, framesFolder, path.join(clip, "clip.json")])
      yield* fs
        .remove(old, { recursive: true, force: true })
        .pipe(Effect.mapError(failed("clear clip")))
    yield* fs
      .makeDirectory(raw, { recursive: true })
      .pipe(Effect.mapError(failed("clip folder")))
    yield* fs
      .makeDirectory(framesFolder, { recursive: true })
      .pipe(Effect.mapError(failed("clip folder")))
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
        maxWidth: VIEWPORT.width * CLIP_SCALE,
        maxHeight: VIEWPORT.height * CLIP_SCALE,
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
    const startedAt = Date.now() / 1000
    const cuts: Array<{ readonly start: number; end: number }> = []
    const cutBefore = (wall: number) =>
      cuts.reduce(
        (total, cut) =>
          cut.start >= wall
            ? total
            : total +
              Math.min(wall, Number.isNaN(cut.end) ? wall : cut.end) -
              cut.start,
        0,
      )
    const now = () => {
      const wall = Date.now() / 1000
      return Math.round((wall - startedAt - cutBefore(wall)) * 1000) / 1000
    }
    const events: Array<ClipEvent> = []
    const loop = { from: 0, to: Number.NaN }
    const mark = (name: string, rect: Rect) =>
      Effect.sync(() => {
        events.push({ at: now(), name, rect })
      })
    const markOn = (name: string, locator: Locator) =>
      rectOf(locator, name, 6000).pipe(
        Effect.flatMap((rect) => mark(name, rect)),
        Effect.catch((cause) =>
          Console.log(`film stage: no mark for ${name}: ${cause.message}`),
        ),
      )
    const moveTo = (locator: Locator, aim?: Aim) =>
      rectOf(locator, "aim").pipe(
        Effect.tap((rect) => glide(app, aimAt(rect, aim))),
      )
    const take: Take = {
      app,
      now,
      mark,
      markOn,
      moveTo,
      moveToPoint: (point) => glide(app, point),
      click: (name, locator, aim) =>
        moveTo(locator, aim).pipe(
          Effect.tap((rect) => mark(name, rect)),
          Effect.tap(() => clickHere(app)),
        ),
      type: (text, delay) =>
        attempt("type", () =>
          app.page.keyboard.type(text, { delay: delay ?? 55 }),
        ),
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
    yield* spec.act(take)
    const endedAt = Date.now() / 1000
    yield* attempt("remove cursor", () =>
      app.page.evaluate(() => document.getElementById("film-cursor")?.remove()),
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
    const kept = endedAt - startedAt - cutBefore(endedAt)
    const count = Math.max(1, Math.floor(kept * CLIP_FPS))
    const wallAt = (seconds: number) =>
      cuts.reduce(
        (wall, cut) => (cut.start <= wall ? wall + cut.end - cut.start : wall),
        startedAt + seconds,
      )
    const ordered = [...frames].sort((a, b) => a.at - b.at)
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
    const seconds = count / CLIP_FPS
    const clipJson = {
      window: VIEWPORT,
      scale: CLIP_SCALE,
      fps: CLIP_FPS,
      frames: count,
      trafficLights: TRAFFIC_LIGHTS,
      loop: {
        from: loop.from,
        to: Number.isNaN(loop.to) ? seconds : Math.min(loop.to, seconds),
      },
      events,
      notes: spec.notes,
    }
    yield* fs
      .writeFileString(
        path.join(clip, "clip.json"),
        `${JSON.stringify(clipJson, null, 2)}\n`,
      )
      .pipe(Effect.mapError(failed("clip json")))
    yield* Console.log(
      `film stage: clip ${spec.name}: ${count} frames, ${seconds.toFixed(1)} s, ${frames.length} screencast frames`,
    )
    const result: ClipResult = {
      name: spec.name,
      frames: count,
      seconds,
      folder: clip,
    }
    return result
  })
