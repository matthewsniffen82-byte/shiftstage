import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [baseMigration, nfcCheckInMigration, submissionGateMigration, activationMigration, adminMigration, service, tapRoute, redemptionAttribution, tagRoute, adminRoute, client, account, dashboardRoute, dealCard, retiredDealQr] = await Promise.all([
  readFile(new URL("../supabase/migrations/202608090003_nfc_tap_experience.sql", import.meta.url), "utf8"),
  readFile(new URL("../supabase/migrations/202608110002_dressing_room_nfc_checkins.sql", import.meta.url), "utf8"),
  readFile(new URL("../supabase/migrations/202608140001_require_dancer_submission_before_nfc.sql", import.meta.url), "utf8"),
  readFile(new URL("../supabase/migrations/202608150006_align_nfc_activation_with_onboarding.sql", import.meta.url), "utf8"),
  readFile(new URL("../supabase/migrations/202608090005_admin_nfc_provisioning.sql", import.meta.url), "utf8"),
  readFile(new URL("../src/lib/dancr/nfc.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/nfc/[token]/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/lib/dancr/deal-redemption-attribution.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/venue/nfc-tags/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/admin/nfc-tags/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/nfc/[token]/NfcTapClient.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/account/AccountClient.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/api/dancer/dashboard/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/components/ClubDealCard.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/api/deals/redemptions/route.ts", import.meta.url), "utf8"),
]);
const tapStyles = await readFile(new URL("../app/nfc/[token]/nfc-tap.css", import.meta.url), "utf8");
const mediaLimits = await readFile(new URL("../src/lib/dancr/media-limits.ts", import.meta.url), "utf8");

test("NFC stickers retain only high-entropy digests and remain MyDancr-provisioned", () => {
  assert.match(baseMigration, /create table if not exists public\.nfc_tags/);
  assert.match(baseMigration, /token_digest text not null unique/);
  assert.doesNotMatch(baseMigration, /raw_token|token_plaintext/);
  assert.match(service, /randomBytes\(32\)\.toString\("base64url"\)/);
  assert.match(service, /createHash\("sha256"\)/);
  assert.match(adminMigration, /rotate_admin_venue_nfc_tag/);
  assert.match(adminRoute, /requireAdmin/);
  assert.match(tagRoute, /MyDancr supplies and programs dancer check-in tags/);
  assert.doesNotMatch(tagRoute, /setVenueNfcTagStatus/);
});

test("a dressing-room tap authorizes the venue and renews a current shift for no more than five hours", () => {
  assert.match(nfcCheckInMigration, /approve_dancer_venue_affiliation_from_nfc/);
  assert.match(nfcCheckInMigration, /insert into public\.venue_dancer_affiliations/);
  assert.match(nfcCheckInMigration, /on conflict \(venue_id, dancer_id\) do update/);
  assert.match(nfcCheckInMigration, /least\(v_shift\.ends_at, v_now \+ interval '5 hours'\)/);
  assert.match(nfcCheckInMigration, /checked_in_at = v_now/);
  assert.match(nfcCheckInMigration, /checked_out_at = null/);
  assert.match(nfcCheckInMigration, /location_status = 'club_confirmed'/);
  assert.match(nfcCheckInMigration, /venue_affiliation_id = v_affiliation\.id/);
  assert.match(nfcCheckInMigration, /checkin_latitude = null/);
  assert.match(nfcCheckInMigration, /drop function if exists public\.check_in_manager_approved_dancer_from_nfc/);
  assert.doesNotMatch(nfcCheckInMigration, /if found and v_shift\.checked_in_at is null/);
});

test("new and existing dancers use the same submitted-profile NFC flow without manager QR approval", () => {
  assert.match(service, /recordDancerTap/);
  assert.match(service, /finalize_pending_dancer_nfc_enrollment/);
  assert.doesNotMatch(service, /authorize_dancer_profile_from_nfc/);
  assert.match(submissionGateMigration, /require_submitted_dancer_profile_for_active_affiliation/);
  assert.match(submissionGateMigration, /v_profile_status not in \('pending_review', 'approved'\)/);
  assert.match(submissionGateMigration, /Submit your completed profile before using dressing-room NFC/);
  assert.match(tapRoute, /registerDancerFromNfc/);
  assert.doesNotMatch(tapRoute, /venue_dancer_affiliations/);
  assert.doesNotMatch(tapRoute, /manager must scan/i);
  assert.match(dashboardRoute, /finalizePendingDancerNfcEnrollment/);
  assert.match(account, /No club request has been sent yet/);
  assert.match(account, /Your profile stays private until verified and approved\./);
  assert.match(mediaLimits, /MIN_DANCER_ONBOARDING_PHOTOS = 3;/);
  assert.match(mediaLimits, /MIN_DANCER_ONBOARDING_VIDEOS = 1;/);
  assert.match(client, /className="nfc-primary"[^>]*onClick=\{submitTap\}[^>]*aria-busy=\{isSubmitting\}[^>]*disabled=\{isSubmitting \|\| \(state\.tag\.type === "dressing_room" && !visibility\)\}/);
  assert.doesNotMatch(account, /tap is saved through account creation|activates that venue automatically/);
  assert.match(client, /autoSubmittedRef/);
  assert.match(client, /void submitTap\(\)/);
  assert.match(client, /mode=signup&venue_nfc=/);
  assert.match(client, /return_to=/);
  assert.match(client, /enrollmentStatus === "completed"/);
  assert.match(client, /window\.location\.replace\("\/dashboard\/dancer\?nfc=complete"\)/);
});

