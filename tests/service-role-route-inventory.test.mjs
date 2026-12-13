import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const projectRoot = process.cwd();
const publicServiceRoleRoutes = new Set([
  "app/api/account-recovery/route.ts",
  "app/api/auth/route.ts",
  "app/api/customer/going/route.ts",
  "app/api/deals/[dealId]/shuttle/route.ts",
  "app/api/venues/[venueId]/shuttle/route.ts",
  "app/api/deals/redeem/[token]/route.ts",
  "app/api/deals/redemptions/[token]/events/route.ts",
  "app/api/dmca/notices/route.ts",
  "app/api/events/route.ts",
  "app/api/health/supabase/route.ts",
  "app/api/media/dancer-photo/route.ts",
  "app/api/media/dancer-video/route.ts",
  "app/api/nfc/[token]/route.ts",
  "app/api/reports/route.ts",
  "app/api/privacy-requests/route.ts",
  "app/api/venue/access-code/preview/route.ts",
  "app/api/venue/address-suggestions/route.ts",
  "app/api/venue/signup-requests/confirmation/route.ts",
  "app/api/venue/signup-requests/route.ts",
]);

const serviceRoleRoutes = walk(path.join(projectRoot, "app", "api"))
  .map(relative)
  .filter((routePath) => routePath.endsWith("/route.ts"))
  .filter((routePath) => read(routePath).includes("createAdminSupabaseClient"));
const adminRoutes = walk(path.join(projectRoot, "app", "api", "admin"))
  .map(relative)
  .filter((routePath) => routePath.endsWith("/route.ts"));

test("every active admin API route validates an authenticated active administrator", () => {
  const unprotected = adminRoutes.filter((routePath) => {
    const source = read(routePath);
    if (routePath === "app/api/admin/venues/table-qr/route.ts") {
      // admin-table-qr.test exercises both retired handlers and checks their 410 responses.
      return /\b(?:import|fetch|require)\b/.test(source) || !source.includes("status: 410,")
        || !source.includes("export { retiredTableQr as GET, retiredTableQr as POST };")
        || [...source.matchAll(/\bexport\b/g)].length !== 2;
    }
    return !source.includes("createRequestSupabaseContext") || !source.includes("requireAdmin(");
  });

  assert.deepEqual(unprotected, []);
});

