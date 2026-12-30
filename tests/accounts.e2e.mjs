// Optional sign-in: guests are never asked, an account opens its boards on another device, and nobody
// can get at somebody else's. A local key and a stand-in for Google's script replace Google.
import assert from "node:assert/strict";
import { createSign, generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import { chromium } from "playwright";

const web = process.env.BASE_URL || "http://localhost:3000";
const api = process.env.API_URL || "http://localhost:4001";
const clientId = process.env.GOOGLE_CLIENT_ID;
assert.ok(clientId && process.env.GOOGLE_CERTS_URL, "GOOGLE_CLIENT_ID and GOOGLE_CERTS_URL must match the API");

const google = generateKeyPairSync("rsa", { modulusLength: 2048 });
const impostor = generateKeyPairSync("rsa", { modulusLength: 2048 });
const certs = createServer((_request, response) => response.setHeader("Content-Type", "application/json")
  .end(JSON.stringify({ "test-key": google.publicKey.export({ type: "spki", format: "pem" }) })));
await new Promise((resolve) => certs.listen(Number(new URL(process.env.GOOGLE_CERTS_URL).port), "127.0.0.1", resolve));

const run = Date.now().toString(36);
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
function credential(person, claims = {}, { key = google.privateKey, header = {} } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const body = encode({ alg: "RS256", kid: "test-key", typ: "JWT", ...header }) + "." + encode({
    iss: "https://accounts.google.com", aud: clientId, sub: `${run}-${person}`, email: `${person.toLowerCase()}@example.com`,
    email_verified: true, name: `${person} Tester`, iat: now, exp: now + 3600, ...claims
  });
  return body + "." + (header.alg === "none" ? "" : createSign("RSA-SHA256").update(body).sign(key, "base64url"));
}

async function call(path, { method = "POST", body, session, token, headers = {} } = {}) {
  const response = await fetch(api + path, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(session || token ? { Authorization: "Bearer " + (session || token) } : {}), ...headers
    },
    body: body && JSON.stringify(body)
  });
  return { status: response.status, data: await response.json().catch(() => null) };
}
const signIn = async (person) => (await call("/account/google", { body: { credential: credential(person) } })).data.session;

