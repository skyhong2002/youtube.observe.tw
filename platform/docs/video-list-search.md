# Full-history video pages and optional totals

Video collections (`/videos`, channel videos, taxonomy videos and keyword videos)
now return `total: number | null`, `totalStatus: 'exact' | 'not-computed' |
'unavailable'`, and `hasNext: boolean`. Other report collections retain their
existing exact-total contract. `meta.coverage.totalStatus` mirrors the video
collection's status.

A nonempty text search deliberately returns `total:null` and
`totalStatus:'not-computed'`. Exact title-or-description substring counts require
reading the entire source text table; the production scan exceeded the existing
five-second SQL limit. Pages still search the full source history with the exact
same escaped LIKE predicates, collation, filters and ordering. There is no
implicit date restriction and no invented total or lower bound. The UI displays
an uncounted total and uses `hasNext` plus the existing offset for previous/next
navigation. This is an intentional modern video-list parity difference; the
legacy compatibility API contracts are unchanged.

An unfiltered all-time keyword query sorted by publication time can return a
page without counting every match. For offset pages with no cursor and
`offset + limit <= 512`, an index probe checks for an 8,193rd evidence entry
across the maintained keyword aliases. Several entries can belong to the
same video. This probe only chooses the query plan.

For a wide range, the API checks the newest 8,192 videos in descending
publication time and primary key order. It verifies the exact vocabulary
and term, rule, source key, text digest and latest video identity before
applying the offset. Only a verified extra match proves that another page
exists. In that case `hasNext` is true, `totalStatus` is `not-computed`,
and both `total` and `keywordMatchedVideos` are null. Use `hasNext` to
navigate. Rare terms, empty or inconclusive pages, cursor continuations
and deeper offsets use the complete evidence query.

Other queries without text search still compute exact totals. A temporary
`DataSourceUnavailable` from that separate count may return a usable page with
`total:null,totalStatus:'unavailable'`. Invalid SQL/schema/programmer errors
propagate normally. A failed page query is always an error, never successful
empty data. Keyword evidence counts remain separately reported; they must not
be presented as a measured keyword total when `keywordMatchedVideos` is null.

## Exact page selection

For video lists that use a metric boundary, the first query selects up to `offset + limit + 1` matching scalar sort values
using the existing single-column index and descending metric order. It records
the minimum selected metric and whether NULL values occur. The payload query
retains all matching rows at or above that metric boundary, including every
boundary tie, and then applies the original metric DESC / primary-key DESC
ordering with offset and limit+1. Selecting only the first arbitrary tied keys
would be incorrect; expanding the tie boundary preserves the original page.
NULL metrics sort last and are included explicitly when the boundary reaches
that tail. The extra row determines `hasNext`; it is not displayed. No matching
rows, or a boundary count at/below offset, avoids a second payload query.

Both queries use all original filters. Source writers can update between
statements, so the payload query rechecks text, taxonomy and vocabulary evidence;
a short page can result. This is not a cross-statement snapshot guarantee.

Existing indexes are used without schema or index changes. The SQL deadline
remains five seconds. Rare/no-match terms, deep offsets, or large equal/NULL
metric groups may still need a broad scan and hit that deadline. Such failures
remain visible; narrowing the explicit channel/date selection can reduce work.
The API does not silently narrow the requested search.

## Verification

Real MariaDB tests compare the original ordering against 1,010 fixtures, all four
sort metrics, NULL tails and large tie groups, 1,000-row pages, default limit50,
zero matches, offset100000, title/description matches, literal wildcard escaping,
case-distinct video IDs, taxonomy/channel/date/minimum filters, and source changes
between selection and payload reads. Separate tests distinguish count-only
availability failure from page and schema failure.

On the immutable 670,997-video MariaDB11.4.13 restore, complete DTO rows and
`hasNext` matched the original SQL for text search, taxonomy102 and unfiltered
lists at limits25/50/1000. Text `台灣` took7–55ms in the recorded sequential pass
and5–10ms for four concurrent default-page requests; taxonomy retained its exact
377,535total and generic lists their670,997total. These clone measurements do not
replace production acceptance. The recorded rare-term probe still reached the
five-second deadline and correctly returned an availability error.

