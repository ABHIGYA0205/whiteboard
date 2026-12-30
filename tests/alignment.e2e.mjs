// Shapes snap into line while they are moved, resized and drawn, and guides show up only during the drag.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import sharp from "sharp";

const web = process.env.BASE_URL || "http://localhost:3000";
const api = process.env.API_URL || "http://localhost:4001";
const boards = [];
const browser = await chromium.launch();

const shape = (fields) => ({
  id: crypto.randomUUID(), type: "rectangle", x: 0, y: 0, width: 200, height: 100, strokeColor: "#1e293b", fillColor: "#bfdbfe", strokeWidth: 2, points: [], ...fields
});

async function openBoard(elements, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light", ...options });
  await context.addInitScript(() => {
    localStorage.setItem("whiteboard_user_name", "Alignment QA");
    localStorage.setItem("canvasflow:theme", "light");
  });
  const response = await fetch(api + "/board", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Alignment", elements })
  });
  assert.equal(response.status, 201);
  const { id, ownerToken } = await response.json();
  const headers = { Authorization: "Bearer " + ownerToken };
  boards.push({ id, headers });
  const page = await context.newPage();
  page.on("pageerror", (error) => { throw error; });
  await page.goto(`${web}/board/${id}?share=${encodeURIComponent(ownerToken)}`);
  await page.locator(".board-canvas").waitFor();
  await page.waitForTimeout(800);

  const saved = async () => (await (await fetch(`${api}/board/${id}`, { headers })).json()).elements;
  // Polls the stored board, so a check also proves that the change was saved.
  const until = async (label, check) => {
    let current;
    for (let attempt = 0; attempt < 16; attempt++) {
      current = await saved();
      if (check(current)) return current;
      await page.waitForTimeout(500);
    }
    assert.fail(`${label}: ${JSON.stringify(current)?.slice(0, 600)}`);
  };
  const frames = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const pixels = async (matches) => {
    await frames();
    const { data, info } = await sharp(await page.locator(".board-canvas").screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const found = [];
    for (let i = 0; i < data.length; i += info.channels) {
      const at = i / info.channels;
      if (matches(data[i], data[i + 1], data[i + 2])) found.push([at % info.width, Math.floor(at / info.width)]);
    }
    return found;
  };
  /** Counts the pixels in the guide color. An avatar in the header can have a similar one. */
  const guidePixels = async () => (await pixels((r, g, b) => r > 190 && r - g > 50 && b - g > 15 && r > b)).filter(([, y]) => y > 80).length;

  // An opened board is centered, so the pointer has to go from board to screen positions.
  const filled = elements.filter(({ type }) => type === "rectangle");
  const blue = await pixels((r, g, b) => r === 191 && g === 219 && b === 254);
  const smallest = (list, axis) => list.reduce((least, item) => Math.min(least, item[axis]), Infinity);
  const offset = [smallest(blue, 0) - 1 - smallest(filled, "x"), smallest(blue, 1) - 1 - smallest(filled, "y")];
  const move = ([x, y], steps = 1) => page.mouse.move(x + offset[0], y + offset[1], { steps });
  const drop = () => page.mouse.up();
  const click = async (point) => {
    await move(point);
    await page.mouse.down();
    await drop();
  };
  const grab = async (from, to) => {
    await move(from);
    await page.mouse.down();
    await move(to, 6);
  };
  return { page, saved, until, guidePixels, move, click, grab, drop };
}

const near = (value, expected) => Math.abs(value - expected) < 0.01;

