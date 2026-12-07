import { Console, Effect, FileSystem, Path, Schema } from "effect"
import type { Page } from "playwright"
import { attempt, type App } from "@camera/app"
import { openSpace, say, waitForText } from "@projects/outer/stage/app"
import { SPACES } from "@projects/outer/stage/cast"
import { DriverFailed } from "@projects/outer/stage/driver"
import type { Layout } from "@projects/outer/stage/layout"
import {
  AGENT_HARNESSES,
  MANAGED_FOLDERS,
  MERGE_OPTIONS,
  type Approval,
  type Line,
  type MergeAsk,
  type Where,
} from "@projects/outer/stage/landing-cast"
import {
  lastText,
  type Action,
  type HeldRequest,
} from "@projects/outer/stage/model"
import { finishRun } from "@camera/process"
import {
  renamed,
  type Environment,
  type HarnessFile,
} from "@projects/outer/stage/setup"
import {
  SANDBOX,
  childFirst,
  conversationReply,
  createTask,
  end,
  finishCreatingTurn,
  finishTurn,
  message,
  settleTask,
  taskIdOf,
  type Scene,
} from "@projects/outer/stage/scene"

export interface Stage {
  readonly layout: Layout
  readonly environment: Environment
  readonly scene: Scene
  readonly conversations: Map<string, string>
  readonly approvals: Map<string, AskedApproval>
}

const placeOf = (stage: Stage, where: Where) => {
  const { computers } = stage.scene
  if (where === "here") return `${SANDBOX}@${computers.here}`
  if (where === "devbox") return `${SANDBOX}@${computers.devbox}`
  if (where === "staging") return `${SANDBOX}@${computers.staging}`
  return SANDBOX
}

export interface NodeSpec {
  readonly key: string
  readonly title: string
  readonly statusLine: string
  readonly goal: string
  readonly where: Where
}

export const nodeOf = (stage: Stage, task: NodeSpec): Schema.Json => ({
  key: task.key,
  title: task.title,
  statusLine: task.statusLine,
  goal: { statement: task.goal, details: null },
  place: placeOf(stage, task.where),
})

export const conversationOf = (stage: Stage, slug: string) => {
  const found = stage.conversations.get(slug)
  return found === undefined
    ? Effect.fail(
        new DriverFailed({
          command: "conversation",
          message: `The ${slug} conversation has not taken a turn yet.`,
        }),
      )
    : Effect.succeed(found)
}

export const turnOf = (stage: Stage, slug: string, text: string) =>
  conversationReply(stage.scene, text).pipe(
    Effect.tap(({ taskId }) =>
      Effect.sync(() => stage.conversations.set(slug, taskId)),
    ),
  )

export const nextOf = (stage: Stage, taskId: string, label: string) =>
  stage.scene.model.held(label, (request) => request.taskId === taskId)

export const playLine = (stage: Stage, slug: string, line: Line) =>
  Effect.gen(function* () {
    const { app, model } = stage.scene
    yield* say(app, line.person)
    const { request, taskId } = yield* turnOf(stage, slug, line.person)
    if (line.tasks.length === 0) {
      yield* model.respond(request, [message(line.reply)])
      yield* finishTurn(stage.scene, taskId, request, "Answered.")
      yield* waitForText(app, line.reply)
      return
    }
    yield* model.respond(request, [
      createTask(line.tasks.map((task) => nodeOf(stage, task))),
      message(line.reply),
    ])
    const turnEnd = yield* finishCreatingTurn(
      stage.scene,
      taskId,
      request,
      "Started.",
    )
    for (const task of line.tasks) {
      const child = yield* childFirst(stage.scene, task.goal)
      const childId = yield* taskIdOf(child)
      if (task.end === "settled") {
        yield* model.respond(child, [settleTask])
        const last = yield* model.next(childId, child, `${task.title}'s end`)
        yield* model.respond(last, [end(task.result)])
      } else if (task.end === "waiting")
        yield* model.respond(child, [end(task.result)])
    }
    yield* waitForText(app, line.reply)
    if (line.tasks.every((task) => task.end === "running")) return
    const wake = yield* model.heldMaybe(
      (candidate) =>
        candidate.taskId === taskId &&
        candidate.requestId !== turnEnd.requestId,
      "40 seconds",
    )
    if (wake === undefined) return
    if (line.done === undefined) {
      yield* model.respond(wake, [end("Noted.")])
      return
    }
    yield* model.respond(wake, [message(line.done)])
    yield* finishTurn(stage.scene, taskId, wake, "Told them.")
    yield* waitForText(app, line.done)
  })

