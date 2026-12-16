import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as gridLoading from '../src/lib/defer-media-load.ts';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../app/dashboard/VenueGridImage.tsx', import.meta.url), 'utf8');
const code = ts.transpileModule(source + '\nexport { LoadedGridImage };', {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function fixture(props = {}) {
  let state = 'loading', effect;
  const ref = { current: null }, exports = {};
  vm.runInNewContext(code, { exports, URL, require(name) {
    if (name === '@/src/lib/defer-media-load') return gridLoading;
    if (name === 'react/jsx-runtime') return require(name);
    if (name === 'react') return {
      useState: () => [state, next => { state = next; }],
      useRef: () => ref,
      useLayoutEffect: callback => { effect = callback; },
    };
    throw new Error(name);
  } });
  return {
    wrapper: next => exports.default(next),
    render: next => exports.LoadedGridImage({ src: '/photo.jpg', ...props, ...next }),
    cached: image => { ref.current = image; effect(); },
  };
}
const image = tree => tree.props.children[0];

test('venue grids prioritize three portraits and withhold both sources after the twelfth', () => {
  const app = fixture();
  const src = '/portrait.jpg', srcSet = '/large.jpg 2x';
  for (const gridIndex of [0, 2, 3, 11, 12, 19]) {
    const child = app.wrapper({ gridIndex, src, srcSet });
    const { props } = image(app.render(child.props));
    assert.equal(props.fetchPriority, gridIndex < 3 ? 'high' : 'auto');
    assert.equal(props.loading, gridIndex < 12 ? 'eager' : 'lazy');
    assert.equal(props.src, gridIndex < 12 ? src : undefined);
    assert.equal(props.srcSet, gridIndex < 12 ? srcSet : undefined);
    assert.equal(props['data-grid-src'], gridIndex >= 12 ? src : undefined);
    assert.equal(props['data-grid-srcset'], gridIndex >= 12 ? srcSet : undefined);
  }
});

test('grid photos keep their placeholder until loaded, with eager opening and deferred later images', () => {
  const app = fixture({ priority: true });
  const pending = image(app.render());
  assert.equal(pending.props['data-venue-image-state'], 'loading');
  assert.equal(pending.props.loading, 'eager');
  assert.equal(pending.props.fetchPriority, 'high');
  pending.props.onLoad();
  assert.equal(image(app.render()).props['data-venue-image-state'], 'ready');
  assert.equal(image(fixture({ lazy: true }).render()).props.loading, 'lazy');
});

test('cached success and image failure settle without leaving a permanent loading placeholder', () => {
  const app = fixture();
  app.render(); app.cached({ complete: true, naturalWidth: 320 });
  assert.equal(image(app.render()).props['data-venue-image-state'], 'ready');
  image(app.render()).props.onError();
  assert.equal(image(app.render()).props['data-venue-image-state'], 'error');
  assert.equal(app.render().props.children[1].props.children, 'Photo unavailable');
  const broken = fixture(); broken.render(); broken.cached({ complete: true, naturalWidth: 0 });
  assert.equal(image(broken.render()).props['data-venue-image-state'], 'error');
});

test('missing photos differ from pending private downloads; changed sources reset image readiness', () => {
  const app = fixture();
  assert.equal(app.wrapper({ pending: true }).props['data-venue-image-state'], 'loading');
  assert.equal(app.wrapper({}).props.children, 'Photo unavailable');
  const original = app.wrapper({ src: '/one.jpg', srcSet: '/one-large.jpg 2x' });
  assert.equal(original.key, app.wrapper({ src: '/one.jpg', srcSet: '/one-large.jpg 2x' }).key);
  assert.notEqual(original.key, app.wrapper({ src: '/two.jpg' }).key);
  assert.notEqual(original.key, app.wrapper({ src: '/one.jpg', srcSet: '/one-new.jpg 2x' }).key);
  const signed = app.wrapper({ src: '/storage/v1/object/sign/dancer-photos/main.jpg?token=old' });
  const refreshed = app.wrapper({ src: '/storage/v1/object/sign/dancer-photos/main.jpg?token=new' });
  assert.equal(signed.key, refreshed.key, 'refreshing a capability must not remount and hide a loaded photo');
  assert.notEqual(signed.props.src, refreshed.props.src, 'the renewed link still reaches the mounted image');
  assert.notEqual(signed.key, app.wrapper({ src: '/storage/v1/object/sign/dancer-photos/replacement.jpg?token=new' }).key);
  assert.notEqual(signed.key, app.wrapper({ src: '/storage/v1/object/sign/dancer-photos/main.jpg?token=new&revision=2' }).key);
  assert.notEqual(app.wrapper({ src: '/api/internal/photo/one?token=a' }).key,
    app.wrapper({ src: '/api/internal/photo/one?token=b' }).key, 'guest access changes reset readiness');
});

test('a signed renewal preserves the painted portrait and a failed image uses the new link', () => {
  const url = '/storage/v1/object/sign/dancer-photos/main.jpg?token=';
  const app = fixture({ src: url + 'old' });
  image(app.render()).props.onLoad();
  const refreshed = image(app.render({ src: url + 'new' }));
  assert.equal(refreshed.props.src, url + 'old');
  assert.equal(refreshed.props['data-venue-image-state'], 'ready');
  refreshed.props.onError();
  const retry = image(app.render({ src: url + 'new' }));
  assert.equal(retry.props.src, url + 'new');
  retry.props.onLoad();
  assert.equal(image(app.render({ src: url + 'new' })).props['data-venue-image-state'], 'ready');
});

test('responsive review variants survive a token refresh, but not a photo or scope change', () => {
  const app = fixture();
  const variants = (path, token) => ({
    src: '/api/media/dancer-photo?path=' + path + '&preview=' + token,
    srcSet: [320, 640].map(width => '/api/media/dancer-photo?path=' + path + '&preview=' + token + '&width=' + width + ' ' + width + 'w').join(', '),
  });
  const first = variants('one', 'old'), refreshed = variants('one', 'new');
  assert.equal(app.wrapper(first).key, app.wrapper(refreshed).key);
  assert.notEqual(app.wrapper(first).key, app.wrapper(variants('two', 'new')).key);
  assert.notEqual(app.wrapper(first).key, app.wrapper({ ...first, src: '/api/media/dancer-photo?path=one' }).key);
  image(app.render(first)).props.onLoad();
  assert.equal(image(app.render(refreshed)).props.srcSet, first.srcSet);
});
