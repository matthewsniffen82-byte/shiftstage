import type { SupabaseClient } from "@supabase/supabase-js";
import { mapApprovedVenue } from "./admin-venue-registration";
import { sendTransactionalEmail } from "./notification-delivery";
import { publicAppUrl } from "./public-app-url";
import { createVenueApprovalLink } from "./venue-approval-link";
import {
  createVenueSignupCredential,
  hashVenueClaimRequestIp,
} from "./venue-claims";
import { createRequestManager, removeUnsubmittedRequestManager, VenueRequestAccountUserError, venueRequestCredentials } from "./venue-request-account";
import { safeErrorMetadata } from "../security/safe-error-metadata";
import { enforcePublicRequestRateLimit } from "./public-request-rate-limit";
import { CLUB_MARKET_STATES, findAvailableMyDancrCity } from "./markets";

type DancrClient = SupabaseClient;

const MAX_REQUESTS_PER_IP_PER_DAY = 3;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const REQUEST_COLUMNS = `
  id,
  venue_name,
  street_address,
  city,
  state,
  postal_code,
  website,
  contact_name,
  contact_title,
  contact_email,
  requester_user_id,
  login_email,
  contact_phone,
  public_phone,
  message,
  status,
  matched_venue_id,
  access_code_id,
  referring_agent_id,
  referring_agent:sales_agents!venue_signup_requests_referring_agent_id_fkey(
    id,
    status,
    account:app_users!sales_agents_user_id_fkey(display_name, email)
  ),
  reviewed_by,
  review_notes,
  submitted_at,
  reviewed_at,
  updated_at
`;

export class VenueSignupRequestUserError extends Error {}

export type VenueSignupRequestInput = {
  loginEmail?: unknown;
  password?: unknown;
  confirmPassword?: unknown;
  venueName?: unknown;
  streetAddress?: unknown;
  city?: unknown;
  state?: unknown;
  postalCode?: unknown;
  website?: unknown;
  contactName?: unknown;
  contactTitle?: unknown;
  contactEmail?: unknown;
  contactPhone?: unknown;
  publicPhone?: unknown;
  message?: unknown;
  authorizedToRepresentVenue?: unknown;
  agentReferralCode?: unknown;
};

