import { Console, Effect, Fiber, Path } from "effect"
import { attempt } from "@camera/app"
import { openPanelTask, say, waitForText } from "@projects/outer/stage/app"
import { SPACES } from "@projects/outer/stage/cast"
import { DriverFailed } from "@projects/outer/stage/driver"
import {
  ACTIVITY,
  CHECKLIST_MERGE,
  CLOSING,
  DEV_SHIP,
  FOCUS,
  GREETINGS,
  LAUNCH_DAY,
  LAUNCH_TASKS,
  PUBLISH,
  RELEASE_NOTES_MERGE,
  RUNNER,
  STORIES,
  TAXES,
  type Approval,
} from "@projects/outer/stage/landing-cast"
import {
  askApproval,
  askChoice,
  askMerge,
  approvalAnswered,
  commandRuleAsks,
  conversationOf,
  drain,
  ensurePanel,
  ensureSidebar,
  goTo,
  mergeActions,
  nextOf,
  nodeOf,
  optionButton,
  playLine,
  registerFolders,
  runUnit,
  settleScreen,
  spaceButton,
  switchHarnesses,
  turnOf,
  type Stage,
} from "@projects/outer/stage/landing-stage"
import type { Layout } from "@projects/outer/stage/layout"
import { firstText, type HeldRequest } from "@projects/outer/stage/model"
import { recordClip, type Take } from "@camera/clip"
import type { Environment } from "@projects/outer/stage/setup"
import {
  childFirst,
  createTask,
  end,
  finishCreatingTurn,
  finishTurn,
  message,
  playHistory,
  settleTask,
  taskIdOf,
  type Scene,
} from "@projects/outer/stage/scene"

export const LANDING_HARNESSES = ["claude", "codex", "cursor", "opencode"]

const SHOTS = [
  "spaces",
  "hero",
  "activity",
  "tasks",
  "vc",
  "places",
  "plugins",
  "agents",
] as const

export interface SpaceIdentity {
  readonly id: string
  readonly slug: string
}

const greeted = new Set<string>()

export const greetingFor =
  (spaces: ReadonlyArray<SpaceIdentity>) => (request: HeldRequest) => {
    const text = firstText(request)
    const found = spaces.find((candidate) =>
      text.includes(`"spaceId":"${candidate.id}"`),
    )
    const space = SPACES.find((candidate) => candidate.slug === found?.slug)
    if (space === undefined) return null
    greeted.add(space.name)
    return GREETINGS.get(space.name) ?? null
  }

export const greetEverySpace = (stage: Stage) =>
  Effect.gen(function* () {
    const deadline = Date.now() + 120_000
    while (
      Date.now() < deadline &&
      SPACES.some((space) => !greeted.has(space.name))
    )
      yield* stage.scene.model.heldMaybe(() => false, "1 second")
    const missing = SPACES.filter((space) => !greeted.has(space.name))
    if (missing.length > 0)
      return yield* new DriverFailed({
        command: "greetings",
        message: `No greeting arrived for ${missing.map((space) => space.name).join(", ")}.`,
      })
    return yield* stage.scene.model
      .heldMaybe(() => false, "4 seconds")
      .pipe(Effect.asVoid)
  })

export interface LandingShoot {
  readonly layout: Layout
  readonly environment: Environment
  readonly scene: Scene
  readonly only: ReadonlyArray<string> | null
}

const pause = (seconds: number) =>
  Effect.sleep(`${Math.round(seconds * 1000)} millis`)

const record = <E, R>(
  stage: Stage,
  name: string,
  notes: string,
  cursorAt: { readonly x: number; readonly y: number },
  act: (take: Take) => Effect.Effect<void, E, R>,
) =>
  Effect.gen(function* () {
    const path = yield* Path.Path
    return yield* Effect.scoped(
      recordClip({
        app: stage.scene.app,
        folder: path.join(stage.layout.takes, name),
        name,
        notes,
        cursorAt,
        act,
      }),
    )
  })

const respondWhen = (
  stage: Stage,
  taskId: string,
  label: string,
  text: string,
  closing: string,
) =>
  Effect.gen(function* () {
    const request = yield* nextOf(stage, taskId, label)
    yield* stage.scene.model.respond(request, [message(text)])
    yield* finishTurn(stage.scene, taskId, request, closing)
  })

