import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendTransactionalEmail } from "./notification-delivery";
import { enforcePublicRequestRateLimit } from "./public-request-rate-limit";

type GuestReceipt = {
  email: string;
  venueId: string;
} & (
  | { kind: "ride"; requestId: string }
  | { kind: "guest_list" | "free_entry"; passToken: string; request: Request }
);

// These addresses can be submitted without an account. Only send a receipt,
// never a bearer pass, sign-in link, guest details or pickup address.
export async function sendGuestVisitReceipt(client: SupabaseClient, receipt: GuestReceipt) {
  try {
    if (receipt.kind !== "ride") {
      // The pass endpoint also serves anonymous visitors. Limit mail separately
      // so a throttled address never prevents admission or guest-list signup.
      await enforcePublicRequestRateLimit(client, {
        request: receipt.request, namespace: "admission_email", subject: receipt.email,
        windowSeconds: 3600, ipLimit: 60, subjectLimit: 6,
      });
    }
    const event = receipt.kind === "ride" ? receipt.requestId : receipt.passToken;
    const key = "visit/" + receipt.kind + "/" + createHash("sha256").update(event).digest("hex");
    const payload = { email: receipt.email, venueId: receipt.venueId, kind: receipt.kind };
    const { error } = await client.from("site_delivery_jobs").upsert({
      job_key: key, kind: "receipt", payload,
    }, { onConflict: "job_key", ignoreDuplicates: true });
    if (error) throw error;
  } catch {
    console.warn("GUEST_RECEIPT_UNAVAILABLE", receipt.kind);
  }
}

export async function deliverGuestReceipt(client: SupabaseClient, key: string, receipt: Pick<GuestReceipt, "email" | "kind" | "venueId">) {
  const { data, error } = await client.from("venues").select("name").eq("id", receipt.venueId).maybeSingle();
  if (error) throw error;
  const club = data?.name || "the club";
  const copy = {
    guest_list: {
      subject: "Guest list confirmed",
      text: `You're on the guest list at ${club}. Show your admission pass to door staff. The club determines admission and any cover charge.`,
    },
    free_entry: {
      subject: "Your free entry pass is ready",
      text: `Your free entry pass for ${club} is ready. Save the pass from MyDancr and show it at the door. Staff will verify your arrival method and the offer terms before admission.`,
    },
    ride: {
      subject: "Ride request received",
      text: `${club} received your pickup request. Your ride is not yet confirmed. Wait for the club to contact you by phone to arrange pickup.`,
    },
  }[receipt.kind];
  const result = await sendTransactionalEmail({ to: receipt.email, ...copy, idempotencyKey: key });
  if (!result.delivered) throw new Error("Receipt delivery unavailable");
}
