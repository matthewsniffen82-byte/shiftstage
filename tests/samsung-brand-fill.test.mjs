import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import postcss from 'postcss';
import sharp from 'sharp';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const source = ts.transpileModule(readFileSync('app/components/SamsungBrandFill.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function fixture(userAgent, canvasAvailable = true) {
  let effect, painted = false;
  const paint = { fillStyle: '', fillRect(...args) { this.rect = args; } };
  const canvas = { parentElement: {}, getContext: () => canvasAvailable ? paint : null };
  const exports = {};
  vm.runInNewContext(source, { exports, navigator: { userAgent },
    getComputedStyle: () => ({ getPropertyValue: () => '#6d28ff' }),
    require: name => name === 'react' ? {
      useRef: () => ({ current: canvas }), useEffect: fn => { effect = fn; },
      useState: () => [painted, value => { painted = value; }],
    } : require(name),
  });
  return { draw: () => exports.default(), mount: () => effect(), paint };
}

test('Samsung badge fills paint the exact Free Entry token after mounting', () => {
  const f = fixture('Android SamsungBrowser/30.0');
  assert.equal(f.draw().props.style.display, 'none', 'hydration starts with the normal CSS fill');
  f.mount();
  const canvas = f.draw();
  assert.equal(canvas.props.style.display, 'block');
  assert.equal(canvas.props.style.pointerEvents, 'none');
  assert.equal(canvas.props['aria-hidden'], 'true');
  assert.equal(f.paint.fillStyle, '#6d28ff');
  assert.deepEqual(f.paint.rect, [0, 0, 1, 1]);
});

test('Safari, Chrome and unavailable canvas keep the existing badge appearance', () => {
  for (const [agent, available] of [['iPhone Safari/604.1', true], ['Android Chrome/143.0', true], ['Android SamsungBrowser/30.0', false]]) {
    const f = fixture(agent, available);
    f.draw(); f.mount();
    assert.equal(f.draw().props.style.display, 'none');
    assert.equal(f.paint.rect, undefined);
  }
});

test('signup and booking progress share the same three colors, segment height and gaps', () => {
  const styles = postcss.parse(readFileSync('public/dancr-auth.v1.css', 'utf8'));
  const rules = new Map();
  styles.walkRules(rule => rules.set(rule.selector, rule));
  const property = (selector, prop) => rules.get(selector).nodes.find(node => node.prop === prop).value;
  const track = '.flow-progress-track';
  assert.equal(property(track, 'grid-auto-columns'), 'minmax(0, 1fr)');
  assert.equal(property(track, 'gap'), '6px');
  assert.equal(property(track + ' > *', 'height'), '4px');
  assert.equal(property(track + ' > *', 'background'), 'var(--dancr-color-control-secondary)');
  assert.equal(property(track + ' > .is-current', 'background'), 'var(--dancr-color-brand-primary)');
  assert.equal(property(track + ' > .is-complete', 'background'), 'var(--dash-live, #32d583)');
  const dimmed = 'html[data-android-dimmed] ' + track + ' > ';
  assert.equal(property(dimmed + '.is-current', 'filter'), 'url("#auth-brand-violet")');
  assert.equal(property(dimmed + '.is-complete', 'filter'), 'url("#progress-complete-green")');
  assert.equal(property(dimmed + ':not(.is-current, .is-complete)', 'background-image'), 'var(--android-control)');
  for (const file of ['src/live-shell/shell.html', 'app/layout.tsx']) {
    const filter = readFileSync(file, 'utf8').match(/<filter id="progress-complete-green"[^>]*="sRGB">\s*<feColorMatrix type="matrix" values="([^"]+)"/);
    const matrix = filter[1].split(/\s+/).map(Number);
    assert.deepEqual([4, 9, 14].map(i => Math.round(matrix[i] * 255)), [50, 213, 131], file);
    assert.deepEqual(matrix.slice(15), [0, 0, 0, 1, 0]);
  }
});

