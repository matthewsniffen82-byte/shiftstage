# MyDancr homepage performance audit

December 15, 2026 · Baseline commit `76e8ae585` · Mobile guest entry and subsequent visits

## Results

The largest measured static saving came from removing secondary screen styles from the opening directory. The estimated cold static transfer fell **76,642 bytes (10.6%)**, including three fewer script requests. In isolated cold rendering tests the first content appeared **244 ms earlier on the slower Android simulation** and **328 ms earlier on the slower iPhone simulation**. The full time from gate submission to a usable live directory remains unmeasured.

| Opening document and assets | Before | After |
|---|---:|---:|
| Initial static file count including document | 46 | 43 |
| Estimated compressed transfer | 719,743 B | 643,101 B |
| HTML, gzip | 31,651 B | 32,321 B |
| Stylesheets, gzip | 343,424 B | 271,823 B |
| JavaScript, uncompressed | 976,108 B | 956,654 B |
| JavaScript, gzip | 247,096 B | 241,385 B |
| Main script alone, gzip | 211,919 B | 210,329 B |
| Startup JavaScript files | 17 | 14 |
| Eager grid portraits | 12 | 6 |
| Synthetic 24-card response, uncompressed | 161,785 B | 26,553 B |
| Synthetic 24-card response, gzip | 6,449 B | 1,588 B |

The static inventory uses the production HTML transform in `tests/helpers/live-shell-route.mjs`, 24 active stylesheet links, script sources including the production telemetry script, the logo, the selected 1,280 px WebP hero and two Latin WOFF2 files. Text assets use per-file Node gzip with normalized line endings. The binary files total 96,810 bytes. These estimates exclude HTTP overhead, the gate, API traffic, portraits and later requests. Actual CDN compression and browser scheduling vary. The JSON comparison runs both response formats against the same synthetic data in `tests/discovery-response-parts.test.mjs` with 24 working dancers at one club, three photos each, seven widths per photo and one deal. Real links, tokens, photos and counts vary. Those values are separate from the static totals.

## Cold mobile component measurements

Medians in milliseconds except CLS. Each pair shows before → after.

| Simulation | FCP | LCP | Fixture TTFB | Time to second frame after DOM ready, from navigation start | Long-task excess | CLS |
|---|---:|---:|---:|---:|---:|---:|
| Android, fast | 848 → 624 | 848 → 624 | 84 → 84 | 767 → 683 | 131 → 95 | 0 → 0 |
| Android, slow | 2,376 → 2,132 | 2,376 → 2,132 | 196 → 198 | 2,520 → 2,214 | 143 → 119 | 0.0159 → 0 |
| iPhone, fast | 831 → 731 | — | — | 1,112 → 990 | — | — |
| iPhone, slow | 2,582 → 2,254 | — | — | 2,829 → 2,502 | — | — |

* Forty fresh, empty-storage browser contexts, five samples per version, engine and connection, alternating version order. Chromium used the Pixel 5 preset and WebKit used the iPhone 13 preset. Desktop engines simulated mobile viewports. No physical device or CPU emulation results are claimed.
* The isolated static component contained the header, hero, enhanced city picker and three shared grid cards with empty portrait slots. It used real local styles and fonts, no application scripts, no site navigation, no real profiles and no external network. Requests were fulfilled with a shared bandwidth queue at 10 Mbps and 60 ms latency or 1.5 Mbps and 150 ms latency. The component alone transferred an estimated 446,890 → 375,337 bytes.
* Paint and layout observations used browser performance entries. A dash means unavailable in this WebKit run. Fixture TTFB primarily reflects the imposed delay. Long-task excess sums time beyond 50 ms per long task in the observation window. Formal TBT requires a measured interactive window, which was unavailable. The second animation frame is a layout checkpoint only. It can precede a reported paint.
* All measured positions and dimensions matched before and after within each preset. The Android hero measured 393 × 220 and cards 120 × 213. The iPhone hero measured 390 × 218 and cards 119 × 212. Five samples are directional. For example, fast Android FCP ranged from 664–1,160 ms before and 612–1,216 ms after.

## Bottlenecks and changes in priority order

