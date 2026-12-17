import { displayModules } from "./helpers/dashboard-display.mjs";
import * as dashboardUI from '../app/components/dashboard-ui.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { renderToStaticMarkup } from 'react-dom/server';
import { startVisibleAutoRefresh } from '../src/lib/visible-auto-refresh.ts';

const require = createRequire(import.meta.url);
const counts = (requests=0) => Object.fromEntries(['tableRequests','tablePending','tableAcknowledged','tableCompleted','tableCancelled','vipRequests','vipPending','vipConfirmed','vipDeclined','vipCancelled','repeatVips'].map(key=>[key,key==='tableRequests'?requests:0]));
const data = period => ({ period,activeShift:null,periodStart:'2026-10-05T00:00:00Z',periodEnd:'2026-10-12T00:00:00Z',timezone:'UTC',profileCreatedAt:'2026-08-01T00:00:00Z',trend:[{start:'2026-10-05T00:00:00Z',end:'2026-10-06T00:00:00Z',views:3,followers:2,requests:10}],profileViews:{value:3,previous:1},newFollowers:{value:2,previous:null},contentLikes:{value:1,previous:null},videoViews:{value:0,previous:0},socialLinkTaps:{value:0,previous:0},audience:{totalFollowers:20,workingNowSubscribers:12},topContent:[],currentRank:null,
  performance:{current:counts(10),previous:counts(5),external:{claims:2,admissions:1},alerts:{total:12,vip:4},vipFollowers:8,workTrackingStartedAt:'2026-10-10T00:00:00Z',
    clubs:[{id:'club-a',name:'Club A',timezone:'UTC',current:{...counts(3),vipConfirmed:2,vipRequests:2},previous:counts(1),external:{claims:2,admissions:1},vipSubscribers:4,vipFollowers:6},
      {id:'club-b',name:'Club B',timezone:'UTC',current:counts(7),previous:counts(4),external:{claims:0,admissions:0},vipSubscribers:0,vipFollowers:2}],
    shifts:[{id:'shift-a',venueId:'club-a',venueName:'Club A',timezone:'UTC',startedAt:'2026-10-11T00:00:00Z',endedAt:'2026-10-11T03:00:00Z',hours:3,requests:3,partial:true},
      {id:'shift-b',venueId:'club-b',venueName:'Club B',timezone:'UTC',startedAt:'2026-10-11T00:00:00Z',endedAt:'2026-10-11T03:00:00Z',hours:3,requests:7}]}});

// Hook-driven component events with mocked data, never a browser journey.
class DashboardDataRequestError extends Error {
  constructor(status) { super('Request failed'); this.status = status; }
}
function fixture(initial=data('7d'), props={}, component='DancerAnalyticsPanel') {
  const slots=[],calls=[];let cursor=0,dirty=true,effects=[],tree;
  const timers = new Map(), events = new EventTarget();
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const window = Object.assign(events, {
    setInterval(fn, delay) { const id = Symbol(); timers.set(id, { fn, delay }); return id; },
    clearInterval(id) { timers.delete(id); },
  });
  const react={
    useRef(value){return slots[cursor++] ??= {current:value};},
    useState(initial){const i=cursor++;slots[i]??={value:typeof initial==='function'?initial():initial};return [slots[i].value,next=>{const value=typeof next==='function'?next(slots[i].value):next;if(!Object.is(value,slots[i].value)){slots[i].value=value;dirty=true;}}];},
    useEffect(effect,deps){const i=cursor++,prior=slots[i];if(!prior||deps.some((value,j)=>!Object.is(value,prior.deps[j])))effects.push(()=>{prior?.cleanup?.();slots[i]={deps,cleanup:effect()};});},
  };
  const imports={...displayModules,react,'../components/RefreshButton':{default:({label})=>label},'react/jsx-runtime':require('react/jsx-runtime'),'./dancer-results.css':{},'./DancerDiscoveryBoosts':{DancerDiscoveryBoosts:()=>null},'./DancerRequestDialog':{DancerRequestDialog:()=>null},
    '../components/useVisibleAutoRefresh':{useVisibleAutoRefresh:options=>react.useEffect(()=>startVisibleAutoRefresh({
      ...options, page:document, host:window, refresh:signal=>options.refresh(signal,()=>!signal.aborted),
    }),[])},
    './dashboard-session':{DashboardDataRequestError, requestDashboardJson:(url,options)=>new Promise((resolve,reject)=>calls.push({url,options,resolve,reject}))}};
  const trendExports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../app/dashboard/DancerResultsTrend.tsx',import.meta.url),'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
  }).outputText,{exports:trendExports,require: name => displayModules[name] ?? require(name)});
  imports['./DancerResultsTrend'] = trendExports;
  const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(new URL(`../app/dashboard/${component}.tsx`,import.meta.url),'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
  }).outputText,{exports,AbortController,document,window,require:name=>{assert.ok(name in imports,name);return imports[name];}});
  function render(){dirty=true;for(let i=0;dirty&&i<20;i++){cursor=0;effects=[];dirty=false;tree=exports[component]({initialAnalytics:initial,...props});effects.forEach(run=>run());}assert.equal(dirty,false);}
  function nodes(node=tree){return node&&typeof node==='object'?[node,...[node.props?.children].flat(Infinity).filter(Boolean).flatMap(nodes)]:[];}
  render();return {calls,nodes,render,setProps(next){props={...props,...next};render();},html:()=>renderToStaticMarkup(tree),button:label=>nodes().find(node=>node.type==='button'&&node.props.children===label),
    timers, tick(){for(const {fn} of timers.values()) fn();},
    visibility(value){document.visibilityState=value;document.dispatchEvent(new Event('visibilitychange'));},
    focus(){window.dispatchEvent(new Event('focus'));},
    async settle(){await new Promise(resolve=>setImmediate(resolve));render();},close(){slots.forEach(slot=>slot?.cleanup?.());}};
}

