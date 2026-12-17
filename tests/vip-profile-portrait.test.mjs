import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync('src/live-shell/app/13-open-profile-modal.js', 'utf8');
const mount = source.match(/    function syncProfilePortrait(?:Avatar|Details)\([^]*?\n    \}/g).join('\n');

class Element {
  constructor(className = '') { this.className = className; this.children = []; this.dataset = {}; }
  get firstElementChild() { return this.children[0] || null; }
  append(...nodes) { for (const node of nodes) { node.remove(); node.parentElement = this; this.children.push(node); } }
  prepend(node) { node.remove(); node.parentElement = this; this.children.unshift(node); }
  remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(node => node !== this); this.parentElement = null; }
  querySelector(selector) {
    const direct = selector.startsWith(':scope > ');
    const name = selector.replace(':scope > ', '').slice(1);
    for (const node of this.children) {
      if (node.className.split(' ').includes(name)) return node;
      const found = !direct && node.querySelector(selector);
      if (found) return found;
    }
    return null;
  }
}

function fixture() {
  const profileModal = new Element('profile-modal');
  profileModal.dataset.profileLayout = 'portrait-details';
  const identity = new Element('modal-identity');
  const cityLine = new Element('profile-modal-context');
  const modalCity = new Element('pill');
  cityLine.append(modalCity);
  identity.append(cityLine);
  const modalProfileAvatar = new Element('profile-modal-avatar');
  const modalBody = new Element('modal-body');
  const modalProfileMetrics = new Element('profile-modal-header-metrics');
  const metrics = new Element('profile-activity-metrics is-internal');
  const shift = new Element('profile-shift-card');
  const request = new Element('profile-tonight-deal');
  request.onClick = () => 'add to VIP queue';
  modalProfileMetrics.append(metrics); modalBody.append(shift, request);
  profileModal.append(identity, modalProfileAvatar, modalProfileMetrics, modalBody);
  const context = { profileModal, modalCity, modalProfileAvatar, modalProfileMetrics, modalBody, document: { createElement: () => new Element() } };
  vm.runInNewContext(mount, context);
  return { ...context, identity, metrics, shift, request, sync: context.syncProfilePortraitDetails };
}

test('guest profiles, VIP, staff, table and private previews share the portrait layout', () => {
  const opening = source.slice(source.indexOf('    function openProfileModal('), source.indexOf('      profileModal.removeAttribute(')) + '\n}';
  for (const [profile, preview] of [
    [{}, false], [{ vipProfile: true }, false], [{ internalRoster: true, vipProfile: true }, false],
    [{ internalRoster: true }, false], [{ internalRoster: true, internalGuestProfile: true }, false],
    [{ id: 'private' }, true], [{ vipProfile: true }, true],
  ]) {
    const profileModal = { dataset: {}, querySelector: () => null };
    const context = { profileModal, modalGallery: { parentElement: profileModal }, findProfile: () => profile, citySelect: { value: 'Las Vegas' } };
    vm.runInNewContext(opening, context);
    context.openProfileModal('dancer', { preview });
    assert.equal(profileModal.dataset.profileLayout, 'portrait-details');
    if (preview) {
      assert.equal(profileModal.dataset.analyticsDancerId, '');
      assert.equal(profileModal.dataset.publicDancerId, '');
    }
  }
});

