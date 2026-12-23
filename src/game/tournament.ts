import { DIFFICULTIES, type Difficulty } from '../ai/ai';
import { shuffle, type Rng } from '../physics/rng';
import type { TournamentPlayer, TournamentState } from '../store/store';

export const OPPONENTS: { name: string; avatar: number }[] = [
  { name: 'Mara Quill', avatar: 2 }, { name: 'Dex Okafor', avatar: 3 }, { name: 'Rohan Sen', avatar: 4 }, { name: 'Ines Duarte', avatar: 5 },
  { name: 'Tommy Brack', avatar: 6 }, { name: 'Yuki Arai', avatar: 7 }, { name: 'Leila Haddad', avatar: 9 }, { name: 'Sam Whitlock', avatar: 10 },
  { name: 'Anika Bose', avatar: 11 }, { name: 'Viktor Lind', avatar: 12 }, { name: 'Carla Reyes', avatar: 13 }, { name: 'Noah Finch', avatar: 14 },
  { name: 'Femi Adeyo', avatar: 15 }, { name: 'Greta Holm', avatar: 1 },
];
export const ROUNDS = ['Quarter-final', 'Semi-final', 'Final'];
const clampTier = (i: number) => DIFFICULTIES[Math.max(0, Math.min(3, i))];

/** Eight-player knockout. Opponents get tougher as the bracket closes in on the final. */
export function createTournament(tier: Difficulty, me: { name: string; avatar: number }, rng: Rng): TournamentState {
  const t = DIFFICULTIES.indexOf(tier);
  const field = shuffle([...OPPONENTS], rng).slice(0, 7);
  // Slot 0 is the player. Slot 1 is the first opponent; the far half holds the strongest players.
  const levels = [t - 1, t - 1, t, t - 1, t, t, t + 1];
  const players: TournamentPlayer[] = [{ ...me, difficulty: null }, ...field.map((p, i) => ({ ...p, difficulty: clampTier(levels[i]) }))];
  return { tier, players, winners: [], round: 0, status: 'live' };
}

/** Player indices contesting each match of a round. */
export function pairings(t: TournamentState, round: number): [number, number][] {
  const line = round === 0 ? t.players.map((_, i) => i) : t.winners[round - 1];
  if (!line) return [];
  const out: [number, number][] = [];
  for (let i = 0; i < line.length; i += 2) out.push([line[i], line[i + 1]]);
  return out;
}

export function nextOpponent(t: TournamentState): TournamentPlayer {
  const [a, b] = pairings(t, t.round)[0];
  return t.players[a === 0 ? b : a];
}

/** Record the player's result and play out the other matches of the round. */
export function advance(t: TournamentState, won: boolean, rng: Rng) {
  const strength = (i: number) => {
    const d = t.players[i].difficulty;
    return d ? 1 + DIFFICULTIES.indexOf(d) * 1.4 : 1;
  };
  t.winners[t.round] = pairings(t, t.round).map(([a, b]) => {
    if (a === 0 || b === 0) return won ? 0 : a === 0 ? b : a;
    return rng() < strength(a) / (strength(a) + strength(b)) ? a : b;
  });
  if (!won) t.status = 'lost';
  else if (t.round === 2) t.status = 'won';
  else t.round++;
}
