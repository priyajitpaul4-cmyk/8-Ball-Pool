import * as THREE from 'three';
import type { Prediction } from '../game/predict';
import { BALL_R as R, HALF_L, HALF_W } from '../physics/table';

const Z = -R + 0.0024;

/** A flat strip following a polyline, with alpha fading along its length. */
class Ribbon {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private pos: Float32Array;
  private col: Float32Array;
  constructor(private max: number, color: string) {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 6);
    this.col = new Float32Array(max * 8);
    const idx: number[] = [];
    for (let i = 0; i < max - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, vertexColors: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }
  set(pts: [number, number][], width: number, a0: number, a1: number) {
    const n = Math.min(this.max, pts.length);
    this.mesh.visible = n > 1;
    if (n < 2) return;
    for (let i = 0; i < n; i++) {
      const p = pts[Math.max(0, i - 1)];
      const q = pts[Math.min(n - 1, i + 1)];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const nx = (-(q[1] - p[1]) / l) * width;
      const ny = ((q[0] - p[0]) / l) * width;
      this.pos.set([pts[i][0] + nx, pts[i][1] + ny, Z, pts[i][0] - nx, pts[i][1] - ny, Z], i * 6);
      const a = a0 + ((a1 - a0) * i) / (n - 1);
      this.col.set([1, 1, 1, a, 1, 1, 1, a], i * 8);
    }
    const g = this.mesh.geometry;
    g.setDrawRange(0, (n - 1) * 6);
    g.attributes.position.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }
}

export class Guide3D {
  readonly group = new THREE.Group();
  private path = new Ribbon(8, '#ffffff');
  private object = new Ribbon(2, '#ffd069');
  private after = new Ribbon(48, '#9fd6f2');
  private ghost: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;

  constructor() {
    this.ghost = new THREE.Mesh(new THREE.RingGeometry(R * 0.9, R, 48), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false }));
    this.ghost.renderOrder = 3;
    this.group.add(this.path.mesh, this.object.mesh, this.after.mesh, this.ghost);
  }

  hide() {
    this.group.visible = false;
  }

  show(p: Prediction, legal: boolean, mode: 'full' | 'short', camDist: number) {
    this.group.visible = true;
    const w = Math.max(0.0012, Math.min(0.0032, camDist * 0.0011));
    const path = trim(p.path, R);
    this.path.set(path, w, 0.85, 0.7);
    this.path.mesh.material.color.set(legal ? '#ffffff' : '#ff7a66');
    this.ghost.visible = !!p.ghost;
    if (p.ghost) this.ghost.position.set(p.ghost.x, p.ghost.y, Z);
    this.ghost.material.color.set(legal ? '#ffffff' : '#ff7a66');
    if (p.object) {
      const { x, y, dx, dy } = p.object;
      // Never draw past the cushion.
      const room = Math.min(dx ? (HALF_L - x * Math.sign(dx)) / Math.abs(dx) : 9, dy ? (HALF_W - y * Math.sign(dy)) / Math.abs(dy) : 9) - R;
      const len = Math.max(0, Math.min(room, mode === 'full' ? 0.16 + 0.5 * p.object.share : 0.11));
      this.object.set([[x + dx * R, y + dy * R], [x + dx * (R + len), y + dy * (R + len)]], w * 1.15, 0.95, 0.12);
    } else this.object.mesh.visible = false;
    if (mode === 'full' && p.after.length > 2) this.after.set(p.after, w, 0.7, 0);
    else this.after.mesh.visible = false;
  }
}

/** Start the line at the ball's edge so it does not run underneath it. */
function trim(path: [number, number][], by: number): [number, number][] {
  if (path.length < 2) return path;
  const [a, b] = path;
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (l <= by) return [];
  return [[a[0] + ((b[0] - a[0]) * by) / l, a[1] + ((b[1] - a[1]) * by) / l], ...path.slice(1)];
}
