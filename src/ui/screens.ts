import { DIFFICULTIES, type Difficulty } from '../ai/ai';
import { audio } from '../audio/audio';
import type { MatchConfig, PlayerInfo } from '../game/match';
import { GAME_NAME, GAMES, type GameId, type Layout } from '../game/variants';
import { createTournament, nextOpponent, OPPONENTS, pairings, ROUNDS } from '../game/tournament';
import { CATALOG, type BallSkin, type CueSkin, type ItemKind, type TableSkin } from '../store/catalog';
import { ACHIEVEMENTS, buyItem, claimDaily, equipItem, itemStatus, levelOf, today } from '../store/progress';
import { DEFAULT_KEYS, profile, resetProfile, save, type Action, type Settings } from '../store/store';
import { ball, button, coins, h, icon, iconButton, modal, segmented } from './dom';

export type Route = 'home' | 'games' | 'versus' | 'local' | 'tournament' | 'daily' | 'gear' | 'awards' | 'stats' | 'settings' | 'profile';

/** What screens may ask of the application. */
export interface Shell {
  go(r: Route): void;
  start(c: MatchConfig): void;
  overlay(el: HTMLElement | null): void;
  preview(kind: ItemKind, id: string | null): void;
  applySettings(): void;
  toggleFullscreen(): void;
  canInstall(): boolean;
  install(): void;
  help(game?: GameId): void;
}

export const TIER: Record<Difficulty, { name: string; text: string }> = {
  easy: { name: 'Easy', text: 'Misses often and never plans ahead' },
  medium: { name: 'Medium', text: 'Pots the open balls, struggles from distance' },
  hard: { name: 'Hard', text: 'Uses spin, plays position and hides the cue ball' },
  expert: { name: 'Expert', text: 'Rarely misses. A mistake can cost you the frame' },
};
export const MODE_NAME = { practice: 'Practice', ai: 'Versus computer', quick: 'Quick match', local: 'Two players', tournament: 'Tournament' };

const me = (): PlayerInfo => ({ name: profile.name, avatar: profile.avatar, ai: null });
const rules = () => ({ callEight: profile.settings.callEight, shotClock: profile.settings.shotClock });
const pickOpponent = () => OPPONENTS[Math.floor(Math.random() * OPPONENTS.length)];

/** The game chosen on the Game modes screen, used by the opponent screens that follow it. */
let picked: GameId = 'eight';
let viaGames = false;
let freeLayout: Layout = 'eight';
/** Where Back leads from a screen. */
export const backOf = (r: Route): Route => (viaGames && (r === 'versus' || r === 'local') ? 'games' : 'home');

export function quickMatch(game: GameId = 'eight'): MatchConfig {
  // Matched to form: difficulty follows the player's level and current streak.
  const { level } = levelOf(profile.xp);
  const i = Math.max(0, Math.min(3, Math.floor((level - 1) / 3) + (profile.stats.streak >= 3 ? 1 : 0)));
  return { mode: 'quick', game, players: [me(), { ...pickOpponent(), ai: DIFFICULTIES[i] }], title: TIER[DIFFICULTIES[i]].name, ...rules() };
}

export function render(route: Route, app: Shell): HTMLElement {
  return { home, games, versus, local, tournament, daily, gear, awards, stats, settings, profile: profileScreen }[route](app);
}

/* ---------- shared pieces ---------- */
function sheet(app: Shell, title: string, cls: string, ...body: (HTMLElement | null)[]) {
  const back: Route = viaGames && (title === 'Versus computer' || title === 'Two players') ? 'games' : 'home';
  return h('section', { class: `sheet ${cls}`, 'aria-label': title },
    h('header', { class: 'sheet-head' }, iconButton('back', back === 'home' ? 'Back to menu' : 'Back to game modes', () => app.go(back)), h('h1', {}, title), coins(profile.coins)),
    h('div', { class: 'sheet-body' }, body));
}
const bar = (v: number, max: number) => h('div', { class: 'bar' }, h('i', { style: { width: `${Math.min(100, (v / max) * 100)}%` } }));
function avatarPicker(value: number, set: (n: number) => void) {
  const row = h('div', { class: 'avatars', role: 'radiogroup', 'aria-label': 'Avatar' });
  for (let i = 1; i <= 15; i++) {
    const b = button(ball(i), () => {
      row.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', 'false'));
      b.setAttribute('aria-checked', 'true');
      set(i);
    }, 'avatar-opt', { role: 'radio', 'aria-checked': i === value, 'aria-label': `Ball ${i}` });
    row.append(b);
  }
  return row;
}
function nameInput(value: string, set: (s: string) => void, label: string) {
  return h('label', { class: 'field' }, h('span', {}, label), h('input', { type: 'text', maxlength: 14, value, autocomplete: 'off', spellcheck: 'false', onchange: (e: Event) => {
    const el = e.target as HTMLInputElement;
    const v = el.value.trim().slice(0, 14);
    if (v) set(v);
    else el.value = value;
  } }));
}

