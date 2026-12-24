import { describe, expect, it } from 'vitest';
import { planShot, type AiRequest } from '../src/ai/ai';
import { Match, type MatchConfig } from '../src/game/match';
import { colourName, judgeBlackball, judgePyramid } from '../src/game/modes';
import { summarise, type RulesState, type ShotSummary } from '../src/game/rules';
import { rackBlackball, rackPyramid } from '../src/physics/rack';
import { makeRng } from '../src/physics/rng';
import { FOOT_X, HEAD_X, POCKETS } from '../src/physics/table';
import { ACTIVE, OUT, World } from '../src/physics/world';

/* ---------- pure rules ---------- */
const all = Array.from({ length: 15 }, (_, i) => i + 1);
const state = (o: Partial<RulesState> = {}): RulesState => ({ current: 0, groups: [null, null], breakShot: false, onTable: all, calledPocket: null, ...o });
const shot = (firstHit: number | null, balls: number[] = [], o: Partial<ShotSummary> = {}): ShotSummary => ({
  firstHit, railAfterContact: true, objectRails: 5, pocketed: balls.map((ball) => ({ ball, pocket: 2 })), ...o,
});
const solids = { groups: ['solids', 'stripes'] as RulesState['groups'] };

describe('combo pyramid rules', () => {
  it('treats every ball as a legal first contact', () => {
    expect(judgePyramid(state(), shot(8)).foul).toBeNull();
    expect(judgePyramid(state(), shot(13)).foul).toBeNull();
    expect(judgePyramid(state(), shot(1))).toMatchObject({ next: 1, reason: 'miss', scored: 0 });
  });
  it('keeps the visit after a pot and scores a point', () =>
    expect(judgePyramid(state(), shot(4, [4]))).toMatchObject({ next: 0, foul: null, scored: 1 }));
  it('pays a bonus point for a combination', () =>
    expect(judgePyramid(state(), shot(4, [4, 9]))).toMatchObject({ next: 0, scored: 3 }));
  it('scores the 8 like any other ball', () =>
    expect(judgePyramid(state({ onTable: [8, 3] }), shot(8, [8]))).toMatchObject({ next: 0, winner: null, scored: 1 }));
  it('re-spots what fell on a foul and hands over ball in hand', () => {
    expect(judgePyramid(state(), shot(1, [1, 0]))).toMatchObject({ foul: 'scratch', next: 1, ballInHand: true, respot: [1], scored: 0 });
    expect(judgePyramid(state(), shot(1, [1], { railAfterContact: false }))).toMatchObject({ foul: 'no-rail', respot: [1] });
    expect(judgePyramid(state(), shot(null))).toMatchObject({ foul: 'no-contact', respot: [] });
  });
  it('keeps the break honest: a pot continues, a dry break passes, a weak break re-racks', () => {
    const b = state({ breakShot: true });
    expect(judgePyramid(b, shot(1, [3]))).toMatchObject({ next: 0, scored: 1, rerack: false });
    expect(judgePyramid(b, shot(1))).toMatchObject({ next: 1, reason: 'miss' });
    expect(judgePyramid(b, shot(1, [], { objectRails: 3 }))).toMatchObject({ rerack: true, next: 1 });
    expect(judgePyramid(b, shot(1, [3, 0]))).toMatchObject({ foul: 'scratch', respot: [3], next: 1 });
  });
  it('decides a cleared table on points, with the last pot breaking a tie', () => {
    expect(judgePyramid(state({ onTable: [3], scores: [6, 5] }), shot(3, [3])))
      .toMatchObject({ winner: 0, reason: 'pyramid-clear', scored: 1 });
    expect(judgePyramid(state({ onTable: [3], scores: [4, 7] }), shot(3, [3]))).toMatchObject({ winner: 1 });
    expect(judgePyramid(state({ onTable: [3], scores: [7, 7] }), shot(3, [3]))).toMatchObject({ winner: 0 });
    expect(judgePyramid(state({ onTable: [3, 5], scores: [7, 7] }), shot(3, [3, 5])))
      .toMatchObject({ winner: 0, scored: 3 }); // bonus can decide it too
  });
});

