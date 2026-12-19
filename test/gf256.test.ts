import { test } from "node:test";
import assert from "node:assert/strict";

import { gfAlpha, gfInverse, gfMultiply, gfPower } from "../src/gf256.ts";

test("2 generates every non-zero element", () => {
  const seen = new Set<number>();
  let value = 1;
  for (let i = 0; i < 255; i++) {
    seen.add(value);
    value = gfMultiply(value, 2);
  }
  assert.equal(seen.size, 255);
  assert.equal(value, 1, "the cycle has period 255");
});

test("one is the identity and zero absorbs", () => {
  for (let a = 0; a < 256; a++) {
    assert.equal(gfMultiply(a, 1), a);
    assert.equal(gfMultiply(1, a), a);
    assert.equal(gfMultiply(a, 0), 0);
  }
});

test("multiplication is commutative and associative", () => {
  for (let a = 0; a < 256; a += 7) {
    for (let b = 0; b < 256; b += 11) {
      assert.equal(gfMultiply(a, b), gfMultiply(b, a));
      for (let c = 0; c < 256; c += 13) {
        assert.equal(gfMultiply(gfMultiply(a, b), c), gfMultiply(a, gfMultiply(b, c)));
      }
    }
  }
});

test("every non-zero element has an inverse", () => {
  for (let a = 1; a < 256; a++) {
    assert.equal(gfMultiply(a, gfInverse(a)), 1, `inverse of ${a}`);
  }
});

test("multiplication distributes over XOR", () => {
  for (let a = 0; a < 256; a += 5) {
    for (let b = 0; b < 256; b += 3) {
      for (let c = 0; c < 256; c += 17) {
        assert.equal(gfMultiply(a, b ^ c), gfMultiply(a, b) ^ gfMultiply(a, c));
      }
    }
  }
});

test("powers agree with repeated multiplication", () => {
  for (const base of [2, 3, 87, 255]) {
    let expected = 1;
    for (let exponent = 0; exponent < 12; exponent++) {
      assert.equal(gfPower(base, exponent), expected);
      expected = gfMultiply(expected, base);
    }
  }
});

test("alpha powers wrap at 255", () => {
  assert.equal(gfAlpha(0), 1);
  assert.equal(gfAlpha(255), 1);
  assert.equal(gfAlpha(256), 2);
});

test("rejects values outside a byte", () => {
  assert.throws(() => gfMultiply(256, 1), RangeError);
  assert.throws(() => gfMultiply(1, -1), RangeError);
  assert.throws(() => gfInverse(0), RangeError);
  assert.throws(() => gfPower(2, -1), RangeError);
});
