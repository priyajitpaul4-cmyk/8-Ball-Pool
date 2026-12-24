/**
 * Plays through all four game modes in a real browser against the built site:
 * mode selection screen, each mode's rules page and setup, a live match per
 * mode, history recording and screen fit checks. Companion to e2e.mjs, which
 * covers the original game.
 *
 *   CHROME_PATH=/path/to/chrome node scripts/modes-e2e.mjs
 *
 * Set SHOTS=folder to change where the screenshots go (default `shots`).
 */
/** Exercises the four new game modes in a real browser against the built site. */
import { preview } from 'vite';
import puppeteer from 'puppeteer-core';

const SHOTS = process.env.SHOTS || 'shots';
const server = await preview({ preview: { port: 4197, host: '127.0.0.1' }, logLevel: 'error' });
const browser = await puppeteer.launch({
  executablePath: '/tmp/chromium', headless: true, protocolTimeout: 300000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
let failures = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra !== '' ? ` (${extra})` : ''}`); if (!ok) failures++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const click = (page, text, sel = 'button') => page.evaluate((t, s) => {
  const b = [...document.querySelectorAll(s)].filter((x) => x.offsetParent && x.textContent.trim().startsWith(t)).at(-1);
  if (!b) throw new Error(`no button "${t}"`);
  b.click();
}, text, sel);
const untilIdle = (page) => page.evaluate(async () => {
  const m = app.match;
  for (let i = 0; i < 200000; i++) {
    if (m.phase === 'over' || (m.phase === 'aim' && !m.player.ai)) return m.phase;
    if (m.phase === 'think') await new Promise((r) => setTimeout(r, 30));
    else m.update(1 / 60);
  }
  return 'stuck';
});
const dismissHelp = async (page) => {
  await page.evaluate(() => {
    const box = document.querySelector('.modal');
    if (box && box.getAttribute('aria-label') === 'How to play')
      [...box.querySelectorAll('button')].find((b) => b.textContent === 'Got it')?.click();
  });
  await wait(400); /* let the overlay finish its fade-out */
};
const snap = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png` });
const leaveToMenu = async (page) => {
  await page.evaluate(() => app.pause());
  await wait(200);
  const versus = await page.evaluate(() => !app.match.practice && app.match.config.mode !== 'local');
  await page.evaluate((v) => {
    const want = v ? 'Concede' : 'Leave table';
    [...document.querySelectorAll('.pause-list .btn')].find((x) => x.textContent === want)?.click();
  }, versus);
  await wait(250);
  if (versus) {
    await page.evaluate(() => [...document.querySelectorAll('.modal-actions .btn.danger')].at(-1)?.click());
    await page.waitForSelector('.result', { timeout: 15000 });
    await click(page, 'Main menu');
  }
  await page.waitForSelector('.home', { timeout: 15000 });
};

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  page.on('pageerror', (e) => check('no page errors', false, e.message));
  page.on('console', (m) => m.type() === 'error' && check('no console errors', false, m.text()));
  await page.goto('http://127.0.0.1:4197/?test');
  await page.waitForFunction('window.app', { timeout: 90000 });
  await page.evaluate(() => app.stage.setQuality('low'));

  /* Home keeps every original entry, plus the new one. */
  const home = await page.evaluate(() => [...document.querySelectorAll('.home .modes .btn')].map((b) => b.querySelector('b')?.textContent ?? ''));
  check('home lists all original modes plus Game modes',
    home.includes('Quick match') && home.includes('Versus computer') && home.includes('Two players') &&
    home.includes('Tournament') && home.includes('Practice') && home.includes('Game modes'), home.join(' | '));
  await snap(page, 'm0-home');

  /* Mode selection screen: four illustrated cards. */
  await click(page, 'Game modes');
  await page.waitForSelector('.mode-card', { timeout: 10000 });
  await page.evaluate(() => { const b = document.querySelector('.sheet-body'); b.scrollTop = b.scrollHeight; });
  await page.waitForFunction(() => [...document.querySelectorAll('.mode-card img')].every((i) => i.complete && i.naturalWidth > 0), { timeout: 20000 });
  const cards = await page.evaluate(() => [...document.querySelectorAll('.mode-card')].map((c) => ({
    name: c.querySelector('b').textContent,
    loaded: c.querySelector('img').complete && c.querySelector('img').naturalWidth > 0,
    tags: [...c.querySelectorAll('.mode-tags i')].map((i) => i.textContent),
  })));
  check('four mode cards', cards.length === 4, cards.map((c) => c.name).join(', '));
  check('every card illustration loads', cards.every((c) => c.loaded));
  check('cards advertise the play styles', cards[0].tags.join() === 'Quick match,Versus computer,Two players' &&
    cards[3].tags.join() === 'Solo practice', JSON.stringify(cards[3].tags));
  const fits = await page.evaluate(() => { const b = document.querySelector('.sheet-body'); return b.scrollWidth - b.clientWidth; });
  check('mode selection fits the screen', fits <= 1, String(fits));
  await page.evaluate(() => { const b = document.querySelector('.sheet-body'); b.scrollTop = 0; });
  await snap(page, 'm1-modes');

  /* Combo Pyramid: rules, then versus computer. */
  await click(page, 'Combo Pyramid', '.mode-card');
  await page.waitForSelector('.rules li', { timeout: 10000 });
  const rules = await page.evaluate(() => [...document.querySelectorAll('.rules li b')].map((b) => b.textContent));
  check('pyramid rules are shown', rules.length >= 4, rules.join(', '));
  await snap(page, 'm2-pyramid-setup');
  await click(page, 'Versus computer', '.modes .btn');
  await page.waitForSelector('.tier', { timeout: 10000 });
  await click(page, 'Medium', '.tier');
  await page.waitForFunction(() => window.app.match && app.match.game === 'pyramid', { timeout: 15000 });
  await dismissHelp(page);
  const py = await page.evaluate(() => ({
    balls: app.match.onTable.length,
    score: app.match.score.join('-'),
    scoreEls: document.querySelectorAll('.sb-score').length,
    centre: document.querySelector('.sb-mid b').textContent,
    sub: document.querySelector('.sb-mid span').textContent,
    target8: app.match.targets.includes(8),
    call: app.match.needsCall,
  }));
  check('pyramid match starts with 15 balls', py.balls === 15);
  check('scoreboard shows both scores', py.scoreEls === 2, py.score);
  check('centre labels the mode with the score', ['Break', 'Combo Pyramid'].includes(py.centre) && py.sub === '0 – 0', `${py.centre} / ${py.sub}`);
  check('the 8 is a normal target, no pocket call', py.target8 && !py.call);
  await snap(page, 'm3-pyramid-game');
  await page.evaluate(() => {
    const m = app.match;
    m.setAngle(m.aim.angle + 0.02);
    m.setPower(0.6);
    m.shoot();
  });
  const pyPhase = await untilIdle(page);
  check('pyramid shot plays out', pyPhase === 'aim', pyPhase);
  await leaveToMenu(page);
  const pyHistory = await page.evaluate(() => {
    app.go('stats');
    return [...document.querySelectorAll('.history .hist-main .muted')].map((s) => s.textContent);
  });
  check('pyramid match recorded in history', pyHistory.some((t) => t.includes('Combo Pyramid') && t.includes('Versus computer')), pyHistory[0] ?? 'empty');
  await page.evaluate(() => app.go('home'));

  /* Blackball: reds and yellows, two players. */
  await click(page, 'Game modes');
  await click(page, 'Blackball', '.mode-card');
  await page.waitForSelector('.rules li', { timeout: 10000 });
  await snap(page, 'm4-blackball-setup');
  await click(page, 'Two players', '.modes .btn');
  await page.waitForSelector('.field', { timeout: 10000 });
  await click(page, 'Start match', '.primary');
  await page.waitForFunction(() => window.app.match && app.match.game === 'blackball', { timeout: 15000 });
  await dismissHelp(page);
  const bb = await page.evaluate(() => ({
    stageGame: app.stage.game,
    reds: app.match.world.balls.filter((b) => b.id >= 1 && b.id <= 7 && b.state === 0).length,
    yellows: app.match.world.balls.filter((b) => b.id >= 9 && b.state === 0).length,
    black: app.match.world.balls[8].state === 0,
    cssBall: getComputedStyle(document.querySelector('.sb-avatar .ball')).getPropertyValue('--c').trim(),
  }));
  check('blackball match starts with 7 reds, 7 yellows and the black', bb.reds === 7 && bb.yellows === 7 && bb.black, `reds ${bb.reds}, yellows ${bb.yellows}`);
  check('stage switches to the blackball ball set', bb.stageGame === 'blackball', bb.stageGame);
  await snap(page, 'm5-blackball-game');
  await leaveToMenu(page);

  /* Free Play: solo, relaxed, tools. */
  await click(page, 'Game modes');
  await click(page, 'Free Play', '.mode-card');
  await page.waitForSelector('.rules li', { timeout: 10000 });
  await snap(page, 'm6-free-setup');
  await click(page, 'Start Free Play', '.primary');
  await page.waitForFunction(() => window.app.match && app.match.game === 'free', { timeout: 15000 });
  await dismissHelp(page);
  const fp = await page.evaluate(() => ({
    tools: [...document.querySelectorAll('.tools .btn')].map((b) => b.textContent.trim()),
    solo: !!document.querySelector('.scoreboard.solo'),
    centre: document.querySelector('.sb-mid b').textContent,
    sub: [...document.querySelectorAll('.sb-mid span')].map((s) => s.textContent),
    clock: app.match.config.shotClock,
    undo: !document.querySelector('.tools .btn').disabled,
  }));
  check('free play is a solo board with practice tools', fp.solo && fp.tools.join() === 'Undo,Move ball,Rack,Scatter', fp.tools.join());
  check('free play shows the rack counter', fp.centre === '15 left' && fp.sub.some((t) => t === 'Rack 1'), `${fp.centre} / ${fp.sub.join(' ')}`);
  check('free play has no shot clock', fp.clock === 0);
  await snap(page, 'm7-free-game');
  await page.evaluate(() => { app.match.setPower(0.6); app.match.shoot(); });
  const fpPhase = await untilIdle(page);
  check('free play shot plays out', fpPhase === 'aim', fpPhase);
  check('undo becomes available after a shot', await page.evaluate(() => !document.querySelector('.tools .btn').disabled));
  await leaveToMenu(page);

  /* Quick match from the eight-ball setup keeps the default rules. */
  await click(page, 'Game modes');
  await click(page, '8 Ball Pool', '.mode-card');
  await page.waitForSelector('.modes .btn', { timeout: 10000 });
  await snap(page, 'm8-eight-setup');
  await click(page, 'Quick match', '.modes .btn');
  await page.waitForFunction(() => window.app.match, { timeout: 15000 });
  await dismissHelp(page);
  const eight = await page.evaluate(() => ({ game: app.match.game ?? 'eight', balls: app.match.onTable.length }));
  check('eight-ball quick match plays the classic rules', (eight.game ?? 'eight') === 'eight' && eight.balls === 15, JSON.stringify(eight));

  /* Every new screen fits without horizontal scrolling. */
  await page.evaluate(() => app.match?.forfeit());
  await page.waitForSelector('.result', { timeout: 15000 });
  await click(page, 'Main menu');
  await page.waitForSelector('.home', { timeout: 15000 });
  for (const r of ['modes', 'mode']) {
    await page.evaluate((q) => app.go(q), r);
    await wait(120);
    const wide = await page.evaluate(() => { const b = document.querySelector('.sheet-body'); return b.scrollWidth - b.clientWidth; });
    check(`${r} screen fits`, wide <= 1, String(wide));
  }
} catch (e) {
  check('probe completed', false, e.message);
} finally {
  await browser.close().catch(() => {});
  server.httpServer.close();
}
console.log(failures ? `\n${failures} FAILURES` : '\nALL OK');
process.exit(failures ? 1 : 0);
