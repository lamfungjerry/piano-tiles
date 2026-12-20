(function () {
  const LANE_COLORS = ["#ec4899", "#facc15", "#a855f7", "#4ade80"];
  let audioCtx = null;
  let clickBuffer = null;

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function ensureAudioUnlocked() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    if (!audioCtx) {
      audioCtx = new AudioCtx();
      clickBuffer = null;
    }
    if (audioCtx.state && audioCtx.state !== "running" && audioCtx.resume) {
      try {
        const p = audioCtx.resume();
        if (p && typeof p.catch === "function") p.catch(() => {});
      } catch (_) {}
    }
    try {
      const buf = audioCtx.createBuffer(1, 1, 22050);
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(audioCtx.destination);
      src.start(0);
    } catch (_) {}
    return true;
  }

  function triggerPianoTone(freq) {
    if (!audioCtx) return;
    try {
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.22, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.2);
    } catch (_) {}
  }

  function playKeyTone(freq) {
    if (!ensureAudioUnlocked() || !audioCtx) return;
    if (audioCtx.state && audioCtx.state !== "running" && audioCtx.resume) {
      try {
        const p = audioCtx.resume();
        if (p && typeof p.then === "function") {
          p.then(() => triggerPianoTone(freq)).catch(() => {});
          return;
        }
      } catch (_) {}
    }
    triggerPianoTone(freq);
  }

  // Unpitched dual-layer tactile click (sub-thump + mechanical snap, zero tonal pitch so it never clashes with music)
  function triggerTactileClick(cfg) {
    if (!audioCtx) return;
    try {
      const now = audioCtx.currentTime;
      const durSec = Math.max(0.008, cfg.clickMs / 1000);

      // Layer 1: Ultra-short low-frequency tactile thump (mimics Taptic Engine impulse)
      const osc = audioCtx.createOscillator();
      const thumpGain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(cfg.thumpStartHz, now);
      osc.frequency.exponentialRampToValueAtTime(cfg.thumpEndHz, now + durSec);

      thumpGain.gain.setValueAtTime(0.001, now);
      thumpGain.gain.linearRampToValueAtTime(cfg.gain, now + 0.0015);
      thumpGain.gain.exponentialRampToValueAtTime(0.001, now + durSec + 0.005);

      osc.connect(thumpGain);
      thumpGain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + durSec + 0.008);

      // Layer 2: Crisp 12ms mechanical switch snap
      const sampleRate = audioCtx.sampleRate || 44100;
      if (!clickBuffer) {
        const len = Math.floor(sampleRate * 0.012);
        clickBuffer = audioCtx.createBuffer(1, len, sampleRate);
        const data = clickBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) {
          const env = Math.pow(1 - i / len, 3.6);
          data[i] = (Math.random() * 2 - 1) * env * 0.5;
        }
      }
      const src = audioCtx.createBufferSource();
      src.buffer = clickBuffer;

      const filter = audioCtx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(2200, now);
      filter.Q.setValueAtTime(1.4, now);

      const snapGain = audioCtx.createGain();
      snapGain.gain.setValueAtTime(cfg.gain * 0.55, now);

      src.connect(filter);
      filter.connect(snapGain);
      snapGain.connect(audioCtx.destination);
      src.start(now);
    } catch (_) {}
  }

  function playTactileClick(cfg) {
    if (!ensureAudioUnlocked() || !audioCtx) return;
    if (audioCtx.state && audioCtx.state !== "running" && audioCtx.resume) {
      try {
        const p = audioCtx.resume();
        if (p && typeof p.then === "function") {
          p.then(() => triggerTactileClick(cfg)).catch(() => {});
          return;
        }
      } catch (_) {}
    }
    triggerTactileClick(cfg);
  }

  function createControllerUI(options) {
    const keysWrap = options.keysWrap;
    const previewCanvas = options.previewCanvas;
    const laneCount = options.laneCount;
    const onKeyChange = options.onKeyChange;
    const vibrateMs = ConfigGuard.getConfig("CONTROLLER.VIBRATE_MS");
    const defaultSfxMode = ConfigGuard.getConfig("CONTROLLER.DEFAULT_SFX_MODE");
    const storagePrefix = ConfigGuard.getConfig("STORAGE_PREFIX");
    const tactileCfg = {
      thumpStartHz: ConfigGuard.getConfig("CONTROLLER.TACTILE_THUMP_START_HZ"),
      thumpEndHz: ConfigGuard.getConfig("CONTROLLER.TACTILE_THUMP_END_HZ"),
      clickMs: ConfigGuard.getConfig("CONTROLLER.TACTILE_CLICK_MS"),
      gain: ConfigGuard.getConfig("CONTROLLER.TACTILE_GAIN")
    };
    const previewFreqs = ConfigGuard.getConfig("CONTROLLER.PREVIEW_FREQS");
    const baseApproachMs = ConfigGuard.getConfig("GAME.APPROACH_TIME_MS");
    const defaultTileHeight = ConfigGuard.getConfig("GAME.DEFAULT_TILE_HEIGHT");
    const rampStartMul = ConfigGuard.getConfig("GAME.RAMP_START_MUL");
    const rampEndMul = ConfigGuard.getConfig("GAME.RAMP_END_MUL");

    const sfxStorageKey = storagePrefix + "ctrl_sfx_mode";
    let sfxMode = defaultSfxMode; // "piano" | "click" | "off"
    try {
      const savedMode = window.localStorage ? window.localStorage.getItem(sfxStorageKey) : null;
      if (savedMode === "piano" || savedMode === "click" || savedMode === "off") {
        sfxMode = savedMode;
      }
    } catch (_) {}

    function persistSfxMode(mode) {
      try {
        if (window.localStorage) window.localStorage.setItem(sfxStorageKey, mode);
      } catch (_) {}
    }

    let previewEnabled = true;
    let isLocked = false;
    let destroyed = false;

    // Mobile falling-tile preview state
    let previewCtx = previewCanvas && previewCanvas.getContext ? previewCanvas.getContext("2d") : null;
    let previewRaf = null;
    let previewSong = null;
    let previewAnchorSongMs = 0;
    let previewAnchorPerfMs = 0;
    let previewClockRate = 1.0;
    let previewSpeedMul = 1.0;
    let previewSpeedMode = "fixed";
    let previewTileH = defaultTileHeight;
    let previewIsYouTube = false;
    let previewPaused = false;
    let previewPausedAtMs = 0;
    let previewIntroEndMs = 0;
    let previewIntroStepMs = 500;

    function getPreviewSongMs() {
      if (previewPaused) return previewPausedAtMs;
      return previewAnchorSongMs + (performance.now() - previewAnchorPerfMs) * previewClockRate;
    }

    keysWrap.innerHTML = "";
    keysWrap.style.gridTemplateColumns = `repeat(${laneCount}, 1fr)`;

    const keyEls = [];
    const rippleEls = [];
    for (let i = 0; i < laneCount; i++) {
      const el = document.createElement("div");
      el.className = "ctrl-key";
      el.dataset.lane = String(i % 4);
      el.dataset.idx = String(i);
      el.innerHTML = `<span class="key-beam"></span><span class="key-hitbar"></span><span class="key-ripple"></span><span class="key-label">${i + 1}</span>`;
      keysWrap.appendChild(el);
      keyEls.push(el);
      rippleEls.push(el.querySelector ? el.querySelector(".key-ripple") : null);
    }

    const activeTouches = new Map();
    const laneCounts = new Array(laneCount).fill(0);
    let mouseDownLane = -1;

    function getLaneAtPoint(x, y) {
      if (!document.elementFromPoint) return -1;
      const target = document.elementFromPoint(x, y);
      if (!target) return -1;
      const keyEl = target.classList && target.classList.contains("ctrl-key")
        ? target
        : (target.closest ? target.closest(".ctrl-key") : null);
      if (!keyEl) return -1;
      return keyEls.indexOf(keyEl);
    }

    function findNearestSongMidi(lane) {
      if (!previewSong || !Array.isArray(previewSong.notes)) return null;
      const songMs = getPreviewSongMs();
      let bestMidi = null;
      let bestDiff = 420;
      for (let i = 0; i < previewSong.notes.length; i++) {
        const n = previewSong.notes[i];
        if ((n.lane % laneCount) !== lane || typeof n.midi !== "number") continue;
        const diff = Math.abs(n.t - songMs);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestMidi = n.midi;
        }
      }
      return bestMidi;
    }

    function triggerVisualTactile(lane, clientX, clientY) {
      const keyEl = keyEls[lane];
      const rippleEl = rippleEls[lane];
      if (rippleEl && keyEl) {
        if (typeof clientX === "number" && typeof clientY === "number" && keyEl.getBoundingClientRect) {
          const rect = keyEl.getBoundingClientRect();
          if (rect && rect.width > 0 && rect.height > 0) {
            const rx = Math.max(8, Math.min(rect.width - 8, clientX - rect.left));
            const ry = Math.max(8, Math.min(rect.height - 8, clientY - rect.top));
            rippleEl.style.left = `${rx}px`;
            rippleEl.style.top = `${ry}px`;
          }
        }
        rippleEl.classList.remove("burst");
        void rippleEl.offsetWidth;
        rippleEl.classList.add("burst");
      }
      if (keysWrap && keysWrap.classList) {
        keysWrap.classList.remove("tactile-bump");
        void keysWrap.offsetWidth;
        keysWrap.classList.add("tactile-bump");
      }
    }

    function pressLane(lane, clientX, clientY) {
      if (destroyed || lane < 0 || lane >= laneCount) return;
      laneCounts[lane] += 1;
      if (laneCounts[lane] === 1) {
        keyEls[lane].classList.add("pressed");
        triggerVisualTactile(lane, clientX, clientY);
        if (onKeyChange) onKeyChange(lane, 1);
        if (sfxMode === "click") {
          playTactileClick(tactileCfg);
        } else if (sfxMode === "piano") {
          const matchedMidi = findNearestSongMidi(lane);
          if (matchedMidi !== null) {
            playKeyTone(midiToFreq(matchedMidi));
          } else if (previewIsYouTube) {
            playTactileClick(tactileCfg);
          } else {
            playKeyTone(previewFreqs[lane % previewFreqs.length]);
          }
        }
        if (navigator.vibrate && vibrateMs > 0) {
          navigator.vibrate(vibrateMs);
        }
      }
    }

    function releaseLane(lane) {
      if (lane < 0 || lane >= laneCount) return;
      if (laneCounts[lane] === 0) return;
      laneCounts[lane] = Math.max(0, laneCounts[lane] - 1);
      if (laneCounts[lane] === 0) {
        keyEls[lane].classList.remove("pressed");
        if (onKeyChange) onKeyChange(lane, 0);
      }
    }

    function releaseAllKeys() {
      activeTouches.clear();
      mouseDownLane = -1;
      for (let i = 0; i < laneCount; i++) {
        if (laneCounts[i] > 0) {
          laneCounts[i] = 0;
          keyEls[i].classList.remove("pressed");
          if (onKeyChange) onKeyChange(i, 0);
        }
      }
    }

    function resizePreview() {
      if (!previewCanvas || !previewCtx) return { w: 320, h: 200 };
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = previewCanvas.getBoundingClientRect ? previewCanvas.getBoundingClientRect() : { width: 360, height: 220 };
      const w = Math.max(240, Math.round(rect.width || 360));
      const h = Math.max(120, Math.round(rect.height || 220));
      previewCanvas.width = Math.round(w * dpr);
      previewCanvas.height = Math.round(h * dpr);
      if (previewCtx.setTransform) previewCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w, h };
    }

    function drawPreviewFrame() {
      if (!previewSong || !previewCtx || !previewEnabled) return;
      const songMs = getPreviewSongMs();
      if (!previewPaused && songMs >= previewSong.durationMs) {
        stopFallingPreview();
        return;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = previewCanvas.width / dpr;
      const h = previewCanvas.height / dpr;
      const laneW = w / laneCount;
      const hitY = h - 6;
      let curSpeedMul = previewSpeedMul;
      if (previewSpeedMode === "ramp" && previewSong) {
        const span = Math.max(1000, previewSong.durationMs - previewIntroEndMs);
        const prog = Math.max(0, Math.min(1, (songMs - previewIntroEndMs) / span));
        curSpeedMul = rampStartMul + (rampEndMul - rampStartMul) * prog;
      }
      const visualMul = Math.max(0.5, curSpeedMul / previewClockRate);
      const approachMs = baseApproachMs / visualMul;
      const pxPerMs = hitY / approachMs;
      const scaledShortH = Math.max(36, Math.round(previewTileH * 0.52));

      previewCtx.clearRect(0, 0, w, h);
      previewCtx.fillStyle = "#090f1d";
      previewCtx.fillRect(0, 0, w, h);

      for (let i = 1; i < laneCount; i++) {
        previewCtx.strokeStyle = "rgba(148,163,184,0.16)";
        previewCtx.lineWidth = 1;
        previewCtx.beginPath();
        previewCtx.moveTo(i * laneW, 0);
        previewCtx.lineTo(i * laneW, h);
        previewCtx.stroke();
      }

      const inWarmup = previewIntroEndMs > 0 && songMs < previewIntroEndMs;
      const inStartFlash = previewIntroEndMs > 0 && songMs >= previewIntroEndMs && songMs < previewIntroEndMs + 820;

      if (inWarmup && !previewPaused) {
        const rem = previewIntroEndMs - songMs;
        const countWin = previewIntroStepMs * 3;
        previewCtx.save();
        previewCtx.textAlign = "center";
        previewCtx.textBaseline = "middle";
        if (rem > countWin) {
          const pulse = 0.5 + 0.5 * Math.sin(songMs / 260);
          previewCtx.globalAlpha = 0.36 + pulse * 0.2;
          previewCtx.fillStyle = pulse > 0.5 ? "#38bdf8" : "#facc15";
          previewCtx.font = "900 38px system-ui, sans-serif";
          previewCtx.fillText("READY", w / 2, h * 0.42);
          previewCtx.globalAlpha = 0.78;
          previewCtx.fillStyle = "#bae6fd";
          previewCtx.font = "800 12px system-ui, sans-serif";
          previewCtx.fillText("前奏練習 · 暫不計分", w / 2, h * 0.42 + 28);
        } else {
          const stepNum = Math.min(3, Math.max(1, Math.ceil(rem / previewIntroStepMs)));
          const numColors = { 3: "#38bdf8", 2: "#facc15", 1: "#f472b6" };
          previewCtx.globalAlpha = 0.9;
          previewCtx.fillStyle = numColors[stepNum] || "#facc15";
          previewCtx.font = "900 58px system-ui, sans-serif";
          previewCtx.fillText(String(stepNum), w / 2, h * 0.46);
        }
        previewCtx.restore();
      } else if (inStartFlash && !previewPaused) {
        const p = (songMs - previewIntroEndMs) / 820;
        previewCtx.save();
        previewCtx.globalAlpha = Math.max(0, 1 - p) * 0.95;
        previewCtx.fillStyle = "#facc15";
        previewCtx.font = "900 44px system-ui, sans-serif";
        previewCtx.textAlign = "center";
        previewCtx.textBaseline = "middle";
        previewCtx.fillText("START!", w / 2, h * 0.46);
        previewCtx.restore();
      }

      if (previewIntroEndMs > 0) {
        const startLineY = hitY - (previewIntroEndMs - songMs) * pxPerMs;
        if (startLineY >= -12 && startLineY <= h + 12) {
          previewCtx.fillStyle = "#facc15";
          previewCtx.fillRect(0, startLineY - 2, w, 4);
          previewCtx.font = "900 10px system-ui, sans-serif";
          previewCtx.textAlign = "center";
          previewCtx.fillText("★ START ★", w / 2, startLineY - 6);
        }
      }

      const notes = previewSong.notes;
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        const lane = n.lane % laneCount;
        const headY = hitY - (n.t - songMs) * pxPerMs;
        const tailY = n.dur > 0 ? hitY - (n.t + n.dur - songMs) * pxPerMs : headY - scaledShortH;
        if (tailY > h + 20 || headY < -scaledShortH) continue;

        const lx = lane * laneW + 5;
        const tw = laneW - 10;
        const isPractice = previewIntroEndMs > 0 && n.t < previewIntroEndMs;
        const col = isPractice ? "rgba(56,189,248,0.58)" : LANE_COLORS[lane % LANE_COLORS.length];

        previewCtx.fillStyle = col;
        const topY = Math.max(-10, tailY);
        const bh = Math.max(24, Math.min(hitY, headY) - topY);
        previewCtx.fillRect(lx, topY, tw, bh);

        previewCtx.fillStyle = isPractice ? "rgba(224,242,254,0.65)" : "rgba(255,255,255,0.75)";
        previewCtx.fillRect(lx + 2, Math.min(hitY, headY) - 6, tw - 4, 5);
      }

      previewCtx.fillStyle = inStartFlash ? "#facc15" : (inWarmup ? "#38bdf8" : "#e2e8f0");
      previewCtx.fillRect(0, hitY - 2, w, 4);

      if (previewPaused) {
        previewCtx.fillStyle = "rgba(2,6,23,0.6)";
        previewCtx.fillRect(0, 0, w, h);
        previewCtx.fillStyle = "#facc15";
        previewCtx.font = "700 14px system-ui, sans-serif";
        previewCtx.textAlign = "center";
        previewCtx.fillText("等待主機 YouTube 播放...", w / 2, h / 2);
      } else if (previewIntroEndMs <= 0 && songMs < 0) {
        const num = Math.max(1, Math.ceil(-songMs / 800));
        previewCtx.fillStyle = "#f8fafc";
        previewCtx.font = "900 44px system-ui, sans-serif";
        previewCtx.textAlign = "center";
        previewCtx.fillText(String(num), w / 2, h / 2 + 14);
      }

      previewRaf = window.requestAnimationFrame(drawPreviewFrame);
    }

    function startFallingPreview(opts) {
      stopFallingPreview();
      if (!previewCanvas || !previewCtx || !opts.song) return;
      previewSong = opts.song;
      previewSpeedMul = opts.speedMul || 1.0;
      previewSpeedMode = opts.speedMode === "ramp" ? "ramp" : "fixed";
      previewTileH = opts.tileHeight || defaultTileHeight;
      previewIsYouTube = Boolean(opts.isYouTube);
      previewPaused = Boolean(opts.paused);
      previewPausedAtMs = Number(opts.initialSongMs || 0);
      previewClockRate = (previewIsYouTube && previewSpeedMode !== "ramp") ? Math.max(0.25, Math.min(2.0, previewSpeedMul)) : 1.0;
      previewIntroEndMs = Math.max(0, Math.round(Number(opts.introEndMs !== undefined ? opts.introEndMs : (opts.song.introEndMs || 0))));
      const songBpm = Number(opts.bpm || opts.song.bpm || 120);
      const rawBeatMs = 60000 / songBpm;
      previewIntroStepMs = songBpm > 165 ? rawBeatMs * 2 : rawBeatMs;
      const compCountdown = Math.max(0, (opts.countdownMs || 0) - (opts.oneWayMs || 0));
      previewAnchorSongMs = previewIsYouTube ? previewPausedAtMs : -compCountdown;
      previewAnchorPerfMs = performance.now();

      if (previewEnabled) {
        previewCanvas.style.display = "block";
        resizePreview();
        previewRaf = window.requestAnimationFrame(drawPreviewFrame);
      }
    }

    function syncPreviewTime(songMs, paused, oneWayMs, clockRate) {
      if (!previewSong) return;
      previewPaused = Boolean(paused);
      if (Number.isFinite(Number(clockRate)) && Number(clockRate) > 0) {
        previewClockRate = Math.max(0.25, Math.min(2.0, Number(clockRate)));
      }
      const adjustedMs = Number(songMs || 0) + Number(oneWayMs || 0) * previewClockRate;
      previewPausedAtMs = adjustedMs;
      previewAnchorSongMs = adjustedMs;
      previewAnchorPerfMs = performance.now();
    }

    function stopFallingPreview() {
      previewSong = null;
      previewIsYouTube = false;
      previewPaused = false;
      if (previewRaf !== null && window.cancelAnimationFrame) {
        window.cancelAnimationFrame(previewRaf);
      }
      previewRaf = null;
      if (previewCanvas) {
        previewCanvas.style.display = "none";
      }
    }

    function handleTouchStart(e) {
      e.preventDefault();
      for (const t of e.changedTouches) {
        const lane = getLaneAtPoint(t.clientX, t.clientY);
        activeTouches.set(t.identifier, lane);
        if (lane >= 0) pressLane(lane, t.clientX, t.clientY);
      }
    }

    function handleTouchMove(e) {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (!activeTouches.has(t.identifier)) continue;
        const prevLane = activeTouches.get(t.identifier);
        const nextLane = getLaneAtPoint(t.clientX, t.clientY);
        if (prevLane !== nextLane) {
          if (prevLane >= 0) releaseLane(prevLane);
          activeTouches.set(t.identifier, nextLane);
          if (nextLane >= 0) pressLane(nextLane, t.clientX, t.clientY);
        }
      }
    }

    function handleTouchEnd(e) {
      e.preventDefault();
      for (const t of e.changedTouches) {
        const prevLane = activeTouches.get(t.identifier);
        if (prevLane !== undefined) {
          activeTouches.delete(t.identifier);
          if (prevLane >= 0) releaseLane(prevLane);
        }
      }
    }

    function handleVisibilityOrBlur() {
      releaseAllKeys();
    }

    keysWrap.addEventListener("touchstart", handleTouchStart, { passive: false });
    keysWrap.addEventListener("touchmove", handleTouchMove, { passive: false });
    keysWrap.addEventListener("touchend", handleTouchEnd, { passive: false });
    keysWrap.addEventListener("touchcancel", handleTouchEnd, { passive: false });

    const mouseHandlers = [];
    keyEls.forEach((el, idx) => {
      const onDown = (e) => {
        mouseDownLane = idx;
        pressLane(idx, e && e.clientX, e && e.clientY);
      };
      const onUp = () => {
        if (mouseDownLane === idx) mouseDownLane = -1;
        releaseLane(idx);
      };
      const onLeave = () => {
        if (mouseDownLane === idx) {
          mouseDownLane = -1;
          releaseLane(idx);
        }
      };
      el.addEventListener("mousedown", onDown);
      el.addEventListener("mouseup", onUp);
      el.addEventListener("mouseleave", onLeave);
      mouseHandlers.push({ el, onDown, onUp, onLeave });
    });

    window.addEventListener("blur", handleVisibilityOrBlur);
    if (document.addEventListener) {
      document.addEventListener("visibilitychange", handleVisibilityOrBlur);
    }

    return {
      setSfxMode(mode) {
        if (mode === "piano" || mode === "click" || mode === "off") {
          sfxMode = mode;
          persistSfxMode(sfxMode);
          if (sfxMode !== "off") ensureAudioUnlocked();
        }
        return sfxMode;
      },
      getSfxMode() {
        return sfxMode;
      },
      cycleSfxMode() {
        const order = ["piano", "click", "off"];
        sfxMode = order[(order.indexOf(sfxMode) + 1) % order.length];
        persistSfxMode(sfxMode);
        if (sfxMode === "click") {
          playTactileClick(tactileCfg);
        } else if (sfxMode !== "off") {
          ensureAudioUnlocked();
        }
        return sfxMode;
      },
      setPreviewEnabled(enabled) {
        previewEnabled = Boolean(enabled);
        if (!previewEnabled && previewCanvas) {
          previewCanvas.style.display = "none";
        } else if (previewEnabled && previewSong && previewCanvas) {
          previewCanvas.style.display = "block";
          resizePreview();
          if (previewRaf === null) previewRaf = window.requestAnimationFrame(drawPreviewFrame);
        }
        return previewEnabled;
      },
      isPreviewEnabled() {
        return previewEnabled;
      },
      startFallingPreview,
      syncPreviewTime,
      stopFallingPreview,
      setLocked(locked) {
        isLocked = Boolean(locked);
        return isLocked;
      },
      isLocked() {
        return isLocked;
      },
      releaseAllKeys,
      destroy() {
        destroyed = true;
        stopFallingPreview();
        releaseAllKeys();
        if (keysWrap.removeEventListener) {
          keysWrap.removeEventListener("touchstart", handleTouchStart);
          keysWrap.removeEventListener("touchmove", handleTouchMove);
          keysWrap.removeEventListener("touchend", handleTouchEnd);
          keysWrap.removeEventListener("touchcancel", handleTouchEnd);
        }
        mouseHandlers.forEach(({ el, onDown, onUp, onLeave }) => {
          if (el.removeEventListener) {
            el.removeEventListener("mousedown", onDown);
            el.removeEventListener("mouseup", onUp);
            el.removeEventListener("mouseleave", onLeave);
          }
        });
        if (window.removeEventListener) {
          window.removeEventListener("blur", handleVisibilityOrBlur);
        }
        if (document.removeEventListener) {
          document.removeEventListener("visibilitychange", handleVisibilityOrBlur);
        }
      }
    };
  }

  window.PianoController = {
    createControllerUI
  };
})();
