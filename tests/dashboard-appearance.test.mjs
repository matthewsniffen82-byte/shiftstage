import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { posix as path } from "node:path";
import postcss from "postcss";

const read = file => readFileSync(new URL("../app/" + file, import.meta.url), "utf8");
const css = file => postcss.parse(read(file), { from: file });
const tokens = css("components/dashboard-tokens.css");
const shared = css("components/dashboard-surfaces.css");
const roles = ["dashboard/customer", "dashboard/dancer", "dashboard/venue", "admin/admin", "vip/vip"];
const styles = [tokens, shared, ...roles.map(name => css(name + "-appearance.css")),
  css("internal/internal-dashboard.css"), css("pickups/pickup-inbox.css"), css("components/dashboard-help.module.css")];

function eachDashboardLayer(visit) {
  for (const sheet of styles) {
    const layer = sheet.nodes.find(node => node.name === "layer" && node.params === "dancr-dashboard");
    assert.ok(layer, sheet.source.input.file);
    visit(layer);
  }
}

test("dashboard paint wins over legacy important layers and stays out of the public shell", () => {
  const root = read("layout.tsx");
  assert.match(root, /dashboard-tokens\.css[\s\S]+dancr-typography\.v1\.css/);
  assert.doesNotMatch(root, /dashboard-surfaces\.css|-appearance\.css/);
  for (const file of ["dashboard/layout.tsx", "admin/AdminClient.tsx", "vip/VipDashboard.tsx", "internal/layout.tsx", "pickups/layout.tsx"]) {
    assert.match(read(file), /import "\.\.\/components\/dashboard-surfaces\.css"/, file);
  }
  for (const name of roles) {
    const entry = name.startsWith("dashboard/") ? name + "/layout.tsx" :
      name === "admin/admin" ? "admin/AdminClient.tsx" : "vip/VipDashboard.tsx";
    assert.ok(read(entry).includes(path.basename(name) + "-appearance.css"), entry);
  }
  tokens.walkRules(rule => {
    assert.doesNotMatch(rule.selector, /:root|\bbody\b|\.ir-guest/);
    assert.match(rule.selector, /\.dashboard-shell/);
  });
});

test("Help and Messages shares the dashboard refresh circle without an inset button", () => {
  assert.match(read("components/DashboardHelp.tsx"), /<section[^>]+data-dashboard-messages/);
  assert.match(tokens.toString(), /\[data-dashboard-messages\] \.mydancr-refresh-button/);
  const rules = [];
  shared.walkRules(/\.mydancr-refresh-button/, rule => {
    if (rule.selector.includes(".dashboard-identity-back-row") && rule.selector.includes("[data-dashboard-messages]")) {
      rules.push(rule.toString());
    }
  });
  const css = rules.join("\n");
  assert.match(css, /\.mydancr-refresh-button:not\(\.has-label\)\s*\{[^}]*border-radius: 50% !important/);
  assert.match(css, /\.mydancr-refresh-button::before\s*\{[^}]*content: none !important/);
  assert.match(css, /\.mydancr-refresh-button svg\s*\{[^}]*width: 21px[^}]*color: inherit !important/);
});

test("the VIP opening indicator is available before the lazy lounge component loads", () => {
  const entry = read("vip/VipClient.tsx");
  assert.match(entry, /dynamic\(\(\) => import\("\.\/VipDashboard"\)/);
  assert.match(entry, /vip-container vip-loading" role="status"/);
  assert.match(tokens.toString(), /\.vip-dashboard-shell \.vip-loading\[role="status"\]/);
  assert.doesNotMatch(shared.toString(), /\.vip-loading/);
});

test("dashboard properties resolve and transitions respect reduced motion", () => {
  const defined = new Set();
  tokens.walkDecls(/^--dash-/, decl => defined.add(decl.prop));
  eachDashboardLayer(layer => layer.walkDecls(decl => {
    for (const [, name] of decl.value.matchAll(/var\((--dash-[\w-]+)/g)) {
      assert.ok(defined.has(name), decl.error("Undefined " + name).message);
    }
    if (decl.prop === "animation") {
      assert.match(decl.parent.parent.params, /prefers-reduced-motion: no-preference/);
    }
  }));
  assert.match(tokens.toString(), /prefers-reduced-motion: reduce[\s\S]*--dash-speed: 0s/);
});

test("dashboard polish leaves media sizing, crops, and roster grid density to the existing components", () => {
  eachDashboardLayer(layer => layer.walkRules(rule => {
    if (!/(\bimg\b|\bvideo\b|portrait|thumbnail|venue-dancer-grid|media-library-strip|upload-grid|pending-media-preview)/.test(rule.selector)) return;
    rule.walkDecls(/^(?:aspect-ratio|(?:min-|max-)?(?:width|height)|object-position|grid-template-columns|transform)$/, decl => {
      assert.fail(decl.error("Unexpected media geometry change").message);
    });
  }));
});

test("compact layouts give shortcuts, counts, and pickup periods room for complete labels", () => {
  const mobile = [];
  eachDashboardLayer(layer => layer.walkAtRules("media", media => {
    if (/max-width/.test(media.params)) mobile.push(media.toString());
  }));
  const rules = mobile.join("\n");
  assert.match(rules, /\.dancer-profile-shortcuts\s*\{[^}]+repeat\(2,/);
  assert.match(rules, /\.venue-guests-tabs[^{}]+button\s*\{[^}]+flex-direction:\s*column/);
  assert.match(rules, /\.admin-workspace-nav > button\s*\{[^}]+flex-direction:\s*column/);
  assert.match(rules, /\.pickup-period button:nth-last-child\(-n\+2\)\s*\{[^}]+grid-column:\s*span 3/);
});
