export type StageMode = "launch" | "landing"

export interface StageArgs {
  readonly mode: StageMode
  readonly only: ReadonlyArray<string> | null
  readonly hold: boolean
}

const valueOf = (args: ReadonlyArray<string>, name: string) => {
  const at = args.indexOf(`--${name}`)
  if (at >= 0) return args[at + 1] ?? null
  const inline = args.find((arg) => arg.startsWith(`--${name}=`))
  return inline === undefined ? null : inline.slice(name.length + 3)
}

export const parseArgs = (args: ReadonlyArray<string>): StageArgs => {
  const only = valueOf(args, "only")
  return {
    mode: args.includes("--landing") ? "landing" : "launch",
    only:
      only === null
        ? null
        : only
            .split(",")
            .map((name) => name.trim())
            .filter((name) => name.length > 0),
    hold: args.includes("--hold"),
  }
}