test('opening Results from navigation or a link requests fresh data, except while busy',()=>{
  for (const busy of [false,true]) {
    const effects=[],listeners=new Map();let refreshes=0;
    const react={
      useState:initial=>[initial,()=>{}],useRef:current=>({current}),useCallback:callback=>callback,
      useEffect:effect=>effects.push(effect),
    };
    const window={location:{hash:'#dancer-profile'},history:{replaceState(){}},requestAnimationFrame(){},
      addEventListener:(name,listener)=>listeners.set(name,listener),removeEventListener:name=>listeners.delete(name)};
    const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../app/dashboard/DancerDashboardWorkspace.tsx',import.meta.url),'utf8'),{
      compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
    }).outputText,{exports,window,require:name=>name==='../components/dashboard-ui'?dashboardUI:name==='react'?react:name==='../components/dashboard-help-scope'?{DashboardHelpArea:({children})=>children}:name==='./DancerDashboardIdentity'?{DancerDashboardIcon:()=>null}:name.endsWith('.css')?{}:require(name)});
    const tree=exports.default({busy,onResultsOpen:()=>refreshes++});
    const cleanup=effects.map(effect=>effect());
    const buttons=tree.props.children[0].props.children;
    buttons.find(button=>button.props['aria-controls']==='dancer-destination-results').props.onClick();
    assert.equal(refreshes,busy?0:1);
    buttons.find(button=>button.props['aria-controls']==='dancer-destination-profile').props.onClick();
    assert.equal(refreshes,busy?0:1);
    window.location.hash='#dancer-results';listeners.get('hashchange')();
    assert.equal(refreshes,busy?0:2);
    cleanup.forEach(fn=>fn?.());
  }
});

test('audience growth shows four supported metrics, even with historical social taps',()=>{
  const initial=data('7d');initial.socialLinkTaps={value:99,previous:50};
  const ui=fixture(initial);
  const growth=ui.nodes().find(node=>node.props?.className==='dancer-analytics-metrics dancer-results-growth');
  assert.deepEqual(Array.from(growth.props.children,node=>node.props.label),['New followers','Profile views','Content likes','Video views']);
  assert.equal(growth.props.children[3].props.metric,initial.videoViews);
  assert.doesNotMatch(ui.html(),/Social link taps/);ui.close();
});

test('retired social taps do not hide the empty results state',()=>{
  const initial=data('7d');
  for(const key of ['profileViews','newFollowers','contentLikes','videoViews'])initial[key]={value:0,previous:0};
  initial.socialLinkTaps={value:99,previous:50};
  initial.performance.current=counts();initial.performance.alerts={total:0,vip:0};initial.performance.external={claims:0,admissions:0};
  const ui=fixture(initial);assert.match(ui.html(),/Your results will appear here/);ui.close();
});

test('video-only activity counts as results and stays global when filtering clubs',()=>{
  const initial=data('7d');
  for(const key of ['profileViews','newFollowers','contentLikes'])initial[key]={value:0,previous:0};
  initial.performance.current=counts();initial.performance.alerts={total:0,vip:0};initial.performance.external.admissions=0;
  initial.videoViews={value:1234,previous:617};
  const ui=fixture(initial);
  assert.doesNotMatch(ui.html(),/Your results will appear here/);
  const video=()=>ui.nodes().find(node=>node.props?.label==='Video views');
  assert.match(renderToStaticMarkup(video()),/<strong>1,234<\/strong>/);
  assert.match(renderToStaticMarkup(video()),/\+100% vs prior 7 days/);
  assert.match(renderToStaticMarkup(video()),/About Video views/);
  ui.nodes().find(node=>node.type==='select').props.onChange({target:{value:'club-b'}});ui.render();
  assert.equal(video().props.metric.value,1234);assert.equal(ui.calls.length,0);ui.close();
});

test('reopening Results replaces deleted top content and preserves the chosen range',async()=>{
  const initial=data('7d');initial.topContent=[{id:'removed-video',kind:'video',label:'Removed video',thumbnailUrl:'/removed.jpg',likes:1,views:1}];
  const ui=fixture(initial);
  assert.match(ui.html(),/Removed video/);
  ui.setProps({refreshKey:1});
  assert.equal(ui.calls[0].url,'/api/dancer/analytics?period=auto');
  assert.doesNotMatch(ui.html(),/Removed video/);
  ui.calls[0].resolve({analytics:data('7d')});await ui.settle();
  assert.doesNotMatch(ui.html(),/Removed video/);
  ui.button('30 days').props.onClick();ui.render();
  ui.calls[1].resolve({analytics:data('30d')});await ui.settle();
  ui.setProps({refreshKey:2});
  assert.equal(ui.calls[2].url,'/api/dancer/analytics?period=30d');
  ui.calls[2].resolve({analytics:data('30d')});await ui.settle();
  assert.doesNotMatch(ui.html(),/Removed video/);ui.close();
});

for (const compact of [true, false]) {
  test(`${compact ? 'Overview' : 'Results'} quietly refreshes the visible shift report every minute`, async () => {
    const ui = fixture(checkedIn(), { compact });
    try {
      assert.deepEqual(Array.from(ui.timers.values(), timer => timer.delay), [60_000]);
      const before = ui.html();
      ui.tick(); ui.focus(); ui.tick(); ui.render();
      assert.equal(ui.calls.length, 1);
      assert.equal(ui.html(), before);
      assert.doesNotMatch(before, /Refresh results/);
      ui.calls[0].reject(new Error('offline')); await ui.settle();
      if (compact) assert.equal(ui.html(), before);
      else assert.match(ui.html(), /Couldn’t refresh. Showing your last results/);
      ui.tick();
      const next = checkedIn();
      next.performance.current.tableRequests = 47;
      next.performance.clubs[0].current.tableRequests = 47;
      ui.calls[1].resolve({analytics:next}); await ui.settle();
      assert.doesNotMatch(ui.html(), /Couldn’t refresh|Refresh results/);
      assert.match(ui.html(), />47</);
      ui.visibility('hidden'); ui.tick(); ui.focus();
      assert.equal(ui.timers.size, 0);
      assert.equal(ui.calls.length, 2);
      ui.visibility('visible'); ui.focus();
      assert.equal(ui.calls.length, 3);
      ui.visibility('hidden');
      assert.ok(ui.calls[2].options.signal.aborted);
      ui.visibility('visible');
      ui.calls[2].resolve({analytics:checkedIn()}); await ui.settle();
      assert.match(ui.html(), />47</);
      assert.equal(ui.calls.length, 4);
    } finally { ui.close(); }
    assert.equal(ui.timers.size, 0);
    ui.focus(); ui.visibility('visible');
    assert.equal(ui.calls.length, 4);
  });
}

