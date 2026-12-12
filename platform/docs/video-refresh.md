# 手動加入抓取排程（影片觀看數）

已登入的管理員可在影片概覽（`/videos/:id`）點「手動加入抓取排程」。請求寫入 TS 自有的 `ts_video_refresh_requests`，由既有 `youtube.videos.stats`（youtube-source worker，約每 7 分鐘、台北時間 08:00–翌日 02:00）在下一次排程執行時領取，只抓這部影片一次，結果經既有 `publishVideoStatistics` 寫入 `urt_video_log` 等來源表，並重設該影片的 `stime`。

- 每輪最多 5 筆請求，先於一般批次；一般批次未達原本 80% 門檻時，只為請求發出一次 `videos.list`（1 單位配額），不帶入一般影片。
- 每部影片同時只保留一個未完成請求；等待中的請求可取消，12 小時未處理即逾時。
- 結果：已更新（附觀看數）、YouTube 未回傳、配額不足、失敗。不會自動重試。
- 只排程已在 `urt_video` 的影片；未收錄的影片不顯示按鈕。

預設關閉。啟用前須：

1. 將 `jobs/migrations/025_video_refresh_requests.sql` 套用到 TS 自有 schema。
2. web own-state principal 只有 `SELECT/INSERT/UPDATE`；youtube-source worker 的 `youtube.videos.stats` facade 與 backing table 只有 `SELECT/UPDATE`（見 `shared/worker-permissions.json`）；公開報表 principal 無法讀取此表。
3. web 與 youtube-source worker 都設 `TS_VIDEO_REFRESH_ENABLED=true`。