test("every service-role API route has an explicit reviewed trust boundary", () => {
  const unclassified = serviceRoleRoutes.filter((routePath) => {
    const source = read(routePath);

    if (routePath.startsWith("app/api/admin/")) {
      return !/requireAdmin\(/.test(source);
    }

    if (routePath.startsWith("app/api/cron/")) {
      return !guardPrecedesServiceClient(source, "authorizeCronRequest(request)");
    }

    if (routePath === "app/api/stripe/webhook/route.ts") {
      return !/webhooks\.constructEvent\(/.test(source);
    }

    if (routePath === "app/api/ondato/webhook/route.ts") {
      return !guardPrecedesServiceClient(source, "if (!event) return NextResponse.json({ ok: false }, { status: 401 })")
        || !source.includes("verifyOndatoPayload(raw, request.headers, config)");
    }

    if (routePath === "app/api/health/ondato/route.ts") {
      return !guardPrecedesServiceClient(source, "const unauthorized = authorizeOndatoDiagnostics(request)")
        || !source.includes("return unauthorized;");
    }

    if (routePath === "app/api/vip/setup/route.ts") {
      return !guardPrecedesServiceClient(source, "const claim = readVipSetupToken(body.link)")
        || !source.includes("await enforcePublicRequestRateLimit(admin,")
        || !source.includes("await redeemVipSetupLink(admin, claim)");
    }

    if (routePath === "app/api/vip/confirmation/route.ts") {
      return !source.includes("await resolveVipInvitation(admin, body.token)")
        || !source.includes('.eq("email", email).is("accepted_at", null).is("revoked_at", null)')
        || !source.includes("await enforcePublicRequestRateLimit(admin,")
        || !source.includes("await sendVipSetupLink(admin,");
    }

    if (routePath.startsWith("app/api/public/") || publicServiceRoleRoutes.has(routePath)) {
      return false;
    }

    if (routePath === "app/api/venue/approval-login/route.ts") {
      return !guardPrecedesServiceClient(source, "readVenueReviewToken(body.link)")
        || !guardPrecedesServiceClient(source, "readVenueApprovalToken(body.link)")
        || !source.includes("await enforcePublicRequestRateLimit(admin,") || !source.includes("await redeemVenueApprovalLink(admin, claim)")
        || !source.includes("await redeemVenueReviewLink(admin, claim,");
    }
    if (routePath === "app/api/auth/notification-login/route.ts") {
      return !guardPrecedesServiceClient(source,"readNotificationEmailToken(body.link,body.to)")
        || !source.includes("await enforcePublicRequestRateLimit(admin,") || !source.includes("await redeemNotificationEmail(admin,claim,bearer,body.attempt)");
    }
    if (routePath === "app/api/auth/confirmation/route.ts") {
      return !source.includes("await enforcePublicRequestRateLimit(") || !source.includes('await sendPendingAccountEmail(createAdminSupabaseClient(), email, "confirmation")');
    }
    if (routePath === "app/api/auth/email-action/details/route.ts") {
      return !guardPrecedesServiceClient(source, "const claim = readEmailActionToken(body.link)")
        || !source.includes("await readBoundedJsonObject(request, { maxBytes: 2048,")
        || !source.includes("await getEmailActionDetails(createAdminSupabaseClient(), claim)");
    }
    if (routePath === "app/api/internal-tap/[id]/route.ts") {
      return !source.includes("verifyNtag424(") || !source.includes('"consume_internal_nfc_tap"')
        || !source.includes("await enforcePublicRequestRateLimit(admin,") || !source.includes("internalGrantCookie(");
    }
    if (routePath === "app/api/internal/[[...path]]/route.ts") {
      const scope = read("src/lib/dancr/internal-roster.ts");
      return !scope.includes("readInternalGrant(request, token)") || !source.includes("await internalScope(admin, request")
        || !scope.includes('createRequestSupabaseContext(request, { role: "venue" })')
        || !scope.includes('requireVenueAccess(client, auth.user.id, "view_roster")')
        || !scope.includes('.eq("token", token).eq("active", true).eq("kind", "table")');
    }

    return !/createRequestSupabaseContext\(request(?:\s*,\s*\{\s*(?:role:\s*"(?:customer|dancer|venue)"(?:\s*,\s*allow(?:AgeVerification|ProfileSetup):\s*true)?|active:\s*true)\s*\})?\)/.test(source);
  });

  assert.deepEqual(unclassified, []);
});

test("reviewed public exceptions still exist and still use the service-role client", () => {
  for (const routePath of publicServiceRoleRoutes) {
    assert.ok(serviceRoleRoutes.includes(routePath), `${routePath} must be re-reviewed if removed or renamed`);
  }
});

test("media route exceptions delegate to the checked delivery handler with an anonymous visibility client", () => {
  for (const kind of ['photo', 'video']) {
    const source = read(`app/api/media/dancer-${kind}/route.ts`);
    assert.ok(source.includes(`serveDancerMedia(request, '${kind}', { publicClient: createServerSupabaseClient(), admin: createAdminSupabaseClient()`));
  }
  const handler = read('src/lib/dancr/media-delivery.ts');
  assert.match(handler, /if \(params.has\('preview'\) && !preview\) return unavailable\(\)/);
  // The behavior tests in media-delivery-authorization.test.mjs verify that
  // both parallel checks must pass before Storage bytes can be downloaded.
  assert.match(handler, /const client = preview \? deps.admin : deps.publicClient/);
});

test("scheduled workers authorize before constructing a service-role client", () => {
  const cronRoutes = serviceRoleRoutes.filter((routePath) => routePath.startsWith("app/api/cron/"));
  assert.ok(cronRoutes.length > 0);
  for (const routePath of cronRoutes) {
    assert.equal(
      guardPrecedesServiceClient(read(routePath), "authorizeCronRequest(request)"),
      true,
      `${routePath} must authenticate before privileged work`,
    );
  }
});

function guardPrecedesServiceClient(source, guard) {
  const guardIndex = source.indexOf(guard);
  const clientIndex = source.indexOf("createAdminSupabaseClient()");
  return guardIndex >= 0 && clientIndex > guardIndex;
}

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(entryPath) : [entryPath];
  });
}

function relative(absolutePath) {
  return path.relative(projectRoot, absolutePath).replaceAll("\\", "/");
}

function read(relativePath) {
  return readFileSync(path.join(projectRoot, relativePath), "utf8");
}