const visibleText = (take: Take, text: string) =>
  take.app.page
    .getByText(text, { exact: true })
    .filter({ visible: true })
    .last()

const waitText = (take: Take, text: string) =>
  attempt(`wait for ${text}`, () =>
    take.app.page
      .getByText(text, { exact: true })
      .first()
      .waitFor({ timeout: 60000 }),
  )

const switchTo = (take: Take, name: string) =>
  take
    .click(`opens ${name}`, spaceButton(take.app.page, name).first(), {
      fx: 0.35,
    })
    .pipe(
      Effect.andThen(
        attempt(`${name} open`, () =>
          take.app.page
            .locator(
              `textarea[data-outer-prompt-input][aria-label="Message ${name}"]`,
            )
            .first()
            .waitFor({ timeout: 15000 })
            .catch(() => undefined),
        ),
      ),
    )

const outerTile = (stage: Stage) =>
  attempt("outer tile", () =>
    spaceButton(stage.scene.app.page, "Outer").first().boundingBox(),
  ).pipe(
    Effect.map((box) =>
      box === null
        ? { x: 160, y: 160 }
        : { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + 54) },
    ),
  )

const shootSpaces = (stage: Stage) =>
  Effect.gen(function* () {
    yield* goTo(stage, "outer")
    yield* ensurePanel(stage.scene.app, "Tasks")
    yield* settleScreen(stage.scene.app)
    const start = yield* outerTile(stage)
    return yield* record(
      stage,
      "spaces",
      "Starts and ends on Outer with the cursor on the Outer tile, so the whole clip loops; each Space shows its staged conversation and task panel.",
      start,
      (take) =>
        Effect.gen(function* () {
          yield* pause(1.4)
          for (const name of [
            "Design System",
            "Dev",
            "Marketing",
            "Personal",
            "Outer",
          ]) {
            yield* switchTo(take, name)
            yield* pause(name === "Outer" ? 1.6 : 2.3)
          }
          yield* take.moveToPoint(start)
          yield* pause(0.5)
        }),
    )
  })

const approve = (take: Take, approval: Approval) =>
  Effect.gen(function* () {
    yield* take.click(
      `approves ${approval.command[0] ?? ""}`,
      optionButton(take.app.page, /^[A-Z]?Approve$/u),
      { fx: 0.3 },
    )
    yield* waitText(take, approval.after)
    yield* take.markOn("the agent answers", visibleText(take, approval.after))
  })