describe('blackball rules', () => {
  it('names the colours for the scoreboard', () => {
    expect(colourName('blackball', 'solids')).toBe('Reds');
    expect(colourName('blackball', 'stripes')).toBe('Yellows');
    expect(colourName('eight', 'solids')).toBe('solids');
  });
  it('re-spots the opponent colour and passes the visit on a legal shot', () => {
    const s = state(solids);
    expect(judgeBlackball(s, shot(1, [9]))).toMatchObject({ next: 1, foul: null, ballInHand: false, respot: [9] });
    expect(judgeBlackball(s, shot(1, [1]))).toMatchObject({ next: 0, foul: null });
    expect(judgeBlackball(s, shot(1, [1, 9]))).toMatchObject({ next: 0, respot: [9] });
  });
  it('re-spots a colour potted with the first ball of an open table', () => {
    expect(judgeBlackball(state(), shot(1, [1, 9]))).toMatchObject({ groupsJustSet: true, next: 0, respot: [9] });
    expect(judgeBlackball(state(), shot(11, [11])).respot).toBeUndefined();
  });
  it('never re-spots on a foul or a frame-winning black', () => {
    expect(judgeBlackball(state(solids), shot(1, [9, 0])).respot).toBeUndefined();
    expect(judgeBlackball(state({ ...solids, onTable: [7, 8] }), shot(7, [7, 8]))).toMatchObject({ winner: 1, reason: 'eight-early' });
    expect(judgeBlackball(state({ ...solids, onTable: [8] }), shot(8, [8]))).toMatchObject({ winner: 0, reason: 'eight-potted' });
    expect(judgeBlackball(state({ ...solids, onTable: [8] }), shot(8, [8])).respot).toBeUndefined();
  });
  it('keeps the eight-ball referee underneath: wrong ball first is still a foul', () =>
    expect(judgeBlackball(state(solids), shot(9))).toMatchObject({ foul: 'wrong-ball', next: 1 }));
});

/* ---------- racking ---------- */
describe('mode racking', () => {
  const pitch = 2 * 0.028575 + 0.00012;
  it('combo pyramid racks fifteen balls in numeric order, apex first', () => {
    const w = new World();
    rackPyramid(w, makeRng(3));
    expect(w.balls.filter((b) => b.state === ACTIVE)).toHaveLength(16);
    expect(w.balls[0].x).toBeCloseTo(HEAD_X, 5);
    expect(w.balls[1].x).toBeCloseTo(FOOT_X, 3);
    expect(Math.abs(w.balls[1].y)).toBeLessThan(0.001);
    expect(w.balls[2].x).toBeCloseTo(FOOT_X + pitch * 0.8660254, 3);
    expect(w.balls[15].x).toBeCloseTo(FOOT_X + 4 * pitch * 0.8660254, 3);
    for (let id = 1; id <= 15; id++) expect(w.balls[id].state).toBe(ACTIVE);
  });
  it('blackball racks seven reds, seven yellows and the black in the middle', () => {
    const w = new World();
    rackBlackball(w, makeRng(4));
    const on = w.balls.filter((b) => b.state === ACTIVE);
    expect(on).toHaveLength(16);
    expect(on.filter((b) => b.id >= 1 && b.id <= 7)).toHaveLength(7);
    expect(on.filter((b) => b.id >= 9)).toHaveLength(7);
    expect(w.balls[8].state).toBe(ACTIVE);
    expect(Math.abs(w.balls[8].y)).toBeLessThan(0.001); // middle row of the triangle
    expect(w.balls[8].x).toBeCloseTo(FOOT_X + 2 * pitch * 0.8660254, 3);
  });
});

/* ---------- played matches ---------- */
const human = { name: 'A', avatar: 1, ai: null };
const hooks = (log: string[] = []) => ({
  physics() {}, strike() {}, state() {},
  message: (t: string) => void log.push(t),
  over: (w: number, r: string) => void log.push(`over:${w}:${r}`),
});
const play = (m: Match) => {
  for (let i = 0; i < 6000 && (m.phase === 'strike' || m.phase === 'roll'); i++) m.update(1 / 60);
};

/** Lines the cue ball up behind an object ball on a straight shot into a pocket. */
function lineUp(m: Match, target: number, pocket = 2) {
  const p = POCKETS[pocket];
  m.breakShot = false;
  m.current = 0;
  m.ballInHand = true;
  const d = 0.12;
  const tx = p.ax + p.nx * d;
  const ty = p.ay + p.ny * d;
  m.world.place(target, tx, ty);
  expect(m.moveCueBall(tx + p.nx * 0.26, ty + p.ny * 0.26)).toBe(true);
  m.setAngle(Math.atan2(ty - m.world.balls[0].y, tx - m.world.balls[0].x));
  m.setPower(0.5);
}

const local = (game: 'pyramid' | 'blackball'): MatchConfig => ({ mode: 'local', game, players: [human, { ...human, name: 'B' }], callEight: false, shotClock: 0 });

