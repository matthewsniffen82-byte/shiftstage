# MyDancr monthly cost examples

These are the go-live pack’s dated planning assumptions from November 16, 2026, in US dollars. Matt has not supplied current invoices or an Ondato quote. Database topology, paid recovery and the external status service remain undecided.

## 2. Estimated monthly cost

All amounts are **USD, exclude tax**, and come from official public pages unless marked **UNVERIFIED**.

Two labeled example tiers are used because real usage is not available:

- **Launch example** — production plus the new dev and staging environments; light traffic in the first weeks; payouts remain off.
- **Growth example** — the same three environments, clearly higher (but still invented for illustration) traffic. Not a projection.

### 2.1 Vercel

Sources: [Vercel pricing](https://vercel.com/pricing), [Pro plan](https://vercel.com/docs/plans/pro-plan), [Pricing docs](https://vercel.com/docs/pricing), [Cron usage](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing).

| Item | Official price | Launch example | Growth example |
|---|---|---|---|
| Pro platform fee | $20/month, includes 1 deploying seat and $20 usage credit | $20. **ASSUMPTION:** the team is already on Pro, because production already runs per-minute crons (Hobby does not fit that pattern). Matt confirms. | $20 |
| Extra deploying seats | $20/month each. Viewer seats are free | $0 if only Matt deploys and Edward is a Viewer | $20 if a second deploying seat is added |
| On-demand usage after the $20 credit (Fluid CPU, memory, function invocations, data transfer) | Listed on the pricing page (for example function invocations start at $0.60 per 1M on Pro) | $0–40 after credit. Sixteen crons, including six every-minute jobs, add invocations, but invocation cost is small. CPU time is usage-dependent and **unverified**. | $60–180 after credit, if traffic and build minutes grow |
| Password Protection add-on | $20/month per project | $0 if Standard Deployment Protection is used (recommended). $40 if enabled on both non-prod projects | Same |
| Web Analytics | $0.03 per 1,000 events on Pro; no included events | $0 if left off | $15–30 if enabled at moderate event volume |
| Preview Deployment Suffix, Static IPs, and similar add-ons | $100+/month | $0 — not used | $0 unless later chosen |

**Launch example subtotal: about $20–60.** **Growth example subtotal: about $80–220.** Both exclude the optional $40 password add-on.

Dev and staging are additional projects on the same team. They do not add another platform fee; they share the usage credit and then on-demand usage.

### 2.2 Supabase

Sources: [Supabase pricing](https://supabase.com/pricing), [Compute usage](https://supabase.com/docs/guides/platform/manage-your-usage/compute), [PITR usage](https://supabase.com/docs/guides/platform/manage-your-usage/point-in-time-recovery).

| Item | Official price | Launch example | Growth example |
|---|---|---|---|
| Pro plan | From $25/month, includes $10 compute credits (covers one Micro) | $25. **Current plan unverified.** | $25 |
| Compute — Micro | ~$10/month per project ($0.01344/hour) | Three Micro projects (prod + staging + dev) = $30, minus $10 credit = $20 | Production raised to Small (~$15) + two Micro ($20) − $10 credit = $25 |
| 7-day PITR, production only | ~$100/month ($0.137/hour) per project | $0 until Edward approves, or $100 if enabled | $100 (recommended on production) |
| 14- or 28-day PITR | ~$200 or ~$400/month | Not assumed | Not assumed |
| Egress, disk, file storage over the Pro included amounts | Egress 250 GB then $0.09/GB; disk 8 GB then $0.125/GB; file storage 100 GB then $0.0213/GB | $0 assumed, usage **unverified** | $20–80 if media egress grows; **illustrative only** |
| Shared non-prod option | One fewer Micro (~$10 less) | Use only if Edward chooses it | Same |

**Launch example subtotal: about $45 without PITR, or about $145 with 7-day PITR.** **Growth example subtotal: about $70–130 without a storage spike, or about $170–230 with 7-day PITR.**

Team plan ($599/month list, from the pricing page) is not assumed.

### 2.3 Stripe

Source: [Stripe pricing](https://stripe.com/pricing).

No monthly platform fee on standard payments. US domestic online cards: **2.9% + $0.30** per successful transaction. International cards add 1.5%. Manual card entry adds 0.5%. Currency conversion adds 1%.

`PAYOUTS_ENABLED` is currently false. If no charges are taken, Stripe spend is **$0**. If charges are taken, budget the official percentage of gross volume plus the per-charge fee, not a flat monthly number.

Illustrative only (US domestic cards, no international or conversion):

- $1,000 successful charge volume, ~30 charges: about $29 + $9 = $38.
- $10,000 volume, ~200 charges: about $290 + $60 = $350.

These rows are **not** included in the platform subtotals below, because volume is unknown and payouts are off.

### 2.4 Resend

Source: [Resend pricing](https://resend.com/pricing).

| Plan | Price | Included |
|---|---|---|
| Free | $0/month | 3,000 emails/month, 100/day cap |
| Pro | $20/month | 50,000 emails; overage $0.90 per 1,000 |
| Pro | $35/month | 100,000 emails |
| Scale | from $90/month | 100,000+ |

**Launch example: $0** (stay on Free if volume stays under 3,000/month and 100/day). **Growth example: $20** if volume crosses the Free cap. Current plan and current volume are **unverified**.

### 2.5 Ondato (age verification)

**UNVERIFIED. No official public price list was found on ondato.com on 16 Nov 2026.** Pricing is quoted by Ondato, typically per completed verification, and may be in EUR. Do not treat any third-party blog figure as official.

Budget line for planning: **quote required**. Ask Matt to request a current quote and monthly minimum, if any, and record it here when it arrives. Until then, Ondato is excluded from the numeric totals.

### 2.6 OpenAI

Sources: [OpenAI pricing](https://developers.openai.com/api/docs/pricing), [Moderation guide](https://developers.openai.com/api/docs/guides/moderation), [Help Center: Moderation endpoint is free](https://help.openai.com/en/articles/4936833-is-the-moderation-endpoint-free-to-use).

The app uses more than the free Moderation API (verified in the repo on 16 Nov 2026):

| Use in the repo | Model | Official price |
|---|---|---|
| Image, frame, and text moderation | `omni-moderation-latest` (`DANCR_IMAGE_MODERATION_MODEL`) | **Free** for API users; does not count toward monthly usage limits. Rate-limited by tier. |
| Video audio transcription | `gpt-transcribe` | **$0.0045 per minute** |
| Visual review / branding / identity / photo policy | `gpt-6-astra` (`MEDIA_VISUAL_MODEL` in `src/lib/dancr/media-visual-provider.ts`) | **$10.00 input / $50.00 output per 1M tokens** (short context), per the official pricing page |

The free Moderation API will not be the cost driver. `gpt-6-astra` can be. Real token and transcription volume is **unknown**, so the rows below are labeled examples only.

| Example volume | Estimated cost |
|---|---|
| Transcription: 100 minutes / month | $0.45 |
| Transcription: 1,000 minutes / month | $4.50 |
| `gpt-6-astra`: 1M input + 0.1M output tokens | $10 + $5 = $15 |
| `gpt-6-astra`: 10M input + 1M output tokens | $100 + $50 = $150 |

**Launch example: $0–25**, assuming little visual-review traffic in the first weeks. **Growth example: $25–200+**, depending almost entirely on `gpt-6-astra` volume. Set an OpenAI billing limit before go-live. These are not measurements.

### 2.7 Google Maps Platform

Sources: [Pricing overview](https://developers.google.com/maps/billing-and-pricing/overview) (updated 11 Nov 2026), [Core services price list](https://developers.google.com/maps/billing-and-pricing/pricing).

The former $200 monthly credit was replaced on 1 March 2025 by a free monthly cap **per SKU**: 10,000 events for Essentials, 5,000 for Pro, 1,000 for Enterprise (Map Tiles Essentials: 100,000). Dynamic Maps (Essentials) is then **$7.00 per 1,000** map loads in the first paid band (10,001–100,000).

The app exposes `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`. Exact SKUs triggered in the UI were not fully inventoried for this pack; Dynamic Maps (map loads) is the planning assumption and should be confirmed in Google Cloud billing.

| Example volume | Estimated cost |
|---|---|
| At or under 10,000 Dynamic Maps loads / month | $0 |
| 20,000 loads | 10,000 paid × $7 / 1,000 = $70 |
| 50,000 loads | 40,000 paid × $7 / 1,000 = $280 |

**Launch example: $0** if loads stay under the free cap. **Growth example: $70–280** at the volumes above. Other SKUs (Places, Routes) would add to this if they are used. Current usage is **unverified**.

### 2.8 Monitoring

UptimeRobot Free or Better Stack Free: **$0/month** for a 5-minute poll and a basic status page. A paid UptimeRobot Solo plan starts at **$13/month** billed monthly ($12/month billed annually) if Edward later wants 60-second checks ([UptimeRobot pricing](https://uptimerobot.com/pricing/)).

**Launch and growth examples use $0.**

## 3. Combined example range (platform only)

These totals **exclude** Stripe (percentage of unknown volume), Ondato (quote required), tax, and any usage spike above the stated assumptions.

| | Launch example | Growth example |
|---|---|---|
| Vercel | $20–60 | $80–220 |
| Supabase (no PITR) | $45 | $70–130 |
| Supabase 7-day PITR (optional, recommended) | $0 or $100 | $100 |
| Resend | $0 | $20 |
| OpenAI (illustrative) | $0–25 | $25–200 |
| Google Maps (illustrative) | $0 | $70–280 |
| Monitoring | $0 | $0 |
| **Range without PITR** | **about $65–130 / month** | **about $265–850 / month** |
| **Range with 7-day PITR** | **about $165–230 / month** | **about $365–950 / month** |

The growth range is wide because Maps loads and `gpt-6-astra` visual review are the two biggest unknowns. They, not the Vercel platform fee, are what can move the bill quickly. That is why the spend alerts in §1.4 matter.

## 4. What is unverified

- Current Vercel plan, seat count, and current monthly usage.
- Current Supabase plan, production compute size, region, disk/storage/egress usage, and whether PITR is already on.
- Current Resend plan and email volume.
- Ondato contract price and monthly minimum.
- OpenAI token and transcription volume, and whether a billing limit is already set.
- Google Maps SKUs actually billed and current map-load volume.
- Whether Web Analytics, Password Protection, or OneSignal SMS (if enabled) are already incurring charges.
- Whether production already has billing alerts configured.

Matt can replace the example tiers with last-30-day invoice figures from each dashboard. Until that happens, treat the ranges as planning numbers only.
