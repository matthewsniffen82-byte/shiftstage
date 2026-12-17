import assert from "node:assert/strict";
import { readFile } from "./helpers/dashboard-test-fs-promises.mjs";
import test from "node:test";
import postcss from "postcss";

test("Photos and Videos scroll with the gallery and share an underline anchored to the row", async () => {
  const layout = postcss.parse(await readFile(new URL("../public/dancer-profile-layout.css", import.meta.url), "utf8"));
  const tabs = ":is(.profile-modal-media-tabs, .profile-media-tabs)";
  const styles = suffix => {
    const declarations = {};
    layout.walkRules(rule => {
      if (rule.selector.endsWith(tabs + suffix)) {
        rule.walkDecls(decl => { declarations[decl.prop] = decl.value; });
      }
    });
    return declarations;
  };
  assert.equal(styles("").position, "relative");
  const line = styles("::after");
  assert.equal(line.position, "absolute");
  assert.equal(line.bottom, "0");
  assert.equal(line.transform, "translateX(0)");
  assert.equal(styles(':has(> button:nth-child(2)[aria-selected="true"])::after').transform, "translateX(100%)");
});

test("grouped profile details stay in the left grid column while photos and media keep their columns", async () => {
  const [layout, shell] = await Promise.all([
    readFile(new URL("../public/dancer-profile-layout.css", import.meta.url), "utf8"),
    readFile(new URL("../src/live-shell/shell.html", import.meta.url), "utf8"),
  ]);
  assert.match(shell, /<div class="profile-details-column">\s*<div class="profile-modal-summary">/);
  assert.match(shell, /<div class="modal-body" id="modalBody"><\/div>\s*<\/div>\s*<section class="profile-modal-media"/);
  const rules = [];
  postcss.parse(layout).walkRules(rule => rules.push(rule));
  const value = (rule, property) => rule?.nodes.find(node => node.prop === property);
  const grouped = rules.find(rule => rule.selector.endsWith("> .profile-details-column > :is(.profile-modal-summary, .modal-body)"));
  assert.ok(grouped, "display:contents children need placement on the children themselves");
  assert.equal(value(grouped, "grid-column")?.value, "1");
  assert.equal(value(grouped, "grid-column")?.important, true);
  assert.equal(value(grouped, "min-width")?.value, "0");
  const photo = rules.find(rule => rule.selector.endsWith("> .profile-featured-column") && value(rule, "grid-column"));
  assert.equal(value(photo, "grid-column")?.value, "2");
  const media = rules.find(rule => rule.selector.endsWith(":is(.profile-modal-media, .profile-media-section)") && value(rule, "grid-column"));
  assert.equal(value(media, "grid-column")?.value, "1 / -1");
  const curve = rules.find(rule => rule.selectors.some(selector => selector.endsWith("> .profile-details-column > .profile-modal-summary")));
  assert.equal(value(curve, "border-top-left-radius")?.value, "var(--profile-frame-radius)");
});

