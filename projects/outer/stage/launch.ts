import { Console, Effect, Path } from "effect"
import { attempt, type App } from "@camera/app"
import {
  openPanelTask,
  openSpace,
  say,
  typeInto,
  waitForText,
} from "@projects/outer/stage/app"
import { type Key, type Rect } from "@camera/still"
import { capture, scaleUp, type Shot } from "@projects/outer/stage/capture"
import { HISTORY, SHIP, SPACES } from "@projects/outer/stage/cast"
import {
  STORIES,
  TOUR,
  type TourStop,
} from "@projects/outer/stage/landing-cast"
import {
  ensurePanel,
  ensureSidebar,
  drain,
  nodeOf,
  playLine,
  spaceButton,
  type Stage,
} from "@projects/outer/stage/landing-stage"
import { greetEverySpace } from "@projects/outer/stage/landing"
import type { HeldRequest } from "@projects/outer/stage/model"
import { recordClip, type Take } from "@camera/clip"
import {
  SANDBOX,
  childFirst,
  conversationReply,
  createTask,
  created,
  end,
  finishCreatingTurn,
  finishTurn,
  message,
  node,
  playHistory,
  pressEnter,
  settleTask,
  taskIdOf,
} from "@projects/outer/stage/scene"

const VISITS = ["design-system", "marketing", "personal"]

const spaceRows = (stage: Stage) =>
  Effect.forEach(SPACES, (space) =>
    attempt(`sidebar row ${space.slug}`, () =>
      spaceButton(stage.scene.app.page, space.name).first().boundingBox(),
    ).pipe(
      Effect.map(
        (box): ReadonlyArray<readonly [string, Rect]> =>
          box === null
            ? []
            : [
                [
                  `space-${space.slug}`,
                  {
                    x: Math.round(box.x * 100) / 100,
                    y: Math.round(box.y * 100) / 100,
                    width: Math.round(box.width * 100) / 100,
                    height: Math.round(box.height * 100) / 100,
                  },
                ],
              ],
      ),
    ),
  ).pipe(Effect.map((rows) => Object.fromEntries(rows.flat())))

const lastLineOf = (slug: string) =>
  TOUR.find((stop) => stop.slug === slug)?.reply

const stageSpaces = (stage: Stage) =>
  Effect.gen(function* () {
    yield* greetEverySpace(stage)
    for (const story of STORIES) {
      yield* openSpace(stage.scene.app, story.slug)
      for (const line of story.lines) yield* playLine(stage, story.slug, line)
      yield* Console.log(`film stage: ${story.slug} staged`)
    }
    yield* openSpace(stage.scene.app, "dev")
    yield* playHistory(stage.scene)
    yield* Console.log("film stage: dev staged")
  })

const panelRect = (app: App) =>
  attempt("panel rect", () =>
    app.page.evaluate(() => {
      let panel = document.elementFromPoint(1200, 450)
      while (
        panel?.parentElement !== null &&
        panel?.parentElement !== undefined &&
        panel.parentElement.getBoundingClientRect().left >= 960
      )
        panel = panel.parentElement
      const box = panel?.getBoundingClientRect()
      return box === undefined
        ? { x: 984, y: 0, width: 456, height: 900 }
        : { x: box.x, y: box.y, width: box.width, height: box.height }
    }),
  )

const panelHeader = (app: App) =>
  attempt("panel header", () =>
    app.page.evaluate(() => {
      const parts = [
        ...document.querySelectorAll(
          '[aria-label="Edit profile"], [aria-label^="Edit name:"]',
        ),
      ]
        .map((element) => element.getBoundingClientRect())
        .filter((box) => box.width > 0 && box.left >= 960)
      if (parts.length === 0) return { x: 984, y: 0, width: 456, height: 200 }
      const left = Math.min(...parts.map((box) => box.left))
      const top = Math.min(...parts.map((box) => box.top))
      const right = Math.max(...parts.map((box) => box.right))
      const bottom = Math.max(...parts.map((box) => box.bottom))
      return { x: left, y: top, width: right - left, height: bottom - top }
    }),
  )

