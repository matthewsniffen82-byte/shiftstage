# MyDancr Phase 2 performance and resource audit

December 16, 2026 · Application code, local production builds, isolated components and read-only Supabase plans

## Decision summary

The biggest verified first-visit gain was reducing blocking CSS and document preparation. On a mobile-sized, CPU- and network-limited Chromium fixture, p75 first content and largest content appeared **200 ms earlier**. The equivalent unthrottled WebKit comparison improved by **12 ms for largest content**. Opening HTML, linked CSS and external scripts shed **56,361 gzip bytes and 12 requests**. The server's first homepage render read a 153,729-byte prepared document in place of a 2,977,425-byte source file. The median roster join for a large synthetic club dropped from 11.95 to 0.40 ms.

These are component and handler results. No field p75, real payment or request traffic, device battery life, end-to-end gate latency or enterprise capacity is certified. The repository prohibits browser journeys. The audit used isolated components only. It made no production logins, gate submissions, load tests, data changes, migrations or CDN configuration changes. Project dependencies are unchanged.

## Findings and decisions

Severity reflects expected user or resource impact. No confirmed critical performance failure surfaced in this sample.

| Priority | Area and cause | Implemented change or remaining limitation |
|---|---|---|
| High | Cold root invocations repeated full HTML, inline JavaScript and CSS extraction | Precompute the public document during the existing asset build. Verify its digest, include it in the Next deployment trace and keep the original HTML path for development. Preserve the release marker, recovery script, CSP, per-response streams and retry after a failed read. |
| High | Twenty-four blocking stylesheets, secondary panels and repeated author notes on plain discovery | Combine 17 adjacent stylesheets into five versioned groups. Keep sheet order and positions relative to inline rules. Reject relative resources and sheet-level directives that could change meaning. Further restrict the opening subset, retaining TV, licenses and the full styles for navigation, embeds and deep links. |
| High | Large discovery script includes work needed only by editors and account panels | Move 25 synchronous helpers to the existing account and editing bundles. The build checks for eager references. No additional round trip on first use. A large main script remains. |
| High | Dancer grids started 12 portraits immediately and scheduled additional private fetches 1,200 px ahead | Align shared React and embedded grids with Home's first six eager portraits, first three high priority and 480 px window. Pool React observers and release targets on load, cancel or unmount. Fallback remains eager without observation support. Actual bytes depend on viewport, scroll and candidates. |
| High | Landing on Dancers could initiate an unused TV feed, player code and two video sources | Skip speculative TV work on reported cellular, 3G or positive downlink under 2 Mbps, in addition to existing restrictions. Recheck at connection changes, discard unused warmups and avoid measuring ready cards. Keep explicit play, current playback, muted autoplay rules and recovery. Browsers without connection hints retain the prior policy. |
| High | Citywide club media checks scanned cards repeatedly and started every club call at once | Group once by authorized club and limit parallel permission calls to four per invocation. Stop taking new work after failure. Keep independent media scopes, card order and failure propagation. This limits bursts per request. It does not limit total traffic across instances. More than four clubs may wait for another batch. |
| Medium | Extra reads on a new TV ranking snapshot and repeated analytics counts | Use the inserted snapshot and read the scoped winner only on conflict. Reuse Tonight's exact view count promise and start instant within an authorized request. Skip the empty all-time comparison. Other periods keep their own counts. |
| Medium | Repeated formatter construction in schedule boundaries | Reuse at most 64 time-zone formatters. Compute the date, offsets and bounds for every requested instant. No availability result is cached. |
| Medium | Working Now and affiliation joins repeatedly searched the other array. Staff request rows repeated dancer and link scans and sorting | Use indexed first matches in both roster directions. Slugs can match only if one ID is absent. Preserve live rows without granting affiliation rights. Memoize internal sorts and request lookup maps by snapshot input. Staff alerts and refresh cadence are unchanged. |
| Medium | A 56 px public embed logo could request the general 480 px fallback | Select the smallest supplied variant at least 320 px wide when available, with original URL fallback for legacy logos. Leave large club art, dancer approval checks, focal crops and original assets intact. |
| Medium, open | Club media authorization and ranking dominate the sampled database work | Keep current SQL and pagination. More evidence is needed before changing grants, function bodies, indexes or the data model. |
| Low, open | Increased generated asset footprint, small route-size tradeoff and browser variance | Five additional generated CSS files replace more requests on Home. Full sheets remain available elsewhere. Track cache churn, first use of editing features, fast scroll and live route interactions. |

