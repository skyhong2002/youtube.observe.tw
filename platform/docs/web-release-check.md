# sky-server Web 發布驗收

2026-12-14 的 #42 發布直接更新 Swarm，三個 systemd 工作因 Web 使用 tag 而報
`PINNED_LIVE_IMAGE_REQUIRED`。另一輪 Dokploy 發布又把 Web 換回保存的舊映像，
一併移除了診斷掛載。後續發布從 Dokploy 的 `composeFile` 產生候選設定，經
`compose.update` 和 `compose.deploy` 套用。單獨修改 Swarm 或產生的 YAML 會在下次發布時被覆蓋。

## 發布前

1. 備份當前設定到只有管理者能讀取的位置，核對服務清單、各服務映像和允許修改的欄位。若部署期間其他人更新設定，重新讀取並比對差異。
2. 把經核對的本機 Docker image ID 寫入 `services.web.image`。三個工作只接受
   `sha256:` 接 64 個小寫十六進位字元，帶有倉庫名的 manifest digest 也會被拒絕。
3. 保留外部 volume `youtube-board-web-diagnostics` 到
   `/var/lib/youtube-board/diagnostics` 的可寫掛載。快照可能包含敏感資料，只能在主機上受限分析。
4. 在部署主機用 Node 24 執行以下檢查。指定候選檔與預期 ID，將 Compose JSON 直接送入檢查工具，避免輸出到終端或記錄檔。

```bash
set -o pipefail
docker compose -f "$candidate" config --no-env-resolution --no-interpolate --format json |
  node platform/tools/check-web-release.mjs "$expected_id"
```

## 發布後

從 Dokploy 重新讀取已保存的設定，以新 task 開始接受請求的 Unix 秒數為驗收起點。
等 `recent`、`release-check` 和 `avatars` 各完成一輪，再執行下列檢查。工具只讀取狀態，不會啟動工作。

```bash
docker compose -f "$saved" config --no-env-resolution --no-interpolate --format json |
  node platform/tools/check-web-release.mjs "$expected_id" "$ready_epoch"
```

核對實際 task 映像、掛載可寫、容器健康狀態和重啟次數。分別檢查首頁、`/runtime/ready`、
preflight 紀錄的映像 ID 和三個工作的日誌。單次成功可能掩蓋先前失敗。
若需還原，先確認無其他發布，再透過同一 Dokploy 流程還原備份中的目標欄位，保留其他服務的最新設定。
