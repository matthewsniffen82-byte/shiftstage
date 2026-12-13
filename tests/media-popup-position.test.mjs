import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import feedback from "../public/profile-action-feedback.js";
import fullscreen from "../public/profile-media-fullscreen.js";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const shell = read("outputs/index.html");
const source = name => shell.match(new RegExp("    (?:async )?function " + name + "\\([^]*?\\n    \\}"))[0];

function media(selector) {
  const home = selector === ".home-tv-feed-slide";
  const scroller = () => ({
    scrollTop: 0, scrollBy({ top, behavior }) { assert.equal(behavior, "instant"); this.scrollTop += top; },
  });
  const page = scroller();
  const feed = { ...scroller(), classList: { contains: () => false }, getBoundingClientRect: () => ({ top: 50 }) };
  const scrolling = home ? page : feed;
  scrolling.scrollTop = 1270;
  const slide = {
    isConnected: true, parentElement: feed, ownerDocument: { defaultView: page },
    dataset: home ? { playbackId: "video-7~2" } : {},
    classList: { contains: name => home && name === "home-tv-feed-slide" },
    getClientRects: () => [1], offset: 1390,
    getBoundingClientRect: () => ({ top: slide.offset - scrolling.scrollTop }),
  };
  const button = { dataset: {}, isConnected: true, closest: query => query.includes(selector) ? slide : null,
    focus(options) { assert.equal(options.preventScroll, true); this.focused = true; } };
  return { page, feed, slide, button, scrolling };
}

for (const selector of ["[data-profile-photo-viewer-index]", "[data-profile-tv-viewer-index]",
  "[data-profile-media-viewer-index]", ".home-tv-feed-slide"]) {
  test("dismissing Follow restores the tapped card's position and focus on " + selector, () => {
    const { page, feed, slide, button, scrolling } = media(selector);
    const prompt = { hidden: true, id: "accountRequiredPopover" };
    const context = {
      accountRequiredPopover: prompt, accountRequiredTitle: {}, accountRequiredMessage: {},
      accountRequiredClose: { focus: opts => assert.equal(opts.preventScroll, true) },
      accountRequiredReturnTarget: null, restoreAccountMediaPosition: null,
      document: { querySelector: query => !prompt.hidden && query.includes("#accountRequiredPopover") ? prompt : null },
      window: { MyDancrActionFeedback: feedback },
      syncOverlayScrollLock() { if (!prompt.hidden) scrolling.scrollTop = 0; },
    };
    vm.runInNewContext(["profileActionAccountMessage", "openAccountRequiredPrompt", "closeAccountRequiredPrompt",
      "handleMediaPopupKey"].map(source).join("\n"), context);
    context.openAccountRequiredPrompt(button);
    slide.offset += 60; // The previous card's image finished loading.
    let stopped = false;
    context.handleMediaPopupKey({ key: "Escape", preventDefault() {}, stopPropagation() { stopped = true; } });
    assert.equal(stopped, true);
    assert.equal(prompt.hidden, true);
    assert.equal(button.focused, true);
    assert.equal(slide.getBoundingClientRect().top, 120);
    assert.equal(scrolling === page ? feed.scrollTop : page.scrollTop, 0);
    assert.equal(context.restoreAccountMediaPosition, undefined);
  });
}

test("a fullscreen TV popup restores the feed without scrolling the document", () => {
  const { page, feed, slide, button } = media(".home-tv-feed-slide");
  slide.ownerDocument.fullscreenElement = feed;
  slide.getBoundingClientRect = () => ({ top: slide.offset - feed.scrollTop });
  feed.scrollTop = 1270;
  const restore = feedback.captureMediaPosition(button);
  feed.scrollTop = 0;
  restore();
  assert.equal(feed.scrollTop, 1270);
  assert.equal(page.scrollTop, 1270);
});

test("a dismissed popup cannot scroll to a closed viewer or a recycled TV card", () => {
  const { button, slide, scrolling } = media(".home-tv-feed-slide");
  const restore = feedback.captureMediaPosition(button);
  scrolling.scrollTop = 50;
  slide.isConnected = false;
  assert.equal(feedback.captureMediaPosition(button), undefined);
  restore();
  assert.equal(scrolling.scrollTop, 50);
  slide.isConnected = true;
  slide.dataset.playbackId = "different";
  restore();
  assert.equal(scrolling.scrollTop, 50);
  assert.equal(feedback.captureMediaPosition({ closest: () => null }), undefined);
});

