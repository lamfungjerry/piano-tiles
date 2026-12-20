(function () {
  function estimateBpmFromOnsets(onsets) {
    const bpmMin = ConfigGuard.getConfig("BEAT_DETECTOR.BPM_MIN");
    const bpmMax = ConfigGuard.getConfig("BEAT_DETECTOR.BPM_MAX");

    if (!Array.isArray(onsets) || onsets.length < 4) {
      return { bpm: 0, offsetMs: 0, confidence: 0 };
    }

    const sorted = onsets.slice().sort((a, b) => a.t - b.t);
    const votes = new Float64Array(bpmMax + 2);
    const intervals = [];

    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < Math.min(sorted.length, i + 5); j++) {
        const dt = sorted[j].t - sorted[i].t;
        if (dt < 200 || dt > 2200) continue;
        let bpm = 60000 / dt;
        while (bpm < bpmMin) bpm *= 2;
        while (bpm > bpmMax) bpm /= 2;
        if (bpm < bpmMin || bpm > bpmMax) continue;

        const w = (sorted[i].strength + sorted[j].strength) * 0.5;
        const bin = Math.round(bpm);
        votes[bin] += w;
        if (bin - 1 >= bpmMin) votes[bin - 1] += w * 0.5;
        if (bin + 1 <= bpmMax) votes[bin + 1] += w * 0.5;
        intervals.push({ bpm, w });
      }
    }

    let bestBin = 120;
    let bestScore = 0;
    let totalScore = 0;
    for (let b = bpmMin; b <= bpmMax; b++) {
      totalScore += votes[b];
      if (votes[b] > bestScore) {
        bestScore = votes[b];
        bestBin = b;
      }
    }

    if (bestScore <= 0) {
      return { bpm: 0, offsetMs: 0, confidence: 0 };
    }

    // Refine BPM using weighted average around winning bin
    let sumBpm = 0;
    let sumW = 0;
    for (let i = 0; i < intervals.length; i++) {
      if (Math.abs(intervals[i].bpm - bestBin) <= 3.5) {
        sumBpm += intervals[i].bpm * intervals[i].w;
        sumW += intervals[i].w;
      }
    }
    const refinedBpm = sumW > 0 ? Math.round(sumBpm / sumW) : bestBin;
    const beatMs = 60000 / refinedBpm;

    // Circular mean for beat phase offsetMs
    let sinSum = 0;
    let cosSum = 0;
    for (let i = 0; i < sorted.length; i++) {
      const phase = ((sorted[i].t % beatMs) / beatMs) * Math.PI * 2;
      const w = sorted[i].strength || 1;
      sinSum += Math.sin(phase) * w;
      cosSum += Math.cos(phase) * w;
    }
    let avgAngle = Math.atan2(sinSum, cosSum);
    if (avgAngle < 0) avgAngle += Math.PI * 2;
    const offsetMs = Math.round((avgAngle / (Math.PI * 2)) * beatMs);
    const confidence = Math.min(100, Math.round((bestScore / Math.max(1, totalScore)) * 450));

    return { bpm: refinedBpm, offsetMs, confidence };
  }

  function buildAutoChartFromOnsets(opts) {
    const onsets = Array.isArray(opts.onsets) ? opts.onsets.slice().sort((a, b) => a.t - b.t) : [];
    const laneCount = opts.laneCount || 4;
    const diff = opts.difficulty || "Normal";

    const minGapMs = diff === "Easy" ? 420 : diff === "Hard" ? 175 : 265;
    const strengthQuantile = diff === "Easy" ? 0.45 : diff === "Hard" ? 0.12 : 0.25;

    const strengths = onsets.map((o) => o.strength || 1).sort((a, b) => a - b);
    const minStrength = strengths.length > 0
      ? strengths[Math.floor(strengths.length * strengthQuantile)]
      : 0;
    const chordThreshold = strengths.length > 0
      ? strengths[Math.floor(strengths.length * 0.88)]
      : Infinity;

    const filtered = [];
    let lastT = -99999;
    for (let i = 0; i < onsets.length; i++) {
      const o = onsets[i];
      if (o.t < 400) continue;
      if ((o.strength || 1) < minStrength) continue;
      if (o.t - lastT < minGapMs) continue;
      filtered.push(o);
      lastT = o.t;
    }

    const notes = [];
    let prevLane = -1;
    let sameLaneRun = 0;

    for (let i = 0; i < filtered.length; i++) {
      const o = filtered[i];
      const next = filtered[i + 1];
      const gapToNext = next ? (next.t - o.t) : 1200;

      // Map spectral centroid (0..1) to lane 0..laneCount-1
      const c = Math.max(0, Math.min(0.999, Number.isFinite(o.centroid) ? o.centroid : ((i * 37) % 100) / 100));
      let lane = Math.floor(c * laneCount);

      if (lane === prevLane) {
        sameLaneRun += 1;
        if (sameLaneRun >= 2) {
          lane = (lane + (i % 2 === 0 ? 1 : laneCount - 1)) % laneCount;
          sameLaneRun = 0;
        }
      } else {
        sameLaneRun = 0;
      }

      // Create occasional Hold tiles when a strong hit is followed by breathing room
      let dur = 0;
      if (gapToNext >= 950 && (o.strength || 1) >= minStrength * 1.15) {
        dur = Math.min(1300, Math.round(gapToNext * 0.65));
      }

      notes.push({ t: Math.round(o.t), lane, dur });
      prevLane = lane;

      // In Hard mode, add occasional 2-lane double-tap on strong chorus peaks
      if (diff === "Hard" && dur === 0 && (o.strength || 1) >= chordThreshold && i % 2 === 0) {
        const secondLane = (lane + 2) % laneCount;
        notes.push({ t: Math.round(o.t), lane: secondLane, dur: 0 });
      }
    }

    const est = estimateBpmFromOnsets(onsets);
    const finalBpm = Number(opts.bpm) >= 40 ? Math.round(Number(opts.bpm)) : (est.bpm || 120);
    const lastNote = notes[notes.length - 1];
    const autoDur = lastNote ? lastNote.t + lastNote.dur + 2000 : 30000;
    const durationMs = Math.max(autoDur, Number(opts.durationMs || 0));

    return {
      title: opts.title || "YouTube 自動偵測歌曲",
      artist: opts.artist || "",
      difficulty: diff,
      youtubeUrl: opts.youtubeUrl || ("https://www.youtube.com/watch?v=" + (opts.youtubeId || "")),
      youtubeId: opts.youtubeId || "",
      bpm: finalBpm,
      offsetMs: Number.isFinite(Number(opts.offsetMs)) ? Math.round(Number(opts.offsetMs)) : 0,
      durationMs,
      notes
    };
  }

  function createLiveAudioCapture(options) {
    const getSongTimeMs = options.getSongTimeMs;
    const isSongPlaying = options.isSongPlaying;
    const onProgress = options.onProgress;
    const onStatus = options.onStatus;

    const fftSize = ConfigGuard.getConfig("BEAT_DETECTOR.FFT_SIZE");
    const fluxK = ConfigGuard.getConfig("BEAT_DETECTOR.FLUX_THRESHOLD_K");
    const minGapMs = ConfigGuard.getConfig("BEAT_DETECTOR.MIN_ONSET_GAP_MS");
    const modeAMinOnsets = ConfigGuard.getConfig("BEAT_DETECTOR.MODE_A_MIN_ONSETS");

    let stream = null;
    let audioCtx = null;
    let analyser = null;
    let rafId = null;
    let active = false;
    let mode = "A"; // "A" (15s BPM) | "B" (Full-song onset capture)

    let freqData = null;
    let prevFreq = null;
    let fluxHistory = [];
    let onsets = [];
    let lastOnsetSongMs = -99999;

    function stopCapture(reason) {
      active = false;
      if (rafId !== null && window.cancelAnimationFrame) {
        window.cancelAnimationFrame(rafId);
      }
      rafId = null;
      if (stream) {
        try { stream.getTracks().forEach((tr) => tr.stop()); } catch (_) {}
      }
      stream = null;
      if (audioCtx && audioCtx.close) {
        try { audioCtx.close(); } catch (_) {}
      }
      audioCtx = null;
      analyser = null;
      if (reason && onStatus) onStatus("stopped", reason);
    }

    function analyzeFrame() {
      if (!active || !analyser) return;

      if (!isSongPlaying || isSongPlaying()) {
        analyser.getByteFrequencyData(freqData);

        // Compute spectral flux over 60Hz..3500Hz bins (approx bins 2..160 at 44.1kHz/2048)
        let flux = 0;
        let energySum = 0;
        let weightedBinSum = 0;
        const binStart = 2;
        const binEnd = Math.min(freqData.length - 1, 160);

        for (let i = binStart; i <= binEnd; i++) {
          const cur = freqData[i];
          const diff = cur - prevFreq[i];
          if (diff > 0) flux += diff;
          energySum += cur;
          weightedBinSum += cur * (i - binStart);
          prevFreq[i] = cur;
        }

        const avgEnergy = energySum / (binEnd - binStart + 1);
        fluxHistory.push(flux);
        if (fluxHistory.length > 43) fluxHistory.shift();

        if (fluxHistory.length >= 12 && avgEnergy > 14) {
          let mean = 0;
          for (let i = 0; i < fluxHistory.length; i++) mean += fluxHistory[i];
          mean /= fluxHistory.length;

          let varSum = 0;
          for (let i = 0; i < fluxHistory.length; i++) {
            const d = fluxHistory[i] - mean;
            varSum += d * d;
          }
          const std = Math.sqrt(varSum / fluxHistory.length);
          const threshold = mean + fluxK * std;

          const songMs = getSongTimeMs ? getSongTimeMs() : performance.now();
          if (flux > threshold && flux > 140 && (songMs - lastOnsetSongMs) >= minGapMs) {
            lastOnsetSongMs = songMs;
            const centroid = energySum > 0
              ? Math.min(1, (weightedBinSum / energySum) / (binEnd - binStart))
              : 0.5;
            const strength = Number((flux / Math.max(1, threshold)).toFixed(2));
            onsets.push({
              t: Math.max(0, Math.round(songMs)),
              strength,
              centroid: Number(centroid.toFixed(3))
            });

            if (onProgress) {
              const est = onsets.length >= 6 ? estimateBpmFromOnsets(onsets) : { bpm: 0, offsetMs: 0, confidence: 0 };
              onProgress({
                mode,
                count: onsets.length,
                latestSongMs: Math.round(songMs),
                level: Math.min(100, Math.round(avgEnergy * 1.4)),
                est
              });
            }

            if (mode === "A" && onsets.length >= modeAMinOnsets) {
              const est = estimateBpmFromOnsets(onsets);
              if (est.bpm > 0 && onsets.length >= modeAMinOnsets + 4) {
                stopCapture(`測拍完成！偵測到 ${onsets.length} 個鼓點 → 估算 BPM = ${est.bpm}`);
                return;
              }
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(analyzeFrame);
    }

    function startCapture(sourceType, captureMode) {
      stopCapture();
      mode = captureMode || "A";
      onsets = [];
      fluxHistory = [];
      lastOnsetSongMs = -99999;

      if (!navigator.mediaDevices) {
        return Promise.reject(new Error("瀏覽器不支援音訊擷取（需使用 HTTPS 或桌面版 Chrome/Edge）"));
      }

      let mediaPromise;
      if (sourceType === "tab") {
        if (!navigator.mediaDevices.getDisplayMedia) {
          return Promise.reject(new Error("此瀏覽器不支援「分頁音訊擷取」，請改用桌面版 Chrome/Edge 或切換「麥克風模式」"));
        }
        mediaPromise = navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          }
        });
      } else {
        mediaPromise = navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          }
        });
      }

      return mediaPromise.then((s) => {
        // Stop video tracks immediately if tab-capture returned a video track
        const audioTracks = s.getAudioTracks();
        if (!audioTracks || audioTracks.length === 0) {
          s.getTracks().forEach((tr) => tr.stop());
          throw new Error("未勾選「分享分頁音訊」！請再按一次並記得勾選左下角嘅音訊開關。");
        }
        s.getVideoTracks().forEach((vt) => vt.stop());

        stream = new MediaStream(audioTracks);
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AudioCtx();
        if (audioCtx.state !== "running" && audioCtx.resume) {
          audioCtx.resume();
        }
        const src = audioCtx.createMediaStreamSource(stream);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = fftSize;
        analyser.smoothingTimeConstant = 0.25;
        src.connect(analyser);

        freqData = new Uint8Array(analyser.frequencyBinCount);
        prevFreq = new Uint8Array(analyser.frequencyBinCount);
        active = true;

        audioTracks[0].onended = () => {
          stopCapture("已停止分頁音訊分享");
        };

        if (onStatus) {
          onStatus("capturing", sourceType === "tab"
            ? (mode === "A" ? "正在數碼直讀分頁音訊（約 15 秒自動測出 BPM）..." : "正在全曲數碼捉拍（請讓 YouTube 以 1.0x 播放至歌尾，完成後按停止）...")
            : (mode === "A" ? "正在用麥克風收音測 BPM..." : "正在用麥克風全曲捉拍..."));
        }

        rafId = window.requestAnimationFrame(analyzeFrame);
        return true;
      });
    }

    return {
      startCapture,
      stopCapture,
      isActive() { return active; },
      getOnsets() { return onsets.slice(); }
    };
  }

  window.PianoBeatDetector = {
    estimateBpmFromOnsets,
    buildAutoChartFromOnsets,
    createLiveAudioCapture
  };
})();
