import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { requestRoleFixture } from "./helpers/request-role-fixture.mjs";
import { resolveApiError } from "../src/lib/api-error-policy.ts";
import * as presence from "../src/lib/dancr/shift-presence.ts";
import * as metadata from "../src/lib/security/safe-error-metadata.ts";

const code = ts.transpileModule(readFileSync("app/api/dancer/shifts/route.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
for (const method of ["POST", "PATCH", "DELETE"]) {
  for (const [role, status] of [["dancer", 410], ["customer", 403], [null, 401]]) {
    test(method + " requires dancer authorization before rejecting retired schedules for " + role, async () => {
      const auth = requestRoleFixture({ role: role || "dancer" });
      const exports = {};
      let writes = 0;
      const dependencies = {
        "next/server": { NextResponse: Response },
        "@/src/lib/api": { apiError(error, fallback) {
          const result = resolveApiError(error, fallback);
          return Response.json(result.body, { status: result.status });
        } },
        "@/src/lib/security/safe-error-metadata": metadata,
        "@/src/lib/dancr/shift-presence": presence,
        "@/src/lib/supabase/request": { createRequestSupabaseContext: auth.createContext },
        "@/src/lib/supabase/admin": { createAdminSupabaseClient() { writes++; throw Error("Unexpected write client"); } },
      };
      vm.runInNewContext(code, { exports, require(name) { assert.ok(name in dependencies, name); return dependencies[name]; } });
      for (const shiftDate of ["2026-10-04", "2026-02-30", null]) {
        const response = await exports[method](new Request("https://example.test/api/dancer/shifts", {
          method, headers: role ? { authorization: "Bearer synthetic" } : {}, body: JSON.stringify({ shiftDate }),
        }));
        assert.equal(response.status, status);
        if (status === 410) {
          assert.equal((await response.json()).code, "upcoming_shifts_retired");
          assert.match(response.headers.get("cache-control"), /no-store/);
        }
        assert.equal(writes, 0);
      }
    });
  }
}