test('live shifts move the avatar into the pill while keeping the city with the name and the request intact', () => {
  const f = fixture();
  const cityLine = f.modalCity.parentElement;
  f.sync();
  const person = f.profileModal.querySelector('.profile-portrait-person');
  assert.equal(person.firstElementChild, f.modalProfileAvatar);
  assert.equal(cityLine.parentElement, f.identity);
  for (let update = 0; update < 2; update++) {
    const shift = new Element('profile-shift-card schedule-live');
    const badge = new Element('profile-schedule-primary');
    const club = new Element('schedule-stack');
    shift.append(badge, club);
    f.modalBody.append(shift);
    f.sync();
    assert.equal(person.firstElementChild, f.identity);
    assert.equal(cityLine.parentElement, f.identity);
    assert.deepEqual(shift.children, [badge, club]);
    assert.equal(badge.firstElementChild, f.modalProfileAvatar);
    assert.equal(f.modalProfileAvatar.ariaHidden, 'true');
    assert.equal(f.profileModal.querySelector('.profile-tonight-deal'), f.request);
  }
  const empty = new Element('profile-shift-card schedule-empty');
  const status = new Element('profile-empty-state');
  const alert = new Element('profile-empty-copy profile-working-alert');
  empty.append(status, alert);
  f.modalBody.append(empty);
  f.sync();
  assert.deepEqual(person.children, [f.identity]);
  assert.deepEqual(empty.children, [status, alert]);
  assert.deepEqual(status.children, [f.modalProfileAvatar]);
  assert.equal(f.modalProfileAvatar.ariaHidden, null);
  assert.equal(f.profileModal.querySelector('.profile-tonight-deal'), f.request);

  // A profile without a status row still has its original avatar.
  f.modalBody.append(new Element('profile-shift-card'));
  f.sync();
  assert.equal(person.firstElementChild, f.modalProfileAvatar);
  assert.equal(f.modalProfileAvatar.ariaHidden, null);
  assert.equal(person.children[1], f.identity);
  assert.equal(cityLine.parentElement, f.identity);
});

test('staff context and table actions stay with the identity and bottom analytics across refreshes', () => {
  const f = fixture();
  const context = new Element('profile-portrait-context');
  const score = new Element('internal-profile-performance-score');
  const roster = new Element('internal-profile-roster-status');
  const table = new Element('internal-profile-table-context');
  context.append(score, roster, table);
  const request = new Element('internal-profile-request');
  const notice = new Element('internal-profile-request-status');
  request.append(notice);
  request.onClick = () => 'request at table';
  f.modalBody.append(context, request);
  f.sync();
  const copy = f.profileModal.querySelector('.profile-portrait-copy');
  assert.equal(copy.querySelector('.profile-portrait-person').querySelector('.profile-portrait-context'), context);
  assert.equal(f.profileModal.querySelector(':scope > .profile-activity-metrics'), f.metrics);
  assert.equal(copy.querySelector('.internal-profile-request').onClick(), 'request at table');
  assert.equal(f.profileModal.querySelector(':scope > .internal-profile-request-status'), notice, 'preview notice stays below the portrait');
  assert.equal(copy.querySelector('.internal-profile-request-status'), null, 'notice cannot move the shared action row');
  const updatedContext = new Element('profile-portrait-context');
  const updatedRequest = new Element('internal-profile-request');
  const updatedNotice = new Element('internal-profile-request-status');
  updatedRequest.append(updatedNotice);
  updatedRequest.onClick = () => 'cancel request';
  f.modalBody.append(updatedContext, updatedRequest);
  f.sync();
  assert.equal(context.parentElement, null);
  assert.equal(request.parentElement, null);
  assert.equal(copy.querySelector('.profile-portrait-context'), updatedContext);
  assert.equal(copy.querySelector('.internal-profile-request').onClick(), 'cancel request');
  assert.equal(f.profileModal.querySelector(':scope > .internal-profile-request-status'), updatedNotice);
  assert.equal(notice.parentElement, null, 'request feedback replaces the previous notice');
  assert.equal(copy.querySelector('.modal-identity'), f.identity);
  assert.equal(f.profileModal.querySelector(':scope > .profile-activity-metrics'), f.metrics);
});

test('VIP feedback stays below the portrait without moving the request control', () => {
  const f = fixture();
  const queue = new Element('vip-profile-queue');
  const notice = new Element('internal-profile-request-status');
  queue.append(notice);
  f.request.append(queue);
  f.sync();
  notice.textContent = 'This queue is full.';
  f.sync();
  const copy = f.profileModal.querySelector('.profile-portrait-copy');
  assert.equal(f.profileModal.querySelector(':scope > .internal-profile-request-status'), notice);
  assert.equal(copy.querySelector('.internal-profile-request-status'), null);
  assert.equal(copy.querySelector('.vip-profile-queue'), queue);
});

