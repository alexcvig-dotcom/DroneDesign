# 無人機設計工坊 DroneDesign

實踐大學 AI無人機中心 設計

互動式無人機教學網頁：選一台機型，從組裝、通電檢查、動力計算、接線、韌體設定一路做到模擬試飛，最後用測驗複習。

純前端（HTML + ES Modules），**沒有任何相依套件、不需要建置**，可直接部署到 Vercel、GitHub Pages 或任何靜態主機。

## 網站連結

- **正式網站（GitHub Pages）**：<https://alexcvig-dotcom.github.io/DroneDesign/>
  - 需要在 repo 的 **Settings → Pages** 將來源設為 `Deploy from a branch`、分支 `main`、資料夾 `/ (root)`，網址才會生效。
- **預覽版（Claude Artifact）**：<https://claude.ai/artifact/VbcEjbNmttMcBSVWbJzS3c>
  - 預設只有擁有者看得到，要分享請在該頁面的分享選單開放。
- **原始碼**：<https://github.com/alexcvig-dotcom/DroneDesign>

## 功能

- **14 種機型**：5" 自由式、5" 競速、Tiny Whoop、2.5" 牙籤機、3" Cinewhoop、7" 長程、450 教學機、10" 測繪機、X8 同軸電影機、物流配送機、農業噴灑六軸、VTOL（Quadplane）、Crazyflie、ESP32-C3 自製微型機。
- **組裝／拆解**：零件有相依順序（例：沒有機架不能裝馬達、要先拆槳才能拆馬達），俯視圖即時顯示已安裝與未安裝零件。
- **通電檢查**：冒煙測試（限流器）、馬達方向測試（必須拆槳；部分馬達刻意接反，需判斷並反轉），起飛前檢查清單。
- **設計計算機**：選電池／馬達／螺旋槳，以螺旋槳係數與馬達 KV／內阻模型計算推力、電流、推重比、懸停油門、飛行時間、滿油門電壓下降，並檢查：
  - 電調電流（每路與總電流 vs. 額定）
  - 電池放電能力（容量 × C 值 vs. 滿油門電流）
  - 馬達最大電流、推重比、懸停油門
- **接線圖**：依計算結果標示線徑、接頭、各路電流，超過額定以紅色顯示。
- **韌體 CLI**：依機型產生 Betaflight CLI、ArduPilot 參數或 Crazyflie／ESP-Drone 參數，並提供可輸入指令的模擬終端機（`get`、`set`、`diff`、`save`、`param set` …）。
- **模擬飛行**：寫實場景（透視貼圖地面、雲層天空、霧氣、有光影的樹木與機體）、第三人稱與 FPV 視角、飛行儀表板（水平儀、高度儀、航向儀、爬升率表）、OSD（電壓、每芯電壓、電流、mAh、壓降、高度、速度），電壓會隨負載下降；定高模式；VTOL 可在多旋翼與固定翼之間轉換。所有零件裝好並通過檢查後才能起飛。
- **MAVLink 封包解析**：貼上十六進位位元組，自動判斷 MAVLink 1（0xFE）／2（0xFD），拆出標頭欄位、彩色位元組圖，用 X.25 CRC 加 CRC_EXTRA 驗證 checksum，並解碼 14 種常見訊息（HEARTBEAT、SYS_STATUS、ATTITUDE、GLOBAL_POSITION_INT、GPS_RAW_INT、COMMAND_LONG、COMMAND_ACK、VFR_HUD、RC_CHANNELS、BATTERY_STATUS、STATUSTEXT、PARAM_VALUE…）。支援連續資料流、v2 尾端截斷、簽章封包，附 16 個範例。
  - **數傳／USB 連線**：用 Web Serial（電腦版 Chrome／Edge，需 https 或 localhost）選擇 COM port 與鮑率，即時顯示飛控心跳（飛控、機型、SYSID、飛行模式、解鎖狀態）、封包速率、CRC 錯誤、掉包率與 STATUSTEXT；可每秒送地面站心跳、用 SET_MESSAGE_INTERVAL 請求資料流，並把收到的封包送進解析器。
  - **飛航儀表**：水平儀（姿態儀）、高度儀、航向儀、爬升率表，可用數傳即時資料、解析器裡的封包或示範動畫驅動。
- **測驗**：題目依機型與目前設計數值產生，附解說。
- 進度自動存在瀏覽器（localStorage）。

## 這版修正的問題

| 問題 | 做法 |
| --- | --- |
| 拆解後上方統計沒更新 | 重量、推重比、懸停時間一律從「已安裝零件」即時計算 |
| 沒有電調電流檢查（例：188 A 超過 180 A） | 計算機、接線圖都會比對每路與總電流，超過即警告；CLI 會自動加上 `motor_output_limit` |
| 沒有電池 C 值檢查 | 比對滿油門電流與 容量 × C |
| VTOL 說明過時 | 文案與資料一致（升力馬達起降、後推馬達＋機翼巡航），計算機另顯示巡航時間與航程 |
| 重型機重量沒有換算成 kg | 1000 g 以上一律以 kg 顯示 |
| W 油門只有按住才有效 | 輕點一次 ±5%，按住超過 0.25 秒連續變化 |

## 本機執行

```bash
npm start        # http://localhost:5173
npm test         # 單元測試（Node 18 以上，無需安裝套件）
```

也可以用任何靜態伺服器開啟專案根目錄（ES Modules 不能直接用 `file://` 開啟）。

## 操作（模擬飛行）

| 按鍵 | 功能 |
| --- | --- |
| W / S | 油門（輕點 ±5%，按住連續） |
| A / D | 偏航 |
| ↑ ↓ ← → 或 I J K L | 俯仰／橫滾 |
| 空白鍵 | 解鎖／上鎖（油門需歸零） |
| X | 油門歸零 |
| V / H / R | 切換視角／定高／重置 |
| T | VTOL 轉換 |

## 專案結構

```
index.html
css/style.css
js/
  data/catalog.js    零件型錄（電池、馬達、螺旋槳）
  data/models.js     14 種機型、零件相依、馬達配置
  physics.js         推力／電流／電壓下降模型與設計檢查
  build.js           組裝狀態、即時統計、測試前置條件
  cli.js             韌體參數產生與 CLI 模擬
  quiz.js            測驗題目產生
  sim/flight.js      飛行物理（多旋翼、VTOL、油門控制）
  sim/render.js      Canvas 透視繪圖與 OSD
  ui/*.js            各分頁介面
tests/               node:test 單元測試
```

數值為教學用的物理估算，實際飛行請以實測為準。