export const drain = (stage: Stage, taskId: string, seconds: number) =>
  Effect.gen(function* () {
    const deadline = Date.now() + seconds * 1000
    while (Date.now() < deadline) {
      const request = yield* stage.scene.model.heldMaybe(
        (candidate) => candidate.taskId === taskId,
        "1 second",
      )
      if (request !== undefined)
        yield* stage.scene.model.respond(request, [end("Noted.")])
    }
  })

export const goTo = (stage: Stage, slug: string) =>
  openSpace(stage.scene.app, slug)

export const askChoice = (
  stage: Stage,
  slug: string,
  person: string,
  text: string,
  prompt: string,
  field: { readonly id: string; readonly label: string },
  options: ReadonlyArray<Schema.Json>,
) =>
  Effect.gen(function* () {
    const { app, model } = stage.scene
    yield* say(app, person)
    const { request, taskId } = yield* turnOf(stage, slug, person)
    yield* model.respond(request, [
      {
        tool: "send_message",
        input: {
          text,
          question: {
            prompt,
            fields: [{ ...field, kind: "choice", options: [...options] }],
          },
        },
      },
    ])
    yield* finishTurn(stage.scene, taskId, request, "Asked.")
    yield* waitForText(app, text)
  })

const PASS_ON = /"passOn": "([^"]+)"/u

export const askApproval = (stage: Stage, approval: Approval) =>
  Effect.gen(function* () {
    const { app, model } = stage.scene
    yield* say(app, approval.person)
    const { request, taskId } = yield* turnOf(
      stage,
      approval.slug,
      approval.person,
    )
    yield* model.respond(request, [
      createTask([
        nodeOf(stage, {
          key: "work",
          title: approval.title,
          statusLine: approval.statusLine,
          goal: approval.goal,
          where: "here",
        }),
      ]),
      message(approval.reply),
    ])
    const turnEnd = yield* finishCreatingTurn(
      stage.scene,
      taskId,
      request,
      "Started.",
    )
    const child = yield* childFirst(stage.scene, approval.goal)
    const childId = yield* taskIdOf(child)
    yield* model.respond(child, [
      { tool: "bash", input: { command: approval.command.join(" ") } },
    ])
    const wake = yield* model.held(
      `${approval.title}'s card`,
      (candidate) =>
        candidate.taskId === taskId &&
        candidate.requestId !== turnEnd.requestId &&
        PASS_ON.test(lastText(candidate)),
    )
    const passOn = PASS_ON.exec(lastText(wake))?.[1] ?? ""
    yield* model.respond(wake, [
      {
        tool: "send_message",
        input: { text: approval.text, question: { passOn } },
      },
    ])
    yield* finishTurn(stage.scene, taskId, wake, "Shown.")
    yield* waitForText(app, approval.text)
    const asked: AskedApproval = { conversation: taskId, child, childId }
    return asked
  })

export interface AskedApproval {
  readonly conversation: string
  readonly child: HeldRequest
  readonly childId: string
}

export const approvalAnswered = (
  stage: Stage,
  approval: Approval,
  asked: AskedApproval,
) =>
  Effect.gen(function* () {
    const { model } = stage.scene
    const after = yield* model.next(
      asked.childId,
      asked.child,
      `${approval.title} after its approval`,
    )
    yield* model.respond(after, [settleTask])
    const last = yield* model.next(
      asked.childId,
      after,
      `${approval.title}'s end`,
    )
    yield* model.respond(last, [end(approval.result)])
  })

export const commandRuleAsks = (stage: Stage, approval: Approval) =>
  stage.environment.driver.call({
    args: ["api", "invoke", "users.me.spaces.executionSettings.configure"],
    input: {
      path: { spaceSlug: approval.slug },
      body: {
        kind: "configure_place_permissions",
        placeId: SANDBOX,
        choice: "ask_for_approval",
        commandRules: [
          { prefix: [approval.command[0] ?? ""], decision: "ask" },
        ],
      },
    },
    select: "/status",
  })

