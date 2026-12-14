import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import postcss from 'postcss';

const styles = postcss.parse(readFileSync(new URL('../src/live-shell/styles/override-styles-07-profile-backdrop-schedule-upcoming-profile-schedule-primary.css', import.meta.url), 'utf8'));
const authStyles = postcss.parse(readFileSync(new URL('../public/dancr-auth.v1.css', import.meta.url), 'utf8'));
const shell = readFileSync(new URL('../src/live-shell/shell.html', import.meta.url), 'utf8');
const checkbox = '#authPage .customer-terms-consent input[type="checkbox"]';

function declarations(selector, sheet = styles) {
  const values = {};
  sheet.walkRules(rule => {
    if (rule.selectors.includes(selector)) {
      rule.walkDecls(decl => { values[decl.prop] = decl; });
    }
  });
  return values;
}

const authRule = selector => declarations(selector, authStyles);

test('sign-in and signup headers reserve 16px above Back and before the title', () => {
  const layout = postcss.parse(readFileSync(new URL('../public/dancr-ui-consistency.v1.css', import.meta.url), 'utf8'));
  const tokens = postcss.parse(readFileSync(new URL('../public/dancr-brand-tokens.v1.css', import.meta.url), 'utf8'));
  const root = declarations(':root', tokens);
  assert.equal(root['--dancr-page-inset'].value, '16px');
  assert.equal(root['--dancr-content-gap'].value, '16px');
  const inner = ':is(#authPage, #dancerSignupPage, .venue-team-invite-shell) > .page-inner';
  const admin = '.admin-shell:has(> .admin-panel.sign-in)';
  for (const page of [inner, '.vip-auth-shell', '.nfc-account-shell', admin]) {
    const top = declarations(page, layout)['padding-top'];
    assert.equal(top.value, 'max(var(--dancr-page-inset), env(safe-area-inset-top, 0px))');
    assert.equal(top.important, true);
  }
  for (const header of [inner + ' > .page-head', admin + ' > .admin-dashboard-head']) {
    const gap = declarations(header, layout)['row-gap'];
    assert.equal(gap.value, 'var(--dancr-content-gap)');
    assert.equal(gap.important, true);
  }
  assert.equal(authRule('body.dancr-button-system :is(#authPage, #dancerSignupPage) .page-head h2').margin.value, '0');
  assert.equal(authRule('body.dancr-button-system .vip-auth-shell .vip-header').padding.value, '0');
  const vipGaps = [];
  authStyles.walkRules(/\.vip-auth-shell \.vip-container\b/, rule => {
    rule.walkDecls('gap', decl => vipGaps.push(decl.value));
  });
  assert.deepEqual(vipGaps, ['var(--dancr-content-gap)']);
});

test('guest consent uses a compact native checkbox instead of mobile text-input dimensions', () => {
  const input = declarations(checkbox);
  for (const dimension of ['width', 'height', 'min-height', 'max-height', 'max-width']) {
    assert.equal(input[dimension].value, '22px');
  }
  assert.equal(input['min-height'].important, true, 'must override the mobile 44px input minimum');
  assert.equal(input['max-width'].important, true);
  assert.equal(input.flex.value, '0 0 22px');
  assert.equal(input.padding.value, '0');
  assert.equal(input.margin.value, '0');
  assert.equal(input['box-sizing'].value, 'border-box');
  assert.equal(input.appearance.value, 'auto', 'preserve the native checked indicator');
  assert.equal(input['accent-color'].value, '#6d28ff');
  assert.equal(input.background.value, 'transparent');
  assert.equal(input.background.important, true);
  assert.equal(input['box-shadow'].value, 'none');
  assert.equal(input['box-shadow'].important, true);
});

test('the consent checkbox aligns with the first line while keeping the full label tappable', () => {
  const label = declarations('.customer-terms-consent');
  assert.equal(label.display.value, 'flex');
  assert.equal(label['align-items'].value, 'flex-start');
  assert.equal(label['min-height'].value, '44px');
  assert.equal(label.gap.value, '10px');
  assert.equal(declarations('.customer-terms-consent[hidden]').display.value, 'none');
  const consent = shell.match(/<label class="customer-terms-consent"[^>]*>[\s\S]*?<\/label>/)?.[0];
  assert.ok(consent);
  assert.match(consent, /<input id="customerTermsAccepted" type="checkbox"/);
  assert.doesNotMatch(consent, /\bchecked(?:\s|=|>)/);
  assert.match(consent, /<span>I’m 18 or older and agree to the <a href="\/terms\/user\/2026-10-30"/);
});

