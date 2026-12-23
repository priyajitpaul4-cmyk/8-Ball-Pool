import { describe, expect, it } from 'vitest';
import { predict } from '../src/game/predict';
import { rackBalls, scatterBalls } from '../src/physics/rack';
import { makeRng } from '../src/physics/rng';
import { BALL_R as R, HALF_L, HALF_W, POCKETS } from '../src/physics/table';
import { ACTIVE, OUT, World } from '../src/physics/world';
import { settle } from './helpers';

const energy = (w: World) => w.balls.filter((b) => b.state === ACTIVE).reduce((s, b) => s + (b.vx ** 2 + b.vy ** 2) / 2 + 0.2 * R * R * (b.wx ** 2 + b.wy ** 2 + b.wz ** 2), 0);

function checkLayout(w: World) {
  for (const a of w.balls) {
    if (a.state !== ACTIVE) continue;
    expect(Number.isFinite(a.x + a.y)).toBe(true);
    const nearPocket = POCKETS.some((p) => Math.hypot(p.x - a.x, p.y - a.y) < 0.14);
    if (!nearPocket) {
      expect(Math.abs(a.x)).toBeLessThanOrEqual(HALF_L - R + 1e-4);
      expect(Math.abs(a.y)).toBeLessThanOrEqual(HALF_W - R + 1e-4);
    }
    for (const b of w.balls) if (b.id > a.id && b.state === ACTIVE) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(2 * R - 1e-5);
  }
}

describe('ball motion', () => {
  it('never overlaps, escapes or gains energy, at any speed', () => {
    for (let seed = 0; seed < 60; seed++) {
      const rng = makeRng(seed);
      const w = new World();
      if (seed % 2) rackBalls(w, rng);
      else scatterBalls(w, rng);
      w.strike(rng() * Math.PI * 2, 2 + rng() * 8, rng() - 0.5, rng() - 0.5);
      let e = energy(w);
      for (let i = 0; i < 20000 && w.moving; i++) {
        w.step();
        const now = energy(w);
        if (now > e * 1.002 + 1e-6) throw new Error(`energy rose from ${e} to ${now} (seed ${seed}, step ${i})`);
        e = now;
        if (i % 25 === 0) checkLayout(w);
      }
      expect(w.moving).toBe(false);
      checkLayout(w);
    }
  }, 60000);

  it('is deterministic', () => {
    const run = () => {
      const w = new World();
      rackBalls(w, makeRng(4));
      w.strike(0.01, 9);
      settle(w);
      return w.balls.map((b) => [b.x, b.y, b.state]);
    };
    expect(run()).toEqual(run());
  });

  it('separates balls at about 90 degrees after a sliding hit', () => {
    const w = new World();
    w.place(0, -0.1, 0);
    w.place(1, 0, R);
    w.strike(0, 3);
    while (!w.events.length) w.step();
    const [a, b] = w.balls;
    const ang = Math.abs(Math.atan2(a.vy, a.vx) - Math.atan2(b.vy, b.vx)) * (180 / Math.PI);
    expect(ang).toBeGreaterThan(84);
    expect(ang).toBeLessThan(96);
  });

  it('draws back with low spin and follows with high spin', () => {
    const finish = (top: number) => {
      const w = new World();
      w.place(0, -0.3, 0);
      w.place(1, 0, 0);
      w.strike(0, 2, 0, top);
      while (!w.events.length) w.step();
      const x = w.balls[0].x;
      for (let i = 0; i < 400; i++) w.step();
      return w.balls[0].x - x;
    };
    expect(finish(-0.5)).toBeLessThan(-0.05);
    expect(finish(0.5)).toBeGreaterThan(0.05);
  });

  it('turns off a cushion in the direction of the side spin', () => {
    const exit = (side: number) => {
      const w = new World();
      w.place(0, 0.5, 0);
      w.strike(0, 2, side);
      while (!w.events.length) w.step();
      return w.balls[0].vy;
    };
    expect(exit(0.5)).toBeLessThan(-0.2);
    expect(exit(-0.5)).toBeGreaterThan(0.2);
    expect(Math.abs(exit(0))).toBeLessThan(1e-6);
  });

  it('travels further with more speed', () => {
    let last = 0;
    for (const v of [0.5, 1, 2, 4, 8]) {
      const w = new World();
      w.place(0, -1, 0.1);
      w.strike(0, v);
      let d = 0;
      while (w.moving) {
        const x = w.balls[0].x;
        w.step();
        d += Math.abs(w.balls[0].x - x);
      }
      expect(d).toBeGreaterThan(last);
      last = d;
    }
  });
});

describe('pockets', () => {
  it.each(POCKETS.map((p) => [p.id, p] as const))('pocket %i takes a ball at every reasonable speed', (id, p) => {
    for (const v of [0.8, 2, 4, 7]) {
      const w = new World();
      const d = 0.4;
      w.place(0, p.ax + p.nx * d, p.ay + p.ny * d);
      w.strike(Math.atan2(p.ay - w.balls[0].y, p.ax - w.balls[0].x), v);
      settle(w);
      expect(w.balls[0].state).toBe(OUT);
      expect(w.events.find((e) => e.type === 'pocket')).toMatchObject({ pocket: id });
    }
  });

  it('rejects balls that hit the jaws well off line', () => {
    const w = new World();
    w.place(0, 0.8, -0.2);
    w.strike(Math.atan2(HALF_W - 0.2 + 0.2, 0.92 - 0.8), 3);
    for (let i = 0; i < 200; i++) w.step();
    expect(w.balls[0].state).toBe(ACTIVE);
  });
});

describe('break and guide', () => {
  it('spreads the rack like a real break', () => {
    let rails = 0;
    let made = 0;
    const N = 40;
    for (let i = 0; i < N; i++) {
      const rng = makeRng(i + 500);
      const w = new World();
      rackBalls(w, rng);
      w.place(0, -0.56, 0.15);
      w.strike(Math.atan2(-0.15, 1.12) + (rng() - 0.5) * 0.008, 10, 0, 0.1);
      settle(w);
      rails += new Set(w.events.flatMap((e) => (e.type === 'cushion' && e.ball ? [e.ball] : []))).size;
      made += w.events.filter((e) => e.type === 'pocket' && e.ball).length;
    }
    expect(rails / N).toBeGreaterThan(8);
    expect(made / N).toBeGreaterThan(0.4);
    expect(made / N).toBeLessThan(2.5);
  });

  it('racks legally: 8 in the middle, mixed back corners, nothing overlapping', () => {
    for (let s = 0; s < 30; s++) {
      const w = new World();
      rackBalls(w, makeRng(s));
      checkLayout(w);
      const xs = w.balls.slice(1).sort((a, b) => b.x - a.x).slice(0, 5).sort((a, b) => a.y - b.y);
      expect(xs[0].id < 8).not.toBe(xs[4].id < 8);
      expect(w.balls[8].y).toBeCloseTo(0, 3);
    }
  });

  it('shows the player what will actually happen', () => {
    for (let s = 0; s < 25; s++) {
      const rng = makeRng(s);
      const w = new World();
      scatterBalls(w, rng);
      const angle = rng() * Math.PI * 2;
      const p = predict(w, angle, 3, 0, 0, 1);
      w.strike(angle, 3);
      settle(w);
      const hit = w.events.find((e) => e.type === 'hit' && (e.a === 0 || e.b === 0));
      if (p.target !== null && hit?.type === 'hit') expect(p.target).toBe(hit.a || hit.b);
    }
  });
});
