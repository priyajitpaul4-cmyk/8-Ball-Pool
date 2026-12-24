/**
 * Walks the Game modes screen in a real browser against the built site: the
 * four illustrated cards and their chips, the rules modal, a quick match per
 * game with its HUD, Free Play's ball-set picker, the per-game record line and
 * screen fit. The deep play-through of every mode lives in e2e.mjs under
 * `-- games`; this script covers the presentation layer.
 *
 *   CHROME_PATH=/path/to/chrome node scripts/modes-e2e.mjs
 *
 * Set SHOTS=folder to change where the screenshots go (default `shots`).
 */
import { preview } from 'vite';
import puppeteer from 'puppeteer-core';

const SHOTS = process.env.SHOTS || 'shots';
const server = await preview({ preview: { port: 4197, host: '127.0.0.1' }, logLevel: 'error' });
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome-stable',
  headless: true, protocolTimeout: 300000,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
let failures = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra !== '' ? ` (${extra})` : ''}`); if (!ok) failures++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const click = (page, text, sel = 'button') => page.evaluate((t, s) => {
  const b = [...document.querySelectorAll(s)].filter((x) => x.offsetParent && x.textContent.trim().startsWith(t)).at(-1);
  if (!b) throw new Error(`no button "${t}" in ${s}`);
  b.click();
}, text, sel);
const snap = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png` });
/** Runs the match until the computer has finished thinking and shooting. */
const untilIdle = (page) => page.evaluate(async () => {
  const m = app.match;
  for (let i = 0; i < 200000; i++) {
    if (m.phase === 'over' || (m.phase === 'aim' && !m.player.ai)) return m.phase;
    if (m.phase === 'think') await new Promise((r) => setTimeout(r, 30));
    else m.update(1 / 60);
  }
  return 'stuck';
});
/** Click Got it if the first-play rules modal is up. */
const dismissRules = async (page) => {
  await page.evaluate(() => {
    const box = document.querySelector('.modal');
    if (box && /rules/i.test(box.textContent)) [...box.querySelectorAll('button')].find((b) => b.textContent === 'Got it')?.click();
  });
  await wait(300);
};

