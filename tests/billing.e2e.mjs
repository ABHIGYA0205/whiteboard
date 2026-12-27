// Local CI-only payment simulation. Never use a customer or price from Stripe.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { chromium } from "playwright";
import { Workspace } from "../server/dist/models/Workspace.js";
import { BoardModel } from "../server/dist/models/Board.js";
import { syncBilling } from "../server/dist/services/billing.js";

const api = process.env.API_URL || "http://localhost:4001";
const web = process.env.BASE_URL || "http://localhost:3000";
const uri = process.env.MONGO_URI;
assert.match(uri, /^mongodb:\/\/(localhost|127\.0\.0\.1):\d+\/canvasflow_(ci|tests)$/);
for (const url of [api, web]) assert.ok(["127.0.0.1", "localhost"].includes(new URL(url).hostname));
await mongoose.connect(uri);
const browser = await chromium.launch();
const customer = "fixture-" + randomUUID();
const { id, key } = await (await fetch(api + "/workspaces", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Billing test" })
})).json();
assert.ok(id && key);
try {
  const path = api + "/workspaces/" + id;
  const headers = { Authorization: "Bearer " + key, "Content-Type": "application/json" };
  await Workspace.updateOne({ id }, { $set: { stripeCustomer: customer } });
  const created = await fetch(path + "/boards", { method: "POST", headers, body: JSON.stringify({ title: "Project A" }) });
  assert.equal(created.status, 201);
  const board = await created.json();
  const token = (await (await fetch(path + "/open/" + board.id, { method: "POST", headers })).json()).token;
  const change = await fetch(api + "/board/" + board.id + "/ops", {
    headers: { ...headers, Authorization: "Bearer " + token }, method: "POST",
    body: JSON.stringify({ ops: [{ op: "add", element: { id: "note", type: "sticky", x: 0, y: 0,
      width: 50, height: 50, strokeWidth: 1, strokeColor: "#333", text: "☐ Call customers", points: [] } }] })
  });
  assert.ok(change.ok);
  const refresh = status => syncBilling(customer, { price: "price_test", client: { subscriptions: {
    list: async () => ({ data: [{ status, metadata: { workspace: id },
      items: { data: [{ current_period_end: Math.floor(Date.now() / 1000) + 600, price: { id: "price_test" } }] }
    }] })
  } } });
  await refresh("active");
  await refresh("active");
  const page = await browser.newPage();
  await page.goto(web + "/teams?id=" + id + "#" + key);
  await page.getByText("Pro workspace", { exact: true }).waitFor();
  for (const name of ["Action report", "Export all boards"]) {
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name }).click()]);
    const content = await (await import("node:fs/promises")).readFile(await file.path(), "utf8");
    assert.match(content, /Call customers/);
    for (const secret of [key, customer, token, "ownerId", "ownerHash"]) assert.ok(!content.includes(secret));
  }
  await refresh("canceled");
  assert.equal((await fetch(path + "/report/json", { headers })).status, 402);
  await page.reload();
  await page.getByText("Free workspace", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Action report" }).count(), 0);
  console.log("PASS simulated Stripe activation, duplicate sync, Pro downloads and cancellation");
} finally {
  await browser.close();
  await BoardModel.deleteMany({ workspace: id });
  await Workspace.deleteOne({ id, stripeCustomer: customer });
  await mongoose.disconnect();
}
