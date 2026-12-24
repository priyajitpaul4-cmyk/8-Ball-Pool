import type { Difficulty } from '../ai/ai';
import type { GameId } from '../game/variants';
import { hashString, makeRng, shuffle } from '../physics/rng';
import { CATALOG, type ItemKind, type Unlock } from './catalog';
import { profile, save, type Mode, type Profile } from './store';

/* ---------- levels ---------- */
const xpFor = (level: number) => 60 * (level - 1) * level; // total xp needed to reach a level
export function levelOf(xp: number) {
  let level = 1;
  while (xp >= xpFor(level + 1)) level++;
  const from = xpFor(level);
  return { level, into: xp - from, need: xpFor(level + 1) - from };
}

/* ---------- achievements ---------- */
export interface Achievement {
  id: string;
  name: string;
  text: string;
  coins: number;
  goal: number;
  value: (p: Profile) => number;
}
const flag = (id: string) => (p: Profile) => (p.achievements[id] ? 1 : 0);
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'firstwin', name: 'Off the Mark', text: 'Win your first match', coins: 100, goal: 1, value: (p) => p.stats.won },
  { id: 'win10', name: 'Regular', text: 'Win 10 matches', coins: 250, goal: 10, value: (p) => p.stats.won },
  { id: 'win50', name: 'House Shark', text: 'Win 50 matches', coins: 800, goal: 50, value: (p) => p.stats.won },
  { id: 'streak5', name: 'Hot Hand', text: 'Win 5 matches in a row', coins: 400, goal: 5, value: (p) => p.stats.bestStreak },
  { id: 'medium', name: 'Moving Up', text: 'Beat a Medium opponent', coins: 150, goal: 1, value: (p) => p.stats.byDifficulty.medium.won },
  { id: 'hard', name: 'Hard Earned', text: 'Beat a Hard opponent', coins: 300, goal: 1, value: (p) => p.stats.byDifficulty.hard.won },
  { id: 'expert', name: 'Giant Killer', text: 'Beat an Expert opponent', coins: 600, goal: 1, value: (p) => p.stats.byDifficulty.expert.won },
  { id: 'champion', name: 'Champion', text: 'Win a tournament', coins: 500, goal: 1, value: (p) => p.stats.titles },
  { id: 'run5', name: 'On a Roll', text: 'Pot 5 balls in one visit', coins: 200, goal: 5, value: (p) => p.stats.bestRun },
  { id: 'runout', name: 'Break and Run', text: 'Break, then clear the table without your opponent playing a shot', coins: 600, goal: 1, value: (p) => p.stats.runouts },
  { id: 'breakpot', name: 'Good Break', text: 'Pot a ball on the break', coins: 75, goal: 1, value: flag('breakpot') },
  { id: 'bank', name: 'Off the Cushion', text: 'Bank a ball into a pocket', coins: 100, goal: 1, value: (p) => p.stats.banks },
  { id: 'combo', name: 'Chain Reaction', text: 'Pot a ball with a combination', coins: 100, goal: 1, value: (p) => p.stats.combos },
  { id: 'double', name: 'Two for One', text: 'Pot two of your balls in one shot', coins: 150, goal: 1, value: flag('double') },
  { id: 'spin25', name: 'Spin Doctor', text: 'Pot 25 balls using cue-ball spin', coins: 250, goal: 25, value: (p) => p.stats.spinPots },
  { id: 'clean', name: 'Clean Sheet', text: 'Win a match without a single foul', coins: 150, goal: 1, value: flag('clean') },
  { id: 'comeback', name: 'Never Over', text: 'Win after your opponent reaches the 8-ball with 4 or more of yours still up', coins: 300, goal: 1, value: flag('comeback') },
  { id: 'pot100', name: 'Century', text: 'Pot 100 balls', coins: 300, goal: 100, value: (p) => p.stats.balls },
  { id: 'daily3', name: 'Full Card', text: 'Finish all three daily challenges in a day', coins: 200, goal: 1, value: flag('daily3') },
  { id: 'collector', name: 'Collector', text: 'Own 8 pieces of equipment', coins: 300, goal: 8, value: (p) => p.owned.table.length + p.owned.cue.length + p.owned.balls.length },
];

