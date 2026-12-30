import assert from "node:assert/strict";
import { test } from "node:test";
import { drawDiagram, parseSteps } from "../client/lib/textDiagram";

const texts = (input: string) => parseSteps(input).map(({ text }) => text);
const shapes = (input: string, layout: "across" | "down" | "loop" = "across") =>
  drawDiagram(input, layout).filter(({ type }) => type === "rectangle" || type === "diamond");

test("steps come from lines, arrows, list marks or a sentence with commas", () => {
  assert.deepEqual(texts("Plan\n\nBuild\nTest"), ["Plan", "Build", "Test"]);
  assert.deepEqual(texts("Plan -> Build --> Test => Ship → Rest"), ["Plan", "Build", "Test", "Ship", "Rest"]);
  assert.deepEqual(texts("1. Plan\n2) Build\n- Test\n• Ship"), ["Plan", "Build", "Test", "Ship"]);
  assert.deepEqual(texts("cart, payment, and delivery then review"), ["cart", "payment", "delivery", "review"]);
  assert.deepEqual(texts("Pack, label and weigh\nShip"), ["Pack, label and weigh", "Ship"]);
  assert.deepEqual(texts("  \n "), []);
});

test("the text decides what is drawn, not single words in it", () => {
  // The old generator saw "ci" and "auth" here, and drew a deployment and a login.
  assert.deepEqual(shapes("Ask the author\nMake a decision").map(({ text }) => text), ["Ask the author", "Make a decision"]);
});

test("a question is a decision with labelled ways out", () => {
  const steps = parseSteps("Pay\nCard OK?\nyes: Pack -> Ship\nno: Ask again\nmaybe: Call\nNote: done");
  assert.deepEqual(steps.map(({ text, label }) => [text, label]), [
    ["Pay", undefined], ["Card OK?", undefined], ["Pack", "yes"], ["Ship", undefined]
  ]);
  assert.deepEqual(steps[1].sides.map((side) => side.map(({ text, label }) => [text, label])), [
    [["Ask again", "no"]], [["Call", "maybe"]], [["done", "Note"]]
  ]);
  const drawn = drawDiagram("Card OK?\nyes: Ship\nno: Ask again", "across");
  assert.deepEqual(drawn.filter(({ type }) => type === "text").map(({ text }) => text).sort(), ["no", "yes"]);
  assert.equal(drawn.filter(({ type }) => type === "diamond").length, 1);
});

test("shapes never overlap, arrows are attached, and the result starts at the given place", () => {
  const inputs = [
    "A\nB\nC", Array.from({ length: 17 }, (_, i) => `Step ${i + 1}`).join("\n"),
    "Start\nReady?\nyes: Go -> Arrive\nno: Wait -> Check again\nEnd", `${"A long step that needs several lines ".repeat(3)}\nB\nC\nD?`
  ];
  for (const input of inputs) {
    for (const layout of ["across", "down", "loop"] as const) {
      const elements = drawDiagram(input, layout, 100, 50);
      const boxes = elements.filter(({ type }) => type === "rectangle" || type === "diamond");
      const info = `${layout}: ${input.slice(0, 20)}`;
      for (const [i, a] of boxes.entries()) {
        for (const b of boxes.slice(i + 1)) {
          const isApart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
          assert.ok(isApart, `${info}: "${a.text}" covers "${b.text}"`);
        }
      }
      const ids = new Set(boxes.map(({ id }) => id));
      const arrows = elements.filter(({ type }) => type === "arrow");
      assert.ok(arrows.length >= boxes.length - 1, info);
      assert.ok(arrows.every(({ startBinding, endBinding }) => ids.has(startBinding!.elementId) && ids.has(endBinding!.elementId)), info);
      assert.ok(Math.abs(Math.min(...elements.map(({ x, width }) => Math.min(x, x + width))) - 100) < 0.01, info);
      assert.ok(Math.abs(Math.min(...elements.map(({ y, height }) => Math.min(y, y + height))) - 50) < 0.01, info);
      assert.ok(elements.every(({ x, y, width, height }) => [x, y, width, height].every(Number.isFinite)), info);
    }
  }
});
