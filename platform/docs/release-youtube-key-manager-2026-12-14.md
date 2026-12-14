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
