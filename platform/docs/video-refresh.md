# 手動加入抓取排程（影片觀看數）

已登入的管理員可在影片概覽（`/videos/:id`）點「手動加入抓取排程」。請求寫入 TS 自有的 `ts_video_refresh_requests`，由既有 `youtube.videos.stats`（youtube-source worker）在下一次排程執行（每分鐘一次）時領取，只抓這部影片一次，結果經既有 `publishVideoStatistics` 寫入 `urt_video_log` 等來源表，並重設該影片的 `stime`。

- 每輪最多 5 筆請求，先於一般批次；一般批次未達原本 80% 門檻時，只為請求發出一次 `videos.list`（1 單位配額），不帶入一般影片。
- 每部影片同時只保留一個未完成請求；等待中的請求可取消，1 小時未處理即逾時；上一輪中斷而停在「抓取中」的請求，會在下一輪開始時標為失敗。
- 結果：已更新（附觀看數）、YouTube 未回傳、配額不足、失敗。不會自動重試。
- 只排程已在 `urt_video` 的影片；未收錄的影片不顯示按鈕。

## 發布

正式 DB 另有兩組未進 main 的 web grants（position keywords 的 `ts_position_keyword_days` SELECT、live priority 的 `ts_live_priority_requests` SELECT/INSERT/UPDATE）；工具的前後核對把這三條列為預期（`RELEASED_OUTSIDE_MAIN`），不新增也不撤銷。

youtube-source worker 每次連線都會核對完整 grants 與每張 facade 表，所以新 worker 映像必須和 worker grants 一起上線；`TS_VIDEO_REFRESH_ENABLED` 擋不住這個檢查。用 `tools/video-refresh-upgrade.mjs`（預設 dry-run）分兩步：

1. `--execute --phase=prepare`：建立 `ts_video_refresh_requests`、youtube-source facade view，並給 web own-state principal `SELECT/INSERT/UPDATE`。執行中的舊 worker grants 不變，可以繼續跑。公開報表 principal 無法讀取此表。
2. 停下舊的 youtube-source worker，`--execute --phase=worker` 給 worker `SELECT/UPDATE`，再換上新 worker 映像。
3. web 與 youtube-source worker 都設 `TS_VIDEO_REFRESH_ENABLED=true` 才會出現按鈕與領取請求；未設時 API 回 503，worker 不讀佇列。
