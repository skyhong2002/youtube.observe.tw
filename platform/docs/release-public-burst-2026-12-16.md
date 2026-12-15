# 2026-12-16 public burst follow-up

正式 web 已更新至 commit faef1e54 的查詢修正，映像為
sha256:ead8519a39726668fc7234fbb592078e281967c6cd5712f4f72174cabfaf4172。

## Changes

- Homepage and video directory share a five-minute archive count cache instead of issuing separate full-table counts.
- The derived keyword source scan follows the published-time index.
- The public reader keeps six database connections and accepts a bounded queue of 96 short acquisitions. It does not increase the connection count or statement deadlines.
- Diagnostics now report the configured queue and connection bounds.

## Verification

- Full integration suites passed with 144 tools, 1,356 API, 505 web, 419 jobs, 220 ingestion, 121 AI and 81 notifications tests. The 13 optional channel-admin database tests passed in the separate loopback MariaDB run.
- API burst test passed with 96 concurrent reads. Production canary passed with sitemap preparation, 96 reads, and matching homepage and video-list totals.
- After the web task started, readiness returned 200. The public page and API checks returned 200, and all four sitemap children returned 200. The sitemap contained 6,049 unique URLs with matching index lastmod values.
- The three release checks completed successfully. The web task was healthy with zero restarts and the Swarm update completed.
- The final observation window recorded no public API 503 responses. A small number of video-read statement timeouts remained in diagnostics, but they did not produce a public 5xx during verification.