export const askMerge = (stage: Stage, ask: MergeAsk) =>
  Effect.gen(function* () {
    const { app, model } = stage.scene
    yield* say(app, ask.person)
    const { request, taskId } = yield* turnOf(stage, "dev", ask.person)
    yield* model.respond(request, [
      createTask([
        nodeOf(stage, {
          key: "work",
          title: ask.title,
          statusLine: ask.statusLine,
          goal: ask.goal,
          where: "sandbox",
        }),
      ]),
      message(ask.reply),
    ])
    const turnEnd = yield* finishCreatingTurn(
      stage.scene,
      taskId,
      request,
      "Started.",
    )
    const child = yield* childFirst(stage.scene, ask.goal)
    const childId = yield* taskIdOf(child)
    yield* model.respond(child, [
      { tool: "write", input: { path: ask.file, content: ask.content } },
    ])
    const written = yield* model.next(childId, child, `${ask.title} written`)
    yield* model.respond(written, [end(ask.ready)])
    const wake = yield* model.held(
      `${ask.title}'s result`,
      (candidate) =>
        candidate.taskId === taskId &&
        candidate.requestId !== turnEnd.requestId,
    )
    yield* model.respond(wake, [
      {
        tool: "send_message",
        input: {
          text: ask.ready,
          question: {
            prompt: ask.prompt,
            fields: [
              {
                id: "merge",
                label: ask.prompt,
                kind: "choice",
                options: MERGE_OPTIONS,
              },
            ],
          },
        },
      },
    ])
    yield* finishTurn(stage.scene, taskId, wake, "Asked.")
    yield* waitForText(app, ask.ready)
    return { conversation: taskId, child: childId }
  })

export const mergeActions = (
  child: string,
  merged: string,
): ReadonlyArray<Action> => [
  { tool: "task_files", input: { action: "merge", taskId: child } },
  { tool: "update_task", input: { action: "settle", taskId: child } },
  message(merged),
]

const escapeText = (text: string) =>
  text.replaceAll(/[.*+?^${}()|[\]\\]/gu, "\\$&")

export const spaceButton = (page: Page, name: string) => {
  const space = SPACES.find((candidate) => candidate.name === name)
  if (name === "Outer" || space === undefined)
    return page
      .locator(`button[aria-label="${name}"]`)
      .filter({ visible: true })
  return page
    .locator("button")
    .filter({
      hasText: new RegExp(
        `^${escapeText(name)}${escapeText(space.description ?? "")}$`,
        "u",
      ),
    })
    .filter({ visible: true })
}

export const optionButton = (page: Page, label: RegExp) =>
  page
    .locator("button")
    .filter({ hasText: label })
    .filter({ visible: true })
    .last()

export const ensureSidebar = (app: App) =>
  attempt("sidebar", async () => {
    const create = app.page.locator('[aria-label="Create Space"]')
    if (await create.isVisible()) return
    await app.page.locator("[aria-label=Spaces]").first().click()
    await create.waitFor({ timeout: 10000 })
  })

export const ensurePanel = (app: App, tab: string) =>
  attempt("panel", async () => {
    const { page } = app
    const tabs = page.locator("[aria-label=Tasks]").filter({ visible: true })
    for (let tries = 0; tries < 4 && (await tabs.count()) === 0; tries += 1) {
      await page.evaluate(() => {
        for (const element of document.querySelectorAll("[data-film-header]"))
          element.removeAttribute("data-film-header")
        const header = Array.from(document.querySelectorAll("button")).find(
          (button) => {
            const box = button.getBoundingClientRect()
            return (
              box.top < 80 &&
              box.left > 300 &&
              box.width > 0 &&
              /^Outer( · |$)/u.test((button.textContent ?? "").trim())
            )
          },
        )
        header?.setAttribute("data-film-header", "")
      })
      await page.locator("[data-film-header]").first().click()
      await page.waitForTimeout(900)
    }
    await tabs.first().waitFor({ timeout: 15000 })
    await page
      .locator(`[aria-label="${tab}"]`)
      .filter({ visible: true })
      .last()
      .click()
    await page.waitForTimeout(500)
  })

export const settleScreen = (app: App) =>
  attempt("settle screen", async () => {
    await app.page.mouse.move(720, 2)
    await app.page.evaluate(async () => {
      await document.fonts.ready
      await new Promise((resolve) => setTimeout(resolve, 700))
    })
  })

const scenario = (
  id: string,
  steps: ReadonlyArray<Schema.Json>,
): Schema.Json => ({
  id,
  lane: "L2",
  budgetMs: 300000,
  prerequisites: ["The film stage's environment is running"],
  artifacts: { shows: id },
  requires: [],
  steps: [...steps],
})

export const runUnit = (
  stage: Stage,
  name: string,
  steps: ReadonlyArray<Schema.Json>,
) => stage.environment.runUnits(name, [scenario(name, steps)])

const KEPT_STEPS =
  /^(account-|space-(?!local-computer)|scripted-key$|model-listed$|execution-choice$)/u
