import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import postcss from 'postcss';

const shared = postcss.parse(readFileSync(new URL('../public/dancr-ui-consistency.v1.css', import.meta.url), 'utf8'));
const dashboard = postcss.parse(readFileSync(new URL('../app/dashboard/customer-night.css', import.meta.url), 'utf8'));
const appearance = postcss.parse(readFileSync(new URL('../app/dashboard/customer-appearance.css', import.meta.url), 'utf8'));
const menus = postcss.parse(readFileSync(new URL('../app/components/dashboard-menu.css', import.meta.url), 'utf8').replaceAll('\r\n', '\n'));
const venue = postcss.parse(readFileSync(new URL('../app/dashboard/venue-dancer-grid.css', import.meta.url), 'utf8'));
const summary = 'body.dancr-button-system [data-compact-menu] > summary';
const trigger = 'html body.dancr-button-system :is(summary.dashboard-menu-trigger, button.dashboard-menu-trigger)';

function rule(styles, selector) {
  let result;
  styles.walkRules(selector, entry => { result ||= entry; });
  assert.ok(result, selector);
  return result;
}

function declarations(entry) {
  return Object.fromEntries(entry.nodes.filter(node => node.type === 'decl').map(node => [node.prop, node]));
}

test('dashboard menus replace the legacy face in the same cascade layer', () => {
  const face = rule(menus, `${trigger} > .dashboard-menu-dots`);
  const base = rule(shared, `${summary}::before`);
  assert.equal(face.parent.name, 'layer');
  assert.equal(face.parent.params, base.parent.params);
  for (const property of ['background', 'width', 'height']) {
    assert.equal(declarations(face)[property].important, true, `${property} must override the important shared geometry`);
  }
  assert.equal(declarations(rule(menus, `${trigger}::before,\n  ${trigger}::after`)).content.value, 'none');
});

test('dashboard menus match the venue card face inside a 44px corner tap target', () => {
  const target = declarations(rule(menus, trigger));
  for (const property of ['width', 'height', 'min-width', 'min-height']) assert.equal(target[property].value, '44px');
  const expectedTarget = declarations(rule(venue, 'body .venue-dancer-grid .venue-card-menu > summary'));
  const face = declarations(rule(menus, `${trigger} > .dashboard-menu-dots`));
  const expectedFace = declarations(rule(venue, 'body .venue-dancer-grid .venue-card-menu > summary > span'));
  const compact = value => value.replace(/\s+/g, '');
  for (const property of ['display', 'align-items', 'justify-content', 'padding']) {
    assert.equal(target[property].value, expectedTarget[property].value, property);
  }
  for (const property of ['display', 'place-items', 'width', 'height', 'border', 'border-radius', 'background', 'color', 'font', 'text-shadow']) {
    assert.equal(compact(face[property].value), compact(expectedFace[property].value), property);
  }
});

test('saved dancer cards share the home grid columns, gutters and caption without blocking profile taps', () => {
  const grid = {};
  shared.walkRules(/\.customer-followed-dancer-grid/, entry => {
    assert.match(entry.selector, /#results\.home-dancer-grid\.home-dancer-three-column/);
    Object.assign(grid, declarations(entry));
  });
  assert.equal(grid['grid-template-columns'].value, 'repeat(3, var(--dancr-dancer-column-width))');
  assert.equal(grid['column-gap'].value, 'var(--dancr-media-grid-gap, 7px)');
  assert.equal(grid['justify-content'].value, 'center');
  const caption = rule(shared, /#customer-dashboard \.home-dancer-grid-card \.home-dancer-grid-copy/);
  assert.match(caption.selector, /#results\.home-dancer-grid/);
  assert.equal(declarations(caption).padding.value, '32px 6px 8px');
  assert.equal(declarations(rule(dashboard, '#customer-dashboard .customer-followed-dancer-card .home-dancer-grid-copy'))['pointer-events'].value, 'none');
  assert.equal(declarations(rule(dashboard, '#customer-dashboard .customer-followed-dancer-tile::after')).content.value, 'none');
  assert.equal(declarations(rule(dashboard, '#customer-dashboard .customer-followed-dancer-tile:focus-visible'))['outline-offset'].value, '-3px');
});

test('guest verification has no button surface and only the home follow circle paints over the photo', () => {
  const controls = rule(appearance, '#customer-dashboard .customer-followed-dancer-card :is(.dancer-identity-badge, .home-dancer-grid-quick-follow)');
  assert.equal(controls.parent.params, 'dancr-dashboard');
  const paint = declarations(controls);
  for (const [prop, value] of Object.entries({ background: 'transparent', border: '0', 'box-shadow': 'none' })) {
    assert.equal(paint[prop].value, value);
    assert.equal(paint[prop].important, true, 'dashboard palette uses important declarations');
  }
  assert.equal(paint.outline, undefined, 'leave keyboard focus visible');
  const follow = 'html body.dancr-button-system :is(#results, #customer-dashboard) .home-dancer-grid-quick-follow';
  const circle = declarations(rule(shared, follow + '::before'));
  assert.equal(circle.inset.value, '4px 4px 16px 16px');
  assert.equal(circle['border-radius'].value, '50%');
  const tint = declarations(rule(shared, /:is\(#results, #customer-dashboard\) \.home-dancer-grid-quick-follow::before,/));
  assert.equal(tint.background.value, 'var(--dancr-circle-background)');
  assert.equal(tint['box-shadow'].value, 'var(--dancr-circle-shadow)');
  const icon = rule(appearance, '#customer-dashboard .home-dancer-grid-quick-follow > .action-icon svg');
  assert.equal(declarations(icon)['stroke-width'].value, '2.3');
});

test('opening the menu changes its color without moving the dots or face', () => {
  const open = declarations(rule(menus, 'html body.dancr-button-system details[open] > summary.dashboard-menu-trigger > .dashboard-menu-dots,\n  html body.dancr-button-system button.dashboard-menu-trigger[aria-expanded="true"] > .dashboard-menu-dots'));
  assert.deepEqual(Object.keys(open), ['background']);
  assert.equal(open.background.value, 'rgba(5, 5, 8, .72)');
});
