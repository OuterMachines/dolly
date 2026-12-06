export type Where = "sandbox" | "here" | "devbox" | "staging"

export interface LineTask {
  readonly key: string
  readonly title: string
  readonly statusLine: string
  readonly goal: string
  readonly where: Where
  readonly end: "settled" | "waiting" | "running"
  readonly result: string
}

export interface Line {
  readonly person: string
  readonly reply: string
  readonly tasks: ReadonlyArray<LineTask>
  readonly done?: string
}

export interface SpaceStory {
  readonly slug: string
  readonly lines: ReadonlyArray<Line>
}

const greeting = (name: string, offer: string) =>
  `Hi, I'm Outer. This is where I work in your ${name} Space: ${offer}, and I'll keep you posted on them.`

export const GREETINGS = new Map([
  [
    "Outer",
    "Hi, I'm Outer. This is your Main Space: tell me anything, and I'll hand it to the right Space and tell you when it's done.",
  ],
  ["Dev", greeting("Dev", "ask me about the code, hand me fixes and releases")],
  [
    "Design System",
    greeting("Design System", "ask me about the components, hand me changes"),
  ],
  [
    "Marketing",
    greeting("Marketing", "ask me anything, hand me posts and pages"),
  ],
  ["Personal", greeting("Personal", "ask me anything, hand me errands")],
])

const settled = (
  key: string,
  title: string,
  statusLine: string,
  goal: string,
  result: string,
): LineTask => ({
  key,
  title,
  statusLine,
  goal,
  where: "sandbox",
  end: "settled",
  result,
})

const running = (
  key: string,
  title: string,
  statusLine: string,
  goal: string,
  where: Where = "sandbox",
): LineTask => ({
  key,
  title,
  statusLine,
  goal,
  where,
  end: "running",
  result: "",
})

export const STORIES: ReadonlyArray<SpaceStory> = [
  {
    slug: "outer",
    lines: [
      {
        person: "Help me plan launch week.",
        reply: "Planning it now.",
        tasks: [
          settled(
            "plan",
            "Plan launch week",
            "🗓️ Planning",
            "Plan launch week across Dev, Marketing and Design System.",
            "Launch week is planned in launch-week.md.",
          ),
        ],
        done: "Launch week is planned: the beta goes to staging first, then the launch post, the Mac app and the docs, with the last day kept for fixes. It's in launch-week.md.",
      },
      {
        person: "What did I miss?",
        reply:
          "The beta built overnight and the end-to-end tests on devbox are nearly through. Two things need you: the launch post in Marketing is ready to publish once you say so, and Personal needs your OK to share your tax documents.",
        tasks: [],
      },
    ],
  },
  {
    slug: "design-system",
    lines: [
      {
        person: "Fix the contrast failures from yesterday's audit.",
        reply: "Fixing them now.",
        tasks: [
          settled(
            "contrast",
            "Fix 3 contrast failures",
            "🎨 Contrast",
            "Fix the three contrast failures from yesterday's audit.",
            "Fixed the three contrast failures.",
          ),
        ],
        done: "Fixed the 3 contrast failures. Every component passes AA now.",
      },
      {
        person: "Export the icon set as SVG and PNG.",
        reply: "Exporting it now.",
        tasks: [
          settled(
            "icons",
            "Export the icon set",
            "🖼️ Exporting",
            "Export the icon set as SVG and PNG at 1x, 2x and 3x.",
            "Exported 148 icons.",
          ),
        ],
        done: "The icon set is exported: 148 icons as SVG and PNG at 1x, 2x and 3x, in exports/icons.",
      },
      {
        person: "Move every component to the new colour tokens.",
        reply: "Moving them over now.",
        tasks: [
          running(
            "tokens",
            "Move components to the new colour tokens",
            "🎨 Tokens",
            "Move every component to the new colour tokens.",
          ),
        ],
      },
    ],
  },
  {
    slug: "marketing",
    lines: [
      {
        person: "Draft the launch post, “Introducing Outer”.",
        reply: "Drafting it now.",
        tasks: [
          settled(
            "post",
            "Draft the launch post",
            "✍️ Drafting",
            "Draft the launch post, Introducing Outer, with a screenshot and a link to the beta.",
            "The draft is in posts/introducing-outer.md.",
          ),
        ],
        done: "The draft of “Introducing Outer” is ready in posts/introducing-outer.md: 640 words, with a screenshot and a link to the beta.",
      },
      {
        person: "Write the changelog for the beta.",
        reply: "Writing it now.",
        tasks: [
          settled(
            "changelog",
            "Write the changelog",
            "📝 Changelog",
            "Write the beta's changelog, grouped by what people use.",
            "The changelog is in changelog.md.",
          ),
        ],
        done: "The changelog for the beta is in changelog.md: 12 changes, grouped by what people use.",
      },
      {
        person:
          "Update outer.computer for the launch, and re-shoot the product shots from the beta.",
        reply:
          "Started both: the site update and new product shots from the beta.",
        tasks: [
          running(
            "site",
            "Update outer.computer for the launch",
            "🌐 Site",
            "Update outer.computer for the launch.",
          ),
          running(
            "shots",
            "Re-shoot the product shots",
            "📸 Shots",
            "Re-shoot the product shots from the beta.",
          ),
        ],
      },
    ],
  },
  {
    slug: "personal",
    lines: [
      {
        person: "Sort my inbox.",
        reply: "Sorting your inbox now.",
        tasks: [
          settled(
            "inbox",
            "Sort the inbox",
            "📥 Inbox",
            "Sort the inbox and say what needs me.",
            "41 new, 3 need you.",
          ),
        ],
        done: "Your inbox is sorted: 41 new, 3 need you. The accountant asked about your home office, the dentist wants you to confirm Thursday, and the lease renewal needs a signature.",
      },
      {
        person:
          "My 2:10 flight to Austin on Friday was canceled. Can you rebook it?",
        reply: "On it. I'll find the next flight that day.",
        tasks: [
          settled(
            "flight",
            "Rebook the flight",
            "✈️ Rebooking",
            "Rebook Friday's canceled flight to Austin on the next flight that day.",
            "Rebooked on the 4:40, seat 12A.",
          ),
        ],
        done: "Rebooked: your Friday flight to Austin now leaves at 4:40, seat 12A. The confirmation is in your email.",
      },
      {
        person:
          "Find a dinner spot for Friday, somewhere quiet near the hotel.",
        reply:
          "Looking now. I'll come back with a few places and hold a table at the best one.",
        tasks: [
          running(
            "dinner",
            "Find a dinner spot for Friday",
            "🍽️ Dinner",
            "Find a quiet dinner spot near the hotel for Friday and hold a table.",
          ),
        ],
      },
    ],
  },
]

