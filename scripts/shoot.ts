import { BunRuntime, BunServices } from "@effect/platform-bun"
import { Console, Effect, FileSystem, Path } from "effect"
import { makeCamera, runTake } from "@camera/camera"
import {
  openProduction,
  openProject,
  projectFolder,
  ProjectMissing,
} from "@camera/project"
import type { ShootServices } from "@camera/shoot"
import { exitOnFailure } from "@camera/failure"

const valueOf = (args: ReadonlyArray<string>, name: string) => {
  const at = args.indexOf(`--${name}`)
  if (at >= 0) return args[at + 1] ?? null
  const inline = args.find((arg) => arg.startsWith(`--${name}=`))
  return inline === undefined ? null : inline.slice(name.length + 3)
}

const positionals = (args: ReadonlyArray<string>) =>
  args.filter(
    (arg, index) => !arg.startsWith("--") && args[index - 1] !== "--only",
  )

const program = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const args = process.argv.slice(2)
  const [id, ...named] = positionals(args)
  const project = yield* openProject(id)
  const production = yield* openProduction(project.id)
  const takes = Object.keys(production.takes)
  const wanted = named.length === 0 ? takes : named
  const unknown = wanted.filter((name) => !takes.includes(name))
  if (unknown.length > 0)
    return yield* new ProjectMissing({
      message: `${project.id} has no take ${unknown.join(", ")}: its takes are ${takes.join(", ")}.`,
    })
  const only = valueOf(args, "only")
  const folder = yield* projectFolder(project.id)
  for (const name of wanted) {
    const shoot = production.takes[name]
    if (shoot === undefined) continue
    const takeFolder = path.join(folder, "takes", name)
    yield* fs.makeDirectory(takeFolder, { recursive: true })
    const started = Date.now()
    yield* Console.log(`dolly: shooting ${project.id} ${name}`)
    yield* Effect.scoped(
      Effect.gen(function* () {
        const services = yield* Effect.context<ShootServices>()
        const { camera, finish } = makeCamera(services, {
          project: folder,
          take: name,
          folder: takeFolder,
          only:
            only === null
              ? null
              : only
                  .split(",")
                  .map((shot) => shot.trim())
                  .filter((shot) => shot.length > 0),
          hold: args.includes("--hold"),
        })
        yield* runTake(shoot(camera))
        yield* finish
      }),
    )
    yield* Console.log(
      `dolly: ${project.id} ${name} shot in ${Math.round((Date.now() - started) / 1000)} s, in ${takeFolder}`,
    )
  }
})

BunRuntime.runMain(
  exitOnFailure(program).pipe(Effect.provide(BunServices.layer)),
)