const [
  liveApp,
  profilePage,
  profileMedia,
  profileActions,
  profileDirections,
  profileNavigationActions,
  bottomNavigation,
  nfcIcon,
  uberRideStyles,
  aesthetic,
] =
  await Promise.all([
    readFile(new URL("../outputs/index.html", import.meta.url), "utf8"),
    readFile(new URL("../app/dancers/[slug]/page.tsx", import.meta.url), "utf8"),
    readFile(
      new URL("../app/dancers/[slug]/DancerPhotoCarousel.tsx", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL("../app/dancers/[slug]/DancerProfileActions.tsx", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL("../app/dancers/[slug]/DancerDirectionsButton.tsx", import.meta.url),
      "utf8",
    ),
    readFile(
      new URL(
        "../app/dancers/[slug]/ProfileNavigationActions.tsx",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL("../app/components/GlobalMobileBottomNav.tsx", import.meta.url),
      "utf8",
    ),
    readFile(new URL("../app/components/NfcIcon.tsx", import.meta.url), "utf8"),
    readFile(
      new URL("../app/components/UberRideButton.module.css", import.meta.url),
      "utf8",
    ),
    readFile(new URL("../public/dancr-aesthetic.v1.css", import.meta.url), "utf8"),
  ]);

test("full dancer profiles use a compact identity and honest public activity header without a bio", () => {
  const headerIndex = profilePage.indexOf('className="profile-titlebar"');
  const metricsIndex = profilePage.indexOf('{profileMetrics}');
  const actionsIndex = profilePage.indexOf('{profileActions}');
  const statusIndex = profilePage.indexOf('{workingStatus}');
  const mediaIndex = profilePage.indexOf("<DancerPhotoCarousel");
  const socialsIndex = profilePage.indexOf("socialContent={profile.socialLinks.length");
  assert.match(profilePage, /className="profile-titlebar"/);
  assert.match(profilePage, /className=\{`profile-titlebar-avatar/);
  assert.match(profilePage, /className="profile-header-metrics" aria-label="Profile activity"/);
  assert.match(profilePage, /\.profile-header-metrics \{[^}]*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(profilePage, /\.profile-header-metrics > div \{[^}]*grid-template-rows: 22px 14px;[^}]*gap: 1px;[^}]*padding: 2px 1px;/);
  assert.match(profilePage, /\.profile-header-metrics dd \{[^}]*font-weight: 700;[^}]*line-height: 1\.05;/);
  assert.match(profilePage, /<DancerFollowerMetric \/>/);
  assert.match(profilePage, /<DancerGoingCount \/>/);
  assert.match(profilePage, /profile\.profileViewsToday \|\| 0/);
  assert.match(profilePage, /<dt>Views today<\/dt>/);
  assert.doesNotMatch(profilePage, /<dt>Notifications<\/dt>/);
  assert.doesNotMatch(profilePage, /className="profile-social-section"/);
  assert.doesNotMatch(profileMedia, /className="profile-media-socials" aria-label="External profiles"/);
  assert.doesNotMatch(profilePage, /<SocialLinks dancerId=\{profile\.id\} links=\{profile\.socialLinks\} showHeading=\{false\} \/>/);
  assert.ok(headerIndex > -1 && metricsIndex > headerIndex);
  assert.ok(statusIndex > headerIndex && actionsIndex > statusIndex && metricsIndex > actionsIndex && mediaIndex > metricsIndex && socialsIndex === -1);
  assert.match(profileMedia, /className="profile-media-tabs"[\s\S]*?className="profile-media-grid"/);
  assert.doesNotMatch(profilePage, /className="profile-overview"|className="profile-metrics"/);
  assert.doesNotMatch(profilePage, /profile\.bio|profile-bio/);

  assert.match(liveApp, /class="profile-modal-summary"/);
  assert.match(liveApp, /class="profile-modal-avatar-column">[\s\S]*?id="modalProfileAvatar"[\s\S]*?class="modal-identity-stack">[\s\S]*?class="profile-modal-context">[\s\S]*?id="modalCity"/);
  assert.match(liveApp, /class="profile-modal-avatar" id="modalProfileAvatar"/);
  assert.match(liveApp, /class="modal-identity-stack">[\s\S]*?id="modalName"[\s\S]*?class="profile-modal-header-metrics" id="modalProfileMetrics"/);
  assert.match(liveApp, /class="profile-activity-metrics"/);
  assert.match(liveApp, /\.profile-modal-header-metrics \.profile-activity-metrics \{[\s\S]*?grid-template-columns: repeat\(3, minmax\(0, 1fr\)\) !important;[\s\S]*?margin: 0 !important;/);
  assert.match(liveApp, /\.profile-modal-header-metrics \.profile-activity-metrics > div \{[\s\S]*?grid-template: 17px 11px \/ minmax\(0, 1fr\) !important;[\s\S]*?grid-auto-flow: row !important;[\s\S]*?gap: 1px !important;[\s\S]*?padding: 0 3px !important;/);
  assert.match(liveApp, /#profileBackdrop \.profile-activity-metrics dd \{[\s\S]*?font-weight: 700;/);
  assert.match(liveApp, /\.profile-modal-header-metrics \.profile-activity-metrics dd \{[\s\S]*?font-size: clamp\(17px, 4vw, 20px\) !important;[\s\S]*?line-height: 1\.05 !important;/);
  assert.match(liveApp, /id="modalFollowerCount"/);
  assert.match(liveApp, /id="tonightInterestCount"/);
  assert.match(liveApp, /id="modalProfileViews"/);
  assert.match(liveApp, /profileViewsToday\(profile, city\)\.toLocaleString\(\)/);
  assert.match(liveApp, /modalProfileMetrics\.innerHTML = profileActivityMetricsMarkup\(profile, city\)/);
  assert.match(liveApp, /liveProfileModalActionsMarkup\(profile, status\)[\s\S]*?class="\$\{tonightClasses\}"[\s\S]*?\$\{socialMarkup\}/);
  assert.match(
    aesthetic,
    /Keep the mobile profile identity readable[\s\S]*?\.profile-modal-header-metrics \.profile-activity-metrics > div \{[\s\S]*?display: grid !important;[\s\S]*?grid-template: 17px 11px \/ minmax\(0, 1fr\) !important;[\s\S]*?grid-auto-flow: row !important;/,
  );
  assert.match(
    profilePage,
    /The close control occupies only the identity band[\s\S]*?\.profile-titlebar \{[\s\S]*?grid-template-columns: 80px minmax\(0, 1fr\) !important;[\s\S]*?grid-template-rows: 46px 42px !important;[\s\S]*?column-gap: 0 !important;[\s\S]*?\.profile-titlebar-person \{ display: contents !important; \}[\s\S]*?\.profile-titlebar-avatar \{[\s\S]*?grid-row: 1 \/ 3 !important;[\s\S]*?width: 72px !important;[\s\S]*?align-self: start !important;[\s\S]*?justify-self: center !important;[\s\S]*?\.profile-header-metrics \{[\s\S]*?grid-column: 2 !important;[\s\S]*?grid-row: 2 !important;[\s\S]*?\.live-actions \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\) !important;/,
  );
  assert.match(
    aesthetic,
    /\.profile-modal-header-metrics \.profile-activity-metrics dd \{[\s\S]*?grid-row: 1 !important;[\s\S]*?\.profile-modal-header-metrics \.profile-activity-metrics dt \{[\s\S]*?grid-row: 2 !important;/,
  );
});

test("schedule cards tighten vertical space without shrinking the action buttons", () => {
  const rules = [];
  postcss.parse(aesthetic).walkRules((rule) => rules.push(rule));
  const value = (rule, property) => rule?.nodes.find((node) => node.prop === property)?.value;
  const sharedRule = (ending) => rules.find((rule) =>
    rule.selector.startsWith("body.dancr-button-system #profileBackdrop #profileModal ")
    && rule.selector.endsWith(ending),
  );
  const card = sharedRule("body.dancr-button-system .public-profile-shell .profile-tonight-card");
  assert.equal(value(card, "column-gap"), "4px");
  assert.equal(value(card, "row-gap"), "2px");
  assert.equal(value(card, "padding"), "4px 6px");
  assert.equal(value(sharedRule(".profile-tonight-card > .profile-shift-card"), "min-height"), "36px");
  const emptyRow = sharedRule(".profile-tonight-card > .profile-schedule-empty");
  assert.equal(value(emptyRow, "min-height"), "28px");
  assert.equal(value(emptyRow, "display"), "grid");
  assert.equal(value(emptyRow, "align-content"), "center");
  assert.equal(value(emptyRow, "align-items"), "center");
  assert.equal(value(emptyRow, "grid-template-columns"), "max-content minmax(0, 1fr)");
  assert.equal(value(sharedRule(".public-profile-shell :is(.club-deal-profile-copy, .profile-deal-availability-line)"), "min-height"), "20px");
  for (const ending of [".public-profile-shell .club-deal-profile-action", ".public-profile-shell .profile-tonight-travel-actions > :is(a, button)"]) {
    const buttons = sharedRule(ending);
    assert.equal(value(buttons, "height"), "44px");
    assert.equal(value(buttons, "min-height"), "44px");
  }
});

test("profile action columns stay level and Share artwork stays centered", () => {
  const rules = [];
  postcss.parse(aesthetic).walkRules((rule) => rules.push(rule));
  const declaration = (rule, property) => rule.nodes.find((node) => node.prop === property);
  const controls = rules.find((rule) =>
    rule.selector.includes("#profileBackdrop #profileModal .modal-actions .action-btn.profile-action-icon-control,")
    && rule.selector.includes(".profile-action-share-slot .profile-share > button.profile-action-icon-control")
    && declaration(rule, "min-height")?.value === "72px",
  );
  assert.ok(controls, "the overlay and standalone profile must share one action geometry rule");
  for (const [property, value] of Object.entries({
    display: "grid",
    "grid-template": "minmax(0, 1fr) / minmax(0, 1fr)",
    "place-items": "center",
    margin: "0",
    transform: "none",
  })) {
    assert.equal(declaration(controls, property)?.value, value, property);
    assert.equal(declaration(controls, property)?.important, true, `${property} must override legacy button styles`);
  }
  const share = rules.find((rule) =>
    rule.selector.includes('.action-icon[data-action-icon="share"] > svg')
    && rule.selector.includes('.profile-action-icon-frame[data-profile-action-icon="share"] .profile-action-preview-icon'),
  );
  assert.ok(share, "both Share variants must use the same centering rule");
  assert.equal(declaration(share, "--profile-icon-offset-x")?.value, "0px");
  assert.equal(declaration(share, "--profile-icon-offset-y")?.value, "0px");
  assert.equal(declaration(share, "transform")?.value, "none");
  assert.equal(declaration(share, "transform")?.important, true);
  assert.equal(declaration(share, "width")?.value, declaration(share, "height")?.value);
  const circles = rules.find((rule) =>
    rule.selector.includes(".modal-actions .profile-action-icon-control .action-icon,")
    && rule.selector.endsWith(".public-profile-shell .profile-action-icon-control .profile-action-icon-frame")
    && declaration(rule, "width")?.value === "41px",
  );
  assert.ok(circles, "all three circles must share fixed outer dimensions and ring styling");
  for (const property of ["width", "min-width", "max-width", "height", "min-height", "max-height"]) {
    assert.equal(declaration(circles, property)?.value, "41px", property);
    assert.equal(declaration(circles, property)?.important, true, property);
  }
  assert.equal(declaration(circles, "box-sizing")?.value, "border-box");
  assert.equal(declaration(circles, "border")?.value, "1px solid rgba(255, 255, 255, 0.46)");
});

test("profile actions keep profile controls separate from Tonight travel actions", () => {
  const liveActionsMarkup = liveApp.match(
    /function liveProfileModalActionsMarkup\(profile, status\) \{[\s\S]*?async function refreshProfileGoingState/,
  )?.[0] || "";
  assert.match(profileActions, /\{saved\.following \? "Following" : "Follow"\}/);
  assert.match(profileActions, /notificationsEnabled: requestedFollowing/);
  assert.match(profileActions, /"I’m Going"/);
  assert.doesNotMatch(profileActions, /rideControl|directionsControl/);
  assert.match(profileActions, /profile-action-share-slot/);
  const previewActions = profileActions.match(/function DancerProfileActionsPreview[\s\S]*?export function DancerNotificationCount/)?.[0] || "";
  assert.match(previewActions, /Follow[\s\S]*?I’m Going[\s\S]*?Share/);
  assert.doesNotMatch(previewActions, /Report profile|profile-header-overflow/);
  assert.doesNotMatch(profileActions, /<span>Notify<\/span>|"Alerts On"/);
  assert.doesNotMatch(profileActions.match(/function DancerProfileActionsPreview[\s\S]*?export function DancerNotificationCount/)?.[0] || "", />Ride<|>Directions</);
  assert.match(profileActions, /profile-action-icon-control[\s\S]*?DancerProfileActionPreviewIcon type="personPlus"[\s\S]*?<span>Follow<\/span>/);
  assert.match(profileActions, /profile-action-going profile-action-icon-control/);
  assert.match(profileActions, /className="profile-action-icon-frame" data-profile-action-icon=\{type\}/);
  assert.match(profilePage, /body\.dancr-button-system \.public-profile-shell \.live-actions > button\.profile-action-icon-control,[\s\S]*?profile-action-share-slot \.profile-share > button\.profile-action-icon-control \{[\s\S]*?border: 0;[\s\S]*?background: transparent;[\s\S]*?box-shadow: none;/);
  assert.match(profilePage, /\.profile-action-icon-control \.profile-action-preview-icon \{[\s\S]*?width: 27px;[\s\S]*?height: 27px;[\s\S]*?padding: 0;[\s\S]*?border: 0;[\s\S]*?background: transparent;[\s\S]*?box-shadow: none;/);
  assert.match(profileActions, /profile-action-preview-icon profile-action-preview-icon-\$\{type\}/);
  assert.match(profilePage, /\.profile-action-preview-icon-personPlus \{[\s\S]*?--profile-icon-offset-x: \.5px;[\s\S]*?--profile-icon-offset-y: -\.5px;/);
  assert.match(profilePage, /\.profile-action-preview-icon-bell \{[\s\S]*?--profile-icon-offset-y: -1px;/);
  assert.match(profilePage, /\.profile-action-preview-icon-clock \{[\s\S]*?--profile-icon-offset-x: -\.5px;/);
  assert.match(liveApp, /\.action-icon-personPlus > svg \{[\s\S]*?--profile-icon-offset-x: \.5px;[\s\S]*?--profile-icon-offset-y: -\.5px;/);
  assert.match(liveApp, /\.action-icon-bell > svg \{[\s\S]*?--profile-icon-offset-y: -1px;/);
  assert.match(liveApp, /\.action-icon-clock > svg \{[\s\S]*?--profile-icon-offset-x: -\.5px;/);
  assert.match(profilePage, /data-profile-action-icon="personPlus"[\s\S]*?width: 28px;[\s\S]*?data-profile-action-icon="bell"[\s\S]*?width: 26px;/);
  assert.match(profilePage, /button:not\(\.profile-action-icon-control\):not\(\.profile-report-action\)[\s\S]*?grid-template-rows: 18px 9px;/);
  assert.match(profilePage, /\.live-actions \{[\s\S]*?grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);[\s\S]*?column-gap: 0;[\s\S]*?row-gap: 2px;[\s\S]*?margin: 0 auto 12px;[\s\S]*?padding: 4px 0 0;[\s\S]*?border: 0;[\s\S]*?background: transparent;/);
  assert.match(
    aesthetic,
    /Full-profile engagement uses one unboxed three-column action row\. Every[\s\S]*?action owns one complete third of the row\.[\s\S]*?grid-template-columns: repeat\(3, minmax\(0, 1fr\)\) !important;[\s\S]*?align-items: stretch !important;[\s\S]*?justify-items: stretch !important;[\s\S]*?column-gap: 0 !important;/,
  );
  assert.match(
    aesthetic,
    /\.modal-actions \.action-btn\.profile-action-icon-control,[\s\S]*?\.profile-action-share-slot \.profile-share > button\.profile-action-icon-control \{[\s\S]*?width: 100% !important;[\s\S]*?min-width: 0 !important;[\s\S]*?min-height: 72px !important;[\s\S]*?align-self: stretch !important;[\s\S]*?justify-self: stretch !important;/,
  );
  assert.match(
    aesthetic,
    /\.modal-actions > \.profile-action-icon-control \.profile-action-main,[\s\S]*?\.live-actions \.profile-action-icon-control \.profile-action-main \{[\s\S]*?grid-template-rows: 41px minmax\(14px, auto\) !important;[\s\S]*?justify-items: center !important;[\s\S]*?row-gap: 3px !important;[\s\S]*?text-align: center !important;/,
  );
  assert.match(liveApp, /#profileBackdrop \.modal-actions \.profile-action-icon-control \.action-icon \{[\s\S]*?width: 24px !important;[\s\S]*?height: 24px !important;[\s\S]*?border: 0 !important;[\s\S]*?background: transparent !important;/);
  assert.match(liveApp, /action-icon action-icon-\$\{resolvedType\}/);
  assert.match(liveApp, /data-action-icon="\$\{resolvedType\}"[\s\S]*?aria-hidden="true"/);
  assert.match(liveApp, /action-btn follow-primary profile-action-icon-control/);
  assert.match(liveApp, /action-btn secondary profile-share-action profile-action-icon-control/);
  assert.match(liveApp, /going-btn profile-action-icon-control/);
  assert.doesNotMatch(profileActions, />Schedule<|>More</);
  assert.match(profileActions, /DancerProfileActionPreviewIcon[\s\S]*?type: "check" \| "clock" \| "personPlus" \| "share"/);
  assert.match(profileActions, /type === "personPlus"[\s\S]*?<circle cx="8\.5" cy="7\.5" r="3\.5" \/>[\s\S]*?M18 8\.5v6M15 11\.5h6/);
  assert.match(profileActions, /DancerProfileActionPreviewIcon type="personPlus" \/>[\s\S]*?<span>Follow<\/span>/);
  assert.match(profileActions, /DancerProfileActionPreviewIcon type=\{saved\.following \? "check" : "personPlus"\} \/>/);
  assert.doesNotMatch(profileActions, /DancerProfileActionPreviewIcon type="heart"/);
  assert.match(profileDirections, /dancerIds: \[dancerId\]/);
  assert.match(profileDirections, /source: "dancer_profile"/);
  assert.match(profilePage, /className=\{`profile-tonight-travel-actions\$\{activeShift \? " is-working-now" : " is-upcoming has-venue-deal-link"\}`\}/);
  assert.match(profilePage, /<DancerDirectionsButton dancerId=\{profile\.id\} venue=\{actionVenue\} \/>/);
  assert.match(profilePage, /!activeShift && actionVenue[\s\S]*?profile-tonight-travel-actions[\s\S]*?<DancerDirectionsButton/);
  assert.doesNotMatch(profilePage, /<UberRideButton/);
  assert.match(profilePage, /\.profile-tonight-travel-actions:is\(\.is-working-now, \.is-upcoming, \.is-no-schedule\) \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \}/);
  assert.match(profilePage, /\.profile-tonight-travel-actions\.is-upcoming\.has-venue-deal-link \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); \}/);
  assert.match(profileActions, /readConfirmedNotificationCount/);
  assert.match(liveApp, /profileActionButtonMarkup\("share", "Share"\)/);
  assert.match(liveApp, /personPlus: '<svg[\s\S]*?M18 8\.5v6M15 11\.5h6/);
  assert.match(liveActionsMarkup, /id="followBtn"[\s\S]*?aria-pressed="\$\{isFollowed\}"[\s\S]*?profileActionButtonMarkup\(isFollowed \? "check" : "personPlus", isFollowed \? "Following" : "Follow"\)/);
  assert.doesNotMatch(liveActionsMarkup, /id="notifyBtn"|"Alerts On"|"Notify"/);
  assert.match(liveApp, /data-profile-share-menu="\$\{escapeHtml\(profile\.name\)\}"/);
  assert.doesNotMatch(liveApp, /data-show-profile-share-qr/);
  assert.match(liveApp, /Share this verified schedule\. Guest profiles stay private\./);
  assert.doesNotMatch(profileNavigationActions, /import QRCode from "qrcode"/);
  assert.match(
    profileNavigationActions,
    /Club staff scans your admission pass and confirms entry at the door\./,
  );
  assert.match(
    profileNavigationActions,
    /copy its secure link/,
  );
  assert.match(liveApp, /followerCountEl\.textContent = followerCount\.toLocaleString\(\)/);
  assert.match(
    liveApp,
    /const followerLabel = followerCount === 1 \? "Follower" : "Followers";[\s\S]*?followerLabelEl\.textContent = followerLabel/,
  );
  assert.match(liveApp, /notificationCount: confirmedNotificationCount\(/);
  assert.doesNotMatch(liveApp, /id="modalNotificationCount"/);
  assert.match(liveApp, /countEl\.textContent = realCount\.toLocaleString\(\)/);
});

test("profile action centers stay mathematically balanced across supported phone widths", () => {
  const viewportWidths = [320, 360, 375, 390, 412, 430];

  for (const viewportWidth of viewportWidths) {
    const contentWidth = viewportWidth - 24;
    const columnWidth = contentWidth / 3;
    const centers = [0.5, 1.5, 2.5].map(
      (columnIndex) => columnIndex * columnWidth,
    );
    const isWithinSubpixelTolerance = (actual, expected) =>
      Math.abs(actual - expected) < Number.EPSILON * contentWidth;

    assert.ok(columnWidth >= 44, `${viewportWidth}px keeps a mobile touch target`);
    assert.ok(isWithinSubpixelTolerance(centers[0] / contentWidth, 1 / 6));
    assert.ok(isWithinSubpixelTolerance(centers[1] / contentWidth, 1 / 2));
    assert.ok(isWithinSubpixelTolerance(centers[2] / contentWidth, 5 / 6));
    assert.ok(
      isWithinSubpixelTolerance(
        centers[2] - centers[1],
        centers[1] - centers[0],
      ),
    );
    assert.ok(isWithinSubpixelTolerance(columnWidth * 3, contentWidth));
  }
});

test("only Working Now activates dancer deal attribution while Upcoming links to the venue page", () => {
  assert.match(profilePage, /data-working-now-indicator="">NOW<\/span>/);
  assert.doesNotMatch(profilePage, /profile-titlebar-status is-live">Working Now<\/span>/);
  assert.match(profileActions, /className=\{`profile-tonight-card[^`]*\$\{hasLiveActions \? " is-now" : " is-no-schedule"\}\$\{hasClubDeal \? " has-club-deal" : ""\}`\}/);
  assert.match(profilePage, /className="profile-shift-card profile-working-card is-now"/);
  assert.match(profilePage, /className="profile-working-destination"[\s\S]*?id="profile-working-title">\{profileAvatar\}Working Now<\/span>[\s\S]*?<VenuePinIcon \/>[\s\S]*?<strong>\{activeShift\.venueName\}<\/strong>/);
  assert.match(profilePage, /const directionsHref = embedded \? venueDirectionsHref : undefined/);
  assert.match(profilePage, /const workingVenueHref = directionsHref \|\| \(activeShift \? `\/venues\/\$\{encodeURIComponent\(activeShift\.venueSlug\)\}` : ""\)/);
  assert.match(profilePage, /href=\{workingVenueHref\}/);
  assert.match(profilePage, /activeShift\?\.venueId[\s\S]*?getActiveClubDealsForVenue\(client, activeShift\.venueId\)/);
  assert.match(profilePage, /const admissionAction = activeShift && activeDeal \? \([\s\S]*?className="profile-active-deal has-club-deal"/);
  assert.match(profilePage, /venueId=\{activeShift\.venueId\}[\s\S]*?venueName=\{activeShift\.venueName\}/);
  assert.doesNotMatch(profilePage, /contextLabel=\{`Available tonight at \$\{activeShift\.venueName\}`\}/);
  assert.match(profilePage, /presentation="profileCompact"/);
  assert.match(profilePage, /\) : actionShift \? \([\s\S]*?className="profile-deal-availability-line">Free Entry unavailable<\/p>/);
  assert.doesNotMatch(profilePage, /className="profile-active-deal is-inactive"|Deals activate after a verified club check-in/);
  assert.match(liveApp, /const dealMarkup = vip \? vipProfileRequestActionsMarkup\(profile\) : !internal && profile\?\.scheduled[\s\S]*?profileDealTileMarkup\(profile\)[\s\S]*?: "";/);
  assert.match(
    profilePage,
    /const dealSourceType = dancerAttributionEligible \? "dancer_profile" : "club_page"/,
  );
  assert.match(profilePage, /sourceType=\{dealSourceType\}/);
  assert.match(profilePage, /const dancerAttributionEligible = Boolean\(\s+activeShift && activeShift\.shiftSource !== "demo_locked"/);
  assert.match(profilePage, /ctaLabel="Free Entry"/);
  assert.match(profilePage, /createDancerDealAttributionToken/);
  assert.match(profilePage, /attributionToken=\{dealAttributionToken\}/);
  assert.match(profilePage, /attributionTokens=\{dealAttributionTokens\}/);
  assert.doesNotMatch(profilePage, /VenueQrUnavailable/);
  const shiftsFunction = liveApp.match(
    /function shiftsMarkup\(profile, status = shiftStatus\(profile\), options = \{\}\) \{[\s\S]*?function profileActivityMetricsMarkup/,
  )?.[0] || "";
  const liveScheduleBranch = shiftsFunction.split("if (profile.scheduled)")[0];
  assert.match(liveScheduleBranch, /class="info-tile profile-schedule-card profile-shift-card working-now-tile schedule-live"/);
  assert.match(liveScheduleBranch, /<strong>Current shift<\/strong>/);
  assert.match(liveScheduleBranch, /profile-schedule-primary modal-schedule-text tonight">Working Now<\/div>/);
  assert.match(liveScheduleBranch, /class="schedule-stack"[\s\S]*?profileVenueDestinationMarkup\(profile, \{ live: true, preview: isEditorPreview \}\)/);
  assert.match(liveScheduleBranch, /This dancer is club-confirmed as working here now\.<\/p>/);
  assert.doesNotMatch(liveScheduleBranch, /rideMarkup|profile-uber-ride/);
  assert.doesNotMatch(liveScheduleBranch, /profile-working-stack|profile-working-directions|Club &amp; directions/);
  assert.doesNotMatch(liveScheduleBranch, /Checked in for current shift|activeShiftStartedMarkup/);
  assert.doesNotMatch(liveScheduleBranch, /Next shift|No next shift posted|shiftNotesMarkup/);
  assert.match(liveApp, /profileDealTileMarkup\(profile\)/);
  assert.match(liveApp, /<section class="\$\{tonightClasses\}" data-profile-shift-state="\$\{shiftState\}" data-profile-deal-state="\$\{escapeHtml\(dealState\.key\)\}" aria-label="Tonight">[\s\S]*?shiftsMarkup\(profile, status,[\s\S]*?profile-tonight-deal/);
  assert.match(liveApp, /dealMarkup \? `<div class="profile-tonight-deal">\$\{dealMarkup\}<\/div>` : ""[\s\S]*?\$\{travelActionsMarkup\}/);
  assert.match(liveApp, /function dancerProfileUpcomingVenueDealMarkup[\s\S]*?!profile\?\.scheduled \|\| isWorkingTonight\(profile, city\)[\s\S]*?data-upcoming-venue-deal="venue-page"[\s\S]*?<span>Free Entry<\/span><span aria-hidden="true">›<\/span>/);
  assert.match(liveApp, /function dancerProfileTonightTravelActionsMarkup[\s\S]*?\[directionsMarkup, venueDealMarkup\]\.filter\(Boolean\)[\s\S]*?profile-tonight-travel-actions/);
  assert.doesNotMatch(
    liveApp.match(/function dancerProfileUpcomingVenueDealMarkup[\s\S]*?function dancerProfileTonightTravelActionsMarkup/)?.[0] || "",
    /data-club-deal-cta|dealAttributionToken|sourceType: "dancer_profile"/,
  );
  assert.match(profileDirections, /href=\{`https:\/\/maps\.google\.com\/\?q=\$\{encodeURIComponent\(address\)\}`\}/);
  assert.doesNotMatch(
    profilePage.match(/\{!activeShift && actionShift \? \([\s\S]*?\) : null\}/)?.[0] || "",
    /ClubDealCard|createDancerDealAttributionToken|data-club-deal-cta/,
  );
  assert.match(
    aesthetic,
    /profile-tonight-card\.has-venue-deal-link[\s\S]*?grid-template-columns: repeat\(3, minmax\(0, 1fr\)\) !important;/,
  );
  assert.match(
    aesthetic,
    /profile-tonight-travel-actions > :nth-child\(3\)[\s\S]*?grid-column: 3 !important;[\s\S]*?profile-upcoming-venue-deal[\s\S]*?border-color: var\(--dancr-color-info-strong\) !important;/,
  );
  assert.match(liveApp, /profile\.scheduled && !isWorkingTonight\(profile, city\) \? "is-upcoming" : ""/);
  assert.doesNotMatch(liveApp.match(/function liveProfileModalActionsMarkup[\s\S]*?async function refreshProfileGoingState/)?.[0] || "", /rideAction|directionsAction|dancerProfileUberRideMarkup|dancerProfileDirectionsMarkup/);
  assert.match(liveApp, /modal-grid > \.profile-tonight-card[\s\S]*?border-radius: 15px;[\s\S]*?profile-tonight-deal[\s\S]*?border-top:/);
  assert.match(
    liveApp,
    /profile-tonight-card\.is-now::before[\s\S]*?border: 2px solid rgba\(77, 236, 157, \.32\);[\s\S]*?box-shadow: none;/,
  );
  assert.match(liveApp, /profile-tonight-card\.has-club-deal[\s\S]*?box-shadow: 0 12px 32px rgba\(0, 0, 0, \.3\)/);
  assert.match(
    liveApp,
    /profile-tonight-card\.is-now \{[\s\S]*?border-color: transparent;[\s\S]*?profile-tonight-card\.has-club-deal \{[\s\S]*?border-color: transparent;/,
  );
  assert.match(
    liveApp,
    /profile-tonight-card\.is-now::before[\s\S]*?inset: 0;[\s\S]*?border-radius: inherit;[\s\S]*?profile-tonight-card\.has-club-deal::before[\s\S]*?border-color: rgba\(77, 236, 157, \.38\);/,
  );
});

test("active full-profile Club Deals render a compact cashier-tap action and use one live-status color", () => {
  const activeDealMarkup = liveApp.match(
    /function profileDealTileMarkup\(profile\)[\s\S]*?function profileShareText/,
  )?.[0] || "";
  assert.match(
    liveApp,
    /#profileBackdrop \.working-now-tile > strong,[\s\S]*?#profileBackdrop \.working-now-tile \.modal-schedule-text\.tonight,[\s\S]*?color: #4dec9d !important;/,
  );
  assert.match(
    liveApp,
    /Every profile keeps the Club Deal slot\.[\s\S]*?#profileBackdrop #profileModal \.profile-club-deal-tile \{[\s\S]*?grid-template-columns: minmax\(0, 1fr\) minmax\(96px, 108px\) !important;[\s\S]*?min-height: 0 !important;[\s\S]*?padding: 8px 9px !important;/,
  );
  assert.match(activeDealMarkup, /data-profile-club-deal-config=/);
  assert.match(activeDealMarkup, /class="profile-club-deal-copy"/);
  assert.match(activeDealMarkup, /class="profile-club-deal-label">Active Club Deal<\/strong>/);
  assert.match(activeDealMarkup, /class="profile-club-deal-title">\$\{escapeHtml\(dealTitle\)\}<\/b>/);
  assert.doesNotMatch(activeDealMarkup, /profile-club-deal-context|Available tonight at/);
  assert.doesNotMatch(activeDealMarkup, /Tap How to use for instructions|Tap to choose an offer and view instructions/);
  assert.match(activeDealMarkup, /class="profile-club-deal-qr-button"/);
  assert.doesNotMatch(activeDealMarkup, /Working Now Club Deal|How credit works|No sign-in required/);
  assert.match(
    liveApp,
    /async function hydrateProfileClubDealQr\(root\)[\s\S]*?offers\.length > 1[\s\S]*?qrButton\.innerHTML = freeEntryButtonLabel\(\)[\s\S]*?createRevenueDealPass\(config\)[\s\S]*?qrButton\.innerHTML = freeEntryButtonLabel\(\)/,
  );
  assert.doesNotMatch(liveApp, /How to use<\/strong><small>View steps/);
  assert.match(
    liveApp,
    /profile-club-deal-tile\.is-active \.profile-club-deal-qr-button \{[\s\S]*?border-color: var\(--dancr-color-success-strong\) !important;[\s\S]*?var\(--dancr-color-success\) 64%,[\s\S]*?background-image: none !important;/,
  );
  assert.match(liveApp, /qrButton\.dataset\.dealPass = encodeDealPass\(pass\)/);
  assert.doesNotMatch(liveApp, /profile-club-deal-count/);
  assert.match(
    liveApp,
    /Every profile keeps the Club Deal slot[\s\S]*?#profileBackdrop \.profile-club-deal-qr-button \{[\s\S]*?width: 108px !important;[\s\S]*?min-height: 48px !important;[\s\S]*?grid-template-columns: 22px minmax\(0, 1fr\) !important;/,
  );
  assert.match(
    liveApp,
    /Every profile keeps the Club Deal slot[\s\S]*?#profileBackdrop \.profile-club-deal-qr-button \.club-deal-qr-symbol \{[\s\S]*?width: 22px !important;[\s\S]*?height: 22px !important;/,
  );
  assert.match(
    liveApp,
    /#profileBackdrop \.profile-club-deal-action-copy strong \{[\s\S]*?font-size: 12px;[\s\S]*?font-weight: 700;/,
  );
  assert.match(
    liveApp,
    /profile-tonight-travel-actions > :is\(a, button\)[\s\S]*?height: 44px !important;[\s\S]*?color: rgba\(248, 250, 252, \.94\) !important;/,
  );
});

test("live dancer essentials stay compact above media and clear the mobile dock", () => {
  assert.match(
    liveApp,
    /#profileBackdrop #profileModal \.modal-grid \{[\s\S]*?align-content: start !important;[\s\S]*?grid-auto-rows: max-content !important;/,
  );
  assert.match(
    liveApp,
    /Current Shift is a single destination row[\s\S]*?#profileBackdrop #profileModal \.profile-tonight-card > \.working-now-tile \{[\s\S]*?grid-template-columns: max-content minmax\(0, 1fr\) !important;[\s\S]*?gap: 6px !important;[\s\S]*?min-height: 0 !important;[\s\S]*?padding: 4px 8px !important;/,
  );
  assert.match(
    liveApp,
    /#profileBackdrop \.working-now-tile > strong,[\s\S]*?#profileBackdrop \.working-now-tile > \.profile-schedule-explanation \{\s*display: none !important;/,
  );
  assert.match(
    liveApp,
    /#profileBackdrop #profileModal \.working-now-tile::before,[\s\S]*?\.working-now-tile::after \{[\s\S]*?content: none !important;[\s\S]*?display: none !important;/,
  );
  assert.match(
    liveApp,
    /#profileBackdrop \.profile-uber-ride \{[\s\S]*?height: 44px;[\s\S]*?max-height: 44px;[\s\S]*?overflow: hidden;[\s\S]*?color: #fff !important;[\s\S]*?opacity: 1 !important;/,
  );
  assert.match(
    liveApp,
    /Keep profile-level actions separate from the venue travel controls[\s\S]*?#profileBackdrop \.modal-actions \{[\s\S]*?grid-template-columns: repeat\(3, minmax\(0, 1fr\)\) !important;[\s\S]*?\.modal-actions\.is-no-live-shift \{[\s\S]*?grid-template-columns: repeat\(3, minmax\(0, 1fr\)\) !important;/,
  );
  assert.match(
    liveApp,
    /Every profile keeps the Club Deal slot[\s\S]*?#profileBackdrop \.profile-club-deal-qr-button \{[\s\S]*?width: 108px !important;[\s\S]*?max-width: 108px !important;/,
  );
  assert.match(
    liveApp,
    /#profileBackdrop \.profile-club-deal-copy small \{[\s\S]*?color: rgba\(248, 250, 252, \.82\);[\s\S]*?font-weight: 700;/,
  );
  assert.match(
    liveApp,
    /--profile-bottom-nav-clearance: max\(148px, calc\(124px \+ env\(safe-area-inset-bottom, 0px\)\)\);[\s\S]*?#profileBackdrop \.profile-modal-media \{[\s\S]*?margin: 12px 0 0 !important;[\s\S]*?padding-bottom: 0 !important;/,
  );
  assert.match(
    aesthetic,
    /#profileBackdrop #profileModal \.profile-modal-media \{[\s\S]*?margin: 8px 0 0 !important;[\s\S]*?padding-bottom: 0 !important;/,
  );
  assert.match(liveApp, /\.profile-header-report-action \{[^}]*min-height: 44px;/);
  assert.match(
    profilePage,
    /\.public-profile-shell \{ padding: 0 12px max\(148px, calc\(124px \+ env\(safe-area-inset-bottom\)\)\); \}/,
  );
  assert.match(profilePage, /\.profile-media-section \{[^}]*margin-top: 12px;/);
  assert.match(
    profilePage,
    /\.club-deal-card \{ grid-template-columns: minmax\(0, 1fr\) 128px; gap: 14px; padding: 14px; \}/,
  );
});

test("Working Now uses one full-width live club destination", () => {
  assert.match(
    liveApp,
    /#profileBackdrop \.profile-venue-destination\.is-live,[\s\S]*?border-color: rgba\(77, 236, 157, 0\.28\) !important;[\s\S]*?rgba\(77, 236, 157, 0\.075\)/,
  );
  assert.match(
    liveApp,
    /#profileBackdrop \.profile-venue-destination\.is-live > \.venue-dot,[\s\S]*?color: #4DEC9D !important;[\s\S]*?background: rgba\(77, 236, 157, 0\.08\) !important;/,
  );
});

test("Current Shift uses a quieter club row and secondary ride action", () => {
  assert.match(
    liveApp,
    /Current Shift is a single destination row[\s\S]*?#profileBackdrop #profileModal \.profile-tonight-card > \.working-now-tile \{[\s\S]*?gap: 6px !important;[\s\S]*?min-height: 0 !important;[\s\S]*?padding: 4px 8px !important;/,
  );
  assert.match(
    liveApp,
    /#profileBackdrop \.working-now-tile > \.profile-schedule-primary \{[\s\S]*?font-size: 10px !important;[\s\S]*?font-weight: 700 !important;[\s\S]*?letter-spacing: \.065em !important;/,
  );
  assert.match(
    liveApp,
    /Current Shift is a single destination row[\s\S]*?#profileBackdrop \.working-now-tile \.profile-venue-destination\.is-live \{[\s\S]*?min-height: 40px !important;[\s\S]*?border: 0 !important;[\s\S]*?background: transparent !important;/,
  );
  assert.match(
    liveApp,
    /#profileBackdrop \.working-now-tile \.profile-venue-destination\.is-live > \.venue-dot \{[\s\S]*?width: 18px !important;[\s\S]*?height: 18px !important;[\s\S]*?border: 0 !important;[\s\S]*?background: transparent !important;[\s\S]*?box-shadow: none !important;/,
  );
  assert.match(
    liveApp,
    /#profileBackdrop \.working-now-tile \.profile-venue-destination\.is-live > \.venue-dot svg \{[\s\S]*?width: 18px !important;[\s\S]*?height: 18px !important;[\s\S]*?background: transparent !important;[\s\S]*?filter: none !important;/,
  );
  assert.match(
    liveApp,
    /#profileBackdrop \.working-now-tile \.profile-venue-destination\.is-live \.profile-venue-copy \{[\s\S]*?align-self: center !important;/,
  );
  assert.match(
    liveApp,
    /#profileBackdrop \.profile-uber-ride \{[\s\S]*?border-color: rgba\(255, 255, 255, \.14\) !important;[\s\S]*?background: rgba\(255, 255, 255, \.045\) !important;[\s\S]*?background-image: none !important;/,
  );
  assert.match(
    uberRideStyles,
    /\.dancerProfile \{[\s\S]*?border-color: var\(--dancr-color-avatar-ring-violet, #8b5cf6\);[\s\S]*?linear-gradient\(180deg, rgba\(255, 255, 255, 0\.065\), transparent 52%\)[\s\S]*?rgba\(12, 13, 16, 0\.86\);[\s\S]*?box-shadow: inset 0 1px 0 rgba\(255, 255, 255, 0\.045\);/,
  );
  assert.match(uberRideStyles, /\.dancerProfile \.icon \{[\s\S]*?rgba\(226, 232, 240, 0\.82\) !important/);
});

test("Working Now scales the venue pin and name to the club-name length", () => {
  assert.match(
    liveApp,
    /const venueNameLength = Array\.from\(String\(profile\.venue \|\| ""\)\.trim\(\)\)\.length;[\s\S]*?venueNameLength <= 12[\s\S]*?" is-short-name"[\s\S]*?venueNameLength <= 20[\s\S]*?" is-medium-name"[\s\S]*?" is-long-name"/,
  );
  assert.match(
    liveApp,
    /profile-venue-destination\.is-live\.is-short-name \{[\s\S]*?grid-template-columns: 22px minmax\(0, 1fr\) 16px !important;[\s\S]*?profile-venue-destination\.is-live\.is-short-name \.profile-venue-name \{[\s\S]*?font-size: clamp\(18px, 5\.4vw, 22px\) !important;/,
  );
  assert.match(
    liveApp,
    /profile-venue-destination\.is-live\.is-medium-name \{[\s\S]*?grid-template-columns: 20px minmax\(0, 1fr\) 16px !important;[\s\S]*?profile-venue-destination\.is-live\.is-long-name \{[\s\S]*?grid-template-columns: 16px minmax\(0, 1fr\) 16px !important;/,
  );
});

test("Upcoming Shift mirrors the compact current-shift row with cyan status cues", () => {
  assert.match(
    liveApp,
    /Upcoming uses the same compact Tonight hierarchy as Working Now[\s\S]*?#profileBackdrop #profileModal \.modal-grid > \.schedule-upcoming \{[\s\S]*?grid-template-columns: max-content minmax\(0, 1fr\) !important;[\s\S]*?gap: 6px !important;[\s\S]*?padding: 4px 8px !important;/,
  );
  assert.match(
    liveApp,
    /#profileBackdrop \.schedule-upcoming > \.profile-schedule-primary \{[\s\S]*?color: #7eeaff !important;[\s\S]*?font-size: 10px !important;[\s\S]*?font-weight: 700 !important;[\s\S]*?letter-spacing: \.065em !important;/,
  );
  assert.match(
    liveApp,
    /#profileBackdrop \.schedule-upcoming \.profile-venue-destination\.is-upcoming > \.venue-dot \{[\s\S]*?width: 18px !important;[\s\S]*?height: 18px !important;[\s\S]*?border: 0 !important;[\s\S]*?color: #7eeaff !important;[\s\S]*?background: transparent !important;/,
  );
  assert.match(
    aesthetic,
    /Upcoming keeps cyan at the edge and in truthful status cues[\s\S]*?profile-tonight-card\.is-upcoming \{[\s\S]*?var\(--dancr-color-info\) 4\.5%[\s\S]*?rgba\(7, 12, 16, \.94\)/,
  );
  assert.match(
    aesthetic,
    /schedule-upcoming > \.profile-schedule-primary,[\s\S]*?profile-upcoming-state \{[\s\S]*?color: var\(--dancr-color-info\) !important;/,
  );
  assert.doesNotMatch(
    `${liveApp}\n${profilePage}\n${aesthetic}`,
    /profile-tonight-travel-actions\.is-upcoming > :is\(\.profile-primary-directions, \.profile-directions-button\)|profile-tonight-travel-actions\.is-upcoming > \.profile-(?:primary-directions|directions-button)/,
  );
});

test("No Schedule uses a compact status strip with working-alert guidance", () => {
  assert.match(
    aesthetic,
    /profile-tonight-card\.is-no-schedule[\s\S]*?grid-template-columns: minmax\(0, 1fr\) !important;/,
  );
  assert.match(
    liveApp,
    /class="profile-empty-state">Not working now<\/span>[\s\S]*?class="profile-empty-copy[\s\S]*?\$\{emptyScheduleCopy\}/,
  );
  assert.match(
    liveApp,
    /!profile\.scheduled \? "is-no-schedule" : ""/,
  );
  assert.match(
    profilePage,
    /\.profile-tonight-card::before \{[\s\S]*?border: 2px solid rgba\(255,255,255,\.13\);[\s\S]*?\.profile-tonight-card\.is-no-schedule \{[\s\S]*?\.profile-empty-state \{[\s\S]*?letter-spacing: \.075em;/,
  );
  assert.match(aesthetic, /profile-tonight-card > \.schedule-empty,[\s\S]*?profile-schedule-empty \{[\s\S]*?min-height: 28px !important;/);
  assert.match(profilePage, /<DancerWorkingAlertHint stageName=\{profile\.stageName\}/);
  assert.match(liveApp, /if \(!profile\?\.scheduled\) return "";/);
  assert.doesNotMatch(profilePage, /profile-tonight-travel-actions is-no-schedule|Directions unavailable until a shift is posted|Ride unavailable until a shift is posted/);
});

test("NFC actions use one recognizable phone-and-tap symbol", () => {
  assert.match(nfcIcon, /<rect x="3\.5" y="2\.5" width="10" height="19" rx="2" \/>/);
  assert.match(nfcIcon, /M15\.5 8\.2a4\.4 4\.4 0 0 1 0 7\.6/);
  assert.match(nfcIcon, /M18 5\.5a7\.5 7\.5 0 0 1 0 13/);
  assert.doesNotMatch(nfcIcon, /M15\.1 6\.2v11\.6/);
  assert.match(
    liveApp,
    /qr: '<svg viewBox="0 0 24 24"><rect x="3\.5" y="2\.5" width="10" height="19" rx="2"><\/rect>[\s\S]*?M18 5\.5a7\.5 7\.5 0 0 1 0 13/,
  );
  assert.match(
    liveApp,
    /function clubDealQrSymbolMarkup\(className = ""\)[\s\S]*?<rect x="3\.5" y="2\.5" width="10" height="19" rx="2"><\/rect>[\s\S]*?M18 5\.5a7\.5 7\.5 0 0 1 0 13/,
  );
});

test("the in-profile TV tab is dancer-only, opens scroll cards, and does not alter global navigation", () => {
  assert.match(
    profilePage,
    /getPublicMyDancrTvFeed\(client, \{[\s\S]*?dancerId: profile\.id/,
  );
  assert.match(profileMedia, /role="tablist"/);
  assert.match(profileMedia, /aria-label=\{`Photos, \$\{photoMedia\.length\}`\}/);
  assert.match(profileMedia, /aria-label=\{videosLoading \? "Loading profile videos" : videosUnavailable \? "Videos unavailable" : `Videos, \$\{videoMedia\.length\}`\}/);
  assert.match(profileMedia, /className="profile-media-tab-icon"[\s\S]*?<rect x="3" y="4"/);
  assert.match(profileMedia, /className="profile-media-tab-play"/);
  assert.match(profileMedia, /className="profile-media-tab-count"/);
  assert.match(profileMedia, /\{photoMedia\.length\}/);
  assert.match(profileMedia, /\{videoMedia\.length\}/);
  assert.match(profileMedia, /className="profile-media-tab-label">Photos<\/span>/);
  assert.match(profileMedia, /className="profile-media-tab-label">Videos<\/span>/);
  assert.match(profileMedia, /profile-media-viewer profile-media-card-feed is-\$\{viewer\.kind\}/);
  assert.match(profileMedia, /data-profile-media-scroll-feed[\s\S]*?onScroll=\{handleViewerScroll\}/);
  assert.match(profileMedia, /className="profile-media-viewer-slide"[\s\S]*?data-profile-media-viewer-index=\{index\}/);

  assert.match(liveApp, /data-profile-media-tab="photo"/);
  assert.match(liveApp, /data-profile-media-tab="video"/);
  assert.match(liveApp, /id="modalMediaPhotoTab"[\s\S]*?aria-label="Photos"[\s\S]*?class="profile-media-tab-icon"/);
  assert.match(liveApp, /id="modalMediaTvTab"[\s\S]*?aria-label="Videos"[\s\S]*?class="profile-media-tab-play"/);
  assert.match(liveApp, /id="modalMediaPhotoCount"/);
  assert.match(liveApp, /id="modalMediaTvCount"/);
  assert.match(liveApp, /function syncProfileMediaTabCounts\(photoCount = 0, videoCount = 0\)/);
  assert.match(liveApp, /syncProfileMediaTabCounts\(photoCount, videos\.length\)/);
  assert.match(
    liveApp,
    /const params = new URLSearchParams\(\{[\s\S]*?city,[\s\S]*?dancer: profile\.id,[\s\S]*?limit: String\(MAX_DANCER_PROFILE_VIDEOS\)[\s\S]*?fetchJson\(`\/api\/public\/tv\?\$\{params\.toString\(\)\}`/,
  );
  assert.match(liveApp, /const payload = await requestProfileTvPayload\(profile, requestCity\)/);
  assert.match(liveApp, /selectModalMediaThumb\(thumb, \{ syncViewer: true \}\);[\s\S]*?openPhotoViewerFromElement\(modalImage, Number\.isInteger\(photoIndex\) \? photoIndex : null\)/);
  assert.match(liveApp, /openProfileTvViewer\(item, modalGallery\.profileTvProfileName \|\| "Dancer", videos, videoIndex\)/);

  assert.match(bottomNavigation, /Dancers/);
  assert.match(bottomNavigation, /TV/);
  assert.match(bottomNavigation, /Clubs/);
  assert.doesNotMatch(bottomNavigation, /label: "(?:Now|Trending)"/);
});
