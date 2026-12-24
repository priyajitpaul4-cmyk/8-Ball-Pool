import * as THREE from 'three';
import { BALL_R as R, CUSHIONS, CUSHION_DEPTH as D, FOOT_X, HALF_L as L, HALF_W as W, POCKETS, type Pocket } from '../physics/table';
import type { TableSkin } from '../store/catalog';
import { clothTexture, woodTexture } from './textures';

/** Everything here is modelled in physics space: x/y on the cloth, z up, metres. */
export const RAIL = 0.146; // cushion nose to outer edge of the table
export const RAIL_TOP = 0.0135;
const CORNER_EXT = 0.068;
const SIDE_EXT = 0.082;
const CLOTH_Z = -R;

const ccw = [5, 4, 3, 2, 1, 0].map((i) => POCKETS[i]);

/** Where the back line of the cushions crosses a pocket's rim, travelling counter-clockwise. */
function crossing(p: Pocket, r: number): [number, number] {
  let entry: [number, number];
  let exit: [number, number];
  if (p.corner) {
    const k = D - (Math.abs(p.x) - L);
    const q = Math.sqrt(r * r - k * k);
    entry = [-q, -k]; // corner (+,-)
    exit = [k, q];
    const turns = p.x > 0 ? (p.y < 0 ? 0 : 1) : p.y > 0 ? 2 : 3;
    const rot = ([x, y]: [number, number]): [number, number] => [[x, y], [-y, x], [-x, -y], [y, -x]][turns] as [number, number];
    entry = rot(entry);
    exit = rot(exit);
  } else {
    const k = Math.abs(p.y) - W - D;
    const q = Math.sqrt(r * r - k * k);
    const s = p.y < 0 ? 1 : -1;
    entry = [-q * s, k * s];
    exit = [q * s, k * s];
  }
  return [Math.atan2(entry[1], entry[0]), Math.atan2(exit[1], exit[0])];
}

function arc(p: Pocket, r: number, outer: boolean, steps = 28): THREE.Vector2[] {
  const [a0, a1raw] = crossing(p, r);
  let a1 = a1raw;
  if (outer) while (a1 < a0) a1 += Math.PI * 2;
  else while (a1 > a0) a1 -= Math.PI * 2;
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    pts.push(new THREE.Vector2(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r));
  }
  return pts;
}

function clothGeometry() {
  const pts = ccw.flatMap((p) => arc(p, p.r, false));
  const g = new THREE.ShapeGeometry(new THREE.Shape(pts));
  scaleUv(g, 2.2);
  return g;
}

function scaleUv(g: THREE.BufferGeometry, k: number, swap = false) {
  const pos = g.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i) + pos.getZ(i);
    uv[i * 2] = (swap ? pos.getY(i) : x) * k;
    uv[i * 2 + 1] = (swap ? x + pos.getZ(i) : y) * k;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** Loft the rubber's cross-section between the two angled facings of a cushion. */
