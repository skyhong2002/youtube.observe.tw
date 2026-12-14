# YouTube API key manager — 2026-12-14

## Design

All TypeScript workers now use one `YoutubeApiKeyPool` parser from
`@youtube-board/ingestion`. It combines the legacy single-key slot with the canonical
`YOUTUBE_API_KEYS` pool, trims and deduplicates values, preserves configured order, and
fails closed above 20 keys. The job adapters no longer parse key environment variables
independently.

Production stores the two YouTube Data API keys and their shared/per-key budgets in one
protected Swarm secret, `yb_ts_youtube_api_env_v1`. The source, live, hourly and daily
workers source that same secret at startup. The web service receives only quota labels
and budgets needed by the admin page, never the key values.

The existing MySQL quota ledger remains the shared coordination point. Every worker
charges the same shared row and each key's fingerprint row, so adding a worker cannot
create a second private quota counter.

## Validation

- Ingestion: all existing tests plus the three key-pool tests.
- Jobs: all existing tests and typecheck.
- Production smoke: one `channels.list` call through each configured key after deployment,
  with no key value printed or persisted in logs.

## Rollback

Restore the previous service image and secret mounts from the private release backup.
Do not print or copy the secret contents into chat, logs, or this document.
## Production deployment

Deployed with user approval on 2026-12-14 17:30 CST through Dokploy compose
youtube-board-ts-6oukfq-8na8gq. The four worker services now use the shared
Swarm secret yb_ts_youtube_api_env_v1 and replacement runtime secrets with the
legacy YouTube key and quota variables removed.

Images deployed:

- worker-youtube-source — sha256:1e6d26abcc4525dc59f87a304ee1fb17c2de2823b9c68503d7292b1d0ac80e21
- worker-youtube-live — sha256:2bea2ac50fcaa6418f69589eb06f5729c056d9ffd66f9dfc80b88aa33ffbb7d0
- worker-ai-hourly — sha256:d097c512d9f3bd534a38406b3f37f4328d30ead0c3be1755a9d4063a083e6645
- worker-ai-daily — sha256:adc8a3aac4bb9cff894c093a1f90dca8165e38733dfe0e9ba7a2c77072c77833

All four services reached 1/1. Container checks found two key fingerprints,
shared budget 19000, per-key budget 9500, and existing DB/Redis/OpenAI
runtime variables. The source worker completed one real channels.list request
with each key, both HTTP 200, and both requests increased the corresponding
shared and per-key ledger rows. No key values were printed or persisted.
