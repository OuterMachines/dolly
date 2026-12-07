import { Effect, FileSystem, Path, Schema } from "effect"
import {
  DEVBOX,
  FILM_SPACE,
  MAIN_SPACE,
  SPACES,
  STAGING,
  THIS_COMPUTER,
  type CastSpace,
} from "@projects/outer/stage/cast"
import {
  DriverFailed,
  startDriver,
  type Driver,
} from "@projects/outer/stage/driver"
import type { Layout } from "@projects/outer/stage/layout"

const HarnessFile = Schema.Struct({
  environment: Schema.Struct({
    models: Schema.Array(Schema.String),
    modelOrigins: Schema.Array(Schema.String),
    modelAdapters: Schema.optional(Schema.Array(Schema.String)),
  }),
  configure: Schema.Json,
  bindings: Schema.Json,
})
export type HarnessFile = typeof HarnessFile.Type

const RunResult = Schema.Struct({
  status: Schema.String,
  failed: Schema.NullOr(Schema.Json),
})

export interface Computers {
  readonly here: string
  readonly devbox: string
  readonly staging: string
}

export interface Environment {
  readonly driver: Driver
  readonly harness: HarnessFile
  readonly others: ReadonlyArray<{
    readonly name: string
    readonly file: HarnessFile
  }>
  readonly computers: Computers
  readonly runUnits: (
    name: string,
    units: ReadonlyArray<Schema.Json>,
  ) => Effect.Effect<void, DriverFailed>
}

interface Renaming {
  readonly slug: string
  readonly name: string
}

const JsonRecord = Schema.Record(Schema.String, Schema.Json)
const isJsonRecord = Schema.is(JsonRecord)

export const renamed = (
  value: Schema.Json,
  renaming: Renaming,
): Schema.Json => {
  if (value === "scenarios") return renaming.slug
  if (value === "Scenarios") return renaming.name
  if (Array.isArray(value)) return value.map((item) => renamed(item, renaming))
  if (!isJsonRecord(value)) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, renamed(item, renaming)]),
  )
}

const StepId = Schema.Struct({ id: Schema.String })

const withoutStep = (configure: Schema.Json, id: string): Schema.Json => {
  if (!isJsonRecord(configure)) return configure
  const steps = configure.steps
  if (!Array.isArray(steps)) return configure
  return {
    ...Object.fromEntries(Object.entries(configure)),
    steps: steps.filter(
      (entry) => !(Schema.is(StepId)(entry) && entry.id === id),
    ),
  }
}

const step = (
  id: string,
  operation: string,
  input: Schema.Json,
  gateway?: string,
): Schema.Json => ({
  id,
  operation,
  input,
  assert: [{ pointer: "", expect: { present: true } }],
  ...(gateway === undefined ? {} : { gateway }),
})

const unit = (id: string, steps: ReadonlyArray<Schema.Json>): Schema.Json => ({
  id,
  lane: "L2",
  budgetMs: 300000,
  prerequisites: ["The film stage's environment is running"],
  artifacts: { shows: id },
  requires: [],
  steps: [...steps],
})

const lifecycle = (id: string, space?: string): Schema.Json => ({
  schemaVersion: "outer.product-plugin-lifecycle.v1",
  commandId: id,
  reason: "film stage",
  occurredAt: "2026-12-05T00:00:00.000Z",
  ...(space === undefined ? {} : { space }),
})

const spaceSettings = (slug: string, body: Schema.Json): Schema.Json => ({
  operationId: "users.me.spaces.executionSettings.configure",
  input: { path: { spaceSlug: slug }, body },
  select: "/status",
})

const contains = (
  id: string,
  gateway: string,
  operationId: string,
  input: Schema.Json,
  select: string,
  value: string,
) =>
  step(
    id,
    "wait",
    {
      kind: "api",
      query: { operationId, input, select },
      pointer: "",
      expect: { contains: value },
      timeoutMs: 90000,
      retryStatuses: [400, 404, 409, 503],
    },
    gateway,
  )

const ELSEWHERE = [FILM_SPACE, "design-system", "marketing"]

const placesOnComputer = (gateway: string, slug: string) => [
  contains(
    `${gateway}-${slug}-holds-space`,
    gateway,
    "spaces.list",
    {},
    "/data/spaces/*/slug",
    slug,
  ),
  contains(
    `${gateway}-${slug}-holds-local-computer`,
    gateway,
    "users.me.spaces.contributions.list",
    { path: { spaceSlug: slug } },
    "/data/contributions/*/id",
    "local-computer",
  ),
  step(
    `${gateway}-${slug}-local-computer`,
    "api.invoke",
    {
      operationId: "productPlugins.enable",
      input: {
        path: { pluginId: "local-computer" },
        body: lifecycle(`${gateway}-${slug}-local-computer`, slug),
      },
      select: "/data/action",
    },
    gateway,
  ),
  step(
    `${gateway}-${slug}-attach-sandbox`,
    "api.invoke",
    spaceSettings(slug, {
      kind: "attach_place",
      placeId: "local-computer-sandboxed",
    }),
    gateway,
  ),
  step(
    `${gateway}-${slug}-sandbox-asks`,
    "api.invoke",
    spaceSettings(slug, {
      kind: "configure_place_permissions",
      placeId: "local-computer-sandboxed",
      choice: "ask_for_approval",
      commandRules: [],
    }),
    gateway,
  ),
  {
    id: `${gateway}-${slug}-detach-own-computer`,
    operation: "api.invoke",
    gateway,
    acceptError: "operation_failed",
    assert: [{ pointer: "", expect: { present: true } }],
    input: spaceSettings(slug, {
      kind: "detach_place",
      placeId: "local-computer",
    }),
  },
]

