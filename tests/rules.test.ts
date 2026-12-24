import { describe, expect, it } from 'vitest';
import { judge, legalTargets, type RulesState, type ShotSummary } from '../src/game/rules';

const all = Array.from({ length: 15 }, (_, i) => i + 1);
const state = (o: Partial<RulesState> = {}): RulesState => ({ current: 0, groups: [null, null], breakShot: false, onTable: all, calledPocket: null, ...o });
const shot = (firstHit: number | null, balls: number[] = [], o: Partial<ShotSummary> = {}): ShotSummary => ({ firstHit, railAfterContact: true, objectRails: 5, crossed: 5, complete: true, pocketed: balls.map((ball) => ({ ball, pocket: 2 })), ...o });
const solids = { groups: ['solids', 'stripes'] as RulesState['groups'] };
const onlyEight = { ...solids, onTable: [8, 9, 10] };

describe('break', () => {
  const b = state({ breakShot: true });
  it('keeps the turn and leaves the table open when a ball drops', () => expect(judge(b, shot(1, [3]))).toMatchObject({ next: 0, groups: [null, null], foul: null }));
  it('passes the turn on a dry legal break', () => expect(judge(b, shot(1))).toMatchObject({ next: 1, ballInHand: false, rerack: false }));
  it('re-racks when fewer than four balls reach a cushion', () => expect(judge(b, shot(1, [], { objectRails: 3 }))).toMatchObject({ next: 1, rerack: true }));
  it('spots the 8 and carries on', () => expect(judge(b, shot(1, [8]))).toMatchObject({ next: 0, spotEight: true, winner: null }));
  it('spots the 8 and gives ball in hand when it drops with a scratch', () => expect(judge(b, shot(1, [8, 0]))).toMatchObject({ next: 1, spotEight: true, winner: null, ballInHand: true, foul: 'scratch' }));
});

describe('groups', () => {
  it('assigns them on the first legal pot', () => expect(judge(state(), shot(11, [11]))).toMatchObject({ groups: ['stripes', 'solids'], groupsJustSet: true, next: 0 }));
  it('assigns them correctly for player two', () => expect(judge(state({ current: 1 }), shot(2, [2]))).toMatchObject({ groups: ['stripes', 'solids'], next: 1 }));
  it('does not assign them on a foul', () => expect(judge(state(), shot(2, [2, 0]))).toMatchObject({ groups: [null, null], next: 1, ballInHand: true }));
  it('does not allow the 8 first on an open table', () => expect(judge(state(), shot(8))).toMatchObject({ foul: 'wrong-ball' }));
  it('offers only your own balls, then the 8', () => {
    expect(legalTargets(state(solids))).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(legalTargets(state(onlyEight))).toEqual([8]);
    expect(legalTargets(state({ ...onlyEight, current: 1 }))).toEqual([9, 10]);
  });
});

describe('turns and fouls', () => {
  const s = state(solids);
  it('continues after potting your own ball', () => expect(judge(s, shot(1, [1]))).toMatchObject({ next: 0, foul: null }));
  it('ends the turn when only the opponent benefits', () => expect(judge(s, shot(1, [12]))).toMatchObject({ next: 1, foul: null, ballInHand: false }));
  it('ends the turn on a miss', () => expect(judge(s, shot(1))).toMatchObject({ next: 1, ballInHand: false }));
  it.each([
    ['scratch', shot(1, [0])],
    ['no-contact', shot(null)],
    ['wrong-ball', shot(9)],
    ['no-rail', shot(1, [], { railAfterContact: false })],
  ] as const)('%s gives ball in hand', (foul, sh) => expect(judge(s, sh)).toMatchObject({ foul, next: 1, ballInHand: true, winner: null }));
});

describe('the 8-ball', () => {
  it('wins when potted last', () => expect(judge(state(onlyEight), shot(8, [8]))).toMatchObject({ winner: 0, reason: 'eight-potted' }));
  it('loses when potted early', () => expect(judge(state(solids), shot(1, [8]))).toMatchObject({ winner: 1, reason: 'eight-early' }));
  it('loses when potted together with the last group ball', () => expect(judge(state({ ...solids, onTable: [7, 8, 9] }), shot(7, [7, 8]))).toMatchObject({ winner: 1, reason: 'eight-early' }));
  it('loses when potted with a scratch', () => expect(judge(state(onlyEight), shot(8, [8, 0]))).toMatchObject({ winner: 1, reason: 'eight-foul' }));
  it('loses in the wrong pocket when called', () => {
    expect(judge(state({ ...onlyEight, calledPocket: 1 }), shot(8, [8]))).toMatchObject({ winner: 1, reason: 'eight-wrong-pocket' });
    expect(judge(state({ ...onlyEight, calledPocket: 2 }), shot(8, [8]))).toMatchObject({ winner: 0 });
  });
  it('a scratch without potting it is only a foul', () => expect(judge(state(onlyEight), shot(8, [0]))).toMatchObject({ winner: null, foul: 'scratch', next: 1 }));
  it('works for player two', () => expect(judge(state({ current: 1, groups: ['stripes', 'solids'], onTable: [8, 9] }), shot(8, [8]))).toMatchObject({ winner: 1 }));
});