/* ---------- home ---------- */
function home(app: Shell) {
  viaGames = false;
  picked = 'eight';
  const lv = levelOf(profile.xp);
  const ready = today().filter((t) => t.done && !t.claimed).length;
  const doneN = today().filter((t) => t.done).length;
  const t = profile.tournament;
  const mode = (title: string, text: string, go: () => void) => button([h('b', {}, title), h('span', {}, text)], go, 'mode');
  const nav = (ic: string, label: string, r: Route, badge?: string | number | false) => button([icon(ic), h('span', {}, label), badge ? h('em', {}, badge) : null], () => app.go(r), 'nav');
  return h('section', { class: 'home' },
    h('header', { class: 'home-head' },
      h('button', { type: 'button', class: 'chip', onclick: () => { audio.unlock(); audio.click(); app.go('profile'); } }, ball(profile.avatar), h('span', { class: 'chip-text' }, h('b', {}, profile.name), h('span', {}, `Level ${lv.level}`), bar(lv.into, lv.need))),
      coins(profile.coins),
      h('span', { class: 'grow' }),
      app.canInstall() ? button([icon('install'), h('span', {}, 'Install')], () => app.install(), 'ghost') : null,
      document.fullscreenEnabled ? iconButton('expand', 'Full screen', () => app.toggleFullscreen()) : null,
      iconButton('gear', 'Settings', () => app.go('settings')),
    ),
    h('div', { class: 'home-main' },
      h('h1', { class: 'logo', 'aria-label': '8 Ball Pool' }, h('span', { class: 'logo-8' }, h('i', {}, '8')), h('span', { class: 'logo-t' }, h('span', {}, 'Ball'), h('span', {}, 'Pool'))),
      h('div', { class: 'modes' },
        button([h('b', {}, 'Quick match'), h('span', {}, 'Straight to the table, opponent at your level')], () => app.start(quickMatch()), 'mode primary'),
        mode('Game modes', 'Pyramid, Blackball, Free Play and more', () => app.go('games')),
        mode('Versus computer', 'Choose from four levels', () => app.go('versus')),
        mode('Two players', 'Take turns on this device', () => app.go('local')),
        mode('Tournament', t?.status === 'live' ? `In progress: ${ROUNDS[t.round].toLowerCase()}` : 'Eight players, three rounds', () => app.go('tournament')),
        mode('Practice', 'No opponent, no rules, undo any shot', () => app.start({ mode: 'practice', players: [me()], callEight: false, shotClock: 0 })),
      ),
    ),
    h('nav', { class: 'home-nav' }, nav('calendar', 'Daily', 'daily', ready ? ready : doneN < 3 && `${doneN}/3`), nav('cue', 'Equipment', 'gear'), nav('trophy', 'Achievements', 'awards'), nav('chart', 'Stats', 'stats'), button([icon('help'), h('span', {}, 'How to play')], () => app.help(), 'nav')),
  );
}

