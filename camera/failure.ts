import { Console, Effect } from "effect"
import { AppFailed } from "@camera/app"

const describe = (cause: unknown) =>
  cause instanceof AppFailed
    ? `${cause.step}: ${cause.message}`
    : cause instanceof Error
      ? cause.message
      : String(cause)

export const exitOnFailure = <A, E, R>(program: Effect.Effect<A, E, R>) =>
  program.pipe(
    Effect.catch((cause) =>
      Console.error(`dolly: ${describe(cause)}`).pipe(
        Effect.andThen(
          Effect.sync(() => {
            process.exitCode = 1
          }),
        ),
      ),
    ),
  )
