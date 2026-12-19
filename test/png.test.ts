import { test } from "node:test";
import assert from "node:assert/strict";
import { crc32 as zlibCrc32, inflateSync } from "node:zlib";

import { crc32, encodePng } from "../src/png.ts";
import { encodeText } from "../src/qr.ts";

const qr = encodeText("png me", { ec: "M" });

interface Chunk {
  type: string;
  data: Buffer;
  crc: number;
}

function readChunks(png: Buffer): { signature: Buffer; chunks: Chunk[] } {
  const signature = png.subarray(0, 8);
  const chunks: Chunk[] = [];
  let offset = 8;
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString("ascii", offset + 4, offset + 8);
    const data = png.subarray(offset + 8, offset + 8 + length);
    const crc = png.readUInt32BE(offset + 8 + length);
    chunks.push({ type, data, crc });
    offset += 12 + length;
  }
  return { signature, chunks };
}

test("PNG has a valid signature and chunk structure", () => {
  const { signature, chunks } = readChunks(encodePng(qr, { scale: 4 }));
  assert.deepEqual([...signature], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.deepEqual(chunks.map((chunk) => chunk.type), ["IHDR", "IDAT", "IEND"]);
  for (const chunk of chunks) {
    const expected = zlibCrc32(Buffer.concat([Buffer.from(chunk.type, "ascii"), chunk.data]));
    assert.equal(chunk.crc, expected, `CRC of ${chunk.type}`);
  }
});

test("CRC-32 agrees with zlib", () => {
  let seed = 987654321;
  for (let round = 0; round < 20; round++) {
    const length = round * 37;
    const buffer = Buffer.alloc(length);
    for (let i = 0; i < length; i++) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      buffer[i] = seed % 256;
    }
    assert.equal(crc32(buffer), zlibCrc32(buffer), `round ${round}`);
  }
});

test("IHDR describes an 8-bit greyscale image at the requested scale", () => {
  const { chunks } = readChunks(encodePng(qr, { scale: 4 }));
  const header = chunks[0].data;
  const width = (qr.size + 8) * 4;
  assert.equal(header.readUInt32BE(0), width);
  assert.equal(header.readUInt32BE(4), width);
  assert.deepEqual([...header.subarray(8)], [8, 0, 0, 0, 0]); // depth, greyscale, deflate, adaptive filters, no interlace
});

test("IDAT holds exactly the expected pixels", () => {
  const scale = 3;
  const { chunks } = readChunks(encodePng(qr, { scale }));
  const idat = chunks.find((chunk) => chunk.type === "IDAT");
  assert.ok(idat);
  const width = (qr.size + 8) * scale;
  const raw = inflateSync(idat.data);
  assert.equal(raw.length, (width + 1) * width);
  for (let y = 0; y < width; y++) {
    assert.equal(raw[y * (width + 1)], 0, `filter type of row ${y}`);
    for (let x = 0; x < width; x++) {
      const moduleRow = Math.floor(y / scale) - 4;
      const moduleCol = Math.floor(x / scale) - 4;
      const dark =
        moduleRow >= 0 &&
        moduleRow < qr.size &&
        moduleCol >= 0 &&
        moduleCol < qr.size &&
        qr.modules[moduleRow][moduleCol];
      assert.equal(raw[y * (width + 1) + 1 + x], dark ? 0 : 255, `pixel ${x},${y}`);
    }
  }
});

test("quiet zone and scale options are honoured, invalid scale rejected", () => {
  const { chunks } = readChunks(encodePng(qr, { scale: 2, quietZone: 0 }));
  assert.equal(chunks[0].data.readUInt32BE(0), qr.size * 2);
  assert.throws(() => encodePng(qr, { scale: 0 }), RangeError);
  assert.throws(() => encodePng(qr, { scale: 1.5 }), RangeError);
  assert.throws(() => encodePng(qr, { scale: 142 }), /too large/);
});