## Benchmark design

Work began at `ccd040b52`. A separate dashboard change reached main during testing. The final comparisons below use **`928d762dc4d3e42be1929183f175d43c68ee8776`** and that same revision plus this work. Both builds used Node 24.24.0 on the same Windows host and the repository's existing dependencies. Generated inputs were recreated in isolated copies, without live secrets. The baseline already included the [Phase 1 safeguards](architecture-stability-audit-2026-12-16.md).

**Browser fixture.** Extract the post-access root's header, hero, inline styles, stylesheet links and image/font preloads from the production route helper. Serve only that static component and compressed local assets on loopback. Remove scripts, forms and application data. Use a non-cacheable fixture document and immutable test assets. Alternate baseline-first and changed-first in **12 pairs per engine**, each with a fresh empty context and one warm reload. Viewport 390 × 844 at DPR 2, touch enabled, reduced motion. Wait for fonts, image decode and 280 ms for paint observers. p75 uses sorted sample 9 of 12. Timings are milliseconds. Transfer counts come from positive Resource Timing transfer sizes plus the document.

- Chromium headless shell 151.0.7922.34 used 4× CPU slowdown, an 80 ms latency setting, 500,000 B/s down and 125,000 B/s up. Loopback document TTFB stayed near 1–2 ms, so the configured latency should not be interpreted as measured WAN round-trip time.
- Windows WebKit 26.5 ran unthrottled. Both engines used local isolated components. Neither is physical iOS Safari, Samsung Internet or Android Chrome. Earlier separate WebKit batches on the initial baseline varied enough to reverse the apparent effect (cold p75 LCP 164 → 200 ms). The final paired comparison reduces order bias. The small WebKit difference needs device confirmation.
- Chromium captured identical 780 × 1,688 pixels. Live WebKit captures varied in the hero region. With animations paused, two fresh WebKit pairs produced identical screenshot hashes. This verifies only the captured area and states.

### Browser results

| Engine and cache | TTFB median | FCP median / p75 | LCP median / p75 | Load end median | Transfers | Transfer bytes |
|---|---:|---:|---:|---:|---:|---:|
| Chromium cold before | 1.6 | 1,152 / 1,168 | 1,152 / 1,168 | 1,351 | 29 | 367,324 |
| Chromium cold after | 1.7 | 958 / 968 | 958 / 968 | 1,156 | 17 | 311,479 |
| Chromium warm before | 0.9 | 250 / 256 | 250 / 256 | 227.5 | 1 | 3,274 |
| Chromium warm after | 1.0 | 244 / 256 | 244 / 256 | 222.2 | 1 | 2,978 |
| WebKit cold before | 1 | 102.5 / 105 | 144 / 148 | 81 | 29 | 367,324 |
| WebKit cold after | 1 | 87 / 89 | 132 / 136 | 65 | 17 | 311,479 |
| WebKit warm before | 1 | 66 / 68 | 96 / 100 | 60.5 | 1 | 3,274 |
| WebKit warm after | 1 | 57 / 59 | 88 / 92 | 52 | 1 | 2,978 |

