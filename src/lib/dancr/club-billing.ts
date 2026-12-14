import type Stripe from "stripe";

type ClubSubscription = {
  venueId: string;
  status: string;
  invoice: string | null;
  periodEnd: number | null;
  ending: boolean;
  price: string | null;
};

export type ClubBilling = {
  state: "connected" | "disconnected" | "partial" | "unavailable";
  records: ClubSubscription[];
  checkedAt?: number;
};

// Only send the club fields the roster renders. Customer emails and names aren't identifiers.
export function clubSubscription(row: Stripe.Subscription, clubs: Set<string>, customers: Map<string, string>): ClubSubscription | null {
  const metadata = row.metadata || {};
  if (metadata.dancerId || metadata.dancer_id) return null;
  const customer = typeof row.customer === "string" ? row.customer : row.customer.id;
  const links = [metadata.venue_id, metadata.venueId, customers.get(customer)].filter(Boolean);
  const venueId = links[0];
  if (!venueId || !clubs.has(venueId) || links.some(link => link !== venueId)) return null;
  const invoice = typeof row.latest_invoice === "object" ? row.latest_invoice : null;
  const item = row.items.data.length === 1 && !row.items.has_more ? row.items.data[0] : null;
  const rate = item?.price;
  let price = null;
  if (rate?.recurring && rate.unit_amount != null && rate.billing_scheme === "per_unit" && rate.recurring.usage_type !== "metered" && !rate.transform_quantity) {
    const format = new Intl.NumberFormat("en-US", { style: "currency", currency: rate.currency });
    const unit = 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2);
    const { interval, interval_count: n } = rate.recurring;
    price = format.format(rate.unit_amount * (item?.quantity ?? 1) / unit) + " / " + (n === 1 ? interval : n + " " + interval + "s");
  }
  return {
    venueId, status: row.status, price, invoice: invoice?.status || null,
    periodEnd: row.cancel_at || row.current_period_end || null,
    ending: Boolean(row.cancel_at_period_end || row.cancel_at),
  };
}

export async function readClubBilling(stripe: Stripe, clubs: Set<string>, customers: Map<string, string>): Promise<ClubBilling> {
  const records: ClubSubscription[] = [];
  let after: string | undefined;
  // Bound provider calls. Never present a partial scan as a complete total.
  for (let page = 0; page < 10; page++) {
    const list = await stripe.subscriptions.list({
      status: "all", limit: 100, starting_after: after, expand: ["data.latest_invoice"],
    }, { timeout: 4500, maxNetworkRetries: 0 });
    for (const row of list.data) {
      const record = clubSubscription(row, clubs, customers);
      if (record) records.push(record);
    }
    if (!list.has_more) return { state: "connected", records, checkedAt: Date.now() };
    after = list.data.at(-1)?.id;
    if (!after) break;
  }
  return { state: "partial", records, checkedAt: Date.now() };
}
