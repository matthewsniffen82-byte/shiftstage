import { isActiveNfcPresence } from "@/src/lib/dancr/shift-presence";
import { isPublicVenueRow } from "@/src/lib/dancr/venue-public-visibility";
import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { apiError } from "@/src/lib/api";
import { readBoundedJsonObject } from "@/src/lib/bounded-json-body";
import { requireSameOriginJsonMutation } from "@/src/lib/security/browser-mutation";
import {
  cancelAnonymousGoing,
  cancelGoing,
  markAnonymousGoing,
  markGoing,
} from "@/src/lib/dancr/customer";
import { isPublicDancerProfileEligible } from "@/src/lib/dancr/profile-approval";
import {
  enforcePublicRequestRateLimit,
  PublicRequestRateLimitError,
} from "@/src/lib/dancr/public-request-rate-limit";
import { createAdminSupabaseClient } from "@/src/lib/supabase/admin";
import {
  type RequestSupabaseContext,
  createRequestSupabaseContext,
  getBearerToken,
  isRequestAuthenticationRequired,
} from "@/src/lib/supabase/request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VISITOR_COOKIE = "dancr_going_visitor";
const VISITOR_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;
// Postgres also accepts the deterministic UUIDs used by seeded club shifts.
const UUID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const VISITOR_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;
const MAX_GOING_BODY_BYTES = 4_096;

type GoingIdentity = {
  session?: RequestSupabaseContext["session"];
  customerId: string | null;
  visitorTokenHash: string | null;
  newVisitorToken: string | null;
};

