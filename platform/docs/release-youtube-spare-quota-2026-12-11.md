# 影片統計使用多餘 YouTube 額度 — 2026-12-11

兩把 key 讓每日額度提高到 19,000，但現有排程每天只用約 8,900。使用者核准：
1. 把多出的額度拿來補影片觀看數。
2. 以後額度再提高時，不需要再調排程，就能自動多做。

## 發布前的現況（2026-12-11，過去 24 小時）

- 頻道新影片（4,251 單位）與直播輪詢（2,772）已經跟上。頻道統計平均 3 小時前才更新過。
- 影片統計一天只用 162 單位：Laravel 原本的節奏是 `*/7 0-17`，每次 25 部。
  - 近 30 天有約 23 萬部影片超過預定更新時間還沒更新。
  - 近 7 天的 60,270 部影片中，有 35,208 部完全沒有觀看數。
- 影片長度：每次挑選待補影片的 SELECT 要 73 秒（全表掃描），所以這次不調整頻率。

## 行為

- `MysqlQuotaLedger.spareUnits()` 計算共用額度目前比平均進度多出多少：
  - 平均進度 = 每日上限 × (1 − 15% 保留) × 太平洋日已過比例，多出的量 = 平均進度 − 今日已用。
  - Google 當日拒絕後回傳 0。
- `youtube.videos.stats` 新增 `--spare-batches`（1–50）與 `--spare-seconds`（1–300）：
  - 跑完排程的那一批後，只要還有額度可借、而且上一批是滿的，就繼續抓下一批。
  - 碰到批數上限、時間上限、額度到達平均進度、讀不到額度、或 YouTube 錯誤時停止，結果的 `spare.stoppedBy` 記錄停止原因。
  - 前面各批已寫入的資料會保留。乾跑（dry run）不借額度。
- 直播量暴增等情況讓排程用量超過平均進度時，就沒有額度可借，補抓會自動停下。每日上限提高時，可借的額度跟著增加，不用改排程。
- 每次補抓上限 15 秒（最近影片那一輪 10 秒），以免長時間佔住 youtube-source 序列佇列。
  - 這個時間上限也決定了補抓速度的天花板：每分鐘約 450 部，即每天約 1.3 萬單位。
  - 額度高過這個量時，要提高 `spare-seconds`，或把統計移到獨立佇列。

## 排程（scheduler config `yb_ts_schedules_spare_20261211`）

- 移除 `batch2-videos-stats-v1`（`*/7 0-17`，limit 25）。
- 新增 `batch2-videos-stats-v2`：每分鐘一次，limit 50，`spare-batches=10`，`spare-seconds=15`。
- 新增 `batch2-videos-stats-recent-v1`：每 2 分鐘一次，`--today`，只處理近 7 天還沒有觀看數的影片，limit 50，`spare-batches=5`，`spare-seconds=10`。
- 其餘 48 筆排程與 `yb_ts_schedules_position_20261122` 相同。repo 的 `runtime/schedules.batch2.json` 同步更新。

## 驗證

- 測試全部通過：
  - 單元測試與型別檢查。
  - 整合測試（本機 MariaDB 11.4 與 Redis）共 1,320、414、224、88、78 項。
  - 新增的測試涵蓋補抓的停止條件、`spareUnits` 與太平洋日已過比例的計算，以及 CLI 選項的上下限。
- 發布後觀察 15 分鐘（15:30–15:44 UTC）：
  - 影片統計共 27 次，沒有失敗，更新約 10,700 部影片。舊排程一天約 4,000 部。
  - 額度從每小時約 365 提高到約 1,080，兩把 key 交替平均。
  - youtube-source 佇列等待數維持在 0–6，沒有累積。頻道新影片、頻道管理、WebSub 照常完成。
  - scheduler 回報的「需要注意」來自 `batch1-reports-*`。同樣的狀況當天 00、10 時（UTC）就已出現，與本次發布無關。
- 預期：補抓會在約 3 小時內追上平均進度，之後每天總用量約為 19,000 的 85%，也就是約 16,000。

## 映像與發布

正式機映像一樣是在現有映像上覆蓋檔案，不是從 main 重新建置。

- worker-youtube-source：`c188684b` → `0e41f10b`。
  - 覆蓋 `ingestion/src/{quota,video-statistics}.ts` 與 `jobs/src/{workflow-registry,youtube-cli}.ts`。
  - 這四個檔案在原映像中與 main e90bc191 完全相同。
- scheduler：`0fe89baf` → `c2e2ff76`。
  - 覆蓋 `jobs/src/workflow-registry.ts`。
  - `jobs/src/youtube-cli.ts` 是舊版，只在其中加上兩個選項的檢查。
  - 舊版 scheduler 會以 `Invalid workflow option` 拒絕新排程，所以一定要一起更新。
- 發布順序：先 source（15:26 UTC），再 scheduler 與 config（15:28 UTC）。這樣舊 worker 不會收到帶新選項的工作。
- 發布腳本：`/home/sky/yt-release-spare/release-spare.py --phase source|scheduler [--execute] [--rollback]`。
  - 回復時先回復 scheduler，再回復 source。
  - 舊的 config 保留未刪。
