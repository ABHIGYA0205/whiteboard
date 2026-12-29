// Keyboard, clipboard, images, wheel, selection and exports, on a real canvas with a real clipboard.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import sharp from "sharp";

const web = process.env.BASE_URL || "http://localhost:3000";
const api = process.env.API_URL || "http://localhost:4001";
const boards = [];
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: web });
await context.addInitScript(() => localStorage.setItem("whiteboard_user_name", "Input QA"));

const shape = (fields) => ({
  id: crypto.randomUUID(), type: "rectangle", x: 0, y: 0, width: 200, height: 120, strokeColor: "#1e293b", strokeWidth: 2, points: [], ...fields
});

async function openBoard(elements = []) {
  const response = await fetch(api + "/board", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "Input", elements })
  });
  assert.equal(response.status, 201);
  const { id, ownerToken } = await response.json();
  const headers = { Authorization: "Bearer " + ownerToken };
  boards.push({ id, headers });
  const page = await context.newPage();
  page.on("pageerror", (error) => { throw error; });
  await page.goto(`${web}/board/${id}?share=${encodeURIComponent(ownerToken)}`);
  await page.locator(".board-canvas").waitFor();
  const saved = async () => {
    const response = await fetch(`${api}/board/${id}`, { headers });
    assert.equal(response.status, 200, "read the stored board");
    return (await response.json()).elements;
  };
  // Polls the stored board, so a check also proves that the change was saved.
  const until = async (label, check) => {
    let elements;
    for (let attempt = 0; attempt < 16; attempt++) {
      elements = await saved();
      if (check(elements)) return elements;
      await page.waitForTimeout(500);
    }
    assert.fail(`${label}: ${JSON.stringify(elements)?.slice(0, 600)}`);
  };
  const settle = () => page.waitForTimeout(1500);
  const drag = async (points) => {
    await page.mouse.move(...points[0]);
    await page.mouse.down();
    for (const point of points.slice(1)) await page.mouse.move(...point, { steps: 4 });
    await page.mouse.up();
  };
  const zoom = () => page.getByRole("button", { name: "Reset zoom" }).filter({ visible: true }).innerText();
  return { page, saved, until, settle, drag, zoom };
}

