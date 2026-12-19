import { test } from "node:test";
import assert from "node:assert/strict";

import { dataModuleCount } from "../src/qr.ts";
import {
  assertEcLevel,
  assertVersion,
  dataCodewords,
  ECC_CODEWORDS_PER_BLOCK,
  EC_LEVELS,
  EC_ORDINAL,
  MAX_VERSION,
  MIN_VERSION,
  NUM_EC_BLOCKS,
  rawDataModules,
  remainderBits,
  totalCodewords,
} from "../src/tables.ts";

test("the version range is 1..40", () => {
  assert.equal(MIN_VERSION, 1);
  assert.equal(MAX_VERSION, 40);
});

test("both EC tables cover all 40 versions with the pad index unused", () => {
  for (const ec of EC_LEVELS) {
    const ordinal = EC_ORDINAL[ec];
    assert.equal(ECC_CODEWORDS_PER_BLOCK[ordinal].length, 41);
    assert.equal(NUM_EC_BLOCKS[ordinal].length, 41);
    assert.equal(ECC_CODEWORDS_PER_BLOCK[ordinal][0], 0);
    assert.equal(NUM_EC_BLOCKS[ordinal][0], 0);
    for (let version = 1; version <= 40; version++) {
      assert.ok(ECC_CODEWORDS_PER_BLOCK[ordinal][version] > 0);
      assert.ok(NUM_EC_BLOCKS[ordinal][version] > 0);
    }
  }
});

test("data plus error correction exactly fills every symbol", () => {
  for (const ec of EC_LEVELS) {
    for (let version = 1; version <= 40; version++) {
      const ordinal = EC_ORDINAL[ec];
      const check = ECC_CODEWORDS_PER_BLOCK[ordinal][version] * NUM_EC_BLOCKS[ordinal][version];
      assert.equal(dataCodewords(version, ec) + check, totalCodewords(version), `v${version}-${ec}`);
    }
  }
});

test("total codewords match known symbol sizes", () => {
  assert.equal(totalCodewords(1), 26);
  assert.equal(totalCodewords(2), 44);
  assert.equal(totalCodewords(7), 196);
  assert.equal(totalCodewords(40), 3706);
});

test("data capacities match the published values", () => {
  assert.deepEqual(EC_LEVELS.map((ec) => dataCodewords(1, ec)), [19, 16, 13, 9]);
  assert.equal(dataCodewords(40, "L"), 2956);
  assert.equal(dataCodewords(40, "H"), 1276);
});

test("function patterns leave exactly rawDataModules() data modules", () => {
  for (let version = 1; version <= 40; version++) {
    assert.equal(dataModuleCount(version), rawDataModules(version), `version ${version}`);
  }
});

test("remainder bits follow the version ranges", () => {
  // ISO 18004: 0 bits for v1, 7 for v2-6, 0 for v7-13, 3 for v14-20,
  // 4 for v21-27, 3 for v28-34 and 0 for v35-40.
  const expected: Record<number, number> = { 1: 0, 2: 7, 6: 7, 7: 0, 13: 0, 14: 3, 20: 3, 21: 4, 27: 4, 28: 3, 34: 3, 35: 0, 40: 0 };
  for (const [version, bits] of Object.entries(expected)) {
    assert.equal(remainderBits(Number(version)), bits, `version ${version}`);
  }
});

test("validation rejects out-of-range versions and levels", () => {
  assert.throws(() => assertVersion(0), RangeError);
  assert.throws(() => assertVersion(41), RangeError);
  assert.throws(() => assertVersion(1.5), RangeError);
  assert.throws(() => assertEcLevel("X"), RangeError);
  assert.doesNotThrow(() => assertVersion(40));
  assert.doesNotThrow(() => assertEcLevel("Q"));
});
