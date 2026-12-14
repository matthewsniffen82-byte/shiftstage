import assert from "node:assert/strict";
import { readFile } from "./helpers/dashboard-test-fs-promises.mjs";
import test from "node:test";

const [dashboard, dancerStudio, dancerNfcPanel, dancerRoute, avatarRoute, venueRoute, dashboardRoute, nfcTapRoute] = await Promise.all([
  readFile(new URL("../app/dashboard/DashboardClient.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/dashboard/DancerTvStudio.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/dashboard/DancerNfcPanel.tsx", import.meta.url), "utf8"),
  readFile(new URL("../app/api/dancer/venue-verification/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/dancer/avatar/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/venue/dancer-verifications/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/dancer/dashboard/route.ts", import.meta.url), "utf8"),
  readFile(new URL("../app/api/nfc/[token]/route.ts", import.meta.url), "utf8"),
]);
const sharedWorkspace = await readFile(new URL("../app/dashboard/DancerProfileWorkspace.tsx", import.meta.url), "utf8");
const dashboardWorkspace = await readFile(new URL("../app/dashboard/DancerDashboardWorkspace.tsx", import.meta.url), "utf8");
const profilePolish = await readFile(new URL("../app/dashboard/dancer-profile-builder-polish.css", import.meta.url), "utf8");
const onboardingCommand = dashboard.match(/function DancerOnboardingCommand[\s\S]*?(?=\nfunction DancerOnboardingProfileMediaWorkspace)/)?.[0] || "";