test("closing a standalone Follow prompt restores the original control without scrolling past its card", () => {
  const actions = read("app/dancers/[slug]/DancerProfileActions.tsx");
  const start = actions.indexOf("if (!accountRequiredAction) return;");
  const effect = actions.slice(start, actions.indexOf("}, [accountRequiredAction]);", start));
  const { button, scrolling } = media("[data-profile-media-viewer-index]");
  const context = {
    accountTrigger: { current: button }, accountRequiredAction: "follow", profileActionFeedback: feedback,
    accountClose: { current: { focus: options => assert.equal(options.preventScroll, true) } },
    document: { body: { style: { overflow: "hidden" } }, addEventListener() {}, removeEventListener() {} },
  };
  const cleanup = vm.runInNewContext(ts.transpileModule("(() => {\n" + effect + "\n})()", {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText, context);
  scrolling.scrollTop = 0;
  cleanup();
  assert.equal(scrolling.scrollTop, 1270);
  assert.equal(button.focused, true);
  assert.equal(context.document.body.style.overflow, "hidden", "the media viewer still owns the page lock");
});

test("canceling a native video share retains the same slide without reopening the viewer", async () => {
  const { button, scrolling } = media("[data-profile-tv-viewer-index]");
  const context = {
    window: { MyDancrActionFeedback: feedback, location: { origin: "https://example.test" } }, URL,
    document: { getElementById: id => id === "profileTvViewer" ? { dataset: { videoId: "video-8" } } : button },
    navigator: { async share() { scrolling.scrollTop = 0; throw new DOMException("Canceled", "AbortError"); } },
  };
  vm.runInNewContext(source("shareProfileTvVideo"), context);
  await context.shareProfileTvVideo();
  assert.equal(scrolling.scrollTop, 1270);
  assert.equal(button.textContent, undefined);
});

test("leaving fullscreen for an action uses the tapped photo, even if a different card is at the top", async () => {
  for (const dataset of [{ profilePhotoViewerIndex: "7" }, { profileMediaViewerIndex: "7" }]) {
    let click, index = 6;
    const surface = { isConnected: true, ownerDocument: { addEventListener() {}, removeEventListener() {} },
      addEventListener(name, handler) { if (name === "click") click = handler; }, removeEventListener() {} };
    const controller = fullscreen.createController(surface, {
      onChange(active, requested) { if (!active) index = requested; }, onLayout() {},
    });
    await controller.set(true);
    click({ target: { closest: () => ({ closest: () => ({ dataset }) }) } });
    assert.equal(index, 7);
    controller.dispose();
  }
});

test("Escape closes only the open dialog and arrows leave the underlying viewer alone", () => {
  for (const [id, close] of [["clubDealHubOverlay", "closeClubDealHub"], ["dealPassOverlay", "closeDealPassOverlay"],
    ["profileShareChoiceOverlay", "closeProfileShareChoice"], ["profileQrOverlay", "closeQrPopovers"]]) {
    let closed = 0, stopped = 0;
    const context = { document: { querySelector: query => query.includes("#" + id) ? { id, contains: () => true } : null },
      accountRequiredPopover: { hidden: true }, contentReportPopover: null, [close]() { closed++; } };
    vm.runInNewContext(source("handleMediaPopupKey"), context);
    for (const key of ["ArrowDown", "ArrowUp", "Escape"]) {
      context.handleMediaPopupKey({ key, preventDefault() {}, stopPropagation() { stopped++; } });
    }
    assert.equal(closed, 1);
    assert.equal(stopped, 3);
  }
  assert.match(shell, /document\.addEventListener\("keydown", handleMediaPopupKey, true\)/);
});

test("the React viewer ignores dismissal and arrow keys while a guest prompt or a report is open", () => {
  const carousel = read("app/dancers/[slug]/DancerPhotoCarousel.tsx");
  const start = carousel.indexOf("const onKeyDown = (event: KeyboardEvent)");
  const handler = carousel.slice(start, carousel.indexOf('document.addEventListener("keydown", onKeyDown)', start));
  const context = { document: { querySelector: selector => selector === ".profile-account-gate" },
    reportTarget: null, reportSaving: false };
  vm.runInNewContext(ts.transpileModule(handler + "\nthis.key = onKeyDown;", {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText, context);
  for (const key of ["Escape", "ArrowUp", "ArrowDown"]) context.key({ key });
  context.document.querySelector = () => null;
  context.reportTarget = {};
  context.key({ key: "ArrowDown" });
  context.reportSaving = true;
  context.key({ key: "Escape" });
});
