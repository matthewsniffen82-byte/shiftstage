import assert from "node:assert/strict";
import { readFile } from "./helpers/dashboard-test-fs-promises.mjs";
import test from "node:test";

const [baseMigration, firstTapMigration, lifecycleMigration, restoreMigration, privateRosterMigration, service, dancerRoute, venueRoute, checkInRoute, deals, dashboard, dancerPanel, venuePanel] = await Promise.all([
  readFile(new URL("../supabase/migrations/202608050001_dancer_venue_affiliations.sql", import.meta.url), "utf8"),
  readFile(new URL("../supabase/migrations/202608110002_dressing_room_nfc_checkins.sql", import.meta.url), "utf8"),
  readFile(new URL("../supabase/migrations/202608110005_nfc_shift_lifecycle.sql", import.meta.url), "utf8"),
  readFile(new URL("../supabase/migrations/202608090001_restore_public_dancer_media.sql", import.meta.url), "utf8"),
  readFile(new URL("../supabase/migrations/202608240003_private_venue_roster_management.sql", import.meta.url), "utf8"),
  readFile(new URL("../src/lib/dancr/venue-affiliations.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/dancer/venue-verification/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/venue/dancer-verifications/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/dancer/shifts/check-in/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../src/lib/dancr/deals.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/dashboard/DashboardClient.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/dashboard/DancerNfcPanel.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/dashboard/VenueNfcTagPanel.tsx", import.meta.url), "utf8"),
]);

test("the dressing-room transaction creates or restores the active venue affiliation", () => {
  assert.match(firstTapMigration, /insert into public\.venue_dancer_affiliations/);
  assert.match(firstTapMigration, /on conflict \(venue_id, dancer_id\) do update/);
  assert.match(firstTapMigration, /status = 'active'/);
  assert.match(firstTapMigration, /revoked_at = null/);
  assert.match(firstTapMigration, /'method', 'dressing_room_nfc'/);
  assert.match(firstTapMigration, /owner\.role = 'venue'/);
  assert.match(firstTapMigration, /owner\.account_state = 'active'/);
});

test("manager QR approval endpoints are retired but both sides retain roster removal", () => {
  assert.match(dancerRoute, /code: "dressing_room_nfc_required"/);
  assert.match(dancerRoute, /}, 410\)/);
  assert.doesNotMatch(dancerRoute, /QRCode\.toDataURL|issueDancerVenueVerification/);
  assert.match(venueRoute, /code: "dressing_room_nfc_required"/);
  assert.match(venueRoute, /}, 410\)/);
  assert.doesNotMatch(venueRoute, /approveDancerVenueVerification/);
  assert.match(dancerRoute, /revokeDancerVenueAffiliation/);
  assert.match(venueRoute, /revokeDancerVenueAffiliation/);
});

test("private venue workspaces can view and remove existing roster affiliations before publication", () => {
  const managedVenue = service.match(/async function requireManagedVenue[\s\S]*?(?=\nconst AFFILIATION_COLUMNS)/)?.[0] || "";
  assert.match(managedVenue, /requireVenueAccess\(client, managerUserId, "view_roster"\)/);
  assert.doesNotMatch(managedVenue, /data\.is_active === false/);
  assert.match(venueRoute, /requireVenueAccess\(admin, user\.id, "manage_roster"\)/);
  assert.match(venuePanel, /Remove access/);
  assert.match(privateRosterMigration, /venue_team_members as member/);
  assert.match(privateRosterMigration, /member\.role = 'manager'/);
  assert.match(privateRosterMigration, /account\.account_state = 'active'/);
  assert.doesNotMatch(privateRosterMigration, /member\.role = 'staff'/);
});

test("dancers see tap guidance while venues keep their approved roster", () => {
  assert.match(dashboard, /<DancerNfcPanel\b[^>]*initialAffiliations=\{affiliations\}/);
  assert.match(dashboard, /<DancerShiftManager\b/);
  assert.match(dashboard, /<VenueNfcTagPanel/);
  assert.doesNotMatch(dashboard, /DancerVenueVerificationPanel|VenueDancerVerificationPanel/);
  assert.doesNotMatch(dashboard, /clearVenueVerificationQuery|parseVenueVerificationToken|formatVerificationExpiry|formatVerificationDate/);
  assert.doesNotMatch(dashboard, /requestDancerVenueVerificationJson|requestVenueDancerVerificationsJson/);
  assert.match(dancerPanel, /Your first tap will request access and send pending media to the club for review/);
  assert.match(dancerPanel, /Working Now lasts <strong>6 hours<\/strong>/);
  assert.match(dancerPanel, /at the same club <strong>12 hours after your original tap<\/strong>, even if you check out early/);
  assert.match(dancerPanel, /<li><strong>Switching clubs\?<\/strong> Check out of your current club,[^<]*unless that club has its own cooldown/);
  assert.match(venuePanel, /Dancer roster/);
  assert.doesNotMatch(venuePanel, /MyDancr supplies these tap-to-use stickers|Installation only/);
});

test("venue roster cards prefer full approved main photos and retain responsive avatar fallbacks", () => {
  assert.match(service, /responsivePublicImage\(client, DANCER_PHOTO_BUCKET, dancer\?\.avatar_storage_path, \{ preview: true \}\)/);
  assert.match(service, /avatarUrl: avatar\?\.imageUrl \|\| null/);
  assert.match(service, /avatarSrcSet: avatar\?\.imageSrcSet \|\| null/);
  assert.match(service, /venueRosterPhotoSources\(client, String\(venue.id\), activeDancers/);
  assert.match(service, /mainPhotoUrl: mainPhotos\.get\(String\(row\.dancer!\.id\)\)\?\.url \|\| null/);
  assert.match(venuePanel, /dancer\?\.mainPhotoUrl \|\| dancer\?\.avatarUrl/);
  assert.match(venuePanel, /sizes="\(max-width: 620px\) 30vw, 320px"/);
});

test("active affiliation remains required for NFC activation and attributed deals", () => {
  assert.match(baseMigration, /enforce_verified_venue_affiliation_for_checkin/);
  assert.match(baseMigration, /affiliation\.status = 'active'/);
  assert.match(lifecycleMigration, /create or replace function public\.activate_dancer_shift_from_nfc/);
  assert.match(lifecycleMigration, /affiliation\.status = 'active'/);
  assert.match(lifecycleMigration, /An active venue affiliation is required/);
  assert.match(deals, /dancerHasActiveVenueAffiliation/);
  assert.match(checkInRoute, /code: "nfc_tap_required"/);
});

test("revocation remains audited and ends matching live shifts", () => {
  assert.match(baseMigration, /venue_dancer_affiliation_events/);
  assert.match(baseMigration, /checked_out_at = v_now/);
  assert.match(service, /DANCER_VENUE_AFFILIATION_REVOKED/);
  const restoredRevocation = restoreMigration.match(/create or replace function public\.revoke_dancer_venue_affiliation[\s\S]*?\n\$\$;/)?.[0] || "";
  assert.doesNotMatch(restoredRevocation, /is_public = false/);
  assert.match(restoredRevocation, /'profileDeactivated', false/);
});
