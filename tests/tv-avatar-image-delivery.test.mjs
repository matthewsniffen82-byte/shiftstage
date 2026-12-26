import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { importMediaModule } from './helpers/server-media-module.mjs';
const { responsivePublicImage } = await importMediaModule('responsive-image.ts');

const tv = readFileSync('src/lib/dancr/tv.ts', 'utf8');
const shell = readFileSync('outputs/index.html', 'utf8');
const start = tv.indexOf('async function signPublicVideos(');
const end = tv.indexOf('\nexport function normalizedVideoPosterStoragePath', start);
assert.ok(start >= 0 && end > start);
const code = ts.transpileModule(tv.slice(start, end), {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;

test('TV serializers reuse responsive avatar candidates without extra lookups or losing the primary-photo fallback', async () => {
  const paths = ['avatar.r320-480.m800x800.jpg', 'primary.r320-480.m800x1200.jpg', 'legacy.jpg'];
  const queries = [];
  const client = { from(table) {
    queries.push(table);
    const rows = table === 'dancer_photos'
      ? [{ dancer_id: 'primary', storage_path: paths[1] }]
      : [{ id: 'avatar', avatar_storage_path: paths[0] }, { id: 'legacy', avatar_storage_path: paths[2] }];
    const query = new Proxy({ then: resolve => resolve({ data: rows }) }, {
      get: (target, key) => target[key] || (() => query),
    });
    return query;
  } };
  const context = vm.createContext({
    responsivePublicImage, dancerVideoDeliveryUrl: id => `/video/${id}`,
    getVerifiedDancerUserIds: async (admin, ids) => {
      assert.equal(admin, client);
      assert.deepEqual([...ids], ['private-1', 'private-2', null, null]);
      return new Set(['private-1']);
    },
  });
  vm.runInContext(code, context);
  const videos = await context.signPublicVideos(client, ['avatar', 'primary', 'legacy', 'missing'].map(id => ({
    id, dancer: { id }, storagePath: 'private/video.mp4',
    dancerUserId: id === 'avatar' ? 'private-1' : id === 'primary' ? 'private-2' : null,
    dancerAvatarPath: id === 'avatar' ? paths[0] : id === 'legacy' ? paths[2] : null,
  })));
  assert.deepEqual(queries, ['dancer_photos'], 'reuse the avatar from the original eligible-profile join');
  for (let index = 0; index < 3; index++) {
    const expected = responsivePublicImage(client, 'dancer-photos', paths[index], { avatar: index !== 1 });
    assert.equal(videos[index].dancer.avatarPhotoUrl, expected.imageUrl);
    assert.equal(videos[index].dancer.avatarPhotoSrcSet, expected.imageSrcSet);
  }
  assert.match(videos[0].dancer.avatarPhotoSrcSet, /width=96 96w/);
  assert.match(videos[0].dancer.avatarPhotoSrcSet, /width=160 160w/);
  assert.match(videos[2].dancer.avatarPhotoSrcSet, /width=96 96w/);
  assert.match(videos[2].dancer.avatarPhotoSrcSet, /width=320 320w/);
  assert.equal(videos[3].dancer.avatarPhotoSrcSet, null);
  assert.ok(videos.every(video => !('storagePath' in video)));
  assert.ok(videos.every(video => !('dancerAvatarPath' in video)));
  assert.deepEqual(Array.from(videos, video => video.dancer.identityVerified), [true, false, false, false]);
  assert.doesNotMatch(JSON.stringify(videos), /dancerUserId|user_id|private-[12]/);
});

function renderTvCard(dancer, live = false) {
  const factory = shell.slice(shell.indexOf('    function createHomeTvFeedCopy('), shell.indexOf('    function createHomeTvFeedActionButton('));
  const elements = [];
  const createElement = tagName => {
    const element = { tagName, style: {}, dataset: {}, children: [], writes: [], handlers: {}, removed: false,
      setAttribute() {}, addEventListener(name, handler) { this.handlers[name] = handler; },
      insertAdjacentHTML(position, html) { this.badge = html; },
      removeAttribute(name) { this[name] = ''; }, remove() { this.removed = true; },
      append(...children) { this.children.push(...children); },
      appendChild(child) { this.children.push(child); },
      replaceChildren(child) { this.children = [child]; this.textContent = child.textContent; },
    };
    for (const property of ['src', 'srcset', 'sizes', 'width', 'height']) {
      Object.defineProperty(element, property, { get: () => element[property + 'Value'], set(value) { element[property + 'Value'] = value; element.writes.push(property); } });
    }
    elements.push(element);
    return element;
  };
  const document = { createElement, addEventListener() {} };
  const context = vm.createContext({ window: { document }, document, avatarPhotoPosition: (x = 50, y = 50) => `${x}% ${y}%`, citySelect: { value: 'Las Vegas' },
    results: { dataset: {} }, followedDancerIds: new Set(), isFollowingProfile: () => false });
  vm.runInContext(readFileSync('public/dancer-identity-badge.js', 'utf8'), context);
  vm.runInContext(shell.match(/    function homeTvFeedSchedule\(item\)[\s\S]*?\n    }/)[0], context);
  vm.runInContext(shell.match(/    function actionIconMarkup\(type\)[\s\S]*?\n    }/)[0], context);
  vm.runInContext(shell.slice(shell.indexOf('    function isFollowingTvDancer('), shell.indexOf('    function refreshWorkingAlertDelivery(')), context);
  vm.runInContext(factory, context);
  const item = { id: 'video', dancer: { slug: 'dancer', stageName: 'Dancer', ...dancer }, shift: { isActive: live } };
  const copy = context.createHomeTvFeedCopy(item, context.homeTvFeedSchedule(item));
  const find = name => elements.find(element => element.className === 'home-tv-feed-' + name);
  return { copy, find, image: elements.find(element => element.tagName === 'img') };
}

