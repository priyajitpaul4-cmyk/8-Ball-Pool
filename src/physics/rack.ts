import { BALL_R as R, BLACKBALL_BAULK_X, FOOT_X, HALF_L, HALF_W, HEAD_X } from './table';
import { OUT, World } from './world';
import { shuffle, type Rng } from './rng';

const PITCH = 2 * R + 0.00012;
const ROW = PITCH * 0.8660254;

/** Fifteen balls in five rows, listed from the apex back. */
function triangle(w: World, slots: number[], apex: number, rng: Rng) {
  let k = 0;
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i <= row; i++) {
      // Sub-0.1 mm imperfections: every rack breaks a little differently, as in real life.
      const jx = (rng() - 0.5) * 0.00012;
      const jy = (rng() - 0.5) * 0.00012;
      w.place(slots[k++], apex + row * ROW + jx, (i - row / 2) * PITCH + jy);
    }
  }
}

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
  triangle(w, slots, FOOT_X, rng);
  w.place(0, HEAD_X, 0);
  randomiseSpin(w, rng);
}

/** Blackball rack: the black sits on the foot spot, reds (1-7) and yellows (9-15) in the set pattern around it. */
export function rackBlackball(w: World, rng: Rng) {
  for (const b of w.balls) b.state = OUT;
  const red = shuffle([1, 2, 3, 4, 5, 6, 7], rng);
  const yellow = shuffle([9, 10, 11, 12, 13, 14, 15], rng);
  const rows = rng() < 0.5 ? ['R', 'YR', 'RBY', 'YRYR', 'RYYRY'] : ['Y', 'RY', 'YBR', 'RYRY', 'YRRYR'];
  triangle(w, [...rows.join('')].map((c) => (c === 'B' ? 8 : c === 'R' ? red.pop()! : yellow.pop()!)), FOOT_X - 2 * ROW, rng);
  w.place(0, BLACKBALL_BAULK_X - 0.06, 0);
  randomiseSpin(w, rng);
}

/** Pyramid rack: fifteen identical white balls with the apex on the foot spot. */
export function rackPyramid(w: World, rng: Rng) {
  for (const b of w.balls) b.state = OUT;
  triangle(w, shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], rng), FOOT_X, rng);
  w.place(0, HEAD_X - 0.06, 0);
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

/** Put a ball back on the foot spot, or as close to it as possible on the line to the foot cushion. */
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
