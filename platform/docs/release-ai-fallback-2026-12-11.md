# AI sky-quality 滿載備援發布 — 2026-12-11

使用者核准：`sky-quality`（`gpt-6.2-sol`）在 Codex 端滿載時，改用同一批 Codex 帳號上的 `gpt-6.1-sol` 重送；不接 Claude 訂閱。

## 行為

- gateway 新增別名 `sky-quality-fallback` → `gpt-6.1-sol`（ai-gateway `762d79c`，兩台 engine 都已套用）。
- `GatewayProvider`（AI 整理）與 `NotificationProvider`（Telegram）：`sky-quality` 在每台 gateway 都以 502／503 收尾時，整輪改用 `sky-quality-fallback` 再跑一次。429、504、401 和不確定的網路錯誤不會觸發。
- `requestedModel` 維持 `sky-quality`，所以 input hash、快照識別和 alias 檢查都不變；`model` 記錄實際回答的模型，`servedAlias` 記錄實際使用的別名。
- `OPENAI_FALLBACK_MODEL=`（空字串）可以關閉，Telegram 另可用 `TELEGRAM_OPENAI_FALLBACK_MODEL`。

## 驗證

- ai 套件 41 個測試通過（48 個需要 DB 的略過），notifications 36 個通過（42 個略過）；ai、notifications、jobs 型別檢查都通過。
- 新增測試：全部 gateway 回 502／503 才換別名、429 不換、關閉開關、別名白名單。
- 在三個候選映像裡，用假 fetch 跑 smoke：原映像遇到 502 直接失敗；新映像都改用 `sky-quality-fallback` 拿到 `gpt-6.1-sol`。
- 發布後在 worker-ai-hourly 容器內，用正式 env 實際呼叫一次：`sky-quality` → `gpt-6.2-sol`，經 `172.17.0.1:8317`，22.8 秒，成功。正式環境還沒觀察到真的觸發備援。

## 映像與發布（2026-12-11 15:17 UTC）

映像是在既有正式映像上覆蓋 `platform/ai/src/provider.ts` 和 `platform/notifications/src/clients.ts`，不是從 main 重新建置。

- worker-ai-daily：`c4cbb713…` → `e4ef3431b04793650bedee7bbd26275578c026bef0494111526b830aeb2d832f`
- worker-ai-hourly：`9f838556…` → `bbadbf17398c3d4b3eb5003029e48bd7e700bbf6034d74e7bd315251ad5f4e6c`
- worker-ai-mayor、worker-telegram：`d9616981…` → `e047240c1f09914c8c20d44815b3bb180e1578a4f910bd051d35759dbd039400`
- 其他服務（web、scheduler、account-maintenance、worker-cache、youtube-live、youtube-source）不變。

## 回復

`python3 /home/sky/yt-release-aifallback/release-aifallback.py --rollback --execute`

原設定存在 mode-0600 的私有備份 `release-aifallback-before-*.private.json`，內容不可公開。