export async function createVenueSignupRequest(
  client: DancrClient,
  input: VenueSignupRequestInput,
  requestIp: string,
  request: Request,
) {
  const normalized = normalizeVenueSignupRequest(input);
  let credentials;
  try {
    credentials = venueRequestCredentials(input);
  } catch (error) {
    if (error instanceof VenueRequestAccountUserError) throw new VenueSignupRequestUserError(error.message);
    throw error;
  }
  const referringAgentId = await resolveReferringAgent(client, input.agentReferralCode);
  const requestIpHash = hashVenueClaimRequestIp(requestIp);
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const db = client as any;

  const [{ count, error: rateError }, { data: duplicate, error: duplicateError }] = await Promise.all([
    db
      .from("venue_signup_requests")
      .select("id", { count: "exact", head: true })
      .eq("request_ip_hash", requestIpHash)
      .gte("submitted_at", since),
    db
      .from("venue_signup_requests")
      .select("id, status")
      .in("status", ["awaiting_email_confirmation", "pending"])
      .ilike("venue_name", escapeLike(normalized.venueName))
      .ilike("street_address", escapeLike(normalized.streetAddress))
      .ilike("contact_email", escapeLike(normalized.contactEmail))
      .maybeSingle(),
  ]);
  if (rateError) throw rateError;
  if (duplicateError) throw duplicateError;
  if ((count || 0) >= MAX_REQUESTS_PER_IP_PER_DAY) {
    throw new VenueSignupRequestUserError("Too many club requests were submitted. Try again tomorrow.");
  }
  if (duplicate) {
    throw new VenueSignupRequestUserError("This club request is already waiting for review.");
  }

  // Reserve after validation and duplicate checks, before creating a login.
  // Both keys identify this IP; the existing hourly email budget stays separate.
  await enforcePublicRequestRateLimit(client, {
    namespace: "venue_signup_daily",
    request,
    subject: requestIp,
    windowSeconds: 86_400,
    ipLimit: MAX_REQUESTS_PER_IP_PER_DAY,
    subjectLimit: MAX_REQUESTS_PER_IP_PER_DAY,
  });

  let requesterUserId: string;
  try {
    requesterUserId = await createRequestManager(client, { ...credentials, displayName: normalized.venueName, city: normalized.city });
  } catch (error) {
    if (error instanceof VenueRequestAccountUserError) throw new VenueSignupRequestUserError(error.message);
    throw error;
  }
  let submitted = false;
  try {
    const { data, error } = await db
      .from("venue_signup_requests")
      .insert({
        status: "awaiting_email_confirmation",
        requester_user_id: requesterUserId,
        login_email: credentials.email,
        venue_name: normalized.venueName,
        street_address: normalized.streetAddress,
        city: normalized.city,
        state: normalized.state,
        postal_code: normalized.postalCode,
        website: normalized.website,
        contact_name: normalized.contactName,
        contact_title: normalized.contactTitle,
        contact_email: normalized.contactEmail,
        contact_phone: normalized.contactPhone,
        public_phone: normalized.publicPhone,
        message: normalized.message,
        request_ip_hash: requestIpHash,
        referring_agent_id: referringAgentId,
      })
      .select(REQUEST_COLUMNS)
      .single();

    if (error) {
      if (error.code === "23505") {
        throw new VenueSignupRequestUserError("This club request is already waiting for review.");
      }
      throw error;
    }

    submitted = true;
    console.info("VENUE_SIGNUP_REQUEST_SUBMITTED", {
      requestId: data.id,
      city: data.city,
    });
    return mapVenueSignupRequest(data);
  } catch (error) {
    if (!submitted) {
      // An insert can commit even if its response is interrupted. Preserve a
      // saved request and its login before deciding that cleanup is safe.
      const saved = await db.from("venue_signup_requests").select(REQUEST_COLUMNS)
        .eq("requester_user_id", requesterUserId).maybeSingle();
      if (saved.data) return mapVenueSignupRequest(saved.data);
      if (!saved.error) await removeUnsubmittedRequestManager(client, requesterUserId);
    }
    throw error;
  }
}

export async function getAdminVenueSignupRequests(client: DancrClient, status = "pending") {
  const requests: ReturnType<typeof mapVenueSignupRequest>[] = [];
  let cursor: { submitted_at: string; id: string } | undefined;
  for (;;) {
    let query = (client as any)
      .from("venue_signup_requests")
      .select(REQUEST_COLUMNS)
      .is("admin_archived_at", null)
      .order("submitted_at", { ascending: true })
      .order("id").limit(250);
    if (cursor) query = query.or(`submitted_at.gt.${cursor.submitted_at},and(submitted_at.eq.${cursor.submitted_at},id.gt.${cursor.id})`);

    if (status) query = query.eq("status", status);
    const { data, error } = await query;
    if (error) throw error;
    requests.push(...(data || []).map(mapVenueSignupRequest));
    if (!data || data.length < 250) return requests;
    cursor = data[data.length - 1];
  }
}

