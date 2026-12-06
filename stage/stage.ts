import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, FileSystem, Path, Schedule, Schema } from "effect"
import * as Base64 from "effect/encoding/Base64"
import {
  AppFailed,
  attempt,
  SCALE,
  SignIn,
  TRAFFIC_LIGHTS,
  VIEWPORT,
  chooseDark,
  launchApp,
  openSpace,
  rasterize,
  signInApp,
} from "@stage/app"
import { parseArgs, type StageArgs } from "@stage/args"
import { avatarSvg } from "@stage/avatars"
import { FILM_SPACE, SPACES } from "@stage/cast"
import {
  LANDING_HARNESSES,
  greetingFor,
  shootLanding,
  type SpaceIdentity,
} from "@stage/landing"
import { shootSpacesKeys } from "@stage/launch"
import { makeLayout, type Layout } from "@stage/layout"
import {
  firstText,
  lastText,
  makeModel,
  type HeldRequest,
  type Model,
} from "@stage/model"
import { finishRun } from "@stage/process"
import { sandboxedOnly, startEnvironment } from "@stage/setup"
import type { Scene } from "@stage/shoot"

const clock = () => {
  const startedAt = Date.now()
  return () => `${Math.round((Date.now() - startedAt) / 1000)} s`
}

const prepare = (
  layout: Layout,
  others: ReadonlyArray<string>,
  greeter?: (
    spaces: ReadonlyArray<SpaceIdentity>,
  ) => (request: HeldRequest) => string | null,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const elapsed = clock()
    yield* Console.log(`film stage: run folder ${layout.run}`)
    const environment = yield* startEnvironment(layout, others)
    const { driver, computers } = environment
    yield* sandboxedOnly(driver)
    yield* Console.log(`film stage: computers ready (${elapsed()})`)
    const signIn = yield* fs
      .readFileString(path.join(layout.root, "sign-in.json"))
      .pipe(
        Effect.flatMap(
          Schema.decodeUnknownEffect(Schema.fromJsonString(SignIn)),
        ),
        Effect.mapError(
          (cause) =>
            new AppFailed({ step: "sign-in file", message: cause.message }),
        ),
      )
    const app = yield* launchApp({ layout, signIn })
    yield* signInApp(app, signIn)
    yield* chooseDark(app)
    const logo = yield* fs
      .readFile(layout.logo)
      .pipe(
        Effect.mapError(
          (cause) => new AppFailed({ step: "logo", message: cause.message }),
        ),
      )
    const logoUrl = `data:image/png;base64,${Base64.encode(logo)}`
    for (const space of SPACES) {
      const avatar = yield* rasterize(app, avatarSvg(space.avatar, logoUrl))
      yield* driver.call({
        args: ["api", "invoke", "users.me.spaces.update"],
        input: {
          path: { spaceSlug: space.slug },
          body: {
            spaceAvatar: avatar,
            spaceColor: space.color,
            ...(space.description === null
              ? {}
              : { description: space.description }),
          },
        },
        select: "/status",
      })
    }
    yield* openSpace(app, FILM_SPACE)
    yield* Console.log(`film stage: app open (${elapsed()})`)
    const spaces = yield* driver.read(
      { args: ["api", "invoke", "spaces.list"], select: "/data/spaces" },
      Schema.Array(Schema.Struct({ id: Schema.String, slug: Schema.String })),
    )
    const model = makeModel(driver, greeter?.(spaces))
    const scene: Scene = { app, model, computers, folder: layout.takes }
    return { environment, scene }
  })

const keepFailure = (layout: Layout, scene: Scene, model: Model) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* attempt("failure screenshot", () =>
      scene.app.page.screenshot({
        path: path.join(layout.logs, "failure.png"),
      }),
    ).pipe(Effect.ignore)
    const held = yield* model.pending.pipe(Effect.orElseSucceed(() => []))
    yield* fs
      .writeFileString(
        path.join(layout.logs, "pending.json"),
        JSON.stringify(
          held.map((request) => ({
            requestId: request.requestId,
            taskId: request.taskId,
            messages: request.conversation.messages.length,
            first: firstText(request).slice(0, 300),
            last: lastText(request).slice(0, 600),
          })),
          null,
          2,
        ),
      )
      .pipe(Effect.ignore)
  })

