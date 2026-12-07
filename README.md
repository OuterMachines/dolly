# Stagehand

Stagehand makes Outer's launch film and the landing page's loops the way a
film is made: the real Outer desktop app is shot with scripted content, as
still keys at 4× and as clips from its screencast, each frame is projected
onto a window floating in a three.js stage, and a film camera with depth of field, bloom, a shoulder,
vignette and grain films it against a virtual clock. Every value in a film is
a function of time (`shotAt(t)`); there are no keyframes.

## Films

- `launch` (`src/film/timeline.ts`), 30 s at 3840 × 2160 and 24 fps with a
  score: a message is typed and sent, the window cuts to the Activity panel
  while the conversation switches through the Spaces, each in its own accent,
  with Tasks running by, and closes on the done message and the titles. The
  cuts are scanline glitches, and "It works for you." decodes into
  outer.computer.
- `landing-<id>` (`src/film/landing.ts`), one seamless loop per shot on the
  landing page (`hero`, `activity`, `tasks`, `spaces`, `places`, `vc`,
  `plugins`, `agents`), filmed on a tilted window with a rack focus that
  follows what happens in the clip.

## The Outer checkout

Takes are shot from an Outer checkout: its desktop app, its environment driver
and scripted model server, its harness scenarios and its logo. `stage` and
`render --landing` read the checkout named by `OUTER_CHECKOUT`, or `../aster`
beside this repository when it is not set, and stop with that path when it
holds no Outer repository. Landing loops are written into that checkout's
`products/docs/public/shots/`, where the landing page reads them.

## Commands

Run `bun install` once, then from this folder:

- `bun run stage` shoots the launch film's take from the real desktop app into
  `takes/launch/`; `stage:landing` shoots the landing clips into
  `takes/landing/<id>/`, and `-- --only <id>,<id>` shoots some of them. Each
  run starts its own driver environment and scripted model server.
- `bun run dev` opens the studio on http://localhost:4380:
  the stage with its film camera, the view through the lens, the twin's keys
  or clip, the window's shader as a node graph, the develop curves and the
  score. Space plays, arrows step a frame (shift for a second), 1–6 change
  page, and the film picker or `?film=<id>` opens another film. Values you
  drag in the inspector or the graph are saved to `src/film/looks/<film>.json`,
  which the renderer reads too.
- `bun run render` renders the launch film in headless Chromium on the GPU and
  encodes it with ffmpeg into `renders/`. `--from`/`--to` pick frames,
  `--step 12 --width 1280 --height 720` makes a quick contact-sheet pass and
  `--master` writes ProRes 422 HQ. `--film landing-<id> --landing` renders a
  landing loop into the Outer checkout's `products/docs/public/shots/` as AV1
  and H.264, with its poster and the window's mask.
- `bun run typecheck` checks the types, and `bun run format` formats the code.

## How a frame is made

1. `shotAt(t)` decides the camera (target, distance, elevation, azimuth, roll,
   focal length, focus, aperture), which keys or clip frames are on screen
   and how they cross, where the caret and the pointer are, the fade, the
   glitch and the title.
2. The window's fragment shader samples the frames per display pixel (2 px per
   pt): it paints the key's own caret out from the `blank` key, reveals the
   typed line up to the caret, draws the caret and the pointer, then shows the
   image smoothly or as R, G and B subpixel stripes when a display pixel covers
   enough of the frame. It adds the key light's pool, a Fresnel sheen and a
   rim, and writes each pixel's distance from the lens into alpha.
3. The film pass gathers depth of field on a golden-angle spiral, blooms what
   is over the threshold, exposes, rolls the highlights off with the shoulder,
   vignettes, adds grain seeded by the frame, tears the scanlines on a cut,
   fades and lays the titles over.
4. The score is synthesised in an `OfflineAudioContext` from the same
   timeline (ticks under the caret, keys under the typing, a crackle on each
   cut, the decode's ticks, a pad and a sub) and normalised to −16 LUFS.
