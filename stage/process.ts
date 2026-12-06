import {
  makeHostProcessEnvironment,
  type HostProcessPurpose,
} from "@outer/process-environment/host"
import {
  makeProjectedCommand,
  spawnProjectedCommand,
} from "@outer/process-environment/process"
import { Effect, Fiber, Schema, Stream } from "effect"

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

const projected = (run: Run) =>
  makeHostProcessEnvironment({
    purpose: run.purpose,
    managedPlatform: process.env,
    launchDeclaration: run.launch,
  }).pipe(
    Effect.map((environmentProjection) =>
      makeProjectedCommand(run.executable, run.args, {
        environmentProjection,
        cwd: run.cwd,
        stdin: "ignore",
        killSignal: "SIGKILL",
      }),
    ),
  )

export const spawnRun = (run: Run) =>
  projected(run).pipe(
    Effect.flatMap(spawnProjectedCommand),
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