const hold = (layout: Layout, scene: Scene) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const release = path.join(layout.run, "release")
    yield* fs
      .writeFileString(
        path.join(layout.logs, "debugger-port"),
        `${scene.app.port}\n`,
      )
      .pipe(Effect.ignore)
    yield* Console.log(
      `film stage: holding on port ${scene.app.port}; create ${release} to finish`,
    )
    yield* fs.exists(release).pipe(
      Effect.orElseSucceed(() => false),
      Effect.repeat({
        until: (found) => found,
        schedule: Schedule.spaced("2 seconds"),
      }),
    )
  })

const shootLandingTakes = (layout: Layout, args: StageArgs) =>
  Effect.gen(function* () {
    const elapsed = clock()
    const { environment, scene } = yield* prepare(
      layout,
      LANDING_HARNESSES,
      greetingFor,
    )
    yield* shootLanding({ layout, environment, scene, only: args.only }).pipe(
      Effect.tapError((error) =>
        Console.log(`film stage: failed: ${String(error)}`),
      ),
      Effect.tapError(() => keepFailure(layout, scene, scene.model)),
      Effect.tapError(() =>
        args.hold ? hold(layout, scene).pipe(Effect.ignore) : Effect.void,
      ),
    )
    yield* Console.log(`film stage: landing takes done (${elapsed()})`)
    if (args.hold) yield* hold(layout, scene)
  })

const shootLaunch = (layout: Layout, args: StageArgs) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const elapsed = clock()
    const { environment, scene } = yield* prepare(layout, [], greetingFor)
    const stage = {
      layout,
      environment,
      scene,
      conversations: new Map<string, string>(),
      approvals: new Map(),
    }
    const keys = yield* shootSpacesKeys(stage).pipe(
      Effect.tapError((error) =>
        Console.log(`film stage: failed: ${String(error)}`),
      ),
      Effect.tapError(() => keepFailure(layout, scene, scene.model)),
      Effect.tapError(() =>
        args.hold ? hold(layout, scene).pipe(Effect.ignore) : Effect.void,
      ),
    )
    const take = {
      window: VIEWPORT,
      scale: SCALE,
      trafficLights: TRAFFIC_LIGHTS,
      keys,
    }
    yield* fs
      .writeFileString(
        path.join(layout.takes, "take.json"),
        `${JSON.stringify(take, null, 2)}\n`,
      )
      .pipe(
        Effect.mapError(
          (cause) => new AppFailed({ step: "take", message: cause.message }),
        ),
      )
    yield* Console.log(
      `film stage: ${keys.length} keys in ${layout.takes} (${elapsed()})`,
    )
    if (args.hold) yield* hold(layout, scene)
  })

const removeFolder = (layout: Layout, folder: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    yield* finishRun({
      executable: "chmod",
      args: ["-R", "u+w", folder],
      cwd: layout.run,
      purpose: "desktop_development",
      launch: {},
    })
    yield* fs.remove(folder, { recursive: true, force: true })
  }).pipe(
    Effect.retry({ times: 5, schedule: Schedule.spaced("2 seconds") }),
    Effect.catch((cause) =>
      Console.log(`film stage: ${folder} was left in place: ${cause.message}`),
    ),
  )

const program = Effect.gen(function* () {
  const args = parseArgs(process.argv.slice(2))
  const layout = yield* makeLayout(args.mode)
  const shoot =
    args.mode === "landing"
      ? shootLandingTakes(layout, args)
      : shootLaunch(layout, args)
  yield* Effect.scoped(shoot).pipe(
    Effect.ensuring(removeFolder(layout, layout.root)),
    Effect.ensuring(removeFolder(layout, layout.desktopState)),
  )
})

BunRuntime.runMain(program.pipe(Effect.provide(BunServices.layer)))
