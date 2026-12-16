import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import postcss from 'postcss';
import ts from 'typescript';
import * as mediaLimits from '../src/lib/dancr/media-limits.ts';

const require = createRequire(import.meta.url);
const source = name => readFileSync(new URL(`../app/dashboard/${name}`, import.meta.url), 'utf8');
const exports = {};
const requirements = {};
vm.runInNewContext(ts.transpileModule(source('DancerMediaRequirements.tsx'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText, { exports: requirements, require: name => name === '@/src/lib/dancr/media-limits' ? mediaLimits : name.endsWith('.css') ? {} : require(name) });
vm.runInNewContext(ts.transpileModule(source('DancerMediaUploadRules.tsx'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText, { exports, require: name => name === './DancerMediaRequirements' ? requirements : name.endsWith('.css') ? {} : require(name) });
const render = props => renderToStaticMarkup(React.createElement(exports.default, props));

for (const kind of ['photo', 'video']) test(kind + ' rules start collapsed with a reading prompt and visible limits', () => {
 const html = render({kind});
 const disclosure = html.match(/<details\b([^>]*)>([\s\S]*?)<\/details>/);
 assert.ok(disclosure);
 assert.doesNotMatch(disclosure[1], /\bopen\b/);
 const summary = disclosure[2].match(/^<summary>([\s\S]*?)<\/summary>/)?.[1];
 assert.ok(summary);
 assert.match(summary, kind === 'photo' ? /Photo rules/ : /Video rules/);
 assert.match(summary, /Read before submitting/);
 assert.doesNotMatch(summary, /<button|<input/);
 for (const rule of [/Only you, 18/, /backgrounds or reflections/, /Bikinis, lingerie &amp; thongs OK/, /Cover nipples\/private parts/, /No sex acts/, /No logos, watermarks, contact info/, /social.payment handles or QR codes/, /permission to share/, /No drugs, violence, threats, hate or sexual solicitation/]) assert.match(disclosure[2], rule);
 const limits = html.match(/<\/details><p>([^<]+)<\/p>/)?.[1];
 assert.ok(limits);
 assert.match(limits, kind === 'photo' ? /JPEG, PNG, WebP, HEIC\/HEIF/ : /MP4, WebM, MOV/);
 assert.match(limits, kind === 'photo' ? /25 MB\/photo/ : /1–30 sec\/video/);
 assert.match(limits, /Approval required/);
 assert.match(html, /<span[^>]*>3 photos · 1 video · Extras optional<\/span>/);
 assert.doesNotMatch(html, /Required uploads/i);
});

test('the signup banner explains approval without repeating the section counts', () => {
  const summary = progress => renderToStaticMarkup(React.createElement(requirements.default,{progress})).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  for (const progress of [null, {photos:0,videos:0,hasMain:false}, {photos:3,videos:null,hasMain:true},
    {photos:3,videos:1,hasMain:true}, {photos:7,videos:2,hasMain:true}]) {
    assert.equal(summary(progress), 'Only approved photos and videos are visible to guests.');
  }
});

for (const kind of ['photo', 'video']) test('compact ' + kind + ' picker keeps limits and policy inside the disclosure', () => {
  const html = render({kind,compact:true,videoLimitMB:kind==='video'?100:undefined});
  assert.doesNotMatch(html,/dancer-media-required-summary|Extras optional|<\/details><p>/);
  const rules = html.match(/<details[^>]*>([\s\S]+?)<\/details>/)[1];
  assert.match(rules,kind==='video'?/MP4, WebM, MOV · 1–30 sec\/video · 100 MB max · 9:16 portrait/:/HEIC\/HEIF · 25 MB\/photo/);
  assert.match(rules,/Only you, 18/);assert.match(rules,/Approval required/);
});

test('the summary border turns green only while both upload requirements are met', () => {
 const states = [
  { photos:2, videos:0, complete:false },
  { photos:3, videos:0, complete:false },
  { photos:3, videos:1, complete:true },
  { photos:2, videos:1, complete:false },
  { photos:3, videos:1, hasMain:false, complete:false },
 ];
 for (const {photos,videos,hasMain=true,complete} of states) {
  const html = render({kind:'photo',progress:{photos,videos,hasMain}});
  const banner = html.match(/<div class="dancer-media-required-summary"[^>]*>/)[0];
  assert.equal(banner.includes('data-complete="true"'),complete);
  assert.doesNotMatch(html,/Requirements met/);
 }
 const css = source('dancer-media-upload-rules.css');
 assert.equal(rule(css,'.dancer-media-required-summary[data-complete]')['border-left-color'],'var(--dancr-color-success)');
 assert.equal(rule(source('dancer-onboarding-compact.css'),'.dancer-setup-media h4 > small[data-complete]').color,'var(--dancr-color-success)');
});
test('face-photo rules retain the clear face requirement', () => {
 assert.match(render({kind:'photo',facePhoto:true}), /Keep your face clearly visible/);
 assert.doesNotMatch(render({kind:'photo'}), /Keep your face clearly visible/);
});

test('every dancer upload entry includes rules for its own media type', () => {
  for (const panel of ['DancerPhotoPanel.tsx', 'DancerMainPhotoPanel.tsx']) {
    assert.match(source(panel), /<DancerMediaUploadRules kind="photo"[\s/]/);
  }
  // Avatars now crop an approved main photo rather than accepting another upload.
  assert.doesNotMatch(source('DancerAvatarPanel.tsx'), /type="file"/);
  assert.match(source('DancerTvStudio.tsx'), /<DancerMediaUploadRules kind="video" compact=\{inlineLibrary\}/);
});

function rule(css, suffix) {
  let match;
  postcss.parse(css).walkRules(item => { if (item.selector.endsWith(suffix)) match = item; });
  assert.ok(match, suffix);
  return Object.fromEntries(match.nodes.filter(node => node.type === 'decl').map(node => [node.prop, node.value]));
}

test('Save & continue uses a muted surface until the profile media form can submit', () => {
  const css = source('dancer-onboarding-compact.css');
  const button = '#dancer-profile-media #dancer-onboarding-agreement-button';
  const disabled = rule(css, button + ':disabled');
  assert.equal(disabled.background, 'var(--dancr-color-surface-card)');
  assert.equal(disabled.color, 'var(--dancr-color-text-muted)');
  assert.ok(Number(disabled.opacity) >= 0.65 && Number(disabled.opacity) <= 0.7);
  assert.equal(rule(css, button + ':disabled:not([aria-busy="true"])').cursor, 'not-allowed');
  assert.equal(rule(css, button).background, 'var(--dancr-color-brand-primary)');
});

test('signup reserves the same space for the first-photo hint and the avatar controls', () => {
  const css = source('dancer-onboarding-compact.css');
  const header = rule(css, '.dancer-setup-media :is(.dancer-setup-photo-hint, .dancer-media-identity-controls > summary)');
  assert.equal(header['min-height'], '64px');
  assert.equal(header['box-sizing'], 'border-box');
  assert.equal(rule(source('dancer-media-library.css'), '.profile-upload-items .dancer-media-slot-add').border, '1px dashed var(--dancr-color-border)');
});

test('signup aligns the main photo status and actions and uses a secondary Replace button', () => {
  const css = source('dancer-media-identity-card.css');
  const setup = '.dancer-setup-media #dancer-required-photos ';
  const column = rule(css, setup + ':is(.dancer-main-photo-state,.dancer-main-photo-actions)');
  const buttons = rule(css, setup + '.dancer-main-photo-actions button');
  assert.equal(rule(css, setup + '.dancer-main-photo-copy')['align-items'], 'center');
  assert.equal(column.width, 'min(100%, 12rem)');
  assert.equal(column['text-align'], 'center');
  assert.equal(buttons.width, '100%');
  assert.equal(buttons['text-align'], 'center');
  assert.equal(buttons['min-height'], '44px');
  assert.equal(rule(css, setup + '.dancer-setup-replace-photo').background, 'var(--dancr-color-control-secondary)');
  assert.equal(rule(css, setup + '.dancer-setup-remove-photo').color, 'var(--dancr-color-danger)');
});

test('the signup strip scrolls sideways without reserving space for a menu', () => {
  const css = source('dancer-onboarding-compact.css');
  const strip = rule(css, '.dancer-setup-media .profile-upload-items[data-setup-strip]');
  assert.equal(strip['grid-template-columns'], 'none');
  assert.equal(strip['grid-auto-flow'], 'column');
  assert.equal(strip['overflow-x'], 'auto');
  assert.equal(strip['scroll-snap-type'], 'x proximity');
  assert.equal(rule(css, '[data-setup-strip] > li')['scroll-snap-align'], 'start');
  assert.doesNotMatch(css, /dancer-thumbnail-menu/);
  assert.equal(rule(css, '.dancer-setup-media-actions > button')['min-height'], '44px');
});

test('setup fills three columns until there are extras and collapses settings into a single row', () => {
  const css = source('dancer-onboarding-compact.css');
  const initial = rule(css, '[data-setup-strip]:not(:has(> li:nth-child(4)))');
  assert.equal(initial['grid-template-columns'], 'repeat(3, minmax(0, 1fr))');
  const account = postcss.parse(css).nodes.flatMap(node => node.nodes ?? [])
    .find(node => node.selector === '#dancer-dashboard details#dancer-account');
  assert.ok(account);
  const summary = rule(account.toString(), '& > summary');
  assert.equal(summary['min-height'], '52px');
  assert.equal(summary.background, 'transparent');
  assert.equal(rule(account.toString(), '&:not([open]) > summary .venue-dashboard-section-copy > span').display, 'none');
});

test('signup upload progress sits on the bottom edge and retry controls keep their own space', () => {
  const css = source('dancer-media-library.css');
  const progress = rule(css, '.dancer-setup-media .dancer-media-slot-progress:has(> .dancer-upload-progress)');
  assert.equal(progress.bottom, '0');
  assert.equal(progress['pointer-events'], 'none');
  assert.equal(rule(css, '.dancer-setup-media .dancer-media-slot-progress > .dancer-upload-progress').height, '4px');
  assert.equal(rule(css, '.dancer-setup-media .dancer-media-slot-progress').bottom, '0');
});

test('signup badges use the full width at the bottom of each card', () => {
  const css = source('dancer-media-library.css');
  const badge = '.dancer-media-status-badge[data-text]';
  const setup = '.dancer-setup-media ' + badge;
  const target = rule(css,'.dancer-setup-media .profile-upload-preview > ' + badge);
  const face = rule(css,setup + ' .dancer-media-status-face');
  assert.equal(target.bottom, '0');
  assert.equal(target.right, '0');
  assert.equal(face.bottom, '10px');
  assert.equal(rule(css,setup + ' > summary').width,'100%');
  assert.equal(face.left, '4px');
  assert.equal(face['font-size'], 'clamp(10px,9cqw,11px)');
  assert.equal(rule(css,'#dancer-dashboard ' + badge + ' .dancer-media-status-face')['white-space'], 'nowrap');
  assert.equal(rule(css,"[data-status='pending'] .dancer-media-status-face").color,'var(--dancr-color-warning)');
  assert.equal(rule(css,"[data-status='approved'] .dancer-media-status-face").color,'var(--dancr-color-success)');
});

test('Ready for review is centered at the bottom of signup cards in both the strip and full grid', () => {
  const css = source('dancer-media-library.css');
  const badge = '.dancer-media-status-badge[data-text]';
  const setup = '.dancer-setup-media ' + badge;
  const base = rule(css, setup + ' .dancer-media-status-face');
  const draft = rule(css, setup + "[data-status='draft'] .dancer-media-status-face");
  assert.equal(rule(css, '#dancer-dashboard ' + badge + ' .dancer-media-status-face').width, 'max-content');
  assert.equal(base['max-width'], 'calc(100% - 8px)');
  assert.equal(draft.right, base.left);
  assert.equal(draft['margin-inline'], 'auto');
});

test('signup shows the full draft and delayed labels on narrow cards and only shortens pending approval', () => {
  const css = source('dancer-media-library.css');
  const face = rule(css, ".dancer-setup-media .dancer-media-status-badge[data-text]:is([data-status='draft'],[data-status='needs_changes']) .dancer-media-status-face");
  assert.equal(face['white-space'], 'normal');
  assert.equal(face['text-wrap'], 'balance');
  const sheet = postcss.parse(css);
  const switches = [];
  sheet.walkAtRules('container', query => {
    query.walkRules(item => {
      if (/dancer-media-status-(short|full)$/.test(item.selector)) {
        switches.push([query.params, item.selector.split("'")[1], item.selector.endsWith('short'), item.first.value]);
      }
    });
  });
  assert.deepEqual(switches, [
    ['(max-width:103px)','pending',false,'none'], ['(max-width:103px)','pending',true,'inline'],
  ]);
});

test('photo and video pickers put Gallery and Camera side by side with room for wrapped text', () => {
  const css = source('dancer-media-library.css');
  const grid = rule(css, '.dancer-media-source-sheet :is(.photo-source-grid,.tv-video-source-grid)');
  const button = rule(css, '.dancer-media-source-sheet :is(.photo-source-action,.tv-video-source-action)');
  assert.equal(grid['grid-template-columns'], 'repeat(2,minmax(0,1fr))');
  assert.equal(button['grid-template-columns'], 'minmax(0,1fr)');
  assert.equal(button['text-align'], 'center');
  assert.equal(button['white-space'], 'normal');
  assert.equal(button.height, 'auto');
});

test('media pickers dim the page, soften permission text and keep the amber rules prompt', () => {
  const css = source('dancer-media-library.css');
  assert.equal(rule(css, 'dialog.dancer-media-source-sheet::backdrop').background, 'rgba(0,0,0,.6)');
  assert.equal(rule(css, '.dancer-media-source-sheet .tv-check > span')['font-weight'], '500');
  assert.equal(rule(source('dancer-media-upload-rules.css'), '.dancer-media-rules-prompt').color, 'var(--dancr-color-warning)');
});

test('video upload styling keeps unboxed permission rows and shared button fills in both editors', () => {
  for (const file of ['dancer-profile-workspace.css', 'dancer-profile-builder-polish.css']) {
    const css = source(file);
    const consent = rule(css, '.tv-check');
    assert.equal(consent.border, '0');
    assert.equal(consent.background, 'transparent');
    assert.equal(consent.padding, '2px 0');
    assert.equal(consent.color, '#e8e5ef');
    assert.equal(consent['min-height'], '44px');
    const action = rule(css, '.tv-upload-form .tv-video-source-action');
    assert.equal(action['min-height'], '44px');
    assert.equal(action['white-space'], 'normal');
    assert.equal(action.background, 'linear-gradient(var(--dancr-color-control-secondary),var(--dancr-color-control-secondary))');
    const primary = rule(css, '.tv-video-source-action.tv-video-source-library[aria-disabled="false"]:not(:disabled)');
    assert.equal(primary.background, 'linear-gradient(var(--dancr-color-control-secondary),var(--dancr-color-control-secondary))');
    assert.equal(primary.color, '#fff');
  }
});

test('video footer is compact and retains actual format, orientation, duration and size limits', () => {
  const studio = source('DancerTvStudio.tsx');
  const footer = studio.match(/<small className="tv-upload-requirements">([\s\S]*?)<\/small>/)[1];
  assert.match(footer, /Portrait crop \(9:16\) · MP4, WebM, MOV/);
  assert.match(footer, /1–\{VIDEO_UPLOAD_MAX_SECONDS\} sec/);
  assert.match(footer, /\{VIDEO_UPLOAD_MAX_BYTES \/ \(1024 \* 1024\)\} MB max/);
  assert.doesNotMatch(footer, /<br|Select multiple/);
  assert.doesNotMatch(studio, /Add videos now or later\./);
  postcss.parse(source('dancer-media-upload-rules.css'));
});

test('permission, footer and enabled button colors have readable text contrast', () => {
  const luminance = hex => {
    const rgb = hex.match(/\w\w/g).map(value => parseInt(value, 16) / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
    return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
  };
  for (const [foreground, background] of [['e8e5ef', '0b0b10'], ['c1bdcc', '0b0b10'], ['bdb7c8', '121016'], ['ffffff', '6d28d9']]) {
    const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
    assert.ok((values[0] + .05) / (values[1] + .05) >= 4.5, `${foreground} on ${background}`);
  }
});

test("dashboard status labels stay centered at the bottom of both media layouts", () => {
  const face = rule(source("dancer-media-library.css"), ".dancer-profile-workspace:not([data-onboarding]) .dancer-setup-media .profile-upload-preview > .dancer-media-status-badge[data-text] .dancer-media-status-face");
  assert.equal(face.right,"4px");
  assert.equal(face["margin-inline"],"auto");
  assert.equal(face.bottom,"6px");
});
