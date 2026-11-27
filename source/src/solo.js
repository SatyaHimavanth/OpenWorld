const ADVENTURES = {
  vale: ['Pip', 'Meadow Circuit', 'Befriend a wild creature', 1, 4, 'Sticky Grip', 'Slimes use 30% less climbing stamina.',
    'Touch the five trail lights in order within 45 seconds. Any creature can race.'],
  coast: ['Ripple', 'Pearl Dive', 'Swim underwater for 4 seconds as a Frog', 4, 5, 'Tide Stroke', 'Frogs swim 25% faster.',
    'Dive for four submerged pearls in any order as a Frog. There is no timer.'],
  snow: ['Puff', 'Ridge Flight', 'Fly for 5 seconds as a Bird', 5, 6, 'Second Wind', 'Birds use 25% less stamina while flapping.',
    'Fly through five ridge beacons as a Bird. Use the hillside to rest between climbs.'],
  marsh: ['Mote', 'Firefly Watch', 'Dance with another creature for 3 seconds', 3, 5, 'Spring Legs', 'Frogs jump 15% higher.',
    'Follow the green lights and catch five fireflies as a Frog. The fireflies only emerge at night.'],
  canyon: ['Flint', 'Mesa Marks', 'Roll for 4 seconds as a Golem', 4, 6, 'Long Throw', 'Golems throw stones 25% faster.',
    'As a Golem, hit three glowing targets with stones. Stand about 4–6 metres away and face each one.']
};
const ADVENTURE = ADVENTURES[MAP_ID];
const TRIAL_SPECIES = [null, 3, 1, 3, 2][Object.keys(ADVENTURES).indexOf(MAP_ID)];

