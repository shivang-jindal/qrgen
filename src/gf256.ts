/**
 * Arithmetic in GF(2^8) as used by QR Code error correction (ISO/IEC 18004).
 *
 * The field is GF(2)[x] modulo the primitive polynomial
 * x^8 + x^4 + x^3 + x^2 + 1 (0x11D). The element 2 (x) is a generator of
 * the multiplicative group, so every non-zero element is 2^k for a unique
 * k in 0..254. We keep discrete logarithm and exponent tables to turn
 * multiplication into addition modulo 255.
 */

const GF_MODULUS = 0x11d;

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);

{
  let value = 1;
  for (let power = 0; power < 255; power++) {
    EXP[power] = value;
    LOG[value] = power;
    value <<= 1;
    if (value & 0x100) value ^= GF_MODULUS;
  }
  // 2^255 == 1 again; duplicating the table lets us add logarithms
  // without a modulo operation.
  for (let power = 255; power < 512; power++) {
    EXP[power] = EXP[power - 255];
  }
}

function assertByte(value: number, name: string): void {
  if (!Number.isInteger(value) || value < 0 || value > 255) {
    throw new RangeError(`${name} must be an integer in 0..255, got ${value}`);
  }
}

/** Multiplies two field elements. */
export function gfMultiply(a: number, b: number): number {
  assertByte(a, "a");
  assertByte(b, "b");
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

/** Raises a field element to a non-negative integer power. */
export function gfPower(a: number, exponent: number): number {
  assertByte(a, "a");
  if (!Number.isInteger(exponent) || exponent < 0) {
    throw new RangeError(`exponent must be a non-negative integer, got ${exponent}`);
  }
  if (exponent === 0) return 1;
  if (a === 0) return 0;
  return EXP[(LOG[a] * exponent) % 255];
}

/** Returns the multiplicative inverse of a non-zero element. */
export function gfInverse(a: number): number {
  assertByte(a, "a");
  if (a === 0) throw new RangeError("0 has no multiplicative inverse in GF(256)");
  return EXP[255 - LOG[a]];
}

/** 2^power, the generator powers used by Reed-Solomon. */
export function gfAlpha(power: number): number {
  if (!Number.isInteger(power) || power < 0) {
    throw new RangeError(`power must be a non-negative integer, got ${power}`);
  }
  return EXP[power % 255];
}
