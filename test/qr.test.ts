import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  alignmentPatternPositions,
  encodeText,
  formatInfoBits,
  maskApplies,
  penaltyScore,
  versionInfoBits,
} from "../src/qr.ts";
import type { EcLevel } from "../src/tables.ts";
import { decodeMatrix, parseMatrixFixture } from "./helpers/decode.ts";

function popcount(value: number): number {
  let count = 0;
  for (; value !== 0; value >>>= 1) count += value & 1;
  return count;
}

/** Independent BCH check: the remainder of a codeword must be zero. */
function bchRemainder(value: number, generator: number, degree: number): number {
  let remainder = value;
  for (let bit = 31 - Math.clz32(remainder); bit >= degree; bit--) {
    if ((remainder >>> bit) & 1) remainder ^= generator << (bit - degree);
  }
  return remainder;
}

test("symbol size follows the version", () => {
  for (const [length, ec] of [[1, "L"], [100, "M"], [500, "Q"], [1000, "H"]] as const) {
    const qr = encodeText("a".repeat(length), { ec });
    assert.equal(qr.size, qr.version * 4 + 17);
  }
});

test("finder patterns are drawn in three corners", () => {
  const qr = encodeText("finder check", { ec: "L" });
  const expected = (r: number, c: number): boolean => Math.max(Math.abs(r - 3), Math.abs(c - 3)) !== 2;
  for (const [top, left] of [[0, 0], [0, qr.size - 7], [qr.size - 7, 0]]) {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        assert.equal(qr.modules[top + r][left + c], expected(r, c), `finder at ${top},${left} module ${r},${c}`);
      }
    }
  }
});

test("timing patterns alternate between the finders", () => {
  const qr = encodeText("timing", { ec: "M" });
  for (let i = 8; i < qr.size - 8; i++) {
    assert.equal(qr.modules[6][i], i % 2 === 0, `row 6 column ${i}`);
    assert.equal(qr.modules[i][6], i % 2 === 0, `column 6 row ${i}`);
  }
});

test("the dark module is always set", () => {
  for (const text of ["a", "some longer text", "x".repeat(400)]) {
    const qr = encodeText(text, { ec: "Q" });
    assert.equal(qr.modules[qr.size - 8][8], true);
  }
});

test("alignment pattern positions match the published table", () => {
  assert.deepEqual(alignmentPatternPositions(1), []);
  assert.deepEqual(alignmentPatternPositions(2), [6, 18]);
  assert.deepEqual(alignmentPatternPositions(7), [6, 22, 38]);
  assert.deepEqual(alignmentPatternPositions(14), [6, 26, 46, 66]);
  assert.deepEqual(alignmentPatternPositions(40), [6, 30, 58, 86, 114, 142, 170]);
});

test("format information matches the known values", () => {
  assert.equal(formatInfoBits("L", 0), 0x77c4);
  assert.equal(formatInfoBits("M", 0), 0x5412);
  assert.equal(formatInfoBits("Q", 0), 0x355f);
  assert.equal(formatInfoBits("H", 0), 0x1689);
  for (const ec of ["L", "M", "Q", "H"] as const) {
    for (let mask = 0; mask < 8; mask++) {
      // The spec XORs the codeword with 0x5412, so undo that before checking.
      assert.equal(bchRemainder(formatInfoBits(ec, mask) ^ 0x5412, 0x537, 10), 0);
    }
  }
});

test("the 32 format values are distinct and at least 7 bits apart", () => {
  const values: number[] = [];
  for (const ec of ["L", "M", "Q", "H"] as const) {
    for (let mask = 0; mask < 8; mask++) values.push(formatInfoBits(ec, mask));
  }
  assert.equal(new Set(values).size, 32);
  for (let i = 0; i < values.length; i++) {
    for (let j = i + 1; j < values.length; j++) {
      assert.ok(popcount(values[i] ^ values[j]) >= 7, `${i} vs ${j}`);
    }
  }
});

test("version information matches the known value and stays valid", () => {
  assert.equal(versionInfoBits(7), 0x07c94);
  for (let version = 7; version <= 40; version++) {
    const bits = versionInfoBits(version);
    assert.equal(bits >>> 12, version);
    assert.equal(bchRemainder(bits, 0x1f25, 12), 0);
  }
});