/* ---------- daily challenges ---------- */
type DailyKey = 'pots' | 'wins' | 'midwin' | 'bank' | 'run3' | 'clean' | 'practice' | 'spin' | 'matches' | 'combo';
interface DailyTemplate {
  key: DailyKey;
  text: string;
  goal: number;
  coins: number;
}
const DAILY: DailyTemplate[] = [
  { key: 'pots', text: 'Pot 12 balls in matches', goal: 12, coins: 80 },
  { key: 'wins', text: 'Win 2 matches', goal: 2, coins: 120 },
  { key: 'midwin', text: 'Beat a Medium or stronger opponent', goal: 1, coins: 120 },
  { key: 'bank', text: 'Bank a ball into a pocket', goal: 1, coins: 90 },
  { key: 'run3', text: 'Pot 3 balls in one visit', goal: 1, coins: 80 },
  { key: 'clean', text: 'Win a match without fouling', goal: 1, coins: 110 },
  { key: 'practice', text: 'Pot 15 balls in Practice', goal: 15, coins: 60 },
  { key: 'spin', text: 'Pot 4 balls using spin', goal: 4, coins: 80 },
  { key: 'matches', text: 'Finish 3 matches', goal: 3, coins: 80 },
  { key: 'combo', text: 'Pot a ball with a combination', goal: 1, coins: 100 },
];
export const todayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function dailyFor(date: string): DailyTemplate[] {
  return shuffle([...DAILY], makeRng(hashString(`daily:${date}`))).slice(0, 3);
}
export function today() {
  const date = todayKey();
  if (profile.daily.date !== date) profile.daily = { date, progress: [0, 0, 0], claimed: [false, false, false] };
  return dailyFor(date).map((t, i) => ({ ...t, progress: Math.min(t.goal, profile.daily.progress[i]), done: profile.daily.progress[i] >= t.goal, claimed: profile.daily.claimed[i] }));
}
function bump(key: DailyKey, by = 1) {
  const list = today();
  list.forEach((t, i) => {
    if (t.key !== key || t.done) return;
    profile.daily.progress[i] += by;
    if (profile.daily.progress[i] >= t.goal) notices.push({ kind: 'daily', title: 'Challenge complete', text: `${t.text}. Collect ${t.coins} coins from Daily.` });
  });
}
export function claimDaily(i: number) {
  const t = today()[i];
  if (!t.done || t.claimed) return false;
  profile.daily.claimed[i] = true;
  profile.coins += t.coins;
  if (profile.daily.claimed.every(Boolean)) grantFlag('daily3');
  settle();
  return true;
}

/* ---------- notices shown by the UI ---------- */
export interface Notice {
  kind: 'achievement' | 'daily' | 'level';
  title: string;
  text: string;
}
export const notices: Notice[] = [];

function grantFlag(id: string) {
  if (profile.achievements[id]) return;
  const a = ACHIEVEMENTS.find((x) => x.id === id)!;
  profile.achievements[id] = Date.now();
  profile.coins += a.coins;
  notices.push({ kind: 'achievement', title: a.name, text: `${a.text}. +${a.coins} coins` });
}

/** Award anything newly earned, unlock achievement-gated equipment and persist. */
export function settle() {
  for (const a of ACHIEVEMENTS) if (!profile.achievements[a.id] && a.value(profile) >= a.goal) grantFlag(a.id);
  for (const kind of ['table', 'cue', 'balls'] as ItemKind[])
    for (const item of CATALOG[kind]) if (item.achievement && profile.achievements[item.achievement] && !profile.owned[kind].includes(item.id)) profile.owned[kind].push(item.id);
  save();
}

/* ---------- recording play ---------- */
export interface ShotRecord {
  mode: Mode;
  potted: number; // the player's own balls legally potted
  foul: boolean;
  bank: boolean;
  combo: boolean;
  spin: boolean;
  onBreak: boolean;
  run: number;
}
export function recordShot(r: ShotRecord) {
  const s = profile.stats;
  const made = r.potted > 0 && !r.foul;
  if (r.mode === 'practice') {
    if (made) {
      s.practiceBalls += r.potted;
      bump('practice', r.potted);
    }
  } else {
    if (!r.onBreak) {
      s.shots++;
      if (made) s.pots++;
    }
    if (r.foul) s.fouls++;
    if (made) {
      s.balls += r.potted;
      s.bestRun = Math.max(s.bestRun, r.run);
      bump('pots', r.potted);
      if (r.run >= 3 && r.run - r.potted < 3) bump('run3');
      if (r.onBreak) grantFlag('breakpot');
      if (r.potted > 1 && !r.onBreak) grantFlag('double');
    }
  }
  if (made && !r.onBreak) {
    if (r.bank) {
      s.banks++;
      bump('bank');
    }
    if (r.combo) {
      s.combos++;
      bump('combo');
    }
    if (r.spin) {
      s.spinPots++;
      bump('spin');
    }
  }
  settle();
}