**Core Web Vitals.** The component's observed Chromium CLS was 0 before and after. No inference is made from unsupported observers. The static component has no qualifying interaction for INP. Actual p75 LCP ≤ 2.5 s, INP ≤ 200 ms and CLS ≤ 0.1 remain unverified. The existing privacy-aware 1% performance sampler reports to server logs. No representative release-level field export was available. The gate uses its existing lightweight form and authorization path. Protected assets were not prefetched before authorization. Full gate-to-usable-grid time, application hydration, live responses, interaction latency and real-world TTFB require field data.

Chromium cold median task duration was 419 → 396 ms and JS heap used was 1,201,240 → 1,200,820 bytes. Warm task duration was 197 → 201 ms. Treat heap as flat and warm differences as noise. These metrics measure the fixture renderer, including rendering tasks. They do not measure sustained CPU, native video memory, total RSS or battery drain.

### Delivered assets and resource tradeoffs

For the full plain directory, call `liveShellRoute().route.GET(new Request("https://fixture.invalid/"))` from `tests/helpers/live-shell-route.mjs` after prebuild. Count the document, every active linked stylesheet and external script, excluding deferred attributes. Resolve `/live-shell.js` to `outputs/live-shell-app.js`, the rest under `public`. Sum raw lengths and Node `gzipSync` per resource. Excludes images, fonts, later chunks, API data, headers and the release-only field sampler. The component transfer table and this inventory overlap and must not be added.

| Opening asset class | Files before → after | Raw bytes before → after | Gzip bytes before → after |
|---|---:|---:|---:|
| HTML | 1 → 1 | 160,279 → 159,369 | 32,373 → 32,092 |
| CSS | 24 → 12 | 1,548,462 → 1,356,569 | 273,079 → 221,130 |
| External JavaScript | 13 → 13 | 964,965 → 947,062 | 243,118 → 238,987 |
| Total | 38 → 26 | 2,673,706 → 2,463,000 | 548,570 → 492,209 |

At 10,000 comparable uncached openings that models **563.61 MB less transfer and 120,000 fewer static requests**. Actual CDN compression, cache hits and later navigation will change the result. There is no measured dollar or serverless invocation saving. The main JS file alone fell from 212,437 to 208,306 gzip bytes. Account grew from 6,825 to 9,887 and editing from 9,908 to 11,351. Users who load both can transfer slightly more script across the complete visit. The React first-load estimates were stable for shared JS (105 kB), account (123 kB), admin (237 kB) and VIP (125 kB). Internal club went from 168 to 169 kB rounded, including the new indexes and observer logic.

### Server, API and JavaScript work

| Trial | Before | After | Interpretation |
|---|---:|---:|---|
| Cold production root GET | 23.862 ms | 4.818 ms | Fresh handler state with warm filesystem possible |
| Temporary heap delta for that render | 40,016 KiB | 5,470 KiB | Allocation proxy before next GC, not retained memory |
| Warm root GET | 0.274 ms | 0.267 ms | Existing per-process reuse remains |
| Main JS compilation | 8.974 ms | 8.857 ms | Node VM parse/compile only, small difference |
| 200 Tonight windows, four US zones | 83.05 ms | 6.62 ms | JavaScript plus Intl execution |
| Both roster views, 100 rows each | 0.330 ms | 0.055 ms | Synthetic reversed order |
| Both roster views, 1,000 rows each | 11.946 ms | 0.396 ms | Matching becomes linear before display sorting |
| TV fresh snapshot, simulated session I/O | 92.2–95.5 ms | 64.2–65.1 ms | Two runs with 25 ms added per session operation |
| Venue grid API, mocked 24-card response | 0.068–0.078 ms | 0.082–0.155 ms | Slight overhead, no API latency improvement claimed |
| Club-media concurrent reads, 12 clubs / 24 cards | 12 | 4 | Same 12 scoped checks, no cross-club merging |
| Deferred observer count for 100 targets | 100 | 1 | One pool per observer constructor |