test('Android signup and booking protect the current step with an opaque brand violet pixel', async () => {
  const styles = postcss.parse(readFileSync('public/dancr-auth.v1.css', 'utf8'));
  const tokens = readFileSync('public/dancr-brand-tokens.v1.css', 'utf8');
  const violet = tokens.match(/--dancr-color-brand-primary:\s*#([\da-f]{6});/i)[1];
  const fills = [];
  styles.walkDecls('background-image', decl => {
    if (decl.parent.selector === 'html:is(.is-android, .is-samsung-browser) .flow-progress-track > .is-current') fills.push(decl);
  });
  assert.equal(fills.length, 1);
  const [fill] = fills;
  assert.equal(fill.parent.parent.params, 'dancr-palette');
  assert.equal(fill.parent.parent.parent.params, 'screen and (forced-colors: none)');
  assert.ok(fill.important, 'override the dashboard progress background');
  const png = fill.value.match(/^url\("data:image\/png;base64,([^"]+)"\)$/);
  assert.ok(png);
  const { data, info } = await sharp(Buffer.from(png[1], 'base64')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [1, 1]);
  assert.equal(data.toString('hex'), violet + 'ff');
});

test('Android sign-in uses the same opaque brand violet on the shell and account pages', () => {
  const tokens = readFileSync('public/dancr-brand-tokens.v1.css', 'utf8');
  const violet = tokens.match(/--dancr-color-brand-primary:\s*#([\da-f]{6});/i)[1];
  for (const file of ['src/live-shell/shell.html', 'app/layout.tsx']) {
    const source = readFileSync(file, 'utf8');
    const filter = source.match(/<filter id="auth-brand-violet"[^>]*="sRGB">\s*<feColorMatrix type="matrix" values="([^"]+)"/);
    assert.ok(filter, file);
    const matrix = filter[1].split(/\s+/).map(Number);
    const paint = pixel => [0, 5, 10, 15].map(start =>
      [...pixel, 1].reduce((sum, value, i) => sum + value * matrix[start + i], 0));
    for (const rgb of [[0, 0, 0], [1, 1, 1], [0.13, 0, 0.6]]) {
      const output = paint([...rgb, 1]);
      assert.equal(Buffer.from(output.map(channel => Math.round(channel * 255))).toString('hex'), violet + 'ff', file);
      assert.equal(paint([...rgb, 0])[3], 0, 'rounded corners stay transparent');
    }
  }
});

test('Android keeps the violet face behind active controls and pending submits', () => {
  const styles = postcss.parse(readFileSync('public/dancr-auth.v1.css', 'utf8'));
  let face;
  styles.walkDecls('filter', decl => {
    if (decl.value === 'url("#auth-brand-violet")') face = decl.parent;
  });
  assert.equal(face.selector, '&::before');
  assert.equal(face.parent.params, 'screen and (forced-colors: none)');
  const control = face.parent.parent;
  assert.match(control.selector, /^html:is\(\.is-android, \.is-samsung-browser\)/);
  assert.match(control.selector, /#authPage \.auth-entry-tab\.active/);
  assert.match(control.selector, /#authForm #authSubmit/);
  assert.match(control.selector, /#dancerSignupForm button\[type="submit"\]/);
  assert.match(control.selector, /#venueJoinNowBtn, #venueRequestSubmit/);
  assert.match(control.selector, /\.account-auth-tabs button\.active/);
  assert.match(control.selector, /button\[type="submit"\]\[data-sign-in-action\]/);
  assert.match(control.selector, /:enabled:not\(\[aria-disabled="true"\], \[aria-busy="true"\]\)/);
  const important = (rule, prop) => rule.nodes.find(node => node.prop === prop && node.important)?.value;
  assert.equal(important(face.parent, 'position'), 'relative', 'override the legacy static submit position');
  assert.equal(important(face.parent, 'isolation'), 'isolate');
  assert.equal(important(face, 'pointer-events'), 'none');
  assert.equal(important(face, 'z-index'), '-1');
  assert.ok(control.selector.endsWith(', button[type="submit"][aria-busy="true"])'), 'ordinary disabled controls keep their disabled appearance');
  const busy = face.parent.nodes.find(node => node.selector === '&[aria-busy="true"]');
  assert.equal(important(busy, '--action-ink'), '#fff', 'reduced-motion label');
  assert.equal(important(busy.nodes.find(node => node.selector === '&::after'), 'filter'), 'contrast(0) brightness(2)');
});
