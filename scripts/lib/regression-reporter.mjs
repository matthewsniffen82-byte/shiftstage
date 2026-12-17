import { readFileSync } from "node:fs";
import { relative } from "node:path";

const ledger = JSON.parse(readFileSync(new URL("../../docs/release/phase-5-open-tests.json", import.meta.url)));
const key = (file, title) => JSON.stringify([file, title]);
const known = new Map(ledger.map(row => [key(row.file, row.title), row.id]));

// Secondary Node test reporter. The TAP stream and process exit status stay
// authoritative. A runtime failure in a known assertion is still unexpected.
export default async function* regressionReporter(events) {
  let inherited = 0;
  let unexpected = 0;
  for await (const { type, data } of events) {
    if (type !== "test:fail") continue;
    const file = data.file ? relative(process.cwd(), data.file).replaceAll("\\", "/") : "unknown";
    const error = data.details?.error;
    const assertion = error?.cause?.code === "ERR_ASSERTION" || error?.code === "ERR_ASSERTION";
    const id = assertion && known.get(key(file, data.name));
    if (id) inherited++;
    else unexpected++;
    yield (id || "UNCLASSIFIED") + " " + file + ":" + data.line + " " + data.name + "\n";
  }
  yield "Regression failures by test identity: " + inherited + " previously recorded, " + unexpected + " unclassified\n";
}
