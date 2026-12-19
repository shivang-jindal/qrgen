import { test } from "node:test";
import assert from "node:assert/strict";

import { gfAlpha, gfMultiply } from "../src/gf256.ts";
import { reedSolomonGenerator, reedSolomonRemainder } from "../src/reed-solomon.ts";

/** Horner evaluation, highest power first; independent of the generator code. */
function evaluate(coefficients: readonly number[], x: number): number {
  let value = 0;
  for (const coefficient of coefficients) value = gfMultiply(value, x) ^ coefficient;
  return value;
}

test("the degree 1 generator is x + 1", () => {
  assert.deepEqual([...reedSolomonGenerator(1)], [1, 1]);
});

test("the generator polynomial has roots a^0 .. a^(d-1)", () => {
  for (const degree of [1, 2, 7, 10, 13, 17, 30, 68]) {
    const generator = reedSolomonGenerator(degree);
    assert.equal(generator.length, degree + 1);
    assert.equal(generator[0], 1, "monic");
    for (let i = 0; i < degree; i++) {
      assert.equal(evaluate(generator, gfAlpha(i)), 0, `degree ${degree}, root a^${i}`);
    }
  }
});

test("data followed by its check symbols is a valid codeword", () => {
  let seed = 12345;
  const next = (): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % 256;
  };
  for (const degree of [7, 10, 13, 17, 30]) {
    for (let round = 0; round < 3; round++) {
      const data = Array.from({ length: 40 }, next);
      const ecc = reedSolomonRemainder(data, degree);
      assert.equal(ecc.length, degree);
      const codeword = [...data, ...ecc];
      for (let i = 0; i < degree; i++) {
        assert.equal(evaluate(codeword, gfAlpha(i)), 0, `degree ${degree}, root a^${i}`);
      }
    }
  }
});

test("check symbols of all-zero data are zero", () => {
  assert.deepEqual([...reedSolomonRemainder(new Array(20).fill(0), 10)], new Array(10).fill(0));
});

test("different data gives different check symbols", () => {
  assert.notDeepEqual(reedSolomonRemainder([1, 2, 3], 10), reedSolomonRemainder([1, 2, 4], 10));
});

test("rejects invalid input", () => {
  assert.throws(() => reedSolomonGenerator(0), RangeError);
  assert.throws(() => reedSolomonGenerator(256), RangeError);
  assert.throws(() => reedSolomonRemainder([256], 10), RangeError);
  assert.throws(() => reedSolomonRemainder([1.5], 10), RangeError);
});
