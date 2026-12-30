import assert from "node:assert/strict";
import { test } from "node:test";
import { findGuides, snapBox, snapPoint, type Box } from "../client/lib/snapping";

const box = (x: number, y: number, width = 100, height = 60): Box => ({ x, y, width, height });
const lines = (guides: ReturnType<typeof findGuides>, isGap = false) => guides.filter((guide) => guide.isGap === isGap);

test("an edge close to another edge snaps to it, and a far one does not", () => {
  const { dx, dy, guides } = snapBox(box(104, 300), [box(100, 0)], 6);
  assert.deepEqual([dx, dy], [-4, 0]);
  // Both edges line up. The line through the middle would say nothing new.
  assert.deepEqual(lines(guides).map(({ x1, y1, y2 }) => [x1, y1, y2]), [[100, 0, 360], [200, 0, 360]]);
  assert.deepEqual(snapBox(box(120, 300), [box(100, 0)], 6), { dx: 0, dy: 0, guides: [] });
});

test("middles snap to middles, never to edges", () => {
  const centred = snapBox(box(127, 300, 50), [box(100, 0)], 6);
  assert.equal(centred.dx, -2);
  assert.deepEqual(lines(centred.guides).map(({ x1 }) => x1), [150]);
  // The middle is at x = 98, close to the left edge at 100.
  assert.equal(snapBox(box(48, 300), [box(100, 0, 300)], 6).dx, 0);
});

test("the closest match wins", () => {
  assert.equal(snapBox(box(104, 300), [box(100, 0), box(106, 100)], 6).dx, 2);
});

test("a shape snaps halfway between two others and shows both gaps", () => {
  const { dx, dy, guides } = snapBox(box(203, 13), [box(0, 0, 100, 90), box(400, 5, 100, 80)], 6);
  assert.equal(dx, -3);
  assert.equal(dy, 2);
  assert.deepEqual(lines(guides, true).map(({ x1, x2 }) => [x1, x2]), [[100, 200], [300, 400]]);
});

test("a shape repeats the gap between its neighbours, on either side", () => {
  const row = [box(0, 0), box(140, 0)];
  const after = snapBox(box(283, 0), row, 6);
  assert.equal(after.dx, -3);
  assert.deepEqual(lines(after.guides, true).map(({ x1, x2 }) => [x1, x2]), [[100, 140], [240, 280]]);
  assert.equal(snapBox(box(-137, 0), row, 6).dx, -3);
});

test("shapes in another row do not count for equal gaps", () => {
  assert.equal(snapBox(box(293, 500), [box(0, 0, 90), box(150, 0, 90)], 6).dx, 0);
});

test("a corner snaps to edges on each axis on its own", () => {
  assert.deepEqual(snapPoint({ x: 203, y: 500 }, [box(100, 0)], 6), { x: 200, y: 500 });
  assert.deepEqual(snapPoint({ x: 152, y: 63 }, [box(100, 0)], 6), { x: 152, y: 60 });
});

test("resizing only shows guides for the edges that move", () => {
  const guides = findGuides(box(100, 200), [box(100, 0)], { x: ["end"], y: ["end"] }, false);
  assert.deepEqual(guides.map(({ x1 }) => x1), [200]);
});

test("nothing to line up with leaves everything in place", () => {
  assert.deepEqual(snapBox(box(1, 2), [], 6), { dx: 0, dy: 0, guides: [] });
  assert.deepEqual(snapPoint({ x: 1, y: 2 }, [], 6), { x: 1, y: 2 });
});
