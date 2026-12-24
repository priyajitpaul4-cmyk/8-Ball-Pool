import { describe, expect, it } from 'vitest';
import { Match, type MatchConfig } from '../src/game/match';
import type { RulesState, ShotSummary } from '../src/game/rules';
import { summarise } from '../src/game/rules';
import { isSnookered, judgeBlackball, judgePyramid, targetsFor, type GameId, type Layout } from '../src/game/variants';
import { rackBlackball, rackPyramid, spotBall } from '../src/physics/rack';
import { makeRng } from '../src/physics/rng';
import { BLACKBALL_BAULK_X, FOOT_X, HALF_L, HEAD_X } from '../src/physics/table';
import { ACTIVE, OUT, World } from '../src/physics/world';
import type { Difficulty } from '../src/ai/ai';
import { settle } from './helpers';

const all = Array.from({ length: 15 }, (_, i) => i + 1);
const state = (o: Partial<RulesState> = {}): RulesState => ({ current: 0, groups: [null, null], breakShot: false, onTable: all, calledPocket: null, ...o });
const shot = (firstHit: number | null, balls: number[] = [], o: Partial<ShotSummary> = {}): ShotSummary => ({ firstHit, railAfterContact: true, objectRails: 5, crossed: 5, complete: true, pocketed: balls.map((ball) => ({ ball, pocket: 2 })), ...o });
const hooks = (log: string[] = []) => ({
  physics() {}, strike() {}, state() {},
  message: (t: string, d: string) => void log.push(`${t} | ${d}`),
  over: (w: number, r: string) => void log.push(`over:${w}:${r}`),
});
const human = { name: 'A', avatar: 1, ai: null };
const table = (game: GameId, o: Partial<MatchConfig> = {}): MatchConfig => ({ mode: 'local', game, players: [human, { ...human, name: 'B' }], callEight: false, shotClock: 0, ...o });
const play = (m: Match) => { for (let i = 0; i < 6000 && (m.phase === 'strike' || m.phase === 'roll'); i++) m.update(1 / 60); };
const shoot = (m: Match, power: number, angle?: number) => {
  if (angle !== undefined) m.setAngle(angle);
  m.setPower(power);
  const ok = m.shoot();
  play(m);
  return ok;
};
/** Leave only these balls on the table. */
const layout = (m: Match, balls: Record<number, [number, number]>) => {
  for (const b of m.world.balls) b.state = OUT;
  for (const [id, [x, y]] of Object.entries(balls)) m.world.place(Number(id), x, y);
  m.breakShot = false;
  m.ballInHand = false;
};
async function frame(game: GameId, a: Difficulty, b: Difficulty, seed: number) {
  const log: string[] = [];
  const m = new Match(table(game, { mode: 'ai', players: [{ ...human, ai: a }, { ...human, name: 'B', ai: b }] }), hooks(log), seed);
  for (let i = 0; i < 400000 && m.phase !== 'over'; i++) {
    if (m.phase === 'think') await new Promise((r) => setTimeout(r, 20));
    else m.update(1 / 30);
  }
  return { m, log };
}

describe('blackball rack', () => {
  it('has seven reds, seven yellows and the black on the foot spot, with no balls overlapping', () => {
    for (let seed = 1; seed < 12; seed++) {
      const w = new World();
      rackBlackball(w, makeRng(seed));
      expect(w.balls.every((b) => b.state === ACTIVE)).toBe(true);
      expect(Math.hypot(w.balls[8].x - FOOT_X, w.balls[8].y)).toBeLessThan(0.001);
      for (const b of w.balls) expect(w.isFree(b.x, b.y, b.id, -0.0002)).toBe(true);
      expect(w.balls[0].x).toBeLessThan(BLACKBALL_BAULK_X);
    }
  });
});

