# MyDancr release process

Work on a feature or fix branch based on dev. Open a PR to dev. Check its exact deployment after merge. In GitHub Actions on main, run **Promote to staging** with the confirmation word `promote`. This validates the dev push, fast-forwards staging and checks the deployment and both health endpoints. Record the full tested SHA and the manual home, sign-in and role dashboard checks using synthetic accounts.

Run **Promote to production** from main with `promote` and the full SHA you manually tested. This rechecks staging and records the **Staging verified** commit status on that revision. It opens or updates a staging → main PR. Matt and Edward review that candidate. A new staging SHA requires fresh evidence and approval. After merging, verify the production project's deployment and that /api/health reports the actual main merge SHA. Use merge commits to retain ancestry. Synchronize main back to dev and staging after hotfixes and bootstrap.

Branch protection, token permissions and first deployment are in [Environment setup](ENVIRONMENTS.md). Record release evidence in the [go-live log](v1.0-golive-log.md).

## 1. Classify every change

| Type | Definition | Path | Target time |
|---|---|---|---|
| **P0 hotfix** | Site down, sign-in broken, data exposure, payment errors, legal or safety takedown | `hotfix/<slug>` from `main` → expedited PR to `main` → deploy → merge `main` back into `staging` and `dev` | Same day |
| **P1 fix** | A v1.0 feature broken for some users, with no workaround | `fix/<slug>` → PR to `dev` → Promote to staging → after staging passes, Promote to production | Within 1 week |
| **P2 fix** | Cosmetic or minor defect in v1.0 behaviour | Same path as P1, batched | Next scheduled release |
| **Enhancement** | Anything that is not v1.0 behaviour: new feature, screen, integration, table, setting, provider, or redesign | Backlog entry (§4) → Edward prioritizes → `feat/<slug>` → `dev` → staging → production | Per roadmap; items tagged `revenue-gated` wait for revenue |

A change is a fix only if it restores documented v1.0 behaviour. If in doubt, it is an enhancement.

## 2. Hotfix procedure

1. Open a hotfix entry in `docs/release/v1.0-golive-log.md` (or `docs/release/HOTFIXES.md` after launch week): symptom, start time, impact.
2. Branch from `main`; make the smallest change; run focused tests plus `node scripts/check-stability.mjs`.
3. Expedited PR to `main`; CI green; merge; verify the exact commit's Vercel production deployment and `/api/health` revision.
4. Tag a patch release (§3). Merge `main` into `staging` and into `dev` so the environments do not diverge.
5. If the fix needs SQL: additive migration only, staging first if time allows. Otherwise apply to production with Edward's explicit approval and back-port to staging and dev the same day.

The promote buttons are not required for a P0 hotfix, because the fix starts from `main`. They stay the path for everything else.

## 3. Versioning and tags

- Semantic versions: `MAJOR.MINOR.PATCH`.
  - PATCH = hotfix or fix release (`v1.0.1`).
  - MINOR = enhancement release (`v1.1.0`).
  - MAJOR = breaking change to users, data model, or contracts (`v2.0.0`).
- Tag format follows the repository precedent (`mydancr-baseline-2026-09-15`): `mydancr-v1.0.0`, `mydancr-v1.0.1`, `mydancr-v1.1.0`. Release candidates: `mydancr-v1.1.0-rc1`.
- Annotated tags only, on the exact commit deployed to production. Never move or delete a pushed tag.
- `package.json` `version` is currently `1.0.0`. Bump it in the release PR so it matches the tag.
- Each release gets a GitHub Release with the change list, migration list, and env-var name changes (names only).
- Release cadence after launch week: **ASSUMPTION** every two weeks, or on demand for hotfixes. Edward confirms when it matters.