The handler, VM and schedule trials used 11 observations per case with GC before each. Times are medians and exclude setup. Roster trials used two warmups then 11 observations, checking both joins. The TV fixture wrapped only the session query's promise and used 11 fresh calls per run. The embed fixture ran 10 warmups and 50 timed GETs through JSON decoding per run with stubbed services. The two run orders were reversed. These are local measurements. Live API response times, main-thread execution of the entire application and measured time to interaction remain open.

### Supabase and synchronization

Read-only aggregate statement samples showed the following historical workload. These are cumulative counters of grouped statements with an unknown collection period. They include database execution only.

| Group | Calls | Mean ms |
|---|---:|---:|
| Club media | 35,377 | 24.695 |
| Directory candidates | 25,376 | 33.173 |
| Profile collections | 111,922 | 6.403 |
| Discovery placement | 49,774 | 0.240 |
| TV candidates | 1,626 | 3.487 |

Read-only `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON, TIMING OFF)` samples used SELECTs and existing read functions. No row values are reproduced. Shared buffer hits can include the same page repeatedly.

- Las Vegas directory candidates took 110.578 ms and 6,914 shared hits. A club media sample derived from up to 24 active check-ins took 47.055 ms and 3,916 hits including sample selection. These are priority targets for separately instrumented, tenant-sized staging workloads. A top-level function plan cannot identify its internal slow join.
- A synthetic viewer/visit/scope lookup miss took 0.115 then 0.140 ms (2 then 8 hits). The latter was a sequential scan. A representative active-venue page-view count took 0.206 then 0.195 ms (5 hits, no matching events). Neither one-off pair demonstrates a faster SQL plan. No index deployment is justified by these small samples.
- New uncontested TV sessions perform two session operations in place of three. Concurrent conflicts still read the exact winning row. Tonight and All time perform two page-view counts in place of three, saving one per matching dashboard fetch. Seven and thirty days retain three. The audit performed only read-only SQL. No database functions or schema objects were changed.
- A candidate profile/primary-photo lateral aggregation required 75 shared hits (0.388 ms). The two existing-style sample queries used 10 and 12 (0.167 and 0.265 ms, including ID selection). The difference is too small to trade additional page work and media authorization complexity for a speculative gain. Kept existing photo access.
- Indexed affiliation checks preserve both active status and independent live presence. No occupancy, affiliation, NFC, Upcoming, shift expiry, dashboard poll, TV refresh, subscription or table request status was made stale for a cache hit. The 10-second staff fallback is retained for notification timeliness. Existing token visibility, focus coalescing, cleanup and authenticated media cancellation remain in force.
- Revisit high-volume candidate and permission functions with plans on representative **isolated** data, write costs and pool headroom. Prior advisor counts in Phase 1 are leads, not a migration plan. No tenant-wide cache, database pool tuning, blanket foreign-key indexing or cross-user result sharing was introduced.

### Platform coverage and change inventory