export interface MatchRecord {
  mode: Mode;
  game?: GameId;
  won: boolean;
  opponent: string;
  avatar: number;
  difficulty: Difficulty | null;
  reason: string;
  shots: number;
  pots: number;
  bestRun: number;
  fouls: number;
  seconds: number;
  runout: boolean;
  comeback: boolean;
}
const REWARD: Record<Difficulty, { coins: number; xp: number }> = {
  easy: { coins: 40, xp: 40 },
  medium: { coins: 80, xp: 70 },
  hard: { coins: 140, xp: 110 },
  expert: { coins: 220, xp: 170 },
};
export function recordMatch(r: MatchRecord) {
  const s = profile.stats;
  const before = levelOf(profile.xp).level;
  let coins = 0;
  let xp = 0;
  s.playSeconds += r.seconds;
  if (r.mode === 'local') {
    s.localGames++;
    xp = 10;
  } else if (r.difficulty) {
    s.played++;
    const rec = s.byDifficulty[r.difficulty];
    if (r.game === 'pyramid' || r.game === 'blackball') s.byGame[r.game][r.won ? 'won' : 'lost']++;
    if (r.won) {
      s.won++;
      rec.won++;
      s.streak++;
      s.bestStreak = Math.max(s.bestStreak, s.streak);
      ({ coins, xp } = REWARD[r.difficulty]);
      if (r.runout) s.runouts++;
      if (r.fouls === 0) {
        grantFlag('clean');
        bump('clean');
      }
      if (r.comeback) grantFlag('comeback');
      bump('wins');
      if (r.difficulty !== 'easy') bump('midwin');
    } else {
      rec.lost++;
      s.streak = 0;
      coins = r.reason === 'forfeit' ? 0 : 10;
      xp = r.reason === 'forfeit' ? 0 : 15;
    }
  }
  if (r.reason !== 'forfeit') bump('matches');
  profile.coins += coins;
  profile.xp += xp;
  profile.history.unshift({ at: Date.now(), mode: r.mode, game: r.game ?? 'eight', opponent: r.opponent, avatar: r.avatar, difficulty: r.difficulty, won: r.won, reason: r.reason, shots: r.shots, pots: r.pots, bestRun: r.bestRun, seconds: Math.round(r.seconds) });
  profile.history.length = Math.min(profile.history.length, 60);
  const after = levelOf(profile.xp).level;
  if (after > before) notices.push({ kind: 'level', title: `Level ${after}`, text: 'New equipment may be available.' });
  settle();
  return { coins, xp };
}

export function awardTitle(tier: Difficulty) {
  const coins = { easy: 200, medium: 350, hard: 600, expert: 1000 }[tier];
  profile.stats.titles++;
  profile.coins += coins;
  settle();
  return coins;
}

/* ---------- equipment ---------- */
export type ItemStatus = 'equipped' | 'owned' | 'buyable' | 'poor' | 'level' | 'achievement';
export function itemStatus(kind: ItemKind, item: { id: string } & Unlock): ItemStatus {
  if (profile.equipped[kind] === item.id) return 'equipped';
  if (profile.owned[kind].includes(item.id)) return 'owned';
  if (item.achievement) return 'achievement';
  if (item.level && levelOf(profile.xp).level < item.level) return 'level';
  return profile.coins >= (item.coins ?? 0) ? 'buyable' : 'poor';
}
export function buyItem(kind: ItemKind, id: string) {
  const item = CATALOG[kind].find((i) => i.id === id);
  if (!item || itemStatus(kind, item) !== 'buyable') return false;
  profile.coins -= item.coins ?? 0;
  profile.owned[kind].push(id);
  profile.equipped[kind] = id;
  settle();
  return true;
}
export function equipItem(kind: ItemKind, id: string) {
  if (!profile.owned[kind].includes(id)) return false;
  profile.equipped[kind] = id;
  save();
  return true;
}
