(function () {
  function showFatalConfigError(source, missingKey, fixHint) {
    if (document.getElementById("fatal-config-alert")) return;
    const banner = document.createElement("div");
    banner.id = "fatal-config-alert";
    banner.style.cssText =
      "position:fixed;inset:0;z-index:999999;background:#b91c1c;color:#fff;" +
      "padding:24px;font-family:system-ui,-apple-system,sans-serif;overflow:auto;";
    banner.innerHTML =
      `<h2 style="margin:0 0 12px;font-size:20px;">設定讀取失敗 (${source})</h2>` +
      `<p style="margin:0 0 8px;font-size:16px;"><strong>缺失或無效參數：</strong><code>${missingKey}</code></p>` +
      `<p style="margin:0;font-size:14px;opacity:0.95;"><strong>修正位置：</strong>${fixHint}</p>`;
    document.body.prepend(banner);
  }

  function isInvalidConfigValue(val) {
    if (val === undefined || val === null) return true;
    if (Array.isArray(val) && val.length === 0) return true;
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (!trimmed) return true;
      if (/^(YOUR_|TODO|REPLACE_)/i.test(trimmed)) return true;
    }
    return false;
  }

  function getConfig(path) {
    if (typeof window.CONFIG !== "object" || window.CONFIG === null) {
      showFatalConfigError(
        "前端 config.js 缺失",
        "window.CONFIG",
        "請確認 config.js 已正確載入且無語法錯誤"
      );
      throw new Error("[CONFIG_MISSING] window.CONFIG is undefined");
    }
    const value = path
      .split(".")
      .reduce((obj, key) => (obj ? obj[key] : undefined), window.CONFIG);
    if (isInvalidConfigValue(value)) {
      showFatalConfigError(
        "前端 config.js 缺失",
        `CONFIG.${path}`,
        "請於主 GitHub Repo 的 config.js 補上此設定"
      );
      throw new Error(`[CONFIG_MISSING] CONFIG.${path}`);
    }
    return value;
  }

  function validateConfig(requiredPaths) {
    requiredPaths.forEach((path) => getConfig(path));
  }

  function getStorageKey(name) {
    return `${getConfig("STORAGE_PREFIX")}${name}`;
  }

  window.ConfigGuard = {
    showFatalConfigError,
    getConfig,
    validateConfig,
    getStorageKey
  };
})();
