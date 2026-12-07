import { Effect, FileSystem, Path, Schema } from "effect"

export class OuterCheckoutMissing extends Schema.TaggedError<OuterCheckoutMissing>()(
  "OuterCheckoutMissing",
  { checkout: Schema.String, message: Schema.String },
) {}

const dollyRoot = (path: Path.Path) =>
  path.resolve(import.meta.dir, "..", "..", "..")

export const outerCheckout = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const checkout = path.resolve(
    process.env.OUTER_CHECKOUT ?? path.join(dollyRoot(path), "..", "aster"),
  )
  const entrypoint = path.join(
    checkout,
    "products",
    "outer",
    "src",
    "entrypoint.ts",
  )
  const found = yield* fs
    .exists(entrypoint)
    .pipe(Effect.orElseSucceed(() => false))
  if (!found)
    return yield* new OuterCheckoutMissing({
      checkout,
      message: `No Outer checkout at ${checkout}: set OUTER_CHECKOUT to the folder of an Outer repository.`,
    })
  return checkout
})

export const docsShots = Effect.gen(function* () {
  const path = yield* Path.Path
  const checkout = yield* outerCheckout
  return path.join(checkout, "products", "docs", "public", "shots")
})
