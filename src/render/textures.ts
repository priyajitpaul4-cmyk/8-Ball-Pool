import * as THREE from 'three';
import { makeRng } from '../physics/rng';
import type { BallSkin, CueSkin } from '../store/catalog';

/** All artwork is painted at runtime, so the game ships no image assets and works offline. */
function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}
function texture(c: HTMLCanvasElement, srgb = true, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
function mix(a: string, b: string, t: number) {
  const x = new THREE.Color(a).lerp(new THREE.Color(b), t);
  return `#${x.getHexString()}`;
}

/** Worsted cloth: fine cross-weave with a faint nap. */
export function clothTexture(color: string) {
  const S = 512;
  const [c, g] = canvas(S, S);
  g.fillStyle = color;
  g.fillRect(0, 0, S, S);
  const img = g.getImageData(0, 0, S, S);
  const rng = makeRng(7);
  const low = new Float32Array(17 * 17).map(() => rng());
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const fx = (x / S) * 16;
      const fy = (y / S) * 16;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const tx = fx - ix;
      const ty = fy - iy;
      const at = (a: number, b: number) => low[(b % 16) * 17 + (a % 16)];
      const cloud = (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty;
      const weave = ((x + y) % 4 < 2 ? 1 : -1) * 0.012;
      const k = 1 + (rng() - 0.5) * 0.11 + weave + (cloud - 0.5) * 0.05;
      const i = (y * S + x) * 4;
      img.data[i] *= k;
      img.data[i + 1] *= k;
      img.data[i + 2] *= k;
    }
  g.putImageData(img, 0, 0);
  return texture(c, true, true);
}

/** Polished timber with grain running along u. */
export function woodTexture(base: string, grain: string, seed = 1, w = 1024, h = 256) {
  const [c, g] = canvas(w, h);
  const rng = makeRng(seed);
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 24; i++) {
    g.fillStyle = mix(base, i % 2 ? grain : '#ffffff', i % 2 ? 0.4 : 0.1);
    g.globalAlpha = 0.16;
    const y = rng() * h;
    g.fillRect(0, y, w, 4 + rng() * 26);
  }
  for (let i = 0; i < 210; i++) {
    const y = rng() * h;
    const amp = 1 + rng() * 6;
    const f = 0.5 + rng() * 1.5;
    const p = rng() * 6.28;
    g.globalAlpha = 0.08 + rng() * 0.3;
    g.strokeStyle = grain;
    g.lineWidth = 0.5 + rng() * 1.6;
    g.beginPath();
    for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin((x / w) * 6.283 * Math.round(f + 0.5) + p) * amp);
    g.stroke();
  }
  // Pores
  g.globalAlpha = 0.25;
  g.fillStyle = grain;
  for (let i = 0; i < 1600; i++) g.fillRect(rng() * w, rng() * h, 3 + rng() * 12, 0.8);
  g.globalAlpha = 1;
  return texture(c, true, true);
}

