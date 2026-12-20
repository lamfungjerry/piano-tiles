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
- **防回歸守則**：每次發佈更新必須同步遞增 `config.js` 的 `APP_VERSION` 與 `index.html` 的 `?v=`。
