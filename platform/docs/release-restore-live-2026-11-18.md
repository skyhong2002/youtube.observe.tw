# 恢復直播追蹤發布 — 2026-11-18

使用者核准部署後，發布 `2fc9c48`：管理頁對已有停追紀錄的直播提供「恢復追蹤」，以管理員既有佇列和稽核流程交給 `youtube.channels.admin`。來源 worker 重新核對 YouTube 的開始時間、尚無結束時間與有效觀看人數，再解除停追、保留歷史和最高觀看人數，並讓直播輪詢重新到期。一般 add-live 仍拒絕直接重新啟用停追紀錄。

## 驗證與建置

- 來源工作流程相關 37 項、API 11 項、前端請求描述 6 項測試通過；ingestion、API、web 型別檢查通過。
- 使用乾淨 commit archive，sky-mini Node 24.22.3、鎖定依賴 npm ci、2048 MiB heap 與低優先權完成 Next 正式編譯。只帶回可攜 standalone/web、static 與 BUILD_ID，保留正式 Linux amd64 原有依賴。
- sky-server 以 legacy Docker builder、1 CPU、1800 MiB 上限封裝。web 沿用原 web 映像，替換前端與 shared/channel-admin.ts；來源 worker 沿用原來源 worker 映像，只替換 ingestion/src/channel-admin.ts 與 shared/channel-admin.ts。
- 候選來源 worker 用自身憑證通過 connectDatabase 的 facade／grants 核對；候選及正式 HTTP 各 12 項通過。未代使用者送出任何恢復請求。

## 正式發布

實際 Dokploy compose ID `LQRtdwxmLHsFQZuJIU6Uk`、Swarm stack `youtube-board-ts-6oukfq-8na8gq`。先更新 stop-first 的來源 worker，完成後才更新 start-first 的 web。

| 服務 | 前版映像 | 此版映像 | Swarm 完成時間（UTC） |
| --- | --- | --- | --- |
| worker-youtube-source | `sha256:79f86ec48c7b63e7567fec15c4a7b6ff28de7b44d8b4e00259f1a3d1675ac713` | `sha256:477b14f21dc11fe2927dc8843c8bc6023ba04a3fd6d323d579ed8eb6d092e8c8` | 2026-11-17 16:03:39 |
| web | `sha256:995a1c2a26a49890db98671bb48a00a77c2c69e75a5a3c9736021c9b1c7344db` | `sha256:98e7889a9eb6d05746653249b03c1fc80077c59e42a80e410c4ea2332e767163` | 2026-11-17 16:04:19 |

兩個服務皆 1/1，web healthy，正式 client bundle 含 restore-live 操作。排程的 youtube.channels.admin 於 16:05:21 UTC 完成。對照發布前備份，僅上述兩個 image 欄位改變；compose 其餘欄位、Dokploy env 與 command 完全相同。無 schema、grants、排程或手動內容資料異動。原工作樹另一 session 的 restore-live-tracking 維護工具未納入提交或映像。

## 回復與證據

發布目錄 `/home/sky/yt-release-restore-2fc9c48`，其中 release-restore.py 預設 preview，逐欄檢查設定與映像，0600 私有備份保留原 compose/env/command。臨時候選容器與憑證檔已清除。

需要回復時，先執行 `python3 /home/sky/yt-release-restore-2fc9c48/release-restore.py --phase=web --rollback --execute`，確定沒有新恢復請求待處理後，再以 `--phase=worker-youtube-source --rollback --execute` 回復來源 worker。保留稽核與來源紀錄。