function makeSolo(game, play, night, inRoom) {
  const [name, trial, prep, need, cost, skill, perk, rules] = ADVENTURE;
  const key = 'slimevaleSolo-' + MAP_ID, stats = { stage: 0, progress: 0, best: 0, orbs: [] };
  try {
    const raw = JSON.parse(localStorage.getItem(key) || 'null');
    if (raw && Number.isInteger(raw.stage) && raw.stage >= 0 && raw.stage <= 4) {
      stats.stage = raw.stage;
      stats.progress = clamp(Number(raw.progress) || 0, 0, need);
      stats.best = max(0, Number(raw.best) || 0);
      if (Array.isArray(raw.orbs)) stats.orbs = [...new Set(raw.orbs.filter(i => Number.isInteger(i) && i >= 0 && i < game.nOrb))];
    }
  } catch (e) { console.warn('Could not read the regional journal', e); }
  const save = () => {
    try { localStorage.setItem(key, JSON.stringify(stats)); }
    catch (e) { console.warn('Could not save the regional journal', e); }
  };
  const jd = $('jd'), jg = $('jg'), jo = $('jo'), retry = $('jr'), talk = $('tk'), beacon = $('qb'), photoButton = $('jphoto');
  const [gx, gz] = GUIDE.slice(1);
  const guideY = game.ground(gx, gz) + 1.15;
  const coords = REGION.sites || [[8, 24], [5, 13], [22, 18], [23, 33], [10, 40]];
  const spots = coords.slice(0, MAP_ID === 'coast' ? 4 : MAP_ID === 'canyon' ? 3 : 5).map(([x, z], i) => {
    const h = game.ground(x, z);
    const y = MAP_ID === 'coast' ? min(WL - 0.9, h + 0.85) : max(WL, h) + (MAP_ID === 'snow' ? [3, 5, 4, 7, 3][i] : MAP_ID === 'marsh' ? 1.35 : 0.8);
    return [x, y, z];
  });
  let active = false, elapsed = 0, cleared = [], dirty = 0, wasRoom = false, written = '', previous = '';
  const dist = (p, [x, y, z]) => hypot(p.x - x, p.y - y, p.z - z);
  const nearGuide = () => dist(game.P, [gx, guideY, gz]) < 4;
  const giveNotice = (message) => { game.toast(message); game.sfx.collect(2); };
  const next = () => { stats.stage++; dirty = 0; save(); };
  game.setOrbs(Uint8Array.from({ length: game.nOrb }, (_, i) => +!stats.orbs.includes(i)));
  game.onSoloOrb = i => { stats.orbs.push(i); save(); };
  const requirements = () => TRIAL_SPECIES === null || game.P.sp === TRIAL_SPECIES;
  const start = () => {
    if (inRoom() || stats.stage < 2) return false;
    if (!requirements()) { giveNotice('Choose ' + SPEC[TRIAL_SPECIES].n + ' before starting ' + trial + '.'); return false; }
    if (MAP_ID === 'marsh') night();
    active = true; elapsed = 0; cleared = spots.map(() => false);
    giveNotice(rules);
    return true;
  };
  const finish = (i) => {
    cleared[i] = true;
    if (!cleared.every(Boolean)) { game.sfx.collect(2 + cleared.filter(Boolean).length); return; }
    active = false;
    const seconds = max(0.1, elapsed);
    if (!stats.best || seconds < stats.best) stats.best = seconds;
    if (stats.stage === 2) next(); else save();
    giveNotice(trial + ' completed! Return to ' + name + ' once you have ' + cost + ' regional orbs.');
  };
  game.trialStone = (stone) => {
    if (!active || inRoom() || MAP_ID !== 'canyon' || stone.by !== game.P) return false;
    const i = spots.findIndex((p, i) => !cleared[i] && dist(stone, p) < 1.25);
    if (i < 0) return false;
    finish(i);
    return true;
  };
  const ask = () => {
    if (inRoom() || !nearGuide()) return;
    if (!stats.stage) { next(); giveNotice(name + ': ' + prep + ', then return to me.'); }
    else if (stats.stage === 1) giveNotice(name + ': ' + prep + '.');
    else if (stats.stage === 2 && !active) start();
    else if (stats.stage === 3 && stats.orbs.length >= cost) { next(); giveNotice('Unlocked: ' + skill + '. ' + perk); }
    else if (stats.stage === 3) giveNotice(name + ': Find ' + (cost - stats.orbs.length) + ' more orbs here.');
    else if (stats.stage === 4) giveNotice(name + ': ' + skill + ' is yours. Try beating your journal time!');
  };
  const prepNow = (p, dt) => {
    if (MAP_ID === 'vale') return +game.S.some(s => s.friend);
    if (MAP_ID === 'coast') return p.sp === 3 && p.sub > 0.96 ? dt : 0;
    if (MAP_ID === 'snow') return p.sp === 1 && p.fly ? dt : 0;
    if (MAP_ID === 'marsh') return p.dance > 0 ? dt : 0;
    return p.sp === 2 && p.roll && hypot(p.vx, p.vz) > 2 ? dt : 0;
  };
  talk.onclick = ask;
  retry.onclick = () => { if (stats.stage >= 3 && start()) play(); };
  jd.textContent = REGION.name + ' · ' + name + ' · ' + trial;
  game.soloMarks = [];
  return {
    ask,
    progress: stats, spots,
    tick(dt, menu, darkness) {
      const p = game.P, out = inRoom(), marks = game.soloMarks;
      game.perk = !out && stats.stage === 4;
      if (out && !wasRoom) { active = false; if (dirty) { save(); dirty = 0; } }
      wasRoom = out;
      if (!out && !menu) {
        if (active) elapsed += dt;
        if (stats.stage === 1) {
          const gain = prepNow(p, dt);
          if (gain) { stats.progress = min(need, stats.progress + gain); dirty += dt; }
          if (stats.progress >= need) { next(); giveNotice('Return to ' + name + ' to start ' + trial + '.'); }
          else if (dirty >= 1) { save(); dirty = 0; }
        }
        if (active && !requirements()) { active = false; giveNotice('Creature changed. Talk to ' + name + ' to try again.'); }
        if (active && MAP_ID === 'vale' && elapsed > 45) { active = false; giveNotice('Time is up. Talk to ' + name + ' to try again.'); }
        if (active && MAP_ID !== 'canyon' && (MAP_ID !== 'marsh' || darkness > 0.58)) {
          const i = MAP_ID === 'coast' ? spots.findIndex((spot, n) => !cleared[n] && dist(p, spot) < 1.65) : cleared.indexOf(false);
          if (i >= 0 && dist(p, spots[i]) < (MAP_ID === 'snow' ? 3.2 : 1.8) && (MAP_ID !== 'snow' || p.fly) && (MAP_ID !== 'coast' || p.sub > 0.9)) finish(i);
        }
      }
      talk.classList.toggle('on', !out && !menu && nearGuide());
      const objective = !stats.stage ? 'Find ' + name + ' near the start.'
        : stats.stage === 1 ? prep + ' · ' + min(need, floor(stats.progress)) + '/' + need
        : stats.stage === 2 ? rules : stats.stage === 3 ? 'Collect ' + cost + ' regional orbs, then report to ' + name + '.' : 'Complete · ' + skill;
      if (!out && !active && (stats.stage === 0 || stats.stage === 2 || (stats.stage === 3 && stats.orbs.length >= cost))) marks.splice(0, marks.length, gx, guideY + 0.55, gz, 0.4, 1.05, 0.85);
      else {
        marks.length = 0;
        if (active && !out && (MAP_ID !== 'marsh' || darkness > 0.58)) {
          for (let i = 0; i < spots.length; i++) if (!cleared[i] && (MAP_ID === 'coast' || MAP_ID === 'canyon' || i === cleared.indexOf(false))) {
            marks.push(...spots[i], ...(MAP_ID === 'marsh' ? [0.65, 1.3, 0.3] : [1.35, 0.86, 0.25]));
          }
        }
      }
      const playText = active ? trial + ' · ' + cleared.filter(Boolean).length + '/' + spots.length + (MAP_ID === 'vale' ? ' · ' + max(0, Math.ceil(45 - elapsed)) + ' s' : '')
        : !out && !menu && stats.stage < 4 ? stats.stage === 2 ? 'Speak to ' + name + ' to start ' + trial + '.' : objective : '';
      if (previous !== playText) beacon.textContent = previous = playText;
      const text = out ? 'Solo activities and unlocks are paused while in a room.' : objective + '\n' + stats.orbs.length + '/' + game.nOrb + ' orbs · ' + (stats.stage === 4 ? 'Unlocked: ' : 'Reward: ') + skill + ' — ' + perk;
      const best = stats.best ? 'Best trial time: ' + stats.best.toFixed(1) + ' s' : 'No trial time recorded.';
      if (written !== text + best) { written = text + best; jg.textContent = text; jo.textContent = best; }
      retry.hidden = out || stats.stage < 3;
      retry.disabled = !requirements();
      photoButton.disabled = out;
    }
  };
}
