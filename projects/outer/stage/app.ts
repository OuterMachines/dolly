import { Effect, FileSystem, Path, Schema } from "effect"
import type { Page } from "playwright"
import {
  AppFailed,
  attempt,
  openElectron,
  type App,
  type AppWindow,
} from "@camera/app"
import { finishRun } from "@camera/process"
import type { Layout } from "@projects/outer/stage/layout"

export const SignIn = Schema.Struct({
  url: Schema.String,
  userId: Schema.String,
  password: Schema.String,
})
export type SignIn = typeof SignIn.Type

export const SCALE = 4
export const WINDOW: AppWindow = {
  width: 1440,
  height: 900,
  trafficLights: { x: 14, y: 13 },
  background: { r: 30, g: 30, b: 32, a: 1 },
}

const buildDesktop = (layout: Layout) =>
  finishRun({
    executable: "bun",
    args: [
      "--conditions=development",
      "node_modules/electron-vite/bin/electron-vite.js",
      "build",
    ],
    cwd: layout.desktop,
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
    const origin = new URL(signIn.url).origin
    const local = `http://localhost:${new URL(origin).port}`
    return yield* openElectron({
      executable: binary,
      args: [
        ".",
        "--use-mock-keychain",
        "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding",
        "--disable-background-timer-throttling",
      ],
      cwd: layout.desktop,
      env: {
        OUTER_DESKTOP_STATE_ROOT: state,
        OUTER_RUNTIME_ROOT: layout.root,
        OUTER_CLI_STATE_DIR: path.join(state, "cli"),
        OUTER_LOG_DIR: path.join(state, "log"),
        OUTER_COMPUTER_LOCAL_BRIDGE_SOCKET: path.join(state, "bridge.sock"),
      },
      window: WINDOW,
      page: (url) => url.startsWith(origin) || url.startsWith(local),
      logs: layout.logs,
    })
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
