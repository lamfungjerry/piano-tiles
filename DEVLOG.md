# 開發踩坑與防回歸紀錄（DEVLOG）

本文件記錄本專案開發過程中遇到的所有實機問題、根本原因、修復方案與「防回歸守則」。**日後修改程式碼或開啟新開發階段前，必須先核對本文件，避免重複引入已修復的 Bug。**

---

## [2026-12-20] Bug #01：iPhone 可正常連線，但 Android 卡死在「配對連線中／電腦握手中」

- **現象**：電腦端建立房間後，iPhone 掃 QR Code 可順利建立 WebRTC 連線；但 Android 掃碼後，手機持續停留在「配對連線中」，電腦端停留在「握手中」。
- **根本原因（ICE Candidate Race Condition）**：
  - Android Chrome 在 `setLocalDescription(answer)` 後會極快產生並送出 ICE Candidate，到達電腦端的時間常比電腦端完成 `setRemoteDescription(answer)` 早數毫秒。
  - 舊版 `js/network.js` 在收到 `clientCandidates` 時直接呼叫 `pc.addIceCandidate()`，未檢查 `remoteDescription` 是否已就緒，導致拋出 `InvalidStateError` 並被 `catch (_) {}` 靜默吞掉，雙方失去有效 ICE 候選而永久停留在 `checking`。
- **修復方案**：
  - 在 `js/network.js` 的 Host 與 Controller 雙邊皆建立 `pendingCandidates` 暫存佇列與 `remoteDescSet` 狀態旗標。
  - 在 `setRemoteDescription()` 完成前收到的所有 ICE Candidate 先推入佇列；待 `setRemoteDescription()` resolve 後，立即依序 flush 執行 `addIceCandidate()`。
  - 新增結構化時間軸 Log（含 candidate 類型 `host` / `srflx` / `relay`）與前端「一鍵複製 Log」摺疊面板，方便手機端免接電腦 DevTools 直接排錯。
- **防回歸守則**：
  - 修改 `js/network.js` 時，**嚴禁移除** `pendingCandidates` 佇列與 `remoteDescSet` 檢查，亦不可用空 `catch (_) {}` 靜默吞掉 `addIceCandidate` 或 `setRemoteDescription` 錯誤。

---

## [2026-12-20] 架構守則 #02：iPhone 純網頁震動限制

- **背景**：iOS 所有瀏覽器（Safari／Chrome／Edge）底層皆為 WebKit，不支援 `navigator.vibrate()`；而過往利用隱藏 `<input type="checkbox" switch>` 以 JS `.click()` 觸發 Taptic Engine 的偏門手法，自 iOS 26.5 起已被 Apple 封鎖。
- **採用方案**：
  - Android 端保留 `navigator.vibrate(12)` 作為漸進增強。
  - iPhone 端改用「按下瞬間全鍵霓虹光柱＋本地 Web Audio 極短點擊音（經 READY 掣解鎖）」作視聽手感代償。
- **防回歸守則**：
  - **切勿**在 `controller.js` 中再加入隱藏 `checkbox switch` 模擬震動程式碼，避免破壞多點觸控與連打反應。

---

## [2026-12-20] 架構守則 #03：WebRTC DataChannel 必須無序不重傳

- **背景**：節奏遊戲對即時性極敏感，若使用預設可靠有序通道（類似 TCP），Wi-Fi 偶發掉包會造成後續按鍵訊號集體阻塞延遲（Head-of-Line Blocking）。
- **採用方案**：`pc.createDataChannel("input", { ordered: false, maxRetransmits: 0 })`。
- **防回歸守則**：修改 DataChannel 設定時必須維持 `ordered: false, maxRetransmits: 0`。

---

## [2026-12-20] 架構守則 #04：單一設定中心與 Fail-Fast

- **背景**：跨裝置（電腦＋iPhone＋Android）測試時，手機難以查看瀏覽器 Console；若程式碼內含預設值 Fallback，設定出錯會靜默失效極難排查。
- **採用方案**：所有 Firebase、WebRTC、路徑與遊戲常數集中於 `config.js`，由 `js/config-guard.js` 啟動即驗證，缺漏即於頂層彈出全螢幕紅底提示。
- **防回歸守則**：`index.html` 及所有 `js/*.js` 檔案嚴禁對設定值使用 `||` 或 `??` 預設值。
