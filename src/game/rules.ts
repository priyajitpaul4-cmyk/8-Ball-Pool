import type { PhysicsEvent } from '../physics/world';

export type Group = 'solids' | 'stripes';
export type FoulReason = 'scratch' | 'no-contact' | 'wrong-ball' | 'no-rail' | 'time';

export const groupOf = (id: number): Group | null => (id >= 1 && id <= 7 ? 'solids' : id >= 9 && id <= 15 ? 'stripes' : null);
export const otherGroup = (g: Group): Group => (g === 'solids' ? 'stripes' : 'solids');
export const ballsOf = (g: Group) => (g === 'solids' ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15]);

/** Everything the referee needs to know about a finished shot. */
export interface ShotSummary {
  firstHit: number | null;
  /** Any ball reached a cushion (or a pocket) after the first contact. */
  railAfterContact: boolean;
  /** Distinct object balls driven to a cushion. */
  objectRails: number;
  /** Pocketed balls in order, with the pocket used. Includes the cue ball (id 0). */
  pocketed: { ball: number; pocket: number }[];
}

export function summarise(events: readonly PhysicsEvent[]): ShotSummary {
  let firstHit: number | null = null;
  let railAfterContact = false;
  const rails = new Set<number>();
  const pocketed: ShotSummary['pocketed'] = [];
  for (const e of events) {
    if (e.type === 'hit') {
      if (firstHit === null && (e.a === 0 || e.b === 0)) firstHit = e.a === 0 ? e.b : e.a;
    } else if (e.type === 'cushion') {
      if (firstHit !== null) railAfterContact = true;
      if (e.ball !== 0) rails.add(e.ball);
    } else if (e.type === 'pocket') {
      if (firstHit !== null) railAfterContact = true;
      pocketed.push({ ball: e.ball, pocket: e.pocket });
    }
  }
  return { firstHit, railAfterContact, objectRails: rails.size, pocketed };
}

export interface RulesState {
  current: 0 | 1;
  groups: [Group | null, Group | null];
  breakShot: boolean;
  /** Object balls on the table before the shot. */
  onTable: number[];
  /** Pocket nominated for the 8-ball, or null when no call is required. */
  calledPocket: number | null;
  /** Points each player held before the shot (Combo Pyramid). */
  scores?: [number, number];
}

export interface Outcome {
  foul: FoulReason | null;
  next: 0 | 1;
  groups: [Group | null, Group | null];
  groupsJustSet: boolean;
  ballInHand: boolean;
  winner: 0 | 1 | null;
  /** How the frame ended, or what the referee should announce. */
  reason:
    | 'eight-potted'
    | 'eight-early'
    | 'eight-foul'
    | 'eight-wrong-pocket'
    | 'illegal-break'
    | 'pyramid-clear'
    | 'foul'
    | 'continue'
    | 'miss';
  spotEight: boolean;
  rerack: boolean;
  /** Balls to put back on the table: re-spotted colours (blackball) or foul pots (pyramid). */
  respot?: number[];
  /** Points the shooter earned this shot, including the combo bonus (Combo Pyramid). */
  scored?: number;
}

/** Balls the shooter may legally strike first. */
export function legalTargets(s: Pick<RulesState, 'current' | 'groups' | 'onTable'>): number[] {
  const g = s.groups[s.current];
  if (!g) return s.onTable.filter((b) => b !== 8);
  const mine = s.onTable.filter((b) => groupOf(b) === g);
  return mine.length ? mine : s.onTable.filter((b) => b === 8);
}

export function onEight(s: Pick<RulesState, 'current' | 'groups' | 'onTable'>) {
  const t = legalTargets(s);
  return t.length === 1 && t[0] === 8;
}

/** Pure 8-ball referee, following the WPA rules with house-style (uncalled) object balls. */
export function judge(s: RulesState, shot: ShotSummary): Outcome {
  const me = s.current;
  const opp = (1 - me) as 0 | 1;
  const potted = shot.pocketed.map((p) => p.ball);
  const scratch = potted.includes(0);
  const eight = shot.pocketed.find((p) => p.ball === 8);
  const base: Outcome = {
    foul: null,
    next: me,
    groups: [...s.groups],
    groupsJustSet: false,
    ballInHand: false,
    winner: null,
    reason: 'continue',
    spotEight: false,
    rerack: false,
  };

  let foul: FoulReason | null = null;
  if (scratch) foul = 'scratch';
  else if (shot.firstHit === null) foul = 'no-contact';
  else if (!s.breakShot && !legalTargets(s).includes(shot.firstHit)) foul = 'wrong-ball';
  else if (!s.breakShot && !shot.railAfterContact) foul = 'no-rail';

  if (s.breakShot) {
    // The table always stays open after the break; an 8 on the break is re-spotted.
    const spotEight = !!eight;
    if (foul) return { ...base, foul, next: opp, ballInHand: true, reason: 'foul', spotEight };
    const object = potted.filter((b) => b !== 0);
    if (!object.length && shot.objectRails < 4) return { ...base, next: opp, reason: 'illegal-break', rerack: true };
    const keeps = object.some((b) => b !== 8) || spotEight;
    return { ...base, next: keeps ? me : opp, reason: keeps ? 'continue' : 'miss', spotEight };
  }

  if (eight) {
    if (!onEight(s)) return { ...base, foul, winner: opp, reason: 'eight-early' };
    if (foul) return { ...base, foul, winner: opp, reason: 'eight-foul' };
    if (s.calledPocket !== null && s.calledPocket !== eight.pocket) return { ...base, winner: opp, reason: 'eight-wrong-pocket' };
    return { ...base, winner: me, reason: 'eight-potted' };
  }

  if (foul) return { ...base, foul, next: opp, ballInHand: true, reason: 'foul' };

  const mineNow = s.groups[me];
  if (!mineNow) {
    const first = potted.find((b) => groupOf(b));
    if (first === undefined) return { ...base, next: opp, reason: 'miss' };
    const g = groupOf(first)!;
    const groups: [Group | null, Group | null] = me === 0 ? [g, otherGroup(g)] : [otherGroup(g), g];
    return { ...base, groups, groupsJustSet: true };
  }
  const legalPot = potted.some((b) => groupOf(b) === mineNow);
  return legalPot ? base : { ...base, next: opp, reason: 'miss' };
}
