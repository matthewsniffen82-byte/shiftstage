import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import { DANCER_AGREEMENT_VERSION } from "../src/lib/dancr/dancer-agreement-version.ts";
import { MIN_DANCER_ONBOARDING_PHOTOS, MIN_DANCER_ONBOARDING_VIDEOS } from "../src/lib/dancr/media-limits.ts";
import { dancerSubmissionMedia } from "../src/lib/dancr/dancer-submission-media.ts";
import { dancerSetupHelpContext } from "../src/lib/dancr/dashboard-help-context.ts";

const require = createRequire(import.meta.url);
const source = readFileSync(new URL("../app/dashboard/DancerProfileEditor.tsx", import.meta.url), "utf8");
const command = source.slice(source.indexOf("export function DancerOnboardingCommand("), source.indexOf("function persistedStageNameAndCity("));
const code = ts.transpileModule(command, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const walk = node => React.isValidElement(node) ? [node, ...React.Children.toArray(node.props.children).flatMap(walk)] : [];
const consent = { agreementAccepted: true, agreementVersion: DANCER_AGREEMENT_VERSION };
const receipt = { accepted: true, version: DANCER_AGREEMENT_VERSION };

function fixture({ effectiveStatus = "approved", agreementReviewRequired = true, ready = true, mediaSubmitted = true, drafts = !mediaSubmitted, processing = false,
  saveIdentity = async () => true, batchOverride, hash = "", save = async () => ({ agreement: receipt }), saveProfile } = {}) {
  const slots = [], effects = [], requests = [], profileSaves = [], events = [], profileChanges = [], navigation = [], exports = {};
  const location = { pathname: "/dashboard/dancer", search: "", hash }, listeners = new Map();
  const account = { id: "owner", role: "dancer" }, order = [];
  let cursor = 0, controls, helpContext;
  const profile = Object.freeze({ id: "saved-profile", stage_name: "Existing", city: "Las Vegas", avatarPhotoUrl: ready ? "saved-avatar" : "", status: effectiveStatus, verification_status: "approved",
    onboarding_video_count: 1, dancer_photos: ready ? [1, 2, 3].map(id => ({ id: String(id), review_status: "approved", is_primary: id === 1 })) : [] });
  const hooks = {
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = initial; return [slots[i], value => { slots[i] = typeof value === "function" ? value(slots[i]) : value; }]; },
    useRef(initial) { const i = cursor++; return slots[i] ||= { current: initial }; },
    useMemo: fn => fn(),
    useCallback: fn => fn,
    useEffect(fn, deps) {
      const i = cursor++, previous = slots[i];
      if (previous && deps.every((value, index) => Object.is(value, previous.deps[index]))) return;
      const next = slots[i] = { deps };
      effects.push(() => { previous?.cleanup?.(); next.cleanup = fn(); });
    },
  };
  vm.runInNewContext(code, {
    ...hooks, exports, AbortController, Error, Event, URLSearchParams, DANCER_AGREEMENT_VERSION, MIN_DANCER_ONBOARDING_PHOTOS, MIN_DANCER_ONBOARDING_VIDEOS, dancerSubmissionMedia,
    require: name => require(name),
    window: { location, history: { replaceState() { location.hash = ""; } }, addEventListener(type, fn) { listeners.set(type, fn); }, removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type); }, dispatchEvent: event => events.push(event.type), requestAnimationFrame: fn => fn() },
    document: { getElementById: id => id==='dancer-onboarding-heading'?{scrollIntoView:()=>navigation.push('agreement'),focus:()=>navigation.push('focus')}:null, querySelector: () => null },
    persistedDancerStageName: p => p.stage_name,
    DancerProfileAgreementReview: "AgreementReview", DancerAgeVerificationGate: "AgeVerification", SamsungBrandFill: "SamsungBrandFill",
    DashboardHelpArea: "HelpArea", dancerSetupHelpContext, useDashboardHelpArea: context => { helpContext = context; },
    readSession: () => ({ accessToken: "fixture", account }),
    saveDancerProfileEditor: async () => { order.push("identity"); return saveIdentity(); },
    requestDashboardJson: async (path, options) => {
      requests.push({ path, options });
      if (path === "/api/dancer/agreement") return save();
      assert.equal(path, "/api/media-batches");
      order.push(options.method || "GET");
      if (batchOverride) return batchOverride(options);
      if (options.method === "POST") {
        assert.deepEqual(JSON.parse(options.body), { action: "submit" });
        drafts = false;
        return {};
      }
      return { draftCount: drafts ? 4 : 0, processingCount: processing ? 1 : 0, onboardingMedia: { ready, submitted: !drafts } };
    },
    requestDancerProfileJson: async options => {
      order.push("profile"); profileSaves.push(options);
      return saveProfile ? saveProfile(profile) : { agreement: receipt, profile: { ...profile, status: "pending_review" } };
    },
    effectiveDancerProfileStatus: p => p.status,
  });
  function render() {
    cursor = 0;
    return walk(exports.DancerOnboardingCommand({ agreementReviewRequired, effectiveStatus, profile, onProfileChange: (p, agreement) => { profileChanges.push(p); effectiveStatus = p.status; agreementReviewRequired = !agreement?.accepted; }, profileMediaContent: input => { controls = input; return React.createElement("div", null, "Profile editor"); }, venueVerificationContent: "Club confirmation" }));
  }
  render(); effects.splice(0).forEach(fn => fn());
  controls?.onMediaSubmissionChange(mediaSubmitted, ready);
  const agreement = () => render().find(node => node.type === "AgreementReview")?.props;
  const heading = () => render().find(node => node.props.id === "dancer-onboarding-heading").props.children;
  return { render, requests, profileSaves, events, profileChanges, profile, navigation, order, account, location, agreement, heading,
    get helpContext() { render(); return helpContext; },
    get mediaActive() { render(); return controls.active; },
    get revision() { render(); return controls.submissionRevision; },
    navigate(hash) { location.hash = hash; listeners.get("hashchange")?.(); },
    setAge(value) { render().find(node => node.type === "AgeVerification").props.onVerificationChange(value); },
    mediaSubmission(value, ready = true, venueId) { controls.onMediaSubmissionChange(value, ready, venueId); render(); },
    submit() { return agreement().onSubmit(consent); },
    unmount() { slots.forEach(slot => slot?.cleanup?.()); },
  };
}
const draft = { effectiveStatus: "draft", agreementReviewRequired: false, mediaSubmitted: false };

