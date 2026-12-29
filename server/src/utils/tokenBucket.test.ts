import test from "node:test";
import assert from "node:assert/strict";
import { TokenBucket } from "./tokenBucket";

test("allows a burst, then the steady rate, and refills up to its capacity", () => {
  const bucket = new TokenBucket(3, 2, 0);
  assert.deepEqual([bucket.take(0), bucket.take(0), bucket.take(0), bucket.take(0)], [true, true, true, false]);
  assert.equal(bucket.take(400), false);
  assert.equal(bucket.take(500), true);
  assert.deepEqual([1, 2, 3, 4].map(() => bucket.take(60_000)), [true, true, true, false]);
});