try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  page.on('pageerror', (e) => check('no page errors', false, e.message));
  page.on('console', (m) => m.type() === 'error' && check('no console errors', false, m.text()));
  await page.goto('http://127.0.0.1:4197/?test');
  await page.waitForFunction('window.app', { timeout: 90000 });
  await page.evaluate(() => app.stage.setQuality?.('low'));

  /* Home keeps every original entry, plus Game modes. */
  const home = await page.evaluate(() => [...document.querySelectorAll('.home .modes .btn')].map((b) => b.querySelector('b')?.textContent ?? ''));
  check('home lists every original mode plus Game modes',
    ['Quick match', 'Versus computer', 'Two players', 'Tournament', 'Practice', 'Game modes'].every((t) => home.includes(t)), home.join(' | '));
  await snap(page, 'm0-home');

  /* Four illustrated cards with tags. */
  await click(page, 'Game modes');
  await page.waitForSelector('.game', { timeout: 10000 });
  await page.evaluate(() => { const b = document.querySelector('.sheet-body'); b.scrollTop = b.scrollHeight; });
  await page.waitForFunction(() => [...document.querySelectorAll('.game img')].every((i) => i.complete && i.naturalWidth > 0), { timeout: 20000 });
  const cards = await page.evaluate(() => [...document.querySelectorAll('.game')].map((c) => ({
    title: c.querySelector('b')?.textContent ?? '',
    loaded: c.querySelector('img')?.naturalWidth > 300,
    text: !!c.querySelector('.game-text span'),
    facts: c.querySelector('em')?.textContent ?? '',
    tags: [...c.querySelectorAll('.mode-tags i')].map((i) => i.textContent),
  })));
  check('four mode cards with titles', cards.length === 4 && cards.map((c) => c.title).join() === '8 Ball Pool,Combo Pyramid,Blackball,Free Play', cards.map((c) => c.title).join());
  check('every card illustration loads', cards.every((c) => c.loaded));
  check('every card describes itself', cards.every((c) => c.text && c.facts.length > 5));
  check('cards carry their play-style chips',
    cards.slice(0, 3).every((c) => c.tags.join() === 'Quick match,Versus computer,Two players') &&
    cards[3].tags.join() === 'Solo practice,Four layouts', JSON.stringify(cards[3].tags));
  const fits = await page.evaluate(() => { const b = document.querySelector('.sheet-body'); return b.scrollWidth - b.clientWidth; });
  check('game modes screen fits', fits <= 1, String(fits));
  await page.evaluate(() => { const b = document.querySelector('.sheet-body'); b.scrollTop = 0; });
  await snap(page, 'm1-games');

  /* Selecting a card reveals the play choices and the rules. */
  await click(page, 'Combo Pyramid', '.game');
  await wait(150);
  const pick = await page.evaluate(() => ({
    heading: document.querySelector('.games-pick h2')?.textContent ?? '',
    plays: [...document.querySelectorAll('.games-play button')].map((b) => b.textContent.trim()).slice(0, 3),
    checked: document.querySelector('.game[aria-checked="true"] b')?.textContent ?? '',
  }));
  check('card selection shows the game and its ways to play',
    pick.heading === 'Combo Pyramid' && pick.checked === 'Combo Pyramid' &&
    pick.plays.join() === 'Quick match,Versus computer,Two players', JSON.stringify(pick));
  await click(page, 'Rules', '.games-pick button');
  await page.waitForSelector('.modal', { timeout: 5000 });
  const ruleHead = await page.$eval('.modal h3', (e) => e.textContent);
  const ruleBody = await page.$eval('.modal .help', (e) => e.textContent.length);
  check('rules modal names the game', ruleHead === 'Combo Pyramid rules', ruleHead);
  check('rules modal has real prose', ruleBody > 200, String(ruleBody));
  await snap(page, 'm2-rules');
  await dismissRules(page);

  /* A quick match of Combo Pyramid: first-play rules, HUD and scoreboard. */
  await click(page, 'Quick match', '.games-play button');
  await page.waitForFunction(() => window.app.match && app.match.game === 'pyramid', { timeout: 15000 });
  const firstRules = await page.evaluate(() => document.querySelector('.modal h3')?.textContent ?? '');
  check('first pyramid match shows its rules once', firstRules === 'Combo Pyramid rules', firstRules || 'none');
  await dismissRules(page);
  const py = await page.evaluate(() => ({
    set: app.match.set, balls: app.match.onTable.length, scores: [...app.match.scores],
    centre: document.querySelector('.sb-mid b')?.textContent ?? document.querySelector('[class*=mid] b')?.textContent ?? '',
    target8: app.match.targets.includes(8), call: app.match.needsCall,
  }));
  check('pyramid racks fifteen neutral balls', py.set === 'pyramid' && py.balls === 15 && py.target8 && !py.call, JSON.stringify(py));
  check('pyramid scoreboard starts at nil', py.scores.join() === '0,0', py.scores.join());
  check('centre labels first to eight', ['Break', 'First to 8'].includes(py.centre), py.centre);
  await snap(page, 'm3-pyramid');
  await page.evaluate(() => { app.match.setAngle(app.match.aim.angle + 0.02); app.match.setPower(0.6); app.match.shoot(); });
  const pyPhase = await untilIdle(page);
  check('pyramid shot plays out', pyPhase === 'aim' || pyPhase === 'over', pyPhase);

  /* Record a result so the card's record line has something to show. */
  await page.evaluate(() => app.match.forfeit());
  await page.waitForSelector('.result', { timeout: 15000 });
  await snap(page, 'm4-result');
  await page.evaluate(() => {
    const b = [...document.querySelectorAll('.modal-actions button')].find((x) => /menu/i.test(x.textContent));
    if (b) b.click(); else app.leave();
  });
  await page.waitForSelector('.home', { timeout: 15000 });
  await click(page, 'Game modes');
  await page.waitForSelector('.game', { timeout: 10000 });
  const record = await page.evaluate(() => [...document.querySelectorAll('.game')].map((c) => c.querySelector('.muted')?.textContent ?? ''));
  check('pyramid card shows the played record', /1 played · 0 won/.test(record[1] ?? ''), record.filter(Boolean).join(' | ') || 'none');
  await snap(page, 'm5-games-record');

  /* Blackball quick match: reds, yellows and the British wording. */
  await click(page, 'Blackball', '.game');
  await wait(150);
  await click(page, 'Quick match', '.games-play button');
  await page.waitForFunction(() => window.app.match && app.match.game === 'blackball', { timeout: 15000 });
  await dismissRules(page);
  const bb = await page.evaluate(() => ({
    set: app.match.set,
    reds: app.match.world.balls.filter((b) => b.id >= 1 && b.id <= 7 && b.state === 0).length,
    yellows: app.match.world.balls.filter((b) => b.id >= 9 && b.state === 0).length,
  }));
  check('blackball racks seven reds and seven yellows', bb.set === 'blackball' && bb.reds === 7 && bb.yellows === 7, JSON.stringify(bb));
  await snap(page, 'm6-blackball');
  await page.evaluate(() => app.leave());

  /* Free Play picks its ball set from the segmented control. */
  await page.waitForSelector('.home', { timeout: 15000 });
  await click(page, 'Game modes');
  await click(page, 'Free Play', '.game');
  await wait(150);
  const freePlay = await page.evaluate(() => [...document.querySelectorAll('.games-play button')].map((b) => b.textContent.trim()));
  check('free play offers the ball-set picker and start', freePlay.includes('Blackball') && freePlay.includes('Start Free Play'), freePlay.join(' | '));
  await snap(page, 'm7-free-setup');
  await click(page, 'Blackball', '.games-play .seg');
  await click(page, 'Start Free Play', '.games-play button');
  await page.waitForFunction(() => window.app.match && app.match.game === 'free', { timeout: 15000 });
  await dismissRules(page);
  const fp = await page.evaluate(() => ({
    set: app.match.set, practice: app.match.practice, solo: !!document.querySelector('.scoreboard.solo'),
    tools: [...document.querySelectorAll('.tools .btn')].map((b) => b.textContent.trim()).filter(Boolean),
    clock: app.match.config.shotClock,
  }));
  check('free play starts solo with the chosen ball set', fp.set === 'blackball' && fp.practice && fp.solo, JSON.stringify(fp));
  check('free play has no shot clock and keeps practice tools', fp.clock === 0 && fp.tools.includes('Undo'), fp.tools.join(', '));
  await snap(page, 'm8-free');

  /* Everything still fits. */
  await page.evaluate(() => app.leave());
  await page.waitForSelector('.home', { timeout: 15000 });
  for (const r of ['games']) {
    await page.evaluate((q) => app.go(q), r);
    await wait(150);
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