try {
  // --- The browser keeps its own shortcuts, and cutting nothing clears nothing.
  {
    const { page, saved, settle } = await openBoard([shape()]);
    const prevented = await page.evaluate(() => ["r", "t", "l", "n", "k", "e", "p", "x", "0", "-"].filter((key) => {
      const event = new KeyboardEvent("keydown", { key, ctrlKey: true, bubbles: true, cancelable: true });
      document.body.dispatchEvent(event);
      return event.defaultPrevented;
    }));
    assert.deepEqual(prevented, []);
    await page.keyboard.press("Control+x");
    await settle();
    assert.equal((await saved()).length, 1);
    await page.close();
  }

  // --- Cut, paste into another board, nudge, undo.
  {
    const first = await openBoard([shape({ text: "Move me" }), shape({ x: 400, text: "Stay" })]);
    await first.page.keyboard.press("v");
    await first.page.keyboard.press("Control+a");
    await first.page.keyboard.press("Control+c");
    const second = await openBoard();
    await second.page.keyboard.press("Control+v");
    const pasted = await second.until("paste into another board", (elements) => elements.length === 2);
    assert.deepEqual(pasted.map(({ text }) => text).sort(), ["Move me", "Stay"]);

    const before = Object.fromEntries(pasted.map(({ id, x }) => [id, x]));
    await second.page.keyboard.press("Shift+ArrowRight");
    await second.page.keyboard.press("ArrowRight");
    await second.until("nudge by 11", (elements) => elements.every(({ id, x }) => Math.abs(x - before[id] - 11) < 0.01));
    await second.page.keyboard.press("Control+z");
    await second.until("one undo for the run", (elements) => elements.every(({ id, x }) => Math.abs(x - before[id]) < 0.01));
    await second.page.keyboard.press("Control+x");
    await second.until("cut", (elements) => elements.length === 0);
    await second.page.keyboard.press("Control+v");
    await second.until("paste after cut", (elements) => elements.length === 2);
    await first.page.close();
    await second.page.close();
  }

  // --- Images keep their proportions, from the clipboard and when dropped. Plain text becomes a text box.
  {
    const { page, until } = await openBoard();
    const makeImage = `async () => {
      const canvas = Object.assign(document.createElement("canvas"), { width: 800, height: 200 });
      canvas.getContext("2d").fillRect(0, 0, 800, 200);
      return new Promise((resolve) => canvas.toBlob(resolve));
    }`;
    await page.evaluate(`(${makeImage})().then((blob) => navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]))`);
    await page.keyboard.press("Control+v");
    const [image] = await until("paste an image", (elements) => elements.length === 1);
    assert.deepEqual([image.type, image.width, image.height], ["image", 400, 100]);
    assert.match(image.imageUrl, /\/uploads\//);

    await page.evaluate(`(${makeImage})().then((blob) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([blob], "a.png", { type: "image/png" }));
      document.querySelector(".canvas-shell").dispatchEvent(
        new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer, clientX: 700, clientY: 400 }));
    })`);
    const dropped = (await until("drop an image", (elements) => elements.length === 2))[1];
    assert.deepEqual([dropped.x, dropped.y, dropped.width, dropped.height], [500, 350, 400, 100]);

    await page.evaluate(() => navigator.clipboard.writeText("From another app"));
    await page.keyboard.press("Control+v");
    await until("paste text", (elements) => elements.some(({ type, text }) => type === "text" && text === "From another app"));

    let choosers = 0;
    page.on("filechooser", () => choosers++);
    // The browser only reports a file picker once the listener has been registered with it.
    await page.waitForTimeout(300);
    await page.keyboard.press("i");
    await page.waitForTimeout(700);
    assert.equal(choosers, 1);
    await page.close();
  }

  // --- A click is not a shape. A closed stroke can be selected, resized and moved as a whole.
  {
    const { page, saved, until, settle, drag } = await openBoard();
    await page.keyboard.press("r");
    await page.mouse.click(700, 450);
    await settle();
    assert.equal((await saved()).length, 0);

    await page.keyboard.press("p");
    await drag(Array.from({ length: 41 }, (_, i) => [
      700 + 100 * Math.cos((i / 40) * Math.PI * 2), 450 + 100 * Math.sin((i / 40) * Math.PI * 2)
    ]));
    await until("stroke saved", (elements) => elements.length === 1);
    const span = ({ points }, axis) => {
      const values = points.map((point) => point[axis]);
      return [Math.min(...values), Math.max(...values)];
    };
    await page.keyboard.press("v");
    await page.mouse.click(800, 450);
    await drag([[800, 550], [900, 600]]);
    await until("stroke resized", ([stroke]) => {
      const [left, right] = span(stroke, "x");
      const [top, bottom] = span(stroke, "y");
      return Math.abs(right - left - 300) < 4 && Math.abs(bottom - top - 250) < 4;
    });
    await page.close();
  }

  // --- Scrolling moves the board, Ctrl + scroll zooms, Space + drag moves it, and zoom keys work.
  {
    const { page, saved, settle, drag, zoom } = await openBoard([shape({ x: 500, y: 300 })]);
    const cursor = () => page.evaluate(() => document.querySelector(".board-canvas").style.cursor);
    await page.keyboard.press("0");
    await page.mouse.move(700, 450);
    await page.mouse.wheel(0, 120);
    assert.equal(await zoom(), "100%");
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -120);
    await page.keyboard.up("Control");
    await page.waitForFunction(() => /11\d%/.test(document.querySelector('[aria-label="Reset zoom"].zoom-display-btn').textContent));
    await page.keyboard.press("0");
    await page.keyboard.press("+");
    assert.equal(await zoom(), "110%");
    await page.keyboard.press("p");
    assert.equal(await cursor(), "crosshair");
    await page.keyboard.down("Space");
    assert.equal(await cursor(), "grab");
    await drag([[900, 600], [1000, 650]]);
    await page.keyboard.up("Space");
    assert.equal(await cursor(), "crosshair");
    await settle();
    assert.equal((await saved()).length, 1, "Space + drag must not draw");
    await page.close();
  }

  // --- Exports match the board, and dark ink stays visible on the light background.
  {
    const { page } = await openBoard([
      shape({ text: "Start", fillColor: "#bfdbfe", fillStyle: "semi" }),
      shape({ type: "diamond", x: 320, text: "Approved?" }),
      shape({ type: "arrow", x: 200, y: 60, width: 120, height: 0 }),
      shape({ type: "ellipse", x: 620, text: "Done", strokeStyle: "dashed" })
    ]);
    const exportAs = async (name) => {
      await page.getByRole("button", { name: "Open menu" }).click();
      if (name === "theme") {
        await page.getByRole("dialog", { name: "Board settings and file menu" }).getByRole("button", { name: "Switch to light theme" }).click();
        await page.keyboard.press("Escape");
        return;
      }
      const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name }).click()]);
      return readFile(await download.path());
    };
    await exportAs("theme");
    const png = sharp(await exportAs("Export canvas to PNG image"));
    const { width, height } = await png.metadata();
    assert.deepEqual([width, height], [(820 + 48) * 2, (120 + 48) * 2]);
    // The middle of the rectangle's top border.
    const { data, info } = await png.removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const pixel = (24 * 2 * info.width + (24 + 60) * 2) * info.channels;
    assert.ok(data[pixel] < 90, `the outline is almost invisible (${data[pixel]})`);

    const svg = (await exportAs("Export canvas to vector SVG")).toString();
    for (const part of ["Start", "Approved?", "Done", "<ellipse", "stroke-dasharray", "fill-opacity"]) assert.ok(svg.includes(part), part);
    assert.equal(svg.match(/<polygon/g).length, 2, "diamond and arrowhead");

    const [shortcut] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Control+Shift+E")]);
    assert.match(shortcut.suggestedFilename(), /\.png$/);
    await page.close();
  }

  // --- /board without an id opens the home page.
  {
    const page = await context.newPage();
    await page.goto(web + "/board");
    await page.waitForURL(web + "/");
    await page.close();
  }

  console.log("PASS keyboard, clipboard, images, strokes, viewport and exports");
} finally {
  await browser.close();
  await Promise.all(boards.map(({ id, headers }) => fetch(`${api}/board/${id}`, { method: "DELETE", headers })));
}
