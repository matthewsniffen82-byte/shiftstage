import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import postcss from 'postcss';
import sharp from 'sharp';

const read = name => readFile(new URL('../public/' + name, import.meta.url), 'utf8');
const tokens = await read('dancr-brand-tokens.v1.css');
const styles = postcss.parse(await read('dancr-ui-consistency.v1.css'));
const tiles = new Map();
styles.walkDecls(/^--android-/, decl => tiles.set(decl.prop, decl.value));

async function pixel(image) {
  const png = image?.match(/^url\("data:image\/png;base64,([^"]+)"\)$/);
  assert.ok(png);
  const { data, info } = await sharp(Buffer.from(png[1], 'base64')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [1, 1]);
  return data;
}

test('Android guest header actions have transparent faces and retain a visible keyboard focus ring', () => {
  const guest = 'html.is-android header .utility-menu > :is(#accountBtn:not(.account-icon-btn), #guestMenuBtn)';
  const paint = {};
  styles.walkRules(rule => {
    if (rule.parent.params !== 'dancr-palette.android-discovery') return;
    for (const selector of rule.selectors.filter(selector => selector.startsWith(guest))) {
      paint[selector] = Object.fromEntries(rule.nodes.filter(decl => decl.important).map(decl => [decl.prop, decl.value]));
    }
  });
  assert.equal(paint[guest].background, 'transparent');
  assert.equal(paint[guest]['border-color'], 'transparent');
  assert.equal(paint[guest]['box-shadow'], 'none');
  assert.equal(paint[guest + '::before'].content, 'none');
  assert.equal(paint[guest + '::after'].content, 'none');
  assert.ok(paint[guest + ':focus-visible'].outline.includes('solid'));
});

