import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { moveElements } from "@/components/Canvas/drawingUtils";
import { parseElements, serializeElements } from "@/lib/boardClipboard";
import { applyWheel, MAX_ZOOM, MIN_ZOOM, zoomAround } from "@/lib/viewport";
import { newId } from "@/lib/id";
import { cloneElements, useBoardStore } from "@/store/boardStore";
import { isBoardElement, MAX_ELEMENT_POINTS, MAX_TEXT_LENGTH } from "@shared/validate";
import type { WhiteboardElement } from "@shared/types";

const box = (id: string, fields: Partial<WhiteboardElement> = {}): WhiteboardElement => ({
  id, type: "rectangle", x: 0, y: 0, width: 100, height: 60, strokeColor: "#1e293b", strokeWidth: 2, points: [], ...fields
});
const scroll = (fields: Partial<WheelEvent>) =>
  ({ deltaX: 0, deltaY: 0, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false, ...fields });

describe("viewport", () => {
  test("zooming keeps the anchor in place and stops at the limits", () => {
    const next = zoomAround({ x: 10, y: 20, zoom: 1 }, 2, { x: 110, y: 220 });
    assert.deepEqual(next, { x: -90, y: -180, zoom: 2 });
    assert.equal(zoomAround(next, 900, { x: 0, y: 0 }).zoom, MAX_ZOOM);
    assert.equal(zoomAround(next, 0, { x: 0, y: 0 }).zoom, MIN_ZOOM);
  });

  test("scrolling moves the board, and Ctrl or Cmd zooms it", () => {
    const view = { x: 0, y: 0, zoom: 1 };
    assert.deepEqual(applyWheel(view, scroll({ deltaX: 5, deltaY: 30 }), { x: 0, y: 0 }), { x: -5, y: -30, zoom: 1 });
    assert.deepEqual(applyWheel(view, scroll({ deltaY: 30, shiftKey: true }), { x: 0, y: 0 }), { x: -30, y: 0, zoom: 1 });
    assert.deepEqual(applyWheel(view, scroll({ deltaY: 3, deltaMode: 1 }), { x: 0, y: 0 }), { x: 0, y: -48, zoom: 1 });
    assert.ok(applyWheel(view, scroll({ deltaY: -2, ctrlKey: true }), { x: 0, y: 0 }).zoom > 1);
    assert.ok(applyWheel(view, scroll({ deltaY: 100, metaKey: true }), { x: 0, y: 0 }).zoom > 0.8);
  });
});

describe("clipboard", () => {
  test("elements survive the system clipboard", () => {
    const elements = [box("a", { text: "Hello" }), box("b", { type: "pencil", points: [{ x: 1, y: 2 }] })];
    assert.deepEqual(parseElements(serializeElements(elements)), elements);
  });

  test("other text is not mistaken for elements", () => {
    for (const text of ["", "hello", "{}", "{\"a\":1}", "{canvasflow/elements", "[1]"]) assert.equal(parseElements(text), null, text);
  });

  test("broken elements are dropped", () => {
    const text = serializeElements([box("good"), { ...box("bad"), x: "1" as unknown as number }]);
    assert.deepEqual(parseElements(text)?.map(({ id }) => id), ["good"]);
  });

  test("a copied arrow is attached to the copied shape and never to the original", () => {
    const shape = box("shape", { z: 4 });
    const arrow = box("arrow", { type: "arrow", startBinding: { elementId: "shape" }, endBinding: { elementId: "elsewhere" } });
    const [shapeCopy, arrowCopy] = cloneElements([shape, arrow], { x: 10, y: 10 });
    assert.notEqual(shapeCopy.id, shape.id);
    assert.equal(shapeCopy.z, undefined);
    assert.equal(arrowCopy.startBinding?.elementId, shapeCopy.id);
    assert.equal(arrowCopy.endBinding, undefined);
  });
});

describe("board store", () => {
  beforeEach(() => useBoardStore.getState().loadBoard([box("a"), box("b", { x: 300 })]));

  test("a run of arrow key presses is one undo step", () => {
    const { selectElement, nudgeSelected, undo } = useBoardStore.getState();
    selectElement(["a"]);
    for (let i = 0; i < 5; i++) nudgeSelected((elements, ids) => moveElements(elements, ids, 1, 0));
    assert.equal(useBoardStore.getState().elements[0].x, 5);
    undo();
    assert.equal(useBoardStore.getState().elements[0].x, 0);
    assert.equal(useBoardStore.getState().history.length, 0);
  });

  test("zoom stays within its limits", () => {
    for (let i = 0; i < 100; i++) useBoardStore.getState().setZoom(useBoardStore.getState().viewport.zoom * 1.1);
    assert.equal(useBoardStore.getState().viewport.zoom, MAX_ZOOM);
    for (let i = 0; i < 100; i++) useBoardStore.getState().setZoom(useBoardStore.getState().viewport.zoom * 0.9);
    assert.equal(useBoardStore.getState().viewport.zoom, MIN_ZOOM);
  });

  test("elements from another board can be pasted", () => {
    useBoardStore.getState().paste({ x: 5, y: 5 }, [box("foreign", { text: "Hi" })]);
    const { elements, selectedElementIds } = useBoardStore.getState();
    assert.equal(elements.length, 3);
    assert.deepEqual([elements[2].text, elements[2].x, selectedElementIds[0]], ["Hi", 5, elements[2].id]);
  });
});

test("ids work without crypto.randomUUID, as on a LAN address", () => {
  const original = crypto.randomUUID;
  Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true });
  try {
    assert.match(newId(), /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/);
    assert.notEqual(newId(), newId());
  } finally {
    Object.defineProperty(crypto, "randomUUID", { value: original, configurable: true });
  }
});

test("element validation accepts stored elements and rejects malformed or oversized ones", () => {
  assert.ok(isBoardElement(box("a", { text: "x".repeat(MAX_TEXT_LENGTH), startBinding: { elementId: "b" }, points: undefined as never })));
  const bad: Array<Record<string, unknown>> = [
    { type: "script" }, { x: NaN }, { width: "1" }, { strokeColor: "" }, { strokeColor: "x".repeat(200) },
    { text: "x".repeat(MAX_TEXT_LENGTH + 1) }, { startBinding: "a" }, { startBinding: { elementId: 4 } },
    { points: [{ x: 1 }] }, { points: Array(MAX_ELEMENT_POINTS + 1).fill({ x: 0, y: 0 }) }, { id: "" }, { opacity: Infinity }
  ];
  for (const fields of bad) assert.equal(isBoardElement({ ...box("a"), ...fields }), false, Object.keys(fields)[0]);
});