function cushionGeometry(outline: [number, number][]) {
  const [b0, n0, n1, b1] = outline;
  const profile: [number, number][] = [
    [1, 0.0125], [0.3, 0.0118], [0.1, 0.0104], [0.025, 0.0082], [0, 0.005], [0.02, 0.0005], [0.1, -0.012], [0.16, CLOTH_Z + 0.0002],
  ];
  const N = 24;
  const pos: number[] = [];
  const idx: number[] = [];
  const at = (t: number, k: number) => {
    const ax = n0[0] + (b0[0] - n0[0]) * k;
    const ay = n0[1] + (b0[1] - n0[1]) * k;
    const bx = n1[0] + (b1[0] - n1[0]) * k;
    const by = n1[1] + (b1[1] - n1[1]) * k;
    return [ax + (bx - ax) * t, ay + (by - ay) * t];
  };
  for (const [k, z] of profile)
    for (let i = 0; i <= N; i++) {
      const [x, y] = at(i / N, k);
      pos.push(x, y, z);
    }
  for (let r = 0; r < profile.length - 1; r++)
    for (let i = 0; i < N; i++) {
      const a = r * (N + 1) + i;
      const b = a + N + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  // Facings
  for (const end of [0, 1]) {
    const base = pos.length / 3;
    for (const [k, z] of profile) {
      const [x, y] = at(end, k);
      pos.push(x, y, z);
    }
    const [x, y] = at(end, 1);
    pos.push(x, y, CLOTH_Z);
    const last = base + profile.length;
    for (let r = 0; r < profile.length - 1; r++) {
      if (end) idx.push(last, base + r, base + r + 1);
      else idx.push(last, base + r + 1, base + r);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  scaleUv(g, 2.2);
  return g;
}

function slab(shape: THREE.Shape, bottom: number, top: number, bevel: number, uvK: number, swap = false) {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: top - bottom - bevel, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 4, curveSegments: 20,
  });
  g.translate(0, 0, bottom);
  scaleUv(g, uvK, swap);
  return g;
}

function rectShape(x0: number, y0: number, x1: number, y1: number) {
  return new THREE.Shape([new THREE.Vector2(x0, y0), new THREE.Vector2(x1, y0), new THREE.Vector2(x1, y1), new THREE.Vector2(x0, y1)]);
}

function roundedRect(hx: number, hy: number, r: number) {
  const s = new THREE.Shape();
  s.moveTo(-hx + r, -hy);
  s.lineTo(hx - r, -hy).absarc(hx - r, -hy + r, r, -Math.PI / 2, 0, false);
  s.lineTo(hx, hy - r).absarc(hx - r, hy - r, r, 0, Math.PI / 2, false);
  s.lineTo(-hx + r, hy).absarc(-hx + r, hy - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-hx, -hy + r).absarc(-hx + r, -hy + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

/** Metal casting around a pocket: the outer rim follows the table edge, the inner rim is the hole. */
function castingShape(p: Pocket) {
  const inner = arc(p, p.r + 0.0008, true);
  const s = new THREE.Shape(inner);
  if (p.corner) {
    const sx = Math.sign(p.x);
    const sy = Math.sign(p.y);
    const r = 0.055;
    const ox = L + RAIL;
    const oy = W + RAIL;
    // Work in the (+,-) quadrant, then rotate into place.
    const turns = sx > 0 ? (sy < 0 ? 0 : 1) : sy > 0 ? 2 : 3;
    const odd = turns % 2 === 1;
    const X = odd ? oy : ox;
    const Y = odd ? ox : oy;
    const xi = odd ? W : L;
    const yi = odd ? L : W;
    const pts: [number, number][] = [
      [xi + D, -yi + CORNER_EXT],
      [X, -yi + CORNER_EXT],
    ];
    for (let i = 0; i <= 10; i++) {
      const a = 0 - (i / 10) * (Math.PI / 2);
      pts.push([X - r + Math.cos(a) * r, -Y + r + Math.sin(a) * r]);
    }
    pts.push([xi - CORNER_EXT, -Y], [xi - CORNER_EXT, -yi - D]);
    for (const [x, y] of pts) {
      const q = [[x, y], [-y, x], [-x, -y], [y, -x]][turns];
      s.lineTo(q[0], q[1]);
    }
  } else {
    const k = p.y < 0 ? 1 : -1;
    for (const [x, y] of [[SIDE_EXT, -W - D], [SIDE_EXT, -W - RAIL], [-SIDE_EXT, -W - RAIL], [-SIDE_EXT, -W - D]]) s.lineTo(x * k, y * k);
  }
  return s;
}

/** Inward-facing curved strip behind a pocket. */
function arcWall(p: Pocket, a0: number, a1: number, z0: number, z1: number) {
  const n = 28;
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    const c = Math.cos(a);
    const s = Math.sin(a);
    for (const z of [z0, z1]) {
      pos.push(p.x + c * p.r, p.y + s * p.r, z);
      nor.push(-c, -s, 0);
    }
    if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

export class Table3D {
  readonly group = new THREE.Group();
  private cloth = new THREE.MeshStandardMaterial({ roughness: 0.96, envMapIntensity: 0.35 });
  private cushion = new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.8, side: THREE.DoubleSide });
  private wood = new THREE.MeshPhysicalMaterial({ roughness: 0.55, specularIntensity: 0.45, clearcoat: 0.12, clearcoatRoughness: 0.4, envMapIntensity: 0.4 });
  private body = new THREE.MeshStandardMaterial({ roughness: 0.55 });
  private metal = new THREE.MeshStandardMaterial({ metalness: 0.9, roughness: 0.3, envMapIntensity: 0.38 });
  private sight = new THREE.MeshStandardMaterial({ roughness: 0.3, emissiveIntensity: 0.12 });
  private rings: THREE.Mesh[] = [];
  private ringMat = new THREE.MeshBasicMaterial({ color: '#ffc85a', transparent: true, opacity: 0, depthWrite: false, toneMapped: false });

  constructor() {
    const add = (g: THREE.BufferGeometry, m: THREE.Material, cast = true, receive = true) => {
      const mesh = new THREE.Mesh(g, m);
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      this.group.add(mesh);
      return mesh;
    };
    const cloth = add(clothGeometry(), this.cloth, false);
    cloth.position.z = CLOTH_Z;
    for (const c of CUSHIONS) add(cushionGeometry(c.outline), this.cushion);

    // Six timber rails between the pocket castings.
    const y0 = W + D;
    const y1 = W + RAIL;
    const xa = SIDE_EXT;
    const xb = L - CORNER_EXT;
    for (const s of [1, -1]) {
      for (const [a, b] of [[xa, xb], [-xb, -xa]]) add(slab(rectShape(a, s > 0 ? y0 : -y1, b, s > 0 ? y1 : -y0), CLOTH_Z - 0.02, RAIL_TOP, 0.005, 1.3), this.wood);
      const yb = W - CORNER_EXT;
      add(slab(rectShape(s > 0 ? L + D : -L - RAIL, -yb, s > 0 ? L + RAIL : -L - D, yb), CLOTH_Z - 0.02, RAIL_TOP, 0.005, 1.3, true), this.wood);
    }

    const liner = new THREE.MeshStandardMaterial({ color: '#0b0a0a', roughness: 0.9, side: THREE.BackSide });
    const leather = new THREE.MeshStandardMaterial({ color: '#17120f', roughness: 0.75, side: THREE.DoubleSide, envMapIntensity: 0.4 });
    const pit = new THREE.MeshBasicMaterial({ color: '#020202' });
    for (const p of POCKETS) {
      add(slab(castingShape(p), CLOTH_Z - 0.02, RAIL_TOP + 0.0012, 0.004, 1), this.metal);
      const tube = add(new THREE.CylinderGeometry(p.r + 0.001, p.r * 0.9, 0.16, 36, 1, true).rotateX(Math.PI / 2), liner, false);
      tube.position.set(p.x, p.y, CLOTH_Z - 0.081);
      const floor = add(new THREE.CircleGeometry(p.r, 24), pit, false, false);
      floor.position.set(p.x, p.y, CLOTH_Z - 0.155);
      // Rolled leather lip where the cloth falls away.
      const [a0, a1raw] = crossing(p, p.r);
      let a1 = a1raw;
      while (a1 > a0) a1 -= Math.PI * 2;
      const lip = add(new THREE.TorusGeometry(p.r, 0.0022, 6, 28, a0 - a1), leather, false);
      lip.rotation.z = a1;
      lip.position.set(p.x, p.y, CLOTH_Z - 0.0008);
      // Liner above the cloth, only behind the pocket so the mouth stays open.
      const [b0, b1raw] = crossing(p, p.r);
      let b1 = b1raw;
      while (b1 < b0) b1 += Math.PI * 2;
      const wall = add(arcWall(p, b0, b1, CLOTH_Z - 0.01, RAIL_TOP - 0.002), leather, false);
      wall.castShadow = false;
      const ring = new THREE.Mesh(new THREE.RingGeometry(p.r + 0.006, p.r + 0.017, 48), this.ringMat.clone());
      ring.position.set(p.x, p.y, RAIL_TOP + 0.004);
      ring.renderOrder = 4;
      ring.visible = false;
      this.group.add(ring);
      this.rings[p.id] = ring;
    }

    // Diamond sights
    const dia = new THREE.CircleGeometry(0.0085, 4);
    dia.scale(1, 0.62, 1);
    const sights: [number, number, number][] = [];
    const my = W + (D + RAIL) / 2 + 0.004;
    const mx = L + (D + RAIL) / 2 + 0.004;
    for (const s of [1, -1]) {
      for (const k of [1, 2, 3]) for (const q of [1, -1]) sights.push([(q * k * L) / 4, s * my, Math.PI / 2]);
      for (const k of [-1, 0, 1]) sights.push([s * mx, (k * W) / 2, 0]);
    }
    const inst = new THREE.InstancedMesh(dia, this.sight, sights.length);
    const m = new THREE.Matrix4();
    sights.forEach(([x, y, a], i) => inst.setMatrixAt(i, m.makeRotationZ(a).setPosition(x, y, RAIL_TOP + 0.0004)));
    this.group.add(inst);

    const spot = new THREE.Mesh(new THREE.CircleGeometry(0.0055, 20), new THREE.MeshBasicMaterial({ color: '#f5f0e0', transparent: true, opacity: 0.55 }));
    spot.position.set(FOOT_X, 0, CLOTH_Z + 0.0004);
    this.group.add(spot);

    this.line.position.z = CLOTH_Z + 0.0003;
    this.line.visible = false;
    this.group.add(this.line);

    // Slate frame, apron and legs
    add(slab(roundedRect(L + RAIL - 0.012, W + RAIL - 0.012, 0.045), -0.2, CLOTH_Z - 0.165 + 0.0, 0.0, 0.9), this.body);
    const frame = roundedRect(L + RAIL - 0.004, W + RAIL - 0.004, 0.052);
    frame.holes.push(new THREE.Path(roundedRect(L + RAIL - 0.014, W + RAIL - 0.014, 0.04).getPoints(8)));
    add(slab(frame, -0.17, CLOTH_Z - 0.018, 0, 0.9), this.body);
    const leg = new THREE.CylinderGeometry(0.075, 0.052, 0.6, 4, 1).rotateY(Math.PI / 4).rotateX(Math.PI / 2);
    for (const sx of [1, -1]) for (const sy of [1, -1]) add(leg, this.body).position.set(sx * (L - 0.13), sy * (W - 0.07), -0.5);
    const foot = new THREE.CylinderGeometry(0.03, 0.045, 0.03, 20).rotateX(Math.PI / 2);
    for (const sx of [1, -1]) for (const sy of [1, -1]) add(foot, this.metal).position.set(sx * (L - 0.13), sy * (W - 0.07), -0.795);
  }

  private line = new THREE.Mesh(new THREE.PlaneGeometry(0.0035, W * 2), new THREE.MeshBasicMaterial({ color: '#f5f0e0', transparent: true, opacity: 0.5 }));
  /** The line the cue ball is played from behind, in the games that use one. */
  showLine(x: number | null) {
    this.line.visible = x !== null;
    this.line.position.x = x ?? 0;
  }

  setSkin(s: TableSkin) {
    for (const m of [this.cloth, this.cushion, this.wood, this.body]) m.map?.dispose();
    this.cloth.map = clothTexture(s.cloth);
    this.cushion.map = this.cloth.map;
    this.cushion.color.set('#c4c9c6');
    this.wood.map = woodTexture(s.wood[0], s.wood[1], 4);
    this.body.map = woodTexture(s.body[0], s.body[1], 9);
    this.metal.color.set(s.metal).multiplyScalar(0.74);
    this.metal.roughness = 0.3 + s.metalRough * 0.5; // the lamp is close: polished metal would burn out
    this.sight.color.set(s.sight);
    this.sight.emissive.set(s.sight);
    for (const m of [this.cloth, this.cushion, this.wood, this.body]) m.needsUpdate = true;
  }

  /** Glow around pockets: all of them while a call is needed, only the chosen one afterwards. */
  showCalls(mode: 'none' | 'choose' | number, time: number) {
    this.rings.forEach((r, i) => {
      const on = mode === 'choose' || mode === i;
      r.visible = on;
      if (on) (r.material as THREE.MeshBasicMaterial).opacity = mode === 'choose' ? 0.35 + 0.3 * Math.sin(time * 4) : 0.9;
    });
  }
}
