// Tiny WebAudio bleeps: no audio files, everything is synthesized.
// Sounds: scan ping, jump whoosh, discovery chime, damage thud, win fanfare.

let ctx = null;
let muted = false;
try {
  muted = localStorage.getItem('starfall-muted') === '1';
} catch {
  muted = false;
}

function ensureCtx() {
  if (ctx) return ctx;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  } catch {
    ctx = null;
  }
  return ctx;
}

function tone(freq, { type = 'sine', dur = 0.15, gain = 0.08, slide = 0, delay = 0 } = {}) {
  const ac = ensureCtx();
  if (!ac || muted) return;
  try {
    const t0 = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t0 + dur);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  } catch {
    // Audio is decoration; never let it break the game.
  }
}

export function isMuted() {
  return muted;
}

export function toggleMute() {
  muted = !muted;
  try {
    localStorage.setItem('starfall-muted', muted ? '1' : '0');
  } catch {
    // ignore storage failures
  }
  return muted;
}

export const sfx = {
  scan() { tone(880, { dur: 0.25, slide: 440, gain: 0.06 }); },
  chart() { tone(660, { dur: 0.12 }); tone(990, { dur: 0.18, delay: 0.09 }); },
  jump() { tone(220, { type: 'sawtooth', dur: 0.35, slide: 330, gain: 0.045 }); },
  arrive() { tone(523, { dur: 0.12 }); tone(784, { dur: 0.16, delay: 0.08 }); },
  good() { tone(784, { dur: 0.12 }); tone(1046, { dur: 0.2, delay: 0.08 }); },
  bad() { tone(140, { type: 'square', dur: 0.25, slide: -60, gain: 0.06 }); },
  dock() { tone(440, { dur: 0.1 }); tone(440, { dur: 0.1, delay: 0.12 }); },
  win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, { dur: 0.22, delay: i * 0.12, gain: 0.07 })); },
  lose() { tone(330, { dur: 0.3, slide: -160, gain: 0.06 }); tone(165, { dur: 0.4, delay: 0.2, slide: -60, gain: 0.06 }); },
};
