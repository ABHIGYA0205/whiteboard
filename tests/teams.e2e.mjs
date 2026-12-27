import { chromium } from "playwright";
import assert from "node:assert/strict";

const web = process.env.BASE_URL || "http://localhost:3000";
const api = process.env.API_URL || "http://localhost:4001";
const browser = await chromium.launch();
const button = (page, name) => page.getByRole("button", { name, exact: true });
const errors = [];
try {
  const owner = await browser.newPage();
  const guest = await browser.newPage({ viewport: { width: 320, height: 680 } });
  for (const page of [owner, guest]) {
    page.setDefaultTimeout(12000);
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => sessionStorage.setItem("whiteboard_user_name", "Pilot"));
  }
  await owner.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await owner.goto(web);
  await owner.getByRole("link", { name: "Teams" }).click();
  await owner.getByLabel("Workspace name").fill("Launch team");
  await button(owner, "Create workspace").click();
  await owner.getByLabel("Board name").fill("Pilot study");
  await button(owner, "Create team board").click();
  await owner.getByText("Pilot study", { exact: true }).waitFor();
  const id = new URL(owner.url()).searchParams.get("id");
  const base = api + "/workspaces/" + id;
  const key = await owner.evaluate(id => sessionStorage.getItem("team:" + id), id);
  const headers = { Authorization: "Bearer " + key, "Content-Type": "application/json" };
  const read = async () => (await fetch(base, { headers })).json();
  const [board] = (await read()).boards;
  const { token } = await (await fetch(base + "/open/" + board.id, { method: "POST", headers })).json();
  const element = { id: "sticky", type: "sticky", text: "☐ Interview users", x: 50, y: 40, width: 200, height: 160, strokeColor: "#454545", strokeWidth: 1, points: [] };
  const write = await fetch(api + "/board/" + board.id + "/ops", {
    method: "POST", headers: { ...headers, Authorization: "Bearer " + token },
    body: JSON.stringify({ ops: [{ op: "add", element }] })
  });
  assert.ok(write.ok);
  await button(owner, "Save version").click();
  await button(owner, "Restore copy").click();
  await owner.getByText("Restored · Pilot study").waitFor();
  await owner.reload();
  await owner.getByText("Restored · Pilot study").waitFor();
  const saved = await read();
  assert.equal(saved.boards.length, 2);
  assert.equal(saved.history.length, 1);
  const copy = saved.boards.find(item => item.id !== board.id);
  const opened = await (await fetch(base + "/open/" + copy.id, { method: "POST", headers })).json();
  const restored = await (await fetch(api + "/board/" + copy.id, { headers: { Authorization: "Bearer " + opened.token } })).json();
  assert.equal(restored.elements[0].text, element.text);
  assert.equal((await fetch(base)).status, 403);
  await button(owner, "Invite editors").click();
  await owner.getByText("7-day editor link copied.").waitFor();
  const invite = await owner.evaluate(() => navigator.clipboard.readText());
  const guestHeaders = { Authorization: "Bearer " + new URL(invite).hash.slice(1) };
  await guest.goto(invite);
  await guest.getByText("Pilot study", { exact: true }).first().waitFor();
  assert.equal(new URL(guest.url()).hash, "");
  assert.equal(await button(guest, "Save version").count(), 0);
  assert.ok(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.equal((await fetch(base + "/boards", { method: "POST", headers: guestHeaders })).status, 403);
  await button(guest, "Open").first().click();
  await guest.locator(".board-canvas").waitFor();
  owner.once("dialog", dialog => dialog.accept());
  await button(owner, "Revoke invites").click();
  await owner.getByText("Workspace invitations revoked.").waitFor();
  assert.equal((await fetch(base, { headers: guestHeaders })).status, 403);
  assert.deepEqual(errors, []);
  console.log("PASS workspace persistence, snapshot copy, revocation, editor access and mobile layout");
} finally { await browser.close(); }
