import { audio } from '../audio/audio';
import { findItem, type BallSkin } from '../store/catalog';
import { profile } from '../store/store';

type Child = Node | string | number | null | undefined | false;
type Props = Record<string, unknown>;

/** Minimal element builder: h('button', { class: 'x', onclick: fn }, 'Label'). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('aria-') && typeof v === 'boolean') {
      el.setAttribute(k, String(v));
      continue;
    }
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'style' && typeof v === 'object') for (const [p, x] of Object.entries(v as Record<string, string>)) el.style.setProperty(p, x);
    else if (k === 'value' || k === 'checked' || k === 'disabled') (el as unknown as Props)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...children.flat().filter((c): c is Node | string | number => c !== null && c !== undefined && c !== false).map((c) => (typeof c === 'number' ? String(c) : c)));
  return el;
}

const PATHS: Record<string, string> = {
  back: 'M15 5l-7 7 7 7',
  pause: 'M8 5v14M16 5v14',
  play: 'M7 4.5l12 7.5-12 7.5z',
  view: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 7a2 2 0 104 0 2 2 0 00-4 0zM7 17a2 2 0 104 0 2 2 0 00-4 0z',
  trophy: 'M7 4h10v5a5 5 0 01-10 0zM7 6H4c0 3 1.5 4.5 3.4 5M17 6h3c0 3-1.5 4.5-3.4 5M12 14v4M8.5 20h7',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4',
  cue: 'M20 4L8.5 15.5M6 18a2.2 2.2 0 11-.1-.1zM20 4l-1.5.3M14 20a2 2 0 100-4 2 2 0 000 4z',
  chart: 'M5 20v-7M12 20V5M19 20v-10',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3',
  undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 010 10h-4',
  rack: 'M12 4L3.5 19h17z',
  scatter: 'M6 7h.01M17 6h.01M11 12h.01M5 17h.01M18 15h.01M13 19h.01',
  hand: 'M12 3v18M3 12h18M12 3L9.5 5.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  install: 'M12 4v11M7.5 11L12 15.5 16.5 11M5 20h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  help: 'M9 9a3 3 0 115 2.2c-1.2.9-2 1.5-2 2.8M12 18h.01',
  restart: 'M19 12a7 7 0 11-2.2-5.1M19 4v4h-4',
};
export function icon(name: keyof typeof PATHS | string) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'icon');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', PATHS[name]);
  s.append(p);
  return s;
}

/** Ball set shown by `ball()`: the player's own, or a mode's set (reds and yellows). */
let palette: BallSkin | null = null;
export function setBallPalette(skin: BallSkin | null) {
  palette = skin;
}

/** A pool ball drawn in CSS. Used for the scoreboard and as player avatars. */
export function ball(id: number, cls = '') {
  const skin = (palette ?? findItem('balls', profile.equipped.balls)) as BallSkin;
  const stripe = id > 8 && !skin.flat;
  const colour = id ? (skin.full ? skin.full[id - 1] : skin.colors[(stripe ? id - 8 : id) - 1]) : skin.cue;
  return h('span', {
    class: `ball ${stripe ? 'stripe' : ''} ${cls}`,
    style: { '--c': colour, '--w': stripe ? (skin.stripeBase ?? skin.white) : skin.cue, '--d': skin.disc, '--i': skin.ink },
    'aria-hidden': true,
  }, id ? h('i', {}, id) : null);
}

export function button(label: Child | Child[], onclick: () => void, cls = '', props: Props = {}) {
  return h('button', { type: 'button', class: `btn ${cls}`, onclick: () => { audio.unlock(); audio.click(); onclick(); }, ...props }, label);
}
export function iconButton(name: string, label: string, onclick: () => void, cls = '') {
  return button(icon(name), onclick, `icon-btn ${cls}`, { 'aria-label': label, title: label });
}
export const coins = (n: number) => h('span', { class: 'coins' }, h('i', { 'aria-hidden': true }), h('span', {}, n.toLocaleString()));

export function segmented<T extends string | number>(label: string, options: [T, string][], value: T, onchange: (v: T) => void) {
  const row = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label });
  options.forEach(([v, text]) => {
    const b = button(text, () => {
      row.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', 'false'));
      b.setAttribute('aria-checked', 'true');
      onchange(v);
    }, 'seg', { role: 'radio', 'aria-checked': v === value });
    row.append(b);
  });
  return row;
}

export function modal(title: string, body: Child | Child[], actions: HTMLElement[], onEscape?: () => void) {
  const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': true, 'aria-label': title }, h('h2', {}, title), h('div', { class: 'modal-body' }, body), h('div', { class: 'modal-actions' }, actions));
  const el = h('div', { class: 'scrim' }, box);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && onEscape) {
      e.stopPropagation();
      onEscape();
    }
    if (e.key !== 'Tab') return;
    const f = [...box.querySelectorAll<HTMLElement>('button:not(:disabled), input')];
    if (!f.length) return;
    const first = f[0];
    const last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  queueMicrotask(() => box.querySelector<HTMLElement>('.primary, button')?.focus({ preventScroll: true }));
  return el;
}
