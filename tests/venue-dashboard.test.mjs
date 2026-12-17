import assert from "node:assert/strict";
import { readFile } from "./helpers/dashboard-test-fs-promises.mjs";
import test from "node:test";

const [accountClient, authRoute, dashboardPage, dashboard, dashboardSession, venueDealRoute, nfcTagRoute, nfcPanel, nfcService, adminNfcRoute, adminNfcPanel, nfcProvisioningMigration, retiredVenueQr, retiredDealQr, venueDashboardRoute, liveApp] = await Promise.all([
  readFile(new URL("../app/account/AccountClient.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/api/auth/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/dashboard/venue/page.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/dashboard/DashboardClient.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/dashboard/dashboard-session.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/venue/deal/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/venue/nfc-tags/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/dashboard/VenueNfcTagPanel.tsx", import.meta.url), "utf8"),
  readFile(new URL("../src/lib/dancr/nfc.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/admin/nfc-tags/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/admin/AdminNfcInventoryPanel.tsx", import.meta.url), "utf8"),
  readFile(new URL("../supabase/migrations/202608090005_admin_nfc_provisioning.sql", import.meta.url), "utf8"),
  readFile(new URL("../app/api/venue/qr-code/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/venue/deal/qr/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/venue/dashboard/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../outputs/index.html", import.meta.url), "utf8"),
]);

test("venue signup remains code-gated and connects exactly the venue assigned to that code", () => {
  assert.match(accountClient, /isVenueAccessRedirect/);
  assert.match(accountClient, /venueAccess/);
  assert.match(liveApp, /Private club access code/);
  assert.match(liveApp, /Verify access code/);
  assert.match(authRoute, /resolveVenueSignupCode/);
  assert.match(authRoute, /redeemVenueSignupCode/);
  assert.match(authRoute, /venue_access_invitation: true/);
  assert.match(authRoute, /No club is connected to this account/);
});

test("venue dashboard session recovery rotates and persists authentication without a forced logout", () => {
  assert.match(dashboardSession, /x-dancr-refresh-token/);
  assert.match(dashboardSession, /persistResponseSession/);
  assert.match(nfcTagRoute, /session: authContext\.session \|\| null/);
  assert.match(dashboardSession, /function requestVenueNfcTagsJson/);
  assert.match(nfcPanel, /requestVenueNfcTagsJson/);
  assert.doesNotMatch(nfcPanel, /persistRefreshedSession|persistRefreshedDashboardSession|dancrAuthSessionV1/);
});

test("venue NFC refreshes preserve independent last-good data and user feedback", () => {
  assert.match(nfcPanel, /const mountedRef = useRef\(false\)/);
  assert.match(nfcPanel, /const loadInFlightRef = useRef<Promise<void> \| null>\(null\)/);
  assert.match(nfcPanel, /const loadSequenceRef = useRef\(0\)/);
  assert.match(nfcPanel, /const loadAbortRef = useRef<AbortController \| null>\(null\)/);
  assert.match(nfcPanel, /if \(loadInFlightRef\.current\) return loadInFlightRef\.current/);
  assert.match(nfcPanel, /signal: controller\.signal/);
  assert.match(nfcPanel, /requestId !== loadSequenceRef\.current/);
  assert.match(nfcPanel, /async function settleVenueNfcRequest/);
  assert.match(nfcPanel, /const tagResult = await settleVenueNfcRequest[\s\S]*?const rosterResult = await settleVenueNfcRequest/);
  assert.match(nfcPanel, /tagResult\.status === "fulfilled"[\s\S]*?setTags/);
  assert.match(nfcPanel, /rosterResult\.status === "fulfilled"[\s\S]*?setAffiliations/);
  assert.match(nfcPanel, /if \(silent\) return/);
  assert.match(nfcPanel, /if \(!active \|\| testingTagId\) return;[\s\S]*?load\(\{ silent: hasLoaded\.current \}\)/);
  assert.match(nfcPanel, /if \(!active \|\| !testingTagId\) return;/);
  assert.match(nfcPanel, /mountedRef\.current = false;[\s\S]*?loadSequenceRef\.current \+= 1;[\s\S]*?loadAbortRef\.current\?\.abort\(\)/);
  assert.doesNotMatch(nfcPanel, /const tagData = await requestVenueNfcTagsJson[\s\S]*?const rosterData = await requestVenueDancerVerificationsJson/);
});