describe('pyramid matches', () => {
  it('starts with the pyramid rack and offers every ball as a target', () => {
    const m = new Match(local('pyramid'), hooks(), 7);
    expect(m.game).toBe('pyramid');
    expect(m.onTable).toHaveLength(15);
    expect(m.targets).toContain(8);
    expect(m.shootingEight).toBe(false);
    expect(m.needsCall).toBe(false);
    expect(m.score).toEqual([0, 0]);
  });

  it('scores a legal pot, keeps the visit and takes the ball off the table', () => {
    const m = new Match(local('pyramid'), hooks(), 7);
    lineUp(m, 3);
    expect(m.shoot()).toBe(true);
    play(m);
    expect(m.phase).toBe('aim');
    expect(m.current).toBe(0);
    expect(m.score[0]).toBe(1);
    expect(m.score[1]).toBe(0);
    expect(m.onTable).toHaveLength(14);
    expect(m.tally[0].pots).toBe(1);
  });

  it('ends the frame when the last ball drops, decided on points', () => {
    const log: string[] = [];
    const m = new Match(local('pyramid'), hooks(log), 7);
    for (const b of m.world.balls) if (b.id && b.id !== 3) b.state = OUT;
    m.score = [6, 5];
    lineUp(m, 3);
    expect(m.shoot()).toBe(true);
    play(m);
    expect(m.phase).toBe('over');
    expect(m.winner).toBe(0);
    expect(m.score[0]).toBe(7);
    expect(log.at(-1)).toBe('over:0:pyramid-clear');
  });

  it('spots the cue ball back on a scratch and passes the turn', () => {
    const m = new Match(local('pyramid'), hooks(), 7);
    for (const b of m.world.balls) if (b.id && b.id !== 3) b.state = OUT;
    // Pot the ball and follow through into the same pocket after it.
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
    expect(m.ballInHand).toBe(true);
    expect(m.score).toEqual([0, 0]); // nothing counted, the ball went back
    expect(m.world.balls[3].state).toBe(ACTIVE);
    expect(m.world.balls[0].state).toBe(ACTIVE);
  });
});

describe('blackball matches', () => {
  it('starts with reds, yellows and the black', () => {
    const m = new Match(local('blackball'), hooks(), 3);
    expect(m.game).toBe('blackball');
    expect(m.onTable).toHaveLength(15);
    expect(m.targets).toContain(8);
    expect(colourName(m.game, 'solids')).toBe('Reds');
  });

  it('re-spots the opponent colour potted during a legal visit, without a foul', () => {
    const m = new Match(local('blackball'), hooks(), 3);
    m.breakShot = false;
    m.current = 0;
    m.groups = ['solids', 'stripes'];
    // Combination: cue ball hits the shooter's red first, which pushes the yellow in.
    const p = POCKETS[2];
    const y9 = { x: p.ax + p.nx * 0.1, y: p.ay + p.ny * 0.1 };
    const r1 = { x: p.ax + p.nx * (0.1 + 2 * 0.028575 + 0.001), y: p.ay + p.ny * (0.1 + 2 * 0.028575 + 0.001) };
    m.world.place(9, y9.x, y9.y);
    m.world.place(1, r1.x, r1.y);
    expect(m.moveCueBall(r1.x + p.nx * 0.24, r1.y + p.ny * 0.24)).toBe(true);
    m.setAngle(Math.atan2(r1.y - m.world.balls[0].y, r1.x - m.world.balls[0].x));
    m.setPower(0.6);
    expect(m.shoot()).toBe(true);
    play(m);
    expect(m.phase).toBe('aim');
    expect(m.current).toBe(1);
    expect(m.ballInHand).toBe(false); // a legal visit that simply ended
    expect(m.world.balls[9].state).toBe(ACTIVE); // the yellow goes back on its spot
    expect(m.tally[0]).toMatchObject({ fouls: 0, pots: 0 });
    expect(m.onTable).toHaveLength(15);
  });

  it('gives ball in hand when the opponent colour is struck first', () => {
    const m = new Match(local('blackball'), hooks(), 3);
    m.breakShot = false;
    m.current = 0;
    m.groups = ['solids', 'stripes'];
    lineUp(m, 9); // first contact must be the shooter's own colour
    expect(m.shoot()).toBe(true);
    play(m);
    expect(m.phase).toBe('aim');
    expect(m.current).toBe(1);
    expect(m.ballInHand).toBe(true);
    expect(m.tally[0].fouls).toBe(1);
    expect(m.world.balls[9].state).toBe(OUT); // a ball potted on a foul stays down
  });

  it('keeps the visit when the shooter pots their own colour', () => {
    const m = new Match(local('blackball'), hooks(), 3);
    m.breakShot = false;
    m.current = 0;
    m.groups = ['solids', 'stripes'];
    lineUp(m, 1); // a red
    expect(m.shoot()).toBe(true);
    play(m);
    expect(m.phase).toBe('aim');
    expect(m.current).toBe(0);
    expect(m.score).toEqual([0, 0]);
    expect(m.onTable).toHaveLength(14);
    expect(m.tally[0].pots).toBe(1);
  });
});

