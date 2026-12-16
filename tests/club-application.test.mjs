import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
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

function compile(file) {
  const exports = {};
  const js = ts.transpileModule(read(file), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  vm.runInNewContext(js, { exports,
    require: name => name === 'react/jsx-runtime' ? require(name) : {} });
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

test('club address entry and pasted addresses work locally without a lookup service', () => {
  const nodes = {};
  const getElementById = id => nodes[id] ||= Object.assign(new EventTarget(), {
    value: '', querySelectorAll: () => [], setCustomValidity() {},
  });
  const requests = [];
  vm.runInNewContext(application, {
    document: { getElementById }, Event, fetch: url => requests.push(url),
  });
  const city = nodes.venueRequestCity;
  const state = nodes.venueRequestState;
  const street = nodes.venueRequestAddress;
  const zip = nodes.venueRequestPostalCode;
  const changes = [];
  state.addEventListener('change', () => changes.push(state.value));
  city.options = cities;
  for (const option of cities) {
    city.value = option.value;
    city.selectedOptions = [option];
    city.dispatchEvent(new Event('change'));
    assert.equal(state.value, markets.CLUB_MARKET_STATES[option.value]);
  }
  assert.deepEqual(changes, cities.map(option => option.dataset.state));
  street.value = '12 Main St';
  zip.value = '10001';
  street.dispatchEvent(new Event('input'));
  street.dispatchEvent(new Event('change'));
  assert.equal(street.value, '12 Main St');
  assert.equal(zip.value, '10001');

  street.value = '15 First Ave, Miami, FL 33101-1234';
  street.dispatchEvent(new Event('change'));
  assert.deepEqual([street.value, city.value, state.value, zip.value], ['15 First Ave', 'Miami', 'FL', '33101-1234']);
  assert.equal(changes.at(-1), 'FL');
  assert.match(nodes.clubPasteStatus.textContent, /Address filled/);
  zip.dispatchEvent(new Event('input'));
  assert.equal(nodes.clubPasteStatus.textContent, '');
  assert.deepEqual(requests, []);
  assert.equal(existsSync(new URL('../app/api/venue/address-suggestions/route.ts', import.meta.url)), false);
});

function stepTrack(label, size) {
  return {
    children: Array.from({ length: size }, () => {
      const classes = new Set();
      return { classes, classList: { toggle(name, on) { if (on) classes.add(name); else classes.delete(name); } } };
    }),
    getAttribute(name) { assert.equal(name, 'aria-labelledby'); return label; },
    setAttribute(name, value) { this[name] = value; },
  };
}
const stepStates = progress => progress.children.map(segment => [...segment.classes].join(' '));

test('club access progress follows verification and resets when the code changes', () => {
  const mode = read('src/live-shell/app/14-set-venue-auth-mode.js').split('    async function verifyVenueAccessCode')[0];
  const progress = stepTrack('venueAccessStepLabel', 2);
  const ids = { venueAccessStepLabel: {}, venueAccessProgress: progress, venueAccountFields: {} };
  const ctx = { document: { getElementById: id => ids[id] }, venueAuthMode: 'signup',
    verifiedVenueSignupCode: '', verifiedVenueSignupPreview: null,
    updatePasswordRequirements() {}, setVenueAuthStatus() {}, setVenueCodeStatus() {} };
  vm.runInNewContext(signup + mode, ctx);
  ctx.setVenueAuthMode('signup', { focus: false });
  assert.deepEqual(stepStates(progress), ['is-current', '']);
  assert.equal(ids.venueAccountFields.hidden, true);
  ctx.verifiedVenueSignupCode = 'verified';
  ctx.verifiedVenueSignupPreview = { id: 'club' };
  ctx.setVenueAuthMode('signup', { focus: false });
  assert.deepEqual(stepStates(progress), ['is-complete', 'is-current']);
  assert.equal(ids.venueAccountFields.hidden, false);
  assert.equal(progress['aria-valuenow'], '2');
  assert.equal(ids.venueAccessStepLabel.textContent, 'Step 2 of 2 · Manager login');
  ctx.invalidateVenueAccessPreview();
  assert.equal(ids.venueAccountFields.hidden, true);
  assert.deepEqual(stepStates(progress), ['is-current', '']);
  assert.equal(progress['aria-valuenow'], '1');
  assert.equal(ids.venueAccessStepLabel.textContent, 'Step 1 of 2 · Connect your club');
});

test('Continue validates each step, preserves previous fields and only submits on step three', () => {
  const fields = [1,2,3].map(n => ({ dataset:{clubStep:String(n)}, validity:{valid:false},
    closest(){return this;}, reportValidity(){this.reported=true;} }));
  const form = { dataset:{step:'1'}, querySelectorAll:()=>fields,
    elements:{ city:{ value:'Miami', selectedOptions:[cities[1]], setCustomValidity(){} }, state:{value:'FL'} } };
  const values = {venueName:'<b>Club</b>', streetAddress:'12 Main St', city:'Miami', state:'FL', postalCode:'33101',
    publicPhone:'555 555 0123', website:'', contactName:'Jane', contactTitle:'Owner', contactPhone:'555 555 0111', password:'secret'};
  form.elements.namedItem = name => ({value:values[name]});
  const progress = stepTrack('clubStepLabel', 3);
  const ids = {venueRequestForm:form,clubReviewListing:{},clubReviewContact:{},clubStepLabel:{},clubStepProgress:progress,clubStepBack:{},venueRequestSubmit:{},
    clubStepHeader:{focus(){},scrollIntoView(){}}};
  const ctx={document:{getElementById:id=>ids[id]},setVenueRequestStatus(){}};
  vm.runInNewContext(signup,ctx);
  ctx.showClubStep(1, false);
  for (let i=0;i<3;i++) {
    assert.equal(progress['aria-valuenow'], String(i+1));
    assert.deepEqual(stepStates(progress), [
      ['is-current', '', ''], ['is-complete', 'is-current', ''], ['is-complete', 'is-complete', 'is-current'],
    ][i]);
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
  assert.deepEqual(stepStates(progress), ['is-current', '', '']);
  assert.equal(progress['aria-valuenow'], '1');
  assert.equal(form.elements.city.value,'Miami');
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
