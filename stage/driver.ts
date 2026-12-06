import { Effect, FileSystem, Path, Redacted, Schema } from "effect"
import type { Layout } from "@stage/layout"
import { captureProcessSpawner } from "@outer/process-environment/process"
import { finishRun } from "@stage/process"

export class DriverFailed extends Schema.TaggedError<DriverFailed>()(
  "DriverFailed",
  { command: Schema.String, message: Schema.String },
) {}

const Refusal = Schema.Struct({
  ok: Schema.Literal(false),
  error: Schema.Struct({ code: Schema.String, message: Schema.String }),
})
const isRefusal = Schema.is(Refusal)

export interface DriverCommand {
  readonly args: ReadonlyArray<string>
  readonly input?: Schema.Json
  readonly gateway?: string
  readonly select?: string
}

export interface Driver {
  readonly call: (
    command: DriverCommand,
  ) => Effect.Effect<Schema.Json, DriverFailed>
  readonly read: <A>(
    command: DriverCommand,
    schema: Schema.Codec<A>,
  ) => Effect.Effect<A, DriverFailed>
  readonly stop: Effect.Effect<void, DriverFailed>
  readonly releaseRoot: string
}

const lastLine = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .at(-1) ?? ""

const decodeJson = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Json),
)

export interface DriverStart {
  readonly layout: Layout
  readonly input: Schema.Json
}

export const startDriver = (start: DriverStart) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const withSpawner = yield* captureProcessSpawner
    const { layout } = start
    const failed = (command: string) => (cause: { readonly message: string }) =>
      new DriverFailed({ command, message: cause.message })
    const releaseRoot = yield* finishRun({
      executable: "bun",
      args: [
        path.join(
          layout.checkout,
          "products",
          "outer",
          "scripts",
          "host-runtime-release.mjs",
        ),
      ],
      cwd: layout.checkout,
      purpose: "desktop_development",
      launch: {},
    }).pipe(
      Effect.map((finished) => lastLine(finished.stdout)),
      Effect.mapError(failed("host-runtime-release")),
    )
    if (
      releaseRoot === "" ||
      !(yield* fs.exists(releaseRoot).pipe(Effect.orElseSucceed(() => false)))
    )
      return yield* new DriverFailed({
        command: "host-runtime-release",
        message: `The compiled Gateway release root ${releaseRoot} does not exist.`,
      })
    const invoke = (
      args: ReadonlyArray<string>,
      handle: Redacted.Redacted | undefined,
    ) =>
      withSpawner(
        finishRun({
          executable: "bun",
          args: ["--conditions=development", layout.entrypoint, ...args],
          cwd: layout.checkout,
          purpose: "outer_cli_acceptance",
          launch: {
            OUTER_GATEWAY_EXECUTABLE_RELEASE_ROOT: releaseRoot,
            OUTER_ENV_HANDLE:
              handle === undefined ? undefined : Redacted.value(handle),
          },
        }),
      ).pipe(
        Effect.map((finished) => finished.stdout),
        Effect.mapError(failed(args.slice(0, 2).join(" "))),
      )
    const started = yield* invoke(
      ["env", "start", "--input", JSON.stringify(start.input)],
      undefined,
    )
    const handleText = lastLine(started)
    const startRefusal = yield* decodeJson(handleText).pipe(
      Effect.map((value) => (isRefusal(value) ? value.error.message : null)),
      Effect.orElseSucceed(() => "env start printed no handle."),
    )
    if (startRefusal !== null)
      return yield* new DriverFailed({
        command: "env start",
        message: startRefusal,
      })
    const handle = Redacted.make(handleText)
    const call = (command: DriverCommand) =>
      Effect.gen(function* () {
        const args = [
          ...command.args,
          ...(command.input === undefined
            ? []
            : ["--input", JSON.stringify(command.input)]),
          ...(command.gateway === undefined
            ? []
            : ["--gateway", command.gateway]),
          ...(command.select === undefined ? [] : ["--select", command.select]),
        ]
        const name = command.args.slice(0, 3).join(" ")
        const text = yield* invoke(args, handle)
        const value = yield* decodeJson(lastLine(text)).pipe(
          Effect.mapError(
            () =>
              new DriverFailed({
                command: name,
                message: `printed no JSON: ${text.slice(-400)}`,
              }),
          ),
        )
        if (isRefusal(value))
          return yield* new DriverFailed({
            command: name,
            message: `${value.error.code}: ${value.error.message}`,
          })
        return value
      })
    const read = <A>(command: DriverCommand, schema: Schema.Codec<A>) =>
      call(command).pipe(
        Effect.flatMap((value) =>
          Schema.decodeUnknownEffect(schema)(value).pipe(
            Effect.mapError(
              (issue) =>
                new DriverFailed({
                  command: command.args.slice(0, 3).join(" "),
                  message: issue.message.slice(0, 600),
                }),
            ),
          ),
        ),
      )
    const stop = call({
      args: ["env", "stop"],
      input: { report: path.join(layout.logs, "environment.report.json") },
    }).pipe(Effect.asVoid)
    yield* Effect.addFinalizer(() => stop.pipe(Effect.ignore))
    const driver: Driver = { call, read, stop, releaseRoot }
    return driver
  })
