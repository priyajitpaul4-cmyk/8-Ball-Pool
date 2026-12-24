import type { Difficulty } from '../ai/ai';
import type { GameId } from '../game/variants';
import type { ItemKind } from './catalog';

export type Mode = 'practice' | 'ai' | 'quick' | 'local' | 'tournament';
export type CameraMode = 'angled' | 'cue' | 'top';
export type Action = 'aimLeft' | 'aimRight' | 'powerUp' | 'powerDown' | 'shoot' | 'fine' | 'spinUp' | 'spinDown' | 'spinLeft' | 'spinRight' | 'spinReset' | 'camera' | 'pause';

export const DEFAULT_KEYS: Record<Action, string> = {
  aimLeft: 'ArrowLeft',
  aimRight: 'ArrowRight',
  powerUp: 'ArrowUp',
  powerDown: 'ArrowDown',
  shoot: 'Space',
  fine: 'ShiftLeft',
  spinUp: 'KeyW',
  spinDown: 'KeyS',
  spinLeft: 'KeyA',
  spinRight: 'KeyD',
  spinReset: 'KeyX',
  camera: 'KeyC',
  pause: 'Escape',
};

export interface Settings {
  sound: number;
  music: number;
  vibration: boolean;
  quality: 'auto' | 'low' | 'medium' | 'high';
  guide: 'full' | 'short' | 'off';
  highlight: boolean;
  aimSpeed: number;
  powerSide: 'left' | 'right';
  release: 'release' | 'button';
  callEight: boolean;
  shotClock: 0 | 30 | 60;
  camera: CameraMode;
  fullscreen: boolean;
  keys: Record<Action, string>;
}

export interface Stats {
  played: number;
  won: number;
  streak: number;
  bestStreak: number;
  shots: number;
  pots: number;
  balls: number;
  fouls: number;
  bestRun: number;
  runouts: number;
  banks: number;
  combos: number;
  spinPots: number;
  tournaments: number;
  titles: number;
  practiceBalls: number;
  localGames: number;
  playSeconds: number;
  byDifficulty: Record<Difficulty, { won: number; lost: number }>;
  /** Matches against the computer in the other games. Everything else in the totals was 8-ball. */
  byGame: Record<'pyramid' | 'blackball', { won: number; lost: number }>;
}

export interface HistoryEntry {
  at: number;
  mode: Mode;
  /** Missing on matches saved before the other games were added: those were 8-ball. */
  game?: GameId;
  opponent: string;
  avatar: number;
  difficulty: Difficulty | null;
  won: boolean;
  reason: string;
  shots: number;
  pots: number;
  bestRun: number;
  seconds: number;
}

export interface TournamentPlayer {
  name: string;
  avatar: number;
  difficulty: Difficulty | null; // null = the human
}
export interface TournamentState {
  tier: Difficulty;
  players: TournamentPlayer[]; // 8, in bracket order
  /** winners[round][match] = index into players */
  winners: number[][];
  round: number;
  status: 'live' | 'won' | 'lost';
}

export interface DailyState {
  date: string;
  progress: number[];
  claimed: boolean[];
}

export interface Profile {
  version: 1;
  name: string;
  avatar: number;
  coins: number;
  xp: number;
  stats: Stats;
  history: HistoryEntry[];
  achievements: Record<string, number>;
  daily: DailyState;
  owned: Record<ItemKind, string[]>;
  equipped: Record<ItemKind, string>;
  settings: Settings;
  tournament: TournamentState | null;
  seenHelp: boolean;
  /** Games whose rules have been shown once. */
  seenGames: string[];
  lastLocalName: string;
}

const KEY = 'eight-ball-pool';

export function freshProfile(): Profile {
  return {
    version: 1,
    name: 'Player 1',
    avatar: 1,
    coins: 100,
    xp: 0,
    stats: {
      played: 0, won: 0, streak: 0, bestStreak: 0, shots: 0, pots: 0, balls: 0, fouls: 0, bestRun: 0, runouts: 0, banks: 0,
      combos: 0, spinPots: 0, tournaments: 0, titles: 0, practiceBalls: 0, localGames: 0, playSeconds: 0,
      byDifficulty: { easy: { won: 0, lost: 0 }, medium: { won: 0, lost: 0 }, hard: { won: 0, lost: 0 }, expert: { won: 0, lost: 0 } },
      byGame: { pyramid: { won: 0, lost: 0 }, blackball: { won: 0, lost: 0 } },
    },
    history: [],
    achievements: {},
    daily: { date: '', progress: [0, 0, 0], claimed: [false, false, false] },
    owned: { table: ['club'], cue: ['house'], balls: ['classic'] },
    equipped: { table: 'club', cue: 'house', balls: 'classic' },
    settings: {
      sound: 0.8, music: 0.35, vibration: true, quality: 'auto', guide: 'full', highlight: true, aimSpeed: 1,
      powerSide: 'right', release: 'release', callEight: false, shotClock: 0, camera: 'angled', fullscreen: true, keys: { ...DEFAULT_KEYS },
    },
    tournament: null,
    seenHelp: false,
    seenGames: [],
    lastLocalName: 'Player 2',
  };
}

/** Overlay saved data on defaults, dropping anything whose type no longer matches. */
export function merge<T>(base: T, saved: unknown): T {
  if (saved === undefined || saved === null) return base;
  if (Array.isArray(base)) return (Array.isArray(saved) ? saved : base) as T;
  if (base !== null && typeof base === 'object') {
    if (typeof saved !== 'object') return base;
    const out = { ...(base as Record<string, unknown>) };
    const src = saved as Record<string, unknown>;
    for (const k of Object.keys(src)) out[k] = k in out ? merge(out[k], src[k]) : src[k];
    return out as T;
  }
  if (base === null) return saved as T;
  return (typeof saved === typeof base ? saved : base) as T;
}

type Listener = () => void;
const listeners = new Set<Listener>();
let storageOk = true;

function load(): Profile {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return merge(freshProfile(), JSON.parse(raw));
  } catch {
    storageOk = false;
  }
  return freshProfile();
}

export const profile: Profile = typeof localStorage === 'undefined' ? freshProfile() : load();

/** Persist and notify. Call after mutating `profile`. */
export function save() {
  if (storageOk) {
    try {
      localStorage.setItem(KEY, JSON.stringify(profile));
    } catch {
      /* Private mode or full storage: keep playing with in-memory progress. */
    }
  }
  for (const l of listeners) l();
}

export function onChange(l: Listener) {
  listeners.add(l);
  return () => void listeners.delete(l);
}

export function resetProfile() {
  Object.assign(profile, freshProfile());
  save();
}
