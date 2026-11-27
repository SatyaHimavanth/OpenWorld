// Runs Wrangler for local work with nothing sent anywhere: no usage metrics or error reports to Cloudflare, no
// download of the request-metadata file (cf.json) by the local simulator, and no npm update check (it lives in the
// start-up banner).  node local.mjs dev [...]
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const OFFLINE = { WRANGLER_SEND_METRICS: 'false', WRANGLER_SEND_ERROR_REPORTS: 'false', CLOUDFLARE_CF_FETCH_ENABLED: 'false', WRANGLER_HIDE_BANNER: 'true' };
export const wrangler = (args, opt = {}) =>
  spawn(process.execPath, [fileURLToPath(new URL('node_modules/wrangler/bin/wrangler.js', import.meta.url)), ...args], { cwd: fileURLToPath(new URL('.', import.meta.url)), ...opt, env: { ...process.env, ...OFFLINE, ...opt.env } });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] !== 'dev') { console.error('local.mjs only runs `dev`: deploying is a separate, deliberate step (npm run deploy)'); process.exit(1); }
  wrangler(process.argv.slice(2), { stdio: 'inherit' }).on('exit', (c) => process.exit(c ?? 0));
}
