# 8 Ball Pool

A 3D eight-ball pool game for the browser. It installs like an app on phones, tablets and computers, and it plays offline.

![A match in progress](public/screenshots/game.jpg)

## What is in it

- **Games:** 8 Ball Pool, Combo Pyramid, Blackball and Free Play, all from the Game modes screen. Each has its own balls, rack and referee, and each card shows how it can be played and your record at it.
- **Ways to play:** quick match, versus computer (Easy, Medium, Hard, Expert), two players on one device, an eight-player knockout tournament, and free practice with undo.
- **Physics:** sliding and rolling, side, top and back spin, throw, cushions and pocket jaws, and a real multi-ball break. The aiming guide and the computer use the same simulation as the game.
- **Rules:** open table, solids and stripes, fouls with ball in hand, illegal breaks, early or foul 8-balls. Calling the 8 and a shot clock are optional.
- **Other rules:** Blackball follows the WPA rules (free shot after a foul, black on the break is racked again). Combo Pyramid follows the IPC combined pyramid rules (every ball scores, first to eight), but on this pool table: real pyramid uses a larger table with much tighter pockets. In both, balls cannot leave the table, so the rules for that never come up.
- **Progress:** coins and levels, 6 tables, 6 cues, 5 ball sets, 20 achievements, three daily challenges, statistics and match history. Coins are only earned by playing. Equipment is cosmetic.

![Choosing between the four game modes](public/screenshots/modes.png)

Everything is saved in the browser on the device. There is no account, server or tracking, so clearing site data also clears progress.

<p align="center">
  <a href="https://priyajitpaul4-cmyk.github.io/8-Ball-Pool/">
    <img src="https://img.shields.io/badge/🎱_PLAY_NOW-LIVE_DEMO-1769AA?style=for-the-badge&logoColor=white" alt="Play 8 Ball Pool Live Demo">
  </a>
</p>

## Controls

| | Touch or mouse | Keyboard (can be changed in Settings) |
|---|---|---|
| Aim | Drag the table, or tap a ball | Left and right arrows, hold Left Shift for fine aim |
| Fine aim | Ribbed strip | |
| Shoot | Pull the power slider and let go. Slide back to the top to cancel | Up and down arrows set power, Space shoots |
| Spin | Cue ball button | W, A, S, D. X centres it |
| View | View button. Pinch or scroll to zoom | C |
| Pause | Pause button, or Back on Android | Escape |

## Run it

Needs Node.js 22 or newer.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check, then write the site to dist/
npm run build:pages  # the same, into docs/ for GitHub Pages
npm run preview    # serve dist/ on http://localhost:4173
```

## Deploy it

`dist/` is a plain static site with relative paths, so it works at a domain root or in a sub-folder. **It must be served over HTTPS**, or installing and offline play will not work.

- **Netlify, Vercel, Cloudflare Pages:** build command `npm run build`, output folder `dist`.
- **GitHub Pages:** in Settings > Pages, choose "Deploy from a branch", `main`, `/docs`. The site is the built copy in `docs/`, so after changing the game run `npm run build:pages` and commit `docs/` too. With `/ (root)` it also works, but the address becomes `.../docs/`: browsers cannot run the TypeScript source page, so it sends players on to the built copy.
- **Your own server:** copy `dist/` into the web root. Serve `sw.js` with `Cache-Control: no-cache` so updates are found quickly.

The game is stored for offline play on the first visit. After you deploy a new version, players get it once they have closed every open copy of the game.

To install: on Android, use the Install button on the main menu or the browser menu. On iPhone and iPad, use Share, then Add to Home Screen. On a computer, use the install icon in the address bar.

## Tests

```bash
npm test           # physics, rules of every game, match flow, progress, computer players (about two minutes)

npm run build
CHROME_PATH=/path/to/chrome npm run test:e2e    # plays the built game in Chrome
CHROME_PATH=/path/to/chrome npm run test:modes     # plays all four game modes, saves screenshots
```

The browser test uses real mouse, touch and key input on desktop, phone and tablet sizes. It plays a full match against the computer, and it shuts the server down to check offline play. Add `-- desktop`, `-- controls`, `-- touch` or `-- games` to run one part, and set `SHOTS=folder` to save screenshots. The modes test walks the Game modes screen, starts a match of each game and checks the rules, scoreboard and history.

## Where things are

| Folder | Contents |
|---|---|
| `src/physics` | Table geometry, ball simulation, racking. No dependencies |
| `src/game` | 8-ball rules (`rules.ts`), the other games (`variants.ts`), match flow, aiming guide, tournament |
| `src/ai` | Shot planning, run in a background worker |
| `src/render` | Three.js scene, camera, table, balls, cue and painted textures |
| `src/audio` | All sound and music, generated in code |
| `src/store` | Saved profile, equipment catalogue, achievements, daily challenges |
| `src/ui` | Menus, in-game controls, styles, and `app.ts`, which ties it all together |
| `pwa/sw.js` | Offline support. The build fills in the file list |
| `tests`, `scripts/e2e.mjs`, `scripts/modes-e2e.mjs` | Tests |

Common changes: difficulty is `SKILLS` in `src/ai/ai.ts`, equipment is `src/store/catalog.ts`, and ball and cloth behaviour is the constants at the top of `src/physics/world.ts`.
