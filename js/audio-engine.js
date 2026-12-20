(function () {
  let ctx = null;
  let songStartAudioTime = 0;
  let muted = false;

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function ensureContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) ctx = new AudioCtx();
    if (ctx.state === "suspended") ctx.resume();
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

  function playNote(midi, holdMs) {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    try {
      const now = c.currentTime;
      const freq = midiToFreq(midi);
      const decaySec = Math.min(1.4, Math.max(0.28, (holdMs || 0) / 1000 + 0.28));

      const osc1 = c.createOscillator();
      const osc2 = c.createOscillator();
      const gain = c.createGain();

      osc1.type = "triangle";
      osc1.frequency.setValueAtTime(freq, now);
      osc2.type = "sine";
      osc2.frequency.setValueAtTime(freq * 2, now);

      const gain2 = c.createGain();
      gain2.gain.setValueAtTime(0.18, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.28, now + 0.006);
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
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + (isGo ? 0.24 : 0.12));
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now);
      osc.stop(now + (isGo ? 0.26 : 0.14));
    } catch (_) {}
  }

  function setMuted(flag) {
    muted = Boolean(flag);
    return muted;
  }

  function isMuted() {
    return muted;
  }

  window.PianoAudio = {
    unlock,
    startSongClock,
    getSongTimeMs,
    playNote,
    playMiss,
    playCountdown,
    setMuted,
    isMuted
  };
})();