test('switching tabs stops analytics reads, and returning refreshes the selected range and club off shift', async () => {
  const ui = fixture(data('7d'), { active:false });
  try {
    ui.tick(); ui.visibility('visible');
    assert.equal(ui.calls.length, 0);
    ui.setProps({active:true});
    assert.equal(ui.calls.length, 1);
    ui.calls[0].resolve({analytics:data('7d')}); await ui.settle();
    ui.button('30 days').props.onClick(); ui.render();
    ui.calls[1].resolve({analytics:data('30d')}); await ui.settle();
    ui.nodes().find(node=>node.type==='select').props.onChange({target:{value:'club-b'}}); ui.render();
    assert.equal(ui.timers.size, 0);
    ui.visibility('hidden'); ui.visibility('visible');
    assert.equal(ui.calls[2].url, '/api/dancer/analytics?period=30d');
    assert.equal(ui.nodes().find(node=>node.type==='select').props.value, 'club-b');
    ui.setProps({active:false});
    assert.ok(ui.calls[2].options.signal.aborted);
    ui.tick(); ui.focus(); ui.visibility('visible');
    assert.equal(ui.calls.length, 3);
    ui.setProps({active:true});
    assert.equal(ui.calls[3].url, '/api/dancer/analytics?period=30d');
    ui.calls[3].resolve({analytics:data('30d')}); await ui.settle();
    assert.equal(ui.nodes().find(node=>node.type==='select').props.value, 'club-b');
    assert.equal(ui.timers.size, 0);
  } finally { ui.close(); }
});

test('a new date range cancels a quiet refresh and losing access clears the previous report', async () => {
  const ui = fixture(checkedIn());
  try {
    ui.tick();
    ui.button('30 days').props.onClick(); ui.render();
    assert.ok(ui.calls[0].options.signal.aborted);
    ui.calls[1].resolve({analytics:data('30d')}); await ui.settle();
    ui.calls[0].resolve({analytics:checkedIn()}); await ui.settle();
    assert.equal(ui.button('30 days').props['aria-pressed'], true);
    assert.equal(ui.timers.size, 0);
    ui.focus();
    ui.calls[2].reject(new DashboardDataRequestError(403)); await ui.settle();
    assert.match(ui.html(), /Unable to load results/);
    assert.doesNotMatch(ui.html(), /Working-alert subscribers/);
  } finally { ui.close(); }
});

test('a minute refresh uses the selected date range and keeps the club, channel and open request dialog', async () => {
  const ui = fixture(checkedIn());
  try {
    const month = data('30d');
    month.activeShift = checkedIn().activeShift;
    ui.button('30 days').props.onClick(); ui.render();
    ui.calls[0].resolve({analytics:month}); await ui.settle();
    ui.nodes().find(node=>node.type==='select').props.onChange({target:{value:'club-b'}});
    ui.button('VIP').props.onClick(); ui.render();
    ui.nodes().find(node=>node.props?.label==='VIP requests' && node.props.onView).props.onView(false);
    ui.render();
    const before = ui.html();
    const dialog = ui.nodes().find(node=>node.props?.window).props.window;
    ui.tick(); ui.render();
    assert.equal(ui.calls[1].url, '/api/dancer/analytics?period=30d');
    assert.equal(ui.html(), before);
    const latest = structuredClone(month);
    latest.performance.clubs[1].current.vipRequests = 56;
    ui.calls[1].resolve({analytics:latest}); await ui.settle();
    assert.match(ui.html(), />56</);
    assert.equal(ui.nodes().find(node=>node.type==='select').props.value, 'club-b');
    assert.equal(ui.button('VIP').props['aria-pressed'], true);
    assert.equal(ui.nodes().find(node=>node.props?.window).props.window, dialog);
  } finally { ui.close(); }
});

test('cached or malformed video totals refresh instead of displaying invented numbers',async()=>{
  for(const metric of [undefined,null,{}, {value:-1,previous:0},{value:NaN,previous:0},{value:0,previous:-1}]) {
    const initial=data('7d');initial.videoViews=metric;
    const ui=fixture(initial);
    assert.equal(ui.calls.length,1);assert.equal(ui.calls[0].url,'/api/dancer/analytics?period=auto');
    assert.match(ui.html(),/Loading results/);assert.doesNotMatch(ui.html(),/>Video views</);
    ui.calls[0].resolve({analytics:data('7d')});await ui.settle();
    assert.equal(ui.nodes().find(node=>node.props?.label==='Video views').props.metric.value,0);ui.close();
  }
});

test('headlines promote verified entries and returning requesters without duplicating followers',()=>{
  const ui=fixture();
  const headline=ui.nodes().find(node=>node.props?.['aria-label']==='Your results: Last 7 days');
  assert.deepEqual(Array.from(headline.props.children,node=>node.props.label),['Table requests','VIP requests','Returning VIP requesters','Verified entries']);
  assert.equal((ui.html().match(/>New followers<\/span>/g)||[]).length,1);
  ui.nodes().find(node=>node.type==='select').props.onChange({target:{value:'club-b'}});ui.render();
  const scoped=ui.nodes().find(node=>node.props?.['aria-label']==='Your results: Last 7 days');
  assert.equal(scoped.props.children[3].props.metric.value,0);ui.close();
  const compact=fixture(data('7d'),{compact:true});assert.match(compact.html(),/Verified entries/);assert.doesNotMatch(compact.html(),/New followers|Repeat VIPs/);compact.close();
});