export const DEV_SHIP: Line = {
  person:
    "Ship the beta tonight: run the tests on devbox, build and sign the Mac app here, and put it on staging once both pass.",
  reply: "Started Ship the beta on devbox. I'll tell you when it's on staging.",
  tasks: [
    running(
      "ship",
      "Ship the beta",
      "🚀 Shipping",
      "Tests on devbox, then staging",
      "devbox",
    ),
  ],
}

type ChoiceOption = {
  readonly id: string
  readonly label: string
  readonly description: string
  readonly recommended: boolean
}

const FOCUS_OPTIONS: ReadonlyArray<ChoiceOption> = [
  {
    id: "solid",
    label: "Solid outline",
    description: "2px accent outline, 2px offset",
    recommended: true,
  },
  {
    id: "glow",
    label: "Soft glow",
    description: "Soft accent glow, no offset",
    recommended: false,
  },
]

export const FOCUS = {
  person: "The new tokens need a focus ring. Show me two options.",
  text: "Two focus rings for the new tokens. Pick one and I'll apply it to every component.",
  prompt: "Which focus ring should the components use?",
  options: FOCUS_OPTIONS,
  pick: "Solid outline",
  after: "Solid outline it is. Applying it to every component now.",
}

export interface Approval {
  readonly slug: string
  readonly person: string
  readonly reply: string
  readonly title: string
  readonly statusLine: string
  readonly goal: string
  readonly command: ReadonlyArray<string>
  readonly text: string
  readonly result: string
  readonly after: string
}

