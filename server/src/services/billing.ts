import Stripe from "stripe";
import type { Request, Response } from "express";
import { Workspace } from "../models/Workspace";
import { env } from "../utils/env";

export type Billing = { client: Stripe; price: string; signingSecret: string };

export function billing(): Billing | null {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  const price = process.env.STRIPE_PRICE_ID?.trim();
  const signingSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!key || !price || !signingSecret) return null;
  return { client: new Stripe(key, { timeout: 10000, maxNetworkRetries: 1 }), price, signingSecret };
}

type Space = InstanceType<typeof Workspace>;
export function hasPro(space: Space) {
  return Boolean(space.paidUntil && space.paidUntil.getTime() > Date.now());
}

type SubscriptionState = {
  status: string;
  metadata: Record<string, string>;
  items: { data: { price: { id: string }; current_period_end: number }[] };
};

export function entitlement(subscriptions: SubscriptionState[], price: string, workspace: string) {
  const periods = subscriptions
    .filter(s => (s.status === "active" || s.status === "trialing") && s.metadata.workspace === workspace)
    .flatMap(s => s.items.data.filter(item => item.price.id === price).map(item => item.current_period_end));
  return new Date(Math.max(0, ...periods) * 1000);
}

export async function billingLink(space: Space, config: Billing, portal: boolean) {
  const { client, price } = config;
  const returnUrl = env.clientOrigin + "/teams?id=" + space.id;
  let customer = space.stripeCustomer;
  if (!customer) {
    if (portal) throw new Error("Missing customer");
    const created = await client.customers.create({ metadata: { workspace: space.id } },
      { idempotencyKey: "customer-" + space.id });
    customer = created.id;
    space.stripeCustomer = customer;
    await space.save();
  }
  const manage = () => client.billingPortal.sessions.create({ customer, return_url: returnUrl });
  if (portal) return (await manage()).url;
  const existing = await client.subscriptions.list({ customer, status: "all", limit: 100 });
  if (existing.data.some(s => s.status !== "canceled" && s.status !== "incomplete_expired")) {
    return (await manage()).url;
  }
  const pending = await client.checkout.sessions.list({ customer, status: "open", limit: 10 });
  const reuse = pending.data.find(s => s.mode === "subscription" && s.metadata?.workspace === space.id && s.metadata?.price === price);
  if (reuse?.url) return reuse.url;
  const session = await client.checkout.sessions.create({
    mode: "subscription", customer, client_reference_id: space.id,
    line_items: [{ price, quantity: 1 }],
    metadata: { workspace: space.id, price },
    subscription_data: { metadata: { workspace: space.id } },
    success_url: returnUrl + "&checkout=complete", cancel_url: returnUrl
  }, { idempotencyKey: ["checkout", space.id, price, Math.floor(Date.now() / 3600000)].join("-") });
  if (!session.url) throw new Error("Missing Checkout URL");
  return session.url;
}

// Fetch current Stripe state on each delivery so stale or duplicate events cannot
// blindly grant access. An expired paid period also fails closed if delivery stops.
export async function syncBilling(customer: string, config: Billing) {
  const space = await Workspace.findOne({ stripeCustomer: customer });
  if (!space) return;
  const subscriptions = await config.client.subscriptions.list({ customer, status: "all", limit: 100 });
  const paidUntil = entitlement(subscriptions.data, config.price, space.id);
  await Workspace.updateOne({ id: space.id, stripeCustomer: customer }, { $set: { paidUntil } });
}

export function verifyEvent(config: Billing, body: Buffer, signature: string) {
  return config.client.webhooks.constructEvent(body, signature, config.signingSecret);
}

export async function stripeWebhook(req: Request, res: Response) {
  const config = billing();
  if (!config) { res.sendStatus(503); return; }
  let event: Stripe.Event;
  try {
    event = verifyEvent(config, req.body, req.get("stripe-signature") ?? "");
  } catch {
    res.sendStatus(400);
    return;
  }
  try {
    if (event.type.startsWith("customer.subscription.") || event.type === "invoice.paid" ||
        event.type === "checkout.session.completed") {
      const { customer } = event.data.object as { customer?: string };
      if (typeof customer === "string") await syncBilling(customer, config);
    }
    res.sendStatus(200);
  } catch { res.sendStatus(503); }
}
