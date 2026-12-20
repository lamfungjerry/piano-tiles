(function () {
  const MAJOR_INTERVALS = [0, 2, 4, 5, 7, 9, 11];
  const MINOR_INTERVALS = [0, 2, 3, 5, 7, 8, 10];

  function freqToMidi(freq) {
    if (!Number.isFinite(freq) || freq <= 0) return 60;
    return Math.round(69 + 12 * (Math.log(freq / 440) / Math.LN2));
  }

  function clampPianoMidi(midi) {
    let m = Math.round(midi);
    while (m < 55) m += 12;
    while (m > 84) m -= 12;
    return m;
  }

  function detectScaleFromOnsets(onsets) {
    const pcWeights = new Float64Array(12);
    let hasMidi = false;
    for (let i = 0; i < onsets.length; i++) {
      const m = onsets[i].midi;
      if (Number.isFinite(m) && m > 0) {
        hasMidi = true;
        pcWeights[((Math.round(m) % 12) + 12) % 12] += (onsets[i].strength || 1);
      }
    }
    if (!hasMidi) {
      return { root: 0, intervals: MAJOR_INTERVALS };
    }

    let bestRoot = 0;
    let bestIntervals = MAJOR_INTERVALS;
    let bestScore = -1;

    for (let root = 0; root < 12; root++) {
      [MAJOR_INTERVALS, MINOR_INTERVALS].forEach((intervals) => {
        let score = 0;
        for (let k = 0; k < intervals.length; k++) {
          const pc = (root + intervals[k]) % 12;
          const weightMul = (k === 0 || k === 4) ? 1.25 : 1.0;
          score += pcWeights[pc] * weightMul;
        }
        if (score > bestScore) {
          bestScore = score;
          bestRoot = root;
          bestIntervals = intervals;
        }
      });
    }
    return { root: bestRoot, intervals: bestIntervals };
  }

  function quantizeMidiToScale(midi, scale, lane, laneCount) {
    const target = Number.isFinite(midi) && midi > 0
      ? clampPianoMidi(midi)
      : (60 + scale.root + Math.round((lane / Math.max(1, laneCount - 1)) * 12));

    let bestMidi = target;
    let bestDist = Infinity;
    for (let oct = 48; oct <= 84; oct += 12) {
      for (let i = 0; i < scale.intervals.length; i++) {
        const cand = oct + ((scale.root + scale.intervals[i]) % 12);
        if (cand < 55 || cand > 84) continue;
        const d = Math.abs(cand - target);
        if (d < bestDist) {
          bestDist = d;
          bestMidi = cand;
        }
      }
    }
    return bestMidi;
  }

  function detectDominantMidiFromSpectrum(freqData, sampleRate, fftSize) {
    if (!freqData || !sampleRate || !fftSize) return 60;
    const binHz = sampleRate / fftSize;
    const minBin = Math.max(2, Math.floor(130 / binHz));
    const maxBin = Math.min(freqData.length - 1, Math.ceil(1150 / binHz));
    let bestBin = -1;
    let bestVal = 18;
    for (let i = minBin; i <= maxBin; i++) {
      // Slight preference for mid-range melody (240Hz-880Hz) over sub-bass rumble
      const hz = i * binHz;
      const weight = (hz >= 220 && hz <= 880) ? 1.15 : 0.9;
      const score = freqData[i] * weight;
      if (score > bestVal) {
        bestVal = score;
        bestBin = i;
      }
    }
    if (bestBin < 0) return 60;
    return clampPianoMidi(freqToMidi(bestBin * binHz));
  }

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
    const scale = detectScaleFromOnsets(onsets);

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

      let dur = 0;
      if (gapToNext >= 950 && (o.strength || 1) >= minStrength * 1.15) {
        dur = Math.min(1300, Math.round(gapToNext * 0.65));
      }

      const midi = quantizeMidiToScale(o.midi, scale, lane, laneCount);
      notes.push({ t: Math.round(o.t), lane, dur, midi });
      prevLane = lane;

      if (diff === "Hard" && dur === 0 && (o.strength || 1) >= chordThreshold && i % 2 === 0) {
        const secondLane = (lane + 2) % laneCount;
        const harmonyMidi = quantizeMidiToScale(midi + 4, scale, secondLane, laneCount);
        notes.push({ t: Math.round(o.t), lane: secondLane, dur: 0, midi: harmonyMidi });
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

  function createTabAudioCapture(options) {
    const getSongTimeMs = options.getSongTimeMs;
    const isSongPlaying = options.isSongPlaying;
    const onProgress = options.onProgress;
    const onStatus = options.onStatus;

    const fftSize = ConfigGuard.getConfig("BEAT_DETECTOR.FFT_SIZE");
    const fluxK = ConfigGuard.getConfig("BEAT_DETECTOR.FLUX_THRESHOLD_K");
    const minGapMs = ConfigGuard.getConfig("BEAT_DETECTOR.MIN_ONSET_GAP_MS");
    const captureLatencyCompMs = ConfigGuard.getConfig("BEAT_DETECTOR.CAPTURE_LATENCY_COMP_MS");

    let stream = null;
    let audioCtx = null;
    let analyser = null;
    let rafId = null;
    let active = false;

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
            const midi = detectDominantMidiFromSpectrum(
              freqData,
              audioCtx ? audioCtx.sampleRate : 44100,
              fftSize
            );
            onsets.push({
              t: Math.max(0, Math.round(songMs - captureLatencyCompMs)),
              strength,
              centroid: Number(centroid.toFixed(3)),
              midi
            });

            if (onProgress) {
              const est = onsets.length >= 6 ? estimateBpmFromOnsets(onsets) : { bpm: 0, offsetMs: 0, confidence: 0 };
              onProgress({
                count: onsets.length,
                latestSongMs: Math.round(songMs),
                level: Math.min(100, Math.round(avgEnergy * 1.4)),
                est
              });
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(analyzeFrame);
    }

    function startCapture() {
      stopCapture();
      onsets = [];
      fluxHistory = [];
      lastOnsetSongMs = -99999;

      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
        return Promise.reject(new Error("此瀏覽器不支援「分頁音訊擷取」，請使用桌面版 Chrome 或 Edge 開啟管理頁。"));
      }

      return navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        },
        preferCurrentTab: true,
        selfBrowserSurface: "include"
      }).then((s) => {
        const audioTracks = s.getAudioTracks();
        if (!audioTracks || audioTracks.length === 0) {
          s.getTracks().forEach((tr) => tr.stop());
          throw new Error("未勾選「同時分享分頁音訊」！請再按一次，在彈窗揀「此分頁」並確認開啟音訊開關。");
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
          onStatus("capturing", "正在數碼直讀分頁音訊（1.0x 原速全曲捉拍＋偵測音高，播完自動停）...");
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
    createTabAudioCapture,
    detectScaleFromOnsets
  };
})();
