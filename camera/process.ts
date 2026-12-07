import { Effect, Fiber, Schema, Stream } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"

const INHERITED: ReadonlyArray<string> = [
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
]

export interface Run {
  readonly executable: string
  readonly args: ReadonlyArray<string>
  readonly cwd: string
  readonly env?: Readonly<Record<string, string | undefined>>
}

export class RunFailed extends Schema.TaggedError<RunFailed>()("RunFailed", {
  executable: Schema.String,
  message: Schema.String,
}) {}

const environmentOf = (run: Run) => {
  const environment: Record<string, string> = {}
  for (const name of INHERITED) {
    const value = process.env[name]
    if (value !== undefined) environment[name] = value
  }
  for (const [name, value] of Object.entries(run.env ?? {}))
    if (value !== undefined) environment[name] = value
  return environment
}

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
  readonly stderr: string
}

export const finishRun = (run: Run) =>
  Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* spawnRun(run)
      const stdout = yield* Stream.mkString(
        Stream.decodeText(handle.stdout),
      ).pipe(Effect.forkScoped)
      const stderr = yield* Stream.mkString(Stream.decodeText(handle.stderr))
      const code = Number(yield* handle.exitCode)
      const finished: Finished = {
        code,
        stdout: yield* Fiber.join(stdout),
        stderr,
      }
      return finished
    }),
  ).pipe(
    Effect.mapError((cause) =>
      cause instanceof RunFailed
        ? cause
        : new RunFailed({ executable: run.executable, message: cause.message }),
    ),
  )
