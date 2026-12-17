import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import * as displayTime from "../../src/lib/dancr/display-time.ts";

const require = createRequire(import.meta.url);
function component(name) {
  const source = readFileSync(new URL(`../../app/components/${name}.tsx`, import.meta.url), "utf8");
  const exports = {};
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, require: id => id === "@/src/lib/dancr/display-time" ? displayTime : require(id) });
  return exports;
}

export const displayModules = {
  "@/src/lib/dancr/display-time": displayTime,
  "../components/UpdatedTime": component("UpdatedTime"),
  "../components/DashboardEmptyState": component("DashboardEmptyState"),
};