## Production search index (2027-01-02)

The Web search worker reads a derived index in `search-v1` next to
`TS_TREND_DB`. Its initial build covered 13,092,307 rows in 200 files
(13.66 GB). The index uses MariaDB Unicode character weights for characters
and adjacent pairs. It stores candidate primary keys, channel IDs and
publication times. Collisions can add candidates. MariaDB applies the actual
escaped LIKE predicates, access scope, filters, ordering and pagination.
The API includes inserts above the high-water mark and metadata changes since
the cutoff. Keep setting Taipei `ctime` on every text republication.

Run `node --import tsx runtime/search-build.ts` in the release image with
`TS_TREND_REPORTS_FILE` pointing to the read-only report credential file
and `SEARCH_DIR` pointing to the private destination. Preview is the default.
Use `--execute` to build into an unpublished directory. The builder can resume
its progress and refuses to overwrite a published manifest. One MariaDB
advisory lock protects both builds and updates. Publish only a complete
manifest and restart the Web reader after first installation.

On startup the worker reads offset tables for at most 224 shards in the
background (about 504 MiB). SEARCH_WARM marks completion. During warmup
or after segment replacement, missing tables use individual disk reads.
The worker starts a refresh 15 seconds after startup and schedules the next
one 30 minutes after completion. It keeps a 15-minute overlap and compacts
the open segment. At less than 12 GiB free it stops writing segments.
Investigate `SEARCH_REFRESH_FAILED` or a stale manifest promptly. Existing
pages still check the SQL tail, whose cost grows with lag. Check
`SEARCH_READY` and `SEARCH_UPDATED`, disk space, actual search results,
a rare absent term, ordering and a cursor continuation after deployment.

Above 300,000 candidates, newest-first searches try prefixes of 14, 90,
365 and 1,460 days before the effective end time. Pages with offset plus
limit above 1,000 start at 90 days. Stop expanding at the candidate cap
or the original date boundary. Only a verified extra hit proves that the
page is complete. Track searchDeepFallback and searchSparseFallback
without storing the query.
Insufficient hits, a larger prefix or an unavailable index still use the
bounded SQL fallback, which can reach its deadline. A failed query must
remain distinguishable from a successful empty result.

## Channel taxonomy and report capacity

For a positive channel tag filter without text or a vocabulary keyword,
pages can check the top 8,192 keys with the full predicate
and PK tie-break. If the prefix cannot prove another hit, select the page
from matching channels using the video owner index. The total always
uses the full filter. An exclusion-only filter must retain videos with
no channel count row, so it keeps the original outer join.

Channel insights have their own admission queue. Public response caches
reserve 16 MiB for people reports and 32 MiB for other lists and details.
Distinct callers can wait on the same worker window without opening more
SQL connections. Check `peopleWorkerRejected` separately from
`peopleRejected` and `listingRejected` when diagnosing pressure.

For a plain numeric sort on one channel, intersect the owner's primary keys
with the leading 131,072 keys of the requested metric index. Return a page
only when an extra row proves it. Otherwise, or when additional filters
are present, sort the matching owner keys before loading full rows. This avoids scanning an unrelated global
popularity ranking. For non-keyword listings with explicit dates at least
90 days apart, optional counts use the isolated aggregate reader. If a count
is pending, the page can return with an unavailable total and a retry can
reuse the completed result.

The fallback that locates the newest mention of a mayoral candidate also
uses the search index, with the same 365 Taipei dates and literal LIKE
verification. Published AI and stored observations retain precedence.
The separate people reader allows 5.2 seconds to acquire its single
connection while a previous statement finishes. The five-second SQL limit
is unchanged. Video evidence can wait up to 4.5 seconds for a permit.

For broad numeric sorts below 1,000 rows including the offset, verify
the first 8,192 metric keys before attempting the boundary query. A sparse
prefix still requires the exact fallback.

The dedicated people worker starts loading 7, 30 and 90 days in sequence.
It rotates six 15-day refreshes 7.5 seconds apart unless backlogged.
Live requests can join the same load. The source deadline remains one minute.
