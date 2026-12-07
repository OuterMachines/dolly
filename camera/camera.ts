import { resolve } from "node:path"
import { Effect, type Context } from "effect"
import type { Locator } from "playwright"
import {
  AppFailed,
  attachTo,
  openElectron,
  openWeb,
  scaleTo,
  type App,
  type AppWindow,
  type Point,
  type Serve,
} from "@camera/app"
import { recordClip, type ClipResult, type Take } from "@camera/clip"
import type { Aim } from "@camera/cursor"
import { importClip } from "@camera/import"
import {
  isMacApp,
  macStill,
  openMac,
  openScreen,
  recordMac,
  recordMacClip,
  type MacApp,
  type MacClip,
  type MacStill,
} from "@camera/mac"
import type { ShootContext, ShootServices } from "@camera/shoot"
import {
  still,
  writeTake,
  type Key,
  type Rect,
  type Still,
} from "@camera/still"

const WINDOW: AppWindow = { width: 1280, height: 800 }
const STILL_SCALE = 3

export interface Electron {
  readonly executable: string
  readonly args?: ReadonlyArray<string>
  readonly cwd?: string
  readonly env?: Readonly<Record<string, string>>
  readonly window?: AppWindow
  readonly page?: (url: string) => boolean
  readonly scale?: number
}

export interface Web {
  readonly url: string
  readonly serve?: Serve
  readonly window?: AppWindow
  readonly scale?: number
}

export interface Attach {
  readonly endpoint: string
  readonly page?: (url: string) => boolean
  readonly window?: AppWindow
  readonly scale?: number
}

export interface Mac {
  readonly app: string
  readonly args?: ReadonlyArray<string>
  readonly window?: { readonly width: number; readonly height: number }
  readonly quit?: boolean
}

export interface Recording {
  readonly seconds?: number
  readonly notes?: string
}

export interface ImportedClip {
  readonly file: string
  readonly scale?: number
  readonly notes?: string
}

export interface ClipTake {
  readonly app: App
  readonly now: () => number
  readonly wait: (milliseconds: number) => Promise<void>
  readonly moveTo: (locator: Locator, aim?: Aim) => Promise<Rect>
  readonly moveToPoint: (point: Point) => Promise<void>
  readonly click: (name: string, locator: Locator, aim?: Aim) => Promise<Rect>
  readonly type: (text: string, delay?: number) => Promise<void>
  readonly drag: (
    name: string,
    from: Point,
    to: Point,
    milliseconds?: number,
  ) => Promise<void>
  readonly choose: (
    name: string,
    locator: Locator,
    value: string,
  ) => Promise<Rect>
  readonly mark: (name: string, rect: Rect) => void
  readonly markOn: (name: string, locator: Locator) => Promise<void>
  readonly loopFrom: (seconds: number) => void
  readonly loopTo: (seconds: number) => void
  readonly offCamera: <A>(run: () => Promise<A>) => Promise<A>
}

export interface Clip {
  readonly act: (take: ClipTake) => Promise<void>
  readonly cursorAt?: Point
  readonly notes?: string
}

export interface Camera extends ShootContext {
  readonly openElectron: (electron: Electron) => Promise<App>
  readonly openWeb: (web: Web) => Promise<App>
  readonly attachTo: (attach: Attach) => Promise<App>
  readonly openMac: (mac: Mac) => Promise<MacApp>
  readonly screen: () => Promise<MacApp>
  readonly record: (app: MacApp, recording?: Recording) => Promise<ClipResult>
  readonly importClip: (clip: ImportedClip) => Promise<ClipResult>
  readonly still: {
    (app: App, still: Still): Promise<Key>
    (app: MacApp, still: MacStill): Promise<Key>
  }
  readonly clip: {
    (app: App, clip: Clip): Promise<ClipResult>
    (app: MacApp, clip: MacClip): Promise<ClipResult>
  }
}

const appPage = (url: string) => !url.startsWith("devtools://")

const asFailure = (step: string) => (cause: unknown) =>
  cause instanceof AppFailed
    ? cause
    : new AppFailed({
        step,
        message: cause instanceof Error ? cause.message : String(cause),
      })

const fromPromise = <A>(step: string, run: () => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: asFailure(step) })

const centreOf = (window: AppWindow): Point => ({
  x: Math.round(window.width / 2),
  y: Math.round(window.height / 2),
})

export const runTake = (
  shot: Effect.Effect<unknown, unknown, ShootServices> | Promise<unknown>,
) => (Effect.isEffect(shot) ? shot : fromPromise("take", () => shot))