test('touch focus loses the extra frame while keyboard focus retains a visible outline', () => {
  const touch = declarations(`${checkbox}:focus:not(:focus-visible)`);
  assert.equal(touch.outline.value, 'none');
  assert.equal(touch.outline.important, true);
  const keyboard = declarations('#authPage :is(button, a, input, select, textarea):focus-visible');
  assert.equal(keyboard.outline.value, '2px solid #c4b5fd');
  assert.equal(keyboard.outline.important, true);
  assert.equal(keyboard['outline-offset'].value, '3px');
});

test('account chooser places independent, equal-height choices below the tabs until VIP expands', () => {
  assert.equal(authRule('#authPage[data-registration="create"] .auth-choice-card').display.value, 'contents');
  assert.equal(authRule('#authOverview:not(:has(details[open]))')['grid-auto-rows'].value, '1fr');
  const choice = authRule('& #authPage #authOverview .auth-account-choice');
  assert.equal(choice['grid-template-columns'].value, '24px minmax(0, 1fr) 14px');
  assert.equal(choice['min-height'].value, '80px');
  assert.equal(choice.gap.value, 'var(--dancr-action-gap)');
  assert.equal(choice.padding.value, '16px');
  assert.equal(choice['white-space'].value, 'normal');
  assert.equal(authRule('& #authPage #vipInviteOnly').padding.value, '0');
  const summary = authRule('& #authPage #vipInviteOnly > summary.auth-account-choice');
  assert.equal(summary.background.value, 'transparent');
  assert.equal(summary.border.value, '0');
  assert.equal(summary['min-height'].value, '78px');
});

test('guest registration uses three independent sections and a full-width submit action', () => {
  const scope = '#authPage[data-registration="guest"]';
  const wrapper = authRule(scope + ' .auth-choice-card');
  assert.equal(wrapper.display.value, 'contents');
  const form = authRule(scope + ' #authForm');
  assert.equal(form.gap.value, 'var(--dancr-content-gap)');
  assert.equal(form.gap.important, true);
  assert.equal(authRule(scope + ' #authSubmit').width.value, '100%');
  const guest = shell.match(/<form[^>]*id="authForm"[\s\S]*?<\/form>/)[0];
  assert.match(guest, /class="guest-credentials"[\s\S]*?id="customerConfirmPassword"[\s\S]*?<\/div>\s*<section class="guest-terms"[\s\S]*?<\/section>\s*<fieldset id="customerSignupChoices"[\s\S]*?<\/fieldset>\s*<button[^>]*id="authSubmit"/);
});

test('guest privacy and optional choices have matching headings and no nested notice card', () => {
  const heading = authRule('#authPage :is(#guestTermsHeading, #customerSignupChoices legend)');
  assert.match(heading.font.value, /--dancr-weight-semibold.*--dancr-text-title/);
  assert.equal(authRule('#guestTerms a')['white-space'].value, 'nowrap');
  assert.match(shell, /class="auth-signup-note-lock"/);
  assert.match(shell, /<p id="customerSignupDeliveryNote">You’ll get in-app updates/);
  const choices = declarations('#customerSignupChoices .customer-terms-consent + .customer-terms-consent');
  assert.equal(choices['margin-top'].value, 'var(--dancr-content-gap)');
});

test('dancer signup keeps the privacy note unboxed and the submit action full width', () => {
  authStyles.walkRules(/\.auth-signup-guidance\b/, rule => {
    for (const node of rule.nodes) {
      if (node.type === 'decl' && /^(padding|border|background|background-image)$/.test(node.prop)) {
        assert.match(node.value, /^(0|transparent)$/);
      }
    }
  });
  assert.equal(authRule('#dancerSignupForm').gap.value, 'var(--dancr-content-gap)');
  assert.equal(authRule('& .dancer-signup-card').display.value, 'grid');
  assert.equal(authRule('#dancerSignupForm button[type="submit"]').width.value, '100%');
  assert.equal(authRule('.account-grid[data-dancer-signup] .submit').width.value, '100%');
  const input = authRule('.dancer-signup-card input:is([type="email"], [type="password"], [type="text"])');
  assert.equal(input.background.value, 'var(--dancr-action-glass)');
});

test('club signup uses individual cards, three progress segments and a standalone action', () => {
  const form = shell.match(/<form[^>]*id="venueRequestForm"[\s\S]*?<\/form>/)[0];
  assert.equal(authRule('#authPage[data-registration="club"] .auth-choice-card').display.value, 'contents');
  assert.equal(authRule('#venueRequestForm #venueRequestBackBtn')['text-decoration'].value, 'underline');
  assert.match(form, /class="dancer-signup-progress-track" id="clubStepProgress" role="progressbar"[^>]*aria-valuemax="3"[^>]*>\s*<i class="active"><\/i><i><\/i><i><\/i>/);
  assert.deepEqual([...form.matchAll(/<section class="venue-request-section" data-club-step="(\d)"/g)].map(match => match[1]), ['1', '1', '2', '3', '3']);
  assert.match(form, /You approve your page before it goes live\./);
  assert.match(form, /disabled selected>Select city</);
  assert.doesNotMatch(form, /Shown to customers on the club page|Public street address/);
  assert.match(form, /for="venueRequestAddress">Street address</);
  assert.doesNotMatch(form, /clubFindAddress|clubLookupNote|clubSuggestAutomatically|Census Bureau/);
  assert.match(form, /id="venueRequestCity"[^>]+autocomplete="address-level2"/);
});