test('check-in summary follows club selection and short shifts show early data instead of inflated hourly rates',()=>{
  const initial=data('7d');const roster={checkIns:4,dancerCheckouts:2,recordedHours:6,bothRosterHours:3,checkoutEligibleDays:2,dancerCheckoutDays:1,activeDays:1};
  initial.performance.roster=roster;initial.performance.clubs[0].roster={...roster,checkoutEligibleDays:0,dancerCheckoutDays:0};
  initial.performance.shifts[0].hours=0.5;initial.performance.shifts[0].requests=20;
  const ui=fixture(initial);assert.match(ui.html(),/Checkout accuracy<\/dt><dd>50%/);
  assert.match(ui.html(),/4 check-ins · 6\.0 recorded hours/);
  assert.match(ui.html(),/Req\/hr<\/dt><dd>Early data/);assert.doesNotMatch(ui.html(),/<dd>40\.0<\/dd>/);
  ui.nodes().find(node=>node.type==='select').props.onChange({target:{value:'club-a'}});ui.render();
  assert.match(ui.html(),/Checkout accuracy<\/dt><dd>—/);assert.match(ui.html(),/after an eligible visit ends/);ui.close();
});

test('four growth cards use two equal columns on mobile and four on desktop',()=>{
  const css=readFileSync(new URL('../app/dashboard/dancer-results.css',import.meta.url),'utf8');
  assert.match(css,/\.dancer-analytics-metrics \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); gap: 8px; \}/);
  const desktop=css.slice(css.indexOf('@media (min-width: 860px)'),css.indexOf('@media (max-width: 400px)'));
  assert.match(desktop,/\.dancer-analytics-metrics \{ grid-template-columns: repeat\(4, minmax\(0, 1fr\)\); \}/);
  assert.doesNotMatch(css,/\.dancer-results-growth[^{}]*\{[^}]*grid-(?:column|template-columns)/);
});

test('club filtering updates request cards and recorded shifts while audience remains explicitly global',()=>{
  const ui=fixture();assert.match(ui.html(),/<strong>10<\/strong>/);
  assert.match(ui.html(),/class="dancer-results-club-name" aria-hidden="true">All clubs<\/span>/);
  ui.nodes().find(node=>node.type==='select').props.onChange({target:{value:'club-a'}});ui.render();
  const html=ui.html();assert.match(html,/<strong>3<\/strong>/);assert.doesNotMatch(html,/7 requests/);
  assert.match(html,/class="dancer-results-club-name" aria-hidden="true">Club A<\/span>/);
  assert.match(html,/Working-alert subscribers<\/dt><dd>12/);assert.match(html,/Current totals across all clubs/);
  assert.match(html,/VIP followers<\/dt><dd>8/);assert.match(html,/VIP followers at Club A<\/dt><dd>6/);
  assert.doesNotMatch(html,/Including active VIPs|VIP alert subscribers/);
  ui.button('VIP').props.onClick();ui.render();assert.match(ui.html(),/Confirmed<\/dt><dd>2/);
  ui.button('Public site').props.onClick();ui.render();assert.match(ui.html(),/Club entries attributed to you<\/dt><dd>1/);
  assert.equal(ui.calls.length,0);ui.close();
});

test('period changes hide stale results, abort older reads and retain the selected club',async()=>{
  const ui=fixture();ui.nodes().find(node=>node.type==='select').props.onChange({target:{value:'club-b'}});ui.render();
  const periodButton=value=>ui.button(`${value} days`);
  periodButton('30').props.onClick();ui.render();assert.equal(ui.calls.length,1);assert.match(ui.html(),/Loading results/);assert.doesNotMatch(ui.html(),/7 requests/);
  periodButton('7').props.onClick();ui.render();assert.equal(ui.calls[0].options.signal.aborted,true);
  ui.calls[0].resolve({analytics:data('30d')});await ui.settle();
  assert.equal(ui.nodes().find(node=>node.type==='select').props.value,'club-b');assert.match(ui.html(),/<dd>7<\/dd>/);
  periodButton('30').props.onClick();ui.render();ui.calls[1].reject(new Error('No access'));await ui.settle();
  assert.match(ui.html(),/Unable to load results/);assert.doesNotMatch(ui.html(),/Working-alert subscribers/);
  ui.button('Try again').props.onClick();ui.render();ui.calls[2].resolve({analytics:data('30d')});await ui.settle();
  assert.equal(ui.nodes().find(node=>node.type==='select').props.value,'club-b');assert.match(ui.html(),/Working-alert subscribers/);ui.close();
});

test('older cached audience-only payloads refresh instead of inventing missing request counts',()=>{
  const initial=data('7d');delete initial.performance;const ui=fixture(initial);
  assert.equal(ui.calls.length,1);assert.match(ui.html(),/Loading results/);assert.doesNotMatch(ui.html(),/Table requests/);ui.close();
});

test('cached alert-only totals refresh instead of being mislabeled as VIP followers',()=>{
  const initial=data('7d');delete initial.performance.vipFollowers;
  const ui=fixture(initial);
  assert.equal(ui.calls.length,1);assert.match(ui.html(),/Loading results/);
  assert.doesNotMatch(ui.html(),/VIP followers/);ui.close();
});

for (const compact of [false, true]) test(`independent ${compact ? 'overview' : 'Results'} reports handle initial failure and retry without sign-in or fake counts`, async () => {
  const ui = fixture(null, { compact });
  try {
    assert.equal(ui.calls.length, 1);
    assert.equal(ui.calls[0].url, '/api/dancer/analytics?period=auto');
    assert.match(ui.html(), compact ? /Loading activity/ : /Loading results/);
    ui.calls[0].reject(new Error('Invalid dancer analytics window'));
    await ui.settle();
    assert.match(ui.html(), /Unable to load results/);
    assert.doesNotMatch(ui.html(), /Sign in|Table requests|>0</);
    ui.button('Try again').props.onClick(); ui.render();
    assert.equal(ui.calls.length, 2);
    ui.calls[1].resolve({ analytics: data('7d') });
    await ui.settle();
    assert.match(ui.html(), /Table requests/);
    assert.doesNotMatch(ui.html(), /Unable to load results|Loading activity|Loading results/);
  } finally { ui.close(); }
});

