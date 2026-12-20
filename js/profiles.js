(function () {
  const DEFAULT_COLORS = [
    "#ec4899", "#38bdf8", "#a855f7", "#4ade80", "#f59e0b", "#f43f5e", "#14b8a6", "#6366f1"
  ];

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function sanitizeName(raw) {
    const maxLen = ConfigGuard.getConfig("PROFILE.MAX_NAME_LEN");
    const cleaned = String(raw || "").replace(/[\r\n\t]/g, " ").trim();
    return cleaned.slice(0, maxLen) || "玩家";
  }

  function sanitizeMessage(raw) {
    const maxLen = ConfigGuard.getConfig("LEADERBOARD.MAX_MESSAGE_LEN");
    return String(raw || "").replace(/[\r\n\t]/g, " ").trim().slice(0, maxLen);
  }

  function randomProfileId() {
    return "u_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 6);
  }

  function pickColor(seedIdx) {
    return DEFAULT_COLORS[Math.abs(seedIdx || 0) % DEFAULT_COLORS.length];
  }

  function getProfilesKey() {
    return ConfigGuard.getStorageKey("profiles");
  }

  function getActiveKey() {
    return ConfigGuard.getStorageKey("active_profile");
  }

  function createDefaultProfile() {
    const presets = ConfigGuard.getConfig("PROFILE.PRESET_AVATARS");
    return {
      id: randomProfileId(),
      name: "玩家 1",
      avatarType: "emoji",
      avatarValue: presets[0],
      color: DEFAULT_COLORS[0]
    };
  }

  function readProfilesRaw() {
    try {
      const raw = localStorage.getItem(getProfilesKey());
      if (!raw) return [];
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      return arr.filter((p) => p && typeof p.id === "string" && typeof p.name === "string");
    } catch (_) {
      return [];
    }
  }

  function writeProfilesRaw(list) {
    try {
      localStorage.setItem(getProfilesKey(), JSON.stringify(list));
    } catch (_) {}
  }

  function listProfiles() {
    let list = readProfilesRaw();
    if (list.length === 0) {
      const def = createDefaultProfile();
      list = [def];
      writeProfilesRaw(list);
      try { localStorage.setItem(getActiveKey(), def.id); } catch (_) {}
    }
    return list;
  }

  function getActiveProfile() {
    const list = listProfiles();
    let activeId = null;
    try { activeId = localStorage.getItem(getActiveKey()); } catch (_) {}
    const found = list.find((p) => p.id === activeId);
    if (found) return found;
    try { localStorage.setItem(getActiveKey(), list[0].id); } catch (_) {}
    return list[0];
  }

  function setActiveProfile(id) {
    const list = listProfiles();
    const found = list.find((p) => p.id === id);
    if (!found) return list[0];
    try { localStorage.setItem(getActiveKey(), found.id); } catch (_) {}
    return found;
  }

  function saveProfile(input) {
    const maxProfiles = ConfigGuard.getConfig("PROFILE.MAX_PROFILES");
    const presets = ConfigGuard.getConfig("PROFILE.PRESET_AVATARS");
    const list = listProfiles();
    const name = sanitizeName(input.name);
    const avatarType = input.avatarType === "image" && typeof input.avatarValue === "string" && input.avatarValue.startsWith("data:image/")
      ? "image"
      : "emoji";
    const avatarValue = avatarType === "image"
      ? input.avatarValue
      : (input.avatarValue || presets[0]);

    const existingIdx = input.id ? list.findIndex((p) => p.id === input.id) : -1;
    let saved;
    if (existingIdx >= 0) {
      saved = {
        id: list[existingIdx].id,
        name,
        avatarType,
        avatarValue,
        color: input.color || list[existingIdx].color || pickColor(existingIdx)
      };
      list[existingIdx] = saved;
    } else {
      if (list.length >= maxProfiles) {
        list.pop();
      }
      saved = {
        id: randomProfileId(),
        name,
        avatarType,
        avatarValue,
        color: input.color || pickColor(list.length)
      };
      list.push(saved);
    }

    writeProfilesRaw(list);
    try { localStorage.setItem(getActiveKey(), saved.id); } catch (_) {}
    return saved;
  }

  function deleteProfile(id) {
    const list = listProfiles();
    if (list.length <= 1) return getActiveProfile();
    const next = list.filter((p) => p.id !== id);
    if (next.length === 0) return getActiveProfile();
    writeProfilesRaw(next);
    let activeId = null;
    try { activeId = localStorage.getItem(getActiveKey()); } catch (_) {}
    if (activeId === id || !next.some((p) => p.id === activeId)) {
      try { localStorage.setItem(getActiveKey(), next[0].id); } catch (_) {}
      return next[0];
    }
    return next.find((p) => p.id === activeId) || next[0];
  }

  function compressImageFile(file) {
    const size = ConfigGuard.getConfig("PROFILE.AVATAR_SIZE");
    const quality = ConfigGuard.getConfig("PROFILE.AVATAR_QUALITY");
    return new Promise((resolve, reject) => {
      if (!file) {
        reject(new Error("未選擇圖片"));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("讀取圖片失敗"));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("不支援的圖片格式"));
        img.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d");
          const side = Math.min(img.width, img.height);
          const sx = (img.width - side) / 2;
          const sy = (img.height - side) / 2;
          ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
          const dataUrl = canvas.toDataURL("image/jpeg", quality);
          resolve(dataUrl);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function renderAvatarHtml(profile, fallbackLabel, sizePx) {
    const sz = sizePx || 32;
    const fontSz = Math.max(11, Math.round(sz * 0.52));
    if (profile && profile.avatarType === "image" && typeof profile.avatarValue === "string" && profile.avatarValue.startsWith("data:image/")) {
      return `<span class="avatar-circle" style="width:${sz}px;height:${sz}px;"><img src="${profile.avatarValue}" alt="" class="avatar-img" /></span>`;
    }
    const bg = (profile && profile.color) || "#334155";
    const text = (profile && profile.avatarValue) ? escapeHtml(profile.avatarValue) : escapeHtml(fallbackLabel || "P");
    return `<span class="avatar-circle" style="width:${sz}px;height:${sz}px;background:${escapeHtml(bg)};font-size:${fontSz}px;">${text}</span>`;
  }

  window.PianoProfiles = {
    escapeHtml,
    sanitizeName,
    sanitizeMessage,
    listProfiles,
    getActiveProfile,
    setActiveProfile,
    saveProfile,
    deleteProfile,
    compressImageFile,
    renderAvatarHtml
  };
})();
