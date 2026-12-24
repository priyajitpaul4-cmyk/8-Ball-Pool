import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Match, type MatchConfig } from '../src/game/match';
import { GAMES, GAME_NAME, PYRAMID_TARGET, type GameId } from '../src/game/variants';
import { quickMatch } from '../src/ui/screens';
import { FOOT_X, POCKETS } from '../src/physics/table';
import { ACTIVE, OUT } from '../src/physics/world';

/**
 * The Game modes layer on top of `variants.ts`: the screen's contracts (cards,
 * art, quick-match configs) and each game played through the real Match —
 * first-to-eight pyramid, blackball free shots, free play layouts. The referee
 * itself is covered in depth by `variants.test.ts`.
 */

/* ---------- shared harness (mirrors variants.test.ts) ---------- */
const human = { name: 'A', avatar: 1, ai: null };
const hooks = (log: string[] = []) => ({
  physics() {}, strike() {}, state() {},
  message: (t: string, d: string) => void log.push(`${t} | ${d}`),
  over: (w: number, r: string) => void log.push(`over:${w}:${r}`),
});
const table = (game: GameId, o: Partial<MatchConfig> = {}): MatchConfig =>
  ({ mode: 'local', game, players: [human, { ...human, name: 'B' }], callEight: false, shotClock: 0, ...o });
const play = (m: Match) => {
  for (let i = 0; i < 6000 && (m.phase === 'strike' || m.phase === 'roll'); i++) m.update(1 / 60);
};
/** Lines the cue ball up behind an object ball on a straight shot into a pocket. */
function lineUp(m: Match, target: number, pocket = 2) {
  const p = POCKETS[pocket];
  m.breakShot = false;
  m.current = 0;
  m.ballInHand = false;
  const d = 0.12;
  const tx = p.ax + p.nx * d;
  const ty = p.ay + p.ny * d;
  m.world.place(target, tx, ty);
  // Placed directly: moveCueBall would clamp into the house or baulk.
  m.world.place(0, tx + p.nx * 0.26, ty + p.ny * 0.26);
  m.setAngle(Math.atan2(ty - m.world.balls[0].y, tx - m.world.balls[0].x));
  m.setPower(0.5);
}

/* ---------- presentation contracts ---------- */
describe('game mode presentation', () => {
  it('names all four games', () =>
    expect(GAMES).toEqual(['eight', 'pyramid', 'blackball', 'free']));

  it('ships an illustration for every game card', () => {
    for (const g of GAMES) {
      const art = join(import.meta.dirname, '..', 'public', 'games', `${g}.jpg`);
      expect(existsSync(art), `${g} art missing`).toBe(true);
      expect(statSync(art).size, `${g} art too small`).toBeGreaterThan(10_000);
    }
  });

  it('builds a quick match of each game against the computer', () => {
    for (const g of GAMES) {
      const c = quickMatch(g);
      expect(c.mode).toBe('quick');
      expect(c.game).toBe(g);
      expect(c.players).toHaveLength(2);
      expect(c.players[1].ai, `${g} opponent`).toBeTruthy();
      expect(c.title).toBeTruthy();
      expect(typeof c.callEight).toBe('boolean');
      expect(typeof c.shotClock).toBe('number');
    }
  });

  it('starts a playable eight-ball match from the default quick match', () => {
    const m = new Match(quickMatch(), hooks(), 1);
    expect(m.game).toBe('eight');
    expect(m.onTable).toHaveLength(15);
    expect(GAME_NAME.eight).toBe('8-ball');
  });
});

