import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import postcss from "postcss";
import sharp from "sharp";

const liveShell = await readFile(new URL("../outputs/index.html", import.meta.url), "utf8");
const aesthetic = await readFile(new URL("../public/dancr-aesthetic.v1.css", import.meta.url), "utf8");
const consistency = postcss.parse(await readFile(new URL("../public/dancr-ui-consistency.v1.css", import.meta.url), "utf8"));

test("the landing banner has one accessible headline and a separate Inter Medium city prompt", () => {
  const hero = liveShell.match(/<section class="hero reference-hero uploaded-hero-ready">[\s\S]*?<\/section>/)[0];
  assert.match(hero, /<img[^>]+alt=""/);
  assert.match(hero, /<h2 aria-label="Know who’s working\.">\s*<svg[^>]+aria-hidden="true"/);
  assert.deepEqual(Array.from(hero.matchAll(/<text [^>]+>([^<]+)<\/text>/g), match => match[1]), ["KNOW WHO’S", "WORKING"]);
  assert.match(hero, /<\/h2>\s*<p>Choose your city<\/p>/);
  assert.doesNotMatch(hero, /Plan your night|<circle|<ellipse|WORKING\./);

  const styles = {};
  consistency.walkRules(/\.discovery-hero-message/, rule => {
    styles[rule.selector] = Object.fromEntries(rule.nodes.map(d => [d.prop, d.value]));
  });
  assert.equal(styles[".reference-hero > .discovery-hero-message"].position, "absolute");
  const heading = styles[".reference-hero .discovery-hero-message h2"];
  const prompt = styles[".reference-hero .discovery-hero-message p"];
  assert.equal(heading.display, "block");
  assert.equal(heading["font-family"], "var(--font-headline)");
  assert.equal(prompt.display, "block");
  assert.equal(prompt.position, "absolute");
  assert.equal(prompt.left, "var(--discovery-edge, 2.72%)");
  assert.equal(prompt.font, "var(--dancr-weight-medium) var(--dancr-text-body)/1.35 var(--font-ui)");
});

test("the banner exposes the original glowing period, dancer and pole in the artwork", () => {
  let clip;
  consistency.walkRules(".discovery-hero-message::before", rule => {
    rule.walkDecls("clip-path", decl => { clip = decl.value; });
  });
  const points = clip.match(/^polygon\(([\s\S]*)\)$/)[1].split(",")
    .map(pair => pair.trim().split(/\s+/).map(parseFloat));
  // The printed G ends at 44.38%. The bright period starts at 45.37%.
  const edges = points.filter(([x, y], i) => x > 0 && points[i + 1]?.[0] === x && y < points[i + 1][1]);
  assert.equal(edges.length, 3);
  assert.ok(edges[1][0] >= 44.38 && edges[1][0] < 45.37);
  assert.ok(edges[1][1] < 56 && edges[2][1] > 59.8);
  assert.ok(points.every(([x]) => x < 60), "the artwork on the right stays visible");
});

test("mobile hero text starts at the grid edge while the end of WORKING stays beside the dot", () => {
  let title;
  consistency.walkRules("& h2", rule => {
    if (rule.parent.selector?.endsWith(".reference-hero > .discovery-hero-message")) title = rule;
  });
  assert.equal(title.parent.parent.params, "(max-width: 720px)");
  const css = Object.fromEntries(title.nodes.map(d => [d.prop, d.value]));
  assert.equal(css["--title-growth"], "calc((2.72vw - var(--discovery-edge)) / 0.4203)");
  assert.equal(css.width, "calc(100% + var(--title-growth))");
  assert.equal(css.left, "calc(-0.4475 * var(--title-growth))");
  assert.equal(css.top, "calc(-0.33125 * var(--title-growth))");
  for (const width of [320, 360, 430, 720]) {
    const growth = (width * 0.0272 - 9) / 0.4203;
    const x = fraction => (width + growth) * fraction - growth * 0.4475;
    assert.ok(Math.abs(x(0.0272) - 9) < 0.01);
    assert.ok(Math.abs(x((19 + 339) / 800) - width * 0.4475) < 0.01);
  }
});

test("the home wordmark follows the hero headline within the existing header height", () => {
  const header = "html body.dancr-button-system > .app > header ";
  const values = (suffix, media) => {
    const matches = [];
    consistency.walkRules((header + suffix).trim(), rule => {
      if (rule.parent.params === media) matches.push(rule);
    });
    assert.equal(matches.length, 1, suffix);
    return Object.fromEntries(matches[0].nodes.map(node => [node.prop, node.value]));
  };
  const mobile = "(max-width: 720px)", desktop = "(min-width: 721px)";
  assert.equal(values(".topbar").height, "52px");
  assert.equal(values("#brandHome.brand").height, "44px");
  assert.equal(values("#brandHome.brand")["justify-content"], "flex-start");
  assert.equal(values("#brandHome.brand").padding, "0");
  assert.equal(values("", mobile)["padding-inline"], "var(--discovery-edge)");
  assert.equal(values(".topbar", mobile)["padding-inline"], "0");
  assert.equal(values("#brandHome.brand", desktop)["margin-inline-start"], "max(0px, calc(50% - 303px))");
  const logo = values("#brandHome .home-wordmark");
  assert.equal(logo.width, "108px");
  assert.equal(logo["max-width"], "100%");
  assert.equal(logo.height, "auto");
  assert.equal(logo["pointer-events"], "none");
  const mobileLogo = values("#brandHome .home-wordmark", mobile);
  assert.equal(mobileLogo.width, "97.2px");
  assert.equal(mobileLogo.height, "30.6px");
  assert.equal(mobileLogo["object-fit"], "contain");
  assert.equal(mobileLogo["background-color"], "var(--dancr-color-brand-primary)");
  assert.equal(mobileLogo["border-radius"], "3.6px");
  assert.equal(values("#brandHome .home-wordmark", desktop).width, "141px");

  const menu = values("#guestMenuBtn", mobile);
  assert.equal(menu["inset-inline-start"], undefined);
  assert.equal(values(".utility-menu", mobile)["column-gap"], "4px");
  assert.equal(menu["margin-inline-end"], undefined);
});

