import type { AiShot, Difficulty } from '../ai/ai';
import { requestShot } from '../ai/client';
import { makeRng, type Rng } from '../physics/rng';
import { scatterBalls, spotBall } from '../physics/rack';
import { BALL_R, FOOT_X, HALF_L, HALF_W, HEAD_X, POCKETS } from '../physics/table';
import { ACTIVE, MAX_SPEED, MAX_SPIN, STEP, World, type PhysicsEvent } from '../physics/world';
import { recordShot } from '../store/progress';
import type { Mode } from '../store/store';
import { colourName, judgeFor, rackFor, type GameKind } from './modes';
import { groupOf, legalTargets, onEight, summarise, type FoulReason, type Group, type Outcome, type RulesState } from './rules';

export interface PlayerInfo {
  name: string;
  avatar: number;
  ai: Difficulty | null;
}

export interface MatchConfig {
  mode: Mode;
  /** Rule set; defaults to eight ball so older configs keep working. */
  game?: GameKind;
  players: PlayerInfo[];
  callEight: boolean;
  shotClock: number;
  title?: string;
}

export type Phase = 'aim' | 'think' | 'ai' | 'strike' | 'roll' | 'over';

export interface PlayerTally {
  shots: number;
  pots: number;
  fouls: number;
  run: number;
  bestRun: number;
}

export interface MatchHooks {
  physics(e: PhysicsEvent): void;
  strike(speed: number): void;
  message(title: string, detail: string, tone: 'info' | 'foul' | 'good'): void;
  state(): void;
  over(winner: 0 | 1, reason: Outcome['reason'] | 'forfeit'): void;
}

const FOUL_TEXT: Record<FoulReason, string> = {
  scratch: 'Cue ball potted',
  'no-contact': 'No ball hit',
  'wrong-ball': 'Wrong ball hit first',
  'no-rail': 'No ball reached a cushion',
  time: 'Shot clock ran out',
};
const STRIKE_TIME = 0.075;

/** Shot speed for a power setting. The curve gives fine control at the soft end. */
export const speedOf = (power: number, breakShot: boolean) => MAX_SPEED * (breakShot ? 1.25 : 1) * (0.035 + 0.965 * Math.pow(power, 1.55));
const powerOf = (speed: number, breakShot: boolean) => Math.pow(Math.max(0, (speed / (MAX_SPEED * (breakShot ? 1.25 : 1)) - 0.035) / 0.965), 1 / 1.55);

interface Snapshot {
  world: World;
  hand: boolean;
}

export class Match {
  readonly world = new World();
  phase: Phase = 'aim';
  current: 0 | 1 = 0;
  groups: [Group | null, Group | null] = [null, null];
  breakShot = true;
  ballInHand = true;
  calledPocket: number | null = null;
  aim = { angle: 0, power: 0, side: 0, top: 0 };
  tally: PlayerTally[] = [0, 1].map(() => ({ shots: 0, pots: 0, fouls: 0, run: 0, bestRun: 0 }));
  /** Combo Pyramid points. */
  score: [number, number] = [0, 0];
  /** Free Play racks cleared this session. */
  racks = 0;
  breaker: 0 | 1 = 0;
  winner: 0 | 1 | null = null;
  comeback: [boolean, boolean] = [false, false];
  clock = 0;
  seconds = 0;
  /** 0..1 progress of the cue through the ball, for rendering the stroke. */
  strokeT = 0;
  pullAtStrike = 0;
  /** Bumped whenever aim or layout changes so the view can cache its prediction. */
  version = 0;

  private rng: Rng;
  private acc = 0;
  private timer = 0;
  private cursor = 0;
  private token = 0;
  private strikeSpeed = 0;
  private before: Snapshot | null = null;
  private stateBefore!: RulesState;
  private plan: { shot: AiShot; t: number; fromAngle: number; from: { x: number; y: number } } | null = null;

  constructor(
    readonly config: MatchConfig,
    private hooks: MatchHooks,
    seed = (Date.now() ^ (Math.random() * 1e9)) >>> 0,
  ) {
    this.rng = makeRng(seed);
    this.world.trackRotation = true;
    this.breaker = config.players.length > 1 && config.mode !== 'quick' ? (this.rng() < 0.5 ? 0 : 1) : 0;
    this.rack();
  }

