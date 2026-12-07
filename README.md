# Dolly

<a href="docs/dolly.mp4"><img src="docs/dolly-poster.webp" alt="Dolly's Stage view: the film camera, its key light and its frame over the window of the Notes example app" width="100%"></a>

[Watch Dolly filmed with Dolly](docs/dolly.mp4) (27 s, 1080p): its studio plays
a film, orbits the stage, scrubs the timeline, splits an area into a second
lens and tints the window's glass in the shader editor. The film is the `dolly`
project, made with `bun run shoot dolly` and `bun run render dolly product`.

Dolly films apps the way a film is made. The real app is shot with scripted
content, as still keys at high resolution and as clips from its screencast.
Each frame is projected onto a window floating in a three.js stage, and a film
camera with depth of field, bloom, a shoulder, vignette and grain films it
against a virtual clock. Every value in a film is a function of time
(`shotAt(t)`); there are no keyframes.

## What it can film

Dolly films Electron apps. Its camera works through Chromium's debugging
protocol: that is how it takes stills at any scale, reads where elements are and
records the screencast. A web app is filmed the same way, in Chrome for Testing,
since it runs on the same Chromium. Native apps (SwiftUI, AppKit, Windows or
Linux toolkits) cannot be filmed, and neither can apps on another web engine,
such as Tauri's, which uses the system's WebKit on macOS.

## Projects

Dolly is an app, and what it films lives in it as projects: each folder in
`projects/` is one app's production, with how to shoot it and the films made
from it. A project says where its app is: a built Electron app, an Electron app
run from its source, a web address, or a Chromium app already running with its
debugger open. Three come with it:

- `notes`, a small web page with a field and a list, served by Bun: an example
  of stills, a clip and a film written by hand.
- `dolly`, Dolly's own studio served by Vite, showing the Notes film: the clip
  and the film at the top of this page. Shoot `notes` first, since the studio
  shows its takes; the take puts the Notes film's material back as it found it.
- `outer`, Outer's launch film and the loops on its landing page, shot from the
  Outer desktop app.

## Start a project

Give `new` a name and an Electron app, built (a `.app`) or as the folder of its
`package.json`:

```
bun run new my-app "/Applications/My App.app"
bun run new my-app ~/Code/my-app
```

It writes `projects/my-app/shoot.ts`, which opens the app at 1280 × 800 and
records a tour with the cursor passing over it, and `films.ts` with one film,
`loop`: the tour as a seamless loop on a tilted window. Then:

```
bun run shoot my-app
bun run studio
bun run render my-app loop
```

The app opens in a window of its own while it is shot, with its own data, as
when you start it, so set it up with what you want on camera first. Quit it
before shooting: an app that runs one copy at a time hands a second copy over to
the running one, and the shoot stops and says so. An app run from its source is
started with its Electron as `electron .`, so build it first if its main file
is built. Then edit the tour to drive the app, and add stills and films.

## A project

```
projects/<name>/
  shoot.ts    how to open the app and shoot its takes (runs in Bun)
  films.ts    the films made from those takes (runs in the studio and renderer)
  looks/      the looks the studio saves, one file per film
  shaders/    window materials edited in the studio, one file per film
  takes/      what the shoot recorded (not committed)
  renders/    what the renderer wrote (not committed)
```

`shoot.ts` default-exports `defineShoot({ takes })`. A take is an async
function given a `camera`, and what it opens is closed when it ends:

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

`app.page` is the app's window as a Playwright page, so anything Playwright
does works between shots.

- `camera.openElectron({ executable, args, cwd, env, window, page, scale })`
  starts an Electron app with its debugger open. `window` is the size in points,
  1280 × 800 unless set, and optionally where macOS's window controls sit
  (`trafficLights`) and the colour behind the page (`background`). `page` picks
  the app's window by its address when it opens several, and `scale` is what
  stills are taken at, 3 unless set. `camera.openWeb({ url, serve })` opens a
  web page in Chrome for Testing, starting its server first when `serve` names
  one, and `camera.attachTo({ endpoint })` uses a Chromium app already running
  with its debugger open.
- `camera.still(app, { id, marks, field })` saves a key: a screenshot, the
  rectangle of each named locator, and for a text field (`textarea`, `input` or
  anything editable) its caret, its text and where each typed character ends.
  The take's `take.json` is written when the take ends.
- `camera.clip(app, { act, cursorAt, notes })` records the screencast at 2× and
  30 fps while `act` drives the app with a drawn cursor: `take.moveTo`,
  `moveToPoint`, `click`, `type`, `wait`, `mark` and `markOn` (named rectangles
  the film can aim at), `offCamera` (left out of the clip) and
  `loopFrom`/`loopTo`.

A take can also return an Effect program written with the kit in `camera/`
itself, as Outer's do.

`films.ts` default-exports `defineFilms({ app, films })`. A film names its take
and makes a `Film` from it: `shotAt(t)` returns the camera, which keys or clip
frames are on screen and how they cross, the typing reveal, the caret, the
fade, the glitch and the title. The kit in `src/film/` has what films share:
`loopFilm` turns a clip into a seamless loop on a tilted window, `decode` makes
titles that decode letter by letter, `compose` and its voices synthesise a
score, and `math` has the easing and the orbit. A loop film names a `loop`, so
the renderer writes AV1 and H.264 with a poster and the window's mask.

