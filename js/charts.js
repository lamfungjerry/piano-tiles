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

  const SONGS = [
    Object.assign(
      { id: "twinkle", title: "小星星變奏（入門）", difficulty: "Easy", bpm: 112 },
      buildChartFromSteps(112, twinkleSteps, twinkleChords)
    ),
    Object.assign(
      { id: "ode", title: "歡樂頌（進階）", difficulty: "Normal", bpm: 128 },
      buildChartFromSteps(128, odeSteps, odeChords)
    ),
    Object.assign(
      { id: "canon", title: "卡農快板（挑戰）", difficulty: "Hard", bpm: 144 },
      buildChartFromSteps(144, canonSteps, canonChords)
    )
  ];

  window.PianoCharts = {
    list() {
      return SONGS;
    },
    getById(id) {
      return SONGS.find((s) => s.id === id) || SONGS[0];
    }
  };
})();