  get practice() {
    return this.config.mode === 'practice';
  }
  /** Rule set in play. */
  get game(): GameKind {
    return this.config.game ?? 'eight';
  }
  get player() {
    return this.config.players[this.current];
  }
  get humanTurn() {
    return this.phase === 'aim' && !this.player.ai;
  }
  get onTable() {
    return this.world.balls.filter((b) => b.id && b.state === ACTIVE).map((b) => b.id);
  }
  rules(): RulesState {
    return { current: this.current, groups: this.groups, breakShot: this.breakShot, onTable: this.onTable, calledPocket: this.calledPocket, scores: this.score };
  }
  /** Balls that can legally be struck first right now. */
  get targets(): number[] {
    if (this.practice || this.breakShot || this.game === 'pyramid') return this.onTable;
    return legalTargets(this.rules());
  }
  get shootingEight() {
    if (this.practice || this.breakShot || this.game === 'pyramid' || this.game === 'free') return false;
    return onEight(this.rules());
  }
  get needsCall() {
    return this.config.callEight && this.shootingEight && this.calledPocket === null;
  }
  get canUndo() {
    return this.practice && this.before !== null && this.phase === 'aim';
  }

  /** Fresh rack; keeps the current mode and players. */
  restart() {
    this.token++;
    this.groups = [null, null];
    this.tally = [0, 1].map(() => ({ shots: 0, pots: 0, fouls: 0, run: 0, bestRun: 0 }));
    this.score = [0, 0];
    this.racks = 0;
    this.winner = null;
    this.comeback = [false, false];
    this.seconds = 0;
    this.before = null;
    if (this.config.players.length > 1) this.breaker = (1 - this.breaker) as 0 | 1;
    this.rack();
  }

  rack(open = false) {
    this.token++;
    if (open) scatterBalls(this.world, this.rng);
    else rackFor(this.game, this.world, this.rng);
    this.world.events.length = 0;
    this.cursor = 0;
    this.before = null;
    this.current = this.breaker;
    this.breakShot = !open;
    this.beginTurn(true);
  }

  private beginTurn(hand: boolean) {
    this.ballInHand = hand;
    this.calledPocket = null;
    this.aim.power = 0;
    this.aim.side = 0;
    this.aim.top = 0;
    this.clock = this.config.shotClock;
    this.plan = null;
    if (this.world.balls[0].state !== ACTIVE) this.placeAnywhere();
    if (hand) this.world.balls[0].q = [0, 0, 0, 1];
    this.aimAtNearest();
    this.phase = 'aim';
    this.version++;
    if (this.player.ai) this.think();
    this.hooks.state();
  }

  private placeAnywhere() {
    const w = this.world;
    for (let r = 0; r < 1.4; r += 0.02)
      for (let k = 0; k < 24; k++) {
        const x = HEAD_X + Math.cos((k / 24) * 2 * Math.PI) * r;
        const y = Math.sin((k / 24) * 2 * Math.PI) * r;
        if (w.isFree(x, y, 0, 0.002)) return w.place(0, x, y);
      }
  }

  private aimAtNearest() {
    const c = this.world.balls[0];
    if (this.breakShot) {
      this.aim.angle = Math.atan2(-c.y, FOOT_X - c.x);
      return;
    }
    let best = Infinity;
    for (const id of this.targets) {
      const b = this.world.balls[id];
      const d = Math.hypot(b.x - c.x, b.y - c.y);
      if (d < best) {
        best = d;
        this.aim.angle = Math.atan2(b.y - c.y, b.x - c.x);
      }
    }
  }

  /* ---------- human input ---------- */

