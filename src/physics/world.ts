import { BALL_R as R, HALF_L, HALF_W, JAWS, POCKETS, SEGMENTS } from './table';

export const STEP = 1 / 500;
export const MAX_SPEED = 8;
export const MAX_SPIN = 0.5;

const G = 9.81;
const MU_SLIDE = 0.2;
const MU_ROLL = 0.011;
const SPIN_DECEL = 5 * 0.044 * G / (2 * R); // rad/s^2 of vertical-axis spin lost to the cloth
const E_BALL = 0.975;
const MU_BALL = 0.045;
const MU_CUSHION = 0.17;
const K = 5 / (2 * R); // angular velocity gained per unit of tangential velocity change
const D2 = 4 * R * R;
const STOP_V = 0.004;
// Compliant contact, used when several balls touch at once (see hitCluster).
const HERTZ = 5.9e9; // stiffness / ball mass, giving ~0.2 ms contacts at break speed
const HERTZ_DAMP = 0.006;
const CLUSTER_GAP = 0.0004;
const MICRO_DT = 4e-6;

export const ACTIVE = 0;
export const FALLING = 1;
export const OUT = 2;
export type BallState = typeof ACTIVE | typeof FALLING | typeof OUT;

export interface Ball {
  id: number;
  state: BallState;
  pocket: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  wx: number;
  wy: number;
  wz: number;
  /** Which side of the centre line the ball is on: -1 head, 1 foot. */
  half: number;
  /** Orientation, only tracked by worlds that are rendered. */
  q: [number, number, number, number];
}

export type PhysicsEvent =
  | { type: 'hit'; a: number; b: number; speed: number; x: number; y: number }
  | { type: 'cushion'; ball: number; speed: number; x: number; y: number }
  | { type: 'pocket'; ball: number; pocket: number; speed: number }
  | { type: 'drop'; ball: number; pocket: number }
  /** The ball's centre passed the line between the middle pockets. */
  | { type: 'cross'; ball: number };

export function makeBall(id: number): Ball {
  return { id, state: OUT, pocket: -1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, half: 1, q: [0, 0, 0, 1] };
}

/** Velocity-dependent rubber restitution: firm shots compress the cushion and lose more energy. */
const cushionE = (v: number) => Math.max(0.7, 0.9 - 0.03 * v);

/**
 * Billiard simulation. Fixed time step with continuous collision detection inside each step, so
 * contacts are resolved at their exact time of impact and balls can never tunnel or overlap.
 * It is fully deterministic: the AI and the aiming guide run this same class.
 */
export class World {
  balls: Ball[] = [];
  events: PhysicsEvent[] = [];
  trackRotation = false;

  constructor(count = 16) {
    for (let i = 0; i < count; i++) this.balls.push(makeBall(i));
  }

  copyFrom(o: World) {
    for (let i = 0; i < this.balls.length; i++) {
      const a = this.balls[i];
      const b = o.balls[i];
      a.state = b.state;
      a.pocket = b.pocket;
      a.x = b.x; a.y = b.y; a.z = b.z;
      a.vx = b.vx; a.vy = b.vy; a.vz = b.vz;
      a.wx = b.wx; a.wy = b.wy; a.wz = b.wz;
      a.half = b.half;
    }
    this.events.length = 0;
    return this;
  }

  place(id: number, x: number, y: number) {
    const b = this.balls[id];
    b.state = ACTIVE;
    b.pocket = -1;
    b.x = x;
    b.y = y;
    b.z = 0;
    b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0;
  }

  /** True when a ball at (x, y) would sit on the table without touching anything. */
  isFree(x: number, y: number, ignore = 0, gap = 0.0008) {
    if (Math.abs(x) > HALF_L - R || Math.abs(y) > HALF_W - R) return false;
    const min = (2 * R + gap) ** 2;
    for (const b of this.balls) {
      if (b.id === ignore || b.state !== ACTIVE) continue;
      if ((b.x - x) ** 2 + (b.y - y) ** 2 < min) return false;
    }
    return true;
  }

