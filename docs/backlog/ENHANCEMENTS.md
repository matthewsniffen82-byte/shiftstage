# MyDancr enhancement backlog

- Edward owns priority. Items tagged `revenue-gated` wait for revenue.

### Backlog item template

```markdown
### ENH-<number>: <short title>
- **Requested by / date:**
- **Type:** Enhancement | P1 fix | P2 fix
- **Problem / opportunity:** (one or two sentences, user's point of view)
- **Proposed change:**
- **Users affected:** customer | dancer | venue owner/manager/staff | content approval | platform admin
- **Acceptance criteria:**
  - [ ] …
- **Data/schema impact:** none | additive migration | other (describe)
- **New env vars / providers (names only):**
- **Legal/brand review needed:** yes/no (why)
- **Estimate:** S / M / L
- **Priority:** Now | Next | Later | revenue-gated
- **Status:** Proposed | Approved | In progress | On staging | Released in <version>
```

### Seed items already identified (not part of v1.0)

- ENH: Dedicated `mydancr-dev` Supabase project, if the shared non-prod option was chosen at setup (`02` §6)
- ENH: Periodic Storage-object backup/export (`02` §9)
- ENH: Custom status-page hostname, if Edward wants one after launch (`03`)
- ENH: Vercel Web Analytics / Speed Insights, if not enabled at launch (`03`)