test("venue NFC mutations cannot be overwritten by older refreshes", () => {
  assert.match(nfcPanel, /const savingRef = useRef\(false\)/);
  assert.match(nfcPanel, /const actionSequenceRef = useRef\(0\)/);
  assert.match(nfcPanel, /const actionAbortRef = useRef<AbortController \| null>\(null\)/);
  assert.match(nfcPanel, /if \(!mountedRef\.current \|\| savingRef\.current\) return Promise\.resolve\(\)/);
  assert.match(nfcPanel, /savingRef\.current = true;[\s\S]*?loadSequenceRef\.current \+= 1;[\s\S]*?loadAbortRef\.current\?\.abort\(\)/);
  assert.match(nfcPanel, /requestId !== actionSequenceRef\.current/);
  assert.match(nfcPanel, /savingRef\.current = false/);
});

test("the routed venue dashboard is isolated, closable, and restores the original full workspace identity", () => {
  assert.match(dashboardPage, /DashboardClient/);
  assert.match(dashboard, /dashboard-shell/);
  assert.match(dashboard, /<DashboardCloseButton/);
  assert.match(dashboard, /label="Back to MyDancr"/);
  assert.match(dashboard, /Club dashboard/);
  assert.match(dashboard, /role === "venue" \? "Club"/);
  assert.match(dashboard, /aria-label=\{`Loading \$\{role\} dashboard`\}/);
  assert.match(dashboard, /className="dashboard-identity-header" data-account-kind=\{role\}/);
  assert.doesNotMatch(dashboardPage, /Now[\s\S]*Dancers[\s\S]*Trending/);
});

test("the primary venue dashboard opens the shared routed workspace immediately", () => {
  const openUnifiedDashboard =
    liveApp.match(/function openUnifiedDashboard\([\s\S]*?^    \}/m)?.[0] || "";
  const startVenueSession =
    liveApp.match(/async function startVenueDashboardSession[\s\S]*?^    \}/m)?.[0] || "";

  assert.match(openUnifiedDashboard, /window\.location\.assign\(`\/dashboard\/\$\{dashboardRole\}\$\{sectionHash\}`\)/);
  assert.match(startVenueSession, /const opened = openUnifiedDashboard\("venue"\)/);
  assert.doesNotMatch(startVenueSession, /openVenueDashboard\(\)/);
});

