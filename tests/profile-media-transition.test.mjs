import assert from "node:assert/strict";
import test from "node:test";
import feedback from "../public/profile-action-feedback.js";

function box(left, top, width, height) {
  return { left, top, width, height, right: left + width, bottom: top + height };
}

function fixture() {
  const frames = [], animations = [];
  const viewport = box(0, 0, 400, 800);
  const artwork = { getBoundingClientRect: () => box(0, 60, 400, 400) };
  const card = { querySelector: () => artwork };
  const video = { paused: false, pause() { this.paused = true; } };
  const win = { requestAnimationFrame: callback => frames.push(callback), matchMedia: () => ({ matches: false }) };
  const viewer = {
    isConnected: true, inert: false, ownerDocument: { defaultView: win },
    getBoundingClientRect: () => viewport,
    classList: { contains: () => false },
    querySelector: selector => /viewer-index="[23]"/.test(selector) ? card : null,
    querySelectorAll: selector => selector === "video" ? [video] : [],
    animate(keyframes, options) {
      const animation = {
        keyframes, options, playState: "running",
        cancel() { this.cancelled = true; this.oncancel?.(); },
        reverse() { this.reversed = true; },
      };
      animations.push(animation);
      return animation;
    },
  };
  const next = { isConnected: true, getBoundingClientRect: () => box(250, 300, 100, 100) };
  const thumb = {
    isConnected: true, dataset: { profileTvIndex: "2" }, getBoundingClientRect: () => box(50, 300, 100, 100),
    closest: () => ({ querySelector: selector => selector === '[data-profile-tv-index="3"]' ? next : null }),
  };
  let closes = 0;
  return {
    viewer, thumb, next, win, animations, video,
    open() { feedback.openMediaTransition(viewer, thumb, 2); },
    paint() { frames.splice(0).forEach(callback => callback()); },
    close(index = 2) { return feedback.closeMediaTransition(viewer, index, () => closes++); },
    get closes() { return closes; },
  };
}

test("the real card expands from the thumbnail with a uniform scale and returns to it", () => {
  const f = fixture();
  f.open();
  assert.equal(f.animations.length, 0);
  f.paint();
  const opening = f.animations[0];
  const start = opening.keyframes[0];
  assert.equal(start.scale, "0.25");
  assert.equal(start.translate, "-100px -15px");
  assert.equal(start.clipPath, "inset(60px 0px 340px 0px round 24px)");
  opening.playState = "finished";
  assert.ok(f.close());
  assert.ok(f.video.paused);
  assert.ok(f.viewer.inert);
  assert.deepEqual(f.animations[1].keyframes, opening.keyframes.slice().reverse());
  f.animations[1].onfinish();
  assert.equal(f.viewer.inert, false);
  assert.equal(f.closes, 1);
  assert.equal(f.close(), false);
});

test("Back during opening reverses in place and repeated dismissal only closes once", () => {
  const f = fixture();
  f.open();
  f.paint();
  assert.ok(f.close());
  assert.ok(f.close());
  assert.ok(f.animations[0].reversed);
  assert.equal(f.animations.length, 1);
  f.animations[0].onfinish();
  f.animations[0].oncancel();
  assert.equal(f.closes, 1);
});

test("scrolling to another video targets its own thumbnail and skips an offscreen return", () => {
  for (const visible of [true, false]) {
    const f = fixture();
    f.open();
    f.paint();
    if (!visible) f.next.getBoundingClientRect = () => box(0, 801, 100, 100);
    assert.equal(f.close(3), visible);
    if (visible) assert.equal(f.animations[1].keyframes[1].translate, "100px -15px");
    else assert.equal(f.viewer.inert, false);
  }
});

test("reopening, unmounting and forced removal invalidate a pending exit", () => {
  for (const reason of ["reopen", "unmount", "remove"]) {
    const f = fixture();
    f.open();
    f.paint();
    f.close();
    const exit = f.animations[0];
    if (reason === "reopen") f.open();
    if (reason === "unmount") f.viewer.isConnected = false;
    if (reason === "remove") feedback.cancelMediaTransition(f.viewer);
    exit.onfinish();
    assert.equal(f.closes, 0);
    assert.equal(f.viewer.inert, false);
  }
});

test("reduced motion, deep links, hidden tabs and fullscreen always allow immediate dismissal", () => {
  for (const mode of ["reduced", "link", "hidden", "fullscreen", "missing"]) {
    const f = fixture();
    if (mode === "reduced") f.win.matchMedia = () => ({ matches: true });
    if (mode === "hidden") f.viewer.ownerDocument.hidden = true;
    if (mode === "missing") f.thumb.isConnected = false;
    if (mode !== "link") f.open();
    f.paint();
    if (mode === "fullscreen") f.viewer.classList.contains = name => name === "is-media-fullscreen";
    else assert.equal(f.animations.length, 0);
    assert.equal(f.close(), false);
    assert.equal(f.viewer.inert, false);
  }
});
