# Public sitemap inventory

The gateway serves GET/HEAD `/sitemap.xml` and `/sitemaps/{kind}/{page}.xml`.
The inventory includes static pages, channels, channel taxonomy tags and **at most
2,000 video URLs** across all video children combined. The video limit keeps the
initial submission small as the statistics worker refreshes more videos. Revisit
it after Search Console reads the smaller sitemap and reports indexing of core
pages. Keyword and event detail inventories remain withheld.

The gateway uses a dedicated single-connection reader. It ranks candidates from the 10,000 most recently updated video rows (mtime, then primary key, both descending). This bounds log probes even when the archive grows by millions of rows.

Video candidates need a recorded `viewCount` and at least two daily view points in
`urt_video_log`. Prefer more daily observations, then higher total views, then
lower primary key for stable ties. Keep only the best 2,000 after each batch and
emit the winners in primary-key order. The cap affects sitemap inclusion only.
Page-level robots rules (`web/src/lib/seo.ts` `thinVideo`) still apply independently,
and Google can discover other eligible videos through links.

Rows are read sequentially in keyset batches of at most 5,000, paced by 100 ms,
with an indexed initial upper endpoint. Numeric page names represent actual
emitted URL chunks, never primary-key ranges. No OFFSET is used. Deleted channel
and taxonomy rows and known private/deleted video titles are excluded; duplicate
video IDs use the newest byte-exact record. Invalid IDs/dates are omitted.

Each child has 1–50,000 URLs and at most 8 MiB uncompressed XML (below the sitemap
50 MB limit). Every URL has a valid source-derived lastmod; each index entry has
the maximum lastmod of its child. Static entries use an explicit content release
timestamp, never the request time. All URLs use the canonical production origin.

Generation is bounded by 5,000,000 scanned rows (observed videos passed 1.1M on
2026-12-12, growing by up to ~100K a day), 240 seconds, 128 MiB total plaintext,
and 32 MiB retained gzip output. Pages are compressed serially; completed
plaintext is not retained. A failed refresh preserves the previous complete
inventory, with a 60-second retry cooldown; a row, byte or page budget failure waits
one index TTL instead, since rescanning cannot succeed until the data or budget
changes. A time overrun keeps the short retry, because load can pass.
Publication is atomic. Orphan child keys from the prior generation remain available
for one index TTL.

Runtime readiness waits for the first preparation, including after a restart, but
at most 30 seconds and never on its failure. Readiness decides web container
liveness, so on 2026-12-12 a scan over the old 1,000,000-row budget kept the only
web task restarting. A failed or slow first preparation now leaves the site up and
the sitemap answering 503 until a generation completes.

Children never run SQL. One decompression is active with at most 32 distinct
queued children; concurrent reads of the same child share work. Unknown children
return 404 before queue admission. Capacity or temporary source failure returns
503/no-store; schema/query defects are not silently treated as absent data.
Sanitized generation diagnostics record counts, bytes, timing and reason codes.

Successful anonymous XML returns `application/xml; charset=utf-8` and
`public, max-age=0, s-maxage=3600`. Credentialed/RSC/Set-Cookie responses and
failures are private/no-store; Vary preserves those request distinctions.

Tests cover sparse keys, complete/nonempty publication, counts/bytes/lastmod,
refresh failure, parallel reads, readiness, HEAD and caching. Guarded local
MariaDB tests use isolated tables based on actual legacy DDL. Production canary
and post-deploy acceptance must fetch **every** advertised child and record
status, count, size and lastmod. Sampling is insufficient.

Historical records cannot prove current YouTube visibility; generation makes
no YouTube network calls. Temporary detail report failures are not deletion.