export const PUBLISH: Approval = {
  slug: "marketing",
  person: "Looks good. Publish the launch post.",
  reply: "Publishing “Introducing Outer” now.",
  title: "Publish “Introducing Outer”",
  statusLine: "📣 Publishing",
  goal: "Publish posts/introducing-outer.md with scripts/publish-post.sh.",
  command: ["scripts/publish-post.sh", "posts/introducing-outer.md"],
  text: "Publishing “Introducing Outer” posts it publicly, so it waits for your OK.",
  result: "Published “Introducing Outer”.",
  after: "“Introducing Outer” is live on outer.computer/blog.",
}

export const TAXES: Approval = {
  slug: "personal",
  person: "Get my tax documents together for the accountant.",
  reply: "I'll put your 2025 tax documents in one folder for the accountant.",
  title: "Share the tax folder",
  statusLine: "🧾 Taxes",
  goal: "Share the 2025 tax folder with the accountant.",
  command: ["scripts/share-folder.sh", "Taxes/2025", "accountant"],
  text: "Sharing your tax folder sends it outside, so it waits for your OK.",
  result: "Shared the 2025 tax folder.",
  after: "Shared. The accountant has your W-2, 1099s and receipts.",
}

export const CLOSING = {
  typed: "I'm closing my laptop.",
  reply: "Go ahead. devbox and staging carry on.",
}

export interface LaunchTask {
  readonly key: string
  readonly title: string
  readonly statusLine: string
  readonly goal: string
  readonly where: Where
  readonly end: "settled" | "waiting"
  readonly result: string
}

export const LAUNCH_TASKS: ReadonlyArray<LaunchTask> = [
  {
    key: "e2e",
    title: "Run the end-to-end tests",
    statusLine: "🧪 Testing",
    goal: "212 scenarios against the beta",
    where: "devbox",
    end: "settled",
    result: "All 212 scenarios passed on devbox.",
  },
  {
    key: "mac",
    title: "Build and sign the Mac app",
    statusLine: "🔏 Signing",
    goal: "Signed and notarized",
    where: "here",
    end: "waiting",
    result: "The Mac app is built, signed and notarized.",
  },
  {
    key: "notes",
    title: "Write the release notes",
    statusLine: "📝 Notes",
    goal: "What's new since beta 7",
    where: "here",
    end: "settled",
    result: "The release notes are written.",
  },
  {
    key: "docs",
    title: "Update the docs for the beta",
    statusLine: "📚 Docs",
    goal: "New install steps and screenshots",
    where: "devbox",
    end: "waiting",
    result: "The docs have the new install steps and screenshots.",
  },
  {
    key: "staging",
    title: "Check the beta on staging",
    statusLine: "🔎 Staging",
    goal: "Smoke test before the launch",
    where: "staging",
    end: "settled",
    result: "The beta works on staging.",
  },
]

export const ACTIVITY = {
  person: "Start the launch checks.",
  reply:
    "Starting them: tests and docs on devbox, the Mac app and notes here, and the beta on staging.",
}

export const LAUNCH_DAY = {
  person: "Get Outer ready for launch day.",
  reply: "Started Get launch day ready. I'll tell you as each part lands.",
  title: "Get launch day ready",
  statusLine: "🚀 Launch day",
  goal: "Get Outer ready for launch day: split the work into Tasks on the right computers and see each one through.",
  plan: "Five tasks, on devbox, this Mac and staging.",
  done: "Launch day is ready: tests pass, the app is signed, the notes and docs are written, and staging is checked.",
  settleOrder: ["notes", "e2e", "docs", "mac", "staging"],
}

export interface MergeAsk {
  readonly person: string
  readonly reply: string
  readonly title: string
  readonly statusLine: string
  readonly goal: string
  readonly file: string
  readonly content: string
  readonly ready: string
  readonly prompt: string
  readonly merged: string
}

export const RELEASE_NOTES_MERGE: MergeAsk = {
  person:
    "Write the 0.9.0 release notes, and check with me before they go into the Space folder.",
  reply:
    "Writing them now. I'll check with you before they go into the Space folder.",
  title: "Write the 0.9.0 release notes",
  statusLine: "📝 Notes",
  goal: "Write the 0.9.0 release notes in release-notes/0.9.0.md.",
  file: "folder/release-notes/0.9.0.md",
  content: "# Outer 0.9.0\n\n- Tasks run on every computer you pair.\n",
  ready: "The 0.9.0 release notes are written.",
  prompt: "Merge the release notes into the Space folder?",
  merged:
    "Merged into the Space folder, and the release notes task is settled.",
}