export function ballTexture(id: number, skin: BallSkin, size = 1024) {
  const W = size;
  const H = size / 2;
  const [c, g] = canvas(W, H);
  const k = W / 1024;
  if (id === 0) {
    g.fillStyle = skin.plain?.[0] ?? skin.cue;
    g.fillRect(0, 0, W, H);
    // Six spots make cue-ball spin readable, as on a training ball.
    g.fillStyle = skin.plain && skin.plain[0] !== skin.cue ? '#7a2a12' : '#c4322b';
    for (const u of [0, 0.25, 0.5, 0.75, 1]) {
      g.beginPath();
      g.arc(u * W, H / 2, 17 * k, 0, 7);
      g.fill();
    }
    g.fillRect(0, 0, W, 17 * k);
    g.fillRect(0, H - 17 * k, W, 17 * k);
    return texture(c);
  }
  const stripe = id > 8 && !skin.plain;
  const color = skin.plain?.[id] ?? skin.colors[(stripe ? id - 8 : id) - 1];
  g.fillStyle = stripe ? (skin.stripeBase ?? skin.white) : color;
  g.fillRect(0, 0, W, H);
  if (stripe) {
    const band = (31 / 180) * H;
    g.fillStyle = color;
    g.fillRect(0, H / 2 - band, W, band * 2);
    if (skin.ring) {
      g.fillStyle = skin.ring;
      g.fillRect(0, H / 2 - band - 5 * k, W, 5 * k);
      g.fillRect(0, H / 2 + band, W, 5 * k);
    }
  }
  if (skin.numbered && !skin.numbered(id)) return texture(c);
  const r = 74 * k;
  for (const u of [0.25, 0.75]) {
    g.beginPath();
    g.arc(u * W, H / 2, r, 0, 7);
    g.fillStyle = skin.disc;
    g.fill();
    if (skin.ring) {
      g.lineWidth = 6 * k;
      g.strokeStyle = skin.ring;
      g.stroke();
    }
    g.fillStyle = skin.ink;
    g.font = `700 ${(id > 9 ? 92 : 108) * k}px "Barlow Condensed", "Arial Narrow", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    const m = g.measureText(String(id));
    const th = m.actualBoundingBoxAscent;
    g.fillText(String(id), u * W, H / 2 + th / 2);
    if (id === 6 || id === 9) g.fillRect(u * W - 22 * k, H / 2 + th / 2 + 8 * k, 44 * k, 7 * k);
  }
  return texture(c);
}

export function cueTexture(s: CueSkin) {
  const W = 2048;
  const H = 128;
  const [c, g] = canvas(W, H);
  const rng = makeRng(11);
  const grain = (x0: number, x1: number, base: string, dark: string, n: number) => {
    g.fillStyle = base;
    g.fillRect(x0, 0, x1 - x0, H);
    g.fillStyle = dark;
    for (let i = 0; i < n; i++) {
      g.globalAlpha = 0.05 + rng() * 0.17;
      g.fillRect(x0, rng() * H, x1 - x0, 0.6 + rng() * 2);
    }
    g.globalAlpha = 1;
  };
  const at = (t: number) => t * W; // 0 = tip, 1 = butt end
  grain(0, at(0.5), s.shaft, mix(s.shaft, '#5a3a12', 0.55), 60);
  grain(at(0.5), W, s.butt[0], s.butt[1], 130);
  if (s.points) {
    for (let i = 0; i < 4; i++) {
      const y = (i + 0.5) * (H / 4);
      for (const [len, w, col] of [[0.17, 13, s.accent], [0.155, 9, s.butt[1]]] as const) {
        g.fillStyle = col;
        g.beginPath();
        g.moveTo(at(0.7), y - w);
        g.lineTo(at(0.7 - len), y);
        g.lineTo(at(0.7), y + w);
        g.fill();
      }
    }
  }
  // Irish linen wrap
  g.fillStyle = s.wrap;
  g.fillRect(at(0.7), 0, at(0.2), H);
  g.fillStyle = mix(s.wrap, '#000000', 0.45);
  for (let x = at(0.7); x < at(0.9); x += 4) g.fillRect(x, 0, 1.4, H);
  // Joint, collars and butt cap
  for (const [x, w, col] of [[0.494, 0.004, s.accent], [0.5, 0.008, '#c9ccd0'], [0.51, 0.004, s.accent], [0.696, 0.004, s.accent], [0.9, 0.004, s.accent], [0.965, 0.004, s.accent], [0.972, 0.028, '#0e0e0f']] as const) {
    g.fillStyle = col;
    g.fillRect(at(x), 0, at(w), H);
  }
  // Ferrule and chalked tip
  g.fillStyle = '#f3efe4';
  g.fillRect(at(0.004), 0, at(0.013), H);
  g.fillStyle = '#3f7fa8';
  g.fillRect(0, 0, at(0.004), H);
  return texture(c);
}

export function floorTexture() {
  const S = 1024;
  const [c, g] = canvas(S, S);
  const rng = makeRng(5);
  const rows = 8;
  const h = S / rows;
  for (let r = 0; r < rows; r++) {
    const off = rng() * S;
    for (let p = 0; p < 2; p++) {
      g.fillStyle = mix('#3a2517', '#1f130b', rng());
      g.fillRect(((off + (p * S) / 2) % S) - S, r * h, S / 2, h);
      g.fillRect((off + (p * S) / 2) % S, r * h, S / 2, h);
    }
    for (let i = 0; i < 40; i++) {
      g.globalAlpha = 0.14;
      g.fillStyle = rng() < 0.7 ? '#120a05' : '#5a3a22';
      g.fillRect(0, r * h + rng() * h, S, 0.6 + rng() * 2);
    }
    g.globalAlpha = 1;
    g.fillStyle = '#0a0603';
    g.fillRect(0, r * h, S, 2);
    for (let p = 0; p < 2; p++) g.fillRect((off + (p * S) / 2) % S, r * h, 2, h);
  }
  return texture(c, true, true);
}

/** Club wall: painted plaster over timber wainscot, with warm sconce light baked in. */
export function wallTexture() {
  const W = 2048;
  const H = 768;
  const [c, g] = canvas(W, H);
  g.fillStyle = '#1d4636';
  g.fillRect(0, 0, W, H);
  const rng = makeRng(3);
  for (let i = 0; i < 5000; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(0,0,0,.05)' : 'rgba(255,255,255,.015)';
    g.fillRect(rng() * W, rng() * H, 3, 3);
  }
  const rail = H * 0.6;
  g.fillStyle = '#4a2a18';
  g.fillRect(0, rail, W, H - rail);
  for (let x = 0; x < W; x += W / 12) {
    g.strokeStyle = '#241208';
    g.lineWidth = 8;
    g.strokeRect(x + 20, rail + 40, W / 12 - 40, H - rail - 90);
    g.strokeStyle = 'rgba(255,190,120,.12)';
    g.lineWidth = 2;
    g.strokeRect(x + 25, rail + 45, W / 12 - 50, H - rail - 100);
  }
  g.fillStyle = '#6b4024';
  g.fillRect(0, rail - 8, W, 20);
  g.globalCompositeOperation = 'lighter';
  for (const u of [0.17, 0.5, 0.83]) {
    const x = u * W;
    const y = H * 0.3;
    const r = g.createRadialGradient(x, y, 4, x, y, 300);
    r.addColorStop(0, 'rgba(255,196,120,.85)');
    r.addColorStop(0.2, 'rgba(230,140,60,.36)');
    r.addColorStop(1, 'rgba(120,60,20,0)');
    g.fillStyle = r;
    g.fillRect(x - 320, 0, 640, H);
  }
  g.globalCompositeOperation = 'source-over';
  for (const u of [0.17, 0.5, 0.83]) {
    g.fillStyle = '#ffe3b0';
    g.fillRect(u * W - 13, H * 0.3 - 28, 26, 56);
    g.fillStyle = '#5c3d1a';
    g.fillRect(u * W - 17, H * 0.3 + 26, 34, 8);
  }
  return texture(c);
}

export function blobTexture() {
  const [c, g] = canvas(128, 128);
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(0,0,0,.95)');
  r.addColorStop(0.35, 'rgba(0,0,0,.62)');
  r.addColorStop(0.7, 'rgba(0,0,0,.16)');
  r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return texture(c);
}
