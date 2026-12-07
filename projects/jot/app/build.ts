import { mkdirSync } from "node:fs"
import { join } from "node:path"

const INFO = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>ai.outermachines.dolly.jot</string>
  <key>CFBundleName</key><string>Jot</string>
  <key>CFBundleExecutable</key><string>Jot</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
`

const run = (command: ReadonlyArray<string>) => {
  const done = Bun.spawnSync([...command], { stderr: "pipe" })
  if (done.exitCode !== 0)
    throw new Error(`${command[0]} failed:\n${done.stderr.toString()}`)
}

export const buildJot = async () => {
  const source = join(import.meta.dir, "Jot.swift")
  const app = join(import.meta.dir, "build", "Jot.app")
  const binary = join(app, "Contents", "MacOS", "Jot")
  const built = Bun.file(binary)
  if (
    (await built.exists()) &&
    built.lastModified >= Bun.file(source).lastModified
  )
    return app
  console.log("dolly: building Jot")
  mkdirSync(join(app, "Contents", "MacOS"), { recursive: true })
  await Bun.write(join(app, "Contents", "Info.plist"), INFO)
  run([
    "/usr/bin/xcrun",
    "swiftc",
    "-O",
    "-parse-as-library",
    "-swift-version",
    "5",
    "-o",
    binary,
    source,
  ])
  run(["/usr/bin/codesign", "--force", "--sign", "-", app])
  return app
}
