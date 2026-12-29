import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  canHoldText, getBoundingBoxResizeHandleAtPoint, getNormalizedBounds, hitTestElement, isElementVisible, moveElements,
  resizeElement, topElementAt, translateElement
} from "@/components/Canvas/drawingUtils";
import { exportToSvg } from "@/components/Canvas/svgExport";
import { SvgPath, tracePencil, traceRough } from "@/components/Canvas/strokePath";
import { wrapText } from "@/components/Canvas/textLayout";
import type { ElementType, WhiteboardElement } from "@shared/types";

function make(type: ElementType, fields: Partial<WhiteboardElement> = {}): WhiteboardElement {
  return { id: type, type, x: 0, y: 0, width: 100, height: 60, strokeColor: "#1e293b", strokeWidth: 2, points: [], ...fields };
}
// Starts and ends at the same place, so its width and height fields are 0.
const loop = make("pencil", {
  x: 200, y: 100, width: 0, height: 0,
  points: Array.from({ length: 41 }, (_, i) => ({
    x: 100 + 100 * Math.cos((i / 40) * Math.PI * 2), y: 100 + 100 * Math.sin((i / 40) * Math.PI * 2)
  }))
});
const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 0.01, `${actual} is not ${expected}`);

describe("geometry", () => {
  test("a shape drawn towards the top left has positive bounds", () => {
    assert.deepEqual(getNormalizedBounds(make("rectangle", { x: 100, y: 100, width: -50, height: -80 })), { x: 50, y: 20, width: 50, height: 80 });
  });

  test("a closed stroke is as large as its ink", () => {
    const bounds = getNormalizedBounds(loop);
    near(bounds.x, 0); near(bounds.y, 0); near(bounds.width, 200); near(bounds.height, 200);
  });

  test("a closed stroke resizes with the pointer", () => {
    const bounds = getNormalizedBounds(resizeElement(loop, "bottom-right", { x: 300, y: 250 }));
    near(bounds.width, 300); near(bounds.height, 250);
  });

  test("an arrow keeps pointing the same way when it is resized", () => {
    const arrow = make("arrow", { x: 300, y: 200, width: -200, height: -100 });
    const resized = resizeElement(arrow, "bottom-right", { x: 400, y: 250 });
    assert.deepEqual([resized.x, resized.y, resized.width, resized.height], [400, 250, -300, -150]);
  });

  test("a level line stays level when it is resized", () => {
    const resized = resizeElement(make("line", { width: 200, height: 0 }), "bottom-right", { x: 300, y: 0 });
    assert.deepEqual([resized.width, resized.height], [300, 0]);
  });

  test("every shape can be hit, and shapes with a label can be edited", () => {
    for (const type of ["rectangle", "diamond", "circle", "ellipse", "text", "sticky", "image"] as const) {
      assert.ok(hitTestElement({ x: 50, y: 30 }, make(type)), type);
      assert.equal(hitTestElement({ x: 300, y: 300 }, make(type)), false, type);
    }
    assert.deepEqual((["diamond", "ellipse", "arrow", "pencil"] as const).map((type) => canHoldText(make(type))), [true, true, false, false]);
  });

  test("a stroke is hit on its ink, not inside its loop", () => {
    assert.ok(hitTestElement({ x: 200, y: 100 }, loop));
    assert.equal(hitTestElement({ x: 100, y: 100 }, loop), false);
  });

  test("the element on top is hit first", () => {
    assert.equal(topElementAt({ x: 10, y: 10 }, [make("rectangle", { id: "below" }), make("rectangle", { id: "above" })])?.id, "above");
    assert.equal(topElementAt({ x: 900, y: 10 }, [make("rectangle")]), undefined);
  });

  test("a dot has no resize handles, so it can be moved", () => {
    assert.equal(getBoundingBoxResizeHandleAtPoint({ x: 5, y: 5 }, { x: 5, y: 5, width: 0, height: 0 }), null);
    assert.equal(getBoundingBoxResizeHandleAtPoint({ x: 0, y: 0 }, { x: 0, y: 0, width: 100, height: 0 }), "top-left");
  });

  test("moving an element moves its ink", () => {
    const moved = getNormalizedBounds(translateElement(loop, 30, -20));
    near(moved.x, 30); near(moved.y, -20);
  });

  test("an attached line follows with the attached end only", () => {
    const arrow = make("arrow", { x: 100, y: 30, width: 200, height: 0, startBinding: { elementId: "a" }, endBinding: { elementId: "b" } });
    const elements = [make("rectangle", { id: "a" }), make("rectangle", { id: "b", x: 300 }), arrow];
    const start = moveElements(elements, new Set(["a"]), 10, 5)[2];
    assert.deepEqual([start.x, start.y, start.width, start.height], [110, 35, 190, -5]);
    const end = moveElements(elements, new Set(["b"]), 10, 5)[2];
    assert.deepEqual([end.x, end.y, end.width, end.height], [100, 30, 210, 5]);
    const both = moveElements(elements, new Set(["a", "b"]), 10, 5)[2];
    assert.deepEqual([both.x, both.y, both.width, both.height], [110, 35, 200, 0]);
  });

  test("only elements that can show ink in the view are drawn", () => {
    const view = { x: 0, y: 0, width: 800, height: 600 };
    assert.ok(isElementVisible(make("rectangle", { x: -100 }), view), "its border touches the edge");
    assert.ok(isElementVisible(make("line", { y: 300, height: 0 }), view), "level line");
    assert.equal(isElementVisible(make("rectangle", { x: 1000 }), view), false);
    // The stroke started outside the view, but its ink crosses it.
    assert.ok(isElementVisible(make("pencil", { x: 5000, y: 0, points: [{ x: 5000, y: 0 }, { x: -50, y: 300 }] }), view));
  });
});

