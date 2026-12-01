# 首頁直播路徑驗證

固定資料時間為 2026-12-02 10:00（台灣時間）。合成 API 只監聽 loopback，包含六場即時直播、兩場預告、一場已結束的直播，以及可切換的空清單與讀取失敗。即時直播使用不會觸發 YouTube 縮圖下載的合成識別碼。

在倉庫根目錄啟動兩個程序。

```sh
node platform/tools/home-live/fixture.mjs
```

```sh
cd platform/web
YOUTUBE_API_BASE_URL=http://localhost:43721/api/v1 NEXT_TELEMETRY_DISABLED=1 \
  ../node_modules/.bin/next dev --hostname 127.0.0.1 --port 43722
```

在 1280 × 800 和 390 × 844 開啟首頁。用 Tab、Enter 啟用「跳至主要內容」，再用 Tab、Enter 開啟「即時直播」。在直播頁繼續用 Tab 到「直播預告」，Enter 後應顯示兩場預告，依台灣開播時間排序。兩場預告各有可聚焦的 YouTube 連結，「即時直播」可切回排行。

用以下命令切換資料。帶查詢字串開啟報表可走既有的動態讀取路徑，避免先前成功的快取影響測試。

| 合成狀態 | 操作 | 應見結果 |
| --- | --- | --- |
| 即時與預告 | `curl -fsS -X PUT http://127.0.0.1:43721/normal` | 各頁僅列自己的場次，已結束場次不出現在兩個清單 |
| 空清單 | `curl -fsS -X PUT http://127.0.0.1:43721/empty` | 在 `/live/current?fixture=empty` 與 `/live/upcoming?fixture=empty` 顯示各自的空清單說明 |
| 預告 API 暫時無法讀取 | `curl -fsS -X PUT http://127.0.0.1:43721/upcoming-unavailable` | 在 `/live/upcoming?fixture=unavailable` 顯示讀取失敗與可操作的重試，仍可切回即時直播 |
| 即時 API 暫時無法讀取 | `curl -fsS -X PUT http://127.0.0.1:43721/current-unavailable` | 在 `/live/current?fixture=unavailable` 顯示讀取失敗與可操作的重試，仍可前往直播預告 |
| 恢復 | 切回 `normal` 後啟用「重新讀取這一頁」 | 同一網址顯示資料 |
| 首頁冷快取讀取失敗 | 在未成功載入過首頁的本機服務使用 `home-unavailable` | 首頁錯誤畫面仍提供兩個入口 |

效能比較使用同一份 fixture、瀏覽器、視窗、Next.js 版本與開發伺服器設定。先各開啟一次，再交錯造訪兩版各五次，取 Navigation Timing 的 `responseStart`、`domContentLoadedEventEnd` 與 `encodedBodySize` 中位數。這組測量涵蓋本機伺服器渲染與瀏覽器文件回應。