try {
  // --- Moving.
  {
    const still = shape({ x: 500, y: 200 });
    const moving = shape({ x: 800, y: 450 });
    const { page, saved, until, guidePixels, move, click, grab, drop } = await openBoard([still, moving]);
    const find = (elements) => elements.find(({ id }) => id === moving.id);
    await page.keyboard.press("v");

    assert.equal(await guidePixels(), 0, "no guides before the drag");

    // Selecting something never opens the color panel. Its button does, also with nothing selected.
    const tray = page.locator(".style-tray");
    await click([900, 500]);
    assert.equal(await tray.count(), 0, "a selection must not open the color panel");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Color and style", exact: true }).filter({ visible: true }).click();
    await tray.waitFor();
    await tray.getByRole("button", { name: "Close color and style" }).click();
    await click([600, 250]);
    assert.equal(await tray.count(), 0, "a closed color panel stays closed");
    await grab([900, 500], [604, 500]);
    assert.ok(await guidePixels() > 150, "a guide shows while the shape is in line");
    await drop();
    assert.equal(await guidePixels(), 0, "guides go away when the shape is dropped");
    await until("snapped to the left edge", (elements) => near(find(elements).x, 500) && near(find(elements).y, 450));

    // One undo brings it back to where the drag began.
    await page.keyboard.press("Control+z");
    await until("one undo step", (elements) => near(find(elements).x, 800));

    // The pointer keeps its place on the shape after it lets go of a line.
    await grab([900, 500], [604, 500]);
    await move([660, 520], 5);
    assert.equal(await guidePixels(), 0, "no guide away from the line");
    await drop();
    await until("free again", (elements) => near(find(elements).x, 560) && near(find(elements).y, 470));

    // Ctrl places a shape freely.
    await page.keyboard.down("Control");
    await move([660, 520]);
    await page.mouse.down();
    await move([603, 520], 5);
    assert.equal(await guidePixels(), 0, "no guides with Ctrl");
    await drop();
    await page.keyboard.up("Control");
    await until("not snapped with Ctrl", (elements) => near(find(elements).x, 503));

    // An unsteady click does not make a shape jump into line.
    await move([603, 520]);
    await page.mouse.down();
    await move([605, 520]);
    await drop();
    await page.waitForTimeout(1500);
    assert.ok(near(find(await saved()).x, 505), `an unsteady click moved the shape to ${find(await saved()).x}`);
    await page.context().close();
  }

  // --- Equal gaps, several shapes at once, and an arrow that stays attached.
  {
    const left = shape({ x: 300, y: 200 });
    const right = shape({ x: 900, y: 200 });
    const middle = shape({ x: 640, y: 400 });
    const below = shape({ x: 640, y: 540 });
    const arrow = shape({
      type: "arrow", x: 500, y: 250, width: 140, height: 200, fillColor: "transparent",
      startBinding: { elementId: left.id }, endBinding: { elementId: middle.id }
    });
    const { page, until, guidePixels, click, grab, drop } = await openBoard([left, right, middle, below, arrow]);
    await page.keyboard.press("v");
    await click([740, 430]);
    await page.keyboard.down("Shift");
    await click([740, 590]);
    await page.keyboard.up("Shift");
    await grab([740, 430], [704, 232]);
    assert.ok(await guidePixels() > 100, "gap guides show");
    await drop();
    const elements = await until("halfway between the two", (all) => {
      const [a, b] = [middle, below].map(({ id }) => all.find((element) => element.id === id));
      return near(a.x, 600) && near(a.y, 200) && near(b.x, 600) && near(b.y, 340);
    });
    const attached = elements.find(({ id }) => id === arrow.id);
    assert.ok(near(attached.x, 500) && near(attached.width, 100) && near(attached.height, 0), JSON.stringify(attached));
    await page.context().close();
  }

  // --- Resizing and drawing.
  {
    const still = shape({ x: 500, y: 200 });
    const sized = shape({ x: 500, y: 400, width: 120 });
    const { page, until, guidePixels, click, grab, drop } = await openBoard([still, sized]);
    await page.keyboard.press("v");
    await click([560, 450]);
    await grab([620, 500], [704, 540]);
    assert.ok(await guidePixels() > 150, "a guide shows while resizing");
    await drop();
    await until("same width as the shape above", (all) => {
      const element = all.find(({ id }) => id === sized.id);
      return near(element.width, 200) && near(element.height, 140);
    });

    await page.keyboard.press("Escape");
    await page.keyboard.press("r");
    await grab([800, 240], [950, 304]);
    assert.ok(await guidePixels() > 150, "a guide shows while drawing");
    await drop();
    assert.equal(await guidePixels(), 0);
    await until("the new shape ends level with the first one", (all) =>
      all.length === 3 && near(all[2].width, 150) && near(all[2].y + all[2].height, 300));
    await page.context().close();
  }
  console.log("Alignment checks passed.");
} finally {
  await browser.close();
  for (const { id, headers } of boards) await fetch(`${api}/board/${id}`, { method: "DELETE", headers }).catch(() => {});
}