export async function GET(request: Request) {
  try {
    const shiftId = new URL(request.url).searchParams.get("shiftId")?.trim() || "";
    if (!UUID_PATTERN.test(shiftId)) {
      return NextResponse.json({ ok: false, error: "Valid shiftId is required." }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    await requirePublicShift(admin, shiftId);
    const identity = await resolveGoingIdentity(request, false);
    const [going, goingCount] = await Promise.all([
      identity.customerId || identity.visitorTokenHash
        ? isIdentityGoing(admin, identity, shiftId)
        : Promise.resolve(false),
      countShiftGoingSignals(admin, shiftId),
    ]);

    return NextResponse.json(
      { ok: true, going, goingCount, anonymous: !identity.customerId, session: identity.session },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return apiError(error, "Unable to load going signal.");
  }
}

export async function POST(request: Request) {
  try {
    requireSameOriginJsonMutation(request);
    // Signed-in account checks inspect a clone to distinguish adding a plan from withdrawing one.
    const identity = await resolveGoingIdentity(request, true);
    const body = await readBoundedJsonObject(request, {
      maxBytes: MAX_GOING_BODY_BYTES,
      invalidMessage: "Invalid going request.",
      tooLargeMessage: "Going request is too large.",
    });
    const shiftId = typeof body?.shiftId === "string" ? body.shiftId.trim() : "";
    const going = body?.going !== false;

    if (!UUID_PATTERN.test(shiftId)) {
      return NextResponse.json({ ok: false, error: "Valid shiftId is required." }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    await requirePublicShift(admin, shiftId);
    await enforcePublicRequestRateLimit(admin, {
      namespace: "customer_going",
      request,
      subject: `${shiftId}:${identity.customerId || identity.visitorTokenHash || "anonymous"}`,
      windowSeconds: 60 * 60,
      ipLimit: 180,
      subjectLimit: 60,
    });

    if (identity.customerId) {
      if (going) await markGoing(admin, identity.customerId, shiftId);
      else await cancelGoing(admin, identity.customerId, shiftId);
    } else if (identity.visitorTokenHash) {
      if (going) await markAnonymousGoing(admin, identity.visitorTokenHash, shiftId);
      else await cancelAnonymousGoing(admin, identity.visitorTokenHash, shiftId);
    } else {
      throw new Error("Unable to identify this visitor.");
    }

    const goingCount = await countShiftGoingSignals(admin, shiftId);
    const response = NextResponse.json(
      { ok: true, going, goingCount, anonymous: !identity.customerId, session: identity.session },
      { headers: { "Cache-Control": "no-store" } },
    );
    if (identity.newVisitorToken) {
      response.cookies.set(VISITOR_COOKIE, identity.newVisitorToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: VISITOR_COOKIE_MAX_AGE,
      });
    }
    return response;
  } catch (error) {
    if (error instanceof PublicRequestRateLimitError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 429, headers: { "retry-after": String(error.retryAfterSeconds) } },
      );
    }
    return apiError(error, "Unable to update going signal.");
  }
}

async function resolveGoingIdentity(request: Request, createAnonymous: boolean): Promise<GoingIdentity> {
  const accessToken = getBearerToken(request);
  if (accessToken) {
    try {
      const { user, session } = await createRequestSupabaseContext(request);
      const renewed = session?.accessToken && session.accessToken !== accessToken ? session : undefined;
      return { customerId: user.id, visitorTokenHash: null, newVisitorToken: null, session: renewed };
    } catch (error) {
      if (!isRequestAuthenticationRequired(error)) throw error;
      // An expired session can still use the public action as an anonymous visitor.
    }
  }

  const existingToken = readCookie(request, VISITOR_COOKIE);
  const visitorToken = existingToken || (createAnonymous ? randomBytes(32).toString("base64url") : null);
  return {
    customerId: null,
    visitorTokenHash: visitorToken ? hashVisitorToken(visitorToken) : null,
    newVisitorToken: visitorToken && !existingToken ? visitorToken : null,
  };
}

async function requirePublicShift(
  admin: ReturnType<typeof createAdminSupabaseClient>,
  shiftId: string,
) {
  const { data, error } = await admin
    .from("shifts")
    .select(
      "id, status, ends_at, checked_in_at, checked_out_at, location_status, location_verification_expires_at, venues(is_active,has_active_club_deal), dancer_profiles(status, approved_at, venue_approved_at, disabled_at, verification_status, photo_review_status, is_public)",
    )
    .eq("id", shiftId)
    .maybeSingle();
  if (error) throw error;

  const dancer = Array.isArray(data?.dancer_profiles)
    ? data.dancer_profiles[0]
    : data?.dancer_profiles;
  const endsAt = data?.ends_at ? new Date(data.ends_at).getTime() : 0;
  if (
    !data ||
    data.status !== "posted" ||
    !isActiveNfcPresence(data) || !isPublicVenueRow(data.venues) ||
    !isPublicDancerProfileEligible(dancer) ||
    !Number.isFinite(endsAt) ||
    endsAt <= Date.now()
  ) {
    throw new Error("This shift is not available.");
  }
}

async function isIdentityGoing(
  admin: ReturnType<typeof createAdminSupabaseClient>,
  identity: GoingIdentity,
  shiftId: string,
) {
  let query = admin
    .from("going_signals")
    .select("id", { count: "exact", head: true })
    .eq("shift_id", shiftId);
  query = identity.customerId
    ? query.eq("customer_id", identity.customerId)
    : query.eq("visitor_token_hash", identity.visitorTokenHash);
  const { count, error } = await query;
  if (error) throw error;
  return (count || 0) > 0;
}

async function countShiftGoingSignals(
  admin: ReturnType<typeof createAdminSupabaseClient>,
  shiftId: string,
) {
  const { count, error } = await admin
    .from("going_signals")
    .select("id", { count: "exact", head: true })
    .eq("shift_id", shiftId);
  if (error) throw error;
  return count || 0;
}

function readCookie(request: Request, name: string) {
  const pair = (request.headers.get("cookie") || "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  if (!pair) return null;
  const encoded = pair.slice(name.length + 1);
  try {
    const value = decodeURIComponent(encoded);
    return VISITOR_TOKEN_PATTERN.test(value) ? value : null;
  } catch {
    return null;
  }
}

function hashVisitorToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
