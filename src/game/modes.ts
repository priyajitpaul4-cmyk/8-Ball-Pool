import type { Rng } from '../physics/rng';
import type { World } from '../physics/world';
import { rackBalls, rackBlackball, rackPyramid } from '../physics/rack';
import type { BallSkin } from '../store/catalog';
import { groupOf, judge, type Group, type Outcome, type RulesState, type ShotSummary } from './rules';

/**
 * The rule set being played, independent of who is playing it (quick match, the
 * computer or two people on one device). Eight Ball is the default everywhere,
 * so existing configs, saves and tests keep working untouched.
 */
export type GameKind = 'eight' | 'pyramid' | 'blackball' | 'free';
export type PlayStyle = 'quick' | 'ai' | 'local';

export const GAMES: GameKind[] = ['eight', 'pyramid', 'blackball', 'free'];
export const GAME_NAME: Record<GameKind, string> = {
  eight: '8 Ball Pool',
  pyramid: 'Combo Pyramid',
  blackball: 'Blackball',
  free: 'Free Play',
};
export const GAME_TAGLINE: Record<GameKind, string> = {
  eight: 'The classic: solids, stripes and the black ball to win',
  pyramid: 'Every ball is neutral — pot two at once for a bonus point',
  blackball: 'British rules with reds, yellows and re-spotted colours',
  free: 'No clock, no fouls, no pressure — just you and the rack',
};
export const GAME_BLURB: Record<GameKind, string> = {
  eight: 'The world standard: fifteen balls, two groups, and the black eight to take the frame.',
  pyramid: 'A neutral triangle where any ball counts for both players, and combinations pay double.',
  blackball: 'British-style play: seven reds, seven yellows, colours that go back on a foul shot, and the black.',
  free: 'A relaxed solo table with every shot allowed. Pot balls, bank racks and undo anything.',
};
/** Rule bullets shown on the mode's setup screen. */
export const GAME_RULES: Record<GameKind, [string, string][]> = {
  eight: [
    ['The rack', 'Fifteen balls: solids 1–7, stripes 9–15, with the black 8 in the middle of the triangle.'],
    ['Groups', 'Your first pot after the break picks your group. Clear it, then pot the 8 to win.'],
    ['Fouls', 'A scratch, a miss or no rail after contact gives your opponent ball in hand.'],
    ['The 8', 'Pot it early, foul on it, or in the wrong called pocket and you lose the frame.'],
  ],
  pyramid: [
    ['The rack', 'All fifteen balls in a triangle, numbered 1 to 15. Every ball is neutral and counts for both players.'],
    ['The visit', 'Pot any ball to keep shooting. Miss and the turn passes to your opponent.'],
    ['Combos', 'Pot two or more balls in one shot and score a bonus point on top of the balls potted.'],
    ['Fouls', 'Scratch or send nothing to a cushion: the balls are re-spotted and your opponent gets ball in hand.'],
    ['Winning', 'Most points when the table clears wins. Level scores go to whoever potted the last ball.'],
  ],
  blackball: [
    ['The rack', 'Seven reds, seven yellows and the black, racked with the black in the middle of the triangle.'],
    ['Colours', 'The first ball potted after the break picks red or yellow. Pot your colour to shoot again.'],
    ['Their balls', 'Potting a colour that is not yours is not a foul — it goes back on its spot and your visit ends.'],
    ['The black', 'Clear your colour, then pot the black to win. Pot it early or foul on it and the frame is lost.'],
    ['Fouls', 'Scratch, miss the ball on, or no rail after contact: ball in hand to your opponent.'],
  ],
  free: [
    ['The table', 'A full rack of fifteen balls with no groups, no shot clock and no losing.'],
    ['Any ball', 'Pot anything in any order. A scratch just hands the cue ball back to you.'],
    ['Banking racks', 'Clear the table and the next rack sets itself up automatically.'],
    ['Tools', 'Undo any shot, move the cue ball, re-rack or scatter — nothing is off limits.'],
  ],
};
/** Which ways of playing each mode supports. */
export const PLAY_STYLES: Record<GameKind, PlayStyle[]> = {
  eight: ['quick', 'ai', 'local'],
  pyramid: ['quick', 'ai', 'local'],
  blackball: ['quick', 'ai', 'local'],
  free: [],
};
export const PLAY_NAME: Record<PlayStyle, string> = { quick: 'Quick match', ai: 'Versus computer', local: 'Two players' };
export const PLAY_HINT: Record<PlayStyle, string> = {
  quick: 'Straight to the table, an opponent at your level',
  ai: 'Choose from four difficulty levels',
  local: 'Take turns on this device',
};
/** Card artwork, generated with the game and cached by the service worker. */
export const GAME_ART: Record<GameKind, string> = {
  eight: './modes/eight.jpg',
  pyramid: './modes/pyramid.jpg',
  blackball: './modes/blackball.jpg',
  free: './modes/free.jpg',
};

