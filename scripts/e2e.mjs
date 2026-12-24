/**
 * Plays the built game in a real browser with real pointer, touch and key events.
 *   npm run build && CHROME_PATH=/path/to/chrome npm run test:e2e
 */
import { preview } from 'vite';
import puppeteer from 'puppeteer-core';

const only = process.argv[2]; // desktop, controls, touch, games or game-sizes; all when omitted
const shots = process.env.SHOTS; // optional folder for screenshots
const server = await preview({ preview: { port: 4199, host: '127.0.0.1' }, logLevel: 'error' });
const url = 'http://127.0.0.1:4199/?test';
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH,
  headless: process.env.CHROME_HEADLESS === 'shell' ? 'shell' : true,
  protocolTimeout: 240000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', ...(process.env.CHROME_ARGS?.split(' ') ?? [])],
});
let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra !== '' ? ` (${extra})` : ''}`);
  if (!ok) failures++;
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(viewport, ctx) {
  const page = await (ctx ?? browser).newPage();
  await page.setViewport(viewport);
  page.on('pageerror', (e) => check('no page errors', false, e.message));
  page.on('console', (m) => m.type() === 'error' && check('no console errors', false, m.text()));
  page.setDefaultNavigationTimeout(200000);
  await page.goto(url);
  await page.waitForFunction('window.app', { timeout: 90000 });
  // Software rendering is slow; low detail changes nothing about play.
  await page.evaluate(() => app.stage.setQuality('low'));
  return page;
}
const click = (page, text, sel = 'button') => page.evaluate((t, s) => {
  const b = [...document.querySelectorAll(s)].filter((x) => x.offsetParent && x.textContent.trim().startsWith(t)).at(-1);
  if (!b) throw new Error(`no button "${t}"`);
  b.click();
}, text, sel);
const box = (page, sel) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
/** Run game time forward without waiting for the slow renderer. */
const advance = (page, seconds) => page.evaluate((s) => { const m = app.match; for (let i = 0; i < s * 60 && m; i++) m.update(1 / 60); }, seconds);
const untilIdle = (page) => page.evaluate(async () => {
  const m = app.match;
  for (let i = 0; i < 200000; i++) {
    if (m.phase === 'over' || (m.phase === 'aim' && !m.player.ai)) return m.phase;
    if (m.phase === 'think') await new Promise((r) => setTimeout(r, 30));
    else m.update(1 / 60);
  }
  return 'stuck';
});
const snap = async (page, name) => shots && (await page.evaluate(() => { app.stage.cut(); app.tick(0.016); }), await wait(250), await page.screenshot({ path: `${shots}/${name}.png` }));

/* ---------- desktop: mouse and keyboard ---------- */
if (!only || only === 'desktop') {
  const page = await open({ width: 1280, height: 720 });
  await snap(page, 'home');
  await click(page, 'Practice');
  check('first match shows the instructions', await page.$eval('.modal h2', (e) => e.textContent === 'How to play'));
  await click(page, 'Got it');

  const p = await box(page, '.power-track');
  const x = p.x + p.w / 2;
  await page.mouse.move(x, p.y + 20);
  await page.mouse.down();
  await page.mouse.move(x, p.y + p.h * 0.8, { steps: 4 });
  const drawn = await page.evaluate(() => app.match.aim.power);
  check('dragging the slider draws the cue', drawn > 0.6, drawn.toFixed(2));
  await page.mouse.move(x, p.y + 20, { steps: 3 });
  await page.mouse.up();
  check('sliding back to the top cancels', await page.evaluate(() => app.match.phase === 'aim' && app.match.aim.power === 0));

  await page.mouse.move(x, p.y + 10);
  await page.mouse.down();
  await page.mouse.move(x, p.y + p.h, { steps: 4 });
  await page.mouse.up();
  await page.evaluate(() => app.tick(0.1));
  check('releasing plays the shot', await page.evaluate(() => ['strike', 'roll'].includes(app.match.phase)));
  await advance(page, 15);
  const spread = await page.evaluate(() => app.match.world.balls.filter((b) => b.id && (b.state !== 0 || b.x < 0.4)).length);
  check('the break scatters the rack and settles', spread >= 3 && (await page.evaluate(() => app.match.phase)) === 'aim', `${spread} balls moved up-table`);
  await snap(page, 'after-break');

  const target = await page.evaluate(() => { const b = app.match.world.balls.find((q) => q.id && q.state === 0); const s = app.stage.toScreen(b.x, b.y); const c = app.match.world.balls[0]; return { ...s, a: Math.atan2(b.y - c.y, b.x - c.x) }; });
  await page.mouse.click(target.x, target.y);
  check('clicking a ball aims at it', Math.abs((await page.evaluate(() => app.match.aim.angle)) - target.a) < 0.001);
  const a0 = await page.evaluate(() => app.match.aim.angle);
  await page.mouse.move(500, 300);
  await page.mouse.down();
  await page.mouse.move(560, 420, { steps: 6 });
  await page.mouse.up();
  check('dragging the table turns the cue', Math.abs((await page.evaluate(() => app.match.aim.angle)) - a0) > 0.02);

  const a1 = await page.evaluate(() => app.match.aim.angle);
  await page.keyboard.down('ArrowLeft');
  await page.evaluate(() => { for (let i = 0; i < 20; i++) app.tick(0.016); });
  await page.keyboard.up('ArrowLeft');
  check('arrow keys aim', (await page.evaluate(() => app.match.aim.angle)) !== a1);
  await page.keyboard.press('KeyW');
  check('W adds top spin', (await page.evaluate(() => app.match.aim.top)) > 0.05);
  await page.keyboard.press('KeyC');
  check('C changes the view', (await page.evaluate(() => app.stage.view)) === 'cue');
  await snap(page, 'cue-view');
  await page.keyboard.press('KeyC');
  await page.keyboard.press('KeyC');
  await click(page, 'Undo');
  check('undo restores the rack', await page.evaluate(() => app.match.onTable.length === 15));

  await page.keyboard.press('Escape');
  check('Escape pauses', (await page.$eval('.modal h2', (e) => e.textContent)) === 'Paused');
  await click(page, 'Settings');
  await click(page, 'Left', '.modal .seg');
  check('slider side can be changed mid-match', (await box(page, '.power')).x < 200);
  await click(page, 'Right', '.modal .seg');
  await click(page, 'Done');
  await page.keyboard.press('Escape');
  await click(page, 'Leave table');
  check('leaving returns to the menu', !!(await page.$('.home')));

  /* A complete match against the computer, with a scripted player in the first seat. */
  await click(page, 'Versus computer');
  await click(page, 'Easy', '.tier');
  let end = '';
  for (let i = 0; i < 150 && end !== 'over'; i++) {
    end = await untilIdle(page);
    if (end !== 'aim') break;
    await page.evaluate(() => {
      const m = app.match;
      m.setAngle(m.aim.angle + (Math.random() - 0.5) * 0.06);
      m.setPower(m.breakShot ? 1 : 0.35 + Math.random() * 0.3);
      m.shoot();
    });
    if (i === 3) await snap(page, 'match');
  }
  check('a match against the computer reaches a result', end === 'over');
  await page.waitForSelector('.result', { timeout: 60000 });
  await snap(page, 'result');
  check('the match is recorded', await page.evaluate(() => JSON.parse(localStorage['eight-ball-pool']).history.length === 1));
  await click(page, 'Rematch');
  check('rematch starts a clean rack', await page.evaluate(() => app.match.onTable.length === 15 && app.match.phase !== 'over'));
  await untilIdle(page);
  await page.keyboard.press('Escape');
  await click(page, 'Concede');
  await click(page, 'Concede', '.modal-actions button');
  await page.waitForSelector('.result', { timeout: 60000 });
  await click(page, 'Main menu');

  /* Tournament survives a reload between rounds. */
  await click(page, 'Tournament');
  await click(page, 'Easy Cup', '.tier');
  await click(page, 'Play quarter-final');
  await page.evaluate(() => { const m = app.match; m.end(0, 'eight-potted'); });
  await page.waitForSelector('.result', { timeout: 60000 });
  await click(page, 'See the bracket');
  check('winning a tie advances the bracket', (await page.$eval('.sheet-foot p', (e) => e.textContent)).startsWith('Semi-final'));
  await snap(page, 'bracket');
  /* Some headless Chromium builds never report the lifecycle event for this
     reload even though the document boots fine; wait for the app itself
     instead of trusting the navigation watcher. */
  try {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
  } catch {
    console.log('note: reload lifecycle event was slow, waiting for the app');
  }
  await page.waitForFunction('window.app', { timeout: 90000 });
  check('tournament progress is saved', await page.evaluate(() => document.querySelector('.home').textContent.includes('semi-final')));
  for (const r of ['daily', 'gear', 'awards', 'stats', 'settings', 'profile', 'local', 'games']) {
    await page.evaluate((q) => app.go(q), r);
    const wide = await page.evaluate(() => { const b = document.querySelector('.sheet-body'); return b.scrollWidth - b.clientWidth; });
    check(`${r} screen fits`, wide <= 1);
    await snap(page, r);
  }

  /* Offline */
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction('navigator.serviceWorker.controller', { timeout: 60000 });
  await new Promise((r) => server.httpServer.close(r) && server.httpServer.closeAllConnections());
  await page.reload();
  await page.waitForFunction('window.app', { timeout: 90000 });
  await click(page, 'Practice');
  check('practice works with the server gone', await page.evaluate(() => { app.match.setPower(0.9); return app.match.shoot(); }));
  await click(page, 'Pause', '[aria-label=Pause]').catch(() => page.evaluate(() => app.pause()));
  await click(page, 'Leave table');
  await click(page, 'Versus computer');
  await click(page, 'Hard', '.tier');
  const st = await untilIdle(page);
  check('computer opponents work offline', st === 'aim');
  await page.close();
  server.httpServer.listen(4199, '127.0.0.1');
}

/* ---------- every remaining control ---------- */
if (!only || only === 'controls') {
  const ctx = await browser.createBrowserContext();
  const page = await open({ width: 1280, height: 720 }, ctx);
  const saved = (f) => page.evaluate(`(${f})(JSON.parse(localStorage['eight-ball-pool']))`);
  const mid = async (sel) => { const r = await box(page, sel); return [r.x + r.w / 2, r.y + r.h / 2, r]; };
  await click(page, 'Practice');
  await click(page, 'Got it');

  const [wx, wy] = await mid('.wheel');
  const a0 = await page.evaluate(() => app.match.aim.angle);
  await page.mouse.move(wx, wy);
  await page.mouse.down();
  await page.mouse.move(wx, wy + 40, { steps: 4 });
  await page.mouse.up();
  const da = Math.abs((await page.evaluate(() => app.match.aim.angle)) - a0);
  check('the fine wheel makes small changes', da > 0.001 && da < 0.06, da.toFixed(4));

  await page.click('.spin-btn');
  const [px, py, pr] = await mid('.pad');
  await page.mouse.click(px + pr.w * 0.2, py + pr.h * 0.25);
  const spin = await page.evaluate(() => ({ ...app.match.aim }));
  check('the spin pad sets side and draw', spin.side > 0.15 && spin.top < -0.15, `${spin.side.toFixed(2)}, ${spin.top.toFixed(2)}`);
  await snap(page, 'spin');
  await click(page, 'Centre');
  check('centre clears the spin', await page.evaluate(() => app.match.aim.side === 0 && app.match.aim.top === 0));
  await click(page, 'Done');

  await click(page, 'Scatter');
  check('scatter lays out an open table', await page.evaluate(() => { const b = app.match.world.balls; return b.filter((q) => q.id && q.x < 0).length > 2; }));
  await click(page, 'Move ball');
  await page.evaluate(() => { app.stage.cut(); app.tick(0.016); });
  const from = await page.evaluate(() => app.stage.toScreen(app.match.world.balls[0].x, app.match.world.balls[0].y));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(700, 380, { steps: 12 });
  await page.mouse.up();
  const put = await page.evaluate(() => { const c = app.match.world.balls[0]; const s = app.stage.toScreen(c.x, c.y); return { d: Math.hypot(s.x - 700, s.y - 380), clear: app.match.world.balls.every((b) => !b.id || Math.hypot(b.x - c.x, b.y - c.y) > 0.057) }; });
  check('ball in hand follows the pointer without overlapping', put.d < 70 && put.clear, `${put.d.toFixed(0)}px`);
  await click(page, 'Rack');
  check('rack restores fifteen balls', await page.evaluate(() => app.match.onTable.length === 15 && app.match.breakShot));

  await page.goBack().catch(() => {});
  await page.waitForSelector('.modal');
  check('the back button pauses', (await page.$eval('.modal h2', (e) => e.textContent)) === 'Paused');
  await click(page, 'Settings');
  await click(page, 'Button', '.modal .seg');
  await click(page, 'Done');
  const [tx, , t] = await mid('.power-track');
  await page.mouse.click(tx, t.y + t.h * 0.7);
  check('Shoot button mode keeps the power set', await page.evaluate(() => app.match.phase === 'aim' && app.match.aim.power > 0.5));
  await click(page, 'Shoot');
  check('Shoot button plays the shot', await page.evaluate(() => app.match.phase === 'strike' || app.match.phase === 'roll'));
  await page.evaluate(() => app.pause());
  await click(page, 'Leave table');

  await click(page, 'Equipment');
  for (const [tab, item] of [['Tables', 'Broadcast Blue'], ['Cues', ''], ['Balls', '']]) {
    await click(page, tab, '.seg');
    if (item) {
      await click(page, item, '.item');
      check('items need enough coins', (await page.$eval('.gear-foot button', (b) => b.disabled && b.textContent)).includes('You need'));
    }
    await page.evaluate(() => { for (let i = 0; i < 5; i++) app.tick(0.1); });
    await snap(page, `gear-${tab}`);
  }

  /* Give this save some coins and finished challenges, then reload into it. */
  await page.evaluate(() => { const p = JSON.parse(localStorage['eight-ball-pool']); p.coins = 5000; p.xp = 1e5; p.settings.callEight = true; p.settings.shotClock = 30; localStorage['eight-ball-pool'] = JSON.stringify(p); });
  await page.reload();
  await page.waitForFunction('window.app', { timeout: 90000 });
  await click(page, 'Equipment');
  await click(page, 'Tables', '.seg');
  await click(page, 'Broadcast Blue', '.item');
  await click(page, 'Unlock for');
  const label = await page.$eval('.gear-foot button', (b) => b.textContent);
  if (label.startsWith('Use')) await click(page, 'Use this');
  check('buying takes the coins and equips the table', await saved((p) => p.coins === 4600 && p.equipped.table === 'broadcast'));
  await page.keyboard.press('Escape');

  await click(page, 'Daily');
  const goals = await page.evaluate(() => [...document.querySelectorAll('.card')].length);
  check('three daily challenges are offered', goals === 3);
  await page.evaluate(() => { const p = JSON.parse(localStorage['eight-ball-pool']); for (const k of Object.keys(p.daily.progress ?? {})) p.daily.progress[k] = 99; if (Array.isArray(p.daily.progress)) p.daily.progress = [99, 99, 99]; localStorage['eight-ball-pool'] = JSON.stringify(p); });
  await page.reload();
  await page.waitForFunction('window.app', { timeout: 90000 });
  await click(page, 'Daily');
  const before = await saved((p) => p.coins);
  await click(page, 'Collect');
  check('a finished challenge pays out once', (await saved((p) => p.coins)) > before && (await page.$$eval('.card .state', (e) => e.filter((x) => x.textContent.includes('Collected')).length)) === 1);
  await page.keyboard.press('Escape');

  await page.evaluate(() => app.go('settings'));
  await click(page, 'C', '.key');
  await page.keyboard.press('KeyV');
  check('keys can be remapped', await saved((p) => p.settings.keys.camera === 'KeyV'));
  await page.keyboard.press('Escape');

  /* Called pocket and shot clock */
  await click(page, 'Two players');
  await click(page, 'Start match');
  await page.keyboard.press('KeyV');
  check('the remapped key works in play', (await page.evaluate(() => app.stage.view)) === 'cue');
  await page.keyboard.press('KeyV');
  await page.keyboard.press('KeyV');
  await page.evaluate(() => {
    const m = app.match;
    for (const b of m.world.balls) if (b.id && b.id < 8) b.state = 2;
    m.breakShot = false;
    m.groups = m.current ? ['stripes', 'solids'] : ['solids', 'stripes'];
    m.world.place(0, 0, 0);
    m.world.place(8, 0.8, 0.35);
    m.ballInHand = false;
    m.setAngle(Math.atan2(0.35, 0.8));
    m.setPower(0.5);
    app.hud.refresh();
  });
  check('the 8 cannot be played before a pocket is called', !(await page.evaluate(() => app.match.shoot())));
  await page.evaluate(() => { app.stage.cut(); app.tick(0.016); });
  await snap(page, 'call-pocket');
  const pocket = await page.evaluate(() => app.stage.toScreen(1.27, 0.635));
  await page.mouse.click(pocket.x, pocket.y);
  check('tapping a pocket calls it', await page.evaluate(() => app.match.calledPocket !== null));
  const turn = await page.evaluate(() => app.match.current);
  await advance(page, 31);
  check('running out the shot clock passes the turn', (await page.evaluate(() => app.match.current)) !== turn && (await page.evaluate(() => app.match.ballInHand)));
  await page.evaluate(() => app.pause());
  await click(page, 'Leave table');

  await page.evaluate(() => app.go('settings'));
  await click(page, 'Erase all progress');
  await click(page, 'Erase everything');
  check('erasing resets the save', await page.evaluate(() => document.querySelector('.home').textContent.includes('Level 1')));
  await ctx.close();
}

/* ---------- phones and tablets: touch ---------- */
if (!only || only === 'touch') for (const [name, vp] of Object.entries({
  'phone landscape': { width: 740, height: 360, isMobile: true, hasTouch: true, deviceScaleFactor: 1 },
  'phone portrait': { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 },
  tablet: { width: 1024, height: 768, isMobile: true, hasTouch: true, deviceScaleFactor: 1 },
})) {
  const ctx = await browser.createBrowserContext();
  const page = await open(vp, ctx);
  await snap(page, `${name.replace(' ', '-')}-home`);
  const over = await page.evaluate(() => [...document.querySelectorAll('.home button')].filter((b) => { const r = b.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.top < 0; }).map((b) => b.textContent));
  check(`${name}: every menu button is on screen`, !over.length, over.join());
  await click(page, 'Two players');
  await click(page, 'Start match');
  await click(page, 'Got it');
  const fits = await page.evaluate(() => {
    app.stage.cut();
    app.tick(0.016);
    const ins = app.hud.insets();
    return [[-1.26, -0.7], [1.26, -0.7], [1.26, 0.7], [-1.26, 0.7]].every(([x, y]) => { const s = app.stage.toScreen(x, y); return s.x > ins.left - 3 && s.x < innerWidth - ins.right + 3 && s.y > ins.top - 3 && s.y < innerHeight - ins.bottom + 3; });
  });
  check(`${name}: the whole table is clear of the controls`, fits);
  await snap(page, `${name.replace(' ', '-')}-game`);
  const cue = await page.evaluate(() => app.stage.toScreen(app.match.world.balls[0].x, app.match.world.balls[0].y));
  const y0 = await page.evaluate(() => app.match.world.balls[0].y);
  await page.touchscreen.touchStart(cue.x, cue.y);
  await page.touchscreen.touchMove(cue.x + 18, cue.y + 25);
  await page.touchscreen.touchEnd();
  check(`${name}: the cue ball can be dragged for the break`, Math.abs((await page.evaluate(() => app.match.world.balls[0].y)) - y0) > 0.01);
  const p = await box(page, '.power-track');
  await page.touchscreen.touchStart(p.x + p.w / 2, p.y + 15);
  await page.touchscreen.touchMove(p.x + p.w / 2, p.y + p.h * 0.6);
  await page.touchscreen.touchMove(p.x + p.w / 2, p.y + p.h);
  await page.touchscreen.touchEnd();
  await page.evaluate(() => app.tick(0.1));
  check(`${name}: pull and release shoots`, await page.evaluate(() => ['strike', 'roll'].includes(app.match.phase)));
  await advance(page, 20);
  check(`${name}: play continues`, (await page.evaluate(() => app.match.phase)) === 'aim');
  await snap(page, `${name.replace(' ', '-')}-play`);
  await ctx.close();
}

/* ---------- the other games, each on its own ---------- */
if (!only || only === 'games' || only === 'game-sizes') {
  const pick = async (page, title) => { await page.evaluate(() => app.go('games')); await click(page, title, '.game'); };
  const state = (page) => page.evaluate(() => { const m = app.match; return { game: m.game, mode: m.config.mode, set: m.set, phase: m.phase, current: m.current, taking: m.taking, choices: m.choices, scores: m.scores, left: m.onTable.length, ai: m.config.players[1]?.ai ?? null }; });
  const clear = (page) => page.evaluate(() => { if (document.querySelector('.modal')) [...document.querySelectorAll('.modal button')].find((b) => b.textContent === 'Got it')?.click(); });
  const tapBall = async (page) => { const s = await page.evaluate(() => { app.stage.cut(); app.tick(0.016); const m = app.match; const b = m.world.balls.find((q) => q.id && q.state === 0); return { ...app.stage.toScreen(b.x, b.y), id: b.id }; }); await page.mouse.click(s.x, s.y); return s.id; };
  /** Play a whole match from the first seat with imperfect shots. The computer uses its own turns. */
  const playOut = async (page, name) => {
    let taps = 0;
    let end = '';
    for (let i = 0; i < 250 && end !== 'over'; i++) {
      end = await untilIdle(page);
      if (end !== 'aim') break;
      const s = await state(page);
      if (s.taking) {
        await tapBall(page);
        const t = await state(page);
        if (t.left !== s.left - 1) return check(`${name}: tapping a ball takes it`, false);
        if (!taps++) await snap(page, `${name}-choice`);
        continue;
      }
      if (s.choices.length) { await click(page, i % 2 ? 'Play on' : 'Make', '.choice button'); continue; }
      if (i === 3) await snap(page, `${name}-match`);
      await page.evaluate(() => { const m = app.match; m.setAngle(m.aim.angle + (Math.random() - 0.5) * 0.06); m.setPower(m.breakShot ? 1 : 0.35 + Math.random() * 0.3); m.shoot(); });
    }
    check(`${name}: a match against the computer reaches a result`, end === 'over', JSON.stringify(await state(page)));
    await page.waitForSelector('.result', { timeout: 60000 });
    await snap(page, `${name}-result`);
    return taps;
  };
  if (only !== 'game-sizes') {
  const ctx = await browser.createBrowserContext();
  const page = await open({ width: 1280, height: 720 }, ctx);
  await click(page, 'Game modes');
  check('home opens the game modes screen', (await page.$$('.game')).length === 4);
  check('every card has its picture', await page.evaluate(async () => { const all = [...document.querySelectorAll('.game img')]; await Promise.all(all.map((i) => i.decode())); return all.length === 4 && all.every((i) => i.naturalWidth > 300); }));
  await snap(page, 'games');

  for (const [title, game, reason] of [['8 Ball Pool', 'eight', /^eight/], ['Combo Pyramid', 'pyramid', /^first-to-eight/], ['Blackball', 'blackball', /^black-/]]) {
    await pick(page, title);
    await click(page, 'Quick match', '.games-play button');
    let s = await state(page);
    check(`${game}: quick match starts against a computer`, s.game === game && s.mode === 'quick' && !!s.ai && s.set === game);
    if (game !== 'eight') check(`${game}: its rules are shown the first time`, await page.$eval('.modal', (e, t) => e.textContent.includes(`${t} rules`), title));
    await clear(page);
    check(`${game}: racks 15 balls`, s.left === 15);
    await snap(page, `${game}-rack`);
    await page.evaluate(() => app.leave());

    await pick(page, title);
    await click(page, 'Two players', '.games-play button');
    await click(page, 'Start match');
    s = await state(page);
    check(`${game}: two players start a match`, s.game === game && s.mode === 'local' && s.ai === null);
    await page.evaluate(() => { app.match.setPower(1); app.match.shoot(); });
    await advance(page, 20);
    check(`${game}: play continues after the break`, (await state(page)).phase === 'aim');
    await page.evaluate(() => app.leave());

    await pick(page, title);
    await click(page, 'Versus computer', '.games-play button');
    await click(page, 'Easy', '.tier');
    s = await state(page);
    check(`${game}: versus computer starts at the chosen level`, s.game === game && s.mode === 'ai' && s.ai === 'easy');
    await playOut(page, game);
    const h = await page.evaluate(() => JSON.parse(localStorage['eight-ball-pool']).history[0]);
    check(`${game}: the result is recorded under its own name`, h.game === game && reason.test(h.reason), h.reason);
    await click(page, 'Rematch');
    s = await state(page);
    check(`${game}: rematch racks again from nil`, s.left === 15 && s.scores.join() === '0,0' && s.game === game);
    await page.evaluate(() => app.leave());
  }

  await pick(page, 'Free Play');
  await click(page, 'Blackball', '.games-play .seg');
  await click(page, 'Start Free Play');
  let s = await state(page);
  check('free: starts with the chosen balls and no opponent', s.game === 'free' && s.mode === 'practice' && s.set === 'blackball' && s.ai === null);
  await click(page, 'Move balls');
  const from = await page.evaluate(() => { app.stage.cut(); app.tick(0.016); const b = app.match.world.balls[8]; return app.stage.toScreen(b.x, b.y); });
  const to = await page.evaluate(() => app.stage.toScreen(0, 0.2));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  const moved = await page.evaluate(() => { const w = app.match.world.balls; return w.filter((b) => b.id && Math.hypot(b.x, b.y - 0.2) < 0.06).map((b) => b.id); });
  check('free: a ball can be dragged to a new place', moved.length === 1, `ball ${moved}`);
  await snap(page, 'free-arranged');
  await page.evaluate(() => { app.match.setPower(0.8); app.match.shoot(); });
  await advance(page, 20);
  await click(page, 'Undo');
  check('free: undo brings the arranged table back', await page.evaluate((id) => Math.hypot(app.match.world.balls[id].x, app.match.world.balls[id].y - 0.2) < 0.06, moved[0]));
  await click(page, 'Rack');
  check('free: rack sets the balls up again', (await state(page)).left === 15);
  await page.evaluate(() => app.leave());
  await page.evaluate(() => app.go('stats'));
  check('statistics list the games', await page.evaluate(() => ['8-ball', 'Combo Pyramid', 'Blackball'].every((t) => document.querySelector('.sheet').textContent.includes(t))));
  await snap(page, 'games-stats');
  await click(page, '', '[aria-label="Back to menu"]');
  await click(page, 'Practice');
  check('home practice is still the ordinary table', (await state(page)).game === 'eight');
  await ctx.close();
  }

  for (const [name, viewport] of [['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['small-phone', { width: 360, height: 640, isMobile: true, hasTouch: true }], ['wide-phone', { width: 740, height: 360, isMobile: true, hasTouch: true }], ['tablet', { width: 820, height: 1180, isMobile: true, hasTouch: true }]]) {
    const c = await browser.createBrowserContext();
    const q = await open(viewport, c);
    await snap(q, `home-${name}`);
    const cut = () => q.evaluate(() => document.getAnimations().forEach((a) => a.effect.getTiming().iterations === 1 && a.finish()) ?? [...document.querySelectorAll('.home button, .games-foot button')].filter((b) => { const r = b.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.top < 0; }).map((b) => b.textContent).join());
    check(`${name}: home fits`, (await cut()) === '', await cut());
    await click(q, 'Game modes');
    await click(q, 'Free Play', '.game');
    check(`${name}: game modes fit`, (await cut()) === '' && (await q.evaluate(() => { const b = document.querySelector('.sheet-body'); return b.scrollWidth - b.clientWidth; })) <= 1, await cut());
    await click(q, 'Combo Pyramid', '.game');
    await snap(q, `games-${name}`);
    if (name === 'phone' || name === 'wide-phone') {
      await click(q, 'Two players', '.games-play button');
      await click(q, 'Start match');
      await clear(q);
      // A break that is far too soft: the opponent takes a ball by touch, then decides.
      await q.evaluate(() => { app.match.setPower(0.1); app.match.shoot(); });
      await advance(q, 15);
      const t = await q.evaluate(() => { app.stage.cut(); app.tick(0.016); const m = app.match; const b = m.world.balls.find((x) => x.id && x.state === 0); return { ...app.stage.toScreen(b.x, b.y), taking: m.taking }; });
      await q.touchscreen.tap(t.x, t.y);
      const r = await state(q);
      check(`${name}: a ball is taken by touch after a foul`, t.taking && r.left === 14 && r.choices.length === 3);
      await snap(q, `pyramid-${name}`);
      check(`${name}: choices fit`, await q.evaluate(() => [...document.querySelectorAll('.choice button')].every((b) => { const x = b.getBoundingClientRect(); return x.left >= 0 && x.right <= innerWidth && x.bottom <= innerHeight; })));
    }
    await c.close();
  }
}

await browser.close();
await server.close();
console.log(failures ? `\n${failures} failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
