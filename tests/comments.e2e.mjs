import assert from "node:assert/strict";
import { chromium, devices } from "playwright";

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const API_URL = process.env.API_URL || "http://127.0.0.1:4001";

const api = async (path, token, method = "GET", body) => {
  const response = await fetch(API_URL + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body)
  });
  return { status: response.status, ...(await response.json()) };
};

const note = {
  id: "note", type: "sticky", x: 420, y: 260, width: 200, height: 160, text: "Launch on Friday",
  strokeColor: "#818cf8", strokeWidth: 1, points: []
};
const board = await api("/board", null, "POST", { title: "Comment check", elements: [note] });
const path = `/board/${board.id}`;
// A board that was never changed is zoomed to fit. After one change it opens at 100%, so positions are known.
await api(`${path}/ops`, board.ownerToken, "POST", { ops: [{ op: "update", element: note }] });
const share = async (role) => (await api(`${path}/share`, board.ownerToken, "POST", { role })).token;
const [viewerKey, editorKey] = [await share("viewer"), await share("editor")];
const stored = async () => (await api(`${path}/comments`, board.ownerToken)).comments;

const browser = await chromium.launch({ headless: true });
const errors = [];
async function open(token, name, options = { viewport: { width: 1280, height: 800 } }) {
  const context = await browser.newContext(options);
  await context.addInitScript((value) => localStorage.setItem("whiteboard_user_name", value), name);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${BASE_URL}${path}?share=${token}`);
  await page.locator(".board-canvas").waitFor();
  await page.waitForTimeout(700);
  return page;
}
const pin = (page, name) => page.getByRole("button", { name: `Comment by ${name}` });
const conversation = (page) => page.getByRole("dialog", { name: "Comment", exact: true });
const until = async (check, message) => {
  for (let i = 0; i < 80; i++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(message);
};

try {
  // --- The rules, straight at the API ---
  const place = { x: 10, y: 10, text: "Hello", name: "Test" };
  assert.equal((await api(`${path}/comments`)).status, 401);
  assert.equal((await api(`${path}/comments`, viewerKey)).status, 200);
  assert.equal((await api(`${path}/comments`, viewerKey, "POST", place)).status, 403);
  for (const bad of [{ text: "  " }, { text: "a".repeat(1001) }, { x: "1" }, { elementId: "note", rx: 2, ry: 0 }, { elementId: { $ne: "" }, rx: 0, ry: 0 }]) {
    assert.equal((await api(`${path}/comments`, editorKey, "POST", { ...place, ...bad })).status, 400, JSON.stringify(bad).slice(0, 60));
  }
  assert.equal((await api(`${path}/comments/nope/replies`, editorKey, "POST", place)).status, 404);
  const other = await api("/board", null, "POST", { title: "Other board" });
  const foreign = (await api(`/board/${other.id}/comments`, other.ownerToken, "POST", place)).comment;
  assert.equal((await api(`${path}/comments/${foreign.id}`, board.ownerToken, "PATCH", { solved: true })).status, 404);
  assert.equal((await api(`${path}/comments/${foreign.id}/messages/${foreign.messages[0].id}`, board.ownerToken, "DELETE")).status, 404);
  await api(`/board/${other.id}`, other.ownerToken, "DELETE");
  assert.deepEqual(await stored(), []);

  // --- A conversation between people ---
  const ana = await open(board.ownerToken, "Ana");
  const ben = await open(editorKey, "Ben");
  const vera = await open(viewerKey, "Vera");

  // On the note, with the keyboard shortcut. Enter posts it, and it must not draw anything.
  await ana.keyboard.press("c");
  await ana.locator(".board-canvas").click({ position: { x: 520, y: 340 } });
  const box = ana.getByRole("textbox", { name: "Comment" });
  await box.fill("Is Friday realistic?");
  await box.press("Enter");
  await conversation(ana).getByText("Is Friday realistic?").waitFor();
  assert.equal((await stored())[0].elementId, "note");

  // The others see it without reloading, and can answer or only read.
  await pin(ben, "Ana").click();
  await conversation(ben).getByRole("textbox", { name: "Reply" }).fill("Yes, if design is done.");
  await conversation(ben).getByRole("button", { name: "Send reply" }).click();
  await conversation(ana).getByText("Yes, if design is done.").waitFor();
  await pin(vera, "Ana").click();
  await conversation(vera).getByText("Yes, if design is done.").waitFor();
  assert.equal(await conversation(vera).getByRole("textbox").count(), 0);
  assert.equal(await conversation(vera).getByRole("button", { name: /Delete|solved/ }).count(), 0);

  // The comment moves with the note.
  const before = await pin(ben, "Ana").boundingBox();
  await api(`${path}/ops`, board.ownerToken, "POST", { ops: [{ op: "update", element: { ...note, x: note.x + 150 } }] });
  await until(async () => Math.abs((await pin(ben, "Ana").boundingBox()).x - before.x - 150) < 2, "The comment did not follow its note");

  // What was typed survives a click beside it. An empty window closes.
  await ben.keyboard.press("Escape");
  await conversation(ben).waitFor({ state: "detached" });
  await ben.getByRole("button", { name: /Comment tool/ }).first().click();
  await ben.locator(".board-canvas").click({ position: { x: 300, y: 560 } });
  await ben.getByRole("textbox", { name: "Comment" }).fill("Half a thought");
  await ben.locator(".board-canvas").click({ position: { x: 250, y: 460 } });
  assert.equal(await ben.getByRole("textbox", { name: "Comment" }).inputValue(), "Half a thought");
  await ben.getByRole("button", { name: "Post comment" }).click();
  await pin(ana, "Ben").waitFor();
  assert.equal((await stored()).length, 2);
  assert.equal((await stored())[1].elementId, undefined);

  // Solving hides the pin for everybody. It can be found and opened again.
  await conversation(ana).getByRole("button", { name: "Mark solved" }).click();
  await conversation(ana).getByRole("button", { name: "Reopen" }).waitFor();
  await ana.getByRole("button", { name: "Close comment" }).click();
  await pin(ana, "Ana").waitFor({ state: "detached" });
  await pin(ben, "Ana").waitFor({ state: "detached" });
  await ben.getByRole("button", { name: "Comments, 1 open" }).click();
  const list = ben.getByRole("dialog", { name: "Comments", exact: true });
  await list.getByRole("button", { name: "Solved (1)" }).click();
  await list.getByRole("button", { name: /Is Friday realistic/ }).click();
  await conversation(ben).getByRole("button", { name: "Reopen" }).click();
  await pin(ana, "Ana").waitFor();

  // Delete a reply, then a whole conversation.
  ben.on("dialog", (dialog) => void dialog.accept());
  await conversation(ben).getByRole("listitem").nth(1).hover();
  await conversation(ben).getByRole("button", { name: "Delete reply" }).click();
  await conversation(ben).getByText("Yes, if design is done.").waitFor({ state: "detached" });
  await pin(ben, "Ben").click();
  await conversation(ben).getByRole("listitem").first().hover();
  await conversation(ben).getByRole("button", { name: "Delete comment" }).click();
  await pin(ana, "Ben").waitFor({ state: "detached" });
  assert.deepEqual((await stored()).map(({ messages }) => messages.length), [1]);

  // Comments made while a connection is down appear once it is back.
  await vera.context().setOffline(true);
  await api(`${path}/comments`, editorKey, "POST", { x: 200, y: 200, text: "Made in the meantime", name: "Carl" });
  await vera.waitForTimeout(500);
  await vera.context().setOffline(false);

  // --- On a phone, with touch ---
  const phone = await open(editorKey, "Dana", { ...devices["iPhone 13"] });
  await phone.getByRole("button", { name: "More tools and actions" }).tap();
  await phone.getByRole("button", { name: /Comment tool/ }).last().tap();
  await phone.locator(".board-canvas").tap({ position: { x: 120, y: 420 } });
  await phone.getByRole("textbox", { name: "Comment" }).fill("From my phone");
  const sheet = await phone.getByRole("dialog", { name: "New comment" }).boundingBox();
  const { width, height } = phone.viewportSize();
  assert.ok(sheet.x >= 0 && sheet.x + sheet.width <= width && sheet.y + sheet.height <= height, "The window does not fit on a phone");
  await phone.getByRole("button", { name: "Post comment" }).tap();
  await pin(ana, "Dana").waitFor();

  await vera.goto(`${BASE_URL}${path}`);
  await pin(vera, "Carl").waitFor();
  // No comment ever became part of the drawing.
  assert.deepEqual((await api(path, board.ownerToken)).elements.map(({ id }) => id), ["note"]);

  // After a link reset the comments are gone from the screen, and the old key cannot read them.
  await api(`${path}/share/reset`, board.ownerToken, "POST");
  await pin(ben, "Ana").waitFor({ state: "detached" });
  assert.equal((await api(`${path}/comments`, editorKey)).code, "LINK_RESET");
  assert.deepEqual(errors, []);
  console.log("Comments: pinned, live, answered, solved, deleted, moved with the note, on a phone, and read-only for viewers");
} finally {
  await browser.close();
  await api(path, board.ownerToken, "DELETE");
}
