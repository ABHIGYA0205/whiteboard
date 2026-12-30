import assert from "node:assert/strict";
import { test } from "node:test";
import { arrangeBoards, mergeBoards, timeAgo, type ListedBoard } from "../client/lib/boardList";
import { thinForPreview } from "../server/src/services/boardList.service";
import type { WhiteboardElement } from "../shared/types";

const none = new Set<string>();
const recent = (id: string, title: string) => ({ id, title, visitedAt: 1 });
const time = "2026-05-01T10:00:00.000Z";

test("each board is listed once, and the account's own entry wins", () => {
  const boards = mergeBoards({
    account: [{ id: "a", title: "Account", updatedAt: time }],
    recent: [recent("a", "Old name"), recent("b", "Shared")],
    listings: [{ id: "b", role: "editor", title: "Shared, renamed", updatedAt: time }],
    missing: none
  });
  assert.deepEqual(boards.map(({ id, title, role, isInAccount }) => [id, title, role, isInAccount]), [
    ["a", "Account", "owner", true], ["b", "Shared, renamed", "editor", false]
  ]);
});

test("known names show before the server answers", () => {
  const [board] = mergeBoards({ account: [], recent: [recent("a", "Plan")], listings: null, missing: none });
  assert.deepEqual([board.title, board.role, board.editedAt], ["Plan", undefined, null]);
});

test("deleted boards disappear, and lost ones stay only when they were opened here", () => {
  const boards = mergeBoards({
    account: [], recent: [recent("gone", "Gone"), recent("lost", "Lost")],
    listings: [{ id: "lost", role: null }, { id: "never", role: null }], missing: new Set(["gone"])
  });
  assert.deepEqual(boards.map(({ id, title, role }) => [id, title, role]), [["lost", "Lost", null]]);
});

test("search looks for every word, and sorting is by last change or by name", () => {
  const board = (title: string, editedAt: number | null): ListedBoard => ({ id: title, title, editedAt, role: "owner", isInAccount: false });
  const boards = [board("Plan 10", 5), board("plan 2", 9), board("Retro May", null)];
  const titles = (search: string, order: "edited" | "name") => arrangeBoards(boards, search, order).map(({ title }) => title);
  assert.deepEqual(titles("", "edited"), ["plan 2", "Plan 10", "Retro May"]);
  assert.deepEqual(titles("", "name"), ["plan 2", "Plan 10", "Retro May"]);
  assert.deepEqual(titles("  MAY ret ", "edited"), ["Retro May"]);
  assert.deepEqual(titles("budget", "edited"), []);
});

test("times read naturally", () => {
  const now = Date.parse("2026-06-15T12:00:00Z");
  const minutes = (count: number) => timeAgo(now - count * 60_000, now);
  assert.deepEqual([minutes(0), minutes(1), minutes(59), minutes(60 * 3), minutes(60 * 25)],
    ["just now", "1 minute ago", "59 minutes ago", "3 hours ago", "yesterday"]);
  assert.equal(minutes(60 * 24 * 60), "Apr 16");
  assert.equal(timeAgo(Date.parse("2025-01-05T12:00:00Z"), now), "Jan 5, 2025");
  assert.equal(timeAgo(now + 5000, now), "just now", "a clock that is a little behind");
});

test("a preview keeps the shape of a stroke but not all its points, and no stored picture data", () => {
  const base = { x: 0, y: 0, width: 10, height: 10, strokeColor: "#fff", strokeWidth: 2 };
  const elements = [
    { ...base, id: "pen", type: "pencil", points: Array.from({ length: 5000 }, (_, x) => ({ x, y: x % 7 })) },
    { ...base, id: "dot", type: "pencil", points: [{ x: 3, y: 4 }] },
    { ...base, id: "picture", type: "image", points: [], imageUrl: "data:image/png;base64,AAAA" },
    { ...base, id: "note", type: "sticky", points: [], text: "x".repeat(900) }
  ] as WhiteboardElement[];
  const [pen, dot, picture, note] = thinForPreview(elements);
  assert.equal(pen.points.length, 48);
  assert.deepEqual([pen.points[0].x, pen.points[47].x], [0, 4999]);
  assert.deepEqual(dot.points, [{ x: 3, y: 4 }]);
  assert.equal(picture.imageUrl, undefined);
  assert.equal(note.text?.length, 200);
  assert.equal(thinForPreview(Array.from({ length: 900 }, () => elements[3])).length, 250);
});
