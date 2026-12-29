import assert from "node:assert/strict";
import { chromium } from "playwright";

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

const shape = (id) => ({
  id, type: "rectangle", x: 420, y: 320, width: 180, height: 120, strokeColor: "#ffffff", strokeWidth: 2, points: []
});
const add = (id) => ({ ops: [{ op: "add", element: shape(id) }] });

const board = await api("/board", null, "POST", { title: "Reset check", elements: [shape("first")] });
const path = `/board/${board.id}`;
const share = async (role) => (await api(`${path}/share`, board.ownerToken, "POST", { role })).token;
const [viewer, editor] = [await share("viewer"), await share("editor")];

const browser = await chromium.launch({ headless: true });
async function open(token) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(() => localStorage.setItem("whiteboard_user_name", "Tester"));
  const page = await context.newPage();
  await page.goto(`${BASE_URL}${path}?share=${token}`);
  await page.getByLabel("Board Title").waitFor();
  return page;
}

try {
  // Only the owner may do this.
  assert.equal((await api(`${path}/share/reset`, viewer, "POST")).status, 403);
  assert.equal((await api(`${path}/share/reset`, editor, "POST")).status, 403);
  assert.equal((await api(`${path}/share/reset`, null, "POST")).status, 401);
  assert.equal((await api(path, viewer)).status, 200);

  const [owner, viewerPage, editorPage] = [await open(board.ownerToken), await open(viewer), await open(editor)];
  const inviteBox = (page) => page.getByLabel("Board invite link");
  const resetNotice = (page) => page.getByText("The owner has reset the links to this board.");
  await owner.getByRole("button", { name: "Share Board Link" }).click();
  const dialog = owner.getByRole("dialog", { name: "Share Board" });
  const linkBox = dialog.getByRole("textbox", { name: "Editor invite link" });
  const linkInBox = async (previous) => {
    for (let i = 0; i < 100; i++) {
      const value = await linkBox.inputValue();
      if (value.includes("?share=") && value !== previous) return value;
      await owner.waitForTimeout(100);
    }
    throw new Error("No new link appeared");
  };
  const oldLink = await linkInBox();

  // Changing your mind changes nothing.
  await dialog.getByRole("button", { name: "Reset links…" }).click();
  await dialog.getByRole("button", { name: "Keep links" }).click();
  assert.equal(await linkBox.inputValue(), oldLink);
  assert.equal((await api(path, editor)).status, 200);

  await dialog.getByRole("button", { name: "Reset links…" }).click();
  await dialog.getByRole("button", { name: "Reset links", exact: true }).click();
  await dialog.getByText("The old links no longer work.").waitFor();

  // Both guests are out without reloading, and the board is gone from their screen.
  for (const page of [viewerPage, editorPage]) {
    await resetNotice(page).waitFor({ timeout: 5000 });
    await inviteBox(page).waitFor();
  }

  // The old keys are refused for reading and for writing, and so is the link that was on screen.
  const oldToken = new URL(oldLink).searchParams.get("share");
  for (const token of [viewer, editor, oldToken]) {
    const read = await api(path, token);
    assert.deepEqual([read.status, read.code, read.elements], [401, "LINK_RESET", undefined]);
  }
  assert.equal((await api(`${path}/ops`, editor, "POST", add("late"))).status, 401);

  // Opening an old link again explains what happened.
  await viewerPage.goto(`${BASE_URL}${path}?share=${viewer}`);
  await resetNotice(viewerPage).waitFor();

  // The owner is still connected and can still save. The new link works, also when it is pasted.
  const newLink = await linkInBox(oldLink);
  assert.equal((await api(`${path}/ops`, board.ownerToken, "POST", add("second"))).status, 200);
  await inviteBox(editorPage).fill(newLink);
  await editorPage.getByRole("button", { name: "Unlock", exact: true }).click();
  await editorPage.waitForLoadState("load");
  await editorPage.locator(".readonly-banner").waitFor({ state: "detached" });
  await dialog.getByRole("button", { name: "Close modal" }).click();
  assert.equal((await api(path, new URL(newLink).searchParams.get("share"))).elements.length, 2);

  // A second reset ends the second set of links too.
  const second = await share("editor");
  assert.equal((await api(`${path}/share/reset`, board.ownerToken, "POST")).status, 200);
  assert.equal((await api(path, second)).code, "LINK_RESET");
  await resetNotice(editorPage).waitFor({ timeout: 5000 });
  assert.equal((await api(path, board.ownerToken)).status, 200);

  // Team members come back through their team, not through a link.
  const team = await api("/workspaces", null, "POST", { name: "Reset team" });
  await api(`/workspaces/${team.id}/attach`, team.key, "POST", { board: board.id, token: board.ownerToken });
  const member = (await api(`/workspaces/${team.id}/invite`, team.key, "POST")).key;
  const openAsMember = async () => (await api(`/workspaces/${team.id}/open/${board.id}`, member, "POST")).token;
  const before = await openAsMember();
  assert.equal((await api(path, before)).status, 200);
  await api(`${path}/share/reset`, board.ownerToken, "POST");
  assert.equal((await api(path, before)).code, "LINK_RESET");
  assert.equal((await api(path, await openAsMember())).status, 200);
  console.log("Reset links: old links end at once, guests leave, the owner stays, new links work");
} finally {
  await browser.close();
  await api(path, board.ownerToken, "DELETE");
}
