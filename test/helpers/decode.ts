/**
 * Independent QR Code decoder used by the tests.
 *
 * Deliberately written as a separate implementation from src/: it reads the
 * format information, unmasks, walks the zigzag itself, de-interleaves the
 * blocks and parses the byte-mode payload. Only the ISO tables are shared,
 * because they are data from the standard rather than logic. It handles
 * clean symbols (no residual errors) and byte mode only, which is all the
 * encoder produces.
 */

import {
  ECC_CODEWORDS_PER_BLOCK,
  EC_FORMAT_BITS,
  EC_ORDINAL,
  NUM_EC_BLOCKS,
  dataCodewords,
  totalCodewords,
} from "../../src/tables.ts";
import type { EcLevel } from "../../src/tables.ts";

export interface DecodedQr {
  text: string;
  version: number;
  ec: EcLevel;
  mask: number;
}

function alignmentPositions(version: number): number[] {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step = Math.floor((version * 8 + count * 3 + 5) / (count * 4 - 4)) * 2;
  const positions = [6];
  for (let pos = version * 4 + 10; positions.length < count; pos -= step) {
    positions.splice(1, 0, pos);
  }
  return positions;
}

/** Modules occupied by function patterns, computed from the layout rules. */
function reservedMap(version: number): boolean[][] {
  const size = version * 4 + 17;
  const reserved = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));

  // Each finder occupies 7x7 modules plus a one-module separator, i.e. an
  // 8x8 region in the corner (the separator faces the symbol interior).
  const markRect = (top: number, left: number): void => {
    for (let row = top; row < top + 8; row++) {
      for (let col = left; col < left + 8; col++) reserved[row][col] = true;
    }
  };
  markRect(0, 0);
  markRect(0, size - 8);
  markRect(size - 8, 0);

  for (let i = 0; i < size; i++) {
    reserved[6][i] = true;
    reserved[i][6] = true;
  }

  const positions = alignmentPositions(version);
  for (const row of positions) {
    for (const col of positions) {
      const onFinder =
        (row === 6 && col === 6) ||
        (row === 6 && col === size - 7) ||
        (row === size - 7 && col === 6);
      if (onFinder) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) reserved[row + dr][col + dc] = true;
      }
    }
  }

  for (let i = 0; i <= 8; i++) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][size - 1 - i] = true;
    reserved[size - 1 - i][8] = true;
  }

  if (version >= 7) {
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 3; j++) {
        reserved[i][size - 11 + j] = true;
        reserved[size - 11 + j][i] = true;
      }
    }
  }
  return reserved;
}

function maskCondition(mask: number, row: number, col: number): boolean {
  switch (mask) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      throw new RangeError(`invalid mask ${mask}`);
  }
}

/** Reads the 15 format bits from the copy around the top-left finder. */
function readFormat(modules: readonly (readonly boolean[])[]): number {
  let bits = 0;
  for (let i = 0; i <= 5; i++) if (modules[i][8]) bits |= 1 << i;
  if (modules[7][8]) bits |= 1 << 6;
  if (modules[8][8]) bits |= 1 << 7;
  if (modules[8][7]) bits |= 1 << 8;
  for (let i = 9; i < 15; i++) if (modules[8][14 - i]) bits |= 1 << i;
  return bits ^ 0x5412;
}

export function decodeMatrix(modules: readonly (readonly boolean[])[]): DecodedQr {
  const size = modules.length;
  if (size < 21 || size > 177 || (size - 17) % 4 !== 0) {
    throw new Error(`invalid QR matrix size ${size}`);
  }
  if (modules.some((row) => row.length !== size)) {
    throw new Error("matrix is not square");
  }
  const version = (size - 17) / 4;

  const format = readFormat(modules);
  const ecBits = (format >>> 13) & 0b11;
  const mask = (format >>> 10) & 0b111;
  const ec = (Object.keys(EC_FORMAT_BITS) as EcLevel[]).find((level) => EC_FORMAT_BITS[level] === ecBits);
  if (ec === undefined) throw new Error(`unknown error correction bits ${ecBits}`);

  const reserved = reservedMap(version);

  // Walk the same zigzag the standard defines, unmasking as we go.
  const bits: number[] = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const row = upward ? size - 1 - vert : vert;
      for (const col of [right, right - 1]) {
        if (reserved[row][col]) continue;
        const dark = modules[row][col];
        bits.push(dark !== maskCondition(mask, row, col) ? 1 : 0);
      }
    }
  }

  const total = totalCodewords(version);
  if (bits.length < total * 8) throw new Error("not enough data modules");
  const codewords: number[] = [];
  for (let i = 0; i < total; i++) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i * 8 + j];
    codewords.push(byte);
  }

  // De-interleave the data codewords.
  const numBlocks = NUM_EC_BLOCKS[EC_ORDINAL[ec]][version];
  const eccPerBlock = ECC_CODEWORDS_PER_BLOCK[EC_ORDINAL[ec]][version];
  const shortBlockLen = Math.floor(total / numBlocks);
  const numShortBlocks = numBlocks - (total % numBlocks);
  const blockDataLengths = Array.from({ length: numBlocks }, (_, index) =>
    index < numShortBlocks ? shortBlockLen - eccPerBlock : shortBlockLen - eccPerBlock + 1,
  );
  const blocks: number[][] = Array.from({ length: numBlocks }, () => []);
  let index = 0;
  for (let i = 0; i < Math.max(...blockDataLengths); i++) {
    for (let block = 0; block < numBlocks; block++) {
      if (i < blockDataLengths[block]) blocks[block].push(codewords[index++]);
    }
  }
  const data = blocks.flat();
  if (data.length !== dataCodewords(version, ec)) {
    throw new Error(`de-interleaved ${data.length} data codewords, expected ${dataCodewords(version, ec)}`);
  }

  // Parse segments: byte mode only.
  let bitPos = 0;
  const read = (width: number): number => {
    let value = 0;
    for (let i = 0; i < width; i++) {
      value = (value << 1) | ((data[bitPos >>> 3] >>> (7 - (bitPos & 7))) & 1);
      bitPos++;
    }
    return value;
  };
  let text = "";
  while (bitPos + 4 <= data.length * 8) {
    const mode = read(4);
    if (mode === 0b0000) break; // terminator
    if (mode !== 0b0100) throw new Error(`unsupported mode indicator ${mode.toString(2)}`);
    const count = read(version < 10 ? 8 : 16);
    const bytes: number[] = [];
    for (let i = 0; i < count; i++) bytes.push(read(8));
    text += new TextDecoder().decode(Uint8Array.from(bytes));
  }
  return { text, version, ec, mask };
}

/** Parses a fixture of "0"/"1" lines into a boolean matrix. */
export function parseMatrixFixture(content: string): boolean[][] {
  return content
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => line.trim().split("").map((char) => char === "1"));
}
