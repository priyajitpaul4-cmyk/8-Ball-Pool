import { audio } from '../audio/audio';
import { Match, type MatchConfig } from '../game/match';
import { BLACKBALL_SKIN, type GameKind } from '../game/modes';
import { advance, ROUNDS } from '../game/tournament';
import { Stage } from '../render/stage';
import type { ItemKind } from '../store/catalog';
import { awardTitle, notices, recordMatch } from '../store/progress';
import { profile, save, type Action } from '../store/store';
import { ball, button, coins, h, icon, modal, setBallPalette } from './dom';
import { bindTable, cycleCamera, Hud } from './hud';
import { helpModal, quickMatch, render, settingsBody, type Route, type Shell } from './screens';

interface InstallEvent extends Event {
  prompt(): Promise<void>;
}

const REASON: Record<string, [won: string, lost: string]> = {
  'eight-potted': ['8-ball potted', '8-ball potted'],
  'eight-early': ['8-ball potted too early', '8-ball potted too early'],
  'eight-foul': ['Foul on the 8-ball', 'Foul on the 8-ball'],
  'eight-wrong-pocket': ['8-ball in the wrong pocket', '8-ball in the wrong pocket'],
  'pyramid-clear': ['Table cleared on points', 'Table cleared on points'],
  forfeit: ['Match conceded', 'Match conceded'],
};
/** The same endings, named for the black under British rules. */
const BLACK_REASON: Record<string, [won: string, lost: string]> = {
  ...REASON,
  'eight-potted': ['Black potted', 'Black potted'],
  'eight-early': ['Black potted too early', 'Black potted too early'],
  'eight-foul': ['Foul on the black', 'Foul on the black'],
  'eight-wrong-pocket': ['Black in the wrong pocket', 'Black in the wrong pocket'],
};
const reasonLine = (reason: string, won: boolean, game: GameKind) =>
  ((game === 'blackball' ? BLACK_REASON : REASON)[reason] ?? ['', ''])[won ? 0 : 1];

/** Ties the stage, the current match and the interface together and runs the frame loop. */
export class App implements Shell {
  readonly stage: Stage;
  match: Match | null = null;
  private hud: Hud | null = null;
  private screenEl: HTMLElement | null = null;
  private overlayEl: HTMLElement | null = null;
  private returnFocus: HTMLElement | null = null;
  private toasts = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
  private paused = false;
  private last = 0;
  private held = new Set<string>();
  private installEvent: InstallEvent | null = null;
  private route: Route = 'home';
  private toastBusy = false;
  private quality = '';