function renderTvAvatar(dancer) {
  return renderTvCard(dancer).image;
}

test('live TV cards put one avatar next to Working Now and keep both profile links', () => {
  const { copy, find, image } = renderTvCard({ avatarPhotoUrl: '/avatar' }, true);
  const [identity, context] = copy.children;
  assert.deepEqual(identity.children, [find('dancer-copy')]);
  assert.deepEqual(find('dancer-copy').children, [find('dancer-name-row'), find('meta')]);
  const status = context.children[0];
  assert.equal(status, find('live-profile'));
  assert.equal(status.children[0], find('dancer-photo'));
  assert.equal(status.children[1].textContent, 'Working Now');
  assert.equal(image.sizes, '48px');
  assert.equal(image.width, 48);
  assert.equal(image.height, 48);
  assert.equal(find('dancer-name').href, '/?city=Las%20Vegas&profile=dancer');
  assert.equal(status.href, find('dancer-name').href);
  assert.equal(status.handlers.click, find('dancer-name').handlers.click);
  assert.equal(find('meta').textContent, 'Las Vegas');
  assert.equal(find('working-alert'), undefined);
});

test('off-shift TV puts one linked avatar beside the status, then the short shift alert prompt', () => {
  const { copy, find } = renderTvCard({ id: 'demo-id', stageName: 'Demo 2', avatarPhotoUrl: '/avatar' });
  const [identity, context] = copy.children;
  assert.deepEqual(identity.children, [find('dancer-copy')]);
  const [status, alert] = context.children;
  assert.equal(status, find('inactive-profile'));
  assert.equal(status.children[0], find('dancer-photo'));
  assert.equal(status.children[1].textContent, 'Not working now');
  assert.equal(status.href, find('dancer-name').href);
  assert.equal(status.handlers.click, find('dancer-name').handlers.click);
  assert.equal(alert, find('working-alert'));
  assert.match(alert.innerHTML, /data-action-icon="bell"/);
  assert.equal(alert.children[0].dataset.dancerId, 'demo-id');
  assert.equal(alert.children[0].textContent, 'Follow for shift alerts');
  const hint = alert.children[0], prompt = hint.children[0];
  assert.equal(prompt.tagName, 'button');
  assert.equal(prompt.type, 'button');
  assert.equal(prompt.className, 'shift-alert-follow');
  let taps = 0, stopped = 0;
  const follow = { dataset: { profile: 'demo-id' }, getAttribute: () => String(taps > 0), click() { taps++; } };
  hint.closest = selector => {
    assert.equal(selector, '.home-tv-feed-slide');
    return { querySelector: target => target === '.home-tv-feed-follow-action' ? follow : null };
  };
  const tap = () => prompt.handlers.click({ stopPropagation() { stopped++; } });
  follow.disabled = true;
  tap();
  assert.equal(taps, 0);
  follow.disabled = false;
  tap();
  tap();
  assert.equal(taps, 1);
  assert.equal(stopped, 3);
  assert.equal(find('club-row'), undefined);
  assert.equal(find('live-profile'), undefined);
});

