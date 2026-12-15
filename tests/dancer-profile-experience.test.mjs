import assert from "node:assert/strict";
import { readFile } from "./helpers/dashboard-test-fs-promises.mjs";
import test from "node:test";

const [
  profilePage,
  profileActions,
  tvFeed,
  reportsRoute,
  navigationActions,
  socialLinks,
  tvStrip,
  profileCarousel,
  dashboardClient,
  dashboardStyles,
  liveApp,
] = await Promise.all([
  readFile(new URL("../app/dancers/[slug]/page.tsx", import.meta.url), "utf8"),
  readFile(
    new URL("../app/dancers/[slug]/DancerProfileActions.tsx", import.meta.url),
    "utf8",
  ),
  readFile(new URL("../app/tv/TvFeedClient.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/api/reports/route.ts", import.meta.url), "utf8"),
  readFile(
    new URL("../app/dancers/[slug]/ProfileNavigationActions.tsx", import.meta.url),
    "utf8",
  ),
  readFile(
    new URL("../app/dancers/[slug]/SocialLinks.tsx", import.meta.url),
    "utf8",
  ),
  readFile(new URL("../app/components/TvVideoStrip.tsx", import.meta.url), "utf8"),
  readFile(
    new URL("../app/dancers/[slug]/DancerPhotoCarousel.tsx", import.meta.url),
    "utf8",
  ),
  readFile(new URL("../app/dashboard/DashboardClient.tsx", import.meta.url), "utf8"),
  readFile(new URL("../public/dashboard-base.css", import.meta.url), "utf8"),
  readFile(new URL("../outputs/index.html", import.meta.url), "utf8"),
]);

