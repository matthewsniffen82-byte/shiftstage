import { displayModules } from "./dashboard-display.mjs";
import * as gridLoading from '../../src/lib/defer-media-load.ts';
import * as dashboardUI from '../../app/components/dashboard-ui.ts';
import { refreshButtonModule } from './refresh-button.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import ts from 'typescript';
import * as dashboard from '../../src/lib/dancr/vip-dashboard.ts';
import * as types from '../../src/lib/dancr/vip-types.ts';
import * as draftStorage from '../../src/lib/dancr/vip-draft-storage.ts';
import * as markets from '../../src/lib/dancr/markets.ts';
import * as schedule from '../../src/lib/dancr/schedule.ts';
import * as calendar from '../../src/lib/dancr/vip-calendar.ts';

const require = createRequire(import.meta.url);
export function compileVip(file, dependencies = {}, globals = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText, { exports, Date, Intl, Error, URLSearchParams, AbortController, crypto: { randomUUID }, console,
    require: name => dependencies[name] ?? displayModules[name] ?? (name === './markets' ? markets : name === './schedule' ? schedule
      : name === '@/src/lib/defer-media-load' ? gridLoading
      : name === "../components/dashboard-ui" ? dashboardUI
      : name === "../components/dashboard-dialog" ? { confirmDashboardAction: globals.window?.confirm }
      : name === './VipDancerPhoto' ? { __esModule: true, default: 'span' } : name === '../components/RefreshButton' ? refreshButtonModule : name === '@/app/components/EmailNotificationGuidance'
      ? compileVip('app/components/EmailNotificationGuidance.tsx')
      : name === '../dashboard/useNotificationEmailArrival'
      ? compileVip('app/dashboard/useNotificationEmailArrival.ts', { react: dependencies.react ?? require('react') }, globals)
      : name === './useVipElementHeight'
      ? compileVip('app/vip/useVipElementHeight.ts', { react: dependencies.react ?? require('react') }, globals)
      : ['node:crypto', 'react', 'react/jsx-runtime'].includes(name) ? require(name) : {}), ...globals });
  return exports;
}
export const guest = { id: 'guest-1', role: 'customer', email: 'guest@example.test' };
export const venues = [
  { id: 'venue-1', name: 'The Velvet Room', guestName: 'Jordan', timezone: 'America/Los_Angeles' },
  { id: 'venue-2', name: 'Midnight Lounge', guestName: 'Jordan', timezone: 'America/New_York' },
];
export const dancers = [
  { id: 'dancer-1', stage_name: 'Aria', working_now: true },
  { id: 'dancer-2', stage_name: 'Nova', working_now: false },
  { id: 'dancer-3', stage_name: 'Sapphire', working_now: true },
];
export const state = (venueId = venues[0].id, changes = {}) => ({ venues, selectedVenueId: venueId, dancers, requests: [], hasMore: false,
  summary: { pending: 2, upcoming: 0, nextVisit: null }, requestCount: 0, ...changes });