describe('blackball rules', () => {
  const reds = { groups: ['solids', 'stripes'] as RulesState['groups'] };
  const onBlack = { ...reds, onTable: [8, 9, 10] };
  const b = state({ breakShot: true });
  it('needs a pot or two balls over the middle on the break', () => {
    expect(judgeBlackball(b, shot(1, [], { crossed: 1 }))).toMatchObject({ foul: 'weak-break', next: 1, freeShot: true });
    expect(judgeBlackball(b, shot(1, [], { crossed: 2 }))).toMatchObject({ foul: null, next: 1, ballInHand: false });
    expect(judgeBlackball(b, shot(1, [3], { crossed: 0 }))).toMatchObject({ foul: null, next: 0, groups: [null, null] });
  });
  it('racks again for the same player when the black drops on the break, even with the cue ball', () => {
    expect(judgeBlackball(b, shot(1, [8, 0]))).toMatchObject({ rerack: true, next: 0, winner: null, foul: null, reason: 'black-on-break' });
  });
  it('settles colours on the first normal pot of one colour only', () => {
    expect(judgeBlackball(state(), shot(9, [9]))).toMatchObject({ groups: ['stripes', 'solids'], groupsJustSet: true, next: 0 });
    expect(judgeBlackball(state(), shot(9, [9, 1]))).toMatchObject({ groups: [null, null], next: 0 });
    expect(judgeBlackball(state({ freeShot: true }), shot(9, [9]))).toMatchObject({ groups: [null, null], next: 0 });
  });
  it('gives a free shot after every foul', () => {
    for (const [s, foul] of [[shot(1, [0]), 'scratch'], [shot(null), 'no-contact'], [shot(9), 'wrong-ball'], [shot(1, [], { railAfterContact: false }), 'no-rail'], [shot(1, [9]), 'opponent-only']] as const)
      expect(judgeBlackball(state(reds), s)).toMatchObject({ foul, next: 1, ballInHand: true, freeShot: true });
  });
  it('lets any ball be hit first on a free shot, and ends the visit if nothing drops', () => {
    expect(targetsFor('blackball', state({ ...reds, freeShot: true }))).toEqual(all);
    expect(judgeBlackball(state({ ...reds, freeShot: true }), shot(9, [2]))).toMatchObject({ foul: null, next: 0 });
    expect(judgeBlackball(state({ ...reds, freeShot: true }), shot(9))).toMatchObject({ foul: null, next: 1, ballInHand: false });
    expect(judgeBlackball(state({ ...reds, freeShot: true }), shot(9, [9]))).toMatchObject({ foul: 'opponent-only' });
  });
  it('waives the cushion when snookered', () => expect(judgeBlackball(state({ ...reds, snookered: true }), shot(1, [], { railAfterContact: false }))).toMatchObject({ foul: null, next: 1 }));
  it('allows both colours to drop if your own is hit first', () => expect(judgeBlackball(state(reds), shot(1, [1, 9]))).toMatchObject({ foul: null, next: 0 }));
  it('decides the frame on the black', () => {
    expect(judgeBlackball(state(onBlack), shot(8, [8]))).toMatchObject({ winner: 0, reason: 'black-potted' });
    expect(judgeBlackball(state(onBlack), shot(8, [8, 0]))).toMatchObject({ winner: 1, reason: 'black-foul' });
    expect(judgeBlackball(state(onBlack), shot(9, [8]))).toMatchObject({ winner: 1, reason: 'black-foul' });
    expect(judgeBlackball(state(reds), shot(1, [8]))).toMatchObject({ winner: 1, reason: 'black-early' });
    expect(judgeBlackball(state(), shot(1, [8]))).toMatchObject({ winner: 1, reason: 'black-early' });
  });
  it('allows the last colour and the black in one shot', () => expect(judgeBlackball(state({ ...reds, onTable: [7, 8, 9] }), shot(7, [7, 8]))).toMatchObject({ winner: 0 }));
});

