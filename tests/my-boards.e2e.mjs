// "My boards" for somebody without an account: what this browser made or opened, with pictures, search and actions.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const web = process.env.BASE_URL || "http://localhost:3000";
const api = process.env.API_URL || "http://localhost:4001";
const call = async (path, token, method = "GET", body) => {
  const response = await fetch(api + path, {
    method, headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) }, body: body && JSON.stringify(body)
  });
  return { status: response.status, ...(await response.json()) };
};
const note = { id: "n", type: "sticky", x: 40, y: 40, width: 200, height: 160, text: "Launch", strokeColor: "#818cf8", strokeWidth: 1, fillColor: "#fef08a", points: [] };
const box = { id: "b", type: "rectangle", x: 400, y: 60, width: 180, height: 100, strokeColor: "#ececf1", strokeWidth: 2, points: [] };
const arrow = {
  id: "a", type: "arrow", x: 240, y: 110, width: 160, height: 0, strokeColor: "#ececf1", strokeWidth: 2, points: [],
  startBinding: { elementId: "n" }, endBinding: { elementId: "b" }
};
const make = (title, elements = []) => call("/board", null, "POST", { title, elements });
const [mine, empty, shared, lost, deleted] = [
  await make("Launch plan", [note, box, arrow]), await make("Blank page"), await make("Shared roadmap", [box]),
  await make("Old invite", [box]), await make("Deleted board")
];
const share = async (board, role) => (await call(`/board/${board.id}/share`, board.ownerToken, "POST", { role })).token;
const [viewerKey, lostKey] = [await share(shared, "viewer"), await share(lost, "editor")];
await call(`/board/${lost.id}/share/reset`, lost.ownerToken, "POST");
await call(`/board/${deleted.id}`, deleted.ownerToken, "DELETE");

