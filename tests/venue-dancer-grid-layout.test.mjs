import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const venue = postcss.parse(read("../app/dashboard/venue-dancer-grid.css"));
const home = postcss.parse(read("../src/live-shell/styles/override-styles-04-dancr-button-system-home-dancer-grid-action-rail-feed-card-actio.css"));
const homeFinishes = postcss.parse(read("../public/dancr-ui-consistency.v1.css"));
const premium = postcss.parse(read("../app/dashboard/venue-premium.css"));
const homeGrid = "#results.home-dancer-grid.home-dancer-three-column";

function declarations(root, selector) {
  const values = {};
  root.walkRules(rule => {
    if (rule.selector !== selector || rule.parent.type !== "root") return;
    rule.walkDecls(({ prop, value }) => { values[prop] = value; });
  });
  return values;
}

test("venue roster and request grids match the homepage's columns and spacing at every width", () => {
  const expected = declarations(home, homeGrid);
  const actual = declarations(venue, "body .venue-dancer-grid");
  for (const property of ["grid-template-columns", "gap", "align-items"]) {
    assert.equal(actual[property], expected[property], property);
  }
  assert.equal(actual.width, "100%");
  assert.equal(actual["min-width"], "0");
  const sharedSpacing = homeFinishes.nodes.find(rule => rule.type === "rule" && rule.selector.includes(".venue-dancer-grid:not(.venue-performance-cards)"));
  assert.ok(sharedSpacing?.selector.includes(homeGrid), "public and dashboard grids share the final spacing rule");
  assert.ok(sharedSpacing.selector.includes(".profile-upload-items"), "media uploads use the same spacing");
  const gap = sharedSpacing.nodes.find(node => node.prop === "gap");
  assert.equal(gap.value, "var(--dancr-media-grid-gap, 7px)");
  assert.ok(gap.important, "override legacy grid gaps consistently");
  venue.walkRules(rule => {
    if (rule.selector !== "body .venue-dancer-grid") return;
    assert.equal(rule.parent.type, "root", "no two/four-column breakpoint overrides");
  });
});

test("rosters, saved cards, galleries, TV and review grids share one gap on both axes", () => {
  const spacing = homeFinishes.nodes.find(rule => rule.selector?.includes(".venue-dancer-grid:not(.venue-performance-cards)"));
  for (const selector of [
    ".ir-directory-grid", ".vip-dancers", ".vip-request-dancers", ".customer-followed-dancer-grid",
    ".customer-favorite-club-grid", "#modalGallery", ".profile-media-grid", ".ir-profile-photos",
    ".profile-upload-items", ".dancer-pending-media-grid", ".dancer-club-preview-grid",
    ".dancer-media-library-strip", ".dancer-photo-batch-previews", ".tv-strip-list", ".tv-managed-grid",
    ".tv-video-viewer-gallery", ".admin-tv-list", ".admin-media-review-grid", ".venue-media-review-grid",
  ]) {
    assert.ok(spacing.selector.includes(selector), selector);
  }
  const gap = spacing.nodes.find(node => node.prop === "gap").value;
  const clubs = postcss.parse(read("../public/club-brand-cards.css"));
  const feedGaps = [];
  clubs.walkRules(/\[data-venue-scroll-feed\]$/, rule => {
    rule.walkDecls("gap", node => feedGaps.push(node.value));
  });
  assert.deepEqual(feedGaps, [gap]);
  const columns = homeFinishes.nodes.find(rule => rule.selector?.includes(".media-batch-grid.venue-dancer-grid"));
  assert.equal(columns.nodes.find(node => node.prop === "column-gap").value, gap);
});