const tourRow = (take: Take, title: string) =>
  take.app.page
    .locator("button")
    .filter({ hasText: title })
    .filter({ visible: true })
    .last()

const whereName = (where: string) =>
  where === "here" ? "the MacBook Pro" : where

interface Pending {
  readonly request: HeldRequest
  readonly conversation: string
}

const askStop = (stage: Stage, stop: TourStop) =>
  Effect.gen(function* () {
    yield* openSpace(stage.scene.app, stop.slug)
    yield* say(stage.scene.app, stop.person)
    const { request, taskId } = yield* conversationReply(
      stage.scene,
      stop.person,
    )
    const pending: Pending = { request, conversation: taskId }
    return pending
  })

const startStop = (stage: Stage, stop: TourStop, pending: Pending) =>
  Effect.gen(function* () {
    yield* stage.scene.model.respond(pending.request, [
      createTask(stop.tasks.map((task) => nodeOf(stage, task))),
      message(stop.reply),
    ])
    yield* finishCreatingTurn(
      stage.scene,
      pending.conversation,
      pending.request,
      "Started.",
    )
  })

const finishStop = (stage: Stage, take: Take, stop: TourStop) =>
  Effect.forEach(
    stop.tasks,
    (task, order) =>
      Effect.gen(function* () {
        const { model } = stage.scene
        const first = yield* childFirst(stage.scene, task.goal)
        const taskId = yield* taskIdOf(first)
        yield* Effect.sleep(`${250 + order * 350} millis`)
        yield* take.markOn(`${task.title} finishes`, tourRow(take, task.title))
        yield* model.respond(first, [settleTask])
        const last = yield* model.next(taskId, first, `${task.title}'s end`)
        yield* model.respond(last, [end(task.result)])
      }),
    { concurrency: "unbounded", discard: true },
  )

const switchStop = (take: Take, name: string, slug: string) =>
  Effect.gen(function* () {
    yield* take.click(
      `opens ${name}`,
      spaceButton(take.app.page, name).first(),
      { fx: 0.35 },
    )
    yield* attempt(`${name} open`, () =>
      take.app.page
        .locator(
          `textarea[data-outer-prompt-input][aria-label="Message ${name}"]`,
        )
        .first()
        .waitFor({ timeout: 15000 })
        .catch(() => undefined),
    )
    yield* take.mark(`switch-${slug}`, yield* panelHeader(take.app))
  })

