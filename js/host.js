(function () {
  const LANE_COLORS = [
    { main: "#ec4899", light: "#f9a8d4", glow: "rgba(236,72,153,0.45)" },
    { main: "#facc15", light: "#fef08a", glow: "rgba(250,204,21,0.45)" },
    { main: "#a855f7", light: "#d8b4fe", glow: "rgba(168,85,247,0.45)" },
    { main: "#4ade80", light: "#bbf7d0", glow: "rgba(74,222,128,0.45)" }
  ];

  function createGameEngine(options) {
    const canvas = options.canvas;
    const ctx = canvas.getContext("2d");
    const laneCount = options.laneCount;
    const getLatencyMs = options.getLatencyMs;
    const onFinish = options.onFinish;
    const onHudUpdate = options.onHudUpdate;

    const baseApproachMs = ConfigGuard.getConfig("GAME.APPROACH_TIME_MS");
    const perfectWinMs = ConfigGuard.getConfig("GAME.PERFECT_WINDOW_MS");
    const greatWinMs = ConfigGuard.getConfig("GAME.GREAT_WINDOW_MS");
    const holdGraceMs = ConfigGuard.getConfig("GAME.HOLD_TAIL_GRACE_MS");
    const countdownMs = ConfigGuard.getConfig("GAME.COUNTDOWN_MS");
    const defaultTileHeight = ConfigGuard.getConfig("GAME.DEFAULT_TILE_HEIGHT");
    const scorePerfect = ConfigGuard.getConfig("GAME.SCORE_PERFECT");
    const scoreGreat = ConfigGuard.getConfig("GAME.SCORE_GREAT");
    const scoreHoldComplete = ConfigGuard.getConfig("GAME.SCORE_HOLD_COMPLETE");
    const rampStartMul = ConfigGuard.getConfig("GAME.RAMP_START_MUL");
    const rampEndMul = ConfigGuard.getConfig("GAME.RAMP_END_MUL");

    const ctrlSyncIntervalMs = ConfigGuard.getConfig("YOUTUBE.CONTROLLER_SYNC_INTERVAL_MS");

    let mode = "1p"; // "1p" | "2p" | "3p" | "4p"
    let song = null;
    let speedMul = 1.0;
    let speedMode = "fixed"; // "fixed" | "ramp"
    let tileHeight = defaultTileHeight;
    let externalClock = null;
    let centerReserveW = 0;
    let onSyncBroadcast = null;
    let lastBroadcastPerfMs = 0;
    let lastBroadcastPaused = null;
    let running = false;
    let rafId = null;
    let lastCountdownStep = -1;
    let lastIntroStep = -1;
    let introEndMs = 0;
    let introStepMs = 500;
    let playerNames = { 1: "1P", 2: "2P", 3: "3P", 4: "4P" };
    let players = {};

    function getCurrentSongMs() {
      return externalClock ? externalClock.getSongTimeMs() : PianoAudio.getSongTimeMs();
    }

    function isClockPaused() {
      return Boolean(externalClock && externalClock.isPausedOrBuffering && externalClock.isPausedOrBuffering());
    }

    function getClockRate() {
      if (externalClock && externalClock.getPlaybackRate) {
        const r = Number(externalClock.getPlaybackRate());
        return r > 0 ? r : 1.0;
      }
      return 1.0;
    }

    function getEffectiveSpeedMul(songMs) {
      if (speedMode !== "ramp" || !song) return speedMul;
      const startAt = Math.max(0, introEndMs);
      if (songMs <= startAt) return rampStartMul;
      const span = Math.max(1, song.durationMs - startAt);
      const ratio = Math.max(0, Math.min(1, (songMs - startAt) / span));
      return rampStartMul + (rampEndMul - rampStartMul) * ratio;
    }

    function createPlayerState(p, notes, introLimitMs) {
      return {
        player: p,
        notes: notes.map((n) => ({
          t: n.t,
          lane: n.lane % laneCount,
          dur: n.dur,
          midi: n.midi,
          isIntro: introLimitMs > 0 && n.t < introLimitMs,
          status: "pending"
        })),
        pressed: new Array(laneCount).fill(false),
        score: 0,
        combo: 0,
        maxCombo: 0,
        perfect: 0,
        great: 0,
        miss: 0,
        timingErrSum: 0,
        timingErrCount: 0,
        missFlashAt: -99999,
        popups: [],
        bursts: [],
        particles: []
      };
    }

    function activePlayerIds() {
      if (mode === "4p") return [1, 2, 3, 4];
      if (mode === "3p") return [1, 2, 3];
      if (mode === "2p") return [1, 2];
      return [1];
    }

    function resizeCanvas() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : { width: 960, height: 600 };
      const w = Math.max(320, Math.round(rect.width || 960));
      const h = Math.max(420, Math.round(rect.height || 600));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      if (ctx && ctx.setTransform) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      return { w, h };
    }

    function pushPopup(ps, text, color, nowMs) {
      ps.popups.push({ text, color, createdAt: nowMs });
      if (ps.popups.length > 6) ps.popups.shift();
    }

    function pushBurst(ps, lane, nowMs) {
      ps.bursts.push({ lane, createdAt: nowMs });
      if (ps.bursts.length > 16) ps.bursts.shift();

      const col = LANE_COLORS[lane % LANE_COLORS.length];
      for (let i = 0; i < 12; i++) {
        const angle = -Math.PI + Math.random() * Math.PI;
        const speed = 70 + Math.random() * 190;
        ps.particles.push({
          lane,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 40,
          size: 3 + Math.random() * 4,
          color: i % 3 === 0 ? "#ffffff" : col.light,
          createdAt: nowMs
        });
      }
      if (ps.particles.length > 90) {
        ps.particles.splice(0, ps.particles.length - 90);
      }
    }

    function handleKey(player, lane, state, source) {
      const ps = players[player];
      if (!ps || lane < 0 || lane >= laneCount) return;
      ps.pressed[lane] = state === 1;
      if (!running) return;

      if (isClockPaused()) return;
      const songMs = getCurrentSongMs();
      const clockRate = getClockRate();
      const rawLatencyMs = source === "keyboard" ? 0 : (getLatencyMs ? getLatencyMs(player) : 0);
      const compMs = songMs - rawLatencyMs * clockRate;
      const effPerfectWin = perfectWinMs * clockRate;
      const effGreatWin = greatWinMs * clockRate;
      const effHoldGrace = holdGraceMs * clockRate;

      if (state === 1) {
        let bestNote = null;
        let bestDiff = Infinity;
        for (let i = 0; i < ps.notes.length; i++) {
          const n = ps.notes[i];
          if (n.status !== "pending" || n.lane !== lane) continue;
          const diff = Math.abs(compMs - n.t);
          if (diff <= effGreatWin && diff < bestDiff) {
            bestDiff = diff;
            bestNote = n;
          }
        }
        if (!bestNote) return;

        if (bestNote.isIntro) {
          if (!externalClock) {
            PianoAudio.playNote(bestNote.midi, bestNote.dur);
          }
          pushBurst(ps, lane, songMs);
          if (bestNote.dur > 0) {
            bestNote.status = "holding";
            pushPopup(ps, "練習 · 按實", "#67e8f9", songMs);
          } else {
            bestNote.status = "hit";
            pushPopup(ps, "PRACTICE", "#67e8f9", songMs);
          }
          return;
        }

        const signedRealMs = (compMs - bestNote.t) / clockRate;
        ps.timingErrSum += signedRealMs;
        ps.timingErrCount += 1;

        const isPerfect = bestDiff <= effPerfectWin;
        ps.combo += 1;
        if (ps.combo > ps.maxCombo) ps.maxCombo = ps.combo;
        const comboBonus = Math.min(60, ps.combo * 2);

        if (isPerfect) {
          ps.perfect += 1;
          ps.score += scorePerfect + comboBonus;
        } else {
          ps.great += 1;
          ps.score += scoreGreat + comboBonus;
        }

        if (!externalClock) {
          PianoAudio.playNote(bestNote.midi, bestNote.dur);
        }
        pushBurst(ps, lane, songMs);

        if (bestNote.dur > 0) {
          bestNote.status = "holding";
          pushPopup(ps, isPerfect ? "PERFECT! 按實" : "GREAT 按實", isPerfect ? "#38bdf8" : "#4ade80", songMs);
        } else {
          bestNote.status = "hit";
          pushPopup(ps, isPerfect ? "PERFECT!" : "GREAT", isPerfect ? "#38bdf8" : "#4ade80", songMs);
        }
      } else {
        for (let i = 0; i < ps.notes.length; i++) {
          const n = ps.notes[i];
          if (n.status !== "holding" || n.lane !== lane) continue;
          if (n.isIntro) {
            n.status = "hit";
            continue;
          }
          const tailMs = n.t + n.dur;
          if (compMs >= tailMs - effHoldGrace) {
            n.status = "hit";
            ps.score += scoreHoldComplete;
            pushBurst(ps, lane, songMs);
            pushPopup(ps, `HOLD +${scoreHoldComplete}`, "#facc15", songMs);
          } else {
            n.status = "missed";
            ps.miss += 1;
            ps.combo = 0;
            ps.missFlashAt = songMs;
            if (!externalClock) PianoAudio.playMiss();
            pushPopup(ps, "放早咗", "#f87171", songMs);
          }
        }
      }
    }

    function updateState(songMs, paused) {
      if (!paused) {
        if (!externalClock) {
          if (introEndMs <= 0) {
            if (songMs < 0) {
              const remainSec = Math.ceil(-songMs / 800);
              if (remainSec !== lastCountdownStep && remainSec >= 1 && remainSec <= 3) {
                lastCountdownStep = remainSec;
                PianoAudio.playCountdown(false);
              }
            } else if (lastCountdownStep !== 0) {
              lastCountdownStep = 0;
              PianoAudio.playCountdown(true);
            }
          } else if (songMs >= introEndMs - introStepMs * 3 && songMs < introEndMs) {
            const step = Math.min(3, Math.max(1, Math.ceil((introEndMs - songMs) / introStepMs)));
            if (step !== lastIntroStep) {
              lastIntroStep = step;
              PianoAudio.playCountdown(false);
            }
          } else if (songMs >= introEndMs && lastIntroStep !== 0) {
            lastIntroStep = 0;
            PianoAudio.playCountdown(true);
          }
        }

        const ids = activePlayerIds();
        const clockRate = getClockRate();
        const effGreatWin = greatWinMs * clockRate;
        for (let idx = 0; idx < ids.length; idx++) {
          const p = ids[idx];
          const ps = players[p];
          const rawLat = getLatencyMs ? getLatencyMs(p) : 0;
          const compMs = songMs - rawLat * clockRate;

          for (let i = 0; i < ps.notes.length; i++) {
            const n = ps.notes[i];
            if (n.status === "pending" && compMs > n.t + effGreatWin) {
              n.status = "missed";
              if (!n.isIntro) {
                ps.miss += 1;
                ps.combo = 0;
                ps.missFlashAt = songMs;
                if (!externalClock) PianoAudio.playMiss();
                pushPopup(ps, "MISS", "#f87171", songMs);
              }
            } else if (n.status === "holding" && compMs >= n.t + n.dur) {
              n.status = "hit";
              if (n.isIntro) {
                pushBurst(ps, n.lane, songMs);
                pushPopup(ps, "PRACTICE", "#67e8f9", songMs);
              } else {
                ps.score += scoreHoldComplete;
                pushBurst(ps, n.lane, songMs);
                pushPopup(ps, `HOLD +${scoreHoldComplete}`, "#facc15", songMs);
              }
            }
          }

          ps.popups = ps.popups.filter((pop) => songMs - pop.createdAt < 550);
          ps.bursts = ps.bursts.filter((b) => songMs - b.createdAt < 280);
          ps.particles = ps.particles.filter((pt) => songMs - pt.createdAt < 420);
        }
      }

      if (onHudUpdate) {
        const clampedMs = Math.max(0, Math.min(song.durationMs, songMs));
        const progress = clampedMs / song.durationMs;
        const remainingSec = Math.max(0, Math.ceil((song.durationMs - clampedMs) / 1000));
        const totalSec = Math.ceil(song.durationMs / 1000);
        const ids = activePlayerIds();
        const playersSummary = ids.map((p) => {
          const ps = players[p];
          const tot = ps ? (ps.perfect + ps.great + ps.miss) : 0;
          const acc = tot > 0 ? Math.round(((ps.perfect + ps.great * 0.65) / tot) * 100) : 100;
          return {
            player: p,
            score: ps ? ps.score : 0,
            combo: ps ? ps.combo : 0,
            maxCombo: ps ? ps.maxCombo : 0,
            accuracy: acc
          };
        });
        const p1 = playersSummary[0];
        const p2 = playersSummary[1];
        const curSpeedMul = getEffectiveSpeedMul(songMs);
        const inWarmup = introEndMs > 0 && songMs < introEndMs;
        const introRatio = song.durationMs > 0 ? Math.max(0, Math.min(1, introEndMs / song.durationMs)) : 0;
        onHudUpdate({
          progress,
          remainingSec,
          totalSec,
          mode,
          playersSummary,
          p1Score: p1 ? p1.score : 0,
          p1Combo: p1 ? p1.combo : 0,
          p1Accuracy: p1 ? p1.accuracy : 100,
          p2Score: p2 ? p2.score : 0,
          p2Combo: p2 ? p2.combo : 0,
          p2Accuracy: p2 ? p2.accuracy : 100,
          diff: (p1 ? p1.score : 0) - (p2 ? p2.score : 0),
          currentSpeedMul: curSpeedMul,
          speedMode,
          inWarmup,
          introRatio,
          paused: Boolean(paused)
        });
      }

      const endedByYT = Boolean(externalClock && externalClock.isEnded && externalClock.isEnded());
      if (!paused && (songMs >= song.durationMs || endedByYT)) {
        stop();
        if (onFinish) {
          onFinish(buildResults());
        }
      }
    }

    function buildResults() {
      const ids = activePlayerIds();
      const summary = ids.map((p) => {
        const ps = players[p];
        const total = ps.perfect + ps.great + ps.miss;
        const acc = total > 0 ? Math.round(((ps.perfect + ps.great * 0.65) / total) * 100) : 100;
        const avgTimingErrMs = ps.timingErrCount > 0 ? Math.round(ps.timingErrSum / ps.timingErrCount) : 0;
        return {
          player: p,
          score: ps.score,
          maxCombo: ps.maxCombo,
          perfect: ps.perfect,
          great: ps.great,
          miss: ps.miss,
          accuracy: acc,
          avgTimingErrMs,
          timingSampleCount: ps.timingErrCount
        };
      });
      return { mode, song, speedMul, speedMode, tileHeight, summary };
    }

    function drawRoundRect(x, y, w, h, r) {
      const rr = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + rr, y);
      ctx.lineTo(x + w - rr, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
      ctx.lineTo(x + w, y + h - rr);
      ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
      ctx.lineTo(x + rr, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
      ctx.lineTo(x, y + rr);
      ctx.quadraticCurveTo(x, y, x + rr, y);
      ctx.closePath();
    }

    function drawStageForPlayer(ps, x0, stageW, stageH, songMs, isLeader) {
      const hitY = stageH * 0.84;
      const laneW = stageW / laneCount;
      const effectiveSpeed = getEffectiveSpeedMul(songMs);
      const clockRate = getClockRate();
      const visualMul = Math.max(0.5, effectiveSpeed / clockRate);
      const approachMs = baseApproachMs / visualMul;
      const pxPerMs = hitY / approachMs;
      const isFever = ps.combo >= 15;
      const isHot = ps.combo >= 8;

      // Stage backdrop
      ctx.fillStyle = isFever ? "#111833" : "#0b1220";
      ctx.fillRect(x0, 0, stageW, stageH);

      // Fever / Hot glowing stage border
      if (isFever || isHot) {
        ctx.save();
        ctx.strokeStyle = isFever ? "#facc15" : "#38bdf8";
        ctx.lineWidth = isFever ? 4 : 2;
        ctx.strokeRect(x0 + 2, 2, stageW - 4, stageH - 4);
        ctx.restore();
      }

      // Miss red edge flash
      const missAge = songMs - ps.missFlashAt;
      if (missAge >= 0 && missAge < 220) {
        ctx.save();
        ctx.globalAlpha = (1 - missAge / 220) * 0.28;
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(x0, 0, stageW, stageH);
        ctx.restore();
      }

      // Lanes & pressed glow
      for (let i = 0; i < laneCount; i++) {
        const lx = x0 + i * laneW;
        const col = LANE_COLORS[i % LANE_COLORS.length];

        if (ps.pressed[i]) {
          const grad = ctx.createLinearGradient(0, hitY, 0, 0);
          grad.addColorStop(0, col.glow);
          grad.addColorStop(1, "rgba(15,23,42,0)");
          ctx.fillStyle = grad;
          ctx.fillRect(lx, 0, laneW, hitY);
        }

        ctx.strokeStyle = "rgba(148,163,184,0.16)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(lx, 0);
        ctx.lineTo(lx, stageH);
        ctx.stroke();

        // Receptor pad below hit line
        ctx.fillStyle = ps.pressed[i] ? col.main : "#1e293b";
        drawRoundRect(lx + 4, hitY + 6, laneW - 8, stageH - hitY - 14, 10);
        ctx.fill();

        ctx.fillStyle = ps.pressed[i] ? "#0f172a" : "#94a3b8";
        ctx.font = stageW < 300 ? "700 14px system-ui, sans-serif" : "700 18px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(String(i + 1), lx + laneW / 2, hitY + (stageH - hitY) * 0.58);
      }

      // Warmup backdrop watermark (READY / 3-2-1 / START!) drawn behind tiles for readability
      const inWarmup = introEndMs > 0 && songMs < introEndMs;
      const inStartFlash = introEndMs > 0 && songMs >= introEndMs && songMs < introEndMs + 820;
      if (inWarmup) {
        const rem = introEndMs - songMs;
        const countWindow = introStepMs * 3;
        const cx = x0 + stageW / 2;
        const cy = stageH * 0.37;
        ctx.save();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        if (rem > countWindow) {
          const pulse = 0.5 + 0.5 * Math.sin(songMs / 260);
          const scale = 0.97 + pulse * 0.06;
          const titleSize = Math.round(Math.min(76, stageW * 0.19));
          ctx.translate(cx, cy);
          ctx.scale(scale, scale);
          const grad = ctx.createLinearGradient(-stageW * 0.3, -24, stageW * 0.3, 24);
          grad.addColorStop(0, pulse > 0.5 ? "#38bdf8" : "#facc15");
          grad.addColorStop(0.5, "#ffffff");
          grad.addColorStop(1, pulse > 0.5 ? "#facc15" : "#38bdf8");
          ctx.globalAlpha = 0.34 + pulse * 0.18;
          ctx.shadowColor = pulse > 0.5 ? "rgba(56,189,248,0.85)" : "rgba(250,204,21,0.85)";
          ctx.shadowBlur = 24;
          ctx.font = `900 ${titleSize}px system-ui, sans-serif`;
          ctx.fillStyle = grad;
          ctx.fillText("READY", 0, 0);
          ctx.lineWidth = 2;
          ctx.strokeStyle = "rgba(255,255,255,0.55)";
          ctx.strokeText("READY", 0, 0);
          ctx.shadowBlur = 0;

          // Sleek warmup subtitle pill
          ctx.globalAlpha = 0.78;
          const pillW = Math.min(stageW - 36, 224);
          ctx.fillStyle = "rgba(15,23,42,0.78)";
          drawRoundRect(-pillW / 2, titleSize * 0.56, pillW, 30, 15);
          ctx.fill();
          ctx.strokeStyle = "rgba(56,189,248,0.65)";
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = "#bae6fd";
          ctx.font = "800 13px system-ui, sans-serif";
          ctx.fillText("前奏練習 · 暫不計分", 0, titleSize * 0.56 + 15);
        } else {
          const stepNum = Math.min(3, Math.max(1, Math.ceil(rem / introStepMs)));
          const stepRem = rem - (stepNum - 1) * introStepMs;
          const beatProg = Math.max(0, Math.min(1, 1 - stepRem / introStepMs));
          const popScale = 1.38 - 0.38 * Math.pow(beatProg, 0.45);
          const numColors = { 3: "#38bdf8", 2: "#facc15", 1: "#f472b6" };
          const c = numColors[stepNum] || "#facc15";

          // Expanding neon ring
          ctx.globalAlpha = (1 - beatProg) * 0.55;
          ctx.strokeStyle = c;
          ctx.lineWidth = 5;
          ctx.beginPath();
          ctx.arc(cx, cy, 44 + beatProg * 68, 0, Math.PI * 2);
          ctx.stroke();

          ctx.translate(cx, cy);
          ctx.scale(popScale, popScale);
          ctx.globalAlpha = 0.88;
          ctx.shadowColor = c;
          ctx.shadowBlur = 28;
          ctx.fillStyle = c;
          ctx.font = `900 ${Math.round(Math.min(118, stageW * 0.28))}px system-ui, sans-serif`;
          ctx.fillText(String(stepNum), 0, 0);
          ctx.lineWidth = 3;
          ctx.strokeStyle = "#ffffff";
          ctx.strokeText(String(stepNum), 0, 0);
        }
        ctx.restore();
      } else if (inStartFlash) {
        const p = (songMs - introEndMs) / 820;
        const fade = p < 0.25 ? p / 0.25 : Math.max(0, 1 - (p - 0.25) / 0.75);
        const scale = 0.84 + Math.min(1, p * 2.2) * 0.28;
        const cx = x0 + stageW / 2;
        const cy = stageH * 0.37;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(scale, scale);
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.globalAlpha = fade * 0.95;
        const grad = ctx.createLinearGradient(-stageW * 0.35, -30, stageW * 0.35, 30);
        grad.addColorStop(0, "#fef08a");
        grad.addColorStop(0.5, "#facc15");
        grad.addColorStop(1, "#38bdf8");
        ctx.shadowColor = "rgba(250,204,21,0.95)";
        ctx.shadowBlur = 32;
        ctx.fillStyle = grad;
        const startSize = Math.round(Math.min(86, stageW * 0.21));
        ctx.font = `900 ${startSize}px system-ui, sans-serif`;
        ctx.fillText("START!", 0, 0);
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#ffffff";
        ctx.strokeText("START!", 0, 0);
        ctx.restore();
      }

      // Falling golden START divider line
      if (introEndMs > 0) {
        const startLineY = hitY - (introEndMs - songMs) * pxPerMs;
        if (startLineY >= -24 && startLineY <= stageH + 24) {
          ctx.save();
          const bandGrad = ctx.createLinearGradient(x0, startLineY, x0 + stageW, startLineY);
          bandGrad.addColorStop(0, "rgba(250,204,21,0.15)");
          bandGrad.addColorStop(0.5, "rgba(250,204,21,0.95)");
          bandGrad.addColorStop(1, "rgba(250,204,21,0.15)");
          ctx.fillStyle = bandGrad;
          ctx.fillRect(x0, startLineY - 3, stageW, 6);

          const tagW = Math.min(stageW - 24, 172);
          const tx = x0 + (stageW - tagW) / 2;
          ctx.fillStyle = "#facc15";
          drawRoundRect(tx, startLineY - 13, tagW, 24, 12);
          ctx.fill();
          ctx.fillStyle = "#0f172a";
          ctx.font = "900 12px system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("★ 正式開始 START ★", x0 + stageW / 2, startLineY - 1);
          ctx.restore();
        }
      }

      // Hit judgment line (glowing bar)
      ctx.fillStyle = inStartFlash ? "#fef08a" : (isFever ? "#facc15" : (inWarmup ? "#38bdf8" : "#e2e8f0"));
      ctx.fillRect(x0, hitY - 3, stageW, inStartFlash ? 8 : 6);

      // Notes (adjustable chunky short tiles & glowing long-press hold tiles)
      for (let i = 0; i < ps.notes.length; i++) {
        const n = ps.notes[i];
        if (n.status === "hit") continue;
        const headY = hitY - (n.t - songMs) * pxPerMs;
        const shortH = tileHeight;
        const tailY = n.dur > 0 ? hitY - (n.t + n.dur - songMs) * pxPerMs : headY - shortH;

        if (tailY > stageH + 40 || headY < -shortH) continue;

        const lx = x0 + n.lane * laneW;
        const col = LANE_COLORS[n.lane % LANE_COLORS.length];
        const pad = stageW < 300 ? 3 : 5;
        const tileW = laneW - pad * 2;
        const isPractice = Boolean(n.isIntro);

        if (n.dur > 0) {
          const clampedHead = n.status === "holding" ? Math.min(headY, hitY) : headY;
          const bodyTop = Math.max(-20, tailY);
          const bodyH = Math.max(shortH * 0.6, clampedHead - bodyTop);

          ctx.globalAlpha = n.status === "missed" ? 0.22 : (isPractice ? 0.56 : 0.94);
          ctx.fillStyle = isPractice ? "#38bdf8" : (n.status === "holding" ? col.light : col.main);
          drawRoundRect(lx + pad + 3, bodyTop, tileW - 6, bodyH, 12);
          ctx.fill();

          // Bright glossy head cap
          ctx.fillStyle = isPractice ? "#e0f2fe" : "#ffffff";
          drawRoundRect(lx + pad, clampedHead - 22, tileW, 24, 10);
          ctx.fill();

          ctx.fillStyle = "#0f172a";
          ctx.font = "800 11px system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText(isPractice ? "練習" : "HOLD", lx + laneW / 2, clampedHead - 6);
          ctx.globalAlpha = 1;
        } else {
          ctx.globalAlpha = n.status === "missed" ? 0.2 : (isPractice ? 0.54 : 1);
          ctx.fillStyle = isPractice ? "#0ea5e9" : col.main;
          drawRoundRect(lx + pad, headY - shortH, tileW, shortH, 12);
          ctx.fill();

          if (isPractice) {
            ctx.save();
            ctx.setLineDash([6, 4]);
            ctx.strokeStyle = "rgba(224,242,254,0.85)";
            ctx.lineWidth = 2;
            drawRoundRect(lx + pad + 1, headY - shortH + 1, tileW - 2, shortH - 2, 11);
            ctx.stroke();
            ctx.restore();
          } else {
            // Top & bottom glossy highlights so it looks like an arcade piano tile
            ctx.fillStyle = "rgba(255,255,255,0.42)";
            drawRoundRect(lx + pad + 6, headY - shortH + 8, tileW - 12, Math.max(10, shortH * 0.16), 5);
            ctx.fill();

            ctx.fillStyle = "rgba(255,255,255,0.85)";
            drawRoundRect(lx + pad + 4, headY - 12, tileW - 8, 8, 4);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
      }

      // Hit bursts (expanding rings)
      for (let i = 0; i < ps.bursts.length; i++) {
        const b = ps.bursts[i];
        const ratio = 1 - (songMs - b.createdAt) / 280;
        if (ratio <= 0) continue;
        const col = LANE_COLORS[b.lane % LANE_COLORS.length];
        const cx = x0 + b.lane * laneW + laneW / 2;
        ctx.save();
        ctx.globalAlpha = ratio * 0.9;
        ctx.strokeStyle = col.light;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(cx, hitY, 18 + (1 - ratio) * 34, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Particle sparks
      for (let i = 0; i < ps.particles.length; i++) {
        const pt = ps.particles[i];
        const ageSec = (songMs - pt.createdAt) / 1000;
        const life = 1 - ageSec / 0.42;
        if (life <= 0) continue;
        const cx = x0 + pt.lane * laneW + laneW / 2 + pt.vx * ageSec;
        const cy = hitY + pt.vy * ageSec + 280 * ageSec * ageSec;
        ctx.save();
        ctx.globalAlpha = life;
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(cx, cy, pt.size * life, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Top HUD inside stage
      const isCompact = stageW < 300;
      ctx.fillStyle = "rgba(15,23,42,0.82)";
      ctx.fillRect(x0, 0, stageW, 56);

      ctx.textAlign = "left";
      ctx.fillStyle = "#f8fafc";
      ctx.font = isCompact ? "800 14px system-ui, sans-serif" : "800 18px system-ui, sans-serif";
      const statusSuffix = inWarmup ? " · 熱身" : `${isLeader ? " 👑" : ""}${isFever ? " 🔥" : ""}`;
      const rawLabel = playerNames[ps.player] || `${ps.player}P`;
      const pLabel = isCompact && rawLabel.length > 9 ? rawLabel.slice(0, 8) + "…" : rawLabel;
      ctx.fillText(`${pLabel}${statusSuffix}`, x0 + (isCompact ? 8 : 14), 23);

      const lat = getLatencyMs ? getLatencyMs(ps.player) : 0;
      ctx.fillStyle = "#94a3b8";
      ctx.font = isCompact ? "600 11px system-ui, sans-serif" : "600 12px system-ui, sans-serif";
      ctx.fillText(`${lat}ms`, x0 + (isCompact ? 8 : 14), 43);

      ctx.textAlign = "right";
      ctx.fillStyle = "#38bdf8";
      ctx.font = isCompact ? "800 19px system-ui, sans-serif" : "800 24px system-ui, sans-serif";
      ctx.fillText(String(ps.score), x0 + stageW - (isCompact ? 8 : 14), 26);

      if (ps.combo >= 2) {
        ctx.fillStyle = isFever ? "#facc15" : "#4ade80";
        ctx.font = isCompact ? "800 11px system-ui, sans-serif" : "800 13px system-ui, sans-serif";
        ctx.fillText(`${ps.combo} COMBO${isFever && !isCompact ? " FEVER!" : ""}`, x0 + stageW - (isCompact ? 8 : 14), 46);
      }

      // Floating judgment popups
      for (let i = 0; i < ps.popups.length; i++) {
        const pop = ps.popups[i];
        const age = songMs - pop.createdAt;
        const alpha = Math.max(0, 1 - age / 550);
        const yOffset = (age / 550) * 38;
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.fillStyle = pop.color;
        ctx.font = isCompact ? "900 18px system-ui, sans-serif" : "900 24px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(pop.text, x0 + stageW / 2, hitY - 64 - yOffset);
        ctx.restore();
      }
    }

    function drawFrame(songMs, paused) {
      if (!ctx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.width / dpr;
      const h = canvas.height / dpr;

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = "#020617";
      ctx.fillRect(0, 0, w, h);

      if (mode === "1p") {
        const stageW = Math.min(540, w - 24);
        const x0 = (w - stageW) / 2;
        drawStageForPlayer(players[1], x0, stageW, h, songMs, false);
      } else if (mode === "2p") {
        if (centerReserveW > 0 && w > centerReserveW + 320) {
          const margin = 14;
          const stageW = Math.min(440, (w - centerReserveW - margin * 2) / 2);
          const totalW = stageW * 2 + centerReserveW;
          const x1 = (w - totalW) / 2;
          const x2 = x1 + stageW + centerReserveW;
          const p1Lead = players[1].score > players[2].score;
          const p2Lead = players[2].score > players[1].score;
          drawStageForPlayer(players[1], x1, stageW, h, songMs, p1Lead);
          drawStageForPlayer(players[2], x2, stageW, h, songMs, p2Lead);
        } else {
          const gap = 24;
          const stageW = Math.min(480, (w - gap * 3) / 2);
          const totalW = stageW * 2 + gap;
          const x1 = (w - totalW) / 2;
          const x2 = x1 + stageW + gap;
          const p1Lead = players[1].score > players[2].score;
          const p2Lead = players[2].score > players[1].score;
          drawStageForPlayer(players[1], x1, stageW, h, songMs, p1Lead);
          drawStageForPlayer(players[2], x2, stageW, h, songMs, p2Lead);
        }
      } else {
        const ids = activePlayerIds();
        const gap = ids.length === 4 ? 12 : 18;
        const stageW = Math.min(400, (w - gap * (ids.length + 1)) / ids.length);
        const totalW = stageW * ids.length + gap * (ids.length - 1);
        const startX = (w - totalW) / 2;
        let topScore = 0;
        for (let i = 0; i < ids.length; i++) {
          const sc = players[ids[i]].score;
          if (sc > topScore) topScore = sc;
        }
        for (let i = 0; i < ids.length; i++) {
          const p = ids[i];
          const ps = players[p];
          const isLead = topScore > 0 && ps.score === topScore;
          drawStageForPlayer(ps, startX + i * (stageW + gap), stageW, h, songMs, isLead);
        }
      }

      if (paused && externalClock) {
        ctx.fillStyle = "rgba(2,6,23,0.42)";
        ctx.fillRect(0, 0, w, h);
      } else if (!externalClock && introEndMs <= 0 && songMs < 0) {
        const num = Math.max(1, Math.ceil(-songMs / 800));
        ctx.fillStyle = "rgba(2,6,23,0.45)";
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "#f8fafc";
        ctx.font = "900 84px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(String(num), w / 2, h / 2 + 24);
      }
    }

    function loop() {
      if (!running) return;
      const paused = isClockPaused();
      const songMs = getCurrentSongMs();
      updateState(songMs, paused);

      if (running && externalClock && onSyncBroadcast) {
        const now = performance.now();
        if (paused !== lastBroadcastPaused || now - lastBroadcastPerfMs >= ctrlSyncIntervalMs) {
          lastBroadcastPerfMs = now;
          lastBroadcastPaused = paused;
          onSyncBroadcast(songMs, paused, getClockRate());
        }
      }

      if (running) {
        drawFrame(songMs, paused);
        rafId = window.requestAnimationFrame(loop);
      }
    }

    function start(startOpts) {
      stop();
      mode = startOpts.mode;
      song = startOpts.song;
      speedMul = startOpts.speedMul;
      speedMode = startOpts.speedMode === "ramp" ? "ramp" : "fixed";
      tileHeight = startOpts.tileHeight || defaultTileHeight;
      externalClock = startOpts.clock || null;
      centerReserveW = Number(startOpts.centerReserveW || 0);
      onSyncBroadcast = startOpts.onSyncBroadcast || null;
      lastBroadcastPerfMs = 0;
      lastBroadcastPaused = null;
      lastCountdownStep = -1;
      lastIntroStep = -1;
      introEndMs = Math.max(0, Math.round(Number(song.introEndMs || 0)));
      const songBpm = Number(song.bpm) || 120;
      const rawBeatMs = 60000 / songBpm;
      introStepMs = songBpm > 165 ? rawBeatMs * 2 : rawBeatMs;
      const pNames = startOpts.playerNames || {};
      playerNames = {
        1: pNames[1] || "1P",
        2: pNames[2] || "2P",
        3: pNames[3] || "3P",
        4: pNames[4] || "4P"
      };

      players = {};
      const ids = activePlayerIds();
      for (let i = 0; i < ids.length; i++) {
        const p = ids[i];
        players[p] = createPlayerState(p, song.notes, introEndMs);
      }

      resizeCanvas();
      if (!externalClock) {
        PianoAudio.unlock();
        PianoAudio.startSongClock(introEndMs > 0 ? 400 : countdownMs);
        PianoAudio.startBackingTrack(song);
      }
      running = true;
      rafId = window.requestAnimationFrame(loop);
    }

    function stop() {
      running = false;
      PianoAudio.stopBackingTrack();
      if (externalClock && externalClock.stop) { externalClock.stop(); }
      if (rafId !== null && window.cancelAnimationFrame) {
        window.cancelAnimationFrame(rafId);
      }
      rafId = null;
    }

    return {
      start,
      stop,
      handleKey,
      resize: resizeCanvas,
      isRunning() { return running; },
      stepForTest(songMs, paused) {
        updateState(songMs, Boolean(paused));
        drawFrame(songMs, Boolean(paused));
      },
      getSnapshot() {
        return buildResults();
      }
    };
  }

  window.PianoHostGame = {
    createGameEngine
  };
})();