test('Tonight loads its own results, updates headings and hides prior-period comparisons',async()=>{
  const ui=fixture();
  const group=ui.nodes().find(node=>node.props?.['aria-label']==='Analytics period');
  assert.deepEqual(Array.from(group.props.children,button=>button.props.children),['Tonight','7 days','30 days','All time']);
  ui.button('Tonight').props.onClick();ui.render();
  assert.equal(ui.calls[0].url,'/api/dancer/analytics?period=tonight');
  assert.equal(ui.button('Tonight').props['aria-pressed'],true);
  assert.match(ui.html(),/Loading results/);
  assert.doesNotMatch(ui.html(),/Table requests/);
  const tonight=data('tonight');tonight.performance.current=counts(2);tonight.videoViews={value:17,previous:null};
  ui.calls[0].resolve({analytics:tonight});await ui.settle();
  const html=ui.html();
  assert.match(html,/Your results: Tonight/);
  assert.match(html,/UTC · so far/);
  assert.doesNotMatch(html,/All clubs · Tonight/);
  assert.equal(ui.nodes().find(node=>node.props?.label==='Video views').props.metric.value,17);
  assert.doesNotMatch(html,/Last 7 days|Last 30 days|vs prior|No change/);
  ui.button('7 days').props.onClick();ui.render();
  assert.match(ui.html(),/Last 7 days/);assert.equal(ui.calls.length,1);ui.close();
});

test('All time keeps the club selection, uses its own dates and never shows a prior-period comparison',async()=>{
  const ui=fixture();ui.nodes().find(node=>node.type==='select').props.onChange({target:{value:'club-a'}});ui.render();
  ui.button('All time').props.onClick();ui.render();
  assert.equal(ui.calls[0].url,'/api/dancer/analytics?period=all');
  const all=data('all');all.periodStart=all.profileCreatedAt;
  all.videoViews={value:4200,previous:null};
  ui.calls[0].resolve({analytics:all});await ui.settle();
  assert.equal(ui.nodes().find(node=>node.type==='select').props.value,'club-a');
  assert.match(ui.html(),/Aug 1, 2026/);assert.match(ui.html(),/Your results: All time/);
  assert.equal(ui.nodes().find(node=>node.props?.label==='Video views').props.metric.value,4200);
  assert.doesNotMatch(ui.html(),/vs prior|No change|Last 7 days/);ui.close();
});

test('shift rows show per-hour comparisons, mark partial recording and avoid rates for tiny durations',()=>{
  const initial=data('7d');initial.performance.shifts[1].hours=0;
  const ui=fixture(initial),html=ui.html();
  assert.match(html,/Partial recording/);assert.match(html,/Req\/hr<\/dt><dd>1.0/);
  assert.match(html,/Req\/hr<\/dt><dd>Early data/);assert.doesNotMatch(html,/Infinity|NaN/);ui.close();
});

test('top content replaces upload identifiers with readable labels and keeps captions',()=>{
  const initial=data('7d');
  const id='ad712bcd-0b7b-42a6-bb60-1f475effeefd';
  initial.topContent=[id, id+'.mp4', 'Friday night'].map((label,i)=>({
    id:String(i),kind:'video',label,thumbnailUrl:null,likes:2,views:11,
  }));
  const ui=fixture(initial);
  assert.match(ui.html(),/Video 1.*Video 2.*Friday night/);
  assert.doesNotMatch(ui.html(),/ad712bcd/);
  ui.close();
});

test('top content expands progressively and resets on a range change',()=>{
  const initial=data('7d');initial.topContent=Array.from({length:6},(_,i)=>({id:`photo-${i}`,kind:'photo',label:`Content ${i+1}`,thumbnailUrl:null,likes:10-i,views:null}));
  const ui=fixture(initial);assert.match(ui.html(),/Content 3/);assert.doesNotMatch(ui.html(),/Content 4/);
  ui.button('Show more content').props.onClick();ui.render();assert.match(ui.html(),/Content 6/);
  assert.equal(ui.button('Show more content'),undefined);
  ui.button('30 days').props.onClick();ui.render();ui.button('7 days').props.onClick();ui.render();
  assert.doesNotMatch(ui.html(),/Content 4/);assert.ok(ui.button('Show more content'));ui.close();
});

test('chart switches between recorded metrics, with accessible numbers for empty and single-point series',()=>{
  const ui=fixture();
  const chart=ui.nodes().find(node=>node.props?.onMetricChange);
  chart.props.onMetricChange('requests');ui.render();assert.match(ui.html(),/Requests trend across all clubs: 10 total/);
  chart.props.onMetricChange('followers');ui.render();assert.match(ui.html(),/Followers trend across all clubs: 2 total/);
  assert.match(ui.html(),/View chart numbers/);assert.doesNotMatch(ui.html(),/NaN|Infinity/);ui.close();
  const initial=data('7d');initial.trend[0].views=0;
  const zero=fixture(initial);assert.match(zero.html(),/Views trend across all clubs: 0 total, peak 0/);zero.close();
});

const checkedIn = () => {
  const result=data('shift');
  result.activeShift={id:'live-shift',venueId:'club-a',venueName:'Club A',startedAt:'2026-10-11T23:30:00Z',expiresAt:'2026-10-12T05:30:00Z'};
  result.periodStart=result.activeShift.startedAt;
  result.performance.current=counts(3);
  result.performance.clubs=result.performance.clubs.slice(0,1);
  result.performance.shifts=result.performance.shifts.slice(0,1);
  return result;
};