const browser = await chromium.launch();
const errors = [];
try {
  // --- The endpoints follow the rules for opening a board.
  const ask = (path, boards) => call(path, null, "POST", { boards });
  const listed = await ask("/board/list", [
    { id: mine.id, token: mine.ownerToken }, { id: shared.id, token: viewerKey }, { id: lost.id, token: lostKey },
    { id: mine.id + "x" }, { id: deleted.id, token: deleted.ownerToken }
  ]);
  assert.deepEqual(listed.boards.map(({ role, title }) => [role, title]), [["owner", "Launch plan"], ["viewer", "Shared roadmap"], [null, undefined]]);
  assert.deepEqual(listed.missing, [mine.id + "x", deleted.id]);
  const stolen = await ask("/board/previews", [{ id: mine.id, token: viewerKey }, { id: lost.id, token: lostKey }, { id: shared.id }]);
  assert.deepEqual(stolen.previews, {});
  assert.equal((await ask("/board/previews", Array(13).fill({ id: mine.id }))).status, 400);
  for (const boards of [null, [{}], [{ id: { $gt: "" } }]]) assert.equal((await ask("/board/list", boards)).status, 400);

  const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  await context.addInitScript(() => localStorage.setItem("whiteboard_user_name", "Boards QA"));
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(error.message));

  // --- A first visit explains itself.
  await page.goto(web + "/boards");
  await page.getByRole("heading", { name: "No boards yet" }).waitFor();

  await page.evaluate(({ tokens, recent }) => {
    for (const [id, token] of tokens) localStorage.setItem("canvasflow:token:" + id, token);
    localStorage.setItem("whiteboard_recent_boards", JSON.stringify(recent));
  }, {
    tokens: [[mine.id, mine.ownerToken], [empty.id, empty.ownerToken], [shared.id, viewerKey], [lost.id, lostKey], [deleted.id, deleted.ownerToken]],
    recent: [[shared, "Old name"], [lost, "Old invite"], [deleted, "Deleted board"]].map(([{ id }, title], index) => ({ id, title, visitedAt: index + 1 }))
  });
  await page.goto(web);
  await page.getByRole("link", { name: "My boards" }).click();
  await page.waitForURL(web + "/boards");
  const cards = page.getByRole("list", { name: "Boards" }).getByRole("listitem");
  const card = (title) => cards.filter({ has: page.getByText(title, { exact: true }) });
  await card("Blank page").waitFor();
  assert.deepEqual((await cards.locator("strong").allInnerTexts()).sort(), ["Blank page", "Launch plan", "Old invite", "Shared roadmap"]);
  await card("Shared roadmap").getByText("view only").waitFor();
  await card("Old invite").getByText("The link has stopped working").waitFor();
  assert.equal(await card("Old invite").getByRole("link").count(), 0);
  await card("Blank page").getByText("Nothing on it yet").waitFor();

  // --- The picture shows what is on the board: the yellow note is in it.
  await card("Launch plan").locator("canvas").waitFor();
  await page.waitForFunction((href) => {
    const canvas = document.querySelector(`a[href="${href}"] canvas`);
    if (!canvas?.width) return false;
    const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    let yellow = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 220 && data[i + 1] > 200 && data[i + 2] < 180 && data[i + 3] > 200) yellow++;
    return yellow > 200;
  }, `/board/${mine.id}`);

  // --- While the server does not answer, boards can be opened but nothing can be lost, and the page recovers by itself.
  let isDown = true;
  await page.route("**/board/list", (route) => isDown ? route.fulfill({ status: 404, contentType: "text/html", body: "<html></html>" }) : route.continue());
  await page.reload();
  await page.getByText("This page keeps trying").waitFor();
  assert.equal(await page.getByText("404").count(), 0);
  assert.equal(await card("Old name").getByRole("link").count(), 1);
  assert.equal(await page.getByRole("button", { name: /^Options for/ }).count(), 0, "no actions while the owner is not known");
  isDown = false;
  await card("Launch plan").locator("canvas").waitFor();
  await page.getByText("This page keeps trying").waitFor({ state: "detached" });

  // --- Search and sort.
  const search = page.getByRole("searchbox", { name: "Search boards by name" });
  await search.fill("plan LAUNCH");
  assert.deepEqual(await cards.locator("strong").allInnerTexts(), ["Launch plan"]);
  await search.fill("nothing like this");
  await page.getByRole("button", { name: "Show all boards" }).click();
  await page.getByRole("button", { name: "Name", exact: true }).click();
  assert.deepEqual(await cards.locator("strong").allInnerTexts(), ["Blank page", "Launch plan", "Old invite", "Shared roadmap"]);

  // --- Every role gets the actions that work for it.
  const actions = async (title) => {
    await page.getByRole("button", { name: `Options for ${title}`, exact: true }).click();
    return page.getByRole("menuitem").allInnerTexts();
  };
  assert.deepEqual((await actions("Old invite")).map((text) => text.trim()), ["Remove from this list"]);
  await page.getByRole("menuitem").click();
  await card("Old invite").waitFor({ state: "detached" });
  assert.deepEqual((await actions("Shared roadmap")).map((text) => text.trim()), ["Make a copy", "Remove from this list"]);
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("menu").count(), 0);

  // --- A copy has the same content, belongs to this browser, and does not touch the original.
  await actions("Launch plan");
  await page.getByRole("menuitem", { name: "Make a copy" }).click();
  await card("Copy of Launch plan").waitFor();
  const copyId = (await card("Copy of Launch plan").getByRole("link").getAttribute("href")).split("/").pop();
  const copyToken = await page.evaluate((id) => localStorage.getItem("canvasflow:token:" + id), copyId);
  const copied = await call(`/board/${copyId}`, copyToken);
  assert.deepEqual(copied.elements, (await call(`/board/${mine.id}`, mine.ownerToken)).elements);

  // --- Rename with the keyboard only.
  await page.getByRole("button", { name: "Options for Copy of Launch plan" }).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.getByRole("textbox", { name: "Board name" }).waitFor();
  await page.keyboard.type("Second launch");
  await page.keyboard.press("Enter");
  await card("Second launch").waitFor();
  assert.equal((await call(`/board/${copyId}`, copyToken)).title, "Second launch");

  // --- Deleting asks first.
  await actions("Second launch");
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Keep board" }).click();
  assert.equal((await call(`/board/${copyId}`, copyToken)).status, 200);
  await actions("Second launch");
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Delete board" }).click();
  await card("Second launch").waitFor({ state: "detached" });
  assert.equal((await call(`/board/${copyId}`, copyToken)).status, 404);
  assert.equal((await call(`/board/${mine.id}`, mine.ownerToken)).status, 200);

  // --- The board's own menu leads here, and a new board starts here.
  await card("Launch plan").getByRole("link").click();
  await page.locator(".board-canvas").waitFor();
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("button", { name: "My boards" }).click();
  await card("Launch plan").waitFor();
  await page.getByRole("button", { name: "New board" }).click();
  await page.waitForURL(/\/board\/[\w-]+$/);

  // --- It fits every screen.
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(web + "/boards");
    await card("Launch plan").waitFor();
    for (const button of await page.getByRole("button", { name: /^Options for/ }).all()) {
      await button.click();
      const menu = await page.getByRole("menu").boundingBox();
      assert.ok(menu.x >= 0 && menu.x + menu.width <= width, `menu fits at ${width}: ${JSON.stringify(menu)}`);
      await page.keyboard.press("Escape");
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `no sideways scroll at ${width}`);
  }
  assert.deepEqual(errors, []);
  console.log("PASS my boards shows, finds, copies, renames and deletes boards");
} finally {
  await browser.close();
  for (const { id, ownerToken } of [mine, empty, shared, lost]) await call(`/board/${id}`, ownerToken, "DELETE").catch(() => {});
}
