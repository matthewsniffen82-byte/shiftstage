import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { confirmDashboardAction, promptDashboardAction, showDashboardMessage } from "../app/components/dashboard-dialog.ts";
import { dashboardBadge, switchDashboardTab } from "../app/components/dashboard-ui.ts";

function installDocument(t) {
  const trigger = { isConnected: true, closest: () => null };
  const events = new EventTarget();
  let modal;
  let onMutation;
  function element(tagName) {
    return {
      tagName, children: [], attrs: {},
      append(...items) { this.children.push(...items); },
      setAttribute(key, value) { this.attrs[key] = value; },
      showModal() { this.open = true; },
      close() { this.open = false; },
      select() { this.selected = true; },
      focus() { this.focused = true; },
      remove() { modal = null; },
    };
  }
  const document = { activeElement: trigger, createElement: element, body: { append(node) { modal = node; } } };
  class Observer {
    constructor(callback) { onMutation = callback; }
    observe() {}
    disconnect() { onMutation = null; }
  }
  for (const [key, value] of Object.entries({ document, window: events, MutationObserver: Observer })) {
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => { delete globalThis[key]; });
  }
  return {
    events, trigger, document, update: () => onMutation(),
    get modal() { return modal; },
    get form() { return modal.children[0]; },
    submit() { this.form.onsubmit({ preventDefault() {} }); },
  };
}

test("a destructive decision defaults to Cancel, cannot stack and resolves once", async t => {
  const ui = installDocument(t);
  const answer = confirmDashboardAction("Remove <club>?", "Remove club", true);
  const form = ui.form;
  assert.equal(ui.modal.open, true);
  assert.equal(ui.modal.attrs["aria-labelledby"], form.children[0].id);
  assert.equal(ui.modal.attrs["aria-describedby"], form.children[1].id);
  assert.equal(form.children[1].textContent, "Remove <club>?");
  const [cancel, remove] = form.children.at(-1).children;
  assert.equal(cancel.autofocus, true);
  assert.equal(remove.className, "decision-danger");
  assert.equal(await confirmDashboardAction("Duplicate?", "Remove club", true), false);
  cancel.onclick();
  assert.equal(await answer, false);
  assert.equal(ui.modal, null);
  const next = confirmDashboardAction("Publish?", "Publish");
  ui.submit();
  assert.equal(await next, true);
  assert.equal(ui.modal, null);
});

test("prompts require text, retain the exact typed name, and cancel on navigation", async t => {
  const ui = installDocument(t);
  const options = { field: "Club name", action: "Delete club", danger: true };
  const answer = promptDashboardAction("Confirm deletion", options);
  const input = ui.form.children[2].children[0];
  assert.equal(input.required, true);
  assert.equal(input.value, "");
  input.value = "   ";
  ui.submit();
  assert.ok(ui.modal.open);
  input.value = "Club A ";
  ui.submit();
  assert.equal(await answer, "Club A ");
  const rename = promptDashboardAction("Rename", { action: "Save", field: "Table number", initial: "42" });
  assert.equal(ui.form.children[2].children[0].value, "42");
  ui.events.dispatchEvent(new Event("hashchange"));
  assert.equal(await rename, null);
});

test("Escape, an unmounted control and a stale submit cannot approve a request", async t => {
  const ui = installDocument(t);
  const first = confirmDashboardAction("Allow?", "Allow");
  ui.modal.oncancel();
  assert.equal(await first, false);
  const second = confirmDashboardAction("Allow?", "Allow");
  ui.trigger.isConnected = false;
  ui.update();
  assert.equal(await second, false);
  const third = confirmDashboardAction("Allow?", "Allow");
  ui.submit();
  assert.equal(await third, false);
  const message = showDashboardMessage("Check your account.");
  assert.equal(ui.form.children.at(-1).children.length, 1);
  ui.submit();
  await message;
});

test("tab visits restore the correct position without leaking across dashboards", t => {
  const ui = installDocument(t);
  const positions = [];
  const focus = [];
  Object.assign(ui.events, { scrollY: 700, requestAnimationFrame: callback => callback(), scrollTo: ({ top }) => positions.push(top) });
  ui.document.getElementById = id => ({ focus: () => focus.push(id) });
  const nav = { isConnected: true, matches: () => false };
  switchDashboardTab(nav, "home", "account", "account-panel");
  ui.events.scrollY = 250;
  switchDashboardTab(nav, "account", "home", "home-panel");
  switchDashboardTab({ ...nav, matches: () => true }, "home", "account", "club-panel");
  assert.deepEqual(positions, [0, 700, 0]);
  assert.deepEqual(focus, ["account-panel", "home-panel"]);
  assert.deepEqual([0, 1, 99, 100, null].map(dashboardBadge), ["0", "1", "99", "99+", "—"]);
});

test("dashboard components use shared confirmations and refresh controls", () => {
  for (const folder of ["admin", "dashboard", "vip", "internal", "pickups"]) {
    const root = new URL("../app/" + folder + "/", import.meta.url);
    for (const file of readdirSync(root).filter(file => file.endsWith(".tsx"))) {
      const source = readFileSync(new URL(file, root), "utf8");
      assert.doesNotMatch(source, /window\.(confirm|alert|prompt)\(/, file);
      assert.doesNotMatch(source, />Refresh(?: [^<{}]*)?<\/button>/, file);
    }
  }
});
