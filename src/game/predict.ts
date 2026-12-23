import { ACTIVE, STEP, World } from '../physics/world';

export interface Prediction {
  /** Cue-ball centre path up to the first object ball, or the end of the guide. */
  path: [number, number][];
  ghost: { x: number; y: number } | null;
  target: number | null;
  /** Object ball: start point, unit direction and share of the energy it receives. */
  object: { x: number; y: number; dx: number; dy: number; share: number } | null;
  /** Cue-ball path after contact. */
  after: [number, number][];
}

const sim = new World();

/** Aiming guide. Runs the real physics, so throw, follow, draw and english are all accounted for. */
export function predict(w: World, angle: number, speed: number, side: number, top: number, cushions: number): Prediction {
  sim.copyFrom(w);
  sim.strike(angle, speed, side, top);
  const cue = sim.balls[0];
  const path: [number, number][] = [[cue.x, cue.y]];
  let bounces = 0;
  let seen = 0;
  for (let i = 0; i < 1800; i++) {
    sim.step(STEP);
    for (; seen < sim.events.length; seen++) {
      const e = sim.events[seen];
      if (e.type === 'cushion' && e.ball === 0) {
        path.push([cue.x, cue.y]);
        if (bounces++ >= cushions) return { path, ghost: { x: cue.x, y: cue.y }, target: null, object: null, after: [] };
      } else if (e.type === 'pocket' && e.ball === 0) {
        path.push([cue.x, cue.y]);
        return { path, ghost: null, target: null, object: null, after: [] };
      } else if (e.type === 'hit' && (e.a === 0 || e.b === 0)) {
        const id = e.a === 0 ? e.b : e.a;
        const t = sim.balls[id];
        const from = w.balls[id];
        // Contact point geometry comes from the event, before either ball moves on.
        const gx = 2 * e.x - from.x;
        const gy = 2 * e.y - from.y;
        path.push([gx, gy]);
        const v = Math.hypot(t.vx, t.vy);
        const after: [number, number][] = [[gx, gy]];
        let run = 0;
        for (let k = 0; k < 500 && run < 0.42 && cue.state === ACTIVE; k++) {
          const lx = cue.x;
          const ly = cue.y;
          sim.step(STEP);
          run += Math.hypot(cue.x - lx, cue.y - ly);
          if (k % 12 === 0) after.push([cue.x, cue.y]);
          if (sim.events.some((q, n) => n > seen && ((q.type === 'hit' && (q.a === 0 || q.b === 0)) || (q.type === 'cushion' && q.ball === 0)))) break;
          if (cue.vx === 0 && cue.vy === 0 && cue.wx === 0 && cue.wy === 0) break;
        }
        return {
          path,
          ghost: { x: gx, y: gy },
          target: id,
          object: v > 0.01 ? { x: from.x, y: from.y, dx: t.vx / v, dy: t.vy / v, share: Math.min(1, v / speed) } : null,
          after,
        };
      }
    }
    if (cue.vx === 0 && cue.vy === 0) break;
  }
  path.push([cue.x, cue.y]);
  return { path, ghost: null, target: null, object: null, after: [] };
}
