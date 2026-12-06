import { Effect, FileSystem, Path, Schema, Stream } from "effect"
import { chromium, type Browser, type CDPSession, type Page } from "playwright"
import type { Layout } from "@stage/layout"
import { finishRun, spawnRun } from "@stage/process"

export class AppFailed extends Schema.TaggedError<AppFailed>()("AppFailed", {
  step: Schema.String,
  message: Schema.String,
}) {}

export const SignIn = Schema.Struct({
  url: Schema.String,
  userId: Schema.String,
  password: Schema.String,
})
export type SignIn = typeof SignIn.Type

export const VIEWPORT = { width: 1440, height: 900 }
export const SCALE = 4
export const TRAFFIC_LIGHTS = { x: 14, y: 13 }
const VIBRANCY = { r: 30, g: 30, b: 32, a: 1 }

export interface App {
  readonly page: Page
  readonly cdp: CDPSession
  readonly browser: Browser
  readonly origin: string
  readonly port: number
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

const buildDesktop = (layout: Layout) =>
  finishRun({
    executable: "bun",
    args: [
      "--conditions=development",
      "node_modules/electron-vite/bin/electron-vite.js",
      "build",
    ],
    cwd: layout.desktop,
    purpose: "desktop_development",
    launch: {},
  }).pipe(
    Effect.mapError(
      (cause) =>
        new AppFailed({ step: "build desktop", message: cause.message }),
    ),
    Effect.flatMap((finished) =>
      finished.code === 0
        ? Effect.void
        : Effect.fail(
            new AppFailed({
              step: "build desktop",
              message: `electron-vite build exited ${finished.code}.`,
            }),
          ),
    ),
  )

const electronBinary = (layout: Layout) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const electron = path.join(layout.desktop, "node_modules", "electron")
    const relative = yield* fs
      .readFileString(path.join(electron, "path.txt"))
      .pipe(
        Effect.mapError(
          (cause) =>
            new AppFailed({ step: "find electron", message: cause.message }),
        ),
      )
    return path.join(electron, "dist", relative.trim())
  })

const debuggerReady = (port: number) =>
  Effect.gen(function* () {
    for (let tries = 0; tries < 240; tries += 1) {
      const answered = yield* attempt("debugger", () =>
        fetch(`http://127.0.0.1:${port}/json/version`, {
          signal: AbortSignal.timeout(1000),
        }).then((response) => response.ok),
      ).pipe(Effect.orElseSucceed(() => false))
      if (answered) return yield* Effect.void
      yield* Effect.sleep("250 millis")
    }
    return yield* new AppFailed({
      step: "debugger",
      message: `Electron never opened its debugger on port ${port}.`,
    })
  })

const appPage = (browser: Browser, origin: string, tries: number) =>
  Effect.gen(function* () {
    const port = new URL(origin).port
    const ours = (url: string) =>
      url.startsWith(origin) || url.startsWith(`http://localhost:${port}`)
    for (let tried = 0; tried < tries; tried += 1) {
      const page = browser
        .contexts()
        .flatMap((context) => context.pages())
        .find((candidate) => ours(candidate.url()))
      if (page !== undefined) return page
      yield* Effect.sleep("250 millis")
    }
    const seen = browser
      .contexts()
      .flatMap((context) => context.pages())
      .map((page) => page.url())
    return yield* new AppFailed({
      step: "window",
      message: `No Outer window opened on ${origin}; the pages were ${seen.join(", ") || "none"}.`,
    })
  })

export interface Launch {
  readonly layout: Layout
  readonly signIn: SignIn
}

export const launchApp = (launch: Launch) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const { layout, signIn } = launch
    yield* buildDesktop(layout)
    const binary = yield* electronBinary(layout)
    const state = layout.desktopState
    yield* fs
      .writeFileString(
        path.join(state, "settings.json"),
        JSON.stringify({
          menuBarBackgroundModeEnabled: false,
          automaticUpdatesEnabled: false,
        }),
      )
      .pipe(
        Effect.mapError(
          (cause) =>
            new AppFailed({ step: "desktop settings", message: cause.message }),
        ),
      )
    const port = yield* freePort
    const handle = yield* spawnRun({
      executable: binary,
      args: [
        ".",
        `--remote-debugging-port=${port}`,
        "--use-mock-keychain",
        "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding",
        "--disable-background-timer-throttling",
      ],
      cwd: layout.desktop,
      purpose: "desktop_development",
      launch: {
        OUTER_DESKTOP_STATE_ROOT: state,
        OUTER_RUNTIME_ROOT: layout.root,
        OUTER_CLI_STATE_DIR: path.join(state, "cli"),
        OUTER_LOG_DIR: path.join(state, "log"),
        OUTER_COMPUTER_LOCAL_BRIDGE_SOCKET: path.join(state, "bridge.sock"),
      },
    }).pipe(
      Effect.mapError(
        (cause) =>
          new AppFailed({ step: "launch electron", message: cause.message }),
      ),
    )
    yield* Effect.forkScoped(
      handle.all.pipe(
        Stream.run(fs.sink(path.join(layout.logs, "electron.log"))),
        Effect.ignore,
      ),
    )
    yield* fs
      .writeFileString(
        path.join(layout.logs, "electron.pid"),
        `${handle.pid}\n`,
      )
      .pipe(Effect.ignore)
    yield* debuggerReady(port)
    const origin = new URL(signIn.url).origin
    const connect = attempt("connect", () =>
      chromium.connectOverCDP(`http://127.0.0.1:${port}`),
    ).pipe(
      Effect.flatMap((browser) =>
        appPage(browser, origin, 60).pipe(
          Effect.map((page) => ({ browser, page })),
        ),
      ),
    )
    const { browser, page } = yield* connect.pipe(Effect.retry({ times: 3 }))
    const cdp = yield* attempt("cdp", () => page.context().newCDPSession(page))
    yield* attempt("viewport", async () => {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        ...VIEWPORT,
        deviceScaleFactor: 1,
        mobile: false,
      })
      await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true })
      await cdp.send("Emulation.setScrollbarsHidden", { hidden: true })
      await cdp.send("Emulation.setDefaultBackgroundColorOverride", {
        color: VIBRANCY,
      })
    })
    const app: App = { page, cdp, browser, origin, port }
    return app
  })

