import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const jsx = (type, props) => ({ type, props });
const nodes = node => node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).flatMap(nodes)] : [];
const copy = node => typeof node === 'string' ? node : Array.isArray(node) ? node.map(copy).join(' ') : node && typeof node === 'object' ? copy(node.props?.children) : '';
function panel(profile, deals = [], role = "owner", hash = "#venue-publication", welcome = false) {
  const exports = {};
  let stateIndex = 0;
  const deps = {
    '../components/dashboard-help-scope': { useDashboardHelpArea() {}, DashboardHelpArea: 'HelpArea' },
    './VenueContactsSection': { default: 'VenueContactsSection' },
    './VenueWebsiteGrid': { default: 'VenueWebsiteGrid' },
    './useVenueAnalytics': { useVenueAnalytics: () => ({ analytics: null, status: '' }) },
    './useVenueOperations': { useVenueOperations: () => ({ operations: {}, error: null }) },
    './useVenueApprovalCompletion': { useVenueApprovalCompletion() {} },
    '@/src/lib/dancr/venue-dashboard-demo': { isVenueDashboardDemo: () => false },
    '@/src/lib/dancr/club-deal-presets': { CLUB_DEAL_OFFER_PRESETS: [{ key:'free_admission',title:'Free admission' }] },
    './DashboardShared': { formatVenueReviewHours: () => '24 hours', DashboardSection: 'DashboardSection' },
  };
  vm.runInNewContext(ts.transpileModule(readFileSync('app/dashboard/VenueDashboardPanels.tsx','utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, Date, window:{location:{hash}}, require(name) {
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
    if (name === 'react') return { useState: initial => [stateIndex++ === 2 && welcome ? profile.id : typeof initial === 'function' ? initial() : initial, () => {}], useEffect() {}, useRef: value => ({ current:value }) };
    if (name === 'next/dynamic') return { default: loader => loader.toString().match(/\.\/(\w+)/)[1] };
    return deps[name] || new Proxy({}, { get: () => 'Stub' });
  }});
  const tree = exports.VenuePanel({ profile, venueDeals: deals, dealRequests: [], initialAffiliations: [], workingNow: [],
    venueAccess: { role, permissions: ['view_team','view_roster','request_nfc_support',...(role === 'staff' ? [] : ['manage_profile','manage_roster','view_nfc',...(role==='owner'?['manage_team']:[])])] }, supportThreads: [],
    analyticsPeriod:'tonight', isRefreshing:false, refreshedAt:'2026-10-30' });
  return { tree, nodes:nodes(tree), text:copy(tree) };
}
const club = { id:'club', name:'Test Club', slug:'test-club', city:'Las Vegas', isActive:false, pageReviewStatus:'admin_draft' };
test('a new club sees preparation status without tasks owned by MyDancr or an optional completion count', () => {
  const p=panel(club);
  assert.match(p.text, /MyDancr is preparing your club page/);
  assert.doesNotMatch(p.text, /Activate a Club Deal|Club setup|Add your team|\d\/\d ready/);
  assert.equal(p.nodes.some(n=>n.props?.['aria-label']==='Club maintenance'),false);
});
test('a review-ready club gets one approval package with correction controls collapsed', () => {
  const p=panel({...club,pageReviewStatus:'venue_review'});
  assert.match(p.text,/Review your club page & deal/);
  assert.equal(p.nodes.filter(n=>n.type==='button' && copy(n)==='Approve & make live').length,1);
  const packageNode=p.nodes.find(n=>n.props?.className==='venue-review-package');
  assert.equal(packageNode.type,'details'); assert.equal(packageNode.props.open,true);
  const changes=p.nodes.find(n=>n.props?.className==='venue-review-request');
  assert.equal(changes.type,'details'); assert.equal(changes.props.open,undefined);
});
for (const active of [true,false]) test(`${active?'live':'hidden'} approved club gets maintenance without repeating onboarding`, () => {
  // Open Club for this component render, without a browser journey.
  const p=panel({...club,isActive:active,pageReviewStatus:'published',publishedAt:'2026-10-26'},[{isActive:true,dealTitle:'Free admission'}]);
  assert.match(p.text, active ? /Club page live/ : /Club page hidden/);
  assert.doesNotMatch(p.text,/PRIVATE DRAFT|Activate a Club Deal|Club setup/);
  assert.equal(p.nodes.some(n=>n.props?.['aria-label']==='Club maintenance'),false);
  assert.ok(p.nodes.some(n=>n.props?.id==='venue-tools' && n.type==='DashboardSection'));
  assert.ok(p.nodes.some(n=>n.props?.href==='#venue-support'));
  if (active) assert.match(p.text,/View club page/);
  assert.equal(p.nodes.find(n=>n.props?.className==='venue-review-package').props.open,undefined);
  if (!active) assert.match(p.text,/approval is saved/);
});