test('request cards open owned details with the selected snapshot, club and pending filter',()=>{
  const initial=checkedIn();initial.performance.clubs[0].current.tablePending=2;
  const ui=fixture(initial);
  const table=ui.nodes().find(node=>node.props?.label==='Table requests'&&node.props?.onView);
  assert.equal(table.props.pendingCount,2);
  assert.match(ui.html(),/View 2 pending table requests/);
  table.props.onView(true);ui.render();
  let dialog=ui.nodes().find(node=>node.props?.window);
  assert.deepEqual(JSON.parse(JSON.stringify(dialog.props.window)),{channel:'internal',pending:true,since:initial.periodStart,until:initial.periodEnd,venueId:'club-a',label:'This shift so far · Club A'});
  dialog.props.onClose();ui.render();assert.equal(ui.nodes().some(node=>node.props?.window),false);
  ui.nodes().find(node=>node.props?.label==='VIP requests'&&node.props?.onView).props.onView(false);ui.render();
  dialog=ui.nodes().find(node=>node.props?.window);assert.equal(dialog.props.window.channel,'vip');assert.equal(dialog.props.window.pending,false);
  ui.close();
  const all=fixture();all.nodes().find(node=>node.type==='select').props.onChange({target:{value:'club-b'}});all.render();
  all.nodes().find(node=>node.props?.label==='Table requests'&&node.props?.onView).props.onView(false);all.render();
  assert.equal(all.nodes().find(node=>node.props?.window).props.window.venueId,'club-b');all.close();
});

test('shift caption appears once, pending is actionable and count buttons do not contain info controls',()=>{
  const initial=checkedIn();initial.performance.clubs[0].current.vipPending=1;
  const ui=fixture(initial),html=ui.html();
  assert.equal(html.match(/Checked in /g)?.length,1);
  assert.match(html,/View 1 pending vip requests/);
  const card=ui.nodes().find(node=>node.props?.label==='VIP requests'&&node.props?.onView);
  const element=card.type(card.props),children=element.props.children.flat(Infinity).filter(Boolean);
  assert.equal(children.filter(node=>node.type==='button').length,2);
  assert.equal(children.filter(node=>node.type==='button').some(node=>[node.props.children].flat(Infinity).some(child=>child?.type==='details'||child?.type==='button')),false);
  assert.ok(children.some(node=>typeof node.type==='function'&&node.props.label==='VIP requests'));ui.close();
});

test('checked-in dashboards default to actual shift dates and the current club',()=>{
  const ui=fixture(checkedIn());
  assert.equal(ui.calls.length,0);
  assert.equal(ui.button('This shift').props['aria-pressed'],true);
  assert.equal(ui.button('Tonight'),undefined);
  const club=ui.nodes().find(node=>node.type==='select');
  assert.equal(club.props.value,'club-a');assert.equal(club.props.disabled,true);
  assert.match(ui.html(),/class="dancer-results-club-name" aria-hidden="true">Club A<\/span>/);
  assert.match(ui.html(),/Checked in /);assert.doesNotMatch(ui.html(),/This shift so far/);
  assert.doesNotMatch(ui.html(),/vs prior|No change/);ui.close();
  const compact=fixture(checkedIn(),{compact:true});
  assert.match(compact.html(),/Your shift/);assert.match(compact.html(),/<p>Club A<\/p>/);
  assert.match(compact.html(),/<dd>3<\/dd>/);compact.close();
});

test('overnight shift summary pairs the local check-in with recorded time, keeping tap counts in details', () => {
  const initial = checkedIn();
  initial.timezone = 'America/Los_Angeles';
  initial.periodStart = initial.activeShift.startedAt = '2026-12-15T05:57:00Z';
  initial.periodEnd = '2026-12-15T09:28:00Z';
  initial.activeShift.expiresAt = '2026-12-15T11:57:00Z';
  const club = initial.performance.clubs[0];
  club.roster = {checkIns:0,dancerCheckouts:0,recordedHours:3.516,bothRosterHours:0,checkoutEligibleDays:0,dancerCheckoutDays:0,activeDays:0};
  const ui = fixture(initial);
  const summary = renderToStaticMarkup(ui.nodes().find(node => node.props?.className === 'dancer-results-summary'));
  assert.match(summary, /Checked in .*Dec 14, 2026 · 9:57 PM PST/);
  assert.match(summary, /3\.5 hours so far/);
  assert.doesNotMatch(summary, /check-ins|Since check-in|recorded hours/);
  assert.match(ui.html(), /Check-ins<\/dt><dd>0<\/dd>/);
  ui.close();
  club.current = counts();
  club.external = {claims:0,admissions:0};
  const compact = fixture(initial, {compact:true});
  assert.match(compact.html(), /3\.5 hours so far/);
  assert.doesNotMatch(compact.html(), /0 check-ins/);
  compact.close();
});

test('shift summary uses the start timezone across a clock change and readable units for short shifts', () => {
  const initial = checkedIn();
  initial.timezone = 'America/Los_Angeles';
  initial.periodStart = initial.activeShift.startedAt = '2026-11-01T08:59:30Z';
  initial.periodEnd = '2026-11-01T09:59:30Z';
  initial.activeShift.expiresAt = '2026-11-01T14:59:30Z';
  for (const [hours, label] of [[1, '1 hour so far'], [0.5, '30 minutes so far'], [1/60, '1 minute so far'], [0.01, 'Less than a minute so far']]) {
    initial.performance.clubs[0].roster = {checkIns:1,dancerCheckouts:0,recordedHours:hours,bothRosterHours:0,checkoutEligibleDays:0,dancerCheckoutDays:0,activeDays:1};
    const ui = fixture(initial);
    assert.match(ui.html(), /Nov 1, 2026 · 1:59 AM PDT/);
    assert.ok(ui.html().includes(label), label);
    ui.close();
  }
});

