// Bundles the library (dist/uap-ascii-engine.js, ESM) and every page in pages/ into single self-contained
// HTML files (dist/<name>.html) – same output style as uap-build.  esbuild comes with uap-game-engine.
import esbuild from 'esbuild';
import { mkdirSync, writeFileSync, existsSync } from 'fs';

const PAGES = [
  { entry: 'demo/index.js', out: 'dist/index.html', title: 'UAP ASCII Engine – demo' },
  { entry: 'tests/browser/testbed.js', out: 'dist/testbed.html', title: 'UAP ASCII Engine – testbed' },
];

mkdirSync('dist', { recursive: true });

await esbuild.build({
  entryPoints: ['src/index.js'], bundle: true, format: 'esm', outfile: 'dist/uap-ascii-engine.js', logLevel: 'warning',
});
console.log('Built library -> dist/uap-ascii-engine.js');

for (const page of PAGES) {
  if (!existsSync(page.entry)) continue;
  const res = await esbuild.build({
    entryPoints: [page.entry], bundle: true, minify: true, format: 'iife', write: false, logLevel: 'warning',
    external: [],
  });
  const js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  writeFileSync(page.out, `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${page.title}</title>
  <style>
    html, body { margin: 0; overflow: hidden; background: #080c11; }
    canvas { display: block; width: 100vw; height: 100vh; }
  </style>
</head>
<body>
  <canvas id="game"></canvas>
  <script>${js}</script>
</body>
</html>`);
  console.log(`Built ${page.entry} -> ${page.out} (${(js.length / 1024).toFixed(0)} KB)`);
}