describe('free play', () => {
  const free: MatchConfig = { mode: 'practice', game: 'free', players: [human], callEight: false, shotClock: 0 };

  it('is a relaxed solo table with the full rack and the practice tools', () => {
    const m = new Match(free, hooks(), 5);
    expect(m.game).toBe('free');
    expect(m.practice).toBe(true);
    expect(m.onTable).toHaveLength(15);
    expect(m.canUndo).toBe(false);
    expect(m.targets).toContain(8);
    expect(m.config.shotClock).toBe(0);
  });

  it('banks a cleared rack and sets up the next one', () => {
    const log: string[] = [];
    const m = new Match(free, hooks(log), 5);
    for (const b of m.world.balls) if (b.id && b.id !== 3) b.state = OUT;
    lineUp(m, 3);
    expect(m.shoot()).toBe(true);
    play(m);
    expect(m.racks).toBe(1);
    expect(m.onTable).toHaveLength(15);
    expect(m.phase).toBe('aim');
    expect(log).toContain('Rack cleared');
    expect(m.breakShot).toBe(true); // the fresh rack starts with a break
  });

  it('undoes a shot like practice does', () => {
    const m = new Match(free, hooks(), 5);
    // Keep one extra ball so clearing the lined-up ball does not re-rack first.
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

/* ---------- the computer ---------- */
/** Drives a whole match the way the app does, waiting for the AI to think. */
async function playAiFrame(game: 'pyramid' | 'blackball', seed: number) {
  const log: string[] = [];
  const m: Match = new Match(
    { mode: 'ai', game, players: [{ ...human, ai: 'medium' }, { ...human, name: 'B', ai: 'medium' }], callEight: false, shotClock: 0 },
    hooks(log),
    seed,
  );
  for (let i = 0; i < 400000 && m.phase !== 'over'; i++) {
    if (m.phase === 'think') await new Promise((r) => setTimeout(r, 20));
    else m.update(1 / 30);
  }
  return { m, log };
}

describe('computer players in the new modes', () => {
  it('plays a complete Combo Pyramid frame against itself', async () => {
    const { m, log } = await playAiFrame('pyramid', 11);
    expect(m.phase).toBe('over');
    expect(log.at(-1)).toMatch(/^over:[01]:pyramid-clear$/);
    expect(m.score[0] + m.score[1]).toBeGreaterThanOrEqual(15); // every ball was counted
    expect(m.onTable).toHaveLength(0);
  }, 300000);

  it('plays a complete Blackball frame against itself', async () => {
    const { m, log } = await playAiFrame('blackball', 5);
    expect(m.phase).toBe('over');
    expect(log.at(-1)).toMatch(/^over:[01]:eight/);
    expect(m.groups[0]).not.toBeNull(); // colours were assigned
    expect(m.onTable).not.toContain(8); // the black decided it
  }, 300000);

  /** Cue ball, a straight 8-ball, and a second target parked where it cannot be potted. */
  function pyramidLayout() {
    const w = new World();
    const p = POCKETS[2];
    const tx = p.ax + p.nx * 0.12;
    const ty = p.ay + p.ny * 0.12;
    w.place(8, tx, ty);
    w.place(0, tx + p.nx * 0.26, ty + p.ny * 0.26);
    w.place(5, POCKETS[4].ax, POCKETS[4].ay);
    return w;
  }
  const settle = (w: World) => {
    let n = 0;
    while (w.moving && n++ < 20000) w.step();
    return summarise(w.events);
  };

  it('will happily pot the neutral 8-ball in Combo Pyramid', () => {
    const w = pyramidLayout();
    const req: AiRequest = {
      balls: w.balls.filter((b) => b.state === ACTIVE).map((b) => ({ id: b.id, x: b.x, y: b.y })),
      targets: [8, 5],
      opponent: [],
      breakShot: false,
      ballInHand: false,
      difficulty: 'hard',
      game: 'pyramid',
      seed: 12345,
      budgetMs: 3000,
    };
    const s = settle((() => {
      const sim = new World();
      for (const b of req.balls) sim.place(b.id, b.x, b.y);
      const shot = planShot(req);
      sim.strike(shot.angle, shot.speed, shot.side, shot.top);
      return sim;
    })());
    expect(s.pocketed.map((p) => p.ball)).toContain(8);
  }, 30000);
});
