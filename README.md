# 鋼琴塊兒 Web（Piano Tiles Web）

仿街機《鋼琴塊兒》網頁版，部署於 GitHub Pages（純靜態前端，零後端伺服器）。支援**單人模式（1P／電腦鍵盤／Ghost 陪跑）**與**雙人同屏對戰（1P vs 2P）**，電腦作大螢幕主機，手機掃描 QR Code 經屋企同一 Wi-Fi 建立 WebRTC 局域網 P2P 直連，即時變身獨立發光琴鍵手掣。

## 系統架構

- **主機／手掣合一入口（`index.html`）**
  - 無參數：電腦主機端（Host），負責開房、顯示 QR Code、Canvas 60–120fps 渲染、Web Audio 主時鐘、短塊與長按塊（Hold）判定及比分。
  - 帶 `?room=XXXX&p=1` 或 `p=2`：手機手掣端（Controller），負責多點觸控、本地零延遲視覺發光／音效回饋（Android 支援短震動）及傳送按鍵狀態。
- **單一設定中心（`config.js` ＋ `js/config-guard.js`）**
  - 所有 Firebase 參數、資料庫路徑、ICE/STUN、`localStorage` 前綴及遊戲常數（如動態軌道數 `DEFAULT_LANES`，可擴展至 4、5 鍵或以上）均集中於 `config.js`。
  - 嚴格零預設值（Zero Fallback），缺少或未填參數即於電腦及手機彈出全螢幕紅底報錯。
- **低延遲連線層（`js/network.js`）**
  - 透過 Firebase Realtime Database 交換 WebRTC 信令（SDP / ICE），配對完成後自動切換至同一 Wi-Fi 下的 WebRTC DataChannel（`ordered: false, maxRetransmits: 0`）局域網直連，並內建 5 次 Ping 自動測延遲、防搶位及心跳斷線偵測。

## 檔案結構

```text
piano-tiles/
├── index.html          # 主機 / 手掣統一入口
├── config.js           # 唯一設定中心（Firebase、WebRTC、遊戲參數）
├── README.md           # 專案架構、進度與驗收文件
├── DEVLOG.md           # 實機踩坑紀錄、根因分析與防回歸守則
├── js/
│   ├── config-guard.js # Fail-Fast 設定驗證與紅底報錯
│   ├── network.js      # Firebase 信令＋WebRTC P2P 連線與延遲測速
│   ├── controller.js   # (Phase 2) 手機進階多指手感、iOS 音效解鎖與滑出保護
│   ├── audio-engine.js # (Phase 3) Web Audio 主時鐘、合成琴音與延遲校準
│   └── host.js         # (Phase 3) Canvas 雙人/單人下落渲染、短塊/長按塊判定與結算
└── charts/             # (Phase 3–4) JSON 譜面（支援普通塊、長按塊、雙押與動態軌道數）
```

## Firebase Realtime Database 安全規則

於 Firebase Console → Realtime Database → Rules 發佈：

```json
{
  "rules": {
    "piano_tiles_rooms": {
      ".read": true,
      ".write": true
    },
    "piano_tiles_songs": {
      ".read": true,
      ".write": true
    },
    "piano_tiles_leaderboard": {
      ".read": true,
      ".write": true
    }
  }
}
```

## 開發階段進度

- [x] **Phase 0**：單一設定中心 `config.js`、Fail-Fast 紅底報錯、GitHub Pages 與 Firebase 讀寫驗證
- [x] **Phase 1**：QR Code 雙手機掃碼配對、WebRTC 局域網 P2P 直連＋3.5 秒 Firebase 自動備援、實時延遲測速、防搶位、退出換房與即時診斷 Log（實機雙機驗收通過）
- [x] **Phase 2**：手機手掣端深度打磨（`READY` 解鎖 iOS 音效並同步主機、防誤觸頂欄鎖定、滑出鍵位防卡鍵、本機光柱與音效回饋、大廳 4 位房號自動即時查空位）
- [x] **Phase 3**：電腦端音遊核心引擎（單人 1P / 雙人 1P vs 2P 分屏、3 首內建鋼琴譜面、短塊＋長按塊 Hold 判定、延遲補償、Web Audio 主時鐘、電腦鍵盤模式、結算畫面與 1 秒重開）
- [ ] **Phase 4**：曲庫擴充（MIDI 轉譜／自訂 JSON）、主題皮膚切換、Firebase 屋企排行榜

## 常用本機推送指令

```bash
cd /Users/jerry/piano-tiles && git push
```