| Surface | Files and verification |
|---|---|
| Gate, discovery and delivery | `app/route.ts`, `next.config.mjs`, `.gitignore`, `scripts/generate-live-shell-version.mjs`, `scripts/generate-live-shell-styles.mjs`, `scripts/lib/split-live-shell-script.mjs`, `src/lib/dancr/{compact-live-shell-styles,live-shell-styles,static-asset-paths}.mjs`. Checked source assembly, failed-read recovery, CSP, deep links, hashed URL invalidation and Next tracing. Only matching public asset versions receive immutable caching. Unversioned resources retain revalidation. No private response was added to a public cache. |
| Dancers, VIP, club pages, table operations and embeds | `src/lib/defer-media-load.ts`, `public/venue-grid-embed.js`, `app/api/public/venue-grid/[slug]/route.ts`, `app/internal/InternalRoster.tsx`, `src/lib/dancr/{venue-roster,club-media-permissions}.ts`. Checked private request authorization, photo readiness, release, ordering, staff request identities and approval scope. Kept responsive WebP hero sources, intrinsic dimensions, player ownership and upload recovery. |
| Club analytics, availability, rankings and TV | `src/lib/dancr/{venue,schedule,discovery-service}.ts`, `src/live-shell/app/01-user-agent.js`, `src/live-shell/app/22-create-home-tv-landing-preloader.js`. Checked DST, previous periods, request isolation, snapshot races, TV recovery, slow network signals and Apple/mobile video lifecycle logic. |
| Admin, authentication, onboarding and dashboards | Account and editor helpers use the existing lazy boundary. Reviewed dashboard dynamic imports, shared media status polling, signed URL batching, account lifetimes, timeout and cancellation tests. Kept existing authentication, refresh, verification, upload processing and administrator controls. No independent browser session against any account was run. |
| Generated outputs | `outputs/index.html`, `src/generated/live-shell-version.ts` and `src/generated/{live-shell-feature-versions,live-shell-script-version,static-asset-versions}.mjs`. Deployment regenerates the ignored document and five groups. Baseline regeneration also rewrote an unrelated Saved card stylesheet and its hash identically on both sides. That pre-existing drift is excluded from this change. |

Changed regression files under `tests/`, each with suffix `.test.mjs`

- `live-shell-feature-split`, `live-shell-origin-performance`, `live-shell-styles`, `home-tv-landing-preload`
- `defer-media-load`, `venue-grid-image`, `venue-grid-embed`, `vip-lounge-experience`, `vip-photo-loading`, `internal-roster-client`
- `club-media-permissions`, `discovery-sessions`, `schedule-timezones`, `venue-affiliated-roster`, `venue-performance-service`, `speed-optimization`

### Validation and release conditions

- Baseline and optimized production builds passed, each generating 29 static pages. The optimized Next trace contains `outputs/live-shell-document.html`. Public artifact inspection passed for 676 files including 614 text files (baseline 671 and 609). Existing Autoprefixer alignment compatibility warnings remain.
- Standalone TypeScript with `--noEmit --incremental false` passed. ESLint on changed lintable files passed with zero warnings. Source assembly and migration inventory passed. Historical migration collisions remain quarantined. No SQL replay was performed.
- **951 of 951** unit and component checks passed across 62 selected files. **664 of 664** stability checks passed separately with overlap. These are not additive. A missing verification helper in the pre-existing speed test reproduced on the baseline. The fixture now loads the real helper and checks the unverified case. Observer fixtures now supply native target identities. No assertion was skipped to obtain a pass.
- Monitor gate failures, root artifact mismatch, CSS and feature-chunk failures, the first active dancer portraits, TV first frame, request freshness and per-club queue depth by release. Roll back the application release for a verified functional or access regression. There is no database rollback step.

## Remaining work and Phase 3 security priorities

1. Compare the existing anonymous metrics by release, route and device over a representative window. Publish sample sizes with field LCP, INP, CLS, TTFB and request latency. Retain privacy opt-outs. Keep desktop, iOS, Android and weak-network results separate. Check real mobile scroll, memory after long TV sessions and battery use with approved device component tests.
2. Exercise tenant and location boundaries under concurrent load in an isolated environment. Check grants, row-level policies, service-role function scopes, session conflicts, late responses after account changes and mixed-role queues. Prioritize authorization before caching or joining more records.
3. Check cache and delivery boundaries across releases. Verify private media expiry, revocation, embed URL allowlists, CDN cache keys, security headers and gate behavior on stale or missing assets. Review the immutable asset allowlist and avoid logging private URLs.
4. Review rate limits, retry budgets, replay protection and monitoring for NFC, table requests, uploads, signed media and notification workers. Validate recovery under connection loss and queue pressure before making a capacity commitment.
5. Further bundle splitting, image re-encoding, slower refresh intervals and broad database tuning carry first-use, quality or freshness risk. Revisit them when field or staging data identifies a measurable target.
