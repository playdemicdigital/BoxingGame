import { build } from 'esbuild';
import { copyFileSync, statSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', target: ['es2019'], outfile: 'dist/game.js', legalComments: 'none' });
copyFileSync('src/index.html', 'dist/index.html');

// Standalone web build: the same game for any static host, where it connects players without sign-in.
mkdirSync('web', { recursive: true });
const js = readFileSync('dist/game.js', 'utf8');
// A short stamp of this build: shown small on the menu so two players can check they have the same
// version, and added to the script address so phones fetch a new build instead of a cached old one.
const ver = createHash('sha1').update(js).digest('hex').slice(0, 5);
const html = readFileSync('src/index.html', 'utf8')
  .replace(/<meta name="claude:search"[^>]*>\n?/, '')
  .replace(/\s*<claude-share><\/claude-share>/g, '')
  .replace('<small id="build"></small>', `<small id="build">build ${ver}</small>`);
if (!html.includes(`build ${ver}`)) throw new Error('build stamp slot not found in index.html');
const stamped = html.replace("s.src = 'game.js';", `s.src = 'game.js?v=${ver}';`);
if (stamped === html) throw new Error('script address not found in index.html');
writeFileSync('web/index.html', stamped);
writeFileSync('web/game.js', js);
// The repository root is the published site (GitHub Pages serves index.html and game.js from there).
writeFileSync('index.html', stamped);
writeFileSync('game.js', js);
// ...and as one self-contained file, for hosts that take a single upload.
const loader = "var s = document.createElement('script'); s.src = 'game.js'; document.body.appendChild(s); return;";
if (!html.includes(loader)) throw new Error('loader line not found in index.html');
const single = html.replace(loader, "window.__gjBoot(); return;")
  .replace('<script>\n// The ring is drawn with WebGL.', () => '<script>\nwindow.__gjBoot = function () {\n' + js.replace(/<\/script/gi, '<\\/script') + '\n};\n</script>\n<script>\n// The ring is drawn with WebGL.');
if (!single.includes('window.__gjBoot = function')) throw new Error('could not inline the game script');
writeFileSync('web/glass-jaw.html', single);
console.log('built', (statSync('dist/game.js').size / 1024).toFixed(0) + ' KB;', 'single file', (statSync('web/glass-jaw.html').size / 1024).toFixed(0) + ' KB');
