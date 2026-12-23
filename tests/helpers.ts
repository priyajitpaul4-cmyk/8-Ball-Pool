import { planShot, type AiRequest, type Difficulty } from '../src/ai/ai';
import { judge, legalTargets, summarise, type Group, type RulesState } from '../src/game/rules';
import { rackBalls, spotBall } from '../src/physics/rack';
import { makeRng } from '../src/physics/rng';
import { ACTIVE, World } from '../src/physics/world';

export function settle(w: World, max = 20000) {
  let n = 0;
  while (w.moving && n++ < max) w.step();
  return n;
}

/** Plays a complete AI v AI frame through the real rules engine, without any rendering. */
export function playFrame(players: [Difficulty, Difficulty], seed: number, maxShots = 400) {
  const rng = makeRng(seed);
  const w = new World();
  rackBalls(w, rng);
  let current: 0 | 1 = (seed % 2) as 0 | 1;
  let groups: [Group | null, Group | null] = [null, null];
  let breakShot = true;
  let hand = true;
  const stats = { shots: [0, 0], pots: [0, 0], fouls: [0, 0], winner: null as 0 | 1 | null, reason: '', think: 0, maxThink: 0 };
  for (let i = 0; i < maxShots; i++) {
    const onTable = w.balls.filter((b) => b.id && b.state === ACTIVE).map((b) => b.id);
    const state: RulesState = { current, groups, breakShot, onTable, calledPocket: null };
    const targets = legalTargets(state);
    const req: AiRequest = {
      balls: w.balls.filter((b) => b.state === ACTIVE && !(hand && b.id === 0)).map((b) => ({ id: b.id, x: b.x, y: b.y })),
      targets,
      opponent: groups[current] ? onTable.filter((b) => b !== 8 && !targets.includes(b)) : [],
      breakShot,
      ballInHand: hand,
      difficulty: players[current],
      seed: Math.floor(rng() * 1e9),
    };
    const t0 = performance.now();
    const s = planShot(req);
    const dt = performance.now() - t0;
    stats.think += dt;
    stats.maxThink = Math.max(stats.maxThink, dt);
    if (s.place) w.place(0, s.place.x, s.place.y);
    w.events.length = 0;
    w.strike(s.angle, s.speed, s.side, s.top);
    settle(w);
    const sum = summarise(w.events);
    const o = judge(state, sum);
    if (!breakShot) {
      stats.shots[current]++;
      if (sum.pocketed.some((p) => targets.includes(p.ball)) && !o.foul) stats.pots[current]++;
      if (o.foul) stats.fouls[current]++;
    }
    if (o.winner !== null) {
      stats.winner = o.winner;
      stats.reason = o.reason;
      return stats;
    }
    if (o.spotEight) spotBall(w, 8);
    if (o.rerack) rackBalls(w, rng);
    breakShot = o.rerack;
    groups = o.groups;
    current = o.next;
    hand = o.ballInHand || o.rerack;
  }
  return stats;
}
