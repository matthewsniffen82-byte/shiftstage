# Local recovery rehearsal, December 15, 2026

This rehearsal used synthetic data in two disposable PGlite instances. It covered the delivery queue introduced by migration `20261216064643_reliable_site_notifications.sql` on the working tree based on `84eb6e81570c3f8b9ec789295e2cd4f21aab6eac`. The migration SHA-256 was `8bc73adb9bf38d45e251680adc311686245e05871b4036e2ffc1853d31f40a7c`.

Run `node scripts/rehearse-local-recovery.mjs` to repeat the check. The script dumps a local PostgreSQL data directory, closes the original database, restores the dump into a new instance and compares column definitions, indexes, triggers, queue rows and the media manifest. It checks a separate copy of the synthetic media against the restored SHA-256 digests.

| Check | Result |
| --- | --- |
| Migration integrity | 381 files checked. Historical ledger preserved. |
| Local schema comparison | All fixture columns, indexes and triggers matched. |
| Delivery queue | All three jobs restored and claimable. |
| Media | Two of two matched. Both the corruption and missing-object checks detected the change. |
| Restore through verification | 250 ms on this run, excluding backup creation. |

The isolated schema replay plan was prepared separately from the application baseline. This exercise used no production backup or production media. It does not establish recovery time for the full Supabase project, authentication service or object storage.
