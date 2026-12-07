import { Effect, FileSystem, Path, Schema } from "effect"

export class ChromiumMissing extends Schema.TaggedError<ChromiumMissing>()(
  "ChromiumMissing",
  { message: Schema.String },
) {}

export const chromiumExecutable = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const configured = process.env["DOLLY_CHROMIUM"]
  if (configured !== undefined && configured !== "") {
    return configured
  }
  const cache = path.join(
    process.env["HOME"] ?? "",
    "Library",
    "Caches",
    "ms-playwright",
  )
  const folders = yield* fs
    .readDirectory(cache)
    .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []))
  const candidates = folders
    .filter((folder) => /^chromium-\d+$/u.test(folder))
    .sort((left, right) => Number(right.slice(9)) - Number(left.slice(9)))
    .map((folder) =>
      path.join(
        cache,
        folder,
        "chrome-mac-arm64",
        "Google Chrome for Testing.app",
        "Contents",
        "MacOS",
        "Google Chrome for Testing",
      ),
    )
  for (const candidate of candidates) {
    if (yield* fs.exists(candidate).pipe(Effect.orElseSucceed(() => false))) {
      return candidate
    }
  }
  return yield* new ChromiumMissing({
    message: `No Chrome for Testing under ${cache}: run bunx playwright install chromium, or set DOLLY_CHROMIUM.`,
  })
})
