import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getStripe } from "../stripe";

type DancrClient = SupabaseClient;

export async function syncStripeSubscription(client: DancrClient, subscription: Pick<Stripe.Subscription, "id" | "metadata">) {
  const dancerId = subscription.metadata?.dancerId;
  if (!dancerId) return;

  // Read the stored version BEFORE consulting Stripe. Never replace a more
  // recent subscription or write a stale snapshot after a concurrent webhook.
  const stripe = getStripe();
  for (let attempt = 0; attempt < 3; attempt++) {
    const previous = await getSubscriptionRow(client, dancerId);
    const current = await stripe.subscriptions.retrieve(subscription.id);
    if (current.metadata?.dancerId !== dancerId) throw new Error("Subscription owner changed.");
    const previousId = previous?.stripe_subscription_id;
    if (previousId && previousId !== current.id) {
      const existing = await stripe.subscriptions.retrieve(previousId);
      if (existing.created > current.created || current.status === "canceled" || current.status === "incomplete_expired") return;
      if (existing.created === current.created) throw new Error("Ambiguous subscription replacement.");
    }
    const value = {
      dancer_id: dancerId,
      stripe_customer_id: asStripeId(current.customer),
      stripe_subscription_id: current.id,
      stripe_price_id: current.items.data[0]?.price?.id || null,
      status: current.status,
      current_period_end: current.current_period_end ? new Date(current.current_period_end * 1000).toISOString() : null,
    };
    if (!previous) {
      const { error } = await client.from("subscriptions").insert(value);
      if (!error) return;
      if (error.code === "23505") continue;
      throw error;
    }
    const previousTime = Date.parse(previous.updated_at);
    const updatedAt = new Date(Math.max(Date.now(), Number.isFinite(previousTime) ? previousTime + 1 : 0));
    const update = client.from("subscriptions").update({ ...value, updated_at: updatedAt.toISOString() })
      .eq("dancer_id", dancerId).eq("updated_at", previous.updated_at).eq("status", previous.status);
    const guarded = previousId ? update.eq("stripe_subscription_id", previousId) : update.is("stripe_subscription_id", null);
    const { data, error } = await guarded.select("dancer_id").maybeSingle();
    if (error) throw error;
    if (data) return;
  }
  throw new Error("Subscription changed during synchronization.");
}

export async function syncCheckoutSessionSubscription(client: DancrClient, session: Stripe.Checkout.Session) {
  const dancerId = session.metadata?.dancerId;
  const subscriptionId = asStripeId(session.subscription);
  if (!dancerId || !subscriptionId) return;
  await syncStripeSubscription(client, { id: subscriptionId, metadata: { dancerId } });
}

export async function markStripeSubscriptionDeleted(client: DancrClient, subscription: Stripe.Subscription) {
  const dancerId = subscription.metadata?.dancerId;
  if (!dancerId) return;

  const { error } = await client
    .from("subscriptions")
    .update({
      status: subscription.status || "canceled",
      current_period_end: subscription.current_period_end
        ? new Date(subscription.current_period_end * 1000).toISOString()
        : null,
    })
    .eq("dancer_id", dancerId)
    .eq("stripe_subscription_id", subscription.id);

  if (error) throw error;
}

async function getSubscriptionRow(client: DancrClient, dancerId: string) {
  const { data, error } = await client
    .from("subscriptions")
    .select("stripe_subscription_id, status, updated_at")
    .eq("dancer_id", dancerId)
    .maybeSingle();

  if (error) throw error;
  return data;
}

function asStripeId(value: string | { id: string } | null) {
  if (!value) return null;
  if (typeof value === "string") return value;
  return value.id;
}
