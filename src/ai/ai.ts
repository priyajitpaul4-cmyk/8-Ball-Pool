import { gauss, makeRng, type Rng } from '../physics/rng';
import { BALL_R as R, FOOT_X, HALF_L, HALF_W, HEAD_X, POCKETS } from '../physics/table';
import { ACTIVE, MAX_SPEED, World } from '../physics/world';
import { summarise } from '../game/rules';
import type { GameKind } from '../game/modes';

export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert';
export const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard', 'expert'];

interface Skill {
  /** Standard deviation of the aiming error, in degrees. */
  aim: number;
  /** Relative standard deviation of shot speed. */
  power: number;
  /** Candidate shots simulated before choosing. */
  sims: number;
  /** Weight given to where the cue ball finishes. */
  position: number;
  spin: boolean;
  /** Extra simulations used to measure how risky a favourite shot is. */
  robust: number;
  safety: boolean;
}

export const SKILLS: Record<Difficulty, Skill> = {
  easy: { aim: 2.6, power: 0.2, sims: 10, position: 0, spin: false, robust: 0, safety: false },
  medium: { aim: 0.8, power: 0.1, sims: 40, position: 0.25, spin: false, robust: 0, safety: false },
  hard: { aim: 0.36, power: 0.06, sims: 110, position: 0.6, spin: true, robust: 3, safety: true },
  expert: { aim: 0.06, power: 0.02, sims: 240, position: 1, spin: true, robust: 5, safety: true },
};

export interface AiRequest {
  balls: { id: number; x: number; y: number }[];
  /** Balls that may legally be hit first. */
  targets: number[];
  /** Balls belonging to the opponent (empty on an open table). */
  opponent: number[];
  breakShot: boolean;
  ballInHand: boolean;
  difficulty: Difficulty;
  /** Rule set in play; the 8-ball only ends the frame in some of them. */
  game?: GameKind;
  seed: number;
  /** Stop searching after this many milliseconds and play the best shot so far. */
  budgetMs?: number;
}

export interface AiShot {
  angle: number;
  speed: number;
  side: number;
  top: number;
  place: { x: number; y: number } | null;
  pocket: number | null;
}

interface Candidate {
  angle: number;
  speed: number;
  side: number;
  top: number;
  pocket: number;
  target: number;
  ease: number;
}

interface Ctx {
  base: World;
  sim: World;
  req: AiRequest;
  skill: Skill;
  rng: Rng;
  deadline: number;
}

const late = (ctx: Ctx) => performance.now() > ctx.deadline;

const AI_STEP = 1 / 500;

function run(ctx: Ctx, c: Candidate) {
  const w = ctx.sim.copyFrom(ctx.base);
  w.strike(c.angle, c.speed, c.side, c.top);
  for (let i = 0; i < 6000 && w.moving; i++) w.step(AI_STEP);
  return summarise(w.events);
}

function clear(w: World, x0: number, y0: number, x1: number, y1: number, ignore: number[], width = 2 * R) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const l2 = dx * dx + dy * dy;
  for (const b of w.balls) {
    if (b.state !== ACTIVE || ignore.includes(b.id)) continue;
    const t = Math.max(0, Math.min(1, ((b.x - x0) * dx + (b.y - y0) * dy) / l2));
    if ((x0 + dx * t - b.x) ** 2 + (y0 + dy * t - b.y) ** 2 < width * width) return false;
  }
  return true;
}

/** Pot difficulty from pure geometry: 1 = trivial, 0 = impossible. */
function potEase(w: World, cx: number, cy: number, target: number, pocket: number, ignoreCue = 0) {
  const b = w.balls[target];
  const p = POCKETS[pocket];
  const px = p.ax - b.x;
  const py = p.ay - b.y;
  const pd = Math.hypot(px, py);
  if (pd < 0.01) return null;
  const ux = px / pd;
  const uy = py / pd;
  // Angle of approach to the pocket mouth. Side pockets reject shallow entries.
  const entry = -(ux * p.nx + uy * p.ny);
  if (entry < (p.corner ? 0.5 : 0.6) && pd > 0.09) return null;
  const gx = b.x - ux * 2 * R;
  const gy = b.y - uy * 2 * R;
  if (Math.abs(gx) > HALF_L - R * 0.98 || Math.abs(gy) > HALF_W - R * 0.98) return null;
  const cdx = gx - cx;
  const cdy = gy - cy;
  const cd = Math.hypot(cdx, cdy) || 1e-6;
  const cut = (cdx * ux + cdy * uy) / cd;
  if (cut < 0.2) return null;
  if (!clear(w, cx, cy, gx, gy, [ignoreCue, target], 2 * R * 0.985)) return null;
  if (!clear(w, b.x, b.y, p.ax, p.ay, [target, ignoreCue])) return null;
  const mouth = p.corner ? 1 : Math.max(0.2, (entry - 0.5) * 2);
  // Angular tolerance falls with object-ball distance, and thin or long cue paths magnify errors.
  const ease = (mouth * cut) / (0.25 + pd * (0.4 + cd));
  return { ease, angle: Math.atan2(cdy, cdx), cd, pd, cut };
}

