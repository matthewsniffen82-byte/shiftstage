import assert from "node:assert/strict";
import { readFileSync } from "./helpers/dashboard-test-fs.mjs";
import test from "node:test";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { renderToStaticMarkup } from "react-dom/server";

const dashboard = readFileSync(new URL("../app/dashboard/DashboardClient.tsx", import.meta.url), "utf8");

test("the final dancer workspace focuses on sharing instead of redundant billing cards", () => {
  const workspace = readFileSync("app/dashboard/DancerDashboardPanels.tsx", "utf8");
  assert.match(workspace, /id="dancer-visibility-sharing"[\s\S]*id="dancer-share"[\s\S]*<DancerSharePanel profile=\{profile\} \/>/);
  assert.doesNotMatch(dashboard, /id="dancer-sharing-billing"/);
  assert.doesNotMatch(dashboard, /function DancerBillingPanel/);
  assert.doesNotMatch(dashboard, /<Metric label="Subscription" value="FREE"/);
  assert.doesNotMatch(dashboard, /<Metric label="Monthly cost" value="\$0"/);
});

test("sharing uses one compact link row with equal copy and open actions", () => {
  assert.match(dashboard, /className="share-link-row"/);
  assert.match(dashboard, /Profile link copied\./);
  assert.match(dashboard, /role="status" aria-live="polite"/);
  const base = readFileSync(new URL("../public/dashboard-base.css", import.meta.url), "utf8");
  assert.match(base, /\.share-actions \{ display: grid !important; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.doesNotMatch(dashboard, /Free · \$0\/month|share-free-badge/);
});

function sharing(navigator) {
  const source = readFileSync("app/dashboard/DancerDashboardPanels.tsx", "utf8");
  const panel = source.slice(source.indexOf("function DancerSharePanel("), source.indexOf("function checkInErrorMessage("));
  const exports = {}, slots = [];
  let cursor;
  vm.runInNewContext(ts.transpileModule("export " + panel, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports, require: createRequire(import.meta.url), navigator, Link: "a",
    dancerDashboardProfileHref: slug => "/dancers/" + slug,
    useState(initial) {
      const slot = cursor++;
      return [slots[slot] ?? initial, next => { slots[slot] = next; }];
    },
  });
  const render = (profile = {}) => {
    cursor = 0;
    return exports.DancerSharePanel({ profile: { slug: "demo-dancer", ...profile } });
  };
  function button(label, node = render()) {
    if (node?.type === "button" && node.props.children === label) return node;
    return [node?.props?.children].flat().filter(child => child?.props).map(child => button(label, child)).find(Boolean);
  }
  return { html: profile => renderToStaticMarkup(render(profile)), click: label => button(label).props.onClick() };
}

test("native share, clipboard fallback and QR use the same public profile URL", async () => {
  const url = "https://mydancr.com/dancers/demo-dancer";
  let shared, copied;
  const device = { share: async data => { shared = data.url; }, clipboard: { writeText: async value => { copied = value; } } };
  const ui = sharing(device);
  assert.doesNotMatch(ui.html(), /share-qr\?/);
  await ui.click("Share profile");
  assert.equal(shared, url);
  delete device.share;
  await ui.click("Share profile");
  assert.equal(copied, url);
  ui.click("Show QR code");
  assert.ok(ui.html().includes("/api/public/share-qr?url=" + encodeURIComponent(url)));
  for (const flags of [{ is_incognito: true }, { is_public: false }, { isPublic: false }]) {
    assert.doesNotMatch(ui.html(flags), /demo-dancer|share-qr|Copy link/);
    assert.match(ui.html(flags), /Manage visibility/);
  }
  ui.click("Hide QR code");
  assert.doesNotMatch(ui.html(), /share-qr\?/);
});
