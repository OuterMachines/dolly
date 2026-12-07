import { Effect, FileSystem, Path, Schema } from "effect"
import { projectFrom } from "@/film/project"
import type { Production } from "@camera/shoot"

export class ProjectMissing extends Schema.TaggedError<ProjectMissing>()(
  "ProjectMissing",
  { message: Schema.String },
) {}

const dollyRoot = (path: Path.Path) => path.resolve(import.meta.dir, "..")

export const projectFolder = (id: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    return path.join(dollyRoot(path), "projects", id)
  })

const projectIds = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const root = path.join(dollyRoot(path), "projects")
  const entries = yield* fs
    .readDirectory(root)
    .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []))
  const ids: Array<string> = []
  for (const entry of [...entries].sort())
    if (
      yield* fs
        .exists(path.join(root, entry, "films.ts"))
        .pipe(Effect.orElseSucceed(() => false))
    )
      ids.push(entry)
  return ids
})

const load = (file: string) =>
  Effect.tryPromise({
    try: (): Promise<unknown> => import(file),
    catch: (cause) =>
      new ProjectMissing({
        message: `${file} could not be loaded: ${String(cause)}`,
      }),
  })

export const openProject = (id: string | undefined) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const ids = yield* projectIds
    if (id === undefined || !ids.includes(id))
      return yield* new ProjectMissing({
        message: `${id === undefined ? "Name a project" : `There is no project ${id}`}: the projects are ${ids.join(", ") || "none yet"}.`,
      })
    const project = projectFrom(
      id,
      yield* load(path.join(yield* projectFolder(id), "films.ts")),
    )
    if (project === undefined)
      return yield* new ProjectMissing({
        message: `projects/${id}/films.ts must export default defineFilms({ app, films }).`,
      })
    return project
  })

const isProduction = (value: unknown): value is Production =>
  typeof value === "object" &&
  value !== null &&
  "takes" in value &&
  typeof value.takes === "object" &&
  value.takes !== null

export const openProduction = (id: string) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const module = yield* load(path.join(yield* projectFolder(id), "shoot.ts"))
    const production =
      typeof module === "object" && module !== null && "default" in module
        ? module.default
        : undefined
    if (!isProduction(production))
      return yield* new ProjectMissing({
        message: `projects/${id}/shoot.ts must export default defineShoot({ takes }).`,
      })
    return production
  })
