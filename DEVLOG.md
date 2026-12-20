# 開發踩坑與防回歸紀錄（DEVLOG）

本文件記錄本專案開發過程中遇到的所有實機問題、根本原因、修復方案與「防回歸守則」。**日後修改程式碼或開啟新開發階段前，必須先核對本文件，避免重複引入已修復的 Bug。**

---

## [2026-12-20] Bug #01：ICE Candidate 競態丟棄

- **現象**：裝置端在 SDP 握手完成前收到對方的 ICE Candidate，直接呼叫 `pc.addIceCandidate()` 導致失敗被靜默略過。
- **修復方案**：Host 與 Controller 雙邊皆建立 `pendingCandidates` 暫存佇列與 `remoteDescSet` 旗標，待 `setRemoteDescription()` 完成後立即 flush。
- **防回歸守則**：嚴禁移除 `pendingCandidates` 佇列與 `remoteDescSet` 檢查，亦不可用空 `catch` 靜默吞錯。

---

## [2026-12-20] Bug #02：Android 交換完 Offer/Answer 與 ICE 後永久卡在 `ICE_STATE=checking`

- **實機 Log 證據（v1.1 / Android 10 Chrome）**：
  - `OFFER_RECEIVED` → `REMOTE_DESC_SET flushing 2 queued candidates` → `ANSWER_SENT` → `ICE_STATE=checking` → `ICE_SENT #1 typ=host` / `#2 typ=srflx`，之後永不到達 `DC_OPEN`。
- **根本原因**：
  - macOS 瀏覽器在未授予麥克風／相機權限時，WebRTC 會用 **mDNS（`.local`）** 隱藏本機區域網 IP；iPhone 內建 Apple Bonjour 可瞬間解析 `.local` 建立 LAN 直連，但 Android Chrome 往往無法解析 macOS 的臨時 `.local` 主機名；同時家裡 Router 多半阻擋 `srflx` 公網 IP 的 NAT Hairpinning（內網繞外網回連內網），令 Android 永遠卡在 `checking`。
- **修復方案（v1.3.0）**：
  - 保留 **WebRTC DataChannel 為第一優先**（iPhone 與可直連裝置照享 2–10ms 局域網直連）。
  - 在 `js/network.js` 加入 **3.5 秒自動備援切換（`WEBRTC_FALLBACK_MS = 3500`）**：若 WebRTC 3.5 秒內未能打開 DataChannel（或 `iceConnectionState === "failed"`），自動無縫切換至 **Firebase Realtime Database 即時備援通道**（新加坡節點單程約 25–45ms，並照樣量度延遲供音遊判定補償）。
- **防回歸守則**：
  - 切勿移除 `activateFirebaseFallback()` 自動備援邏輯，也不要為了繞過 mDNS 而向玩家強索麥克風／相機權限。

---

## [2026-12-20] Bug #03：v1.3.0 手機端連線出現全黑畫面（JS Temporal Dead Zone）

- **現象**：電腦端正常顯示 `v1.3.0`，但 iPhone 與 Android 掃碼進入 `?room=xxxx&p=1` 時畫面全黑（所有 View 保持 `display: none`）。
- **根本原因**：`index.html` 將 `(function bootApp() { ... })()` 放在 `<script>` 最頂部，啟動時即時呼叫 `startController()`，而 `let activeController = null;` 宣告在下方，觸發 JavaScript TDZ `ReferenceError: Cannot access 'activeController' before initialization`；加上缺少全域 `window.onerror` 捕捉，令手機端靜默停在黑底。
- **修復方案（v1.3.1）**：
  1. 將所有頂層狀態變數（`activeController`、`ctrlKeysInitialized`、`stopLobbyWatch`）移到 `<script>` 最頂部，並將 `bootApp()` 移至 `<script>` 最底部。
  2. 加入全域 `window.addEventListener("error")` 與 `unhandledrejection` 紅色報錯覆蓋層，確保以後任何執行期錯誤都會即時顯示原因，不再出現黑畫面。
- **防回歸守則**：
  - 每次 commit 前，必須以自動化腳本模擬執行全部 3 種入口模式（電腦 Host `""`、手機 Controller `"?room=1234&p=1"`、手機 Lobby `"?mode=lobby&room=1234"`）並確認零錯誤、對應 View 正確顯示後才可提交。

---

## [2026-12-20] 架構守則 #03：iPhone 純網頁震動限制

