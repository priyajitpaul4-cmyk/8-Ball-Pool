export type ItemKind = 'table' | 'cue' | 'balls';

/** How an item is obtained. Everything is earned by playing; nothing costs real money. */
export interface Unlock {
  coins?: number;
  level?: number;
  achievement?: string;
}

interface Item extends Unlock {
  id: string;
  name: string;
  blurb: string;
}

export interface TableSkin extends Item {
  cloth: string;
  wood: [string, string]; // base, grain
  body: [string, string];
  metal: string;
  metalRough: number;
  sight: string;
}

export interface CueSkin extends Item {
  shaft: string;
  butt: [string, string]; // base, grain
  wrap: string;
  accent: string;
  points: boolean;
}

export interface BallSkin extends Item {
  colors: string[]; // 1..8 (stripes reuse 1..7)
  /** Exact colours for balls 1..15, when a game mode needs its own set (blackball). */
  full?: string[];
  /** Draw balls 9..15 solid instead of striped. */
  flat?: boolean;
  white: string;
  cue: string;
  disc: string;
  ink: string;
  ring?: string;
  stripeBase?: string;
  /** One colour per ball, cue ball first, with no stripes. Used by the blackball and pyramid sets. */
  plain?: string[];
  /** Which plain balls carry a number. */
  numbered?: (id: number) => boolean;
}

export const TABLES: TableSkin[] = [
  { id: 'club', name: 'Club Classic', blurb: 'Tournament green on mahogany', cloth: '#0b6b3e', wood: ['#5e2c18', '#2a0f07'], body: ['#4a1f12', '#210b06'], metal: '#c9ced2', metalRough: 0.28, sight: '#f3ead2' },
  { id: 'broadcast', name: 'Broadcast Blue', blurb: 'TV-arena cloth, black ash rails', cloth: '#1d6fa8', wood: ['#26272b', '#101114'], body: ['#1b1c1f', '#0c0d0f'], metal: '#9aa2a8', metalRough: 0.35, sight: '#ffffff', coins: 400 },
  { id: 'lounge', name: 'Velvet Lounge', blurb: 'Burgundy cloth on aged walnut', cloth: '#7d1f32', wood: ['#5a3a22', '#2a180c'], body: ['#3d2616', '#1c1008'], metal: '#b98a3e', metalRough: 0.3, sight: '#e9c987', coins: 700, level: 3 },
  { id: 'olive', name: 'Saloon Oak', blurb: 'Faded olive over honey oak', cloth: '#64742d', wood: ['#a56a32', '#5f3514'], body: ['#7c4b22', '#43240e'], metal: '#2a2623', metalRough: 0.55, sight: '#2b1a0c', coins: 900, level: 4 },
  { id: 'midnight', name: 'Midnight', blurb: 'Charcoal cloth, ebony and brass', cloth: '#3a444d', wood: ['#1d1512', '#080504'], body: ['#15100e', '#070404'], metal: '#cf9d45', metalRough: 0.22, sight: '#e2b867', coins: 1500, level: 6 },
  { id: 'champion', name: "Champion's Table", blurb: 'Win a tournament to unlock', cloth: '#0c6b5d', wood: ['#7a4a1c', '#3a1f08'], body: ['#2a1a0e', '#120a05'], metal: '#e8b74e', metalRough: 0.18, sight: '#ffe2a0', achievement: 'champion' },
];

