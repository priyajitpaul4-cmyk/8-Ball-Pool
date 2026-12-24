import type { Choice, Match } from '../game/match';
import { GAME_NAME, GROUP_NAME, PYRAMID_TARGET } from '../game/variants';
import { ballsOf } from '../game/rules';
import { ACTIVE, MAX_SPIN } from '../physics/world';
import { audio } from '../audio/audio';
import type { Insets } from '../render/stage';
import { profile, save } from '../store/store';
import { ball, button, h, icon, iconButton } from './dom';

export interface HudActions {
  pause(): void;
  camera(): void;
  shoot(): void;
  /** The space taken by the controls changed. */
  layout(): void;
}

const VIEW_NAME = { angled: 'Table', cue: 'Cue', top: 'Top' };

/** In-game overlay. Built once per match, then patched in place. */
export class Hud {
  readonly el: HTMLElement;
  private players: { root: HTMLElement; balls: HTMLElement; group: HTMLElement; key: string }[] = [];
  private centre = h('div', { class: 'sb-mid' });
  private banner = h('div', { class: 'banner', role: 'status', 'aria-live': 'polite' });
  private hint = h('div', { class: 'hint' });
  private fill = h('div', { class: 'power-fill' });
  private knob = h('div', { class: 'power-cue' });
  private pct = h('output', { class: 'power-pct' });
  private power: HTMLElement;
  private track: HTMLElement;
  private shootBtn: HTMLButtonElement;
  private wheel = h('div', { class: 'wheel', role: 'slider', tabindex: 0, 'aria-label': 'Fine aim', 'aria-valuenow': 0 }, h('div', { class: 'wheel-ticks' }));
  private spinDot = h('i');
  private spinBtn: HTMLButtonElement;
  private spinPad: HTMLElement | null = null;
  private viewLabel = h('span');
  private tools: HTMLElement | null = null;
  private undoBtn: HTMLButtonElement | null = null;
  private choice = h('div', { class: 'choice', role: 'group', 'aria-label': 'What next?' });
  private bannerTimer = 0;
  private sideCls: string;