describe('blackball at the table', () => {
  it('breaks from baulk and accepts a full-power break', () => {
    let legal = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const log: string[] = [];
      const m = new Match(table('blackball'), hooks(log), seed);
      m.moveCueBall(0, 0.1);
      expect(m.world.balls[0].x).toBeLessThan(BLACKBALL_BAULK_X);
      shoot(m, 1);
      if (!log.some((l) => l.includes('too soft'))) legal++;
    }
    expect(legal).toBe(8);
  });
  it('fouls a soft break and gives a free shot from where the ball lies or from baulk', () => {
    const log: string[] = [];
    const m = new Match(table('blackball'), hooks(log), 3);
    const first = m.current;
    shoot(m, 0.25);
    expect(log.at(-1)).toMatch(/too soft.*free shot/);
    expect(m.current).toBe(1 - first);
    expect(m.freeShot && m.ballInHand).toBe(true);
    const c = m.world.balls[0];
    const lie = { x: c.x, y: c.y };
    expect(m.moveCueBall(0.2, -0.3)).toBe(true);
    expect(c.x).toBeLessThan(BLACKBALL_BAULK_X);
    m.moveCueBall(lie.x + 0.01, lie.y);
    expect({ x: c.x, y: c.y }).toEqual(lie);
  });
  it('returns a potted cue ball to baulk', () => {
    const m = new Match(table('blackball'), hooks(), 3);
    layout(m, { 0: [HALF_L - 0.2, HALF_W0 - 0.2], 1: [0, 0], 9: [0.2, 0], 8: [0.4, 0] });
    const first = m.current;
    shoot(m, 0.4, Math.PI / 4);
    expect(m.current).toBe(1 - first);
    expect(m.freeShot && m.ballInHand).toBe(true);
    expect(m.world.balls[0].state).toBe(ACTIVE);
    expect(m.world.balls[0].x).toBeLessThan(BLACKBALL_BAULK_X);
  });
  it('knows a snooker from a clear shot', () => {
    const w = new World();
    for (const b of w.balls) b.state = OUT;
    w.place(0, -0.5, 0);
    w.place(1, 0.5, 0);
    expect(isSnookered(w, [1])).toBe(false);
    w.place(9, -0.42, 0);
    expect(isSnookered(w, [1])).toBe(true);
    w.place(9, 0, 0.05);
    expect(isSnookered(w, [1])).toBe(false);
  });
  it('plays computer frames to a result decided on the black', async () => {
    for (const [a, b, seed] of [['medium', 'hard', 1], ['hard', 'medium', 2], ['medium', 'medium', 3], ['easy', 'expert', 4]] as const) {
      const { m, log } = await frame('blackball', a, b, seed);
      expect(m.phase).toBe('over');
      expect(log.at(-1)).toMatch(/^over:[01]:black-(potted|early|foul)$/);
      if (log.at(-1)!.endsWith('potted')) expect(m.onTable).not.toContain(8);
    }
  }, 240000);
});

describe('pyramid rack', () => {
  it('has the apex on the foot spot and the cue ball in the house', () => {
    const w = new World();
    rackPyramid(w, makeRng(4));
    const xs = w.balls.slice(1).map((b) => b.x);
    expect(Math.min(...xs)).toBeCloseTo(FOOT_X, 3);
    for (const b of w.balls) expect(w.isFree(b.x, b.y, b.id, -0.0002)).toBe(true);
    expect(w.balls[0].x).toBeLessThan(HEAD_X);
  });
});

describe('pyramid rules', () => {
  const p = (o: Partial<RulesState> = {}) => state({ scores: [0, 0], ...o });
  it('judges the break by pots, cushions and the centre line', () => {
    const b = p({ breakShot: true });
    expect(judgePyramid(b, shot(1, [], { objectRails: 3, crossed: 0 }))).toMatchObject({ foul: null, next: 1 });
    expect(judgePyramid(b, shot(1, [], { objectRails: 2, crossed: 1 }))).toMatchObject({ foul: null });
    expect(judgePyramid(b, shot(1, [], { objectRails: 2, crossed: 0 }))).toMatchObject({ foul: 'weak-break', takes: 1, next: 1 });
    expect(judgePyramid(b, shot(1, [4], { objectRails: 0 }))).toMatchObject({ foul: null, points: 1, next: 0 });
  });
  it('scores every ball and keeps the turn', () => expect(judgePyramid(p(), shot(3, [3, 12]))).toMatchObject({ points: 2, next: 0, foul: null, winner: null }));
  it('scores the cue ball by lifting a ball and playing from the house', () => expect(judgePyramid(p(), shot(3, [0]))).toMatchObject({ foul: null, takes: 0, next: 0, ballInHand: true, points: 0 }));
  it('wins at eight', () => {
    expect(judgePyramid(p({ scores: [7, 3] }), shot(3, [3]))).toMatchObject({ winner: 0, reason: 'first-to-eight' });
    expect(judgePyramid(p({ scores: [7, 3] }), shot(3, [0]))).toMatchObject({ winner: null, takes: 0 });
  });
  it('takes nothing for a foul, puts the balls back and gives the opponent a ball', () => {
    expect(judgePyramid(p({ scores: [7, 0], house: [3] }), shot(3, [5]))).toMatchObject({ foul: 'house', winner: null, takes: 1, next: 1, respot: [5], ballInHand: false });
    expect(judgePyramid(p(), shot(null, [0]))).toMatchObject({ foul: 'scratch', takes: 1, ballInHand: true });
    expect(judgePyramid(p(), shot(3, [], { complete: false }))).toMatchObject({ foul: 'soft', takes: 1 });
  });
  it('recognises a completed stroke', () => {
    const hit = { type: 'hit' as const, a: 0, b: 1, x: 0, y: 0, speed: 1 };
    const rail = (ball: number, x: number, y: number) => ({ type: 'cushion' as const, ball, x, y, speed: 1 });
    const cross = (ball: number) => ({ type: 'cross' as const, ball });
    expect(summarise([hit, rail(1, 0.3, 0.6)]).complete).toBe(false);
    expect(summarise([hit, rail(1, 0.3, 0.6), rail(1, 0.4, 0.6)]).complete).toBe(false);
    expect(summarise([hit, rail(1, 0.3, 0.6), rail(1, HALF_L, 0.1)]).complete).toBe(true);
    expect(summarise([hit, rail(1, 0.3, 0.6), cross(1)]).complete).toBe(true);
    expect(summarise([hit, cross(1), rail(1, 0.3, 0.6)]).complete).toBe(true);
    expect(summarise([hit, rail(0, 0.3, 0.6), cross(1)]).complete).toBe(false);
    expect(summarise([rail(0, 0.3, 0.6), cross(0), hit]).complete).toBe(false);
    expect(summarise([hit, rail(1, 0.3, 0.6), { ...hit, a: 1, b: 2 }, rail(2, HALF_L, 0.1)]).complete).toBe(true);
  });
});

