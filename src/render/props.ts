import * as THREE from 'three';
import { BALL_R as R, HALF_L, HALF_W } from '../physics/table';
import { ACTIVE, OUT, type Ball, type World } from '../physics/world';
import type { BallSkin, CueSkin } from '../store/catalog';
import { RAIL, RAIL_TOP } from './table3d';
import { ballTexture, blobTexture, cueTexture, floorTexture, wallTexture } from './textures';

/* ---------- balls ---------- */
export class Balls3D {
  readonly group = new THREE.Group();
  private meshes: THREE.Mesh<THREE.SphereGeometry, THREE.MeshPhysicalMaterial>[] = [];
  private blobs: THREE.Mesh[] = [];
  private halos: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>[] = [];

  constructor() {
    const geo = new THREE.SphereGeometry(R, 40, 28);
    const blobGeo = new THREE.PlaneGeometry(R * 3.1, R * 3.1);
    const blobMat = new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false });
    const haloGeo = new THREE.RingGeometry(R * 1.12, R * 1.3, 40);
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.1 }));
      m.castShadow = true;
      m.receiveShadow = true;
      this.meshes.push(m);
      const b = new THREE.Mesh(blobGeo, blobMat);
      b.renderOrder = 1;
      this.blobs.push(b);
      const h = new THREE.Mesh(haloGeo, new THREE.MeshBasicMaterial({ color: '#ffe3a1', transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
      h.renderOrder = 2;
      this.halos.push(h);
      this.group.add(m, b, h);
    }
  }

  setSkin(s: BallSkin, size = 512) {
    this.meshes.forEach((m, i) => {
      m.material.map?.dispose();
      m.material.map = ballTexture(i, s, size);
      m.material.needsUpdate = true;
    });
  }

  /** Clearcoat costs a second specular lobe per pixel; cheap devices do without it. */
  setDetail(high: boolean) {
    for (const m of this.meshes) {
      m.material.clearcoat = high ? 1 : 0;
      m.material.roughness = high ? 0.16 : 0.09;
      m.material.needsUpdate = true;
    }
  }

  sync(w: World, highlight: number[], dt: number) {
    w.balls.forEach((b: Ball, i) => {
      const m = this.meshes[i];
      m.visible = b.state !== OUT;
      const lit = highlight.includes(i) && b.state === ACTIVE;
      const h = this.halos[i];
      h.material.opacity += ((lit ? 0.55 : 0) - h.material.opacity) * Math.min(1, dt * 8);
      h.visible = h.material.opacity > 0.01 && b.state === ACTIVE;
      this.blobs[i].visible = b.state === ACTIVE;
      if (!m.visible) return;
      m.position.set(b.x, b.y, b.z);
      m.quaternion.set(b.q[0], b.q[1], b.q[2], b.q[3]);
      this.blobs[i].position.set(b.x, b.y, -R + 0.0007);
      h.position.set(b.x, b.y, -R + 0.0011);
    });
  }
}

/* ---------- cue ---------- */
const CUE_LEN = 1.46;
const TIP_R = 0.0062;
const BUTT_R = 0.0148;

export class Cue3D {
  readonly group = new THREE.Group();
  private mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
  tilt = 0.09;