test('Club keeps both previews together between the open publication card and independent management cards', () => {
  const p = panel({...club, isActive:true, pageReviewStatus:'published'}, [{isActive:true}]);
  const workspace = p.nodes.find(n => n.props?.id === 'venue-workspace-venue');
  const cards = nodes(workspace).filter(n => n.type === 'VenueContactsSection' || n.type === 'DashboardSection'
    || ['venue-publication', 'venue-page-previews'].includes(n.props?.id));
  assert.deepEqual(cards.map(n => n.props.id ?? n.type), [
    'venue-publication', 'venue-page-previews', 'VenueContactsSection', 'venue-team', 'venue-account', 'venue-tools',
  ]);
  const [publication, previews] = cards;
  assert.equal(publication.type, 'section');
  assert.equal(previews.type, 'details');
  assert.equal(previews.props.open, undefined);
  assert.ok(nodes(previews).some(n => n.type === 'summary' && n.props.id === previews.props['aria-labelledby']));
  assert.ok(nodes(publication).some(n => n.props?.id === 'venue-club-deals'));
  assert.ok(nodes(previews).some(n => n.props?.id === 'venue-internal-preview'));
  assert.equal(nodes(previews).find(n => n.type === 'VenueWebsiteGrid').props.slug, club.slug);
  for (const card of cards.slice(2)) {
    assert.ok(!nodes(publication).includes(card) && !nodes(previews).includes(card));
    assert.equal(card.props.accordionGroup, undefined);
    if (card.type === 'DashboardSection') assert.equal(card.props.toggleAffordance, 'chevron');
  }
});