  /** Strike the cue ball. side/top are tip offsets as a fraction of the radius (+side = right, +top = follow). */
  strike(angle: number, speed: number, side = 0, top = 0) {
    for (const b of this.balls) b.half = b.x < 0 ? -1 : 1;
    const c = this.balls[0];
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    c.vx = dx * speed;
    c.vy = dy * speed;
    const w = K * speed;
    c.wx = -dy * w * top;
    c.wy = dx * w * top;
    c.wz = w * side;
  }

  get moving() {
    for (const b of this.balls) {
      if (b.state === FALLING) return true;
      if (b.state === ACTIVE && (b.vx !== 0 || b.vy !== 0 || b.wx !== 0 || b.wy !== 0)) return true;
    }
    return false;
  }

  settle() {
    for (const b of this.balls) {
      b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0;
      if (b.state === FALLING) b.state = OUT;
    }
  }

  step(dt = STEP) {
    for (const b of this.balls) {
      if (b.state === ACTIVE) this.friction(b, dt);
      else if (b.state === FALLING) this.fall(b, dt);
    }
    this.advance(dt);
    for (const b of this.balls) {
      if (b.state !== ACTIVE || (b.vx === 0 && b.vy === 0)) continue;
      if (b.x * b.half < 0) {
        b.half = -b.half;
        this.events.push({ type: 'cross', ball: b.id });
      }
      if (Math.abs(b.x) < HALF_L - 0.1 && Math.abs(b.y) < HALF_W - 0.02) continue;
      this.capture(b);
    }
    if (this.trackRotation) for (const b of this.balls) if (b.state !== OUT) spinQuat(b, dt);
  }

  private friction(b: Ball, dt: number) {
    if (b.wz !== 0) {
      const d = SPIN_DECEL * dt;
      b.wz = Math.abs(b.wz) <= d ? 0 : b.wz - Math.sign(b.wz) * d;
    }
    if (b.vx === 0 && b.vy === 0 && b.wx === 0 && b.wy === 0) return;
    // Slip velocity of the contact point on the cloth.
    const ux = b.vx - R * b.wy;
    const uy = b.vy + R * b.wx;
    const u = Math.hypot(ux, uy);
    const dv = MU_SLIDE * G * dt;
    if (u > 3.5 * dv) {
      const fx = (-ux / u) * dv;
      const fy = (-uy / u) * dv;
      b.vx += fx;
      b.vy += fy;
      b.wx += K * fy;
      b.wy -= K * fx;
      return;
    }
    // Slip dies out within this step: the ball starts (or keeps) rolling.
    b.vx -= (ux * 2) / 7;
    b.vy -= (uy * 2) / 7;
    const s = Math.hypot(b.vx, b.vy);
    // Cloth nap makes a dying ball lose the last of its speed a little faster.
    const ns = s - (MU_ROLL + (s < 0.12 ? 0.008 : 0)) * G * dt;
    if (ns <= STOP_V) {
      b.vx = b.vy = b.wx = b.wy = 0;
      return;
    }
    b.vx *= ns / s;
    b.vy *= ns / s;
    b.wx = -b.vy / R;
    b.wy = b.vx / R;
  }

