# MyDancr v1.0 scope freeze

The published annotated tag `mydancr-v1.0.0-rc1` freezes the product at `d28b0649431074137154dc9980eeda208d114f81`. The public production health response and origin/main matched this commit on November 16, 2026. Environment, release-process and monitoring work in the approved go-live pack is permitted.

Features that exist in code but are **disabled by configuration** stay disabled in v1.0 unless Edward decides otherwise:

- Dancer payouts (`PAYOUTS_ENABLED`; the README says it defaults to `false`).
- NATS sales-agent commission settlement (`COMMISSION_SETTLEMENT_PROVIDER` kept at `mydancr`).
- `NFC_BROWSER_ACCOUNT_TEST_BYPASS` must be **empty** in production.

## 3. Freeze rule

From the freeze tag until v1.0.0 is live:

1. **No new features, screens, flows, integrations, tables, or settings.**
2. Anything new is written up with the backlog template in `05-POST-LAUNCH.md` and goes to `docs/backlog/ENHANCEMENTS.md`. It ships later as a normal development release through dev → staging → production.
3. Only the change types in §4 may merge during the freeze.
4. Every change made during the freeze names the pack item it closes (for example `02 §3`) in the commit message.

## 4. Allowed during the freeze

| Allowed | Example |
|---|---|
| Environment and deployment configuration | New Vercel projects, Supabase projects, env-var names (values entered by Matt), branch protection |
| The standing SDLC in `02` | `dev` and `staging` branches, promote-button workflows, `AGENTS.md` update Edward approves |
| Monitoring and cost visibility in `03` | Uptime checks, status page, billing alerts |
| Fixes required to stand up those environments | A broken staging build, a missing CI trigger |
| Documentation | Go-live log, env-matrix (names only), process docs |

## 5. Not allowed

New product features, refactors without a defect, dependency upgrades not required by a security advisory, schema changes not required to stand up staging/dev, new demo or seed data in production, and design restyling. The finalize / release-gate checklist from the previous pack is treated as already done and is not re-opened here.
