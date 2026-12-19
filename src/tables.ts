/**
 * Structural constants from ISO/IEC 18004 (QR Code Model 2).
 *
 * A QR Code symbol of version v has a size of 4v + 17 modules a side. Some
 * modules are reserved for function patterns (finders, timing, alignment,
 * format and version information), the rest carry codewords: 8-bit data
 * bytes followed by Reed-Solomon check bytes.
 *
 * The two error-correction tables below are ISO/IEC 18004 Table 9, indexed
 * by [error correction level][version]. Index 0 of each row is unused.
 */

export const MIN_VERSION = 1;
export const MAX_VERSION = 40;

export type EcLevel = "L" | "M" | "Q" | "H";

/** In increasing order of redundancy. */
export const EC_LEVELS: readonly EcLevel[] = ["L", "M", "Q", "H"];

/** The two-bit value of each level in the format information. */
export const EC_FORMAT_BITS: Readonly<Record<EcLevel, number>> = {
  L: 0b01,
  M: 0b00,
  Q: 0b11,
  H: 0b10,
};

/** Row index of each level in the tables below. */
export const EC_ORDINAL: Readonly<Record<EcLevel, number>> = {
  L: 0,
  M: 1,
  Q: 2,
  H: 3,
};

/** Number of error correction codewords in every block (ISO 18004 Table 9). */
export const ECC_CODEWORDS_PER_BLOCK: readonly (readonly number[])[] = [
  // 0   1   2   3   4   5   6   7   8   9  10  11  12  13  14  15  16  17  18  19  20  21  22  23  24  25  26  27  28  29  30  31  32  33  34  35  36  37  38  39  40
  [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30], // L
  [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28], // M
  [0, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30], // Q
  [0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30], // H
];

/** Number of error correction blocks (ISO 18004 Table 9). */
export const NUM_EC_BLOCKS: readonly (readonly number[])[] = [
  // 0   1   2   3   4   5   6   7   8   9  10  11  12  13  14  15  16  17  18  19  20  21  22  23  24  25  26  27  28  29  30  31  32  33  34  35  36  37  38  39  40
  [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25], // L
  [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49], // M
  [0, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68], // Q
  [0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81], // H
];

export function assertVersion(version: number): void {
  if (!Number.isInteger(version) || version < MIN_VERSION || version > MAX_VERSION) {
    throw new RangeError(`version must be an integer in ${MIN_VERSION}..${MAX_VERSION}, got ${version}`);
  }
}

export function assertEcLevel(ec: string): asserts ec is EcLevel {
  if (!EC_LEVELS.includes(ec as EcLevel)) {
    throw new RangeError(`error correction level must be one of L, M, Q, H, got "${ec}"`);
  }
}

/**
 * Number of modules available for codewords (i.e. not taken by function
 * patterns) in the given version, before remainder bits are discarded.
 *
 * Derivation: start from all modules of the symbol, subtract the three
 * finder patterns with separators, the timing patterns, the alignment
 * patterns, the format information and (from version 7) the version
 * information. The closed form below is that count simplified.
 */
export function rawDataModules(version: number): number {
  assertVersion(version);
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const alignmentPatterns = Math.floor(version / 7) + 2;
    result -= (25 * alignmentPatterns - 10) * alignmentPatterns - 55;
    if (version >= 7) result -= 36; // two copies of the 18-bit version information
  }
  return result;
}

/** Total number of codewords (data + error correction) in a symbol. */
export function totalCodewords(version: number): number {
  return Math.floor(rawDataModules(version) / 8);
}

/** Number of data codewords for a version and error correction level. */
export function dataCodewords(version: number, ec: EcLevel): number {
  assertVersion(version);
  assertEcLevel(ec);
  const ordinal = EC_ORDINAL[ec];
  return totalCodewords(version) - ECC_CODEWORDS_PER_BLOCK[ordinal][version] * NUM_EC_BLOCKS[ordinal][version];
}

/** Number of bits left over after the last full codeword; always light. */
export function remainderBits(version: number): number {
  return rawDataModules(version) % 8;
}
