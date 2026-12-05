<br>

<p align="center">
  <img src="./public/favicon.svg" width="96" alt="Blobble logo">
</p>

<h1 align="center">Blobble</h1>

<p align="center">
  Use chopsticks to gather the oil drops on a bowl of soup into one big drop, as fast as you can.
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license"></a>
</p>

<br>

<p align="center">
  <img src="./public/og.png" width="720" alt="Blobble gameplay">
</p>

Every kid has done it: nudge the little drops of oil floating on a bowl of soup together with your chopsticks until they all become one big drop. Blobble turns that into a timed challenge. Every bowl can be shared as a link, so friends can play the exact same bowl and see who is fastest.

## How to play

- Press the mouse button or touch the screen to dip the chopsticks into the soup; let go to lift them out. The pointer sits on the round hand holding the chopsticks, and the tip reaches ahead of it, so your finger never hides the oil you are moving.
- Move slowly and the oil clings to the chopsticks and follows along. Move too fast and it tears apart, or the chopsticks slide right through it.
- When two drops touch they usually merge quickly, but about 40% of the time a thin film of soup keeps them apart and they stick together along a seam. Poke the seam with the chopsticks to make them pop into one.
- The bowl is done once all the oil is a single drop, and your time is shown.
- Keyboard shortcuts: `R` for a new bowl, `D` to switch between light and dark, `M` to turn the sound on or off (it starts off).

## Features

- **Real soup and oil simulation**: each drop is a cluster of particles held together by surface tension (double density relaxation, Clavet et al. 2005), so stretching, tearing, merging and the wobble afterwards all emerge naturally. The chopsticks stir the soup underneath, and the soup carries the oil.
- **Drops that stick without merging**: the film of soup trapped between two drops is simulated. Proteins in the broth slow down how fast it drains (the Marangoni effect), so two drops can sit side by side until the film is poked, squeezed, or eventually breaks on its own.
- **Rendered with WebGL**: the oil is splatted into a density field, then a shader draws the clear oil, the bright rims, ripples and the chopsticks.
- **Share the same bowl**: every bowl comes from a seed. A shared link carries the seed and your time, so friends open the exact same bowl. Share cards follow the light or dark theme; post the link to LINE, Threads, Facebook or X, or save the card as an image.
- **Where you stand**: after each bowl you see what share of all finishes your time beat, with the spread of times. The server keeps nothing but counts of finishes per tenth of a second and per millisecond (Cloudflare Workers + D1); no accounts, no names.
- **No audio files**: the "plop" of a merge and the finishing chime are synthesized live with Web Audio.

## Development

```sh
pnpm dev          # the game only; the percentage is hidden without the API
pnpm dev:worker   # build, then serve the game and the API with a local D1 database
pnpm test:unit
```

### First deploy

```sh
pnpm exec wrangler login
pnpm exec wrangler d1 create blobble-db   # put the printed database_id into wrangler.jsonc
pnpm deploy                               # applies migrations/, then deploys
```

