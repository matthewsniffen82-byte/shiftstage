# MyDancr Phase 5 remediation and retest

## Release decision

**Hold Phase 6 sign-off.** The scheduled alert backlog and saved-list regressions reproduced by the audit now have passing local checks. The 58 failures first seen after Phase 2 no longer reproduce in the affected files. The remaining 57 failing checks are inherited source-pattern assertions in 37 files. They require contract review. They cannot establish either 57 product defects or a clean release.

The original audit used `a5c6cb4bf`. Work started from `2a246ffd9`. The release candidate was checked in a separate checkout of `cee4f56d3` plus the changes in this delivery. Local measurements use synthetic data, simulated providers and Node 24.24 on Windows. No production load, production data edits, schema migrations against a hosted database, browser journeys or real notifications were used.

## Verification record

Runs overlap. Counts must not be added. Failures are reported even when a later focused run passed.

| Check | Result | Interpretation |
| --- | --- | --- |
| Original audit | 532 failures across 111 files | 474 also present in Phase 2, 58 current-only |
| Broad non-browser suite during remediation | 15,364 passed, 145 failed out of 15,509 | Intermediate result. A shared test schema conflicted with other migration tests. The extra fields moved into the individual fixture. |
| Six dependent migration suites and related checks after isolation | 171 passed | Includes the gallery and privacy cases |
| Previously current-only group | 334 passed across 17 files | Also covered in the final affected-file rerun |
| Serial diagnostic on 58 files | 423 passed, 68 failed | Before the final manifest and component contract corrections |
| Final union of the original and intermediate failing files | **1,651 passed, 57 failed**, 0 skipped in 116 files | 57 matching baseline file/title pairs. Zero unclassified failures. The runner correctly returned failure. This is a targeted rerun, not a second complete suite. |
| Final focused checks | **1,276 passed**, 0 failed or skipped | Edited tests plus shortcut manifest parity |
| Expanded stability check | **1,477 passed**, 0 failed or skipped | 62 test files, previously 35. Runtime dependency, shell consistency and migration checks passed. |
| Static checks | Passed | TypeScript with unused local and parameter checks. ESLint with zero allowed warnings for the selected files. |

To reproduce, use a clean checkout, the project's Node version, synthetic release environment and the normal generated asset preparation. Run `node scripts/check-stability.mjs`. For the outstanding failures run the unique files under `file` in [the ledger](release/phase-5-open-tests.json) using Node's test runner. The release command in `scripts/lib/release-validation.mjs` attaches the [secondary reporter](../scripts/lib/regression-reporter.mjs) alongside TAP. The reporter prints prior IDs for matching assertions and flags runtime errors and new test identities. It leaves exit status intact. A new cause under the same title can still require manual review of the TAP output.

## Corrective changes

### P5-01 · High · Dancer request delivery

**Cause.** The scheduled worker could claim only three waves of four jobs. During a simulated loss of immediate callbacks, ten passes left 48 of 168 email and push jobs waiting. Those 48 expired in the audit's time-shifted scenario.

**Change.** [The worker](../src/lib/dancr/dancer-table-request-alerts.ts) allows up to 24 recovery waves, four leases per wave and 96 jobs per invocation. It retains the 50-second budget, checks for 40 seconds remaining before another wave and stops after three wholly unsuccessful waves. Immediate callbacks stay scoped to one request. Recovery checks for due work after an empty claim because expired jobs can consume an entire batch. A repeated locked head stops the loop. Eligibility checks, individual lease receipts, freshness and provider retry rules remain in force. More recovery work can increase provider calls during a backlog.

**Verification.** With 84 requests and immediate callbacks suppressed, one worker completed 96 then 72 unique synthetic jobs. Three workers in another run completed 56 each. With eight expired receipts in front, 160 fresh jobs completed in two passes and the eight old ones were skipped. In the larger run three workers completed 96 each, then 64 each, then zero. No duplicate simulated delivery IDs were observed. The worker used real SQL claim and finish functions via a local adapter. The empty-queue probe was exercised with equivalent SQL. PostgREST, real email and Web Push acknowledgements remain unverified. The upper bound is not a throughput guarantee.

