# Operations monitoring

Status service and paid recovery decisions deferred on November 16. Use the existing production health and admin views in the meantime. Matt owns provider configuration and records actual alert recipients and delivery checks privately.

### 1.1 Live health URLs (no login)

These two routes bypass the pre-launch site lock (`src/lib/security/site-lock.ts`) and already return JSON:

- `https://www.mydancr.com/api/health` — `{ ok, service, time, revision }`. The `revision` is the git SHA currently served.
- `https://www.mydancr.com/api/health/supabase` — `{ ok, service }` for the database and Auth health probe.

`GET /api/health/ondato` exists but is a protected operator probe, not a public dashboard.

After go-live, the same paths on www remain the production health URLs. Dev and staging have the same paths on their anonymous `*.vercel.app` hosts; those stay protected and are not listed on a public status page.

### 1.2 Signed-in operational views (already in the product and dashboards)

| What | Where | Who can open it |
|---|---|---|
| In-app Monitoring / Platform health panel | `https://www.mydancr.com/admin` (Monitoring panel; data from `GET /api/admin/monitoring`) | Edward or Matt, signed in as a platform admin |
| Vercel Observability, logs, and deployments | Vercel team dashboard for the production project (docs refer to `vercel.com/ai-movie-jobs/shiftstage`; Matt confirms) | Matt (deploying seat). Edward can use a **free Viewer seat** on Pro ([Vercel Pro plan](https://vercel.com/docs/plans/pro-plan)) |
| Supabase Reports (CPU, connections, disk, Auth, Storage) | Production project's Reports in the Supabase dashboard | Matt; Edward if added to the org |
| Stripe webhooks and payments | Stripe dashboard | Matt |
| Email delivery | Resend dashboard | Matt |

These are the detailed views. They are not a single public URL.

### 1.3 Recommended bookmark: a status page URL

Matt creates a free uptime monitor that polls the two production health URLs every 5 minutes and publishes a status page. Edward bookmarks that page.

Recommended starting point: **UptimeRobot Free** ([official pricing](https://uptimerobot.com/pricing/)) — $0/month, 50 monitors, 5-minute interval, basic status pages, no credit card. Alternative: Better Stack's free tier, which also includes a status page ([Better Stack pricing](https://betterstack.com/pricing)).

Setup (Matt):

1. Create an account on the chosen service.
2. Add two HTTP(S) monitors:
   - `https://www.mydancr.com/api/health` — keyword or JSON check that `ok` is true.
   - `https://www.mydancr.com/api/health/supabase` — same.
3. Alert Edward and Matt by email (SMS if the free plan allows; otherwise email only).
4. Turn on a status page and give Edward the URL. A vendor-hosted URL (for example an UptimeRobot status-page link) is enough for v1.0. Do not put this page on a guessable mydancr.com hostname until Edward asks for it after launch.
5. Record the status-page URL in the go-live log and send it to Edward.

Do not monitor the anonymous dev/staging URLs on a **public** status page.

Optional later (not required for v1.0): Vercel Web Analytics on production. On Pro this is usage-based at **$0.03 per 1,000 events**, with no included events ([Vercel pricing docs](https://vercel.com/docs/pricing)). Enable only if Edward wants it.

### 1.4 Spend alerts (advance notice)

Matt turns on billing alerts so a usage spike is visible before the invoice:

- Vercel: Spend Management (Pro enables notifications; default new-customer threshold is $200 per cycle per Vercel docs — set a lower threshold if Edward wants earlier notice).
- Supabase: organization spend cap / billing alerts in the dashboard.
- OpenAI: monthly budget and email alert on the API billing page. This matters because visual review uses a paid model (see §2.6).
- Google Cloud (Maps): budget alert on the billing account.
- Stripe, Resend, Ondato: check each dashboard for usage or invoice alerts.
