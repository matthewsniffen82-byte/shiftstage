import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import * as transportation from "../src/lib/dancr/club-deal-transportation.ts";
import * as guestList from "../src/lib/dancr/guest-list.ts";
import * as updatePreferences from "../src/lib/dancr/venue-update-preferences.ts";
import * as requestTerms from "../src/lib/dancr/request-terms.ts";
import * as userTerms from "../src/lib/dancr/user-terms-version.ts";
import * as accessTerms from "../src/lib/dancr/access-terms.ts";
import { formatPublicVenueAddress } from "../src/lib/dancr/uber.ts";

const venue = { id: "11111111-1111-4111-8111-111111111111", name: "Test Club", slug: "test-club", address: "123 Test Rd, Las Vegas, NV", city: "Las Vegas", state: "NV" };
const deal = { id: "22222222-2222-4222-8222-222222222222", venueId: venue.id, dealTitle: "Free admission", isActive: true };
const key = "mydancrPendingNfcDealV2";

test("the optional pass receipt address stays out of local storage and marketing choices", async () => {
  const ui=client();
  ui.select("self_drive");
  const field=nodes(ui.render()).find(node=>node.props.name==="receiptEmail");
  assert.equal(field.props.type,"email");
  assert.ok(!field.props.required);
  field.props.onChange({currentTarget:{value:"guest@example.test"}});
  ui.render();
  await ui.submit();
  assert.equal(ui.requests[0].body.receiptEmail,"guest@example.test");
  assert.equal(ui.requests[0].body.updates,undefined);
  assert.doesNotMatch(ui.stored.get(key),/guest@example.test/);
});

test("guest and ride update choices are optional, initially unchecked and submitted independently", async () => {
  const ui=client();ui.select("club_shuttle");
  const html=ui.html();
  for(const name of ["emailUpdates","textUpdates"]) {
    const tag=html.match(new RegExp('<input[^>]*name="'+name+'"[^>]*>'))?.[0];
    assert.ok(tag);assert.doesNotMatch(tag,/checked|\brequired\b/);
  }
  await ui.submit("7025550123",{textUpdates:"on"});
  assert.deepEqual(ui.requests[0].body.updates,{email:false,text:true,version:"venue-updates-v1"});
  const guest=client();
  await guest.joinGuestList({email:"guest@example.test",emailUpdates:"on"});
  assert.deepEqual(guest.requests[0].body.guest.updates,{email:true,text:false,version:"venue-updates-v1"});
});

test("a signed-out guest can leave email blank and join with text updates", async () => {
  const guest = client();
  guest.toggle("guest_list");
  const emailInput = () => nodes(guest.render()).find(node => node.props.id === "guest-email");
  assert.doesNotMatch(guest.html(), /name="emailUpdates"/);
  assert.match(guest.html(), /name="textUpdates"/);

  emailInput().props.onChange({ currentTarget: { value: "guest@example.test" } });
  assert.match(guest.html(), /name="emailUpdates"/);
  emailInput().props.onChange({ currentTarget: { value: "" } });
  assert.doesNotMatch(guest.html(), /name="emailUpdates"/);

  // Even a restored checkbox value cannot make a blank address mandatory.
  await guest.joinGuestList({ emailUpdates: "on", textUpdates: "on" });
  assert.equal(guest.requests[0].body.guest.email, "");
  assert.deepEqual(guest.requests[0].body.guest.updates, { email: false, text: true, version: "venue-updates-v1" });
  assert.match(guest.html(), /You’re on the guest list/);
});

