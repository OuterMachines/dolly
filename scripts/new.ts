import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, FileSystem, Path, Schema } from "effect"
import { exitOnFailure } from "@camera/failure"
import { finishRun } from "@camera/process"
import { projectFolder } from "@camera/project"

class NewFailed extends Schema.TaggedError<NewFailed>()("NewFailed", {
  message: Schema.String,
}) {}

const USAGE =
  "Make a project with bun run new <name> <app>, where <app> is a built app (a .app, Electron or native Mac) or the folder of an Electron app's package.json."

const PackageJson = Schema.Struct({
  name: Schema.optional(Schema.String),
  productName: Schema.optional(Schema.String),
  main: Schema.optional(Schema.String),
  dependencies: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  devDependencies: Schema.optional(Schema.Record(Schema.String, Schema.String)),
})

interface Found {
  readonly mac: boolean
  readonly name: string
  readonly executable: string
  readonly args: ReadonlyArray<string>
  readonly cwd: string | undefined
  readonly warnings: ReadonlyArray<string>
}

const exists = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    return yield* fs.exists(file).pipe(Effect.orElseSucceed(() => false))
  })

const plistValue = (file: string, key: string) =>
  finishRun({
    executable: "/usr/bin/plutil",
    args: ["-extract", key, "raw", "-o", "-", file],
    cwd: "/",
  }).pipe(
    Effect.map((finished) =>
      finished.code === 0 ? finished.stdout.trim() : "",
    ),
    Effect.orElseSucceed(() => ""),
  )

const fromBundle = (bundle: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const contents = path.join(bundle, "Contents")
    const info = path.join(contents, "Info.plist")
    const executable = yield* plistValue(info, "CFBundleExecutable")
    if (executable === "")
      return yield* new NewFailed({
        message: `${bundle} names no executable in its Info.plist.`,
      })
    const name =
      (yield* plistValue(info, "CFBundleDisplayName")) ||
      (yield* plistValue(info, "CFBundleName")) ||
      path.basename(bundle, ".app")
    const electron = yield* exists(
      path.join(contents, "Frameworks", "Electron Framework.framework"),
    )
    const found: Found = {
      mac: !electron,
      name,
      executable: electron ? path.join(contents, "MacOS", executable) : bundle,
      args: [],
      cwd: undefined,
      warnings: [],
    }
    return found
  })

const fromSource = (folder: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const manifest = path.join(folder, "package.json")
    const text = yield* fs
      .readFileString(manifest)
      .pipe(
        Effect.mapError(
          (cause) =>
            new NewFailed({ message: `${manifest}: ${cause.message}` }),
        ),
      )
    const app = yield* Schema.decodeUnknownEffect(
      Schema.fromJsonString(PackageJson),
    )(text).pipe(
      Effect.mapError(
        () =>
          new NewFailed({
            message: `${manifest} is not a package file Dolly can read.`,
          }),
      ),
    )
    if (
      app.dependencies?.electron === undefined &&
      app.devDependencies?.electron === undefined
    )
      return yield* new NewFailed({
        message: `${folder} is not an Electron app: its package.json does not depend on electron. Dolly films Electron apps.`,
      })
    const electron = yield* Effect.try({
      try: () => path.dirname(Bun.resolveSync("electron/package.json", folder)),
      catch: () =>
        new NewFailed({
          message: `Electron is not installed for ${folder}: install the app's packages first.`,
        }),
    })
    const binary = yield* fs
      .readFileString(path.join(electron, "path.txt"))
      .pipe(
        Effect.mapError(
          () =>
            new NewFailed({
              message: `Electron's own app is not downloaded into ${electron}: install the app's packages again.`,
            }),
        ),
      )
    const main = path.join(folder, app.main ?? "index.js")
    const found: Found = {
      mac: false,
      name: app.productName ?? app.name ?? path.basename(folder),
      executable: path.join(electron, "dist", binary.trim()),
      args: ["."],
      cwd: folder,
      warnings: (yield* exists(main))
        ? []
        : [
            `${path.relative(folder, main)}, the app's main file, is not there yet: build the app before shooting it.`,
          ],
    }
    return found
  })

