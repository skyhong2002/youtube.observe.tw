# 起跑速度的讀取成本與驗證

計算方式與手算案例見 [video-launch-method.md](video-launch-method.md)。對照資料由
`GET /api/v1/videos/{id}/launch` 獨立提供。原本的影片概覽和歷史統計不增加 SQL。
沿用平台唯讀帳號，以及 `tools/frontend-schema.mjs` 列出的五個 MERGE 檢視表。
`urt_video_log_history` 與 `urt_video_details` 不在授權清單中。本功能不要求新增權限、表、索引、排程或採集。

## 每次未命中快取的讀取

最多三個參數化 SELECT，每個以 MariaDB `max_statement_time=1.5` 限制執行秒數。
這個上限不含等候連線與 HTTP 時間。每個影片 ID 的比對都同時使用可走索引的等值條件及
`BINARY` 逐位元組比對。影片名稱最多取 256 字元。

1. 以 `urt_video.videoId` 查目標。左聯結 `urt_video_duration`、`urt_video_live` 和
   `urt_video_live_tvbs` 取得秒數、開播時間與停用狀態。時長重複視為不明。兩張直播表
   的實際開播時間若衝突則不對齊。保留發現流程的直播縮圖提示，即使缺少開播紀錄也不把它
   當一般影片。排程時間只用來判斷尚未開播。
2. 用 `urt_video.u_id` 的 InnoDB 次索引及隱含主鍵，對目標 PK 前後各取最近 128 個
   同頻道 PK。各多讀一列偵測截斷。兩段 `ORDER BY pk … LIMIT 129` 以
   `UNION ALL` 合併後才取影片欄位，沿用第一步的聯結。播放清單可能由新到舊入庫，
   PK 僅決定抽樣範圍。實際先後依發布時間和起始時間認定。再檢查 YouTube 頻道 ID、
   類型、時間差、重複、停用及刪除等條件，依發布時間由近至遠、同時按影片 ID 位元順序排列，
   至多選 60 支。抽樣窗以外的補收錄影片可能被略過。沒有可比較的類型時，只讀取目標的原始觀測。
3. 以起始日加 1、2、3、7 天計算每支影片涉及的月份，合成一次
   `(videoId = ? AND BINARY videoId = BINARY ? AND themonth IN (…)) OR …` 查詢。
   `urt_video_log` 的唯一索引是 `(videoId,themonth)`。每片至多兩列，合計至多 122 列。
   超過 16 KiB 的月資料由 SQL 遮蔽，送往程式的原始月資料上限為 1,998,848 bytes。
   只接受所屬月份與日期均符的非負安全整數或十進位數字字串。資料損壞、缺值及尚未結束的
   台北日期都不補值。只讀每日快照中的觀看數。

`scanned` 是兩側實際檢查的影片數，最高 256，不含偵測截斷的額外列。
`eligible` 是進入歷史查詢的對照影片數。各時點的 `peers.length` 才是該日可用樣本數。
任一側超過 128、符合條件超過 60 或月資料超出預算時，`truncated` 為真。
報表實例按大小寫完整的 ID 和台北當日分開快取。成功結果有效 60 秒，最多 64 個鍵、8 MiB，
單筆最多 768 KiB。同一鍵共用進行中查詢，並行未決鍵最多三個。失敗結果不快取。

## 重跑與查核

在隔離的本機 MariaDB 11.4，以專案測試設定執行 `npm run test:integration`，
或從 `platform/api` 設定指向專用迴路測試庫的 `TEST_DATABASE_URL`，執行
`../node_modules/.bin/vitest run test/video-launch.test.ts test/video-launch-database.test.ts`。
無測試庫設定時，MariaDB 測試會跳過。整合測試以獨立亂數前綴建立五個空表及 MERGE 檢視表，
僅使用合成影片，完成後移除該組測試物件。資料表沿用本機基準的欄位及索引。

2026-12-20 在 Linux 本機的 Node 24.15.0、MariaDB 11.4.13 上，測試使用 20,010 支合成影片。
跨月案例所在頻道有 401 支，取 256 支進行篩選，保留 60 支，發出三次查詢。
測試透過 `EXPLAIN` 核對索引及估計列數。另將相同參數帶入 MariaDB 的 `ANALYZE SELECT`
量測實際列數，僅在隔離測試庫執行。

| 讀取 | 存取計畫與實際列數 |
| --- | --- |
| 目標影片 | `videoId` 唯一索引，`const` |
| 兩個頻道範圍 | `u_id` 覆蓋索引，`range`，每側各 129 列 |
| 候選影片和時長、直播 | 影片主鍵 `eq_ref`，時長 `videoId` 為 `ref`，兩張直播表為 `eq_ref`。暫存與排序僅處理最多 258 個候選鍵的衍生結果 |
| 月資料 | `videoId,themonth` 複合索引，`range`，實讀 122 列 |

沿用同一條已暖機的 mysql2 連線，先讀一次，再依序呼叫 30 次 `loadVideoLaunch`。
計時涵蓋查詢與統計，未使用報表快取。以排序後第 15、29 筆為 p50、p95，分別為 7.80 ms、
9.38 ms。這筆案例的資料 JSON 為 28,250 bytes。此處未包含 HTTP、連線池等待和正式主機負載。
