// Tiny code-generated sound (WebAudio blips, no audio files): a scan tick, a discovery
// chime, a hit thud and a click. The context is created lazily on the first user
// gesture (browsers block audio before that); M toggles mute.

export function createAudio() {
  let context = null;
  let muted = false;

  function ensure() {
    if (context === null) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) context = new AC();
      } catch {
        context = null;
      }
    }
    if (context !== null && context.state === 'suspended') context.resume();
    return context;
  }

  function tone(freq, dur, type, gain, when) {
    const ac = ensure();
    if (ac === null || muted) return;
    const osc = ac.createOscillator();
    const amp = ac.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    const t0 = ac.currentTime + (when || 0);
    amp.gain.setValueAtTime(0, t0);
    amp.gain.linearRampToValueAtTime(gain, t0 + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(amp);
    amp.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  // Gentle ambient pad: four slow oscillators cycling soft chords (code only, no
  // audio files). Frequencies glide between chords so there are no clicks; the pad
  // starts on the first user gesture and follows the same mute as the bleeps.
  const CHORDS = [
    [130.81, 164.81, 196.0, 246.94], // Cmaj9
    [110.0, 130.81, 164.81, 196.0], // Am7
    [87.31, 130.81, 174.61, 220.0], // Fmaj7
    [98.0, 146.83, 196.0, 246.94], // G6
  ];
  let music = null;
  function startMusic() {
    const ac = ensure();
    if (ac === null || music !== null) return;
    try {
      const gain = ac.createGain();
      gain.gain.value = muted ? 0 : 0.04;
      gain.connect(ac.destination);
      const oscs = CHORDS[0].map((freq, i) => {
        const osc = ac.createOscillator();
        osc.type = i % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = freq;
        const g = ac.createGain();
        g.gain.value = i === 0 ? 0.5 : 0.32;
        osc.connect(g);
        g.connect(gain);
        osc.start();
        return osc;
      });
      let chord = 0;
      const timer = setInterval(() => {
        if (music === null) return;
        chord = (chord + 1) % CHORDS.length;
        CHORDS[chord].forEach((freq, i) => {
          oscs[i].frequency.setTargetAtTime(freq, ac.currentTime, 1.5);
        });
      }, 8000);
      music = { gain, oscs, timer };
    } catch {
      music = null;
    }
  }

  return {
    unlock() {
      ensure();
      startMusic();
    },
    musicOn() {
      return music !== null;
    },
    click() {
      tone(660, 0.07, 'sine', 0.08);
    },
    scanTick() {
      tone(880, 0.05, 'sine', 0.05);
    },
    chime() {
      tone(523, 0.16, 'sine', 0.12);
      tone(784, 0.24, 'sine', 0.12, 0.09);
      tone(1047, 0.3, 'sine', 0.09, 0.18);
    },
    thud() {
      tone(110, 0.22, 'triangle', 0.16);
      tone(70, 0.28, 'sine', 0.12, 0.02);
    },
    refuel() {
      tone(440, 0.08, 'sine', 0.05);
    },
    toggleMute() {
      muted = !muted;
      if (music !== null) {
        music.gain.gain.setTargetAtTime(muted ? 0 : 0.04, music.gain.context.currentTime, 0.2);
      }
      return muted;
    },
    isMuted() {
      return muted;
    },
  };
}
