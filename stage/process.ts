import { Effect, Fiber, Schema, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

export type HostProcessPurpose = "desktop_development" | "outer_cli_acceptance"

const platformNames = [
  "PATH",
  "HOME",
  "TMPDIR",
  "TMP",
  "TEMP",
  "LANG",
  "LC_ALL",
  "USER",
  "LOGNAME",
  "SHELL",
  "TZ",
] as const

const inheritedNames: Readonly<
  Record<HostProcessPurpose, ReadonlyArray<string>>
> = {
  desktop_development: [
    ...platformNames,
    "BUN_JSC_forceMiniVMMode",
    "ELECTRON_RENDERER_URL",
    "ELECTRON_EXEC_PATH",
    "XDG_CONFIG_HOME",
    "XDG_DATA_HOME",
    "XDG_STATE_HOME",
    "XDG_CACHE_HOME",
    "XDG_RUNTIME_DIR",
    "XDG_SESSION_TYPE",
    "XDG_CURRENT_DESKTOP",
    "DISPLAY",
    "WAYLAND_DISPLAY",
    "DESKTOP_SESSION",
    "XAUTHORITY",
    "DBUS_SESSION_BUS_ADDRESS",
    "NODE_ENV",
    "CI",
    "DEVELOPER_DIR",
    "SDKROOT",
  ],
  outer_cli_acceptance: platformNames,
}

export interface Run {
  readonly executable: string
  readonly args: ReadonlyArray<string>
  readonly cwd: string
  readonly purpose: HostProcessPurpose
  readonly launch: Readonly<Record<string, string | undefined>>
}

export class RunFailed extends Schema.TaggedError<RunFailed>()("RunFailed", {
  executable: Schema.String,
  message: Schema.String,
}) {}

const environmentOf = (run: Run) => {
  const environment: Record<string, string> = {}
  for (const name of inheritedNames[run.purpose]) {
    const value = process.env[name]
    if (value !== undefined) environment[name] = value
  }
  for (const [name, value] of Object.entries(run.launch))
    if (value !== undefined) environment[name] = value
  return environment
}

export const captureProcessSpawner = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  return <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.provideService(
      effect,
      ChildProcessSpawner.ChildProcessSpawner,
      spawner,
    )
})

export const spawnRun = (run: Run) =>
  Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
    return yield* spawner.spawn(
      ChildProcess.make(run.executable, run.args, {
        cwd: run.cwd,
        env: environmentOf(run),
        extendEnv: false,
        stdin: "ignore",
        killSignal: "SIGKILL",
      }),
    )
  }).pipe(
    Effect.mapError(
      (cause) =>
        new RunFailed({ executable: run.executable, message: cause.message }),
    ),
  )

export interface Finished {
  readonly code: number
  readonly stdout: string
}

export const finishRun = (run: Run) =>
  Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* spawnRun(run)
      const stdout = yield* Stream.mkString(
        Stream.decodeText(handle.stdout),
      ).pipe(Effect.forkScoped)
      yield* Stream.runDrain(handle.stderr)
      const code = Number(yield* handle.exitCode)
      const finished: Finished = { code, stdout: yield* Fiber.join(stdout) }
      return finished
    }),
  ).pipe(
    Effect.mapError((cause) =>
      cause instanceof RunFailed
        ? cause
        : new RunFailed({ executable: run.executable, message: cause.message }),
    ),
  )