export const makeCamera = (
  services: Context.Context<ShootServices>,
  context: ShootContext,
) => {
  const run = Effect.runPromiseWith(services)
  const scales = new WeakMap<App | MacApp, number>()
  const keys: Array<Key> = []
  const shotFrom: Array<App | MacApp> = []
  const opened = (scale: number | undefined) => (app: App) => {
    scales.set(app, scale ?? STILL_SCALE)
    return app
  }
  const clipTake = (take: Take): ClipTake => ({
    app: take.app,
    now: take.now,
    wait: (milliseconds) => Bun.sleep(milliseconds),
    moveTo: (locator, aim) => run(take.moveTo(locator, aim)),
    moveToPoint: (point) => run(take.moveToPoint(point)),
    click: (name, locator, aim) => run(take.click(name, locator, aim)),
    type: (text, delay) => run(take.type(text, delay)),
    drag: (name, from, to, milliseconds) =>
      run(take.drag(name, from, to, milliseconds)),
    choose: (name, locator, value) => run(take.choose(name, locator, value)),
    mark: (name, rect) => Effect.runSync(take.mark(name, rect)),
    markOn: (name, locator) => run(take.markOn(name, locator)),
    loopFrom: (seconds) => Effect.runSync(take.loopFrom(seconds)),
    loopTo: (seconds) => Effect.runSync(take.loopTo(seconds)),
    offCamera: (go) => run(take.offCamera(fromPromise("off camera", go))),
  })
  const camera: Camera = {
    ...context,
    openElectron: (electron) =>
      run(
        openElectron({
          executable: electron.executable,
          args: electron.args ?? [],
          cwd: electron.cwd ?? context.project,
          ...(electron.env === undefined ? {} : { env: electron.env }),
          window: electron.window ?? WINDOW,
          page: electron.page ?? appPage,
        }),
      ).then(opened(electron.scale)),
    openWeb: (web) =>
      run(
        openWeb({
          url: web.url,
          window: web.window ?? WINDOW,
          ...(web.serve === undefined ? {} : { serve: web.serve }),
        }),
      ).then(opened(web.scale)),
    attachTo: (attach) =>
      run(
        attachTo({
          endpoint: attach.endpoint,
          page: attach.page ?? appPage,
          window: attach.window ?? WINDOW,
        }),
      ).then(opened(attach.scale)),
    openMac: (mac) =>
      run(
        openMac({
          app: mac.app,
          args: mac.args ?? [],
          window: mac.window ?? WINDOW,
          quit: mac.quit ?? true,
        }),
      ).then((app) => {
        scales.set(app, app.scale)
        return app
      }),
    screen: () =>
      run(openScreen).then((app) => {
        scales.set(app, app.scale)
        return app
      }),
    record: (app, recording) =>
      run(
        recordMac({
          app,
          folder: context.folder,
          name: context.take,
          notes: recording?.notes ?? "",
          seconds: recording?.seconds,
        }),
      ),
    importClip: (clip) =>
      run(
        importClip({
          file: resolve(context.project, clip.file),
          folder: context.folder,
          name: context.take,
          notes: clip.notes ?? "",
          scale: clip.scale ?? 2,
        }),
      ),
    still: (app: App | MacApp, spec: Still | MacStill) =>
      keys.some((key) => key.id === spec.id)
        ? Promise.reject(
            new AppFailed({
              step: `still ${spec.id}`,
              message: `This take already has a still named ${spec.id}.`,
            }),
          )
        : run(
            isMacApp(app)
              ? macStill(app, context.folder, spec as MacStill)
              : scaleTo(app, scales.get(app) ?? STILL_SCALE).pipe(
                  Effect.andThen(still(app, context.folder, spec as Still)),
                ),
          ).then((key) => {
            keys.push(key)
            shotFrom.push(app)
            return key
          }),
    clip: (app: App | MacApp, clip: Clip | MacClip) =>
      run(
        isMacApp(app)
          ? recordMacClip({
              app,
              folder: context.folder,
              name: context.take,
              notes: clip.notes ?? "",
              cursorAt: clip.cursorAt ?? centreOf(app.window),
              act: (clip as MacClip).act,
            })
          : recordClip({
              app,
              folder: context.folder,
              name: context.take,
              notes: clip.notes ?? "",
              cursorAt: clip.cursorAt ?? centreOf(app.window),
              act: (take) =>
                fromPromise("act", () => (clip as Clip).act(clipTake(take))),
            }),
      ),
  }
  const finish = Effect.suspend(() => {
    const app = shotFrom.at(-1)
    return app === undefined
      ? Effect.void
      : writeTake(
          app.window,
          context.folder,
          scales.get(app) ?? STILL_SCALE,
          keys,
        )
  })
  return { camera, finish }
}