  setAngle(a: number) {
    if (!this.humanTurn) return;
    this.aim.angle = Math.atan2(Math.sin(a), Math.cos(a));
    this.version++;
  }
  setPower(p: number) {
    if (!this.humanTurn) return;
    this.aim.power = Math.max(0, Math.min(1, p));
    this.version++;
  }
  setSpin(side: number, top: number) {
    if (!this.humanTurn) return;
    const l = Math.hypot(side, top);
    const k = l > MAX_SPIN ? MAX_SPIN / l : 1;
    this.aim.side = side * k;
    this.aim.top = top * k;
    this.version++;
    this.hooks.state();
  }
  callPocket(id: number) {
    if (!this.humanTurn || !this.shootingEight) return;
    this.calledPocket = id;
    this.hooks.state();
  }
  /** Drag the cue ball while it is in hand. Slides along obstacles instead of refusing to move. */
  moveCueBall(x: number, y: number) {
    if (!this.humanTurn || !this.ballInHand) return false;
    const m = BALL_R + 0.001;
    const maxX = this.breakShot ? HEAD_X : HALF_L - m;
    x = Math.max(-HALF_L + m, Math.min(maxX, x));
    y = Math.max(-HALF_W + m, Math.min(HALF_W - m, y));
    for (let i = 0; i < 12 && !this.world.isFree(x, y); i++) {
      for (const b of this.world.balls) {
        if (!b.id || b.state !== ACTIVE) continue;
        const dx = x - b.x;
        const dy = y - b.y;
        const d = Math.hypot(dx, dy) || 1e-6;
        if (d < 2 * BALL_R + 0.0015) {
          x = b.x + (dx / d) * (2 * BALL_R + 0.0016);
          y = b.y + (dy / d) * (2 * BALL_R + 0.0016);
        }
      }
      x = Math.max(-HALF_L + m, Math.min(maxX, x));
      y = Math.max(-HALF_W + m, Math.min(HALF_W - m, y));
    }
    if (!this.world.isFree(x, y)) return false;
    const c = this.world.balls[0];
    c.x = x;
    c.y = y;
    if (this.breakShot) this.aimAtNearest();
    this.version++;
    return true;
  }
  /** Practice only: pick the cue ball up at any time. */
  takeInHand() {
    if (!this.practice || !this.humanTurn) return;
    this.ballInHand = true;
    this.hooks.state();
  }
  undo() {
    if (!this.canUndo || !this.before) return;
    this.world.copyFrom(this.before.world);
    this.breakShot = this.onTable.length === 15 && this.before.hand;
    const hand = this.before.hand;
    this.before = null;
    this.cursor = 0;
    this.beginTurn(hand);
  }

  /** Release the cue at the current power. Returns false if the shot is not allowed yet. */
  shoot() {
    if (!this.humanTurn || this.aim.power < 0.02) return false;
    if (this.needsCall) {
      this.aim.power = 0;
      this.hooks.message('Call your pocket', 'Tap the pocket you will play the 8-ball into', 'info');
      return false;
    }
    this.launch(speedOf(this.aim.power, this.breakShot));
    return true;
  }

  private launch(speed: number) {
    this.stateBefore = this.rules();
    const world = new World().copyFrom(this.world);
    this.before = { world, hand: this.ballInHand };
    this.strikeSpeed = speed;
    this.pullAtStrike = this.aim.power;
    this.phase = 'strike';
    this.timer = 0;
    this.strokeT = 0;
    this.hooks.state();
  }

  /* ---------- AI ---------- */

  private async think() {
    this.phase = 'think';
    const token = this.token;
    const started = performance.now();
    const targets = this.targets;
    const g = this.groups[this.current];
    const shot = await requestShot({
      balls: this.world.balls.filter((b) => b.state === ACTIVE && !(this.ballInHand && !b.id)).map((b) => ({ id: b.id, x: b.x, y: b.y })),
      targets,
      opponent: g ? this.onTable.filter((b) => b !== 8 && groupOf(b) !== g) : [],
      breakShot: this.breakShot,
      ballInHand: this.ballInHand,
      difficulty: this.player.ai!,
      game: this.game,
      seed: Math.floor(this.rng() * 2 ** 31),
      budgetMs: 2600,
    });
    const wait = 500 - (performance.now() - started);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (token !== this.token || this.phase !== 'think') return;
    const c = this.world.balls[0];
    this.plan = { shot, t: 0, fromAngle: this.aim.angle, from: { x: c.x, y: c.y } };
    this.phase = 'ai';
    if (this.shootingEight && this.config.callEight) {
      this.calledPocket = shot.pocket ?? this.nearestPocket(shot.angle);
      this.hooks.state();
    }
  }

  private nearestPocket(angle: number) {
    const c = this.world.balls[0];
    let best = 0;
    let bd = -Infinity;
    for (const p of POCKETS) {
      const d = Math.cos(Math.atan2(p.y - c.y, p.x - c.x) - angle);
      if (d > bd) {
        bd = d;
        best = p.id;
      }
    }
    return best;
  }