const shootHero = (stage: Stage) =>
  Effect.gen(function* () {
    const { app } = stage.scene
    const dev = yield* conversationOf(stage, "dev")
    const design = yield* conversationOf(stage, "design-system")
    const marketing = yield* conversationOf(stage, "marketing")
    const personal = yield* conversationOf(stage, "personal")
    yield* goTo(stage, "outer")
    yield* ensurePanel(app, "Tasks")
    yield* settleScreen(app)
    const start = yield* outerTile(stage)
    const clip = yield* record(
      stage,
      "hero",
      "Pi answers in every Space (no harness is named anywhere in this frame); the Dev reply, the focus-ring answer and both approvals are answered live by the scripted model while recording. Starts and ends on Outer, which does not change, so the clip loops.",
      start,
      (take) =>
        Effect.gen(function* () {
          yield* pause(1)
          yield* switchTo(take, "Dev")
          yield* pause(0.8)
          const composer = take.app.page
            .locator(
              'textarea[data-outer-prompt-input][aria-label="Message Dev"]',
            )
            .first()
          yield* take.click("clicks the composer", composer, { fx: 0.25 })
          yield* take.type(CLOSING.typed)
          yield* pause(0.35)
          const reply = yield* Effect.forkScoped(
            respondWhen(
              stage,
              dev,
              "the closing turn",
              CLOSING.reply,
              "Told them.",
            ),
          )
          yield* attempt("send", () => take.app.page.keyboard.press("Enter"))
          yield* take.markOn(
            "sends the message",
            visibleText(take, CLOSING.typed),
          )
          yield* waitText(take, CLOSING.reply)
          yield* take.markOn("Dev answers", visibleText(take, CLOSING.reply))
          yield* Fiber.join(reply)
          yield* pause(1.2)
          yield* switchTo(take, "Design System")
          yield* pause(0.8)
          const picked = yield* Effect.forkScoped(
            respondWhen(
              stage,
              design,
              "the focus ring answer",
              FOCUS.after,
              "Applying it.",
            ),
          )
          yield* take.click(
            "picks Solid outline",
            optionButton(take.app.page, /^[A-Z]?Solid outline/u),
            { fx: 0.25 },
          )
          yield* waitText(take, FOCUS.after)
          yield* take.markOn(
            "Design System answers",
            visibleText(take, FOCUS.after),
          )
          yield* Fiber.join(picked)
          yield* pause(1)
          for (const { name, approval, taskId } of [
            { name: "Marketing", approval: PUBLISH, taskId: marketing },
            { name: "Personal", approval: TAXES, taskId: personal },
          ]) {
            yield* switchTo(take, name)
            yield* pause(0.8)
            const asked = stage.approvals.get(approval.slug)
            if (asked !== undefined)
              yield* Effect.forkScoped(approvalAnswered(stage, approval, asked))
            const answer = yield* Effect.forkScoped(
              respondWhen(
                stage,
                taskId,
                `${name}'s approval`,
                approval.after,
                "Done.",
              ),
            )
            yield* approve(take, approval)
            yield* Fiber.join(answer)
            yield* pause(1)
          }
          yield* switchTo(take, "Outer")
          yield* take.moveToPoint(start)
          yield* pause(1.4)
        }),
    )
    yield* Effect.all([drain(stage, marketing, 8), drain(stage, personal, 8)], {
      concurrency: 2,
      discard: true,
    })
    return clip
  })

interface StartedChild {
  readonly request: HeldRequest
  readonly taskId: string
}

const childRequests = (stage: Stage, goals: ReadonlyArray<string>) =>
  Effect.forEach(goals, (goal) =>
    Effect.gen(function* () {
      const request = yield* childFirst(stage.scene, goal)
      const taskId = yield* taskIdOf(request)
      const started: StartedChild = { request, taskId }
      return started
    }),
  )

const finishChild = (
  stage: Stage,
  child: StartedChild,
  task: {
    readonly end: "settled" | "waiting"
    readonly result: string
    readonly title: string
  },
) =>
  Effect.gen(function* () {
    const { model } = stage.scene
    if (task.end === "waiting") {
      yield* model.respond(child.request, [end(task.result)])
      return
    }
    yield* model.respond(child.request, [settleTask])
    const last = yield* model.next(
      child.taskId,
      child.request,
      `${task.title}'s end`,
    )
    yield* model.respond(last, [end(task.result)])
  })

const panelRow = (take: Take, title: string) =>
  take.app.page
    .locator("button")
    .filter({ hasText: title })
    .filter({ visible: true })
    .last()

const completedHeader = (take: Take) =>
  take.app.page
    .locator("button")
    .filter({ hasText: /^Completed\s*\d+/u })
    .filter({ visible: true })
    .last()

const whereName = (where: string) =>
  where === "here" ? "the MacBook Pro" : where

