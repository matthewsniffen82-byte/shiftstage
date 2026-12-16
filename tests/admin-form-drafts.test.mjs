import { clubStages, clubStage, clubNextStep, clubAccountStatus, clubAccountSections, clubStepSection } from '../app/admin/admin-club-stage.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import React from 'react';
import ts from 'typescript';
import { ADMIN_DRAFT_PREFIX, readAdminDraft, writeAdminDraft } from '../app/admin/admin-form-drafts.ts';

const require = createRequire(import.meta.url);
const ui = readFileSync(new URL('../app/admin/AdminClient.tsx', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const page = { name: 'Rhino draft', address: '3340 S Highland Dr', city: 'Las Vegas', state: 'NV', phone: '702-555-0100', website: 'https://example.test', timezone: 'America/Los_Angeles', opensAt: '00:00', closesAt: '00:00', transportEnabled: 'yes' };
const deal = { venueId: 'club-a', dealId: 'deal-a', requestId: '', dealTitle: 'Free admission', dealDescription: 'Draft admission details', dealTerms: 'Draft guest terms', sortOrder: '2', isActive: false };
function storage() {
  const data = new Map();
  return { data, get length() { return data.size; }, key: i => [...data.keys()][i] ?? null,
    getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
}

test('page and deal entries survive a new read and stay isolated by account, club and form', () => {
  const s = storage();
  assert.equal(writeAdminDraft(s, 'admin-a', 'club-page', 'club-a', page), true);
  assert.equal(writeAdminDraft(s, 'admin-a', 'club-deal', 'club-a', deal), true);
  assert.deepEqual(readAdminDraft(s, 'admin-a', 'club-page', 'club-a'), page);
  assert.deepEqual(readAdminDraft(s, 'admin-a', 'club-deal', 'club-a'), deal);
  assert.equal(readAdminDraft(s, 'admin-b', 'club-page', 'club-a'), null);
  assert.equal(readAdminDraft(s, 'admin-a', 'club-page', 'club-b'), null);
});

test('drafts retain empty entries and unchecked publication state; only form fields are stored', () => {
  const s = storage();
  writeAdminDraft(s, 'admin-a', 'club-deal', 'club-a', { ...deal, dealTerms: '', password: 'never-store', accessToken: 'never-store' });
  assert.equal(readAdminDraft(s, 'admin-a', 'club-deal', 'club-a').dealTerms, '');
  assert.equal(readAdminDraft(s, 'admin-a', 'club-deal', 'club-a').isActive, false);
  assert.doesNotMatch([...s.data.values()][0], /password|accessToken|never-store/);
  writeAdminDraft(s, 'admin-a', 'club-deal', 'club-a', null);
  assert.equal(readAdminDraft(s, 'admin-a', 'club-deal', 'club-a'), null);
});

test('drafts survive later refreshes while malformed, future-dated and oversized data is ignored safely', () => {
  const s = storage(), now = 100000000;
  writeAdminDraft(s, 'admin-a', 'club-page', 'club-a', page, now);
  assert.deepEqual(readAdminDraft(s, 'admin-a', 'club-page', 'club-a', now + 86400001), page);
  writeAdminDraft(s, 'admin-a', 'club-page', 'club-a', page, now + 1);
  assert.equal(readAdminDraft(s, 'admin-a', 'club-page', 'club-a', now), null);
  writeAdminDraft(s, 'admin-a', 'club-page', 'club-a', page, now);
  const key = s.key(0);
  for (const value of ['{broken', 'x'.repeat(50001), JSON.stringify({ accountId: 'other', scope: 'club-a', kind: 'club-page', savedAt: now, value: page })]) {
    s.setItem(key, value);
    assert.equal(readAdminDraft(s, 'admin-a', 'club-page', 'club-a', now), null);
  }
  assert.equal(writeAdminDraft(s, 'admin-a', 'club-page', 'club-a', { ...page, name: 'x'.repeat(4001) }), false);
  const blocked = { ...s, getItem() { throw Error('blocked'); }, setItem() { throw Error('quota'); } };
  assert.equal(readAdminDraft(blocked, 'admin-a', 'club-page', 'club-a'), null);
  assert.equal(writeAdminDraft(blocked, 'admin-a', 'club-page', 'club-a', page), false);
});

const walk = node => Array.isArray(node) ? node.flatMap(walk) : React.isValidElement(node) ? [node, ...walk(node.props.children)] : [];
const venue = { id: 'club-a', name: 'Saved club', city: 'Las Vegas', state: 'NV', address: 'Saved address', phone: 'Saved phone', website: '', timezone: 'America/Los_Angeles', opens_at: '20:00', closes_at: '04:00', transport_enabled: false, is_active: false, page_review_status: 'admin_draft' };
const savedDeal = { id: 'deal-a', venueId: 'club-a', dealTitle: 'Free admission', dealDescription: 'Saved description', dealTerms: 'Saved terms', sortOrder: 0, isActive: true };
const preset = { title: 'Free admission', description: 'Preset description', terms: 'Preset terms' };
function fixture(name, s, { fail = false, accountId = 'admin-a', club = venue, deals = [savedDeal], directory = false, dialog = {}, media = {} } = {}) {
  const start = ui.indexOf('function ' + name + '(');
  const source = ui.slice(start, ui.indexOf('\nfunction ', start + 1));
  const output = ts.transpileModule('export ' + source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const states = [], effects = [], exports = {}, requests = [];
  let cursor = 0, mounted = false;
  const props = { requestedClubId: directory ? '' : club.id, onClubChange(id) { props.requestedClubId = id; },
    setStage(stage) { props.stage = stage; }, scopedVenueId: club.id, venues: [club], claimCodes: [], clubDeals: deals, dealRequests: [],
    onClubDealsChange(rows) { props.clubDeals = rows; }, onDealRequestsChange() {}, onActionConfirmed() {},
    onVenuesChange(rows) { props.venues = rows; }, onClaimCodesChange() {}, onOpenOperations() {} };
  const context = { exports, require, AbortController, URLSearchParams, console, Error,
    useState(initial) { const i = cursor++; if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial;
      return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }]; },
    useRef(initial) { const i = cursor++; if (!(i in states)) states[i] = { current: initial }; return states[i]; },
    useEffect(fn) { if (!mounted) effects.push(fn); }, useAdminCommercialEditorState() {},
    loadAdminFormDraft: (kind, scope) => readAdminDraft(s, accountId, kind, scope),
    saveAdminFormDraft: (kind, scope, value) => writeAdminDraft(s, accountId, kind, scope, value),
    defaultClubDealOfferPreset: () => preset, CLUB_DEAL_OFFER_PRESETS: [preset],
    asText: value => String(value ?? ''), asRecordObject: value => value || {},
    findAvailableMyDancrCity: value => value === 'Las Vegas' ? value : null,
    clubPreviewVersion: () => 'saved', MYDANCR_AVAILABLE_CITIES: ['Las Vegas'], venuePagePreviewHref: () => '/preview', formatDate: String,
    FormData: class { constructor(values) { return new Map(Object.entries(values)); } },
    clubStages, clubStage, clubNextStep, clubAccountStatus, clubAccountSections, clubStepSection,
    useCallback: fn => fn, confirmDashboardAction: async () => true, ...dialog,
    window: { requestAnimationFrame: () => 1, cancelAnimationFrame() {} },
    document: { getElementById: () => ({ reset() { form().props.onReset(); } }) },
    async requestAdminJson(url, options) {
      requests.push({ url, body: JSON.parse(options.body) });
      if (fail) throw Error('Save failed');
      return { venue: { ...club, name: page.name, opens_at: page.opensAt, closes_at: page.closesAt },
        deal: savedDeal, clubDeals: deals, dealRequests: [] };
    },
    ...media,
  };
  for (const match of source.matchAll(/<([A-Z]\w*)[\s>]/g)) context[match[1]] ||= match[1];
  vm.runInNewContext(output, context);
  function render() { cursor = 0; const tree = exports[name](props); if (!mounted) { mounted = true; effects.forEach(fn => fn()); } return tree; }
  const nodes = () => walk(render());
  const form = () => nodes().find(node => node.type === 'form' && ['venue-page-editor', 'admin-club-deal-form'].includes(node.props.className));
  const select = id => nodes().find(node => node.type === 'AdminSectionNav').props.onSelect(id);
  if (name === 'VenueManager' && !directory) select('page');
  return { nodes, form, requests, props, render, select };
}

test('club editor approves a saved logo without reuploading and uses the exact receipt for a new file', async () => {
  const previous = { id: 'previous', version: 'v1' }, uploaded = { id: 'upload', version: 'v2' };
  const file = new File(['logo'], 'logo.png', { type: 'image/png' });
  const approvals = [];
  let uploads = 0, failApproval = false;
  const f = fixture('VenueManager', storage(), { media: {
    FormData, LogoReviewError: Error,
    async requestAdminJson(url, { body }) {
      assert.equal(url, '/api/admin/venues/media');
      assert.equal(body.get('file'), file);
      assert.equal(body.get('kind'), 'logo');
      assert.equal(body.get('venueId'), venue.id);
      uploads++;
      return { pendingReview: true, venue: { id: venue.id, logoReview: uploaded } };
    },
    async approveClubLogo(venueId, review, signal) {
      assert.equal(venueId, venue.id);
      assert.equal(signal.aborted, false);
      approvals.push(review);
      if (failApproval) throw Error('Review changed');
      return { id: venueId, logoImageUrl: '/' + review.id, logoStoragePath: review.id };
    },
  } });
  const logo = () => f.nodes().find(node => node.type === 'AdminClubLogo').props;
  await logo().onSave(null, previous);
  assert.equal(uploads, 0);
  assert.equal(logo().currentUrl, '/previous');
  await logo().onSave(file);
  assert.deepEqual(approvals, [previous]);
  assert.equal(logo().currentUrl, '/previous');
  failApproval = true;
  await assert.rejects(logo().onSave(file, 'selected'), /Logo uploaded. Review changed/);
  assert.equal(logo().currentUrl, '/previous');
  failApproval = false;
  await logo().onSave(file, 'selected');
  assert.equal(uploads, 3);
  assert.deepEqual(approvals, [previous, uploaded, uploaded]);
  assert.equal(logo().currentUrl, '/upload');
  assert.equal(f.props.venues[0].logo_storage_path, uploaded.id);
});

test('directory keeps search and status on return and lazily mounts editors for just the selected club', () => {
  const f = fixture('VenueManager', storage(), {directory: true});
  f.props.venues.push({ ...venue, id: 'b', city: 'Reno' }, { ...venue, id: 'c', is_active: true });
  const byType = type => f.nodes().filter(node => node.type === type);
  const byClass = name => f.nodes().find(node => node.props.className === name);
  byType('input')[0].props.onChange({target: {value: 'vegas'}});
  byType('select')[0].props.onChange({target: {value: 'setup'}});
  assert.equal(byType('li').length, 1);
  byClass('club-directory-open').props.onClick();
  assert.equal(f.props.requestedClubId, venue.id);
  assert.equal(byType('li').length, 0);
  assert.equal(byType('AdminClubSetupChecklist').length, 1);
  assert.equal(byType('form').length, 0);
  assert.equal(byType('AdminClubDealManager').length, 0);
  assert.equal(byType('AdminInternalNfcTables').length, 0);
  assert.equal(byType('AdminVenueColors').length, 0);
  const active = () => f.nodes().filter(node => node.props.role === 'tabpanel' && !node.props.hidden).map(node => node.props.id);
  const nav = byType('AdminSectionNav')[0];
  assert.deepEqual(nav.props.items.map(item => item.label), ['Overview', 'Club page', 'Deals', 'Access', 'Equipment', 'Settings']);
  for (const item of nav.props.items) {
    f.select(item.id);
    assert.deepEqual(active(), [nav.props.id + '-' + item.id + '-panel']);
  }
  assert.equal(byType('AdminClubDealManager')[0].props.scopedVenueId, venue.id);
  assert.equal(byType('AdminClubAgreement')[0].props.venueId, venue.id);
  assert.equal(byType('AdminInternalNfcTables')[0].props.active, false);
  assert.equal(byType('AdminNfcInventoryPanel')[0].props.scopedVenueId, venue.id);
  f.select('page');
  f.form().props.onChange({ target: { getAttribute: () => 'name' }, currentTarget: page });
  f.select('deals');
  assert.equal(f.form().props['data-admin-unsaved'], true);
  f.select('overview');
  assert.equal(byType('AdminClubDealManager').length, 1);
  assert.equal(f.nodes().find(node => node.props['data-send-review']).props.disabled, true);
  byClass('club-account-back').props.onClick();
  assert.equal(byType('input')[0].props.value, 'vegas');
  assert.equal(byType('select')[0].props.value, 'setup');
  assert.equal(byType('li').length, 1);
  assert.equal(f.requests.length, 0);
});

test('Back restores focus and scroll, with a fallback if the filter no longer matches', () => {
  const start = ui.indexOf('  useEffect(() => {\n    if (!requestedClubId && !returnPoint.current)');
  assert.ok(start > 0);
  const effect = ui.slice(start, ui.indexOf('  }, [requestedClubId, requestedVenueAvailable]);', start) + '  }, [requestedClubId, requestedVenueAvailable]);'.length);
  for (const found of [true, false]) {
    const actions = [], returnPoint = {current: {id: venue.id, top: 680}};
    vm.runInNewContext(ts.transpileModule(effect, {compilerOptions: {target: ts.ScriptTarget.ES2022}}).outputText, {
      useEffect: fn => fn(), requestedClubId: '', requestedVenueAvailable: false, returnPoint,
      window: {requestAnimationFrame: fn => fn(), scrollTo: options => actions.push(options.top)},
      document: {getElementById: id => !found && id.startsWith('manage-club-') ? null : {
        focus: options => actions.push([id, options.preventScroll]), scrollIntoView: options => actions.push(options.block),
      }},
    });
    assert.deepEqual(actions, found ? [['manage-club-club-a', true], 680] : [['admin-club-accounts', true], 'start']);
    assert.equal(returnPoint.current, null);
  }
});

test('onboarding shortcuts point at their own section and guest actions keep the selected club', () => {
  const f = fixture('VenueManager', storage());
  const actions = [];
  f.props.onOpenOperations = (...args) => actions.push(args);
  const open = f.nodes().find(node => node.type === 'AdminClubSetupChecklist').props.onOpen;
  for (const [step, tab] of Object.entries({application:'access', access:'access', hours:'page', branding:'page', deal:'deals', preview:'overview', publish:'overview'})) {
    open(step);
    assert.equal(f.nodes().find(node => node.type === 'AdminSectionNav').props.selected, tab);
  }
  const shortcuts = f.nodes().find(node => node.props.className === 'admin-club-shortcuts');
  walk(shortcuts).filter(node => node.type === 'button').forEach(node => node.props.onClick());
  assert.deepEqual(actions, ['visits','guests','rides','results'].map(section => [venue.id, section]));
});

const publishedClub = { ...venue, owner_user_id: 'owner', logo_image_url: '/logo', page_review_status: 'published', published_at: '2026-12-01', is_active: true };
test('auto-hidden, manually hidden and live clubs show different actions without the setup checklist', () => {
  for (const [active, deals, stage, action] of [
    [true, [], 'hidden', 'Add an active deal →'], [true, [savedDeal], 'live', 'Hide club'],
    [false, [savedDeal], 'hidden', 'Restore club'], [false, [], 'hidden', 'Restore club'],
  ]) {
    const f = fixture('VenueManager', storage(), {club: {...publishedClub, is_active: active}, deals});
    f.select('settings');
    const identity = f.nodes().find(node => node.type === 'AdminClubIdentity');
    assert.equal(clubAccountStatus(identity.props.venue).stage, stage);
    assert.ok(!f.nodes().some(node => node.type === 'AdminClubSetupChecklist'));
    const visibility = f.nodes().find(node => node.props.className === 'club-account-visibility');
    const actions = walk(visibility).filter(node => node.type === 'button' && ['Hide club', 'Restore club', 'Add an active deal →'].includes(node.props.children));
    assert.deepEqual(actions.map(node => node.props.children), [action]);
    if (action === 'Restore club') assert.equal(actions[0].props.disabled, !deals.length);
    if (action === 'Add an active deal →') {
      actions[0].props.onClick();
      assert.equal(f.nodes().find(node => node.type === 'AdminSectionNav').props.selected, 'deals');
    }
    assert.equal(f.requests.length, 0);
  }
});

test('deletion stays in Settings and requires the exact name and a final confirmation', async () => {
  let typed = 'other', confirmations = 0;
  const f = fixture('VenueManager', storage(), {club: publishedClub, dialog: {
    promptDashboardAction: async () => typed, confirmDashboardAction: async () => { confirmations++; return false; },
  }});
  const remove = () => f.nodes().find(node => node.type === 'button' && node.props.children === 'Delete club');
  assert.equal(remove(), undefined);
  f.select('settings');
  remove().props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(confirmations, 0);
  typed = venue.name;
  remove().props.onClick();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(confirmations, 1);
  assert.equal(f.requests.length, 0);
});

test('club page remount restores all entered fields and keeps sending for approval blocked', () => {
  const s = storage(), first = fixture('VenueManager', s);
  first.form().props.onChange({ target: { getAttribute: () => 'name' }, currentTarget: page });
  const refreshed = fixture('VenueManager', s);
  for (const name of ['name', 'address', 'city', 'state', 'phone', 'website', 'timezone', 'transportEnabled']) {
    assert.equal(refreshed.nodes().find(node => node.props.name === name).props.defaultValue, page[name]);
  }
  const hours = refreshed.nodes().find(node => node.type === 'AdminClubHoursFields');
  assert.equal(hours.props.opensAt, '00:00'); assert.equal(hours.props.closesAt, '00:00');
  assert.equal(refreshed.form().props['data-admin-unsaved'], true);
  assert.equal(refreshed.nodes().find(node => node.type === 'button' && node.props.children === 'Send for approval').props.disabled, true);
  assert.equal(refreshed.requests.length, 0, 'restoring must never save or publish automatically');
});

test('hours callback saves the newly chosen mode, even before hidden form fields rerender', () => {
  const s = storage(), f = fixture('VenueManager', s);
  f.nodes().find(node => node.type === 'AdminClubHoursFields').props.onHoursChange({ opensAt: '00:00', closesAt: '00:00' }, { ...page, opensAt: '20:00', closesAt: '04:00' });
  assert.equal(readAdminDraft(s, 'admin-a', 'club-page', 'club-a').opensAt, '00:00');
  assert.equal(readAdminDraft(s, 'admin-a', 'club-page', 'club-a').closesAt, '00:00');
});

test('selected days recover, submit, and reset to the saved club schedule', async () => {
  const s = storage(), f = fixture('VenueManager', s, { club: { ...venue, open_days: [1, 2, 3, 4, 5] } });
  f.nodes().find(node => node.type === 'AdminClubHoursFields').props.onHoursChange({ opensAt: '20:00', closesAt: '04:00', openDays: '5,6' }, { ...page, openDays: '1,2,3,4,5' });
  assert.equal(readAdminDraft(s, 'admin-a', 'club-page', 'club-a').openDays, '5,6');
  const refreshed = fixture('VenueManager', s, { club: { ...venue, open_days: [1, 2, 3, 4, 5] } });
  assert.deepEqual(Array.from(refreshed.nodes().find(node => node.type === 'AdminClubHoursFields').props.openDays), [5, 6]);
  refreshed.form().props.onSubmit({ preventDefault() {}, currentTarget: { ...page, openDays: '5,6' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(refreshed.requests[0].body.openDays, [5, 6]);
  f.form().props.onReset();
  assert.deepEqual(Array.from(f.nodes().find(node => node.type === 'AdminClubHoursFields').props.openDays), [1, 2, 3, 4, 5]);
});

test('cancelling page changes drops the recovery draft and remounts saved fields', () => {
  const s = storage(); writeAdminDraft(s, 'admin-a', 'club-page', 'club-a', page);
  const f = fixture('VenueManager', s), key = f.form().key;
  f.nodes().find(node => node.type === 'button' && node.props.children === 'Cancel changes').props.onClick();
  assert.equal(readAdminDraft(s, 'admin-a', 'club-page', 'club-a'), null);
  assert.notEqual(f.form().key, key);
  assert.equal(f.nodes().find(node => node.props.name === 'name').props.defaultValue, venue.name);
  assert.equal(f.form().props['data-admin-unsaved'], false);
});

test('the Club page ends with the actions after both images, then saves and opens Deals', async () => {
  const f = fixture('VenueManager', storage(), { deals: [] });
  const panel = f.nodes().find(n => n.props['data-setup-step'] === 'page');
  const children = React.Children.toArray(panel.props.children.props.children);
  assert.equal(children.at(-2).props.className, 'venue-page-media-admin');
  assert.equal(children.at(-1).props.className, 'venue-page-workflow-actions');
  assert.ok(walk(children.at(-2)).some(n => n.type === 'AdminClubLogo'));
  assert.ok(walk(children.at(-2)).some(n => n.props.children === 'Upload cover'));
  const save = walk(children.at(-1)).find(n => n.props.type === 'submit');
  assert.equal(save.props.form, f.form().props.id);
  assert.equal(save.props.children, 'Save & go to Deals →');
  const selected = () => f.nodes().find(n => n.type === 'AdminSectionNav').props.selected;
  const submit = () => f.form().props.onSubmit({ preventDefault() {}, currentTarget: page });
  submit();
  submit();
  assert.equal(selected(), 'page');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(selected(), 'deals');
  assert.equal(f.nodes().find(n => n.type === 'AdminClubDealManager').props.scopedVenueId, venue.id);
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].body.venueId, venue.id);
});

test('an active deal goes to review unless there is a deal draft to finish', async () => {
  for (const dirty of [false, true]) {
    const s = storage();
    if (dirty) writeAdminDraft(s, 'admin-a', 'club-deal', venue.id, deal);
    const f = fixture('VenueManager', s);
    f.form().props.onChange({ target: { getAttribute: () => 'name' }, currentTarget: page });
    f.form().props.onSubmit({ preventDefault() {}, currentTarget: page });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.nodes().find(n => n.type === 'AdminSectionNav').props.selected, dirty ? 'deals' : 'overview');
    assert.equal(f.requests.length, 1);
    assert.equal(f.requests[0].body.action, undefined);
    assert.equal(Boolean(readAdminDraft(s, 'admin-a', 'club-deal', venue.id)), dirty);
  }
});

test('continuing with an unchanged page awaiting approval leaves its review intact', () => {
  const f = fixture('VenueManager', storage(), { club: { ...venue, page_review_status: 'venue_review' } });
  assert.equal(f.nodes().find(n => n.props.form === f.form().props.id).props.children, 'Preview and review →');
  f.form().props.onSubmit({ preventDefault() {}, currentTarget: page });
  assert.equal(f.nodes().find(n => n.type === 'AdminSectionNav').props.selected, 'overview');
  assert.equal(f.requests.length, 0);
});

test('a save response cannot redirect a different section or clear a draft for the wrong club', async () => {
  for (const wrongClub of [true, false]) {
    const s = storage();
    writeAdminDraft(s, 'admin-a', 'club-page', venue.id, page);
    let finish;
    const f = fixture('VenueManager', s, { media: { requestAdminJson: () => new Promise(resolve => { finish = resolve; }) } });
    f.form().props.onSubmit({ preventDefault() {}, currentTarget: page });
    if (!wrongClub) f.select('access');
    f.render();
    finish({ venue: wrongClub ? { ...venue, id: 'another-club' } : venue });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(f.nodes().find(n => n.type === 'AdminSectionNav').props.selected, wrongClub ? 'page' : 'access');
    assert.equal(f.form().props['data-admin-unsaved'], wrongClub);
  }
});

test('failed page saves retain recovery; confirmed saves clear it', async () => {
  for (const fail of [true, false]) {
    const s = storage(); writeAdminDraft(s, 'admin-a', 'club-page', 'club-a', page);
    const f = fixture('VenueManager', s, { fail });
    f.form().props.onSubmit({ preventDefault() {}, currentTarget: page });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(Boolean(readAdminDraft(s, 'admin-a', 'club-page', 'club-a')), fail);
    assert.equal(f.form().props['data-admin-unsaved'], fail);
    assert.equal(f.nodes().find(n => n.type === 'AdminSectionNav').props.selected, fail ? 'page' : 'overview');
    if (fail) {
      const footer = f.nodes().find(n => n.props.className === 'venue-page-workflow-actions');
      assert.equal(walk(footer).find(n => n.props.role === 'status').props.children, 'Save failed');
    }
  }
});

test('deal remount restores exact terms and publication choice without a request or duplicate remove button', () => {
  const s = storage(); writeAdminDraft(s, 'admin-a', 'club-deal', 'club-a', deal);
  const f = fixture('AdminClubDealManager', s);
  for (const name of ['dealTitle', 'dealDescription', 'dealTerms', 'sortOrder']) assert.equal(f.nodes().find(node => node.props.name === name).props.value, deal[name]);
  assert.equal(f.nodes().find(node => node.props.name === 'isActive').props.checked, false);
  assert.equal(f.form().props['data-admin-unsaved'], true);
  assert.equal(f.nodes().filter(node => node.type === 'button' && node.props.children === 'Remove deal').length, 1);
  assert.equal(f.requests.length, 0);
});

test('deal changes write the latest event immediately; failure retains them and success clears them', async () => {
  for (const fail of [true, false]) {
    const s = storage(); writeAdminDraft(s, 'admin-a', 'club-deal', 'club-a', deal);
    const f = fixture('AdminClubDealManager', s, { fail });
    const form = f.form();
    f.nodes().find(node => node.props.name === 'dealTerms').props.onChange({ target: { value: 'Latest character!' } });
    form.props.onChangeCapture();
    const values = { ...deal, dealTerms: 'Latest character!' }; delete values.isActive;
    form.props.onChange({ target: { getAttribute: () => 'dealTerms' }, currentTarget: values });
    assert.equal(readAdminDraft(s, 'admin-a', 'club-deal', 'club-a').dealTerms, 'Latest character!');
    assert.equal(readAdminDraft(s, 'admin-a', 'club-deal', 'club-a').isActive, false);
    await f.form().props.onSubmit({ preventDefault() {} });
    assert.equal(Boolean(readAdminDraft(s, 'admin-a', 'club-deal', 'club-a')), fail);
  }
});

test('deleted deals are not restored and choosing a new deal clears the old recovery draft', () => {
  const s = storage(); writeAdminDraft(s, 'admin-a', 'club-deal', 'club-a', deal);
  assert.equal(fixture('AdminClubDealManager', s, { deals: [] }).form().props['data-admin-unsaved'], false);
  const f = fixture('AdminClubDealManager', s);
  f.nodes().find(node => node.type === 'button' && node.props.children === 'New deal').props.onClick();
  assert.equal(readAdminDraft(s, 'admin-a', 'club-deal', 'club-a'), null);
  assert.equal(f.form().props['data-admin-unsaved'], false);
});

test('the selected saved deal reopens using current server values after refresh', () => {
  const s = storage();
  const other = { ...savedDeal, id: 'deal-b', dealDescription: 'Second saved deal' };
  const f = fixture('AdminClubDealManager', s, { deals: [savedDeal, other] });
  f.nodes().filter(node => node.props.className === 'admin-club-deal-edit')[1].props.onClick();
  const latest = { ...other, dealDescription: 'Updated on server' };
  const refreshed = fixture('AdminClubDealManager', s, { deals: [savedDeal, latest] });
  assert.equal(refreshed.nodes().find(node => node.props.name === 'dealDescription').props.value, 'Updated on server');
  assert.equal(refreshed.form().props['data-admin-unsaved'], false);
  const single = fixture('AdminClubDealManager', storage());
  assert.equal(single.nodes().find(node => node.props.name === 'dealDescription').props.value, savedDeal.dealDescription);
});

test('sign-out and account replacement clear form drafts; login fields are outside persistence', () => {
  assert.match(ui, /function signOut\(\) \{\s+clearAdminFormDrafts\(\)/);
  assert.match(ui, /browserAccountRef\.current = identity;\s+clearAdminFormDrafts\(\)/);
  assert.ok(ADMIN_DRAFT_PREFIX.startsWith('mydancr:admin-form:'));
});

test('daily hours recover, submit, and reset to the saved weekly schedule', async () => {
 const weeklyHours=Array.from({length:7},(_,day)=>day===5?{mode:'custom',opensAt:'22:00',closesAt:'06:00'}:{mode:'closed'});
 const s=storage(), f=fixture('VenueManager',s,{club:{...venue,weekly_hours:weeklyHours}});
 const changed=weeklyHours.map((day,index)=>index===6?{mode:'24-hours'}:day), json=JSON.stringify(changed);
 f.nodes().find(node=>node.type==='AdminClubHoursFields').props.onHoursChange({opensAt:'22:00',closesAt:'06:00',openDays:'5,6',weeklyHours:json},{...page,weeklyHours:JSON.stringify(weeklyHours)});
 assert.equal(readAdminDraft(s,'admin-a','club-page','club-a').weeklyHours,json);
 const refreshed=fixture('VenueManager',s,{club:{...venue,weekly_hours:weeklyHours}});
 assert.equal(refreshed.nodes().find(node=>node.type==='AdminClubHoursFields').props.weeklyHoursDraft,json);
 refreshed.form().props.onSubmit({preventDefault(){},currentTarget:{...page,weeklyHours:json}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(refreshed.requests[0].body.weeklyHours,changed);
 f.form().props.onReset();
 assert.deepEqual(f.nodes().find(node=>node.type==='AdminClubHoursFields').props.weeklyHours,weeklyHours);
});
