(function () {
  let ctx = null;
  let songStartAudioTime = 0;
  let muted = false;
  let bgmTimer = null;

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function ensureContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) ctx = new AudioCtx();
    if (ctx.state && ctx.state !== "running" && ctx.resume) {
      try {
        const p = ctx.resume();
        if (p && typeof p.catch === "function") p.catch(() => {});
      } catch (_) {}
    }
    return ctx;
  }

  function unlock() {
    const c = ensureContext();
    if (!c) return false;
    try {
      const buf = c.createBuffer(1, 1, 22050);
      const src = c.createBufferSource();
      src.buffer = buf;
      src.connect(c.destination);
      src.start(0);
    } catch (_) {}
    return true;
  }

  function startSongClock(countdownMs) {
    const c = ensureContext();
    const nowSec = c ? c.currentTime : performance.now() / 1000;
    songStartAudioTime = nowSec + (countdownMs / 1000);
    return songStartAudioTime;
  }

  function getSongTimeMs() {
    const nowSec = ctx ? ctx.currentTime : performance.now() / 1000;
    return (nowSec - songStartAudioTime) * 1000;
  }

  function scheduleBackingTone(c, midi, whenSec, durSec, volume) {
    try {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(midiToFreq(midi), whenSec);

      gain.gain.setValueAtTime(0.0001, whenSec);
      gain.gain.linearRampToValueAtTime(volume, whenSec + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, whenSec + durSec);

      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(whenSec);
      osc.stop(whenSec + durSec + 0.02);
    } catch (_) {}
  }

  function scheduleKick(c, whenSec) {
    try {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(128, whenSec);
      osc.frequency.exponentialRampToValueAtTime(42, whenSec + 0.11);

      gain.gain.setValueAtTime(0.16, whenSec);
      gain.gain.exponentialRampToValueAtTime(0.0001, whenSec + 0.13);

      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(whenSec);
      osc.stop(whenSec + 0.14);
    } catch (_) {}
  }

  function scheduleHiHat(c, whenSec) {
    try {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(6800, whenSec);
      gain.gain.setValueAtTime(0.025, whenSec);
      gain.gain.exponentialRampToValueAtTime(0.0001, whenSec + 0.035);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(whenSec);
      osc.stop(whenSec + 0.04);
    } catch (_) {}
  }

  function stopBackingTrack() {
    if (bgmTimer !== null) {
      clearInterval(bgmTimer);
      bgmTimer = null;
    }
  }

  function startBackingTrack(song) {
    stopBackingTrack();
    if (!song || !song.chordProg || !song.bpm) return;
    const c = ensureContext();
    if (!c) return;

    const beatSec = 60 / song.bpm;
    const halfBeatSec = beatSec / 2;
    const totalHalfBeats = Math.ceil((song.durationMs / 1000) / halfBeatSec);
    let nextStep = 0;

    function scheduleAhead() {
      if (muted || !ctx) return;
      const horizon = ctx.currentTime + 0.25;
      while (nextStep < totalHalfBeats) {
        const whenSec = songStartAudioTime + nextStep * halfBeatSec;
        if (whenSec > horizon) break;
        if (whenSec >= ctx.currentTime - 0.05) {
          const beatIdx = Math.floor(nextStep / 2);
          const isOnBeat = nextStep % 2 === 0;
          const chordIdx = Math.floor(beatIdx / 2) % song.chordProg.length;
          const chord = song.chordProg[chordIdx];

          if (isOnBeat) {
            if (beatIdx % 2 === 0) {
              scheduleKick(ctx, whenSec);
              // Warm bass root note
              scheduleBackingTone(ctx, chord[0] - 12, whenSec, beatSec * 1.6, 0.09);
            } else {
              scheduleHiHat(ctx, whenSec);
            }
            // Soft chord pad note
            const toneIdx = beatIdx % chord.length;
            scheduleBackingTone(ctx, chord[toneIdx], whenSec, beatSec * 0.85, 0.065);
          } else {
            // Light off-beat arpeggio shimmer
            const toneIdx = (nextStep % chord.length);
            scheduleBackingTone(ctx, chord[toneIdx] + 12, whenSec, halfBeatSec * 0.9, 0.035);
            scheduleHiHat(ctx, whenSec);
          }
        }
        nextStep += 1;
      }
      if (nextStep >= totalHalfBeats) {
        stopBackingTrack();
      }
    }

    scheduleAhead();
    bgmTimer = setInterval(scheduleAhead, 80);
  }

  function playNote(midi, holdMs) {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    try {
      const now = c.currentTime;
      const freq = midiToFreq(midi);
      const decaySec = Math.min(1.4, Math.max(0.32, (holdMs || 0) / 1000 + 0.32));

      const osc1 = c.createOscillator();
      const osc2 = c.createOscillator();
      const gain = c.createGain();
      const gain2 = c.createGain();

      osc1.type = "triangle";
      osc1.frequency.setValueAtTime(freq, now);
      osc2.type = "sine";
      osc2.frequency.setValueAtTime(freq * 2, now);
      gain2.gain.setValueAtTime(0.22, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.32, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, now + decaySec);

      osc1.connect(gain);
      osc2.connect(gain2);
      gain2.connect(gain);
      gain.connect(c.destination);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + decaySec + 0.02);
      osc2.stop(now + decaySec + 0.02);
    } catch (_) {}
  }

  function playMiss() {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    try {
      const now = c.currentTime;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(115, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.14);
      gain.gain.setValueAtTime(0.14, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now);
      osc.stop(now + 0.16);
    } catch (_) {}
  }

  function playCountdown(isGo) {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    try {
      const now = c.currentTime;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(isGo ? 880 : 523.25, now);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.24 : 0.12));
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now);
      osc.stop(now + (isGo ? 0.26 : 0.14));
    } catch (_) {}
  }

  function setMuted(flag) {
    muted = Boolean(flag);
    if (!muted) {
      unlock();
    }
    return muted;
  }

  function isMuted() {
    return muted;
  }

  window.PianoAudio = {
    unlock,
    startSongClock,
    getSongTimeMs,
    startBackingTrack,
    stopBackingTrack,
    playNote,
    playMiss,
    playCountdown,
    setMuted,
    isMuted
  };
})();