function bestLeave(w: World, targets: number[]) {
  const cue = w.balls[0];
  if (cue.state !== ACTIVE) return 0;
  let best = 0;
  let second = 0;
  for (const t of targets) {
    if (w.balls[t].state !== ACTIVE) continue;
    for (const p of POCKETS) {
      const e = potEase(w, cue.x, cue.y, t, p.id);
      if (!e) continue;
      if (e.ease > best) {
        second = best;
        best = e.ease;
      } else if (e.ease > second) second = e.ease;
    }
  }
  return Math.min(1, best * 0.55) + Math.min(0.35, second * 0.2);
}

const speedFor = (cd: number, pd: number, cut: number) => 0.85 + 1.05 * cd + (1.0 * pd) / Math.max(0.35, cut);

function directCandidates(ctx: Ctx): Candidate[] {
  const { base, req, skill } = ctx;
  const cue = base.balls[0];
  const shots: Candidate[] = [];
  const pots: { t: number; p: number; e: NonNullable<ReturnType<typeof potEase>> }[] = [];
  for (const t of req.targets)
    for (const p of POCKETS) {
      const e = potEase(base, cue.x, cue.y, t, p.id);
      if (e) pots.push({ t, p: p.id, e });
    }
  pots.sort((a, b) => b.e.ease - a.e.ease);
  const spins = skill.spin
    ? [[0, 0], [0, 0.35], [0, -0.4], [0.3, 0], [-0.3, 0], [0.25, 0.25], [-0.25, 0.25]]
    : skill.position > 0 ? [[0, 0], [0, 0.25], [0, -0.25]] : [[0, 0]];
  const powers = skill.position > 0 ? [1, 1.45, 0.8, 2] : [1.2];
  for (const { t, p, e } of pots) {
    const v = speedFor(e.cd, e.pd, e.cut);
    for (const k of powers)
      for (const [side, top] of spins) {
        shots.push({ angle: e.angle, speed: Math.min(MAX_SPEED * 0.85, v * k), side, top, pocket: p, target: t, ease: e.ease });
      }
  }
  // Interleave so that a limited budget still samples several different pots.
  const per = powers.length * spins.length;
  const order: Candidate[] = [];
  for (let k = 0; k < per; k++) for (let i = 0; i < pots.length; i++) order.push(shots[i * per + k]);
  return order.sort((a, b) => Math.round(b.ease * 2) - Math.round(a.ease * 2)).slice(0, skill.sims);
}

function score(ctx: Ctx, c: Candidate, w: World, s: ReturnType<typeof summarise>) {
  const { req, skill } = ctx;
  const potted = s.pocketed.map((p) => p.ball);
  const eightShot = req.targets.length === 1 && req.targets[0] === 8;
  // In Combo Pyramid the 8 is an ordinary ball, not a frame-winner to avoid.
  const eightEnds = (req.game ?? 'eight') !== 'pyramid';
  if (eightEnds && potted.includes(8) && !eightShot) return -20;
  if (potted.includes(0)) return eightShot && potted.includes(8) ? -20 : -5;
  if (s.firstHit === null || !req.targets.includes(s.firstHit) || !s.railAfterContact) return -4;
  if (eightShot) {
    const e = s.pocketed.find((p) => p.ball === 8);
    if (e) return e.pocket === c.pocket || c.pocket < 0 ? 12 : 2;
  }
  const made = potted.filter((b) => req.targets.includes(b)).length;
  if (!made) return missScore(ctx, w);
  const gifts = potted.filter((b) => req.opponent.includes(b)).length;
  let after = req.targets.filter((t) => w.balls[t].state === ACTIVE);
  if (!after.length && w.balls[8].state === ACTIVE) after = [8];
  return 5 + 0.35 * (made - 1) - 0.4 * gifts + 4 * skill.position * bestLeave(w, after) + Math.min(0.8, c.ease * 0.3);
}