// Component events with in-memory responses only: no browser journeys, server, or network.
export function dashboardHarness({ hash = '', search = '', initialVenueId = '', storage = new Map(), confirm, request = async url => state(new URL(url, 'https://example.test').searchParams.get('venueId') || venues[0].id) } = {}) {
  const slots = [], listeners = new Map(), calls = [], writes = [], vipNavigation = [], feedbackEvents = [], intervals = new Map(), timers = new Map();
  let now = Date.now();
  let cursor = 0, dirty = true, effects = [], tree, currentAccount = guest;
  const react = {
    useState(initial) {
      const i = cursor++;
      slots[i] ||= { value: typeof initial === 'function' ? initial() : initial };
      return [slots[i].value, next => { const value = typeof next === 'function' ? next(slots[i].value) : next;
        if (!Object.is(value, slots[i].value)) { slots[i].value = value; dirty = true; } }];
    },
    useRef(initial) { const i = cursor++; return slots[i] ||= { current: initial }; },
    useEffect(effect, deps) {
      const i = cursor++, previous = slots[i];
      if (!previous || deps.some((value, j) => !Object.is(value, previous.deps[j]))) {
        effects.push(() => { previous?.cleanup?.(); slots[i] = { deps, cleanup: effect() }; });
      }
    },
  };
  const window = { confirm, location: new URL('https://example.test/vip' + search + hash), history: { replaceState: (_, __, value) => {
      writes.push(value); window.location = new URL(value, window.location.href);
    } },
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    setTimeout: (callback, delay) => { const id = Symbol(); timers.set(id, { callback, at: now + delay }); return id; }, clearTimeout: id => timers.delete(id),
    setInterval: callback => { const id = intervals.size + 1; intervals.set(id, callback); return id; }, clearInterval: id => intervals.delete(id),
    addEventListener: (name, cb) => listeners.set(name, cb), removeEventListener: name => listeners.delete(name) };
  const document = { visibilityState: 'visible', addEventListener: (name, cb) => listeners.set(name, cb), removeEventListener: name => listeners.delete(name) };
  const RequestCards = compileVip('app/vip/VipRequests.tsx', { '@/src/lib/dancr/vip-types': types, '@/src/lib/dancr/vip-calendar': calendar }).default;
  const Planner = compileVip('app/vip/VipPlan.tsx', { '@/src/lib/dancr/vip-types': types, '@/src/lib/dancr/vip-dashboard': dashboard,
    '@/app/components/NotificationIcon': { __esModule: true, default: 'svg' } }).default;
  const { VipWorkingFollowing } = compileVip('app/vip/VipMyDancers.tsx', { '@/src/lib/dancr/vip-dashboard': dashboard });
  const notices = [];
  const feedback = {
    dismiss() {}, clearNotices() { notices.length = 0; },
    toast(message, options) { notices.push({ message, options }); },
    show(anchor, message, fallback, options) { notices.push({ anchor, message, fallback, options }); },
  };
  const Component = compileVip('app/vip/VipDashboard.tsx', {
    '@/public/profile-action-feedback': { __esModule: true, default: feedback },
    '../components/DashboardCloseButton': { DashboardCloseButton: 'dashboard-close-button' },
    '../components/DashboardHelp': { __esModule: true, default: 'dashboard-help' },
    react, 'next/link': { __esModule: true, default: 'a' }, 'next/dynamic': { __esModule: true, default: () => Planner },
    '@/app/dashboard/dashboard-session': { readSession: () => ({ account: currentAccount }), requestDashboardJson: (url, options) => { calls.push({ url, options }); return request(url, options); } },
    '@/src/lib/dancr/vip-dashboard': dashboard, './VipRequests': { __esModule: true, default: RequestCards }, './VipAccountPanel': { __esModule: true, default: 'vip-account-settings' },
    './VipMyDancers': { __esModule: true, VipWorkingFollowing },
    './VipNotificationPreferences': compileVip('app/vip/VipNotificationPreferences.tsx', {
      'next/dynamic': { __esModule: true, default: () => 'shared-preferences' },
    }),
    '../internal/FullProfileDialog': { ClubProfileDialog: 'profile-viewer' },
    '@/app/dashboard/DashboardShared': { NotificationPanel: 'vip-notifications' },
    '@/src/lib/dancr/vip-draft-storage': draftStorage,
    '@/src/lib/dancr/browser-session': { rememberVipDashboard: (accountId, venueId) => vipNavigation.push({ accountId, venueId }) },
  }, { window, document, URL, Date: class extends Date { static now() { return now; } } }).default;
  const props = { initialVenueId, account: guest, signingOut: false, onSignOut: async () => {} };
  function render() {
    dirty = true;
    for (let i = 0; dirty && i < 30; i++) {
      dirty = false; cursor = 0; effects = []; tree = Component(props);
      for (const node of nodes()) if (node.props?.role === 'status' && node.props.ref) node.props.ref.current = {
        scrollIntoView: options => feedbackEvents.push({ type: 'scroll', id: node.props.id, options }),
        focus: options => feedbackEvents.push({ type: 'focus', id: node.props.id, options }),
      };
      effects.forEach(cb => cb());
    }
    assert.equal(dirty, false, 'component effects settle'); return tree;
  }
  function nodes(node = tree) { return node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).filter(Boolean).flatMap(child => nodes(child))] : []; }
  async function settle() { for (let i = 0; i < 6; i++) { await Promise.resolve(); render(); } return tree; }
  function navigate(view) { nodes().find(node => node.props?.['aria-controls'] === `vip-panel-${view}`).props.onClick(); render(); }
  render();
  return { notices, calls, writes, vipNavigation, feedbackEvents, nodes, render, settle, navigate, storage, intervals, tree: () => tree,
    planner: () => nodes().find(node => node.type === Planner),
    profileViewer: () => nodes().find(node => node.type === 'profile-viewer'),
    workingFollowing: () => nodes().find(node => node.type === VipWorkingFollowing),
    requests: () => nodes().find(node => node.type === RequestCards),
    advance(ms) { now += ms; for (const [id, timer] of timers) if (timer.at <= now) { timers.delete(id); timer.callback(); } render(); },
    event(name, event) { listeners.get(name)?.(event); render(); },
    visible(value) { document.visibilityState = value ? 'visible' : 'hidden'; },
    tick() { intervals.forEach(callback => callback()); render(); },
    session(account) { currentAccount = account; },
    hash(value) { window.location.hash = value; listeners.get('hashchange')?.(); render(); },
    unmount() { slots.forEach(slot => slot?.cleanup?.()); },
  };
}