1. **Blocking assets.** Four large stylesheets contained dashboard, club, editor and profile rules. The plain homepage now loads smaller versions in the existing cascade order. Navigation intent and panel activation request the complete versions. Direct links and the internal viewer keep the full styles. Four small shared helpers ship together. Additional infrequent account and moderation actions use the existing deferred module loader. Only the small display font gets a new preload. Preloading both fonts performed worse in trial runs.
2. **Late directory request.** The authorized homepage can request the first guest grid while styles and application code download. It adopts that request only for a matching city, filter, viewer and visit. Hidden documents, frames, deep links, session restoration and explicit refresh bypass speculation. Retry and cancellation handling remain in place. No protected content is preloaded at the gate. The same-origin password POST, rate limit, secure HttpOnly cookie and single 303 redirect remain necessary.
3. **Redundant response data.** Eligible guest listings send one main image, counts and the metadata needed for the card. The working list references those cards by ID and city. Additional photos load on profile open. The server rechecks eligibility and venue permissions. The client checks identity, venue and main photo, discards late replies and offers retry. Authenticated and full response paths remain available.
4. **Supabase round trips.** Reuse each scoped card for the working list. Run badge, permission and counter reads concurrently and merge only counters and verification into the approved result. Return inserted grid snapshots directly, reading the winning row after a conflict. In the one-club, 24-person model, a new grid with cold scores goes from 13 serial operations to 12 across 10 sequential stages. With persisted scores it goes from 10 to 9 across 7 stages. These are code-path counts, excluding gate and supplemental calls. Geographic routing places the unlock, city, public profile and score worker functions near the US West database.
5. **Ranking cost.** An authenticated minute worker checks for recent grid sessions using the expiry index. When active it refreshes up to eight recent score summaries with at most two reports running concurrently. There is still a live fallback. Only computed scores are cached. Access, approval, check-in status and personalized ordering remain live. No migration or new database index was required.
6. **Portrait contention.** The first three keep high priority. Six load eagerly and subsequent rows activate within 200 px of the viewport, previously 1,200 px. Existing responsive images, compression, crops and layout stay intact. At the observed median 320 px size, six portraits represent about 196 KB of potential deferred work. Actual deferral depends on screen size and scrolling. Video loading, prefetch, playback, autoplay and sound behavior were excluded from changes.
7. **Return visits and background work.** Versioned static files remain reusable under immutable caching. Private data stays uncached. Repeated focus, visibility and restore events share a frame. Unchanged grids avoid resetting observers. Identical club data avoids another render. The inactive dancer filter waits for intent, with slow-network and data-saver checks. Initial saved-data reads are deduplicated. Supplemental city and signed-in account work yields to the primary interface with bounded fallback delays. Notifications remain immediate.

## Evidence, monitoring and remaining costs

The pre-change read-only Supabase sample covered 24 hours. Candidate reads had a median of 110 ms and p95 of 212 ms across 2,856 reads. Club media reads measured 71 ms and 154 ms across 4,578 reads. The 671 stored 320 px thumbnails had a median of 267 ms and 32,686 bytes, with p95 latency of 487 ms. The 160 px resize path had a median of 92 ms and 5,566 bytes, with p95 latency of 523 ms. Query plans showed small scans across 42 photo rows and 33 profile rows below 0.05 ms. Existing session expiry and unique lookup indexes support the hot queries. These observations provide a baseline only.

Project rules prohibit end-to-end journeys. Consequently there is no measured before/after for gate acceptance to first visible homepage, gate acceptance to usable homepage, live TTFB, formal TBT, all-in network count or bytes, or physical-phone performance. The component test isolates rendering. It cannot establish production speed or simulate authenticated usage. Focused validation covered 658 tests across 46 files, live shell generation and targeted TypeScript diagnostics.

The existing privacy-aware 1% sampler now includes navigation TTFB, FCP and a first-grid mark alongside LCP and CLS. The grid mark fires on a frame after the first row settles, including photo errors. It does not guarantee interactivity or successful image downloads. When the browser exposes a redirect end time, relative paint and grid timings measure the interval after that redirect. They exclude submission and cannot identify the gate reliably. No new identifier, URL or profile content is collected.

The next comparison should use real mobile samples by release, with p50 and p95 grid and paint timings alongside database request volume and score cache refreshes. Watch the first secondary-panel download because full styles repeat some opening bytes. Multi-photo profile opens also incur a scoped photo request. A first visit after an idle period can still pay the ranking cost. The scheduled worker adds a lightweight activity check each minute and can refresh previously active clubs while other grid traffic continues. Revisit its budget as club count grows. The main script and 24 opening stylesheets remain the largest opportunities for further splitting once field results show which work dominates.