const shootActivity = (stage: Stage) =>
  Effect.gen(function* () {
    const { app, model } = stage.scene
    yield* goTo(stage, "dev")
    yield* ensurePanel(app, "Tasks")
    yield* say(app, ACTIVITY.person)
    const { request, taskId } = yield* turnOf(stage, "dev", ACTIVITY.person)
    yield* settleScreen(app)
    const clip = yield* record(
      stage,
      "activity",
      "Only the Space panel's task list matters (x from 984). The conversation behind it shows the turn that starts the five tasks. Ends with two tasks waiting on you and three more completed, so it is not a seamless loop.",
      { x: 150, y: 640 },
      (take) =>
        Effect.gen(function* () {
          yield* pause(1.5)
          yield* model.respond(request, [
            createTask(LAUNCH_TASKS.map((task) => nodeOf(stage, task))),
            message(ACTIVITY.reply),
          ])
          const turn = yield* Effect.forkScoped(
            finishCreatingTurn(stage.scene, taskId, request, "Started."),
          )
          for (const task of LAUNCH_TASKS)
            yield* take.markOn(
              `${task.title} starts on ${whereName(task.where)}`,
              panelRow(take, task.title),
            )
          const startedAt = take.now()
          yield* Effect.forEach(
            LAUNCH_TASKS,
            (task, order) =>
              Effect.gen(function* () {
                const [child] = yield* childRequests(stage, [task.goal])
                yield* pause(
                  Math.max(0, startedAt + 2.4 + order * 2.6 - take.now()),
                )
                if (child === undefined) return
                yield* finishChild(stage, child, task)
                yield* pause(0.8)
                yield* take.markOn(
                  task.end === "waiting"
                    ? `${task.title} waits for your review`
                    : `${task.title} finishes`,
                  task.end === "waiting"
                    ? panelRow(take, task.title)
                    : completedHeader(take),
                )
              }),
            { concurrency: "unbounded", discard: true },
          )
          yield* Fiber.join(turn)
          yield* pause(1.5)
        }),
    )
    yield* drain(stage, taskId, 8)
    return clip
  })

const shootTasks = (stage: Stage) =>
  Effect.gen(function* () {
    const { app, model } = stage.scene
    yield* goTo(stage, "dev")
    yield* ensurePanel(app, "Tasks")
    yield* say(app, LAUNCH_DAY.person)
    const { request, taskId } = yield* turnOf(stage, "dev", LAUNCH_DAY.person)
    yield* model.respond(request, [
      createTask([
        nodeOf(stage, {
          key: "launch",
          title: LAUNCH_DAY.title,
          statusLine: LAUNCH_DAY.statusLine,
          goal: LAUNCH_DAY.goal,
          where: "here",
        }),
      ]),
      message(LAUNCH_DAY.reply),
    ])
    yield* finishCreatingTurn(stage.scene, taskId, request, "Started.")
    const rootFirst = yield* childFirst(stage.scene, LAUNCH_DAY.goal)
    const root = yield* taskIdOf(rootFirst)
    yield* waitForText(app, LAUNCH_DAY.reply)
    yield* openPanelTask(app, LAUNCH_DAY.title)
    yield* settleScreen(app)
    const children = LAUNCH_TASKS.map((task) => ({
      ...task,
      goal: `For launch day: ${task.title.toLowerCase()}.`,
    }))
    const clip = yield* record(
      stage,
      "tasks",
      "The panel shows Get launch day ready's thread: its goal as the message from Dev, then the five tasks it splits into and the running count. It starts before the split, so it is not a seamless loop; loop.from is the first moment all five rows are on screen.",
      { x: 150, y: 640 },
      (take) =>
        Effect.gen(function* () {
          yield* pause(1.4)
          yield* model.respond(rootFirst, [
            createTask(children.map((task) => nodeOf(stage, task))),
            message(LAUNCH_DAY.plan),
          ])
          const waiting = yield* Effect.forkScoped(
            finishCreatingTurn(
              stage.scene,
              root,
              rootFirst,
              "Waiting on the five tasks.",
            ),
          )
          for (const task of children)
            yield* take.markOn(
              `${task.title} starts`,
              panelRow(take, task.title),
            )
          const splitAt = take.now()
          yield* take.loopFrom(splitAt)
          yield* Effect.forEach(
            LAUNCH_DAY.settleOrder,
            (key, order) =>
              Effect.gen(function* () {
                const task = children.find((candidate) => candidate.key === key)
                if (task === undefined) return
                const [child] = yield* childRequests(stage, [task.goal])
                yield* pause(
                  Math.max(0, splitAt + 1.2 + order * 1.5 - take.now()),
                )
                if (child === undefined) return
                yield* finishChild(stage, child, { ...task, end: "settled" })
                yield* pause(0.7)
                yield* take.markOn(
                  `${task.title} finishes`,
                  panelRow(take, task.title),
                )
              }),
            { concurrency: "unbounded", discard: true },
          )
          yield* Fiber.join(waiting)
          yield* pause(1.6)
        }),
    )
    const wake = yield* model.heldMaybe(
      (candidate) =>
        candidate.taskId === root &&
        candidate.requestId !== rootFirst.requestId,
      "60 seconds",
    )
    if (wake !== undefined) {
      yield* model.respond(wake, [message(LAUNCH_DAY.done), settleTask])
      const last = yield* model.next(root, wake, "launch day's end")
      yield* model.respond(last, [end(LAUNCH_DAY.done)])
    }
    yield* drain(stage, taskId, 8)
    return clip
  })

