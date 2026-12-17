# MyDancr production integrity follow-up

## User-visible behavior and regression evidence

| Area | Implemented behavior | Main evidence in tests |
| --- | --- | --- |
| Discovery and saved clubs | Resolve explicit identifiers before names. Reject ambiguous name matches. Retain club follows across directory loading. | production-integrity, customer-saved-persistence, guest-venue-follow-session |
| Public and dashboard profiles | Follow and notification state uses dancer IDs. The selected profile slug travels with shared links and photo links. Late follow responses cannot change another open profile's count. | follower-count-confirmation, profile-media-sharing, dancer-profile-sharing-reliability |
| Attendance | Check active NFC presence, eligible public dancer and listed club on the server. Scope attendance to the shift. Discard superseded reads and block concurrent writes to the same shift. Refresh a renewed session through the existing guarded session update. | embedded-going, production-integrity, customer-profile-viewer, internal-full-profile |
| VIP and staff media | A shared private media reader checks the current identity before and after fetching. Token renewal for the same account, role and venue allows one retry. Switching accounts or clubs discards the result. | vip-photo-loading, internal-roster-client |
| Staff operations | Track the last successful roster and request refresh separately. Show a stale status during a prolonged outage and clear it on recovery. | internal-roster-client |
| Daily reporting | Public, VIP and dancer reporting use midnight in the dancer's profile market. Unrecognized markets fall back to Las Vegas. A new supported market must have a time zone mapping. | production-integrity, schedule-timezones, public-directory-shift-window |
| VIP requests | Count all pending requests separately from the next future pending visit. | vip-dashboard, vip-api |
| Saved items and deals | Read ordered pages, advance by the actual row count, and batch identifier lists. Reject failed reads and premature empty pages. Single and multi-venue readers expose the same eligible deals, including after the twentieth row. | customer-follow-read-model, club-deal-review-eligibility, production-integrity |
| Account and support | Bound JSON body reads as well as the initial fetch. Require confirmation for the expected account and state. Preserve failed replies and subsequent edits. | production-integrity, admin-support-session, account-recovery |
| Billing | Retrieve current Stripe state, compare replacement creation times and guard updates by stored subscription ID, version and status. Retry write conflicts up to three attempts. A tied creation time between competing active subscriptions requires reconciliation. | production-integrity, stripe-subscription-cancellations, stripe-webhook-delivery |
| Controls and maintenance | Use named button groups and pressed state for discovery filters. Remove the retired shift panel, duplicate moderation queue and unused helpers. Exercise active moderation and shift handling. Keep the QR decoder in development dependencies. | home-now-up-next, admin-media-grid-component, dancer-shift-dates, table-qr-branding |

The deployment stability checks now include the integrity, dancer shift authorization and ranking regressions. The generated homepage is built from the live shell modules. Edit those modules and run `node scripts/generate-live-shell.mjs` to update it.

## Database replay

Run `node scripts/rehearse-application-schema.mjs --verify-snapshot` from the repository root. The script creates an in-memory PGlite database, checks the baseline and forward history manifest, creates minimal managed-schema stand-ins and applies the application baseline plus 198 forward migrations. It accepts no database connection string. Omit the snapshot flag to print a fresh local comparison after intentional schema changes.

The captured public catalog had 191 tables and views, 421 routines, 368 foreign keys and 325 policies. The replay matched these counts and two aggregate fingerprints from read-only deployed metadata. One covers table, column, underlying type and nullability. The other covers the unordered collection of routine bodies after whitespace normalization. These are drift checks. They cannot establish equivalence of signatures, grants, policy expressions, trigger bindings, indexes or managed service behavior.

No production migration, customer-data restore or storage restore was performed. Keep the managed recovery rehearsal open until a disposable managed environment can verify backup restoration, authentication, representative tenant permissions and stored objects. Do not mark a full recovery drill complete from this script.

## Release and follow-up

- Public TV routes redirect to the homepage player. The canonical navigation, homepage TV recovery and video autoplay tests cover that destination. Thirty test files still read the legacy TV client. Retain it until its remaining behavioral assertions are mapped to live equivalents. Passing a legacy source assertion alone provides no evidence about the homepage player.
- Offset pagination uses stable ordering, but separate reads can see different committed data. A simultaneous insertion and deletion can leave the count unchanged. Validate high-churn saved lists before considering a snapshot RPC.
- Billing tests simulate Stripe responses and write conflicts. Verify provider retries, same-second replacements and cancellation delivery with isolated test-mode events before a billing rollout.
- The targeted checks exercise functions, components, API handlers, in-memory databases and source contracts. They do not establish real-device rendering, sustained capacity, provider availability or disaster recovery time. No automated browser journeys were run.