test("the public dancer profile keeps a compact identity that scrolls with the whole profile", () => {
  assert.match(profilePage, /<header className="profile-titlebar">/);
  assert.match(profilePage, /className=\{`profile-titlebar-avatar/);
  assert.match(profilePage, /<h1>\{profile\.stageName\}<\/h1>/);
  assert.doesNotMatch(profilePage, /className="profile-verified"|aria-label="Verified dancer"/);
  assert.doesNotMatch(dashboardClient, /className="profile-verified"|aria-label="Verified dancer"/);
  assert.match(profilePage, /className="profile-titlebar-context"/);
  assert.match(profilePage, /className="profile-titlebar-city">(?:\{embedded \? <VenuePinIcon \/> : null\})?\{profile\.city\}<\/span>/);
  assert.doesNotMatch(profilePage, /const nextShift =/);
  assert.match(profilePage, /<ProfileCloseButton/);
  assert.match(profilePage, /<DancerReportControl preview=\{preview\} dancerId=\{profile\.id\} profileName=\{profile\.stageName\} \/>/);
  assert.match(navigationActions, /className="public-profile-close"/);
  assert.match(profilePage, /\.profile-titlebar \{ position: relative; z-index: 10;/);
  assert.doesNotMatch(profilePage, /\.profile-titlebar \{ position: sticky;/);
  assert.match(profilePage, /\.profile-titlebar \{[\s\S]*?min-height: 64px;[\s\S]*?grid-template-columns: minmax\(120px, \.95fr\) minmax\(150px, 1\.05fr\) 94px;[\s\S]*?gap: 6px;/);
  assert.match(profilePage, /\.profile-titlebar-avatar \{ width: 48px; height: 48px;/);
  assert.match(
    profilePage,
    /@media \(max-width: 600px\) \{[\s\S]*?body\.dancr-button-system \.public-profile-shell \.profile-titlebar \{[\s\S]*?min-height: 64px !important;[\s\S]*?\.profile-titlebar-avatar \{ width: 46px; height: 46px; \}/,
  );
  assert.match(profilePage, /The close control occupies only the identity band[\s\S]*?\.profile-titlebar-avatar \{[\s\S]*?width: 72px !important; height: 72px !important;/);
  assert.match(profilePage, /\.profile-titlebar-controls \{ position: absolute !important; top: max\(3px, env\(safe-area-inset-top\)\) !important; right: 0 !important;/);
  assert.match(profilePage, /\.profile-titlebar-city \{ min-height: 22px;[\s\S]*?border-radius: 999px;/);
  assert.match(
    profilePage,
    /\.public-profile-close \{ position: static; width: 44px; min-height: 44px;/,
  );
  assert.match(profilePage, /\.public-profile-close \{ position: static;[^}]*font-size: 26px;/);
  assert.match(profilePage, /\.profile-header-metrics \{[\s\S]*?grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(profilePage, /\.profile-titlebar \{[\s\S]*?border-bottom: 0;/);
  assert.doesNotMatch(profileCarousel, /className="profile-media-heading"|Photos &amp; TV|approved<\/span>/);
  assert.match(profileCarousel, /className="profile-media-section"[\s\S]*?className="profile-media-tabs"/);
  assert.doesNotMatch(profilePage, /\.profile-media-tabs\s*\{[^}]*position:\s*(?:sticky|fixed)/);
  assert.match(profilePage, /\.profile-media-tabs \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);[^}]*gap: 0;[^}]*border-radius: 0;/);
  assert.match(profilePage, /body\.dancr-button-system \.public-profile-shell \.profile-media-tabs button \{[\s\S]*?min-height: 52px;[\s\S]*?border-radius: 0 !important;/);
  assert.match(profilePage, /\.profile-media-tab-icon \{ width: 20px; height: 20px;[\s\S]*?flex: 0 0 20px;/);
  assert.doesNotMatch(profilePage, /<PublicProfileHeader/);
});

test("standalone dancer profiles keep the document scrollbar neutral", () => {
  assert.match(
    profilePage,
    /html:has\(\.public-profile-shell\), body:has\(\.public-profile-shell\) \{ scrollbar-width: thin; scrollbar-color: rgba\(255,255,255,\.28\) transparent; \}/,
  );
  assert.match(
    profilePage,
    /html:has\(\.public-profile-shell\)::\-webkit-scrollbar-thumb,[\s\S]*?background: rgba\(255,255,255,\.28\); box-shadow: none;/,
  );
});

test("the mobile profile keeps nightlife actions and active deals above the media library", () => {
  const identityIndex = profilePage.indexOf('{profileIdentity}');
  const metricsIndex = profilePage.indexOf('{profileMetrics}');
  const mediaIndex = profilePage.indexOf("<DancerPhotoCarousel");
  const actionsIndex = profilePage.indexOf('{profileActions}');
  const scheduleIndex = profilePage.indexOf('{workingStatus}');
  const dealIndex = profilePage.indexOf('{admissionAction}', scheduleIndex);
  const socialIndex = profilePage.indexOf("socialContent={profile.socialLinks.length");

  assert.ok(identityIndex > -1);
  assert.ok(metricsIndex > identityIndex);
  assert.ok(actionsIndex > identityIndex && actionsIndex < metricsIndex);
  assert.ok(scheduleIndex > identityIndex && scheduleIndex < metricsIndex);
  assert.ok(dealIndex > scheduleIndex && dealIndex < metricsIndex);
  assert.ok(mediaIndex > metricsIndex);
  assert.match(profilePage, /<DancerProfileActions[\s\S]*?aria-label="Club travel actions"[\s\S]*?<\/DancerProfileActions>/);
  assert.equal(socialIndex, -1);
  assert.match(profileCarousel, /className="profile-media-tabs"[\s\S]*?className="profile-media-grid"/);
  assert.match(profilePage, /<DancerFollowerMetric \/>/);
  assert.match(profilePage, /<DancerGoingCount \/>/);
  assert.match(profilePage, /format\(profile\.profileViewsToday \|\| 0\)[\s\S]*?<dt>Views today<\/dt>/);
  assert.doesNotMatch(profilePage, /className="profile-overview"/);
  assert.doesNotMatch(profilePage, /<dt>Notifications<\/dt>/);
  assert.match(profilePage, /shareControl=\{embedded \? undefined : <ProfileShareButton dancerId=\{profile\.id\} stageName=\{profile\.stageName\} preview=\{preview\} \/>\}/);
  assert.match(profilePage, /videos=\{tvVideos\.map\(/);
  assert.doesNotMatch(profilePage, /<TvVideoStrip/);
  assert.match(profilePage, /className="profile-working-destination"[\s\S]*?<VenuePinIcon \/>[\s\S]*?<strong>\{activeShift\.venueName\}<\/strong>/);
  assert.match(profilePage, /attributionToken=\{dealAttributionToken\}/);
  assert.match(profilePage, /const dealSourceType = dancerAttributionEligible \? "dancer_profile" : "club_page"/);
  assert.match(profilePage, /sourceType=\{dealSourceType\}/);
  assert.match(profilePage, /presentation="profileCompact"/);
  assert.doesNotMatch(profilePage, /contextLabel=\{`Available tonight at \$\{activeShift\.venueName\}`\}/);
  assert.match(profilePage, /ctaLabel="Free Entry"/);
  assert.doesNotMatch(profilePage, /hasPrimaryDeal=/);
  assert.doesNotMatch(profilePage, /import \{ VenueQrUnavailable \}|<VenueQrUnavailable/);
  assert.match(profilePage, /const admissionAction = activeShift && activeDeal \? \([\s\S]*?className="profile-active-deal has-club-deal"/);
  assert.match(profileActions, /aria-label="Tonight"[\s\S]*?className=\{`profile-tonight-card/);
  assert.match(profilePage, /className="profile-tonight-deal"/);
});

test("working-now profiles show the club's active deal without granting demo commission attribution", () => {
  const configSource = liveApp.match(
    /function dancerProfileClubDealConfig\(profile\) \{[\s\S]*?\n    \}/,
  )?.[0] || "";
  const buildConfig = new Function(
    "isWorkingTonight",
    `${configSource}; return dancerProfileClubDealConfig;`,
  )((profile) => profile?.workingNow === true);
  const baseProfile = {
    id: "dancer-1",
    name: "Nova",
    venue: "Nova Lounge",
    venueId: "venue-1",
    venueSlug: "nova-lounge",
    workingNow: true,
    activeDeal: { id: "deal-1", dealTitle: "Half-off admission" },
    activeDeals: [{ id: "deal-1", dealTitle: "Half-off admission" }],
    dealAttributionTokens: {},
    dealAttributionToken: "",
  };

  assert.deepEqual(buildConfig(baseProfile), {
    deal: baseProfile.activeDeal,
    deals: baseProfile.activeDeals,
    venueId: "venue-1",
    venueSlug: "nova-lounge",
    venueName: "Nova Lounge",
    sourceType: "club_page",
    dancerId: "",
    dancerName: "",
    attributionToken: "",
    dealAttributionTokens: {},
  });

  const attributedProfile = {
    ...baseProfile,
    dealAttributionToken: "signed-token",
    dealAttributionTokens: { "deal-1": "signed-token" },
  };
  assert.equal(buildConfig(attributedProfile).sourceType, "dancer_profile");
  assert.equal(buildConfig(attributedProfile).dancerId, "dancer-1");
  assert.equal(buildConfig(attributedProfile).attributionToken, "signed-token");
  assert.equal(buildConfig({ ...baseProfile, workingNow: false }), null);
  assert.equal(buildConfig({ ...baseProfile, activeDeal: null }), null);

  assert.match(liveApp, /function dancerClubDealState\(profile\)[\s\S]*?const available = Boolean\(dancerProfileClubDealConfig\(profile\)\)/);
  assert.match(liveApp, /function profileDealTileMarkup\(profile\)[\s\S]*?const config = dancerProfileClubDealConfig\(profile\)/);
  assert.match(liveApp, /function homeDiscoveryFeedLiveQrData\(profile\)[\s\S]*?const config = dancerProfileClubDealConfig\(profile\)/);
  assert.match(profilePage, /activeShift && activeShift\.shiftSource !== "demo_locked"/);
  assert.match(profilePage, /dancerId=\{dancerAttributionEligible \? profile\.id : null\}/);
});

test("profile actions keep customer and safety controls visible while Tonight owns travel", () => {
  assert.match(
    profileActions,
    /className=\{`profile-action-secondary profile-action-icon-control\$\{saved\.following \? " is-selected" : ""\}`\}/,
  );
  assert.doesNotMatch(profileActions, /Sign in required/);
  assert.match(profileActions, /aria-pressed=\{actionShift \? isGoing : undefined\}/);
  const followButtonIndex = profileActions.indexOf('if (!preview && requireCustomerAccount("follow"))');
  const goingIndex = profileActions.indexOf('className={`${actionShift ? "profile-action-available" : "profile-action-secondary"} profile-action-going');
  const shareIndex = profileActions.indexOf('{shareControl ?');
  const tonightIndex = profileActions.indexOf('className={`profile-tonight-card');
  assert.ok(followButtonIndex > -1 && shareIndex > followButtonIndex && tonightIndex > shareIndex && goingIndex > tonightIndex);
  assert.doesNotMatch(profileActions, /requireCustomerAccount\("notify"\)|<span>Notify<\/span>|"Alerts On"/);
  assert.doesNotMatch(profileActions, /rideControl|directionsControl|Working Now only|Venue required/);
  assert.match(profilePage, /profile-tonight-travel-actions[\s\S]*?<DancerDirectionsButton/);
  assert.doesNotMatch(profilePage, /<UberRideButton/);
  assert.doesNotMatch(profileActions, /profile-action-schedule|>Schedule</);
  assert.match(profileActions, /className="profile-header-report-action"/);
  assert.match(profileActions, /className="profile-header-report-action"/);
  assert.match(profileActions, /aria-haspopup="dialog"/);
  assert.match(profileActions, /Report profile/);
  assert.match(profileActions, /onClick=\{openReport\}/);
  assert.match(profileActions, /<PublicReportReasonDialog/);
  assert.match(profileActions, /onReason=\{\(reason\) => void submitReport\(reason\)\}/);
  assert.match(profileActions, /title="Report profile"/);
  assert.doesNotMatch(profileActions, /<select|<textarea|submitReportForm|reportDetails/);
  assert.match(profileActions, /caseKind: "safety"/);
  assert.match(profileActions, /const reportAbortRef = useRef<AbortController \| null>\(null\);/);
  assert.match(profileActions, /const reportInFlightRef = useRef\(false\);/);
  assert.match(profileActions, /if \(preview \|\| reportInFlightRef\.current \|\| reportSubmitted\) return;/);
  assert.match(profileActions, /fetch\("\/api\/reports", \{[\s\S]*?signal: controller\.signal/);
  assert.match(profileActions, /if \(!mountedRef\.current \|\| controller\.signal\.aborted\) return;/);
  assert.match(profileActions, /reportAbortRef\.current\?\.abort\(\);/);
  assert.match(profileActions, /if \(mountedRef\.current\) setReportSaving\(false\);/);
  assert.doesNotMatch(
    profileActions,
    /reason: "Profile report"[\s\S]*details: "Reported from the public dancer profile\."/,
  );
  assert.match(profileActions, /const hasLiveActions = Boolean\(actionShift\?\.isActive\)/);
  assert.match(profileActions, /const hasScheduledActions = Boolean\(actionShift\)/);
  assert.match(profileActions, /live-actions profile-actions-compact\$\{hasLiveActions \? " has-live-shift" : hasScheduledActions \? " has-upcoming-shift" : " is-no-live-shift"\}/);
  assert.match(profileActions, /profile-action-going[\s\S]*?profile-action-unavailable/);
  assert.doesNotMatch(profileActions, /<small className="profile-action-requirement">No shift posted<\/small>/);
  assert.match(profilePage, /className="profile-shift-card profile-schedule-empty is-empty has-working-alert" aria-label="Schedule status"[\s\S]*?className="profile-empty-state">\{profileAvatar\}Not working now<[\s\S]*?<DancerWorkingAlertHint stageName=\{profile\.stageName\}/);
  assert.doesNotMatch(profilePage, /profile-tonight-travel-actions is-no-schedule/);
  assert.match(profilePage, /\.live-actions\.is-no-live-shift \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); \}/);
});

test("reports are bounded, validated, attributable when possible, and logged", () => {
  assert.match(reportsRoute, /MAX_TARGET_LABEL_LENGTH = 160/);
  assert.match(reportsRoute, /MAX_REASON_LENGTH = 120/);
  assert.match(reportsRoute, /MAX_DETAILS_LENGTH = 2000/);
  assert.match(reportsRoute, /Invalid report target id/);
  assert.match(reportsRoute, /reporter_id: reporterId/);
  assert.match(reportsRoute, /event: "content_report\.created"/);
});

test("the profile removes repeated galleries and hides empty ranking language", () => {
  assert.match(profilePage, /className=\{`profile-titlebar-avatar/);
  assert.match(profilePage, /<DancerPhotoCarousel/);
  assert.doesNotMatch(profilePage, /Not ranked yet/);
  assert.doesNotMatch(profilePage, /profile\.bio|profile-bio|About \{profile\.stageName\}/);
  assert.doesNotMatch(profilePage, /profile\.currentRank/);
});

test("the profile shows the current shift once without the retired upcoming list", () => {
  assert.match(
    profilePage,
    /const activeShift = profile\.upcomingShifts\.find\(\(shift\) => isActiveNow\(shift\)\)/,
  );
  assert.equal([...profilePage.matchAll(/className="profile-working-destination"/g)].length, 1);
  assert.doesNotMatch(profilePage, /className="profile-shift-card profile-upcoming-card|\{upcomingShifts\.map\(/);
  assert.doesNotMatch(profilePage, /<p className="muted">No posted shifts right now\.<\/p>/);
});

test("profiles can be shared and close back to the referring site page", () => {
  assert.match(profilePage, /<ProfileShareButton dancerId=\{profile\.id\} stageName=\{profile\.stageName\} preview=\{preview\} \/>/);
  assert.match(profilePage, /<ProfileCloseButton/);
  assert.match(navigationActions, /navigator\.share/);
  assert.match(navigationActions, /navigator\.clipboard\.writeText\(url\)/);
  assert.match(navigationActions, /previousUrl\.origin === window\.location\.origin/);
  assert.match(navigationActions, /window\.history\.back\(\)/);
  assert.match(navigationActions, /new URL\(fallbackHref, window\.location\.origin\)/);
  assert.match(navigationActions, /window\.setTimeout\(navigateToFallback, 900\)/);
  assert.match(navigationActions, /window\.addEventListener\([\s\S]*?"pagehide"/);
  assert.match(navigationActions, /window\.location\.assign\(destination\.toString\(\)\)/);
});

test("profile videos stay passive and duration-free in the grid, then open the complete full-screen player", () => {
  const mediaGrid = profileCarousel.slice(
    profileCarousel.indexOf("{visibleItems.map"),
    profileCarousel.indexOf("{viewer && activeViewerItem"),
  );
  const mediaGridPoster = mediaGrid.match(/<img[\s\S]*?src=\{item\.posterUrl\}[\s\S]*?\/>/)?.[0] || "";
  assert.match(profileCarousel, /className=\{`profile-media-grid-item is-\$\{item\.kind\}`\}/);
  assert.match(mediaGridPoster, /<img[\s\S]*?data-image-state="loading"[\s\S]*?loading=\{index < 6 \? "eager" : "lazy"\}[\s\S]*?src=\{item\.posterUrl\}/);
  assert.doesNotMatch(mediaGrid, /<video[\s\S]*?poster=\{item\.posterUrl \|\| undefined\}[\s\S]*?preload="none"/);
  assert.doesNotMatch(mediaGrid, /autoPlay/);
  assert.match(profileCarousel, /className="profile-media-play"/);
  assert.match(profilePage, /\.profile-media-play \{[^}]*?z-index: 2;[^}]*?width: 34px;[^}]*?border: 1px solid rgba\(255,255,255,\.38\);[^}]*?background: rgba\(5,5,9,\.62\);/);
  assert.match(profilePage, /\.profile-media-play::after \{[^}]*?border-left: 9px solid #fff;/);
  assert.match(dashboardStyles, /\.dancer-profile-preview-overlay \.profile-media-play \{[^}]*?width:34px;[^}]*?border:1px solid rgba\(255,255,255,\.38\);[^}]*?background:rgba\(5,5,9,\.62\);/);
  assert.match(liveApp, /\.profile-modal \.profile-media-thumb-play \{[^}]*?z-index: 2;[^}]*?width: 34px;[^}]*?border: 1px solid rgba\(255,255,255,\.38\);[^}]*?background: rgba\(5,5,9,\.62\);/);
  assert.match(liveApp, /\.profile-modal \.profile-media-thumb-play::after \{[^}]*?border-left: 9px solid #fff;/);
  assert.doesNotMatch(profileCarousel, /profile-media-duration|formatDuration/);
  assert.doesNotMatch(liveApp, /<span class="profile-media-thumb-duration"/);
  assert.match(liveApp, /function profileVideoThumbMarkup\(item, index, total, profileName\)[\s\S]*?aria-label="Open \$\{escapeHtml\(profileName\)\} profile video \$\{index \+ 1\} of \$\{total\} in scrolling cards, \$\{escapeHtml\(scheduleLabel\)\}"/);
  assert.match(profileCarousel, /openViewer\(item\.kind, index, event\.currentTarget\)/);
  assert.match(profileCarousel, /\{viewerItems\.map\(\(item, index\) => \([\s\S]*?controls[\s\S]*?controlsList="nofullscreen noremoteplayback nodownload"/);
  assert.match(profileCarousel, /index === viewerIndex[\s\S]*?void video\.play\(\)[\s\S]*?video\.pause\(\)/);
  assert.match(profileCarousel, /DANCER_PROFILE_MEDIA_PAGE_SIZE/);
  assert.match(profileCarousel, /new IntersectionObserver/);
  assert.match(profileCarousel, /data-profile-media-lazy-sentinel/);
  assert.doesNotMatch(profileCarousel, /Load more|inlinePlaying|profile-media-video-controls/);
  assert.match(profilePage, /\.profile-media-grid-item \{[\s\S]*?aspect-ratio: 9 \/ 16;/);
});

test("public profiles omit external social icons", () => {
  assert.doesNotMatch(profilePage, /<SocialLinks|socialContent=/);
  assert.doesNotMatch(profileCarousel, /socialContent|aria-label="External profiles"/);
});

test("real videos keep distinct metadata", () => {
  assert.match(tvStrip, /Video \$\{index \+ 1\} of \$\{videos\.length\}/);
  assert.match(tvStrip, /formatVideoDuration\(video\.durationSeconds\)/);
  assert.match(tvStrip, /formatVideoDate\(video\.publishedAt\)/);
});

test("every MyDancr TV dancer destination opens the in-app live profile with the canonical database slug", () => {
  const dancerProfileHref =
    tvFeed.match(/function dancerLiveProfileHref\(video: MyDancrTvVideo\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(
    dancerProfileHref,
    /const city = video\.dancer\.city\.trim\(\) \|\| "Las Vegas";[\s\S]*?const slug = video\.dancer\.slug\.trim\(\);[\s\S]*?`\/\?city=\$\{encodeURIComponent\(city\)\}&profile=\$\{encodeURIComponent\(slug\)\}`[\s\S]*?homeDiscoveryHref\("dancers", city\)/,
  );
  assert.doesNotMatch(
    dancerProfileHref,
    /slugifyLiveProfileName\(video\.dancer\.stageName\)|`\/dancers\/\$\{encodeURIComponent\(slug\)\}`/,
  );
});
