import { BALL_R as R, FOOT_X, HALF_L, HALF_W, HEAD_X } from './table';
import { OUT, World } from './world';
import { shuffle, type Rng } from './rng';

/** Legal 8-ball rack: 8 in the centre, one solid and one stripe in the back corners, rest random. */
export function rackBalls(w: World, rng: Rng) {
  for (const b of w.balls) b.state = OUT;
  const solids = shuffle([1, 2, 3, 4, 5, 6, 7], rng);
  const stripes = shuffle([9, 10, 11, 12, 13, 14, 15], rng);
  const slots: number[] = new Array(15).fill(0);
  slots[4] = 8;
  const swap = rng() < 0.5;
  slots[10] = swap ? solids.pop()! : stripes.pop()!;
  slots[14] = swap ? stripes.pop()! : solids.pop()!;
  const rest = shuffle([...solids, ...stripes], rng);
  for (let i = 0; i < 15; i++) if (!slots[i]) slots[i] = rest.pop()!;
  const pitch = 2 * R + 0.00012;
  let k = 0;
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i <= row; i++) {
      // Sub-0.1 mm imperfections: every rack breaks a little differently, as in real life.
      const jx = (rng() - 0.5) * 0.00012;
      const jy = (rng() - 0.5) * 0.00012;
      w.place(slots[k++], FOOT_X + row * pitch * 0.8660254 + jx, (i - row / 2) * pitch + jy);
    }
  }
  w.place(0, HEAD_X, 0);
  randomiseSpin(w, rng);
}

/** Combo Pyramid: all fifteen balls in numeric order, apex first — every ball is neutral. */
export function rackPyramid(w: World, rng: Rng) {
  for (const b of w.balls) b.state = OUT;
  const pitch = 2 * R + 0.00012;
  let k = 1;
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i <= row; i++) {
      const jx = (rng() - 0.5) * 0.00012;
      const jy = (rng() - 0.5) * 0.00012;
      w.place(k++, FOOT_X + row * pitch * 0.8660254 + jx, (i - row / 2) * pitch + jy);
    }
  }
  w.place(0, HEAD_X, 0);
  randomiseSpin(w, rng);
}

/** Blackball: reds and yellows alternating through the triangle with the black in the middle. */
export function rackBlackball(w: World, rng: Rng) {
  for (const b of w.balls) b.state = OUT;
  const slots: number[] = new Array(15).fill(0);
  slots[4] = 8; // centre of the triangle, as in an eight-ball rack
  const reds = shuffle([1, 2, 3, 4, 5, 6, 7], rng);
  const yellows = shuffle([9, 10, 11, 12, 13, 14, 15], rng);
  let redNext = rng() < 0.5;
  for (let i = 0; i < 15; i++) {
    if (slots[i]) continue;
    slots[i] = redNext ? reds.pop()! : yellows.pop()!;
    redNext = !redNext;
  }
  const pitch = 2 * R + 0.00012;
  let k = 0;
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i <= row; i++) {
      const jx = (rng() - 0.5) * 0.00012;
      const jy = (rng() - 0.5) * 0.00012;
      w.place(slots[k++], FOOT_X + row * pitch * 0.8660254 + jx, (i - row / 2) * pitch + jy);
    }
  }
  w.place(0, HEAD_X, 0);
  randomiseSpin(w, rng);
}

/** Random open layout for practice. */
export function scatterBalls(w: World, rng: Rng) {
  for (const b of w.balls) b.state = OUT;
  w.place(0, HEAD_X, 0);
  for (let id = 1; id <= 15; id++) {
    for (let tries = 0; tries < 500; tries++) {
      const x = (rng() * 2 - 1) * (HALF_L - 0.12);
      const y = (rng() * 2 - 1) * (HALF_W - 0.1);
      if (w.isFree(x, y, id, 0.03)) {
        w.place(id, x, y);
        break;
      }
    }
  }
  randomiseSpin(w, rng);
}

function randomiseSpin(w: World, rng: Rng) {
  for (const b of w.balls) {
    const q = [rng() - 0.5, rng() - 0.5, rng() - 0.5, rng() - 0.5];
    const l = Math.hypot(...q) || 1;
    b.q = [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
  }
}

/** Put a ball back on the foot spot, or as close behind it as possible. */
export function spotBall(w: World, id: number) {
  w.balls[id].state = OUT;
  for (let dx = 0; dx < HALF_L; dx += 0.004) {
    for (const x of [FOOT_X + dx, FOOT_X - dx]) {
      if (w.isFree(x, 0, id)) {
        w.place(id, x, 0);
        return;
      }
    }
  }
}