test('Results opens and reopens on This shift while fresh analytics are pending', async () => {
  const ui = fixture(null, { presenceKey: 'live-shift', refreshKey: 1 });
  try {
    for (const refreshKey of [1, 2]) {
      if (refreshKey === 2) {
        ui.setProps({ active: false });
        ui.setProps({ active: true, refreshKey });
      }
      assert.equal(ui.calls.length, refreshKey);
      assert.equal(ui.calls.at(-1).url, '/api/dancer/analytics?period=auto');
      assert.match(ui.html(), /Loading results/);
      assert.equal(ui.button('7 days').props['aria-pressed'], false);
      assert.equal(ui.button('This shift').props['aria-pressed'], true);
      assert.equal(ui.nodes().find(node => node.type === 'select').props.disabled, true);
      ui.calls.at(-1).resolve({ analytics: checkedIn() });
      await ui.settle();
      assert.equal(ui.button('This shift').props['aria-pressed'], true);
      assert.match(ui.html(), /Checked in /);
    }
    ui.button('7 days').props.onClick(); ui.render();
    assert.equal(ui.button('7 days').props['aria-pressed'], true);
    assert.equal(ui.calls.at(-1).url, '/api/dancer/analytics?period=7d');
  } finally { ui.close(); }
});

test('Results does not guess a range before check-in is known and follows changes while loading', async () => {
  const ui = fixture(null);
  try {
    assert.match(ui.html(), /Loading results/);
    assert.doesNotMatch(ui.html(), /aria-pressed="true"/);
    ui.setProps({ presenceKey: 'live-shift' });
    assert.equal(ui.button('This shift').props['aria-pressed'], true);
    ui.setProps({ presenceKey: 'off' });
    assert.ok(ui.button('Tonight'));
    assert.equal(ui.button('7 days').props['aria-pressed'], true);
    ui.calls.at(-1).resolve({ analytics: data('7d') });
    await ui.settle();
    assert.equal(ui.button('7 days').props['aria-pressed'], true);
  } finally { ui.close(); }
});

test('ending a shift fetches fresh seven-day activity instead of reusing the opening snapshot',async()=>{
  const ui=fixture(data('7d'),{compact:true});
  ui.setProps({presenceKey:'live-shift'});
  assert.equal(ui.calls[0].url,'/api/dancer/analytics?period=auto');
  ui.calls[0].resolve({analytics:checkedIn()});await ui.settle();
  assert.match(ui.html(),/Your shift/);
  ui.setProps({presenceKey:'off'});
  assert.equal(ui.calls[1].url,'/api/dancer/analytics?period=auto');
  assert.doesNotMatch(ui.html(),/<dd>3<\/dd>/);
  const latest=data('7d');latest.performance.current=counts(18);
  ui.calls[1].resolve({analytics:latest});await ui.settle();
  assert.match(ui.html(),/Last 7 days · all clubs/);assert.match(ui.html(),/<dd>18<\/dd>/);ui.close();
});

test('manual ranges remain selectable while checked in and shift expiry returns seven days',async()=>{
  const ui=fixture(checkedIn());
  ui.button('30 days').props.onClick();ui.render();
  assert.ok(ui.button('This shift'));
  const month=data('30d');month.activeShift=checkedIn().activeShift;
  ui.calls[0].resolve({analytics:month});await ui.settle();
  assert.equal(ui.nodes().find(node=>node.type==='select').props.disabled,false);
  ui.button('This shift').props.onClick();ui.render();
  ui.setProps({presenceKey:'off'});
  ui.calls.at(-1).resolve({analytics:data('7d')});await ui.settle();
  assert.equal(ui.button('7 days').props['aria-pressed'],true);
  assert.ok(ui.button('Tonight'));assert.doesNotMatch(ui.html(),/This shift so far/);ui.close();
});

test('incorrect period responses never display under a new selection',async()=>{
  const ui=fixture();ui.button('All time').props.onClick();ui.render();
  ui.calls[0].resolve({analytics:data('7d')});await ui.settle();
  assert.match(ui.html(),/Unable to load results/);assert.doesNotMatch(ui.html(),/Oct 5, 2026/);ui.close();
});


test('compact sticky controls keep date details outside the pinned box and collapse same-day ranges',async()=>{
  const ui=fixture();ui.button('Tonight').props.onClick();ui.render();
  const tonight=data('tonight');tonight.timezone='America/Los_Angeles';
  tonight.periodStart='2026-10-17T07:01:00Z';tonight.periodEnd='2026-10-18T03:00:00Z';
  ui.calls[0].resolve({analytics:tonight});await ui.settle();
  const toolbar=ui.nodes().find(node=>node.props?.className==='dancer-analytics-toolbar');
  assert.equal(ui.nodes(toolbar).filter(node=>node.type==='button').length,4);
  assert.equal(ui.nodes(toolbar).find(node=>node.type==='select').props['aria-label'],'Club for requests and shifts');
  assert.equal(ui.nodes(toolbar).find(node=>node.props?.className==='dancer-results-range'),undefined);
  const range=()=>renderToStaticMarkup(ui.nodes().find(node=>node.props?.className==='dancer-results-range'));
  assert.equal(range().match(/Oct 17, 2026/g)?.length,1);
  assert.match(range(),/PDT · so far/);assert.doesNotMatch(range(),/ – /);
  ui.button('30 days').props.onClick();ui.render();
  const month=data('30d');month.timezone='America/Los_Angeles';
  month.periodStart='2026-10-17T07:01:00Z';month.periodEnd='2026-11-16T09:00:00Z';
  ui.calls[1].resolve({analytics:month});await ui.settle();
  assert.match(range(),/Oct 17, 2026 – Nov 16, 2026/);assert.match(range(),/>PST</);
  assert.doesNotMatch(range(),/so far/);ui.close();
});