**Operations.** [Read-only queue query](operations/dancer-alert-queue.sql) reports due count, expired leases, oldest event age and recent terminal outcomes per channel. Due rows may still fail eligibility. The query is unscheduled. On staging, investigate sustained ages over five minutes, approaching the ten-minute cutoff, rising skips, or repeated `DANCER_ALERT_RECOVERY_LIMIT` and `DANCER_ALERT_DELIVERY_UNAVAILABLE` warnings. Verify provider quotas and idempotency before raising limits. The database alone cannot rule out a duplicate if an external send succeeds and its receipt is lost.

### P5-02 and P5-03 · High and Medium · Regression coverage

Restored tests that failed before reaching the relevant code. Fixtures now represent role checks, owner projections, media retirement, reviewed storage buckets, publication, request methods, notification state, NFC time formatting, provider errors and session boundaries. Database fixtures isolate scenario-specific columns. The final checkout also exposed CRLF-sensitive comparisons in dashboard selectors and video presenter output. Only line endings are normalized.

Other fixes include the private approvals redirect policy and its mocked same-origin destination check, minimal own-profile reads with the city retained for analytics, and the shared confirmation flow with lifecycle checks for unsaved copyright agent edits. The Samsung shortcut now inherits the main manifest colors as specified by the icon generator and retains browser mode. Tests verify upload retry without recropping, primary portrait priority, gallery pins, guest versus VIP settings headings, club preview disclosure, entry eligibility and current fictional travel destinations. Generated shell and static asset versions were refreshed from the isolated checkout.

**Open work.** The [machine-readable ledger](release/phase-5-open-tests.json) includes IDs, test file, declaration line and title. The groups below cover all outstanding IDs. Each is a confirmed failing assertion. Product impact remains unverified. Keep these blocking on the full suite until a behavior test or an approved contract change resolves each one.

| Suggested owner | Audit IDs | Decision and proof needed |
| --- | --- | --- |
| Accounts and access | F055, F064, F401, F481–484 | Verify logout, server-only writes, account disable/delete and request-bound club access across active and retired paths. Check denial and rollback before changing assertions. |
| Billing and attribution | F032–034, F065, F151, F193–196, F351–356 | Reconcile retired finance screens with active subscription and historical accounting rules. Prove permissions, idempotent redemption, attribution and statement calculations using approved examples. |
| Media and moderation | F152, F229, F340–345, F395, F523–527 | Verify the current upload, moderation, publication and deletion sequence, private previews, recovery, FFmpeg packaging and view tracking. Confirm the approval policy before changing the expected order. |
| Operations and discovery | F004, F175–176, F228, F242, F408–409, F412–413, F480, F485, F491 | Exercise operational permissions, roster visibility, time windows, availability, empty states and refresh with current data shapes. |
| Entry and transportation | F201–203, F357–358 | Verify eligible, unavailable and ride-only outcomes including no accidental booking, then check which surfaces own the action. |
| Interface and legal | F060, F185–186, F240 | Check navigation tokens, edit controls, policy navigation and history against the intended layout before replacing selector expectations. |

### P5-04 · Medium · Saved lists and attendance

Offset reads could combine pages from different list versions. [Collection reads](../src/lib/dancr/collection-pages.ts) use ordered IDs in the five customer queries and the deals query. Multi-page results are checked again against the complete ordered identity sequence, and the later rows are returned. Changes, duplicate identities, missing pages and query failures prevent partial results from appearing as complete. A single page remains one request. Longer lists trade an extra read for detection of concurrent changes. This is not a transactional snapshot. If continual churn causes repeated refreshes, measure before introducing a server-side snapshot.

[Tests](../tests/collection-pages.test.mjs) cover 0, 1, 199, 200, 201, 400 and 401 items, a 35-row server cap, inserts, deletes, equal-count replacement, reordering, retry and network failure.

## P5-05 and P5-06 · High and Medium · Concurrency and plan evidence

A disposable PostgreSQL 17.12 instance listened on loopback. It used the repository baseline and 198 subsequent migrations with synthetic auth and storage fixtures. It was shut down after the trials. Most application RPCs ran in separate service-role transactions with explicit actor IDs. The authenticated follow reads used transaction-local subject claims. Tests cover those paths only.

