import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { posix as path } from "node:path";
import postcss from "postcss";

const read = file => readFileSync(new URL("../app/" + file, import.meta.url), "utf8");
const css = file => postcss.parse(read(file), { from: file });
const tokens = css("components/dashboard-tokens.css");
const shared = css("components/dashboard-surfaces.css");
const common = css("../public/dancr-ui-consistency.v1.css");

test("cards, section breaks and fields use separate spacing across dashboards and discovery", () => {
  const spacing = {};
  css("../public/dancr-brand-tokens.v1.css").walkDecls(/^--dancr-/, decl => {
    spacing[decl.prop] = decl.value;
  });
  for (const [name, pixels] of Object.entries({
    "page-inset": 16, "section-gap": 32, "card-gap": 16, "card-padding": 20, "heading-gap": 8,
    "content-gap": 16, "action-gap": 10, "grid-gap": 7, "form-gap": 20,
  })) {
    assert.equal(spacing["--dancr-" + name], pixels + "px", name);
  }
  const rows = new Map();
  for (const sheet of [shared, common]) {
    sheet.walkDecls("row-gap", decl => {
      if (decl.parent.parent.params === "dancr-nightlife") rows.set(decl.parent.selector, decl.value);
    });
  }
  for (const [selector, gap] of [
    [".customer-view", "card"], [".venue-workspace-panel", "card"], [".vip-account-grid", "card"],
    [".dancer-profile-workspace", "section"], [".customer-credential-form", "form"],
  ]) {
    assert.ok([...rows].some(([rule, value]) => rule.includes(selector) && value === "var(--dancr-" + gap + "-gap)"), selector);
  }
});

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

test("dashboards, Help and Messages, discovery and club embeds share one icon-only refresh circle", () => {
  assert.match(read("components/DashboardHelp.tsx"), /<section[^>]+data-dashboard-messages/);
  assert.match(tokens.toString(), /\[data-dashboard-messages\] \.mydancr-refresh-button/);
  for (const file of ["layout.tsx", "../src/live-shell/shell.html", "embed/venues/[slug]/route.ts"]) {
    assert.match(read(file), /dancr-ui-consistency\.v1\.css/, file);
  }
  for (const file of ["components/RefreshButton.tsx",
    "../src/live-shell/app/26-sync-discovery-city-scope.js", "embed/venues/[slug]/route.ts"]) {
    assert.match(read(file), /mydancr-refresh-button/, file);
  }
  const layer = common.nodes.find(node => node.name === "layer" && node.params === "dancr-palette.refresh-controls");
  const selector = "body.dancr-button-system .mydancr-refresh-button:not(.has-label)";
  const values = suffix => Object.fromEntries(layer.nodes.find(rule => rule.selector === selector + suffix)
    .nodes.filter(decl => decl.important).map(decl => [decl.prop, decl.value]));
  const circle = values("");
  assert.equal(circle.width, "44px");
  assert.equal(circle.height, "44px");
  assert.equal(circle.padding, "2px");
  assert.equal(circle.border, "0");
  assert.equal(circle["background-clip"], "content-box");
  assert.equal(circle["border-radius"], "50%");
  assert.equal(circle.background, "var(--dash-raised, #1c1c22)");
  assert.equal(circle.color, "#e8e8e8");
  assert.equal(values("::before").content, "none");
  const arrow = values(" > svg");
  assert.equal(arrow.width, "18px");
  assert.equal(arrow.height, "18px");
  assert.equal(arrow.flex, "0 0 18px");
  assert.equal(arrow["stroke-width"], "1.75");
  assert.equal(arrow.color, "inherit");
  for (const sheet of [shared, css("components/dashboard-android.css")]) {
    sheet.walkRules(/\.vip-actions button/, rule => {
      assert.match(rule.selector, /\.vip-actions button:not\(:where\(\.mydancr-refresh-button\)\)/);
    });
  }
});

test("busy refresh arrows share one speed and respect reduced motion on guest grids too", () => {
  const animations = [];
  common.walkRules(/\.mydancr-refresh-button\[aria-busy="true"\] > svg$/, rule => {
    rule.walkDecls("animation", decl => {
      assert.ok(decl.important);
      animations.push([rule.parent.name === "media" ? rule.parent.params : "default", decl.value]);
    });
  });
  assert.deepEqual(animations, [
    ["default", "var(--dancr-spinner-motion)"],
    ["(prefers-reduced-motion: reduce)", "none"],
  ]);
  for (const sheet of [css("internal/internal-guest.css"), css("../public/venue-grid-embed.css")]) {
    sheet.walkRules(/ir-roster-refresh|#venue-refresh/, rule => {
      assert.doesNotMatch(rule.selector, /::before/);
      rule.walkDecls(/^animation/, decl => assert.fail(decl.error("Local refresh animation").message));
    });
  }
});