  constructor(private m: Match, private act: HudActions) {
    const s = profile.settings;
    this.sideCls = s.powerSide === 'left' ? 'flip' : '';
    const board = h('div', { class: `scoreboard ${m.practice ? 'solo' : ''}` });
    if (m.practice) board.append(this.centre);
    else {
      m.config.players.forEach((p, i) => {
        const balls = h('div', { class: 'sb-balls' });
        const group = h('span', { class: 'sb-group' });
        const root = h('div', { class: `sb-player p${i}` }, h('div', { class: 'sb-avatar' }, ball(p.avatar)), h('div', { class: 'sb-info' }, h('div', { class: 'sb-name' }, h('b', {}, p.name), group), balls));
        this.players.push({ root, balls, group, key: '' });
      });
      board.append(this.players[0].root, this.centre, this.players[1].root);
    }

    this.track = h('div', { class: 'power-track' }, this.fill, this.knob);
    this.power = h('div', { class: 'power', role: 'slider', tabindex: 0, 'aria-label': 'Shot power', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': 0 }, this.track, this.pct);
    this.shootBtn = button('Shoot', () => act.shoot(), 'primary shoot');
    this.shootBtn.hidden = s.release !== 'button';
    this.spinBtn = button([h('span', { class: 'spin-ball' }, this.spinDot)], () => this.toggleSpin(), 'spin-btn', { 'aria-label': 'Cue ball spin', title: 'Spin' });

    this.el = h('div', { class: `hud ${this.sideCls} ${m.practice ? 'is-practice' : ''}` },
      h('div', { class: 'hud-top' }, iconButton('pause', 'Pause', act.pause, 'hud-pause'), board, button([icon('view'), this.viewLabel], act.camera, 'hud-view', { 'aria-label': 'Change camera view' })),
      h('div', { class: 'hud-left' }, this.wheel, this.spinBtn),
      h('div', { class: 'hud-right' }, this.power, this.shootBtn),
      this.banner,
      this.hint,
      this.choice,
    );
    if (m.practice) {
      this.undoBtn = button([icon('undo'), h('span', {}, 'Undo')], () => m.undo(), 'tool');
      this.tools = h('div', { class: 'tools' },
        this.undoBtn,
        button([icon('hand'), h('span', {}, m.game === 'free' ? 'Move balls' : 'Move ball')], () => m.takeInHand(), 'tool'),
        m.config.layout === 'scatter' ? null : button([icon('rack'), h('span', {}, 'Rack')], () => m.rack(), 'tool'),
        button([icon('scatter'), h('span', {}, 'Scatter')], () => m.rack(true), 'tool'),
      );
      this.el.append(this.tools);
    }
    this.bindPower();
    this.bindWheel();
    this.setView();
    this.refresh();
  }

  /** Space the HUD occupies, so the camera can frame the table in what is left. */
  insets(): Insets {
    const w = innerWidth;
    const hgt = innerHeight;
    const portrait = hgt > w * 1.05;
    const top = this.el.querySelector('.hud-top')!.getBoundingClientRect().bottom + (hgt < 480 ? 2 : 10);
    const L = this.el.querySelector('.hud-left')!.getBoundingClientRect();
    const R = this.el.querySelector('.hud-right')!.getBoundingClientRect();
    const [a, b] = L.left < R.left ? [L, R] : [R, L];
    const bottom = this.choice.childElementCount ? hgt - this.choice.getBoundingClientRect().top + 4 : this.tools ? hgt - this.tools.getBoundingClientRect().top + 2 : portrait ? 16 : hgt < 480 ? 4 : 18;
    return { top, left: a.right + 4, right: w - b.left + 4, bottom };
  }

  setView() {
    this.viewLabel.textContent = VIEW_NAME[profile.settings.camera];
  }

  message(title: string, detail: string, tone: 'info' | 'foul' | 'good') {
    this.banner.replaceChildren(h('b', {}, title), h('span', {}, detail));
    this.banner.className = `banner show ${tone}`;
    clearTimeout(this.bannerTimer);
    this.bannerTimer = window.setTimeout(() => (this.banner.className = `banner ${tone}`), 2600);
  }

  /** Called when the match state changes. */
  refresh() {
    const m = this.m;
    const on = new Set(m.onTable);
    this.players.forEach((p, i) => {
      const g = m.groups[i as 0 | 1];
      p.root.classList.toggle('active', m.current === i && m.phase !== 'over');
      if (m.game === 'pyramid') {
        const n = m.scores[i as 0 | 1];
        if (p.key === `${n}`) return;
        p.key = `${n}`;
        p.group.textContent = `${n} of ${PYRAMID_TARGET}`;
        p.balls.replaceChildren(...Array.from({ length: PYRAMID_TARGET }, (_, k) => (k < n ? ball(1, 'point', 'pyramid') : h('span', { class: 'slot' }))));
        return;
      }
      const left = g ? ballsOf(g).filter((b) => on.has(b)) : [];
      const key = g ? `${g}:${left.join()}` : 'open';
      if (key === p.key) return;
      p.key = key;
      p.group.textContent = g ? GROUP_NAME[m.game][g] : '';
      if (!g) p.balls.replaceChildren(...Array.from({ length: 7 }, () => h('span', { class: 'slot' })));
      else {
        const icons = ballsOf(g).map((b) => (on.has(b) ? ball(b, '', m.set) : h('span', { class: 'slot' })));
        p.balls.replaceChildren(...(left.length ? icons : [ball(8, 'pop', m.set), h('span', { class: 'on-eight' }, m.game === 'blackball' ? 'on the black' : 'on the 8')]));
      }
    });
    if (m.practice) {
      const t = m.tally[0];
      this.centre.replaceChildren(h('b', {}, `${m.onTable.length} left`), h('span', {}, `${t.pots}/${t.shots} shots potted`), h('span', {}, `Run ${t.run}`));
    } else {
      const label = m.phase === 'over' ? 'Finished' : m.breakShot ? 'Break' : m.freeShot ? 'Free shot' : m.game === 'pyramid' ? `First to ${PYRAMID_TARGET}` : !m.groups[0] ? 'Open table' : m.shootingEight ? (m.game === 'blackball' ? 'For the black' : 'For the 8') : (m.config.title ?? GAME_NAME[m.game]);
      const clock = m.config.shotClock && m.humanTurn ? Math.max(0, Math.ceil(m.clock)) : null;
      this.centre.replaceChildren(h('b', {}, label), h('span', { class: clock !== null && clock <= 10 ? 'late' : '' }, clock !== null ? `${clock}s` : m.config.title && label !== m.config.title ? m.config.title : ''));
      if (clock !== null && clock <= 5 && clock > 0) audio.tick();
    }
    const human = m.humanTurn;
    this.el.classList.toggle('waiting', !human);
    if (this.undoBtn) this.undoBtn.disabled = !m.canUndo;
    if (!human) this.closeSpin();
    const p = m.player;
    this.hint.textContent =
      m.phase === 'think' ? `${p.name} is lining up` :
      human && m.taking ? 'Tap an object ball to lift it off for a point' :
      human && m.choices.length ? '' :
      human && m.freeShot ? (m.canLeave ? 'Free shot: play from here, or drag the cue ball behind the line' : 'Free shot: drag the cue ball behind the line') :
      human && m.game === 'pyramid' && m.ballInHand && !m.breakShot ? (m.zone[0] > 0 ? 'All balls are behind the line: play from the far end' : 'Cue ball behind the line: hit a ball beyond it first') :
      human && m.arranging ? 'Drag any ball to arrange the table' :
      human && m.needsCall ? 'Tap a pocket to call the 8-ball' :
      human && m.ballInHand ? (m.breakShot ? 'Drag the cue ball behind the line, then break' : 'Ball in hand: drag the cue ball anywhere') : '';
    this.hint.hidden = !this.hint.textContent;
    const choices = human ? m.choices : [];
    const key = choices.join();
    if (this.choice.dataset.key !== key) {
      this.choice.dataset.key = key;
      const other = m.config.players[1 - m.current]?.name;
      const label: Record<Choice, string> = { play: 'Play on', pass: `Make ${other} play`, rerack: 'New rack, I break' };
      this.choice.hidden = !choices.length;
      this.choice.replaceChildren(...choices.map((c, i) => button(label[c], () => m.choose(c), i ? '' : 'primary')));
      if (this.el.isConnected) this.act.layout();
    }

    this.syncAim();
  }

  /** Called every frame: cheap updates that follow the aim. */
  syncAim() {
    const { power, side, top, angle } = this.m.aim;
    const v = `${Math.round(power * 100)}`;
    if (this.pct.textContent !== v) {
      this.pct.textContent = v;
      this.fill.style.transform = `scaleY(${power})`;
      this.knob.style.transform = `translateY(${power * (this.track.clientHeight - 26)}px)`;
      this.power.setAttribute('aria-valuenow', v);
      this.power.classList.toggle('drawn', power > 0.02);
    }
    this.spinDot.style.transform = `translate(${(side / MAX_SPIN) * 34}%, ${(-top / MAX_SPIN) * 34}%)`;
    this.spinPad?.querySelector<HTMLElement>('.pad-dot')!.style.setProperty('transform', `translate(${side * 100}cqw, ${-top * 100}cqw)`);
    (this.wheel.firstElementChild as HTMLElement).style.backgroundPositionY = `${(angle * 180) / Math.PI * 24}px`;
  }

  private bindPower() {
    let start: { y: number; p: number } | null = null;
    this.power.addEventListener('pointerdown', (e) => {
      if (!this.m.humanTurn || start) return;
      audio.unlock();
      this.power.setPointerCapture(e.pointerId);
      const manual = profile.settings.release === 'button';
      start = { y: e.clientY, p: manual ? this.m.aim.power : 0 };
      if (manual) {
        const r = this.track.getBoundingClientRect();
        this.m.setPower((e.clientY - r.top) / r.height);
        start.p = this.m.aim.power;
      }
      this.power.classList.add('held');
      e.preventDefault();
    });
    this.power.addEventListener('pointermove', (e) => {
      if (!start) return;
      this.m.setPower(start.p + (e.clientY - start.y) / (this.track.clientHeight * 0.92));
    });
    const end = (e: PointerEvent) => {
      if (!start) return;
      start = null;
      this.power.classList.remove('held');
      if (profile.settings.release === 'button') return;
      if (e.type === 'pointerup' && this.m.aim.power >= 0.03) this.act.shoot();
      else this.m.setPower(0);
    };
    this.power.addEventListener('pointerup', end);
    this.power.addEventListener('pointercancel', end);
  }

  private bindWheel() {
    let y: number | null = null;
    this.wheel.addEventListener('pointerdown', (e) => {
      y = e.clientY;
      this.wheel.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    this.wheel.addEventListener('pointermove', (e) => {
      if (y === null) return;
      this.m.setAngle(this.m.aim.angle + ((e.clientY - y) * 0.0006 * profile.settings.aimSpeed));
      y = e.clientY;
    });
    const end = () => (y = null);
    this.wheel.addEventListener('pointerup', end);
    this.wheel.addEventListener('pointercancel', end);
  }

  private toggleSpin() {
    if (this.spinPad) return this.closeSpin();
    if (!this.m.humanTurn) return;
    const pad = h('div', { class: 'pad' }, h('span', { class: 'pad-limit' }), h('span', { class: 'pad-dot' }));
    const set = (e: PointerEvent) => {
      const r = pad.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = 0.5 - (e.clientY - r.top) / r.height;
      this.m.setSpin(x, y);
    };
    let down = false;
    pad.addEventListener('pointerdown', (e) => {
      down = true;
      pad.setPointerCapture(e.pointerId);
      set(e);
    });
    pad.addEventListener('pointermove', (e) => down && set(e));
    pad.addEventListener('pointerup', () => (down = false));
    this.spinPad = h('div', { class: 'spin-pop' }, pad, h('div', { class: 'row' }, button('Centre', () => this.m.setSpin(0, 0), 'ghost'), button('Done', () => this.closeSpin(), 'primary')));
    this.el.append(this.spinPad);
    this.syncAim();
  }
  closeSpin() {
    this.spinPad?.remove();
    this.spinPad = null;
  }
}

/** Aim, ball-in-hand, pocket calls and zoom on the table itself. */
export function bindTable(canvas: HTMLCanvasElement, get: () => { m: Match; stage: import('../render/stage').Stage } | null) {
  const pts = new Map<number, { x: number; y: number }>();
  let mode: 'none' | 'aim' | 'ball' | 'pinch' = 'none';
  let held = 0;
  let last = { x: 0, y: 0 };
  let travelled = 0;
  let pinch = 0;

  canvas.addEventListener('pointerdown', (e) => {
    const g = get();
    if (!g) return;
    audio.unlock();
    canvas.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) {
      mode = 'pinch';
      const [a, b] = [...pts.values()];
      pinch = Math.hypot(a.x - b.x, a.y - b.y) / g.stage.zoom;
      return;
    }
    last = { x: e.clientX, y: e.clientY };
    travelled = 0;
    mode = 'aim';
    let near = Math.max(34, g.stage.ballScreenRadius * 1.6);
    for (const c of g.m.world.balls) {
      if (c.state !== ACTIVE || !g.m.canMove(c.id)) continue;
      const s = g.stage.toScreen(c.x, c.y);
      const d = Math.hypot(s.x - e.clientX, s.y - e.clientY);
      if (d < near) {
        near = d;
        held = c.id;
        mode = 'ball';
      }
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    const g = get();
    if (!g || !pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const { m, stage } = g;
    if (mode === 'pinch' && pts.size >= 2) {
      const [a, b] = [...pts.values()];
      stage.zoom = Math.max(1, Math.min(2.4, Math.hypot(a.x - b.x, a.y - b.y) / pinch));
      return;
    }
    const dx = e.clientX - last.x;
    const dy = e.clientY - last.y;
    travelled += Math.abs(dx) + Math.abs(dy);
    if (mode === 'ball') {
      const p = stage.pick(e.clientX, e.clientY);
      if (p) m.moveBall(held, p.x, p.y);
    } else if (mode === 'aim' && travelled > 4) {
      const speed = profile.settings.aimSpeed;
      if (stage.view === 'cue') {
        // Slow drags turn the cue in fine steps, quick ones sweep round.
        const fine = Math.min(1, 0.3 + Math.abs(dx) / 14);
        m.setAngle(m.aim.angle - dx * 0.0032 * speed * fine);
        stage.cuePitch = Math.max(0.17, Math.min(1.05, stage.cuePitch + dy * 0.003));
      } else {
        const c = m.world.balls[0];
        const p0 = stage.pick(last.x, last.y);
        const p1 = stage.pick(e.clientX, e.clientY);
        if (p0 && p1) {
          const r = Math.max(0.12, Math.hypot(p1.x - c.x, p1.y - c.y));
          const a0 = Math.atan2(p0.y - c.y, p0.x - c.x);
          const a1 = Math.atan2(p1.y - c.y, p1.x - c.x);
          const d = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
          m.setAngle(m.aim.angle + d * speed * Math.min(1, r / 0.2));
        }
      }
    }
    last = { x: e.clientX, y: e.clientY };
  });

  const end = (e: PointerEvent) => {
    const g = get();
    pts.delete(e.pointerId);
    if (mode === 'pinch') {
      if (!pts.size) mode = 'none';
      return;
    }
    if (g && mode === 'aim' && travelled <= 4 && e.type === 'pointerup' && g.m.humanTurn) tap(g.m, g.stage, e.clientX, e.clientY);
    mode = 'none';
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', (e) => {
    const g = get();
    if (!g) return;
    e.preventDefault();
    g.stage.zoom = Math.max(1, Math.min(2.4, g.stage.zoom * Math.exp(-e.deltaY * 0.0012)));
  }, { passive: false });
}

function tap(m: Match, stage: import('../render/stage').Stage, x: number, y: number) {
  if (m.taking) {
    const p = stage.pick(x, y);
    const near = m.world.balls.filter((b) => b.id && b.state === ACTIVE).map((b) => ({ id: b.id, d: p ? Math.hypot(b.x - p.x, b.y - p.y) : 9 })).sort((a, b) => a.d - b.d)[0];
    if (near && near.d < 0.07) {
      m.takeBall(near.id);
      audio.click();
    }
    return;
  }
  if (m.shootingEight && m.callsEight) {
    const id = stage.pickPocket(x, y);
    if (id >= 0) {
      m.callPocket(id);
      audio.click();
      return;
    }
  }
  const p = stage.pick(x, y);
  if (!p) return;
  // Tapping a ball aims at its centre; tapping cloth aims at that point.
  let aim = p;
  for (const b of m.world.balls) if (b.id && b.state === ACTIVE && Math.hypot(b.x - p.x, b.y - p.y) < 0.045) aim = b;
  const c = m.world.balls[0];
  if (Math.hypot(aim.x - c.x, aim.y - c.y) > 0.05) m.setAngle(Math.atan2(aim.y - c.y, aim.x - c.x));
}

export function cycleCamera() {
  const order = ['angled', 'cue', 'top'] as const;
  profile.settings.camera = order[(order.indexOf(profile.settings.camera) + 1) % 3];
  save();
  return profile.settings.camera;
}
