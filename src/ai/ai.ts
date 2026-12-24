import { gauss, makeRng, type Rng } from '../physics/rng';
import { BALL_R as R, FOOT_X, HALF_L, HALF_W, HEAD_X, POCKETS } from '../physics/table';
import { ACTIVE, MAX_SPEED, World } from '../physics/world';
import { summarise } from '../game/rules';
import type { GameId } from '../game/variants';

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
  seed: number;
  /** Stop searching after this many milliseconds and play the best shot so far. */
  budgetMs?: number;
  /** Which rules apply. 8-ball when omitted. */
  game?: GameId;
  /** Balls worth potting, when that is not the same as the balls that may be hit first. */
  pots?: number[];
  /** Limits on x for a cue ball in hand. Anywhere when omitted. */
  zone?: [number, number];
  /** Where the cue ball lies, if it may be left there instead of being moved. */
  lie?: { x: number; y: number };
  /** No straight path to a legal ball, so no cushion is needed. */
  snookered?: boolean;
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

const potsOf = (req: AiRequest) => req.pots ?? req.targets;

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

/**
 * Potting the cue ball off an object ball, which scores in pyramid. A cue ball without spin leaves
 * the contact at a right angle to the line of centres, so aim for the contact that points it at the pocket.
 */
function inOffEase(w: World, target: number, pocket: number, s: number) {
  const c = w.balls[0];
  const b = w.balls[target];
  const p = POCKETS[pocket];
  const pd = Math.hypot(p.ax - b.x, p.ay - b.y);
  if (pd < 2.2 * R) return null;
  const a = Math.atan2(p.ay - b.y, p.ax - b.x) + s * Math.acos((2 * R) / pd);
  const gx = b.x + Math.cos(a) * 2 * R;
  const gy = b.y + Math.sin(a) * 2 * R;
  if (Math.abs(gx) > HALF_L - R || Math.abs(gy) > HALF_W - R) return null;
  const out = Math.hypot(p.ax - gx, p.ay - gy) || 1e-6;
  const ux = (p.ax - gx) / out;
  const uy = (p.ay - gy) / out;
  const entry = -(ux * p.nx + uy * p.ny);
  if (entry < (p.corner ? 0.5 : 0.6)) return null;
  const cd = Math.hypot(gx - c.x, gy - c.y) || 1e-6;
  const cut = ((gx - c.x) * ux + (gy - c.y) * uy) / cd;
  const into = ((gx - c.x) * (b.x - gx) + (gy - c.y) * (b.y - gy)) / (cd * 2 * R);
  if (cut < 0.35 || into < 0.15) return null;
  if (!clear(w, c.x, c.y, gx, gy, [0, target], 2 * R * 0.985) || !clear(w, gx, gy, p.ax, p.ay, [0, target])) return null;
  return { ease: (0.6 * cut) / (0.25 + out * (0.4 + cd)), angle: Math.atan2(gy - c.y, gx - c.x), cd, pd: out, cut };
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
  const wanted = potsOf(req);
  const pots: { t: number; p: number; e: NonNullable<ReturnType<typeof potEase>> }[] = [];
  for (const t of req.targets) {
    if (!wanted.includes(t)) continue;
    for (const p of POCKETS) {
      const e = potEase(base, cue.x, cue.y, t, p.id);
      if (e) pots.push({ t, p: p.id, e });
      if (req.game === 'pyramid') {
        for (const s of [1, -1]) {
          const i = inOffEase(base, t, p.id, s);
          if (i) pots.push({ t: 0, p: p.id, e: i });
        }
      }
    }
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
  if (req.game === 'pyramid') return pyramidScore(ctx, c, w, s);
  const wanted = potsOf(req);
  const eightShot = wanted.length === 1 && wanted[0] === 8;
  if (potted.includes(8) && !eightShot) return -20;
  if (potted.includes(0)) return eightShot && potted.includes(8) ? -20 : -5;
  if (s.firstHit === null || !req.targets.includes(s.firstHit) || (!s.railAfterContact && !req.snookered)) return -4;
  if (eightShot) {
    const e = s.pocketed.find((p) => p.ball === 8);
    if (e) return e.pocket === c.pocket || c.pocket < 0 ? 12 : 2;
  }
  const made = potted.filter((b) => wanted.includes(b)).length;
  if (!made) return req.game === 'blackball' && potted.length ? -4 : missScore(ctx, w);
  const gifts = potted.filter((b) => req.opponent.includes(b)).length;
  let after = wanted.filter((t) => w.balls[t].state === ACTIVE);
  if (!after.length && w.balls[8].state === ACTIVE) after = [8];
  return 5 + 0.35 * (made - 1) - 0.4 * gifts + 4 * skill.position * bestLeave(w, after) + Math.min(0.8, c.ease * 0.3);
}

/** Every ball counts in pyramid, including the cue ball off another ball. */
function pyramidScore(ctx: Ctx, c: Candidate, w: World, s: ReturnType<typeof summarise>) {
  const { req, skill } = ctx;
  if (s.firstHit === null || !req.targets.includes(s.firstHit)) return -4;
  const made = s.pocketed.length;
  if (!made && !s.complete) return -4;
  const left = potsOf(req).filter((t) => w.balls[t].state === ACTIVE);
  if (!made) return 1.5 - 2 * bestLeave(w, left);
  return 5 + 1.4 * (made - 1) + 4 * skill.position * (w.balls[0].state === ACTIVE ? bestLeave(w, left) : 0.35) + Math.min(0.8, c.ease * 0.3);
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
        const pot = s.pocketed.find((p) => potsOf(ctx.req).includes(p.ball));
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
    const ok = s.pocketed.some((p) => p.ball === c.target && p.pocket === c.pocket) && (ctx.req.game === 'pyramid' || !s.pocketed.some((p) => p.ball === 0));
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
  if (req.zone) return zoned(ctx, req.zone);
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

/** Placements when the cue ball must stay behind a line. */
function zoned({ base, req, skill, rng }: Ctx, [x0, x1]: [number, number]) {
  const spots: { x: number; y: number; ease: number }[] = [];
  const wanted = potsOf(req).filter((t) => req.targets.includes(t));
  const add = (x: number, y: number, must = false) => {
    if (!must && !base.isFree(x, y, 0, 0.004)) return;
    let ease = 0;
    for (const t of wanted) for (const p of POCKETS) ease = Math.max(ease, potEase(base, x, y, t, p.id)?.ease ?? 0);
    spots.push({ x, y, ease });
  };
  const lo = Math.max(x0, -HALF_L + R + 0.004);
  const hi = Math.min(x1, HALF_L - R - 0.004);
  for (let i = 0; i < 4; i++) for (let k = 0; k < 15; k++) add(lo + (hi - lo) * ((i + rng()) / 4), (HALF_W - 0.05) * ((k + rng()) / 7.5 - 1));
  if (req.lie) add(req.lie.x, req.lie.y, true);
  spots.sort((a, b) => b.ease - a.ease);
  // Neighbouring spots play the same shot, so spread the choices out.
  const apart: typeof spots = [];
  for (const s of spots) if (!apart.some((q) => Math.hypot(q.x - s.x, q.y - s.y) < 0.1)) apart.push(s);
  return apart.slice(0, skill.safety ? 6 : skill.sims >= 40 ? 3 : 2);
}

/** Pyramid: the object ball to lift off after a foul or a potted cue ball. Keeps the easy ones for the next shot. */
export function pickRemoval(balls: AiRequest['balls']) {
  const w = new World();
  for (const b of balls) w.place(b.id, b.x, b.y);
  let best = -1;
  let low = Infinity;
  for (const b of balls) {
    if (!b.id) continue;
    const e = bestLeave(w, [b.id]) - 0.02 * Math.min(...POCKETS.map((p) => Math.hypot(p.x - b.x, p.y - b.y)));
    if (e < low) {
      low = e;
      best = b.id;
    }
  }
  return best;
}

/** Is there a straightforward pot on? Decides whether to play or to make the opponent play again. */
export function hasPot(balls: AiRequest['balls'], targets: number[]) {
  const w = new World();
  for (const b of balls) w.place(b.id, b.x, b.y);
  return w.balls[0].state === ACTIVE && bestLeave(w, targets) > 0.25;
}

export function planShot(req: AiRequest): AiShot {
  const rng = makeRng(req.seed);
  const skill = SKILLS[req.difficulty];
  const base = new World();
  for (const b of req.balls) base.place(b.id, b.x, b.y);

  if (req.breakShot) {
    const y = (rng() < 0.5 ? -1 : 1) * (0.05 + rng() * 0.18);
    const x = (req.zone ? req.zone[1] : HEAD_X) - 0.05 * rng();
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
      place = { x: req.zone ? (req.zone[0] + req.zone[1]) / 2 : HEAD_X, y: 0 };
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