const mergeWhenAnswered = (
  stage: Stage,
  asked: { readonly conversation: string; readonly child: string },
  merged: string,
) =>
  Effect.gen(function* () {
    const request = yield* nextOf(stage, asked.conversation, "the merge answer")
    yield* stage.scene.model.respond(request, mergeActions(asked.child, merged))
    yield* finishTurn(stage.scene, asked.conversation, request, "Merged.")
  })

const shootVersionControl = (stage: Stage) =>
  Effect.gen(function* () {
    const { app } = stage.scene
    yield* registerFolders(stage)
    yield* goTo(stage, "dev")
    const notes = yield* askMerge(stage, RELEASE_NOTES_MERGE)
    const notesMerged = yield* Effect.forkScoped(
      mergeWhenAnswered(stage, notes, RELEASE_NOTES_MERGE.merged),
    )
    yield* attempt("merge release notes", () =>
      optionButton(app.page, /^[A-Z]?Merge into Space folder/u).click(),
    )
    yield* Fiber.join(notesMerged)
    yield* waitForText(app, RELEASE_NOTES_MERGE.merged)
    const checklist = yield* askMerge(stage, CHECKLIST_MERGE)
    yield* ensurePanel(app, "Folders")
    yield* settleScreen(app)
    return yield* record(
      stage,
      "vc",
      "The Dev conversation beside the Folders tab: three managed folders, the Space folder and the Git repository outer (Dev's working directory). The merge is real: the task's file lands in the Space folder. Not a seamless loop; the card goes from asked to answered.",
      { x: 1200, y: 760 },
      (take) =>
        Effect.gen(function* () {
          yield* pause(2.4)
          const merged = yield* Effect.forkScoped(
            mergeWhenAnswered(stage, checklist, CHECKLIST_MERGE.merged),
          )
          yield* take.click(
            "says merge",
            optionButton(take.app.page, /^[A-Z]?Merge into Space folder/u),
            { fx: 0.3 },
          )
          yield* waitText(take, CHECKLIST_MERGE.merged)
          yield* take.markOn(
            "the task settles",
            visibleText(take, CHECKLIST_MERGE.merged),
          )
          yield* Fiber.join(merged)
          yield* pause(1.4)
          yield* take.moveTo(
            take.app.page
              .locator("button, [role=button]")
              .filter({ hasText: /^Space folder/u })
              .filter({ visible: true })
              .last(),
            { fx: 0.3 },
          )
          yield* take.markOn(
            "the Space folder",
            take.app.page
              .locator("button, [role=button]")
              .filter({ hasText: /^Space folder/u })
              .filter({ visible: true })
              .last(),
          )
          yield* pause(2.4)
        }),
    )
  })

const joinRunner = (stage: Stage) =>
  runUnit(stage, "ci-runner", [
    {
      id: "ci-token",
      operation: "api.invoke",
      input: {
        operationId: "users.me.spaces.placeTokens.create",
        input: {
          path: { spaceSlug: "dev" },
          body: { address: "127.0.0.1" },
        },
        select: "/data",
      },
      assert: [{ pointer: "/secret", expect: { present: true } }],
    },
    {
      id: "ci-join",
      operation: "env.place-runner",
      input: {
        runner: "ci",
        start: {
          token: { $binding: "ci-token", pointer: "/secret" },
          variables: {
            GITHUB_REPOSITORY: RUNNER.repository,
            GITHUB_RUN_ID: RUNNER.run,
            GITHUB_REF: RUNNER.ref,
            GITHUB_SHA: RUNNER.sha,
          },
          timeout: "2h",
        },
      },
      assert: [{ pointer: "/state", expect: { equals: "running" } }],
    },
  ])

const RUNNER_NAME = `${RUNNER.repository.split("/").at(-1) ?? "outer"} run ${RUNNER.run}`