test("incomplete setup keeps the agreement visible and the single action disabled", async () => {
  const f = fixture({ ...draft, ready: false, hash: "#dancer-onboarding-nfc" });
  assert.equal(f.heading(), "Build your profile");
  assert.equal(f.helpContext, "setup-profile");
  assert.equal(f.mediaActive, true);
  assert.equal(f.agreement().submitLabel, "Save & continue");
  assert.equal(f.agreement().disabled, true);
  await f.submit();
  assert.deepEqual(f.order, []);
  assert.equal(f.render().some(n => n.type === "AgeVerification"), false);
  f.mediaSubmission(true, false);
  assert.equal(f.heading(), "Build your profile");
});

test("one save commits details, confirms the batch, records consent, then unlocks age verification", async () => {
  const f = fixture({ ...draft, hash: "#dancer-profile-videos" });
  f.mediaSubmission(false, true, "club");
  assert.equal(f.agreement().disabled, false);
  assert.equal(f.render().find(n => n.props.role === "progressbar").props["aria-valuenow"], 2);
  await f.submit();
  assert.deepEqual(f.order, ["identity", "GET", "POST", "GET", "profile"]);
  assert.equal(f.requests.every(r => r.options.headers["x-dancer-media-venue"] === "club" && r.options.expectedRole === "dancer"), true);
  assert.deepEqual(JSON.parse(f.profileSaves[0].body), { submitForReview: true, ...consent });
  assert.deepEqual(f.events, ["mydancr:dancer-media-changed"]);
  assert.equal(f.location.hash, "");
  assert.equal(f.revision, 1);
  assert.equal(f.heading(), "Checking your profile…");
  f.mediaSubmission(true);
  assert.equal(f.heading(), "Verify your identity");
  assert.equal(f.mediaActive, false);
  assert.equal(f.render().find(n => n.props.role === "progressbar").props["aria-valuenow"], 3);
  assert.equal(f.helpContext, "setup-age");
  for (const status of ["pending", "failed", "unverified"]) {
    f.setAge({ status, required: false });
    assert.equal(f.render().some(n => n.props.id === "dancer-onboarding-nfc"), false);
  }
  f.setAge({ status: "verified" });
  assert.equal(f.heading(), "Profile setup complete");
  assert.ok(f.render().some(n => n.props.id === "dancer-onboarding-nfc"));
  assert.equal(f.agreement(), undefined);
  f.render().find(n => n.props.children === "Edit profile").props.onClick();
  assert.equal(f.mediaActive, true);
});

test("returning setup and media links respect saved receipts and cannot bypass required updates", () => {
  const f = fixture({ effectiveStatus: "pending_review", agreementReviewRequired: false });
  assert.equal(f.heading(), "Verify your identity");
  f.navigate("#dancer-main-photo");
  assert.equal(f.heading(), "Build your profile");
  f.mediaSubmission(false);
  f.navigate("#dancer-onboarding-nfc");
  assert.equal(f.heading(), "Build your profile");
  f.mediaSubmission(true);
  assert.equal(f.heading(), "Verify your identity");
  f.navigate("#dancer-profile-videos");
  assert.equal(f.mediaActive, true);
});

