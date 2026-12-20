(function () {
  let audioCtx = null;

  function ensureAudioUnlocked() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    if (!audioCtx) {
      audioCtx = new AudioCtx();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    // Silent warm-up buffer to ensure iOS Safari audio hardware wakes up immediately
    try {
      const buf = audioCtx.createBuffer(1, 1, 22050);
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      src.connect(audioCtx.destination);
      src.start(0);
    } catch (_) {}
    return true;
  }

  function playKeyTone(freq) {
    if (!audioCtx) return;
    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }
    try {
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.22, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.15);
    } catch (_) {}
  }

  function createControllerUI(options) {
    const keysWrap = options.keysWrap;
    const laneCount = options.laneCount;
    const onKeyChange = options.onKeyChange;
    const vibrateMs = ConfigGuard.getConfig("CONTROLLER.VIBRATE_MS");
    const previewFreqs = ConfigGuard.getConfig("CONTROLLER.PREVIEW_FREQS");

    let sfxEnabled = true;
    let isLocked = false;
    let isReady = false;
    let destroyed = false;

    keysWrap.innerHTML = "";
    keysWrap.style.gridTemplateColumns = `repeat(${laneCount}, 1fr)`;

    const keyEls = [];
    for (let i = 0; i < laneCount; i++) {
      const el = document.createElement("div");
      el.className = "ctrl-key";
      el.dataset.lane = String(i % 4);
      el.dataset.idx = String(i);
      el.innerHTML = `<span class="key-beam"></span><span class="key-label">${i + 1}</span>`;
      keysWrap.appendChild(el);
      keyEls.push(el);
    }

    // Track each touch identifier -> currently pressed lane index (-1 if slid outside)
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

    function pressLane(lane) {
      if (destroyed || lane < 0 || lane >= laneCount) return;
      laneCounts[lane] += 1;
      if (laneCounts[lane] === 1) {
        keyEls[lane].classList.add("pressed");
        if (onKeyChange) onKeyChange(lane, 1);
        if (sfxEnabled) {
          playKeyTone(previewFreqs[lane % previewFreqs.length]);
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

    function handleTouchStart(e) {
      e.preventDefault();
      for (const t of e.changedTouches) {
        const lane = getLaneAtPoint(t.clientX, t.clientY);
        activeTouches.set(t.identifier, lane);
        if (lane >= 0) pressLane(lane);
      }
    }

    // Slide-out & slide-across protection: prevent stuck keys when finger drifts off a lane
    function handleTouchMove(e) {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (!activeTouches.has(t.identifier)) continue;
        const prevLane = activeTouches.get(t.identifier);
        const nextLane = getLaneAtPoint(t.clientX, t.clientY);
        if (prevLane !== nextLane) {
          if (prevLane >= 0) releaseLane(prevLane);
          activeTouches.set(t.identifier, nextLane);
          if (nextLane >= 0) pressLane(nextLane);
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
      const onDown = () => {
        mouseDownLane = idx;
        pressLane(idx);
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
      unlockAudio() {
        const ok = ensureAudioUnlocked();
        if (ok && sfxEnabled) {
          playKeyTone(previewFreqs[0]);
        }
        return ok;
      },
      setSfxEnabled(enabled) {
        sfxEnabled = Boolean(enabled);
        if (sfxEnabled) ensureAudioUnlocked();
        return sfxEnabled;
      },
      isSfxEnabled() {
        return sfxEnabled;
      },
      setReady(ready) {
        isReady = Boolean(ready);
        if (isReady) ensureAudioUnlocked();
        return isReady;
      },
      isReady() {
        return isReady;
      },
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