test('TV only renders the real verification button next to the name for verified dancers', () => {
  for (const flag of [true, false, undefined, 'true', 1]) {
    const { find } = renderTvCard({ identityVerified: flag });
    const row = find('dancer-name-row');
    assert.equal(row.children[0].tagName, 'a');
    assert.equal(row.tagName, 'span');
    assert.equal((row.badge || '').includes('data-identity-verified-badge'), flag === true);
    assert.equal(find('live-profile'), undefined);
    assert.equal(find('inactive-profile').children[0], find('dancer-photo'));
  }
});

test('cards without a linked dancer keep their existing artwork and status arrangement', () => {
  const { find } = renderTvCard({ slug: '', stageName: 'MyDancr TV', identityVerified: true }, true);
  assert.equal(find('dancer-name-row').badge, undefined);
  assert.equal(find('live-profile'), undefined);
  assert.equal(find('dancer').children[0], find('dancer-photo'));
  assert.equal(find('context').children[0].textContent, 'Working Now');
  const unlinked = renderTvCard({ slug: '', stageName: 'MyDancr TV' });
  assert.equal(unlinked.find('context'), undefined);
  assert.equal(unlinked.find('working-alert'), undefined);
});

test('the live TV card declares responsive candidates before assigning its fallback URL', () => {
  const image = renderTvAvatar({ avatarPhotoUrl: '/fallback', avatarPhotoSrcSet: '/small 96w, /medium 160w, /large 480w' });
  assert.equal(image.sizes, '48px');
  assert.equal(image.width, 48);
  assert.equal(image.height, 48);
  assert.equal(image.srcset, '/small 96w, /medium 160w, /large 480w');
  assert.ok(image.writes.indexOf('srcset') < image.writes.indexOf('src'));
  assert.equal(image.src, '/fallback');
  assert.equal(image.loading, 'lazy');
});

test('a failed TV avatar thumbnail retries the stored avatar before the approved primary photo', () => {
  const image = renderTvAvatar({ avatarPhotoUrl: '/avatar', avatarPhotoSrcSet: '/thumbnail 96w',
    avatarPhotoFocalX: 40, avatarPhotoFocalY: 30, primaryPhotoUrl: '/primary', primaryPhotoFocalX: 25, primaryPhotoFocalY: 10 });
  image.handlers.error();
  assert.equal(image.srcset, '');
  assert.equal(image.src, '/avatar');
  assert.equal(image.style.objectPosition, '40% 30%');
  assert.equal(image.removed, false);
  image.handlers.error();
  assert.equal(image.src, '/primary');
  assert.equal(image.style.objectPosition, '25% 10%');
  assert.equal(image.removed, false);
  image.handlers.error();
  assert.equal(image.removed, true, 'show initials only after all supplied photo URLs fail');
});

test('TV avatar retries are bounded when the avatar and primary photo are the same', () => {
  const image = renderTvAvatar({ avatarPhotoUrl: '/primary', primaryPhotoUrl: '/primary' });
  image.handlers.error();
  assert.equal(image.removed, false);
  image.handlers.error();
  assert.equal(image.removed, true);
  assert.equal(image.writes.filter(property => property === 'src').length, 2);
});

test('TV cards use the supplied primary photo or initials when no avatar exists', () => {
  assert.equal(renderTvAvatar({ primaryPhotoUrl: '/primary' }).src, '/primary');
  assert.equal(renderTvAvatar({}), undefined);
});
