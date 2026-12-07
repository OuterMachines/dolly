# Dolly

Cinematic films of your apps, shot from the real app with a film camera.

https://github.com/user-attachments/assets/a840cd2d-bcdf-4d62-9fa6-da1e26619427

Dolly shoots your real app, through Chromium for Electron and web apps and through ScreenCaptureKit and Accessibility for native Mac apps, as still keys at high resolution and as clips of its screen. Any other app can be filmed from a screen recording, made while you use it or brought in as a video. Dolly then projects each frame onto a window floating in a three.js stage and films it with a virtual camera: depth of field, bloom, a highlight shoulder, vignette and grain, against a virtual clock. Every value in a film is a function of time (`shotAt(t)`), so there are no keyframes. Tune the shot, the look and the window's shader in a Blender-style studio, then render H.264, ProRes, or seamless AV1 loops for a web page.

**With an agent:** point your agent at this repo and ask for a film of your app (Electron, web or native Mac apps, or any app from a screen recording). If your app runs only on Windows or Linux, or you have no good way to script its data, give your agent a screen recording of it, or ask it to clone the app in HTML and shoot that with Dolly.

## Contents

- [Install](#install)
- [Quick Start](#quick-start)
- [What It Can Film](#what-it-can-film)
- [Projects](#projects)
- [Shooting](#shooting)
- [Films](#films)
- [Studio](#studio)
- [Rendering](#rendering)
- [How a Frame Is Made](#how-a-frame-is-made)
- [Develop](#develop)

## Install

```sh
git clone https://github.com/OuterMachines/dolly
cd dolly && bun install
bunx playwright install chromium   # Chrome for Testing, for web apps and rendering
```

Rendering encodes with `ffmpeg`, which must be on your `PATH`. Set `DOLLY_CHROMIUM` to use another Chromium instead of Chrome for Testing.

Filming a native Mac app needs Swift (Xcode or its command line tools), which builds Dolly's Mac camera the first time it is used, and Screen Recording and Accessibility turned on for the app you shoot from, such as your terminal, in System Settings → Privacy & Security.

## Quick Start

```sh
bun run new my-app "/Applications/My App.app"   # an Electron or native Mac app, or the folder of its package.json
bun run shoot my-app                             # records the tour into projects/my-app/takes/
bun run studio                                   # http://localhost:4380
bun run render my-app loop                       # writes projects/my-app/renders/
```

`new` writes `projects/my-app/shoot.ts`, which opens the app at 1280 × 800 and records a tour with the cursor passing over it, and `films.ts` with one film, `loop`: the tour as a seamless loop on a tilted window. Then edit the tour to drive the app, and add stills and films.

- **Set the app up first.** It opens in a window of its own with its own data, as when you start it, so put what you want on camera in it before shooting.
- **Quit it before shooting.** An app that runs one copy at a time hands a second copy over to the running one, and the shoot stops and says so.
- **Build a source app first.** An app run from its source starts with its Electron as `electron .`, so build it first if its main file is built.

## What It Can Film

For Chromium apps Dolly's camera works through the debugging protocol: that is how it takes stills at any scale, reads where elements are and records the screencast. For native Mac apps it works through macOS: ScreenCaptureKit records the window, Accessibility finds elements, carets and characters and sizes the window, and real mouse and keyboard events drive the app.

| App | How Dolly opens it |
| --- | --- |
| A built Electron app (`.app`) | `camera.openElectron({ executable })` |
| An Electron app from its source | `camera.openElectron({ executable, args: ["."], cwd })`, as `bun run new` writes it |
| A web app | `camera.openWeb({ url, serve? })` in Chrome for Testing, starting its server first when `serve` names one |
| A Chromium app already running with its debugger open | `camera.attachTo({ endpoint })` |
| A native Mac app (SwiftUI, AppKit, Catalyst, or a Tauri app's window) | `camera.openMac({ app })`, by its `.app` or bundle id |

A native Mac app is filmed as it is on screen, so:

- **Stills are at the screen's scale**, 2× on a Retina screen, not 3×.
- **Its data is its own.** It opens with what it already holds, so set it up first. If it is already running, Dolly films that copy and leaves it open.
- **Hands off while a take runs.** Dolly moves the real mouse and types on the real keyboard into the app's window, and stops the take if another app comes to the front, so no click or key lands elsewhere.
- **Menus, popovers and sheets** are filmed where they fall inside the window.

When nothing can drive an app, Dolly can still take a plain screen recording: you use the app while it records a Mac app's window or the whole screen with your real cursor, or it takes a video you recorded anywhere else. Either becomes an ordinary clip, so a film treats it like any other, with no marks or events to aim at. See [A screen recording](#a-screen-recording).

## Projects

Dolly is an app, and what it films lives in it as projects: each folder in `projects/` is one app's production, with how to shoot it and the films made from it.

```
projects/<name>/
  shoot.ts    how to open the app and shoot its takes (runs in Bun)
  films.ts    the films made from those takes (runs in the studio and renderer)
  looks/      the looks the studio saves, one file per film
  shaders/    window materials edited in the studio, one file per film
  takes/      what the shoot recorded (not committed)
  renders/    what the renderer wrote (not committed)
```

| Example | What it shows |
| --- | --- |
| `notes` | A small web page with a field and a list, served by Bun: stills, a clip and a film written by hand |
| `dolly` | Dolly's own studio served by Vite, showing the Notes film: the film at the top of this page. Shoot `notes` first, since the studio shows its takes |
| `jot` | A native SwiftUI notes app that the shoot builds with Swift: stills and a clip through the Mac camera, and a loop film |

## Shooting

`shoot.ts` default-exports `defineShoot({ takes })`. A take is an async function given a `camera`, and what it opens is closed when it ends:

```ts
import { defineShoot } from "@camera/shoot"

const APP = { executable: "/Applications/My App.app/Contents/MacOS/My App" }

export default defineShoot({
  takes: {
    stills: async (camera) => {
      const app = await camera.openElectron(APP)
      const list = app.page.getByRole("list")
      await camera.still(app, { id: "home", marks: { list } })
      await app.page.getByRole("button", { name: "New" }).click()
      await camera.still(app, { id: "new" })
    },
    tour: async (camera) => {
      const app = await camera.openElectron(APP)
      await camera.clip(app, {
        act: async (take) => {
          await take.wait(800)
          await take.click("new", app.page.getByRole("button", { name: "New" }))
          await take.type("Lunch with Sam")
          await take.wait(1200)
        },
      })
    },
  },
})
```

`app.page` is the app's window as a Playwright page, so anything Playwright does works between shots. A take can also return an Effect program written with the kit in `camera/`.

| Camera | What it does |
| --- | --- |
| `openElectron({ executable, args?, cwd?, env?, window?, page?, scale? })` | Starts an Electron app with its debugger open. `window` is the size in points (1280 × 800 unless set), with optional `trafficLights` and `background`; `page` picks the window by address; `scale` is what stills are taken at (3) |
| `openWeb({ url, serve?, window?, scale? })` | Opens a web page in Chrome for Testing, starting `serve` first |
| `attachTo({ endpoint, page?, window?, scale? })` | Uses a Chromium app already running with its debugger open |
| `still(app, { id, marks?, field? })` | Saves a key: a screenshot, the rectangle of each named locator, and for a text field its caret, its text and where each typed character ends |
| `clip(app, { act, cursorAt?, notes? })` | Records the screencast at 2× and 30 fps while `act` drives the app with a drawn cursor |
| `openMac({ app, args?, window?, quit? })` | Opens a native Mac app by its `.app` or bundle id and sets its window to `window` (1280 × 800 unless set); `quit: false` leaves it open after the take |

| Clip take | What it does |
| --- | --- |
| `take.moveTo(locator, aim?)` · `moveToPoint(point)` | Glides the cursor; `aim` is `{ fx, fy, dx, dy }` within the element |
| `take.click(name, locator, aim?)` | Glides, presses and clicks, and marks the element as an event the film can aim at |
| `take.type(text, delay?)` | Types into the focused element (55 ms a key unless set) |
| `take.drag(name, from, to, milliseconds?)` | Drags with the mouse held, as for sliders, orbits and split handles |
| `take.choose(name, locator, value)` | Picks an option in a `<select>` |
| `take.wait(milliseconds)` | Holds the shot |
| `take.mark(name, rect)` · `markOn(name, locator)` | Names a rectangle at this moment for the film |
| `take.offCamera(run)` | Runs setup that is cut out of the clip |
| `take.loopFrom(seconds)` · `loopTo(seconds)` | Sets where a loop film starts and ends |

`take.json` is written when the take ends, with the window, the keys and their marks, or the clip's frames and events.

### Native Mac apps

`still` and `clip` take a Mac app too. Where a Chromium app has Playwright locators, a Mac app finds elements through Accessibility with `app.find({ role?, name?, identifier?, value?, exact?, index? })`: `role` is the element's kind (`button`, `textField`, `row`, `text` …), `name` its title, label, placeholder or text, and `identifier` the `accessibilityIdentifier` it was given.

```ts
const app = await camera.openMac({ app: "/Applications/Jot.app" })
const draft = app.find({ identifier: "draft" })
await camera.still(app, { id: "empty", field: { element: draft } })
await draft.fill("Film the launch")
await camera.still(app, { id: "typed", field: { element: draft, chars: true } })
await camera.clip(app, {
  act: async (take) => {
    await take.click("field", draft)
    await take.type(" on Friday")
    await take.press("enter")
  },
})
```

| Mac app | What it does |
| --- | --- |
| `app.find(query)` | An element, looked up when it is used; `rect()`, `press()`, `focus()` and `fill(text)` act on it off camera |
| `app.press(keys)` · `app.type(text)` | Presses a key or a chord such as `cmd+shift+z`, or types text, off camera |
| `still(app, { id, marks?, field? })` | `marks` and `field.element` are elements; the field's caret and characters are read through Accessibility |
| `clip(app, { act, cursorAt?, notes? })` | Records the window at the screen's scale while `act` drives it; the take has the clip take's calls with elements for locators, `take.press(keys)` for chords, and no `choose` |

### A screen recording

The worst case, for an app nothing can drive or a screen Dolly can't open: you use it, and Dolly records.

```ts
const app = await camera.openMac({ app: "/Applications/Jot.app" })
await camera.record(app)
await camera.record(await camera.screen(), { seconds: 20 })
await camera.importClip({ file: "recordings/demo.mov" })
```

| Camera | What it does |
| --- | --- |
| `record(app, { seconds?, notes? })` | Records a Mac app's window, or the screen, while you use it, with your real cursor, until you press Enter or for `seconds` |
| `screen()` | The whole main screen, to `record` |
| `importClip({ file, scale?, notes? })` | Makes a clip from a video file, such as a screen recording from Windows or Linux, at 30 fps; `scale` is its pixels per point (2), and the path is from the project's folder |

Run a recording from a terminal to stop it with Enter; anywhere else, give it `seconds`.

## Films

`films.ts` default-exports `defineFilms({ app, films })`. A film names its take and makes a `Film` from it, as `bun run new` writes:

```ts
import { loopFilm } from "@/film/loop"
import { defineFilms } from "@/film/project"

export default defineFilms({
  app: "My App",
  films: [
    {
      id: "loop",
      title: "The tour, looped",
      take: "tour",
      loop: { flat: false, file: "my-app-loop" },
      make: loopFilm("loop", {
        title: "The tour, looped",
        output: { width: 1920, height: 1080 },
        target: [640, 400],
        distance: 2.8,
        elevation: 60,
        azimuth: -14,
        roll: -3,
        focal: 50,
        aperture: 0.8,
        crossfade: 0.6,
        flat: false,
      }),
    },
  ],
})
```

A film's `shotAt(t)` returns the camera, which keys or clip frames are on screen and how they cross, the typing reveal, the caret, the fade, the glitch and the title. [`projects/dolly/film/product.ts`](projects/dolly/film/product.ts) is a whole film written by hand: one continuous camera move timed to the clip's events, with titles at the end.

| Film entry | Meaning |
| --- | --- |
| `id` · `title` | How the studio and `render` name it |
| `take` | The take it is made from |
| `loop?: { flat, file }` | Marks a loop film: `render` writes AV1 and H.264 with a poster and the window's mask, and `--publish` names them `file` |
| `score?: { voices, render }` | A synthesised score, mixed into the render |
| `make(take, lift)` | Builds the `Film` from the loaded take |

| Kit (`src/film/`) | What it does |
| --- | --- |
| `loopFilm(id, shot)` | Turns a clip into a seamless loop on a tilted (or flat) window, the focus following the clip's events |
| `decode(from, to, start, time)` · `settlesAt` | Titles that decode letter by letter |
| `compose` · `click`, `crackle`, `tone`, `thump`, `bell` | Synthesise a score from the film's timeline |
| `orbit`, `smoothstep`, `smootherstep`, `mix`, `logMix`, `mix3`, `hash` (`math`) | Easing, the camera's orbit and seeded noise |
| `clipFrameId`, `findKey`, `findMark` (`take`) | Read a take's frames, keys and marks |

## Studio

`bun run studio` opens the studio on http://localhost:4380. The pickers at the top, or `?project=<name>&film=<id>`, open another film.

| Editor | Shows |
| --- | --- |
| Scene | The stage in 3D: the window, the film camera, its frame, the key light and the focus, orbited on its own |
| Lens | The view through the film camera, live |
| Film camera | The camera's values at the playhead and the look's values, dragged to change |
| Timeline | The film's beats, points, keys and curve; drag to scrub |
| Twin | The keys or clip frames behind the window |
| Shader | The window's material as an editable node graph |
| Develop | The film pass's curves |
| Score | The score's waveform and voices |

- **Workspaces and areas:** the tabs are workspaces, each split into areas as in Blender. An area's menu at its top left picks its editor; drag a border to resize; drag inward from an area's corner to split it, or outward across a border to join it with the area beside it. The ⋯ menu splits, maximizes and closes areas and resets the workspace. Layouts are kept in the browser.
- **Looks:** values dragged in the film camera or the graph are saved to the project's `looks/<film>.json`, which the renderer reads too.
- **Shader graph:** drag a node by its title; drag from an output's dot to an input's to wire them, or from a wired input to pull its wire off; `{ }` opens a node's GLSL. A node is one GLSL function: its parameters are its inputs, and what it returns and its `out` parameters are its outputs; an input with no wire reads zero. Shared functions holds helpers every node can call, Add node starts one, and Reset puts back the built-in material. A GLSL error shows at its node and line while the window keeps the last material that compiled; one that compiles is saved to `shaders/<film>.json`, and the renderer uses it.

| Key | Action |
| --- | --- |
| `Space` | Play or pause |
| `←` / `→` | Step a frame (`⇧` a second) |
| `Home` | Back to the start |
| `1`–`6` | Switch workspace |
| `Ctrl Space` | Maximize the area under the pointer, and back |
| `Esc` | Close the code drawer or a menu |
| `Tab` | Indent in the code drawer |

## Rendering

`bun run render <project> <film>` renders a film in headless Chromium on the GPU and encodes it with ffmpeg into the project's `renders/`.

| Flag | Effect |
| --- | --- |
| `--from <frame>` · `--to <frame>` | Render part of the film |
| `--step <n>` | Every nth frame, for a quick pass |
| `--width <px>` · `--height <px>` | Override the film's output size |
| `--still --from <frame>` | Write one frame as a WebP |
| `--master` | Write ProRes 422 HQ instead of H.264 |
| `--publish` | Write a loop film to the folder the project's `shoot.ts` names as `publish` |
| `--take <name>` | Render from another take |
| `--out <file>` | Write the video somewhere else |

`bun run shoot <project> [take…]` shoots every take when none is named; `--only <a>,<b>` and `--hold` are handed to the takes.

## How a Frame Is Made

1. `shotAt(t)` decides the camera (target, distance, elevation, azimuth, roll, focal length, focus, aperture), which keys or clip frames are on screen and how they cross, where the caret and the pointer are, the fade, the glitch and the title.
2. The window's fragment shader, compiled from its material graph (the built-in one, or the film's `shaders/<film>.json`), samples the frames per display pixel (2 px per pt): it paints the key's own caret out from the `blank` key, reveals the typed line up to the caret, draws the caret and the pointer, then shows the image smoothly or as R, G and B subpixel stripes when a display pixel covers enough of the frame. It adds the key light's pool, a Fresnel sheen and a rim, and writes each pixel's distance from the lens into alpha.
3. The film pass gathers depth of field on a golden-angle spiral, blooms what is over the threshold, exposes, rolls the highlights off with the shoulder, vignettes, adds grain seeded by the frame, tears the scanlines on a cut, fades and lays the titles over.
4. A film with a score has it synthesised in an `OfflineAudioContext` from the same timeline and normalised to −16 LUFS.

## Develop

```sh
bun install
bun run typecheck      # effect-tsgo over src, camera, scripts and projects
bun run format         # Oxfmt
bun run format:check
bun run studio         # Vite dev server for the studio (http://localhost:4380)
```

| Folder | Holds |
| --- | --- |
| `camera/` | The shooting kit: opening apps, stills, clips, the cursor; `camera/mac/` is the Mac camera, in Swift |
| `src/film/` | The film kit: shots, takes, looks, loops, titles, score |
| `src/stage/` | The three.js stage, the window material and the film pass |
| `src/studio/` | The studio |
| `src/render/` | The render page `bun run render` drives |
| `scripts/` | `new`, `shoot` and `render` |

The studio's text is Geist. The film's titles and the studio's figures are OpenMono 1.001 by Anomaly, a build of Iosevka, kept in `src/fonts/openmono/` under the SIL Open Font License 1.1 (`src/fonts/openmono/OFL.txt`).
