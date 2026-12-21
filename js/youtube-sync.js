(function () {
  let apiPromise = null;

  function extractYouTubeId(input) {
    if (!input || typeof input !== "string") return null;
    const trimmed = input.trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(trimmed)) return trimmed;
    const patterns = [
      /[?&]v=([A-Za-z0-9_-]{11})/,
      /youtu\.be\/([A-Za-z0-9_-]{11})/,
      /youtube\.com\/embed\/([A-Za-z0-9_-]{11})/,
      /youtube\.com\/shorts\/([A-Za-z0-9_-]{11})/,
      /youtube\.com\/live\/([A-Za-z0-9_-]{11})/
    ];
    for (let i = 0; i < patterns.length; i++) {
      const m = trimmed.match(patterns[i]);
      if (m && m[1]) return m[1];
    }
    return null;
  }

  function loadYouTubeAPI() {
    if (window.YT && window.YT.Player) {
      return Promise.resolve(window.YT);
    }
    if (apiPromise) return apiPromise;
    apiPromise = new Promise((resolve, reject) => {
      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = function () {
        if (typeof prevReady === "function") prevReady();
        resolve(window.YT);
      };
      if (document.createElement && document.head) {
        const tag = document.createElement("script");
        tag.src = "https://www.youtube.com/iframe_api";
        tag.onerror = () => reject(new Error("無法載入 YouTube IFrame API"));
        document.head.appendChild(tag);
      } else {
        reject(new Error("無瀏覽器 DOM 環境可載入 YouTube API"));
      }
    });
    return apiPromise;
  }

  function createYouTubeClock(options) {
    const containerId = options.containerId;
    const onStateChange = options.onStateChange;
    const onError = options.onError;

    const syncIntervalMs = ConfigGuard.getConfig("YOUTUBE.SYNC_INTERVAL_MS");
    const driftIgnoreMs = ConfigGuard.getConfig("YOUTUBE.DRIFT_IGNORE_MS");
    const driftSnapMs = ConfigGuard.getConfig("YOUTUBE.DRIFT_SNAP_MS");
    const driftLerp = ConfigGuard.getConfig("YOUTUBE.DRIFT_LERP_FACTOR");

    let player = null;
    let ready = false;
    let currentVideoId = null;
    let offsetMs = 0;
    let requestedRate = 1.0;
    let actualRate = 1.0;
    let rateAppliedForVideo = false;

    let playing = false;
    let ended = false;
    let anchorSongMs = 0;
    let anchorPerfMs = 0;
    let lastSyncPerfMs = 0;
    let lastErrorText = "";

    function clampRate(r) {
      const n = Number(r);
      if (!Number.isFinite(n) || n <= 0) return 1.0;
      return Math.max(0.25, Math.min(2.0, n));
    }

    function readActualRate() {
      if (player && typeof player.getPlaybackRate === "function") {
        try {
          const r = player.getPlaybackRate();
          if (Number.isFinite(r) && r > 0) return clampRate(r);
        } catch (_) {}
      }
      return actualRate;
    }

    function emitState(stateName, detail) {
      if (onStateChange) onStateChange(stateName, detail);
    }

    function ensurePlayer(videoId) {
      return loadYouTubeAPI().then((YT) => {
        if (player && ready) {
          return player;
        }
        return new Promise((resolve) => {
          player = new YT.Player(containerId, {
            width: "100%",
            height: "100%",
            videoId,
            playerVars: {
              autoplay: 0,
              controls: 1,
              rel: 0,
              modestbranding: 1,
              playsinline: 1
            },
            events: {
              onReady() {
                ready = true;
                resolve(player);
              },
              onStateChange(e) {
                const st = e.data;
                const PS = YT.PlayerState;
                if (st === PS.PLAYING) {
                  playing = true;
                  ended = false;
                  let forcedRate = false;
                  if (player && player.setPlaybackRate) {
                    const curRate = readActualRate();
                    if (!rateAppliedForVideo || Math.abs(curRate - requestedRate) >= 0.05) {
                      rateAppliedForVideo = true;
                      forcedRate = true;
                      try { player.setPlaybackRate(requestedRate); } catch (_) {}
                    }
                  }
                  const reportedAfter = readActualRate();
                  actualRate = forcedRate ? requestedRate : reportedAfter;
                  const rawSec = player.getCurrentTime ? player.getCurrentTime() : 0;
                  anchorSongMs = rawSec * 1000 + offsetMs;
                  anchorPerfMs = performance.now();
                  lastSyncPerfMs = anchorPerfMs;
                  emitState("playing", `YouTube 播放中（${actualRate.toFixed(2).replace(/\.00$/, "")}x 已同步）`);
                } else if (st === PS.BUFFERING) {
                  playing = false;
                  emitState("buffering", "YouTube 緩衝／廣告中，樂譜已自動暫停...");
                } else if (st === PS.PAUSED) {
                  playing = false;
                  emitState("paused", "YouTube 已暫停");
                } else if (st === PS.ENDED) {
                  playing = false;
                  ended = true;
                  emitState("ended", "影片播放完畢");
                } else if (st === PS.CUED || st === PS.UNSTARTED) {
                  playing = false;
                  emitState("waiting", "等待 YouTube 開始播放（如有廣告請按略過）");
                }
              },
              onPlaybackRateChange(e) {
                const now = performance.now();
                if (playing) {
                  anchorSongMs = anchorSongMs + (now - anchorPerfMs) * actualRate;
                  anchorPerfMs = now;
                  lastSyncPerfMs = now;
                }
                actualRate = clampRate(e && e.data ? e.data : readActualRate());
                if (playing) {
                  emitState("playing", `YouTube 播放中（${actualRate.toFixed(2).replace(/\.00$/, "")}x 已同步）`);
                }
              },
              onError(e) {
                playing = false;
                const code = e && e.data;
                let msg = `YouTube 播放錯誤 (code ${code})`;
                if (code === 101 || code === 150) {
                  msg = "此影片禁止外部嵌入播放（Error 101/150），請到管理頁更換歌詞版或現場版連結";
                } else if (code === 100) {
                  msg = "找不到此 YouTube 影片或已被設為私人";
                } else if (code === 2) {
                  msg = "無效的 YouTube 影片 ID";
                }
                lastErrorText = msg;
                emitState("error", msg);
                if (onError) onError(msg, code);
              }
            }
          });
        });
      });
    }

    function startVideo(opts) {
      currentVideoId = opts.youtubeId;
      offsetMs = Number(opts.offsetMs || 0);
      requestedRate = clampRate(opts.playbackRate || 1.0);
      actualRate = requestedRate;
      rateAppliedForVideo = false;
      playing = false;
      ended = false;
      lastErrorText = "";
      anchorSongMs = offsetMs;
      anchorPerfMs = performance.now();
      lastSyncPerfMs = anchorPerfMs;
      emitState("loading", "正在載入 YouTube 官方播放器...");

      return ensurePlayer(currentVideoId).then((p) => {
        if (p.loadVideoById) {
          p.loadVideoById({ videoId: currentVideoId, startSeconds: 0 });
        }
        if (p.setPlaybackRate) {
          try { p.setPlaybackRate(requestedRate); } catch (_) {}
        }
        if (p.playVideo) {
          try { p.playVideo(); } catch (_) {}
        }
        return p;
      });
    }

    function getSongTimeMs() {
      const now = performance.now();
      if (!playing) {
        return anchorSongMs;
      }

      let estMs = anchorSongMs + (now - anchorPerfMs) * actualRate;

      if (player && player.getCurrentTime && (now - lastSyncPerfMs >= syncIntervalMs)) {
        lastSyncPerfMs = now;
        const reportedRate = readActualRate();
        if (Math.abs(reportedRate - actualRate) >= 0.05) {
          actualRate = reportedRate;
        }
        const ytMs = player.getCurrentTime() * 1000 + offsetMs;
        const drift = ytMs - estMs;
        const absDrift = Math.abs(drift);
        const rateScale = Math.max(1, actualRate);
        const effSnapMs = driftSnapMs * rateScale;
        const effIgnoreMs = driftIgnoreMs * rateScale;

        if (absDrift > effSnapMs) {
          estMs = ytMs;
          anchorSongMs = ytMs;
          anchorPerfMs = now;
        } else if (absDrift > effIgnoreMs) {
          estMs = estMs + drift * driftLerp;
          anchorSongMs = estMs;
          anchorPerfMs = now;
        }
      }

      return estMs;
    }

    function setOffsetMs(nextOffset) {
      const prev = offsetMs;
      offsetMs = Number(nextOffset || 0);
      anchorSongMs += (offsetMs - prev);
    }

    function stop() {
      playing = false;
      if (player && player.pauseVideo) {
        try { player.pauseVideo(); } catch (_) {}
      }
    }

    function destroy() {
      stop();
      if (player && player.destroy) {
        try { player.destroy(); } catch (_) {}
      }
      player = null;
      ready = false;
    }

    // Helper for automated unit testing of 3-tier drift correction
    function _injectMockPlayerForTest(mockPlayer, initOffsetMs, rate) {
      player = mockPlayer;
      ready = true;
      offsetMs = Number(initOffsetMs || 0);
      requestedRate = clampRate(rate || 1.0);
      actualRate = requestedRate;
      rateAppliedForVideo = true;
      playing = true;
      anchorSongMs = offsetMs;
      anchorPerfMs = performance.now();
      lastSyncPerfMs = anchorPerfMs;
    }

    return {
      startVideo,
      getSongTimeMs,
      setOffsetMs,
      stop,
      destroy,
      isPlaying() { return playing; },
      isEnded() { return ended; },
      isPausedOrBuffering() { return !playing && !ended; },
      getPlaybackRate() { return actualRate; },
      getLastError() { return lastErrorText; },
      getCurrentRawSec() { return player && player.getCurrentTime ? player.getCurrentTime() : 0; },
      getDurationSec() { return player && player.getDuration ? player.getDuration() : 0; },
      _injectMockPlayerForTest
    };
  }

  window.PianoYouTube = {
    extractYouTubeId,
    loadYouTubeAPI,
    createYouTubeClock
  };
})();