export async function reviewVenueSignupRequest(
  client: DancrClient,
  input: {
    requestId: string;
    adminId: string;
    decision: "approved" | "rejected";
    notes?: string | null;
    applicantFeedback?: string | null;
    confirmAgentReferral?: boolean;
  },
) {
  const requestId = requiredText(input.requestId, "Club signup request is required.", 1, 80);
  const adminId = requiredText(input.adminId, "Admin account is required.", 1, 80);
  const notes = optionalText(input.notes, 2000);

  const feedback = optionalText(input.applicantFeedback, 2000);
  if (input.decision === "rejected" && !feedback) {
    throw new VenueSignupRequestUserError("Explain what the club needs to correct before rejecting this request.");
  }

  const { data: pendingRequest, error: pendingRequestError } = await (client as any)
    .from("venue_signup_requests")
    .select("id, referring_agent_id")
    .eq("id", requestId)
    .maybeSingle();
  if (pendingRequestError) throw pendingRequestError;
  if (!pendingRequest) throw new VenueSignupRequestUserError("Club signup request not found.");
  if (input.decision === "approved" && pendingRequest.referring_agent_id && input.confirmAgentReferral !== true) {
    throw new VenueSignupRequestUserError("Confirm the referring agent before approving this club request.");
  }

  const credential = input.decision === "approved" ? createVenueSignupCredential() : null;
  const expiresAt = credential
    ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
    : null;
  const { data, error } = input.decision === "rejected"
    ? await client.rpc("reject_club_application", {
      p_request_id: requestId, p_admin_id: adminId, p_notes: notes, p_feedback: feedback,
    })
    : await client.rpc("review_venue_signup_request", {
      p_request_id: requestId,
      p_admin_id: adminId,
      p_decision: input.decision,
      p_existing_venue_id: null,
      p_review_notes: notes,
      p_code_digest: credential?.digest || null,
      p_code_expires_at: expiresAt,
    });

  if (error) {
    const message = String(error.message || "");
    if (/already reviewed|not found|selected venue|reason before rejecting|access code/i.test(message)) {
      throw new VenueSignupRequestUserError(message);
    }
    throw error;
  }

  const request = mapVenueSignupRequest(data?.request || {});
  const venue = mapApprovedVenue(data?.venue || null);
  const claimCode = mapApprovedClaimCode(data?.claim_code || null);
  let emailDelivery: { delivered: boolean; reason?: string } | null = null;

  if (credential && venue) {
    emailDelivery = await (request.loginEmail && request.requesterUserId
      ? deliverVenueAccountApproval(client, request, venue)
      : deliverVenueAccessCode({
      request,
      venue,
      code: credential.code,
      expiresAt: claimCode?.expiresAt || expiresAt || "",
    })).catch((deliveryError) => {
      console.warn("VENUE_SIGNUP_REQUEST_EMAIL_FAILED", {
        requestId,
        ...safeErrorMetadata(deliveryError),
      });
      return { delivered: false, reason: "delivery_failed" };
    });
  }

  console.info("VENUE_SIGNUP_REQUEST_REVIEWED", {
    requestId,
    decision: input.decision,
    venueId: venue?.id || null,
    adminId,
    emailDelivered: emailDelivery?.delivered || false,
  });

  return {
    request,
    venue,
    claimCode: request.loginEmail ? null : claimCode,
    accessCode: request.loginEmail ? null : credential?.code || null,
    managerAccountReady: Boolean(request.loginEmail && request.requesterUserId && venue),
    emailDelivery,
  };
}

function normalizeVenueSignupRequest(input: VenueSignupRequestInput) {
  if (input.authorizedToRepresentVenue !== true) {
    throw new VenueSignupRequestUserError("Confirm that you are authorized to request access for this club.");
  }

  const contactEmail = requiredText(input.loginEmail, "Enter a valid manager login email.", 5, 254).toLowerCase();
  if (!EMAIL_PATTERN.test(contactEmail)) {
    throw new VenueSignupRequestUserError("Enter a valid manager login email.");
  }

  const contactPhone = requiredText(input.contactPhone, "Enter a phone number for verification.", 7, 40);
  const publicPhone = requiredText(input.publicPhone, "Enter the club’s public phone number.", 7, 40);
  if ([contactPhone, publicPhone].some(phone => !/^[-+().\s\d]+$/.test(phone) || phone.replace(/\D/g, "").length < 7)) {
    throw new VenueSignupRequestUserError("Enter valid phone numbers for the club and its contact.");
  }
  const city = findAvailableMyDancrCity(input.city);
  if (!city || CLUB_MARKET_STATES[city] !== String(input.state || "").trim().toUpperCase()) {
    throw new VenueSignupRequestUserError("Choose an available club city and its matching state.");
  }

  return {
    venueName: requiredText(input.venueName, "Club name is required.", 2, 160),
    streetAddress: requiredText(input.streetAddress, "Public street address is required.", 5, 240),
    city,
    state: CLUB_MARKET_STATES[city],
    postalCode: validClubZip(input.postalCode),
    website: normalizeWebsite(input.website),
    contactName: requiredText(input.contactName, "Your full name is required.", 2, 160),
    contactTitle: requiredText(input.contactTitle, "Your position at the club is required.", 2, 120),
    contactEmail,
    contactPhone,
    publicPhone,
    message: optionalText(input.message, 1500),
  };
}