test('VIP identity and Request stay on the portrait and live metrics sit below it', () => {
  const f = fixture(); f.sync();
  const copy = f.profileModal.querySelector('.profile-portrait-copy');
  assert.equal(copy.querySelector('.modal-identity'), f.identity);
  assert.equal(copy.querySelector('.profile-modal-avatar'), f.modalProfileAvatar);
  assert.equal(f.profileModal.querySelector(':scope > .profile-activity-metrics'), f.metrics);
  assert.equal(copy.querySelector('.profile-shift-card'), f.shift);
  assert.equal(copy.querySelector('.profile-tonight-deal').onClick(), 'add to VIP queue');
  assert.equal(f.modalProfileMetrics.children.length, 0);
  f.sync();
  assert.equal(copy.querySelector('.profile-activity-metrics'), null);
  assert.equal(copy.children.length, 4, 'repeated updates must not duplicate the footer');
});

for (const keys of [['followers', 'going', 'views'], ['requests', 'views']]) test('dashboard fill retains each stats cell for ' + keys.join(', '), () => {
  const f = fixture();
  function populate(row, values) {
    const nodes = [];
    for (const key of keys) {
      const cell = new Element();
      cell.dataset.profileMetric = key;
      row.append(cell);
      nodes.push({ textContent: values[key] || '—' }, { textContent: key });
    }
    row.querySelectorAll = selector => {
      assert.equal(selector, 'dd, dt');
      return nodes;
    };
    return nodes;
  }
  const visible = populate(f.metrics, {});
  f.sync();
  const replacement = new Element(f.metrics.className);
  const fresh = populate(replacement, { followers: '5', going: '0', requests: '3', views: '27' });
  f.modalProfileMetrics.append(replacement);
  f.sync(true);
  assert.equal(f.profileModal.querySelector(':scope > .profile-activity-metrics'), f.metrics);
  assert.equal(f.modalProfileMetrics.children.length, 0);
  assert.deepEqual(visible, fresh);
});

test('live metrics and availability updates replace the visible VIP footer without losing identity or reopening', () => {
  const f = fixture(); f.sync();
  const info = f.profileModal.querySelector('.profile-portrait-info');
  const freshMetrics = new Element('profile-activity-metrics is-internal');
  f.modalProfileMetrics.append(freshMetrics); f.sync();
  assert.equal(f.profileModal.querySelector(':scope > .profile-activity-metrics'), freshMetrics);
  assert.equal(f.metrics.parentElement, null);
  const newShift = new Element('profile-shift-card');
  const newRequest = new Element('profile-tonight-deal');
  f.modalBody.append(newShift, newRequest); f.sync();
  assert.equal(info.querySelector('.profile-shift-card'), newShift);
  assert.equal(info.querySelector('.profile-tonight-deal'), newRequest);
  assert.equal(f.shift.parentElement, null); assert.equal(f.request.parentElement, null);
  assert.equal(info.querySelector('.modal-identity'), f.identity);
  assert.equal(f.profileModal.querySelector('.profile-portrait-info'), info);
});

test('VIP metrics retain Requests tonight alongside followers and views', () => {
  const metricsSource = readFileSync('src/live-shell/app/12-sync-profile-photo-viewer-window.js', 'utf8');
  const fn = metricsSource.match(/    function profileActivityMetricsMarkup\([^]*?\n    \}/)[0];
  const context = { followerNumber: () => 4, profileViewsToday: () => 12 };
  vm.runInNewContext(fn, context);
  const html = context.profileActivityMetricsMarkup({ internalRoster: true, vipProfile: true, requestsTonight: 3 }, 'Las Vegas');
  assert.match(html, />4<\/dd><dt id="modalFollowerLabel">Followers/);
  assert.match(html, />3<\/dd><dt>Requests tonight/);
  assert.match(html, />12<\/dd><dt>Views today/);
  assert.doesNotMatch(html, />Going</);
});