const shootSource = (found: Found) => {
  const lines = [
    `  ${found.mac ? "app" : "executable"}: ${JSON.stringify(found.executable)},`,
    ...(found.args.length > 0
      ? [`  args: ${JSON.stringify(found.args)},`]
      : []),
    ...(found.cwd === undefined
      ? []
      : [`  cwd: ${JSON.stringify(found.cwd)},`]),
    "  window: { width: 1280, height: 800 },",
  ]
  return `import { defineShoot } from "@camera/shoot"

const APP = {
${lines.join("\n")}
}

export default defineShoot({
  takes: {
    tour: async (camera) => {
      const app = await camera.${found.mac ? "openMac" : "openElectron"}(APP)
      await camera.clip(app, {
        notes: ${JSON.stringify(`${found.name} as it opens, with the cursor passing over it.`)},
        act: async (take) => {
          const at = (fx: number, fy: number) => ({
            x: Math.round(app.window.width * fx),
            y: Math.round(app.window.height * fy),
          })
          await take.wait(1000)
          await take.moveToPoint(at(0.31, 0.33))
          await take.wait(500)
          await take.moveToPoint(at(0.7, 0.43))
          await take.wait(500)
          await take.moveToPoint(at(0.48, 0.7))
          await take.wait(500)
          await take.moveToPoint(at(0.5, 0.5))
          await take.wait(1000)
        },
      })
    },
  },
})
`
}

const filmsSource = (id: string, found: Found) => {
  const title = JSON.stringify(`${found.name}, looped`)
  return `import { loopFilm } from "@/film/loop"
import { defineFilms } from "@/film/project"

export default defineFilms({
  app: ${JSON.stringify(found.name)},
  films: [
    {
      id: "loop",
      title: ${title},
      take: "tour",
      loop: { flat: false, file: ${JSON.stringify(`${id}-loop`)} },
      make: loopFilm("loop", {
        title: ${title},
        output: { width: 1920, height: 1080 },
        target: [640, 400],
        distance: 2.8,
        elevation: 60,
        azimuth: -14,
        roll: -3,
        focal: 50,
        aperture: 0.8,
        crossfade: 0.6,
        flat: false,
      }),
    },
  ],
})
`
}

const nextSteps = (steps: ReadonlyArray<readonly [string, string]>) => {
  const width = Math.max(...steps.map(([command]) => command.length)) + 3
  return steps.map(([command, does]) => `  ${command.padEnd(width)}${does}`)
}

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const [id, target] = process.argv.slice(2)
  if (id === undefined || target === undefined)
    return yield* new NewFailed({ message: USAGE })
  if (!/^[a-z0-9-]+$/u.test(id))
    return yield* new NewFailed({
      message: `A project's name is lowercase letters, digits and dashes, as in my-app; ${id} is not.`,
    })
  const folder = yield* projectFolder(id)
  if (yield* exists(folder))
    return yield* new NewFailed({ message: `projects/${id} already exists.` })
  const app = path.resolve(target)
  const info = yield* fs
    .stat(app)
    .pipe(
      Effect.mapError(
        () => new NewFailed({ message: `There is nothing at ${app}.` }),
      ),
    )
  const found =
    info.type === "Directory" && app.endsWith(".app")
      ? yield* fromBundle(app)
      : info.type === "Directory" &&
          (yield* exists(path.join(app, "package.json")))
        ? yield* fromSource(app)
        : yield* new NewFailed({
            message: `${app} is neither an app nor an Electron app's folder. ${USAGE}`,
          })
  const shoot = path.join(folder, "shoot.ts")
  const films = path.join(folder, "films.ts")
  const write = (file: string, text: string) =>
    fs
      .writeFileString(file, text)
      .pipe(
        Effect.mapError(
          (cause) => new NewFailed({ message: `${file}: ${cause.message}` }),
        ),
      )
  yield* fs
    .makeDirectory(folder, { recursive: true })
    .pipe(
      Effect.mapError(
        (cause) => new NewFailed({ message: `${folder}: ${cause.message}` }),
      ),
    )
  yield* write(shoot, shootSource(found))
  yield* write(films, filmsSource(id, found))
  const root = path.dirname(path.dirname(folder))
  yield* finishRun({
    executable: path.join(root, "node_modules", ".bin", "oxfmt"),
    args: [shoot, films],
    cwd: root,
  }).pipe(Effect.ignore)
  yield* Console.log(
    [
      `dolly: made projects/${id} for ${found.name}, which opens ${found.executable}`,
      ...found.warnings.map((warning) => `dolly: ${warning}`),
      "",
      ...nextSteps([
        [`bun run shoot ${id}`, `opens ${found.name} and records its tour`],
        [
          "bun run studio",
          `shows the loop: pick ${id}, or open ?project=${id}`,
        ],
        [`bun run render ${id} loop`, `writes it into projects/${id}/renders`],
      ]),
      "",
      `The tour only moves the cursor: edit projects/${id}/shoot.ts to drive the app.`,
    ].join("\n"),
  )
})

BunRuntime.runMain(
  exitOnFailure(program).pipe(Effect.provide(BunServices.layer)),
)
