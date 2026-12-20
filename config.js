window.CONFIG = {
  APP_VERSION: "v2.0.1",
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
    APPROACH_TIME_MS: 1200,
    PERFECT_WINDOW_MS: 55,
    GREAT_WINDOW_MS: 120,
    HOLD_TAIL_GRACE_MS: 200
  },
  CONTROLLER: {
    VIBRATE_MS: 12,
    PREVIEW_FREQS: [523.25, 587.33, 659.25, 783.99, 880.0]
  }
};
