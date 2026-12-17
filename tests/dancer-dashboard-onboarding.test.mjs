import assert from "node:assert/strict";
import { readFile } from "./helpers/dashboard-test-fs-promises.mjs";
import test from "node:test";

const videoHook = await readFile(new URL("../app/dashboard/useDancerProfileVideos.ts", import.meta.url), "utf8");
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

const editor = await readFile(new URL("../app/dashboard/DancerProfileEditor.tsx", import.meta.url), "utf8");
const onboardingCommand = editor.slice(editor.indexOf("export function DancerOnboardingCommand("), editor.indexOf("export function DancerOnboardingProfileMediaWorkspace("));

test("profile, verification and club steps require server-confirmed progress", () => {
  assert.match(onboardingCommand, /previouslySubmitted && !agreementReviewRequired && savedRequirements && media\?\.submitted === true/);
  assert.match(onboardingCommand, /saved\.hasMain && saved\.count >= MIN_DANCER_ONBOARDING_PHOTOS && saved\.videoCount >= MIN_DANCER_ONBOARDING_VIDEOS/);
  assert.match(onboardingCommand, /const showClub = submitted && !editing && ageVerified/);
  assert.match(onboardingCommand, /ageVerification\?\.status === "verified"/);
  assert.match(onboardingCommand, /submitted && !editing && <>[\s\S]+DancerAgeVerificationGate[\s\S]+showClub && <div id="dancer-onboarding-nfc"/);
});

test("unverified dancers cannot finalize a saved check-in through dashboard refresh", () => {
  assert.match(dashboardRoute, /!agreement.accepted \|\| \(ageVerification.required && ageVerification.status !== "verified"\) \? null : await finalizePendingDancerNfcEnrollment/);
  assert.match(nfcTapRoute, /registerDancerFromNfc/);
  assert.doesNotMatch(nfcTapRoute, /venue_dancer_affiliations|manager must scan/i);
});

test("agreement renewal preserves saved work and checks the current receipt", () => {
  assert.match(onboardingCommand, /renewingAgreement = previouslySubmitted && agreementReviewRequired/);
  assert.match(onboardingCommand, /data.agreement\?\.accepted !== true \|\| data.agreement.version !== DANCER_AGREEMENT_VERSION/);
  assert.match(onboardingCommand, /onProfileChange\?\.\(data.profile, receipt\)/);
});

test("submission waits for saved identity and confirmed uploads, including partial retries", () => {
  assert.match(onboardingCommand, /session.account.role !== "dancer"/);
  assert.match(onboardingCommand, /!await saveDancerProfileEditor\(\)[\s\S]+!batch.onboardingMedia\?\.ready \|\| batch.processingCount > 0/);
  assert.match(onboardingCommand, /if \(batch.draftCount > 0\) [\s\S]+action: "submit"[\s\S]+batch = await readMedia\(\)/);
  assert.match(onboardingCommand, /batch.onboardingMedia\?\.submitted !== true \|\| batch.processingCount > 0 \|\| batch.draftCount > 0[\s\S]+requestDancerProfileJson/);
  assert.match(onboardingCommand, /confirmedStatus !== "pending_review" && confirmedStatus !== "approved"/);
});

test("saved identity and local draft state remain distinct and accessible", () => {
  assert.match(editor, /mydancr:dancer-profile-draft:/);
  assert.match(editor, /hasUnsavedChanges = draftChanged \|\| hasStoredDraft === true/);
  assert.match(editor, /dancer-profile-save-indicator[\s\S]*?role="status" aria-live="polite"/);
  assert.match(onboardingCommand, /fieldset className="dancer-setup-fields" disabled=\{isSubmitting\}/);
  assert.match(onboardingCommand, /DashboardHelpArea context=\{helpContext\}/);
  assert.doesNotMatch(onboardingCommand, /stripe|payout enrollment/i);
});

