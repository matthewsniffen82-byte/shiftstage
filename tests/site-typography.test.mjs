import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";
import { staticAssetVersions } from "../src/generated/static-asset-versions.mjs";
import { venueEmbedPolicy } from "../src/lib/security/venue-embed-policy.mjs";
import { isPublicVenueEmbedRequest } from "../src/lib/security/venue-embed-access.mjs";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const css = read("public/dancr-typography.v1.css");
const sheet = postcss.parse(css);

function role(...selectors) {
  const matches = [];
  sheet.walkRules(rule => {
    if (selectors.every(selector => selector === ":root" ? rule.selector === selector : rule.selector.includes(selector))) {
      matches.push(Object.fromEntries(rule.nodes.map(node => [node.prop, node.value])));
    }
  });
  assert.equal(matches.length, 1, selectors.join(", "));
  return matches[0];
}

test("text roles use the local type scale and reserve extra bold for the wordmark", () => {
  const tokens = role(":root");
  assert.match(tokens["--font-ui"], /^Inter,/);
  assert.equal(tokens["--font-display"], '"Plus Jakarta Sans", var(--font-ui)');
  assert.match(tokens["--font-mydancr-wordmark"], /^Manrope,/);
  for (const [name, size] of Object.entries({
    "stat-label": 11, caption: 12, navigation: 12, support: 13, body: 14,
    reading: 15, input: 16, title: 18, section: 20, page: 24,
  })) assert.equal(tokens["--dancr-text-" + name], size + "px");
  assert.equal(tokens["--dancr-text-discovery-title"], "clamp(27px, 7.4vw, 34px)");
  assert.equal(role(".discovery-section-head > #tabTitle")["font-size"], "var(--dancr-text-discovery-title)");
  assert.equal(tokens["--dancr-profile-name-size"], "clamp(30px, 8.6vw, 40px)");
  assert.equal(tokens["--font-headline"], '"Bebas Neue", var(--font-display)');
  assert.equal(tokens["--font-name"], "var(--font-headline)");
  assert.equal(tokens["--dancr-leading-body"], "1.5");
  assert.equal(tokens["--dancr-leading-display"], "1.15");
  sheet.walkRules(rule => {
    rule.walkDecls("font-weight", decl => {
      if (Number(decl.value) > 700) {
        assert.equal(decl.value, "800");
        assert.match(rule.selector, /\.mydancr-live-logo/);
      }
    });
  });
});

test("participation disclaimers override paragraph sizing on discovery, club profiles and guest rosters", () => {
  const notes = [];
  sheet.walkRules(rule => {
    if (rule.selectors.includes(".roster-participation-note")) notes.push(rule);
  });
  assert.equal(notes.length, 1);
  const [note] = notes;
  assert.deepEqual(note.selectors, [".roster-participation-note", '.ir-guest .ir-roster-scope-note:not([role="status"])']);
  assert.equal(note.parent.params, "dancr-typography");
  assert.deepEqual(note.nodes.map(d => [d.prop, d.value, d.important]), [["font-size", "var(--dancr-text-caption)", true]]);
  assert.equal(role(":root")["--dancr-text-caption"], "12px");
});

test("profile, media and TV names match and compact text keeps its own scale", () => {
  const name = role("#modalName", ".profile-titlebar-identity h1", ".profile-media-identity strong",
    ".home-tv-feed-dancer-name", ".tv-card-stage-name");
  assert.equal(name["font-family"], "var(--font-name)");
  assert.equal(name["font-size"], "var(--dancr-profile-name-size)");
  assert.equal(name["letter-spacing"], ".025em");
  assert.equal(name["text-transform"], "uppercase");
  const grid = role(".home-dancer-grid-name", ".ir-dancer-copy", ".vip-dancer-copy", ".venue-card-caption");
  assert.equal(grid["font-family"], name["font-family"]);
  assert.equal(grid["font-size"], "var(--dancr-text-grid-name)");
  assert.equal(role(".home-dancer-grid-venue", ".home-dancer-grid-city")["font-size"], "var(--dancr-text-grid-caption)");
  assert.equal(role("[data-profile-metric] dd", ".metric > strong")["font-variant-numeric"], "tabular-nums");
  assert.equal(role("[data-profile-metric] dt", ".metric > span")["font-size"], "var(--dancr-text-stat-label)");
  assert.equal(role(".free-entry-cta", ".home-tv-feed-deal-action")["font-size"], "var(--dancr-text-media-control)");
  assert.equal(role("#discoveryTabs", ".active")["font-weight"], "var(--dancr-weight-semibold)");
  assert.equal(role("input:not", "select, textarea", "range")["font-size"], "var(--dancr-text-input)");
});