function validClubZip(input: unknown) {
  const zip = requiredText(input, "Enter the club’s ZIP code.", 5, 10);
  if (!/^\d{5}(-\d{4})?$/.test(zip)) throw new VenueSignupRequestUserError("Enter the club’s ZIP code.");
  return zip;
}

function normalizeWebsite(value: unknown) {
  const text = optionalText(value, 320);
  if (!text) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes(".") || url.username || url.password) throw new Error("invalid");
    url.hash = "";
    return url.toString();
  } catch {
    throw new VenueSignupRequestUserError("Enter a valid club website address.");
  }
}

export async function resendVenueAccountApproval(client: DancrClient, requestId: string) {
  const { data, error } = await client.from("venue_signup_requests").select(REQUEST_COLUMNS).eq("id", requestId).maybeSingle();
  if (error) throw error;
  const request = mapVenueSignupRequest(data || {});
  if (!data || request.status !== "approved") throw new VenueSignupRequestUserError("Only approved clubs can receive a dashboard link.");
  if (!request.loginEmail || !request.requesterUserId || !request.matchedVenueId) {
    throw new VenueSignupRequestUserError("This older approval uses an access code. Manage its access from the club account.");
  }
  const venueResult = await client.from("venues").select("id,name").eq("id", request.matchedVenueId).maybeSingle();
  if (venueResult.error) throw venueResult.error;
  const venue = mapApprovedVenue(venueResult.data);
  if (!venue) throw new VenueSignupRequestUserError("This club is no longer available.");
  const delivery = await deliverVenueAccountApproval(client, request, venue, true);
  return { ...delivery, recipient: request.loginEmail };
}

async function deliverVenueAccountApproval(client: DancrClient, request: ReturnType<typeof mapVenueSignupRequest>, venue: NonNullable<ReturnType<typeof mapApprovedVenue>>, reissue = false) {
  const dashboardUrl = await createVenueApprovalLink(client, { requestId: request.id, userId: request.requesterUserId!, email: request.loginEmail!, ...(reissue ? { reissue: true } : {}) });
  return sendTransactionalEmail({
    category: "account",
    to: request.loginEmail!,
    subject: `Your MyDancr dashboard for ${venue.name} is ready`,
    text: `Hi ${request.contactName},\n\nYour request for ${venue.name} was approved.\n\nOpen your Club dashboard: ${dashboardUrl}\n\nThis private link signs you in automatically. It stays available until you successfully enter your Club dashboard, then stops working. Keep it private. After your first visit, use your existing email and password to sign in.\n\nMyDancr will prepare your private club page for your review.`,
    html: `<p>Hi ${escapeHtml(request.contactName)},</p><p>Your request for <strong>${escapeHtml(venue.name)}</strong> was approved.</p><p><a href="${escapeHtml(dashboardUrl)}">Open your Club dashboard</a></p><p>This private link signs you in automatically. It stays available until you successfully enter your Club dashboard, then stops working. Keep it private. After your first visit, use your existing email and password to sign in.</p><p>MyDancr will prepare your private club page for your review.</p>`,
  });
}

async function deliverVenueAccessCode(input: {
  request: ReturnType<typeof mapVenueSignupRequest>;
  venue: NonNullable<ReturnType<typeof mapApprovedVenue>>;
  code: string;
  expiresAt: string;
}) {
  const baseUrl = publicAppUrl();
  const signupUrl = new URL("/?venueAccess=1&venueMode=signup", baseUrl).toString();
  const expiration = input.expiresAt
    ? new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeStyle: "short", timeZone: "America/Los_Angeles" }).format(new Date(input.expiresAt))
    : "seven days";
  const text = [
    `Hi ${input.request.contactName},`,
    "",
    `Your request to join MyDancr as ${input.venue.name} was approved.`,
    "",
    `Private one-time access code: ${input.code}`,
    `Expires: ${expiration} Pacific Time`,
    "",
    `Open ${signupUrl} and paste this code to create the club manager account.`,
    "Do not forward this code. It can be used once and only for the approved club.",
    "After sign up, MyDancr will prepare the private club page. Your dashboard will notify you when it is ready to approve or return with corrections.",
    "",
    "MyDancr",
  ].join("\n");
  const html = `
    <p>Hi ${escapeHtml(input.request.contactName)},</p>
    <p>Your request to join MyDancr as <strong>${escapeHtml(input.venue.name)}</strong> was approved.</p>
    <p>Private one-time access code:</p>
    <p style="font-family:monospace;font-size:18px;font-weight:700;letter-spacing:.04em">${escapeHtml(input.code)}</p>
    <p>Expires ${escapeHtml(expiration)} Pacific Time.</p>
    <p><a href="${escapeHtml(signupUrl)}">Continue club setup on MyDancr</a>, then paste this code to create the club manager account.</p>
    <p>Do not forward this code. It can be used once and only for the approved club.</p>
    <p>After sign up, MyDancr will prepare the private club page. Your dashboard will notify you when it is ready to approve or return with corrections.</p>
  `;

  return sendTransactionalEmail({
    category: "account",
    to: input.request.contactEmail,
    subject: `Your MyDancr access for ${input.venue.name}`,
    text,
    html,
  });
}

