// ============================================================================
// audio: the valley's ambience and the creatures' sounds, synthesized live (no sample files)
// ============================================================================
// One Web Audio graph, built on the first click / key / touch. The ambience runs on a 10 Hz timer: wind in gusts,
// leaves rustling, birdsong, water lapping when the camera is near the lake (AMB.lake), a quiet pad with chimes; with
// the camera under the water (AMB.uw) everything is muffled, the water hums and bubbles.
// Effects are short envelopes on fresh nodes: pitch-gliding "blops" for the jelly and filtered noise for splashes.
let AC, OUT, FXB, muted = false, NOISE;
const VOL = 0.8, AMB = { lake: 0, wind: 0.5, roll: 0, uw: 0 };
function mkAmb(ac) {
  const sr = ac.sampleRate;
  const N = (C, o, ...to) => { const n = new C(ac, o); for (const d of to) n.connect(d); if (n.start) n.start(); return n; };
  const G = (gain, ...to) => N(GainNode, { gain }, ...to);
  const BQ = (type, frequency, Q, ...to) => N(BiquadFilterNode, { type, frequency, Q }, ...to);
  const lfo = (frequency, depth, to) => N(OscillatorNode, { frequency }, G(depth, to));
  const buf = (secs, f) => { const n = sr * secs | 0, b = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: sr }); f(b.getChannelData(0), n); f(b.getChannelData(1), n); return b; };
  // seamless brown and white noise loops
  NOISE = buf(9, (d, n) => { for (let i = 0, b = 0; i < n + 4096; i++) { b = (b + 0.02 * (rnd() * 2 - 1)) / 1.02; if (i < n) d[i] = b * 3.5; else { const k = (i - n) / 4096; d[i - n] = d[i - n] * k + b * 3.5 * (1 - k); } } });
  const wb = buf(3, (d, n) => { for (let i = 0; i < n; i++) d[i] = rnd() * 2 - 1; });
  const ir = buf(3, (d, n) => { for (let i = 0, b = 0; i < n; i++) { const t = i / sr; b += (rnd() * 2 - 1 - b) * (0.08 + 0.5 * exp(-t * 3)); d[i] = b * (1 - exp(-t * 40)) * exp(-t * 2.2); } });
  const lim = N(DynamicsCompressorNode, { threshold: -8, knee: 6, ratio: 16, attack: 0.003, release: 0.25 }, ac.destination);
  const muf = BQ('lowpass', 20000, 0.6, lim), out = OUT = G(0, muf), wet = N(ConvolverNode, { buffer: ir }, out);
  FXB = G(1, out, G(0.25, wet));
  const src = (b, playbackRate, ...to) => N(AudioBufferSourceNode, { buffer: b, loop: true, playbackRate }, ...to);
  // wind: brown noise through a slowly moving band, in gusts; leaves: a high hiss that follows the gusts
  const wind = G(0.35, out), wf = BQ('bandpass', 420, 0.6, wind); src(NOISE, 1, wf); lfo(0.05, 160, wf.frequency); lfo(0.08, 0.12, wind.gain); lfo(0.031, 0.1, wind.gain);
  const leaves = G(0.025, out); src(wb, 1, BQ('highpass', 3200, 0.5, leaves)); lfo(0.13, 0.018, leaves.gain); lfo(0.07, 0.012, leaves.gain);
  // water lapping at the lake shore; the rumble of a rolling golem (AMB.roll)
  const lake = G(0, out), lw = G(1, lake); src(NOISE, 0.7, BQ('bandpass', 650, 1.2, lw)); lfo(0.4, 0.5, lw.gain); lfo(0.23, 0.35, lw.gain);
  const roll = G(0, out); src(NOISE, 0.6, BQ('lowpass', 260, 0.8, roll));
  // under the water: a deep, slowly swelling hum
  const hum = G(0, out), hw = G(1, hum); src(NOISE, 0.35, BQ('lowpass', 170, 1.1, hw)); lfo(0.11, 0.35, hw.gain);
  // pad: soft fifths on G with a slow beat, very quiet
  const pad = G(1, out, G(1.2, wet));
  [98, 146.83, 196, 293.66, 392].forEach((f, i) => { const g = G(0.012 - i * 0.0018, pad); N(OscillatorNode, { frequency: f }, g); N(OscillatorNode, { frequency: f + rr(0.05, 0.15) }, g); });
  const pool = (n, send, type) => Array.from({ length: n }, () => { const p = N(StereoPannerNode, {}, out, G(send, wet)), g = G(0, p); return { p, g, o: N(OscillatorNode, { type }, g) }; });
  const birds = pool(3, 0.3), chime = pool(3, 1.1);
  const play = (vs, t, f0, f1, dur, vol, att, pan) => {
    const v = vs.shift(), f = v.o.frequency, g = v.g.gain; vs.push(v);
    v.p.pan.setValueAtTime(pan, t); f.setValueAtTime(f0, t); f.exponentialRampToValueAtTime(f1, t + dur);
    g.setValueAtTime(0, t); g.linearRampToValueAtTime(vol, t + att); g.setTargetAtTime(0, t + att, (dur - att) / 4);
  };
  const NOTES = [0, 2, 4, 7, 9, 12, 14, 16]; // G major pentatonic above G4
  let tB = ac.currentTime + 2, tC = ac.currentTime + 6;
  out.gain.setTargetAtTime(VOL, ac.currentTime, 1);
  return () => {
    const t = ac.currentTime + 0.05;
    lake.gain.setTargetAtTime(0.22 * AMB.lake, t, 0.5); wind.gain.setTargetAtTime(0.2 + 0.35 * AMB.wind, t, 1); roll.gain.setTargetAtTime(AMB.roll, t, 0.06);
    muf.frequency.setTargetAtTime(AMB.uw ? 700 : 20000, t, AMB.uw ? 0.03 : 0.1); hum.gain.setTargetAtTime(AMB.uw * 0.6, t, 0.25);
    if (AMB.uw && rnd() < 0.15) { const f = rr(260, 520); play(birds, t, f, f * rr(1.5, 2.2), rr(0.05, 0.09), rr(0.02, 0.05), 0.005, rr(-0.7, 0.7)); } // a bubble
    if (t > tB) { // a bird: a phrase of 2-6 quick whistles
      const pan = rr(-0.8, 0.8), base = rr(2300, 3800), kind = rnd(); let tt = t;
      for (let n = 2 + rnd() * 5 | 0; n--;) { const f = base * rr(0.85, 1.2), d = kind < 0.5 ? rr(0.05, 0.09) : rr(0.12, 0.2); play(birds, tt, f, f * (kind < 0.5 ? rr(1.1, 1.4) : rr(0.6, 0.8)), d, rr(0.012, 0.03), 0.01, pan); tt += d + rr(0.03, 0.12); }
      tB = tt + rr(1.5, 7);
    }
    if (t > tC) { const f = 392 * 2 ** (NOTES[rnd() * 8 | 0] / 12); play(chime, t, f, f, 4, rr(0.012, 0.025), 0.02, rr(-0.5, 0.5)); tC = t + rr(4, 12); }
  };
}
// called on every click / key / touch: builds the graph once and resumes it when the browser allows
function sound() {
  if (!AC) { AC = new AudioContext({ latencyHint: 'interactive' }); setInterval(mkAmb(AC), 100); }
  if (AC.state === 'suspended' && !document.hidden) AC.resume();
}
const mute = () => { muted = !muted; if (OUT) OUT.gain.setTargetAtTime(muted ? 0 : VOL, AC.currentTime, 0.08); };
document.addEventListener('visibilitychange', () => { if (AC) document.hidden ? AC.suspend() : AC.resume(); });
// the creatures' sounds; NPCs are quieter than the one you play
function mkSfx() {
  const blop = (f0, f1, dur, vol, type = 'sine', pan = 0, at = 0) => {
    if (!FXB) return;
    const t = AC.currentTime + at, o = new OscillatorNode(AC, { type, frequency: f0 }), g = new GainNode(AC, { gain: 0 }), p = new StereoPannerNode(AC, { pan });
    o.connect(g).connect(p).connect(FXB);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.setTargetAtTime(0, t + 0.01, dur / 3.5);
    o.start(t); o.stop(t + dur * 2.5);
  };
  const hiss = (f, q, dur, vol, f1 = f, at = 0) => {
    if (!FXB) return;
    const t = AC.currentTime + at, s = new AudioBufferSourceNode(AC, { buffer: NOISE, playbackRate: 2.5 }), b = new BiquadFilterNode(AC, { type: 'bandpass', frequency: f, Q: q }), g = new GainNode(AC, { gain: 0 });
    s.connect(b).connect(g).connect(FXB);
    b.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.setTargetAtTime(0, t + 0.02, dur / 3);
    s.start(t, rnd() * 5); s.stop(t + dur * 2.5);
  };
  const TUNE = [0, 4, 7, 4, 9, 7, 4, 2, 0, 2, 4, 7, 12, 9, 7, 4];
  return {
    jump: (npc, k) => blop(npc ? 520 : 260, (npc ? 950 : 560) * (0.85 + k * 0.4), 0.16, (npc ? 0.04 : 0.11) * (0.5 + k * 0.5)),
    land: (npc, v) => { const k = min(1, v / 14) * (npc ? 0.35 : 1); blop(170 + rnd() * 40, 70, 0.14, 0.22 * k); hiss(900, 0.8, 0.1, 0.1 * k, 400); },
    thud: (npc, v) => { const k = min(1, v / 10) * (npc ? 0.35 : 1); blop(95, 32, 0.45, 0.45 * k); hiss(260, 0.7, 0.3, 0.22 * k, 90); },
    splash: (k) => { hiss(1800, 0.5, 0.45, 0.22 * k, 700); hiss(500, 1.2, 0.3, 0.12 * k); for (let i = 0; i < 4; i++) { const f = rr(500, 1300); blop(f, f * 1.8, 0.06, 0.04 * k, 'sine', rr(-0.5, 0.5), 0.08 + i * rr(0.04, 0.1)); } },
    pound: () => { blop(130, 34, 0.55, 0.5); hiss(320, 0.7, 0.7, 0.28, 120); },
    whoosh: () => hiss(500, 1.5, 0.35, 0.12, 2400),
    flap: () => hiss(650, 1.2, 0.14, 0.07, 1500),
    bounce: (npc) => blop(200, 700, 0.4, npc ? 0.06 : 0.22, 'triangle'),
    collect: (n) => { [0, 4, 7, 12].forEach((s, i) => { const f = 784 * 2 ** ((s + (n % 3) * 2) / 12); blop(f, f, 0.6, 0.07, 'sine', 0, i * 0.07); blop(f * 2, f * 2, 0.4, 0.02, 'sine', 0, i * 0.07); }); },
    friend: () => [0, 4, 7, 12, 16].forEach((s, i) => { const f = 523 * 2 ** (s / 12); blop(f, f * 1.02, 0.5, 0.06, 'triangle', 0, i * 0.08); }),
    pow: () => { blop(700, 180, 0.14, 0.16, 'triangle'); hiss(2200, 0.8, 0.12, 0.16, 700); },
    note: (k, i) => { const f = 523 * 2 ** (TUNE[i % 16] / 12); blop(f, f, 0.4, 0.07 * k, 'triangle'); blop(f * 2, f * 2, 0.25, 0.015 * k); },
    // voices: a slime's chirp, a bird's tweet and song, a golem's grumble, a frog's croak; k 1 = startled or hurt
    chirp: (i, scared) => blop(650 + i * 70, scared ? 1500 : 1000 + i * 60, scared ? 0.08 : 0.12, scared ? 0.05 : 0.025, 'sine', rr(-0.6, 0.6)),
    tweet: (npc, k) => { const f = rr(2600, 3400); blop(f, f * (k ? 1.5 : 0.8), k ? 0.07 : 0.1, npc ? 0.025 : 0.05, 'sine', rr(-0.5, 0.5)); },
    sing: (npc) => { const b = rr(2300, 3300), v = npc ? 0.025 : 0.06; let at = 0; for (let n = 3 + rnd() * 4 | 0; n--;) { const f = b * rr(0.85, 1.25), d = rr(0.06, 0.16); blop(f, f * rr(0.7, 1.4), d, v, 'sine', 0, at); at += d + rr(0.03, 0.09); } },
    grunt: (npc, k) => { const v = npc ? 0.08 : 0.16; blop(k ? 150 : 95, k ? 70 : 60, 0.35, v, 'triangle'); hiss(180, 1, 0.3, v * 0.6, 120); },
    croak: (npc, k) => { const v = npc ? 0.025 : 0.05, f = k ? 330 : 210; blop(f, f * 0.7, 0.07, v, 'square'); blop(f * 1.1, f * 0.75, 0.09, v, 'square', 0, 0.1); },
    tongue: () => { hiss(1500, 2, 0.12, 0.12, 4500); blop(300, 1200, 0.07, 0.05, 'sine', 0, 0.02); blop(900, 250, 0.08, 0.04, 'sine', 0, 0.22); },
    // the camera going under the water, and coming back up
    plunge: () => { blop(320, 70, 0.4, 0.2); hiss(900, 0.7, 0.35, 0.14, 200); for (let i = 0; i < 5; i++) { const f = rr(250, 500); blop(f, f * 2, 0.07, 0.05, 'sine', rr(-0.6, 0.6), 0.1 + i * rr(0.05, 0.1)); } },
    surface: () => { hiss(2400, 0.6, 0.3, 0.12, 900); blop(500, 900, 0.08, 0.04, 'sine', 0, 0.03); },
  };
}
