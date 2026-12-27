import { test } from "node:test";
import assert from "node:assert/strict";
import { Session } from "./workshop";

test("private ballots can be revised but not duplicated or cast by viewers", () => {
  const session = new Session();
  const start = { type: "poll", question: "Which?", options: ["A", "B"] } as const;
  assert.equal(session.apply({ ...start, options: ["A", "A"] }, "owner", "a"), false);
  assert.equal(session.apply({ ...start, options: [...start.options] }, "editor", "a"), false);
  assert.ok(session.apply({ ...start, options: [...start.options] }, "owner", "a"));
  const vote = { type: "vote" as const, id: session.state.poll!.id, index: 0 };
  assert.ok(!session.apply(vote, "viewer", "v"));
  assert.ok(!session.apply({ ...vote, index: 3 }, "editor", "b"));
  assert.ok(session.apply(vote, "editor", "b"));
  assert.ok(!session.apply(vote, "editor", "b"));
  assert.ok(session.apply({ ...vote, index: 1 }, "editor", "b"));
  assert.deepEqual(session.state.poll?.counts, [0, 1]);
  session.apply({ type: "close" }, "owner", "a");
  assert.ok(!session.apply(vote, "editor", "b"));
});

test("countdown uses a server deadline across pause and resume", () => {
  const session = new Session();
  assert.ok(!session.apply({ type: "start", seconds: 10 }, "editor", "b"));
  session.apply({ type: "start", seconds: 10 }, "owner", "a", 1000);
  session.apply({ type: "pause" }, "owner", "a", 4000);
  assert.equal(session.state.timer?.remaining, 7000);
  session.apply({ type: "resume" }, "owner", "a", 9000);
  assert.equal(session.state.timer?.endsAt, 16000);
});
