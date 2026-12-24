import type { Rng } from '../physics/rng';
import { rackBalls, rackBlackball, rackPyramid, scatterBalls } from '../physics/rack';
import { BALL_R as R, BLACKBALL_BAULK_X, HEAD_X } from '../physics/table';
import { ACTIVE, type World } from '../physics/world';
import { groupOf, judge, legalTargets, onEight, otherGroup, type FoulReason, type Group, type Outcome, type RulesState, type ShotSummary } from './rules';

/** Which game is on the table. How it is played (quick, computer, two players...) is the match `Mode`. */
export type GameId = 'eight' | 'pyramid' | 'blackball' | 'free';
export const GAMES: GameId[] = ['eight', 'pyramid', 'blackball', 'free'];
export const GAME_NAME: Record<GameId, string> = { eight: '8-ball', pyramid: 'Combo Pyramid', blackball: 'Blackball', free: 'Free Play' };
/** Ball sets and racks a Free Play table can use. */
export type Layout = 'eight' | 'pyramid' | 'blackball' | 'scatter';

export const PYRAMID_TARGET = 8;

export const GROUP_NAME: Record<GameId, Record<Group, string>> = {
  eight: { solids: 'solids', stripes: 'stripes' },
  blackball: { solids: 'reds', stripes: 'yellows' },
  pyramid: { solids: '', stripes: '' },
  free: { solids: 'solids', stripes: 'stripes' },
};

/** Where the cue ball may be placed when it is in hand, as a limit on x. */
export const baulkOf = (g: GameId | Layout) => (g === 'blackball' ? BLACKBALL_BAULK_X : HEAD_X);

export function rackFor(layout: Layout, w: World, rng: Rng) {
  ({ eight: rackBalls, pyramid: rackPyramid, blackball: rackBlackball, scatter: scatterBalls })[layout](w, rng);
}

export function judgeFor(game: GameId): (s: RulesState, shot: ShotSummary) => Outcome {
  return game === 'blackball' ? judgeBlackball : game === 'pyramid' ? judgePyramid : judge;
}

/** Balls that may be struck first without a foul. */
export function targetsFor(game: GameId, s: RulesState): number[] {
  if (s.breakShot) return s.onTable;
  if (game === 'pyramid') return s.onTable.filter((b) => !s.house?.includes(b));
  if (game === 'blackball' && s.freeShot) return s.onTable;
  return legalTargets(s);
}

const start = (s: RulesState): Outcome => ({ foul: null, next: s.current, groups: [...s.groups], groupsJustSet: false, ballInHand: false, winner: null, reason: 'continue', spotEight: false, rerack: false });
const other = (p: 0 | 1) => (1 - p) as 0 | 1;

/**
 * Blackball referee: WPA rules. Reds are balls 1-7 ('solids') and yellows 9-15 ('stripes'). After a foul
 * the opponent's visit starts with a free shot: any ball may be hit first, with the cue ball where it lies
 * or in baulk. Only the first-contact rule is relaxed, so the other fouls still apply to it.
 */
