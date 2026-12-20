window.CONFIG = {
  FIREBASE: {
    apiKey: "YOUR_API_KEY",
    authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
    databaseURL: "https://YOUR_PROJECT_ID-default-rtdb.firebaseio.com",
    projectId: "YOUR_PROJECT_ID",
    storageBucket: "YOUR_PROJECT_ID.firebasestorage.app",
    messagingSenderId: "YOUR_SENDER_ID",
    appId: "YOUR_APP_ID"
  },
  DB_PATHS: {
    ROOMS: "piano_tiles_rooms",
    LEADERBOARD: "piano_tiles_leaderboard"
  },
  WEBRTC: {
    ICE_SERVERS: [
      { urls: "stun:stun.l.google.com:19302" }
    ]
  },
  STORAGE_PREFIX: "piano_tiles_v1_",
  GAME: {
    DEFAULT_LANES: 4,
    APPROACH_TIME_MS: 1200,
    PERFECT_WINDOW_MS: 55,
    GREAT_WINDOW_MS: 120,
    HOLD_TAIL_GRACE_MS: 200
  }
};