function load(relative, imports, globals = {}) {
  const exports = {};
  const source = ts.transpileModule(readFileSync(new URL(relative, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(source, { exports, require: name => {
    if (name === "react/jsx-runtime") return jsx;
    if (name in imports) return imports[name];
    throw new Error(`Unexpected import: ${name}`);
  }, ...globals });
  return exports;
}

function nodes(node, includeHidden = false) {
  if (Array.isArray(node)) return node.flatMap(child => nodes(child, includeHidden));
  if (node?.props?.hidden && !includeHidden) return [];
  return node && typeof node === "object" ? [node, ...nodes(node.props?.children, includeHidden)] : [];
}

function visibleTree(node) {
  if (Array.isArray(node)) return node.map(visibleTree);
  if (node?.props?.hidden) return null;
  return node?.props ? { ...node, props: { ...node.props, children: visibleTree(node.props.children) } } : node;
}

function client(props = {}, options = {}) {
  const slots = []; let cursor = 0, tree, failStorage = false, requestSequence = 0;
  const stored = new Map(); const requests = [], copies = [], invitations = [];
  const hooks = {
    useState(initial) { const index = cursor++; if (!(index in slots)) slots[index] = initial; return [slots[index], next => { slots[index] = typeof next === "function" ? next(slots[index]) : next; }]; },
    useRef(initial) { const index = cursor++; if (!(index in slots)) slots[index] = { current: initial }; return slots[index]; },
    useEffect() {},
  };
  const { default: Component } = load("../app/deals/transportation/[dealId]/TransportationClient.tsx", {
    react: hooks, "next/link": { default: "a" },
    "@/src/lib/dancr/browser-session": { readBrowserAuthSession: () => null, persistRefreshedBrowserAuthSession() {} },
    "@/src/lib/dancr/push-invitation": { offerPushNotifications: moment => invitations.push(moment) },
    "@/src/lib/dancr/club-deal-transportation": transportation,
    "@/src/lib/dancr/guest-list": guestList,
    "@/src/lib/dancr/venue-update-preferences": updatePreferences,
    "@/app/components/VenueUpdateOptIns": load("../app/components/VenueUpdateOptIns.tsx", {}),
    "@/app/components/RequestTermsCheckbox": load("../app/components/RequestTermsCheckbox.tsx", {
      "@/src/lib/dancr/user-terms-version": userTerms, "@/src/lib/dancr/access-terms": accessTerms,
    }),
    "@/src/lib/dancr/request-terms": requestTerms,
    "@/app/components/NfcIcon": { default: () => null }, "./transportation.css": {},
  }, {
    navigator: { clipboard: options.clipboardUnavailable ? undefined : { writeText: async value => {
      if (options.clipboardDenied) throw new Error("Denied");
      copies.push(value);
    } } },
    localStorage: { getItem: name => stored.get(name) || null, removeItem: name => stored.delete(name), setItem(name, value) { if (failStorage) throw new Error("Blocked"); stored.set(name, value); } },
    crypto: { randomUUID: () => "33333333-3333-4333-8333-" + String(++requestSequence).padStart(12, "0") },
    FormData: class { constructor(fields) { this.fields = fields; } get(name) { return this.fields[name] ?? null; } },
    AbortSignal, URLSearchParams,
    fetch: async (url, init) => {
      requests.push({ url, body: JSON.parse(init.body), headers: init.headers });
      if (url === "/api/deals/redemptions") { await options.beforePass?.(); return { ok: !options.passFailure, json: async () => options.passFailure ? { error: "Try again" } : { ok: true, guestListJoined: options.missingGuestReceipt ? false : Boolean(JSON.parse(init.body).guest), passUrl: "/deals/pass/" + "p".repeat(43), expiresAt: new Date(Date.now() + 12*3600000).toISOString(), updates: options.guestUpdates || [] } }; }
      return { ok: options.accepted !== false, status: options.accepted === false ? 503 : 200,
        json: async () => options.accepted === false ? { error: "Unavailable" } : { ok: true, requestId: "33333333-3333-4333-8333-333333333333", message: "The club will contact you.", updates: options.rideUpdates || [] } };
    },
  });
  const render = () => { cursor = 0; tree = Component({ deal, venue, shuttleAvailable: true, ...props }); return tree; };
  render();
  return {
    stored, requests, copies, invitations, render,
    html: () => renderToStaticMarkup(visibleTree(render())),
    toggle(value) { nodes(tree).find(node => node.props?.["data-entry-option"] === value).props.onClick(); render(); },
    select(value) {
      const option = value === "club_shuttle" ? "club_shuttle" : "arrival";
      const toggle = nodes(tree).find(node => node.props?.["data-entry-option"] === option);
      if (!toggle.props["aria-expanded"]) { toggle.props.onClick(); render(); }
      if (value !== "club_shuttle") { nodes(tree).find(node => node.type === "input" && node.props.value === value).props.onChange(); render(); }
    },
    async submit(phone = "7025550123", overrides = {}) {
      await nodes(tree).find(node => node.props?.id === "club-transport-form").props.onSubmit({ preventDefault() {}, currentTarget: {
        name: "Test Guest", location: "Test Hotel, north entrance", phone, email: "guest@example.test", partySize: "2", handoffAccepted: "on", userTermsAccepted: "on", ...overrides,
      } }); render();
    },
    async joinGuestList(overrides = {}) {
      const toggle = nodes(tree).find(node => node.props?.["data-entry-option"] === "guest_list");
      if (!toggle.props["aria-expanded"]) { toggle.props.onClick(); render(); }
      await nodes(tree).find(node => node.props?.id === "club-guest-list-form").props.onSubmit({ preventDefault() {}, currentTarget: {
        name: "Test Guest", phone: "7025550123", email: "", guestConsent: "on", userTermsAccepted: "on", ...overrides,
      } }); render();
    },
    click(label) { nodes(tree).find(node => node.type === "button" && node.props.children === label).props.onClick(); render(); },
    async clickAsync(label) { await nodes(tree).find(node => node.type === "button" && node.props.children === label).props.onClick(); render(); },
    blockStorage(value) { failStorage = value; },
  };
}

test("multiple invalid fields retain individual feedback and only the edited field clears", () => {
  const f = client({ initialTransportation: "club_shuttle" });
  const input = id => nodes(f.render()).find(node => node.type === "input" && node.props.id === id);
  const initialFields = nodes(f.render()).filter(node => node.type === "input");
  for (const id of ["pickup-name", "pickup-email"]) {
    initialFields.find(node => node.props.id === id).props.onInvalid({ currentTarget: { validationMessage: `Check ${id}` } });
  }
  for (const id of ["pickup-name", "pickup-email"]) {
    assert.equal(input(id).props["aria-invalid"], true);
    assert.equal(input(id).props["aria-describedby"], `${id}-error`);
    assert.match(f.html(), new RegExp(`Check ${id}`));
  }
  input("pickup-name").props.onInput();
  assert.equal(input("pickup-name").props["aria-invalid"], false);
  assert.equal(input("pickup-email").props["aria-invalid"], true);
  assert.equal(f.requests.length, 0);
});

test("private club previews expose arrival forms without creating passes, pickups or guest-list entries", async () => {
  const returnHref = '/?venue=test-club&venue_preview=1&venue_id=' + venue.id;
  const f = client({ preview: { returnHref } });
  const withoutBackDestination = html => html.replace(/(<a class="dancr-home-back" href=")[^"]+/, '$1#');
  assert.equal(withoutBackDestination(f.html()), withoutBackDestination(client().html()));
  assert.equal(nodes(f.render()).find(node => node.props.className === 'dancr-home-back').props.href, returnHref);
  f.stored.set(key, JSON.stringify({ venueId: venue.id, passUrl: '/existing-pass' }));
  for (const arrival of ['self_drive', 'autonomous_cab', 'rideshare_taxi', 'club_shuttle']) {
    f.select(arrival);
    await f.submit();
  }
  await f.joinGuestList();
  assert.equal(f.requests.length, 0);
  assert.equal(JSON.parse(f.stored.get(key)).passUrl, '/existing-pass');
  assert.ok(nodes(f.render(), true).filter(node => node.type === 'button' && node.props.type === 'submit').every(node => node.props.disabled));
  assert.doesNotMatch(f.html(), /Your admission pass is ready|You’re on the guest list/);
});

test("invalid guest contact details show linked field errors without submitting", async () => {
  const f = client();
  await f.joinGuestList({ name: "A", phone: "123", email: "bad-email", guestConsent: null });
  assert.equal(f.requests.length, 0);
  for (const name of ["name", "phone", "email", "guestConsent"]) {
    const field = nodes(f.render()).find(node => node.type === "input" && node.props.id === `guest-${name}`);
    assert.equal(field.props["aria-invalid"], true);
    assert.ok(nodes(f.render()).some(node => node.props.id === field.props["aria-describedby"]));
  }
});

test("offer hours are visible before choosing a section and the venue logo has a fallback", () => {
  const f = client({ deal: { ...deal, validDays: ["Friday"], validStartTime: "20:00", validEndTime: "23:00" }, venue: { ...venue, logoImageUrl: "/logo.png" } });
  const essentials = nodes(f.render()).find(node => node.props.className === "club-entry-essentials");
  assert.match(renderToStaticMarkup(essentials), /Friday.*8:00 PM.*11:00 PM/);
  assert.equal(nodes(f.render()).filter(node => node.props["aria-expanded"] === true).length, 0);
  nodes(f.render()).find(node => node.type === "img").props.onError();
  assert.doesNotMatch(f.html(), /src="\/logo.png"/);
  assert.match(f.html(), /Test Club/);
});

test("shuttle phone formats typed and pasted numbers without changing the submitted contact", async () => {
  for (const props of [{}, { deal: undefined }]) {
    const f = client({ ...props, initialTransportation: "club_shuttle" });
    const phone = nodes(f.render()).find(node => node.type === "input" && node.props.name === "phone");
    for (const [value, expected] of [
      ["", ""], ["7", "7"], ["702", "702"], ["7025", "(702) 5"], ["702555", "(702) 555"],
      ["7025550", "(702) 555-0"], ["7025550123", "(702) 555-0123"], ["702-555-0123", "(702) 555-0123"],
      ["17025550123", "1 (702) 555-0123"], ["+1 (702) 555-0123", "+1 (702) 555-0123"],
      ["+44 7700 900123", "+44 7700 900123"], ["702555012345", "702555012345"], ["7025550123 ext 42", "7025550123 ext 42"],
    ]) {
      const input = { value, selectionStart: value.length, selectionEnd: value.length, selectionDirection: "none",
        setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; } };
      phone.props.onChange({ currentTarget: input, nativeEvent: {} });
      assert.equal(input.value, expected); assert.equal(input.selectionStart, expected.length);
    }
    await f.submit("(702) 555-0123");
    assert.equal(f.requests.length, props.deal === undefined && Object.hasOwn(props,"deal") ? 1 : 2); assert.equal(f.requests[0].body.phone, "+17025550123");
  }
});

test("shuttle phone keeps the editing selection and allows deletion through formatting", () => {
  const f = client({ initialTransportation: "club_shuttle" });
  const phone = nodes(f.render()).find(node => node.type === "input" && node.props.name === "phone");
  for (const [value, start, end, expected, expectedStart, expectedEnd] of [
    ["(702) 5550123", 9, 9, "(702) 555-0123", 9, 9],
    ["(702) 550123", 8, 8, "(702) 550-123", 8, 8],
    ["702) 555-0123", 0, 0, "(702) 555-0123", 1, 1],
    ["(02) 555-0123", 1, 1, "(025) 550-123", 1, 1],
    ["7025550123", 3, 6, "(702) 555-0123", 4, 9],
  ]) {
    const input = { value, selectionStart: start, selectionEnd: end, selectionDirection: "backward",
      setSelectionRange(nextStart, nextEnd, direction) { this.selectionStart = nextStart; this.selectionEnd = nextEnd; this.selectionDirection = direction; } };
    phone.props.onChange({ currentTarget: input, nativeEvent: {} });
    assert.equal(input.value, expected); assert.equal(input.selectionStart, expectedStart); assert.equal(input.selectionEnd, expectedEnd); assert.equal(input.selectionDirection, "backward");
  }
  const input = { value: "7025", selectionStart: 4, selectionEnd: 4, setSelectionRange() {} };
  phone.props.onChange({ currentTarget: input, nativeEvent: { isComposing: true } });
  assert.equal(input.value, "7025");
  phone.props.onCompositionEnd({ currentTarget: input, nativeEvent: {} });
  assert.equal(input.value, "(702) 5");
});

test("private-car arrival prepares free entry without sending a ride request", async () => {
  const f = client(); f.toggle("arrival"); assert.match(f.html(), /Other rideshare or taxi/);
  f.select("self_drive"); await f.submit();
  assert.equal(f.requests.length, 1); assert.equal(f.requests[0].url, "/api/deals/redemptions");
  const selection = JSON.parse(f.stored.get(key));
  assert.equal(selection.dealId, deal.id); assert.equal(selection.transportation, "self_drive");
  assert.ok(Math.abs(selection.expiresAt - selection.savedAt - 12*3600000) < 1000);
    assert.equal(selection.admissionPassVersion, 1); assert.match(selection.passUrl, /^\/deals\/pass\//);
  assert.match(f.html(), /Staff verifies your arrival method/);
});

test("free entry requires only arrival while the optional guest list has its own section and form", async () => {
  const f = client();
  assert.match(f.html(), /Guest list/); assert.match(f.html(), /Free club transport/);
  assert.doesNotMatch(f.html(), /Full name|Pickup location|type="submit"/);
  f.toggle("arrival");
  assert.match(f.html(), /How will you arrive/);
  assert.match(f.html(), /Get free entry pass/);
  const sections = nodes(f.render()).filter(node => node.type === "section" && node.props.className.includes("club-transport-card"));
  assert.equal(sections.length, 1);
  assert.deepEqual(nodes(sections[0]).filter(node => node.props?.["data-entry-option"]).map(node => node.props["data-entry-option"]), ["arrival", "club_shuttle", "guest_list"]);
  assert.doesNotMatch(renderToStaticMarkup(visibleTree(sections[0])), /name="(?:name|phone|email|guestConsent)"/);
  f.select("self_drive"); await f.submit("", {name:"", email:"", handoffAccepted:null});
  assert.equal(f.requests[0].body.guest, undefined);
  assert.match(f.html(), /Your admission pass is ready/);
  assert.doesNotMatch(f.html(), /You’re on the guest list/);
  assert.doesNotMatch(f.html(), /Full name/);
  f.toggle("guest_list");
  const guestForm = nodes(f.render()).find(node => node.props?.id === "club-guest-list-form");
  assert.match(renderToStaticMarkup(guestForm), /Full name/);
  assert.doesNotMatch(renderToStaticMarkup(guestForm), /How will you arrive|name="transportation"/);
  await f.joinGuestList();
  assert.deepEqual(f.requests[1].body.guest, {name:"Test Guest",phone:"+17025550123",email:"",consent:true});
  assert.equal(f.requests[1].body.transportation, "self_drive");
  assert.match(f.html(), /You’re on the guest list/);
  assert.match(f.html(), /Show admission pass/);
  assert.doesNotMatch(f.html(), /id="club-guest-list-form"/);
  assert.doesNotMatch(f.stored.get(key), /Test Guest|17025550123/);
});

test("only one entry section opens at a time, preserving arrival selection and blocking hidden submissions", async () => {
  const f=client();
  assert.equal(nodes(f.render()).filter(node=>node.props?.["aria-expanded"]===false).length,3);
  await f.submit();assert.equal(f.requests.length,0);
  f.select("self_drive");f.toggle("arrival");await f.submit();
  assert.equal(f.requests.length,0);assert.doesNotMatch(f.html(),/Full name|type="submit"/);
  f.toggle("arrival");assert.equal(nodes(f.render()).find(node=>node.props?.value==='self_drive').props.checked,true);
  f.toggle("guest_list");assert.match(f.html(),/Join guest list/);
  assert.doesNotMatch(f.html(),/How will you arrive/);assert.match(f.html(),/Full name/);
  await f.submit();assert.equal(f.requests.length,0);
  f.toggle("club_shuttle");assert.doesNotMatch(f.html(),/How will you arrive/);assert.match(f.html(),/Pickup location/);
  assert.doesNotMatch(f.html(),/Full name/);
  assert.equal(nodes(f.render()).filter(node=>node.props?.type==='submit').length,1);
  f.toggle("club_shuttle");assert.doesNotMatch(f.html(),/Pickup location/);
  for(const section of ["arrival","guest_list","club_shuttle","guest_list","arrival"]){
    f.toggle(section);
    assert.equal(nodes(f.render()).filter(node=>node.props?.["aria-expanded"]===true).length,1);
  }
  assert.equal(nodes(f.render()).find(node=>node.props?.value==='self_drive').props.checked,true);
  f.select("self_drive");await f.submit();
  f.toggle("guest_list");
  const guestForm=nodes(f.render()).find(node=>node.props?.id==='club-guest-list-form');
  assert.ok(guestForm);f.toggle("guest_list");
  await nodes(f.render(),true).find(node=>node.props?.id==='club-guest-list-form').props.onSubmit({preventDefault(){}});
  assert.equal(f.requests.length,1);assert.doesNotMatch(f.html(),/Full name|type="submit"/);
});

test("unresolved pickup keeps its retry visible and cannot switch to Guest List", async () => {
  const options={accepted:false},f=client({initialTransportation:"club_shuttle"},options);
  await f.submit();f.toggle("guest_list");
  assert.match(f.html(),/Retry shuttle request/);assert.doesNotMatch(f.html(),/Full name/);
  assert.equal(nodes(f.render()).find(node=>node.props?.["data-entry-option"]==='guest_list').props.disabled,true);
  options.accepted=true;await f.submit();
  assert.equal(f.requests[0].body.requestId,f.requests[1].body.requestId);
  f.toggle("guest_list");assert.match(f.html(),/Full name/);
});

test("Guest List visibility preserves accepted pickup context when its pass needs retrying", async () => {
  const options={passFailure:true},f=client({initialTransportation:"club_shuttle"},options);
  await f.submit();f.toggle("guest_list");f.toggle("guest_list");
  assert.match(f.html(),/Pickup requested/);assert.doesNotMatch(f.html(),/Full name/);
  options.passFailure=false;await f.clickAsync("Get admission pass");await f.joinGuestList();
  assert.equal(f.requests.filter(request=>request.url.endsWith('/shuttle')).length,1);
  assert.equal(f.requests.at(-1).body.transportation,'club_shuttle');
});

test("guest list opens immediately and issues a pass with venue contact details without an arrival selection", async () => {
  for (const arrival of ["", "self_drive", "autonomous_cab", "club_shuttle", "rideshare_taxi"]) {
    const f=client({sourceType:"dancer_profile",dancerId:"dancer",attributionToken:"signed-token"});
    if(arrival)f.select(arrival);
    f.toggle("guest_list");
    const form=nodes(f.render()).find(node=>node.props?.id==='club-guest-list-form');
    assert.ok(form);assert.match(renderToStaticMarkup(form),/Full name/);
    assert.doesNotMatch(renderToStaticMarkup(form),/name="transportation"/);
    await f.joinGuestList();
    assert.equal(f.requests.length,1);
    assert.equal(f.requests[0].url,"/api/deals/redemptions");
    assert.equal(f.requests[0].body.transportation,"guest_list");
    assert.equal(f.requests[0].body.attributionToken,"signed-token");
    assert.deepEqual(f.requests[0].body.guest,{name:"Test Guest",phone:"+17025550123",email:"",consent:true});
    assert.match(f.html(),/Show admission pass/);assert.match(f.html(),/You’re on the guest list/);
    assert.doesNotMatch(f.html(),/Pickup requested|arrive in a private car|arrive by Waymo|Book your ride|scans the pass for free entry/);
    assert.match(f.html(),/The club determines any cover charge/);
    assert.equal(JSON.parse(f.stored.get(key)).transportation,"guest_list");
    assert.doesNotMatch(f.stored.get(key),/Test Guest|17025550123/);
  }
});

test("a direct guest-list submission requires consent and a confirmed venue receipt before showing a pass", async () => {
  for(const overrides of [{name:" "},{phone:"bad"},{guestConsent:null}]){
    const f=client();await f.joinGuestList(overrides);
    assert.equal(f.requests.length,0);assert.doesNotMatch(f.html(),/Show admission pass/);
  }
  const options={missingGuestReceipt:true},f=client({},options);
  await f.joinGuestList();assert.match(f.html(),/guest-list entry could not be confirmed/);
  assert.doesNotMatch(f.html(),/Show admission pass|You’re on the guest list/);
  options.missingGuestReceipt=false;await f.joinGuestList();assert.match(f.html(),/Show admission pass/);
});

test("a confirmed guest entry is one compact receipt with no empty accordion", async () => {
  const f = client();
  await f.joinGuestList();
  const receipt = nodes(f.render()).find(node => node.props?.className === "club-guest-list-confirmation");
  assert.equal(receipt.props.role, "status");
  assert.match(renderToStaticMarkup(receipt), /You’re on the guest list/);
  assert.match(renderToStaticMarkup(receipt), /Your details have been sent to Test Club/);
  assert.equal(nodes(f.render()).filter(node => node.props?.["data-entry-option"] === "guest_list").length, 0);
  assert.equal(nodes(f.render(), true).filter(node => node.props?.id === "club-guest-list-panel").length, 0);
  assert.equal((f.html().match(/Your details have been sent/g) || []).length, 1);
  assert.doesNotMatch(f.html(), /Optional club updates|Manage email|Manage texts/);
});

test("signed-out guest and ride confirmations explain only the recorded optional update channels", async () => {
  const email = { channel: "email", manageUrl: "/updates/" + "e".repeat(43), active: true };
  const text = { channel: "text", manageUrl: "/updates/" + "t".repeat(43), active: false };
  const guest = client({}, { guestUpdates: [email] });
  await guest.joinGuestList({ email: "guest@example.test", emailUpdates: "on" });
  const html = guest.html();
  assert.equal(guest.requests[0].headers.authorization, undefined);
  assert.match(html, /Optional club updates/);
  assert.match(html, /selected these updates on the form using your contact details/);
  assert.match(html, /No MyDancr account or sign-in is needed/);
  assert.match(html, /Subscribed/);
  assert.match(html, new RegExp(email.manageUrl));
  assert.doesNotMatch(html, /Your club updates|Text updates|Manage texts/);
  const ride = client({ initialTransportation: "club_shuttle" }, { rideUpdates: [text] });
  await ride.submit("7025550123", { textUpdates: "on" });
  assert.match(ride.html(), /Text updates/);
  assert.match(ride.html(), /Stopped/);
  assert.match(ride.html(), new RegExp(text.manageUrl));
  assert.doesNotMatch(ride.html(), /Email updates|Manage email/);
});

test("a pending guest-list submission cannot also issue an arrival pass", async () => {
  let release;const held=new Promise(resolve=>{release=resolve;});
  const f=client({}, {beforePass:()=>held});f.select("self_drive");
  const first=f.joinGuestList();await f.submit();await f.joinGuestList();
  assert.equal(f.requests.length,1);release();await first;
  assert.equal(f.requests[0].body.transportation,"guest_list");
});

test("guest-list validation leaves an already issued pass available", async () => {
  for (const overrides of [{name:" "},{phone:"invalid"},{email:"invalid"},{guestConsent:null}]) {
    const f=client();f.select("self_drive");await f.submit();
    const saved=f.stored.get(key);
    await f.joinGuestList(overrides);
    assert.equal(f.requests.length,1);assert.match(f.html(),/role="alert"/);
    assert.match(f.html(),/Show admission pass/);assert.equal(f.stored.get(key),saved);
  }
});

test("guest-list failures stay in their own section and are retryable without losing the pass", async () => {
  for (const failure of [{missingGuestReceipt:true}, {passFailure:true}]) {
    const options={},f=client({},options);f.select("self_drive");await f.submit();
    const saved=f.stored.get(key);Object.assign(options,failure);
    await f.joinGuestList();
    assert.match(f.html(), failure.missingGuestReceipt ? /guest-list entry could not be confirmed/ : /Try again/);
    assert.doesNotMatch(f.html(), /You’re on the guest list/);
    assert.match(f.html(), /Show admission pass/);assert.equal(f.stored.get(key),saved);
    const admission=nodes(f.render()).find(node=>node.props?.className==="club-transport-ready");
    assert.doesNotMatch(renderToStaticMarkup(admission), /role="alert"/);
    options.passFailure=false;options.missingGuestReceipt=false;await f.joinGuestList();
    assert.match(f.html(), /You’re on the guest list/);
  }
});

test("guest-list double clicks send one registration and never repeat a shuttle request", async () => {
  const options={},f=client({initialTransportation:"club_shuttle",sourceType:"dancer_profile",dancerId:"dancer",attributionToken:"signed-token"},options);
  await f.submit();
  let release;const held=new Promise(resolve=>{release=resolve;});options.beforePass=()=>held;
  const first=f.joinGuestList();await f.joinGuestList();
  assert.match(f.html(), /Joining guest list/);assert.match(f.html(), /Show admission pass/);
  release();await first;
  assert.equal(f.requests.filter(r=>r.url.endsWith("/shuttle")).length,1);
  assert.equal(f.requests.filter(r=>r.body.guest).length,1);
  assert.equal(f.requests.at(-1).body.transportation,"club_shuttle");
  assert.equal(f.requests.at(-1).body.attributionToken,"signed-token");
  assert.match(f.html(), /Request sent/);assert.match(f.html(), /You’re on the guest list/);
});

test("duplicate pass clicks generate one admission without guest-list enrollment", async () => {
  let release;const held=new Promise(resolve=>{release=resolve;});
  const f=client({}, {beforePass:()=>held});f.select("self_drive");
  const first=f.submit();await f.submit();release();await first;
  assert.equal(f.requests.length,1);assert.equal(f.requests[0].body.guest,undefined);
});

test("one combined Waymo, Zoox and Cybercab option prepares admission without booking or notifying a ride", async () => {
  for (const { value } of transportation.AUTONOMOUS_ADMISSION_OPTIONS) {
    const f = client({ sourceType: "dancer_profile", dancerId: "dancer", attributionToken: "signed-token", shuttleAvailable: false });
    f.toggle("arrival");
    assert.match(f.html(), /Waymo \/ Zoox \/ Cybercab/);
    assert.equal(nodes(f.render()).filter(node => node.type === "input" && node.props.name === "transportation").length, 3);
    assert.doesNotMatch(f.html(), /value="(?:waymo|zoox|cybercab)"/);
    f.select(value);
    assert.match(f.html(), /Get free entry pass/);
    await f.submit();
    assert.equal(f.requests.length, 1); assert.equal(f.requests[0].url, "/api/deals/redemptions");
    const selection = JSON.parse(f.stored.get(key));
    assert.equal(selection.transportation, value);
    assert.equal(selection.venueId, venue.id);
    assert.equal(selection.dealId, deal.id);
    assert.equal(selection.sourceType, "dancer_profile");
    assert.equal(selection.dancerId, "dancer");
    assert.equal(f.requests.at(-1).body.attributionToken, "signed-token");
    assert.ok(Math.abs(selection.expiresAt - selection.savedAt - 12*3600000) < 1000);
    assert.equal(selection.admissionPassVersion, 1); assert.match(selection.passUrl, /^\/deals\/pass\//);
    assert.equal(selection.shuttleRequestId, undefined);
    assert.match(f.html(), /arrive by Waymo, Zoox, or Cybercab/);
    assert.match(f.html(), /Book your ride separately; ride fare isn’t included/);
    assert.match(f.html(), /Staff verifies your arrival method/);
  }
});

test("provider links appear only after autonomous admission is saved and never book or notify a ride", async () => {
  const f = client();
  assert.doesNotMatch(f.html(), /club-transport-booking-links/);
  f.select("autonomous_cab");
  assert.doesNotMatch(f.html(), /club-transport-booking-links/);
  await f.submit();
  const links = nodes(f.render()).filter(node => node.type === "a" && node.props.className === "club-transport-provider-button");
  assert.deepEqual(links.map(node => node.props.href), ["https://waymo.com/rides/", "https://zoox.com/how-to-ride", "https://www.tesla.com/support/robotaxi"]);
  for (const link of links) {
    assert.equal(link.props.target, "_blank");
    assert.equal(link.props.rel, "noopener noreferrer");
    assert.equal(new URL(link.props.href).search, "");
  }
  assert.match(f.html(), /Check availability/);
  assert.match(f.html(), /a Cybercab isn’t guaranteed/);
  assert.equal(f.requests.length, 1); assert.equal(f.requests[0].url, "/api/deals/redemptions");
  assert.equal(JSON.parse(f.stored.get(key)).transportation, "autonomous_cab");
  for (const choice of ["self_drive", "club_shuttle"]) {
    const other = client(); other.select(choice); await other.submit();
    assert.doesNotMatch(other.html(), /club-transport-booking-links/);
  }
});

test("copy club address has an accurate clipboard result and a manual fallback", async () => {
  for (const options of [{}, {clipboardDenied:true}, {clipboardUnavailable:true}]) {
    const f = client({}, options); f.select("autonomous_cab"); await f.submit();
    const selection = f.stored.get(key);
    await f.clickAsync("Copy club address");
    const manual = options.clipboardDenied || options.clipboardUnavailable;
    assert.deepEqual(f.copies, manual ? [] : [venue.address]);
    assert.match(f.html(), manual ? /Select and copy the club address above/ : /Club address copied/);
    const input = nodes(f.render()).find(node => node.type === "textarea");
    assert.equal(input.props.value, venue.address);
    assert.equal(input.props.readOnly, true);
    let selected = false;
    input.props.onFocus({currentTarget:{select(){selected=true;}}});
    assert.equal(selected, true);
    assert.equal(f.stored.get(key), selection);
    assert.equal(f.requests.length, 1); assert.equal(f.requests[0].url, "/api/deals/redemptions");
  }
  const missing = client({venue:{...venue,address:null}});
  missing.select("autonomous_cab"); await missing.submit();
  assert.match(missing.html(), /Club address unavailable/);
  assert.doesNotMatch(missing.html(), /Copy club address/);
});

test("blocked local storage does not lose a successfully issued admission pass", async () => {
  const f = client(); f.select("autonomous_cab"); f.blockStorage(true); await f.submit();
  assert.equal(f.stored.has(key), false);
  assert.match(f.html(), /Show admission pass/);
  assert.match(f.html(), /href="\/deals\/pass\/p{43}"/);
  assert.equal(f.requests.length, 1);
});

test("Free Entry progress follows the visible option and only reaches Pass when one is issued", async () => {
  const ui = client();
  const check = (label, states) => {
    const page = nodes(ui.render());
    assert.equal(page.find(node => node.props?.["aria-current"] === "step").props.children, label);
    const track = page.find(node => node.props?.className === "flow-progress-track");
    assert.deepEqual(Array.from(track.props.children, node => node.props.className), states);
  };
  check("Choose", ["is-current", undefined, undefined]);
  ui.toggle("arrival");
  check("Details", ["is-complete", "is-current", undefined]);
  ui.toggle("arrival");
  check("Choose", ["is-current", undefined, undefined]);
  ui.select("self_drive");
  await ui.submit();
  check("Pass", ["is-complete", "is-complete", "is-current"]);
  assert.doesNotMatch(client({deal:null}).html(), /flow-progress-track/);
});

test("retrying pass generation never sends the accepted pickup request again", async () => {
  const options = {passFailure:true}, f=client({initialTransportation:"club_shuttle"},options);
  await f.submit(); assert.match(f.html(),/Your pickup request will not be sent again/);
  assert.match(f.html(), /aria-current="step">Details/);
  options.passFailure=false; await f.clickAsync("Get admission pass");
  assert.match(f.html(), /aria-current="step">Pass/);
  assert.equal(f.requests.filter(r=>r.url.endsWith("/shuttle")).length,1);
  assert.equal(f.requests.filter(r=>r.url==="/api/deals/redemptions").length,2);
  assert.match(f.html(),/Show admission pass/);
});

test("changing an autonomous arrival to an ineligible rideshare clears admission", async () => {
  const f = client(); f.select("autonomous_cab"); await f.submit();
  const revisit = client(); revisit.stored.set(key, f.stored.get(key));
  revisit.select("rideshare_taxi"); await revisit.submit();
  assert.equal(revisit.stored.has(key), false);
  assert.equal(revisit.requests.length, 0);
});

test("both entry points use the same pickup handoff and admission selection", async () => {
  for (const initialTransportation of ["", "club_shuttle"]) {
    const f = client({ initialTransportation, sourceType: "dancer_profile", dancerId: "dancer", attributionToken: "signed-token" });
    if (!initialTransportation) f.select("club_shuttle");
    assert.match(f.html(), /name="location"/); assert.match(f.html(), /Your ride is confirmed only after the club accepts and contacts you/);
    await f.submit();
    assert.equal(f.requests[0].url, `/api/deals/${deal.id}/shuttle`);
    assert.deepEqual(f.invitations, []);
    assert.equal(f.requests[0].body.email, "guest@example.test");
    assert.equal(f.requests.at(-1).body.receiptEmail, "guest@example.test");
    const selection = JSON.parse(f.stored.get(key));
    assert.equal(selection.dealId, deal.id); assert.equal(selection.transportation, "club_shuttle");
    assert.equal(f.requests.filter(r=>r.url.endsWith("/shuttle")).length,1);
    assert.equal(f.requests.at(-1).body.attributionToken, "signed-token"); assert.equal(selection.dancerId, "dancer");
    assert.equal("email" in selection, false); assert.equal("phone" in selection, false);
    assert.match(f.html(), /Awaiting club confirmation/); assert.match(f.html(), /ride is not booked yet/);
  }
});

test("all customers use the public contact form immediately, without chat or account initialization", async () => {
  for (const account of [{ready:false,identity:""},{ready:true,identity:""},{ready:true,identity:"venue-user",role:"venue"}]) {
    for (const rideOnly of [false,true]) {
      const f=client({initialTransportation:"club_shuttle",...(rideOnly?{deal:undefined}:{}),sourceType:"dancer_profile",dancerId:"dancer",attributionToken:"signed-token"},{account});
      assert.match(f.html(),/No sign-in needed/);
      assert.doesNotMatch(f.html(),/chat|Loading pickup form|Request by phone instead/i);
      for (const field of ["name","location","partySize","phone","email","handoffAccepted"]) assert.ok(nodes(f.render()).some(node=>node.type==="input"&&node.props.name===field));
      await f.submit(); assert.equal(f.requests.length,rideOnly?1:2);
      assert.equal(f.requests[0].url,rideOnly?"/api/venues/"+venue.id+"/shuttle":"/api/deals/"+deal.id+"/shuttle");
      assert.equal(f.requests[0].body.phone,"+17025550123"); assert.equal(f.requests[0].body.handoffAccepted,true);
      const saved=JSON.parse(f.stored.get(key)||"null");
      if(rideOnly)assert.equal(saved,null);else {assert.equal(saved.admissionPassVersion,1);assert.equal(f.requests[1].body.attributionToken,"signed-token");assert.equal(saved.pickupRequestId,undefined);}
    }
  }
});

test("ride-only fallback never advertises or prepares unavailable admission", async () => {
  const f = client({ deal: undefined }); assert.match(f.html(), /Free entry is currently unavailable/);
  assert.doesNotMatch(f.html(), /Waymo|Zoox|Cybercab|name="transportation"/);
  await f.submit(); assert.equal(f.requests[0].url, `/api/venues/${venue.id}/shuttle`);
  assert.equal(f.stored.has(key), false);
});

test("ride page resolves an active venue deal and preserves the exact attributed offer", async () => {
  const calls = []; const filters = []; let transportEnabled = true;
  const api = load("../app/rides/[venueId]/page.tsx", {
    "next/navigation": { notFound() { throw new Error("NOT_FOUND"); } },
    "@/src/lib/supabase/admin": { createAdminSupabaseClient: () => ({ from() { return {
      select() { return this; }, eq(...args) { filters.push(args); return this; }, not(...args) { filters.push(args); return this; }, maybeSingle: async () => ({ data: { ...venue, transport_enabled: transportEnabled } }),
    }; } }) },
    "@/src/lib/dancr/deals": {
      getActiveClubDealForVenue: async (_, id) => { calls.push(id); return deal; },
      getActiveClubDealByIdForVenue: async (_, id, requested) => { calls.push([id, requested]); return requested === deal.id ? deal : null; },
    },
    "@/src/lib/dancr/public-club-deal": { toPublicClubDeal: value => value },
    "@/src/lib/dancr/uber": { formatPublicVenueAddress },
    "@/src/lib/dancr/club-shuttle-requests": { getClubShuttleRecipientIds: async () => ["owner"] },
    "@/app/deals/transportation/[dealId]/TransportationClient": { default: "transportation" },
  });
  const run = query => api.default({ params: Promise.resolve({ venueId: venue.id }), searchParams: Promise.resolve(query) });
  const direct = await run({}); assert.equal(direct.props.deal.id, deal.id); assert.equal(direct.props.initialTransportation, "club_shuttle");
  assert.equal(direct.props.pickupAvailable, undefined);
  assert.equal(direct.props.shuttleAvailable, true);
  assert.equal(direct.props.venue.address, venue.address);
  const attributed = await run({ dealId: deal.id, sourceType: "dancer_profile", dancerId: "dancer", attributionToken: "signed-token" });
  assert.deepEqual(calls[1], [venue.id, deal.id]); assert.equal(attributed.props.attributionToken, "signed-token");
  assert.equal(attributed.props.sourceType, "dancer_profile");
  assert.ok(filters.some(([key, value]) => key === "page_review_status" && value === "published"));
  assert.ok(filters.some(([key, value]) => key === "is_active" && value === true));
  await assert.rejects(run({ dealId: venue.id }), /NOT_FOUND/);
  await assert.rejects(run({ dealId: "invalid" }), /NOT_FOUND/);
  assert.equal((await run({ sourceType: "dancer_profile", attributionToken: "injected" })).props.sourceType, "club_page");
  transportEnabled = false; assert.equal((await run({})).props.shuttleAvailable, false);
});

test("free-entry page supplies the public destination while retaining venue publication filters", async () => {
  const filters = [], selections = []; let transportEnabled = true;
  const api = load("../app/deals/transportation/[dealId]/page.tsx", {
    "next/navigation": { notFound() { throw new Error("NOT_FOUND"); } },
    "@/src/lib/supabase/admin": { createAdminSupabaseClient: () => ({ from() { return {
      select(value) { selections.push(value); return this; }, eq(...args) { filters.push(args); return this; }, not(...args) { filters.push(args); return this; },
      maybeSingle: async () => ({data:{...venue,address:"123 Test Rd",logo_storage_path:"club/logo.png",transport_enabled:transportEnabled,owner_user_id:"private-owner",phone:"private-phone"}}),
    }; } }) },
    "@/src/lib/dancr/deals": { getActiveClubDealById: async () => deal },
    "@/src/lib/dancr/public-club-deal": { toPublicClubDeal: value => value },
    "@/src/lib/dancr/club-shuttle-requests": { getClubShuttleRecipientIds: async () => ["owner"] },
    "@/src/lib/dancr/uber": { formatPublicVenueAddress },
    "@/src/lib/dancr/responsive-image": { responsivePublicImage(_admin, bucket, path) {
      assert.equal(bucket, "venue-logo-images"); assert.equal(path, "club/logo.png");
      return { imageUrl: "https://images.example.test/club/logo.png" };
    } },
    "@/src/lib/dancr/venue-branding": { verifiedVenueLogoUrl() { throw new Error("Use the uploaded public logo first"); } },
    "./TransportationClient": { default: "transportation" },
    "./TransportationPreviewClient": { default: "preview" },
  });
  const result = await api.default({params:Promise.resolve({dealId:deal.id}),searchParams:Promise.resolve({})});
  assert.equal(result.props.pickupAvailable, undefined);
  assert.equal(result.props.shuttleAvailable, true);
  transportEnabled = false;
  assert.equal((await api.default({params:Promise.resolve({dealId:deal.id}),searchParams:Promise.resolve({})})).props.shuttleAvailable, false);
  assert.equal(result.props.venue.address, venue.address);
  assert.deepEqual(Object.keys(result.props.venue).sort(), ["address","id","logoImageUrl","name","slug"]);
  assert.equal(result.props.venue.logoImageUrl, "https://images.example.test/club/logo.png");
  assert.match(selections[0], /address, city, state/);
  assert.doesNotMatch(selections[0], /club_pickup_available/);
  assert.ok(filters.some(([key,value]) => key === "is_active" && value === true));
  assert.ok(filters.some(([key,value]) => key === "page_review_status" && value === "published"));
  assert.ok(filters.some(([key,operator,value]) => key === "published_at" && operator === "is" && value === null));
});

test("accepted pickup shows its persistent confirmation while the pass is still pending", async () => {
  let releasePass;
  const f = client({ initialTransportation: "club_shuttle" }, {
    beforePass: () => new Promise(resolve => { releasePass = resolve; }),
  });
  const submission = f.submit();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof releasePass, "function");
  const confirmation = nodes(f.render()).find(node => node.props.className === "club-transport-confirmation");
  assert.ok(confirmation);
  assert.equal(confirmation.props.role, "status");
  assert.ok(nodes(confirmation).some(node => node.type === "span" && node.props.className?.includes("is-pending")));
  assert.match(f.html(), /Request sent/);
  assert.match(f.html(), /Awaiting club confirmation/);
  assert.match(f.html(), /Your ride is not booked yet/);
  assert.doesNotMatch(f.html(), /<form|Send pickup request/);
  assert.match(f.html(), /Generating pass/);
  releasePass(); await submission;
  assert.match(f.html(), /Request sent/);
  assert.match(f.html(), /Show admission pass/);
  assert.equal(f.requests.filter(request => request.url.endsWith("/shuttle")).length, 1);
});

test("a rejected pickup stays retryable and never shows request-sent confirmation", async () => {
  const options = { accepted: false };
  const f = client({ initialTransportation: "club_shuttle" }, options);
  await f.submit();
  assert.doesNotMatch(f.html(), /Request sent|Awaiting club confirmation/);
  assert.match(f.html(), /Unavailable/);
  assert.match(f.html(), /Retry shuttle request/);
  options.accepted = true; await f.submit();
  assert.match(f.html(), /Request sent/);
  assert.match(f.html(), /Awaiting club confirmation/);
  assert.equal(f.requests[0].body.requestId, f.requests[1].body.requestId);
});