const shootPlaces = (stage: Stage) =>
  Effect.gen(function* () {
    const { app } = stage.scene
    yield* goTo(stage, "dev")
    yield* ensurePanel(app, "Places")
    yield* settleScreen(app)
    return yield* record(
      stage,
      "places",
      `devbox becomes Dev's default through its place dialog's Make default, then a real machine joins with a token (${RUNNER_NAME}: an exec server the environment driver starts with GitHub job variables). Not a seamless loop.`,
      { x: 1200, y: 760 },
      (take) =>
        Effect.gen(function* () {
          yield* pause(1.4)
          const devbox = take.app.page
            .locator('[aria-label^="devbox, "]')
            .filter({ visible: true })
            .first()
          yield* take.click("opens devbox", devbox, { fx: 0.3 })
          yield* pause(1.2)
          yield* take.click(
            "makes devbox the default",
            take.app.page
              .getByRole("button", { name: "Make default", exact: true })
              .filter({ visible: true })
              .last(),
          )
          yield* pause(0.8)
          const done = take.app.page
            .getByRole("button", { name: "Done", exact: true })
            .filter({ visible: true })
          if ((yield* attempt("dialog", () => done.count())) > 0)
            yield* take.click("closes the dialog", done.last())
          yield* pause(0.6)
          yield* take.markOn("devbox is the default", devbox)
          yield* take.moveToPoint({ x: 1200, y: 780 })
          const join = yield* Effect.forkScoped(joinRunner(stage))
          const row = take.app.page
            .locator(`[aria-label^="${RUNNER_NAME}"]`)
            .filter({ visible: true })
            .last()
          yield* attempt("runner joins", () => row.waitFor({ timeout: 120000 }))
          yield* take.markOn(`${RUNNER_NAME} joins`, row)
          yield* pause(0.6)
          yield* take.moveTo(row, { fx: 0.3 })
          yield* pause(2)
          yield* Fiber.join(join)
        }),
    )
  })

const shootPlugins = (stage: Stage) =>
  Effect.gen(function* () {
    const { app } = stage.scene
    yield* attempt("plugin store", async () => {
      await app.page.locator("[aria-label=Plugins]").first().click()
      await app.page
        .locator('[aria-label="Install GitHub"]')
        .waitFor({ timeout: 20000 })
    })
    yield* settleScreen(app)
    return yield* record(
      stage,
      "plugins",
      "The plugin store, with Claude, Codex and OpenCode installed by the harness switch. GitHub goes from Install to Installed, so the end differs from the start.",
      { x: 1000, y: 120 },
      (take) =>
        Effect.gen(function* () {
          yield* pause(2)
          yield* take.click(
            "installs GitHub",
            take.app.page.locator('[aria-label="Install GitHub"]'),
          )
          yield* waitText(take, "Turn on GitHub")
          yield* pause(1.6)
          yield* take.click(
            "turns GitHub on for Dev",
            take.app.page
              .locator('[aria-label="Enable Dev"]')
              .filter({ visible: true }),
          )
          yield* pause(1.8)
          yield* take.click(
            "done",
            take.app.page
              .getByRole("button", { name: "Done", exact: true })
              .filter({ visible: true })
              .last(),
          )
          yield* pause(0.6)
          yield* take.moveToPoint({ x: 1000, y: 120 })
          yield* take.markOn(
            "GitHub is installed",
            take.app.page.locator('[aria-label="Details for GitHub"]').first(),
          )
          yield* pause(3)
        }),
    )
  })

const openSettings = (take: Take, space: string) =>
  Effect.gen(function* () {
    yield* take.click(
      `opens ${space}'s settings`,
      take.app.page
        .locator("[aria-label=Settings]")
        .filter({ visible: true })
        .last(),
    )
    yield* attempt("settings", () =>
      take.app.page
        .getByText(`${space} space settings`)
        .first()
        .waitFor({ timeout: 15000 }),
    )
    yield* pause(0.3)
    yield* take.offCamera(
      attempt("models load", () =>
        modelPicker(take).waitFor({ timeout: 60000 }),
      ),
    )
    yield* pause(0.4)
    yield* take.markOn(`${space}'s default model`, modelPicker(take))
  })