export const CHECKLIST_MERGE: MergeAsk = {
  person:
    "Write the launch checklist, and check with me before it goes into the Space folder.",
  reply:
    "Writing it now. I'll check with you before it goes into the Space folder.",
  title: "Write the launch checklist",
  statusLine: "✅ Checklist",
  goal: "Write the launch checklist in launch-checklist.md.",
  file: "folder/launch-checklist.md",
  content: "# Launch checklist\n\n- [ ] Beta on staging\n- [ ] Launch post\n",
  ready:
    "The launch checklist is written: 18 steps, from the staging install to the post.",
  prompt: "Merge the launch checklist into the Space folder?",
  merged: "Merged into the Space folder, and the checklist task is settled.",
}

export const MERGE_OPTIONS: ReadonlyArray<ChoiceOption> = [
  {
    id: "merge",
    label: "Merge into Space folder",
    description: "Outer keeps every version",
    recommended: true,
  },
  {
    id: "later",
    label: "Not yet",
    description: "It stays on this task's branch",
    recommended: false,
  },
]

export const MANAGED_FOLDERS = [
  { name: "Release notes", handle: "release-notes" },
  { name: "Site", handle: "site" },
  { name: "Docs", handle: "docs" },
]

export const RUNNER = {
  repository: "founder/outer",
  run: "1287",
  ref: "refs/heads/main",
  sha: "9f3c2a1",
}

export const AGENT_HARNESSES = ["claude", "codex", "cursor", "opencode"]

export interface TourTask {
  readonly key: string
  readonly title: string
  readonly statusLine: string
  readonly goal: string
  readonly where: Where
  readonly result: string
}

export interface TourStop {
  readonly slug: string
  readonly name: string
  readonly person: string
  readonly reply: string
  readonly tasks: ReadonlyArray<TourTask>
}

export const TOUR: ReadonlyArray<TourStop> = [
  {
    slug: "design-system",
    name: "Design System",
    person: "Get the components ready for the launch.",
    reply: "On it: tokens here, sprites on devbox, snapshots on staging.",
    tasks: [
      {
        key: "buttons",
        title: "Update the button tokens",
        statusLine: "🎨 Buttons",
        goal: "Move the button tokens to the new palette.",
        where: "here",
        result: "The button tokens use the new palette.",
      },
      {
        key: "sprites",
        title: "Rebuild the icon sprites",
        statusLine: "🖼️ Sprites",
        goal: "Rebuild the icon sprites from the exported set.",
        where: "devbox",
        result: "The icon sprites are rebuilt.",
      },
      {
        key: "snapshots",
        title: "Snapshot every component",
        statusLine: "📸 Snapshots",
        goal: "Snapshot every component against the beta on staging.",
        where: "staging",
        result: "Every component is snapshotted.",
      },
    ],
  },
  {
    slug: "marketing",
    name: "Marketing",
    person: "Get the launch assets together.",
    reply:
      "Starting them: images here, links on staging, the press kit on devbox.",
    tasks: [
      {
        key: "images",
        title: "Resize the launch images",
        statusLine: "🖼️ Images",
        goal: "Resize the launch images for every social card.",
        where: "here",
        result: "The launch images are resized.",
      },
      {
        key: "links",
        title: "Check the site's links",
        statusLine: "🔗 Links",
        goal: "Check every link on outer.computer against staging.",
        where: "staging",
        result: "Every link on the site works.",
      },
      {
        key: "press",
        title: "Build the press kit",
        statusLine: "📦 Press kit",
        goal: "Build the press kit from the product shots.",
        where: "devbox",
        result: "The press kit is built.",
      },
    ],
  },
  {
    slug: "personal",
    name: "Personal",
    person: "Clear my errands before the launch.",
    reply: "Doing both now.",
    tasks: [
      {
        key: "receipts",
        title: "File this month's receipts",
        statusLine: "🧾 Receipts",
        goal: "File this month's receipts in the taxes folder.",
        where: "here",
        result: "This month's receipts are filed.",
      },
      {
        key: "dentist",
        title: "Confirm the dentist for Thursday",
        statusLine: "🦷 Dentist",
        goal: "Confirm Thursday's dentist appointment by email.",
        where: "here",
        result: "The dentist is confirmed for Thursday.",
      },
    ],
  },
]
