/**
 * Turning text into QR Code data codewords (ISO/IEC 18004 section 7.4).
 *
 * Only byte mode is implemented: the text is encoded as UTF-8 and each byte
 * is written as an 8-bit value. That is the one mode that can carry any
 * input, including Unicode, at the cost of a few bits for text that could
 * have used numeric or alphanumeric mode.
 */

import { BitBuffer } from "./bits.ts";
import { dataCodewords, MAX_VERSION } from "./tables.ts";
import type { EcLevel } from "./tables.ts";

/** Mode indicator for byte (8-bit) mode. */
const BYTE_MODE = 0b0100;

/** Width of the byte-mode character count field for a version. */
export function charCountBits(version: number): number {
  return version < 10 ? 8 : 16;
}

/** UTF-8 bytes of a string. */
export function utf8Bytes(text: string): number[] {
  return Array.from(new TextEncoder().encode(text));
}

/**
 * Smallest version in 1..40 that can hold `byteLength` bytes at `ec`,
 * or a RangeError if even version 40 is too small.
 */
export function chooseVersion(byteLength: number, ec: EcLevel, maxVersion: number = MAX_VERSION): number {
  if (!Number.isInteger(byteLength) || byteLength < 0) {
    throw new RangeError(`byte length must be a non-negative integer, got ${byteLength}`);
  }
  for (let version = 1; version <= maxVersion; version++) {
    // The character count field must be able to represent the length too.
    const countBits = charCountBits(version);
    if (byteLength >= 2 ** countBits) continue;
    const neededBits = 4 + countBits + byteLength * 8;
    if (neededBits <= dataCodewords(version, ec) * 8) return version;
  }
  const maxBytes = maxByteLength(ec, maxVersion);
  throw new RangeError(
    `data is too long for a QR Code at level ${ec}: ${byteLength} bytes, maximum is ${maxBytes}`,
  );
}

/** Largest byte payload that fits the given level and version cap. */
export function maxByteLength(ec: EcLevel, maxVersion: number = MAX_VERSION): number {
  const capacityBits = dataCodewords(maxVersion, ec) * 8;
  const headerBits = 4 + charCountBits(maxVersion);
  // Largest n with headerBits + 8n <= capacityBits.
  return Math.floor((capacityBits - headerBits) / 8);
}

/**
 * Builds the data codeword sequence for one byte-mode segment: mode
 * indicator, character count, payload, terminator, bit padding and the
 * alternating 0xEC / 0x11 pad codewords.
 */
export function buildDataCodewords(bytes: readonly number[], version: number, ec: EcLevel): number[] {
  const capacityBits = dataCodewords(version, ec) * 8;
  const buffer = new BitBuffer();
  buffer.append(BYTE_MODE, 4);
  buffer.append(bytes.length, charCountBits(version));
  for (const byte of bytes) {
    if (!Number.isInteger(byte) || byte < 0 || byte > 255) {
      throw new RangeError(`bytes must be integers in 0..255, got ${byte}`);
    }
    buffer.append(byte, 8);
  }
  if (buffer.length > capacityBits) {
    throw new RangeError(`data does not fit version ${version} at level ${ec}`);
  }
  // Terminator: up to four zero bits.
  buffer.append(0, Math.min(4, capacityBits - buffer.length));
  // Pad to a byte boundary.
  buffer.append(0, (8 - (buffer.length % 8)) % 8);
  // Fill the rest with alternating pad codewords.
  for (let pad = 0xec; buffer.length < capacityBits; pad ^= 0xec ^ 0x11) {
    buffer.append(pad, 8);
  }
  return buffer.toBytes();
}