- **背景**：iOS 所有瀏覽器底層皆為 WebKit，不支援 `navigator.vibrate()`；隱藏 `<input type="checkbox" switch>` 的程式觸發震動手法自 iOS 26.5 起已被 Apple 封鎖。
- **採用方案**：Android 保留 `navigator.vibrate(12)`；iPhone 改用 **v4.5.1 雙層觸覺回饋方案**：(1) 無音高低頻瞬態「篤」＋機械微響點擊音（14ms，不與原曲撞調，並記憶於 `localStorage`），(2) 0 延遲按鍵下陷、指尖落點光爆波紋與按鍵區微震動畫（支援 `prefers-reduced-motion`）。

---

## [2026-12-20] 架構守則 #04：WebRTC DataChannel 必須無序不重傳

- **採用方案**：`pc.createDataChannel("input", { ordered: false, maxRetransmits: 0 })`，避免 Wi-Fi 掉包造成按鍵塞車延遲。

---

## [2026-12-20] 架構守則 #05：單一設定中心、版本號顯示與防快取

- **採用方案**：
  - 所有設定集中於 `config.js`（含 `APP_VERSION`），由 `js/config-guard.js` 啟動即 Fail-Fast 驗證，嚴禁 `||` / `??` 預設值。
  - 電腦與手機頂欄一律顯示 `APP_VERSION` 藍色版本標籤，且 `index.html` 載入所有本機 `.js` 時必帶 `?v=<version>` 防止手機快取舊檔。
- **防回歸守則**：每次發佈更新必須同步遞增 `config.js` 的 `APP_VERSION` 與 `index.html`、`admin.html` 的 `?v=`。

---

## [2026-12-20] Bug #04：YouTube 2 倍速方塊跳走／消失與「情況 B」方塊集體偏遲

- **現象**：
  1. 選擇 1.5x / 1.8x / 2.0x 玩 YouTube 歌時，方塊落得極快甚至突然跳走消失，幾乎無法遊玩。
  2. 部份透過分頁音訊捉拍上架嘅 YouTube 歌，體感上全首歌啲方塊都集體慢半拍（延遲約 60–120ms）。
- **根本原因**：
  1. **雙重加速（4 倍速 Bug）**：YouTube 影片以 `clockRate = 2.0` 推進 `songMs`，同時 `host.js` 與 `controller.js` 繪圖時又把 `baseApproachMs` 再除以 `speedMul = 2.0`，導致實際物理下落時間變成 `baseApproachMs / 4`（0.45 秒），再加判定窗口無乘以 `clockRate`，實時容錯縮水一半。
  2. **YouTube `setPlaybackRate` 失效與硬跳躍**：YouTube IFrame API 在 `loadVideoById` 後經常於 `PLAYING` 瞬間把播放倍率重置回 `1.0`，加上 `DRIFT_SNAP_MS = 220` 無按 `actualRate` 縮放，2x 時微小抖動即觸發強制硬跳（snap），令畫面上嘅方塊瞬間瞬移或消失。
  3. **分頁音訊捉拍管線延遲**：`getDisplayMedia` + `AnalyserNode` 存在約 60–100ms 緩衝延遲，令捉出嚟嘅 onset 時間戳集體偏遲。
- **修復方案（v4.6.0）**：
  1. `js/youtube-sync.js`：於 `PS.PLAYING` 自動重套 `setPlaybackRate`，監聽 `onPlaybackRateChange` 實時追蹤 `actualRate`，按 `actualRate` 縮放漂移閾值（並將 `DRIFT_SNAP_MS` 提升至 `450`），對外暴露 `getPlaybackRate()`。
  2. `js/host.js` 與 `js/controller.js`：計算 `visualMul = Math.max(0.5, effectiveSpeed / clockRate)` 消除雙重加速；將判定窗口與延遲補償乘以 `clockRate`；並記錄玩家實時平均偏早／偏遲毫秒數於結算畫面提示 `offsetMs` 微調建議。
  3. `js/beat-detector.js`：新增 `BEAT_DETECTOR.CAPTURE_LATENCY_COMP_MS = 80` 自動預扣分頁音訊擷取延遲。
  4. `admin.html`：歌庫列表新增一鍵 `-50ms / -20ms / +20ms / +50ms` 實時微調 `offsetMs` 按鈕，並加入一鍵貼上載入、轉 link 自動清空、Step 2→3 跳轉與一鍵覆蓋貼上驗證。
- **防回歸守則**：
  - 任何繪圖或判定邏輯若同時使用 `speedMul` 與外部時鐘 `clockRate`，必須除以 `clockRate` 避免雙重加速，並將判定窗口與 `DRIFT_SNAP_MS` 按 `clockRate` 縮放。
