import { describe, expect, it } from 'vitest';
import { Match, type MatchConfig } from '../src/game/match';
import { groupOf } from '../src/game/rules';
import { ACTIVE } from '../src/physics/world';

const hooks = (log: string[] = []) => ({
  physics() {}, strike() {}, state() {},
  message: (t: string) => void log.push(t),
  over: (w: number, r: string) => void log.push(`over:${w}:${r}`),
});
const human = { name: 'A', avatar: 1, ai: null };
const local: MatchConfig = { mode: 'local', players: [human, { ...human, name: 'B' }], callEight: false, shotClock: 0 };
const play = (m: Match) => { for (let i = 0; i < 6000 && (m.phase === 'strike' || m.phase === 'roll'); i++) m.update(1 / 60); };

describe('match controller', () => {
  it('plays AI matches to a finish', async () => {
    for (let seed = 1; seed <= 3; seed++) {
      const log: string[] = [];
      const m = new Match({ ...local, mode: 'ai', players: [{ ...human, ai: 'medium' }, { ...human, ai: 'hard' }] }, hooks(log), seed);
      for (let i = 0; i < 200000 && m.phase !== 'over'; i++) {
        if (m.phase === 'think') await new Promise((r) => setTimeout(r, 20));
        else m.update(1 / 30);
      }
      expect(m.phase).toBe('over');
      expect(log.at(-1)).toMatch(/^over:[01]:eight/);
    }
  }, 120000);

  it('ignores input unless it is a human turn, and blocks shots with no power', () => {
    const m = new Match(local, hooks(), 5);
    expect(m.shoot()).toBe(false);
    m.setPower(0.9);
    expect(m.shoot()).toBe(true);
    const a = m.aim.angle;
    m.setAngle(2);
    expect(m.aim.angle).toBe(a);
    expect(m.shoot()).toBe(false);
    play(m);
    expect(m.phase).toBe('aim');
  });

  it('shoots harder with more power', () => {
    const top = (p: number) => {
      const m = new Match(local, hooks(), 5);
      m.setPower(p);
      m.shoot();
      while (m.phase === 'strike') m.update(1 / 240);
      return Math.hypot(m.world.balls[0].vx, m.world.balls[0].vy);
    };
    const v = [0.1, 0.4, 0.7, 1].map(top);
    expect(v).toEqual([...v].sort((a, b) => a - b));
    expect(v[3]).toBeGreaterThan(v[0] * 8);
  });

  it('restarts to a clean rack from any point', () => {
    const m = new Match(local, hooks(), 9);
    m.setPower(1);
    m.shoot();
    for (let i = 0; i < 40; i++) m.update(1 / 60);
    m.restart();
    expect(m.phase).toBe('aim');
    expect(m.onTable).toHaveLength(15);
    expect(m.world.moving).toBe(false);
    expect(m.groups).toEqual([null, null]);
    expect(m.breakShot && m.ballInHand).toBe(true);
    m.setPower(1);
    expect(m.shoot()).toBe(true);
    play(m);
    expect(m.breakShot).toBe(false);
  });

  it('never lets the cue ball be placed on another ball or past the break line', () => {
    const m = new Match(local, hooks(), 2);
    m.moveCueBall(1, 0.3);
    expect(m.world.balls[0].x).toBeLessThanOrEqual(-0.559);
    m.breakShot = false;
    for (const b of m.world.balls.slice(1)) {
      m.moveCueBall(b.x + 0.004, b.y);
      expect(m.world.isFree(m.world.balls[0].x, m.world.balls[0].y, 0, 0)).toBe(true);
    }
  });

  it('requires a call on the 8 when that rule is on', () => {
    const log: string[] = [];
    const m = new Match({ ...local, callEight: true }, hooks(log), 2);
    m.breakShot = false;
    m.groups = m.current === 0 ? ['solids', 'stripes'] : ['stripes', 'solids'];
    for (const b of m.world.balls) if (groupOf(b.id) === 'solids') b.state = 2;
    m.setPower(0.5);
    expect(m.shoot()).toBe(false);
    m.callPocket(3);
    m.setPower(0.5);
    expect(m.shoot()).toBe(true);
  });

  it('hands over ball in hand when the shot clock runs out', () => {
    const m = new Match({ ...local, shotClock: 30 }, hooks(), 2);
    const first = m.current;
    for (let i = 0; i < 31 * 30; i++) m.update(1 / 30);
    expect(m.current).toBe(1 - first);
    expect(m.ballInHand).toBe(true);
    expect(m.tally[first].fouls).toBe(1);
  });

  it('undoes a practice shot exactly', () => {
    const m = new Match({ mode: 'practice', players: [human], callEight: false, shotClock: 0 }, hooks(), 3);
    m.rack(true);
    const before = m.world.balls.map((b) => [b.x, b.y]);
    m.setAngle(0.4);
    m.setPower(0.8);
    m.shoot();
    play(m);
    expect(m.canUndo).toBe(true);
    m.undo();
    expect(m.world.balls.map((b) => [b.x, b.y])).toEqual(before);
    expect(m.world.balls.every((b) => b.state === ACTIVE)).toBe(true);
  });
});
