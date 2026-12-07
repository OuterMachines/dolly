import { Duration, Effect, Schema } from "effect"
import { DriverFailed, type Driver } from "@projects/outer/stage/driver"

const Part = Schema.Struct({
  kind: Schema.String,
  text: Schema.optional(Schema.String),
})
const Message = Schema.Struct({
  role: Schema.String,
  parts: Schema.Array(Part),
})
export const HeldRequest = Schema.Struct({
  requestId: Schema.String,
  taskId: Schema.optional(Schema.NullOr(Schema.String)),
  conversation: Schema.Struct({ messages: Schema.Array(Message) }),
})
export type HeldRequest = typeof HeldRequest.Type
const Pending = Schema.Array(HeldRequest)

export type Action = Schema.Json

const GREETING = "space-first-started"

const textsOf = (message: typeof Message.Type) =>
  message.parts.flatMap((part) => (part.text === undefined ? [] : [part.text]))

export const firstText = (request: HeldRequest) =>
  (request.conversation.messages.at(0)?.parts ?? [])
    .flatMap((part) => (part.text === undefined ? [] : [part.text]))
    .join("\n")

export const lastText = (request: HeldRequest) => {
  const last = request.conversation.messages.at(-1)
  return last === undefined ? "" : textsOf(last).join("\n")
}

const isGreeting = (request: HeldRequest) =>
  request.conversation.messages.length === 1 &&
  firstText(request).includes(GREETING)

export interface Model {
  readonly pending: Effect.Effect<ReadonlyArray<HeldRequest>, DriverFailed>
  readonly held: (
    label: string,
    matches: (request: HeldRequest) => boolean,
    timeout?: Duration.Input,
  ) => Effect.Effect<HeldRequest, DriverFailed>
  readonly heldMaybe: (
    matches: (request: HeldRequest) => boolean,
    timeout: Duration.Input,
  ) => Effect.Effect<HeldRequest | undefined, DriverFailed>
  readonly respond: (
    request: HeldRequest,
    actions: ReadonlyArray<Action>,
  ) => Effect.Effect<void, DriverFailed>
  readonly greeted: (name: string) => Effect.Effect<void, DriverFailed>
  readonly next: (
    taskId: string,
    after: HeldRequest,
    label: string,
  ) => Effect.Effect<HeldRequest, DriverFailed>
}

const SENT = "Sent the message"

export const makeModel = (
  driver: Driver,
  greet: (request: HeldRequest) => string | null = () => null,
) => {
  const answered = new Set<string>()
  const greeting = new Set<string>()
  const pending = driver
    .read({ args: ["model", "pending"] }, Pending)
    .pipe(
      Effect.map((requests) =>
        requests.filter((request) => !answered.has(request.requestId)),
      ),
    )
  const respond = (request: HeldRequest, actions: ReadonlyArray<Action>) =>
    driver
      .call({
        args: ["model", "respond"],
        input: { requestId: request.requestId, actions: [...actions] },
      })
      .pipe(
        Effect.tap(() => Effect.sync(() => answered.add(request.requestId))),
        Effect.asVoid,
      )
  const greetings: Array<string> = []
  const greetingEnd = (request: HeldRequest) =>
    request.taskId !== undefined &&
    request.taskId !== null &&
    greeting.has(request.taskId) &&
    lastText(request).includes(SENT)
  const answerGreeting = (request: HeldRequest) => {
    const line = greet(request)
    const taskId = request.taskId
    if (line === null || taskId === undefined || taskId === null)
      return respond(request, [{ say: "Hello." }])
    return respond(request, [
      { tool: "send_message", input: { text: line } },
    ]).pipe(Effect.tap(() => Effect.sync(() => greeting.add(taskId))))
  }
  const answerGreetings = (requests: ReadonlyArray<HeldRequest>) =>
    Effect.forEach(
      requests,
      (request) => {
        if (greetingEnd(request))
          return respond(request, [{ say: "Greeted." }]).pipe(
            Effect.tap(() =>
              Effect.sync(() => {
                if (request.taskId !== undefined && request.taskId !== null)
                  greeting.delete(request.taskId)
              }),
            ),
          )
        if (!isGreeting(request)) return Effect.void
        return answerGreeting(request).pipe(
          Effect.tap(() =>
            Effect.sync(() => greetings.push(firstText(request))),
          ),
        )
      },
      { discard: true },
    )
  const heldMaybe = (
    matches: (request: HeldRequest) => boolean,
    timeout: Duration.Input,
  ) =>
    Effect.gen(function* () {
      const deadline = Date.now() + Duration.toMillis(timeout)
      while (Date.now() < deadline) {
        const requests = yield* pending
        yield* answerGreetings(requests)
        const found = requests.find(
          (request) =>
            !isGreeting(request) &&
            !greetingEnd(request) &&
            !answered.has(request.requestId) &&
            matches(request),
        )
        if (found !== undefined) return found
        yield* Effect.sleep("300 millis")
      }
      return undefined
    })
  const held = (
    label: string,
    matches: (request: HeldRequest) => boolean,
    timeout: Duration.Input = "90 seconds",
  ) =>
    heldMaybe(matches, timeout).pipe(
      Effect.flatMap((found) =>
        found === undefined
          ? Effect.fail(
              new DriverFailed({
                command: "model wait",
                message: `No model request for ${label} arrived in time.`,
              }),
            )
          : Effect.succeed(found),
      ),
    )
  const next = (taskId: string, after: HeldRequest, label: string) =>
    held(
      label,
      (request) =>
        request.taskId === taskId && request.requestId !== after.requestId,
    )
  const greeted = (name: string) =>
    Effect.gen(function* () {
      const deadline = Date.now() + 90_000
      while (Date.now() < deadline) {
        yield* answerGreetings(yield* pending)
        if (greetings.some((text) => text.includes(`"${name}" Space`)))
          return yield* Effect.void
        yield* Effect.sleep("300 millis")
      }
      return yield* new DriverFailed({
        command: "model wait",
        message: `The ${name} Space never asked for its greeting.`,
      })
    })
  const model: Model = { pending, held, heldMaybe, respond, greeted, next }
  return model
}