test("the VIP opening message is available before the lazy lounge component loads", () => {
  const entry = read("vip/VipClient.tsx");
  assert.match(entry, /dynamic\(\(\) => import\("\.\/VipDashboard"\)/);
  assert.match(entry, /vip-container vip-loading" role="status">Opening your VIP lounge…/);
  assert.match(entry, /import "\.\/vip-premium\.css"/);
  assert.match(css("vip/vip-premium.css").toString(), /\.vip-loading\s*\{/);
  assert.doesNotMatch(shared.toString(), /\.vip-loading/);
});

test("loading messages have no placeholder bars and the dancer opening spinner is centered and delayed", () => {
  const opening = '.dashboard-shell-dancer[aria-busy="true"] > .venue-dashboard-loading-spinner';
  const layout = {};
  tokens.walkRules(rule => {
    if (rule.selector.includes("::after") && /loading|aria-busy|role="status"/.test(rule.selector)) {
      rule.walkDecls(/^background/, decl => assert.doesNotMatch(decl.value, /linear-gradient/));
    }
    if (rule.selector !== opening) return;
    for (const decl of rule.nodes.filter(node => node.type === "decl")) layout[decl.prop] = decl.value;
    if (layout.transition) {
      assert.equal(rule.parent.params, "(prefers-reduced-motion: no-preference)");
      assert.match(rule.toString(), /@starting-style\s*\{\s*opacity: 0/);
    }
  });
  assert.deepEqual(layout, {
    position: "fixed", inset: "0", margin: "auto",
    width: "var(--dancr-spinner-page)", height: "var(--dancr-spinner-page)",
    transition: "opacity 120ms ease 200ms",
  });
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

test("embedded age verification and its privacy explanation share their parent surface", () => {
  const gate = css("dashboard/dancer-dashboard.css");
  const rules = [];
  gate.walkRules(rule => rules.push(rule));
  const flat = rules.find(rule => rule.selector.includes("#dancer-onboarding-age"));
  assert.equal(flat.parent.params, "dancr-dashboard");
  assert.match(flat.selector, /#dancer-verification/);
  assert.match(flat.selector, /\.dancer-age-explanation > \.dancer-age-privacy/);
  for (const [prop, value] of Object.entries({ background: "transparent", border: "0", padding: "0", "box-shadow": "none" })) {
    assert.equal(flat.nodes.find(node => node.prop === prop && node.important)?.value, value, prop);
  }
  assert.doesNotMatch(gate.toString(), /\.dancer-age-verification \.button::before|--age-button-face/);
});

test("media pills use one review palette on the dancer dashboard and in standalone TV Studio", () => {
  const sheet = css("dashboard/dancer-appearance.css");
  const colors = new Map();
  tokens.walkDecls(/^--dash-/, decl => {
    if (decl.parent.selector.includes(".tv-studio-page [data-media-status]")) colors.set(`var(${decl.prop})`, decl.value);
  });
  const ink = {};
  sheet.walkDecls("--review-ink", decl => {
    for (const [, state] of decl.parent.selector.matchAll(/\[data-media-status="(\w+)"\]/g)) ink[state] = colors.get(decl.value);
  });
  assert.deepEqual(ink, {
    draft: "#82b4ff", approved: "#32d583", pending: "#f5b942", delayed: "#f5b942",
    needs_changes: "#ff737d", rejected: "#ff737d", failed: "#ff737d",
  });
  const paint = new Map();
  sheet.walkRules(/^\[data-media-status\]$|^\.dancer-media-status-face,/, rule => {
    rule.walkDecls(decl => { if (decl.important) paint.set(decl.prop, decl); });
  });
  assert.equal(paint.get("color").value, "var(--review-ink, #c4c4ce)");
  const background = paint.get("background");
  assert.equal(background.value, "rgb(11 11 11 / 90%)");
  for (const part of [".dancer-main-photo-state", ".dancer-media-club-label", ".tv-video-status", ".dancer-media-slot-progress"]) {
    assert.ok(background.parent.selector.includes(part), part);
  }
});

test("dashboard polish leaves media sizing, crops, and roster grid density to the existing components", () => {
  eachDashboardLayer(layer => layer.walkRules(rule => {
    if (!/(\bimg\b|\bvideo\b|portrait|thumbnail|venue-dancer-grid|media-library-strip|upload-grid|pending-media-preview)/.test(rule.selector)) return;
    rule.walkDecls(/^(?:aspect-ratio|(?:min-|max-)?(?:width|height)|object-position|grid-template-columns|transform)$/, decl => {
      assert.fail(decl.error("Unexpected media geometry change").message);
    });
  }));
});

test("View profile shares the other dancer shortcuts’ neutral styling, including on dimmed Android", () => {
  for (const sheet of [shared, css("components/dashboard-android.css"), css("dashboard/dancer-appearance.css"),
    css("dashboard/dancer-dashboard-refinements.css")]) {
    sheet.walkRules(/#dancer-view-profile|\.dancer-profile-public-link/, rule => {
      rule.walkDecls(/^(?:background(?:-.*)?|filter|color|font-weight)$/, decl => {
        assert.fail(decl.error("View profile should inherit the shared shortcut style").message);
      });
    });
  }
});

test("compact layouts give shortcuts, counts, and pickup periods room for complete labels", () => {
  const mobile = [];
  eachDashboardLayer(layer => layer.walkAtRules("media", media => {
    if (/max-width/.test(media.params)) mobile.push(media.toString());
  }));
  const rules = mobile.join("\n");
  assert.match(rules, /\.dancer-profile-shortcuts\s*\{[^}]+repeat\(2,/);
  assert.match(rules, /\.venue-guests-tabs[^{}]+button\s*\{[^}]+flex-direction:\s*column/);
  assert.match(rules, /\.venue-vip-tabs[^{}]+button\s*\{[^}]+flex-direction:\s*column !important/);
  assert.match(rules, /\.admin-workspace-nav > button\s*\{[^}]+flex-direction:\s*column/);
  assert.match(rules, /\.pickup-period button:nth-last-child\(-n\+2\)\s*\{[^}]+grid-column:\s*span 3/);
});

test("dancer and VIP counts stay in the corner without shifting tab icons", () => {
  const badge = {};
  shared.walkRules(".dashboard-nav-count", rule => {
    rule.walkDecls(decl => { badge[decl.prop] = decl.value; });
  });
  assert.equal(badge.position, "absolute");
  assert.equal(badge.right, "3px");
  shared.walkRules(/\.(?:dancer|vip)-dashboard-nav.*svg/s, rule => {
    assert.ok(!rule.nodes.some(node => node.prop === "translate"), rule.selector);
  });
});

test("club Results groups the summary and metrics in one card and gives reports their own margins", () => {
  const venue = css("dashboard/venue-appearance.css");
  const important = (selector, prop) => {
    let result;
    venue.walkRules(rule => {
      if (rule.selectors.includes(selector)) rule.walkDecls(prop, decl => { if (decl.important) result = decl.value; });
    });
    return result;
  };
  for (const wrapper of ["#venue-workspace-business.venue-results-panel", ".venue-results-panel > #venue-overview"]) {
    assert.equal(important(wrapper, "padding"), "0");
    assert.equal(important(wrapper, "background"), "transparent");
    assert.equal(important(wrapper, "box-shadow"), "none");
  }
  assert.equal(important("#venue-overview", "gap"), "var(--dancr-card-gap)");
  assert.equal(important("#venue-overview .venue-results-snapshot", "padding"), "var(--dash-pad)");
  assert.equal(important("#venue-overview .venue-value-analytics", "gap"), "var(--dancr-card-gap)");
  assert.equal(important("#venue-overview .venue-auto-categories", "gap"), "var(--dancr-card-gap)");
  const extraMargins = [];
  css("dashboard/venue-dashboard.css").walkRules(".venue-value-methodology", rule => {
    rule.walkDecls(/^margin/, decl => { if (decl.value !== "0") extraMargins.push(decl.toString()); });
  });
  assert.deepEqual(extraMargins, [], "How counting works uses the report grid gap alone");
  assert.equal(important("#venue-overview details[open] > summary > .venue-report-chevron", "transform"), "rotate(180deg)");
  assert.match(read("dashboard/VenueValueAnalytics.tsx"), /className="venue-results-snapshot">\s*<div className="venue-results-intro">[\s\S]*?className="venue-priority-metrics"[^\n]*\s*<\/div>\s*<div className="venue-auto-categories"/);
});

test("Club separates peer cards with consistent insets and divides the two previews within their card", () => {
  const styles = css("dashboard/venue-workspace.css");
  const value = (selector, prop) => {
    let result;
    styles.walkRules(selector, rule => rule.walkDecls(prop, decl => { result = decl.value; }));
    return result;
  };
  assert.equal(value("#venue-workspace-venue:not([hidden])", "gap"), "var(--dancr-card-gap)");
  assert.equal(value("#venue-workspace-venue > .venue-publication-panel", "padding"), "var(--dash-pad)");
  assert.equal(value("#venue-workspace-venue > .dashboard-section > summary", "padding"), "var(--dash-pad)");
  assert.equal(value(".venue-page-preview", "border"), undefined);
  assert.match(value(".venue-page-preview + .venue-page-preview", "border-inline-start"), /--dash-divider/);
});

test("Club opens long sections on the page without an extra card inset", () => {
  const styles = css("dashboard/venue-workspace.css");
  const property = (selector, prop) => {
    let result;
    styles.walkRules(selector, rule => rule.walkDecls(prop, decl => { result = decl.value; }));
    return result;
  };
  const groups = "#venue-workspace-venue > :is(#venue-account, #venue-tools, #venue-team)";
  assert.equal(property(groups + "[open]", "background"), "transparent");
  assert.equal(property(groups + " > .venue-dashboard-section-body", "padding"), "var(--dancr-card-gap) 0 0");
  assert.equal(property("#venue-workspace-venue .venue-review-hours th", "white-space"), "nowrap");
  assert.equal(property("#venue-tools #venue-support", "grid-template-columns"), "minmax(0, 1fr)");
});