/* ---------- game modes ---------- */
const GAME_INFO: Record<GameId, { title: string; text: string; facts: string }> = {
  eight: { title: '8 Ball Pool', text: 'Solids against stripes. Clear your seven, then sink the black 8 to win.', facts: '7 solids, 7 stripes, the 8' },
  pyramid: { title: 'Combo Pyramid', text: 'Fifteen white balls and one gold. Every ball scores, even the cue ball off another.', facts: 'First to 8 points' },
  blackball: { title: 'Blackball', text: 'The British pub game. Reds against yellows, and a foul hands over a free shot.', facts: '7 reds, 7 yellows, 1 black' },
  free: { title: 'Free Play', text: 'No opponent, no fouls, no clock. Pick your balls and arrange them as you like.', facts: 'Undo any shot' },
};
/** How each game can be played, shown as chips under its card. */
const GAME_TAGS: Record<GameId, string[]> = {
  eight: ['Quick match', 'Versus computer', 'Two players'],
  pyramid: ['Quick match', 'Versus computer', 'Two players'],
  blackball: ['Quick match', 'Versus computer', 'Two players'],
  free: ['Solo practice', 'Four layouts'],
};
function games(app: Shell) {
  viaGames = true;
  const cards = h('div', { class: 'games', role: 'radiogroup', 'aria-label': 'Game' });
  const foot = h('div', { class: 'games-foot' });
  const show = () => {
    const i = GAME_INFO[picked];
    cards.querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-checked', String(GAMES[k] === picked)));
    foot.replaceChildren(
      h('div', { class: 'games-pick' }, h('h2', {}, i.title), button('Rules', () => app.help(picked), 'ghost', { 'aria-label': `${i.title} rules` })),
      h('div', { class: 'games-play' }, picked === 'free' ? [
        segmented<Layout>('Balls', [['eight', '8-ball'], ['pyramid', 'Pyramid'], ['blackball', 'Blackball'], ['scatter', 'Scattered']], freeLayout, (v) => (freeLayout = v)),
        button('Start Free Play', () => app.start({ mode: 'practice', game: 'free', layout: freeLayout, players: [me()], callEight: false, shotClock: 0 }), 'primary'),
      ] : [
        button('Quick match', () => app.start(quickMatch(picked)), 'primary'),
        button('Versus computer', () => app.go('versus')),
        button('Two players', () => app.go('local')),
      ]),
    );
  };
  for (const g of GAMES) {
    const i = GAME_INFO[g];
    const played = profile.history.filter((m) => (m.game ?? 'eight') === g);
    const won = played.filter((m) => m.won).length;
    cards.append(button([
      h('img', { src: `./games/${g}.jpg`, alt: '', width: 720, height: 720, draggable: 'false' }),
      h('span', { class: 'game-text' }, h('b', {}, i.title), h('span', {}, i.text), h('em', {}, i.facts),
        h('span', { class: 'mode-tags' }, GAME_TAGS[g].map((t) => h('i', {}, t))),
        played.length ? h('span', { class: 'muted' }, `${played.length} played · ${won} won`) : null),
    ], () => { picked = g; show(); }, 'game', { role: 'radio' }));
  }
  show();
  return h('section', { class: 'sheet games-sheet', 'aria-label': 'Game modes' },
    h('header', { class: 'sheet-head' }, iconButton('back', 'Back to menu', () => app.go('home')), h('h1', {}, 'Game modes'), coins(profile.coins)),
    h('div', { class: 'sheet-body' }, cards),
    foot);
}

/* ---------- mode setup ---------- */
function versus(app: Shell) {
  const opp = pickOpponent();
  return sheet(app, 'Versus computer', 'narrow',
    h('p', { class: 'lead' }, `${viaGames ? `${GAME_INFO[picked].title}. ` : ''}Pick an opponent. Tougher players pay more coins and experience.`),
    h('div', { class: 'tiers' }, DIFFICULTIES.map((d, i) => {
      const r = profile.stats.byDifficulty[d];
      return button([h('span', { class: 'pips' }, [0, 1, 2, 3].map((k) => h('i', { class: k <= i ? 'on' : '' }))), h('span', { class: 'tier-text' }, h('b', {}, TIER[d].name), h('span', {}, TIER[d].text)), h('span', { class: 'record' }, r.won + r.lost ? `${r.won} won, ${r.lost} lost` : 'Not played')],
        () => app.start({ mode: 'ai', game: picked, players: [me(), { ...opp, ai: d }], title: TIER[d].name, ...rules() }), 'tier');
    })),
  );
}

function local(app: Shell) {
  let name = profile.lastLocalName;
  let avatar = profile.avatar === 10 ? 11 : 10;
  return sheet(app, 'Two players', 'narrow',
    h('p', { class: 'lead' }, `${viaGames ? `${GAME_INFO[picked].title}. ` : ''}${profile.name} plays someone sitting next to them. The break is decided at random.`),
    nameInput(name, (v) => (name = v), 'Second player'),
    avatarPicker(avatar, (n) => (avatar = n)),
    button('Start match', () => {
      profile.lastLocalName = name;
      save();
      app.start({ mode: 'local', game: picked, players: [me(), { name, avatar, ai: null }], ...rules() });
    }, 'primary wide'),
  );
}

