import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import { renderToStaticMarkup } from "react-dom/server";
import postcss from "postcss";
import ts from "typescript";

const require = createRequire(import.meta.url);
const read = file => readFileSync(new URL("../app/dashboard/" + file, import.meta.url), "utf8");
const code = ts.transpileModule(read("VenueTeamPanel.tsx"), { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
} }).outputText;
const item = id => ({ id, actorName: "Club owner", actorRole: "owner", summary: "Event " + id,
  createdAt: "2026-12-12T12:00:00Z" });

function panel(storage = new Map(), scope = "user:club") {
  const state = [], effects = [], listeners = new Map(), exports = {};
  let index, dirty, tree;
  const hooks = {
    useId: () => "activity",
    useRef: () => ({ current: null }),
    useCallback: callback => callback,
    useEffect: callback => effects.push(callback),
    useState(initial) {
      const i = index++;
      if (!(i in state)) state[i] = typeof initial === "function" ? initial() : initial;
      return [state[i], next => {
        state[i] = typeof next === "function" ? next(state[i]) : next;
        dirty = true;
      }];
    },
  };
  vm.runInNewContext(code, { exports, require: name => {
    if (name === "react") return hooks;
    if (name === "react/jsx-runtime") return require(name);
    return {};
  }, window: {
    localStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    addEventListener: (name, listener) => listeners.set(name, listener),
  } });
  function render(activity, props = {}) {
    for (let i = 0; i < 5; i++) {
      index = 0;
      dirty = false;
      tree = exports.VenueRecentActivity({ scope, active: true, activity, ...props });
      effects.splice(0).forEach(effect => effect());
      if (!dirty) return renderToStaticMarkup(tree);
    }
    assert.fail("Activity did not settle");
  }
  function buttons(node) {
    if (!node?.props) return [];
    if (node.type === "button") return [node.props];
    return [node.props.children].flat().flatMap(buttons);
  }
  return { render, toggle: () => buttons(tree)[0].onClick(), clear: () => buttons(tree)[1].onClick(),
    sync: key => listeners.get("storage")({ key }) };
}

test("recent activity is collapsed and inert until opened, then counts only new arrivals in purple", () => {
  const storage = new Map();
  const first = panel(storage);
  const rows = [item("a"), item("b")];
  const initial = first.render(rows);
  assert.match(initial, /aria-expanded="false" aria-controls="activity"/);
  assert.match(initial, /id="activity"[^>]*inert="" aria-hidden="true"/);
  assert.match(initial, /data-new="true"[^>]*>2</);
  assert.equal(storage.size, 0);
  first.toggle();
  const open = first.render(rows);
  assert.match(open, /aria-expanded="true"/);
  assert.doesNotMatch(open, /inert=/);
  assert.match(open, /data-new="false"[^>]*>2</);
  assert.match(open, /Clear all/);
  first.toggle();
  assert.match(first.render([item("c"), ...rows]), /data-new="true"[^>]*>1</);
  assert.match(panel(storage).render(rows), /data-new="false"[^>]*>2</);
});

test("clear all survives reload, syncs tabs and preserves other accounts, clubs and same-time arrivals", () => {
  const storage = new Map();
  const first = panel(storage), second = panel(storage);
  const rows = [item("a")];
  first.render(rows);
  second.render(rows);
  first.toggle();
  first.render(rows);
  first.clear();
  const cleared = first.render(rows);
  assert.match(cleared, /caught up/);
  assert.doesNotMatch(cleared, /Event a|Clear all/);
  second.sync([...storage.keys()][0]);
  assert.doesNotMatch(second.render(rows), /Event a/);
  assert.doesNotMatch(panel(storage).render(rows), /Event a/);
  assert.match(panel(storage, "other:club").render(rows), /Event a/);
  assert.match(panel(storage, "user:other").render(rows), /Event a/);
  const next = first.render([item("b"), ...rows], { active: false });
  assert.match(next, /data-new="true"[^>]*>1</);
  assert.match(next, /Event b/);
  assert.doesNotMatch(next, /Event a/);
  assert.doesNotMatch([...storage.values()].join(), /Club owner|Event a/);
});

test("loading, unavailable and empty states stay distinct, even with storage disabled", () => {
  const blocked = () => { throw new Error("blocked"); };
  const view = panel({ get: blocked, set: blocked });
  view.render(null);
  view.toggle();
  assert.match(view.render(null, { isLoading: true }), /Loading activity/);
  assert.match(view.render(null), /Activity is unavailable/);
  assert.match(view.render([]), /No club team changes/);
  view.render([item("a")]);
  view.clear();
  assert.match(view.render([item("a")]), /caught up/);
});

test("an open tab refreshing before a storage event cannot restore activity cleared elsewhere", () => {
  const storage = new Map();
  const first = panel(storage), second = panel(storage);
  const rows = [item("a")];
  first.render(rows);
  second.render(rows);
  first.toggle();
  first.render(rows);
  first.clear();
  second.toggle();
  const refreshed = second.render([item("b"), ...rows]);
  assert.doesNotMatch(refreshed, /Event a/);
  assert.match(refreshed, /Event b/);
  assert.match(panel(storage).render([item("b"), ...rows]), /data-new="false"[^>]*>1</);
});

test("activity uses the dashboard motion settings and purple for unread counts", () => {
  const styles = postcss.parse(read("venue-appearance.css"));
  const rules = {};
  styles.walkRules(rule => { rules[rule.selector] = rule.toString(); });
  assert.match(rules["#venue-team .venue-activity-drawer"], /grid-template-rows: 0fr;\s+transition: grid-template-rows var\(--dash-speed\)/);
  assert.match(rules['#venue-team .venue-activity-drawer[aria-hidden="false"]'], /grid-template-rows: 1fr/);
  assert.match(rules['#venue-team .venue-activity-count[data-new="true"]'], /var\(--dash-violet\)/);
});
