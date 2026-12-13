import assert from "node:assert/strict";
import { readFile } from "./helpers/dashboard-test-fs-promises.mjs";
import test from "node:test";

const [liveApp, aesthetic, profilePage, profileActions, socialLinks, profileMedia] = await Promise.all([
  readFile(new URL("../outputs/index.html", import.meta.url), "utf8"),
  readFile(new URL("../public/dancr-aesthetic.v1.css", import.meta.url), "utf8"),
  readFile(new URL("../app/dancers/[slug]/page.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/dancers/[slug]/DancerProfileActions.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/dancers/[slug]/SocialLinks.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/dancers/[slug]/DancerPhotoCarousel.tsx", import.meta.url), "utf8"),
]);

const compactLayout = aesthetic.match(
  /\/\* Full-profile engagement uses one unboxed three-column action row\.[\s\S]*?(?=\/\* Production TV-card branding)/,
)?.[0] || "";

const socialFunctionSource = liveApp.match(
  /function socialLinksMarkup\(profile, options = \{\}\) \{[\s\S]*?(?=\n    function approvedDancerShiftVenues)/,
)?.[0] || "";

const platforms = ["instagram", "tiktok", "snapchat", "onlyfans", "x"].map((key) => ({
  key,
  label: key === "x" ? "X" : key[0].toUpperCase() + key.slice(1),
}));

const renderSocialLinks = new Function(
  "socialPlatforms",
  "normalizeSubmittedSocials",
  "normalizedReviewStatus",
  "socialIconMarkup",
  `${["escapeHtml", "safeExternalHref"].map(name => {
    const helper = liveApp.match(new RegExp("    function " + name + "\\([^]*?\\n    \\}"))?.[0];
    assert.ok(helper, name);
    return helper;
  }).join("\n")}\n${socialFunctionSource}; return socialLinksMarkup;`,
)(
  platforms,
  () => [],
  (status) => status,
  (platform) => `<svg data-platform="${platform}"></svg>`,
);

test("zero-social profiles reserve no social DOM or layout space", () => {
  assert.match(socialLinks, /if \(!links\.length\) return null;/);
  assert.doesNotMatch(
    profilePage,
    /socialContent=\{profile\.socialLinks\.length \? \([\s\S]*?<SocialLinks dancerId=\{profile\.id\} links=\{profile\.socialLinks\} showHeading=\{false\} \/>[\s\S]*?: null\}/,
  );
  assert.doesNotMatch(profileMedia, /\{socialContent \? \([\s\S]*?className="profile-media-socials"[\s\S]*?: null\}/);
  assert.equal(renderSocialLinks({ socials: {} }), "");
  assert.equal(renderSocialLinks({ socials: {} }, { preview: true }), "");
  assert.doesNotMatch(socialFunctionSource, /No profiles posted|social placeholder|empty social/i);
  assert.match(
    compactLayout,
    /\.profile-media-socials \{[^}]*min-height: 0 !important;[^}]*margin: 0 !important;[^}]*padding: 2px 0 !important;/,
  );
});

test("one through the maximum supported social count renders only real links in one compact row", () => {
  for (let count = 1; count <= platforms.length; count += 1) {
    const socials = Object.fromEntries(
      platforms.slice(0, count).map(({ key }) => [key, `https://example.com/${key}`]),
    );
    const markup = renderSocialLinks({ name: "Dynamic Dancer", socials });
    assert.equal((markup.match(/class="social-link /g) || []).length, count);
    for (const { key } of platforms.slice(0, count)) {
      assert.match(markup, new RegExp(`social-${key}`));
    }
    for (const { key } of platforms.slice(count)) {
      assert.doesNotMatch(markup, new RegExp(`social-${key}`));
    }
  }

  assert.match(socialLinks, /\{links\.map\(\(link\) =>/);
  assert.match(compactLayout, /\.profile-media-socials \.social-list \{[\s\S]*?width: fit-content !important;[\s\S]*?flex-wrap: nowrap !important;[\s\S]*?justify-content: center !important;[\s\S]*?gap: 0 !important;/);
  assert.match(compactLayout, /\.profile-media-socials \.social-list a \{[\s\S]*?width: 44px !important;[\s\S]*?height: 44px !important;/);
  assert.match(compactLayout, /\.profile-media-socials \.social-list a::before \{[^}]*inset: 6px !important;[^}]*border: 1px solid transparent !important;/);
  assert.match(compactLayout, /\.profile-media-socials \.social-list a svg \{[^}]*width: 20px !important;[^}]*height: 20px !important;/);
});

test("all schedule states share the same compact header, three actions, status, and unified media order", () => {
  const liveGrid = liveApp.match(
    /function profileModalGridMarkup\(profile, options = \{\}\) \{[\s\S]*?(?=\n    function profileActionButtonMarkup)/,
  )?.[0] || "";
  const liveActions = liveApp.match(
    /function liveProfileModalActionsMarkup\(profile, status\) \{[\s\S]*?(?=\n    async function refreshProfileGoingState)/,
  )?.[0] || "";
  const actionsIndex = liveGrid.indexOf("liveProfileModalActionsMarkup");
  const statusIndex = liveGrid.indexOf('class="${tonightClasses}"');
  const mediaSocialIndex = liveApp.indexOf('class="profile-media-socials" id="modalMediaSocials"');
  const mediaTabsIndex = liveApp.indexOf('class="profile-modal-media-tabs"');

  assert.ok(actionsIndex > -1 && statusIndex > actionsIndex);
  assert.ok(mediaSocialIndex > -1 && mediaTabsIndex > mediaSocialIndex);
  assert.doesNotMatch(liveGrid, /\$\{socialMarkup\}/);
  assert.match(liveApp, /modalMediaSocials\.replaceChildren\(\);[\s\S]*?modalMediaSocials\.hidden = true;/);
  assert.doesNotMatch(liveGrid, /profileActivityMetricsMarkup/);
  assert.match(liveApp, /modalProfileMetrics\.innerHTML = profileActivityMetricsMarkup\(profile, city\)/);
  assert.match(liveActions, /Follow[\s\S]*?Share/);
  assert.match(liveGrid, /aria-label="Tonight">[\s\S]*?liveProfileGoingActionsMarkup\(profile\)[\s\S]*?<\/section>/);
  assert.match(liveApp, /function liveProfileGoingActionsMarkup\(profile\)[\s\S]*?id="goingBtn"[\s\S]*?aria-label="Plan your visit">\$\{goingButton\}/);
  assert.doesNotMatch(liveActions, /id="notifyBtn"|"Alerts On"|"Notify"/);
  assert.doesNotMatch(liveActions, /Report profile|profile-report-action/);
  assert.match(liveApp, /class="profile-header-report-action" id="reportBtn"[^>]*aria-label="Report profile"[^>]*><svg[^>]*>[\s\S]*?M5 21V4[\s\S]*?<\/svg><span>Report profile<\/span><\/button>/);
  assert.doesNotMatch(liveApp, /class="profile-modal-report-link"/);
  assert.match(liveApp, /class="profile-modal-header-controls">[\s\S]*?id="modalClose"[\s\S]*?class="profile-options"[\s\S]*?id="reportBtn"/);
  assert.match(liveActions, /isWorkingNow \? "is-working-now" : profile\?\.scheduled \? "is-upcoming-shift" : "is-no-live-shift"/);
  assert.match(profileActions, /hasLiveActions \? " has-live-shift" : hasScheduledActions \? " has-upcoming-shift" : " is-no-live-shift"/);
  assert.match(
    compactLayout,
    /\.modal-actions,[\s\S]*?\.live-actions \{[\s\S]*?width: min\(100%, 760px\) !important;[\s\S]*?grid-template-columns: repeat\(3, minmax\(0, 1fr\)\) !important;[\s\S]*?justify-content: stretch !important;[\s\S]*?column-gap: 0 !important;[\s\S]*?margin: 0 auto 12px !important;/,
  );
});

test("selected actions, dynamic stats, and all existing action handlers remain intact", () => {
  assert.match(profileActions, /aria-pressed=\{saved\.following\}/);
  assert.match(profileActions, /notificationsEnabled: requestedFollowing/);
  assert.match(profileActions, /aria-pressed=\{actionShift \? isGoing : undefined\}/);
  assert.match(profileActions, /export function DancerReportControl/);
  assert.match(profileActions, /onClick=\{openReport\}/);
  assert.match(profileActions, /onReason=\{\(reason\) => void submitReport\(reason\)\}/);
  assert.match(profileActions, /shareControl/);
  assert.match(liveApp, /followerCount === 1 \? "Follower" : "Followers"/);
  assert.match(liveApp, /tonightInterestCount\(profile\)\.toLocaleString\(\)/);
  assert.match(liveApp, /profileViewsToday\(profile, city\)\.toLocaleString\(\)/);
  assert.match(profileActions, /className="profile-header-report-action"/);
  assert.match(profileActions, /aria-haspopup="dialog"[\s\S]*?onClick=\{openReport\}/);
  assert.match(profileActions, /targetType: "dancer_profile"/);
});

test("iPhone profiles keep outer hit areas unboxed while icons retain neutral glass", () => {
  for (const source of [aesthetic, liveApp]) {
    assert.match(source, /iPhone WebKit can composite (?:the )?transparent profile/);
    assert.match(
      source,
      /@supports \(-webkit-touch-callout: none\) \{[\s\S]*?\.profile-modal-header-metrics,[\s\S]*?\.profile-activity-metrics > div,[\s\S]*?\.modal-actions > \.action-btn\.profile-action-icon-control[\s\S]*?background: transparent !important;[\s\S]*?box-shadow: none !important;[\s\S]*?-webkit-backdrop-filter: none !important;/,
    );
    assert.match(
      source,
      /\.modal-actions > \.action-btn\.profile-action-icon-control[\s\S]*?-webkit-appearance: none !important;[\s\S]*?-webkit-tap-highlight-color: transparent;/,
    );
  }

  assert.match(
    aesthetic,
    /modal-actions \.profile-action-icon-control \.action-icon,[\s\S]*?profile-action-icon-control \.profile-action-icon-frame \{[\s\S]*?border-radius: 50% !important;[\s\S]*?background-color: rgba\(18, 18, 28, 0\.38\) !important;[\s\S]*?-webkit-backdrop-filter: blur\(16px\) saturate\(1\.18\) !important;/,
  );
});

test("profile action columns never render legacy rectangular gloss overlays", () => {
  const overlayReset = aesthetic.match(
    /\/\* Keep legacy button gloss[\s\S]*?\n\}/,
  )?.[0] || "";
  const actionScopes = [
    "body.dancr-button-system #profileBackdrop #profileModal .modal-actions .action-btn.profile-action-icon-control",
    "body.dancr-button-system .public-profile-shell .live-actions > button.profile-action-icon-control",
    "body.dancr-button-system .public-profile-shell .profile-action-share-slot .profile-share > button.profile-action-icon-control",
  ];

  for (const scope of actionScopes) {
    for (const pseudo of ["::before", "::after"]) {
      assert.ok(overlayReset.includes(`${scope}${pseudo}`), `Missing overlay reset: ${scope}${pseudo}`);
    }
  }
  assert.match(overlayReset, /content: none !important;/);
  assert.match(overlayReset, /display: none !important;/);
  assert.doesNotMatch(overlayReset, /\.action-icon::|\.profile-action-icon-frame::/);
  assert.ok(liveApp.includes(".profile-modal .modal-actions .action-btn:not(.profile-action-icon-control):before {"));
  assert.ok(!liveApp.includes(".profile-modal .modal-actions .action-btn:before {"));
});

test("stats and media tabs are compact without changing dynamic media behavior", () => {
  assert.match(
    compactLayout,
    /\.profile-activity-metrics > div,[\s\S]*?\.profile-metrics > div \{[\s\S]*?display: flex !important;[\s\S]*?align-items: baseline !important;[\s\S]*?padding: 3px 2px !important;/,
  );
  assert.match(
    compactLayout,
    /\.profile-modal-media-tabs,[\s\S]*?\.profile-media-tabs \{[\s\S]*?min-height: 46px !important;/,
  );
  assert.match(
    compactLayout,
    /\.profile-modal-media-tabs button,[\s\S]*?\.profile-media-tabs button \{[\s\S]*?min-height: 46px !important;[\s\S]*?background: transparent !important;[\s\S]*?box-shadow: none !important;/,
  );
  assert.match(compactLayout, /\.profile-media-tab-icon \{[\s\S]*?width: 20px !important;[\s\S]*?height: 20px !important;/);
  assert.match(compactLayout, /button\.active,[\s\S]*?background: transparent !important;[\s\S]*?box-shadow: inset 0 -2px #f5f5f5 !important;/);
  assert.match(
    compactLayout,
    /\.profile-modal-media,[\s\S]*?\.profile-media-section \{[^}]*position: relative !important;[^}]*isolation: isolate !important;[^}]*padding-bottom: 0 !important;[^}]*overflow: clip !important;[^}]*border-radius: 0 !important;[^}]*background: transparent !important;/,
  );
  assert.match(
    compactLayout,
    /\.profile-modal-media::after,[\s\S]*?\.profile-media-section::after \{[^}]*content: none !important;[^}]*display: none !important;/,
  );
  assert.match(profileMedia, /\{photoMedia\.length\}/);
  assert.match(profileMedia, /\{videoMedia\.length\}/);
  assert.match(profileMedia, /setActiveTab\("photo"\)/);
  assert.match(profileMedia, /setActiveTab\("video"\)/);
  assert.match(profileMedia, /visibleItems\.map/);
});