describe('pyramid at the table', () => {
  it('lets the opponent take a ball, then play, pass or rack after a soft break', () => {
    const log: string[] = [];
    const m = new Match(table('pyramid'), hooks(log), 3);
    const first = m.current;
    const second = (1 - first) as 0 | 1;
    shoot(m, 0.12);
    expect(log.at(-1)).toMatch(/too soft.*takes a ball/);
    expect(m.current).toBe(second);
    expect(m.taking).toBe(true);
    m.setPower(0.5);
    expect(m.shoot()).toBe(false);
    m.takeBall(5);
    expect(m.scores[second]).toBe(1);
    expect(m.onTable).toHaveLength(14);
    expect(m.choices).toEqual(['play', 'pass', 'rerack']);
    m.setPower(0.5);
    expect(m.shoot()).toBe(false);
    m.choose('rerack');
    expect(m.breakShot && m.current === second && m.onTable.length === 15).toBe(true);
    expect(m.scores[second]).toBe(1);
  });
  it('passes the shot back when asked', () => {
    const m = new Match(table('pyramid'), hooks(), 3);
    const first = m.current;
    shoot(m, 0.12);
    m.takeBall(5);
    m.choose('pass');
    expect(m.current).toBe(first);
    expect(m.choices).toEqual([]);
    m.setPower(0.5);
    expect(m.shoot()).toBe(true);
  });
  it('counts a cue ball potted off another ball, then plays from the house', () => {
    const m = new Match(table('pyramid'), hooks(), 1);
    const me = m.current;
    // Cue ball follows straight through a ball hanging over the corner.
    layout(m, { 0: [0.6, 0.12], 1: [HALF_L - 0.05, HALF_W0 - 0.05], 2: [0, 0], 3: [0.2, -0.2], 4: [-0.8, 0.1] });
    m.setAngle(Math.atan2(HALF_W0 - 0.05 - 0.12, HALF_L - 0.05 - 0.6));
    m.setSpin(0, 0.5);
    m.setPower(0.6);
    m.shoot();
    play(m);
    expect(m.taking).toBe(true);
    expect(m.current).toBe(me);
    const was = m.scores[me];
    m.takeBall(3);
    expect(m.scores[me]).toBe(was + 1);
    expect(m.choices).toEqual([]);
    expect(m.ballInHand).toBe(true);
    m.moveCueBall(0.5, 0);
    expect(m.world.balls[0].x).toBeLessThan(HEAD_X);
    // The ball behind the line cannot be hit first.
    expect(m.targets).toEqual([2]);
    shoot(m, 0.4, Math.atan2(m.world.balls[4].y - m.world.balls[0].y, m.world.balls[4].x - m.world.balls[0].x));
    expect(m.current).toBe(1 - me);
    expect(m.taking).toBe(true);
  });
  it('uses the far end as the house when every ball is behind the line', () => {
    const m = new Match(table('pyramid'), hooks(), 1);
    layout(m, { 0: [0, 0], 2: [-0.8, 0], 3: [-0.9, 0.2] });
    m.ballInHand = true;
    m.moveCueBall(-0.9, -0.2);
    expect(m.world.balls[0].x).toBeGreaterThan(FOOT_X);
    expect(m.targets).toEqual([2, 3]);
  });
  it('ends at once when a taken ball is the eighth point', () => {
    const log: string[] = [];
    const m = new Match(table('pyramid'), hooks(log), 3);
    const second = (1 - m.current) as 0 | 1;
    m.scores[second] = 7;
    shoot(m, 0.12);
    m.takeBall(5);
    expect(log.at(-1)).toBe(`over:${second}:first-to-eight`);
  });
  it('plays computer frames to exactly one player on eight or more', async () => {
    for (const [a, b, seed] of [['medium', 'hard', 1], ['hard', 'medium', 2], ['medium', 'medium', 3], ['easy', 'expert', 4]] as const) {
      const { m, log } = await frame('pyramid', a, b, seed);
      expect(log.at(-1)).toBe(`over:${m.winner}:first-to-eight`);
      expect(m.scores[m.winner!]).toBeGreaterThanOrEqual(8);
      expect(m.scores[1 - m.winner!]).toBeLessThan(8);
    }
  }, 240000);
});
const HALF_W0 = HALF_L / 2;