function visibilityAction(confirm, receipt) {
  const source=readFileSync('app/admin/AdminClient.tsx','utf8');
  const ast=ts.createSourceFile('AdminClient.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  let fn; const visit=n=>{if(ts.isFunctionDeclaration(n)&&n.name?.text==='changeVenueVisibility')fn=n; ts.forEachChild(n,visit);}; visit(ast);
  const calls=[],states=[],exports={};
  vm.runInNewContext(ts.transpileModule(fn.getText(ast)+'\nexport {changeVenueVisibility};',{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText, {
    exports,confirmDashboardAction:async()=>confirm,asText:String,Error,beginVenueAction:()=>{calls.push('begin');return {controller:new AbortController()};},
    setBusyVenueId(){},setVenueStatus:(id,message)=>states.push(message),finishVenueAction(){},isCurrentVenueAction:()=>true,
    requestAdminJson:async(path,options)=>{calls.push(JSON.parse(options.body));return {venue:receipt};},
    venues:[{id:'club'}],onVenuesChange:rows=>calls.push(rows),
  });
  return {run:visible=>exports.changeVenueVisibility({id:'club',name:'Test Club'},visible),calls,states};
}
test('the final action requires loaded deal terms and the right permissions', () => {
  const ready = {...club,pageReviewStatus:'venue_review'};
  const button=p=>p.nodes.find(n=>n.type==='button' && copy(n)==='Approve & make live');
  assert.equal(button(panel(ready)).props.disabled,true);
  assert.equal(button(panel(ready,[{isActive:true}])).props.disabled,false);
  assert.equal(button(panel(ready,[{isActive:true}],'staff')),undefined);
});
test('the welcome shortcuts follow club permissions and only show after publication', () => {
  const published={...club,isActive:true,pageReviewStatus:'published'};
  const deals=[{isActive:true}];
  const section=role=>panel(published,deals,role,'#venue-publication',true).nodes.find(n=>n.props?.className==='club-welcome');
  const links=nodes(section('owner')).map(node=>node.props?.href);
  for (const link of ['/venues/test-club','#venue-team','#venue-approvals','#venue-nfc-tags','#venue-website-grid','/guides']) assert.ok(links.includes(link),link);
  assert.doesNotMatch(copy(section('manager')),/Invite your management team/);
  assert.doesNotMatch(panel(published,deals).text,/Your club is live!/);
});
test('canceling Hide club leaves the listing untouched', async () => {
  const f=visibilityAction(false); await f.run(false); assert.deepEqual(f.calls,[]);
});
for(const visible of [true,false]) test(`confirmed ${visible?'restore':'hide'} verifies its matching receipt`, async () => {
  const good=visibilityAction(true,{id:'club',is_active:visible,page_review_status:'published'}); await good.run(visible);
  assert.equal(good.calls[1].action,visible?'restore':'hide');assert.equal(good.calls.length,3);
  const bad=visibilityAction(true,{id:'other',is_active:visible,page_review_status:'published'}); await bad.run(visible);
  assert.equal(bad.calls.length,2);assert.match(bad.states.at(-1),/Could not confirm/);
});

test('Club contains contacts and one deal review inside the publication package', () => {
  const p=panel({...club,pageReviewStatus:'venue_review'});
  const publication=p.nodes.find(n=>n.props?.id==='venue-publication');
  assert.equal(nodes(publication).filter(n=>n.props?.id==='venue-club-deals').length,1);
  assert.equal(p.nodes.filter(n=>n.props?.id==='venue-club-deals').length,1);
  assert.equal(p.nodes.find(n=>n.props?.id==='venue-club-deals').props.open,true);
  const contacts=p.nodes.find(n=>n.type==='VenueContactsSection'); assert.equal(contacts.props.active,true);
  assert.equal(panel(club,[],'staff').nodes.some(n=>n.type==='VenueContactsSection'),false);
});

test('owners and managers can open Club contacts without a shortcut in Results', () => {
  for (const role of ['owner', 'manager']) {
    const results = panel(club, [], role, '#venue-overview');
    const tab = results.nodes.find(n => n.props?.id === 'venue-workspace-business');
    assert.equal(tab.props.hidden, false);
    assert.ok(nodes(tab).some(n => n.props?.id === 'venue-overview'));
    assert.equal(nodes(tab).some(n => n.props?.href === '#venue-customers'), false);
    const linked = panel(club, [], role, '#venue-customers');
    assert.equal(linked.nodes.find(n => n.type === 'VenueContactsSection').props.active, true);
    assert.equal(linked.nodes.find(n => n.props?.id === 'venue-workspace-tonight').props.hidden, true);
  }
});

test('review opens the private preview before club information and keeps approval after the package', () => {
 const p=panel({...club,pageReviewStatus:'venue_review'},[{id:'deal',isActive:true,dealTitle:'Free admission',dealTerms:'Adults only'}]);
 const publication=p.nodes.find(n=>n.props?.id==='venue-publication'), order=nodes(publication);
 const preview=order.find(n=>n.type==='a' && copy(n).includes('Preview customer experience'));
 assert.equal(preview.props.href,'/?city=Las%20Vegas&venue=test-club&venue_preview=1');
 assert.equal(preview.props.target,'_blank');
 assert.equal(order.filter(n=>n===preview).length,1);
 const information=order.find(n=>n.props?.className==='venue-review-package');
 const completion=order.find(n=>n.props?.className==='venue-review-completion');
 assert.ok(order.indexOf(preview)<order.indexOf(information));
 assert.ok(order.indexOf(completion)>order.indexOf(information));
 const deals=order.find(n=>typeof n.type==='function' && n.type.name==='VenueDealReadOnlyPanel');
 const dealTree=deals.type(deals.props), dealNodes=nodes(dealTree);
 assert.equal(dealNodes.find(n=>n.props?.className==='venue-contract-deal-terms').props.open,true);
 assert.equal(copy(dealNodes.find(n=>n.props?.className==='venue-contract-deal-state')),'Included');
 assert.equal(dealNodes.find(n=>n.props?.className==='venue-deal-request-center').props.hidden,true);
 assert.doesNotMatch(copy(dealTree),/live preview becomes available after/);
 assert.equal(order.find(n=>n.props?.className==='venue-review-request').props.open,undefined);
});

test('published club maintenance keeps live guest offers and normal deal management', () => {
 const p=panel({...club,isActive:true,pageReviewStatus:'published',publishedAt:'2026-10-26'},[{id:'deal',isActive:true,dealTitle:'Free admission'}]);
 const deals=p.nodes.find(n=>typeof n.type==='function' && n.type.name==='VenueDealReadOnlyPanel');
 const tree=deals.type(deals.props), all=nodes(tree);
 assert.equal(all.find(n=>n.props?.className==='venue-deal-request-center').props.hidden,false);
 assert.equal(copy(all.find(n=>n.props?.className==='venue-contract-deal-state')),'Live');
 assert.equal(all.find(n=>n.props?.className==='venue-contract-deal-terms').props.open,undefined);
 assert.match(copy(tree),/View guest offer/);
});