/** A legal shot that pots nothing: judged by how little it leaves the opponent. */
function missScore(ctx: Ctx, w: World) {
  const { req } = ctx;
  let opp = req.opponent.filter((t) => w.balls[t].state === ACTIVE);
  if (!opp.length) opp = req.opponent.length ? [8] : w.balls.filter((b) => b.state === ACTIVE && b.id && b.id !== 8).map((b) => b.id);
  return 1.5 - 2 * bestLeave(w, opp);
}

/** Sweep every direction. Finds banks, kicks, combinations and safeties when no direct pot exists. */
function sweep(ctx: Ctx, n: number) {
  let best: Candidate | null = null;
  let bestScore = -Infinity;
  const phase = ctx.rng() * Math.PI * 2;
  const cue = ctx.base.balls[0];
  const angles: number[] = [];
  for (const t of ctx.req.targets) {
    const b = ctx.base.balls[t];
    const d = Math.hypot(b.x - cue.x, b.y - cue.y);
    const a = Math.atan2(b.y - cue.y, b.x - cue.x);
    if (!clear(ctx.base, cue.x, cue.y, b.x, b.y, [0, t])) continue;
    const span = Math.asin(Math.min(1, (2 * R) / d));
    for (const k of [0, 0.35, -0.35, 0.7, -0.7]) angles.push(a + span * k);
  }
  for (let i = 0; i < n; i++) angles.push(phase + (i / n) * Math.PI * 2);
  for (const angle of angles) {
    if (best && late(ctx)) break;
    for (const speed of [1.8, 3.6]) {
      const c: Candidate = { angle, speed, side: 0, top: 0, pocket: -1, target: -1, ease: 0 };
      const s = run(ctx, c);
      const v = score(ctx, c, ctx.sim, s);
      if (v > bestScore) {
        bestScore = v;
        best = c;
        const pot = s.pocketed.find((p) => ctx.req.targets.includes(p.ball));
        c.pocket = pot ? pot.pocket : -1;
      }
    }
  }
  return { best: best!, score: bestScore };
}

/** Throw and spin bend a pot slightly off the geometric line; nudge the aim until it drops centrally. */
function refine(ctx: Ctx, c: Candidate) {
  let best: Candidate | null = null;
  let run0 = 0;
  // Collect the window of angles that pot the ball and take its middle.
  for (let i = -6; i <= 6; i++) {
    const t = { ...c, angle: c.angle + (i * 0.22 * Math.PI) / 180 };
    const s = run(ctx, t);
    const ok = s.pocketed.some((p) => p.ball === c.target && p.pocket === c.pocket) && !s.pocketed.some((p) => p.ball === 0);
    if (ok) run0++;
    if (!ok || i === 6) {
      const end = ok ? i : i - 1;
      if (run0 > 0 && (!best || run0 > best.ease)) best = { ...c, angle: c.angle + ((end - (run0 - 1) / 2) * 0.22 * Math.PI) / 180, ease: run0 };
      run0 = 0;
    }
  }
  return best ? { ...best, ease: c.ease } : c;
}

function choose(ctx: Ctx): { c: Candidate; score: number } {
  const { skill, rng } = ctx;
  const scored: { c: Candidate; score: number }[] = [];
  for (const c of directCandidates(ctx)) {
    if (scored.length > 4 && late(ctx)) break;
    scored.push({ c, score: score(ctx, c, ctx.sim, run(ctx, c)) });
  }
  scored.sort((a, b) => b.score - a.score);

  if (skill.robust && scored.length) {
    // Re-test the favourites with realistic execution errors; prefer shots that survive them.
    for (const s of scored.slice(0, 8)) {
      if (late(ctx)) break;
      let sum = s.score;
      for (let i = 0; i < skill.robust; i++) {
        const c = { ...s.c, angle: s.c.angle + (gauss(rng) * Math.max(0.12, skill.aim) * Math.PI) / 180, speed: s.c.speed * (1 + gauss(rng) * skill.power) };
        sum += score(ctx, c, ctx.sim, run(ctx, c));
      }
      s.score = sum / (skill.robust + 1);
    }
    scored.slice(0, 8).sort((a, b) => b.score - a.score).forEach((s, i) => (scored[i] = s));
  }

  let top = scored[0];
  if (top && top.score >= 4) {
    if (skill.robust) return { c: refine(ctx, top.c), score: top.score };
    return top;
  }
  // The naive line may miss only because of throw. Better players correct for that.
  if (skill.sims >= 40) {
    const seen = new Set<string>();
    for (const s of scored) {
      const key = `${s.c.target}:${s.c.pocket}`;
      if (seen.has(key) || seen.size >= 4) continue;
      seen.add(key);
      const c = refine(ctx, s.c);
      const v = score(ctx, c, ctx.sim, run(ctx, c));
      if (!top || v > top.score) top = { c, score: v };
    }
    if (top && top.score >= 4) return top;
  }
  const s = sweep(ctx, skill.safety ? 120 : skill.sims >= 40 ? 70 : 36);
  if (!top || s.score > top.score) return { c: s.best, score: s.score };
  return top;
}