export const CUES: CueSkin[] = [
  { id: 'house', name: 'House Maple', blurb: 'Straight and honest', shaft: '#e4c690', butt: ['#a86a33', '#5e3414'], wrap: '#23201d', accent: '#efe6d2', points: false },
  { id: 'fourpoint', name: 'Four-Point Rosewood', blurb: 'Hand-spliced points', shaft: '#ead2a2', butt: ['#5b1e16', '#2a0b07'], wrap: '#dcd6c6', accent: '#e9d3a0', points: true, coins: 250 },
  { id: 'carbon', name: 'Carbon Break', blurb: 'Matte composite shaft', shaft: '#2a2d31', butt: ['#17191c', '#0a0b0c'], wrap: '#3b3f45', accent: '#d2493a', points: false, coins: 500, level: 2 },
  { id: 'tide', name: 'Blue Tide', blurb: 'Stained maple with silver rings', shaft: '#e6cf9f', butt: ['#1b4b74', '#0b2338'], wrap: '#11161b', accent: '#cfd8de', points: true, coins: 800, level: 4 },
  { id: 'ivory', name: 'Ivory Inlay', blurb: 'Ebony butt, pale inlays', shaft: '#efdcb4', butt: ['#17110f', '#060404'], wrap: '#efe7d3', accent: '#f6efdd', points: true, coins: 1200, level: 6 },
  { id: 'gold', name: 'Run-Out Gold', blurb: 'Break and run a rack to unlock', shaft: '#f0dcae', butt: ['#8a5a12', '#452a05'], wrap: '#1a1512', accent: '#ffcf5a', points: true, achievement: 'runout' },
];

const CLASSIC = ['#f0b414', '#1746a2', '#cf2a27', '#4d2683', '#e8691b', '#0f6b3f', '#7a1a1d', '#121212'];
export const BALLSETS: BallSkin[] = [
  { id: 'classic', name: 'Classic Phenolic', blurb: 'The set everyone knows', colors: CLASSIC, white: '#f4eedd', cue: '#f6f1e3', disc: '#f8f4e8', ink: '#141414' },
  { id: 'tv', name: 'TV Tournament', blurb: 'High-contrast camera colours', colors: ['#ffc800', '#0d5fd6', '#ee3b2b', '#e889b5', '#ff7a1a', '#13a05a', '#a9713d', '#101010'], white: '#ffffff', cue: '#ffffff', disc: '#ffffff', ink: '#111111', coins: 300 },
  { id: 'heritage', name: 'Heritage', blurb: 'Aged ivory and muted dyes', colors: ['#c99a2e', '#34507a', '#9c3b2d', '#5a3d66', '#b8642f', '#3f6245', '#5e2a24', '#1d1a17'], white: '#e8d9b4', cue: '#ecdfbf', disc: '#efe3c4', ink: '#3a2a18', ring: '#8a6a3a', coins: 600, level: 3 },
  { id: 'eclipse', name: 'Eclipse', blurb: 'Black stripes, inverted numbers', colors: ['#f2b61f', '#2f7be0', '#e2413a', '#8a57d1', '#f0792a', '#22a569', '#b0353f', '#050505'], white: '#17191c', cue: '#f4f1e8', disc: '#17191c', ink: '#f4f1e8', stripeBase: '#17191c', coins: 1000, level: 5 },
  { id: 'centurion', name: 'Centurion', blurb: 'Pot 100 balls to unlock', colors: ['#e3b341', '#2b5d8f', '#b23a48', '#6b4a8c', '#cf7a30', '#2f7f5f', '#7d2e3a', '#141414'], white: '#f7edd2', cue: '#fbf3dc', disc: '#141414', ink: '#e8c063', ring: '#e8c063', achievement: 'pot100' },
];

const seven = (c: string) => Array<string>(7).fill(c);
/** The other games have their own colours, tinted to match the finish of the player's equipped set. */
export function skinFor(set: 'eight' | 'pyramid' | 'blackball', s: BallSkin): BallSkin {
  if (set === 'blackball') return { ...s, plain: [s.cue, ...seven('#c61f22'), '#101010', ...seven('#f2b90c')], numbered: (id) => id === 8, disc: '#f8f4e8', ink: '#141414', ring: undefined };
  if (set === 'pyramid') return { ...s, plain: ['#e2a313', ...Array<string>(15).fill('#f1e8d0')], numbered: (id) => id > 0, disc: '#f1e8d0', ink: '#4a3b28', ring: undefined };
  return s;
}

export const CATALOG = { table: TABLES, cue: CUES, balls: BALLSETS } as const;
export const findItem = (kind: ItemKind, id: string) => (CATALOG[kind] as readonly (TableSkin | CueSkin | BallSkin)[]).find((i) => i.id === id) ?? CATALOG[kind][0];
