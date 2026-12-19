/**
 * QR Code symbol construction (ISO/IEC 18004): function patterns, data
 * placement, masking and format/version information.
 */

import { buildDataCodewords, chooseVersion, utf8Bytes } from "./encode.ts";
import { reedSolomonRemainder } from "./reed-solomon.ts";
import {
  assertEcLevel,
  assertVersion,
  ECC_CODEWORDS_PER_BLOCK,
  EC_FORMAT_BITS,
  EC_ORDINAL,
  NUM_EC_BLOCKS,
  totalCodewords,
  dataCodewords,
} from "./tables.ts";
import type { EcLevel } from "./tables.ts";

export interface EncodeOptions {
  /** Error correction level, default "M". */
  ec?: EcLevel;
  /** Force a mask pattern 0..7 instead of choosing the lowest penalty. */
  mask?: number;
}

export interface QrCode {
  readonly version: number;
  readonly size: number;
  readonly ec: EcLevel;
  readonly mask: number;
  /** Row-major modules, true = dark. No quiet zone. */
  readonly modules: readonly (readonly boolean[])[];
}

/* ------------------------------------------------------------------ */
/* Geometry                                                            */
/* ------------------------------------------------------------------ */

class Grid {
  readonly size: number;
  readonly dark: boolean[][];
  /** Function modules are fixed by the standard and never masked. */
  readonly reserved: boolean[][];

  constructor(size: number) {
    this.size = size;
    this.dark = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
    this.reserved = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  }
}

function setFunction(grid: Grid, row: number, col: number, dark: boolean): void {
  if (row < 0 || row >= grid.size || col < 0 || col >= grid.size) return;
  grid.dark[row][col] = dark;
  grid.reserved[row][col] = true;
}

/**
 * Row/column positions shared by all alignment patterns of a version.
 * Version 1 has none; otherwise patterns sit at every pair of these
 * coordinates except the three finder corners.
 */
export function alignmentPatternPositions(version: number): number[] {
  assertVersion(version);
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step = Math.floor((version * 8 + count * 3 + 5) / (count * 4 - 4)) * 2;
  const positions = [6];
  for (let pos = version * 4 + 10; positions.length < count; pos -= step) {
    positions.splice(1, 0, pos);
  }
  return positions;
}

/* ------------------------------------------------------------------ */
/* BCH-protected format and version information                         */
/* ------------------------------------------------------------------ */

/** Remainder of value * x^degree divided by the generator polynomial over GF(2). */
function bchRemainder(value: number, generator: number, degree: number): number {
  let remainder = value << degree;
  for (let bit = 31 - Math.clz32(remainder); bit >= degree; bit--) {
    if ((remainder >>> bit) & 1) remainder ^= generator << (bit - degree);
  }
  return remainder;
}

/**
 * 15 bits of format information: 2 bits of error correction level, 3 bits
 * of mask, 10 BCH check bits, XORed with 0x5412 as required by the spec.
 */
export function formatInfoBits(ec: EcLevel, mask: number): number {
  assertEcLevel(ec);
  if (!Number.isInteger(mask) || mask < 0 || mask > 7) {
    throw new RangeError(`mask must be an integer in 0..7, got ${mask}`);
  }
  const data = (EC_FORMAT_BITS[ec] << 3) | mask;
  return ((data << 10) | bchRemainder(data, 0x537, 10)) ^ 0x5412;
}

/** 18 bits of version information (version 7 and up), with 12 BCH check bits. */
export function versionInfoBits(version: number): number {
  if (!Number.isInteger(version) || version < 7 || version > 40) {
    throw new RangeError(`version information exists for versions 7..40, got ${version}`);
  }
  return (version << 12) | bchRemainder(version, 0x1f25, 12);
}

/* ------------------------------------------------------------------ */
/* Function patterns                                                   */
/* ------------------------------------------------------------------ */