test("venue dashboard prioritizes pickups and results while preserving management tools", () => {
  const venuePanel = dashboard.match(/function VenuePanel\([\s\S]*?(?=\nfunction dealTypeLabel)/)?.[0] || "";
  assert.match(venuePanel, /Tonight/);
  assert.match(venuePanel, /className="venue-club-deals"/);
  assert.match(venuePanel, /id="venue-club-deals"/);
  assert.match(venuePanel, /Tools &amp; help/);
  assert.match(venuePanel, /VenueNfcTagPanel/);
  assert.match(venuePanel, /id="venue-results-heading"><VenueDashboardIcon section="analytics" \/>Results/);
  const rosterWorkspace = venuePanel.slice(venuePanel.indexOf('id="venue-workspace-roster"'), venuePanel.indexOf('aria-labelledby="venue-workspace-business-tab"'));
  assert.match(rosterWorkspace, /aria-label="Dancers & tables"/);
  assert.match(rosterWorkspace, /<VenueNfcTagPanel/);
  assert.doesNotMatch(rosterWorkspace, /VenueDealReadOnlyPanel/);
  assert.ok(venuePanel.indexOf('<VenueGuestsPanel') < venuePanel.indexOf('id="venue-overview"'));
  assert.ok(venuePanel.indexOf('id="venue-overview"') < venuePanel.indexOf('id="venue-club-deals"'));
});

test("venue owners navigate one simplified state-aware workspace without losing any controls", () => {
  const venuePanel = dashboard.match(/function VenuePanel\([\s\S]*?(?=\nfunction dealTypeLabel)/)?.[0] || "";
  assert.match(venuePanel, /role="tablist"[\s\S]*?\["tonight", "Tonight"[\s\S]*?\["roster", "Dancers & tables"[\s\S]*?\["business", "Results"[\s\S]*?\["venue", "Club"/);
  assert.match(venuePanel, /aria-controls=\{`venue-workspace-\$\{workspace\}`\}/);
  assert.match(venuePanel, /tabIndex=\{activeWorkspace === workspace \? 0 : -1\}/);
  assert.doesNotMatch(venuePanel, /venue-workspace-tab-status/);
  assert.match(venuePanel, /function moveVenueWorkspaceFocus[\s\S]*?"ArrowLeft"[\s\S]*?"ArrowRight"[\s\S]*?"Home"[\s\S]*?"End"/);
  assert.match(dashboard, /function initialVenueWorkspace[\s\S]*?return isPublished \? "tonight" : "venue";/);
  assert.match(dashboard, /\["venue-pickups", "venue-guest-list", "venue-vip"\]\.includes\(sectionId\)\) return "tonight"/);
  assert.match(dashboard, /sectionId === "venue-overview"\) return "business"/);
  assert.match(dashboard, /\["venue-working-now", "venue-dancer-roster", "venue-approvals", "venue-dancer-approvals", "table-requests", "venue-media-reviews"\]\.includes\(sectionId\)\) return "roster"/);
  assert.match(venuePanel, /permissions\.includes\("view_roster"\) && <section[^>]*aria-labelledby="venue-internal-preview-heading"[\s\S]*?href="\/internal"[^\n]*>Preview internal roster/);
  assert.doesNotMatch(venuePanel, /table-qr-codes|Print QR sign/);
  assert.match(dashboard, /"venue-team", "venue-account", "venue-support"\]\.includes\(sectionId\)\) return "venue"/);
  assert.match(venuePanel, /hidden=\{activeWorkspace !== "roster"\}[\s\S]*?aria-label="Dancers & tables"/);
  assert.doesNotMatch(venuePanel, /<a href="#venue-dancer-roster"/);
  assert.match(venuePanel, /<VenueTvPanel\s+city=\{venueCity\}\s+hidden=\{activeWorkspace !== "venue"\}\s+venueId=/);
  assert.match(venuePanel, /hidden=\{activeWorkspace !== "business"\}[\s\S]*?id="venue-overview"/);
  assert.match(venuePanel, /title="Account"/);
  assert.doesNotMatch(venuePanel, /venue-dashboard-shortcuts/);
});

test("working-now navigation is available in the compact Tonight summary", () => {
  const venuePanel = dashboard.match(/function VenuePanel\([\s\S]*?(?=\nfunction dealTypeLabel)/)?.[0] || "";
  assert.match(venuePanel, /<VenueTonightOverview/);
  assert.doesNotMatch(venuePanel, /venue-workspace-summary|venue-working-now-link/);
  assert.match(venuePanel, /setRosterWorkingOnly\(true\)/);
});

test("venue pickup requests have one Guests entry point without a collapsed section", () => {
  const venuePanel = dashboard.match(/function VenuePanel\([\s\S]*?(?=\nfunction dealTypeLabel)/)?.[0] || "";
  const command = venuePanel.match(/<section className="venue-command-panel"[\s\S]*?<\/section>/)?.[0];
  assert.ok(command);
  assert.doesNotMatch(command, /href="\/pickups"/);
  assert.match(venuePanel, /\["tonight", "Tonight"\]/);
  assert.match(venuePanel, /hidden=\{activeWorkspace !== "tonight"\}[\s\S]*?id="venue-workspace-tonight"[\s\S]*?<VenueGuestsPanel/);
  assert.match(venuePanel, /<VenueGuestsPanel[^>]+role=\{venueRole\}[\s\S]*?refreshKey=\{refreshedAt\}/);
  assert.ok(venuePanel.indexOf('<VenueGuestsPanel') < venuePanel.indexOf('id="venue-club-deals"'));
});

test("venue Club Deals are read-only and venue write routes enforce the contract boundary", () => {
  const venuePanel = dashboard.match(/function VenuePanel\([\s\S]*?(?=\nfunction dealTypeLabel)/)?.[0] || "";
  assert.match(venuePanel, /<VenueDealReadOnlyPanel/);
  assert.doesNotMatch(venuePanel, /<VenueClubDealPanel/);
  assert.doesNotMatch(dashboard, /function VenueClubDealPanel|requestDashboardJson\("\/api\/venue\/deal"/);
  assert.match(venueDealRoute, /MYDANCR_MANAGED_DEAL_MESSAGE/);
  assert.equal((venueDealRoute.match(/status: 403/g) || []).length, 2);
  assert.doesNotMatch(venueDealRoute, /updateVenueDealForAccount|deleteVenueDealForAccount/);
});

test("venue dashboards expose Club Deals without legacy referral billing", () => {
  const venueDealPanel = dashboard.match(/function VenueDealReadOnlyPanel\([\s\S]*?(?=\nfunction readOptionalNumber)/)?.[0] || "";
  assert.match(dashboard, /Managed by MyDancr\. Request changes below/);
  assert.doesNotMatch(venueDealPanel, /Your Club Deals|venue-deal-readonly-heading|venue-contract-summary/);
  assert.match(venueDealPanel, /displayedDeals = \[\.\.\.liveDeals/);
  assert.doesNotMatch(venueDealPanel, /Historical referral agreement/);
  assert.doesNotMatch(venueDealPanel, /Agreement ID/);
  assert.match(venueDealPanel, /venue-contract-deal-state/);
  assert.match(venueDealPanel, /displayedDeals\.map/);
  assert.match(venueDealPanel, /<details className="venue-contract-deal-terms"[^>]*>\s*<summary>Guest terms<\/summary>/);
  assert.doesNotMatch(venueDealPanel, /Historical fee/);
  assert.doesNotMatch(venueDealPanel, /Display order/);
  assert.doesNotMatch(venueDealPanel, /Agreement history/);
  assert.doesNotMatch(venueDealPanel, /Monthly activity & billing/);
  assert.doesNotMatch(venueDealPanel, /Confirmed redemptions/);
  assert.doesNotMatch(venueDealPanel, /Amount due/);
  assert.doesNotMatch(venueDealPanel, /Redemption intents|Saved \/ opened/);
  assert.doesNotMatch(venueDealPanel, /VenueFinanceSummary/);
  assert.doesNotMatch(venueDealPanel, /Publish Club Deal|Pause Deal|Request fee change|Edit live deal/);
});

test("Club Deal previews never open an unpublished public venue URL", () => {
  const venuePanel = dashboard.match(/function VenuePanel\([\s\S]*?(?=\nfunction dealTypeLabel)/)?.[0] || "";
  const venueDealPanel = dashboard.match(/function VenueDealReadOnlyPanel\([\s\S]*?(?=\nfunction readOptionalNumber)/)?.[0] || "";
  assert.match(venuePanel, /isVenuePublished=\{isPublished\}/);
  assert.match(venueDealPanel, /liveDeals\.length && isVenuePublished && venueSlug/);
  assert.match(venueDealPanel, /href=\{`\/\?city=\$\{encodeURIComponent\(venueCity/);
  assert.match(venueDealPanel, /live preview becomes available after MyDancr publishes the club page/);
  assert.doesNotMatch(venueDealPanel, /openVenueCardPreview|Preview venue card/);
  assert.doesNotMatch(venueDealPanel, /href=\{`\/venues\//);
});

test("venue publication status hides internal requirements while retaining the read-only deal record", () => {
  const venuePanel = dashboard.match(/function VenuePanel\([\s\S]*?(?=\nfunction dealTypeLabel)/)?.[0] || "";
  assert.doesNotMatch(venuePanel, /setupRequirements|setupCompletedCount|venue-publication-requirement-label|venue-readonly-fields|VenueMediaPreview/);
  assert.match(venuePanel, /Club page ready to review/);
  assert.match(venuePanel, /MyDancr is working on your changes/);
  assert.match(dashboard, /id="venue-deal-contract-ledger"/);
  assert.match(venuePanel, /Managed by MyDancr\. Request changes below/);
});

test("MyDancr supplies tap stickers while venue owners receive read-only inventory", () => {
  assert.match(nfcTagRoute, /requireActiveVenueAccount/);
  assert.match(nfcTagRoute, /MyDancr supplies and programs dancer check-in tags/);
  assert.match(nfcTagRoute, /Only MyDancr can activate, disable, or replace/);
  assert.doesNotMatch(nfcTagRoute, /createVenueNfcTag/);
  assert.doesNotMatch(nfcTagRoute, /rotateVenueNfcTag/);
  assert.match(nfcService, /requireVenueAccess\(client, ownerUserId, "view_nfc"\)/);
  assert.match(nfcService, /recordNfcTagScan/);
  assert.match(nfcPanel, /scanCount > testBaselineRef\.current/);
  assert.match(nfcPanel, /phone[\s\S]*?completed/);
  assert.match(nfcPanel, /Assigned check-in tags/);
  assert.match(nfcPanel, /Dancer roster/);
  assert.match(nfcPanel, /Dancer check-in/);
  assert.match(nfcPanel, /Dancer Check-In Tags/);
  assert.doesNotMatch(nfcPanel, /Legacy cashier sticker/);
  assert.doesNotMatch(nfcPanel, /Assigned NFC stickers|NFC-authorized dancer roster|NFC verified|NFC workflow/);
  assert.doesNotMatch(nfcPanel, /MyDancr supplied hardware|Phone-tap sticker workflow|Installation only/);
  assert.doesNotMatch(nfcPanel, /Create programming URL/);
  assert.doesNotMatch(nfcPanel, />Rotate</);
});

test("venue-facing NFC language explains the physical actions in plain language", async () => {
  const venuePanel = dashboard.match(/function VenuePanel\([\s\S]*?(?=\nfunction dealTypeLabel)/)?.[0] || "";
  const venueDealPanel = dashboard.match(/function VenueDealReadOnlyPanel\([\s\S]*?(?=\nfunction readOptionalNumber)/)?.[0] || "";
  assert.doesNotMatch(venuePanel, /eyebrow="Floor status"|id="venue-working-now"|title="Working Now"/);
  assert.match(venuePanel, /<VenueTonightOverview[^>]*working=\{liveDataReady \? workingNow.length : null\}/);
  const panelSource = await readFile(new URL("../app/dashboard/VenueDashboardPanels.tsx", import.meta.url), "utf8");
  assert.match(panelSource, /function linkedPanelId\(id: string\)[\s\S]*?return id === "venue-working-now" \? "venue-dancer-roster" : id/);
  assert.match(venuePanel, /Customers tap the NFC sticker at their table/);
  assert.match(venuePanel, /if \(sectionId === "venue-working-now"\) setRosterWorkingOnly\(true\)/);
  assert.match(nfcPanel, /All affiliated <b>\{activeAffiliations.length\}<\/b>/);
  assert.match(nfcPanel, /Working Now <b>\{workingCount\}<\/b>/);
  assert.match(venuePanel, /aria-label="Dancers & tables"/);
  assert.match(nfcPanel, /<summary><VenueDashboardIcon section="stickers" \/>Dancer Check-In Tags/);
  assert.match(venuePanel, /VenueValueAnalytics/);
  assert.match(venuePanel, /analytics.valueReport/);
  assert.doesNotMatch(venuePanel, /NFC-authorized check-ins|Assigned NFC access|NFC Deal visibility|Dressing-room taps|Cashier tap attempts/);
  assert.doesNotMatch(venueDealPanel, /scan the guest’s admission QR|How to redeem a guest pass|venue-deal-redemption-guide/);
  assert.doesNotMatch(venueDealPanel, /cashier NFC stickers/);
});

test("venue roster cards pair dancer photos with confirmed access removal in their details menu", () => {
  assert.match(nfcPanel, /className="venue-dancer-card"/);
  assert.match(nfcPanel, /dancer\?\.avatarUrl/);
  assert.match(nfcPanel, /className="venue-card-photo"/);
  assert.match(nfcPanel, /<VenueGridImage[^>]*src=\{dancer\?\.mainPhotoUrl \|\| dancer\?\.avatarUrl\}/);
  assert.match(nfcPanel, /srcSet=\{dancer\?\.mainPhotoUrl \? undefined : dancer\?\.avatarSrcSet \|\| undefined\}/);
  assert.match(nfcPanel, /<details className="venue-card-menu"[\s\S]*?className="venue-nfc-remove-access"[\s\S]*?<\/details>/);
  assert.match(nfcPanel, /await confirmDashboardAction\(`Remove \$\{dancerName\}/);
});

test("authenticated MyDancr admins provision, disable, and replace physical NFC inventory", () => {
  assert.match(adminNfcRoute, /requireAdmin/);
  assert.match(adminNfcRoute, /createAdminVenueNfcTag/);
  assert.match(adminNfcRoute, /rotateAdminVenueNfcTag/);
  assert.match(adminNfcRoute, /setAdminVenueNfcTagStatus/);
  assert.match(adminNfcPanel, /import \{ requestAdminJson \} from "\.\/admin-session"/);
  assert.equal((adminNfcPanel.match(/requestAdminJson\("\/api\/admin\/nfc-tags"/g) || []).length, 3);
  assert.doesNotMatch(adminNfcPanel, /adminAuthHeaders|persistRefreshedAdminSession|authorization:|fetch\("\/api\/admin\/nfc-tags"/);
  assert.match(adminNfcPanel, /Assign tag/);
  assert.match(adminNfcPanel, /Shown once — program the physical tag now/);
  assert.match(adminNfcPanel, /Do not send this URL to club staff/);
  assert.match(nfcProvisioningMigration, /rotate_admin_venue_nfc_tag/);
  assert.match(nfcProvisioningMigration, /account\.role = 'admin'/);
});

test("legacy venue and deal QR write APIs return an explicit permanent replacement", () => {
  assert.match(retiredVenueQr, /status: 410/);
  assert.match(retiredVenueQr, /\/api\/venue\/nfc-tags/);
  assert.match(retiredDealQr, /status: 410/);
  assert.match(retiredDealQr, /admission passes/);
  assert.match(retiredDealQr, /replacement: "\/dashboard\/venue"/);
  assert.doesNotMatch(retiredDealQr, /cashier tap stickers/);
});

test("venue dashboard data remains authenticated, owner-scoped, and backed by real analytics", () => {
  assert.match(venueDashboardRoute, /createRequestSupabaseContext/);
  assert.match(venueDashboardRoute, /requireActiveVenueAccount/);
  assert.match(venueDashboardRoute, /getVenueDashboard/);
  assert.match(dashboard, /analytics/);
  assert.match(dashboard, /Working Now/);
});

test("the compatibility live shell exposes dressing-room taps and keeps venue QR uploads retired", () => {
  assert.match(liveApp, /dancer check-in tag authorizes dancer club access/i);
  assert.match(liveApp, /View assigned check-in tags/);
  assert.match(liveApp, /id="venueQrForm" hidden/);
});
