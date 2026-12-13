# Environment matrix

Matt sets provider values privately. P, S and D mean separate production, staging and development values. A dash means unset. The equals sign means shared non-secret configuration. Preserve the current production configuration until the approved cutover.

| Variable | Prod | Staging | Dev | Notes |
|---|---|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | `https://www.mydancr.com` | `https://<staging-slug>.vercel.app` | `https://<dev-slug>.vercel.app` locally `http://localhost:3000` | Non-secret once slugs exist; do not publish the slugs |
| `DANCR_SITE_LOCK_ENABLED` | `false` **at go-live only** | unset (locked) | unset (locked); `false` is allowed only on localhost | See `04` |
| `DANCR_SITE_LOCK_SECRET` | P | S | D | Server-only |
| `NEXT_PUBLIC_SUPABASE_URL` | P | S | D | Public |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | P | S | D | Publishable key only |
| `SUPABASE_SERVICE_ROLE_KEY` | P | S | D | Server-only |
| `DANCR_ADMIN_SEED_KEY`, `DANCR_MEDIA_IMPORT_KEY`, `DANCR_ADMIN_SIGNUP_CODE` | P | S | D | Server-only |
| `CRON_SECRET` | P | S | D | Independent high-entropy value per environment |
| `DANCR_ACCOUNT_RECOVERY_SECRET`, `DANCR_PUBLIC_RATE_LIMIT_SECRET`, `DMCA_RATE_LIMIT_SALT`, `VENUE_CLAIM_CODE_SECRET`, `DANCER_VENUE_VERIFICATION_SECRET`, `DANCR_IP_HASH_SECRET` | P | S | D | Independent value each |
| `NFC_BROWSER_ACCOUNT_TEST_BYPASS` | **— (must be empty)** | optional, time-boxed | optional | Test-only |
| `ONDATO_CLIENT_ID`, `ONDATO_CLIENT_SECRET`, `ONDATO_APPLICATION_ID`, `ONDATO_SETUP_ID`, `ONDATO_WEBHOOK_SECRET` | Live project | Ondato **testing** project | testing project | |
| `ONDATO_ENVIRONMENT` | `live` at go-live if Edward confirms | testing-project IDs only | unset (disabled) unless testing | |
| `OPENAI_API_KEY` | P | S (separate key) | D | Server-only; never `NEXT_PUBLIC_` |
| `DANCR_VIDEO_MODERATION_MODE` | `ai` | `ai` | `ai` or `demo_auto_approve` (local only) | Code forces `ai` in production |
| `DANCR_SEXUAL_REVIEW_THRESHOLD`, `DANCR_SEXUAL_REJECT_THRESHOLD`, `DANCR_VIOLENCE_REJECT_THRESHOLD`, `DANCR_SELF_HARM_REJECT_THRESHOLD`, `DANCR_MINOR_REJECT_THRESHOLD` | = | = | = | Keep identical so staging reflects production |
| `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Live keys | **Test-mode** keys | Test-mode keys | |
| `STRIPE_WEBHOOK_SECRET` | Live endpoint `https://www.mydancr.com/api/stripe/webhook` | Test-mode endpoint on the staging URL | Stripe CLI forward | Separate endpoint per environment |
| `STRIPE_DANCER_MONTHLY_PRICE_ID` | Live price | Test price | Test price | |
| `PAYOUTS_ENABLED` | `false` unless Edward decides | `false` | `false` | Hard stop for real money movement |
| `PAYOUT_PROVIDER`, `EARNINGS_HOLD_DAYS`, `MINIMUM_PAYOUT_AMOUNT`, `PAYOUT_MODE` | = | = | = | |
| `COMMISSION_SETTLEMENT_PROVIDER` | `mydancr` | `mydancr` | `mydancr` | |
| `NATS_*` | — unless live | — | — | |
| `WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY`, `WEB_PUSH_VAPID_SUBJECT` | P pair | **Separate** pair | separate pair | Never reuse the production pair |
| `NEXT_PUBLIC_ONESIGNAL_APP_ID`, `ONESIGNAL_REST_API_KEY`, `ONESIGNAL_SMS_FROM` | P if used | — or test app | — | Keep SMS off in staging |
| `RESEND_API_KEY` | P | S (separate, restricted) | — | Do not email real people from staging or dev |
| `EMAIL_FROM`, `ACCOUNT_RECOVERY_SUPPORT_EMAIL` | Production addresses | Staging-labelled sender | — | |
| `ZOHO_MAIL_*` | P | **— (never)** | — | Mailbox retention can delete mail |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | P (HTTP-referrer restricted to `www.mydancr.com`) | S (restricted to the staging slug host) | D | Public key; restrict by referrer |
| `LAYOUT_REVIEW_POPULATE`, `LAYOUT_REVIEW_SYNC_DEALS`, `LAYOUT_REVIEW_SYNC_SCHEDULES`, `DEMO_UPCOMING_SYNC` | **— at and after go-live** | — | — | These can write demo data on build |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | — | Vercel-managed if needed | Vercel-managed if needed | |

## Additional or wildcard names

- `DANCR_VIP_SETUP_SECRET`
- `NATS_AFFILIATE_PORTAL_URL`
- `NATS_API_KEY`
- `NATS_API_USERNAME`
- `NATS_BASE_URL`
- `NODE_ENV`
- `VERCEL_ENV`
- `VERCEL_GIT_COMMIT_SHA`
- `VERCEL_REGION`
- `VERCEL_URL`
- `ZOHO_MAIL_ACCOUNT_ID`
- `ZOHO_MAIL_ADDRESS`
- `ZOHO_MAIL_CLIENT_ID`
- `ZOHO_MAIL_CLIENT_SECRET`
- `ZOHO_MAIL_REFRESH_TOKEN`
