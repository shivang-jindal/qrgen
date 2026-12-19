/** Append-only bit string used to assemble QR Code data codewords. */
export class BitBuffer {
  readonly #bits: number[] = [];

  get length(): number {
    return this.#bits.length;
  }

  /** Appends the low `width` bits of `value`, most significant bit first. */
  append(value: number, width: number): this {
    if (!Number.isInteger(width) || width < 0 || width > 31) {
      throw new RangeError(`bit width must be an integer in 0..31, got ${width}`);
    }
    if (!Number.isInteger(value) || value < 0 || value >>> width !== 0) {
      throw new RangeError(`value ${value} does not fit in ${width} bits`);
    }
    for (let i = width - 1; i >= 0; i--) {
      this.#bits.push((value >>> i) & 1);
    }
    return this;
  }

  /** Packs the bits into bytes (big endian within each byte). */
  toBytes(): number[] {
    if (this.#bits.length % 8 !== 0) {
      throw new Error(`cannot pack ${this.#bits.length} bits into whole bytes`);
    }
    const bytes = new Array<number>(this.#bits.length / 8).fill(0);
    this.#bits.forEach((bit, index) => {
      bytes[index >>> 3] |= bit << (7 - (index & 7));
    });
    return bytes;
  }
}