function drawFinderPattern(grid: Grid, row: number, col: number): void {
  // 7x7 finder plus its separator: dark rings at Chebyshev distance 0-1
  // and 3, light at 2 and 4.
  for (let dr = -4; dr <= 4; dr++) {
    for (let dc = -4; dc <= 4; dc++) {
      const distance = Math.max(Math.abs(dr), Math.abs(dc));
      setFunction(grid, row + dr, col + dc, distance !== 2 && distance !== 4);
    }
  }
}

function drawAlignmentPattern(grid: Grid, row: number, col: number): void {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      setFunction(grid, row + dr, col + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }
  }
}

function drawFormatBits(grid: Grid, ec: EcLevel, mask: number): void {
  const bits = formatInfoBits(ec, mask);
  const bit = (index: number): boolean => ((bits >>> index) & 1) !== 0;
  // Copy 1, around the top-left finder: bits 0-5 down column 8, bits 9-14
  // across row 8, with bits 6-8 in the corner between them.
  for (let i = 0; i <= 5; i++) setFunction(grid, i, 8, bit(i));
  setFunction(grid, 7, 8, bit(6));
  setFunction(grid, 8, 8, bit(7));
  setFunction(grid, 8, 7, bit(8));
  for (let i = 9; i < 15; i++) setFunction(grid, 8, 14 - i, bit(i));
  // Copy 2, split between the top-right and bottom-left corners.
  for (let i = 0; i < 8; i++) setFunction(grid, 8, grid.size - 1 - i, bit(i));
  for (let i = 8; i < 15; i++) setFunction(grid, grid.size - 15 + i, 8, bit(i));
  // The dark module is always set.
  setFunction(grid, grid.size - 8, 8, true);
}

function drawVersionInfo(grid: Grid, version: number): void {
  if (version < 7) return;
  const bits = versionInfoBits(version);
  for (let i = 0; i < 18; i++) {
    const dark = ((bits >>> i) & 1) !== 0;
    const a = grid.size - 11 + (i % 3);
    const b = Math.floor(i / 3);
    setFunction(grid, b, a, dark); // top-right block
    setFunction(grid, a, b, dark); // bottom-left block
  }
}

function drawFunctionPatterns(grid: Grid, version: number): void {
  const size = grid.size;
  // Timing patterns.
  for (let i = 0; i < size; i++) {
    setFunction(grid, 6, i, i % 2 === 0);
    setFunction(grid, i, 6, i % 2 === 0);
  }
  // Finder patterns with separators.
  drawFinderPattern(grid, 3, 3);
  drawFinderPattern(grid, 3, size - 4);
  drawFinderPattern(grid, size - 4, 3);
  // Alignment patterns, every combination except the finder corners.
  const positions = alignmentPatternPositions(version);
  for (let i = 0; i < positions.length; i++) {
    for (let j = 0; j < positions.length; j++) {
      const atFinderCorner =
        (i === 0 && j === 0) ||
        (i === 0 && j === positions.length - 1) ||
        (i === positions.length - 1 && j === 0);
      if (!atFinderCorner) drawAlignmentPattern(grid, positions[i], positions[j]);
    }
  }
  // Placeholder format information; the real level/mask is drawn later.
  drawFormatBits(grid, "M", 0);
  drawVersionInfo(grid, version);
}

/* ------------------------------------------------------------------ */
/* Data placement and masking                                          */
/* ------------------------------------------------------------------ */

/**
 * Places codeword bits in the standard zigzag: two-module-wide columns
 * from the right edge, alternating upward and downward, skipping the
 * vertical timing column and function modules. Remainder bits stay light.
 */
function drawCodewords(grid: Grid, codewords: readonly number[]): void {
  const size = grid.size;
  const totalBits = codewords.length * 8;
  let index = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5; // skip the vertical timing pattern
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const row = upward ? size - 1 - vert : vert;
      for (let offset = 0; offset < 2; offset++) {
        const col = right - offset;
        if (!grid.reserved[row][col] && index < totalBits) {
          grid.dark[row][col] = ((codewords[index >>> 3] >>> (7 - (index & 7))) & 1) !== 0;
          index++;
        }
      }
    }
  }
  if (index !== totalBits) {
    throw new Error(`internal error: placed ${index} of ${totalBits} codeword bits`);
  }
}

