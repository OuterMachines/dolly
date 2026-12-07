import { Effect, FileSystem, Path } from "effect"
import type { StageMode } from "@stage/args"
import { filmRoot, outerCheckout } from "@stage/outer"

export interface Layout {
  readonly checkout: string
  readonly entrypoint: string
  readonly desktop: string
  readonly takes: string
  readonly run: string
  readonly root: string
  readonly units: string
  readonly logs: string
  readonly desktopState: string
  readonly logo: string
}

const RUNS = "/private/tmp/he2e/film-stage"
const LANDING_RUNS = "/private/tmp/he2e/film-landing"

export const makeLayout = (mode: StageMode) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const fs = yield* FileSystem.FileSystem
    const checkout = yield* outerCheckout
    const stamp = new Date().toISOString().replaceAll(/[:.]/gu, "-")
    const run = path.join(
      mode === "launch" ? RUNS : LANDING_RUNS,
      `run-${stamp}`,
    )
    const layout: Layout = {
      checkout,
      entrypoint: path.join(
        checkout,
        "products",
        "outer",
        "src",
        "entrypoint.ts",
      ),
      desktop: path.join(checkout, "products", "desktop"),
      takes: path.join(filmRoot(path), "takes", mode),
      run,
      root: path.join(run, "root"),
      units: path.join(run, "units"),
      logs: path.join(run, "logs"),
      desktopState: path.join(run, "desktop"),
      logo: path.join(
        checkout,
        "packages",
        "ui-react",
        "src",
        "icons",
        "outer-logo",
        "outer-logo.png",
      ),
    }
    for (const folder of [
      layout.units,
      layout.logs,
      layout.desktopState,
      layout.takes,
    ])
      yield* fs.makeDirectory(folder, { recursive: true })
    return layout
  })