test('manual address fields support autofill with a full-width street above State and ZIP', () => {
  const card = shell.match(/<section[^>]*aria-labelledby="clubAddressHeading"[^>]*>[\s\S]*?<\/section>/)[0];
  const [street, row] = card.split(/<div class="[^"]*\bclub-address-grid\b[^"]*">/);
  assert.ok(row);
  assert.match(street, /id="venueRequestAddress"[^>]+autocomplete="street-address"/);
  assert.doesNotMatch(street, /<button|type="checkbox"/);
  assert.match(row, /id="venueRequestState"[^>]+autocomplete="address-level1"/);
  assert.match(row, /id="venueRequestPostalCode"[^>]+autocomplete="postal-code"/);
  assert.deepEqual([...row.matchAll(/<label[^>]*for="([^"]+)"/g)].map(match => match[1]), [
    'venueRequestState', 'venueRequestPostalCode',
  ]);
});

test('the club address card pairs State and ZIP only when both fit', () => {
  assert.equal(authRule('#venueRequestForm .venue-request-section')['container-type'].value, 'inline-size');
  assert.equal(authRule('#venueRequestForm .club-address-grid').display.value, 'grid');
  const columns = [];
  authStyles.walkRules('#venueRequestForm .club-address-grid', rule => {
    rule.walkDecls('grid-template-columns', decl => columns.push([decl.parent.params, decl.value]));
  });
  assert.deepEqual(columns, [
    [undefined, 'minmax(0, 1fr)'],
    ['(width >= 264px)', 'minmax(132px, 1fr) minmax(0, 1fr)'],
  ]);
  const clubStyles = postcss.parse(readFileSync(new URL('../src/live-shell/styles/club-signup.css', import.meta.url), 'utf8'));
  assert.equal(declarations('#clubPasteStatus:empty', clubStyles).position.value, 'absolute');
  assert.equal(declarations('#venueRequestForm .club-step-actions', clubStyles).display.value, 'grid');
  assert.equal(declarations('#venueRequestForm .club-step-actions #venueRequestSubmit', clubStyles).width.value, '100%');
});

test('VIP invitation and setup use signup spacing, the section label color and a distinct confirmation', () => {
  const vip = 'body.dancr-button-system .vip-auth-shell';
  assert.equal(authRule(vip + ' .vip-invited-club').display.value, 'block');
  assert.equal(authRule(vip + ' .vip-entry-content > h2 + form')['margin-top'].value, 'var(--dancr-content-gap)');
  assert.equal(authRule('& .vip-auth-shell .vip-eyebrow').color.value, 'var(--dancr-color-section-label)');
  assert.equal(authRule('.vip-setup-page .vip-setup-form').gap.value, 'var(--dancr-content-gap)');
  assert.equal(authRule('& .vip-setup-back')['place-items'].value, 'center');
  assert.equal(authRule('& .vip-email-label > span').color.value, 'var(--dancr-color-success)');
});

test('the password checklist gives long rules more room and stacks in narrow cards', () => {
  let checklist;
  authStyles.walkRules(rule => {
    if (rule.selectors.includes('& #customerPasswordRequirements')) checklist = rule;
  });
  assert.ok(checklist.selectors.includes('& #dancerPasswordRequirements'));
  assert.ok(checklist.selectors.includes('& #venueRequestPasswordHelp'));
  assert.ok(checklist.selectors.includes('& > [aria-label="Password requirements"]'));
  assert.equal(authRule('.vip-password-group')['container-type'].value, 'inline-size');
  assert.equal(authRule('.dancer-signup-card')['container-type'].value, 'inline-size');
  const columns = [];
  checklist.walkDecls('grid-template-columns', decl => columns.push([decl.parent.params, decl.value]));
  assert.deepEqual(columns, [
    [undefined, 'minmax(0, 1fr) minmax(0, 1.3fr)'],
    ['(width < 252px)', 'minmax(0, 1fr)'],
  ]);
  assert.equal(authRule('#authPage[data-registration="guest"] .guest-credentials')['container-type'].value, 'inline-size');
});
