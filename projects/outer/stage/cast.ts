export interface CastSpace {
  readonly slug: string
  readonly name: string
  readonly description: string | null
  readonly avatar: string
  readonly color: string
}

export const MAIN_SPACE = "outer"
export const FILM_SPACE = "dev"

export const SPACES: ReadonlyArray<CastSpace> = [
  {
    slug: "outer",
    name: "Outer",
    description: null,
    avatar: "outer",
    color: "white",
  },
  {
    slug: "dev",
    name: "Dev",
    description: "Code and releases",
    avatar: "dev",
    color: "sky",
  },
  {
    slug: "design-system",
    name: "Design System",
    description: "Tokens and icons",
    avatar: "design",
    color: "indigo",
  },
  {
    slug: "marketing",
    name: "Marketing",
    description: "The site and launch",
    avatar: "marketing",
    color: "coral",
  },
  {
    slug: "personal",
    name: "Personal",
    description: "Inbox, trips and taxes",
    avatar: "personal",
    color: "amber",
  },
]

export const THIS_COMPUTER = "MacBook Pro"
export const DEVBOX = "devbox"
export const STAGING = "staging"

export type HistoryWork =
  | { readonly kind: "none" }
  | {
      readonly kind: "settled" | "waiting"
      readonly title: string
      readonly statusLine: string
      readonly goal: string
      readonly result: string
    }
  | {
      readonly kind: "scheduled"
      readonly title: string
      readonly goal: string
      readonly cron: string
    }

export interface Exchange {
  readonly person: string
  readonly reply: string
  readonly work: HistoryWork
}

export const TIMEZONE = "America/Los_Angeles"

export const HISTORY: ReadonlyArray<Exchange> = [
  {
    person: "The app icon looks blurry in the Dock.",
    reply:
      "The Dock was scaling up the 512 px icon. I rebuilt the set from the 1024 px source, so it is sharp on every display now.",
    work: {
      kind: "settled",
      title: "Fix the blurry app icon",
      statusLine: "🎨 Fixing icon",
      goal: "Rebuild the app icon set from the 1024 px source.",
      result: "Rebuilt the icon set from the 1024 px source.",
    },
  },
  {
    person: "Can you move us off the old places API before it goes away?",
    reply:
      "Done. All 14 call sites use the new places API and the old client is deleted. The tests pass on devbox.",
    work: {
      kind: "settled",
      title: "Move off the old places API",
      statusLine: "🧭 Migrating",
      goal: "Move every call site to the new places API and delete the old client.",
      result: "Moved 14 call sites and deleted the old client.",
    },
  },
  {
    person: "Sign-in errors just say “Something went wrong”.",
    reply:
      "Sign-in now says what failed, a wrong password, an expired code or no connection, and what to do next.",
    work: {
      kind: "settled",
      title: "Clearer sign-in errors",
      statusLine: "🔑 Sign-in errors",
      goal: "Make each sign-in error say what failed and what to do next.",
      result: "Each sign-in error now names its cause and the next step.",
    },
  },
  {
    person: "Keep our dependencies up to date every Monday.",
    reply:
      "Every Monday at 9 I will update the dependencies on devbox and tell you only if something breaks.",
    work: {
      kind: "scheduled",
      title: "Update dependencies",
      goal: "Update the dependencies on devbox and report anything that breaks.",
      cron: "0 9 * * 1",
    },
  },
  {
    person: "And build the app every night.",
    reply:
      "The nightly build runs at 2 AM on devbox. You will hear from me only if it fails.",
    work: {
      kind: "scheduled",
      title: "Nightly build",
      goal: "Build the app on devbox and report a failure.",
      cron: "0 2 * * *",
    },
  },
  {
    person: "Why is the first launch so slow?",
    reply:
      "The Gateway prepared every plugin before the window opened. It now prepares them in the background, so the first launch is about 3 seconds faster.",
    work: {
      kind: "settled",
      title: "Speed up the first launch",
      statusLine: "⚡ Launch speed",
      goal: "Prepare plugins in the background so the first window opens sooner.",
      result: "Plugins now prepare in the background.",
    },
  },
  {
    person: "Is staging up to date?",
    reply:
      "Staging runs last night's build, 0.10.0-beta.3, and every check is green.",
    work: { kind: "none" },
  },
  {
    person: "The settings window flickers in dark mode.",
    reply:
      "It painted one white frame before the theme loaded. It opens dark now.",
    work: {
      kind: "settled",
      title: "Fix the settings flicker",
      statusLine: "🌗 Flicker",
      goal: "Stop the settings window painting white before the theme loads.",
      result: "The settings window opens dark.",
    },
  },
  {
    person: "Does devbox have room for the nightly builds?",
    reply:
      "devbox has 412 GB free. The nightly build keeps the last seven builds, about 9 GB.",
    work: { kind: "none" },
  },
  {
    person: "Draft the release notes for the beta.",
    reply:
      "The draft is ready for you to read. I grouped it by what people will notice first.",
    work: {
      kind: "waiting",
      title: "Draft the beta release notes",
      statusLine: "📝 Release notes",
      goal: "Draft the beta's release notes, grouped by what people notice first.",
      result: "The draft is ready for review.",
    },
  },
  {
    person: "Remind me what changed this week.",
    reply:
      "A sharp app icon, the new places API, clearer sign-in errors, a faster first launch and no more flicker in settings.",
    work: { kind: "none" },
  },
  {
    person: "Anything blocking the beta?",
    reply:
      "Nothing. The tests are green on devbox and the Mac app signs cleanly. The release notes are waiting on you.",
    work: { kind: "none" },
  },
]

export const SHIP = {
  typed: "Ship the beta tonight.",
  reply: "On it. Tests on devbox, the Mac app signed here, then staging.",
  title: "Ship the beta",
  statusLine: "🚀 Shipping",
  goal: "Ship the beta tonight: run the tests on devbox, sign the Mac app on the MacBook Pro, then install it on staging.",
  tests: {
    key: "tests",
    title: "Run the tests on devbox",
    statusLine: "🧪 Testing",
    goal: "Run the full test suite on devbox.",
    result: "All 2,318 tests passed on devbox.",
  },
  sign: {
    key: "sign",
    title: "Sign the Mac app",
    statusLine: "🔏 Signing",
    goal: "Build and sign the Mac app on the MacBook Pro.",
    result: "The Mac app is built, signed and notarized.",
  },
  install: {
    key: "install",
    title: "Install the beta on staging",
    statusLine: "📦 Installing",
    goal: "Install the signed beta on staging once the tests pass and the app is signed.",
    result: "The beta is installed on staging.",
  },
  plan: "Running the tests on devbox and signing the Mac app here. Staging waits for both.",
  shipped:
    "Tests passed on devbox, the Mac app is signed and notarized, and the beta is installed on staging.",
  closing: "I'm closing my laptop.",
  away: "Go ahead. devbox and staging carry on.",
  done: "The beta is on staging. Tests passed on devbox and the Mac app is signed.",
}