export function judgeBlackball(s: RulesState, shot: ShotSummary): Outcome {
  const me = s.current;
  const opp = other(me);
  const potted = shot.pocketed.map((p) => p.ball);
  const colours = potted.filter((b) => groupOf(b));
  const base = start(s);
  const fouled = (foul: FoulReason): Outcome => ({ ...base, foul, next: opp, ballInHand: true, freeShot: true, reason: 'foul' });

  if (s.breakShot) {
    // The black on the break cancels everything else: same player breaks again.
    if (potted.includes(8)) return { ...base, rerack: true, reason: 'black-on-break' };
    if (potted.includes(0)) return fouled('scratch');
    if (shot.firstHit === null) return fouled('no-contact');
    if (!colours.length && shot.crossed < 2) return fouled('weak-break');
    return colours.length ? base : { ...base, next: opp, reason: 'miss' };
  }

  const g = s.groups[me];
  const onBlack = onEight(s);
  let foul: FoulReason | null = null;
  if (potted.includes(0)) foul = 'scratch';
  else if (shot.firstHit === null) foul = 'no-contact';
  else if (!s.freeShot && !legalTargets(s).includes(shot.firstHit)) foul = 'wrong-ball';
  else if (!shot.railAfterContact && !s.snookered) foul = 'no-rail';
  else if (g && colours.length && !potted.some((b) => groupOf(b) === g || (onBlack && b === 8))) foul = 'opponent-only';

  if (potted.includes(8)) {
    // Clearing the last of your colour and the black in one stroke is a win.
    const left = !g || s.onTable.some((b) => groupOf(b) === g && !potted.includes(b));
    if (left) return { ...base, foul, winner: opp, reason: 'black-early' };
    if (foul) return { ...base, foul, winner: opp, reason: 'black-foul' };
    return { ...base, winner: me, reason: 'black-potted' };
  }
  if (foul) return fouled(foul);

  // Colours are settled by the first normal shot that pots only one of them.
  if (!g && !s.freeShot && colours.length && colours.every((b) => groupOf(b) === groupOf(colours[0]))) {
    const mine = groupOf(colours[0])!;
    return { ...base, groups: me === 0 ? [mine, otherGroup(mine)] : [otherGroup(mine), mine], groupsJustSet: true };
  }
  return colours.length ? base : { ...base, next: opp, reason: 'miss' };
}

/**
 * Combined ("Combo") Pyramid referee: IPC rules. Any ball may be potted, including the cue ball off
 * another ball, in which case the shooter lifts a ball of their choice. First to eight points.
 */
export function judgePyramid(s: RulesState, shot: ShotSummary): Outcome {
  const me = s.current;
  const opp = other(me);
  const balls = shot.pocketed.filter((p) => p.ball).map((p) => p.ball);
  const own = shot.pocketed.some((p) => !p.ball);
  const base = start(s);

  let foul: FoulReason | null = null;
  if (shot.firstHit === null) foul = own ? 'scratch' : 'no-contact';
  else if (s.house?.includes(shot.firstHit)) foul = 'house';
  else if (s.breakShot) {
    if (!shot.pocketed.length && shot.objectRails < 3 && !(shot.objectRails === 2 && shot.crossed)) foul = 'weak-break';
  } else if (!shot.complete) foul = 'soft';
  if (foul) return { ...base, foul, next: opp, ballInHand: own, reason: 'foul', takes: opp, respot: balls };

  const total = (s.scores?.[me] ?? 0) + balls.length;
  if (total >= PYRAMID_TARGET) return { ...base, points: balls.length, winner: me, reason: 'first-to-eight' };
  if (own) return { ...base, points: balls.length, ballInHand: true, takes: me };
  return balls.length ? { ...base, points: balls.length } : { ...base, points: 0, next: opp, reason: 'miss' };
}

/** True when no part of any of these balls can be reached by the cue ball in a straight line. */
export function isSnookered(w: World, targets: number[]) {
  const c = w.balls[0];
  for (const t of targets) {
    const b = w.balls[t];
    const d = Math.hypot(b.x - c.x, b.y - c.y);
    const a = Math.atan2(b.y - c.y, b.x - c.x);
    const span = Math.asin(Math.min(1, (2 * R) / d));
    for (let k = -30; k <= 30; k++) {
      const q = a + (span * k * 0.998) / 30;
      const ux = Math.cos(q);
      const uy = Math.sin(q);
      // Distance travelled before the balls touch.
      const along = (b.x - c.x) * ux + (b.y - c.y) * uy;
      const off = (b.x - c.x) * uy - (b.y - c.y) * ux;
      const run = along - Math.sqrt(Math.max(0, 4 * R * R - off * off));
      const blocked = w.balls.some((o) => {
        if (!o.id || o.id === t || o.state !== ACTIVE) return false;
        const p = Math.max(0, Math.min(run, (o.x - c.x) * ux + (o.y - c.y) * uy));
        return (c.x + ux * p - o.x) ** 2 + (c.y + uy * p - o.y) ** 2 < 4 * R * R - 1e-7;
      });
      if (!blocked) return false;
    }
  }
  return targets.length > 0;
}
