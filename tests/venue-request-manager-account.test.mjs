import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
const require = createRequire(import.meta.url);
const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
function compile(source, dependencies = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, {
    exports, URL, Request, Response, Error, Buffer,
    console: { info() {}, warn() {}, error() {} },
    require: name => name === 'next/server' || name === 'node:async_hooks' ? require(name) : dependencies[name] || {},
  });
  return exports;
}
const policy = compile(read('src/lib/dancr/password-policy.ts'));
const input = { loginEmail: ' Manager@Example.com ', password: ' Exact1! ', confirmPassword: ' Exact1! ', venueName: 'Test Club', streetAddress: '123 Test Street', city: 'Las Vegas', state: 'NV', postalCode: '89101', contactName: 'Test Manager', contactTitle: 'Owner', contactPhone: '702-555-0123', publicPhone: '702-555-0140', authorizedToRepresentVenue: true };
function managerModule(provision = async () => {}) {
  return compile(read('src/lib/dancr/venue-request-account.ts'), {
    './password-policy': policy, './account-provisioning': { provisionAppAccount: provision },
    '../security/safe-error-metadata': { safeErrorMetadata: () => ({}) },
  });
}
test('manager credentials normalize the login email and preserve exact passwords', () => {
  const m = managerModule();
  const result = m.venueRequestCredentials(input);
  assert.equal(result.email, 'manager@example.com');
  assert.equal(result.password, input.password);
  for (const patch of [{ loginEmail: '' }, { password: 'abcdef' }, { confirmPassword: 'Exact1!' }]) {
    assert.throws(() => m.venueRequestCredentials({ ...input, ...patch }));
  }
});
test('a provisioning failure cleans up only the newly created auth account', async () => {
  const calls = [];
  const m = managerModule(async () => { throw new Error('private database detail'); });
  const client = { from() { const q = { update() { return q; }, eq() { return q; }, then(resolve) { return Promise.resolve({}).then(resolve); } }; return q; }, auth: { admin: {
    createUser: async value => { calls.push(value); return { data: { user: { id: 'new-manager', app_metadata: { mydancr_provisioned_role: 'venue' } } } }; },
    deleteUser: async id => { calls.push(id); return {}; },
  } } };
  await assert.rejects(m.createRequestManager(client, { email: 'manager@example.com', password: input.password, displayName: 'Test Club', city: 'Las Vegas' }), /Unable to set up/);
  assert.equal(calls[0].app_metadata.mydancr_provisioned_role, 'venue');
  assert.equal(calls[0].password, input.password);
  assert.equal(calls[0].email_confirm, false);
  assert.equal(calls[1], 'new-manager');
});
function requestFixture({ insertError = null, duplicate = false, committed = false } = {}) {
  const calls = [], removed = [], rows = [];
  const helpers = managerModule();
  const service = compile(read('src/lib/dancr/venue-signup-requests.ts'), {
    './markets': compile(read('src/lib/dancr/markets.ts')),
    './public-request-rate-limit': { enforcePublicRequestRateLimit: async () => {} },
    './venue-request-account': { ...helpers, createRequestManager: async (_c, value) => { calls.push(value); return 'new-manager'; }, removeUnsubmittedRequestManager: async (_c, id) => { removed.push(id); } },
    './venue-claims': { hashVenueClaimRequestIp: () => 'a'.repeat(64) },
  });
  const client = { from() {
    let inserted = null;
    const q = {
      select() { return q; }, eq() { return q; }, in() { return q; }, ilike() { return q; },
      gte: async () => ({ count: 0 }), maybeSingle: async () => ({ data: committed && rows.length ? { id: 'request', ...rows[0] } : duplicate ? { id: 'existing' } : null }),
      insert(row) { inserted = row; rows.push(row); return q; },
      single: async () => ({ data: { id: 'request', ...inserted }, error: insertError }),
    }; return q;
  } };
  return { calls, removed, rows, submit: (patch = {}) => service.createVenueSignupRequest(client, { ...input, ...patch }, '127.0.0.1', new Request('https://www.mydancr.com/api/venue/signup-requests')) };
}
test('saved requests bind the manager without storing password fields', async () => {
  const f = requestFixture(); const result = await f.submit();
  assert.equal(result.requesterUserId, 'new-manager');
  assert.equal(result.loginEmail, 'manager@example.com');
  assert.equal(f.rows[0].contact_email, result.loginEmail);
  assert.equal(f.rows[0].contact_phone, input.contactPhone);
  assert.equal(f.rows[0].public_phone, input.publicPhone);
  assert.notEqual(result.publicPhone, result.contactPhone);
  assert.equal('password' in f.rows[0], false);
  assert.equal('confirmPassword' in f.rows[0], false);
  assert.equal(f.removed.length, 0);
});
test('failed request persistence removes its new login, and duplicates never create one', async () => {
  const f = requestFixture({ insertError: new Error('insert failed') });
  await assert.rejects(f.submit(), /insert failed/);
  assert.deepEqual(f.removed, ['new-manager']);
  const d = requestFixture({ duplicate: true });
  await assert.rejects(d.submit(), /already waiting/);
  assert.equal(d.calls.length, 0);
});
test('unsupported markets, mismatched states and invalid listing fields fail before creating a login', async () => {
  for (const patch of [{city:'Portland'}, {state:'FL'}, {publicPhone:''}, {publicPhone:'call manager'}, {postalCode:'abcde'}]) {
    const f = requestFixture();
    await assert.rejects(f.submit(patch), /city|phone|ZIP/);
    assert.equal(f.calls.length,0);
    assert.equal(f.rows.length,0);
  }
  const f = requestFixture();
  await f.submit({city:' miAMI ',state:'fl',postalCode:'33132'});
  assert.equal(f.rows[0].city,'Miami');
  assert.equal(f.rows[0].state,'FL');
});
test('rejection sends only the explicit feedback through the manager status query', async () => {
  let selected;
  const client={from() {const q={
    select(fields){ selected=fields;return q; },eq(){return q;},
    maybeSingle:async()=>({data:{id:'request',status:'rejected',applicant_feedback:'Please verify the street address.',review_notes:'Internal only'}}),
  };return q;}};
  const result=await managerModule().getVenueRequestForManager(client,'manager');
  assert.equal(result.applicantFeedback,'Please verify the street address.');
  assert.doesNotMatch(selected,/review_notes/);
  assert.doesNotMatch(JSON.stringify(result),/Internal only/);
});
test('declining an application keeps the applicant explanation independent of admin notes', async () => {
  const rpc=[];
  const client = {
    from(){const q={select(){return q;},eq(){return q;},maybeSingle:async()=>({data:{id:'request'}})};return q;},
    async rpc(name,params){rpc.push({name,params});return {data:{request:{id:'request',status:'rejected'}}};},
  };
  const service = compile(read('src/lib/dancr/venue-signup-requests.ts'), {
    './admin-venue-registration':compile(read('src/lib/dancr/admin-venue-registration.ts')),
  });
  const decision={requestId:'request',adminId:'admin',decision:'rejected',notes:'Internal case note'};
  await assert.rejects(service.reviewVenueSignupRequest(client,decision),/what the club needs to correct/);
  assert.equal(rpc.length,0);
  await service.reviewVenueSignupRequest(client,{...decision,applicantFeedback:'Confirm your address.'});
  assert.equal(rpc[0].name,'reject_club_application');
  assert.equal(rpc[0].params.p_notes,decision.notes);
  assert.equal(rpc[0].params.p_feedback,'Confirm your address.');
});
test('pending managers can sign in but cannot manage any venue', async () => {
  const auth = compile(read('app/api/auth/route.ts') + '\nexport { authResponse };', {
    '@/src/lib/supabase/admin': { createAdminSupabaseClient: () => ({}) },
    '@/src/lib/dancr/auth': { getAccountByUserId: async () => ({ id: 'pending', role: 'venue', accountState: 'active' }) },
    '@/src/lib/dancr/venue': { getVenueForAccount: async () => null },
    '@/src/lib/dancr/venue-request-account': { getVenueRequestForManager: async () => ({ status: 'pending' }) },
  });
  const result = await auth.authResponse('pending', 'venue', { access_token: 'token' }, false);
  assert.equal(result.session.accessToken, 'token');
  const access = compile(read('src/lib/dancr/venue-access.ts'));
  const client = { from(table) {
    const q = { select() { return q; }, eq() { return q; }, order() { return q; }, limit() { return q; },
      maybeSingle: async () => ({ data: table === 'app_users' ? { id: 'pending', role: 'venue', account_state: 'active' } : null }) };
    return q;
  } };
  await assert.rejects(access.requireVenueAccess(client, 'pending', 'manage_profile'), /active club account is required/);
});
test('approval emails the existing login and never exposes a reusable access code', async () => {
  const messages = [];
  const service = compile(read('src/lib/dancr/venue-signup-requests.ts'), {
    './admin-venue-registration': compile(read('src/lib/dancr/admin-venue-registration.ts')),
    './venue-claims': { createVenueSignupCredential: () => ({ code: 'legacy-secret', digest: 'a'.repeat(64) }) },
    './public-app-url': { publicAppUrl: () => 'https://mydancr.com' },
    './venue-approval-link': { createVenueApprovalLink: async (_client, input) => { assert.deepEqual(JSON.parse(JSON.stringify(input)), { requestId: 'request', userId: 'manager', email: 'login@example.com' }); return 'https://mydancr.com/auth/venue-approval#link=private-approval-link'; } },
    './notification-delivery': { sendTransactionalEmail: async message => { messages.push(message); return { delivered: true }; } },
  });
  const client = {
    from() { const q = { select() { return q; }, eq() { return q; }, maybeSingle: async () => ({ data: { id: 'request' } }) }; return q; },
    rpc: async () => ({ data: { request: { id: 'request', requester_user_id: 'manager', login_email: 'login@example.com', contact_email: 'business@example.com', contact_name: 'Manager', status: 'approved' }, venue: { id: 'venue', name: 'Test Club' }, claim_code: { id: 'code' } } }),
  };
  const result = await service.reviewVenueSignupRequest(client, { requestId: 'request', adminId: 'admin', decision: 'approved' });
  assert.equal(result.managerAccountReady, true);
  assert.equal(result.accessCode, null); assert.equal(result.claimCode, null);
  assert.equal(messages[0].to, 'login@example.com');
  assert.match(messages[0].text, /https:\/\/mydancr.com\/auth\/venue-approval#link=private-approval-link/);
  assert.match(messages[0].html, /Open your Club dashboard/);
  assert.match(messages[0].text, /stays available until you successfully enter/);
  assert.doesNotMatch(JSON.stringify(result), /private-approval-link/);
  assert.doesNotMatch(JSON.stringify(messages), /legacy-secret/);
});

test('an interrupted insert response preserves a request that already committed', async () => {
  const f = requestFixture({ insertError: new Error('response interrupted'), committed: true });
  const request = await f.submit();
  assert.equal(request.requesterUserId, 'new-manager');
  assert.equal(f.removed.length, 0);
});
test('a saved request waits for email confirmation when delivery is temporarily unavailable', async () => {
  let created = 0;
  const route = compile(read('app/api/venue/signup-requests/route.ts'), {
    '@/src/lib/security/request-client-address': { requestClientAddress: () => "unknown" },
    '@/src/lib/bounded-json-body': { readBoundedJsonObject: request => request.json() },
    '@/src/lib/supabase/admin': { createAdminSupabaseClient: () => ({}) },
    '@/src/lib/dancr/public-request-rate-limit': { enforcePublicRequestRateLimit: async () => {}, PublicRequestRateLimitError: class extends Error {} },
    '@/src/lib/dancr/venue-signup-requests': { createVenueSignupRequest: async () => { created++; return { id: 'request', venueName: 'Test Club', loginEmail: 'manager@example.com', requesterUserId: 'manager', status: 'awaiting_email_confirmation' }; } },
    '@/src/lib/dancr/venue-email-confirmation': { sendVenueRequestConfirmation: async () => { throw new Error('Temporary email outage'); } },
    '@/src/lib/security/safe-error-metadata': { safeErrorMetadata: () => ({}) },
  });
  const response = await route.POST(new Request('https://mydancr.com/api/venue/signup-requests', { method: 'POST', body: JSON.stringify(input) }));
  const payload = await response.json();
  assert.equal(response.status, 201);
  assert.equal(payload.request.status, 'awaiting_email_confirmation');
  assert.equal(payload.requiresEmailConfirmation, true);
  assert.equal(payload.emailDelivered, false);
  assert.equal(payload.session, null);
  assert.equal(created, 1);
  assert.doesNotMatch(JSON.stringify(payload), /Exact1|manager@example.com/);
});
test('request status requires authentication before looking up a manager request', async () => {
  let reads = 0;
  const route = compile(read('app/api/venue/signup-requests/route.ts'), {
    '@/src/lib/supabase/request': { createRequestSupabaseContext: async () => { throw new Error('Sign in required'); } },
    '@/src/lib/dancr/venue-request-account': { getVenueRequestForManager: async () => { reads++; } },
    '@/src/lib/api': { apiError: () => Response.json({ ok: false }, { status: 401 }) },
  });
  const response = await route.GET(new Request('https://mydancr.com/api/venue/signup-requests'));
  assert.equal(response.status, 401); assert.equal(reads, 0);
});
test('new venue managers reconcile the auth bootstrap before provisioning', async () => {
  const changes = [];
  const m = managerModule(async () => { changes.push('provision'); });
  const client = {
    auth: { admin: { createUser: async () => ({ data: { user: { id: 'new-only', app_metadata: { mydancr_provisioned_role: 'venue' } } } }) } },
    from(table) {
      const op = { table, filters: [] };
      const q = { update(value) { op.value = value; return q; }, delete() { op.delete = true; return q; }, eq(key, value) { op.filters.push([key, value]); return q; }, then(resolve) { changes.push(op); return Promise.resolve({}).then(resolve); } };
      return q;
    },
  };
  assert.equal(await m.createRequestManager(client, { email: 'manager@example.com', password: input.password, displayName: 'Club', city: 'Las Vegas' }), 'new-only');
  assert.equal(changes[0].table, 'app_users');
  assert.equal(changes[0].value.role, 'venue');
  assert.deepEqual(changes[0].filters, [['id', 'new-only'], ['role', 'customer']]);
  assert.equal(changes[1], 'provision');
  assert.equal(changes[2].table, 'customer_profiles');
  assert.deepEqual(changes[2].filters, [['user_id', 'new-only']]);
});
test('an existing-email creation error cannot change or delete an existing account', async () => {
  const m = managerModule(); let mutations = 0;
  const client = { from() { mutations++; throw new Error('must not mutate'); }, auth: { admin: {
    createUser: async () => ({ data: {}, error: new Error('Email exists') }), deleteUser: async () => { mutations++; },
  } } };
  await assert.rejects(m.createRequestManager(client, { email: 'existing@example.com', password: input.password, displayName: 'Club', city: 'Las Vegas' }), /sign in if you already/);
  assert.equal(mutations, 0);
});
test('venue validation errors reach the applicant without exposing internal errors', async () => {
  class VenueSignupRequestUserError extends Error {}
  const policy = compile(read('src/lib/api-error-policy.ts'), { './dancr/phone-tap-copy.ts': { phoneTapCopy: value => value }, './dancr/payout-copy.ts': { payoutCopy: value => value } });
  const api = compile(read('src/lib/api.ts'), { './api-error-policy': policy, './security/safe-error-metadata': { safeErrorMetadata: () => ({}) } });
  let failure = new VenueSignupRequestUserError('The passwords do not match.');
  const route = compile(read('app/api/venue/signup-requests/route.ts'), {
    '@/src/lib/security/request-client-address': { requestClientAddress: () => "unknown" },
    '@/src/lib/api': api,
    '@/src/lib/bounded-json-body': { readBoundedJsonObject: request => request.json() },
    '@/src/lib/supabase/admin': { createAdminSupabaseClient: () => ({}) },
    '@/src/lib/dancr/public-request-rate-limit': { enforcePublicRequestRateLimit: async () => {}, PublicRequestRateLimitError: class extends Error {} },
    '@/src/lib/dancr/venue-signup-requests': { VenueSignupRequestUserError, createVenueSignupRequest: async () => { throw failure; } },
    '@/src/lib/security/safe-error-metadata': { safeErrorMetadata: () => ({}) },
  });
  const send = () => route.POST(new Request('https://mydancr.com/api/venue/signup-requests', { method: 'POST', body: JSON.stringify(input) }));
  let response = await send(); assert.equal(response.status, 400); assert.equal((await response.json()).error, failure.message);
  failure = new Error('Private database information');
  response = await send(); assert.equal(response.status, 500); assert.equal((await response.json()).error, 'Unable to submit the club request.');
});