test("mobile hamburger strokes end 2px inside the filter edge within the 44px target", () => {
  assert.match(liveShell, /#guestMenuBtn \{[^}]*width: 44px; height: 44px;/);
  assert.match(liveShell, /#guestMenuBtn svg \{[^}]*width: 22px;[^}]*stroke-width: 1\.8; stroke-linecap: round/);
  assert.match(liveShell, /id="guestMenuBtn"[^>]*>\s*<svg viewBox="0 0 24 24"[^>]*><path d="M4 6h16M4 12h16M4 18h16"/);
  let shift;
  consistency.walkDecls("--guest-menu-icon-shift", decl => { shift = decl.value; });
  const [, inset] = shift.match(/^calc\(([\d.]+)px - var\(--discovery-edge\) - 2px\)$/);
  const strokeInset = (44 - (16 + 1.8) * 22 / 24) / 2;
  assert.ok(Math.abs(strokeInset - Number(inset)) < 0.01);
});

test("Android shifts Login / Join 8px right inside its target and keeps the hamburger fixed", () => {
  const header = "html.is-android body.dancr-button-system > .app > header";
  const media = "screen and (max-width: 720px) and (forced-colors: none)";
  const mobileRule = selector => {
    let match;
    consistency.walkRules(selector, rule => { if (rule.parent.params === media) match = rule; });
    assert.ok(match, selector);
    return match;
  };
  const value = (rule, prop) => rule.nodes.find(d => d.prop === prop)?.value;
  const login = mobileRule(header + " #accountBtn:not(.account-icon-btn)");
  const [start, end] = value(login, "padding-inline").split(" ").map(parseFloat);
  assert.equal(start + end, 24);
  assert.equal((start - end) / 2, 8);
  assert.equal(value(login, "translate"), undefined);
  assert.equal(value(mobileRule(header + ":has(#guestMenuBtn:not([hidden]))"), "padding-inline-end"), "0");
  assert.equal(value(mobileRule(header + " #guestMenuBtn > svg"), "translate"), "var(--guest-menu-icon-shift) 0");
  consistency.walkRules(header + " #guestMenuBtn", rule => assert.equal(value(rule, "translate"), undefined));
});

test("iPhone moves Login / Join 8px right while keeping the menu target at the viewport edge", () => {
  const selector = "html:not(.is-android) body.dancr-button-system > .app > header #guestMenuBtn:not([hidden])";
  let rule;
  consistency.walkRules(selector, node => { rule = node; });
  const mobile = rule.nodes.find(node => node.name === "media");
  assert.equal(mobile.params, "screen and (max-width: 720px) and (pointer: coarse) and (forced-colors: none)");
  const values = node => Object.fromEntries(node.nodes.filter(d => d.type === "decl").map(d => [d.prop, d.value]));
  let login;
  consistency.walkRules("html:not(.is-android) body.dancr-button-system > .app > header #accountBtn:not(.account-icon-btn)", node => {
    login = node.nodes.find(child => child.name === "media");
  });
  assert.equal(login.params, mobile.params);
  assert.equal(values(login).translate, "8px 0");
  assert.equal(values(mobile).translate, "var(--discovery-edge) 0");
  assert.equal(values(mobile.nodes.find(node => node.selector === "& > svg")).translate, "var(--guest-menu-icon-shift) 0");
  assert.equal(values(mobile).background, "transparent");
  assert.equal(values(mobile)["border-color"], "transparent");
  assert.equal(values(mobile.nodes.find(node => node.selector === "&:focus-visible"))["outline-offset"], "-2px");
});

test("Login / Join uses white text without changing its surface or the signed-in icon", () => {
  const selector = "html body.dancr-button-system > .app > header #accountBtn:not(.account-icon-btn)";
  let login;
  consistency.walkRules(selector, rule => { login = rule; });
  assert.equal(login.parent.params, "dancr-palette.discovery-header");
  const paint = Object.fromEntries(login.nodes.filter(d => d.important).map(d => [d.prop, d.value]));
  assert.equal(paint.color, "#fff");
  assert.equal(paint["-webkit-text-fill-color"], "currentColor");
  assert.doesNotMatch(login.toString(), /(?:background|border|box-shadow)\s*:/);
});

test("only the dimmed Android home logo restores violet, white and blended letter edges", async () => {
  const filters = [];
  consistency.walkDecls("filter", decl => {
    if (decl.value === 'url("#home-wordmark-colors")') filters.push(decl);
  });
  assert.equal(filters.length, 1);
  const [filter] = filters;
  assert.ok(filter.important);
  assert.equal(filter.parent.selector, "& > .app > header #brandHome > .home-wordmark");
  assert.match(filter.parent.parent.selector, /^html\[data-android-dimmed\]/);
  assert.equal(filter.parent.parent.parent.parent.params, "screen and (forced-colors: none)");

  const definition = liveShell.match(/<filter id="home-wordmark-colors"[\s\S]*?<\/filter>/)?.[0];
  assert.match(definition, /color-interpolation-filters="sRGB"/);
  // Include the lighter violet and near-white sampled from Samsung dark mode.
  const swatches = ["#4b08df", "#b2b2b2", "#7f5dc9", "#6d28ff", "#ffffff", "#8134fe", "#fdf9fd"];
  const width = swatches.length + 1; // Leave the last pixel transparent.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="1">
    <defs>${definition}</defs><g filter="url(#home-wordmark-colors)">
    ${swatches.map((fill, x) => `<rect x="${x}" width="1" height="1" fill="${fill}"/>`).join("")}
    </g></svg>`;
  const pixels = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer();
  assert.deepEqual(Array.from({ length: width }, (_, x) => pixels.toString("hex", x * 4, x * 4 + 4)),
    ["6d28ffff", "ffffffff", "b693ffff", "6d28ffff", "ffffffff", "6d28ffff", "ffffffff", "00000000"]);
});

test("the Marquee wordmark keeps four evenly rounded corners and balanced padding at header sizes", async () => {
  const svg = await readFile(new URL("../public/mydancr-wordmark.svg", import.meta.url), "utf8");
  assert.doesNotMatch(svg, /<(?:text|image|script)\b/);
  for (const [width, padding] of [[96, 8], [97, 8], [108, 10], [141, 12]]) {
    const { data, info } = await sharp(Buffer.from(svg)).resize(width).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.ok(info.height < 44);
    const alpha = (x, y) => data[4 * (y * width + x) + 3];
    const corners = d => [
      alpha(d, d), alpha(width - 1 - d, d),
      alpha(d, info.height - 1 - d), alpha(width - 1 - d, info.height - 1 - d),
    ];
    assert.ok(corners(0).every(a => a === 0));
    assert.ok(corners(2).every(a => a === 255));
    const edge = corners(1);
    assert.ok(Math.max(...edge) - Math.min(...edge) < 10, `Symmetric corners at ${width}px`);
    if (width === 108) assert.ok(edge.every(a => a > 0 && a < 128), "4px corner radius at 108px");
    let violet = 0, white = 0;
    let left = width, right = width;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 230) continue;
      if (data[i] === 0x6d && data[i + 1] === 0x28 && data[i + 2] === 0xff) violet++;
      if (data[i + 1] > 150) {
        const x = (i / 4) % width;
        left = Math.min(left, x);
        right = Math.min(right, width - 1 - x);
      }
      if (data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255) white++;
    }
    assert.ok(Math.abs(left - right) <= 1, `Centered lettering at ${width}px`);
    assert.equal(Math.min(left, right), padding, `Violet side padding at ${width}px`);
    assert.ok(violet > width * 8 && white > width * 2, `Violet and white must both be visible at ${width}px`);
  }
});

test("the mobile wordmark balances the visible space beside the straight M and curved R", async () => {
  const svg = await readFile(new URL("../public/mydancr-wordmark.svg", import.meta.url));
  const width = Math.round(97.2 * 591 / 360); // 360 CSS pixels on the 591px-wide phone capture.
  const pixels = await sharp(svg).resize(width).extractChannel("green").raw().toBuffer();
  const isLetter = value => value > 150;
  let difference = 0, rows = 0;
  for (let start = 0; start < pixels.length; start += width) {
    const row = pixels.subarray(start, start + width);
    const left = row.findIndex(isLetter);
    const right = width - 1 - row.findLastIndex(isLetter);
    if (left < 0 || left > width / 4 || right > width / 4) continue;
    difference += right - left;
    rows++;
  }
  assert.ok(rows > 0 && Math.abs(difference / rows) < 0.5, "Average gaps should agree within half a pixel");
});

test("dancer discovery reuses canonical state and shared discovery-control dimensions", () => {
  assert.match(liveShell, /document\.body\.classList\.toggle\("dancer-directory-active", activeTab === "dancers"\)/);
  assert.match(liveShell, /<label id="citySelectLabel" for="citySelect">City<\/label>/);
  assert.match(aesthetic, /body\.dancer-directory-active[\s\S]*?#citySelectLabel \{[\s\S]*?clip-path: inset\(50%\)/);
  assert.match(aesthetic, /body\.dancer-directory-active[\s\S]*?grid-template-columns: minmax\(0, 1fr\) auto/);
  assert.match(aesthetic, /:is\(#citySelect, \.city-picker-trigger, \.home-filter-toggle\) \{[\s\S]*?height: 44px !important;[\s\S]*?min-height: 44px !important;[\s\S]*?max-height: 44px !important;[\s\S]*?border-radius: 14px !important/);
  assert.match(aesthetic, /\.home-filter-toggle \{[\s\S]*?min-width: 104px !important;[\s\S]*?padding-inline: 12px !important/);
});

test("directory heading, dynamic total, and segmented filters are compact and accessible", () => {
  assert.match(liveShell, /href="\/outputs\/dancr-aesthetic\.css"/);
  assert.match(liveShell, /: `\$\{resultCount\} dancer\$\{resultCount === 1 \? "" : "s"\}\$\{hasMoreDiscovery\(city\) && dancerTotal === null \? " loaded" : ""\}`/);
  assert.match(liveShell, /class="dancer-directory-filters[^\n]+role="group" aria-label="Filter dancers"/);
  assert.match(liveShell, /type="button"[\s\S]*?aria-controls="results"[\s\S]*?aria-pressed="\$\{active\}"/);
  assert.match(liveShell, /dancer-directory-filter-count">\$\{countLabel\}<\/span>/);
  assert.match(aesthetic, /#tabTitle \{[\s\S]*?font-size: clamp\(20px, 5\.35vw, 24px\)/);
  assert.match(aesthetic, /#tabCount \{[\s\S]*?border: 0 !important;[\s\S]*?background: transparent !important/);
  assert.match(aesthetic, /\.dancer-directory-filters \{[\s\S]*?width: 100%;[\s\S]*?gap: 2px !important;[\s\S]*?padding: 0;[\s\S]*?border: 0;[\s\S]*?background: transparent;/);
  assert.match(aesthetic, /\.dancer-directory-filter \{[\s\S]*?min-height: 48px !important/);
  assert.match(
    aesthetic,
    /#results\.home-dancer-grid > \.home-dancer-grid-heading \{\s*display: none !important/,
  );
});

test("the mobile discovery section and heading start with a shared page gutter", () => {
  assert.match(aesthetic, /--dancer-discovery-content-gutter: 6px/);
  const mobileGutters = [];
  postcss.parse(aesthetic).walkDecls("--dancer-discovery-content-gutter", declaration => {
    if (declaration.parent.selector !== "body.dancer-directory-active > .app > main.stack") return;
    mobileGutters.push(declaration);
  });
  assert.equal(mobileGutters.length, 1);
  assert.equal(mobileGutters[0].value, "var(--dancr-page-inset, 16px)");
  assert.equal(mobileGutters[0].parent.parent.params, "(max-width: 720px)");
  assert.match(aesthetic, /--dancr-media-grid-gap: var\(--dancr-grid-gap, 7px\)/);
  assert.match(
    aesthetic,
    /> :is\(\.home-discovery-controls, \.home-live-summary, section\.stack\) \{[\s\S]*?width: calc\(100% - \(2 \* var\(--dancer-discovery-content-gutter\)\)\) !important;[\s\S]*?margin-inline: var\(--dancer-discovery-content-gutter\) !important/,
  );
  assert.match(
    aesthetic,
    /> :is\(\.content-head\.discovery-section-head, #results\.home-dancer-grid\) \{[\s\S]*?width: 100% !important;[\s\S]*?margin-inline: 0 !important;[\s\S]*?padding-inline: 0 !important/,
  );
  assert.match(liveShell, /grid-template-columns: repeat\(3, minmax\(0, 1fr\)\) !important;/);
  assert.doesNotMatch(liveShell, /#results\.home-dancer-grid\.home-dancer-three-column \{[\s\S]{0,350}?margin-inline: -/);
});

test("Home shares the Club portrait columns on mobile and keeps the status buttons aligned to the selector", () => {
  const home = "#results.home-dancer-grid.home-dancer-three-column";
  const tracks = consistency.nodes.find(rule => rule.selectors?.includes("html body.dancr-button-system " + home)
    && rule.nodes.some(d => d.prop === "grid-template-columns"));
  assert.equal(tracks.nodes.find(d => d.prop === "grid-template-columns").value, "repeat(3, var(--dancr-dancer-column-width))");
  assert.match(tracks.selector, /\.venue-dancer-grid:not\(/);
  assert.equal(tracks.nodes.find(d => d.prop === "justify-content").value, "center");
  consistency.walkDecls("--dancr-dancer-column-width", d => {
    if (d.parent.selector === ":root") return;
    assert.equal(d.parent.parent.params, "(min-width: 721px)");
    assert.equal(d.value, "minmax(0, 1fr)");
  });
  assert.match(liveShell, /\.dancer-directory-filters,[^{]+\{\s*grid-column: 1 \/ -1;/);
  const mobile = consistency.nodes.find(node => node.params === "(max-width: 720px)" &&
    node.nodes.some(rule => rule.selector?.endsWith("> " + home)));
  const grid = mobile.nodes.find(rule => rule.selector?.endsWith("> " + home));
  const filters = grid.nodes.find(rule => rule.selector?.includes(".dancer-directory-filters"));
  assert.equal(filters.nodes.find(d => d.prop === "width").value, "100%");
  assert.equal(filters.nodes.find(d => d.prop === "justify-self").value, "center");
});

test("segmented dancer filters use semantic active colors and neutral inactive states", () => {
  assert.match(aesthetic, /data-dancer-directory-filter="now"\]\.is-active:not\(\.is-empty\)[\s\S]*?var\(--dancr-color-live\)/);

  assert.match(liveShell, /const statusDot = '<span class="dancer-directory-filter-status" aria-hidden="true"><\/span>';/);
  assert.match(
    aesthetic,
    /data-dancer-directory-filter="now"\]\.is-active:not\(\.is-empty\)[\s\S]*?> \.dancer-directory-filter-status \{[\s\S]*?display: block;[\s\S]*?width: 6px;[\s\S]*?height: 6px;[\s\S]*?flex-basis: 6px;[\s\S]*?background: var\(--dancr-color-live\)[\s\S]*?box-shadow: 0 0 8px var\(--dancr-color-live-soft\)/,
  );
  assert.match(aesthetic, /\.dancer-directory-filter:not\(\.is-active\) \{[\s\S]*?var\(--dancr-color-surface-raised\)/);
  assert.doesNotMatch(liveShell, /data-dancer-directory-filter="now"\]:not\(\.is-empty\):not\(\.is-active\) span \{[\s\S]*?#4dec9d/);
});

test("existing city, radius, club, Working Now, Not Working Now, and filter result logic remains canonical", () => {
  assert.match(liveShell, /const radiusLabel = distanceSelect\?\.value \|\| "25 mi"/);
  assert.match(liveShell, /const venueLabel = venueName === "all" \? "All Clubs" : resolveVenueByName\(venueName, city\)\?\.name \|\| venueName/);
  assert.match(liveShell, /function updateHomeLiveSummary\(city\)[\s\S]*?const workingNow = discoveryWorkingNowCount\(city\)/);
  assert.match(liveShell, /now: profiles\.filter\(\(profile\) => isWorkingTonight\(profile, city\)\)\.length/);
  assert.match(liveShell, /not_now: profiles\.filter\(\(profile\) => !isWorkingTonight\(profile, city\)\)\.length/);
  assert.match(liveShell, /if \(dancerDirectoryFilter === "now" \|\| selectedVenueFilter\(\) !== "all"\)[\s\S]*?groups\.workingNow/);
  assert.match(liveShell, /label: "Not Working Now", className: "is-open", profiles: groups\.notWorkingNow/);
});

test("directory tabs reserve a stable border so every selected state has an outline", () => {
  assert.match(
    aesthetic,
    /> #results\.home-dancer-grid \.dancer-directory-filter \{[\s\S]*?box-sizing: border-box;[\s\S]*?border: 1px solid transparent !important;/,
  );
  assert.match(
    aesthetic,
    /data-dancer-directory-filter="now"\]\.is-active:not\(\.is-empty\) \{[\s\S]*?border-color: var\(--dancr-color-live-strong\) !important;/,
  );
  assert.match(
    aesthetic,
    /\.dancer-directory-filter\.is-active \{[\s\S]*?border-color: var\(--dancr-color-brand-primary-strong\) !important;/,
  );
});

test("narrow and long-label safeguards keep controls and counts collision-free", () => {
  assert.match(aesthetic, /:is\(\.city-picker-trigger-value, #citySelect\) \{[\s\S]*?text-overflow: ellipsis;[\s\S]*?white-space: nowrap/);
  assert.match(aesthetic, /@media \(max-width: 360px\) \{[\s\S]*?grid-template-columns: minmax\(0, 1fr\) 104px/);
  assert.match(aesthetic, /#tabCount \{[\s\S]*?white-space: nowrap/);
  assert.match(liveShell, /const empty = filter\.id === "now" \? workingNow\.count === 0 : countKnown && count === 0/);
  assert.match(liveShell, /empty \? " is-empty" : ""/);
});

test("city and Filters labels share one visual center without resizing their controls", () => {
  assert.match(
    aesthetic,
    /body\.dancer-directory-active\.dancr-button-system[\s\S]*?\.city-picker-trigger-value,[\s\S]*?\.home-filter-toggle > span:not\(\.home-filter-toggle-count\) \{[\s\S]*?align-self: center;[\s\S]*?line-height: 18px !important;/,
  );
  assert.match(
    aesthetic,
    /:is\(\.city-picker-trigger-icon, \.city-picker-chevron, \.home-filter-toggle-icon\) \{[\s\S]*?display: block;[\s\S]*?align-self: center;/,
  );
});

test("expanded discovery filters stay compact and expose truthful reset state", () => {
  assert.match(liveShell, /class="home-filter-actions">\s*<button class="location-btn" id="locationBtn"[^>]*>[^]*?Use current location<\/span>\s*<\/button>\s*<button class="home-filter-reset" id="homeFilterReset"[^>]*hidden>Reset<\/button>\s*<\/div>/);
  assert.match(liveShell, /const homeFilterReset = document\.getElementById\("homeFilterReset"\)/);
  assert.match(liveShell, /if \(homeFilterReset\) homeFilterReset\.hidden = activeFilterCount === 0/);
  const reset = liveShell.match(/homeFilterReset\?\.addEventListener\("click"[\s\S]*?\n    \}\);/)?.[0] || "";
  assert.match(reset, /clubHoursFilter = "open"[\s\S]*?distanceSelect\.value = "25 mi"[\s\S]*?venueSelect\.value = "all"[\s\S]*?syncVenuePickerSelection\("all"\)[\s\S]*?render\(\)/);
  assert.doesNotMatch(reset, /showToast\(/);
  assert.match(aesthetic, /Expanded filters stay compact[\s\S]*?\.home-filter-toggle:is\(\.is-open, \.has-active-filters\) \{[\s\S]*?border-color: var\(--dancr-color-brand-primary-strong\) !important;[\s\S]*?outline: 0 !important;[\s\S]*?box-shadow: none !important;/);
  assert.match(aesthetic, /\.home-advanced-filters\.is-open \{[\s\S]*?gap: 8px !important;[\s\S]*?padding: 10px !important;[\s\S]*?box-shadow: none !important;/);
  assert.match(aesthetic, /\.home-advanced-filters :is\(#distanceSelect, #venueSelect, \.venue-picker-trigger\) \{[\s\S]*?height: 44px !important;[\s\S]*?max-height: 44px !important;/);
  assert.match(aesthetic, /#locationBtn\.location-btn,[\s\S]*?\.home-filter-reset \{[\s\S]*?height: 44px !important;[\s\S]*?max-height: 44px !important;/);
  assert.match(aesthetic, /#locationBtn\.location-btn \.icon \{[\s\S]*?color: var\(--dancr-color-info\) !important;/);
});

test("mobile discovery keeps the count at the right when it fits and wraps it whole on narrow rows", () => {
  assert.doesNotMatch(liveShell, /id="discoveryRefresh"/);
  assert.doesNotMatch(consistency.toString(), /#discoveryRefresh/);
  assert.match(liveShell, /<button id="homeTvNewVideos" type="button" hidden>New videos<\/button>/);
  const rules = [];
  consistency.walkRules((rule) => {
    if (rule.parent.type === "atrule" && ["(max-width: 600px)", "(max-width: 720px)"].includes(rule.parent.params)
      && rule.selector.includes("> .content-head.discovery-section-head")) rules.push(rule);
  });
  const ruleFor = (suffix) => rules.find((rule) => rule.selector.endsWith(suffix));
  const values = (rule) => Object.fromEntries(rule.nodes.map((node) => [node.prop, node.value]));
  const child = (rule, id) => values(rule.nodes.find(node => node.selector === "& > #" + id));
  const head = ruleFor(".discovery-section-head:not(:has(> #homeTvNewVideos:not([hidden])))");
  assert.ok(head);
  assert.equal(head.parent.params, "(max-width: 720px)");
  assert.doesNotMatch(head.selector, /dancer-directory-active|tv-section-head/);
  assert.equal(values(head).display, "flex");
  assert.equal(values(head)["flex-wrap"], "wrap");
  assert.equal(values(head)["min-height"], "0");
  assert.equal(values(head).gap, "2px 10px");
  const title = child(head, "tabTitle");
  assert.equal(title.flex, "1 1 auto");
  assert.equal(title["overflow-wrap"], "anywhere");
  assert.equal(title["font-size"], undefined, "placement does not restyle headings");
  const count = child(head, "tabCount");
  assert.equal(count.flex, "0 0 auto");
  assert.equal(count["max-width"], "100%");
  const total = child(head, "tabCount:not(.is-tv-venue-filter)");
  assert.equal(total["margin-inline-start"], "auto", "wrapped totals keep the same right edge");
  assert.equal(total["padding-inline-end"], "4px", "inset the club, video and dancer totals equally");
  const dancerTitle = values(rules.find(rule => rule.selector.includes("dancer-directory-active") && rule.selector.endsWith(" > #tabTitle")));
  assert.equal(dancerTitle["font-size"], "22px");
  assert.equal(dancerTitle.overflow, "visible");
  assert.equal(values(ruleFor(" > #tabTitle .tab-title-city"))["white-space"], "normal");
  const withUpdate = ruleFor(".discovery-section-head:has(> #homeTvNewVideos:not([hidden]))");
  assert.equal(withUpdate.parent.params, "(max-width: 600px)");
  assert.equal(values(withUpdate)["grid-template-areas"], '"title" "count"');
  assert.equal(child(withUpdate, "tabTitle")["grid-area"], "title");
  assert.equal(child(withUpdate, "tabCount")["grid-area"], "count");
  const update = child(withUpdate, "homeTvNewVideos");
  assert.equal(update["grid-column"], "2");
  assert.equal(update["grid-row"], "1 / span 2");
  const caption = consistency.nodes.find(rule => rule.selector?.endsWith(".discovery-section-head > #tabCount:not(.is-tv-venue-filter)"));
  assert.equal(values(caption)["align-self"], "center");
  assert.equal(values(caption)["font-size"], "11px");
  assert.equal(values(caption).border, "0");
  assert.equal(values(caption).background, "none");
  for (const rule of rules) assert.doesNotMatch(rule.selector, /#results|home-dancer-grid|dancer-directory-filter/, "the grid and its controls stay untouched");
});

test("dancer introduction has consistent gaps and no floating baseline-aligned count", () => {
  const prefix = "html body.dancer-directory-active.dancr-button-system > .app main.stack > ";
  const values = (selector) => {
    let found;
    consistency.walkRules((rule) => {
      if (rule.parent.type === "root" && rule.selector.replace(/\s+/g, " ") === selector) found = rule;
    });
    assert.ok(found, selector);
    return Object.fromEntries(found.nodes.map((node) => [node.prop, node.value]));
  };
  assert.equal(values(prefix + "#homeLiveSummary")["margin-block"], "0");
  assert.equal(values(prefix + "section.stack")["row-gap"], "var(--dancr-heading-gap)");
  const head = prefix + "section.stack > .content-head.discovery-section-head";
  assert.equal(values(head)["padding-block"], "0");
  assert.equal(values(head)["margin-block"], "0");
  const sharedHead = values(head.replace(".dancer-directory-active", ""));
  assert.equal(sharedHead.display, "grid");
  assert.equal(sharedHead["align-items"], "center");
  assert.equal(values(head).display, undefined, "a dancer-only layout must not override the shared grid");
  assert.equal(values(head)["min-height"], "44px");
  assert.equal(values(head + " > #tabCount")["align-self"], "center");
  assert.equal(values(head + " > #tabCount").padding, "0");
});

test("The mobile TV header aligns with the feed tabs while the player stays full width", () => {
  const rules = [];
  consistency.walkRules(rule => rules.push(rule));
  const heading = rules.find(rule => rule.selector === "main.stack > section.stack:has(> .discovery-section-head)");
  const stack = rules.find(rule => rule.selector === "main.stack:has(> section.stack > .discovery-section-head)");
  assert.equal(stack.nodes.find(d => d.prop === "row-gap").value, "var(--dancr-heading-gap)");
  assert.equal(heading.nodes.find(d => d.prop === "margin-top").value, "calc(var(--dancr-section-gap) - var(--dancr-heading-gap))");
  const compact = heading.nodes.find(node => node.params === "(max-width: 720px)");
  assert.equal(compact.nodes.find(d => d.prop === "margin-top").value, "calc(var(--dancr-section-gap) - var(--dancr-heading-gap) - 8px)");
  assert.equal(heading.nodes.find(d => d.prop === "row-gap").value, "var(--dancr-heading-gap)");
  const tv = rules.find(rule => rule.selector.endsWith("> .tv-section-head"));
  assert.equal(tv.parent.params, "(max-width: 720px)");
  const tvStack = tv.parent.nodes.find(rule => rule.selector?.endsWith("section.stack:has(> .tv-section-head)"));
  assert.equal(tvStack.nodes.find(d => d.prop === "--dancr-page-inset").value, "var(--discovery-edge)");
  const directory = tv.parent.nodes.find(rule => rule.selector?.endsWith(", #results.venue-card-grid)"));
  assert.match(directory.selector, /:is\(\.discovery-section-head:not\(\.tv-section-head\),/, "the full-width directory rule must skip TV");
  assert.equal(directory.nodes.find(d => d.prop === "width").value, "100%");
  const tabsWidth = liveShell.match(/#homeTvFeeds:not\(\[hidden\]\)\s*\{[^}]*?\bwidth:\s*([^;]+)/)[1];
  assert.match(tabsWidth, /var\(--dancr-page-inset, 16px\)/);
  assert.equal(tv.nodes.find(d => d.prop === "width").value, tabsWidth);
  assert.equal(tv.nodes.find(d => d.prop === "margin-inline").value, "auto");
  assert.equal(tv.nodes.find(d => d.prop === "padding-inline").value, "0");
  assert.doesNotMatch(tv.selector, /#results|home-tv-feed/);
});

test("Dancers, TV and Clubs share one centered participation note between the hero and city filters", () => {
  const notes = [...liveShell.matchAll(/<p class="roster-participation-note( discovery-roster-note)?">([^<]*)<\/p>/g)];
  assert.equal(notes.length, 2, "one shared directory note and one separate club profile note");
  const homeNote = notes.find(note => note[1])[2];
  assert.equal(homeNote, "Additional dancers may be working at each club.");
  assert.equal(notes.find(note => !note[1])[2], homeNote, "club profiles use the Home disclaimer");
  const hero = liveShell.slice(liveShell.indexOf('<section class="hero reference-hero'), liveShell.indexOf('<section class="controls home-discovery-controls"'));
  assert.match(hero, /<\/section>\s*<p class="roster-participation-note discovery-roster-note">[^<]+<\/p>\s*$/);
  assert.match(aesthetic, /\.venue-activity-section > \.roster-participation-note \{[^}]*margin: 1px 0;[^}]*text-align: center;/);
  const rules = new Map();
  consistency.walkRules((rule) => {
    rules.set(rule.selector.replace(/\s+/g, " "), Object.fromEntries(rule.nodes.map(d => [d.prop, d.value])));
  });
  const note = rules.get("html body.dancr-button-system > .app main.stack > .discovery-roster-note");
  assert.equal(note["--dancr-text-caption"], "10px");
  assert.equal(note["font-size"], "var(--dancr-text-caption)");
  assert.equal(note["text-align"], "center");
  assert.equal(note.display, "none");
  const visible = rules.get("html body.dancr-button-system > .app main.stack:has(> section.stack > .discovery-section-head) > .discovery-roster-note");
  assert.equal(visible.display, "block");
  const [selector, inset] = [...rules].find(([selector]) => selector.includes(":is(.discovery-roster-note, .home-discovery-controls,"));
  assert.ok(selector.endsWith("section.stack:has(> .discovery-section-head))"), "include the TV section in the shared width");
  assert.equal(inset["margin-inline"], "var(--discovery-edge)");
  assert.equal(inset.width, "calc(100% - 2 * var(--discovery-edge))");
  const spacing = rules.get("main.stack > section.stack > .discovery-section-head");
  assert.equal(spacing["margin-block"], "0 calc(var(--dancr-content-gap) - var(--dancr-heading-gap))");
  const feed = "html body.dancr-button-system > .app main.stack > section.stack:has(> #results:is(.home-venue-discovery-feed, .venue-card-grid, .home-tv-feed):not(.venue-profile-overlay))";
  assert.equal(rules.get(feed)["row-gap"], "var(--dancr-heading-gap)");
  assert.equal(rules.get(feed + " > .content-head.discovery-section-head")["padding-block"], "0");
  const filters = rules.get("html body.dancer-directory-active.dancr-button-system > .app main.stack > section.stack > #results.home-dancer-grid .dancer-directory-filters");
  assert.equal(filters["margin-block"], "0 calc(var(--dancr-content-gap) - var(--dancr-media-grid-gap, 7px))");
});

test("public and Internal participation notes use the same 80% white on light and dark devices", () => {
  const rules = [];
  consistency.walkRules(rule => {
    if (rule.selectors.includes(".roster-participation-note")) rules.push(rule);
  });
  assert.equal(rules.length, 1);
  const [note] = rules;
  assert.deepEqual(note.selectors, [
    ".roster-participation-note",
    '.ir-guest .ir-roster-scope-note:not([role="status"])',
  ]);
  assert.equal(note.parent.params, "screen and (forced-colors: none)");
  assert.deepEqual(Object.fromEntries(note.nodes.filter(d => d.important).map(d => [d.prop, d.value])), {
    color: "#fff",
    "-webkit-text-fill-color": "currentColor",
    opacity: ".8",
  });
  postcss.parse(aesthetic).walkRules(/\.(?:roster-participation-note|venue-directory-roster-note)\b/, rule => {
    rule.walkDecls(/^(?:color|-webkit-text-fill-color|opacity)$/, decl => assert.fail(decl.toString()));
  });
});

test("bottom navigation keeps the working dancer and club counts visible", () => {
  assert.match(liveShell, /#discoveryTabs \.tab-count \{[^}]*display: block;/);
  consistency.walkRules(rule => {
    if (!rule.selector.includes(".tab-count")) return;
    rule.walkDecls("display", decl => assert.notEqual(decl.value, "none", rule.selector));
  });
});

test("discovery removes repeated heading totals and trims the visible filter faces without shrinking tap targets", () => {
  const find = suffix => consistency.nodes.find(rule => rule.selector?.endsWith(suffix));
  const values = rule => Object.fromEntries(rule.nodes.map(node => [node.prop, node.value]));
  const repeated = find(") > .discovery-section-head > #tabCount");
  assert.match(repeated.selector, /is-club-specific/);
  assert.match(repeated.selector, /dancer-directory-filter\.is-empty/);
  assert.equal(values(repeated).display, "none");
  const filter = find('button.dancer-directory-filter[data-dancer-directory-filter][aria-pressed]');
  assert.equal(values(filter)["--discovery-control-inset"], "4px");
  assert.match(aesthetic, /button\.dancer-directory-filter\[data-dancer-directory-filter\]\[aria-pressed\] \{[^}]*height: 44px !important;/);
});

test("live directory cards center the club pin under the dot and align all three text lines", () => {
  const rule = suffix => consistency.nodes.find(node => node.selector?.endsWith(suffix));
  const value = (node, prop) => node.nodes.find(decl => decl.prop === prop)?.value;
  const dot = rule(".is-compact-directory .home-dancer-grid-availability");
  const name = rule(".is-compact-directory .home-dancer-grid-name");
  const venue = rule(".home-dancer-grid-venue:has(> .venue-dot)");
  const gap = parseFloat(value(dot, "margin-inline-end")) + parseFloat(value(name, "gap"));
  assert.match(venue.selector, /#results\.home-dancer-grid .*\.is-compact-directory\.is-now/);
  assert.equal(value(venue, "display"), "grid");
  assert.equal(value(venue, "grid-template-columns"), value(dot, "width") + " minmax(0, 1fr)");
  assert.equal(value(venue, "gap"), gap + "px");
  assert.equal(value(venue.nodes.find(node => node.selector === "& > .venue-dot"), "justify-self"), "center");
  const distance = venue.nodes.find(node => node.selector === "& + .home-dancer-grid-distance");
  assert.equal(value(distance, "padding-inline-start"), (parseFloat(value(dot, "width")) + gap) + "px");
});

test("mobile controls follow the visible portrait edges with the Club frame and 7px gaps", async () => {
  const selector = "html body.dancr-button-system #results.home-dancer-grid.home-dancer-three-column";
  const grid = consistency.nodes.find((node) => node.type === "rule" && node.selector.startsWith(selector + ","));
  assert.ok(grid);
  assert.deepEqual(Object.fromEntries(grid.nodes.map((node) => [node.prop, node.value])), {
    gap: "var(--dancr-media-grid-gap, 7px)",
  });
  const mobile = {};
  const tokens = postcss.parse(await readFile(new URL("../public/dancr-brand-tokens.v1.css", import.meta.url), "utf8"));
  tokens.walkDecls("--dancr-grid-gap", d => { mobile.gap = d.value; });
  const theme = postcss.parse(aesthetic);
  theme.walkDecls("--profile-frame-inset", d => { mobile.frame = d.value; });
  theme.walkAtRules("media", media => {
    if (media.params !== "(max-width: 720px)") return;
    media.walkRules("body:not(.venue-grid-embed) > .app > main.stack:has(> section.stack > .discovery-section-head)", rule => {
      rule.walkDecls("--dancr-page-inset", d => { mobile.inset = d.value; });
    });
  });
  assert.deepEqual(mobile, { inset: "14px", frame: "8px", gap: "7px" });
  let edge;
  consistency.walkDecls("--discovery-edge", d => {
    assert.equal(d.parent.parent.params, "(max-width: 720px)");
    edge = d.value;
  });
  assert.equal(edge, "calc(var(--profile-frame-inset, 8px) + 1px)");
  assert.match(liveShell, /#results\.venue-profile-overlay \{[^}]*max\(var\(--profile-frame-inset, 8px\)/);
  assert.match(consistency.toString(), /round\(down, calc\(\(100% - 2 \* var\(--dancr-media-grid-gap, 7px\)\) \/ 3\), 1px\)/);
  const [frame, inset, gap] = [mobile.frame, mobile.inset, mobile.gap].map(parseFloat);
  for (const viewport of [320, 359.5, 360, 375, 390, 412, 430, 600, 720]) {
    const row = viewport - 2 * frame;
    const tile = Math.floor((row - 2 * gap) / 3);
    const occupied = 3 * tile + 2 * gap;
    assert.ok(Math.abs((viewport - occupied) / 2 - (frame + 1)) <= 1, "aligned at " + viewport + "px");
    if (viewport === 360) assert.equal(tile, 110);
    for (const padding of [inset, 21, 42, 64]) {
      const margin = (viewport - 2 * padding - row) / 2;
      assert.equal(padding + margin + (row - occupied) / 2, (viewport - occupied) / 2);
    }
  }
  assert.match(aesthetic, /--dancr-media-grid-gap: var\(--dancr-grid-gap, 7px\);/);
  consistency.walkDecls("--dancr-media-grid-gap", () => {
    assert.fail("the shared grid rules should consume the gap set by the theme");
  });
});
