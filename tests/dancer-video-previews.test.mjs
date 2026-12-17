import { stableVideo } from "./helpers/stable-video-component.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { mediaReview } from "./helpers/media-review-label.mjs";
import { loadMediaRetryComponent } from "./helpers/media-retry-component.mjs";
import * as processingState from "../src/lib/dancr/video-processing-state.ts";
import { mediaBatchSummary } from "../app/dashboard/media-upload-feedback.ts";

const requireTest = createRequire(import.meta.url);
const retryButton = loadMediaRetryComponent();
function compile(file, resolver) {
  const exports = {};
  const source = readFileSync(new URL(`../app/dashboard/${file}`, import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(code, { exports, require: resolver });
  return exports;
}
const thumbnail = compile("DancerVideoThumbnail.tsx", name => name === "./dancer-profile-media-sync" ? {} : requireTest(name));
const pinButton = compile("DancerMediaPinButton.tsx", requireTest);
const videoPreview = compile("DancerVideoPreview.tsx", name => name === "./DancerVideoThumbnail" ? thumbnail : name === "./DancerMediaViewer" || name.endsWith('.css') ? {} : requireTest(name));
const previews = compile("DancerVideoPreviews.tsx", name => name === "../components/StableVideo" ? stableVideo : name === "./DancerMediaRetryButton" ? retryButton : name === "@/src/lib/dancr/media-review-label" ? mediaReview : name === "./DancerVideoThumbnail" ? thumbnail : name === "./DancerMediaPinButton" ? pinButton : requireTest(name));
const videos = ["approved", "rejected", "moderating"].map((status, index) => ({
  id: `video-${index}`, videoUrl: `/video-${index}.mp4`, posterUrl: `/poster-${index}.jpg`, status,
  moderationDecision: "approved", moderationFrameCount: 9, reviewNotes: "Automatically approved by safety review.", metrics: { engaged_view: 10 },
}));
const props = { videos, removingId: "", disabled: false, onRemove() {} };
const render = (overrides = {}) => renderToStaticMarkup(React.createElement(previews.default, { ...props, ...overrides })).replace(/<style>[\s\S]*?<\/style>/g, "");

test("every video shows three-dot options with Pin or Unpin inside", () => {
  const html = render({ onPin() {}, videos: videos.map((video, index) => ({ ...video, isPinned: index === 0 })) });
  const pins = html.match(/<button[^>]*aria-label="(?:Unpin|Pin) [^>]*>/g);
  assert.equal(pins.length, 3);
  assert.equal((html.match(/<summary class="dashboard-menu-trigger" aria-label="Options for video/g) || []).length, 3);
  assert.match(pins[0], /aria-label="Unpin video 1"/);
  assert.doesNotMatch(pins[0], /disabled/);
  for (const [index, pin] of pins.slice(1).entries()) {
    assert.match(pin, new RegExp(`aria-label="Pin video ${index + 2}"`));
    assert.match(pin, /disabled=""/);
  }
  assert.doesNotMatch(html, /<details[^>]* open=""|class="dancer-media-pin /);
  assert.match(html, /Delete video 1/);
});

test("video review labels are concise and pending uploads never imply approval or rejection", () => {
  assert.equal(previews.videoPreviewStatus("approved"), "Approved");
  assert.equal(previews.videoPreviewStatus("rejected"), "Not approved");
  for (const status of ["moderating", "pending", "submitted", "review"]) assert.equal(previews.videoPreviewStatus(status), "Awaiting final approval");
  assert.equal(previews.videoPreviewStatus("uploading"), "Upload incomplete");
  assert.equal(previews.videoPreviewStatus("failed"), "Upload failed");
  assert.equal(previews.videoPreviewStatus("unknown"), "Check upload status");
});

test("saved video previews use lazy posters without downloading full videos or showing review explanations", () => {
  const html = render();
  assert.equal((html.match(/<li>/g) || []).length, 3);
  assert.equal((html.match(/loading="lazy"/g) || []).length, 3);
  assert.match(html, /Delete video 3/);
  assert.match(html, /Approved/);
  assert.match(html, /Not approved/);
  assert.match(html, /Awaiting final approval/);
  assert.doesNotMatch(html, /<video|Automatically|frames checked|Engaged views|Remove video/);
  assert.equal((render({ disabled: true, removingId: "video-0" }).match(/disabled=""/g) || []).length, 7);
  assert.match(render({ disabled: true, removingId: "video-0" }), /aria-label="Deleting video 1" aria-busy="true"/);
});

test("the dashboard video manager shows compact previews while the separate TV studio retains its metrics", () => {
  const requirements = compile('DancerMediaRequirements.tsx', name => name.endsWith('.css') ? {} : name.endsWith('/media-limits') ? requireTest('../src/lib/dancr/media-limits.ts') : requireTest(name));
  const uploadRules = compile("DancerMediaUploadRules.tsx", name => name === './DancerMediaRequirements' ? requirements : name === '@/src/lib/dancr/media-limits' ? requireTest('../src/lib/dancr/media-limits.ts') : name.endsWith('.css') ? {} : requireTest(name));
  const uploadContext = compile("DancerProfileUploadContext.tsx", requireTest);
  const uploadDisclosure = compile("DancerUploadDisclosure.tsx", name => name === "./DancerProfileUploadContext" ? uploadContext : requireTest(name));
  const rejectedNotice = compile("DancerRejectedUploadNotice.tsx", name => name === "@/src/lib/dancr/media-review-label" ? mediaReview : name.endsWith('.css') || name === "./dashboard-session" ? {} : requireTest(name));
  const pendingGrid = compile("DancerPendingMediaGrid.tsx", name => name === "./DancerProfileUploadContext" ? uploadContext : name === "./DancerVideoPreview" ? videoPreview : name.endsWith('.css') ? {} : requireTest(name));
  const uploadGrid = compile("DancerUploadGrid.tsx", name => name === "./DancerProfileUploadContext" ? uploadContext : requireTest(name));
  const uploadFeedback = compile("DancerUploadFeedback.tsx", requireTest);
  const hooks = { ...React, useCallback: fn => fn, useEffect() {}, useRef: initial => ({ current: initial }), useState: initial => [typeof initial === "function" ? initial() : initial === null ? { videos, profileEligible: false, maxVideos: 50 } : initial === true ? false : initial, () => {}] };
  const Studio = compile("DancerTvStudio.tsx", name => {
    if (name === "../components/StableVideo") return stableVideo;
    if (name === "@/src/lib/dancr/media-review-label") return mediaReview;
    if (name === "@/src/lib/dancr/video-processing-state") return processingState;
    if (name === "react") return hooks;
    if (name === "./DancerVideoPreviews") return { default: previews.default };
    if (name === "./DancerVideoThumbnail") return thumbnail;
    if (name === "./DancerVideoPreview") return videoPreview;
    if (name === "./DancerPendingMediaGrid") return pendingGrid;
    if (name === "./DancerUploadGrid") return uploadGrid;
    if (name === "./DancerUploadFeedback") return uploadFeedback;
    if (name === "./media-upload-feedback") return { mediaBatchSummary };
    if (name === "./DancerMediaPinButton") return pinButton;
    if (name === "./DancerMediaRetryButton") return retryButton;
    if (name === "./DancerMediaUploadRules") return uploadRules;
    if (name === "./DancerUploadDisclosure") return uploadDisclosure;
    if (name === "./DancerRejectedUploadNotice") return rejectedNotice;
    if (name === "next/link") return { default: ({ children, href }) => React.createElement("a", { href }, children) };
    if (name === "@/src/lib/dancr/navigation") return { homeDiscoveryHref: () => "/tv" };
    if (name === "@/src/lib/dancr/media-limits") return { MAX_DANCER_PROFILE_VIDEOS: 50 };
    if (name === "react/jsx-runtime") return requireTest(name);
    return {};
  }).default;
  const embedded = renderToStaticMarkup(React.createElement(Studio, { embedded: true })).replace(/<style>[\s\S]*?<\/style>/g, "");
  assert.match(embedded, /video-preview-list/);
  assert.match(embedded, /Delete video 1/);
  assert.doesNotMatch(embedded, /tv-managed-video|Automated review|frames checked|Moderation passed|Engaged views|after setup and approval/);
  assert.match(embedded, /Videos awaiting final approval/);
  assert.equal((embedded.match(/class="video-preview-open"/g) || []).length, 1, "only the approved video is in the library");
  assert.equal((embedded.match(/class="dancer-video-preview-open"/g) || []).length, 1, "the pending video is also playable");
  const uploadOnly = renderToStaticMarkup(React.createElement(Studio, { embedded: true, uploadOnly: true })).replace(/<style>[\s\S]*?<\/style>/g, "");
  assert.match(uploadOnly, /Choose profile videos from your library/);
  assert.match(uploadOnly, /Record a new profile video/);
  assert.match(uploadOnly, /Confirm permissions/);
  assert.doesNotMatch(uploadOnly, /My videos|video-preview-list|tv-video-manager|Delete video|Engaged views/);
  assert.match(uploadOnly, /Videos awaiting final approval/);
  assert.match(uploadOnly, /Not approved/);
  assert.doesNotMatch(uploadOnly, />Replace</, "pending and rejected notices do not offer replacement controls");
  assert.match(uploadOnly, /dancer-rejected-upload-notice/);
  const standalone = renderToStaticMarkup(React.createElement(Studio)).replace(/<style>[\s\S]*?<\/style>/g, "");
  assert.match(standalone, /Engaged views/);
  assert.match(standalone, /<video/);
});
