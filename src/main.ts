import '@fontsource/barlow/400.css';
import '@fontsource/barlow/600.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './ui/styles.css';
import { App } from './ui/app';

const boot = document.getElementById('boot')!;

async function start() {
  // Ball numbers are painted onto textures, so the typeface must be ready first.
  await Promise.race([
    Promise.all(['700 40px "Barlow Condensed"', '600 40px "Barlow Condensed"', '400 16px Barlow', '600 16px Barlow'].map((f) => document.fonts.load(f, '0123456789'))),
    new Promise((r) => setTimeout(r, 2500)),
  ]);
  const app = new App(document.getElementById('stage') as HTMLCanvasElement, document.getElementById('ui')!);
  if (import.meta.env.DEV || new URLSearchParams(location.search).has('test')) (window as unknown as { app: App }).app = app;
  requestAnimationFrame(() => boot.classList.add('done'));
}

start().catch((err: unknown) => {
  console.error(err);
  boot.querySelector('i')!.remove();
  document.getElementById('boot-text')!.textContent = 'This device could not start 3D graphics. Try another browser, or turn on hardware acceleration.';
});

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
