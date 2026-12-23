import { describe, expect, it } from 'vitest';
import { playFrame } from './helpers';

describe('computer opponents', () => {
  it('get better with each level and always finish their games', () => {
    const rate = { easy: [0, 0], medium: [0, 0], hard: [0, 0], expert: [0, 0] };
    for (const pair of [['easy', 'medium'], ['hard', 'expert']] as const)
      for (let i = 0; i < 7; i++) {
        const s = playFrame([...pair], 40 + i);
        expect(s.winner).not.toBeNull();
        for (const k of [0, 1]) {
          rate[pair[k]][0] += s.pots[k];
          rate[pair[k]][1] += s.shots[k];
        }
      }
    const r = Object.fromEntries(Object.entries(rate).map(([k, [a, b]]) => [k, a / b]));
    console.log('pot rate', r);
    expect(r.easy).toBeGreaterThan(0.2);
    expect(r.medium).toBeGreaterThan(r.easy);
    expect(r.hard).toBeGreaterThan(r.medium);
    expect(r.expert).toBeGreaterThan(0.85);
  }, 180000);
});
