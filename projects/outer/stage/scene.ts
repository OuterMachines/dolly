import { Effect, Schema } from "effect"
import { attempt, type App } from "@camera/app"
import { say, waitForText } from "@projects/outer/stage/app"
import { HISTORY, TIMEZONE, type Exchange } from "@projects/outer/stage/cast"
import { DriverFailed } from "@projects/outer/stage/driver"
import {
  firstText,
  lastText,
  type Action,
  type HeldRequest,
  type Model,
} from "@projects/outer/stage/model"
import type { Computers } from "@projects/outer/stage/setup"

export const message = (text: string): Action => ({
  tool: "send_message",
  input: { text },
})
export const end = (text: string): Action => ({ say: text })
export const settleTask: Action = {
  tool: "update_task",
  input: { action: "settle" },
}

interface ChildNode {
  readonly key: string
  readonly title: string
  readonly statusLine: string
  readonly goal: string
}

export const node = (
  child: ChildNode,
  place: string,
  dependsOn: ReadonlyArray<string> = [],
): Schema.Json => ({
  key: child.key,
  title: child.title,
  statusLine: child.statusLine,
  goal: { statement: child.goal, details: null },
  place,
  ...(dependsOn.length === 0 ? {} : { dependsOn: [...dependsOn] }),
})

export const createTask = (nodes: ReadonlyArray<Schema.Json>): Action => ({
  tool: "create_task",
  input: { nodes: [...nodes] },
})

export const taskIdOf = (request: HeldRequest) =>
  request.taskId === undefined || request.taskId === null
    ? Effect.fail(
        new DriverFailed({
          command: "model wait",
          message: `Request ${request.requestId} names no Task.`,
        }),
      )
    : Effect.succeed(request.taskId)

export interface Scene {
  readonly app: App
  readonly model: Model
  readonly computers: Computers
  readonly folder: string
}

export const SANDBOX = "local-computer-sandboxed"

export const conversationReply = (scene: Scene, text: string) =>
  Effect.gen(function* () {
    const { model } = scene
    const request = yield* model.held(`the turn for “${text}”`, (candidate) =>
      lastText(candidate).includes(text),
    )
    const taskId = yield* taskIdOf(request)
    return { request, taskId }
  })

export const created = (request: HeldRequest) =>
  lastText(request).includes("Created")
    ? Effect.succeed(request)
    : Effect.fail(
        new DriverFailed({
          command: "create_task",
          message: lastText(request).slice(0, 1200),
        }),
      )

export const finishTurn = (
  scene: Scene,
  taskId: string,
  after: HeldRequest,
  text: string,
) =>
  scene.model
    .next(taskId, after, `the end of ${taskId}'s turn`)
    .pipe(
      Effect.flatMap((request) => scene.model.respond(request, [end(text)])),
    )

export const finishCreatingTurn = (
  scene: Scene,
  taskId: string,
  after: HeldRequest,
  text: string,
) =>
  scene.model.next(taskId, after, `the end of ${taskId}'s turn`).pipe(
    Effect.flatMap(created),
    Effect.tap((request) => scene.model.respond(request, [end(text)])),
  )

export const childFirst = (scene: Scene, goal: string) =>
  scene.model.held(`the child “${goal}”`, (candidate) =>
    firstText(candidate).includes(goal),
  )

const wakeOf = (scene: Scene, taskId: string, after: HeldRequest) =>
  scene.model
    .heldMaybe(
      (candidate) =>
        candidate.taskId === taskId && candidate.requestId !== after.requestId,
      "20 seconds",
    )
    .pipe(
      Effect.flatMap((wake) =>
        wake === undefined
          ? Effect.void
          : scene.model.respond(wake, [end("Noted.")]),
      ),
    )

const playExchange = (scene: Scene, exchange: Exchange) =>
  Effect.gen(function* () {
    const { model, app } = scene
    yield* say(app, exchange.person)
    const { request, taskId } = yield* conversationReply(scene, exchange.person)
    const work = exchange.work
    if (work.kind === "none") {
      yield* model.respond(request, [message(exchange.reply)])
      yield* finishTurn(scene, taskId, request, "Answered.")
    } else if (work.kind === "scheduled") {
      yield* model.respond(request, [
        createTask([
          {
            key: "scheduled",
            title: work.title,
            goal: { statement: work.goal, details: null },
            place: SANDBOX,
            standing: true,
            triggers: [
              {
                key: "schedule",
                source: {
                  kind: "schedule",
                  schedule: { kind: "cron", expression: work.cron },
                  timezone: TIMEZONE,
                },
              },
            ],
          },
        ]),
        message(exchange.reply),
      ])
      const turnEnd = yield* model.next(taskId, request, "the end of the turn")
      yield* model.respond(turnEnd, [end("Asked to allow the schedule.")])
      yield* allow(app)
      yield* waitForText(app, work.title)
      yield* wakeOf(scene, taskId, turnEnd)
    } else {
      yield* model.respond(request, [
        createTask([node({ key: "work", ...work }, SANDBOX)]),
        message(exchange.reply),
      ])
      const turnEnd = yield* finishCreatingTurn(
        scene,
        taskId,
        request,
        "Started.",
      )
      const child = yield* childFirst(scene, work.goal)
      const childId = yield* taskIdOf(child)
      if (work.kind === "settled") {
        yield* model.respond(child, [settleTask])
        const last = yield* model.next(childId, child, "the child's last word")
        yield* model.respond(last, [end(work.result)])
      } else yield* model.respond(child, [end(work.result)])
      yield* wakeOf(scene, taskId, turnEnd)
    }
    yield* waitForText(app, exchange.reply)
  })

export const playHistory = (scene: Scene) =>
  Effect.forEach(HISTORY, (exchange) => playExchange(scene, exchange), {
    discard: true,
  })

const allow = (app: App) =>
  attempt("allow the schedule", async () => {
    const button = app.page
      .getByRole("button", { name: "Allow", exact: true })
      .last()
    await button.waitFor({ timeout: 30000 })
    await button.click()
  })

export const pressEnter = (app: App) =>
  attempt("press enter", () => app.page.keyboard.press("Enter"))