export const signInApp = (app: App, signIn: SignIn) =>
  attempt("sign in", async () => {
    const { page } = app
    await page.waitForLoadState("domcontentloaded")
    const signedOut = await page
      .getByText("Sign in", { exact: true })
      .first()
      .waitFor({ timeout: 30000 })
      .then(() => true)
      .catch(() => false)
    if (!signedOut) return
    await page.getByText("Sign in", { exact: true }).first().click()
    await page.locator("input[name=username]").waitFor({ timeout: 15000 })
    await page.fill("input[name=username]", signIn.userId)
    await page.fill("input[name=password]", signIn.password)
    await page.keyboard.press("Enter")
    await page.locator("[aria-label=Settings]").waitFor({ timeout: 30000 })
  })

export const chooseDark = (app: App) =>
  attempt("dark appearance", async () => {
    const { page } = app
    await page.evaluate(() => {
      globalThis.location.hash = "#/settings?section=appearance"
    })
    const dark = page.locator("[role=radio][aria-label=Dark]")
    await dark.waitFor({ timeout: 15000 })
    await dark.click()
    await page.waitForFunction(
      () =>
        document.documentElement.getAttribute("data-outer-theme-appearance") ===
        "dark",
    )
  })

export const rasterize = (app: App, svg: string) =>
  attempt("rasterize avatar", () =>
    app.page.evaluate(async (source) => {
      const image = new Image()
      image.src = `data:image/svg+xml;base64,${btoa(source)}`
      await image.decode()
      const canvas = document.createElement("canvas")
      canvas.width = 256
      canvas.height = 256
      canvas.getContext("2d")?.drawImage(image, 0, 0, 256, 256)
      return canvas.toDataURL("image/png")
    }, svg),
  )

export const openSpace = (app: App, slug: string) =>
  attempt("open space", async () => {
    const { page } = app
    await page.evaluate((target) => {
      globalThis.location.hash = `#/spaces/${target}`
    }, slug)
    await page
      .locator("textarea[data-outer-prompt-input]")
      .first()
      .waitFor({ timeout: 20000 })
  })

const composer = (page: Page) =>
  page
    .locator("textarea[data-outer-prompt-input][aria-label^='Message']")
    .first()

export const say = (app: App, text: string) =>
  attempt("send", async () => {
    const box = composer(app.page)
    await box.click()
    await box.fill(text)
    await app.page.keyboard.press("Enter")
    await app.page
      .getByText(text, { exact: true })
      .first()
      .waitFor({ timeout: 20000 })
  })

export const typeInto = (app: App, text: string) =>
  attempt("type", async () => {
    const box = composer(app.page)
    await box.click()
    await box.fill(text)
  })

export const waitForText = (app: App, text: string) =>
  attempt(`wait for ${text}`, () =>
    app.page
      .getByText(text, { exact: true })
      .first()
      .waitFor({ timeout: 60000 }),
  )

export const openPanelTask = (app: App, title: string) =>
  attempt("open panel task", async () => {
    const { page } = app
    const row = page
      .locator("button, [role=button]")
      .filter({ hasText: title })
      .filter({ visible: true })
    const boxes = await row.evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().x),
    )
    const index = boxes.findIndex((x) => x > 1000)
    await row.nth(Math.max(index, 0)).click()
    await page
      .getByText("Steer task")
      .first()
      .waitFor({ timeout: 20000 })
      .catch(() => undefined)
  })

export const settle = (app: App) =>
  attempt("settle", async () => {
    const { page } = app
    await page.mouse.move(720, 2)
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise((resolve) => setTimeout(resolve, 900))
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      )
    })
  })
