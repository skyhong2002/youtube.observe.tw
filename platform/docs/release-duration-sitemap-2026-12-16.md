# 2026-12-16 sitemap and video query release

正式機 youtube.observe.tw 已部署 commit 0858d733。

## Scope

- web image sha256:eda0cda274c6ce8c0181f95527fb80730fc72e66325cf5956417d5676e1d6b24
- worker-youtube-source image sha256:077ef45c5f2baa8c67ec55f2abd7c40ca655b5754d333f82be56f3757cd02a4a
- worker-telegram image sha256:e4d4304de13df4cee2db187df54922a61b6d414fb98306761179719b99136665

其他 10 個服務、環境變數、secret、volume、command 和 schedule 未改動。

## Verification

- npm run typecheck passed.
- Integration suites passed with 144 tools, 1,354 API, 505 web, 419 jobs, 220 ingestion, 121 AI and 81 notifications tests. The 13 optional channel-admin database tests passed in a separate loopback MariaDB.
- Candidate web sitemap preparation against production data completed in 3.764 seconds. Public verification returned 200 for /, /videos, /keywords, /sitemap.xml and all four sitemap children. The children contained 6,049 URLs in total, each with lastmod.
- Swarm reported 1/1 and UpdateStatus=completed for all three changed services. Health checks passed with zero restarts. The recent, release-check and avatars release checks completed successfully after deployment.

Video sitemap generation now bounds its candidate scan to the 10,000 most recently updated video rows, while preserving the existing filters and 2,000 URL cap. This intentionally changes the candidate search window to prevent archive-wide scans from starving request readers.

Two background derived-keyword-source-size statement timeouts were observed after release. They are separate from the changed video and sitemap queries. No public 5xx was observed after the new web task started.