test("initial dancers use the canonical premium dashboard shell and loading state", () => {
  assert.match(dashboard, /dashboard-shell-\$\{role\}/);
  assert.match(dashboard, /<DashboardLoadingState role=\{role\}/);
  assert.match(dashboard, /role === "dancer" \? "Complete your profile"/);
  assert.match(dashboard, /dashboard-shell-dancer/);
  assert.match(dashboard, /dancer-onboarding-command/);
  assert.match(dashboard, /linear-gradient\(145deg, #111116, #09090d/);
});

test("the setup command center exposes the profile, age verification, and NFC production flow", () => {
  assert.match(onboardingCommand, /label: "Create profile"/);
  assert.doesNotMatch(onboardingCommand, /Create & review profile|Review your full profile|Create, review, and submit/);
  assert.doesNotMatch(dashboard, /Preview & continue/);
  assert.match(dashboard, /Club & media approval/);
  assert.match(dashboard, /DancerProfileAgreementReview/);
  assert.match(onboardingCommand, /label: "Verify 18\+"/);
  assert.match(onboardingCommand, /status \|\| \(!profileReady && !submitted && !renewingAgreement \? setupDetail : ""\)/);
  assert.doesNotMatch(onboardingCommand, /Submit profile for review|Submit completed profile|final approval/);
  assert.match(dashboard, /submitForReview: true/);
  assert.match(dashboard, /dancer-onboarding-nfc/);
  assert.match(dancerRoute, /dressing_room_nfc_required/);
  assert.doesNotMatch(dancerRoute, /QRCode\.toDataURL/);
  assert.match(venueRoute, /dressing_room_nfc_required/);
  assert.doesNotMatch(venueRoute, /approveDancerVenueVerification/);
});

test("onboarding transitions reject duplicate, conflicting, and stale actions", () => {
  assert.match(onboardingCommand, /const mountedRef = useRef\(false\);/);
  assert.match(onboardingCommand, /const profileSubmissionSequenceRef = useRef\(0\);/);
  assert.match(onboardingCommand, /const profileSubmissionAbortRef = useRef<AbortController \| null>\(null\);/);
  assert.match(onboardingCommand, /const profileSubmissionInFlightRef = useRef\(false\);/);
  assert.match(onboardingCommand, /if \(!mountedRef\.current \|\| profileSubmissionInFlightRef\.current\) return null;/);
  assert.equal((onboardingCommand.match(/signal: controller\.signal/g) || []).length, 2);
  assert.match(onboardingCommand, /if \(!isCurrentProfileSubmissionAction\(requestId, controller\)\) return;/);
});

test("initial onboarding nests every production workspace directly under its step button", () => {
  const panelStart = dashboard.indexOf("function DancerPanel(");
  const panelEnd = dashboard.indexOf("function DancerVisibilityPanel(", panelStart);
  const panel = dashboard.slice(panelStart, panelEnd);
  const checklist = panel.indexOf("<DancerOnboardingCommand");

  assert.ok(checklist >= 0, "setup checklist should render");
  assert.match(panel, /profileMediaContent=\{\(\{ active, profileReady, agreementComplete, continueToAgreement, continueLabel, onMediaSubmissionChange \}\) => <DancerProfileWorkspace[^\n]*active=\{active\}/);
  assert.match(panel, /<DancerProfileWorkspace/);
  assert.match(panel, /venueVerificationContent=\{<DancerNfcPanel/);
  assert.doesNotMatch(panel, /\{!isApproved \? profileMediaSection : null\}/);
  assert.doesNotMatch(panel, /id="dancer-nfc-authorization"/);
  assert.match(dashboard, /<span className="eyebrow">Step \{steps.indexOf\(firstIncomplete\) \+ 1\} of 3<\/span>/);
  assert.match(dashboard, /<h2 id="dancer-onboarding-heading">[\s\S]*?Create your profile/);
  assert.match(dashboard, /className="dancer-onboarding-step-panel"/);
  assert.match(dashboard, /step\.id === "dancer-profile-media" \? \(/);
  assert.match(dashboard, /id="dancer-onboarding-agreement"/);
  assert.doesNotMatch(onboardingCommand, /<DancerProfilePreview|dancer-onboarding-review-identity|dancer-onboarding-review-photos/);
  assert.match(onboardingCommand, /const nextAction = document\.querySelector<HTMLElement>\('#dancer-onboarding-agreement input\[type="checkbox"\]/);
  assert.match(onboardingCommand, /profileReady \|\| renewingAgreement \? \([\s\S]*?<DancerProfileAgreementReview[^>]*busy=\{isSubmitting\} onSubmit=\{submitProfile\}/);
  assert.doesNotMatch(dashboard, /<article className="dancer-onboarding-preview" aria-label="Guest profile preview">/);
  assert.doesNotMatch(dashboard, /className="dancer-onboarding-preview-card"/);
  assert.doesNotMatch(dashboard, /step\.id === "dancer-onboarding-preview"/);
  assert.match(dashboard, /step\.id === "dancer-onboarding-nfc" && submitted && ageVerified \? venueVerificationContent : null/);
});

test("draft identity form values survive refreshes without bypassing explicit saves", () => {
  assert.match(dashboard, /function persistedDancerStageName/);
  assert.match(dashboard, /profile\?\.identity_saved_at \|\| profile\?\.identitySavedAt/);
  assert.match(dashboard, /if \(!identitySavedAt\) return ""/);
  assert.match(dashboard, /const savedStageName = persistedDancerStageName\(profile\)/);
  assert.match(dashboard, /mydancr:dancer-profile-draft/);
  assert.doesNotMatch(dashboard, /mydancr:dancer-social-draft/);
  assert.match(dashboard, /window\.localStorage\.setItem\(draftKey/);
  assert.match(dashboard, /window\.localStorage\.removeItem\(draftKey\)/);
  assert.match(dashboard, /<form className="dancer-profile-identity-form" onSubmit=\{saveProfile\}>/);
  assert.doesNotMatch(dashboard, /<form className="dancer-social-link-form" onSubmit=\{\(event\) => void saveSelectedSocial\(event\)\}>/);
  assert.match(dashboard, /draftDirtyRef\.current/);
});

test("onboarding starts collapsed and exposes accessible step controls", () => {
  const panelStart = dashboard.indexOf("function DancerPanel(");
  const panelEnd = dashboard.indexOf("function DancerVisibilityPanel(", panelStart);
  const panel = dashboard.slice(panelStart, panelEnd);

  assert.ok(panelStart >= 0 && panelEnd > panelStart, "dancer dashboard panel should be present");
  assert.doesNotMatch(onboardingCommand, /<DashboardSection\s+defaultOpen/);
  assert.match(dashboard, /const \[expandedStepId, setExpandedStepId\] = useState\(""\)/);
  assert.match(dashboard, /mydancr:dancer-onboarding-step/);
  assert.match(dashboard, /const visibleExpandedStepId = expandedStepId;/);
  assert.match(dashboard, /if \(!profile\?\.id\) return;\s*window\.localStorage\.removeItem\(storageKey\)/);
  assert.doesNotMatch(dashboard, /const restoredStep = steps\.find/);
  assert.doesNotMatch(dashboard, /didRestoreStepRef/);
  assert.match(dashboard, /scrollIntoView\(\{ behavior: "smooth", block: "start" \}\)/);
  assert.match(dashboard, /aria-current=\{step\.id === firstIncomplete\.id \? "step"/);
  assert.match(dashboard, /aria-controls=\{panelId\}/);
  assert.match(dashboard, /aria-expanded=\{open\}/);
  assert.match(dashboard, /hidden=\{!open\}/);
  assert.match(dashboard, /role="region"/);
  assert.match(dashboard, /visibleExpandedStepId === id/);
  assert.match(dashboard, /role="status" aria-live="polite"/);
  assert.match(dashboard, /const controlLabel = step\.locked[\s\S]*?"Locked"[\s\S]*?displayComplete[\s\S]*?"Complete"/);
  const marker = dashboard.match(/<span className="dancer-onboarding-step-marker" aria-hidden="true">([\s\S]*?)<\/span>/)?.[1];
  assert.match(marker || "", /\{displayComplete \? "✓" : index \+ 1\}/);
});

test("profile and media workspace derives the avatar from the approved main photo", () => {
  assert.match(dashboard, /DancerAvatarPanel/);
  assert.match(dashboard, /requestDashboardJson\("\/api\/dancer\/avatar\/crop"/);
  assert.doesNotMatch(dashboard, /fetch\("\/api\/dancer\/avatar"/);
  assert.match(dashboard, /Saving your avatar crop/);
  assert.match(dashboard, /Add a main photo to create your avatar/);
  assert.match(avatarRoute, /moderateAndStoreDancerPhoto/);
  assert.match(avatarRoute, /PROFILE_AVATAR_CONTEXT/);
  assert.match(avatarRoute, /isAvatarFaceRequiredError/);
  assert.match(dashboard, /DancerPhotoPanel/);
  assert.match(dashboard, /DancerTvStudio embedded/);
  assert.doesNotMatch(dancerStudio, /Add videos now or later\./);
  assert.match(dancerStudio, /\{!embedded && !isLoading && workspace && !workspace\.profileEligible/);
  assert.match(dancerStudio, /!embedded \? \([\s\S]*?Club context is automatic/);
  assert.match(dancerStudio, /await cropProfileVideo\(item\.file/);
  assert.match(dancerStudio, /void uploadVideoBatch\(uploadable\)/);
  assert.match(dancerStudio, />Retry<\/button>/);
  assert.doesNotMatch(dancerStudio, /type="submit"/);
  assert.match(dancerStudio, /aria-label="Choose profile videos from your library"/);
  assert.match(dancerStudio, /aria-label="Record a new profile video"/);
  assert.match(dancerStudio, />Choose video<\/strong>/);
  assert.match(dancerStudio, />Record video<\/strong>/);
  assert.match(dancerStudio, />Confirm permissions<\/strong>/);
  assert.doesNotMatch(dancerStudio, /Confirm permissions once, then choose videos|Every selected video uploads automatically/);
  assert.match(dancerStudio, /\.tv-video-source-action \{ position: relative; min-width: 0; min-height: 44px;/);
  assert.match(dancerStudio, /function openVideoSource\(input: HTMLInputElement \| null\)[\s\S]*?Check both permission boxes first\.[\s\S]*?input\?\.click\(\)/);
  assert.match(dancerStudio, /<button[\s\S]*?aria-label="Choose profile videos from your library"[\s\S]*?onClick=\{\(\) => openVideoSource\(libraryInputRef\.current\)\}/);
  assert.match(dancerStudio, /<button[\s\S]*?aria-label="Record a new profile video"[\s\S]*?onClick=\{\(\) => openVideoSource\(cameraInputRef\.current\)\}/);
  assert.doesNotMatch(dancerStudio, /<label className=\{`tv-video-source-action/);
  assert.match(dancerStudio, /\.tv-video-source-input \{ position: fixed; width: 1px; height: 1px;[\s\S]*?pointer-events: none;/);
  assert.match(dancerStudio, /-webkit-tap-highlight-color: transparent/);
  assert.match(dashboard, /\.photo-source-grid \{[^}]*grid-auto-rows: 1fr;/);
  assert.match(dashboard, /\.photo-source-action \{[^}]*height: 100%;[^}]*box-sizing: border-box;/);
  assert.match(dashboard, /\.photo-source-cta \{ min-width: 60px; display: grid; place-items: center;/);
  assert.match(dancerStudio, /\.tv-video-source-grid \{[^}]*grid-auto-rows: 1fr;/);
  assert.match(dancerStudio, /\.tv-video-source-action \{[^}]*height: 100%;[^}]*box-sizing: border-box;/);
  assert.match(dancerStudio, /\.tv-video-source-cta \{ display: none;/);
});

test("step one uses the shared inline editor and opens an explicit agreement review", () => {
  assert.match(sharedWorkspace, /\{identityContent\}/);
  assert.match(sharedWorkspace, /Name & city/);
  assert.match(sharedWorkspace, /openUpload\("photos"\)/);
  assert.match(sharedWorkspace, /id="dancer-main-upload-title"/);
  assert.match(sharedWorkspace, /id="dancer-face-photo-title"/);
  assert.match(sharedWorkspace, /DancerMediaLibrarySection kind="photos"/);
  assert.match(sharedWorkspace, /Video uploads and library/);
  assert.doesNotMatch(sharedWorkspace, /DancerIdentityEditor|aria-modal/);
  assert.match(dashboard, /onContinue=\{continueToAgreement\}/);
  assert.match(onboardingCommand, /setReviewAgreement\(true\)/);
  assert.match(onboardingCommand, /hidden=\{!reviewAgreement && !submitted\}/);
  assert.match(onboardingCommand, /DancerProfileAgreementReview/);
});

test("profile setup editors use the compact shared modal shell without changing the save boundary", () => {
  assert.match(dashboard, /const DANCER_PROFILE_EDITOR_SAVE_EVENT = "mydancr:dancer-profile-editor-save"/);
  assert.match(dashboard, /for \(const task of detail\.tasks\) \{[\s\S]*?if \(!await task\(\)\) return false/);
  assert.match(dashboard, /className=\{`dancer-profile-preview-overlay\$\{isEditor \? " is-editor" : ""\}`\}/);
  assert.match(dashboard, /aria-label=\{isEditor \? "Close profile editor" : "Close profile preview"\}[\s\S]*?onClick=\{closePreview\}/);
  assert.match(dashboard, /className="dancer-profile-editor-modal-backdrop"[\s\S]*?activeEditorContent/);
  assert.match(dashboard, /className="dancer-profile-builder-panel dancer-profile-editor-modal"/);
  assert.match(dashboard, /aria-modal="true"[\s\S]*?role="dialog"/);
  assert.match(dashboard, /aria-label=\{`Close \$\{activeEditorLabel\} editor`\}/);
  assert.match(dashboard, /\.dancer-profile-preview-overlay\.is-editor \{ z-index:1510; \}/);
  assert.match(dashboard, /\.dancer-profile-builder-panel\.dancer-profile-editor-modal > \.dancer-profile-editor-modal-body \{[^}]*overflow-x:hidden;[^}]*overflow-y:auto;/);
  assert.match(dashboard, /\.dancer-profile-builder-panel\.dancer-profile-editor-modal \.photo-source-grid,[\s\S]*?grid-template-columns:repeat\(2,minmax\(0,1fr\)\) !important;/);
  assert.match(dashboard, /\.dancer-profile-builder-panel\.dancer-profile-editor-modal \.photo-source-copy,[\s\S]*?display:grid;/);
  assert.match(dashboard, /\.dancer-profile-builder-panel\.dancer-profile-editor-modal\[data-section="photos"\] \.dancer-photo-upload-form \{[^}]*grid-template-columns:1fr;/);
  assert.match(dashboard, /\.dancer-profile-builder-panel\.dancer-profile-editor-modal\[data-section="photos"\] \.photo-upload-heading \{ display:block; \}/);
  assert.match(dashboard, /\.photo-review-list\.compact-photo-previews \{[^}]*display:flex;[^}]*overflow-x:auto;/);
  assert.doesNotMatch(dashboard, /dancer-profile-builder-media-empty/);
  assert.match(dashboard, /\.dancer-profile-preview-overlay \.profile-media-grid \{[^}]*grid-template-columns: repeat\(3,minmax\(0,1fr\)\);/);

  assert.match(dashboard, /\.dancer-profile-builder-panel\.dancer-profile-editor-modal,[\s\S]*?width:100%; max-height:min\(88dvh,720px,calc\(100dvh - var\(--mydancr-preview-banner-offset,0px\) - 16px\)\);/);
  assert.match(dashboard, /\.dancer-profile-editor-modal-actions \{[^}]*grid-template-columns:minmax\(0,1fr\) minmax\(132px,190px\)/);
  assert.match(dashboard, /isIdentityEditor \? "Save" : "Done"/);
  assert.match(dashboard, /\.dancer-profile-preview-overlay\.is-editor \.dancer-profile-editor-footer \{ bottom:max\(8px,env\(safe-area-inset-bottom\)\); width:calc\(100% - 16px\);/);
  assert.doesNotMatch(dashboard, /editorTitle/);
  assert.match(dashboard, /disabled=\{isEditorSaving \|\| isPhotoDeleting \|\| !requirementsComplete\}/);
  assert.match(dashboard, /<DancerSetupPanel[\s\S]*?unifiedSave/);
  assert.doesNotMatch(dashboard, /<SocialLinkModal[\s\S]*?platform=\{platform\}[\s\S]*?profile=\{profile\}[\s\S]*?unifiedSave/);
  assert.match(dashboard, /\{unifiedSave \? null : \([\s\S]*?Save profile/);
  assert.doesNotMatch(dashboard, /hasExistingLink \? "Save changes" : "Save"/);
});

test("dancer onboarding no longer offers payout enrollment", () => {
  assert.doesNotMatch(onboardingCommand, /payout|nats|commission/i);
  assert.equal((onboardingCommand.match(/label: /g) || []).length, 3);
  assert.match(onboardingCommand, /setExpandedStepId\(nextStep\)/);
  assert.match(onboardingCommand, /profileSubmissionAbortRef\.current\?\.abort\(\)/);
});

test("approved dancers retain analytics without commission promotions", () => {
  assert.doesNotMatch(dashboard, /function DancerNatsSignupCallout|function DancerPayoutPanel|Sign up for commission payouts/);
  assert.match(dashboard, /<h2>Results<\/h2>/);
  assert.match(dashboard, /<DancerAnalyticsPanel initialAnalytics=\{analytics\}/);
  assert.doesNotMatch(dashboard, /title="Club Deal activity"|title="Weekly results"/);
});

test("the full profile editor retains accessible add targets that preserve the active editor", () => {
  assert.match(dashboard, /const \[activeEditorSection, setActiveEditorSection\] = useState<DancerProfileEditorSectionId \| null>\(null\)/);
  assert.match(dashboard, /aria-label="Adjust avatar crop"\s+disabled=\{!headerImage\}/);
  assert.match(dashboard, /className="dancer-profile-builder-avatar-camera" viewBox="0 0 24 24"/);
  assert.match(dashboard, /headerImage \? "Adjust crop" : "Automatic avatar"/);
  assert.match(dashboard, /aria-label=\{isEditor \? "Close profile editor" : "Close profile preview"\}[\s\S]*?onClick=\{closePreview\}/);
  assert.match(dashboard, /\.dancer-profile-builder-avatar \{ width:64px; min-width:64px; max-width:64px; height:64px; min-height:64px; max-height:64px; aspect-ratio:1;/);
  assert.match(profilePolish, /\.dancer-profile-builder-avatar\.is-empty \{[^}]*border-color: #34343c !important;/);
  assert.match(dashboard, /\.dancer-profile-preview-overlay \.public-profile-close \{[^}]*width: 40px; min-width: 40px; max-width: 40px; height: 40px; min-height: 40px; max-height: 40px;/);
  assert.match(dashboard, /dancer-profile-builder-field-copy"><small>Stage name<\/small>/);
  assert.match(dashboard, /dancer-profile-builder-field-copy"><small>City<\/small>/);
  assert.match(dashboard, /\.dancer-profile-builder-identity, \.dancer-profile-builder-city \{[^}]*min-height:56px/);
  assert.match(dashboard, /"Add stage name"/);
  assert.match(dashboard, /"Add city"/);
  assert.match(dashboard, /<DancerProfileMediaUploads[\s\S]*?onOpen=\{\(section\) => \{[\s\S]*?openEditorSection\(section\);/);
  assert.doesNotMatch(dashboard, /aria-label="Add social links"/);
  assert.match(dashboard, /data-profile-editor-trigger="stageName" onClick=\{\(\) => openEditorSection\("stageName"\)\}/);
  assert.match(dashboard, /data-profile-editor-trigger="city" onClick=\{\(\) => openEditorSection\("city"\)\}/);
  assert.match(dashboard, /onClick=\{\(\) => openEditorSection\("avatar"\)\}/);
  assert.match(dashboard, /workspaceProps = \{ identityContent: identityContent\(\), avatarContent, mainPhotoContent, photoContent, videoContent/);
  assert.doesNotMatch(dashboard, /onClick=\{\(\) => openSocialEditor\(platform\.key\)\}/);
  assert.doesNotMatch(dashboard, /SOCIAL_PLATFORMS\.map\(\(platform\) =>/);
  assert.doesNotMatch(dashboard, /className="social-links-control"[\s\S]*?<h2 id="dancer-profile-builder-social-heading">Social Links<\/h2>/);
  assert.doesNotMatch(dashboard, /Optional\. Add whichever profiles you want, or skip this for now\./);
  assert.doesNotMatch(dashboard, /className=\{`social-link social-link-\$\{platform\.key\} dancer-profile-builder-social-platform/);
  assert.doesNotMatch(dashboard, /<SocialPlatformIcon platform=\{platform\.key\} \/>[\s\S]*?<span aria-hidden="true">\{hasLink \? "✓" : "\+"\}<\/span>/);
  assert.match(dashboard, /\.dancer-profile-builder-social-platform\.is-added/);
  assert.match(dashboard, /\.dancer-profile-builder-social-platform > svg \{ position:relative; z-index:1; \}/);
  assert.doesNotMatch(dashboard, /socialEditorContent = activeSocialPlatform[\s\S]*?editorSections\?\.socials\?\.\(activeSocialPlatform, \{ onClose: closeActiveEditor \}\)/);
  assert.doesNotMatch(dashboard, /activeEditorSection === "socials" && socialEditorContent \? socialEditorContent : null/);
  assert.match(dashboard, /\.dancer-profile-builder-panel\[hidden\] \{ display:none; \}/);
  assert.doesNotMatch(dashboard, /className="dancer-social-link-form"[\s\S]*?Profile link or username/);
  assert.match(dashboard, /\.dancer-profile-preview-overlay \.social-list :is\(a,button\) \{ width: 48px;[^}]*height: 48px;[^}]*justify-content: center;/);
  assert.match(dashboard, /body\.dancr-button-system \.public-profile-shell \.dancer-profile-builder-social-platform \{[^}]*width:48px !important;[^}]*height:48px !important;/);
  assert.match(dashboard, /"complete" \| "checking" \| "missing" \| "replace" \| "unsaved"/);
});

test("onboarding and active profile editors share the compact uploader with the existing media managers", () => {
  assert.match(dashboard, /isEditor \? mediaUploads/);
  assert.match(dashboard, /<DancerProfileMediaUploads[\s\S]*?photos=\{profilePhotoItems\}[\s\S]*?videos=\{uploadedVideos\.map/);
  assert.match(dashboard, /onOpen=\{\(section\) => \{[\s\S]*?if \(!isOpen\) openPreview\(\);[\s\S]*?openEditorSection\(section\);/);
  assert.match(dashboard, /const videos = uploadedVideos\.filter\(\(video\) => video\.status === "approved" && video\.videoUrl\)/);
  assert.match(dashboard, /status === "hidden" \|\| status === "removed" \|\| status === "expired"/);
  assert.doesNotMatch(dashboard, /Five picture slots|Five video slots|DANCER_ONBOARDING_MEDIA_PREVIEW_SLOTS|dancer-profile-builder-empty-slots/);
  assert.doesNotMatch(dashboard, /isOnboardingEditor|showDashboardMedia/);
});

test("approved dancers get daily controls and four dedicated destinations", () => {
  assert.match(dashboard, /overview=\{<>[\s\S]*?id="dancer-schedule"/);
  assert.match(dashboard, /<DancerShiftManager/);
  assert.match(dashboardWorkspace, /id: "overview"/);
  assert.match(dashboardWorkspace, /id: "profile"/);
  assert.match(dashboardWorkspace, /id: "results"/);
  assert.match(dashboardWorkspace, /id: "account"/);
});

test("expanded profile status stays visible and uses compact non-repeating controls", async () => {
  assert.match(dashboard, /onToggle=\{event => \{[^\n]*alignOpenedDashboardSection\(event\)/);
  assert.match(dashboard, /scroll-margin-top: calc\(var\(--mydancr-preview-banner-offset, 0px\) \+ 12px\)/);
  assert.match(dashboard, /section\.scrollIntoView\(\{ behavior: reduceMotion \? "auto" : "smooth", block: "start" \}\)/);
  const overview = dashboard.slice(dashboard.indexOf('id="dancer-overview"'), dashboard.indexOf('profile={<DancerProfileWorkspace'));
  assert.doesNotMatch(overview, /<Metric/);
  const workspace = await readFile(new URL("../app/dashboard/DancerProfileWorkspace.tsx", import.meta.url), "utf8");
  assert.match(workspace, /href="#dancer-visibility"[^>]*onClick=\{\(\) => openProfileDisclosure\("#dancer-visibility"\)\}/);
  assert.doesNotMatch(dashboard, /<InfoPanel title="Profile">/);
  assert.match(dashboard, /<DancerNfcPanel\s+compactAuthorized/);
});

test("profile visibility is one compact control and tap access stays behind Manage", async () => {
  assert.match(dashboard, /aria-label="Profile visibility controls"/);
  assert.match(dashboard, /className="visibility-state"[\s\S]*?"Incognito" : isPublic \? "Public" : "Club roster only"[\s\S]*?aria-hidden="true">·[\s\S]*?"Hidden" : "Visible"/);
  assert.match(dashboard, /Saved\. Profile is public\./);
  assert.match(dashboard, /Saved\. Hidden from guests, including invited VIPs\./);
  assert.match(dashboard, /className="visibility-toggle"[\s\S]*?"Restore visibility" : "Go incognito"/);
  const css = await readFile(new URL("../app/dashboard/dancer-visibility-sharing.css", import.meta.url), "utf8");
  assert.match(css, /#dancer-visibility-sharing \.visibility-toggle\s*\{[^}]+width: 100%;[^}]+min-height: 44px !important;/);
  assert.doesNotMatch(dashboard, /Profile is live\. Press Go incognito/);
  assert.doesNotMatch(dashboard, /<Metric label="Public profile"/);

  const compactNfc = dancerNfcPanel.match(/if \(compactAuthorized && authorized\) \{[\s\S]*?(?=\r?\n  return \(\r?\n    <article)/)?.[0] || "";
  const manageSummary = compactNfc.match(/<summary>[\s\S]*?<\/summary>/)?.[0] || "";
  assert.match(manageSummary, /dancer-nfc-compact-action">Manage/);
  assert.doesNotMatch(manageSummary, /Remove|Refresh access/);
  assert.match(compactNfc, /dancer-nfc-compact-body[\s\S]*?affiliationRoster[\s\S]*?Refresh check-in access/);
});

test("step one shows clear save, photo-count, and automatic-check states", () => {
  assert.match(dashboard, /Unsaved changes/);
  assert.match(dashboard, /dancer-form-save-state/);
  assert.match(dashboard, /className="dancer-profile-form-actions"/);
  assert.match(dashboard, /className="dancer-profile-save-action primary-action"/);
  assert.match(dashboard, /<RefreshButton label="Reload saved profile"[^\n]*className="dancer-profile-reload-action"/);
  assert.match(dashboard, /\.dancer-profile-form-actions button \{ min-height: 44px !important;[\s\S]*?border-radius: 999px !important;/);
  assert.match(dashboard, /if \(acceptedCount \|\| rejectedCount\)/);
  assert.doesNotMatch(dashboard, /\$\{photos\.length\} of \$\{MAX_DANCER_PROFILE_PHOTOS\}/);
  assert.doesNotMatch(dashboard, /\{remainingPhotoSlots\} \{remainingPhotoSlots === 1 \? "spot" : "spots"\} open/);
  assert.match(dashboard, /photoStatusLabel\(photo\.status, photo\.moderationStatus\)/);
  assert.match(dashboard, /const profileIsSaved = Boolean\(persistedStageName && persistedCity\) && hasStoredDraft === false && !hasUnsavedChanges/);
  assert.doesNotMatch(dashboard, /We are checking this photo\. This page updates automatically/);
  assert.match(dashboard, /return mediaReviewExplanation\("photo", status\)/);
});

test("three approved profile photos complete the requirement without hiding extra moderation states", () => {
  assert.match(onboardingCommand, /const requiredMediaAdded = Boolean\([\s\S]*?&& galleryReady && submissionMedia\.videoCount >= MIN_DANCER_ONBOARDING_VIDEOS/);
  assert.match(onboardingCommand, /const profileReady = requiredMediaAdded && \(mediaSubmission\?\.profileId/);
  assert.doesNotMatch(dashboard, /&& !pendingPhotos\.length/);
  assert.match(dashboard, /className=\{`photo-saved-preview is-\$\{photo\.status\}`\}/);
  assert.match(dashboard, /photoStatusLabel\(photo\.status, photo\.moderationStatus\)/);
});

test("embedded video management uses a contained mobile stack", () => {
  assert.match(dancerStudio, /\.tv-studio-embedded \{[^}]*max-width: 100%;[^}]*overflow: hidden;/);
  assert.match(dancerStudio, /@media \(max-width: 680px\) \{[\s\S]*?\.tv-managed-video \{ grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(dancerStudio, /\.tv-managed-video > video, \.tv-video-unavailable \{ width: min\(100%, 240px\); max-height: 420px; justify-self: center; \}/);
  assert.match(dancerStudio, /\.tv-managed-video > div > a, \.tv-managed-video > div > button \{ width: 100%; justify-self: stretch;/);
});

test("a completed profile photo upload clears the native filename from onboarding", () => {
  assert.match(dashboard, /const galleryPhotoInputRef = useRef<HTMLInputElement>\(null\)/);
  assert.match(dashboard, /multiple[\s\S]*?ref=\{galleryPhotoInputRef\}[\s\S]*?type="file"/);
  assert.match(dashboard, /aria-label=\{needsMainPhoto \? "Choose your main photo from your library" : "Choose profile photos from your library"\}/);
  assert.match(dashboard, /className="photo-source-input"/);
  assert.match(dashboard, />Gallery<\/strong>/);
  assert.match(dashboard, /Take photo now/);
  assert.doesNotMatch(dashboard, /Choose from your phone or take a new photo\. Upload starts automatically\./);
  assert.match(dashboard, /\.photo-preview:not\(\.empty\) \{ filter: brightness\(1\.14\) contrast\(1\.03\); \}/);
  assert.match(dashboard, /\.photo-source-input \{ position: fixed; width: 1px; height: 1px;[\s\S]*?opacity: 0; pointer-events: none;/);
  assert.match(dashboard, /event\.target\.value = ""/);
  assert.match(dashboard, /if \(galleryPhotoInputRef\.current\) galleryPhotoInputRef\.current\.value = ""/);
  assert.match(dashboard, /if \(cameraPhotoInputRef\.current\) cameraPhotoInputRef\.current\.value = ""/);
  assert.match(dashboard, /aria-label="Adjust avatar crop"/);
  assert.doesNotMatch(dashboard, /aria-label="Choose face photo from your photo library"/);
});

test("photo and video uploaders auto-upload multiple phone files with independent recovery", () => {
  assert.match(dashboard, /type DancerPhotoQueueItem/);
  assert.match(dashboard, /multiple[\s\S]*?ref=\{galleryPhotoInputRef\}/);
  assert.match(dashboard, /capture="environment"[\s\S]*?ref=\{cameraPhotoInputRef\}/);
  assert.match(dashboard, /const selectedFiles = files\.slice\(0, availableProfileSlots\)/);
  assert.match(dashboard, /void uploadPhotoBatch\(uploadable\)/);
  assert.match(dashboard, /stage: "failed", progress: 0/);
  assert.match(dashboard, /async function pinPhoto/);
  assert.doesNotMatch(dashboard, />Make main<\/button>|Replace my main photo|label: "Main [Pp]hoto"/);
  assert.doesNotMatch(dashboard, /savePhotoArrangement|moveGalleryPhoto|Reorder photos|className="photo-order-action"/);
  assert.match(dashboard, /<DancerMediaPinButton label=\{photo\.label\.toLowerCase\(\)\}/);
  assert.match(dashboard, /className="photo-card-remove-action"/);
  assert.doesNotMatch(dashboard, /disabled=\{isArranging \|\| photos\.findIndex/);
  assert.match(dashboard, /await runMediaUploadBatch\(batch/);
  assert.match(dashboard, /DANCER_PHOTOS_KEEP_OPEN_EVENT/);
  assert.doesNotMatch(dashboard, /Choose the original camera photo for maximum detail/);

  assert.match(dancerStudio, /type QueuedVideo/);
  assert.match(dancerStudio, /accept="video\/mp4,video\/webm,video\/quicktime,\.mov"[\s\S]*?multiple/);
  assert.match(dancerStudio, /capture="environment"/);
  assert.match(dancerStudio, /const selectedFiles = files\.slice\(0, availableSlots\)/);
  assert.match(dancerStudio, /void uploadVideoBatch\(uploadable\)/);
  assert.match(dancerStudio, /stage: "failed",\s*progress: 0/);
  assert.match(dancerStudio, /await runMediaUploadBatch\(batch, MEDIA_UPLOAD_CONCURRENCY/);
  assert.match(dancerStudio, /uploadResumableVideo\(item\.file/);
  assert.match(dancerStudio, /preparedVideoId[\s\S]*?method: "DELETE"/);
});

test("the full profile preview renders approved media and restores the dashboard position", () => {
  assert.match(dashboard, /Guest profile preview/);
  assert.match(dashboard, /draftIdentity\.stageName/);
  assert.match(dashboard, /draftIdentity\.city/);
  assert.match(dashboard, /pending_avatar_review/);
  assert.match(dashboard, /approvedPhotos\.length/);
  assert.match(dashboard, /const photos = approvedPhotos\.map/);
  assert.match(dashboard, /requestDancerTvVideosJson\(\{[\s\S]*?cache: "no-store"/);
  assert.doesNotMatch(dashboard, /readJson\("\/api\/dancer\/tv\/videos"/);
  assert.match(dashboard, /uploadedVideos\.filter\(\(video\) => video\.status === "approved" && video\.videoUrl\)/);
  assert.match(dashboard, /videos=\{videos\}/);
  assert.doesNotMatch(dashboard, /const socialLinks = dancerPreviewSocialLinks\(profile\)/);
  assert.doesNotMatch(dashboard, /<SocialLinks[\s\S]*heading="Socials"[\s\S]*links=\{socialLinks\}[\s\S]*showConnectLabel=\{false\}[\s\S]*trackClicks=\{false\}/);
  assert.match(dashboard, /aria-label=\{isEditor \? "Close profile editor" : "Close profile preview"\}/);
  assert.match(dashboard, /scrollRef\.current = window\.scrollY/);
  assert.match(dashboard, /window\.scrollTo\(\{ top: scrollY, behavior: "auto" \}\)/);
  assert.match(dashboard, /event\.key === "Escape"/);
  assert.match(dashboard, /event\.key !== "Tab"/);
  assert.match(dashboard, /const focusRoot = activeEditorSectionRef\.current[\s\S]*?\? document\.getElementById\("dancer-profile-builder-panel"\)[\s\S]*?: overlayRef\.current/);
  assert.match(dashboard, /focusRoot\?\.querySelectorAll<HTMLElement>/);
});

test("approved dancers retain the full profile editor and its media controls", () => {
  assert.match(dashboard, /profile=\{active => <DancerProfileWorkspace[^>]*\{\.\.\.workspaceProps\}/);
  assert.match(sharedWorkspace, /DancerProfileMediaUploads[^\n]* compact/);
  assert.match(sharedWorkspace, /DancerSavedPhotoCrop photo=/);
  assert.match(sharedWorkspace, /onMediaPinned/);
  assert.match(sharedWorkspace, /onPhotoDeleted/);
  assert.match(dashboard, /<DancerSharePanel profile=\{profile\}/);
  assert.match(dashboard, /<DancerVisibilityPanel profile=\{profile\}/);
});

test("the mobile full-profile preview keeps the three-column media grid above navigation", () => {
  assert.match(
    dashboard,
    /@media \(max-width: 620px\) \{ \.dancer-profile-preview-overlay \.profile-media-tabs \{ width:100%; \}[\s\S]*?\.dancer-profile-preview-overlay \.profile-media-grid \{ gap:4px; \}/,
  );
});

test("pre-approval tools remain hidden while help and account recovery stay available", () => {
  assert.match(dashboard, /!isApproved \|\| agreementReviewRequired \? <>[\s\S]*?<DancerOnboardingCommand[\s\S]*?\{accountContent\}[\s\S]*?<DancerDashboardWorkspace/);
  assert.match(dashboard, /dancerOnboarding \? "Account settings" : "Account & support"/);
  assert.match(dashboard, /DashboardSignInRecovery/);
  assert.match(dashboard, /body: JSON\.stringify\(\{ mode: "login", role/);
});

test("approval transitions in place and saved NFC enrollment finalizes automatically", () => {
  assert.match(dashboard, /let refreshInFlight = false;[\s\S]*?document\.visibilityState !== "visible" \|\| refreshInFlight/);
  assert.match(dashboard, /const controller = new AbortController\(\);[\s\S]*?controller\.signal\.aborted[\s\S]*?signal: controller\.signal/);
  assert.match(dashboard, /subscribeDancerMediaStatus\("profile", refreshProfile,/);
  assert.match(dashboard, /controller\.abort\(\);[\s\S]*?unsubscribe\(\)/);
  assert.doesNotMatch(dashboard, /window\.setInterval\(\(\) => void refreshProfile\(\), 8_000\)/);
  assert.match(dashboard, /onProfileChange\?\.\(data\.profile\)/);
  assert.match(dashboard, /const updateProfile = useCallback\([\s\S]*?setState\(\(current\) => \(\{ \.\.\.current, profile \}\)\);[\s\S]*?\}, \[\]\);/);
  assert.match(dashboardRoute, /finalizePendingDancerNfcEnrollment/);
  assert.match(nfcTapRoute, /registerDancerFromNfc/);
  assert.doesNotMatch(nfcTapRoute, /venue_dancer_affiliations|manager must scan/i);
});

test("mobile onboarding remains one-column with compact, reachable controls", () => {
  assert.match(dashboard, /@media \(max-width: 860px\) \{ \.dancer-avatar-upload-controls \{ grid-template-columns: 1fr/);
  assert.match(dashboard, /\.dancer-onboarding-steps > li > button \{ min-height: 60px; grid-template-columns: 30px minmax\(0,1fr\) auto/);
  assert.match(dashboard, /\.dancer-step-one-checklist \{ grid-template-columns: 1fr/);
  assert.match(dashboard, /\.dancer-step-one-section-button \{ min-height: 72px; grid-template-columns: 30px minmax\(0,1fr\) 26px/);
  assert.match(dashboard, /\.dancer-step-one-footer \{ grid-template-columns: 1fr/);
  assert.match(dashboard, /\.dancer-onboarding-step-panel \{ padding: 10px/);
  assert.match(dashboard, /\.dancer-onboarding-primary \{ position: static/);
  assert.match(dashboard, /\.dancer-onboarding-primary \{ width: 100%; min-height: 52px/);
  assert.match(dashboard, /\.dancer-avatar-panel button \{ min-height: 48px/);
  assert.match(dashboard, /\.dancer-profile-preview-overlay \{[^}]*overflow-x: hidden; overflow-y: auto;[^}]*overscroll-behavior-x: none/);
  assert.match(dashboard, /\.dancer-profile-preview-shell \{[^}]*width: 100%; max-width: 100%; min-width: 0;[^}]*overflow-x: hidden/);
  assert.match(dashboard, /\.dancer-profile-preview-shell \{ padding-inline: max\(12px,env\(safe-area-inset-left\)\) max\(12px,env\(safe-area-inset-right\)\)/);
  assert.match(dashboard, /\.dancer-profile-preview-overlay \.profile-titlebar \{ min-height: 64px/);
  assert.match(dashboard, /\.dancer-profile-preview-overlay \.profile-titlebar-context \{ max-width: 100%; min-width: 0; display: flex; flex-wrap: wrap/);
  assert.match(dashboard, /\.dancer-profile-preview-overlay \.profile-section-heading \{ min-width: 0; display: flex; align-items: center; justify-content: space-between/);
  assert.match(dashboard, /\.dancer-profile-preview-overlay \.profile-section-heading h2 \{[^}]*overflow-wrap: anywhere/);
});

test("step one mobile media and social controls stay inside their accordion", () => {
  assert.match(dashboard, /\.dancer-step-one-section-panel \{ width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box/);
  assert.match(dashboard, /\.dancer-step-one-section-panel input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\), \.dancer-step-one-section-panel select, \.dancer-step-one-section-panel textarea \{ width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box/);
  assert.match(dashboard, /\.dancer-step-one-section-panel input\[type="file"\] \{ overflow: hidden; font-size: 12px/);
  assert.match(dashboard, /\.dancer-step-one-section-panel p, \.dancer-step-one-section-panel small,[^}]*overflow-wrap: anywhere/);
  assert.match(dashboard, /\.dancer-step-one-optional-panel \.socials-panel input \{ height: 46px; min-height: 46px; max-height: 46px/);
  assert.match(dashboard, /\.dancer-step-one-section-panel \.photo-upload-queue \.photo-review-card \{ grid-template-columns: 72px minmax\(0,1fr\)/);
  assert.match(dashboard, /\.dancer-step-one-section-panel \.photo-review-list \{ grid-template-columns: repeat\(2, minmax\(0,1fr\)\)/);
  assert.match(dashboard, /\.dancer-step-one-section-panel \.photo-review-list \.photo-preview \{ width: 100%/);
});
