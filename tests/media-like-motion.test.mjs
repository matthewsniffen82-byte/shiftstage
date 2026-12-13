import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import feedback from "../public/profile-action-feedback.js";

function surface(reduced = false) {
  const effects = [];
  const doc = { defaultView: { matchMedia: () => ({ matches: reduced }) } };
  function node(name) {
    return {
      ownerDocument: doc,
      getAnimations: () => effects.filter(effect => effect.name === name && !effect.cancelled),
      animate(frames, options) {
        const animation = { name, frames, options, cancel() { this.cancelled = true; } };
        effects.push(animation);
        return animation;
      }
    };
  }
  const path = node("path"), icon = node("icon"), count = node("count"), heart = node("heart");
  icon.querySelector = selector => selector === "path" ? path : null;
  const button = {
    ...node("button"), dataset: {}, classList: { toggle() {} }, setAttribute(key, value) { this[key] = value; },
    querySelector: selector => selector === "svg" ? icon : selector === "[data-media-like-count]" ? count : null,
  };
  const player = { querySelector: selector => selector === ".tv-like-heart" ? heart : null };
  return { button, player, count, effects };
}

test("likes pop, fill, glow and lift the count once, and unlikes only fade the fill", () => {
  const { button, effects } = surface();
  feedback.mediaLike(button, false, 4, false);
  feedback.mediaLike(button, false, 8, false);
  assert.equal(effects.length, 0);
  feedback.mediaLike(button, true, 9, true);
  feedback.mediaLike(button, true, 9, true);
  feedback.mediaLike(button, true, 10, false);
  assert.deepEqual(effects.map(effect => effect.name), ["icon", "path", "count"]);
  assert.ok(effects[0].frames[1].scale > 1);
  assert.equal(effects[1].frames[0].fillOpacity, 0);
  assert.match(effects[1].frames[1].filter, /drop-shadow/);
  assert.equal(effects[1].frames.at(-1).fill, "#ff304f");
  assert.equal(effects[1].frames.at(-1).fillOpacity, 1);
  assert.equal(effects[2].frames.at(-1).translate, "0 0");
  feedback.mediaLike(button, false, 9, true);
  assert.equal(effects.length, 4);
  assert.equal(effects[3].frames.at(-1).fillOpacity, 0);
  feedback.mediaLike(button, true, 10, false);
  assert.ok(effects.every(effect => effect.cancelled));
  assert.equal(effects.length, 4, "rollback must not look like another tap");
});

test("initial saved likes and reduced motion do not animate", () => {
  for (const reduced of [false, true]) {
    const { button, effects, player } = surface(reduced);
    feedback.mediaLike(button, false, 0, false);
    feedback.mediaLike(button, true, 12, false);
    if (reduced) {
      feedback.mediaLike(button, false, 11, true);
      feedback.mediaLike(button, true, 12, true);
      feedback.videoHeart(player);
    }
    assert.equal(effects.length, 0);
  }
});

test("a second tap cancels pause on that video only, and detached videos never receive delayed playback", () => {
  const timers = new Set(), calls = [];
  let now = 0;
  const ownerDocument = { defaultView: {
    performance: { now: () => now },
    setTimeout(callback, delay) { assert.equal(delay, 320); timers.add(callback); return callback; },
    clearTimeout: callback => timers.delete(callback),
  } };
  const first = { ownerDocument, isConnected: true, paused: false };
  const second = { ...first }, removed = { ...first };
  const tap = (video, id) => feedback.videoTap(video, () => calls.push("pause " + id), () => calls.push("like " + id));
  tap(first, 1);
  tap(second, 2);
  tap(removed, 3);
  removed.isConnected = false;
  now = 300;
  tap(first, 1);
  timers.forEach(callback => callback());
  assert.deepEqual(calls, ["like 1", "pause 2"]);
});

function requests() {
  const read = Promise.withResolvers(), write = Promise.withResolvers(), posts = [];
  const fetch = async (_url, options) => {
    if (options.method === "POST") posts.push(JSON.parse(options.body));
    return { ok: true, json: () => options.method === "POST" ? write.promise : read.promise };
  };
  return { read, write, posts, fetch };
}

function discovery() {
  const file = readFileSync("src/live-shell/app/20-render.js", "utf8");
  const f = surface(), network = requests(), events = [], errors = [];
  const context = vm.createContext({
    URLSearchParams, publicMediaLikeStates: new Map(), publicMediaLikeLoads: new Map(),
    window: { MyDancrActionFeedback: feedback, location: { protocol: "https:" } },
    fetch: network.fetch, document: { querySelectorAll: () => [f.button] },
    trackHomeTvFeedEvent: (...args) => events.push(args),
    showHomeTvFeedFeedback: (_slide, message) => errors.push(message),
  });
  vm.runInContext(file.slice(file.indexOf("    function publicMediaLikeKey("), file.indexOf("    function clearHomeTvFeedEngagedTimer("))
    + file.slice(file.indexOf("    async function applaudHomeTvFeedVideo("), file.indexOf("    async function shareHomeTvFeedVideo(")), context);
  return { ...f, ...network, context, events, errors };
}