const StepId = Schema.Struct({ id: Schema.String })
const JsonRecord = Schema.Record(Schema.String, Schema.Json)
const isJsonRecord = Schema.is(JsonRecord)

const harnessSteps = (file: HarnessFile, slug: string) => {
  const configure = renamed(file.configure, { slug, name: slug })
  if (!isJsonRecord(configure) || !Array.isArray(configure.steps)) return []
  return configure.steps
    .filter((step) => Schema.is(StepId)(step) && KEPT_STEPS.test(step.id))
    .map(
      (step): Schema.Json =>
        isJsonRecord(step)
          ? {
              ...Object.fromEntries(Object.entries(step)),
              acceptError: "operation_failed",
              assert: [{ pointer: "", expect: { present: true } }],
            }
          : step,
    )
}

const AGENT_SPACE = "dev"

export const switchHarnesses = (stage: Stage) =>
  Effect.forEach(
    AGENT_HARNESSES,
    (name) =>
      Effect.gen(function* () {
        const harness = stage.environment.others.find(
          (other) => other.name === name,
        )
        if (harness === undefined)
          return yield* new DriverFailed({
            command: "harness",
            message: `The ${name} harness was not loaded.`,
          })
        yield* runUnit(
          stage,
          `harness-${name}`,
          harnessSteps(harness.file, AGENT_SPACE),
        )
        return yield* Console.log(`film stage: ${AGENT_SPACE} has ${name}`)
      }),
    { discard: true },
  ).pipe(
    Effect.andThen(
      runUnit(
        stage,
        "harness-pi",
        harnessSteps(stage.environment.harness, AGENT_SPACE).filter(
          (step) => Schema.is(StepId)(step) && step.id === "execution-choice",
        ),
      ),
    ),
  )

const SpaceId = Schema.String

export const registerFolders = (stage: Stage) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const { driver } = stage.environment
    const spaceId = yield* driver.read(
      {
        args: ["api", "invoke", "spaces.list"],
        select: "/data/spaces",
      },
      Schema.Array(Schema.Struct({ id: SpaceId, slug: Schema.String })),
    )
    const dev = spaceId.find((space) => space.slug === "dev")
    if (dev === undefined)
      return yield* new DriverFailed({
        command: "spaces.list",
        message: "The Dev Space is not listed.",
      })
    for (const folder of MANAGED_FOLDERS) {
      const folderId = yield* driver.read(
        {
          args: ["api", "invoke", "spaceFolders.register"],
          input: {
            body: {
              spaceId: dev.id,
              displayName: folder.name,
              mentionHandle: folder.handle,
              boundaryRequirement: null,
              family: "materializable_file_tree",
              kindId: "outer.native.managed-file-tree",
              descriptorSchemaVersion: "managed-file-tree-descriptor.v1",
              descriptor: {},
              credentialBinding: null,
            },
          },
          select: "/data/folderId",
        },
        Schema.String,
      )
      yield* driver.call({
        args: ["api", "invoke", "spaceFolders.attach"],
        input: { body: { folderId, spaceId: dev.id } },
        select: "/status",
      })
    }
    const repository = path.join(stage.layout.run, "repos", "outer")
    yield* fs
      .makeDirectory(repository, { recursive: true })
      .pipe(
        Effect.mapError(
          (cause) =>
            new DriverFailed({ command: "repository", message: cause.message }),
        ),
      )
    yield* fs
      .writeFileString(
        path.join(repository, "README.md"),
        "# Outer\n\nAgents that work for you.\n",
      )
      .pipe(
        Effect.mapError(
          (cause) =>
            new DriverFailed({ command: "repository", message: cause.message }),
        ),
      )
    const git = (args: ReadonlyArray<string>) =>
      finishRun({
        executable: "git",
        args: [
          "-c",
          "user.name=Founder",
          "-c",
          "user.email=founder@outer.test",
          "-c",
          "init.defaultBranch=main",
          ...args,
        ],
        cwd: repository,
      }).pipe(
        Effect.mapError(
          (cause) =>
            new DriverFailed({ command: "git", message: cause.message }),
        ),
      )
    yield* git(["init", "-q"])
    yield* git(["add", "README.md"])
    yield* git(["commit", "-q", "-m", "Start Outer"])
    return yield* driver.call({
      args: ["api", "invoke", "users.me.spaces.update"],
      input: {
        path: { spaceSlug: "dev" },
        body: { workingDirectory: repository },
      },
      select: "/status",
    })
  })
