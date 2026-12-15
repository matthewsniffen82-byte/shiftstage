import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import { PublicApiError } from "../api-error-policy";
import { resolveDealRedemptionAttribution, DealRedemptionAttributionError } from "./deal-redemption-attribution";
import { getActiveClubDealById } from "./deals";
import { isAdmissionMethod } from "./club-deal-transportation";
import { enforceDealGenerationRateLimit } from "./deal-redemption-actions";
import { PublicRequestRateLimitError } from "./public-request-rate-limit";
import { createAdminSupabaseClient } from "../supabase/admin";
import { createRequestSupabaseContext, getBearerToken } from "../supabase/request";
import { readVenueVideo } from "./venue-video-attribution";
import { normalizeGuestListDetails } from "./guest-list";
import { sendGuestVisitReceipt } from "./guest-visit-email";
import { venueUpdateReceiptLinks } from "./venue-update-opt-ins";
import { validateRequestTerms } from "./request-terms";
import { recordRequestTerms } from "./request-terms-server";

export const ADMISSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COOKIE = "mydancrAdmissionSession";
export const PASS_HEADERS = { "cache-control": "private, no-store, max-age=0", "referrer-policy": "no-referrer" };

export async function createAdmissionPass(request: Request, body: Record<string, unknown>) {
  const dealId = typeof body.dealId === "string" ? body.dealId : "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(dealId) || !isAdmissionMethod(body.transportation)
    || !["club_page", "dancer_profile"].includes(String(body.sourceType || "club_page"))) {
    throw new PublicApiError("INVALID_REQUEST", "Choose an offer and eligible arrival method.", 400);
  }
  const guest = normalizeGuestListDetails(body.guest);
  let receiptEmail = guest ? guest.email : typeof body.receiptEmail === "string" ? body.receiptEmail.trim() : "";
  if (receiptEmail && (receiptEmail.length > 254 || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(receiptEmail))) {
    throw new PublicApiError("INVALID_REQUEST", "Enter a valid receipt email or leave it blank.", 400);
  }
  if (guest) validateRequestTerms(body.termsAcceptance);
  if ((body.transportation === "guest_list" || body.guest !== undefined) && !guest) {
    throw new PublicApiError("INVALID_REQUEST", "Enter your name, phone, and a valid email if provided, then agree to share your details with the club.", 400);
  }
  // Guest identity comes from a private server-issued cookie, never a body ID.
  const cookie = request.headers.get("cookie")?.split(";").map(part => part.trim()).find(part => part.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);
  const sessionId = cookie && UUID.test(cookie) ? cookie : randomUUID();
  const admin = createAdminSupabaseClient();
  await enforceDealGenerationRateLimit(admin, request, dealId, sessionId);
  let customerId: string | null = null;
  let session;
  if (getBearerToken(request)) {
    const context = await createRequestSupabaseContext(request, { role: "customer" });
    customerId = context.user.id;
    if (!receiptEmail && context.user.email_confirmed_at) receiptEmail = context.user.email || "";
    session = context.session;
  }
  const deal = await getActiveClubDealById(admin, dealId);
  if (!deal) throw new PublicApiError("NOT_FOUND", "This offer is no longer available.", 404);
  const attribution = await resolveDealRedemptionAttribution(admin, {
    sourceType: body.sourceType === "dancer_profile" ? "dancer_profile" : "club_page",
    dancerId: typeof body.dancerId === "string" ? body.dancerId : null,
    attributionToken: typeof body.attributionToken === "string" ? body.attributionToken : "",
    venueId: deal.venueId, dealId,
  });
  const withUpdates = guest?.updates && (guest.updates.email || guest.updates.text);
  const acceptance = guest ? await recordRequestTerms(admin, body.termsAcceptance, {
    flow: "guest_list", action: "submit", reference: `${dealId}:${validateRequestTerms(body.termsAcceptance).id}`,
  }) : null;
  const { data, error } = await (admin as any).rpc(withUpdates ? "issue_guest_list_admission_pass_with_updates" : guest ? "issue_guest_list_admission_pass" : "issue_video_admission_pass", {
    p_token: randomBytes(32).toString("base64url"), p_deal_id: dealId,
    p_session_id: sessionId, p_customer_id: customerId,
    p_source: attribution.sourceType, p_dancer_id: attribution.dancerId,
    p_shift_id: attribution.shiftId, p_arrival_method: body.transportation,
    p_video_id: readVenueVideo(request, deal.venueId, process.env.DANCR_PUBLIC_RATE_LIMIT_SECRET),
    ...(guest ? { p_guest_name: guest.name, p_phone: guest.phone, p_email: guest.email || null, p_consent: true } : {}),
    ...(withUpdates ? { p_update_email: guest.updates!.email, p_update_text: guest.updates!.text, p_version: guest.updates!.version,
      p_email_token: randomBytes(32).toString("base64url"), p_text_token: randomBytes(32).toString("base64url") } : {}),
  });
  if (error) throw error;
  if (!data?.token || !ADMISSION_TOKEN_PATTERN.test(data.token)) throw new Error("Admission pass receipt missing.");
  const updates = withUpdates ? venueUpdateReceiptLinks(data.updates, guest.updates!) : [];
  if (receiptEmail && (!guest || data.guestListJoined === true)) {
    after(() => sendGuestVisitReceipt(admin, {
      kind: guest ? "guest_list" : "free_entry", email: receiptEmail,
      venueId: deal.venueId, passToken: data.token, request,
    }));
  }
  const response = NextResponse.json({ ok: true, passUrl: `/deals/pass/${data.token}`, expiresAt: data.expiresAt, guestListJoined: data.guestListJoined === true, acceptance, updates, session: session || null }, { headers: PASS_HEADERS });
  response.cookies.set(COOKIE, sessionId, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 365 * 86400 });
  return response;
}

export function admissionError(error: unknown) {
  if (error instanceof PublicRequestRateLimitError) return NextResponse.json({ ok: false, error: error.message }, { status: 429, headers: { ...PASS_HEADERS, "retry-after": String(error.retryAfterSeconds) } });
  if (error instanceof DealRedemptionAttributionError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status, headers: PASS_HEADERS });
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  const publicMessages = new Set([
    "Enter your guest-list details and agree to share them with the club.",
    "You already have a guest-list entry for this pass. Use the same guest details to reopen it.",
    "Check the admission pass details.", "This offer is no longer available.", "This club is unavailable.",
    "This admission pass is unavailable.", "This admission pass has expired or is no longer valid.",
    "Verify the guest arrival method before admitting them.", "This offer is outside its valid admission hours.",
    "This offer is not valid on this admission date.",
  ]);
  const message = error && typeof error === "object" && "message" in error ? String(error.message) : "";
  if (["22023", "23505", "42501"].includes(code)) return NextResponse.json({ ok: false, error: code === "23505" ? "Admission has already been redeemed at this club in the last 24 hours." : code === "42501" ? "Only authorized staff for this club can redeem this pass." : publicMessages.has(message) ? message : "This admission pass is unavailable." }, { status: code === "23505" ? 409 : code === "42501" ? 403 : 400, headers: PASS_HEADERS });
  return null;
}