test("TV double taps replay a 600ms heart without adding a second like or letting an older read undo it", async () => {
  const f = discovery();
  const clip = { id: "clip", likeCount: 4 };
  f.context.preparePublicMediaLikeButton(f.button, "video", clip.id, 4);
  const loading = f.context.loadPublicMediaLikes([{ mediaType: "video", mediaId: clip.id }]);
  const tap = () => f.context.applaudHomeTvFeedVideo(clip, f.player);
  const saving = tap();
  await tap();
  assert.equal(f.count.textContent, "5");
  assert.equal(f.button.disabled, true);
  f.write.resolve({ ok: true, liked: true, likeCount: 5 });
  await saving;
  f.read.resolve({ ok: true, likes: [{ mediaType: "video", mediaId: "clip", liked: false, likeCount: 4 }] });
  await loading;
  await tap();
  assert.equal(f.button["aria-pressed"], "true");
  assert.equal(f.count.textContent, "5");
  assert.deepEqual(f.posts, [{ mediaType: "video", mediaId: "clip", liked: true }]);
  assert.deepEqual(f.events, [["clip", "applause"]]);
  const hearts = f.effects.filter(effect => effect.name === "heart");
  assert.equal(hearts.length, 3);
  assert.equal(hearts.at(-1).options.duration, 600);
  assert.equal(hearts.at(-1).frames.at(-1).opacity, 0);
  assert.equal(hearts.filter(effect => !effect.cancelled).length, 1);
});

test("a TV card prepared off screen shows its saved heart and animates the first tap", async () => {
  const f = discovery();
  f.context.document.querySelectorAll = () => [];
  f.context.publicMediaLikeStates.set(f.context.publicMediaLikeKey("video", "clip"), {
    liked: true, loaded: true, likeCount: 6, pending: false,
  });
  f.context.preparePublicMediaLikeButton(f.button, "video", "clip", 5);
  assert.equal(f.button["aria-pressed"], "true");
  assert.equal(f.count.textContent, "6");
  assert.equal(f.effects.length, 0);
  f.context.document.querySelectorAll = () => [f.button];
  const saving = f.context.togglePublicMediaLike("video", "clip");
  assert.equal(f.effects[0].frames.at(-1).fillOpacity, 0);
  f.write.resolve({ ok: true, liked: false, likeCount: 5 });
  await saving;
  assert.equal(f.count.textContent, "5");
});

test("a rejected photo like restores the count, control and outline", async () => {
  const f = discovery();
  f.context.preparePublicMediaLikeButton(f.button, "photo", "image", 1);
  const status = {};
  const saving = f.context.togglePublicMediaLike("photo", "image", status);
  assert.equal(f.count.textContent, "2");
  f.write.resolve({ ok: false });
  await saving;
  assert.equal(f.count.textContent, "1");
  assert.equal(f.button["aria-pressed"], "false");
  assert.equal(f.button.disabled, false);
  assert.ok(f.effects.every(effect => effect.cancelled));
  assert.match(status.textContent, /Unable to update/);
});

test("the React hook treats double taps as like-only while normal clicks can undo", async () => {
  const source = readFileSync("src/lib/dancr/use-anonymous-media-likes.ts", "utf8");
  const f = requests(), exports = {}, refs = [];
  let state, cursor, initialized = false;
  const hooks = {
    useMemo: fn => fn(), useCallback: fn => fn,
    useRef: value => refs[cursor++] ??= { current: value },
    useState: init => [state ??= init(), update => { state = update(state); }],
    useEffect: effect => { if (!initialized) effect(); },
  };
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  } }).outputText, { exports, require: () => hooks, fetch: f.fetch, AbortController, URLSearchParams });
  const seed = { mediaType: "video", mediaId: "movie", likeCount: 2 };
  const render = () => {
    cursor = 0;
    const result = exports.useAnonymousMediaLikes([seed]);
    initialized = true;
    return result;
  };
  const feed = render();
  const saving = feed.toggle("video", "movie", "like");
  await feed.toggle("video", "movie", "like");
  f.write.resolve({ ok: true, liked: true, likeCount: 3 });
  await saving;
  f.read.resolve({ ok: true, likes: [{ ...seed, liked: false }] });
  await new Promise(resolve => setImmediate(resolve));
  const liked = render();
  assert.equal(liked.stateFor("video", "movie").likeCount, 3);
  await liked.toggle("video", "movie", "like");
  await liked.toggle("video", "movie");
  assert.deepEqual(f.posts.map(body => body.liked), [true, false]);
});