test('Samsung discovery uses the page color without a separate Working Now swatch', async () => {
  const selector = 'html:is(.is-samsung-browser, [data-android-dimmed]):not(.internal-profile-embed)';
  let image;
  styles.walkRules(rule => {
    if (rule.selectors.includes(selector)) rule.walkDecls('background-image', decl => { image = decl.value; });
    assert.ok(!rule.selector.includes('html.is-samsung-browser #results .dancer-directory-filter['));
  });
  assert.equal(image, 'var(--android-base)');
  const data = await pixel(tiles.get('--android-base'));
  assert.equal(data.subarray(0, 3).toString('hex'), tokens.match(/--dancr-color-background: #(\w{6});/)[1]);
  assert.equal(data[3], 255);
});

test('Samsung uses the black page tile behind discovery, including after dimming is detected', async () => {
  const local = await read('../src/live-shell/styles/android-discovery.css');
  assert.doesNotMatch(local, /data:image\/png/);
  assert.match(local, /#discoveryTabs button:not\(\.active, \[aria-current="page"\], \[aria-current="true"\]\) svg/);
  const palette = postcss.parse(await read('dancr-palette.v1.css'));
  const canvases = [];
  palette.walkDecls('background-image', decl => {
    if (decl.value === 'var(--android-base, none)' && decl.important) canvases.push(decl.parent.selector);
  });
  assert.match(canvases.join(' '), /\.app > main/);
  assert.match(canvases.join(' '), /#results\.venue-profile-overlay/);
});

test('dimmed picker tiles match the translucent controls and selected row over the charcoal card', async () => {
  const glass = tokens.match(/--dancr-action-glass: rgba\(([^)]+)\)/)[1].split(',').map(Number);
  assert.deepEqual([...(await pixel(tiles.get('--android-glass')))],
    [...glass.slice(0, 3).map(channel => channel * 2), Math.round(glass[3] * 255)]);
  const rgb = name => Buffer.from(tokens.match(new RegExp('--dancr-color-' + name + ': #(\\w{6});'))[1], 'hex');
  const violet = rgb('brand-primary');
  for (const [name, tint] of [['--android-picker-selected', .14], ['--android-discovery-selected', .20]]) {
    const row = [...rgb('surface-card')].map((channel, i) => Math.round((1 - tint) * channel + tint * violet[i]) * 2);
    assert.deepEqual([...(await pixel(tiles.get(name)))], [...row, 255], name);
  }
});

test('discovery selections keep light violet checks and a matching tint when Android remaps colors', () => {
  const marks = [];
  const rows = [];
  styles.walkDecls('filter', decl => {
    if (!decl.important || decl.value !== 'url("#profile-label-violet")') return;
    assert.match(decl.parent.parent.selector, /data-android-dimmed.*is-samsung-browser/);
    marks.push(...decl.parent.selectors);
  });
  styles.walkDecls('background-image', decl => {
    if (decl.important && decl.value === 'var(--android-discovery-selected)') rows.push(...decl.parent.selectors);
  });
  assert.match(marks.join(' '), /\.city-picker-chevron/);
  assert.match(marks.join(' '), /#citySelectOptions, #venueSelectOptions.*\[aria-selected="true"\] > \.discovery-option-check/);
  assert.match(rows.join(' '), /#citySelectOptions, #venueSelectOptions.*\[aria-selected="true"\]/);
  assert.match(rows.join(' '), /#distanceSelectDialog .*input:checked \+ span/);
});

test('Clubs, TV and Dancers use 36px rounded faces with 44px tap targets and preserve Android colors', async () => {
  const sheet = postcss.parse(await read('../src/live-shell/styles/override-styles-01-main-stack-main-stack.css'));
  const declarations = rule => Object.fromEntries(rule.nodes.filter(n => n.type === 'decl').map(n => [n.prop, n.value]));
  const rules = new Map();
  sheet.walkRules(/#homeTvFeeds|#homeClubFilters/, rule => {
    for (const selector of rule.selectors) rules.set(selector, declarations(rule));
  });
  const group = rules.get('#homeTvFeeds:not([hidden])');
  assert.deepEqual(rules.get('#homeClubFilters:not([hidden])'), group);
  assert.equal(rules.get('#homeClubFilters[hidden]').display, 'none');
  assert.equal(group['grid-template-columns'], 'repeat(2, minmax(0, 1fr))');
  assert.equal(group.gap, '8px');
  assert.equal(group.margin, '0 auto calc(var(--dancr-content-gap, 16px) - var(--dancr-heading-gap, 8px))');
  for (const prop of ['background', 'border', 'padding']) assert.equal(group[prop], undefined);
  const button = 'html body.dancr-button-system #homeTvFeeds button[data-tv-mode]';
  const clubButton = 'html body.dancr-button-system #homeClubFilters button[data-club-hours]';
  const dancerButton = 'html body.dancr-button-system #results.home-dancer-grid button[data-dancer-directory-filter]';
  for (const suffix of ['', '::before', '[aria-pressed="false"]', '[aria-pressed="true"]', '[aria-pressed="true"]::before', '[aria-pressed="true"]::after']) {
    assert.deepEqual(rules.get(clubButton + suffix), rules.get(button + suffix));
    if (suffix) assert.deepEqual(rules.get(dancerButton + suffix), rules.get(button + suffix));
  }
  const target = rules.get(button);
  const face = rules.get(button + '::before');
  assert.equal(target['min-height'], 'var(--dancr-target, 44px)');
  assert.equal(target['--discovery-control-inset'], '4px');
  assert.equal(target['margin-block'], 'calc(-1 * var(--discovery-control-inset))');
  assert.equal(target['border-radius'], '8px');
  assert.equal(target.background, 'none');
  assert.deepEqual(rules.get(button + '[aria-pressed="false"]'), { color: '#b8b8c2' });
  const palette = postcss.parse(await read('dancr-palette.v1.css'));
  let statusColor, text;
  palette.walkRules(rule => {
    if (rule.selector === 'html body.dancr-button-system :where(.dancer-directory-filter)') statusColor = declarations(rule).color;
    if (rule.selector.endsWith('> :where(.dancer-directory-filter-label, .dancer-directory-filter-count)')) text = declarations(rule);
  });
  assert.equal(statusColor, target.color, 'dancer filters and TV share the same base text color');
  const dot = styles.nodes.find(rule => rule.selector?.includes('[data-dancer-directory-filter="now"][aria-pressed="true"]:not(.is-empty)')
    && rule.selector.endsWith('> .dancer-directory-filter-status'));
  assert.equal(declarations(dot).background, 'var(--dancr-color-live)');
  assert.equal(text.color, 'inherit');
  assert.equal(text['-webkit-text-fill-color'], 'currentColor');
  const aesthetic = postcss.parse(await read('dancr-aesthetic.v1.css'));
  aesthetic.walkRules(/data-android-dimmed.*dancer-directory-filter.*aria-pressed="false"/s, rule => {
    assert.equal(declarations(rule).color, undefined, 'Android preserves the shared inactive label and count color');
  });
  assert.equal(face.inset, 'var(--discovery-control-inset) 0');
  assert.equal(face['border-radius'], 'inherit');
  assert.equal(face['pointer-events'], 'none');
  assert.equal(face.background, 'var(--dancr-action-glass)');
  assert.match(face.border, /--dancr-action-outline/);
  assert.equal(rules.get(button + '[aria-pressed="true"]').color, 'var(--dancr-color-section-label)');
  const selected = rules.get(button + '[aria-pressed="true"]::before');
  assert.equal(selected.background, 'color-mix(in srgb, currentColor 16%, transparent)');
  assert.equal(selected.border, '0');
  const highlight = rules.get(button + '[aria-pressed="true"]::after');
  assert.equal(highlight.position, 'absolute');
  assert.equal(highlight.inset, face.inset);
  assert.equal(highlight['border-radius'], face['border-radius']);
  assert.equal(highlight.border, '1px solid color-mix(in srgb, currentColor 38%, var(--dancr-color-border))');
  assert.equal(highlight['box-shadow'], 'inset 0 1px 0 rgba(255, 255, 255, 0.06)');
  assert.equal(highlight['pointer-events'], 'none');
  assert.match(rules.get('#homeTvFeeds button:focus-visible').outline, /solid/);

  const directory = styles.nodes.find(rule => rule.selector?.endsWith('.home-dancer-grid .dancer-directory-filters'));
  const dancer = styles.nodes.find(rule => rule.selector?.endsWith('button.dancer-directory-filter[data-dancer-directory-filter][aria-pressed]'));
  assert.equal(declarations(directory).gap, group.gap);
  for (const property of ['--discovery-control-inset', 'border-radius', 'margin-block']) {
    assert.equal(declarations(dancer)[property], target[property]);
  }
  let activeFace, inactive;
  styles.walkRules(rule => {
    if (rule.selectors.includes('& #homeTvFeeds button[aria-pressed="true"]::before')) activeFace = rule;
    if (rule.selectors.includes('& #homeTvFeeds button[aria-pressed="false"]::before')) inactive = rule;
    if (rule.selector.includes('.dancer-directory-filter[data-dancer-directory-filter]')) {
      assert.notEqual(declarations(rule)['border-radius'], '999px', 'a later layer must not restore pill corners');
    }
  });
  assert.ok(activeFace.selectors.includes('& #results.home-dancer-grid button[data-dancer-directory-filter][aria-pressed="true"]::before'));
  assert.ok(inactive.selectors.includes('& #results.home-dancer-grid button[data-dancer-directory-filter][aria-pressed="false"]::before'));
  assert.ok(activeFace.selectors.includes('& #homeClubFilters button[aria-pressed="true"]::before'));
  assert.ok(inactive.selectors.includes('& #homeClubFilters button[aria-pressed="false"]::before'));
  assert.equal(declarations(activeFace).filter, 'url("#profile-label-violet")');
  assert.equal(declarations(inactive).background, 'transparent var(--android-glass)');
});

test('profile statistics use the card surface for both Android dimming signals without changing the metric count', () => {
  let stats;
  styles.walkRules(rule => {
    if (rule.selector.includes('html[data-android-dimmed]') && rule.selector.includes('.profile-activity-metrics')) stats = rule;
  });
  assert.match(stats.selector, /\.venue-embed-profile-page\[data-guest-dimmed\]/);
  assert.match(stats.selector, /\.profile-header-metrics/);
  assert.equal(stats.nodes.find(node => node.prop === 'background-image' && node.important).value, 'var(--android-dialog)');
  assert.ok(!stats.nodes.some(node => node.prop === 'grid-template-columns' || node.prop === 'filter'));
});

test('dimmed public icons and the enabled TV offer face receive the brand filter independently of labels', () => {
  const icons = [];
  let offer;
  styles.walkRules(rule => {
    if (!rule.selector.startsWith('html[data-android-dimmed]:not(.internal-profile-embed)')) return;
    assert.equal(rule.parent.parent.params, 'screen and (forced-colors: none)');
    rule.walkDecls('filter', decl => {
      if (!decl.important || !decl.value.startsWith('url("#auth-brand-violet")')) return;
      if (decl.parent.selector === '&::before') offer = decl.parent;
      else icons.push(decl.parent.selector);
    });
  });
  for (const selector of ['#customerNotificationQuickCount', '#discoveryTabs > button:is(.active',
    '.global-mobile-bottom-nav a.active .global-mobile-nav-icon > svg',
    '.utility-menu-support .utility-menu-icon', '.home-tv-feed-venue', '[data-profile-metric] dd::before',
    '.profile-media-tab-icon', '.profile-media-tabs)::after']) assert.ok(icons.join(' ').includes(selector), selector);
  assert.doesNotMatch(icons.join(' '), /\.discovery-option-check|\.city-picker-chevron/);
  assert.match(offer.parent.selector, /\.home-tv-feed-deal-action\.is-available:enabled:not\(.*aria-disabled.*aria-busy/);
  const value = (rule, prop) => rule.nodes.find(node => node.important && node.prop === prop)?.value;
  assert.equal(value(offer.parent, 'border'), '0');
  assert.equal(value(offer, 'z-index'), '-1');
  assert.equal(value(offer, 'pointer-events'), 'none');
});
