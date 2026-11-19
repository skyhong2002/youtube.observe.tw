# 直播表頭定位發布 — 2026-11-20

使用者核准部署 `b1f59e0`：共用表格表頭改用當下的 viewport 幾何位置跟隨捲動，移除 scroll-timeline／animation-range；處理頁面縮放、視窗調整、手機隱藏表格與最後一列的移動邊界。

## 驗證

- 完整 web 測試：459 通過、2 略過、0 失敗；web 型別檢查與 Next 正式編譯通過。
- 新增 4 項定位測試。發布前瀏覽器驗證涵蓋 200% CSS 頁面縮放、五個垂直捲動位置、橫向捲動及手機／桌面切換。
- 當前 Chrome 預設未重現使用者截圖；模擬忽略 animation-range 時，舊表頭位置 748.81px、表格頂端 478px；新版兩者均為 478px。前後截圖為同資料、同視窗、同捲動位置的發布前瀏覽器驗證，非正式站發布後截圖。
- 候選容器 healthy；12 項 HTTP 檢查通過，涵蓋 readiness、liveness、首頁、即時直播、頻道、管理頁、未登入授權邊界及品牌資產。從即時直播 HTML 載入的 JS/CSS 確認只有新版表頭機制。
- 獨立建置目錄清除失敗編譯快取後，Turbopack 編譯成功。保留既有公開 GA 設定；依 lockfile 安裝依賴。

## 映像與發布

正式 frontend 來源與本次來源比對，只有這次的 4 個檔案不同。乾淨 git archive 編譯前端，再覆蓋既有正式映像的 web 編譯結果與公開資產；API 與其他執行環境沿用前版。

- 前版：`sha256:69a106c56b4b3acbcd76c096d692f68334a95e80706d1268219d41ab218245ea`
- 此版：`sha256:7bc78df2a2996eb9420dfa96882586ba1476693e27e8d645710b9dc4a4fead45`
- tag：`youtube-board-ts:release-table-header-b1f59e0`
- Dokploy compose：`LQRtdwxmLHsFQZuJIU6Uk`
- Swarm web：`youtube-board-ts-6oukfq-8na8gq_web`
- 2026-11-19 16:15:07 UTC 接受 web-only 發布；守衛腳本驗證其他服務、env、command 與 compose 設定不變。

2026-11-19 16:15:44 UTC（台北時間 2026-11-20 00:15:44）Swarm 更新完成，唯一正式 web 容器 healthy、restart 0。發布後 12 項 HTTP 檢查與 15 個即時直播頁資產檢查通過，正式 HTML 引用新版表頭 JS/CSS。再次核對其餘 compose 欄位、env 與 command 完全一致。候選容器與暫存私有環境檔已清除。

本次未推送 git；來源與發布紀錄已在本機提交。未修改資料、排程或資料庫結構。

## 回復與證據

發布目錄 `/home/sky/yt-release-table-header-b1f59e0` 保存來源、建置結果、候選與正式檢查證據及發布腳本。

回復：`python3 /home/sky/yt-release-table-header-b1f59e0/release.py --rollback --execute`，先驗證目前映像再回復前版。

原設定保存於 mode-0600 私有備份 `/home/sky/yt-release-table-header-b1f59e0/release-before-20261119T161507Z.private.json`；不可公開內容。