## Commands

Run `bun install` once, then from this folder:

- `bun run new <name> <app>` makes a project for an Electron app, as in
  [Start a project](#start-a-project).
- `bun run shoot <project> [take…]` shoots the project's takes, all of them
  when none is named, into `projects/<project>/takes/<take>/`.
  `--only <a>,<b>` and `--hold` are handed to the takes.
- `bun run studio` opens the studio on http://localhost:4380. Its editors are
  the stage in 3D (Scene), the view through the lens (Lens), the film camera's
  values, the timeline, the twin's keys or clip, the window's shader as a node
  graph, the develop curves and the score. Space plays, arrows step a frame
  (shift for a second), and the pickers or `?project=<name>&film=<id>` open
  another film. Values dragged in the film camera or the graph are saved to
  the project's `looks/<film>.json`, which the renderer reads too.
- The tabs at the top are workspaces, 1–6 on the keyboard, and each is split
  into areas as in Blender. An area's menu at its top left picks its editor;
  drag a border to resize; drag inward from an area's corner to split it, or
  outward across a border into the area beside it to join the two; Ctrl Space
  maximizes the area under the pointer and brings it back. The ⋯ menu splits,
  maximizes and closes areas and resets the workspace. Every Scene area orbits
  on its own, and every Scene and Lens area draws live. Layouts are kept in the
  browser.
- In the studio's Shader editor the graph can be edited. Drag a node by its
  title; drag from an output's dot to an input's to wire them, or from a wired
  input to pull its wire off; `{ }` opens a node's GLSL. A node is one GLSL
  function: its parameters are its inputs, and what it returns and its `out`
  parameters are its outputs; an input with no wire reads zero. Shared
  functions holds the helpers every node can call, Add node starts a new one,
  and Reset puts back the built-in material. A GLSL error shows at its node
  and line while the window keeps the last material that compiled; one that
  compiles is saved to the project's `shaders/<film>.json`, and the renderer
  uses it, stopping with the node and line if it no longer compiles.
- `bun run render <project> <film>` renders a film in headless Chromium on the
  GPU and encodes it with ffmpeg into the project's `renders/`. `--from`/`--to`
  pick frames, `--step 12 --width 1280 --height 720` makes a quick
  contact-sheet pass, `--still --from <frame>` writes one frame, `--master`
  writes ProRes 422 HQ, and `--publish` writes a loop film to the folder the
  project's `shoot.ts` names as `publish`.
- `bun run typecheck` checks the types, and `bun run format` formats the code.

Rendering and the web camera use Playwright's Chrome for Testing
(`bunx playwright install chromium`), or the browser `DOLLY_CHROMIUM` names.

## The Outer project

`projects/outer` films Outer with staged Spaces, Tasks and conversations rather
than anyone's own. Staging them takes what only Outer's source has, its
environment driver, its scripted model server and its harness scenarios, so
this project builds and runs Outer's desktop app from a checkout: the one
`OUTER_CHECKOUT` names, or `../aster` beside this repository. It stops with that
path when it holds no Outer repository. That is this project's choice: Dolly
itself reads no app's source.

- `launch`, 30 s at 3840 × 2160 and 24 fps with a score: a message is typed and
  sent, the window cuts to the Activity panel while the conversation switches
  through the Spaces, each in its own accent, with Tasks running by, and closes
  on the done message and the titles. Its take is `bun run shoot outer launch`.
- `landing-<id>`, one seamless loop per shot on the landing page (`hero`,
  `activity`, `tasks`, `spaces`, `places`, `vc`, `plugins`, `agents`). Their
  clips are `bun run shoot outer landing`, with `--only <id>,<id>` for some of
  them, and `--publish` writes each into the checkout's
  `products/docs/public/shots/`, where the landing page reads it.

Each Outer take starts its own driver environment and scripted model server.

## How a frame is made

1. `shotAt(t)` decides the camera (target, distance, elevation, azimuth, roll,
   focal length, focus, aperture), which keys or clip frames are on screen
   and how they cross, where the caret and the pointer are, the fade, the
   glitch and the title.
2. The window's fragment shader, compiled from its material graph (the
   built-in one, or the film's `shaders/<film>.json`), samples the frames per
   display pixel (2 px per pt): it paints the key's own caret out from the
   `blank` key, reveals the typed line up to the caret, draws the caret and the
   pointer, then shows the image smoothly or as R, G and B subpixel stripes
   when a display pixel covers enough of the frame. It adds the key light's
   pool, a Fresnel sheen and a rim, and writes each pixel's distance from the
   lens into alpha.
3. The film pass gathers depth of field on a golden-angle spiral, blooms what
   is over the threshold, exposes, rolls the highlights off with the shoulder,
   vignettes, adds grain seeded by the frame, tears the scanlines on a cut,
   fades and lays the titles over.
4. A film with a score has it synthesised in an `OfflineAudioContext` from the
   same timeline and normalised to −16 LUFS.
