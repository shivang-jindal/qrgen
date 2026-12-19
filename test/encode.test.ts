import { test } from "node:test";
import assert from "node:assert/strict";

import {
  buildDataCodewords,
  charCountBits,
  chooseVersion,
  maxByteLength,
  utf8Bytes,
} from "../src/encode.ts";
import { encodeText } from "../src/qr.ts";
import { dataCodewords } from "../src/tables.ts";
import { decodeMatrix } from "./helpers/decode.ts";

test("text becomes UTF-8 bytes", () => {
  assert.deepEqual(utf8Bytes("AB"), [65, 66]);
  assert.deepEqual(utf8Bytes("é"), [0xc3, 0xa9]);
  assert.deepEqual(utf8Bytes("✓"), [0xe2, 0x9c, 0x93]);
  assert.deepEqual(utf8Bytes("😀"), [0xf0, 0x9f, 0x98, 0x80]);
  assert.deepEqual(utf8Bytes(""), []);
});

test("the byte-mode count field is 8 bits up to version 9 and 16 bits after", () => {
  assert.equal(charCountBits(1), 8);
  assert.equal(charCountBits(9), 8);
  assert.equal(charCountBits(10), 16);
  assert.equal(charCountBits(40), 16);
});

test("version selection at the version 1-M boundary", () => {
  // Version 1-M holds 16 data codewords: 12 header bits + 8n payload bits.
  assert.equal(chooseVersion(14, "M"), 1);
  assert.equal(chooseVersion(15, "M"), 2);
});

test("version selection at the version 9-L boundary", () => {
  // Version 9-L holds 232 data codewords, so 230 bytes still fit version 9.
  assert.equal(chooseVersion(230, "L"), 9);
  assert.equal(chooseVersion(232, "L"), 10);
});

test("stronger error correction needs a bigger version", () => {
  const payload = 100;
  assert.ok(chooseVersion(payload, "H") > chooseVersion(payload, "Q"));
  assert.ok(chooseVersion(payload, "Q") > chooseVersion(payload, "M"));
  assert.ok(chooseVersion(payload, "M") > chooseVersion(payload, "L"));
});

test("the maximum payload for version 40-L is 2953 bytes", () => {
  assert.equal(maxByteLength("L"), 2953);
  assert.equal(chooseVersion(2953, "L"), 40);
  assert.throws(() => chooseVersion(2954, "L"), /too long.*maximum is 2953/);
});

test("data codewords start with the byte-mode header", () => {
  const codewords = buildDataCodewords([0x41], 1, "M");
  assert.equal(codewords.length, dataCodewords(1, "M"));
  // 0100 mode, 00000001 count, 01000001 data, 0000 terminator, 0000 alignment.
  assert.deepEqual(codewords.slice(0, 3), [0x40, 0x14, 0x10]);
  for (let i = 3; i < codewords.length; i++) {
    assert.equal(codewords[i], i % 2 === 1 ? 0xec : 0x11, `pad codeword ${i}`);
  }
});

test("rejects payloads that do not fit the version", () => {
  // Version 1-H holds 9 data codewords = 72 bits; 12 header bits + 8 bytes
  // already needs 76.
  assert.throws(() => buildDataCodewords(new Array(8).fill(0x41), 1, "H"), RangeError);
});

test("rejects values that are not bytes", () => {
  assert.throws(() => buildDataCodewords([256], 1, "M"), RangeError);
  assert.throws(() => buildDataCodewords([-1], 1, "M"), RangeError);
  assert.throws(() => buildDataCodewords([1.5], 1, "M"), RangeError);
});

test("empty text encodes as an empty byte segment", () => {
  const qr = encodeText("", { ec: "M" });
  assert.equal(qr.version, 1);
  const decoded = decodeMatrix(qr.modules);
  assert.equal(decoded.text, "");
  assert.equal(decoded.ec, "M");
});
