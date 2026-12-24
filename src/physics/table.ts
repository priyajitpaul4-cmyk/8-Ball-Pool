/**
 * Table geometry, in metres. The playing surface is centred on the origin:
 * +x runs along the long axis, +y across it, +z is up. z = 0 is the height of
 * a ball's centre when it rests on the cloth.
 */
export const BALL_R = 0.028575;
/** Half length / half width of the playing area, measured between cushion noses. */
export const HALF_L = 1.12;
export const HALF_W = 0.56;
/** Horizontal depth of the rubber cushion, from nose to wooden rail. */
export const CUSHION_DEPTH = 0.05;
export const HEAD_X = -HALF_L / 2;
export const FOOT_X = HALF_L / 2;
/** Blackball plays from behind a line one fifth of the way up the table, not from the head string. */
export const BLACKBALL_BAULK_X = -HALF_L * 0.6;

const CORNER_CUT = 0.0925; // distance of a corner jaw from the (virtual) table corner
const SIDE_CUT = 0.069; // half of the side pocket mouth
const CORNER_ANGLE = (38 * Math.PI) / 180; // 142 degree cushion cut
const SIDE_ANGLE = (76 * Math.PI) / 180; // 104 degree cushion cut

export interface Pocket {
  id: number;
  x: number;
  y: number;
  r: number;
  corner: boolean;
  /** Middle of the mouth: the point a player actually aims at. */
  ax: number;
  ay: number;
  /** Unit vector pointing out of the pocket towards the table. */
  nx: number;
  ny: number;
}

export interface Segment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Unit direction a->b and the normal facing the playing area. */
  dx: number;
  dy: number;
  nx: number;
  ny: number;
  len: number;
}

export interface Cushion {
  /** Nose ends, then the matching ends where the cushion meets the rail. */
  outline: [number, number][];
}

const cornerOff = 0.019;
const sideOff = 0.0665;
const D = Math.SQRT1_2;

function corner(id: number, sx: number, sy: number): Pocket {
  return {
    id,
    x: sx * (HALF_L + cornerOff),
    y: sy * (HALF_W + cornerOff),
    r: 0.0625,
    corner: true,
    ax: sx * (HALF_L - CORNER_CUT / 2 + 0.012),
    ay: sy * (HALF_W - CORNER_CUT / 2 + 0.012),
    nx: -sx * D,
    ny: -sy * D,
  };
}
function side(id: number, sy: number): Pocket {
  return { id, x: 0, y: sy * (HALF_W + sideOff), r: 0.06, corner: false, ax: 0, ay: sy * (HALF_W + 0.006), nx: 0, ny: -sy };
}

/** 0..5, clockwise from head-left when viewed from above. */
export const POCKETS: readonly Pocket[] = [
  corner(0, -1, 1),
  side(1, 1),
  corner(2, 1, 1),
  corner(3, 1, -1),
  side(4, -1),
  corner(5, -1, -1),
];

export const CUSHIONS: Cushion[] = [];
export const SEGMENTS: Segment[] = [];
/** Cushion tips. Balls can glance off these as they enter a pocket. */
export const JAWS: [number, number][] = [];

function addSegment(a: [number, number], b: [number, number]) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  // Outlines are wound so that the playing area is always on the left.
  SEGMENTS.push({ ax: a[0], ay: a[1], bx: b[0], by: b[1], dx: ux, dy: uy, nx: -uy, ny: ux, len });
}

function addCushion(outline: [number, number][]) {
  CUSHIONS.push({ outline });
  for (let i = 0; i < 3; i++) addSegment(outline[i], outline[i + 1]);
  JAWS.push(outline[1], outline[2]);
}

{
  const cornerRun = (CUSHION_DEPTH / Math.sin(CORNER_ANGLE)) * Math.cos(CORNER_ANGLE);
  const sideRun = (CUSHION_DEPTH / Math.sin(SIDE_ANGLE)) * Math.cos(SIDE_ANGLE);
  const L = HALF_L;
  const W = HALF_W;
  const d = CUSHION_DEPTH;
  const c = CORNER_CUT;
  const s = SIDE_CUT;
  // Bottom rail (y = -W), left half then right half, travelling +x so the table is on the left.
  const bl: [number, number][] = [
    [-L + c - cornerRun, -W - d],
    [-L + c, -W],
    [-s, -W],
    [-s + sideRun, -W - d],
  ];
  const mirrorX = (p: [number, number][]) => p.map(([x, y]) => [-x, y] as [number, number]).reverse();
  const rotate = (p: [number, number][]) => p.map(([x, y]) => [-x, -y] as [number, number]);
  const br = mirrorX(bl);
  addCushion(bl);
  addCushion(br);
  // Right rail (x = +L), travelling +y.
  const right: [number, number][] = [
    [L + d, -W + c - cornerRun],
    [L, -W + c],
    [L, W - c],
    [L + d, W - c + cornerRun],
  ];
  addCushion(right);
  addCushion(rotate(bl));
  addCushion(rotate(br));
  addCushion(rotate(right));
}
