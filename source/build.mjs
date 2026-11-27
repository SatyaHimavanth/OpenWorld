// Bundles src/*.js into the single self-contained ../index.html
//   npm run build            minified
//   npm run build:readable   unminified, for debugging
//   npm run build:dev        ../dev.html: unminified, plus the development tools in src/dev.js
// ROOM_SERVER=wss://... (the room server's address, see ../server) turns on "Play together"; without it the build
// leaves the rooms out (net-off.js instead of net.js and modes.js, and none of the page's rooms parts). dev.html uses
// the server `npm run dev` starts in ../server (ws://127.0.0.1:8787) unless ROOM_SERVER says otherwise
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const dev = process.argv.includes('--dev'), readable = dev || process.argv.includes('--readable');
const out = dev ? 'dev.html' : 'index.html';
const rooms = (process.env.ROOM_SERVER ?? (dev ? 'ws://127.0.0.1:8787' : '')).trim().replace(/\/+$/, '');
if (rooms && !/^wss?:\/\/[^\s/]+$/.test(rooms)) throw Error(`ROOM_SERVER should look like wss://name.example.workers.dev, not "${rooms}"`);
const FILES = ['quality.js', 'math.js', 'gpu.js', 'regions.js', 'world.js', 'shaders.js', 'audio.js', 'creatures.js', ...(rooms ? ['modes.js', 'net.js'] : ['net-off.js']), 'solo.js', 'main.js']; // concatenation order matters
if (dev) FILES.push('dev.js');

let js = `const ROOMS = ${JSON.stringify(rooms)};\n` + FILES.map((f) => readFileSync(path.join(here, 'src', f), 'utf8')).join('\n');
// the page's rooms parts sit between <!--rooms--> and <!--/rooms--> (HTML) or /*rooms*/ and /*/rooms*/ (CSS)
const tpl = readFileSync(path.join(here, 'template.html'), 'utf8')
  .replace(rooms ? /<!--\/?rooms-->|\/\*\/?rooms\*\//g : /<!--rooms-->[^]*?<!--\/rooms-->|\/\*rooms\*\/[^]*?\/\*\/rooms\*\//g, '');
// everything runs inside one async function; startup errors are shown on screen
const wrap = (body) => `(async()=>{${body}\n})().catch(e=>{console.error(e);document.body.className='l e';document.getElementById('s').textContent=(e.cause?'':'Failed to start: ')+e.message});`;

let html;
if (readable) {
  html = tpl.replace('/*SCRIPT*/', () => wrap(js));
} else {
  // shrink the shader code inside /*glsl*/ template literals (comments, spaces), then minify the JS and the page's CSS
  const minGlsl = (s) => {
    const m = s.replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ').replace(/ ?([{}()\[\];,:=+\-*\/<>&|!%?]) ?/g, '$1').trim();
    if (/(\+\+|--)[\w(.]/.test(m)) throw Error('shader minifier joined two signs: ' + m.match(/.{20}(\+\+|--)[\w(.].{10}/)[0]); // a - -b
    return m;
  };
  js = js.replace(/\/\*glsl\*\/`([^`]*)`/g, (_, w) => '`' + minGlsl(w) + '`');
  const code = transformSync(wrap(js), { minify: true, target: 'es2022', legalComments: 'none' }).code.trim();
  const css = (_, s) => '<style>' + transformSync(s, { loader: 'css', minify: true }).code.trim();
  html = tpl.replace(/<style>([^]*?)(?=<\/style>)/, css).replace(/>\s+</g, '><').replace('/*SCRIPT*/', () => code).replace(/<script>\s+/, '<script>').replace(/\s+<\/script>/, '</script>');
}
writeFileSync(path.join(here, '..', out), html);
const gz = gzipSync(Buffer.from(html), { level: 9 }).length;
console.log(`${out}: ${(html.length / 1024).toFixed(1)} kB${readable ? ' (readable)' : ''}, ${(gz / 1024).toFixed(1)} kB gzipped, rooms ${rooms || 'off'}`);