  constructor(canvas: HTMLCanvasElement, private ui: HTMLElement) {
    this.stage = new Stage(canvas);
    this.stage.setSkins(profile.equipped);
    ui.append(this.toasts);
    bindTable(canvas, () => (this.match && this.hud && !this.paused ? { m: this.match, stage: this.stage } : null));
    this.applySettings();
    this.go('home');

    addEventListener('resize', () => this.layout());
    addEventListener('orientationchange', () => setTimeout(() => this.layout(), 200));
    addEventListener('keydown', (e) => this.keydown(e));
    addEventListener('keyup', (e) => this.held.delete(e.code));
    addEventListener('blur', () => this.held.clear());
    addEventListener('pointerdown', () => audio.unlock());
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.installEvent = e as InstallEvent;
      if (!this.match && this.route === 'home') this.go('home');
    });
    addEventListener('appinstalled', () => (this.installEvent = null));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        audio.suspend();
        if (this.match && this.match.phase !== 'over') this.pause();
      } else audio.unlock();
    });
    // The Android back button pauses a match, then steps back to the menu.
    history.replaceState({ depth: 0 }, '');
    addEventListener('popstate', () => {
      if (this.match && this.match.phase !== 'over') {
        history.pushState({ depth: 1 }, '');
        if (this.overlayEl) this.resume();
        else this.pause();
      } else if (this.match) this.leave();
      else if (this.route !== 'home') this.go('home');
    });
    requestAnimationFrame((t) => this.frame(t));
  }

  /* ---------- frame loop ---------- */
  private frame(t: number) {
    requestAnimationFrame((n) => this.frame(n));
    const dt = this.last ? Math.min(0.1, (t - this.last) / 1000) : 1 / 60;
    this.last = t;
    this.tick(dt);
  }
  /** One frame of game time. Public so automated tests can drive the clock. */
  tick(dt: number) {
    const m = this.match;
    if (m && !this.paused) {
      this.keys(dt);
      // Large gaps are simulated in slices so nothing is skipped.
      for (let left = dt; left > 1e-6; left -= 0.05) m.update(Math.min(0.05, left));
      if (m.phase === 'aim' || m.phase === 'ai') this.hud?.syncAim();
    }
    this.stage.frame(dt, m, profile.settings);
    if (notices.length && !this.toastBusy) this.toast();
  }

  private layout() {
    this.stage.resize();
    if (this.hud) this.stage.insets = this.hud.insets();
  }

  /* ---------- navigation ---------- */
  go(r: Route) {
    if (r !== 'home' && this.route === 'home') history.pushState({ depth: 1 }, '');
    const same = r === this.route && this.screenEl;
    const scroll = this.screenEl?.querySelector('.sheet-body')?.scrollTop ?? 0;
    const itemScroll = this.screenEl?.querySelector('.items')?.scrollTop ?? 0;
    this.route = r;
    if (r !== 'gear') {
      this.stage.mode = 'menu';
      this.stage.setGame('eight');
      this.stage.setSkins(profile.equipped);
      setBallPalette(null);
    }
    const el = render(r, this);
    if (same) el.classList.add('still');
    this.screenEl?.remove();
    this.screenEl = el;
    this.ui.prepend(el);
    if (same) {
      const b = el.querySelector('.sheet-body');
      if (b) b.scrollTop = scroll;
      const it = el.querySelector('.items');
      if (it) it.scrollTop = itemScroll;
    }
  }
  preview(kind: ItemKind, id: string | null) {
    this.stage.mode = kind;
    this.stage.setSkins({ ...profile.equipped, ...(id ? { [kind]: id } : {}) });
  }
  overlay(el: HTMLElement | null) {
    this.overlayEl?.remove();
    if (el) {
      if (!this.overlayEl) this.returnFocus = document.activeElement as HTMLElement | null;
      this.ui.append(el);
    } else this.returnFocus?.focus({ preventScroll: true });
    this.overlayEl = el;
  }
  applySettings() {
    const s = profile.settings;
    audio.setVolumes(s.sound, s.music);
    if (s.quality !== this.quality) this.stage.setQuality((this.quality = s.quality));
    this.stage.view = s.camera;
    if (this.hud && this.match) this.buildHud();
  }
  canInstall() {
    return this.installEvent !== null;
  }
  install() {
    void this.installEvent?.prompt();
    this.installEvent = null;
    this.go('home');
  }
  toggleFullscreen() {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void this.enterFullscreen();
  }
  private async enterFullscreen() {
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape');
    } catch {
      /* Not supported here: the layout works in any window and orientation. */
    }
  }
  help() {
    this.overlay(helpModal(() => this.overlay(null)));
  }

  /* ---------- match ---------- */
  start(c: MatchConfig) {
    this.match?.dispose();
    const s = profile.settings;
    if (s.fullscreen && matchMedia('(pointer: coarse)').matches && document.fullscreenEnabled && !document.fullscreenElement && !matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches) void this.enterFullscreen();
    if (this.route === 'home') history.pushState({ depth: 1 }, '');
    this.overlay(null);
    this.screenEl?.remove();
    this.screenEl = null;
    this.hud?.el.remove();
    this.hud = null;
    const game = c.game ?? 'eight';
    this.stage.setSkins(profile.equipped);
    this.stage.setGame(game);
    setBallPalette(game === 'blackball' ? BLACKBALL_SKIN : null);
    this.stage.reset();
    const buzz = (ms: number) => s.vibration && navigator.vibrate?.(ms);
    const m: Match = new Match(c, {
      physics: (e) => {
        if (e.type === 'hit') audio.hit(e.speed);
        else if (e.type === 'cushion') audio.cushion(e.speed);
        else if (e.type === 'pocket') {
          audio.pocket(e.speed);
          buzz(e.ball ? 18 : 60);
        }
      },
      strike: (v) => {
        audio.strike(v);
        buzz(12);
      },
      message: (a, b, tone) => {
        this.hud?.message(a, b, tone);
        if (tone === 'foul') audio.foul();
        else if (tone === 'good') audio.good();
      },
      state: () => this.hud?.refresh(),
      over: (w, reason) => this.finish(w, reason),
    });
    this.match = m;
    this.paused = false;
    this.stage.mode = 'game';
    this.buildHud();
    if (!profile.seenHelp) {
      profile.seenHelp = true;
      save();
      this.paused = true;
      this.overlay(helpModal(() => this.resume()));
    }
  }
  private buildHud() {
    const old = this.hud;
    this.hud = new Hud(this.match!, {
      pause: () => this.pause(),
      camera: () => this.changeView(),
      shoot: () => this.match?.shoot(),
    });
    if (old) old.el.replaceWith(this.hud.el);
    else this.ui.prepend(this.hud.el);
    this.layout();
  }
  private changeView() {
    this.stage.view = cycleCamera();
    this.stage.zoom = 1;
    this.hud?.setView();
  }

  pause() {
    const m = this.match;
    if (!m || m.phase === 'over' || this.overlayEl) return;
    this.paused = true;
    const versus = !m.practice && m.config.mode !== 'local';
    const restart = () => {
      if (!versus) {
        m.restart();
        this.resume();
      } else this.overlay(modal('Restart this match?', 'The current match will count as a loss.', [button('Keep playing', () => this.resume(), 'primary'), button('Restart', () => {
        this.record(1, 'forfeit');
        this.start(m.config);
      }, 'danger')], () => this.resume()));
    };
    const quit = () => {
      if (!versus) this.leave();
      else this.overlay(modal('Concede the match?', m.config.mode === 'tournament' ? 'You will be knocked out of the tournament.' : 'It will count as a loss.', [button('Keep playing', () => this.resume(), 'primary'), button('Concede', () => {
        this.overlay(null);
        this.paused = false;
        m.forfeit();
      }, 'danger')], () => this.resume()));
    };
    this.overlay(modal('Paused', h('div', { class: 'pause-list' },
      button('Resume', () => this.resume(), 'primary'),
      // A tournament tie is played once; it cannot be replayed until it goes your way.
      m.config.mode === 'tournament' ? null : button(m.practice ? 'New rack' : 'Restart match', restart),
      button('Settings', () => this.overlay(modal('Settings', h('div', { class: 'in-game-settings' }, settingsBody(this, true)), [button('Done', () => this.resume(), 'primary')], () => this.resume()))),
      button('How to play', () => this.overlay(helpModal(() => this.resume()))),
      button(versus ? 'Concede' : 'Leave table', quit, 'danger'),
    ), [], () => this.resume()));
  }
  private resume() {
    this.overlay(null);
    this.paused = false;
    this.last = 0;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }
  private leave() {
    this.match?.dispose();
    this.match = null;
    this.hud?.el.remove();
    this.hud = null;
    this.paused = false;
    this.overlay(null);
    this.go(this.match === null && profile.tournament && this.lastMode === 'tournament' ? 'tournament' : 'home');
    this.lastMode = '';
  }
  private lastMode = '';

  private record(winner: 0 | 1, reason: string) {
    const m = this.match!;
    const [a, b] = m.tally;
    const opp = m.config.players[1];
    return recordMatch({
      mode: m.config.mode, game: m.config.game, won: winner === 0, opponent: opp.name, avatar: opp.avatar, difficulty: opp.ai, reason,
      shots: a.shots, pots: a.pots, bestRun: a.bestRun, fouls: a.fouls, seconds: m.seconds,
      runout: winner === 0 && m.breaker === 0 && b.shots === 0 && a.shots > 0 && a.shots === a.pots,
      comeback: winner === 0 && m.comeback[0],
    });
  }

  private finish(winner: 0 | 1, reason: string) {
    const m = this.match!;
    const { mode, players } = m.config;
    const game = m.config.game ?? 'eight';
    const pay = this.record(winner, reason);
    const won = winner === 0;
    let title = mode === 'local' ? `${players[winner].name} wins` : won ? 'You win' : 'You lose';
    let extra: string | null = null;
    let prize = pay.coins;
    const actions: HTMLElement[] = [];
    this.lastMode = mode;
    if (mode === 'tournament' && profile.tournament) {
      const t = profile.tournament;
      const round = t.round;
      advance(t, won, Math.random);
      save();
      if (t.status === 'won') {
        prize += awardTitle(t.tier);
        title = 'Champion';
        extra = 'You won the tournament.';
      } else extra = won ? `You are through to the ${ROUNDS[round + 1].toLowerCase()}.` : `Knocked out in the ${ROUNDS[round].toLowerCase()}.`;
      actions.push(button('See the bracket', () => this.leave(), 'primary'));
    } else {
      actions.push(
        mode === 'quick' ? button('Next match', () => this.start(quickMatch(game)), 'primary') : button('Rematch', () => {
          m.restart();
          this.overlay(null);
          this.hud?.refresh();
        }, 'primary'),
        button('Main menu', () => this.leave(), 'ghost'),
      );
    }
    if (won || mode === 'local') audio.win();
    else audio.lose();
    const pct = (i: number) => (m.tally[i].shots ? `${Math.round((m.tally[i].pots / m.tally[i].shots) * 100)}%` : '–');
    const line = (l: string, a: string | number, b: string | number) => h('tr', {}, h('td', {}, a), h('th', {}, l), h('td', {}, b));
    const mins = `${Math.floor(m.seconds / 60)}:${String(Math.floor(m.seconds % 60)).padStart(2, '0')}`;
    const body = h('div', { class: 'result' },
      h('p', { class: 'lead' }, `${reasonLine(reason, won, game)}${extra ? `. ${extra}` : ''}`),
      h('div', { class: 'vs' }, players.map((p, i) => h('div', { class: i === winner ? 'winner' : '' }, ball(p.avatar, 'big'), h('b', {}, p.name), i === winner ? h('span', { class: 'win-tag' }, icon('trophy'), 'Winner') : null))),
      h('table', { class: 'compare' }, h('tbody', {},
        ...(game === 'pyramid' ? [line('Points', m.score[0], m.score[1])] : []),
        line('Shots potted', pct(0), pct(1)), line('Best run', m.tally[0].bestRun, m.tally[1].bestRun), line('Fouls', m.tally[0].fouls, m.tally[1].fouls))),
      h('p', { class: 'reward' }, h('span', {}, `Match time ${mins}`), prize ? h('span', {}, '+', coins(prize)) : null, pay.xp ? h('span', {}, `+${pay.xp} experience`) : null),
    );
    // Let the last ball drop before covering the table.
    setTimeout(() => {
      if (this.match === m) this.overlay(modal(title, body, actions));
    }, reason === 'forfeit' ? 0 : 900);
  }

  /* ---------- keyboard ---------- */
  private keydown(e: KeyboardEvent) {
    const k = profile.settings.keys;
    if (!this.match || !this.hud) {
      if (e.key === 'Escape' && !this.overlayEl && this.route !== 'home') this.go('home');
      return;
    }
    if (this.overlayEl || e.metaKey || e.ctrlKey || e.altKey) return;
    const action = (Object.keys(k) as Action[]).find((a) => k[a] === e.code);
    if (!action) return;
    e.preventDefault();
    if (document.activeElement instanceof HTMLElement && action === 'shoot') document.activeElement.blur();
    if (!e.repeat) {
      const m = this.match;
      const { side, top } = m.aim;
      if (action === 'shoot') {
        if (m.humanTurn && m.aim.power < 0.02) this.hud.message('Set the power first', 'Use the slider or the power keys', 'info');
        else m.shoot();
      } else if (action === 'camera') this.changeView();
      else if (action === 'pause') this.pause();
      else if (action === 'spinUp') m.setSpin(side, top + 0.1);
      else if (action === 'spinDown') m.setSpin(side, top - 0.1);
      else if (action === 'spinLeft') m.setSpin(side - 0.1, top);
      else if (action === 'spinRight') m.setSpin(side + 0.1, top);
      else if (action === 'spinReset') m.setSpin(0, 0);
    }
    this.held.add(e.code);
  }
  private holdTime = 0;
  private keys(dt: number) {
    const m = this.match!;
    const k = profile.settings.keys;
    const on = (a: Action) => this.held.has(k[a]);
    if (!m.humanTurn) return;
    const turn = Number(on('aimLeft')) - Number(on('aimRight'));
    if (turn) {
      this.holdTime += dt;
      // Starts slow for precision and accelerates while held.
      const speed = on('fine') ? 0.02 : 0.1 + Math.min(1.5, this.holdTime * 1.4);
      m.setAngle(m.aim.angle + turn * speed * dt * profile.settings.aimSpeed);
    } else this.holdTime = 0;
    const p = Number(on('powerUp')) - Number(on('powerDown'));
    if (p) m.setPower(m.aim.power + p * dt * (on('fine') ? 0.15 : 0.55));
  }

  /* ---------- notices ---------- */
  private toast() {
    const n = notices.shift()!;
    this.toastBusy = true;
    const el = h('div', { class: 'toast' }, icon(n.kind === 'daily' ? 'calendar' : n.kind === 'level' ? 'chart' : 'trophy'), h('div', {}, h('b', {}, n.title), h('span', {}, n.text)));
    this.toasts.append(el);
    setTimeout(() => el.classList.add('out'), 3000);
    setTimeout(() => {
      el.remove();
      this.toastBusy = false;
    }, 3300);
  }
}
