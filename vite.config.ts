import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Writes dist/sw.js with a list of every built file, so the whole game is available offline. */
function serviceWorker(): Plugin {
  let out = 'dist';
  return {
    name: 'service-worker',
    apply: 'build',
    configResolved(c) {
      out = join(c.root, c.build.outDir);
    },
    closeBundle() {
      const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
      const files = walk(out).filter((f) => !/sw\.js$|screenshots|\.map$|\.woff$/.test(f)).sort();
      const hash = createHash('sha256');
      for (const f of files) hash.update(readFileSync(f));
      const assets = ['./', ...files.map((f) => './' + relative(out, f).replaceAll('\\', '/'))];
      const src = readFileSync(join(import.meta.dirname, 'pwa/sw.js'), 'utf8');
      const code = src.replace("'8ball-__VERSION__'", `'8ball-${hash.digest('hex').slice(0, 12)}'`).replace('= __ASSETS__', `= ${JSON.stringify(assets)}`);
      writeFileSync(join(out, 'sw.js'), code);
      writeFileSync(join(out, '.nojekyll'), ''); // GitHub Pages: serve every file exactly as built
    },
  };
}

export default defineConfig({
  base: './', // works from a domain root or any sub-folder
  plugins: [serviceWorker()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
  server: { host: '0.0.0.0', allowedHosts: true },
  preview: { host: '0.0.0.0', allowedHosts: true },
});