test("mobile dancer rows recover their surrounding panel padding without widening media galleries", () => {
  const widths = [];
  homeFinishes.walkDecls("--dancer-row-width", d => widths.push(d));
  assert.equal(widths.length, 1);
  const [width] = widths;
  const rule = width.parent;
  assert.equal(rule.parent.parent.params, "(max-width: 720px)");
  assert.equal(width.value, "calc(100vw - 2 * var(--profile-frame-inset, 8px))");
  for (const selector of [homeGrid, "#dashTonightList", "#dashFollowedList", ".customer-followed-dancer-grid",
    ".ir-directory-grid", ".venue-dancer-grid:not(", ".venue-requested-scroll", ".vip-roster-scroll",
    ".vip-request-dancers", ".venue-media-dancer-grid", ".admin-media-dancer-grid",
    ".media-batch-grid.venue-dancer-grid:has(> .venue-dancer-card)"]) {
    assert.ok(rule.selector.includes(selector), selector);
  }
  assert.match(rule.selector, /\.venue-dancer-grid:not\(\.venue-performance-cards, \.media-batch-grid, \.venue-requested-scroll \*, \.venue-profile-overlay \*\)/);
  assert.doesNotMatch(rule.selector, /profile-media-grid|media-review-grid|home-tv-feed|club-brand-card/);
  const styles = Object.fromEntries(rule.nodes.map(d => [d.prop, d.value]));
  assert.equal(styles.width, "var(--dancer-row-width)");
  assert.equal(styles["max-width"], "none");
  assert.equal(styles["margin-inline"], "calc((100% - var(--dancer-row-width)) / 2)");
  const mobile = rule.parent.parent;
  const value = (selector, property) => mobile.nodes.find(node => node.selector?.includes(selector))
    ?.nodes.find(node => node.prop === property)?.value;
  assert.equal(value(".vip-request-list:has(.vip-request-dancers)", "grid-template-columns"), "minmax(0, 1fr)");
  assert.equal(value(".ir-operations:has(.ir-request-grid)", "grid-template-columns"), "minmax(0, 1fr)");
  assert.equal(value(".venue-table-request-identity", "aspect-ratio"), "9 / 16");
  assert.equal(value(".venue-most-requested .venue-requested-scroll", "padding-inline"), "0");
  assert.equal(value(".admin-grid:has(#admin-review-media-panel:not([hidden]) .admin-media-dancer-grid)", "overflow"), "visible");
});

test("whole venue cards match homepage dimensions, not just the photo area", () => {
  const expected = declarations(home, `${homeGrid} > .home-dancer-grid-card`);
  homeFinishes.walkRules(rule => {
    if (!rule.selector.endsWith(".home-dancer-grid-card.is-compact-directory")) return;
    rule.walkDecls("border-radius", ({ value }) => { expected["border-radius"] = value; });
  });
  assert.equal(expected["border-radius"], "8px", "include the homepage's final rounded-card override");
  const card = declarations(venue, "body .venue-dancer-grid .venue-dancer-card");
  const photo = declarations(venue, "body .venue-dancer-grid .venue-card-portrait");
  for (const property of ["width", "min-width", "max-width", "height", "min-height", "max-height", "aspect-ratio", "margin", "padding", "border", "border-radius", "background"]) {
    assert.equal(card[property], expected[property], property);
  }
  assert.equal(photo["aspect-ratio"], expected["aspect-ratio"]);
  assert.equal(photo["border-radius"], expected["border-radius"]);
  assert.equal(photo.width, "100%");
  assert.equal(photo.height, "100%");
  assert.equal(declarations(venue, "body .venue-dancer-grid button.ir-profile-link.venue-card-profile")["border-radius"], expected["border-radius"]);
  assert.equal(card.overflow, "visible", "profile dialogs and staff menus must not be clipped");
  assert.equal(declarations(venue, "body .venue-dancer-grid .venue-card-details")["overflow-wrap"], "anywhere");
});

test("live venue grids recover the panel inset without moving headings or filters", () => {
  let panelInset, gridWidth, gridMargin;
  premium.walkRules(rule => {
    if (rule.selector.includes(":is(.info-panel, .venue-workspace-summary,")) {
      rule.walkDecls("padding", ({ value }) => { panelInset = value; });
    }
    if (rule.selector.includes(".venue-roster-content > .venue-dancer-grid")) {
      assert.ok(rule.selector.includes("#table-requests.ir-panel > .venue-dancer-grid"));
      assert.doesNotMatch(rule.selector, /venue-dancer-approvals|media-batch-grid/, "review grids use the review panel inset");
      rule.walkDecls("width", ({ value, important }) => {
        gridWidth = value;
        assert.ok(important, "override the shared public grid width");
      });
      rule.walkDecls("margin-inline", ({ value, important }) => {
        gridMargin = value;
        assert.ok(important, "override the shared public grid margins");
      });
    }
  });
  assert.equal(panelInset, "var(--dash-pad)");
  assert.equal(gridWidth, `calc(100% + 2 * ${panelInset})`);
  assert.equal(gridMargin, `calc(0px - ${panelInset})`);
});

