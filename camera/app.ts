import { Effect, FileSystem, Path, Schema, Stream } from "effect"
import { chromium, type Browser, type CDPSession, type Page } from "playwright"
import { chromiumExecutable } from "@camera/chromium"
import { spawnRun, type Run } from "@camera/process"

export class AppFailed extends Schema.TaggedError<AppFailed>()("AppFailed", {
  step: Schema.String,
  message: Schema.String,
}) {}

export interface Point {
  readonly x: number
  readonly y: number
}

export interface Colour {
  readonly r: number
  readonly g: number
  readonly b: number
  readonly a: number
}

export interface AppWindow {
  readonly width: number
  readonly height: number
  readonly trafficLights?: Point
  readonly background?: Colour
}

export interface App {
  readonly page: Page
  readonly cdp: CDPSession
  readonly browser: Browser
  readonly window: AppWindow
  readonly port: number | undefined
}

export const attempt = <A>(step: string, run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) =>
      new AppFailed({
        step,
        message: cause instanceof Error ? cause.message : String(cause),
      }),
  })

const failed = (step: string) => (cause: { readonly message: string }) =>
  new AppFailed({ step, message: cause.message })

const size = (window: AppWindow) => ({
  width: window.width,
  height: window.height,
})

const frame = (
  browser: Browser,
  page: Page,
  window: AppWindow,
  port: number | undefined,
) =>
  Effect.gen(function* () {
    const cdp = yield* attempt("cdp", () => page.context().newCDPSession(page))
    yield* attempt("window", async () => {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        ...size(window),
        deviceScaleFactor: 1,
        mobile: false,
      })
      await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true })
      await cdp.send("Emulation.setScrollbarsHidden", { hidden: true })
      if (window.background !== undefined)
        await cdp.send("Emulation.setDefaultBackgroundColorOverride", {
          color: window.background,
        })
    })
    const app: App = { page, cdp, browser, window, port }
    return app
  })

const freePort = Effect.sync(() => {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response(""),
  })
  const port = server.port ?? 0
  void server.stop(true)
  return port
})

const answers = (url: string, step: string, tries: number) =>
  Effect.gen(function* () {
    for (let tried = 0; tried < tries; tried += 1) {
      const answered = yield* attempt(step, () =>
        fetch(url, { signal: AbortSignal.timeout(1000) }).then(
          (response) => response.ok,
        ),
      ).pipe(Effect.orElseSucceed(() => false))
      if (answered) return yield* Effect.void
      yield* Effect.sleep("250 millis")
    }
    return yield* new AppFailed({
      step,
      message: `${url} did not answer within ${Math.round(tries / 4)} seconds.`,
    })
  })

const findPage = (
  browser: Browser,
  matches: (url: string) => boolean,
  tries: number,
) =>
  Effect.gen(function* () {
    for (let tried = 0; tried < tries; tried += 1) {
      const page = browser
        .contexts()
        .flatMap((context) => context.pages())
        .find((candidate) => matches(candidate.url()))
      if (page !== undefined) return page
      yield* Effect.sleep("250 millis")
    }
    const seen = browser
      .contexts()
      .flatMap((context) => context.pages())
      .map((page) => page.url())
    return yield* new AppFailed({
      step: "window",
      message: `No window of the app opened; the pages were ${seen.join(", ") || "none"}.`,
    })
  })

const keepOutput = (
  handle: { readonly all: Stream.Stream<Uint8Array, unknown> },
  log: string | undefined,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* Effect.forkScoped(
      (log === undefined
        ? Stream.runDrain(handle.all)
        : handle.all.pipe(Stream.run(fs.sink(log)))
      ).pipe(Effect.ignore),
    )
  })

export interface Attach {
  readonly endpoint: string
  readonly page: (url: string) => boolean
  readonly window: AppWindow
}

const connect = (attach: Attach, port: number | undefined) =>
  attempt("connect", () => chromium.connectOverCDP(attach.endpoint)).pipe(
    Effect.flatMap((browser) =>
      findPage(browser, attach.page, 60).pipe(
        Effect.map((page) => ({ browser, page })),
      ),
    ),
    Effect.retry({ times: 3 }),
    Effect.flatMap(({ browser, page }) =>
      frame(browser, page, attach.window, port),
    ),
  )

export const attachTo = (attach: Attach) => connect(attach, undefined)

export interface ElectronApp extends Run {
  readonly window: AppWindow
  readonly page: (url: string) => boolean
  readonly logs?: string
}

export const openElectron = (electron: ElectronApp) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const port = yield* freePort
    const handle = yield* spawnRun({
      ...electron,
      args: [...electron.args, `--remote-debugging-port=${port}`],
    }).pipe(Effect.mapError(failed("launch")))
    const logs = electron.logs
    yield* keepOutput(
      handle,
      logs === undefined ? undefined : path.join(logs, "app.log"),
    )
    if (logs !== undefined)
      yield* fs
        .writeFileString(path.join(logs, "app.pid"), `${handle.pid}\n`)
        .pipe(Effect.ignore)
    const quit = handle.exitCode.pipe(
      Effect.mapError(failed("launch")),
      Effect.flatMap((code) =>
        Effect.fail(
          new AppFailed({
            step: "launch",
            message: `The app quit (exit ${Number(code)}) before its debugger opened. If it is already running, quit it first: an app that allows one copy at a time hands over to the running one and quits.`,
          }),
        ),
      ),
    )
    const debuggerOpen = answers(
      `http://127.0.0.1:${port}/json/version`,
      "debugger",
      240,
    ).pipe(
      Effect.mapError(
        () =>
          new AppFailed({
            step: "debugger",
            message: `The app is running but opened no debugger on port ${port} within 60 seconds: it may refuse --remote-debugging-port.`,
          }),
      ),
    )
    yield* Effect.raceFirst(debuggerOpen, quit)
    return yield* connect(
      {
        endpoint: `http://127.0.0.1:${port}`,
        page: electron.page,
        window: electron.window,
      },
      port,
    )
  })

export interface Serve extends Run {
  readonly logs?: string
}

export interface WebApp {
  readonly url: string
  readonly window: AppWindow
  readonly serve?: Serve
}

const GPU_ARGS = ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]

export const openWeb = (web: WebApp) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const serve = web.serve
    if (serve !== undefined) {
      const handle = yield* spawnRun(serve).pipe(
        Effect.mapError(failed("serve")),
      )
      yield* keepOutput(
        handle,
        serve.logs === undefined
          ? undefined
          : path.join(serve.logs, "server.log"),
      )
      yield* answers(web.url, "serve", 240)
    }
    const executablePath = yield* chromiumExecutable.pipe(
      Effect.mapError(failed("chromium")),
    )
    const browser = yield* Effect.acquireRelease(
      attempt("chromium", () =>
        chromium.launch({ executablePath, args: GPU_ARGS }),
      ),
      (launched) => Effect.promise(() => launched.close()),
    )
    const page = yield* attempt("page", () =>
      browser.newPage({ viewport: size(web.window) }),
    )
    yield* attempt("open", () => page.goto(web.url))
    return yield* frame(browser, page, web.window, undefined)
  })

export const scaleTo = (app: App, scale: number) =>
  attempt("scale", () =>
    app.cdp.send("Emulation.setDeviceMetricsOverride", {
      ...size(app.window),
      deviceScaleFactor: scale,
      mobile: false,
    }),
  )

export const settle = (app: App) =>
  attempt("settle", async () => {
    const { page } = app
    await page.mouse.move(Math.round(app.window.width / 2), 2)
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise((resolve) => setTimeout(resolve, 900))
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      )
    })
  })