- Seed 12 clubs in Los Angeles, Denver, Chicago and New York time zones. Use 84 and 240 synthetic dancers with eligible media, internal links and NFC enrollments. Submit up to 24 operations per batch, then replay the same identities and race competing transitions. Sixteen concurrent first taps returned one shift ID. Sixteen first requests returned one request ID.
- The 240-dancer run used 30 observed transaction backend IDs. There were 240 shifts, 240 distinct requests and 240 inbox notifications. Competing pending-state updates produced one winner each, with 171 acknowledged and 69 cancelled. Twelve foreign-club request attempts and twelve foreign updates were rejected. The 120 authenticated follow reads returned only the expected customer's row. Reusing one connection across three customers and absent subjects did not carry forward the previous subject.
- A separate four-club trial closed connections with uncommitted and committed operations, then replayed the same NFC and request keys. Uncommitted effects rolled back. After commit the same IDs were returned without extra jobs. Two expired leases were replaced. Old and duplicate acknowledgements were refused. Both original jobs for a disabled recipient were skipped. This models a discarded commit result, not a transport failure mid-commit.

| Local workload, 240-dancer run | Samples | Batch width | p95 ms |
| --- | ---: | ---: | ---: |
| NFC taps | 240 | 24 | 1,244.18 |
| NFC replay | 240 | 24 | 20.97 |
| Roster reads | 120 | 12 | 127.23 |
| Requests including limit assertions | 240 | 24 | 323.07 |
| Competing transition pairs | 240 | 12 | 22.89 |
| Same request key burst | 64 | 64 | 4,083.41 |
| Same NFC key burst | 64 | 64 | 540.89 |

**Remaining constraint.** The burst used a 32-connection pool with two reserved connections. Some latency includes waiting for a connection. Lock waits appeared in 380 of 3,185 samples, with up to 29 waiting sessions. The test machine also ran other work. These are local observations, not an enterprise capacity rating. Reproduce the same-key burst under controlled staging load before changing lock ordering or eligibility checks.

For a 20-row roster, twelve EXPLAIN ANALYZE runs before a local statistics refresh had a median of 18.03 ms. Twelve after had a median of 22.24 ms. A subsequent function scan recorded 1,746 shared hits. This did not reproduce the original large improvement after refreshing statistics. No production statistics, RPCs or indexes were changed. Capture nested plans with staging-sized data, open requests and normal maintenance before choosing an index.

## P5-07 and P5-08 · Medium and Low · Devices, providers and performance

[The new budget check](../tests/opening-assets-budget.test.mjs) measures individual gzip payloads from the local route and assets. In the final focused run the document was 32,095 bytes, 12 stylesheets were 221,333 bytes and 13 scripts were 239,990 bytes. Total **493,418 bytes** versus 492,209 in Phase 2, a 1,209-byte increase across 26 resources. The aggregate ceiling is 505,000 bytes, with additional class and resource-count limits. These are compressed file sizes. Network transfer, field LCP, INP and CLS were not measured.

## Remaining acceptance work

1. Prioritize the access, money and media contracts in the ledger. Re-run each group in isolation and the full non-browser suite after review. Allow 4–8 engineering days for initial contract review and test updates, plus any resulting product fixes.
2. Recheck delivery, actual PostgREST filters, provider limits and rollback on isolated staging. Verify the full role matrix including VIP, staff, revoked and restricted users, sibling locations, connection cuts during commit and session revocation in flight. Allow 4–7 days including plan and lock analysis.
3. Use sandbox providers and physical device component checks for NFC, camera, email links, push, video, billing callbacks, interrupted uploads, app resume, dark/light mode and poor connectivity. Review field vitals by device. Allow 3–6 days once devices and credentials are available.
4. Agree on target traffic, recovery time, alert freshness and permissible error rates. Use a staged ramp, spike, 4–8 hour soak and longer display trial in isolated infrastructure. Record CPU, memory, pool pressure, lock waits, latency, queue age, bandwidth and recovery. Stop on incorrect business effects or tenant leakage. No production stress traffic or automated browser journeys.