function tournament(app: Shell) {
  const t = profile.tournament;
  if (!t) {
    return sheet(app, 'Tournament', 'narrow',
      h('p', { class: 'lead' }, 'Eight players, single elimination. Win three matches in a row to take the title. Progress is saved between rounds.'),
      h('div', { class: 'tiers' }, DIFFICULTIES.map((d, i) => button([
        h('span', { class: 'pips' }, [0, 1, 2, 3].map((k) => h('i', { class: k <= i ? 'on' : '' }))),
        h('span', { class: 'tier-text' }, h('b', {}, `${TIER[d].name} Cup`), h('span', {}, ['A gentle field for a first run', 'Steady players all the way through', 'Hard players, an Expert in the final', 'The toughest field there is'][i])),
        h('span', { class: 'record' }, `${[200, 350, 600, 1000][i]} coins`)],
        () => {
          profile.tournament = createTournament(d, { name: profile.name, avatar: profile.avatar }, Math.random);
          profile.stats.tournaments++;
          save();
          app.go('tournament');
        }, 'tier'))),
    );
  }
  const live = t.status === 'live';
  const row = (i: number | undefined, won: boolean | null) => h('div', { class: `seat ${won === false ? 'out' : ''} ${i === 0 ? 'you' : ''}` },
    i === undefined ? h('span', { class: 'tbd' }, 'To be decided') : [ball(t.players[i].avatar), h('b', {}, t.players[i].name), won ? icon('check') : null]);
  const col = (r: number) => h('div', { class: 'round' }, h('h2', {}, ROUNDS[r]), h('div', { class: 'ties' }, Array.from({ length: 4 >> r }, (_, k) => {
    const pair = pairings(t, r)[k];
    const w = t.winners[r]?.[k];
    return h('div', { class: `tie ${live && r === t.round && k === 0 ? 'now' : ''}` }, row(pair?.[0], w === undefined ? null : w === pair[0]), row(pair?.[1], w === undefined ? null : w === pair[1]));
  })));
  const opp = live ? nextOpponent(t) : null;
  const abandon = () => app.overlay(modal('Leave this tournament?', 'Your place in the bracket will be lost.', [
    button('Keep playing', () => app.overlay(null), 'primary'),
    button('Leave tournament', () => { profile.tournament = null; save(); app.overlay(null); app.go('tournament'); }, 'danger'),
  ], () => app.overlay(null)));
  return sheet(app, `${TIER[t.tier].name} Cup`, 'wide-sheet',
    h('div', { class: 'bracket' }, col(0), col(1), col(2)),
    h('div', { class: 'sheet-foot' },
      live
        ? [h('p', {}, h('b', {}, ROUNDS[t.round]), ` against ${opp!.name}, ${TIER[opp!.difficulty!].name}`), button('Leave', abandon, 'ghost'), button(`Play ${ROUNDS[t.round].toLowerCase()}`, () => app.start({ mode: 'tournament', players: [me(), { name: opp!.name, avatar: opp!.avatar, ai: opp!.difficulty }], title: ROUNDS[t.round], ...rules() }), 'primary')]
        : [h('p', {}, t.status === 'won' ? 'You won the title.' : `You went out in the ${ROUNDS[t.round].toLowerCase()}.`), button('New tournament', () => { profile.tournament = null; save(); app.go('tournament'); }, 'primary')]),
  );
}

/* ---------- daily ---------- */
function daily(app: Shell) {
  const midnight = new Date();
  midnight.setHours(24, 0, 0, 0);
  const left = midnight.getTime() - Date.now();
  return sheet(app, 'Daily challenges', 'narrow',
    h('p', { class: 'lead' }, `Three new challenges every day. Next set in ${Math.floor(left / 3.6e6)} h ${Math.floor((left % 3.6e6) / 6e4)} min.`),
    h('ul', { class: 'cards' }, today().map((t, i) => h('li', { class: `card ${t.claimed ? 'dim' : ''}` },
      h('div', { class: 'card-main' }, h('b', {}, t.text), bar(t.progress, t.goal), h('span', { class: 'muted' }, `${t.progress} of ${t.goal}`)),
      t.claimed ? h('span', { class: 'state' }, icon('check'), 'Collected') : t.done ? button(`Collect ${t.coins}`, () => { claimDaily(i); audio.good(); app.go('daily'); }, 'primary') : h('span', { class: 'state' }, coins(t.coins))))),
  );
}

