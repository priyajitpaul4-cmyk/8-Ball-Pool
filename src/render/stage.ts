import * as THREE from 'three';
import { predict, type Prediction } from '../game/predict';
import { speedOf, type Match } from '../game/match';
import { BLACKBALL_SKIN, type GameKind } from '../game/modes';
import { BALL_R as R, HALF_L, HALF_W, POCKETS } from '../physics/table';
import { ACTIVE, World } from '../physics/world';
import { rackBalls } from '../physics/rack';
import { makeRng } from '../physics/rng';
import { findItem, type BallSkin, type CueSkin, type ItemKind, type TableSkin } from '../store/catalog';
import type { CameraMode, Settings } from '../store/store';
import { Guide3D } from './guide';
import { Balls3D, buildEnvironment, buildRoom, Cue3D } from './props';
import { RAIL, Table3D } from './table3d';

export type Scene = 'menu' | 'game' | ItemKind;
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
interface Pose {
  x: number;
  y: number;
  z: number;
  az: number;
  pitch: number;
  dist: number;
  sx: number;
  sy: number;
}
type Quality = 'low' | 'medium' | 'high';

const FOV = 30;
const rad = Math.PI / 180;
const angDiff = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** Owns the WebGL scene. Reads the match every frame; never changes it. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 30);
  private root = new THREE.Group();
  private table = new Table3D();
  private balls = new Balls3D();
  private cue = new Cue3D();
  private guide = new Guide3D();
  private room = buildRoom();
  private light = new THREE.SpotLight('#fff1da', 17, 6, 0.95, 0.75, 1.6);
  private pose: Pose | null = null;
  private w = 1;
  private h = 1;
  private time = 0;
  private demo = new World();
  private skins: Record<ItemKind, string> = { table: '', cue: '', balls: '' };
  private game: GameKind = 'eight';
  private quality: Quality = 'high';
  private autoQuality = true;
  private fpsAcc = 0;
  private fpsN = 0;
  private cueAlpha = 0;
  private prediction: { version: number; p: Prediction } | null = null;
  private heldAz: number | null = null;

  mode: Scene = 'menu';
  view: CameraMode = 'angled';
  zoom = 1;
  cuePitch = 21 * rad;
  insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color('#070908');
    this.scene.environment = buildEnvironment(this.renderer);
    this.scene.environmentIntensity = 0.55;
    this.root.rotation.x = -Math.PI / 2;
    this.scene.add(this.root);

    this.light.position.set(0.12, 0.16, 1.95);
    this.light.target.position.set(0, 0, 0);
    this.light.castShadow = true;
    this.light.shadow.bias = -0.0002;
    this.light.shadow.normalBias = 0.009;
    this.light.shadow.radius = 5;
    this.light.shadow.camera.near = 0.9;
    this.light.shadow.camera.far = 3.2;
    const fill = new THREE.HemisphereLight('#ffe8c8', '#1b4a35', 0.42);
    fill.position.set(0, 0, 1);
    this.root.add(this.light, this.light.target, fill, this.room.group, this.table.group, this.balls.group, this.cue.group, this.guide.group);
    rackBalls(this.demo, makeRng(8));
    this.resize();
  }

  /* ---------- configuration ---------- */

  setSkins(ids: Record<ItemKind, string>) {
    if (ids.table !== this.skins.table) this.table.setSkin(findItem('table', ids.table) as TableSkin);
    if (ids.cue !== this.skins.cue) this.cue.setSkin(findItem('cue', ids.cue) as CueSkin);
    if (ids.balls !== this.skins.balls) this.balls.setSkin(this.ballSkin(), this.quality === 'low' ? 512 : 1024);
    this.skins = { ...ids };
  }

  /** The ball set the current game mode needs: the player's own, or reds and yellows. */
  private ballSkin(): BallSkin {
    return this.game === 'blackball' ? BLACKBALL_SKIN : (findItem('balls', this.skins.balls) as BallSkin);
  }

  /** Swap the ball set when a match starts or the menu comes back. */
  setGame(game: GameKind) {
    if (game === this.game) return;
    this.game = game;
    this.balls.setSkin(this.ballSkin(), this.quality === 'low' ? 512 : 1024);
  }

  setQuality(q: Settings['quality']) {
    this.autoQuality = q === 'auto';
    if (q === 'auto') {
      const mem = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
      const phone = matchMedia('(pointer: coarse)').matches;
      q = mem <= 3 ? 'low' : phone ? 'medium' : 'high';
    }
    this.applyQuality(q);
  }

  private applyQuality(q: Quality) {
    this.quality = q;
    const size = q === 'high' ? 2048 : 1024;
    if (this.light.shadow.mapSize.x !== size) {
      this.light.shadow.mapSize.set(size, size);
      this.light.shadow.map?.dispose();
      this.light.shadow.map = null;
    }
    this.light.castShadow = q !== 'low';
    this.balls.setDetail(q !== 'low');
    this.resize();
  }

  resize() {
    this.w = Math.max(1, window.innerWidth);
    this.h = Math.max(1, window.innerHeight);
    const cap = { low: 1, medium: 1.6, high: 2 }[this.quality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    this.renderer.setSize(this.w, this.h, false);
    this.camera.aspect = this.w / this.h;
  }

  get portrait() {
    return this.h > this.w * 1.05;
  }

  /** Re-aim the camera instantly instead of gliding there. */
  cut() {
    this.pose = null;
  }

  /* ---------- picking ---------- */

  private ray = new THREE.Raycaster();
  /** Table coordinates under a screen point, on the plane through the ball centres. */
  pick(cx: number, cy: number): { x: number; y: number } | null {
    this.ray.setFromCamera(new THREE.Vector2((cx / this.w) * 2 - 1, 1 - (cy / this.h) * 2), this.camera);
    const { origin: o, direction: d } = this.ray.ray;
    if (d.y > -1e-4) return null;
    const t = -o.y / d.y;
    return { x: o.x + d.x * t, y: -(o.z + d.z * t) };
  }
  /** Screen position of a table point. */
  toScreen(x: number, y: number, z = 0) {
    const v = new THREE.Vector3(x, z, -y).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.w, y: ((1 - v.y) / 2) * this.h };
  }
  pickPocket(cx: number, cy: number) {
    let best = -1;
    let bd = 46;
    for (const p of POCKETS) {
      const s = this.toScreen(p.x, p.y);
      const d = Math.hypot(s.x - cx, s.y - cy);
      if (d < bd) {
        bd = d;
        best = p.id;
      }
    }
    return best;
  }

  /* ---------- camera ---------- */

  /** Distance and screen shift that frame the whole table inside the free area of the HUD. */
  private fit(az: number, pitch: number): Pose {
    const safeW = Math.max(120, this.w - this.insets.left - this.insets.right);
    const safeH = Math.max(120, this.h - this.insets.top - this.insets.bottom);
    const f = [Math.cos(az) * Math.cos(pitch), Math.sin(az) * Math.cos(pitch), -Math.sin(pitch)];
    const r = [Math.sin(az), -Math.cos(az), 0];
    const u = [Math.cos(az) * Math.sin(pitch), Math.sin(az) * Math.sin(pitch), Math.cos(pitch)];
    const k = 1 / Math.tan((FOV * rad) / 2); // NDC scale; y in units of half height
    const bounds = (dist: number) => {
      let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
      for (const sx of [1, -1])
        for (const sy of [1, -1]) {
          const p = [sx * (HALF_L + RAIL), sy * (HALF_W + RAIL), 0.012];
          const depth = dist + p[0] * f[0] + p[1] * f[1] + p[2] * f[2];
          const X = ((p[0] * r[0] + p[1] * r[1]) / depth) * k * (this.h / 2);
          const Y = ((p[0] * u[0] + p[1] * u[1] + p[2] * u[2]) / depth) * k * (this.h / 2);
          x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y);
        }
      return { x0, x1, y0, y1 };
    };
    let lo = 1.6;
    let hi = 14;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      const b = bounds(mid);
      if (b.x1 - b.x0 > safeW || b.y1 - b.y0 > safeH) lo = mid;
      else hi = mid;
    }
    const b = bounds(hi);
    const cx = this.insets.left + safeW / 2 - this.w / 2;
    const cy = this.insets.top + safeH / 2 - this.h / 2;
    return { x: 0, y: 0, z: 0, az, pitch, dist: hi, sx: cx - (b.x0 + b.x1) / 2, sy: cy + (b.y0 + b.y1) / 2 };
  }

  private targetPose(m: Match | null): { pose: Pose; rate: number } {
    if (this.mode === 'game' && m) {
      const c = m.world.balls[0];
      if (this.view === 'cue') {
        const rolling = m.phase === 'roll' || m.phase === 'over';
        if (rolling) {
          this.heldAz ??= m.aim.angle;
          const on = c.state === ACTIVE;
          return { pose: { x: (on ? c.x : 0) * 0.45, y: (on ? c.y : 0) * 0.45, z: 0, az: this.heldAz, pitch: 36 * rad, dist: this.portrait ? 4.4 : 2.7, sx: 0, sy: 0 }, rate: 2.2 };
        }
        this.heldAz = null;
        const ahead = 0.42;
        const human = m.humanTurn || (m.phase === 'strike' && !m.player.ai);
        return {
          pose: { x: c.x + Math.cos(m.aim.angle) * ahead, y: c.y + Math.sin(m.aim.angle) * ahead, z: 0, az: m.aim.angle, pitch: Math.max(this.cuePitch, this.cue.tilt + 15 * rad), dist: (this.portrait ? 2.6 : 1.8) / this.zoom, sx: (this.insets.left - this.insets.right) / 2, sy: -this.h * 0.05 },
          rate: human && this.settled ? 16 : 3.4,
        };
      }
      const az = this.portrait ? 0 : Math.PI / 2;
      const pose = this.fit(az, this.view === 'top' ? 89.5 * rad : (this.portrait ? 64 : 56) * rad);
      if (this.zoom > 1.01 && c.state === ACTIVE) {
        const k = Math.min(1, (this.zoom - 1) * 1.4);
        pose.x = c.x * k;
        pose.y = c.y * k;
        pose.dist /= this.zoom;
      }
      return { pose, rate: 5 };
    }
    const wide = this.w > 760 && !this.portrait;
    const sx = wide ? this.w * 0.17 : 0;
    const sy = this.portrait ? -this.h * 0.24 : 0;
    const t = this.time;
    if (this.mode === 'cue') return { pose: { x: 0.02, y: -0.06, z: 0, az: 78 * rad + Math.sin(t * 0.2) * 0.06, pitch: 44 * rad, dist: this.portrait ? 3.4 : 2.35, sx, sy }, rate: 3 };
    if (this.mode === 'balls') return { pose: { x: 0.68, y: 0, z: 0, az: 200 * rad + Math.sin(t * 0.25) * 0.2, pitch: 33 * rad, dist: this.portrait ? 1.7 : 1.05, sx, sy }, rate: 3 };
    if (this.mode === 'table') return { pose: { x: 0, y: 0, z: -0.12, az: 62 * rad + Math.sin(t * 0.16) * 0.25, pitch: 34 * rad, dist: this.portrait ? 7.4 : 4.7, sx, sy }, rate: 3 };
    return { pose: { x: 0.1, y: 0.04, z: 0.12, az: 30 * rad + Math.sin(t * 0.07) * 0.2, pitch: 13.5 * rad, dist: this.portrait ? 5 : 3.4, sx: sx * 0.9, sy }, rate: 2.4 };
  }

  private settled = false;
  private moveCamera(m: Match | null, dt: number) {
    const { pose: t, rate } = this.targetPose(m);
    if (!this.pose) this.pose = { ...t };
    const p = this.pose;
    const k = 1 - Math.exp(-rate * dt);
    const da = angDiff(t.az, p.az);
    p.x += (t.x - p.x) * k;
    p.y += (t.y - p.y) * k;
    p.z += (t.z - p.z) * k;
    p.az += da * k;
    p.pitch += (t.pitch - p.pitch) * k;
    p.dist += (t.dist - p.dist) * k;
    p.sx += (t.sx - p.sx) * k;
    p.sy += (t.sy - p.sy) * k;
    // Once the camera has arrived behind the cue it tracks the player's aim tightly.
    this.settled = Math.abs(da) < 0.12 && Math.abs(t.dist - p.dist) < 0.25;
    const cp = Math.cos(p.pitch);
    const sp = Math.sin(p.pitch);
    const ca = Math.cos(p.az);
    const sa = Math.sin(p.az);
    const cx = p.x - ca * cp * p.dist;
    const cy = p.y - sa * cp * p.dist;
    const cz = p.z + sp * p.dist;
    this.camera.position.set(cx, cz, -cy);
    this.camera.up.set(ca * sp, cp, -sa * sp);
    this.camera.lookAt(p.x, p.z, -p.y);
    this.camera.setViewOffset(this.w, this.h, -p.sx, -p.sy, this.w, this.h);
    this.camera.updateMatrixWorld();
    this.room.lamp.visible = cz < 0.95 && this.mode !== 'cue' && this.mode !== 'balls';
  }

  /* ---------- frame ---------- */

  frame(dt: number, m: Match | null, s: Settings) {
    this.time += dt;
    const playing = this.mode === 'game' && m;
    this.moveCamera(m, dt);

    if (playing) this.drawMatch(m, dt, s);
    else {
      this.balls.sync(this.demo, [], dt);
      this.guide.hide();
      this.table.showCalls('none', 0);
      if (this.mode === 'cue') this.cue.display(0.62, -0.13, 0.1);
      else this.cue.display(0.55, -0.1, 0.13);
    }
    this.renderer.render(this.scene, this.camera);
    if (this.autoQuality) this.watchFps(dt);
  }

  private drawMatch(m: Match, dt: number, s: Settings) {
    const aiming = m.phase === 'aim' || m.phase === 'think' || m.phase === 'ai' || m.phase === 'strike';
    const lit = s.highlight && m.humanTurn && !m.breakShot && !m.practice ? m.targets : [];
    this.balls.sync(m.world, lit, dt);
    this.table.showCalls(m.calledPocket !== null ? m.calledPocket : m.humanTurn && m.needsCall ? 'choose' : 'none', this.time);

    const c = m.world.balls[0];
    this.cueAlpha = aiming && c.state === ACTIVE ? 1 : m.phase === 'roll' && m.strokeT > 0 ? Math.max(0, this.cueAlpha - dt * 3.2) : 0;
    this.cue.group.visible = this.cueAlpha > 0.02;
    if (aiming) {
      const pull = m.phase === 'strike' ? (0.014 + m.pullAtStrike * 0.26) * (1 - m.strokeT * m.strokeT) : 0.014 + m.aim.power * 0.26 + Math.sin(this.time * 1.8) * 0.003;
      this.cue.aim(m.world, m.aim.angle, m.aim.side, m.aim.top, pull, dt);
    } else if (this.cueAlpha > 0) this.cue.group.position.z += dt * 0.7; // lift the cue away after the stroke

    const human = m.phase === 'aim' && !m.player.ai;
    if (human && s.guide !== 'off' && c.state === ACTIVE) {
      if (this.prediction?.version !== m.version) {
        const v = Math.max(2.4, speedOf(m.aim.power, m.breakShot));
        this.prediction = { version: m.version, p: predict(m.world, m.aim.angle, v, m.aim.side, m.aim.top, s.guide === 'full' ? 1 : 0) };
      }
      const p = this.prediction.p;
      this.guide.show(p, p.target === null || m.targets.includes(p.target), s.guide, this.pose!.dist);
    } else this.guide.hide();
  }

  /** Drop to a cheaper setting when the device cannot hold a smooth frame rate. */
  private watchFps(dt: number) {
    if (dt > 0.25 || document.hidden) return;
    this.fpsAcc += dt;
    if (++this.fpsN < 120) return;
    const fps = this.fpsN / this.fpsAcc;
    this.fpsAcc = this.fpsN = 0;
    if (fps < 42 && this.quality !== 'low') this.applyQuality(this.quality === 'high' ? 'medium' : 'low');
  }

  /** Forget cached aim data, e.g. when a different match starts. */
  reset() {
    this.prediction = null;
    this.heldAz = null;
    this.zoom = 1;
  }

  get ballScreenRadius() {
    const c = this.pose ? this.pose.dist : 3;
    return ((R / c) * (this.h / 2)) / Math.tan((FOV * rad) / 2);
  }
}