describe('free play', () => {
  const free = (l: Layout) => new Match(table('free', { mode: 'practice', layout: l, players: [human] }), hooks(), 6);
  it('racks each choice of balls', () => {
    for (const l of ['eight', 'pyramid', 'blackball', 'scatter'] as Layout[]) {
      const m = free(l);
      expect(m.onTable).toHaveLength(15);
      expect(m.breakShot).toBe(l !== 'scatter');
      expect(m.set).toBe(l === 'scatter' ? 'eight' : l);
      expect(shoot(m, 1)).toBe(true);
      expect(m.phase).toBe('aim');
      expect(m.current).toBe(0);
    }
  });
  it('never calls a foul or a loss, even for the black and the cue ball', () => {
    const m = free('blackball');
    layout(m, { 0: [0.6, 0], 8: [HALF_L - 0.05, HALF_W0 - 0.05], 1: [0, 0] });
    shoot(m, 0.8, Math.atan2(HALF_W0 - 0.05, HALF_L - 0.05 - 0.6));
    expect(m.onTable).toEqual([1]);
    expect(m.phase).toBe('aim');
    expect(m.tally[0].fouls).toBe(0);
  });
  it('lets every ball be arranged, and undoes a shot', () => {
    const m = free('eight');
    expect(m.moveBall(3, 0, 0)).toBe(false);
    m.takeInHand();
    expect(m.moveBall(3, 0, 0.1)).toBe(true);
    expect([m.world.balls[3].x, m.world.balls[3].y]).toEqual([0, 0.1]);
    m.moveBall(4, 0.001, 0.1);
    expect(m.world.isFree(m.world.balls[4].x, m.world.balls[4].y, 4, 0)).toBe(true);
    m.moveCueBall(0.2, -0.3);
    expect(m.world.balls[0].x).toBeCloseTo(0.2);
    shoot(m, 0.7, 2);
    m.undo();
    expect([m.world.balls[3].x, m.world.balls[3].y]).toEqual([0, 0.1]);
    expect(m.breakShot).toBe(false);
  });
});

it('the ordinary practice table only moves the cue ball', () => {
  const m = new Match({ mode: 'practice', players: [human], callEight: false, shotClock: 0 }, hooks(), 6);
  m.takeInHand();
  expect(m.moveBall(3, 0, 0.1)).toBe(false);
});

it('spots several balls without stacking them', () => {
  const w = new World();
  for (const b of w.balls) b.state = OUT;
  for (const id of [1, 2, 3]) spotBall(w, id);
  for (const id of [1, 2, 3]) expect(w.isFree(w.balls[id].x, w.balls[id].y, id, 0)).toBe(true);
  expect(settle(w)).toBe(0);
});
