import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { renderToStaticMarkup } from 'react-dom/server';
import * as markets from '../src/lib/dancr/markets.ts';

const require = createRequire(import.meta.url);
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const markup = read('src/live-shell/shell.html');
const cities = Array.from(markup.matchAll(/<option data-state="(\w+)">([^<]+)<\/option>/g),
  ([,state,value]) => ({ value, dataset: { state } }));
const application = read('src/live-shell/app/club-signup.js');
const signup = application.split('    function initClubApplication')[0];

function compile(file, deps = {}, globals = {}) {
  const exports = {};
  const js = ts.transpileModule(read(file), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  vm.runInNewContext(js, { exports, Response, URLSearchParams, AbortSignal, ...globals,
    require: name => name === 'react/jsx-runtime' ? require(name) : deps[name] || {} });
  return exports;
}

test('full addresses fill only supported cities with the matching state and ZIP', () => {
  const ctx = {};
  vm.runInNewContext(signup, ctx);
  assert.deepEqual(cities.map(option => option.value), markets.MYDANCR_AVAILABLE_CITIES);
  for (const {value:city,dataset:{state}} of cities) {
    assert.equal(state,markets.CLUB_MARKET_STATES[city]);
    const parsed = ctx.parseClubAddress('12 MAIN ST, ' + city.toUpperCase() + ', ' + state + ', 12345',cities);
    assert.deepEqual({...parsed},{street:'12 MAIN ST',city,state,zip:'12345'});
  }
  assert.equal(ctx.parseClubAddress('12 Main St, Miami, NV 12345', cities), null);
  assert.equal(ctx.parseClubAddress('12 Main St, Other City, FL 12345', cities), null);
});

test('changing club city fills the state picker without requesting suggestions by default', () => {
  const nodes = {};
  const getElementById = id => nodes[id] ||= Object.assign(new EventTarget(), {
    value: '', checked: false, querySelectorAll: () => [], replaceChildren() {}, setCustomValidity() {},
  });
  let lookupsScheduled = 0;
  vm.runInNewContext(application, {
    document: { getElementById }, Event, clearTimeout, setTimeout: () => ++lookupsScheduled,
  });
  const city = nodes.venueRequestCity;
  const state = nodes.venueRequestState;
  const changes = [];
  state.addEventListener('change', () => changes.push(state.value));
  nodes.venueRequestAddress.value = '12 Main St';
  city.options = cities;
  for (const option of cities) {
    city.value = option.value;
    city.selectedOptions = [option];
    city.dispatchEvent(new Event('change'));
    assert.equal(state.value, markets.CLUB_MARKET_STATES[option.value]);
  }
  assert.deepEqual(changes, cities.map(option => option.dataset.state));
  assert.equal(lookupsScheduled, 0);
  nodes.clubSuggestAutomatically.checked = true;
  nodes.clubSuggestAutomatically.dispatchEvent(new Event('change'));
  assert.equal(lookupsScheduled, 1);
});

test('Continue validates each step, preserves previous fields and only submits on step three', () => {
  const fields = [1,2,3].map(n => ({ dataset:{clubStep:String(n)}, validity:{valid:false},
    closest(){return this;}, reportValidity(){this.reported=true;} }));
  const form = { dataset:{step:'1'}, querySelectorAll:()=>fields,
    elements:{ city:{ value:'Miami', selectedOptions:[cities[1]], setCustomValidity(){} }, state:{value:'FL'} } };
  const values = {venueName:'<b>Club</b>', streetAddress:'12 Main St', city:'Miami', state:'FL', postalCode:'33101',
    publicPhone:'555 555 0123', website:'', contactName:'Jane', contactTitle:'Owner', contactPhone:'555 555 0111', password:'secret'};
  form.elements.namedItem = name => ({value:values[name]});
  const segments = [false, false, false];
  const progress = {
    children: segments.map((_, i) => ({classList: {toggle(name, on) { assert.equal(name, 'active'); segments[i] = on; }}})),
    setAttribute(name, value) { this[name] = value; },
  };
  const ids = {venueRequestForm:form,clubReviewListing:{},clubReviewContact:{},clubStepLabel:{},clubStepProgress:progress,clubStepBack:{},venueRequestSubmit:{},
    clubStepHeader:{focus(){},scrollIntoView(){}}};
  const ctx={document:{getElementById:id=>ids[id]},setVenueRequestStatus(){}};
  vm.runInNewContext(signup,ctx);
  ctx.showClubStep(1, false);
  for (let i=0;i<3;i++) {
    assert.equal(progress['aria-valuenow'], String(i+1));
    assert.deepEqual(segments, [true, i >= 1, i === 2]);
    assert.equal(ids.clubStepLabel.textContent, ['Step 1 of 3 · Club details', 'Step 2 of 3 · Authorized contact', 'Step 3 of 3 · Manager login'][i]);
    assert.equal(ctx.advanceClubSignup(form),false);
    assert.equal(fields[i].reported,true);
    fields[i].validity.valid=true;
    assert.equal(ctx.advanceClubSignup(form),i===2);
    assert.equal(form.dataset.step,String(Math.min(i+2,3)));
  }
  assert.equal(ids.venueRequestSubmit.textContent,'Send club request');
  assert.equal(ids.clubReviewListing.textContent, '<b>Club</b>\n12 Main St, Miami, FL 33101\n555 555 0123');
  assert.equal(ids.clubReviewContact.textContent, 'Jane · Owner\n555 555 0111');
  ctx.showClubStep(1);
  values.venueName = 'Updated';
  ctx.showClubStep(3);
  assert.match(ids.clubReviewListing.textContent, /^Updated/);
  fields[0].validity.valid=false;
  assert.equal(ctx.advanceClubSignup(form),false);
  assert.equal(form.dataset.step,'1');
  assert.equal(ids.clubStepBack.hidden,true);
  assert.deepEqual(segments, [true, false, false]);
  assert.equal(progress['aria-valuenow'], '1');
  assert.equal(form.elements.city.value,'Miami');
});

test('lookup only sends street and market, rejects other cities and allows manual entry on failure',async()=>{
  const urls=[];
  let down=false;
  const {POST}=compile('app/api/venue/address-suggestions/route.ts',{
    '@/src/lib/bounded-json-body':{readBoundedJsonObject:request=>request.json()},
    '@/src/lib/dancr/markets':markets,
    '@/src/lib/dancr/public-request-rate-limit':{enforcePublicRequestRateLimit:async()=>{},PublicRequestRateLimitError:class extends Error{}},
    '@/src/lib/supabase/admin':{createAdminSupabaseClient:()=>({})},
  },{fetch:async url=>{
    urls.push(new URL(url));
    if(down)throw new Error('offline');
    return Response.json({result:{addressMatches:[{matchedAddress:'12 MAIN ST, MIAMI, FL, 33132'}, {matchedAddress:'12 MAIN ST, ATLANTA, GA, 30303'}]}});
  }});
  const submit=city=>POST(new Request('https://example.test',{method:'POST',body:JSON.stringify({street:'12 Main St',city,contactPhone:'7025550101',loginEmail:'private@example.test'})}));
  assert.equal((await submit('Unavailable')).status,400);
  assert.equal(urls.length,0);
  assert.deepEqual((await (await submit('Miami')).json()).matches,['12 MAIN ST, MIAMI, FL, 33132']);
  assert.deepEqual([...urls[0].searchParams.keys()],['street','city','state','benchmark','format']);
  assert.doesNotMatch(urls[0].href,/private|7025550101/);
  down=true;
  assert.equal((await submit('Miami')).status,503);
});

test('progress highlights the actual blocker and never marks a declined club as ready',()=>{
  const progress=compile('app/components/ClubProgress.tsx').default;
  for(const [stage,count] of Object.entries({email:0,verification:1,rejected:1,preparing:2,changes:2,review:3,live:5})) {
    const html=renderToStaticMarkup(progress({stage}));
    assert.equal(html.match(/data-state="done"/g)?.length || 0,count);
    assert.equal(html.match(/aria-current="step"/g)?.length || 0,stage==='live'?0:1);
    if(stage==='rejected')assert.match(html,/Not approved/);
  }
});
