import assert from "node:assert/strict";
import { chromium } from "playwright";

const web = process.env.BASE_URL || "http://localhost:3000";
const api = process.env.API_URL || "http://localhost:4001";
const board = await (await fetch(api + "/board", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ title: "Launch retro", elements: [{
    id: "idea", type: "sticky", x: 1120, y: 200, width: 200, height: 160, text: "Invite pilot teams",
    strokeColor: "#818cf8", strokeWidth: 1, points: []
  }] })
})).json();
assert.ok(board.ownerToken);
const path = "/board/" + board.id;
const headers = { Authorization: "Bearer " + board.ownerToken, "Content-Type": "application/json" };
const browser = await chromium.launch();
const errors = [];
const button = (page, name) => page.getByRole("button", { name, exact: true });
async function participant(role) {
  const token = role === "owner" ? board.ownerToken : (await (await fetch(api + path + "/share", {
    method: "POST", headers, body: JSON.stringify({ role })
  })).json()).token;
  const page = await browser.newPage({ viewport: role === "viewer" ? { width: 320, height: 568 } : { width: 1280, height: 800 } });
  page.setDefaultTimeout(12000);
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(name => sessionStorage.setItem("whiteboard_user_name", name), role);
  await page.goto(web + path + "?share=" + encodeURIComponent(token));
  await page.locator(".board-canvas").waitFor();
  return page;
}

try {
  const owner = await participant("owner");
  const editor = await participant("editor");
  const viewer = await participant("viewer");
  await owner.context().grantPermissions(["clipboard-write", "clipboard-read"]);
  await owner.keyboard.press("Control+f");
  await owner.getByRole("searchbox").fill("PILOT");
  await button(owner, "Make action").click();
  await owner.getByLabel("Owner", { exact: true }).fill("Sam");
  await owner.getByLabel("Due date").fill("2027-04-12");
  await button(owner, "Save changes").click();
  await button(editor, "Action items").click();
  const check = page => page.getByRole("checkbox", { name: "Complete Invite pilot teams" });
  await check(editor).waitFor();
  await check(editor).check();
  await owner.getByText("1 of 1 done").waitFor();
  await button(owner, "New action").click();
  await owner.getByLabel("Action", { exact: true }).fill("Summarize feedback");
  await button(owner, "Add action").click();
  await owner.getByText("1 of 2 done").waitFor();
  await button(owner, "Copy recap").click();
  await owner.getByText("All action items copied.").waitFor();
  const recap = await owner.evaluate(() => navigator.clipboard.readText());
  assert.ok(recap.includes("- [x] Invite pilot teams · Sam · Due 2027-04-12"));
  assert.ok(recap.includes("- [ ] Summarize feedback"));
  assert.ok(!recap.includes(board.ownerToken));
  if (process.env.ORGANIZER_SCREENSHOT) await owner.screenshot({ path: process.env.ORGANIZER_SCREENSHOT });
  await owner.getByLabel("Open only").check();
  assert.equal(await check(owner).count(), 0);
  await owner.getByText("Summarize feedback").click();
  await owner.getByRole("dialog", { name: "Board organizer" }).waitFor({ state: "hidden" });
  console.log("PASS sticky conversion, live completion, new actions, filtering, recap and jump to note");

  await button(viewer, "Open menu").click();
  await button(viewer, "Action items").click();
  await viewer.getByText("1 of 2 done").waitFor();
  assert.ok(await check(viewer).isDisabled());
  assert.equal(await button(viewer, "New action").count(), 0);
  assert.equal(await button(viewer, "Edit action").count(), 0);
  assert.ok(await viewer.locator("dialog").evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth));
  const until = Date.now() + 8000;
  let saved;
  do {
    saved = await (await fetch(api + path, { headers })).json();
    if (saved.elements.length === 2 && saved.elements[0].text.startsWith("☑")) break;
    await new Promise(resolve => setTimeout(resolve, 200));
  } while (Date.now() < until);
  assert.equal(saved.elements.length, 2);
  assert.equal(saved.elements[0].id, "idea");
  assert.ok(saved.elements[0].text.startsWith("☑"));
  await owner.reload();
  await button(owner, "Action items").click();
  await owner.getByText("1 of 2 done").waitFor();
  await owner.getByRole("searchbox").fill("Sam");
  assert.ok(await check(owner).isChecked());
  await owner.evaluate(() => Object.defineProperty(window, "Summarizer", {
    configurable: true, value: { availability: async () => "available", create: async () => ({
      summarize: async text => "Highlights " + text, destroy() {}
    }) }
  }));
  await button(owner, "AI summary").click();
  await owner.getByLabel("Meeting notes").fill("Approve the release");
  await button(owner, "Generate summary").click();
  await owner.getByText(/On-device AI draft/).waitFor();
  const draft = await owner.getByLabel("Meeting summary").inputValue();
  assert.match(draft, /Highlights Approve the release/);
  assert.match(draft, /Sam · Due 2027-04-12/);
  await owner.evaluate(() => Object.defineProperty(window, "Summarizer", { value: undefined }));
  await button(owner, "Generate summary").click();
  await owner.getByText(/Local outline/).waitFor();
  assert.ok(!(await owner.getByLabel("Meeting summary").inputValue()).includes("Highlights"));
  console.log("PASS browser AI contract, exact action details and unavailable model fallback");
  await owner.keyboard.press("Escape");
  await owner.locator("dialog").waitFor({ state: "hidden" });
  await viewer.keyboard.press("Escape");
  await editor.keyboard.press("Escape");
  for (const page of [owner, editor, viewer]) {
    await button(page, "Open menu").click();
    await button(page, "Workshop").click();
  }
  await button(owner, "Start timer").click();
  await button(owner, "Pause").click();
  for (const page of [owner, editor, viewer]) await page.getByRole("timer").filter({ hasText: "paused" }).waitFor();
  assert.equal(await viewer.getByRole("timer").innerText(), await owner.getByRole("timer").innerText());
  assert.equal(await button(editor, "Resume").count(), 0);
  await button(owner, "Resume").click();
  await owner.getByLabel("Poll question").fill("Next release?");
  await owner.getByLabel(/Choices/).fill("April\nMay");
  await button(owner, "Start vote").click();
  await button(editor, "Vote for May").click();
  await owner.getByText(/1 vote ·/).waitFor();
  assert.ok(await button(viewer, "Vote for May").isDisabled());
  await editor.reload();
  await editor.getByText(/Live vote/).click();
  await button(editor, "Vote for April").click();
  await button(owner, "Vote for April").getByText("1").waitFor();
  assert.ok(await owner.getByText(/1 vote ·/).isVisible());
  await button(owner, "Close voting").click();
  await editor.getByText(/Voting closed/).waitFor();
  assert.ok(await button(editor, "Vote for April").isDisabled());
  console.log("PASS shared countdown, voting, reconnect, permissions and close");
  assert.deepEqual(errors, []);
  console.log("PASS read-only mobile, storage, reload, owner search and keyboard dismissal");
} finally {
  await browser.close();
  await fetch(api + path, { method: "DELETE", headers });
}