test("every text font ships as a valid, content-addressed local WOFF2 with its license", () => {
  const families = new Set();
  sheet.walkAtRules("font-face", rule => {
    const declarations = Object.fromEntries(rule.nodes.map(node => [node.prop, node.value]));
    families.add(declarations["font-family"].replaceAll("'", ""));
    assert.equal(declarations["font-display"], "swap");
    const [, family, hash] = declarations.src.match(/url\(\/fonts\/([a-z-]+)-([a-f0-9]{12})\.woff2\)/) || [];
    assert.ok(family, "Font requests stay on the site's own origin");
    assert.ok(isPublicVenueEmbedRequest("GET", `/fonts/${family}-${hash}.woff2`), family);
    assert.equal(declarations["font-weight"], family === "manrope" ? "800" : family === "bebas-neue" ? "400" : "400 700");
    const bytes = readFileSync(new URL(`../public/fonts/${family}-${hash}.woff2`, import.meta.url));
    assert.equal(bytes.toString("ascii", 0, 4), "wOF2");
    assert.equal(createHash("sha256").update(bytes).digest("hex").slice(0, 12), hash);
    assert.match(read(`public/fonts/${family}-OFL.txt`), /SIL OPEN FONT LICENSE/);
  });
  assert.deepEqual([...families].sort(), ["Bebas Neue", "Inter", "Manrope", "Plus Jakarta Sans"]);
  assert.equal(isPublicVenueEmbedRequest("GET", "/fonts/other-123456abcdef.woff2"), false);
  assert.equal(isPublicVenueEmbedRequest("POST", "/fonts/plus-jakarta-sans-123456abcdef.woff2"), false);
  assert.match(venueEmbedPolicy, /font-src 'self'/, "Club embeds permit the same local fonts");
  assert.equal(staticAssetVersions["/dancr-typography.v1.css"], createHash("sha256").update(css.replace(/\r\n?/g, "\n")).digest("hex").slice(0, 16));
});

test("React pages and standalone guest documents all load the shared typography", () => {
  assert.match(read("app/layout.tsx"), /import "\.\.\/public\/dancr-typography\.v1\.css"/);
  for (const file of [
    "src/live-shell/shell.html", "app/embed/venues/[slug]/route.ts",
    "app/auth/callback/route.ts", "app/auth/email-action/route.ts",
    "app/auth/venue-approval/route.ts", "app/auth/vip-setup/route.ts",
  ]) {
    assert.match(read(file), /href="\/dancr-typography\.v1\.css"/, file);
    assert.doesNotMatch(read(file), /fonts\.googleapis\.com/, file);
  }
  for (const file of ["app/internal/layout.tsx", "app/pickups/layout.tsx", "app/venue-team/invite/[token]/page.tsx"]) {
    assert.doesNotMatch(read(file), /next\/font\/google/, "Nested layouts must use the shared font faces");
  }
});

test("shared text rules cannot replace icon pseudo-elements or club-logo artwork", () => {
  sheet.walkRules(rule => {
    assert.doesNotMatch(rule.selector, /::(?:before|after)/);
    rule.walkDecls(declaration => {
      assert.ok(!["background", "background-image", "color", "width", "height", "object-fit", "object-position"].includes(declaration.prop), declaration.prop);
    });
  });
  assert.match(read("public/dancr-aesthetic.v1.css"), /font-family: "MyDancr Profile Socials" !important/);
});