describe("text layout", () => {
  const measure = (text: string) => text.length;
  test("wraps words, keeps blank lines and breaks long words", () => {
    assert.deepEqual(wrapText("one two three\n\nfour", 7, measure), ["one two", "three", "", "four"]);
    assert.deepEqual(wrapText("abcdefghij kl", 4, measure), ["abcd", "efgh", "ij", "kl"]);
    assert.deepEqual(wrapText("", 4, measure), [""]);
  });
  test("keeps the words of a shape label whole", () => {
    assert.deepEqual(wrapText("Decision", 5, measure, false), ["Decision"]);
    assert.deepEqual(wrapText("Big Decision now", 5, measure, false), ["Big", "Decision", "now"]);
  });
  test("always finishes, even without room for a character", () => {
    assert.deepEqual(wrapText("abc", 0, measure), ["a", "b", "c"]);
  });
});

describe("strokes", () => {
  test("a tap leaves a dot", () => {
    const path = new SvgPath();
    tracePencil(path, [{ x: 4, y: 5 }]);
    assert.equal(path.toString(), "M4 5 L4.01 5");
  });
  test("a sketchy shape is the same on every screen and stays near its outline", () => {
    const draw = (id: string) => {
      const path = new SvgPath();
      const element = make("rectangle", { id, roughness: 2 });
      traceRough(path, element, getNormalizedBounds(element));
      return path.toString();
    };
    assert.equal(draw("a"), draw("a"));
    assert.notEqual(draw("a"), draw("b"));
    for (const value of draw("a").match(/-?[\d.]+/g)!.map(Number)) assert.ok(value > -10 && value < 110);
  });
});

describe("SVG export", () => {
  const svg = (elements: WhiteboardElement[], theme: "dark" | "light" = "light") => exportToSvg(elements, theme, "#ffffff");

  test("includes every element type and its label", () => {
    const output = svg([
      make("rectangle", { width: 300, text: "Rect label" }), make("diamond", { width: 300, text: "Diamond label" }),
      make("ellipse", { width: 300, text: "Ellipse label" }),
      make("circle"), make("line"), make("arrow"), make("text", { text: "Plain" }), make("sticky", { text: "Note" }),
      make("image", { imageUrl: "https://example.com/a.png" }), loop
    ]);
    for (const part of ["Rect label", "Diamond label", "Ellipse label", "Plain", "Note", "<rect", "<polygon", "<ellipse", "<line", "<path", "<image"]) {
      assert.ok(output.includes(part), part);
    }
  });

  test("keeps dashes, opacity, half-transparent fills and sketchy outlines", () => {
    assert.match(svg([make("line", { strokeStyle: "dashed" })]), /stroke-dasharray="10 8"/);
    assert.match(svg([make("line", { opacity: 0.4 })]), /<g opacity="0.4">/);
    assert.match(svg([make("rectangle", { fillColor: "#ff0000", fillStyle: "semi" })]), /fill="#ff0000" fill-opacity="0.35"/);
    assert.match(svg([make("rectangle", { roughness: 1 })]), /<path/);
  });

  test("uses ink that is visible on the background", () => {
    assert.match(svg([make("line", { strokeColor: "#ececf1" })], "light"), /stroke="#1e293b"/);
    assert.match(svg([make("line", { strokeColor: "#1e293b" })], "dark"), /stroke="#ececf1"/);
  });

  test("contains the whole of a closed stroke", () => {
    assert.match(svg([loop]), /viewBox="-40 -40 280 280"/);
  });

  test("wraps note text inside the note", () => {
    const output = svg([make("sticky", { width: 200, height: 200, text: "Interview five customers before the launch" })]);
    assert.ok(output.match(/<text/g)!.length > 1);
  });

  test("escapes text and attributes from collaborators", () => {
    const output = svg([
      make("text", { text: "<script>alert(1)</script>\u0007" }),
      make("rectangle", { strokeColor: "\"/><script>alert(2)</script>", fillColor: "\" onload=\"alert(3)" })
    ]);
    assert.equal(output.includes("<script>"), false);
    assert.equal(output.includes("\" onload=\""), false);
    assert.equal(output.includes("\u0007"), false);
  });

  test("an empty board is still a valid file", () => {
    assert.match(svg([]), /^<\?xml[\s\S]*viewBox="-40 -40 800 600"[\s\S]*<\/svg>$/);
  });
});