function mapVenueSignupRequest(row: any) {
  return {
    id: String(row.id || ""),
    venueName: String(row.venue_name || ""),
    streetAddress: String(row.street_address || ""),
    city: String(row.city || ""),
    state: String(row.state || ""),
    postalCode: String(row.postal_code || ""),
    website: row.website ? String(row.website) : null,
    contactName: String(row.contact_name || ""),
    contactTitle: String(row.contact_title || ""),
    contactEmail: String(row.contact_email || ""),
    loginEmail: row.login_email ? String(row.login_email) : null,
    requesterUserId: row.requester_user_id ? String(row.requester_user_id) : null,
    contactPhone: String(row.contact_phone || ""),
    publicPhone: row.public_phone ? String(row.public_phone) : null,
    message: row.message ? String(row.message) : null,
    status: String(row.status || "pending"),
    matchedVenueId: row.matched_venue_id ? String(row.matched_venue_id) : null,
    accessCodeId: row.access_code_id ? String(row.access_code_id) : null,
    referringAgentId: row.referring_agent_id ? String(row.referring_agent_id) : null,
    referringAgentName: agentAccountLabel(row.referring_agent),
    reviewedBy: row.reviewed_by ? String(row.reviewed_by) : null,
    reviewNotes: row.review_notes ? String(row.review_notes) : null,
    submittedAt: row.submitted_at ? String(row.submitted_at) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
  };
}

async function resolveReferringAgent(client: DancrClient, value: unknown) {
  if (value === undefined || value === null || value === "") return null;
  const code = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!/^[0-9a-f]{36}$/.test(code)) {
    throw new VenueSignupRequestUserError("This agent referral link is invalid or no longer active.");
  }
  const { data, error } = await (client as any)
    .from("sales_agents")
    .select("id")
    .eq("referral_code", code)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw error;
  if (!data?.id) {
    throw new VenueSignupRequestUserError("This agent referral link is invalid or no longer active.");
  }
  return String(data.id);
}

function agentAccountLabel(value: any) {
  const agent = Array.isArray(value) ? value[0] || null : value || null;
  const account = Array.isArray(agent?.account) ? agent.account[0] || null : agent?.account || null;
  if (!account) return null;
  return String(account.display_name || account.email || "Sales agent");
}

function mapApprovedClaimCode(row: any) {
  if (!row?.id) return null;
  return {
    id: String(row.id),
    venueId: String(row.venue_id || ""),
    status: row.used_at ? "used" : row.revoked_at ? "revoked" : "active",
    createdAt: String(row.created_at || ""),
    expiresAt: String(row.expires_at || ""),
  };
}

function requiredText(value: unknown, message: string, min: number, max: number) {
  const text = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (text.length < min || text.length > max) throw new VenueSignupRequestUserError(message);
  return text;
}

function optionalText(value: unknown, max: number) {
  if (typeof value !== "string") return null;
  const text = value.trim().replace(/\s+/g, " ");
  if (!text) return null;
  if (text.length > max) throw new VenueSignupRequestUserError("One or more fields are too long.");
  return text;
}

function escapeLike(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "'": "&#39;",
    '"': "&quot;",
  })[character] || character);
}