test("NFC sticker discovery cancels stale reads when the landing page changes", () => {
  assert.match(client, /fetch\(`\/api\/nfc\/\$\{encodeURIComponent\(token\)\}`, \{[\s\S]*?signal: controller\.signal/);
  assert.equal((client.match(/if \(controller\.signal\.aborted\) return;/g) || []).length, 2);
  assert.match(client, /return \(\) => controller\.abort\(\);/);
  assert.doesNotMatch(client, /let cancelled = false;/);
});

test("NFC transactions prevent duplicate and stale phone-tap work", () => {
  assert.match(client, /const mountedRef = useRef\(false\);/);
  assert.match(client, /const tapAbortRef = useRef<AbortController \| null>\(null\);/);
  assert.match(client, /const tapInFlightRef = useRef\(false\);/);
  assert.match(client, /if \(!mountedRef\.current \|\| !state \|\| tapInFlightRef\.current\) return;/);
  assert.match(client, /fetch\(`\/api\/nfc\/\$\{encodeURIComponent\(token\)\}`, \{[\s\S]*?method: "POST"[\s\S]*?signal: controller\.signal/);
  assert.match(client, /fetch\("\/api\/dancer\/dashboard", \{[\s\S]*?signal: controller\.signal/);
  assert.match(client, /tapAbortRef\.current\?\.abort\(\);/);
  assert.match(client, /if \(!mountedRef\.current \|\| controller\.signal\.aborted\) return;/);
  assert.match(client, /if \(mountedRef\.current\) setIsSubmitting\(false\);/);
  assert.doesNotMatch(client, /\[isSubmitting, pendingIntent, selectedDealId, state, token\]/);
});

test("changing NFC route tokens cancels old transactions and resets the tap state", () => {
  assert.match(client, /const pendingIntent = useMemo\(\(\) => readPendingDealIntent\(token\), \[token\]\);/);
  assert.match(client, /useEffect\(\(\) => \{\s+tapAbortRef\.current\?\.abort\(\);[\s\S]*?autoSubmittedRef\.current = false;/);
  assert.match(client, /setStatus\("Reading club tag…"\);[\s\S]*?setPhase\("reading"\);/);
  assert.match(client, /setComplete\(false\);[\s\S]*?setVisibility\(""\);[\s\S]*?tapSessionRef.current = "";\s+\}, \[token\]\);/);
});

test("Step 3 eligibility matches the submitted onboarding requirements", () => {
  assert.match(activationMigration, /create or replace function public\.approve_dancer_venue_affiliation_from_nfc/);
  assert.match(activationMigration, /create or replace function public\.register_dancer_nfc_enrollment/);
  assert.match(activationMigration, /dancer\.status = 'pending_review'/);
  assert.match(activationMigration, /nullif\(trim\(dancer\.avatar_storage_path\), ''\) is not null/);
  assert.match(activationMigration, /photo\.review_status = 'approved'/);
  assert.doesNotMatch(activationMigration, /photo_review_status <> 'approved'/);
  assert.doesNotMatch(activationMigration, /photo\.review_status <> 'approved'/);
  assert.doesNotMatch(activationMigration, /video\.status in \('uploading', 'moderating', 'submitted'\)/);
});

test("dressing-room completion is reconciled before Done returns to the dashboard", () => {
  assert.match(client, /fetch\("\/api\/dancer\/dashboard", \{/);
  assert.match(client, /verification\.nfc\?\.profileAuthorization\?\.authorized === true/);
  assert.match(client, /setDancerActivationComplete\(completedDancerTap\)/);
  assert.match(client, /dancerActivationComplete \? "\/dashboard\/dancer\?nfc=complete"/);
});

test("failed NFC taps always provide a clear mobile escape route", () => {
  assert.match(client, /const exitHref = auth\.role === "dancer" \? "\/dashboard\/dancer" : "\/"/);
  assert.match(client, /<a className="nfc-exit"[\s\S]*?aria-label=\{exitLabel\}/);
  assert.match(client, /phase === "error" && !complete[\s\S]*?\{exitLabel\}/);
  assert.match(client, /phase === "error"[\s\S]*?"Try again"/);
  assert.match(client, /<p className="nfc-error" role="alert">\{error\}<\/p>/);
  assert.doesNotMatch(client, /stay at this sticker and try the tap again/);
  assert.match(client, /<header className="nfc-heading">\s*<a className="nfc-exit"[^>]*>\s*<svg[^>]*><path d="m12 5-7 7 7 7M5 12h14"/);
  assert.doesNotMatch(client, /className="nfc-exit"[^>]*data-close-control/);
});

test("NFC exits use native navigation so mobile browsers can leave immediately", () => {
  assert.doesNotMatch(client, /<Link className="nfc-exit"/);
  assert.match(client, /complete \? \([\s\S]*?<a[\s\S]*?className="nfc-secondary"[\s\S]*?>[\s\S]*?Done[\s\S]*?<\/a>/);
});

test("dressing-room authentication stays venue-aware and dancer-only", () => {
  assert.match(account, /fetch\(`\/api\/nfc\/\$\{encodeURIComponent\(venueNfcToken\)\}`/);
  assert.match(account, /fetch\(`\/api\/nfc\/\$\{encodeURIComponent\(venueNfcToken\)\}`, \{[\s\S]*?signal: controller\.signal/);
  assert.equal((account.match(/if \(controller\.signal\.aborted\) return;/g) || []).length, 2);
  assert.match(account, /return \(\) => controller\.abort\(\);/);
  assert.doesNotMatch(account, /let cancelled = false;/);
  assert.match(account, /Verified dancer check-in tap/);
  assert.match(account, /Connect to \{nfcVenueName\}/);
  assert.match(account, /Club affiliation activates automatically/);
  assert.match(account, /isNfcAuth \? \(\s*<div className="nfc-dancer-lock"/);
  assert.match(account, /Back to club tap/);
  assert.match(account, /router\.push\(safeReturnTo \|\| destination\)/);
});

test("the NFC confirmation lands once without recentering or horizontal overflow", () => {
  assert.match(tapStyles, /\.nfc-page\s*\{[^}]*align-content:start;\s*justify-items:center/);
  assert.match(tapStyles, /\.nfc-page\s*\{[^}]*overflow-anchor:none/);
  assert.doesNotMatch(tapStyles, /\.nfc-page\s*\{[^}]*place-content:center/);
  assert.match(tapStyles, /\.nfc-card\s*\{[^}]*max-width:100%[^}]*box-sizing:border-box/);
  assert.match(tapStyles, /\.nfc-card\s*\{[^}]*overflow-anchor:none/);
});

test("cashier NFC redirects to the venue while admission keeps signed source attribution", () => {
  assert.doesNotMatch(tapRoute, /completeCashierDealRedemption/);
  assert.match(tapRoute, /status: 410/);
  assert.match(redemptionAttribution, /verifyDancerDealAttributionToken/);
  assert.match(redemptionAttribution, /getVerifiedActiveCheckInAtVenue/);
  assert.match(client, /data\.tag\.type === "cashier"/);
  assert.match(retiredDealQr, /createAdmissionPass/);
});

test("Club Deal activation persists the pass and keeps instructions concise", () => {
  assert.match(dealCard, /Use Free Entry/);
  assert.match(dealCard, /Show your admission pass/);
  assert.match(dealCard, /window\.location\.assign\(`/);
  assert.match(dealCard, /const dialogContent = intentState === "ready" \?/);
  assert.match(dealCard, /Saved to your account\./);
  assert.match(dealCard, /Saved on this device\./);
});

test("Club Deal checkout uses the compact violet action and avoids success styling before redemption", () => {
  assert.match(dealCard, /className=\{`club-deal-checkout-action\$\{intentState === "ready" \? " is-ready" : ""\}`\}/);
  assert.match(dealCard, /\.club-deal-dialog \.club-deal-checkout-action \{[^}]*min-height:48px !important;[^}]*background:linear-gradient\(120deg,#7743cf,#6330bd\) !important;/);
  assert.match(dealCard, /@media \(hover:hover\) and \(pointer:fine\) \{\s*\.club-deal-dialog \.club-deal-checkout-action:hover:not\(:disabled\)/);
  assert.match(dealCard, /\.club-deal-dialog \.club-deal-checkout-action \{[^}]*-webkit-appearance:none; appearance:none;/);
  assert.doesNotMatch(dealCard, /Ready at Cashier ✓|#087443/);
  assert.match(dealCard, /\.club-deal-primary-dock \{ position:static;[^}]*width:100%;[^}]*margin-top:auto;/);
});

test("NFC activity remains auditable without exposing reusable tokens", () => {
  assert.match(baseMigration, /create table if not exists public\.nfc_tap_events/);
  assert.match(baseMigration, /device_fingerprint text/);
  assert.match(nfcCheckInMigration, /tap_count = tap_count \+ 1/);
  assert.match(nfcCheckInMigration, /'method', 'dressing_room_nfc'/);
});
