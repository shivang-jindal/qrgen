/**
 * Minimal PNG encoder using only node:zlib.
 *
 * A PNG file is a signature followed by length-prefixed, CRC-protected
 * chunks. We emit a single 8-bit greyscale image: IHDR (header), one IDAT
 * (zlib-compressed scanlines, each prefixed with filter type 0) and IEND.
 */

import { deflateSync } from "node:zlib";
import type { QrCode } from "./qr.ts";

const SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let value = n;
    for (let bit = 0; bit < 8; bit++) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[n] = value >>> 0;
  }
  return table;
})();

/** CRC-32 as used by PNG chunks. */
export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

export interface PngOptions {
  quietZone?: number;
  /** Pixels per module. */
  scale?: number;
}

/** Upper bound that keeps one PNG from exhausting memory (16 MiB of pixels). */
export const MAX_PNG_DIMENSION = 4096;

/** Encodes the symbol as a black-and-white PNG. */
export function encodePng(qr: QrCode, options: PngOptions = {}): Buffer {
  const quiet = options.quietZone ?? 4;
  const scale = options.scale ?? 8;
  if (!Number.isInteger(scale) || scale < 1) {
    throw new RangeError(`scale must be a positive integer, got ${scale}`);
  }
  const dimension = qr.size + quiet * 2;
  const width = dimension * scale;
  if (width > MAX_PNG_DIMENSION) {
    throw new RangeError(
      `PNG would be ${width}x${width} pixels, which is too large; the maximum is ${MAX_PNG_DIMENSION}x${MAX_PNG_DIMENSION} (lower --scale)`,
    );
  }

  // One filter byte (0 = none) plus one byte per pixel, per scanline.
  const raw = Buffer.alloc((width + 1) * width);
  for (let y = 0; y < width; y++) {
    const moduleRow = Math.floor(y / scale) - quiet;
    const rowStart = y * (width + 1);
    for (let x = 0; x < width; x++) {
      const moduleCol = Math.floor(x / scale) - quiet;
      const dark =
        moduleRow >= 0 &&
        moduleRow < qr.size &&
        moduleCol >= 0 &&
        moduleCol < qr.size &&
        qr.modules[moduleRow][moduleCol];
      raw[rowStart + 1 + x] = dark ? 0x00 : 0xff;
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); // width
  header.writeUInt32BE(width, 4); // height
  header[8] = 8; // bit depth
  header[9] = 0; // colour type: greyscale
  header[10] = 0; // compression: deflate
  header[11] = 0; // filter method
  header[12] = 0; // interlace: none

  return Buffer.concat([
    SIGNATURE,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", new Uint8Array(0)),
  ]);
}
