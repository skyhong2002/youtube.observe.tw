# People, channel events and headline tone

This document covers the TypeScript web, API and AI changes on the feature branch. The verification below used isolated synthetic data. It is not a production release record.

## What to verify

| Entry | Expected behavior |
| --- | --- |
| `/ai/days` | Select a channel row inside a topic. The destination shows the exact channel event, the dated summary, people, reporting angle and verified video links. Return to the original topic and condition. |
| `/channels/39/ai/days` | Browse the channel's event list, open a single event, follow its people or inspect its sources. A missing or ambiguous citation must never open another event. |
| `/channels/39/insights` | Inspect coverage, trends, people and event distributions. Select a category to narrow the event list. The summary keeps the original denominator. |
| `/ai/aspects` | Switch between political and geographic framing. Follow a segment label into that channel's matching events for the same period. |
| `/people` | Search names, open a timeline, select a channel and tone, inspect excerpts and original videos. Arrow keys and Home/End select the day in the chart. |
| `/channels/39/ai?history=1` and `/ai/aspects?history=1` | Read historical model scores separately. Existing PK citations and dated channel links keep their original meanings. |

The public API catalog documents the parameters. The comparison page reads
`/api/v1/ai/channel-comparison`. The other new reports use their page paths
under `/api/v1`. Following an event link preserves the source PK, event title
and item index. Daily citations also carry the daily ID and published run ID
when an immutable snapshot exists. A stale snapshot returns 404.

## Counting and limitations

* Windows use Taipei calendar days, defaulting to seven days ending yesterday. The latest non-deleted oneday revision per channel and date must pass the existing publication checks. A legacy source without a TS journal can contribute event counts only. Pending, changed or malformed sources are withheld. The global view excludes archived channels.
* Event counts are per channel. The same story can appear in several channels. Videos are deduplicated by verified ID in each aggregate. A video cited by a group of events might never mention a particular person. Matching uses exact source names, so namesakes can merge and aliases can split. An unobserved date is distinct from zero.
* A tone observation needs a published channel output, matching channel and video ID, a full-title digest and a literal excerpt containing the subject. The event page additionally checks the generation input before attaching evidence to a daily snapshot. No score is imputed for missing results. The labels describe headline wording only. Quotes, questions and uncertain attribution warrant abstention. Rates count distinct person/video pairs with evidence, including unknown judgments.
* No extra model call occurs on a page read. Up to 100 pairs fit in a channel period, subject to a 60 KB projection limit. Larger channel completions can use more tokens. See the [AI workflow](../ai/README.md#person-level-headline-evidence) for the version, review and rebuild procedure.
* Read limits include 90 days, 3,600 sources, 48 MiB of source JSON and 80,000 distinct videos. An over-budget report returns 422. Concurrent readers share in-flight loads for the same window. Measure dense 90-day requests on representative data before increasing those limits.
* Standalone AI is excluded from keyword rankings, including case and full-width variants. Specific terms such as OpenAI and AI晶片 and the underlying vocabulary evidence are retained.

## Verification on 2026-12-14

The local MariaDB and Redis integration lane passed 2,814 tests. The separate
throwaway MariaDB channel-admin suite passed all 13 tests skipped by that lane.
Two comment-publication UI tests are disabled while comments are unpublished.
The TypeScript checks and Next.js production build passed.

The browser fixture covered five fictitious channels, seven dates, 35 channel
reports and 280 video records. Chromium exercised the daily event round trip,
video jump, person search, combined timeline filters, keyboard date selection,
event evidence and comparison drill-down at 320, 390 and 1366 CSS pixels.
The nine screens were daily topics, channel event, channel day list, channel
profile, channel people, channel insights, comparison, people and person.
At 320, 390, 1024 and 1366 pixels in light and dark mode, 72 main-content axe
runs reported no violations or document overflow. Automated checks cannot
establish full accessibility or real-device usability.

Two agents reviewed the same five dimensions with equal weight. The initial
means were 9.42 and 9.00. Changes made the event and person links explicit,
kept the active tab visible on resize, exposed the analyzed-title denominator,
increased touch targets and added a shortcut to cited videos.

| Review | Discoverability | Readability | Mobile | Source traceability | Accessibility | Mean |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 9.7 | 9.5 | 9.5 | 9.8 | 9.5 | 9.60 |
| B | 9.7 | 9.4 | 9.5 | 9.7 | 9.3 | 9.52 |

The combined 9.56 is a subjective review of these workflows using screenshots
and test logs. Live performance, actual model accuracy and user satisfaction
remain unmeasured.

## Rollout

No schema migration or new worker is required. Release only with approval.
Verify the read paths first. Check the shared keyword cache policy and compare
a closed day's channel sources with its daily event links. Review headline
attribution, coverage, token use and error rates on a small recent sample
through the configured CLIProxyAPI gateways before considering a wider rebuild.
Existing historical analyses will not acquire evidence retroactively. A rebuild
can change event groupings. Keep one writer per workflow and take a verified
backup before an approved backfill. Reverting the release image restores the
prior presentation but does not undo any regenerated records.
