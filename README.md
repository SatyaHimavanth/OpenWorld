# OpenWorld

**An open-world valley to explore as a slime, a songbird, a stone golem or a frog, right in your browser.**

Meadows, a lake you can dive into, cliffs, natural arches, a cave, floating islands and giant mushrooms, with other
creatures living in all of it. Everything is made by code: no images, no 3D models, no sound files. The whole game is
one self-contained HTML file, about 78 KiB gzipped without [Play together](#play-together).

## Play

- **Online:** once it's published on Cloudflare Pages (see [Publish on Cloudflare](#publish-on-cloudflare)), at
  The `pages.dev` address shown for your OpenWorld Pages project.
- **On your computer:** if this folder has no `index.html` yet, build it first (see
  [Build from source](#build-from-source)). Then serve the folder and open it in the browser:

  ```bash
  python -m http.server 8123 --bind 127.0.0.1
  ```

  then go to http://127.0.0.1:8123. As it is a single file with nothing else to load, you can also try opening
  `index.html` straight from the disk in Chrome or Edge.

It draws with WebGPU, and with WebGL2 where WebGPU is missing or slow. Phones and tablets get touch controls.

## What you can do

- **Play as four creatures**, each moving its own way (pick one in the menu, even while the valley loads):
  - **Slime:** crawls, hops, charges its jumps, climbs any steep wall, ground-pounds and swims, leaving a glistening trail.
  - **Songbird:** flies while it has breath, then glides; dives and swoops, perches on tree tops and sings.
  - **Stone golem:** heavy and slow; throws stones where you look (they reach farther than a bump), curls into a boulder
    that rolls downhill and bowls others over, makes the ground quake, and walks along the lake bed.
  - **Frog:** leaps far, grabs orbs and pokes creatures with its tongue, and is the fastest swimmer.
- **Meet the valley's creatures:** walk up to one to befriend it (friends follow you, and you can switch to playing as
  one of them), spar with it (three hits wins) or dance together. They meet each other too.
- **Dive into the lake:** light shafts and caustics, the sky seen through the rippling surface, muffled sound; swim up
  and down.
- **Explore five maps**, each with 30 glowing orbs and its own guide, quest chain and trial.
- **Play together** in a room of 2 to 10 players: see each other, hug, dance, chat and hunt the orbs as a team, or play
  four team games.
- **Listen:** wind, water, birdsong and every creature's voice are synthesized live.

## The menu

A bar of tabs keeps it short: **Play** (pick your map and creature and see the controls), **Room** (play together, in a
build with rooms), **Journal** (solo activities and photo mode), and **Settings** (detail, renderer, input mode). It opens on **Play**;
a link to a room opens it on **Room**. While the valley loads, the loading bar and tips take the place of the **Play**
button, and the map, creature and settings can already be changed.

## Solo adventures

Follow the glowing marker near the start and talk to the guide (`E`, the **Talk** button, or gamepad `Back`).
Complete the guide's request, try the regional trial, then report back with enough orbs to unlock the upgrade.

| Map | Trial | Upgrade |
|---|---|---|
| OpenWorld | **Meadow Circuit** — follow five lights against the clock | Slime climbing stamina |
| Coral Coast | **Pearl Dive** — recover four pearls as a Frog | Faster Frog swimming |
| Snowpeak | **Ridge Flight** — fly through five beacons as a Bird | Bird flight stamina |
| Firefly Marsh | **Firefly Watch** — catch five fireflies at night as a Frog | Higher Frog jumps |
| Red Canyon | **Mesa Marks** — hit three targets with Golem stones | Faster Golem throws |

The **Journal** shows quest progress, collected orbs, and best times. Progress is saved in this browser, separately for
each map. Solo upgrades are inactive in rooms. The maps cycle through day, night and regional weather. In the Journal,
**Time** switches between day and night, and **Photo mode** freezes solo play: drag to orbit, zoom with the wheel or a
pinch, then save a HUD-free PNG.

## Play together

Rooms need a small room server (in [`server`](server)); a build without one simply has no rooms. To try them on your
computer, or to put the server online on a free Cloudflare account, see
[`BUILD_AND_PUBLISH.md`](BUILD_AND_PUBLISH.md#7-play-together-the-room-server).

- **Make a room:** choose the map on **Play**, then type your name and choose **New room** on **Room**. Share its
  5-character code or **Copy link**. Guests using either method load the room's map. The host chooses only at
  creation; switching maps requires leaving and creating a new room.
- **Up to 10 players.** The first one in is the host; when the host leaves, the next player takes over. A room closes
  10 minutes after its last player has left.
- **See each other:** everyone's creature and friends move smoothly, with a name tag. Each player gets their own colour.
  You can bump into each other, stand on each other's heads, and a golem's quake or stones or a frog's tongue reach you
  too.
- **Meet:** walk up to another player for a **hug** (hearts on both) or a **dance**. Sparring with players is the
  **Spar** game.
- **Quick chat:** 8 set phrases ("Hi!", "Over here!", "Follow me!"...), shown in a bubble over your head and in a short
  log. There is no free text, so there's nothing to moderate.
- **Hunt the orbs together:** the orbs are shared; whoever touches one first gets it for everyone. Your own orbs are
  back when you leave the room.
- **Teams:** Sun and Moon, picked on the **Team** row; Orb Rush adds up each team's orbs, and Capture the Glow shares
  out its own teams.
- In a room you can have 3 friends at most (they travel with you, and wait where they are during a game). The other
  creatures of the valley are not shared: everyone has their own, except that a friend of another player steps aside in
  your valley while it's theirs.

### Games

The host starts one from the **Game** row; everyone gets a 5 second countdown with the rules, then a bar at the top with
the time and the scores, an arrow to where to go, and the results at the end. The host can **Stop** it; players who
join meanwhile are in it at once.

| Game | Players | How it goes |
|---|---|---|
| **Orb Rush** (5 min) | 1+ | All 30 orbs are back; whoever touches one first scores it, and teams add up. Afterwards the room's shared orbs are as they were. |
| **Goo Tag** (3 min) | 2+ | One player is gooey: bump someone (or hit them with a golem's stone) to pass the goo on, with no tag-backs for 3 s. The least time gooey wins. In a ringed meadow, where birds fly only a little above the ground. |
| **Spar** (5 min) | 2+ | King of the ring, at the standing stones: two at a time, three hits or a push out of the ring wins the bout. The winner stays, the loser goes to the back of the line; the others watch from outside. Most wins takes it. |
| **Capture the Glow** (6 min) | 2+ | Sun against Moon: bring the other team's glow to your base while yours is at home. Touch a carrier to make them drop it (they can't take it straight back for 3 s); touch your own dropped glow to send it home, or it goes home after 15 s. First to 3 captures. Birds fly low, unless both teams have one. |

## Controls

The **Controls** row on the menu's **Settings** tab picks what the screen shows: **Auto** starts from your device (touch
controls on phones and tablets) and then follows whatever you use last; **Touch**, **Keyboard** or **Gamepad** keep one.
Every input works whichever is chosen, and the **Play** tab shows the controls for the active input mode.

| Action | Keyboard & mouse | Touch | Gamepad |
|---|---|---|---|
| Move | `W` `A` `S` `D` | left joystick | left stick |
| Camera | mouse (pointer lock), wheel to zoom | drag on the right side, pinch to zoom | right stick, `LB` / `RB` to zoom out / in |
| Jump (hold to charge), fly, swim up | `Space` | jump button | `A` |
| Sprint-hop, roll (golem) | `Shift` | push the stick to the rim, or the run switch | hold `RT`, or press the left stick |
| Crouch, ground pound (a golem's quake), dive, swim down | `C` or `Ctrl` | crouch button | `B` |
| Action: wobble, song, throw a stone (golem, where you look), tongue (lunge / peck while sparring) | `F` or click | action button | `X` |
| Befriend / spar / dance | `1` `2` `3` | tap the icons | d-pad ↑ ← → |
| Play as a friend | `Tab` | `⇄` button | `Y` or d-pad ↓ |
| Quick chat (in a room) | `T`, then `1` to `8` | speech bubble button | `Back`, then d-pad ↑ ↓ and `A` |
| Climb | move into a steep wall | same | same |
| Menu / mute / stats | `Esc` / `M` / `H` | `≡` | `Start` (menu; there `LB` / `RB` switch its tabs) |

## Detail levels

| | High | Medium | Low (loads fastest) |
|---|---|---|---|
| Terrain voxels | 0.75 m | 0.75 m | 1.5 m |
| Anti-aliasing (MSAA) | 4x | 4x | off |
| Shadow map | 4096 | 2048 | 2048 |
| Grass and leaves | all | 1/2 | 1/4 |
| Light shafts | yes | yes | no |

The menu's **Settings** tab switches the level and the renderer (**WebGPU** or **WebGL2**); both reload the page. They
work while the valley is still loading too, so a slow first load can switch to WebGL2 or Low straight away. A first
visit starts on a level that suits the device, and if loading crashes the tab, the next visit runs a level lower (and
below Low, on WebGL2). While you play, the resolution and draw distance adjust to stay near 60 fps.

## Build from source

The readable code is in [`source`](source). You need [Node.js](https://nodejs.org) 18 or newer:

```bash
cd source
npm ci
npm run build        # the minified game: ../index.html
npm run build:dev    # ../dev.html: unminified, with development hooks (window.SV)
```

`npm run build:readable` writes an unminified `index.html` instead. In Windows PowerShell, if `npm` is blocked by the
execution policy, type `npm.cmd` instead. To build with rooms, give the build the room server's address:
`ROOM_SERVER=wss://... npm run build` (in PowerShell: `$env:ROOM_SERVER = 'wss://...'; npm run build`). `dev.html`
uses the local room server (`ws://127.0.0.1:8787`) unless told otherwise. [`BUILD_AND_PUBLISH.md`](BUILD_AND_PUBLISH.md)
walks through building, playing locally, the room server and publishing step by step, with troubleshooting.

| File | What's inside |
|---|---|
| [`source/src/creatures.js`](source/src/creatures.js) | Every creature: moving, swimming, flying, meeting each other (befriend, spar, dance), NPC behaviour, the camera, orbs and particles, and the stand-ins that show the other players' creatures |
| [`source/src/world.js`](source/src/world.js) | The valley's layout (lake, hills, cliffs, arches, the cave, floating islands, forests, meadows) and the creature meshes |
| [`source/src/shaders.js`](source/src/shaders.js) | The look: terrain, grass, trees, the water above and below its surface, sky, light shafts, post-processing |
| [`source/src/gpu.js`](source/src/gpu.js) | One graphics API on top of WebGPU and WebGL2, and the converter that turns the shaders into WGSL |
| [`source/src/main.js`](source/src/main.js) | Start-up, the world build, rendering, input (keys, touch, gamepad), the menu and the HUD |
| [`source/src/net.js`](source/src/net.js) | Rooms: the connection to the room server, the updates in and out, smooth movement of the others, name tags, quick chat (`net-off.js` stands in for it in a build without rooms) |
| [`source/src/modes.js`](source/src/modes.js) | The room's games on your side: where everyone starts, the countdown, what you claim happened (touches, hits, ring-outs, captures), the bar, the arrow and the results |
| [`source/src/audio.js`](source/src/audio.js) | The ambience and the creatures' voices, synthesized live |
| [`source/src/quality.js`](source/src/quality.js) | Detail levels and the renderer choice, and what is remembered between visits |
| [`source/src/math.js`](source/src/math.js) | Noise, random numbers and mesh-building helpers |
| [`source/src/dev.js`](source/src/dev.js) | Development hooks, only in `dev.html` |
| [`source/template.html`](source/template.html) | The page around the game: the loading bar and tips, the tabbed menu, touch controls, HUD and their styles |
| [`source/build.mjs`](source/build.mjs) | Bundles everything into the single `index.html` and reports its size |
| [`server/`](server) | The room server: a Cloudflare Worker with one Durable Object per room, its tests, and `local.mjs` to run it on your computer |

[`PLAN.md`](PLAN.md) has the design notes: goals, architecture, how each creature works, and the controls.

## Publish on Cloudflare

The [Cloudflare workflow](.github/workflows/cloudflare.yml) deploys the room Worker and game on every push to `main`.
Create a Cloudflare Pages Direct Upload project named `openworld`, then add `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID` as GitHub repository secrets. After its first run, set the repository variable `ROOM_SERVER`
to the Worker URL using `wss://` and rerun the workflow to enable **Play together**. See
[`BUILD_AND_PUBLISH.md`](BUILD_AND_PUBLISH.md) for token permissions and setup details.
[`BUILD_AND_PUBLISH.md`](BUILD_AND_PUBLISH.md) has every command, including starting a repository from a fresh copy.

## Credits and license

OpenWorld is built on the engine of [Abyssal Garden](https://github.com/Noniv/abyssal-garden) by Maksymilian Dendura
(Noniv): procedural terrain, instanced foliage, culling, dynamic resolution and procedural audio. The shaders' hash
functions come from David Hoskins' [Hash without Sine](https://www.shadertoy.com/view/4djSRW).

[MIT](LICENSE): free to use, change and share. [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) lists the code by
others and its license notices.