const shootTour = (stage: Stage, tests: HeldRequest) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    const { app, model } = stage.scene
    const testsId = yield* taskIdOf(tests)
    const [design, marketing, personal] = TOUR
    if (
      design === undefined ||
      marketing === undefined ||
      personal === undefined
    )
      return yield* Effect.void
    const asked = new Map<string, Pending>()
    for (const stop of TOUR) asked.set(stop.slug, yield* askStop(stage, stop))
    yield* openSpace(app, "dev")
    yield* ensurePanel(app, "Tasks")
    yield* openPanelTask(app, SHIP.title)
    yield* waitForText(app, SHIP.install.title)
    const begin = (stop: TourStop) => {
      const pending = asked.get(stop.slug)
      return pending === undefined
        ? Effect.void
        : startStop(stage, stop, pending)
    }
    yield* Effect.forkScoped(begin(design))
    yield* Effect.sleep("1200 millis")
    yield* Effect.scoped(
      recordClip({
        app,
        folder: stage.layout.takes,
        name: "tour",
        notes:
          "The Space panel tour: Dev with Ship the beta's children, then Design System, Marketing and Personal, whose tasks start just before each switch and finish on screen, then Dev again with the tests finished. The pace follows the scripted model's real replies; Dev's panel shows Ship the beta's own thread, since its children are not rows of the Space's task list.",
        cursorAt: { x: 150, y: 640 },
        act: (take) =>
          Effect.gen(function* () {
            yield* take.mark("panel", yield* panelRect(app))
            yield* Effect.sleep("1000 millis")
            yield* Effect.forkScoped(begin(marketing))
            const stops: ReadonlyArray<readonly [TourStop, TourStop | null]> = [
              [design, personal],
              [marketing, null],
              [personal, null],
            ]
            for (const [stop, next] of stops) {
              yield* switchStop(take, stop.name, stop.slug)
              for (const task of stop.tasks)
                yield* take.markOn(
                  `${task.title} appears on ${whereName(task.where)}`,
                  tourRow(take, task.title),
                )
              if (next !== null) yield* Effect.forkScoped(begin(next))
              if (stop === personal)
                yield* Effect.forkScoped(
                  Effect.gen(function* () {
                    yield* model.respond(tests, [settleTask])
                    const last = yield* model.next(
                      testsId,
                      tests,
                      "the tests' last word",
                    )
                    yield* model.respond(last, [end(SHIP.tests.result)])
                  }),
                )
              yield* finishStop(stage, take, stop)
              yield* Effect.sleep("250 millis")
            }
            yield* switchStop(take, "Dev", "dev")
            const thread = app.page
              .getByText("Steer task")
              .filter({ visible: true })
            if ((yield* attempt("thread", () => thread.count())) === 0)
              yield* take.click(
                `opens ${SHIP.title}`,
                tourRow(take, SHIP.title),
                { fx: 0.3 },
              )
            yield* waitForText(app, SHIP.install.title)
            yield* take.markOn(
              `${SHIP.tests.title} has finished`,
              tourRow(take, SHIP.tests.title),
            )
            yield* attempt("blur", () => app.page.mouse.click(1210, 420))
            yield* take.moveToPoint({ x: 150, y: 640 })
            yield* Effect.sleep("1400 millis")
          }),
      }),
    )
    yield* Effect.all(
      [...asked.values()].map((pending) =>
        drain(stage, pending.conversation, 8),
      ),
      { concurrency: "unbounded", discard: true },
    )
    return yield* Console.log(
      `film stage: tour recorded into ${path.join(stage.layout.takes, "frames")}`,
    )
  })