/* ---------- combo pyramid at the table ---------- */
describe('pyramid matches', () => {
  it('starts with the pyramid rack and offers every ball as a target', () => {
    const m = new Match(table('pyramid'), hooks(), 7);
    expect(m.game).toBe('pyramid');
    expect(m.set).toBe('pyramid');
    expect(m.onTable).toHaveLength(15);
    expect(m.targets).toContain(8);
    expect(m.shootingEight).toBe(false);
    expect(m.needsCall).toBe(false);
    expect(m.scores).toEqual([0, 0]);
  });

  it('scores a legal pot, keeps the visit and takes the ball off the table', () => {
    const m = new Match(table('pyramid'), hooks(), 7);
    lineUp(m, 3);
    expect(m.shoot()).toBe(true);
    play(m);
    expect(m.phase).toBe('aim');
    expect(m.current).toBe(0);
    expect(m.scores).toEqual([1, 0]);
    expect(m.onTable).toHaveLength(14);
    expect(m.tally[0].pots).toBe(1);
  });

  it('ends the frame at eight points', () => {
    const log: string[] = [];
    const m = new Match(table('pyramid'), hooks(log), 7);
    for (const b of m.world.balls) if (b.id && b.id !== 3) b.state = OUT;
    m.scores = [PYRAMID_TARGET - 1, 3];
    lineUp(m, 3);
    expect(m.shoot()).toBe(true);
    play(m);
    expect(m.phase).toBe('over');
    expect(m.winner).toBe(0);
    expect(m.scores[0]).toBe(PYRAMID_TARGET);
    expect(log.at(-1)).toBe('over:0:first-to-eight');
  });

  it('spots the potted ball back on a scratch and passes the visit', () => {
    const m = new Match(table('pyramid'), hooks(), 7);
    for (const b of m.world.balls) if (b.id && b.id !== 3) b.state = OUT;
    const p = POCKETS[2];
    m.breakShot = false;
    m.current = 0;
    m.ballInHand = true;
    m.world.place(3, p.ax + p.nx * 0.12, p.ay + p.ny * 0.12);
    expect(m.moveCueBall(p.ax + p.nx * 0.3, p.ay + p.ny * 0.3)).toBe(true);
    m.setAngle(Math.atan2(p.ay + p.ny * 0.12 - m.world.balls[0].y, p.ax + p.nx * 0.12 - m.world.balls[0].x));
    m.setSpin(0, 0.5); // top spin drags the cue ball in after the pot
    m.setPower(1);
    expect(m.shoot()).toBe(true);
    play(m);
    expect(m.phase).toBe('aim');
    expect(m.current).toBe(1);
    expect(m.scores).toEqual([0, 0]); // nothing counted, the ball went back
    expect(m.world.balls[3].state).toBe(ACTIVE);
    expect(m.world.balls[0].state).toBe(ACTIVE);
  });
});

/* ---------- blackball at the table ---------- */
describe('blackball matches', () => {
  it('starts with reds, yellows and the black', () => {
    const m = new Match(table('blackball'), hooks(), 3);
    expect(m.game).toBe('blackball');
    expect(m.set).toBe('blackball');
    expect(m.onTable).toHaveLength(15);
    expect(m.targets).toContain(8);
    expect(m.world.balls.filter((b) => b.id >= 1 && b.id <= 7 && b.state === ACTIVE)).toHaveLength(7);
    expect(m.world.balls.filter((b) => b.id >= 9 && b.state === ACTIVE)).toHaveLength(7);
  });

  it('keeps the visit when the shooter pots their own colour', () => {
    const m = new Match(table('blackball'), hooks(), 3);
    m.breakShot = false;
    m.current = 0;
    m.groups = ['solids', 'stripes'];
    lineUp(m, 1); // a red
    expect(m.shoot()).toBe(true);
    play(m);
    expect(m.phase).toBe('aim');
    expect(m.current).toBe(0);
    expect(m.onTable).toHaveLength(14);
    expect(m.tally[0].pots).toBe(1);
    expect(m.tally[0].fouls).toBe(0);
  });

  it('gives a free shot in baulk when the opponent colour is struck first', () => {
    const m = new Match(table('blackball'), hooks(), 3);
    m.breakShot = false;
    m.current = 0;
    m.groups = ['solids', 'stripes'];
    lineUp(m, 9); // first contact must be the shooter's own colour
    expect(m.shoot()).toBe(true);
    play(m);
    expect(m.phase).toBe('aim');
    expect(m.current).toBe(1);
    expect(m.freeShot && m.ballInHand).toBe(true);
    expect(m.tally[0].fouls).toBe(1);
    expect(m.world.balls[9].state).toBe(OUT); // a ball potted on a foul stays down
  });

  it('fouls when only the opponent colour drops, even after own colour was struck first', () => {
    const m = new Match(table('blackball'), hooks(), 3);
    m.breakShot = false;
    m.current = 0;
    m.groups = ['solids', 'stripes'];
    // The cue hits red 1 first, but only yellow 9 finds the pocket behind it.
    const p = POCKETS[2];
    const y9 = { x: p.ax + p.nx * 0.1, y: p.ay + p.ny * 0.1 };
    const r1 = { x: p.ax + p.nx * (0.1 + 2 * 0.028575 + 0.001), y: p.ay + p.ny * (0.1 + 2 * 0.028575 + 0.001) };
    m.world.place(9, y9.x, y9.y);
    m.world.place(1, r1.x, r1.y);
    m.world.place(0, r1.x + p.nx * 0.24, r1.y + p.ny * 0.24);
    m.setAngle(Math.atan2(r1.y - m.world.balls[0].y, r1.x - m.world.balls[0].x));
    m.setPower(0.6);
    expect(m.shoot()).toBe(true);
    play(m);
    expect(m.phase).toBe('aim');
    expect(m.current).toBe(1); // potting only the opponent's colour ends the visit
    expect(m.freeShot && m.ballInHand).toBe(true);
    expect(m.tally[0].fouls).toBe(1);
    expect(m.world.balls[9].state).toBe(OUT); // the yellow stays down
    expect(m.world.balls[1].state).toBe(ACTIVE); // the red never dropped
    expect(m.onTable).toHaveLength(14);
  });
});

