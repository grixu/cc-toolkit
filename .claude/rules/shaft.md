---
paths:
  - "docs/src/components/shaft/**"
  - "docs/src/components/Landing.astro"
---
# Shaft: the live 3D scene on the landing page

The look, the motion and when stills replace the scene are settled in `docs/DESIGN.md` § Shaft scene. This file covers the code.

## Where things are

- `Shaft.astro`: markup, copy and the loader. `start.ts`: start-up order and the frame loop. `world.ts`: assembles the scene.
- `floors/`: one file per plugin floor, plus its props. `figure/`: the model, the rig and the poses. `environment/`: wall, tiles, sparks.
- Text comes from `docs/src/lib/lifecycle.ts`, in both languages. The scene itself holds no words.

## Floors

- A floor is a `Floor` object (`floors/floor.ts`): `script` for the figure, `build(kit)` for the props, `end` for the final frame.
- `update`, `grips`, `carry`, `shot` and `light` depend only on the time they are given. Scrolling back and the stills jump straight to a moment, so never accumulate state between frames. For scattered props use `createRandom(seed)` from `shapes.ts`, not `Math.random()`, or the stills will not match.
- Every floor opens with the shared jump; time its own keys after `ARRIVAL.lookUp` (`figure/performance.ts`).
- To add, remove or reorder a floor, change `order.ts`, `floors/index.ts`, `CORE_PLUGINS` in `environment/uniforms.ts` and `CONDUITS` in `environment/wall.ts` together, and add both stills.
- Build props from code (`shapes.ts`). A new model or texture adds to the download, so ask first.

## Figure

- `figure.glb.bin` is generated and gzipped; `figure/download.ts` unpacks it in the browser. Change `figure/build_figure.py` and rebuild with the commands in its docstring; it needs `brand/character/build.py` from the grixu-dev repository.
- A new pose goes in `figure/poses.ts`. Use a `Grip` to keep a hand on a moving prop.

## three.js

- Import from `three/webgpu` and `three/tsl`, never plain `three`. `ShaderMaterial`, `onBeforeCompile` and `EffectComposer` do not work with this renderer.
- The version is pinned. Before upgrading, recheck `showEverything` and `shadowWarmUps` in `world.ts`: they work around how r188 compiles shaders.
- Colours come from CSS tokens through `palette.material(token)` or `palette.tone(token)`, so the theme switch reaches them. Surface colours are the `--shaft-*` tokens in `shaft.css`.
- Never add or remove a light, or toggle `castShadow` on one, while the scene runs: every material recompiles. Dim it through `intensity`.
- No `transmission` materials: they draw every opaque object a second time.
- Draw many copies of a shape as one mesh with `mesh.count` and an `InstancedBufferAttribute`, moved in the shader (`environment/tiles.ts` is the smallest example). Set `frustumCulled = false` on it: the bounds do not know where the shader puts the copies.
- Shader nodes are typed `Node` (`any`) on purpose; three's own types reject chained arithmetic.
- Set `data-live` only after `world.drawAhead()`. The first draw builds the shadow and post-processing shaders, and the GPU stalls on them for up to a second after `render` returns.
- Every shader must be ready before the floor comes into view. Props added in `build` get that from `prepare`; anything created later stalls a frame.

## Page

- The live conditions exist twice: `media.ts` and the media queries in `shaft.css`. Change both.
- `FEET` and `FADE_IN` in `scroll.ts` repeat in the height of `.shaft-poster`. Change both, or the figure jumps when 3D takes over from the image.
- Load three.js only through the dynamic `import('./start')`, so the text and the first image never wait for it. The figure downloads beside it, but only once the still is painted: a `preload` in the head delayed the first image on phones by 0.6 s.
- Browsers reuse files in `_astro/` for an hour, then refresh them in the background (`docs/public/_headers`). This is safe only because their names carry a hash, so never give a file there a fixed name. Do not add `immutable` or a long `max-age`: the rule also covers a 404 served during a deploy.

## Checking a change

There are no automated tests for the scene. In the dev server (`pnpm -C docs dev`):

- `?webgl` forces the WebGL2 fallback, `?lite` the phone quality. Look at both.
- `?debug` stops the loop; `__shaft.seek({ camera: 1, lift: 1, floor: 1, time: 3 })` in the console shows one moment. Without `?debug` the next frame overwrites it.
- Check both themes, a wide screen, a phone in portrait, reduced motion, and scrolling back up in the middle of a performance.
- Measure frame times on the built page (`pnpm -C docs build`), not in the dev server. Look for a long frame at each landing. For loading, start a new browser profile and throttle to 1.6 Mbit/s and a 4× slower CPU: warm shader caches hide the stalls.

After a visible change, render the stills in `still/` again, in both themes. With `?debug`: `__shaft.world.resize({ width: 3600, height: 1080 })`, `seek` to the floor's `end` (`clock: 7.2`; for the hero `{ camera: 0, clock: 0, intro: 0 }`), then crop the middle 2520×1080 of the canvas and save it as `<floor>-<theme>.webp` at quality 72.
