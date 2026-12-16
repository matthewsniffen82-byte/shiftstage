import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const jsx = (type, props) => ({ type, props });
const nodes = tree => tree && typeof tree === 'object' ? [tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes)] : [];
const settle = () => new Promise(resolve => setImmediate(resolve));

// Run a single component with controlled network responses and synthetic focus targets.
function fixture(file, name, initialProps) {
  let cursor, props = initialProps, elements;
  const slots = [], pending = [], effects = [], focused = [];
  const react = {
    useState(value) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = value;
      return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }];
    },
    useRef(current) { return slots[cursor++] ||= { current }; },
    useEffect(effect, deps) {
      const i = cursor++, old = slots[i];
      if (!old || deps.some((v, j) => v !== old.deps[j])) {
        effects.push(() => { old?.cleanup?.(); slots[i] = { deps, cleanup: effect() }; });
      }
    },
  };
  const session = { requestAdminJson: (url, { signal }) => new Promise((resolve, reject) => pending.push({ url, signal, resolve, reject })) };
  const exports = {};
  const code = ts.transpileModule(readFileSync('app/admin/' + file + '.tsx', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(code, {
    exports, AbortController, navigator: { userAgent: '' }, location: { hostname: 'example.test' },
    document: { addEventListener() {}, removeEventListener() {} },
    setTimeout: cb => cb(), clearTimeout() {},
    window: { requestAnimationFrame: cb => cb(), cancelAnimationFrame() {} },
    require: key => ({ react, './admin-session': session, 'react/jsx-runtime': { jsx, jsxs: jsx } })[key] || {},
  });
  function render(next) {
    props = { ...props, ...next };
    cursor = 0;
    for (const el of elements || []) if (el.props?.ref) el.props.ref.current = null;
    elements = nodes(exports[name](props));
    for (const el of elements) if (el.props?.ref) {
      el.props.ref.current = { closest: () => null, focus: () => focused.push(el), scrollIntoView() {} };
    }
    effects.splice(0).forEach(effect => effect());
  }
  render();
  return { pending, focused, render, find: type => elements.find(el => el.type === type) };
}

test('search distinguishes pending, no matches and retryable errors and ignores late results', async () => {
  const opened = [];
  const ui = fixture('AdminWorkspaceTools', 'AdminGlobalSearch', { onAccount() {}, onOpen: result => opened.push(result) });
  function type(value) { ui.find('input').props.onChange({ target: { value } }); ui.render(); }
  type(' a ');
  assert.equal(ui.pending.length, 0);
  type('table');
  type('nobody');
  assert.equal(ui.pending[0].signal.aborted, true);
  ui.pending[0].resolve({ results: [{ id: 'stale' }] });
  await settle(); ui.render();
  assert.equal(ui.find('p').props.children, 'Searching…');
  assert.equal(ui.find('ul'), undefined);
  ui.pending[1].resolve({ results: [] });
  await settle(); ui.render();
  assert.equal(ui.find('p').props.role, 'status');
  assert.match(ui.find('p').props.children, /No results found/);
  type('table');
  ui.pending[2].reject(new Error('Offline'));
  await settle(); ui.render();
  assert.equal(ui.find('p').props.role, 'alert');
  ui.find('button').props.onClick(); ui.render();
  const match = { id: 'one', type: 'table', venueId: 'club', label: 'Table 1' };
  ui.pending[3].resolve({ results: [match] });
  await settle(); ui.render();
  ui.find('button').props.onClick(); ui.render();
  assert.deepEqual(opened, [match]);
  assert.equal(ui.find('p'), undefined);
  assert.equal(ui.find('ul'), undefined);
});

test('Equipment focuses the requested row after loading, including repeat selections and absent rows', async () => {
  const target = { id: 'two', venueId: 'club' };
  const ui = fixture('AdminInternalNfcTables', 'default', { inline: true, venueId: 'club', searchTarget: target });
  const data = { venueId: 'club', links: [{ id: 'one', label: 'Table 1' }, { id: 'two', label: 'Table 2' }] };
  assert.equal(ui.focused.length, 0);
  for (let i = 0; i < 2; i++) {
    if (i) ui.render({ searchTarget: { ...target } });
    ui.pending[i].resolve(data);
    await settle(); ui.render();
    assert.equal(ui.focused.length, i + 1);
    assert.equal(nodes(ui.focused.at(-1)).find(el => el.type === 'strong').props.children, 'Table 2');
  }
  ui.render({ searchTarget: { id: 'gone', venueId: 'club' } });
  ui.pending[2].resolve(data);
  await settle(); ui.render();
  assert.equal(ui.focused.at(-1).props.role, 'status');
  assert.match(ui.focused.at(-1).props.children, /no longer listed/);
  assert.ok(ui.find('ul'));
});