const closeSettings = (take: Take) =>
  Effect.gen(function* () {
    const close = take.app.page
      .locator('[aria-label="Close space settings"]')
      .filter({ visible: true })
    if ((yield* attempt("settings open", () => close.count())) > 0)
      yield* take.click("closes the settings", close.first())
    yield* take.moveToPoint({ x: 150, y: 640 })
    yield* pause(0.2)
  })

const modelPicker = (take: Take) =>
  take.app.page
    .locator('[aria-label^="Default model:"]')
    .filter({ visible: true })
    .first()

const AGENTS = [
  { label: "Claude", model: "Claude Opus 5.5" },
  { label: "Codex", model: "GPT-6.1-Sol" },
  { label: "Cursor", model: "Scripted Cursor" },
  { label: "OpenCode", model: "Claude Haiku 4.5 (latest)" },
  { label: "Pi", model: "claude-haiku-4-5" },
]

const pickerRect = (take: Take) =>
  attempt("picker rect", () =>
    take.app.page.evaluate(() => {
      const all = document.querySelector('[aria-label="All"]')
      const option = Array.from(
        document.querySelectorAll('[role="option"]'),
      ).find((element) => element.getBoundingClientRect().width > 0)
      if (all === null || option === undefined) return null
      const target = option.getBoundingClientRect()
      let box: Element | null = all
      while (box !== null) {
        const rect = box.getBoundingClientRect()
        if (rect.left <= target.left && rect.right >= target.right) break
        box = box.parentElement
      }
      const rect = (box ?? all).getBoundingClientRect()
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
    }),
  )

const railButton = (take: Take, label: string) =>
  take.app.page
    .locator(`button[aria-label="${label}"]`)
    .filter({ visible: true })
    .last()

const firstOption = (take: Take) =>
  take.app.page.locator('[role="option"]').filter({ visible: true }).first()

const openPicker = (take: Take) =>
  Effect.gen(function* () {
    yield* take.click("clicks the model picker", modelPicker(take), {
      fx: 0.4,
    })
    yield* take.offCamera(
      attempt("picker list", () =>
        railButton(take, "Pi").waitFor({ timeout: 60000 }),
      ),
    )
    const rect = yield* pickerRect(take)
    if (rect !== null) yield* take.mark("opens picker", rect)
  })

const pickAgent = (take: Take, agent: (typeof AGENTS)[number]) =>
  Effect.gen(function* () {
    yield* take.click(`shows ${agent.label}`, railButton(take, agent.label))
    yield* pause(0.35)
    yield* take.click(`picks ${agent.label}`, firstOption(take), { fx: 0.3 })
    yield* take.offCamera(
      attempt(`${agent.label} saved`, () =>
        take.app.page
          .locator(
            `[aria-label="Default model: ${agent.model}"]:not([disabled])`,
          )
          .filter({ visible: true })
          .first()
          .waitFor({ timeout: 60000 }),
      ),
    )
    yield* pause(0.5)
  })

const warmPicker = (stage: Stage) =>
  attempt("warm the model picker", async () => {
    const { page } = stage.scene.app
    await page
      .locator("[aria-label=Settings]")
      .filter({ visible: true })
      .last()
      .click()
    const picker = page
      .locator('[aria-label^="Default model:"]')
      .filter({ visible: true })
      .first()
    await picker.waitFor({ timeout: 120000 })
    await picker.click()
    for (const agent of AGENTS)
      await page
        .locator(`button[aria-label="${agent.label}"]`)
        .filter({ visible: true })
        .last()
        .waitFor({ timeout: 120000 })
    await page.keyboard.press("Escape")
    await page.waitForTimeout(300)
    await page
      .locator('[aria-label="Close space settings"]')
      .filter({ visible: true })
      .first()
      .click()
    await page.waitForTimeout(400)
  })