test("mask patterns follow the spec formulas", () => {
  assert.equal(maskApplies(0, 0, 0), true);
  assert.equal(maskApplies(0, 0, 1), false);
  assert.equal(maskApplies(1, 2, 5), true);
  assert.equal(maskApplies(1, 3, 5), false);
  assert.equal(maskApplies(2, 4, 6), true);
  assert.equal(maskApplies(2, 4, 5), false);
  assert.equal(maskApplies(3, 1, 2), true);
  assert.equal(maskApplies(3, 2, 2), false);
  assert.equal(maskApplies(4, 2, 3), true);
  assert.equal(maskApplies(4, 0, 3), false);
  assert.equal(maskApplies(5, 0, 5), true);
  assert.equal(maskApplies(5, 2, 2), false);
  assert.equal(maskApplies(6, 1, 1), true);
  assert.equal(maskApplies(6, 2, 2), false);
  assert.equal(maskApplies(7, 0, 0), true);
  assert.equal(maskApplies(7, 0, 1), false);
  assert.throws(() => maskApplies(8, 0, 0), RangeError);
});

test("penalty score: a checkerboard scores zero", () => {
  const size = 6;
  const board = Array.from({ length: size }, (_, r) =>
    Array.from({ length: size }, (_, c) => (r + c) % 2 === 0),
  );
  assert.equal(penaltyScore(board), 0);
});

test("penalty score: a solid light block adds up by the four rules", () => {
  const size = 6;
  const board = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  // Rule 1: 6 rows and 6 columns of run 6 -> (3 + 1) each -> 48.
  // Rule 2: 25 blocks of 2x2 -> 75.
  // Rule 4: 0% dark -> 10 steps of 5% -> 100.
  assert.equal(penaltyScore(board), 223);
});

test("automatic mask selection picks the lowest penalty", () => {
  const cases: [string, EcLevel][] = [
    ["mask test", "L"],
    ["another mask test with more data", "Q"],
    ["x".repeat(100), "H"],
  ];
  for (const [text, ec] of cases) {
    const auto = encodeText(text, { ec });
    let best = Number.POSITIVE_INFINITY;
    for (let mask = 0; mask < 8; mask++) {
      best = Math.min(best, penaltyScore(encodeText(text, { ec, mask }).modules));
    }
    assert.equal(penaltyScore(auto.modules), best, `${text} at ${ec}`);
  }
});

test("round-trips through an independent decoder", () => {
  const cases: [string, EcLevel][] = [
    ["", "M"],
    ["A", "L"],
    ["hello qr world", "M"],
    ["unicode: héllo ✓ 😀", "Q"],
    ["x".repeat(300), "H"],
    ["y".repeat(1000), "L"],
  ];
  for (const [text, ec] of cases) {
    const qr = encodeText(text, { ec });
    const decoded = decodeMatrix(qr.modules);
    assert.equal(decoded.text, text);
    assert.equal(decoded.version, qr.version);
    assert.equal(decoded.ec, ec);
    assert.equal(decoded.mask, qr.mask);
  }
});

test("a forced mask is used and still decodes", () => {
  for (let mask = 0; mask < 8; mask++) {
    const qr = encodeText("forced mask", { ec: "M", mask });
    assert.equal(qr.mask, mask);
    assert.equal(decodeMatrix(qr.modules).text, "forced mask");
  }
});

test("decodes reference symbols made by another encoder", () => {
  const cases: [string, string][] = [
    ["reference-v1-M.txt", "hello qr world"],
    ["reference-v4-Q.txt", "https://example.com/qrgen/reference"],
    [
      "reference-v14-H.txt",
      "qrgen reference fixture: the quick brown fox jumps over the lazy dog, again and again, until the message is long enough to need a bigger symbol with alignment patterns and version information.",
    ],
  ];
  for (const [file, expected] of cases) {
    const matrix = parseMatrixFixture(readFileSync(new URL(`./fixtures/${file}`, import.meta.url), "utf8"));
    const decoded = decodeMatrix(matrix);
    assert.equal(decoded.text, expected, file);
  }
});

test("too much data throws an actionable error", () => {
  assert.throws(() => encodeText("z".repeat(2954), { ec: "L" }), /too long.*maximum is 2953/);
});

test("invalid masks and levels are rejected", () => {
  assert.throws(() => encodeText("x", { mask: 8 }), RangeError);
  assert.throws(() => encodeText("x", { mask: -1 }), RangeError);
  assert.throws(() => encodeText("x", { ec: "X" as unknown as EcLevel }), RangeError);
});
