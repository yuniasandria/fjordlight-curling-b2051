// Fjordlight Curling - WebAudio synthesis (no audio files, no network).
// The AudioContext is created lazily on the first call after a user gesture;
// before that (and when WebAudio is unavailable) every method is a safe no-op.

const NOISE_SECONDS = 2;

export function createAudio() {
  let ctx = null;
  let master = null;
  let noiseBuffer = null;
  let muted = false;
  let gestureArmed = false;

  // Sliding-stone noise loop.
  let slideSrc = null;
  let slideFilter = null;
  let slideGain = null;

  // Brushing loop.
  let brushSrc = null;
  let brushFilter = null;
  let brushGain = null;

  function clamp(value, lo, hi) {
    return value < lo ? lo : value > hi ? hi : value;
  }

  function makeNoiseBuffer(context, seconds) {
    const len = Math.max(1, Math.floor(context.sampleRate * seconds));
    const buffer = context.createBuffer(1, len, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  function ensureContext() {
    if (ctx) return ctx;
    const AC =
      typeof window !== 'undefined'
        ? window.AudioContext || window.webkitAudioContext
        : undefined;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 1;
      master.connect(ctx.destination);
      noiseBuffer = makeNoiseBuffer(ctx, NOISE_SECONDS);
      return ctx;
    } catch (err) {
      ctx = null;
      master = null;
      noiseBuffer = null;
      return null;
    }
  }

  // Called from the input layer whenever the user interacts with the page.
  function arm() {
    gestureArmed = true;
    const c = ensureContext();
    if (c && c.state === 'suspended') {
      try {
        c.resume();
      } catch (err) {
        /* ignore: stays a no-op until a later gesture */
      }
    }
  }

  function noiseSource(context) {
    const src = context.createBufferSource();
    src.buffer = noiseBuffer;
    src.loop = true;
    return src;
  }

  // Sliding-stone noise: gain and brightness track the stone's speed (0..1).
  function slide(speed) {
    if (!gestureArmed) return;
    const context = ensureContext();
    if (!context || !noiseBuffer) return;
    try {
      if (context.state === 'suspended') context.resume();
      const s = clamp(speed, 0, 1);
      const now = context.currentTime;
      if (!slideSrc) {
        slideSrc = noiseSource(context);
        slideFilter = context.createBiquadFilter();
        slideFilter.type = 'bandpass';
        slideFilter.Q.value = 0.8;
        slideGain = context.createGain();
        slideGain.gain.value = 0;
        slideSrc.connect(slideFilter);
        slideFilter.connect(slideGain);
        slideGain.connect(master);
        try {
          slideSrc.start();
        } catch (err) {
          slideSrc = null;
          slideFilter = null;
          slideGain = null;
          return;
        }
      }
      slideGain.gain.setTargetAtTime(s * s * 0.45, now, 0.03);
      slideFilter.frequency.setTargetAtTime(350 + s * 1700, now, 0.05);
    } catch (err) {
      /* never let audio break the game */
    }
  }

  // Curling-rock clack: short noise transient plus a sine knock.
  function clack(strength) {
    if (!gestureArmed) return;
    const context = ensureContext();
    if (!context || !noiseBuffer) return;
    try {
      const k = clamp(strength, 0, 1);
      const now = context.currentTime;
      const level = 0.15 + k * 0.55;

      const burst = context.createBufferSource();
      burst.buffer = noiseBuffer;
      burst.loop = false;
      const hp = context.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 900 + k * 1500;
      const burstGain = context.createGain();
      burstGain.gain.setValueAtTime(level, now);
      burstGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
      burst.connect(hp);
      hp.connect(burstGain);
      burstGain.connect(master);
      burst.start(now);
      burst.stop(now + 0.08);

      const osc = context.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(180 + k * 260, now);
      osc.frequency.exponentialRampToValueAtTime(90, now + 0.12);
      const oscGain = context.createGain();
      oscGain.gain.setValueAtTime(level * 0.8, now);
      oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
      osc.connect(oscGain);
      oscGain.connect(master);
      osc.start(now);
      osc.stop(now + 0.2);
    } catch (err) {
      /* never let audio break the game */
    }
  }

  // Brushing: looping filtered noise while on.
  function brush(on) {
    if (!gestureArmed) return;
    const context = ensureContext();
    if (!context || !noiseBuffer) return;
    try {
      const now = context.currentTime;
      if (on) {
        if (brushSrc) {
          brushGain.gain.setTargetAtTime(0.28, now, 0.02);
          return;
        }
        brushSrc = noiseSource(context);
        brushFilter = context.createBiquadFilter();
        brushFilter.type = 'bandpass';
        brushFilter.frequency.value = 2600;
        brushFilter.Q.value = 0.7;
        brushGain = context.createGain();
        brushGain.gain.value = 0;
        brushSrc.connect(brushFilter);
        brushFilter.connect(brushGain);
        brushGain.connect(master);
        try {
          brushSrc.start();
        } catch (err) {
          brushSrc = null;
          brushFilter = null;
          brushGain = null;
          return;
        }
        brushGain.gain.setTargetAtTime(0.28, now, 0.02);
      } else if (brushSrc) {
        brushGain.gain.setTargetAtTime(0, now, 0.03);
        const src = brushSrc;
        brushSrc = null;
        brushFilter = null;
        brushGain = null;
        try {
          src.stop(now + 0.2);
        } catch (err) {
          /* already stopped */
        }
      }
    } catch (err) {
      /* never let audio break the game */
    }
  }

  // Chime: two soft sine notes.
  function chime() {
    if (!gestureArmed) return;
    const context = ensureContext();
    if (!context) return;
    try {
      const now = context.currentTime;
      const notes = [
        { freq: 660, at: 0, dur: 0.5 },
        { freq: 880, at: 0.18, dur: 0.7 },
      ];
      for (const note of notes) {
        const osc = context.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = note.freq;
        const gain = context.createGain();
        const t0 = now + note.at;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(0.12, t0 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + note.dur);
        osc.connect(gain);
        gain.connect(master);
        osc.start(t0);
        osc.stop(t0 + note.dur + 0.05);
      }
    } catch (err) {
      /* never let audio break the game */
    }
  }

  function toggleMute() {
    muted = !muted;
    if (master && ctx) {
      try {
        master.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.02);
      } catch (err) {
        /* ignore */
      }
    }
    return muted;
  }

  // Arm on the first real user gesture so the AudioContext is created inside
  // an autoplay-policy-allowed call; no-op until then.
  function attachGestureHook() {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const events = ['pointerdown', 'mousedown', 'keydown', 'touchstart'];
    const handler = () => {
      arm();
      for (const ev of events) {
        try {
          window.removeEventListener(ev, handler, true);
        } catch (err) {
          /* ignore */
        }
      }
    };
    for (const ev of events) {
      try {
        window.addEventListener(ev, handler, true);
      } catch (err) {
        /* ignore */
      }
    }
  }
  attachGestureHook();

  return {
    slide,
    clack,
    brush,
    chime,
    toggleMute,
    get muted() {
      return muted;
    },
  };
}