/* ---------- equipment ---------- */
let gearTab: ItemKind = 'table';
let gearPick: string | null = null;
function gear(app: Shell) {
  const list = CATALOG[gearTab] as readonly (TableSkin | CueSkin | BallSkin)[];
  const pick = list.find((i) => i.id === gearPick) ?? list.find((i) => i.id === profile.equipped[gearTab])!;
  app.preview(gearTab, pick.id);
  const again = () => app.go('gear');
  const swatch = (i: TableSkin | CueSkin | BallSkin) =>
    'cloth' in i ? h('span', { class: 'swatch table', style: { background: i.cloth, 'border-color': i.wood[0] } })
      : 'shaft' in i ? h('span', { class: 'swatch cue', style: { background: `linear-gradient(90deg, ${i.shaft} 0 45%, ${i.accent} 45% 48%, ${i.butt[0]} 48% 68%, ${i.wrap} 68% 90%, ${i.butt[1]} 90%)` } })
        : h('span', { class: 'swatch set' }, [0, 1, 2, 7].map((k) => h('i', { style: { background: i.colors[k] } })));
  const st = itemStatus(gearTab, pick);
  const need = pick.achievement ? ACHIEVEMENTS.find((a) => a.id === pick.achievement)!.name : '';
  const action =
    st === 'equipped' ? button('In use', () => {}, 'wide', { disabled: true })
      : st === 'owned' ? button('Use this', () => { equipItem(gearTab, pick.id); again(); }, 'primary wide')
        : st === 'buyable' ? button([`Unlock for `, coins(pick.coins!)], () => { if (buyItem(gearTab, pick.id)) audio.good(); again(); }, 'primary wide')
          : button(st === 'poor' ? `Costs ${pick.coins} coins. You need ${pick.coins! - profile.coins} more` : st === 'level' ? `Unlocks at level ${pick.level}` : `Earn the "${need}" achievement`, () => {}, 'wide', { disabled: true });
  const label = { equipped: 'In use', owned: 'Owned' } as Record<string, string>;
  return sheet(app, 'Equipment', 'gear',
    segmented<ItemKind>('Equipment type', [['table', 'Tables'], ['cue', 'Cues'], ['balls', 'Balls']], gearTab, (v) => { gearTab = v; gearPick = null; app.preview(v, null); again(); }),
    h('div', { class: 'items' }, list.map((i) => {
      const s = itemStatus(gearTab, i);
      return button([swatch(i), h('span', { class: 'item-text' }, h('b', {}, i.name), h('span', {}, i.blurb)), h('span', { class: 'item-state' }, s === 'equipped' || s === 'owned' ? label[s] : [s === 'level' || s === 'achievement' ? icon('lock') : null, s === 'level' ? `Level ${i.level}` : s === 'achievement' ? '' : coins(i.coins!)])],
        () => { gearPick = i.id; again(); }, `item ${i.id === pick.id ? 'sel' : ''}`, { 'aria-pressed': i.id === pick.id });
    })),
    h('div', { class: 'gear-foot' }, action, h('p', { class: 'muted' }, 'Equipment is cosmetic. Every cue plays the same.')),
  );
}

/* ---------- achievements ---------- */
function awards(app: Shell) {
  const got = ACHIEVEMENTS.filter((a) => profile.achievements[a.id]).length;
  const sorted = [...ACHIEVEMENTS].sort((a, b) => Number(!!profile.achievements[b.id]) - Number(!!profile.achievements[a.id]));
  return sheet(app, 'Achievements', 'wide-sheet',
    h('p', { class: 'lead' }, `${got} of ${ACHIEVEMENTS.length} earned`),
    h('ul', { class: 'cards grid' }, sorted.map((a) => {
      const done = !!profile.achievements[a.id];
      const v = Math.min(a.goal, a.value(profile));
      return h('li', { class: `card award ${done ? 'done' : ''}` }, h('span', { class: 'medal' }, icon(done ? 'trophy' : 'lock')), h('div', { class: 'card-main' }, h('b', {}, a.name), h('span', { class: 'muted' }, a.text), !done && a.goal > 1 ? [bar(v, a.goal), h('span', { class: 'muted' }, `${v} of ${a.goal}`)] : null), coins(a.coins));
    })),
  );
}