test("club approvals use the full review width from opening, and admin portraits retain the same width", () => {
  const approvals = postcss.parse(read("../app/components/media-batches.css"));
  const discovery = postcss.parse(read("../public/dancr-aesthetic.v1.css"));
  let compared = false;
  discovery.walkDecls("--dancer-discovery-content-gutter", gutter => {
    if (gutter.parent.selector !== "body.dancer-directory-active > .app > main.stack") return;
    const breakpoint = gutter.parent.parent.params;
    const inset = gutter.value;
    approvals.walkAtRules("media", media => {
      if (media.params !== breakpoint) return;
      media.walkDecls("--approval-grid-width", width => {
        assert.equal(width.value, `calc(100cqi - 2 * ${inset})`);
        compared = true;
      });
    });
  });
  assert.ok(compared, "compare the approval width with the homepage mobile gutter at the same breakpoint");
  const visibleClub = "html:has(#venue-workspace-roster:not([hidden]) #venue-approval-panel:not([hidden]))";
  const container = approvals.nodes.find(rule => rule.type === "rule" && rule.selectors.includes(visibleClub));
  assert.equal(container?.nodes.find(node => node.prop === "container-type")?.value, "inline-size");
  const clubFrame = "#venue-dashboard #venue-approvals .media-batch-review";
  const adminFrame = ".admin-shell.dashboard-shell-admin .media-batch-review:has(.media-batch-grid > article)";
  const rule = approvals.nodes.find(rule => rule.type === "rule" && rule.selectors.includes(clubFrame));
  assert.ok(rule?.selectors.includes(adminFrame));
  const frame = declarations(approvals, rule.selector);
  assert.equal(frame.width, "var(--approval-grid-width)");
  assert.equal(frame["box-sizing"], "content-box", "frame padding and border sit outside the photos");
  assert.equal(frame["max-width"], "none", "the narrower dashboard shell cannot shrink the photos");
  assert.ok(frame["margin-inline"].includes("var(--approval-grid-width)"), "keep empty and populated frames centered");
});

test("roster channel labels wrap in full instead of truncating Internal or External", () => {
  const label = declarations(venue, 'body .venue-dancer-grid[aria-label="Dancer roster cards"] .venue-card-caption > small');
  assert.equal(label["white-space"], "normal");
  assert.equal(label.overflow, "visible");
  assert.equal(label["text-overflow"], "clip");
  assert.equal(label["overflow-wrap"], "normal", "keep each channel word intact");
  assert.equal(label["word-break"], "normal");
});

test("details, profile errors and actions cannot add height to a compact card", () => {
  const profile = declarations(venue, "body .venue-dancer-grid button.ir-profile-link.venue-card-profile");
  assert.equal(profile.height, "100%");
  const menu = declarations(venue, "body .venue-dancer-grid .venue-card-menu");
  assert.equal(menu.position, "absolute");
  assert.equal(menu.inset, "0");
  assert.equal(menu["pointer-events"], "none", "the menu wrapper must not cover the profile target");
  const popover = declarations(venue, "body .venue-dancer-grid .venue-card-menu > .venue-card-popover");
  assert.equal(popover.position, "absolute");
  assert.equal(popover.overflow, "auto");
  assert.equal(popover["pointer-events"], "auto");
  const error = declarations(venue, 'body .venue-dancer-grid .ir-profile-control > small[role="status"]');
  assert.equal(error.position, "absolute");
  assert.equal(error.overflow, "auto");
  for (const column of [1, 2]) {
    assert.equal(declarations(venue, `body .venue-dancer-grid .venue-dancer-card:nth-child(3n + ${column}) .venue-card-popover`).right, "auto");
  }
});

test("demo and live venue rosters and requests all use the same grid stylesheet", () => {
  for (const file of ["VenueDemoDashboard", "VenueNfcTagPanel", "VenueMostRequestedDancers", "VenueDancerPerformance"]) {
    const source = read(`../app/dashboard/${file}.tsx`);
    assert.ok(source.includes('import "./venue-dancer-grid.css";'));
    assert.match(source, /className="venue-dancer-grid(?: [^"]*)?"/);
  }
  const internal = read("../app/internal/InternalRoster.tsx");
  assert.ok(internal.includes('import "../dashboard/venue-dancer-grid.css";'));
  assert.match(internal, /className="venue-dancer-grid(?: [^"]*)?" aria-label="Table request cards"/);
});