/** True where the given mask pattern inverts a module (ISO 18004 Table 10). */
export function maskApplies(mask: number, row: number, col: number): boolean {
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
      throw new RangeError(`mask must be an integer in 0..7, got ${mask}`);
  }
}

function applyMask(grid: Grid, mask: number): void {
  for (let row = 0; row < grid.size; row++) {
    for (let col = 0; col < grid.size; col++) {
      if (!grid.reserved[row][col] && maskApplies(mask, row, col)) {
        grid.dark[row][col] = !grid.dark[row][col];
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Mask penalty scoring (ISO 18004 section 7.8.3)                      */
/* ------------------------------------------------------------------ */

function runPenalty(line: readonly boolean[]): number {
  // Rule 1: 3 for a run of five, 1 more per extra module.
  let penalty = 0;
  let run = 1;
  for (let i = 1; i <= line.length; i++) {
    if (i < line.length && line[i] === line[i - 1]) {
      run++;
    } else {
      if (run >= 5) penalty += 3 + (run - 5);
      run = 1;
    }
  }
  return penalty;
}

const FINDER_CORE: readonly boolean[] = [true, false, true, true, true, false, true];

function finderPatternPenalty(line: readonly boolean[]): number {
  // Rule 3: a 1:1:3:1:1 finder-like pattern with four light modules on
  // either side, entirely inside the symbol.
  let penalty = 0;
  for (let start = 0; start + 7 <= line.length; start++) {
    let matches = true;
    for (let i = 0; i < 7 && matches; i++) {
      if (line[start + i] !== FINDER_CORE[i]) matches = false;
    }
    if (!matches) continue;
    let lightBefore = start >= 4;
    for (let i = start - 4; lightBefore && i < start; i++) {
      if (line[i]) lightBefore = false;
    }
    let lightAfter = start + 11 <= line.length;
    for (let i = start + 7; lightAfter && i < start + 11; i++) {
      if (line[i]) lightAfter = false;
    }
    if (lightBefore || lightAfter) penalty += 40;
  }
  return penalty;
}

/** Total penalty score of a module matrix; lower is better. */
export function penaltyScore(modules: readonly (readonly boolean[])[]): number {
  const size = modules.length;
  let score = 0;
  const lines: (readonly boolean[])[] = [];
  for (let i = 0; i < size; i++) {
    lines.push(modules[i]);
    lines.push(modules.map((row) => row[i]));
  }
  for (const line of lines) {
    score += runPenalty(line);
    score += finderPatternPenalty(line);
  }
  // Rule 2: 2x2 blocks of one colour.
  for (let row = 0; row < size - 1; row++) {
    for (let col = 0; col < size - 1; col++) {
      const color = modules[row][col];
      if (
        modules[row][col + 1] === color &&
        modules[row + 1][col] === color &&
        modules[row + 1][col + 1] === color
      ) {
        score += 3;
      }
    }
  }
  // Rule 4: distance of the dark module ratio from 50%, in 5% steps.
  let dark = 0;
  for (const row of modules) {
    for (const cell of row) {
      if (cell) dark++;
    }
  }
  const total = size * size;
  score += Math.floor((Math.abs(dark * 2 - total) * 10) / total) * 10;
  return score;
}

/* ------------------------------------------------------------------ */
/* Error correction blocks                                             */
/* ------------------------------------------------------------------ */

export interface BlockLayout {
  numBlocks: number;
  eccPerBlock: number;
  /** Blocks with shortDataLen data codewords (the rest have one more). */
  numShortBlocks: number;
  shortDataLen: number;
  longDataLen: number;
}

export function blockLayout(version: number, ec: EcLevel): BlockLayout {
  assertVersion(version);
  assertEcLevel(ec);
  const ordinal = EC_ORDINAL[ec];
  const total = totalCodewords(version);
  const numBlocks = NUM_EC_BLOCKS[ordinal][version];
  const eccPerBlock = ECC_CODEWORDS_PER_BLOCK[ordinal][version];
  const shortBlockLen = Math.floor(total / numBlocks);
  const numShortBlocks = numBlocks - (total % numBlocks);
  return {
    numBlocks,
    eccPerBlock,
    numShortBlocks,
    shortDataLen: shortBlockLen - eccPerBlock,
    longDataLen: shortBlockLen - eccPerBlock + 1,
  };
}

/**
 * Appends Reed-Solomon check codewords to every block and interleaves all
 * blocks into the final codeword sequence.
 */
export function addEccAndInterleave(data: readonly number[], version: number, ec: EcLevel): number[] {
  const layout = blockLayout(version, ec);
  if (data.length !== dataCodewords(version, ec)) {
    throw new RangeError(
      `expected ${dataCodewords(version, ec)} data codewords for version ${version}-${ec}, got ${data.length}`,
    );
  }
  const blocks: number[][] = [];
  let offset = 0;
  for (let i = 0; i < layout.numBlocks; i++) {
    const length = i < layout.numShortBlocks ? layout.shortDataLen : layout.longDataLen;
    blocks.push(data.slice(offset, offset + length));
    offset += length;
  }
  const eccBlocks = blocks.map((block) => reedSolomonRemainder(block, layout.eccPerBlock));
  const result: number[] = [];
  // Interleave data codewords: one from each block per round, skipping
  // blocks that have run out (the short ones).
  for (let i = 0; i < layout.longDataLen; i++) {
    for (const block of blocks) {
      if (i < block.length) result.push(block[i]);
    }
  }
  // Then interleave the check codewords.
  for (let i = 0; i < layout.eccPerBlock; i++) {
    for (const block of eccBlocks) result.push(block[i]);
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/** Encodes text (as UTF-8, byte mode) into a QR Code symbol. */
export function encodeText(text: string, options: EncodeOptions = {}): QrCode {
  return encodeBytes(utf8Bytes(text), options);
}

/** Encodes raw bytes into a QR Code symbol, choosing the smallest version. */
export function encodeBytes(bytes: readonly number[], options: EncodeOptions = {}): QrCode {
  const ec = options.ec ?? "M";
  assertEcLevel(ec);
  const version = chooseVersion(bytes.length, ec);
  const data = buildDataCodewords(bytes, version, ec);
  return buildMatrix(version, ec, data, options.mask);
}

/** Builds the final symbol from version, level and data codewords. */
export function buildMatrix(
  version: number,
  ec: EcLevel,
  data: readonly number[],
  mask?: number,
): QrCode {
  assertVersion(version);
  assertEcLevel(ec);
  if (mask !== undefined && (!Number.isInteger(mask) || mask < 0 || mask > 7)) {
    throw new RangeError(`mask must be an integer in 0..7, got ${mask}`);
  }
  const grid = new Grid(version * 4 + 17);
  drawFunctionPatterns(grid, version);
  drawCodewords(grid, addEccAndInterleave(data, version, ec));

  let chosen = mask;
  if (chosen === undefined) {
    let bestPenalty = Number.POSITIVE_INFINITY;
    let bestMask = 0;
    for (let candidate = 0; candidate < 8; candidate++) {
      applyMask(grid, candidate);
      drawFormatBits(grid, ec, candidate);
      const penalty = penaltyScore(grid.dark);
      if (penalty < bestPenalty) {
        bestPenalty = penalty;
        bestMask = candidate;
      }
      applyMask(grid, candidate); // XOR again to undo
    }
    chosen = bestMask;
  }
  applyMask(grid, chosen);
  drawFormatBits(grid, ec, chosen);

  return {
    version,
    size: grid.size,
    ec,
    mask: chosen,
    modules: grid.dark.map((row) => row.slice()),
  };
}

/**
 * Number of modules that carry codeword bits for a version, counted from
 * the actual function-pattern layout. Cross-checks rawDataModules().
 */
export function dataModuleCount(version: number): number {
  assertVersion(version);
  const grid = new Grid(version * 4 + 17);
  drawFunctionPatterns(grid, version);
  let count = 0;
  for (const row of grid.reserved) {
    for (const reserved of row) {
      if (!reserved) count++;
    }
  }
  return count;
}