function placements(ctx: Ctx) {
  const { base, req, skill, rng } = ctx;
  const spots: { x: number; y: number; ease: number }[] = [];
  for (const t of req.targets) {
    const b = base.balls[t];
    for (const p of POCKETS) {
      const px = p.ax - b.x;
      const py = p.ay - b.y;
      const d = Math.hypot(px, py);
      for (const dist of [0.16, 0.3, 0.5]) {
        for (const off of [0, 0.35, -0.35, 0.65, -0.65]) {
          const a = Math.atan2(-py, -px) + off;
          const x = b.x - (px / d) * 2 * R + Math.cos(a) * dist;
          const y = b.y - (py / d) * 2 * R + Math.sin(a) * dist;
          if (!base.isFree(x, y, 0, 0.004)) continue;
          const e = potEase(base, x, y, t, p.id);
          if (e) spots.push({ x, y, ease: e.ease });
        }
      }
    }
  }
  spots.sort((a, b) => b.ease - a.ease);
  if (!spots.length) {
    for (let i = 0; i < 400 && spots.length < 3; i++) {
      const x = (rng() * 2 - 1) * (HALF_L - 0.06);
      const y = (rng() * 2 - 1) * (HALF_W - 0.06);
      if (base.isFree(x, y, 0, 0.004)) spots.push({ x, y, ease: 0 });
    }
  }
  return spots.slice(0, skill.safety ? 6 : skill.sims >= 40 ? 3 : 2);
}

export function planShot(req: AiRequest): AiShot {
  const rng = makeRng(req.seed);
  const skill = SKILLS[req.difficulty];
  const base = new World();
  for (const b of req.balls) base.place(b.id, b.x, b.y);

  if (req.breakShot) {
    const y = (rng() < 0.5 ? -1 : 1) * (0.05 + rng() * 0.18);
    const x = HEAD_X - 0.05 * rng();
    const err = ((gauss(rng) * skill.aim * 0.5) / 180) * Math.PI;
    const strength = { easy: 0.78, medium: 0.9, hard: 1, expert: 1 }[req.difficulty];
    return { angle: Math.atan2(-y, FOOT_X - x) + err, speed: MAX_SPEED * 1.25 * strength, side: 0, top: 0.08, place: { x, y }, pocket: null };
  }

  const ctx: Ctx = { base, sim: new World(), req, skill, rng, deadline: performance.now() + (req.budgetMs ?? Infinity) };
  let place: AiShot['place'] = null;
  let pick: { c: Candidate; score: number } | null = null;
  if (req.ballInHand) {
    const spots = placements(ctx);
    ctx.skill = { ...skill, sims: Math.ceil(skill.sims / 3) };
    for (const s of spots) {
      if (pick && late(ctx)) break;
      base.place(0, s.x, s.y);
      const r = choose(ctx);
      if (!pick || r.score > pick.score) {
        pick = r;
        place = { x: s.x, y: s.y };
      }
    }
    if (!pick) {
      place = { x: HEAD_X, y: 0 };
      base.place(0, place.x, place.y);
      pick = choose(ctx);
    }
  } else pick = choose(ctx);

  const c = pick.c;
  // Short shots are easier for people too: error scales with how much there is to judge.
  const pressure = c.ease > 0 ? Math.min(1.15, Math.max(0.55, 1.2 / (0.8 + c.ease))) : 1;
  return {
    angle: c.angle + (gauss(rng) * skill.aim * pressure * Math.PI) / 180,
    speed: Math.max(0.5, Math.min(MAX_SPEED, c.speed * (1 + gauss(rng) * skill.power))),
    side: c.side,
    top: c.top,
    place,
    pocket: c.pocket >= 0 ? c.pocket : null,
  };
}
