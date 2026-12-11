# YouTube API 雙 key 額度與管理頁發布 — 2026-12-10

使用者核准兩階段發布：
1. YouTube worker 加入 meta3 的第二把 API key，每把 key 每日上限 9,500 單位，兩把共用總額 19,000。
2. worker 改成優先使用今日用量最少的 key。管理後台新增「API 額度」分頁（`/admin/quota`），顯示今日總量、各 key 用量與最近 14 天紀錄。

## 行為

- 每次呼叫在同一條 UPDATE 中同時預扣共用列、留言子額度與該 key 的列，任何一列超額就整筆不扣。
- key 列以 `youtube_data_api_v3:key:<sha256 前 12 碼>` 記帳，紀錄中不存放 key 本身。
- 某把 key 超過自身上限，或被 Google 回報當日用完時，改用下一把 key。所有 key 都被 Google 拒絕時，才觸發共用斷路器。
- 排序規則：用量少的 key 優先，已用完的 key 排最後，用量相同時維持設定順序。讀取用量失敗時退回設定順序。
- 管理頁只顯示 key 指紋與 `YOUTUBE_KEY_LABELS` 設定的名稱。

## 驗證

- 測試全部通過：ingestion 156、jobs 366、API 954（366 略過）、web 466（2 略過）、frontend-schema 12。
- 以 DB 為目標的測試涵蓋 per-key 預扣與 `keyUsage`。ingestion、jobs、API、web 的型別檢查都通過。
- 以正式機實際額度資料，在本機對照前版 web 映像與候選映像擷取前後截圖，桌面 1440px 與手機 390px 各一組。
- 截圖時發現 `accountFetch` 的路徑白名單會擋下新 API，頁面因此顯示「請檢查輸入的內容」。已把路徑加入白名單並補上測試。
- 發布後觀察 45 分鐘，接著於 9 小時後再查一次：
  - 新的呼叫優先使用 meta3 key。正式機 key 停在 4,381，meta3 key 從 17 增加到 2,926。
  - 三個服務維持 1/1、沒有重啟，兩個 worker 的錯誤日誌為 0。
  - web 的 503 與連線池滿錯誤在發布前就已存在，頻率與發布前相同。

## 映像與發布

- worker（2026-12-10 約 17:52 UTC）：
  - 映像是在既有正式映像上覆蓋檔案，不是從 main 重新建置。
  - 新增 env secret `yb_ts_worker_youtube_{source,live}_env_v2`，掛載在 v1 的路徑，內容加上 `YOUTUBE_API_KEYS`、`INGESTION_YOUTUBE_DAILY_QUOTA_BUDGET=19000`、`INGESTION_YOUTUBE_KEY_QUOTA_BUDGET=9500`。
- 第二階段（2026-12-10 19:50 UTC）：
  - worker-youtube-source 從 `b8f6d738…` 改為 `be7ebbc7af43f839c05c30169b4aa9348ebfefc434f5dd69ef931e3c65d385d7`。
  - worker-youtube-live 從 `6fc2b5e4…` 改為 `388558584d61a9454ba0e5fa45a1b3cb8a3921de22e23bbc0ca6b830eda8afce`。
  - web 改為 `5fc4184531d9fb63e02eeacab78436678f72340cfe24c5bde9a32e73ab60172c`，並新增上限與 key 名稱 env。
- 資料庫：
  - 新增 facade view `youtube_board_ts.ingestion_youtube_quota_daily`，定義方式與既有 view 相同。
  - `youtube_ts_report` 在兩個 host 都取得來源表與 view 的 SELECT 權限。
- compose 設定的 web 映像 `bc90d5fa…` 在本機已不存在，所以先前每次部署 Swarm 都退回 `bedf18d3…`。換上新映像後，網站重新包含趨勢標籤與表頭定位的修正。

## 已知差異

`youtube-owner.ts` 的 OAuth 呼叫只扣共用列，不扣任何 key 列，所以共用列會比兩把 key 加總多出約每小時 40–50 單位。

## 回復

- 第二階段：`python3 /home/sky/yt-release-quotaui/release-quotaui.py --rollback --execute`
- 雙 key：`python3 /home/sky/yt-release-keyquota/release-keyquota.py --rollback --execute`
- 原設定保存在 mode-0600 的私有備份 `release-*-before-*.private.json`，內容不可公開。