  constructor() {
    const pts: THREE.Vector2[] = [new THREE.Vector2(0, 0), new THREE.Vector2(TIP_R * 0.75, 0.0006), new THREE.Vector2(TIP_R, 0.003)];
    for (let i = 1; i <= 24; i++) {
      const t = i / 24;
      pts.push(new THREE.Vector2(TIP_R + (BUTT_R - TIP_R) * Math.pow(t, 1.15), t * CUE_LEN));
    }
    pts.push(new THREE.Vector2(BUTT_R * 0.7, CUE_LEN + 0.006), new THREE.Vector2(0, CUE_LEN + 0.008));
    const g = new THREE.LatheGeometry(pts, 20);
    // Texture runs tip to butt by true length rather than by profile point.
    const uv = g.attributes.uv;
    const pos = g.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, Math.min(1, pos.getY(i) / CUE_LEN), uv.getX(i));
    g.rotateZ(Math.PI / 2); // +y -> -x: butt trails behind the tip
    this.mesh = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.12 }));
    this.mesh.castShadow = true;
    this.group.add(this.mesh);
    this.group.rotation.order = 'ZYX';
  }

  setSkin(s: CueSkin) {
    this.mesh.material.map?.dispose();
    this.mesh.material.map = cueTexture(s);
    this.mesh.material.roughness = s.id === 'carbon' ? 0.55 : 0.32;
    this.mesh.material.needsUpdate = true;
  }

  /** Rest the cue on the table for the equipment screen. */
  display(x: number, y: number, angle: number) {
    this.group.visible = true;
    this.group.position.set(x, y, -R + BUTT_R);
    this.group.rotation.set(0, 0, angle);
  }

  aim(w: World, angle: number, side: number, top: number, pull: number, dt: number) {
    const c = w.balls[0];
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    const zTip = top * R;
    // Raise the butt just enough to clear rails and any ball lying under the cue.
    let tilt = 0.055;
    const clear = (s: number, h: number) => {
      if (s > 0.02 && s < CUE_LEN) tilt = Math.max(tilt, Math.atan2(h - zTip, s));
    };
    const toRail = Math.min(dx > 0 ? (HALF_L + c.x) / dx : dx < 0 ? (HALF_L - c.x) / -dx : 9, dy > 0 ? (HALF_W + c.y) / dy : dy < 0 ? (HALF_W - c.y) / -dy : 9);
    clear(Math.max(toRail, 0.05), RAIL_TOP + 0.012);
    clear(toRail + RAIL, RAIL_TOP + 0.016);
    for (const b of w.balls) {
      if (!b.id || b.state !== ACTIVE) continue;
      const s = -((b.x - c.x) * dx + (b.y - c.y) * dy);
      const off = Math.abs((b.x - c.x) * dy - (b.y - c.y) * dx);
      if (s > 0 && off < R + 0.012) clear(Math.max(0.05, s - R * 0.4), R + 0.012);
    }
    tilt = Math.min(tilt, 0.62);
    this.tilt += (tilt - this.tilt) * Math.min(1, dt * 14);
    const depth = Math.sqrt(Math.max(0.01, 1 - side * side - top * top)) * R;
    const back = depth + 0.004 + pull;
    const ct = Math.cos(this.tilt);
    this.group.position.set(c.x - dx * back * ct + dy * side * R, c.y - dy * back * ct - dx * side * R, zTip + Math.sin(this.tilt) * (back - depth) + 0.0005);
    this.group.rotation.set(0, this.tilt, angle);
  }
}

/* ---------- room ---------- */
export function buildRoom() {
  const g = new THREE.Group();
  const floorTex = floorTexture();
  floorTex.repeat.set(4, 4);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(9, 8), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.5, metalness: 0.05 }));
  floor.position.z = -0.81;
  floor.receiveShadow = true;
  g.add(floor);
  const wallMat = new THREE.MeshBasicMaterial({ map: wallTexture(), color: '#8d8d8d' });
  for (const [x, y, w, rot] of [[0, 4, 9, Math.PI], [0, -4, 9, 0], [4.5, 0, 8, Math.PI / 2], [-4.5, 0, 8, -Math.PI / 2]] as const) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(w, 3), wallMat);
    wall.rotation.order = 'ZXY';
    wall.rotation.set(Math.PI / 2, 0, rot + Math.PI);
    wall.position.set(x, y, 0.69);
    g.add(wall);
  }
  // Rug under the table grounds it against the dark floor.
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 2.6), new THREE.MeshStandardMaterial({ color: '#2b1216', roughness: 1 }));
  rug.position.z = -0.8095;
  rug.receiveShadow = true;
  g.add(rug);

  const lamp = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({ color: '#b98a3e', metalness: 0.9, roughness: 0.3 });
  const shade = new THREE.MeshStandardMaterial({ color: '#0e3b2c', roughness: 0.35, side: THREE.DoubleSide });
  const glow = new THREE.MeshBasicMaterial({ color: '#ffe9c2', toneMapped: false });
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.5, 12).rotateZ(Math.PI / 2), brass);
  lamp.add(bar);
  for (const x of [-0.6, 0, 0.6]) {
    const s = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.17, 0.13, 36, 1, true).rotateX(Math.PI / 2), shade);
    s.position.set(x, 0, -0.1);
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.045, 20, 14), glow);
    b.position.set(x, 0, -0.12);
    lamp.add(s, b);
  }
  for (const x of [-0.6, 0.6]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 8).rotateX(Math.PI / 2), brass);
    rod.position.set(x, 0, 0.5);
    lamp.add(rod);
  }
  lamp.position.z = 1.02;
  g.add(lamp);
  return { group: g, lamp };
}

/** What polished balls and metal reflect: a dark club room with a three-shade lamp overhead. */
export function buildEnvironment(renderer: THREE.WebGLRenderer) {
  const s = new THREE.Scene();
  s.background = new THREE.Color('#0b0d0c');
  const panel = (color: string, k: number, w: number, h: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  // World space here is y-up.
  for (const x of [-2.1, 0, 2.1]) panel('#fff0d6', 16, 1.05, 0.62, x, 4.2, 0);
  panel('#ffb36b', 1.6, 2.4, 0.9, 0, 1.2, -8);
  panel('#ffb36b', 1.1, 2.4, 0.9, -8, 1.2, 1);
  panel('#8fb7d6', 0.9, 3, 1, 8, 1.6, 2);
  panel('#1c5b3f', 0.5, 8, 8, 0, -4, 0);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(s, 0.012);
  pm.dispose();
  return rt.texture;
}