/* ---------- stats ---------- */
function stats(app: Shell) {
  const s = profile.stats;
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
  const tile = (v: string | number, l: string) => h('div', { class: 'tile' }, h('b', {}, v), h('span', {}, l));
  const time = s.playSeconds < 3600 ? `${Math.round(s.playSeconds / 60)} min` : `${(s.playSeconds / 3600).toFixed(1)} h`;
  const ago = (t: number) => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(t);
  return sheet(app, 'Statistics', 'wide-sheet',
    h('div', { class: 'tiles' }, tile(s.played, 'Matches'), tile(s.won, 'Won'), tile(pct(s.won, s.played), 'Win rate'), tile(pct(s.pots, s.shots), 'Shots potted'), tile(s.balls, 'Balls potted'), tile(s.bestRun, 'Best run'), tile(s.bestStreak, 'Best win streak'), tile(s.runouts, 'Break and runs'), tile(s.banks, 'Bank shots'), tile(s.fouls, 'Fouls'), tile(s.titles, 'Titles'), tile(time, 'Time played')),
    h('h2', {}, 'By opponent'),
    h('table', { class: 'data' }, h('thead', {}, h('tr', {}, ['Level', 'Won', 'Lost', 'Win rate'].map((x) => h('th', {}, x)))), h('tbody', {}, DIFFICULTIES.map((d) => { const r = s.byDifficulty[d]; return h('tr', {}, h('td', {}, TIER[d].name), h('td', {}, r.won), h('td', {}, r.lost), h('td', {}, pct(r.won, r.won + r.lost))); }))),
    h('h2', {}, 'By game'),
    h('table', { class: 'data' }, h('thead', {}, h('tr', {}, ['Game', 'Won', 'Lost', 'Win rate'].map((x) => h('th', {}, x)))), h('tbody', {}, (['eight', 'pyramid', 'blackball'] as const).map((g) => {
      const { pyramid: a, blackball: b } = s.byGame;
      const r = g === 'eight' ? { won: s.won - a.won - b.won, lost: s.played - s.won - a.lost - b.lost } : s.byGame[g];
      return h('tr', {}, h('td', {}, GAME_NAME[g]), h('td', {}, r.won), h('td', {}, r.lost), h('td', {}, pct(r.won, r.won + r.lost)));
    }))),
    h('h2', {}, 'Match history'),
    profile.history.length
      ? h('ul', { class: 'history' }, profile.history.map((m) => h('li', {}, h('span', { class: `res ${m.won ? 'w' : 'l'}` }, m.mode === 'local' ? (m.won ? 'P1' : 'P2') : m.won ? 'Won' : 'Lost'), ball(m.avatar), h('span', { class: 'hist-main' }, h('b', {}, m.opponent), h('span', { class: 'muted' }, `${m.game && m.game !== 'eight' ? `${GAME_NAME[m.game]}, ` : ''}${MODE_NAME[m.mode]}${m.difficulty ? `, ${TIER[m.difficulty].name}` : ''}${m.reason === 'forfeit' ? ', conceded' : ''}`)), h('span', { class: 'hist-num' }, `${m.pots}/${m.shots} potted`), h('span', { class: 'hist-num' }, ago(m.at)))))
      : h('p', { class: 'empty' }, 'No matches yet. Play a quick match and it will show up here.'),
  );
}

/* ---------- profile ---------- */
function profileScreen(app: Shell) {
  const lv = levelOf(profile.xp);
  return sheet(app, 'Your profile', 'narrow',
    h('div', { class: 'profile-top' }, ball(profile.avatar, 'big'), h('div', {}, h('b', {}, `Level ${lv.level}`), bar(lv.into, lv.need), h('span', { class: 'muted' }, `${lv.need - lv.into} experience to level ${lv.level + 1}`))),
    nameInput(profile.name, (v) => { profile.name = v; save(); }, 'Name'),
    h('h2', {}, 'Avatar'),
    avatarPicker(profile.avatar, (n) => { profile.avatar = n; save(); app.go('profile'); }),
  );
}

