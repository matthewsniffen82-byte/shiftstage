import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from "./helpers/dashboard-test-fs.mjs";
import vm from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../app/dashboard/DashboardClient.tsx', import.meta.url), 'utf8');
function between(start, end) {
  const first = source.indexOf(start, source.indexOf('function CustomerPanel('));
  const last = source.indexOf(end, first + start.length);
  assert.ok(first > 0 && last > first);
  return source.slice(first, last);
}
const actions = ts.transpileModule([
  between('  function beginCustomerAction(', '  async function openDirections('),
].join('\n'), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

function fixture() {
  const requests = [];
  const confirmations = [];
  let optimisticChange = null;
  let saved = {
    follows: [{ dancerId: 'bella', dancer: { stageName: 'Bella' } }, { dancer: { id: 'ivy', stageName: 'Ivy' } }],
    venueFollows: [{ venueId: 'club' }],
    goingSignals: [{ shiftId: 'shift' }],
    dealSaves: [{ dealId: 'deal' }, { dealId: 'device-deal', deviceOnly: true }],
  };
  const context = vm.createContext({
    AbortController, readSession: () => ({ account: { id: 'guest' } }),
    mountedRef: { current: true }, actionSequenceRef: { current: 0 },
    actionAbortRef: { current: null }, actionInFlightRef: { current: false },
    setPendingAction: value => { context.pending = value; },
    setActionStatus: value => { context.status = value; },
    profileActionFeedback: {
      dismiss() {},
      toast(message, options) { context.latest = { message, options }; },
      show(anchor, message, fallback, options) {
        confirmations.push({ anchor, message, fallback });
        context.latest = { message, options };
      },
    },
    setOptimisticSavedChange: value => { optimisticChange = typeof value === 'function' ? value() : value; },
    onSavedChange: update => { saved = update(saved); },
    requestDashboardJson: (path, options) => new Promise((resolve, reject) => { requests.push({ path, options, resolve, reject }); }),
    removeDeviceSavedClubDeal() {}, DEVICE_SAVED_DEALS_CHANGED_EVENT: 'changed', Event,
    CLUB_PRIVACY_CHANGED_EVENT: 'privacy-changed',
    window: { localStorage: {}, dispatchEvent() {} },
  });
  Object.defineProperty(context, 'saved', { get: () => saved });
  vm.runInContext(actions, context);
  return { context, requests, confirmations, saved: () => context.mountedRef.current && optimisticChange ? optimisticChange(saved) : saved };
}

test('dashboard unfollow removes that dancer immediately and leaves other saved activity intact', async () => {
  const { context, requests, saved, confirmations } = fixture();
  const before = saved();
  const action = context.unfollowDancer('bella');
  assert.equal(context.pending, 'dancer-bella');
  assert.equal(saved().follows.length, 1);
  assert.equal(confirmations.length, 0);
  assert.equal(requests[0].path, '/api/customer/follows');
  assert.equal(requests[0].options.expectedRole, 'customer');
  assert.deepEqual(JSON.parse(requests[0].options.body), { dancerId: 'bella', following: false, notificationsEnabled: false });
  requests[0].resolve({ ok: true, following: false });
  await action;
  assert.deepEqual(saved().follows, [before.follows[1]]);
  assert.equal(saved().venueFollows, before.venueFollows);
  assert.equal(saved().goingSignals, before.goingSignals);
  assert.equal(context.pending, '');
  assert.deepEqual(confirmations, [{ anchor: undefined, message: 'Dancer unfollowed.', fallback: true }]);
  assert.equal(context.status, '');
});

test('unfollow Undo restores the same dancer with the original alert preference', async () => {
  for (const enabled of [false, true]) {
    const { context, requests, saved } = fixture();
    saved().follows[0].notificationsEnabled = enabled;
    const remove = context.unfollowDancer('bella');
    requests[0].resolve({ ok: true, following: false });
    await remove;
    const restore = context.latest.options.undo();
    assert.deepEqual(JSON.parse(requests[1].options.body), { dancerId: 'bella', following: true, notificationsEnabled: enabled });
    requests[1].resolve({ ok: true, following: true });
    await restore;
    assert.equal(saved().follows.length, 2);
    assert.equal(saved().follows[0].notificationsEnabled, enabled);
  }
});

test('Undo will not write a club follow to a different guest account', async () => {
  const { context, requests } = fixture();
  const remove = context.updateVenueFollow('club', false);
  requests[0].resolve({ ok: true, following: false });
  await remove;
  context.readSession = () => ({ account: { id: 'different-guest' } });
  await assert.rejects(context.latest.options.undo);
  assert.equal(requests.length, 1);
});

test('a mismatched club follow response restores the saved card without a success message', async () => {
  const { context, requests, saved, confirmations } = fixture();
  const action = context.updateVenueFollow('club', false);
  requests[0].resolve({ ok: true, following: true });
  await action;
  assert.deepEqual(saved().venueFollows, [{ venueId: 'club' }]);
  assert.equal(confirmations.length, 0);
  assert.equal(context.status, 'Could not confirm follow status.');
});

for (const [method, id, field] of [['updateVenueFollow', 'club', 'venueFollows'], ['cancelGoing', 'shift', 'goingSignals'], ['removeSavedDeal', 'deal', 'dealSaves']]) {
  test(`${method} hides the saved item immediately and restores it on failure without losing refresh updates`, async () => {
    const { context, requests, saved } = fixture();
    const count = saved()[field].length;
    const pending = context[method](id, false);
    assert.equal(saved()[field].length, count - 1);
    context.onSavedChange(current => ({ ...current, newData: 'new refresh' }));
    requests[0].reject(new Error('Failed')); await pending;
    assert.equal(saved()[field].length, count);
    assert.equal(saved().newData, 'new refresh');
  });
}

test('device-only deal removal stays removed when its optimistic state is cleared', async () => {
  const { context, requests, saved } = fixture();
  await context.removeSavedDeal('device-deal');
  assert.equal(requests.length, 0);
  assert.equal(saved().dealSaves.length, 1);
  assert.equal(saved().dealSaves[0].dealId, 'deal');
});

test('a failed unfollow keeps the dancer visible and releases the button for a retry', async () => {
  const { context, requests, saved } = fixture();
  const action = context.unfollowDancer('ivy');
  requests[0].reject(new Error('Please try again.'));
  await action;
  assert.equal(saved().follows.length, 2);
  assert.equal(context.pending, '');
  assert.ok(context.status);
  const retry = context.unfollowDancer('ivy');
  requests[1].resolve({ ok: true, following: false });
  await retry;
  assert.equal(saved().follows.length, 1);
  assert.equal(saved().follows[0].dancerId, 'bella');
});

test('rapid taps create one unfollow request and an abandoned action cannot remove a card later', async () => {
  const { context, requests, saved } = fixture();
  const action = context.unfollowDancer('bella');
  await context.unfollowDancer('bella');
  await context.unfollowDancer('ivy');
  assert.equal(requests.length, 1);
  context.mountedRef.current = false;
  context.actionAbortRef.current.abort();
  requests[0].resolve({ ok: true, following: false });
  await action;
  assert.equal(saved().follows.length, 2);
});
