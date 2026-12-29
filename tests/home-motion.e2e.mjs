// The home page: drawing on the hero, the board that is drawn by scrolling, and the feature tiles.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const web = process.env.BASE_URL || "http://localhost:3000";
const api = process.env.API_URL || "http://localhost:4001";
const browser = await chromium.launch();

async function open(options) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(web);
  const story = page.locator("#how-it-works");
  const progress = () => story.evaluate((element) => Number(element.style.getPropertyValue("--p")));
  const scrollTo = async (fraction) => {
    await story.evaluate((element, value) => window.scrollTo({
      top: element.getBoundingClientRect().top + scrollY + value * (element.offsetHeight - innerHeight), behavior: "instant"
    }), fraction);
    await page.waitForFunction((value) =>
      Math.abs(Number(document.querySelector("#how-it-works").style.getPropertyValue("--p")) - value) < 0.01, fraction);
  };
  return { page, context, story, progress, scrollTo, errors };
}

try {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    const { page, context, story, progress, scrollTo, errors } = await open({ viewport });
    await page.waitForFunction(() => document.querySelector("#how-it-works").style.getPropertyValue("--p") === "0.0000");
    const recap = story.locator("svg").getByText("3 of 3 done");
    const opacity = () => recap.evaluate((element) => getComputedStyle(element.parentElement).opacity);
    const board = story.locator("svg[role=img]");

    await scrollTo(0.1);
    assert.equal(await opacity(), "0");
    const top = (await board.boundingBox()).y;
    for (const [fraction, step] of [[0.3, "Bring everyone in"], [0.6, "Turn notes into a flow"], [1, "Leave with a to-do list"]]) {
      await scrollTo(fraction);
      assert.ok(Math.abs((await board.boundingBox()).y - top) < 2, "the board stays in place while it is drawn");
      await page.waitForFunction((title) => {
        const steps = [...document.querySelectorAll("#how-it-works li")];
        return steps.every((item) => (getComputedStyle(item).opacity === "1") === item.textContent.startsWith(title));
      }, step);
    }
    assert.equal(await opacity(), "1");
    const bounds = await board.boundingBox();
    const action = await story.getByRole("button", { name: "Start your own board" }).boundingBox();
    assert.ok(bounds.y >= 60 && bounds.y + bounds.height <= viewport.height, "the whole board is in view");
    assert.ok(action.y + action.height <= viewport.height, "the button is in view");
    assert.ok(await progress() > 0.99);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scrolling");
    assert.deepEqual(errors, []);
    await context.close();
  }

  const { page, context, story, progress } = await open({ reducedMotion: "reduce" });
  await page.waitForFunction(() => document.querySelector("#how-it-works").style.getPropertyValue("--p") === "1.0000");
  assert.equal(await progress(), 1);
  assert.ok((await story.boundingBox()).height < 800, "nothing to scroll through without motion");
  await story.getByRole("button", { name: "Start your own board" }).click();
  await page.waitForURL(/\/board\/[\w-]+$/);
  const id = page.url().split("/").pop();
  const token = await page.evaluate((board) => localStorage.getItem("canvasflow:token:" + board), id);
  await context.close();
  await fetch(`${api}/board/${id}`, { method: "DELETE", headers: { Authorization: "Bearer " + token } });
  // --- A visitor draws on the hero, moves a note, and keeps the drawing as a board.
  {
    const { page, context, errors } = await open();
    const hero = page.locator("section").first();
    const box = await hero.boundingBox();
    const hint = page.getByText("This is a real board. Draw on it.");
    await hint.waitFor();
    await page.mouse.click(box.x + 40, box.y + 30);
    assert.ok(await hint.isVisible(), "a click is not a drawing");
    for (const row of [30, 60]) {
      await page.mouse.move(box.x + 60, box.y + row);
      await page.mouse.down();
      await page.mouse.move(box.x + 360, box.y + row + 10, { steps: 12 });
      await page.mouse.up();
    }
    const note = page.getByText("Yes! Let’s test it on Friday");
    const before = await note.boundingBox();
    await page.mouse.move(before.x + 90, before.y + 90);
    await page.mouse.down();
    await page.mouse.move(before.x + 50, before.y + 150, { steps: 6 });
    await page.mouse.up();
    await page.waitForFunction(({ y }) => Math.abs([...document.querySelectorAll("[data-note]")][1].getBoundingClientRect().y - y - 60) < 4, before);

    await page.getByRole("button", { name: "Clear the drawing" }).click();
    await hint.waitFor();
    await page.mouse.move(box.x + 60, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 360, box.y + 50, { steps: 12 });
    await page.mouse.up();

    // --- The tiles respond.
    await page.getByRole("button", { name: "Monday 19 January, 3 votes" }).click();
    await page.getByRole("button", { name: "Monday 19 January, 4 votes", pressed: true }).waitFor();
    await page.getByLabel("Steps, separated by commas").fill("Plan, Build");
    await page.getByRole("img", { name: "Diagram: Plan, then Build" }).waitFor();
    await page.getByRole("button", { name: "Start the timer" }).click();
    await page.getByText("2:58").waitFor();

    await page.getByRole("button", { name: "Keep drawing on a board" }).click();
    await page.waitForURL(/\/board\/[\w-]+$/);
    const id = page.url().split("/").pop();
    const headers = { Authorization: "Bearer " + await page.evaluate((board) => localStorage.getItem("canvasflow:token:" + board), id) };
    const board = await (await fetch(`${api}/board/${id}`, { headers })).json();
    assert.equal(board.title, "My first sketch");
    assert.equal(board.elements.length, 1);
    assert.equal(board.elements[0].type, "pencil");
    assert.ok(board.elements[0].points.length > 5);
    assert.deepEqual(errors, []);
    await context.close();
    await fetch(`${api}/board/${id}`, { method: "DELETE", headers });
  }
  console.log("PASS visitors can draw on the hero, keep the drawing and try the tiles; the home page board is drawn by scrolling, and is complete with reduced motion");
} finally {
  await browser.close();
}