test("onboarding transitions reject duplicate, conflicting, and stale actions", () => {
  assert.match(onboardingCommand, /const mountedRef = useRef\(false\);/);
  assert.match(onboardingCommand, /const profileSubmissionSequenceRef = useRef\(0\);/);
  assert.match(onboardingCommand, /const profileSubmissionAbortRef = useRef<AbortController \| null>\(null\);/);
  assert.match(onboardingCommand, /const profileSubmissionInFlightRef = useRef\(false\);/);
  assert.match(onboardingCommand, /if \(!mountedRef\.current \|\| profileSubmissionInFlightRef\.current\) return null;/);
  assert.equal((onboardingCommand.match(/signal: controller\.signal/g) || []).length, 3);
  assert.match(onboardingCommand, /if \(!isCurrentProfileSubmissionAction\(requestId, controller\)\) return;/);
});

test("onboarding and active profile editors share the compact uploader with the existing media managers", () => {
  assert.match(dashboard, /isEditor \? mediaUploads/);
  assert.match(dashboard, /<DancerProfileMediaUploads[\s\S]*?photos=\{profilePhotoItems\}[\s\S]*?videos=\{uploadedVideos\.map/);
  assert.match(dashboard, /onOpen=\{\(section\) => \{[\s\S]*?if \(!isOpen\) openPreview\(\);[\s\S]*?openEditorSection\(section\);/);
  assert.match(dashboard, /const videos = uploadedVideos\.filter\(\(video\) => video\.status === "approved" && video\.videoUrl\)/);
  assert.match(videoHook, /status === "hidden" \|\| status === "removed" \|\| status === "expired"/);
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

test("profile visibility is one compact control and approved clubs are available in one disclosure", async () => {
  assert.match(dashboard, /aria-label="Profile visibility controls"/);
  assert.match(dashboard, /className="visibility-state"[\s\S]*?"Incognito" : isPublic \? "Public" : "Club roster only"[\s\S]*?aria-hidden="true">·[\s\S]*?"Hidden" : "Visible"/);
  assert.match(dashboard, /Saved\. Profile is public\./);
  assert.match(dashboard, /Saved\. Hidden from guests, including invited VIPs\./);
  assert.match(dashboard, /className="visibility-toggle"[\s\S]*?"Restore visibility" : "Go incognito"/);
  const css = await readFile(new URL("../app/dashboard/dancer-visibility-sharing.css", import.meta.url), "utf8");
  assert.match(css, /#dancer-visibility-sharing \.visibility-toggle\s*\{[^}]+width: 100%;[^}]+min-height: 44px !important;/);
  assert.doesNotMatch(dashboard, /Profile is live\. Press Go incognito/);
  assert.doesNotMatch(dashboard, /<Metric label="Public profile"/);

  const compactNfc = dancerNfcPanel.slice(dancerNfcPanel.indexOf("if (compactAuthorized) {"));
  assert.match(compactNfc, /Refresh check-in access[\s\S]*?affiliationRoster[\s\S]*?clubRequests[\s\S]*?dancer-club-questions/);
  assert.doesNotMatch(compactNfc, /dancer-nfc-compact-action/);
  assert.match(dancerNfcPanel, /<details className="dancer-club-menu"[\s\S]*?\{remove\}[\s\S]*?<\/details>/);
});

test("embedded video management uses a contained mobile stack", () => {
  assert.match(dancerStudio, /\.tv-studio-embedded \{[^}]*max-width: 100%;[^}]*overflow: hidden;/);
  assert.match(dancerStudio, /@media \(max-width: 680px\) \{[\s\S]*?\.tv-managed-video \{ grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(dancerStudio, /\.tv-managed-video > video, \.tv-video-unavailable \{ width: min\(100%, 240px\); max-height: 420px; justify-self: center; \}/);
  assert.match(dancerStudio, /\.tv-managed-video > div > a, \.tv-managed-video > div > button \{ width: 100%; justify-self: stretch;/);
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
  assert.match(videoHook, /requestDancerTvVideosJson\(\{[\s\S]*?cache: "no-store"/);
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