const pendingSummary = {table:2,vip:1,tableSince:'2026-11-11T07:00:00Z',vipSince:'1970-01-01T00:00:00Z',until:'2026-11-11T13:00:00Z'};
test('Overview separates read-only requests, labels their windows and opens pending lists across clubs',async()=>{
  const ui=fixture(null,{},'DancerRequestAttention');
  assert.equal(ui.calls[0].url,'/api/dancer/requests?summary=pending');
  assert.equal(ui.calls[0].options.expectedRole,'dancer');
  ui.calls[0].resolve({summary:pendingSummary});await ui.settle();
  assert.match(ui.html(),/Requests to view/); assert.doesNotMatch(ui.html(), /Needs attention/);
  assert.match(ui.html(), /Last 6 hours/); assert.match(ui.html(), /All time/);
  const box=ui.nodes().find(node=>node.props?.className==='dancer-request-attention');
  const buttons=ui.nodes(box).filter(node=>node.type==='button');
  assert.equal(buttons.length,2);
  assert.match(ui.html(),/2 pending table requests/);assert.match(ui.html(),/1 pending VIP request/);
  for(const [index,channel] of ['internal','vip'].entries()) {
    buttons[index].props.onClick();ui.render();
    const dialog=ui.nodes().find(node=>node.props?.window);
    const table=channel==='internal';
    assert.deepEqual(JSON.parse(JSON.stringify(dialog.props.window)),{channel,pending:true,since:table?pendingSummary.tableSince:pendingSummary.vipSince,until:pendingSummary.until,label:table?'Last 6 hours · All clubs':'All time · All clubs'});
    dialog.props.onClose();ui.render();assert.equal(ui.nodes().some(node=>node.props?.window),false);
  }
  ui.close();
});

test('the alert appears on arrival, drops resolved rows, and recovers after a failed refresh',async()=>{
  const ui=fixture(null,{},'DancerRequestAttention');
  const resolve=async(table,vip)=>{ui.calls.at(-1).resolve({summary:{...pendingSummary,table,vip}});await ui.settle();};
  await resolve(0,0);assert.equal(ui.html(),'');
  ui.tick();await resolve(1,0);assert.match(ui.html(),/1 pending table request/);assert.doesNotMatch(ui.html(),/VIP/);
  ui.visibility('hidden');ui.tick();assert.equal(ui.calls.length,2);
  ui.visibility('visible');await resolve(0,2);assert.match(ui.html(),/2 pending VIP requests/);assert.doesNotMatch(ui.html(),/pending table/);
  ui.focus();ui.calls.at(-1).reject(Error('offline'));await ui.settle();
  assert.match(ui.html(),/temporarily unavailable/);assert.doesNotMatch(ui.html(),/Needs attention/);
  ui.tick();await resolve(0,0);assert.equal(ui.html(),'');ui.close();
  assert.equal(ui.timers.size,0);
});

test('Results keeps the four primary metrics visible and secondary reports in native closed disclosures',()=>{
  const ui=fixture();
  const details=ui.nodes().filter(node=>node.type==='details'&&node.props.className?.includes('dancer-results-disclosure'));
  assert.equal(details.length,4);
  assert.deepEqual(details.map(node=>node.props['aria-labelledby']),['dancer-request-details-heading','dancer-check-in-activity-heading','dancer-shift-results-heading','dancer-audience-heading']);
  for(const detail of details) {
    assert.equal(detail.props.open,undefined);
    assert.equal(detail.props.children[0].type,'summary');
    assert.equal(detail.props.children[0].props.children.props.id,detail.props['aria-labelledby']);
  }
  const headline=ui.nodes().find(node=>node.props?.className==='dancer-analytics-metrics');
  assert.equal(headline.props.children.length,4);
  assert.ok(details.every(detail=>!ui.nodes(detail).includes(headline)));ui.close();
});

test('Dancer tasks come before a separate requests heading with independent counts',async()=>{
  const counts=[];
  const ui=fixture(null,{mediaActions:'Replace your photo',onCount:n=>counts.push(n)},'DancerRequestAttention');
  ui.calls[0].resolve({summary:pendingSummary});await ui.settle();
  const html=ui.html();
  assert.equal((html.match(/Needs attention/g)||[]).length,1);
  assert.ok(html.indexOf('pending VIP request')>html.indexOf('Replace your photo'));
  assert.equal((html.match(/Requests to view/g)||[]).length,1);
  assert.deepEqual(counts,[3]);
  ui.tick();ui.calls.at(-1).resolve({summary:{...pendingSummary,table:0,vip:0}});await ui.settle();
  assert.deepEqual(counts,[3,0]);
  assert.match(ui.html(),/Replace your photo/);
  assert.doesNotMatch(ui.html(),/pending VIP request/);
  ui.setProps({mediaActions:null});
  assert.equal(ui.html(),'');
  ui.close();
});

test('manual refresh keeps the selected report on a network failure, then updates it on retry', async () => {
  const ui = fixture();
  try {
    const refresh = () => ui.nodes().find(node => node.props?.label === 'Refresh results');
    assert.match(ui.html(), /Updated /);
    refresh().props.onClick();
    ui.render();
    assert.equal(refresh().props.busy, true);
    ui.focus();
    assert.equal(ui.calls.length, 1);
    ui.calls[0].reject(new Error('offline'));
    await ui.settle();
    assert.match(ui.html(), /Showing your last results/);
    assert.match(ui.html(), /<strong>10<\/strong>/);
    assert.equal(refresh().props.busy, false);
    refresh().props.onClick();
    const next = data('7d');
    next.performance.current.tableRequests = 42;
    ui.calls[1].resolve({analytics:next});
    await ui.settle();
    assert.doesNotMatch(ui.html(), /Showing your last results/);
    assert.match(ui.html(), /<strong>42<\/strong>/);
  } finally { ui.close(); }
});

test('empty reports keep the audience and shift disclosures without a wall of zero totals', () => {
  const report = data('7d');
  report.performance.current = counts();
  report.performance.external = {claims:0, admissions:0};
  const ui = fixture(report);
  assert.match(ui.html(), /No requests or verified entries/);
  assert.doesNotMatch(ui.html(), /View requests|Request details|Content activity will appear here/);
  assert.match(ui.html(), /Results by shift/);
  assert.match(ui.html(), /Across all clubs/);
  ui.close();
});
