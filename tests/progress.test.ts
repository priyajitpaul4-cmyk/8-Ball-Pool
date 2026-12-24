import { beforeEach, describe, expect, it } from 'vitest';
import { advance, createTournament, nextOpponent, pairings } from '../src/game/tournament';
import { makeRng } from '../src/physics/rng';
import { buyItem, claimDaily, dailyFor, itemStatus, levelOf, notices, recordMatch, recordShot, today } from '../src/store/progress';
import { freshProfile, merge, profile, resetProfile } from '../src/store/store';
import { TABLES } from '../src/store/catalog';

const win = { mode: 'ai' as const, won: true, opponent: 'X', avatar: 2, difficulty: 'hard' as const, reason: 'eight-potted', shots: 9, pots: 8, bestRun: 5, fouls: 0, seconds: 200, runout: false, comeback: false };

beforeEach(() => {
  resetProfile();
  notices.length = 0;
});

describe('progress', () => {
  it('records wins, losses, streaks and history', () => {
    const c = profile.coins;
    recordMatch(win);
    recordMatch(win);
    recordMatch({ ...win, won: false });
    expect(profile.stats).toMatchObject({ played: 3, won: 2, streak: 0, bestStreak: 2 });
    expect(profile.stats.byDifficulty.hard).toEqual({ won: 2, lost: 1 });
    expect(profile.history).toHaveLength(3);
    expect(profile.coins).toBeGreaterThan(c);
    expect(profile.achievements).toHaveProperty('firstwin');
    expect(profile.achievements).toHaveProperty('hard');
  });
  it('pays an achievement once', () => {
    recordMatch(win);
    const c = profile.coins;
    recordShot({ mode: 'ai', potted: 0, foul: false, bank: false, combo: false, spin: false, onBreak: false, run: 0 });
    expect(profile.coins).toBe(c);
  });
  it('keeps local games out of the win record', () => {
    recordMatch({ ...win, mode: 'local', difficulty: null });
    expect(profile.stats).toMatchObject({ played: 0, won: 0, localGames: 1 });
  });
  it('levels up steadily', () => {
    expect(levelOf(0).level).toBe(1);
    expect(levelOf(120).level).toBe(2);
    expect(levelOf(119)).toMatchObject({ level: 1, into: 119 });
  });
  it('offers three different daily challenges, stable within a day', () => {
    expect(new Set(dailyFor('2026-12-23').map((d) => d.key)).size).toBe(3);
    expect(dailyFor('2026-12-23')).toEqual(dailyFor('2026-12-23'));
  });
  it('pays each daily challenge once', () => {
    today();
    profile.daily.progress = [99, 0, 0];
    const c = profile.coins;
    expect(claimDaily(0)).toBe(true);
    expect(claimDaily(0)).toBe(false);
    expect(claimDaily(1)).toBe(false);
    expect(profile.coins).toBe(c + today()[0].coins);
  });
  it('sells equipment only when affordable and unlocked', () => {
    expect(buyItem('table', 'broadcast')).toBe(false);
    profile.coins = 5000;
    expect(itemStatus('table', TABLES[2])).toBe('level');
    expect(buyItem('table', 'lounge')).toBe(false);
    expect(buyItem('table', 'broadcast')).toBe(true);
    expect(profile).toMatchObject({ coins: 4600, equipped: { table: 'broadcast' } });
  });
  it('survives damaged or outdated save data', () => {
    const p = merge(freshProfile(), { coins: 'lots', stats: { won: 4, byDifficulty: null }, history: 5, settings: { guide: 'off' } });
    expect(p.coins).toBe(100);
    expect(p.stats.won).toBe(4);
    expect(p.stats.byDifficulty.easy).toEqual({ won: 0, lost: 0 });
    expect(p.history).toEqual([]);
    expect(p.settings).toMatchObject({ guide: 'off', sound: 0.8 });
  });
});

describe('tournament', () => {
  it('runs three rounds to a title', () => {
    const rng = makeRng(1);
    const t = createTournament('medium', { name: 'Me', avatar: 1 }, rng);
    for (let r = 0; r < 3; r++) {
      expect(t.round).toBe(r);
      expect(pairings(t, r)).toHaveLength(4 >> r);
      expect(nextOpponent(t).difficulty).not.toBeNull();
      advance(t, true, rng);
    }
    expect(t.status).toBe('won');
  });
  it('ends on a defeat', () => {
    const t = createTournament('easy', { name: 'Me', avatar: 1 }, makeRng(2));
    advance(t, false, makeRng(3));
    expect(t).toMatchObject({ status: 'lost', round: 0 });
    expect(t.winners[0][0]).toBe(1);
  });
});

describe('the other games', () => {
  it('counts them separately and keeps the shared totals', () => {
    recordMatch(win);
    recordMatch({ ...win, game: 'blackball', reason: 'black-potted' });
    recordMatch({ ...win, game: 'pyramid', won: false, reason: 'first-to-eight' });
    expect(profile.stats).toMatchObject({ played: 3, won: 2, byGame: { blackball: { won: 1, lost: 0 }, pyramid: { won: 0, lost: 1 } } });
    expect(profile.history.map((h) => h.game)).toEqual(['pyramid', 'blackball', 'eight']);
  });
  it('loads a save made before they existed', () => {
    const { byGame: _, ...stats } = freshProfile().stats;
    const { seenGames: __, ...old } = freshProfile();
    const p = merge(freshProfile(), JSON.parse(JSON.stringify({ ...old, coins: 750, stats: { ...stats, won: 9, played: 12 }, equipped: { table: 'lounge', cue: 'house', balls: 'classic' } })));
    expect(p).toMatchObject({ coins: 750, seenGames: [], stats: { won: 9, played: 12, byGame: { pyramid: { won: 0, lost: 0 } } }, equipped: { table: 'lounge' } });
  });
});