  private advance(dt: number) {
    const balls = this.balls;
    const n = balls.length;
    let left = dt;
    for (let iter = 0; iter < 240; iter++) {
      let t = left;
      let hitA: Ball | null = null;
      let hitB: Ball | null = null;
      let cnx = 0;
      let cny = 0;
      let kind = 0;
      for (let i = 0; i < n; i++) {
        const a = balls[i];
        if (a.state !== ACTIVE) continue;
        const aMoving = a.vx !== 0 || a.vy !== 0;
        for (let j = i + 1; j < n; j++) {
          const b = balls[j];
          if (b.state !== ACTIVE) continue;
          if (!aMoving && b.vx === 0 && b.vy === 0) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dvx = b.vx - a.vx;
          const dvy = b.vy - a.vy;
          const bb = dx * dvx + dy * dvy;
          if (bb >= -1e-7) continue; // separating
          const c = dx * dx + dy * dy - D2;
          let toi = 0;
          if (c > 0) {
            const aa = dvx * dvx + dvy * dvy;
            const disc = bb * bb - aa * c;
            if (disc <= 0) continue;
            toi = (-bb - Math.sqrt(disc)) / aa;
          }
          if (toi < t) {
            t = toi;
            hitA = a;
            hitB = b;
            kind = 1;
          }
        }
        if (!aMoving) continue;
        if (Math.abs(a.x) < HALF_L - R - 0.02 && Math.abs(a.y) < HALF_W - R - 0.02) continue;
        for (const s of SEGMENTS) {
          const vn = a.vx * s.nx + a.vy * s.ny;
          if (vn >= -1e-6) continue;
          const d = (a.x - s.ax) * s.nx + (a.y - s.ay) * s.ny;
          if (d < -R) continue;
          const toi = d <= R ? 0 : (d - R) / -vn;
          if (toi >= t) continue;
          const along = (a.x + a.vx * toi - s.ax) * s.dx + (a.y + a.vy * toi - s.ay) * s.dy;
          if (along < 0 || along > s.len) continue;
          t = toi;
          hitA = a;
          cnx = s.nx;
          cny = s.ny;
          kind = 2;
        }
        for (const p of JAWS) {
          const dx = a.x - p[0];
          const dy = a.y - p[1];
          const bb = dx * a.vx + dy * a.vy;
          if (bb >= -1e-8) continue;
          const c = dx * dx + dy * dy - R * R;
          let toi = 0;
          if (c > 0) {
            const aa = a.vx * a.vx + a.vy * a.vy;
            const disc = bb * bb - aa * c;
            if (disc <= 0) continue;
            toi = (-bb - Math.sqrt(disc)) / aa;
          }
          if (toi >= t) continue;
          t = toi;
          hitA = a;
          const px = a.x + a.vx * toi - p[0];
          const py = a.y + a.vy * toi - p[1];
          const l = Math.hypot(px, py) || 1;
          cnx = px / l;
          cny = py / l;
          kind = 2;
        }
      }
      if (left <= 0) break;
      for (let i = 0; i < n; i++) {
        const b = balls[i];
        if (b.state !== ACTIVE) continue;
        b.x += b.vx * t;
        b.y += b.vy * t;
      }
      left -= t;
      if (!kind) break;
      if (kind === 1) {
        const cluster = this.findCluster(hitA!, hitB!);
        if (cluster.length > 2) left -= this.hitCluster();
        else this.hitBall(hitA!, hitB!);
      }
      else this.hitCushion(hitA!, cnx, cny);
    }
    // Remove any residual overlap left by resting contacts.
    for (let i = 0; i < n; i++) {
      const a = balls[i];
      if (a.state !== ACTIVE) continue;
      for (let j = i + 1; j < n; j++) {
        const b = balls[j];
        if (b.state !== ACTIVE) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= D2 - 1e-9) continue;
        const d = Math.sqrt(d2) || 1e-6;
        const p = (2 * R - d) / 2 / d;
        a.x -= dx * p;
        a.y -= dy * p;
        b.x += dx * p;
        b.y += dy * p;
      }
    }
  }

  private hitBall(a: Ball, b: Ball) {
    let nx = b.x - a.x;
    let ny = b.y - a.y;
    const l = Math.hypot(nx, ny) || 1;
    nx /= l;
    ny /= l;
    const rvx = a.vx - b.vx;
    const rvy = a.vy - b.vy;
    const vn = rvx * nx + rvy * ny;
    const e = vn < 0.02 ? 0 : E_BALL;
    const jn = ((1 + e) * vn) / 2;
    // Slip at the contact point: horizontal (throw, side spin) and vertical (follow / draw transfer).
    const st = -rvx * ny + rvy * nx + R * (a.wz + b.wz);
    const sz = R * ((a.wx + b.wx) * ny - (a.wy + b.wy) * nx);
    const s = Math.hypot(st, sz);
    let jt = 0;
    let jz = 0;
    if (s > 1e-9) {
      const j = Math.min(MU_BALL * jn, s / 7);
      jt = (j * st) / s;
      jz = (j * sz) / s;
    }
    a.vx += -jn * nx + jt * ny;
    a.vy += -jn * ny - jt * nx;
    b.vx += jn * nx - jt * ny;
    b.vy += jn * ny + jt * nx;
    a.wz -= K * jt;
    b.wz -= K * jt;
    a.wx -= K * jz * ny;
    a.wy += K * jz * nx;
    b.wx -= K * jz * ny;
    b.wy += K * jz * nx;
    if (vn > 0.005) this.events.push({ type: 'hit', a: a.id, b: b.id, speed: vn, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  }

  /** Balls connected to a and b through (near) contact at this instant. */
  private findCluster(a: Ball, b: Ball) {
    const found = [a, b];
    const reach = (2 * R + CLUSTER_GAP) ** 2;
    for (let i = 0; i < found.length; i++) {
      const p = found[i];
      for (const o of this.balls) {
        if (o.state !== ACTIVE || found.includes(o)) continue;
        if ((o.x - p.x) ** 2 + (o.y - p.y) ** 2 < reach) found.push(o);
      }
    }
    return found;
  }

  /**
   * Several balls touching at once (the break, frozen clusters). Resolving such impacts one pair at a
   * time behaves like a Newton's cradle and funnels all energy into two balls, so instead the contact
   * itself is integrated with Hertzian springs over a few hundred microseconds. Returns elapsed time.
   */
  private hitCluster() {
    // Any pair that could meet before the contact ends takes part, not only the balls already touching.
    const c = this.balls.filter((b) => b.state === ACTIVE);
    const pairs: [number, number][] = [];
    for (let i = 0; i < c.length; i++)
      for (let j = i + 1; j < c.length; j++) if ((c[i].x - c[j].x) ** 2 + (c[i].y - c[j].y) ** 2 < (2 * R + 0.026) ** 2) pairs.push([i, j]);
    const seen = new Set<number>();
    const peak = new Map<number, number>();
    let t = 0;
    for (; t < 0.0012; t += MICRO_DT) {
      let touching = false;
      for (const [i, j] of pairs) {
        const a = c[i];
        const b = c[j];
        let nx = b.x - a.x;
        let ny = b.y - a.y;
        const d2 = nx * nx + ny * ny;
        if (d2 >= D2) continue;
        const d = Math.sqrt(d2);
        const depth = 2 * R - d;
        nx /= d;
        ny /= d;
        const rvx = a.vx - b.vx;
        const rvy = a.vy - b.vy;
        const vn = rvx * nx + rvy * ny;
        if (depth < 1e-8 && vn < 1e-4) continue;
        touching = true;
        const key = i * 32 + j;
        seen.add(key);
        peak.set(key, Math.max(peak.get(key) ?? 0, vn));
        const jn = Math.max(0, HERTZ * depth * Math.sqrt(depth) * (1 + HERTZ_DAMP * vn) * MICRO_DT);
        const st = -rvx * ny + rvy * nx + R * (a.wz + b.wz);
        const sz = R * ((a.wx + b.wx) * ny - (a.wy + b.wy) * nx);
        const s = Math.hypot(st, sz) + 1e-9;
        const f = Math.min(MU_BALL * jn, s / 7) / s;
        const jt = f * st;
        const jz = f * sz;
        a.vx += -jn * nx + jt * ny;
        a.vy += -jn * ny - jt * nx;
        b.vx += jn * nx - jt * ny;
        b.vy += jn * ny + jt * nx;
        a.wz -= K * jt;
        b.wz -= K * jt;
        a.wx -= K * jz * ny;
        a.wy += K * jz * nx;
        b.wx -= K * jz * ny;
        b.wy += K * jz * nx;
      }
      for (const b of c) {
        b.x += b.vx * MICRO_DT;
        b.y += b.vy * MICRO_DT;
      }
      // Free flight again: hand back to continuous collision detection.
      if (!touching && t > MICRO_DT * 2) break;
    }
    for (const key of seen) {
      const a = c[key >> 5];
      const b = c[key & 31];
      const speed = peak.get(key)!;
      if (speed > 0.005) this.events.push({ type: 'hit', a: a.id, b: b.id, speed, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    }
    // Contacts this soft are below the threshold of motion.
    for (const b of c) if (Math.hypot(b.vx, b.vy) < 0.002) b.vx = b.vy = 0;
    return t;
  }

  private hitCushion(b: Ball, nx: number, ny: number) {
    const vn = -(b.vx * nx + b.vy * ny);
    const e = vn < 0.03 ? 0 : cushionE(vn);
    const jn = (1 + e) * vn;
    const st = -b.vx * ny + b.vy * nx - R * b.wz;
    const sz = -R * (b.wx * ny - b.wy * nx);
    const s = Math.hypot(st, sz);
    let jt = 0;
    let jz = 0;
    if (s > 1e-9) {
      const j = Math.min(MU_CUSHION * jn, (s * 2) / 7);
      jt = (-j * st) / s;
      jz = (-j * sz) / s;
    }
    b.vx += jn * nx - jt * ny;
    b.vy += jn * ny + jt * nx;
    b.wz -= K * jt;
    b.wx -= K * jz * ny;
    b.wy += K * jz * nx;
    if (vn > 0.01) this.events.push({ type: 'cushion', ball: b.id, speed: vn, x: b.x - nx * R, y: b.y - ny * R });
  }

  private capture(b: Ball) {
    for (const p of POCKETS) {
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      if (dx * dx + dy * dy >= p.r * p.r) continue;
      b.state = FALLING;
      b.pocket = p.id;
      b.vz = 0;
      this.events.push({ type: 'pocket', ball: b.id, pocket: p.id, speed: Math.hypot(b.vx, b.vy) });
      return;
    }
    // Safety net: the geometry makes this unreachable, but a ball must never be lost behind a rail.
    if (Math.abs(b.x) > HALF_L + 0.06 || Math.abs(b.y) > HALF_W + 0.09) {
      b.x = Math.max(-HALF_L + R, Math.min(HALF_L - R, b.x));
      b.y = Math.max(-HALF_W + R, Math.min(HALF_W - R, b.y));
      b.vx = b.vy = 0;
    }
  }

  /** Tip over the lip, rattle against the pocket liner, and drop out of sight. */
  private fall(b: Ball, dt: number) {
    const p = POCKETS[b.pocket];
    const dx = b.x - p.x;
    const dy = b.y - p.y;
    const d = Math.hypot(dx, dy) || 1e-6;
    const room = p.r - R;
    const over = Math.max(0, d - room);
    const support = Math.min(1, over / R);
    b.vz -= G * (1 - support * 0.75) * dt;
    if (over > 0) {
      const nx = dx / d;
      const ny = dy / d;
      const vn = b.vx * nx + b.vy * ny;
      // Outward motion hits the back of the pocket; the front lip just nudges the ball in.
      if (vn > 0) {
        b.vx = (b.vx - 1.35 * vn * nx) * 0.75;
        b.vy = (b.vy - 1.35 * vn * ny) * 0.75;
      }
      b.vx -= nx * 5 * dt;
      b.vy -= ny * 5 * dt;
      if (b.z < -R * 0.6) {
        b.x = p.x + nx * room;
        b.y = p.y + ny * room;
      }
    }
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    if (b.z < -0.17) {
      b.state = OUT;
      b.vx = b.vy = b.vz = b.wx = b.wy = b.wz = 0;
      this.events.push({ type: 'drop', ball: b.id, pocket: b.pocket });
    }
  }
}

function spinQuat(b: Ball, dt: number) {
  const w = Math.hypot(b.wx, b.wy, b.wz);
  if (w < 1e-6) return;
  const half = (w * dt) / 2;
  const s = Math.sin(half) / w;
  const c = Math.cos(half);
  const ax = b.wx * s;
  const ay = b.wy * s;
  const az = b.wz * s;
  const [x, y, z, q] = b.q;
  const nx = c * x + ax * q + ay * z - az * y;
  const ny = c * y - ax * z + ay * q + az * x;
  const nz = c * z + ax * y - ay * x + az * q;
  const nw = c * q - ax * x - ay * y - az * z;
  const l = Math.hypot(nx, ny, nz, nw);
  b.q[0] = nx / l;
  b.q[1] = ny / l;
  b.q[2] = nz / l;
  b.q[3] = nw / l;
}