  /** Play the planned shot the way a person would: place, line up, draw back, strike. */
  private act(dt: number) {
    const p = this.plan!;
    p.t += dt;
    const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
    const placing = p.shot.place ? 0.7 : 0;
    if (p.shot.place) {
      const k = ease(p.t / placing);
      const c = this.world.balls[0];
      c.x = p.from.x + (p.shot.place.x - p.from.x) * k;
      c.y = p.from.y + (p.shot.place.y - p.from.y) * k;
    }
    const turn = Math.atan2(Math.sin(p.shot.angle - p.fromAngle), Math.cos(p.shot.angle - p.fromAngle));
    const t = p.t - placing;
    // Overshoot slightly, then settle: reads as a player sighting the line.
    const k = ease(t / 0.75);
    this.aim.angle = p.fromAngle + turn * k + Math.sin(Math.min(1, Math.max(0, (t - 0.75) / 0.4)) * Math.PI * 2) * 0.006;
    this.aim.side = p.shot.side * ease((t - 0.5) / 0.3);
    this.aim.top = p.shot.top * ease((t - 0.5) / 0.3);
    this.aim.power = powerOf(p.shot.speed, this.breakShot) * ease((t - 1.15) / 0.55);
    this.version++;
    if (t >= 1.8) {
      this.aim.angle = p.shot.angle;
      this.aim.side = p.shot.side;
      this.aim.top = p.shot.top;
      if (p.shot.place) this.world.place(0, p.shot.place.x, p.shot.place.y);
      this.launch(p.shot.speed);
    }
  }

  /* ---------- simulation ---------- */

  update(dt: number) {
    dt = Math.min(dt, 0.05);
    if (this.phase !== 'over') this.seconds += dt;
    if (this.phase === 'aim' && this.config.shotClock && !this.practice) {
      const was = Math.ceil(this.clock);
      this.clock -= dt;
      if (this.clock <= 0) this.timeFoul();
      else if (Math.ceil(this.clock) !== was) this.hooks.state();
    } else if (this.phase === 'ai') this.act(dt);
    else if (this.phase === 'strike') {
      this.timer += dt;
      this.strokeT = Math.min(1, this.timer / STRIKE_TIME);
      if (this.timer >= STRIKE_TIME) {
        this.world.events.length = 0;
        this.cursor = 0;
        this.world.strike(this.aim.angle, this.strikeSpeed, this.aim.side, this.aim.top);
        this.hooks.strike(this.strikeSpeed);
        this.phase = 'roll';
        this.timer = 0;
        this.acc = 0;
        this.ballInHand = false;
        this.hooks.state();
      }
    } else if (this.phase === 'roll') {
      this.timer += dt;
      this.acc += dt;
      while (this.acc >= STEP) {
        this.world.step();
        this.acc -= STEP;
      }
      this.drain();
      if (!this.world.moving || this.timer > 45) {
        this.world.settle();
        this.finishShot();
      }
    }
  }

  private drain() {
    const ev = this.world.events;
    let potted = false;
    for (; this.cursor < ev.length; this.cursor++) {
      this.hooks.physics(ev[this.cursor]);
      if (ev[this.cursor].type === 'pocket') potted = true;
    }
    if (potted) this.hooks.state();
  }

  private timeFoul() {
    this.tally[this.current].fouls++;
    this.tally[this.current].run = 0;
    this.hooks.message('Time foul', `${this.config.players[1 - this.current].name} has ball in hand`, 'foul');
    this.current = (1 - this.current) as 0 | 1;
    this.beginTurn(true);
  }

