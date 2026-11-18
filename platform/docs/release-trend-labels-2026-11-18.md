# 每日趨勢指標名稱發布 — 2026-11-18

使用者看過前後截圖並核准部署後，發布 `4f2bb3a79dd9926485f9e8fd6833d468e9d4209b`：每日趨勢的切換按鈕、圖表標示及摘要欄位使用「直播影片數」與「最高線上人數總合」，同步調整平均及占比名稱。計算說明明列同一影片跨日或重複記錄分別計入，峰值總合不代表同時在線總人數。公式與來源查詢不變。

## 驗證

- 12 項 API 聚合報表測試及 API TypeScript 型別檢查通過。
- 原正式映像中的報表檔與修改前 git 版本 SHA-256 完全一致；候選映像中的新檔與提交版本一致。
- 候選兩種指標與正式舊版對照 `2026-11-10` 至 `2026-11-17`，摘要數字與各曲線點完全一致。
- 候選 12 項 HTTP 檢查、發布後正式站 10 項 HTTP 檢查通過，涵蓋 readiness、liveness、兩種指標的 API 與一季頁面、即時直播、頻道排行、管理頁與頻道目錄。正式 HTML 已確認新名稱及摘要欄位，沒有舊指標名稱。

## 映像與發布

本次只覆蓋 API 報表檔 `api/src/reports/live-stored-aggregates.ts`；前端沿用現有正式編譯結果，從 API 取得更新用語。

- 前版 web：`sha256:98e7889a9eb6d05746653249b03c1fc80077c59e42a80e410c4ea2332e767163`
- 此版 web：`sha256:69a106c56b4b3acbcd76c096d692f68334a95e80706d1268219d41ab218245ea`
- tag：`youtube-board-ts:release-trend-labels-4f2bb3a7`
- 報表檔 SHA-256：`59f7da21de1dad1498ae9f5df96f540a2ea003744f33ddcaccf18d5652eefce4`

sky-server 上的 Dokploy compose `LQRtdwxmLHsFQZuJIU6Uk`、Swarm `youtube-board-ts-6oukfq-8na8gq_web` 於 2026-11-18 15:36:16 UTC 接受發布，15:36:48 UTC（台北時間 23:36:48）更新完成。唯一 web 容器 healthy、restart 0。

預設 preview 的發布腳本逐欄驗證，只更換 `web.image`；發布後再次核對 compose、Dokploy env 與 command，其餘設定完全一致。其他 worker 與排程保持原版本；無 migration、grants 或手動來源資料異動。候選容器及其暫存私有憑證檔已清除。

## 回復與證據

發布目錄 `/home/sky/yt-release-trend-labels-4f2bb3a7` 保存 Dockerfile、映像雜湊、候選與正式 HTTP 驗證、發布及發布後核對結果。

回復指令：`python3 /home/sky/yt-release-trend-labels-4f2bb3a7/release.py --rollback --execute`。腳本確認目前映像相符後恢復前版。原 compose/env/command 保存於 mode-0600 私有備份 `/home/sky/yt-release-trend-labels-4f2bb3a7/release-before-20261118T153616Z.private.json`；不可公開其內容。
