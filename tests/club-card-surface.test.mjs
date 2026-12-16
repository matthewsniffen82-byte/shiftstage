import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import postcss from 'postcss';
import { clubBrandFixture } from './helpers/club-brand-render.mjs';

const source = await readFile(new URL('../public/club-logos.js', import.meta.url), 'utf8');
const surfaceSelector = '#results :is(.club-brand-card, .club-brand-hero)';
const cityPinSelector = '#cityPickerField :is(.city-picker-trigger-icon, .home-city-select-icon), #locationBtn > .discovery-location-icon';
const rosterPinSelector = '#results .home-dancer-grid-venue > [data-action-icon="pin"]';
const circleSelector = '.club-secondary-actions > :is(button, a), .club-hero-controls > button';

function fixture({ userAgent = 'Android SamsungBrowser/30.0', canvasAvailable = true, initial = true, city = false, roster = false } = {}) {
  const cards = [], canvases = [], cityPins = [], rosterPins = [];
  let mutation;
  function card({ color = '#14141b', publicCard = true } = {}) {
    const node = {
      color, publicCard, isConnected: true, surface: null, insertions: 0,
      closest: selector => selector === surfaceSelector && publicCard ? node : null,
      querySelector: () => node.surface,
      buttons: [], pins: [], circles: [],
      querySelectorAll: selector => selector === '.free-entry-cta' ? node.buttons : selector === '[data-action-icon="pin"]' ? node.pins : selector === circleSelector ? node.circles : [],
      prepend(canvas) { node.surface = canvas; node.insertions++; },
    };
    cards.push(node);
    return node;
  }
  const first = initial ? card() : null;
  function locationPin(scope, pins) {
    const path = { tagName: 'path', getAttribute: () => 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z' };
    const svg = { querySelectorAll: () => [path] };
    const pin = { color: '#6d28ff', isConnected: true, surface: null,
      closest: selector => selector === scope ? pin : null,
      querySelector: selector => selector === 'svg' ? svg : pin.surface,
      querySelectorAll: () => [], append(canvas) { pin.surface = canvas; } };
    pins.push(pin);
    return pin;
  }
  const cityPin = () => locationPin(cityPinSelector, cityPins);
  const rosterPin = () => locationPin(rosterPinSelector, rosterPins);
  if (city) { cityPin(); cityPin(); }
  if (roster) rosterPin();
  const context = {
    window: { navigator: { userAgent }, addEventListener() {} },
    HTMLImageElement: class {},
    Path2D: class { constructor(path) { this.path = path; } },
    MutationObserver: class { constructor(callback) { mutation = callback; } observe() {} },
    getComputedStyle: node => ({ getPropertyValue: name => node.tokens?.[name] ?? node.color ?? '', strokeWidth: '2.5' }),
    document: {
      readyState: 'complete', documentElement: { classList: { contains: name => name === 'is-android' && userAgent.includes('Android') } }, addEventListener() {},
      querySelectorAll(selector) {
        if (selector === surfaceSelector) return cards.filter(node => node.publicCard);
        if (selector === cityPinSelector) return cityPins;
        if (selector === rosterPinSelector) return rosterPins;
        return [];
      },
      createElement(tag) {
        assert.equal(tag, 'canvas');
        const paint = { fillStyle: '', fills: [], strokes: [], fillRect(...args) { this.rect = args; this.fills.push(this.fillStyle); }, scale() {}, beginPath() {},
          arc(...args) { this.circle = args; }, stroke(path) { this.strokes.push(path?.path || 'circle'); } };
        const canvas = { paint, attributes: {}, setAttribute(name, value) { this.attributes[name] = value; },
          getContext: () => canvasAvailable ? paint : null };
        canvases.push(canvas);
        return canvas;
      },
    },
  };
  vm.runInNewContext(source, context);
  return { first, card, canvases, cityPins, cityPin, rosterPins, rosterPin, api: context.window.MydancrClubLogos,
    insert: node => mutation([{ type: 'childList', addedNodes: [node] }]) };
}

test('scroll card control groups opt out of destination swipes while the logo and card remain swipeable', () => {
  const html = clubBrandFixture().feed();
  for (const group of ['club-secondary-actions', 'club-card-entry', 'club-card-lineup']) {
    const tag = html.match(new RegExp(`<div class="${group}[^>]*>`))?.[0];
    assert.ok(tag?.includes('data-global-navigation-swipe="ignore"'), group);
  }
  assert.doesNotMatch(html, /<(?:article|a class="club-brand-visual)[^>]*data-global-navigation-swipe/);
});

test('mobile Clubs cards keep TV edges and compact vertical spacing without a fixed height', async () => {
  const css = postcss.parse(await readFile(new URL('../public/dancr-ui-consistency.v1.css', import.meta.url), 'utf8'));
  const home = await readFile(new URL('../outputs/index.html', import.meta.url), 'utf8');
  const tv = home.match(/#results\.home-tv-feed \{[^}]*--home-tv-feed-width: ([^;]+);[^}]*padding: 0 (\d+)px;/);
  assert.ok(tv);
  let card;
  css.walkDecls('--club-card-width', decl => { card = decl.parent; });
  assert.equal(card.parent.params, '(max-width: 720px)');
  assert.match(card.selector, /> #results\.home-venue-discovery-feed > \.club-brand-card$/);
  assert.deepEqual(Object.fromEntries(card.nodes.filter(d => d.type === 'decl').map(d => [d.prop, d.value])), {
    '--club-card-width': 'calc(' + tv[1] + ' - ' + 2 * Number(tv[2]) + 'px)',
    '--club-card-outset': 'calc((var(--club-card-width) - 100%) / 2)',
    width: 'var(--club-card-width)',
    'margin-inline': 'calc(-1 * var(--club-card-outset))',
    'padding-inline': 'calc(var(--dancr-card-padding) + var(--club-card-outset))',
    'padding-block': '12px',
    'row-gap': 'var(--dancr-heading-gap, 8px)',
  });
  const hours = card.nodes.find(rule => rule.selector === '& .club-card-status');
  const logo = card.nodes.find(rule => rule.selector === '& .club-logo-shell');
  const controls = card.nodes.find(rule => rule.selector === '& .club-secondary-actions');
  const hoursColumn = hours.nodes.find(d => d.prop === 'grid-column');
  assert.equal(hoursColumn.value, '1');
  assert.ok(hoursColumn.important, 'keep the hours out of the action column over the base card styles');
  assert.equal(logo.nodes.find(d => d.prop === 'width').value, 'min(100%, clamp(116px, 30vw, 180px))');
  assert.equal(controls.nodes.find(d => d.prop === 'grid-row').value, '1 / 4');
  assert.equal(controls.nodes.find(d => d.prop === 'gap').value, 'var(--dancr-heading-gap, 8px)');
});

test('scroll card button effects cannot blend into the club artwork or animate the whole card', async () => {
  const css = postcss.parse(await readFile(new URL('../public/club-brand-cards.css', import.meta.url), 'utf8'));
  const styles = {};
  css.walkRules(rule => {
    if (!rule.selector.includes('#results .club-brand-card')) return;
    styles[rule.selector.split('#results ')[1]] = Object.fromEntries(rule.nodes.map(node => [node.prop, node.value]));
  });
  assert.equal(styles['.club-brand-card']?.animation, 'none');
  assert.equal(styles['.club-brand-card']?.transition, 'none');
  assert.equal(styles['.club-brand-card .club-brand-visual']?.['mix-blend-mode'], 'normal');
  assert.equal(styles['.club-brand-card .club-logo-shell']?.isolation, 'isolate');
  assert.equal(styles['.club-brand-card .club-logo-shell > img']?.['mix-blend-mode'], 'lighten');
});

test('Samsung scroll card logos keep an independent charcoal base when a control changes', () => {
  const f = fixture();
  const shell = f.card({ publicCard: false });
  const query = f.first.querySelectorAll;
  f.first.querySelectorAll = selector => selector === ':scope.club-brand-card .club-logo-shell' ? [shell] : query(selector);
  f.insert(f.first);
  assert.equal(shell.surface?.paint.fillStyle, f.first.surface.paint.fillStyle);
  assert.notEqual(shell.surface, f.first.surface);
  f.insert({ closest: selector => selector === surfaceSelector ? f.first : null, querySelectorAll: () => [] });
  assert.equal(shell.insertions, 1);
  assert.equal(f.first.insertions, 1);
});

test('the compact lineup expands its label within the space beside Free Entry', async () => {
  const css = postcss.parse(await readFile(new URL('../public/club-brand-cards.css', import.meta.url), 'utf8'));
  const html = clubBrandFixture({ workingNowCount: 21 }, [{ id: 'd1', name: 'Demo', venueId: 'club-one', working: true }]).feed();
  assert.match(html, /class="[^"]*club-lineup" role="group" aria-label="\d+ dancers? working now"/);
  assert.match(html, /class="club-lineup-label[^"]*" aria-hidden="true"><strong>\d+<\/strong><span>now<\/span>/);
  let container, expansion;
  css.walkDecls('container-name', decl => {
    if (decl.parent.selector.endsWith(' .club-lineup')) container = decl.value;
  });
  css.walkRules('.club-lineup-label > span::before', rule => { expansion = rule; });
  assert.equal(container, 'club-lineup');
  assert.equal(expansion.parent.name, 'container');
  assert.equal(expansion.parent.params, container + ' (min-width: 10rem)');
  assert.equal(expansion.first.value, '"Working "');
});

test('open labels and dots share the live green in the mobile feed, standard card and detail hero', async () => {
  const club = clubBrandFixture({ hours: '24 hours' });
  const status = html => html.match(/data-operating-state="open">\s*(.*?)<\/div>/s)?.[1];
  assert.match(status(club.feed()), /^<span [^>]*>Open<\/span><span [^>]*>.*24 hours/);
  for (const html of [club.card(), club.hero()]) {
    assert.match(status(html), /^<strong>Open<\/strong>\s*<span>.*24 hours/);
  }
  assert.equal(status(clubBrandFixture({ hours: '' }).feed()), undefined);

  const cards = postcss.parse(await readFile(new URL('../public/club-brand-cards.css', import.meta.url), 'utf8'));
  const ui = postcss.parse(await readFile(new URL('../public/dancr-ui-consistency.v1.css', import.meta.url), 'utf8'));
  const colors = new Map();
  cards.walkRules(/\.club-operating-status/, rule => {
    rule.walkDecls(/^(color|background)$/, decl => colors.set(rule.selector.split('.club-operating-status').at(-1), decl.value));
  });
  assert.equal(colors.get('[data-operating-state="open"] > :first-child'), 'var(--dancr-color-success)');
  assert.equal(colors.get(' > :first-child::before'), 'currentColor');
  assert.equal(colors.get(' > *'), 'inherit');
  assert.equal(colors.get(''), 'var(--dancr-color-text-secondary)');
  ui.walkRules(/\.club-operating-status > (span|strong)$/, rule => {
    rule.walkDecls('color', () => assert.fail('A tag-wide color overrides the Open state'));
  });
});

test('dimmed Android corrects the club logo and lineup photos individually', async () => {
  const ui = postcss.parse(await readFile(new URL('../public/dancr-ui-consistency.v1.css', import.meta.url), 'utf8'));
  let card;
  ui.walkRules('html[data-android-dimmed] :is(.club-brand-card, .club-brand-hero)', rule => { card = rule; });
  assert.equal(card.parent.params, 'screen and (forced-colors: none)');
  const filters = [];
  card.walkDecls('filter', decl => {
    assert.ok(decl.important);
    assert.equal(decl.value, 'brightness(1.43)');
    filters.push(decl.parent.selector);
  });
  assert.deepEqual(filters, ['& :is(.club-logo-shell > img, .club-lineup-avatars img.venue-lineup-avatar-photo):not([data-image-state="loading"], [data-image-state="error"])']);
});

test('Samsung public cards paint the shared charcoal beneath their content', () => {
  const f = fixture();
  const canvas = f.first.surface;
  assert.equal(canvas.paint.fillStyle, '#14141b');
  assert.deepEqual(canvas.paint.rect, [0, 0, 1, 1]);
  assert.equal(canvas.width, 1);
  assert.equal(canvas.height, 1);
  assert.equal(canvas.attributes['aria-hidden'], 'true');
  assert.equal(canvas.className, 'club-brand-surface');
  const custom = f.card({ color: ' #242426 ' });
  f.insert(custom);
  assert.equal(custom.surface.paint.fillStyle, '#242426', 'read the token instead of imposing a second palette');
});

test('inserted and refreshed cards get one surface without duplicating it', () => {
  const f = fixture({ initial: false });
  const added = f.card();
  f.insert(added);
  f.insert(added);
  assert.equal(added.insertions, 1);
  added.surface = null;
  f.insert({ closest: () => added, querySelectorAll: () => [] });
  assert.equal(added.insertions, 2, 'restore the surface after the card content is replaced');
  const removed = f.card();
  removed.isConnected = false;
  f.insert(removed);
  assert.equal(removed.surface, null);
});

test('Safari, ordinary Android Chrome and React dashboard cards retain their CSS surfaces', () => {
  for (const userAgent of ['iPhone AppleWebKit/605.1 Safari/604.1', 'Android Chrome/143.0', '']) {
    const f = fixture({ userAgent });
    f.insert(f.first);
    assert.equal(f.canvases.length, 0);
  }
  const samsung = fixture({ initial: false });
  const savedCard = samsung.card({ publicCard: false });
  samsung.insert(savedCard);
  assert.equal(samsung.canvases.length, 0);
});

test('unavailable canvas falls back to CSS without breaking club logos', () => {
  const f = fixture({ canvasAvailable: false });
  assert.equal(f.first.surface, null);
  assert.equal(typeof f.api.fit, 'function');
});

test('club buttons and original pin paths use the same violet without duplicate paint', () => {
  const f = fixture();
  const button = { color: '#6d28ff', surface: null, querySelector() { return this.surface; }, prepend(canvas) { this.surface = canvas; } };
  const path = { tagName: 'path', getAttribute: () => 'M12 2L20 10L12 22L4 10Z' };
  const circle = { tagName: 'circle', getAttribute: key => ({ cx: '12', cy: '10', r: '2.5' })[key] };
  const svg = { querySelectorAll: () => [path, circle] };
  const pin = { color: '#6d28ff', surface: null, querySelector(selector) { return selector === 'svg' ? svg : this.surface; }, append(canvas) { this.surface = canvas; } };
  f.first.buttons.push(button); f.first.pins.push(pin);
  f.insert(f.first);
  assert.equal(button.surface.paint.fillStyle, '#6d28ff');
  assert.equal(pin.surface.paint.strokeStyle, button.surface.paint.fillStyle);
  assert.deepEqual(pin.surface.paint.strokes, [path.getAttribute(), 'circle']);
  assert.deepEqual(pin.surface.paint.circle.slice(0, 3), [12, 10, 2.5]);
  assert.equal(pin.surface.attributes['aria-hidden'], 'true');
  assert.equal(pin.querySelector('svg'), svg, 'keep the original SVG for fallback');
  const count = f.canvases.length;
  f.insert(f.first);
  assert.equal(f.canvases.length, count);
});

test('city selector pins receive the same violet on initial load and replacement without duplicate paint', () => {
  const f = fixture({ city: true, initial: false });
  for (const pin of f.cityPins) {
    assert.equal(pin.surface.paint.strokeStyle, '#6d28ff');
    assert.equal(pin.surface.attributes['aria-hidden'], 'true');
    assert.ok(pin.querySelector('svg'), 'retain the original pin for fallback');
    f.insert(pin);
    f.insert({ closest: () => pin, querySelectorAll: () => [] });
  }
  assert.equal(f.canvases.length, 2);
  const added = f.cityPin();
  f.insert(added);
  assert.equal(added.surface.paint.strokeStyle, '#6d28ff');
  const removed = f.cityPin();
  removed.isConnected = false;
  f.insert(removed);
  assert.equal(removed.surface, null);
});

test('city selector keeps its original SVG outside Samsung or when canvas is unavailable', () => {
  for (const options of [{ userAgent: 'Android Chrome/143.0' }, { userAgent: 'iPhone Safari/604.1' }, { canvasAvailable: false }]) {
    const f = fixture({ ...options, city: true, initial: false });
    for (const pin of f.cityPins) {
      f.insert(pin);
      assert.equal(pin.surface, null);
      assert.ok(pin.querySelector('svg'));
    }
  }
});

test('Android roster pins paint the brand token on load and refresh, including cards inserted as a group', () => {
  for (const userAgent of ['Android Chrome/143.0', 'Android SamsungBrowser/30.0']) {
    const f = fixture({ userAgent, initial: false, roster: true });
    assert.equal(f.rosterPins[0].surface.paint.strokeStyle, '#6d28ff');
    const added = f.rosterPin();
    added.color = '#d99eff';
    added.tokens = { '--dancr-color-brand-primary': '#6d28ff' };
    f.insert({ querySelectorAll: selector => selector === rosterPinSelector ? [added] : [] });
    assert.equal(added.surface.paint.strokeStyle, '#6d28ff');
    assert.equal(added.surface.attributes['aria-hidden'], 'true');
    f.insert(added);
    assert.equal(f.canvases.length, 2);
  }
});

test('roster pins retain the original SVG on iOS and when painting is unavailable', () => {
  for (const options of [{ userAgent: 'iPhone Safari/604.1' }, { canvasAvailable: false }]) {
    const f = fixture({ ...options, initial: false, roster: true });
    assert.equal(f.rosterPins[0].surface, null);
    assert.ok(f.rosterPins[0].querySelector('svg'));
  }
});

test('Samsung circle fills composite the shared tint over the club surface and recover after action updates', () => {
  const f = fixture();
  const button = { tokens: {},
    surface: null, querySelector() { return this.surface; }, prepend(canvas) { this.surface = canvas; } };
  f.first.circles.push(button);
  f.insert(f.first);
  assert.deepEqual(button.surface.paint.fills, ['#14141b', 'rgba(48, 48, 56, .58)']);
  assert.equal(button.surface.className, 'club-circle-fill');
  assert.equal(button.surface.attributes['aria-hidden'], 'true');
  const count = f.canvases.length;
  f.insert(f.first);
  assert.equal(f.canvases.length, count);
  button.surface = null;
  button.tokens = { '--dancr-color-surface-club': '#242426', '--dancr-circle-background': 'rgba(42, 42, 52, .6)' };
  f.insert({ closest: selector => selector === surfaceSelector ? f.first : null, querySelectorAll: () => [] });
  assert.equal(f.canvases.length, count + 1, 'restore fill after follow/share replaces its contents');
  assert.deepEqual(button.surface.paint.fills, ['#242426', 'rgba(42, 42, 52, .6)']);
});

test('circle controls retain CSS fills outside Samsung and when canvas is unavailable', () => {
  for (const options of [{ userAgent: 'Android Chrome/143.0' }, { userAgent: 'iPhone Safari/604.1' }, { canvasAvailable: false }]) {
    const f = fixture(options);
    const button = { querySelector: () => null, prepend() { assert.fail('must keep CSS fallback'); } };
    f.first.circles.push(button);
    f.insert(f.first);
  }
});
