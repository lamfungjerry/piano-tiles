(function () {
  function buildChartFromSteps(bpm, steps, chordProg) {
    const beatMs = 60000 / bpm;
    const notes = [];
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      notes.push({
        t: Math.round(s.beat * beatMs),
        lane: s.lane,
        dur: s.holdBeats ? Math.round(s.holdBeats * beatMs) : 0,
        midi: s.midi
      });
    }
    notes.sort((a, b) => a.t - b.t);
    const last = notes[notes.length - 1];
    const durationMs = last ? last.t + last.dur + 1800 : 5000;
    const totalBeats = Math.ceil(durationMs / beatMs);
    return { notes, durationMs, totalBeats, chordProg };
  }

  // Song 1: 小星星變奏 (Easy, 112 BPM) — C Major backing chords (per 2 beats)
  const twinkleSteps = [
    { beat: 0, lane: 0, midi: 60 },
    { beat: 1, lane: 0, midi: 60 },
    { beat: 2, lane: 2, midi: 67 },
    { beat: 3, lane: 2, midi: 67 },
    { beat: 4, lane: 3, midi: 69 },
    { beat: 5, lane: 3, midi: 69 },
    { beat: 6, lane: 2, midi: 67, holdBeats: 1.5 },
    { beat: 8, lane: 2, midi: 65 },
    { beat: 9, lane: 2, midi: 65 },
    { beat: 10, lane: 1, midi: 64 },
    { beat: 11, lane: 1, midi: 64 },
    { beat: 12, lane: 1, midi: 62 },
    { beat: 13, lane: 0, midi: 62 },
    { beat: 14, lane: 0, midi: 60, holdBeats: 1.5 },
    { beat: 16, lane: 3, midi: 67 },
    { beat: 17, lane: 2, midi: 67 },
    { beat: 18, lane: 2, midi: 65 },
    { beat: 19, lane: 1, midi: 65 },
    { beat: 20, lane: 1, midi: 64 },
    { beat: 21, lane: 0, midi: 64 },
    { beat: 22, lane: 1, midi: 62, holdBeats: 1.5 },
    { beat: 24, lane: 3, midi: 67 },
    { beat: 25, lane: 3, midi: 67 },
    { beat: 26, lane: 2, midi: 65 },
    { beat: 27, lane: 2, midi: 65 },
    { beat: 28, lane: 1, midi: 64 },
    { beat: 29, lane: 1, midi: 64 },
    { beat: 30, lane: 0, midi: 62, holdBeats: 1.5 },
    { beat: 32, lane: 0, midi: 60 },
    { beat: 32.5, lane: 1, midi: 64 },
    { beat: 33, lane: 2, midi: 67 },
    { beat: 34, lane: 3, midi: 72 },
    { beat: 35, lane: 2, midi: 69 },
    { beat: 36, lane: 1, midi: 67 },
    { beat: 37, lane: 2, midi: 65 },
    { beat: 38, lane: 1, midi: 64 },
    { beat: 39, lane: 0, midi: 62 },
    { beat: 40, lane: 0, midi: 60, holdBeats: 2.0 },
    { beat: 40, lane: 3, midi: 72, holdBeats: 2.0 }
  ];
  const twinkleChords = [
    [48, 52, 55], [48, 52, 55], [53, 57, 60], [48, 52, 55],
    [53, 57, 60], [48, 52, 55], [43, 47, 50], [48, 52, 55]
  ];

  // Song 2: 歡樂頌 (Normal, 128 BPM)
  const odeSteps = [
    { beat: 0, lane: 1, midi: 64 },
    { beat: 1, lane: 1, midi: 64 },
    { beat: 2, lane: 2, midi: 65 },
    { beat: 3, lane: 3, midi: 67 },
    { beat: 4, lane: 3, midi: 67 },
    { beat: 5, lane: 2, midi: 65 },
    { beat: 6, lane: 1, midi: 64 },
    { beat: 7, lane: 0, midi: 62 },
    { beat: 8, lane: 0, midi: 60 },
    { beat: 9, lane: 0, midi: 60 },
    { beat: 10, lane: 1, midi: 62 },
    { beat: 11, lane: 2, midi: 64 },
    { beat: 12, lane: 2, midi: 64, holdBeats: 1.2 },
    { beat: 13.5, lane: 1, midi: 62 },
    { beat: 14, lane: 0, midi: 62, holdBeats: 1.5 },
    { beat: 16, lane: 1, midi: 64 },
    { beat: 17, lane: 2, midi: 64 },
    { beat: 18, lane: 2, midi: 65 },
    { beat: 19, lane: 3, midi: 67 },
    { beat: 20, lane: 3, midi: 67 },
    { beat: 21, lane: 2, midi: 65 },
    { beat: 22, lane: 1, midi: 64 },
    { beat: 23, lane: 0, midi: 62 },
    { beat: 24, lane: 0, midi: 60 },
    { beat: 25, lane: 1, midi: 60 },
    { beat: 26, lane: 2, midi: 62 },
    { beat: 27, lane: 3, midi: 64 },
    { beat: 28, lane: 1, midi: 62, holdBeats: 1.2 },
    { beat: 29.5, lane: 0, midi: 60 },
    { beat: 30, lane: 0, midi: 60, holdBeats: 1.5 },
    { beat: 32, lane: 1, midi: 62 },
    { beat: 33, lane: 1, midi: 62 },
    { beat: 34, lane: 2, midi: 64 },
    { beat: 35, lane: 0, midi: 60 },
    { beat: 36, lane: 1, midi: 62 },
    { beat: 37, lane: 2, midi: 64 },
    { beat: 37.5, lane: 3, midi: 65 },
    { beat: 38, lane: 2, midi: 64 },
    { beat: 39, lane: 0, midi: 60 },
    { beat: 40, lane: 1, midi: 62 },
    { beat: 41, lane: 2, midi: 64 },
    { beat: 41.5, lane: 3, midi: 65 },
    { beat: 42, lane: 2, midi: 64 },
    { beat: 43, lane: 1, midi: 62 },
    { beat: 44, lane: 0, midi: 60 },
    { beat: 45, lane: 1, midi: 62 },
    { beat: 46, lane: 2, midi: 55, holdBeats: 1.5 },
    { beat: 48, lane: 1, midi: 64 },
    { beat: 49, lane: 2, midi: 64 },
    { beat: 50, lane: 2, midi: 65 },
    { beat: 51, lane: 3, midi: 67 },
    { beat: 52, lane: 3, midi: 67 },
    { beat: 53, lane: 2, midi: 65 },
    { beat: 54, lane: 1, midi: 64 },
    { beat: 55, lane: 0, midi: 62 },
    { beat: 56, lane: 0, midi: 60 },
    { beat: 56, lane: 3, midi: 72 },
    { beat: 57, lane: 1, midi: 62 },
    { beat: 58, lane: 2, midi: 64 },
    { beat: 59, lane: 1, midi: 62 },
    { beat: 60, lane: 0, midi: 60, holdBeats: 2.0 },
    { beat: 60, lane: 3, midi: 72, holdBeats: 2.0 }
  ];
  const odeChords = [
    [48, 52, 55], [43, 47, 50], [45, 48, 52], [43, 47, 50],
    [48, 52, 55], [53, 57, 60], [43, 47, 50], [48, 52, 55]
  ];

  // Song 3: 卡農快板 (Hard, 144 BPM) — Classic Canon progression C-G-Am-Em-F-C-F-G
  const canonSteps = [
    { beat: 0, lane: 3, midi: 76 },
    { beat: 0.5, lane: 2, midi: 72 },
    { beat: 1, lane: 1, midi: 67 },
    { beat: 1.5, lane: 0, midi: 64 },
    { beat: 2, lane: 1, midi: 67 },
    { beat: 2.5, lane: 2, midi: 71 },
    { beat: 3, lane: 3, midi: 74 },
    { beat: 3.5, lane: 2, midi: 71 },
    { beat: 4, lane: 1, midi: 69 },
    { beat: 4.5, lane: 0, midi: 64 },
    { beat: 5, lane: 1, midi: 69 },
    { beat: 5.5, lane: 2, midi: 72 },
    { beat: 6, lane: 3, midi: 76 },
    { beat: 6.5, lane: 2, midi: 71 },
    { beat: 7, lane: 1, midi: 67 },
    { beat: 7.5, lane: 0, midi: 64 },
    { beat: 8, lane: 0, midi: 65, holdBeats: 1.5 },
    { beat: 8.5, lane: 2, midi: 69 },
    { beat: 9, lane: 3, midi: 72 },
    { beat: 10, lane: 1, midi: 64, holdBeats: 1.5 },
    { beat: 10.5, lane: 3, midi: 67 },
    { beat: 11, lane: 2, midi: 72 },
    { beat: 12, lane: 0, midi: 65 },
    { beat: 12.5, lane: 1, midi: 69 },
    { beat: 13, lane: 2, midi: 72 },
    { beat: 13.5, lane: 3, midi: 77 },
    { beat: 14, lane: 2, midi: 74 },
    { beat: 14.5, lane: 1, midi: 71 },
    { beat: 15, lane: 0, midi: 67 },
    { beat: 15.5, lane: 1, midi: 71 },
    { beat: 16, lane: 0, midi: 60 },
    { beat: 16, lane: 2, midi: 72 },
    { beat: 17, lane: 1, midi: 64 },
    { beat: 17, lane: 3, midi: 76 },
    { beat: 18, lane: 0, midi: 67 },
    { beat: 18.5, lane: 1, midi: 71 },
    { beat: 19, lane: 2, midi: 74 },
    { beat: 19.5, lane: 3, midi: 79 },
    { beat: 20, lane: 2, midi: 76 },
    { beat: 20.5, lane: 1, midi: 72 },
    { beat: 21, lane: 0, midi: 69 },
    { beat: 21.5, lane: 1, midi: 72 },
    { beat: 22, lane: 2, midi: 76 },
    { beat: 22.5, lane: 3, midi: 79 },
    { beat: 23, lane: 2, midi: 74 },
    { beat: 23.5, lane: 1, midi: 71 },
    { beat: 24, lane: 0, midi: 65 },
    { beat: 24.5, lane: 1, midi: 69 },
    { beat: 25, lane: 2, midi: 72 },
    { beat: 25.5, lane: 3, midi: 77 },
    { beat: 26, lane: 3, midi: 76 },
    { beat: 26.5, lane: 2, midi: 72 },
    { beat: 27, lane: 1, midi: 67 },
    { beat: 27.5, lane: 0, midi: 64 },
    { beat: 28, lane: 0, midi: 65 },
    { beat: 28, lane: 3, midi: 77 },
    { beat: 29, lane: 1, midi: 67 },
    { beat: 29, lane: 2, midi: 74 },
    { beat: 30, lane: 0, midi: 67 },
    { beat: 30.5, lane: 1, midi: 71 },
    { beat: 31, lane: 2, midi: 74 },
    { beat: 31.5, lane: 3, midi: 79 },
    { beat: 32, lane: 3, midi: 84 },
    { beat: 32.5, lane: 2, midi: 79 },
    { beat: 33, lane: 1, midi: 76 },
    { beat: 33.5, lane: 0, midi: 72 },
    { beat: 34, lane: 1, midi: 76 },
    { beat: 34.5, lane: 2, midi: 79 },
    { beat: 35, lane: 3, midi: 84 },
    { beat: 36, lane: 0, midi: 60, holdBeats: 2.0 },
    { beat: 36, lane: 3, midi: 84, holdBeats: 2.0 }
  ];
  const canonChords = [
    [48, 52, 55], [43, 47, 50], [45, 48, 52], [40, 43, 47],
    [41, 45, 48], [48, 52, 55], [41, 45, 48], [43, 47, 50]
  ];

  const BUILTIN_SONGS = [
    Object.assign(
      { id: "twinkle", source: "builtin", title: "小星星變奏（入門）", difficulty: "Easy", bpm: 112, introEndMs: Math.round((8 * 60000) / 112) },
      buildChartFromSteps(112, twinkleSteps, twinkleChords)
    ),
    Object.assign(
      { id: "ode", source: "builtin", title: "歡樂頌（進階）", difficulty: "Normal", bpm: 128, introEndMs: Math.round((8 * 60000) / 128) },
      buildChartFromSteps(128, odeSteps, odeChords)
    ),
    Object.assign(
      { id: "canon", source: "builtin", title: "卡農快板（挑戰）", difficulty: "Hard", bpm: 144, introEndMs: Math.round((8 * 60000) / 144) },
      buildChartFromSteps(144, canonSteps, canonChords)
    )
  ];

  let cloudSongs = [];

  function extractJsonText(rawText) {
    if (typeof rawText !== "string") return rawText;
    let txt = rawText.trim();
    const fence = txt.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence && fence[1]) {
      txt = fence[1].trim();
    }
    return txt;
  }

  function validateChartJson(input, laneCount) {
    const errors = [];
    const maxLanes = laneCount || 4;
    let obj = input;

    if (typeof input === "string") {
      try {
        obj = JSON.parse(extractJsonText(input));
      } catch (e) {
        return { ok: false, errors: ["JSON 語法錯誤：" + e.message], song: null, stats: null };
      }
    }

    if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
      return { ok: false, errors: ["根結構必須為 JSON 物件 { ... }"], song: null, stats: null };
    }

    const title = typeof obj.title === "string" ? obj.title.trim() : "";
    if (!title) errors.push("缺少有效的歌名 title");

    const youtubeUrl = typeof obj.youtubeUrl === "string" ? obj.youtubeUrl.trim() : "";
    let youtubeId = typeof obj.youtubeId === "string" ? obj.youtubeId.trim() : "";
    if (!youtubeId && youtubeUrl && window.PianoYouTube) {
      youtubeId = window.PianoYouTube.extractYouTubeId(youtubeUrl) || "";
    }
    if (!/^[A-Za-z0-9_-]{11}$/.test(youtubeId)) {
      errors.push("缺少有效的 11 位 youtubeId 或 youtubeUrl");
    }

    const bpm = Number(obj.bpm);
    if (!Number.isFinite(bpm) || bpm < 40 || bpm > 260) {
      errors.push("bpm 必須為 40 至 260 之間的數字");
    }

    const offsetMs = Number.isFinite(Number(obj.offsetMs)) ? Math.round(Number(obj.offsetMs)) : 0;
    const introEndMs = Number.isFinite(Number(obj.introEndMs)) ? Math.max(0, Math.round(Number(obj.introEndMs))) : 0;
    const artist = typeof obj.artist === "string" ? obj.artist.trim() : "";
    const difficulty = typeof obj.difficulty === "string" && obj.difficulty.trim()
      ? obj.difficulty.trim()
      : "Normal";

    if (!Array.isArray(obj.notes) || obj.notes.length === 0) {
      errors.push("notes 必須為非空陣列");
    }

    const cleanNotes = [];
    let holdCount = 0;
    if (Array.isArray(obj.notes)) {
      for (let i = 0; i < obj.notes.length; i++) {
        const n = obj.notes[i];
        if (!n || typeof n !== "object") {
          errors.push(`第 ${i + 1} 粒音符不是物件`);
          break;
        }
        const t = Math.round(Number(n.t));
        const lane = Math.floor(Number(n.lane));
        const dur = n.dur !== undefined ? Math.max(0, Math.round(Number(n.dur))) : 0;
        const midi = Number.isFinite(Number(n.midi)) ? Math.round(Number(n.midi)) : 60 + lane * 4;

        if (!Number.isFinite(t) || t < 0) {
          errors.push(`第 ${i + 1} 粒音符時間 t 無效（必須 >= 0 毫秒）`);
          break;
        }
        if (!Number.isInteger(lane) || lane < 0 || lane >= maxLanes) {
          errors.push(`第 ${i + 1} 粒音符軌道 lane=${n.lane} 超出範圍（0..${maxLanes - 1}）`);
          break;
        }
        if (!Number.isFinite(dur) || dur < 0 || dur > 12000) {
          errors.push(`第 ${i + 1} 粒音符長按 dur 無效`);
          break;
        }
        if (dur > 0) holdCount += 1;
        cleanNotes.push({ t, lane, dur, midi });
      }
    }

    cleanNotes.sort((a, b) => a.t - b.t || a.lane - b.lane);

    const lastNote = cleanNotes[cleanNotes.length - 1];
    const autoDurationMs = lastNote ? lastNote.t + lastNote.dur + 2000 : 10000;
    const durationMs = Number.isFinite(Number(obj.durationMs)) && Number(obj.durationMs) >= autoDurationMs
      ? Math.round(Number(obj.durationMs))
      : autoDurationMs;

    if (errors.length > 0) {
      return { ok: false, errors, song: null, stats: null };
    }

    const id = typeof obj.id === "string" && obj.id.trim()
      ? obj.id.trim()
      : ("yt_" + youtubeId + "_" + Date.now().toString(36));

    const song = {
      id,
      source: "youtube",
      title,
      artist,
      difficulty,
      youtubeUrl: youtubeUrl || ("https://www.youtube.com/watch?v=" + youtubeId),
      youtubeId,
      bpm: Math.round(bpm),
      offsetMs,
      introEndMs,
      durationMs,
      enabled: obj.enabled !== false,
      notes: cleanNotes
    };

    return {
      ok: true,
      errors: [],
      song,
      stats: {
        noteCount: cleanNotes.length,
        holdCount,
        durationSec: Math.ceil(durationMs / 1000)
      }
    };
  }

  function buildGeminiPrompt(opts) {
    const laneCount = opts.laneCount || 4;
    const bpm = Number(opts.bpm) || 120;
    const offsetMs = Number(opts.offsetMs) || 0;
    const introEndMs = Math.max(0, Math.round(Number(opts.introEndMs !== undefined ? opts.introEndMs : (opts.draftChart && opts.draftChart.introEndMs) || 0)));
    const durationSec = Number(opts.durationSec) || 180;
    const diff = opts.difficulty || "Normal";
    const diffRule =
      diff === "Easy" ? "輕鬆入門：主要放正拍（每 1 或 2 拍 1 粒音），極少雙押，長按輕鬆" :
      diff === "Hard" ? "挑戰高難度：副歌高潮加入半拍連打與雙押（同時間 2 軌），長按配合長音" :
      "標準街機：主歌穩健跟拍，副歌適度加密並加入少量長按藍條，偶爾雙押";

    const draftNotes = opts.draftChart && Array.isArray(opts.draftChart.notes) && opts.draftChart.notes.length > 0
      ? opts.draftChart.notes.map((n) => ({
          t: Math.round(n.t),
          lane: n.lane,
          dur: n.dur || 0,
          midi: Number.isFinite(Number(n.midi)) ? Math.round(Number(n.midi)) : 60
        }))
      : null;

    if (draftNotes) {
      const draftPayload = JSON.stringify({
        title: opts.title || opts.draftChart.title || "歌曲名稱",
        artist: opts.artist || opts.draftChart.artist || "",
        difficulty: diff,
        youtubeUrl: opts.youtubeUrl || opts.draftChart.youtubeUrl || ("https://www.youtube.com/watch?v=" + (opts.youtubeId || "")),
        youtubeId: opts.youtubeId || opts.draftChart.youtubeId || "",
        bpm,
        offsetMs,
        introEndMs,
        durationMs: durationSec * 1000,
        notes: draftNotes
      });

      return [
        "你係一位專業嘅 4 軌節奏遊戲（《鋼琴塊兒》風格）譜面精修師。",
        "以下係透過真實音訊波形自動捉拍生成嘅「初稿譜面 JSON」——入面每一粒音符嘅時間戳 `t`（毫秒）已經對準原曲真實鼓點，亦附帶初步估算嘅 `midi` 音高，但 `lane` 軌道編排同旋律音高仲偏機械。",
        "請你幫我**保留原有真實拍點時間軸**，並將呢份初稿精修成好玩、有主歌/副歌起伏、而且每粒音符都啱原曲調性（Key）嘅成品譜面 JSON。",
        "",
        "【歌曲資訊】",
        `- YouTube 連結：${opts.youtubeUrl || "(未提供)"}`,
        `- YouTube ID：${opts.youtubeId || "(請保留原 ID)"}`,
        `- 歌名：${opts.title || "(請根據影片補全正式歌名)"}`,
        `- 歌手：${opts.artist || "(請根據影片補全歌手)"}`,
        `- 參考 BPM：${bpm}（每拍約 ${Math.round(60000 / bpm)} ms）`,
        `- 前奏結束／正式計分點 introEndMs：${introEndMs > 0 ? introEndMs + " ms（請保留或微調至最準確嘅正拍位）" : "0（請根據原曲前奏長度自動填入主歌／主旋律正式進入嘅毫秒數，例如 12000）"}`,
        `- 影片總長度：約 ${durationSec} 秒`,
        `- 目標難度：${diff}（${diffRule}）`,
        "",
        "【精修硬性規則（極重要）】",
        "1. **鎖定真實時間戳 `t`**：請直接使用初稿 `notes` 嘅 `t` 時間點，**唔好隨意漂移、整體平移或自己另作一套時間軸**；只可以刪除過密雜音點，或者喺明顯副歌強拍位加入同 `t` 雙押（同時間 2 軌）。",
        `2. **優化鍵位流動性**：重新編排每粒音符嘅 \`lane\`（0 至 ${laneCount - 1}），多用左右順階梯（如 0→1→2→3）同雙手交替手感，避免同一條軌連續出現超過 2 次。`,
        "3. **強化長按與起伏**：喺主歌保持輕鬆、副歌加密，並喺長音／空檔明顯位置加上長按藍條（`dur` 設為 600 至 1600 毫秒，且唔好同下一粒同軌音符重疊）。",
        "4. **按原曲調性優化 `midi` 音高**：每粒音符必須包含 `midi`（整數 55 至 84），請按呢首歌嘅原調（Key）及主旋律／和弦走向編排和諧嘅鋼琴音高，確保玩家撳鍵伴彈時同 YouTube 原曲完全啱音唔走調。",
        "5. **標記前奏練習結束點 `introEndMs`**：喺 JSON 頂層填入 `introEndMs`（毫秒整數，對應原曲前奏完、主歌或主旋律正式入拍嗰一下）；遊戲會喺 `t < introEndMs` 期間顯示 READY 熱身不計分，到點前自動跟拍子倒數 3、2、1、START！",
        "6. **完整輸出全曲**：必須覆蓋由頭到尾整首歌，唔好中途截斷；只輸出純 JSON（唔好加任何解釋文字），可直接被 `JSON.parse()` 解析。",
        "",
        `【自動捉拍初稿 JSON（共 ${draftNotes.length} 粒音符，請在此基礎上精修）】`,
        draftPayload
      ].join("\n");
    }

    const sampleJson = JSON.stringify({
      title: opts.title || "歌曲名稱",
      artist: opts.artist || "歌手名稱",
      difficulty: diff,
      youtubeUrl: opts.youtubeUrl || ("https://www.youtube.com/watch?v=" + (opts.youtubeId || "dQw4w9WgXcQ")),
      youtubeId: opts.youtubeId || "dQw4w9WgXcQ",
      bpm,
      offsetMs,
      introEndMs: introEndMs || 10000,
      durationMs: durationSec * 1000,
      notes: [
        { t: 2000, lane: 0, dur: 0, midi: 60 },
        { t: 2500, lane: 1, dur: 0, midi: 64 },
        { t: 3000, lane: 2, dur: 900, midi: 67 },
        { t: 4000, lane: 3, dur: 0, midi: 72 }
      ]
    }, null, 2);

    const onsetBlock = Array.isArray(opts.detectedOnsets) && opts.detectedOnsets.length > 0
      ? [
          "",
          `【實測真實鼓點時間表（共 ${opts.detectedOnsets.length} 個，單位：毫秒；請優先對齊以下時間點編排軌道同長按，確保絕不走拍）】`,
          JSON.stringify(opts.detectedOnsets.slice(0, 450).map((o) => o.t))
        ].join("\n")
      : "";

    return [
      "你係一位專業嘅 4 軌節奏遊戲（《鋼琴塊兒》風格）譜面設計師。",
      "請根據以下 YouTube 歌曲資訊，為呢首歌設計一份完整、好玩、有主歌/副歌起伏變化嘅純 JSON 譜面。",
      "",
      "【歌曲資訊】",
      `- YouTube 連結：${opts.youtubeUrl || "(未提供)"}`,
      `- YouTube ID：${opts.youtubeId || "(請填入 11 位 ID)"}`,
      `- 歌名：${opts.title || "(請根據影片自動填入)"}`,
      `- 歌手：${opts.artist || "(請根據影片自動填入)"}`,
      `- 參考 BPM：${bpm}（每拍約 ${Math.round(60000 / bpm)} ms）`,
      `- 第一拍偏移 offsetMs：${offsetMs}`,
      `- 影片總長度：約 ${durationSec} 秒（請生成到歌曲結束前 3 秒，唔好只生成頭 10 秒）`,
      `- 目標難度：${diff}（${diffRule}）`,
      onsetBlock,
      "",
      "【嚴格格式要求】",
      "1. 只輸出純 JSON（唔好加額外解說文字），可直接被 JSON.parse() 解析。",
      `2. lane 軌道編號必須係 0 至 ${laneCount - 1} 嘅整數，左右流動自然，避免同一條軌連續出現超過 3 次。`,
      "3. t 為音符到達判定線嘅毫秒時間（嚴格由細到大排序）；一般短按 dur 設為 0，長按藍條 dur 設為 600 至 1800（毫秒）。",
      "4. 前奏同間奏較稀疏，副歌高潮密度提高，務必對齊 BPM 拍點格線。",
      "",
      "【標準 JSON 範例】",
      sampleJson
    ].join("\n");
  }

  function setCloudSongs(list) {
    if (!Array.isArray(list)) {
      cloudSongs = [];
      return;
    }
    const valid = [];
    for (let i = 0; i < list.length; i++) {
      const res = validateChartJson(list[i], 4);
      if (res.ok && res.song.enabled) {
        valid.push(res.song);
      }
    }
    cloudSongs = valid;
  }

  window.PianoCharts = {
    listBuiltin() {
      return BUILTIN_SONGS;
    },
    listYouTube() {
      return cloudSongs;
    },
    list() {
      return BUILTIN_SONGS.concat(cloudSongs);
    },
    getById(id) {
      const all = BUILTIN_SONGS.concat(cloudSongs);
      return all.find((s) => s.id === id) || BUILTIN_SONGS[0];
    },
    setCloudSongs,
    validateChartJson,
    buildGeminiPrompt
  };
})();