/** Reds and yellows drawn flat, as a British set, whatever ball set the player owns. */
const RED = '#dd2c24';
const YELLOW = '#f3c31c';
const BLACK = '#141414';
export const BLACKBALL_SKIN: BallSkin = {
  id: 'blackball-mode',
  name: 'Blackball',
  blurb: 'Reds, yellows and the black',
  colors: [RED, RED, RED, RED, RED, RED, RED, BLACK],
  full: [RED, RED, RED, RED, RED, RED, RED, BLACK, YELLOW, YELLOW, YELLOW, YELLOW, YELLOW, YELLOW, YELLOW],
  flat: true,
  white: '#f4eedd',
  cue: '#f6f1e3',
  disc: '#f8f4e8',
  ink: '#141414',
};

/** Rack the arrangement each game uses. */
export function rackFor(game: GameKind, w: World, rng: Rng) {
  if (game === 'pyramid') rackPyramid(w, rng);
  else if (game === 'blackball') rackBlackball(w, rng);
  else rackBalls(w, rng);
}

/** The referee for the mode being played. */
export function judgeFor(game: GameKind, s: RulesState, shot: ShotSummary): Outcome {
  if (game === 'pyramid') return judgePyramid(s, shot);
  if (game === 'blackball') return judgeBlackball(s, shot);
  return judge(s, shot);
}

/** What a group is called on the scoreboard: Reds and Yellows under blackball rules. */
export function colourName(game: GameKind, g: Group | null): string {
  if (!g) return '';
  if (game === 'blackball') return g === 'solids' ? 'Reds' : 'Yellows';
  return g;
}

/**
 * British blackball on top of the eight-ball referee: the colours are the same
 * groups, the black decides the frame, but an opponent's ball potted during a
 * legal visit is re-spotted instead of being a foul, and the visit simply ends.
 */
export function judgeBlackball(s: RulesState, shot: ShotSummary): Outcome {
  const o = judge(s, shot);
  const mine = o.groups[s.current];
  if (mine && !o.foul && !o.winner && !o.rerack) {
    const theirs = shot.pocketed
      .map((p) => p.ball)
      .filter((b) => b > 0 && groupOf(b) !== null && groupOf(b) !== mine);
    if (theirs.length) o.respot = theirs;
  }
  return o;
}

/**
 * Combo Pyramid: any ball may be struck first, each pot keeps the visit, two or
 * more balls in one shot earn a bonus point, fouls re-spot what went in, and the
 * frame is decided on points the moment the table is clear.
 */
export function judgePyramid(s: RulesState, shot: ShotSummary): Outcome {
  const me = s.current;
  const opp = (1 - me) as 0 | 1;
  const potted = shot.pocketed.map((p) => p.ball);
  const scratch = potted.includes(0);
  const objects = potted.filter((b) => b > 0);
  const base: Outcome = {
    foul: null,
    next: me,
    groups: [null, null],
    groupsJustSet: false,
    ballInHand: false,
    winner: null,
    reason: 'continue',
    spotEight: false,
    rerack: false,
    scored: 0,
  };

  // Every object ball is legal in pyramid, so only cue-ball contact matters.
  let foul: 'scratch' | 'no-contact' | 'no-rail' | null = null;
  if (scratch) foul = 'scratch';
  else if (shot.firstHit === null) foul = 'no-contact';
  else if (!s.breakShot && !shot.railAfterContact) foul = 'no-rail';

  const scored = objects.length + (objects.length >= 2 ? 1 : 0); // the combo bonus

  if (s.breakShot) {
    if (foul) return { ...base, foul, next: opp, ballInHand: true, reason: 'foul', respot: objects, scored: 0 };
    if (!objects.length && shot.objectRails < 4) return { ...base, next: opp, reason: 'illegal-break', rerack: true };
    return { ...base, next: objects.length ? me : opp, reason: objects.length ? 'continue' : 'miss', scored };
  }

  if (foul) return { ...base, foul, next: opp, ballInHand: true, reason: 'foul', respot: objects, scored: 0 };

  const scores = s.scores ?? [0, 0];
  const left = s.onTable.filter((b) => !objects.includes(b));
  if (!left.length) {
    // Table clear: most points wins, and a tie goes to the player who potted the last ball.
    const mine = scores[me] + scored;
    return { ...base, scored, winner: mine > scores[opp] ? me : mine < scores[opp] ? opp : me, reason: 'pyramid-clear' };
  }
  if (objects.length) return { ...base, scored, reason: 'continue' };
  return { ...base, next: opp, reason: 'miss', scored: 0 };
}