const browser = await chromium.launch();
const errors = [];
async function device(person) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  const contacted = [];
  await context.route("https://accounts.google.com/**", (route) => {
    contacted.push(route.request().url());
    return route.fulfill({ contentType: "text/javascript", body: `window.google = { accounts: { id: {
      initialize(options) { this.options = options; },
      renderButton(parent) {
        const button = document.createElement("button");
        button.textContent = "Continue with Google";
        button.onclick = () => this.options.callback({ credential: ${JSON.stringify(credential(person))} });
        parent.append(button);
      } } } };` });
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(web);
  return { page, context, contacted };
}
const createHere = async (page) => {
  await page.goto(web);
  await page.getByRole("button", { name: "Create New Board" }).click();
  await page.waitForURL(/\/board\/[\w-]+$/);
  await page.locator(".board-canvas").waitFor();
  return page.url().split("/").pop();
};
const signInHere = async (page) => {
  await page.getByRole("button", { name: "Sign in (optional)" }).click();
  await page.getByRole("button", { name: "Continue with Google" }).click();
};
const dialogOf = (page) => page.getByRole("dialog", { name: "Account" });

try {
  // --- Only a genuine, current token for this app signs in.
  const rejected = {
    "another key": credential("Eve", {}, { key: impostor.privateKey }),
    "another app": credential("Eve", { aud: "someone-else" }),
    "another issuer": credential("Eve", { iss: "https://evil.example" }),
    expired: credential("Eve", { iat: 1_600_000_000, exp: 1_600_003_600 }),
    "no signature": credential("Eve", {}, { header: { alg: "none" } }),
    "unconfirmed email": credential("Eve", { email_verified: false }),
    "changed payload": credential("Eve").replace(/\.[^.]+\./, "." + encode({ sub: `${run}-Ana` }) + ".")
  };
  for (const [label, token] of Object.entries(rejected)) {
    assert.equal((await call("/account/google", { body: { credential: token } })).status, 401, label);
  }
  assert.equal((await call("/account/google", { body: { credential: { $gt: "" } } })).status, 400);
  assert.equal((await call("/account", { method: "GET", session: "made-up" })).status, 401);

  // --- A guest draws without any contact with Google, then decides to sign in and save the board.
  const laptop = await device("Ana");
  const guestBoard = await createHere(laptop.page);
  await laptop.page.goto(web);
  await laptop.page.getByRole("region", { name: "Recent boards" }).waitFor();
  assert.deepEqual(laptop.contacted, [], "Google is only contacted when the sign-in window opens");
  await laptop.page.getByRole("button", { name: "Sign in (optional)" }).click();
  await dialogOf(laptop.page).getByRole("button", { name: "Continue without an account" }).click();
  await dialogOf(laptop.page).waitFor({ state: "hidden" });

  await signInHere(laptop.page);
  await dialogOf(laptop.page).getByRole("heading", { name: "Ana Tester" }).waitFor();
  await dialogOf(laptop.page).getByRole("button", { name: "Save 1 board from this browser" }).click();
  await dialogOf(laptop.page).getByText("1 board in your account").waitFor();
  await laptop.page.keyboard.press("Escape");

  // --- A board made while signed in is in the account at once.
  const accountBoard = await createHere(laptop.page);

  // --- Another device: both boards are there, and they can be edited.
  const phone = await device("Ana");
  await signInHere(phone.page);
  await dialogOf(phone.page).getByText("2 boards in your account").waitFor();
  await phone.page.keyboard.press("Escape");
  const list = phone.page.getByRole("region", { name: "Your boards" });
  for (const id of [guestBoard, accountBoard]) assert.equal(await list.locator(`a[href="/board/${id}"]`).count(), 1);
  await list.locator(`a[href="/board/${guestBoard}"]`).click();
  await phone.page.waitForURL(web + "/board/" + guestBoard);
  await phone.page.locator(".board-canvas").waitFor();
  assert.equal(await phone.page.locator(".readonly-banner").count(), 0);
  assert.equal(await phone.page.getByRole("textbox", { name: "Board Title" }).first().getAttribute("readonly"), null, "the owner can rename");

  // --- "My boards" on that device: a picture of each board, and the owner's actions without opening one first.
  await phone.page.evaluate((id) => {
    for (const store of [localStorage, sessionStorage]) store.removeItem("canvasflow:token:" + id);
  }, accountBoard);
  await phone.page.goto(web + "/boards");
  const cards = phone.page.getByRole("list", { name: "Boards" }).getByRole("listitem");
  await cards.nth(1).waitFor();
  assert.equal(await cards.count(), 2);
  await phone.page.getByText("Nothing on it yet").nth(1).waitFor();
  const accountCard = cards.filter({ has: phone.page.locator(`a[href="/board/${accountBoard}"]`) });
  await accountCard.getByRole("button", { name: /^Options for/ }).click();
  await phone.page.getByRole("menuitem", { name: "Rename" }).click();
  await phone.page.getByRole("textbox", { name: "Board name" }).fill("Trip plan");
  await phone.page.getByRole("button", { name: "Save name" }).click();
  await accountCard.getByText("Trip plan").waitFor();
  await accountCard.getByRole("button", { name: "Options for Trip plan" }).click();
  await phone.page.getByRole("menuitem", { name: "Make a copy" }).click();
  const copyCard = cards.filter({ hasText: "Copy of Trip plan" });
  await copyCard.waitFor();
  const inAccount = async () => (await phone.page.evaluate(async (api) =>
    (await (await fetch(api + "/account", { headers: { Authorization: "Bearer " + localStorage.getItem("canvasflow:session") } })).json()).boards, api));
  assert.deepEqual((await inAccount()).map(({ title }) => title).sort(), ["Copy of Trip plan", "Trip plan", undefined]);
  await copyCard.getByRole("button", { name: /^Options for/ }).click();
  await phone.page.getByRole("menuitem", { name: "Delete" }).click();
  await phone.page.getByRole("button", { name: "Delete board" }).click();
  await copyCard.waitFor({ state: "detached" });
  assert.equal((await inAccount()).length, 2);

  // --- Other people cannot open or take the board, whatever link they have.
  const mallory = await signIn("Mallory");
  const ownerToken = await laptop.page.evaluate((id) => localStorage.getItem("canvasflow:token:" + id), guestBoard);
  const { data: { token: editorToken } } = await call(`/board/${guestBoard}/share`, { body: { role: "editor" }, token: ownerToken });
  assert.equal((await call(`/account/boards/${guestBoard}/open`, { session: mallory })).status, 404);
  const nosy = { body: { boards: [{ id: guestBoard }] }, headers: { "X-Account-Session": mallory } };
  assert.deepEqual((await call("/board/list", nosy)).data, { boards: [{ id: guestBoard, role: null }], missing: [] });
  assert.deepEqual((await call("/board/previews", nosy)).data, { previews: {} });
  for (const token of [editorToken, ownerToken]) {
    const { data } = await call("/account/boards", { session: mallory, body: { boards: [{ id: guestBoard, token }] } });
    assert.deepEqual(data.boards, []);
  }
  const { data: shared } = await call(`/board/${guestBoard}`, { method: "GET", token: editorToken });
  assert.equal(JSON.stringify(shared).includes("account"), false, "the account is not visible to collaborators");

  // --- A team board stays with its team.
  const { data: team } = await call("/workspaces", { body: { name: "Team" } });
  const { data: teamBoard } = await call(`/workspaces/${team.id}/boards`, { body: { title: "Shared" }, session: team.key });
  const { data: opened } = await call(`/workspaces/${team.id}/open/${teamBoard.id}`, { session: team.key });
  const claimed = await call("/account/boards", { session: mallory, body: { boards: [{ id: teamBoard.id, token: opened.token }] } });
  assert.deepEqual(claimed.data.boards, []);

  // --- An expired session still creates a guest board.
  const guest = await call("/board", { headers: { "X-Account-Session": "expired" } });
  assert.deepEqual([guest.status, guest.data.inAccount], [201, false]);

  // --- Signing out ends the session on the server and removes the boards from this browser.
  const session = await phone.page.evaluate(() => localStorage.getItem("canvasflow:session"));
  await phone.page.goto(web);
  await phone.page.getByRole("button", { name: "Account of Ana Tester" }).click();
  await dialogOf(phone.page).getByRole("button", { name: "Sign out" }).click();
  await phone.page.getByRole("button", { name: "Sign in (optional)" }).waitFor();
  assert.equal((await call("/account", { method: "GET", session })).status, 401);
  assert.equal(await phone.page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes(":token:")).length), 0);
  await phone.page.goto(web + "/board/" + guestBoard);
  await phone.page.getByText("Ask the board owner for a valid invite link.").waitFor();

  // --- Deleting the account keeps the boards on the browser that has them.
  await laptop.page.goto(web);
  await laptop.page.getByRole("button", { name: "Account of Ana Tester" }).click();
  laptop.page.once("dialog", (dialog) => dialog.accept());
  await dialogOf(laptop.page).getByRole("button", { name: "Delete account" }).click();
  await laptop.page.getByRole("button", { name: "Sign in (optional)" }).waitFor();
  await laptop.page.goto(web + "/board/" + accountBoard);
  await laptop.page.locator(".board-canvas").waitFor();
  assert.equal(await laptop.page.locator(".readonly-banner").count(), 0);
  const { data: fresh } = await call("/account", { method: "GET", session: await signIn("Ana") });
  assert.deepEqual(fresh.boards, []);

  await laptop.page.goto(web + "/privacy");
  await laptop.page.getByRole("heading", { name: "Privacy", exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log("PASS guests stay guests, accounts open their boards on another device, and boards stay private");
} finally {
  await browser.close();
  certs.close();
}