export const shootSpacesKeys = (stage: Stage) =>
  Effect.gen(function* () {
    const { scene } = stage
    const { app, model, computers, folder } = scene
    yield* stageSpaces(stage)
    yield* ensureSidebar(app)
    yield* openSpace(app, "dev")
    yield* ensurePanel(app, "Tasks")
    const keys: Array<Key> = []
    const shoot = (shot: Shot) =>
      Effect.gen(function* () {
        const key = yield* capture({ app, folder, shot })
        const rows = yield* spaceRows(stage)
        const marked: Key = { ...key, marks: { ...key.marks, ...rows } }
        keys.push(marked)
      })
    const devbox = `${SANDBOX}@${computers.devbox}`
    const here = `${SANDBOX}@${computers.here}`
    const staging = `${SANDBOX}@${computers.staging}`
    yield* scaleUp(app)
    const earlier = HISTORY.at(-1)?.reply
    yield* shoot({
      id: "empty",
      caret: true,
      placeholder: true,
      latest: earlier,
    })
    yield* shoot({
      id: "blank",
      caret: false,
      placeholder: false,
      latest: earlier,
    })
    yield* typeInto(app, SHIP.typed)
    yield* shoot({
      id: "typed",
      caret: true,
      placeholder: true,
      chars: SHIP.typed,
      latest: earlier,
    })
    yield* pressEnter(app)
    yield* waitForText(app, SHIP.typed)
    const { request: shipTurn, taskId: conversation } =
      yield* conversationReply(scene, SHIP.typed)
    yield* shoot({
      id: "sent",
      caret: true,
      placeholder: true,
      latest: SHIP.typed,
    })
    yield* model.respond(shipTurn, [
      createTask([node({ key: "ship", ...SHIP }, devbox)]),
      message(SHIP.reply),
    ])
    yield* finishCreatingTurn(
      scene,
      conversation,
      shipTurn,
      "Started Ship the beta.",
    )
    const rootFirst = yield* childFirst(scene, SHIP.goal)
    const root = yield* taskIdOf(rootFirst)
    yield* waitForText(app, SHIP.reply)
    yield* waitForText(app, "devbox")
    yield* shoot({
      id: "started",
      caret: true,
      placeholder: true,
      latest: SHIP.reply,
      chip: SHIP.title,
      rows: [SHIP.title],
    })
    yield* model.respond(rootFirst, [
      createTask([
        node(SHIP.tests, devbox),
        node(SHIP.sign, here),
        node(SHIP.install, staging, [SHIP.tests.key, SHIP.sign.key]),
      ]),
      message(SHIP.plan),
    ])
    const rootWaiting = yield* model
      .next(root, rootFirst, "Ship the beta after its children")
      .pipe(Effect.flatMap(created))
    const tests = yield* childFirst(scene, SHIP.tests.goal)
    const sign = yield* childFirst(scene, SHIP.sign.goal)
    const childRows = [SHIP.tests.title, SHIP.sign.title, SHIP.install.title]
    yield* openPanelTask(app, SHIP.title)
    yield* waitForText(app, SHIP.install.title)
    yield* shoot({
      id: "children",
      caret: true,
      placeholder: true,
      chip: SHIP.title,
      rows: childRows,
    })
    yield* model.respond(rootWaiting, [
      end("Waiting on the tests and the signed app."),
    ])
    yield* shootTour(stage, tests)
    yield* scaleUp(app)
    for (const slug of VISITS) {
      yield* openSpace(app, slug)
      yield* ensurePanel(app, "Tasks")
      yield* shoot({
        id: slug === "design-system" ? "design" : slug,
        caret: true,
        placeholder: true,
        latest: lastLineOf(slug),
      })
    }
    yield* openSpace(app, "dev")
    yield* ensurePanel(app, "Tasks")
    yield* openPanelTask(app, SHIP.title)
    yield* waitForText(app, SHIP.install.title)
    yield* shoot({
      id: "back",
      caret: true,
      placeholder: true,
      latest: SHIP.reply,
      chip: SHIP.title,
      rows: childRows,
    })
    yield* say(app, SHIP.closing)
    const { request: closingTurn } = yield* conversationReply(
      scene,
      SHIP.closing,
    )
    yield* shoot({
      id: "closing",
      caret: true,
      placeholder: true,
      latest: SHIP.closing,
      chip: SHIP.title,
      rows: childRows,
    })
    yield* model.respond(closingTurn, [message(SHIP.away)])
    yield* finishTurn(scene, conversation, closingTurn, "Told them.")
    yield* waitForText(app, SHIP.away)
    yield* shoot({
      id: "away",
      caret: true,
      placeholder: true,
      latest: SHIP.away,
      chip: SHIP.title,
      rows: childRows,
    })
    const signId = yield* taskIdOf(sign)
    yield* model.respond(sign, [settleTask])
    const signLast = yield* model.next(signId, sign, "the signing's last word")
    yield* model.respond(signLast, [end(SHIP.sign.result)])
    const install = yield* childFirst(scene, SHIP.install.goal)
    const installId = yield* taskIdOf(install)
    yield* model.respond(install, [settleTask])
    const installLast = yield* model.next(
      installId,
      install,
      "the install's last word",
    )
    yield* model.respond(installLast, [end(SHIP.install.result)])
    const rootWake = yield* model.next(
      root,
      rootWaiting,
      "Ship the beta's wake",
    )
    yield* model.respond(rootWake, [message(SHIP.shipped), settleTask])
    const rootLast = yield* model.next(
      root,
      rootWake,
      "Ship the beta's last word",
    )
    yield* model.respond(rootLast, [end(SHIP.done)])
    const conversationWake = yield* model.held(
      "the conversation's wake",
      (candidate) =>
        candidate.taskId === conversation &&
        candidate.requestId !== closingTurn.requestId,
    )
    yield* model.respond(conversationWake, [message(SHIP.done)])
    yield* finishTurn(scene, conversation, conversationWake, "Reported.")
    yield* waitForText(app, SHIP.done)
    yield* shoot({
      id: "done",
      caret: true,
      placeholder: true,
      latest: SHIP.done,
      chip: SHIP.title,
      rows: childRows,
    })
    return keys
  })