const readHarness = (layout: Layout, name: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    return yield* fs
      .readFileString(
        path.join(
          layout.checkout,
          "capabilities",
          "plugins",
          name,
          "scenarios",
          "harness.json",
        ),
      )
      .pipe(
        Effect.flatMap(
          Schema.decodeUnknownEffect(Schema.fromJsonString(HarnessFile)),
        ),
        Effect.mapError(
          (cause) =>
            new DriverFailed({
              command: `read ${name} harness`,
              message: cause.message,
            }),
        ),
      )
  })

const distinct = (values: ReadonlyArray<string>) => [...new Set(values)]

export const startEnvironment = (
  layout: Layout,
  others: ReadonlyArray<string> = [],
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const harness = yield* readHarness(layout, "pi")
    const extra = yield* Effect.forEach(others, (name) =>
      readHarness(layout, name).pipe(Effect.map((file) => ({ name, file }))),
    )
    const everyHarness = [harness, ...extra.map((entry) => entry.file)]
    const adapters = distinct(
      everyHarness.flatMap((file) => file.environment.modelAdapters ?? []),
    )
    const driver = yield* startDriver({
      layout,
      input: {
        root: layout.root,
        output: path.join(layout.logs, "environment.recording.jsonl"),
        models: distinct(
          everyHarness.flatMap((file) => file.environment.models),
        ),
        modelOrigins: distinct(
          everyHarness.flatMap((file) => file.environment.modelOrigins),
        ),
        ...(adapters.length === 0 ? {} : { modelAdapters: adapters }),
        webApp: true,
        computerName: THIS_COMPUTER,
        timeoutMs: 120000,
      },
    })
    const runUnits = (name: string, units: ReadonlyArray<Schema.Json>) =>
      Effect.gen(function* () {
        const file = path.join(layout.units, `${name}.json`)
        yield* fs
          .writeFileString(
            file,
            JSON.stringify({
              report: path.join(layout.logs, `${name}.report.json`),
              bindings: { harness: harness.bindings },
              scenarios: [...units],
            }),
          )
          .pipe(
            Effect.mapError(
              (cause) =>
                new DriverFailed({ command: name, message: cause.message }),
            ),
          )
        const result = yield* driver.read(
          { args: ["scenario", "run", "--input", `@${file}`] },
          RunResult,
        )
        if (result.status !== "passed")
          return yield* new DriverFailed({
            command: name,
            message: JSON.stringify(result.failed).slice(0, 1200),
          })
        return yield* Effect.void
      })
    const configure = (space: CastSpace) =>
      runUnits(`configure-${space.slug}`, [
        withoutStep(
          renamed(harness.configure, { slug: space.slug, name: space.name }),
          "only-sandbox-attached",
        ),
      ])
    yield* runUnits("pair", [
      unit("pair-computers", [
        step("pair-devbox", "env.pair", {
          name: DEVBOX,
          computerName: DEVBOX,
          timeoutMs: 120000,
        }),
        step("pair-staging", "env.pair", {
          name: STAGING,
          computerName: STAGING,
          timeoutMs: 120000,
        }),
      ]),
    ])
    for (const space of SPACES) yield* configure(space)
    yield* runUnits("main", [
      unit("main", [
        step("main-designate", "api.invoke", {
          operationId: "gateway.internal.bots.designate",
          input: {
            path: { spaceSlug: MAIN_SPACE },
            body: {
              main: true,
              look: { agentName: "Outer", avatar: null, color: null },
            },
          },
          select: "/data/setupFinished",
        }),
        step("main-setup", "api.invoke", {
          operationId: "gateway.internal.userSetup.update",
          input: { body: { kind: "complete", flowVersion: 1 } },
          select: "/data/status",
        }),
      ]),
    ])
    yield* runUnits("places", [
      unit(
        "places-on-other-computers",
        ELSEWHERE.flatMap((slug) => [
          ...placesOnComputer(DEVBOX, slug),
          ...placesOnComputer(STAGING, slug),
        ]),
      ),
    ])
    const computerOf = (gateway: string | undefined) =>
      driver.read(
        {
          args: ["api", "get"],
          input: { path: "/gateway/v1/computers/pair/info" },
          select: "/data/data/computer/identity/computerId",
          gateway,
        },
        Schema.String,
      )
    const computers: Computers = {
      here: yield* computerOf(undefined),
      devbox: yield* computerOf(DEVBOX),
      staging: yield* computerOf(STAGING),
    }
    const environment: Environment = {
      driver,
      harness,
      others: extra,
      computers,
      runUnits,
    }
    return environment
  })

const AttachedPlace = Schema.Struct({
  placeId: Schema.String,
  attached: Schema.Boolean,
  computer: Schema.Struct({ computerId: Schema.String, name: Schema.String }),
})
const Places = Schema.Array(AttachedPlace)

const attachedPlaces = (driver: Driver, slug: string) =>
  driver
    .read(
      {
        args: ["api", "invoke", "users.me.spaces.executionSettings.get"],
        input: { path: { spaceSlug: slug } },
        select: "/data/places",
      },
      Places,
    )
    .pipe(Effect.map((places) => places.filter((place) => place.attached)))

export const sandboxedOnly = (driver: Driver) =>
  Effect.forEach(SPACES, (space) =>
    attachedPlaces(driver, space.slug).pipe(
      Effect.flatMap((places) => {
        const unconfined = places.filter(
          (place) => !place.placeId.startsWith("local-computer-sandboxed"),
        )
        return unconfined.length === 0
          ? Effect.succeed(places)
          : Effect.fail(
              new DriverFailed({
                command: "places check",
                message: `${space.slug} has places other than a sandbox attached: ${unconfined.map((place) => place.placeId).join(", ")}`,
              }),
            )
      }),
    ),
  )
