/**
 * Reed-Solomon error correction over GF(256), as specified for QR Codes
 * in ISO/IEC 18004 section 7.5.
 *
 * A Reed-Solomon code of degree d appends d check symbols to the data so
 * that the resulting polynomial is a multiple of the generator polynomial
 *
 *   g(x) = (x - a^0)(x - a^1) ... (x - a^(d-1)),   a = 2 in GF(256).
 *
 * QR Codes then split the data into blocks, compute the check symbols per
 * block, and interleave everything back together.
 */

import { gfMultiply } from "./gf256.ts";

const MAX_DEGREE = 255;

/**
 * Returns the coefficients of the generator polynomial of the given
 * degree, highest power first (the leading coefficient is always 1).
 */
export function reedSolomonGenerator(degree: number): Uint8Array {
  if (!Number.isInteger(degree) || degree < 1 || degree > MAX_DEGREE) {
    throw new RangeError(`Reed-Solomon degree must be an integer in 1..${MAX_DEGREE}, got ${degree}`);
  }
  // Start with the constant polynomial 1, stored lowest power first.
  let poly: number[] = [1];
  let root = 1;
  for (let i = 0; i < degree; i++) {
    // Multiply by (x + root): shifted copy plus scaled copy.
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let k = 0; k < poly.length; k++) {
      next[k + 1] ^= poly[k]; // poly * x
      next[k] ^= gfMultiply(poly[k], root); // poly * root
    }
    poly = next;
    root = gfMultiply(root, 2);
  }
  return Uint8Array.from(poly.reverse());
}

/**
 * Returns the d check symbols for the given data symbols, i.e. the
 * remainder of data(x) * x^d divided by the generator polynomial.
 */
export function reedSolomonRemainder(data: readonly number[], degree: number): Uint8Array {
  const generator = reedSolomonGenerator(degree);
  const remainder = new Uint8Array(degree);
  for (const byte of data) {
    if (!Number.isInteger(byte) || byte < 0 || byte > 255) {
      throw new RangeError(`data symbols must be integers in 0..255, got ${byte}`);
    }
    const factor = byte ^ remainder[0];
    remainder.copyWithin(0, 1);
    remainder[degree - 1] = 0;
    for (let i = 0; i < degree; i++) {
      remainder[i] ^= gfMultiply(generator[i + 1], factor);
    }
  }
  return remainder;
}