test("a failed final save can retry without resubmitting the batch or accepting a different profile", async () => {
  let attempt = 0;
  const f = fixture({ ...draft, saveProfile: profile => {
    if (++attempt === 1) throw Error("Offline");
    if (attempt === 2) return { profile: { ...profile, id: "wrong", status: "approved" } };
    if (attempt === 3) return { profile };
    return { agreement: receipt, profile: { ...profile, status: "pending_review" } };
  } });
  for (let i = 0; i < 3; i++) {
    await f.submit();
    assert.equal(f.mediaActive, true);
    assert.equal(f.agreement().busy, false);
    assert.equal(f.profileChanges.length, 0);
    assert.ok(f.render().find(n => n.props.id === "dancer-onboarding-agreement-status").props.children);
  }
  await f.submit();
  assert.equal(f.order.filter(o => o === "POST").length, 1);
  assert.equal(f.profileChanges.length, 1);
});

test("missing or obsolete agreement receipts refresh the dashboard instead of assuming acceptance", async () => {
  for (const agreement of [undefined, { ...receipt, accepted: false }, { ...receipt, version: "old" }]) {
    const f = fixture({ ...draft, saveProfile: profile => ({ agreement, profile: { ...profile, status: "pending_review" } }) });
    await f.submit();
    assert.equal(f.profileChanges.length, 0);
    assert.equal(f.events.at(-1), "mydancr:dancer-agreement-saved");
  }
});

test("invalid identity, incomplete uploads, processing and missing receipts stop before profile submission", async () => {
  for (const options of [
    { saveIdentity: async () => false }, { saveIdentity: async () => { throw Error("Offline"); } },
    { processing: true }, { batchOverride: () => ({ onboardingMedia: { ready: false } }) },
    { batchOverride: () => ({ draftCount: 2, onboardingMedia: { ready: true, submitted: false } }) },
    { batchOverride: () => ({ draftCount: 0, onboardingMedia: { ready: true, submitted: false } }) },
  ]) {
    const f = fixture({ ...draft, ...options });
    await f.submit();
    assert.equal(f.profileSaves.length, 0);
    assert.equal(f.mediaActive, true);
    assert.equal(f.agreement().busy, false);
    if (options.saveIdentity) assert.equal(f.requests.length, 0);
  }
});

test("duplicate actions, a changed account and unmounts never submit another profile", async () => {
  for (const action of ["duplicate", "switch", "unmount", "wrong role"]) {
    let resolve;
    const f = fixture({ ...draft, saveIdentity: () => new Promise(done => { resolve = done; }) });
    if (action === "wrong role") f.account.role = "customer";
    const first = f.submit();
    await f.submit();
    if (action === "switch") f.account.id = "other";
    if (action === "unmount") f.unmount();
    resolve?.(true);
    await first;
    assert.equal(f.order.filter(o => o === "identity").length, action === "wrong role" ? 0 : 1);
    assert.equal(f.profileSaves.length, action === "duplicate" ? 1 : 0);
    if (action !== "duplicate") assert.equal(f.requests.length, 0);
  }
});

for (const effectiveStatus of ["approved", "pending_review"]) test(`${effectiveStatus} dancers renew without resubmitting their saved profile`, async () => {
  const f = fixture({ effectiveStatus, ready: false });
  assert.equal(f.heading(), "Dancer Agreement");
  const nodes = f.render();
  assert.ok(nodes.find(node => node.props.id === "dancer-onboarding-agreement"));
  assert.equal(nodes.find(node => node.props.id === "dancer-onboarding-agreement-status").props.children, "");
  assert.ok(nodes.find(node => node.type === "AgreementReview"));
  assert.equal(nodes.find(node => node.type === "AgreementReview").props.submitLabel, "Save agreement");
  await f.submit();
  assert.equal(f.requests[0].path, "/api/dancer/agreement");
  assert.deepEqual(JSON.parse(f.requests[0].options.body), consent);
  assert.equal(f.requests[0].options.method, "POST");
  assert.deepEqual(f.profileSaves, []);
  assert.deepEqual(f.profileChanges, []);
  assert.equal(f.profile.verification_status, "approved");
  assert.deepEqual(f.events, ["mydancr:dancer-agreement-saved"]);
});

test("renewal failures and invalid receipts keep the dancer in the onboarding agreement", async () => {
  for (const save of [async () => { throw new Error("Save unavailable"); }, async () => ({ agreement: { ...receipt, accepted: false } }), async () => ({ agreement: { ...receipt, version: "old" } })]) {
    const f = fixture({ save }); await f.submit();
    const nodes = f.render();
    assert.ok(nodes.find(node => node.props.id === "dancer-onboarding-agreement"));
    assert.match(nodes.find(node => node.props.id === "dancer-onboarding-agreement-status").props.children, /unavailable|not confirmed/);
    assert.deepEqual(f.events, []);
    assert.deepEqual(f.profileSaves, []);
  }
});

test("a pending renewal saves once even if Continue is triggered again", async () => {
  let resolve;
  const f = fixture({ save: () => new Promise(done => { resolve = done; }) });
  const first = f.submit(); await f.submit();
  assert.equal(f.requests.length, 1);
  assert.equal(f.render().find(node => node.type === "AgreementReview").props.busy, true);
  resolve({ agreement: receipt }); await first;
  assert.deepEqual(f.events, ["mydancr:dancer-agreement-saved"]);
});
