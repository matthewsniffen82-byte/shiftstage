import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import postcss from "postcss";

const read = name => readFileSync("src/live-shell/" + name, "utf8");
const intro = read("hero-intro.js");
const css = postcss.parse(read("styles/hero-intro.css"));

function landing({ session = new Map(), hidden = false, reduced = false, profile = false } = {}) {
  const motion = { matches: !reduced };
  const layers = [];
  const art = {
    naturalWidth: 800, isConnected: true,
    matches: selector => selector === ".reference-hero > img.hero-art",
    parentElement: { appendChild(layer) { layers.push(layer); } },
  };
  const listeners = new Map();
  const document = {
    hidden, documentElement: { matches: () => profile },
    addEventListener(type, callback, options) {
      if (type === "load" || type === "error") assert.equal(options, true, "image events require capture");
      listeners.set(type, callback);
    },
    removeEventListener(type, callback) {
      if (listeners.get(type) === callback) listeners.delete(type);
    },
    createElement(tag) {
      assert.equal(tag, "span");
      return Object.assign(new EventTarget(), {
        setAttribute(name, value) { this[name] = value; },
        appendChild(child) { this.child = child; return child; },
        remove() { this.removed = true; },
      });
    },
  };
  const window = {
    matchMedia(query) { assert.equal(query, "(prefers-reduced-motion: no-preference)"); return motion; },
    sessionStorage: { getItem: key => session.get(key), setItem: (key, value) => session.set(key, value) },
  };
  vm.runInNewContext(intro, { document, window });
  const fire = (type, target = art) => listeners.get(type)?.({ type, target });
  return { fire, document, motion, layers, session, art };
}

test("only the first loaded hero in a tab plays, then all lighting is removed", () => {
  const f = landing();
  f.fire("load", { matches: () => false });
  assert.equal(f.layers.length, 0);
  f.fire("load");
  const [lights] = f.layers;
  assert.equal(lights.className, "hero-intro");
  assert.equal(lights["aria-hidden"], "true");
  lights.child.dispatchEvent(new Event("animationend"));
  assert.ok(lights.removed);
  f.fire("load"); // A responsive source swap or tab change cannot restart the effect.
  assert.equal(f.layers.length, 1);
  const back = landing({ session: f.session });
  back.fire("load");
  assert.equal(back.layers.length, 0);
});

test("background arrivals wait for visibility and clean up on interruption", () => {
  const f = landing({ hidden: true });
  f.fire("load");
  assert.equal(f.layers.length, 0);
  assert.equal(f.session.size, 0);
  f.document.hidden = false;
  f.fire("visibilitychange");
  f.layers[0].child.dispatchEvent(new Event("animationcancel"));
  assert.ok(f.layers[0].removed);
});

test("reduced motion, profile links and failed or missing artwork leave the original untouched", () => {
  for (const mode of ["reduced", "profile", "error", "removed", "changed"]) {
    const f = landing({ reduced: mode === "reduced", profile: mode === "profile" });
    if (mode === "removed") f.art.isConnected = false;
    if (mode === "changed") f.motion.matches = false;
    f.fire(mode === "error" ? "error" : "load");
    assert.equal(f.layers.length, 0, mode);
    assert.equal(f.session.size, 0);
  }
});

test("blocked session storage still allows one entrance in the document", () => {
  const f = landing({ session: null });
  f.fire("load");
  f.fire("load");
  assert.equal(f.layers.length, 1);
});

test("the rising light and synchronized pulse animate only decorative layers", () => {
  const media = css.nodes.find(node => node.params === "(prefers-reduced-motion: no-preference)");
  const layer = media.nodes.find(rule => rule.selector === ".reference-hero > .hero-intro");
  const props = Object.fromEntries(layer.nodes.map(node => [node.prop, node.value]));
  assert.equal(props.position, "absolute");
  assert.equal(props["pointer-events"], "none");
  assert.equal(props["z-index"], "auto", "the highlight must blend with the existing artwork");
  assert.equal(props["aspect-ratio"], "1590 / 889");
  css.walkDecls("animation", decl => {
    assert.equal(decl.parent.parent, media);
    assert.match(decl.parent.selector, /\.hero-intro/);
    assert.doesNotMatch(decl.value, /infinite/);
  });
  assert.match(media.toString(), /hero-ignite 620ms/);
  assert.match(media.toString(), /hero-glow 1200ms/);
  assert.match(css.toString(), /translateY\(-100%\)/);
  assert.doesNotMatch(css.toString(), /url\(|\.hero-art/);
});