/* ---------- free play ---------- */
describe('free play', () => {
  const free = (o: Partial<MatchConfig> = {}): MatchConfig =>
    ({ mode: 'practice', game: 'free', players: [human], callEight: false, shotClock: 0, ...o });

  it('is a relaxed solo table with the full rack', () => {
    const m = new Match(free(), hooks(), 5);
    expect(m.game).toBe('free');
    expect(m.practice).toBe(true);
    expect(m.onTable).toHaveLength(15);
    expect(m.canUndo).toBe(false);
    expect(m.targets).toContain(8);
    expect(m.config.shotClock).toBe(0);
  });

  it('racks whichever ball set the setup screen picked', () => {
    const bb = new Match(free({ layout: 'blackball' }), hooks(), 5);
    expect(bb.set).toBe('blackball');
    expect(bb.world.balls.filter((b) => b.id >= 1 && b.id <= 7 && b.state === ACTIVE)).toHaveLength(7);
    expect(bb.world.balls.filter((b) => b.id >= 9 && b.state === ACTIVE)).toHaveLength(7);

    const py = new Match(free({ layout: 'pyramid' }), hooks(), 5);
    expect(py.set).toBe('pyramid');
    expect(py.onTable).toHaveLength(15);
    // The rack is shuffled, so the apex is whichever ball sits furthest back.
    expect(Math.min(...py.world.balls.slice(1).map((b) => b.x))).toBeCloseTo(FOOT_X, 3);
  });

  it('never ends the session, even when the black drops', () => {
    const log: string[] = [];
    const m = new Match(free(), hooks(log), 5);
    lineUp(m, 8);
    expect(m.shoot()).toBe(true);
    play(m);
    expect(m.phase).toBe('aim');
    expect(log.some((l) => l.startsWith('over:'))).toBe(false);
    expect(m.world.balls[8].state).toBe(OUT);
  });

  it('undoes a shot like practice does', () => {
    const m = new Match(free(), hooks(), 5);
    // Keep one extra ball so potting the lined-up ball cannot end anything.
    for (const b of m.world.balls) if (b.id && b.id !== 3 && b.id !== 5) b.state = OUT;
    lineUp(m, 3);
    const before = m.world.balls.map((b) => [b.x, b.y, b.state]);
    expect(m.shoot()).toBe(true);
    play(m);
    expect(m.canUndo).toBe(true);
    m.undo();
    expect(m.world.balls.map((b) => [b.x, b.y, b.state])).toEqual(before);
  });
});
