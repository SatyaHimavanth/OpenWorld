# Building and publishing OpenWorld

This guide takes you from the source to the game running on your computer, then published on Cloudflare Pages and
kept up to date from GitHub.

## What you need

- [Node.js](https://nodejs.org) 18 or newer (the current LTS is fine). npm comes with it.
- [Git](https://git-scm.com).
- A personal GitHub account. Accounts that a company manages (GitHub's *Enterprise Managed Users*, often named like
  `name_company`) can't publish public sites.
- Optional: [Python](https://www.python.org) 3, to serve the game on your computer.

> **Windows PowerShell:** if `npm` stops with "running scripts is disabled on this system", type `npm.cmd` instead of
> `npm`, or allow scripts for your account once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.

## 1. Get the code

Unzip the project (or clone the repository) and open a terminal in the project folder, the one with
`README.md` in it.

## 2. Install the build tool

```bash
cd source
npm ci
```

This installs esbuild, the only dependency, into `source/node_modules`. Git ignores that folder.

## 3. Build

Still in `source`:

```bash
npm run build            # the game: ../index.html, minified; prints its size
npm run build:dev        # ../dev.html: unminified, with development hooks (git ignores it)
npm run build:readable   # ../index.html unminified, for debugging in the browser
```

## 4. Play it on your computer

From the project folder (not `source`):

```bash
python -m http.server 8123 --bind 127.0.0.1
```

Open http://127.0.0.1:8123, or http://127.0.0.1:8123/dev.html for the development build. Press **Ctrl+C** in the
terminal to stop the server. After a rebuild, reload with **Ctrl+F5** so the browser doesn't keep the old version.

## 5. Publish on Cloudflare

1. In Cloudflare, create a Pages project named `openworld` using **Direct Upload**. GitHub Actions builds and uploads
   the site; do not connect this Pages project to Cloudflare Git integration. Use the exact `pages.dev` hostname
   Cloudflare assigns when updating `ALLOWED_ORIGINS` in `server/wrangler.toml`.
2. Create a Cloudflare API token with **Account → Cloudflare Pages → Edit** and **Account → Workers Scripts → Edit**
   permissions, scoped to the account hosting the game.
3. In the GitHub repository, open **Settings → Secrets and variables → Actions** and add repository secrets:
   `CLOUDFLARE_API_TOKEN` (the token) and `CLOUDFLARE_ACCOUNT_ID` (from the Cloudflare dashboard).
4. Push to `main`. The `Deploy to Cloudflare` workflow deploys the room Worker, builds the game and publishes it to
   Pages. Check the **Actions** tab for the deployment URL.
5. The first run prints the Worker URL. Add a repository variable named `ROOM_SERVER` with that address using
   `wss://` (for example `wss://wild-vale-rooms.<account-subdomain>.workers.dev`), then rerun the workflow. The game
   now includes **Play together**. Future pushes to `main` update both the Worker and game automatically.

## 6. Update the game

Change the files in `source/`, rebuild and try it (steps 3 and 4), then:

```bash
git add .
git commit -m "What changed"
git push
```

Every push to `main` publishes the new version. Visitors may need to refresh their browser to see it.

## 7. Play together: the room server

**Play together** needs the room server in `server/`: a Cloudflare Worker with one Durable Object per room. A build
without its address (`ROOM_SERVER`) leaves the rooms out, so the published game works without it.

### Try it on your computer

Nothing in this part goes to Cloudflare or anywhere else: `server/local.mjs` starts Wrangler (Cloudflare's tool, which
runs the server locally) with its usage metrics, error reports, update check and its download of request metadata
(`cf.json`) switched off.

```bash
cd server
npm ci          # Wrangler, into server/node_modules
npm test        # 22 tests against a local copy of the server (rooms, maps and games)
npm run dev     # the room server at ws://127.0.0.1:8787, until Ctrl+C
```

In a second terminal, build `dev.html` (it uses that local server) and serve the game as in step 4:

```bash
cd source
npm run build:dev
cd ..
python -m http.server 8123 --bind 127.0.0.1
```

Open http://127.0.0.1:8123/dev.html in two browser windows (one of them private, so each has its own name). Choose a
map in **Play**, create a room in **Room**, and join from the other window. The host's map is fixed for that room.
The local server only lets pages from `http://127.0.0.1:8123` and
`http://localhost:8123` in (`ALLOWED_ORIGINS` in `server/wrangler.toml`). For other devices on your network, start it
with `npm run dev -- --ip 0.0.0.0 --var ALLOWED_ORIGINS:*`, build with `ROOM_SERVER=ws://<this computer's IP>:8787`,
and serve the game with `--bind 0.0.0.0`; then open `http://<this computer's IP>:8123/dev.html` on them.

To try the games without waiting out their full length, start the server with faster clocks:
`npm run dev -- --var TIME_SCALE:0.25` runs every game, countdown and bout 4 times faster (the tests use 0.03). The
room host starts the games on the menu's **Room** tab.

### Put it online

The GitHub workflow deploys the room Worker on every push to `main`. The free plan is enough: 100,000 requests a day,
where 20 incoming WebSocket messages count as one (about 5 hours a day of a full room of 10, more with fewer players).
A room nobody is in costs nothing.

1. Add any custom Pages domain to `ALLOWED_ORIGINS` in `server/wrangler.toml` (without a path). The default
   Update `ALLOWED_ORIGINS` with the exact OpenWorld Pages hostname shown in Cloudflare, plus any custom domain.
   Local development origins are already allowed.
2. Add the Cloudflare secrets described in section 5. To disable Wrangler telemetry locally, run
   `npx wrangler telemetry disable` in `server`.
3. After the first deployment, set the `ROOM_SERVER` repository variable as described in section 5. Use `wss://`.

To build such an `index.html` yourself: `ROOM_SERVER=wss://... npm run build` (PowerShell:
`$env:ROOM_SERVER = 'wss://...'; npm run build`). After changing the server, run `npm run deploy` again; after
changing `ALLOWED_ORIGINS`, too. The game and server must speak the same version of the room protocol (3 since regional
maps), so when a change touches both, deploy the server and publish the game together.

## How the publishing works

[`.github/workflows/cloudflare.yml`](.github/workflows/cloudflare.yml) runs on GitHub after every push to `main`. It
deploys the Worker from `server/`, builds the game from `source/` (including rooms when `ROOM_SERVER` is set), then
publishes the generated `index.html` to the `openworld` Cloudflare Pages project.

## Troubleshooting

| Problem | What to do |
|---|---|
| `npm` is blocked in PowerShell | Type `npm.cmd`, or allow scripts once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| `git push` is refused (403), or signs in as another account | Put your username and renamed repository in the origin URL, then push again |
| The workflow fails to authenticate | Check the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets and token permissions |
| Pages says the project does not exist | Create the `openworld` Pages project using Direct Upload |
| The address shows a 404 page | Wait for the deployment to finish, then check its URL in Actions or the Cloudflare dashboard |
| The game shows an old version | Wait a few minutes, or reload with **Ctrl+F5** |
| "OpenWorld needs WebGPU or WebGL2" | Update the browser, or try a current Chrome, Edge, Firefox or Safari |
| The menu has no **Room** tab | Set `ROOM_SERVER` to the deployed Worker URL using `wss://`, then rerun the workflow; `dev.html` always has it locally |
| "The room server and this game run different versions" | Reload the page; if it stays, use a game build and room server from the same source |
| "Can't reach the room server" | Locally: is `npm run dev` running in `server`? Online: check the `ROOM_SERVER` address (`wss://...`), and that your page's address is in `ALLOWED_ORIGINS`, then `npm run deploy` again |
| "There is no room ABCDE" | Check the code; a room closes 10 minutes after its last player has left |