/* ---------- settings ---------- */
const KEY_LABEL: Record<Action, string> = {
  aimLeft: 'Aim left', aimRight: 'Aim right', fine: 'Hold for fine aim', powerUp: 'More power', powerDown: 'Less power', shoot: 'Shoot', spinUp: 'Top spin', spinDown: 'Back spin', spinLeft: 'Left spin', spinRight: 'Right spin', spinReset: 'Centre spin', camera: 'Change view', pause: 'Pause',
};
const keyName = (c: string) => c.replace(/^Key|^Digit/, '').replace(/^Arrow(.*)/, '$1 arrow').replace('ShiftLeft', 'Left shift').replace('ShiftRight', 'Right shift').replace(/([a-z])([A-Z])/g, '$1 $2');

export function settingsBody(app: Shell, inGame = false): HTMLElement[] {
  const s = profile.settings;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => { s[k] = v; save(); app.applySettings(); };
  const row = (label: string, note: string, ctl: HTMLElement) => h('div', { class: 'setting' }, h('div', {}, h('b', {}, label), note ? h('span', { class: 'muted' }, note) : null), ctl);
  const range = (k: 'sound' | 'music' | 'aimSpeed', min: number, max: number, label: string) => h('input', { type: 'range', min, max, step: 0.05, value: String(s[k]), 'aria-label': label, oninput: (e: Event) => { audio.unlock(); set(k, Number((e.target as HTMLInputElement).value)); }, onchange: () => k === 'sound' && audio.hit(3) });
  const toggle = (k: 'vibration' | 'highlight' | 'callEight' | 'fullscreen', label: string) => {
    const b = button(h('i'), () => { set(k, !s[k]); b.setAttribute('aria-checked', String(s[k])); }, 'toggle', { role: 'switch', 'aria-checked': s[k], 'aria-label': label });
    return b;
  };
  const coarse = matchMedia('(pointer: coarse)').matches;
  const out: (HTMLElement | null)[] = [
    h('h2', {}, 'Sound'),
    row('Effects', '', range('sound', 0, 1, 'Effects volume')),
    row('Music', '', range('music', 0, 1, 'Music volume')),
    'vibrate' in navigator && coarse ? row('Vibration', 'Pulse on the strike and when balls drop', toggle('vibration', 'Vibration')) : null,
    h('h2', {}, 'Controls'),
    row('Aim speed', 'How far the cue turns for each drag', range('aimSpeed', 0.4, 2, 'Aim speed')),
    row('Power slider', 'Choose the side for your stronger thumb', segmented('Power slider side', [['left', 'Left'], ['right', 'Right']], s.powerSide, (v) => set('powerSide', v))),
    row('Shoot', 'On release, or set the power and press Shoot', segmented('Shoot', [['release', 'On release'], ['button', 'Button']], s.release, (v) => set('release', v))),
    h('h2', {}, 'Table'),
    row('Aiming guide', 'Full also shows the first cushion and the cue ball after contact', segmented('Aiming guide', [['full', 'Full'], ['short', 'Short'], ['off', 'Off']], s.guide, (v) => set('guide', v))),
    row('Highlight my balls', 'Ring the balls you can play', toggle('highlight', 'Highlight my balls')),
    row('Graphics', 'Auto lowers detail if the game runs slowly', segmented('Graphics', [['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']], s.quality, (v) => set('quality', v))),
    document.fullscreenEnabled && coarse ? row('Full screen when playing', '', toggle('fullscreen', 'Full screen when playing')) : null,
  ];
  if (!inGame) {
    out.push(
      h('h2', {}, 'Rules'),
      row('Call the 8-ball', 'Name the pocket before the winning shot', toggle('callEight', 'Call the 8-ball')),
      row('Shot clock', 'Running out is a foul', segmented('Shot clock', [[0, 'Off'], [60, '60 s'], [30, '30 s']], s.shotClock, (v) => set('shotClock', v))),
      h('h2', {}, 'Keyboard'),
      h('div', { class: 'keys' }, (Object.keys(DEFAULT_KEYS) as Action[]).map((a) => {
        const b = button(keyName(s.keys[a]), () => {
          b.textContent = 'Press a key';
          b.classList.add('listening');
          const grab = (e: KeyboardEvent) => {
            e.preventDefault();
            e.stopImmediatePropagation();
            // A key can only do one thing: swap with whatever used it before.
            const other = (Object.keys(s.keys) as Action[]).find((k) => k !== a && s.keys[k] === e.code);
            if (other) s.keys[other] = s.keys[a];
            s.keys[a] = e.code;
            done();
            app.go('settings');
          };
          const cancel = () => { done(); b.textContent = keyName(s.keys[a]); };
          const done = () => { removeEventListener('keydown', grab, true); removeEventListener('pointerdown', cancel, true); b.classList.remove('listening'); save(); };
          addEventListener('keydown', grab, true);
          addEventListener('pointerdown', cancel, true);
        }, 'key', { 'aria-label': `${KEY_LABEL[a]}: ${keyName(s.keys[a])}. Press to change` });
        return h('div', {}, h('span', {}, KEY_LABEL[a]), b);
      })),
      h('div', { class: 'row' },
        button('Restore default keys', () => { s.keys = { ...DEFAULT_KEYS }; save(); app.go('settings'); }, 'ghost'),
        button('Erase all progress', () => app.overlay(modal('Erase all progress?', 'Coins, equipment, achievements, statistics and settings will be deleted from this device. This cannot be undone.', [
          button('Keep my progress', () => app.overlay(null), 'primary'),
          button('Erase everything', () => { resetProfile(); app.overlay(null); app.applySettings(); app.go('home'); }, 'danger'),
        ], () => app.overlay(null))), 'danger')),
    );
  }
  return out.filter((x): x is HTMLElement => x !== null);
}
function settings(app: Shell) {
  return sheet(app, 'Settings', 'narrow', ...settingsBody(app));
}

