# Football Career

*A game by Mandarina Games.*

A football career game for the browser: play a footballer's life from academy youngster to
retirement, on and off the pitch. Matches are played in 3D on our own match engine, an
evolution of the open-source game GameplayFootball (see [Acknowledgements](#acknowledgements)).
All clubs, leagues, sponsors and players are fictional.

The game is HTML5 (TypeScript + [Three.js](https://threejs.org/), built with [Vite](https://vite.dev/)),
so it runs on desktop and mobile browsers without installing anything, and can be wrapped for
app stores later (Tauri/Electron/Capacitor).

## Playing

You need [Node.js](https://nodejs.org/) 22 LTS (or 20.19+) and a browser with WebGL 2
(Chrome, Edge, Firefox, Safari).

```bash
git clone https://github.com/jukimv1986/FootballGrounds.git
cd FootballGrounds
npm install
npm run dev          # then open http://localhost:5173
```

(Or download the repository as a ZIP from GitHub, unzip it and run the last two commands in that
folder.) `npm run build` produces a static site in `dist/` that can be hosted anywhere.

- **Career**: create your footballer and live his career (see below). Share a season or legacy
  card, or send a "can you beat my career?" link that starts a friend on the same setup.
- **Daily challenge**: one short scenario a day, the same for everyone ("1–0 down at 80', win it"),
  with streaks and a shareable result.
- **Quick match**: pick two clubs, kits and controllers and play a match.
- **Goal clips**: every goal replay is saved as a short video with the match sound, to share as
  it is or as a vertical version for TikTok, Reels and Shorts.
- **How to play**: tips during your first match (or any time from the title screen) teach the
  controls with your own keys, pad buttons or touch buttons, plus an easy practice match.
- **Match atmosphere**: a crowd that reacts to the game and commentary captions; spoken
  commentary can be switched on in Settings → Audio.
- **Settings**: graphics quality, audio, camera, gameplay and key bindings.

After the first visit the game loads from the browser's cache and also works offline.

Controls (keyboard, rebindable in Settings → Controls):

| Key | With the ball | Without the ball |
|---|---|---|
| Arrows | move | move |
| S | short pass | pressure |
| W | through pass | keeper rush |
| A | high pass / cross | sliding tackle |
| D | shot | team pressure |
| E / C | sprint / dribble | sprint |
| Q | switch player | switch player |
| Esc | pause | pause |

Set pieces are taken by hand when your player is the taker (in a quick match that includes the
kick-off): press a pass button to play them. Gamepads (standard
mapping) and on-screen touch controls (phones/tablets) are supported.

## Career mode

You start at 15–16 in a club's youth academy in the country and city you choose, and play until
you retire:

- **Football**: training sessions (fitness, speed, strength, technique, finishing, defending,
  tactics, recovery…) develop your 22 attributes along a realistic age curve up to your
  potential. The coach picks the team from ability, form, fitness and your relationship; you
  break through from the U19s to the first team, play league, cup and continental football,
  sign contracts (yourself or through your agent), move on transfers and loans, get injured,
  suspended and called up to the national teams.
- **Matches**: play them yourself in 3D ("be a pro": you control only your player and the camera
  keeps you in view) or simulate them; your rating and stats feed your form, reputation and
  market value. Leave a 3D match early and the rest is simulated.
- **Life outside the pitch**: a city with districts and venues, housing from academy digs to a
  villa (rent, buy, mortgages), transport, diet and sleep, money, sponsors and investments,
  family, friends, romance and children, teammates and coaches, media and social media,
  education and coaching badges, charity, and 60+ narrative events with choices and
  consequences.
- **Milestones, retirement and legacy**: 54 milestones, a legacy screen summarising the whole
  career (trophies, awards, caps, money, family, what you do next) and a hall of fame across
  careers.

Careers are saved in the browser (several slots, autosave, export/import of save files).

## Project layout

```
src/
  engine/      engine layer: math, scene graph, resource loading (.ase models, .object scenes),
               Three.js renderer, Web Audio
  game/        the match: ball, teams, AI, players, humanoid animation system, referee,
               data (teams/players), input devices
  app/         match sessions (asset loading, running a match, stats and ratings), boot
  ui/          menus and in-match overlays (plain TypeScript + DOM + CSS)
  career/      career mode: world, simulation, life systems, screens
public/data/   game data: animations, models, textures, sounds, fonts, the club database
public/licenses/  license texts shipped with the web build (shown on the in-game licenses page)
scripts/       generators for the club database, crests, kits and artwork, and the asset manifest
docs/          PORTING.md: conventions of the engine code
tests/         vitest unit and simulation tests
```

The engine code (`src/engine`, `src/game`) started as a TypeScript port of GameplayFootball's
C++ code and keeps its class and method names, so it can still be compared with the upstream
sources. See [docs/PORTING.md](docs/PORTING.md) for the conventions.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | dev server with hot reload |
| `npm run build` | typecheck + production build into `dist/` (static files, host anywhere) |
| `npm run preview` | serve the production build |
| `npm test` | unit and simulation tests (vitest) |
| `npm run typecheck` | TypeScript check |
| `npm run assets` | regenerate the club database (leagues, clubs, players, crests, kits) and `public/data/manifest.json` |
| `npm run art` | regenerate the ad boards, broadcast logos, menu art and match ball texture |

The generators render with Playwright's Chromium; on a new machine run `npx playwright install chromium` once.

`render-test.html` is a standalone renderer test scene (stadium, players, ball) with camera
presets (`?view=tv|close|goal|overview`); `career-test.html` boots only the career mode.

## Data and modding

Teams and players come from `public/data/databases/default/database.json`. The leagues, clubs
and players are fictional and are generated, with their crests and kit textures, by
`scripts/generate-database.mjs` (`npm run assets`); see `public/data/databases/modding.txt` for
how player stats work. After adding or changing files under `public/data`, run
`node scripts/build-manifest.mjs` (also part of `npm run assets`) so the game's asset manifest is
up to date.

## Deployment

The build is a static site. `.github/workflows/ci.yml` typechecks, tests and builds every push
and deploys the default branch to GitHub Pages (enable it once under
*Settings → Pages → Source: GitHub Actions*).

## Acknowledgements

Football Career is made by Mandarina Games. Its match engine is an evolution of
[GameplayFootball](https://github.com/BazkieBumpercar/GameplayFootball) by Bastiaan Konings
Schuiling (2008–2015, released into the public domain), including the changes made for
[Google Research Football](https://github.com/google-research/football) (Copyright 2019 Google
LLC, Apache 2.0) and the cross-platform fork
[vi3itor/GameplayFootball](https://github.com/vi3itor/GameplayFootball) (Apache 2.0). The match
animations, player and stadium models and match sounds come from GameplayFootball. Thank you!

The game lists these projects, and the other open-source software it uses (three.js, the
Alegreya Sans fonts, libhungarian, Perlin noise), on its **Credits → Open-source licenses** page;
see also [NOTICE](NOTICE).

The source code is licensed under the Apache License 2.0 (see [LICENSE](LICENSE)).