const shootAgents = (stage: Stage) =>
  Effect.gen(function* () {
    const { app } = stage.scene
    yield* goTo(stage, "dev")
    yield* ensurePanel(app, "Tasks")
    yield* warmPicker(stage)
    yield* settleScreen(app)
    const start = { x: 150, y: 640 }
    return yield* record(
      stage,
      "agents",
      "Dev's settings with all five agents set up through the scripted model server: the picker opens on the whole list, then Claude, Codex, Cursor, OpenCode and Pi are each shown with the rail and picked, each save waiting off camera. Dev starts and ends on Pi with the settings closed, so the clip loops.",
      start,
      (take) =>
        Effect.gen(function* () {
          yield* pause(0.8)
          yield* openSettings(take, "Dev")
          yield* pause(0.4)
          for (const agent of AGENTS) {
            yield* openPicker(take)
            yield* pause(agent === AGENTS[0] ? 1.3 : 0.3)
            yield* pickAgent(take, agent)
          }
          yield* openPicker(take)
          yield* pause(0.9)
          yield* attempt("close list", () =>
            take.app.page.keyboard.press("Escape"),
          )
          yield* pause(0.4)
          yield* closeSettings(take)
          yield* take.moveToPoint(start)
          yield* pause(0.8)
        }),
    )
  })

const stageBase = (stage: Stage) =>
  Effect.gen(function* () {
    const { app } = stage.scene
    yield* greetEverySpace(stage)
    yield* commandRuleAsks(stage, PUBLISH)
    yield* commandRuleAsks(stage, TAXES)
    for (const story of STORIES) {
      yield* goTo(stage, story.slug)
      for (const line of story.lines) yield* playLine(stage, story.slug, line)
      yield* Console.log(`film stage: ${story.slug} staged`)
    }
    yield* goTo(stage, "dev")
    yield* playHistory(stage.scene)
    yield* playLine(stage, "dev", DEV_SHIP)
    yield* Console.log("film stage: dev staged")
    yield* goTo(stage, "design-system")
    yield* askChoice(
      stage,
      "design-system",
      FOCUS.person,
      FOCUS.text,
      FOCUS.prompt,
      { id: "ring", label: FOCUS.prompt },
      FOCUS.options,
    )
    for (const approval of [PUBLISH, TAXES]) {
      yield* goTo(stage, approval.slug)
      stage.approvals.set(approval.slug, yield* askApproval(stage, approval))
    }
    yield* ensureSidebar(app)
    yield* goTo(stage, "outer")
    yield* ensurePanel(app, "Tasks")
  })

export const shootLanding = (shoot: LandingShoot) =>
  Effect.gen(function* () {
    const stage: Stage = {
      layout: shoot.layout,
      environment: shoot.environment,
      scene: shoot.scene,
      conversations: new Map(),
      approvals: new Map(),
    }
    const wanted = shoot.only ?? SHOTS
    const unknown = wanted.filter(
      (name) => !SHOTS.some((shot) => shot === name),
    )
    if (unknown.length > 0)
      return yield* new DriverFailed({
        command: "landing",
        message: `Unknown shots: ${unknown.join(", ")}. The shots are ${SHOTS.join(", ")}.`,
      })
    const startedAt = Date.now()
    const elapsed = () => `${Math.round((Date.now() - startedAt) / 1000)} s`
    yield* stageBase(stage)
    yield* Console.log(`film stage: landing staged (${elapsed()})`)
    let switched = false
    const switchOnce = Effect.suspend(() =>
      switched
        ? Effect.void
        : switchHarnesses(stage).pipe(
            Effect.tap(() =>
              Effect.sync(() => {
                switched = true
              }),
            ),
          ),
    )
    for (const name of SHOTS) {
      if (!wanted.includes(name)) continue
      if (name === "spaces") yield* shootSpaces(stage)
      if (name === "hero") yield* shootHero(stage)
      if (name === "activity") yield* Effect.scoped(shootActivity(stage))
      if (name === "tasks") yield* Effect.scoped(shootTasks(stage))
      if (name === "vc") yield* Effect.scoped(shootVersionControl(stage))
      if (name === "places") yield* Effect.scoped(shootPlaces(stage))
      if (name === "plugins") {
        yield* switchOnce
        yield* shootPlugins(stage)
      }
      if (name === "agents") {
        yield* switchOnce
        yield* shootAgents(stage)
      }
      yield* Console.log(`film stage: ${name} recorded (${elapsed()})`)
    }
    return yield* Effect.void
  })
