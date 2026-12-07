import type { Effect, FileSystem, Path, Scope } from "effect"
import type { ChildProcessSpawner } from "effect/process"
import type { Camera } from "@camera/camera"

export type { Camera, ClipTake } from "@camera/camera"
export type { MacApp, MacClipTake, MacElement } from "@camera/mac"

export interface ShootContext {
  readonly project: string
  readonly take: string
  readonly folder: string
  readonly only: ReadonlyArray<string> | null
  readonly hold: boolean
}

export type ShootServices =
  | Scope.Scope
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner

export type TakeProgram = (
  camera: Camera,
) => Effect.Effect<unknown, unknown, ShootServices> | Promise<unknown>

export interface Production {
  readonly takes: Readonly<Record<string, TakeProgram>>
  readonly publish?: Effect.Effect<
    string,
    unknown,
    FileSystem.FileSystem | Path.Path
  >
}

export const defineShoot = (production: Production) => production