/* ---------- help ---------- */
const RULES: Record<GameId, string[]> = {
  eight: [
    'Your first pot after the break decides whether you play solids (1 to 7) or stripes (9 to 15). Clear your group, then pot the 8 to win.',
    'Potting the cue ball, missing your own balls first, or sending nothing to a cushion is a foul and gives your opponent ball in hand. Potting the 8 early, or fouling while potting it, loses the match.',
  ],
  blackball: [
    'Break from behind the line. A ball must drop, or two must cross the middle of the table. Pot only one colour on a normal shot after that and it is yours. Clear your seven, then pot the black to win.',
    'Hit your own colour first, and pot a ball or send one to a cushion. If you are snookered, no cushion is needed. You may pot both colours in one shot, but not only your opponent\'s.',
    'After a foul your opponent starts with a free shot: any ball may be hit first, with the cue ball where it lies or behind the line. Black on the break is racked again. Black too early, or on a foul, loses.',
  ],
  pyramid: [
    'Fifteen white balls and a gold cue ball. Pot any white ball for a point and keep your turn. First to eight wins.',
    'The cue ball scores too if it drops after hitting another ball. Tap any white ball to take it off for the point, then play from behind the line. From there a ball beyond the line must be hit first.',
    'Play with purpose: a shot must pot something, or send a ball to two different cushions, or to one cushion and across the middle. Otherwise it is a foul. Nothing scores on a foul, and your opponent takes a ball, then plays or makes you play again.',
  ],
  free: [
    'There are no rules here. Pot anything in any order, including the black.',
    'Move balls lets you drag every ball until your next shot. Undo takes back the last shot. If the cue ball drops, place it anywhere.',
  ],
};
export function helpModal(close: () => void, game: GameId = 'eight') {
  const touch = matchMedia('(pointer: coarse)').matches;
  const k = profile.settings.keys;
  const li = (t: string, d: string) => h('li', {}, h('b', {}, t), h('span', {}, d));
  return modal('How to play', h('div', { class: 'help' },
    h('ul', {},
      li('Aim', touch ? 'Drag on the table to turn the cue, or tap a ball to aim at it. The ribbed strip makes tiny adjustments.' : `Drag on the table, click a ball, or use ${keyName(k.aimLeft)} and ${keyName(k.aimRight)}. Hold ${keyName(k.fine)} for tiny adjustments.`),
      li('Shoot', touch ? 'Pull the power slider down and let go. Slide it back to the top to cancel.' : `Pull the power slider down and let go, or set power with the up and down arrows and press ${keyName(k.shoot)}.`),
      li('Spin', 'Press the cue ball button and choose where the tip strikes. Low draws the ball back, high follows through, left and right change the angle off a cushion.'),
      li('View', 'Switch between the table, the cue and straight down. Pinch or scroll to zoom.')),
    h('h3', {}, game === 'eight' ? 'Rules' : `${GAME_INFO[game].title} rules`),
    RULES[game].map((t) => h('p', {}, t))),
  [button('Got it', close, 'primary')], close);
}
