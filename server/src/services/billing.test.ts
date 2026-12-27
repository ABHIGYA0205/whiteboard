import { test } from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";
import { billingLink, entitlement, hasPro, verifyEvent, type Billing } from "./billing";
import { Workspace } from "../models/Workspace";

function config(): Billing {
  return { client: new Stripe("sk_test_local"), price: "price_flat", signingSecret: "whsec_fixture" };
}

test("Checkout uses the configured flat price, reuses sessions and sends subscribers to the portal", async () => {
  const space = new Workspace({ id: "abc", stripeCustomer: "cus_test" });
  const calls: string[] = [];
  let state = "new";
  const fake = {
    subscriptions: { list: async () => ({ data: state === "active" ? [{ status: "active" }] : [] }) },
    billingPortal: { sessions: { create: async ({ customer }: { customer: string }) => {
      assert.equal(customer, "cus_test");
      return { url: "portal" };
    } } },
    checkout: { sessions: {
      list: async () => ({ data: state === "pending" ? [{ mode: "subscription", metadata: { workspace: "abc", price: "price_flat" }, url: "existing" }] : [] }),
      create: async (params: Stripe.Checkout.SessionCreateParams, options: Stripe.RequestOptions) => {
        calls.push(params.mode!);
        assert.deepEqual(params.line_items, [{ price: "price_flat", quantity: 1 }]);
        assert.equal(params.subscription_data?.metadata?.workspace, "abc");
        assert.ok(options.idempotencyKey);
        return { url: "checkout" };
      }
    } }
  };
  const gateway = { ...config(), client: fake as unknown as Stripe };
  assert.equal(await billingLink(space, gateway, false), "checkout");
  state = "pending";
  assert.equal(await billingLink(space, gateway, false), "existing");
  state = "active";
  assert.equal(await billingLink(space, gateway, false), "portal");
  assert.equal(await billingLink(space, gateway, true), "portal");
  assert.deepEqual(calls, ["subscription"]);
});

test("only a matching, current subscription grants paid features", () => {
  const expires = Math.floor(Date.now() / 1000) + 3600;
  const sub = {
    metadata: { workspace: "abc" }, status: "active",
    items: { data: [{ price: { id: "price_flat" }, current_period_end: expires }] }
  };
  const space = new Workspace({ id: "abc" });
  for (const status of ["active", "trialing", "past_due", "incomplete", "canceled"] as const) {
    space.paidUntil = entitlement([{ ...sub, status }], "price_flat", space.id);
    assert.equal(hasPro(space), status === "active" || status === "trialing");
  }
  assert.equal(entitlement([sub], "wrong", "abc").getTime(), 0);
  assert.equal(entitlement([sub], "price_flat", "other").getTime(), 0);
  space.paidUntil = new Date(Date.now() - 1000);
  assert.ok(!hasPro(space));
});

test("Stripe SDK verifies the exact raw webhook body and rejects unsigned deliveries", () => {
  const gateway = config();
  const payload = JSON.stringify({ id: "evt_test", type: "customer.subscription.updated", data: { object: { customer: "cus_test" } } });
  const signature = gateway.client.webhooks.generateTestHeaderString({ payload, secret: gateway.signingSecret });
  assert.equal(verifyEvent(gateway, Buffer.from(payload), signature).id, "evt_test");
  assert.throws(() => verifyEvent(gateway, Buffer.from(payload), ""));
  assert.throws(() => verifyEvent(gateway, Buffer.from(payload + " "), signature));
});