  private finishShot() {
    const events = this.world.events;
    const shot = summarise(events);
    const state = this.stateBefore;
    const me = state.current;
    const spun = Math.hypot(this.aim.side, this.aim.top) > 0.12;
    const tally = this.tally[me];

    if (this.practice) {
      const made = shot.pocketed.filter((p) => p.ball).length;
      const scratch = shot.pocketed.some((p) => !p.ball);
      tally.shots++;
      if (made && !scratch) {
        tally.pots++;
        tally.run += made;
        tally.bestRun = Math.max(tally.bestRun, tally.run);
      } else tally.run = 0;
      recordShot({ mode: 'practice', potted: made, foul: scratch, bank: false, combo: false, spin: false, onBreak: state.breakShot, run: 0, ...(scratch ? {} : trickInfo(events, shot.firstHit, () => true, spun)) });
      if (scratch) this.hooks.message('Scratch', 'Place the cue ball anywhere', 'foul');
      this.breakShot = false;
      if (!this.onTable.length) {
        if (this.game === 'free') {
          this.racks++;
          this.hooks.message('Rack cleared', `${this.racks} banked so far — setting up the next one`, 'good');
        } else this.hooks.message('Table cleared', 'Racking up again', 'good');
        this.rack();
        return;
      }
      this.beginTurn(scratch);
      return;
    }

    const o = judgeFor(this.game, state, shot);
    // In Combo Pyramid every object ball counts for whoever is at the table.
    const mine = (id: number) => id > 0 && (this.game === 'pyramid' || (id === 8 ? o.winner === me : o.groups[me] ? groupOf(id) === o.groups[me] : true));
    const potted = shot.pocketed.filter((p) => mine(p.ball)).length;
    const legal = potted > 0 && !o.foul;
    if (!state.breakShot) tally.shots++;
    if (o.foul) tally.fouls++;
    if (legal) {
      if (!state.breakShot) tally.pots++;
      tally.run += potted;
      tally.bestRun = Math.max(tally.bestRun, tally.run);
    }
    if (me === 0) recordShot({ mode: this.config.mode, potted: legal ? potted : 0, foul: !!o.foul, bank: false, combo: false, spin: false, onBreak: state.breakShot, run: tally.run, ...(legal ? trickInfo(events, shot.firstHit, mine, spun) : {}) });

    // Re-spotted balls return before anyone reads the table: blackball colours
    // potted during a legal visit, and anything that dropped on a pyramid foul.
    if (o.respot?.length) {
      for (const id of o.respot) spotBall(this.world, id);
      if (!o.foul) this.hooks.message('Colour re-spotted', 'A ball that is not yours goes back on its spot', 'info');
    }
    if (o.scored) this.score[me] += o.scored;

    this.groups = o.groups;
    for (const p of [0, 1] as const) {
      const theirs = this.groups[1 - p];
      const own = this.groups[p];
      if (theirs && own && !this.onTable.some((b) => groupOf(b) === theirs) && this.onTable.filter((b) => groupOf(b) === own).length >= 4) this.comeback[p] = true;
    }

    if (o.winner !== null) {
      this.end(o.winner, o.reason);
      return;
    }

    const names = this.config.players.map((p) => p.name);
    if (o.rerack) {
      this.hooks.message('Illegal break', `Fewer than four balls reached a cushion. ${names[o.next]} breaks.`, 'foul');
      this.breaker = o.next;
      this.rack();
      return;
    }
    if (o.spotEight) spotBall(this.world, 8);
    if (o.foul) this.hooks.message(`Foul: ${FOUL_TEXT[o.foul].toLowerCase()}`, `${names[o.next]} has ball in hand`, 'foul');
    else if (o.groupsJustSet) this.hooks.message(`${names[me]} ${me === 0 && this.config.mode !== 'local' ? 'plays' : 'is on'} ${colourName(this.game, o.groups[me])}`, `${names[1 - me]} has ${colourName(this.game, o.groups[1 - me])}`, 'good');
    else if (o.spotEight) this.hooks.message(this.game === 'blackball' ? 'Black on the break' : '8-ball on the break', 'It goes back on its spot and play continues', 'info');
    if (o.next !== me) tally.run = 0;
    this.current = o.next;
    this.breakShot = false;
    const wasEight = this.shootingEight;
    this.beginTurn(o.ballInHand);
    if (wasEight && !o.foul && !this.player.ai && this.config.callEight) this.hooks.message('Black ball', 'Tap a pocket to call it, then shoot', 'info');
  }

  forfeit() {
    if (this.phase !== 'over') this.end(1, 'forfeit');
  }

  private end(winner: 0 | 1, reason: Outcome['reason'] | 'forfeit') {
    this.token++;
    this.winner = winner;
    this.phase = 'over';
    this.hooks.state();
    this.hooks.over(winner, reason);
  }

  /** Stop any pending AI work before this match is thrown away. */
  dispose() {
    this.token++;
    this.phase = 'over';
  }
}

/** Was the potted ball banked, or played as a combination? */
function trickInfo(events: readonly PhysicsEvent[], firstHit: number | null, mine: (id: number) => boolean, spin: boolean) {
  let bank = false;
  let combo = false;
  const railed = new Map<number, { x: number; y: number }>();
  const lastHitBy = new Map<number, number>();
  for (const e of events) {
    if (e.type === 'cushion') railed.set(e.ball, e);
    else if (e.type === 'hit') {
      lastHitBy.set(e.a, e.b);
      lastHitBy.set(e.b, e.a);
    } else if (e.type === 'pocket' && e.ball && mine(e.ball)) {
      const p = POCKETS[e.pocket];
      const r = railed.get(e.ball);
      // Rubbing the jaws on the way in is not a bank.
      if (r && Math.hypot(r.x - p.x, r.y - p.y) > 0.25) bank = true;
      if (e.ball !== firstHit && lastHitBy.get(e.ball) !== 0) combo = true;
    }
  }
  return { bank, combo, spin };
}
