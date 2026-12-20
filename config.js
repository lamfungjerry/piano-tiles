window.CONFIG = {
  APP_VERSION: "v4.6.0",
  FIREBASE: {
    apiKey: "AIzaSyAh-oCS6zSv1sp-yLLQln_Yr-P25VnRL8g",
    authDomain: "piano-tiles-88fbf.firebaseapp.com",
    databaseURL: "https://piano-tiles-88fbf-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "piano-tiles-88fbf",
    storageBucket: "piano-tiles-88fbf.firebasestorage.app",
    messagingSenderId: "1048989219769",
    appId: "1:1048989219769:web:cb15be84c09c1f07965468",
    measurementId: "G-B5SQCWXQ8M"
  },
  DB_PATHS: {
    ROOMS: "piano_tiles_rooms",
    SONGS: "piano_tiles_songs",
    LEADERBOARD: "piano_tiles_leaderboard"
  },
  WEBRTC: {
    ICE_SERVERS: [
      { urls: "stun:stun.l.google.com:19302" },
      { urls: "stun:stun1.l.google.com:19302" }
    ]
  },
  STORAGE_PREFIX: "piano_tiles_v1_",
  GAME: {
    DEFAULT_LANES: 4,
    APPROACH_TIME_MS: 1250,
    PERFECT_WINDOW_MS: 85,
    GREAT_WINDOW_MS: 175,
    HOLD_TAIL_GRACE_MS: 220,
    COUNTDOWN_MS: 2400,
    DEFAULT_TILE_HEIGHT: 110,
    TILE_HEIGHT_PRESETS: {
      compact: 72,
      standard: 110,
      large: 145
    },
    SCORE_PERFECT: 100,
    SCORE_GREAT: 60,
    SCORE_HOLD_COMPLETE: 150,
    RAMP_START_MUL: 1.0,
    RAMP_END_MUL: 1.8,
    KEY_BINDINGS_P1: ["KeyA", "KeyS", "KeyD", "KeyF"],
    KEY_BINDINGS_P2: ["KeyJ", "KeyK", "KeyL", "Semicolon"]
  },
  YOUTUBE: {
    SYNC_INTERVAL_MS: 300,
    DRIFT_IGNORE_MS: 35,
    DRIFT_SNAP_MS: 450,
    DRIFT_LERP_FACTOR: 0.2,
    CONTROLLER_SYNC_INTERVAL_MS: 1000
  },
  BEAT_DETECTOR: {
    FFT_SIZE: 2048,
    FLUX_THRESHOLD_K: 1.45,
    MIN_ONSET_GAP_MS: 180,
    BPM_MIN: 70,
    BPM_MAX: 180,
    CAPTURE_LATENCY_COMP_MS: 80
  },
  CONTROLLER: {
    VIBRATE_MS: 12,
    DEFAULT_SFX_MODE: "piano",
    TACTILE_THUMP_START_HZ: 190,
    TACTILE_THUMP_END_HZ: 58,
    TACTILE_CLICK_MS: 14,
    TACTILE_GAIN: 0.28,
    PREVIEW_FREQS: [523.25, 587.33, 659.25, 783.99, 880.0]
  },
  PROFILE: {
    AVATAR_SIZE: 128,
    AVATAR_QUALITY: 0.72,
    MAX_NAME_LEN: 12,
    MAX_PROFILES: 10,
    PRESET_AVATARS: ["🎹", "🎸", "🎤", "🎧", "🦊", "🐱", "🐼", "🚀", "⚡", "👑"]
  },
  LEADERBOARD: {
    MAX_ENTRIES: 80,
    MAX_MESSAGE_LEN: 30
  }
};
