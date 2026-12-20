# qrgen

A local QR Code generator that replaces paid QR services: one zero-dependency
CLI that turns text into a real, standards-compliant QR symbol and renders it
as SVG, ASCII, PNG or a JSON matrix.

Everything is implemented from ISO/IEC 18004 in plain TypeScript for Node 24:
byte-mode encoding, all four error correction levels, automatic version
selection from 1 to 40, Reed-Solomon error correction over GF(256), mask
pattern selection by penalty scoring, and BCH-protected format and version
information. No QR library, no runtime packages.

## Install

Requires Node.js 24 or newer (TypeScript runs natively through type
stripping; there is no build step).

```sh
git clone <this repo> qrgen
cd qrgen
node src/cli.ts "hello"
```

Or link it as a command:

```sh
npm link    # then run: qrgen "hello"
```

## Usage

```
qrgen <text> [options]
qrgen - [options]                 read the text from stdin

Options:
  --ec <L|M|Q|H>   Error correction level (default: M)
  --out <file>     Write to a file instead of stdout. The format follows the
                   extension: .svg, .txt, .png or .json
  --json           Print the module matrix as JSON
  --scale <n>      Pixels per module for PNG and SVG output (default: 8)
  --style <name>   SVG module style: squares | rounded | dots (default: squares)
  --fg <color>     SVG foreground color (default: #000000)
  --bg <color>     SVG background color (default: #ffffff)
  --logo-text <t>  Caption line under the SVG code
  -h, --help       Show this help
```

`--style`, `--fg`, `--bg` and `--logo-text` shape SVG output, so they need
`--out <file>.svg`. Colors are `#rgb`, `#rrggbb`, `#rrggbbaa` or a CSS color
name. The caption is XML-escaped and shrinks to stay inside the symbol width;
it extends the canvas below the code instead of covering it.

Exit codes: `0` success, `1` encoding failure (for example, text too long),
`2` usage error.

### Examples

```sh
qrgen "Hello, QR!"                          # ASCII symbol in the terminal
qrgen "Hello, QR!" --ec H                    # maximum error correction
qrgen "https://example.com" --out qr.svg     # crisp vector output
qrgen "https://example.com" --out qr.png --scale 12
qrgen "Hello, QR!" --json                   # matrix as JSON
qrgen "menu" --out menu.svg --style rounded --fg "#0f172a" --bg "#fdf6e3" --logo-text "Table 4"
printf "from stdin" | qrgen - --out qr.svg  # text from stdin
```

The maximum payload is 2953 bytes at level L (version 40), less at higher
error correction levels.

## Library

The encoder is also usable as a module:

```ts
import { encodeText } from "./src/qr.ts";
import { toSvg } from "./src/render.ts";

const qr = encodeText("hello", { ec: "Q" });
console.log(qr.version, qr.size, qr.mask);
console.log(toSvg(qr));
```

## How it works

| File | Concern |
| --- | --- |
| `src/gf256.ts` | GF(256) arithmetic with the QR field polynomial 0x11D |
| `src/reed-solomon.ts` | Generator polynomial and check symbols |
| `src/tables.ts` | Capacity and error-correction block tables (ISO 18004) |
| `src/bits.ts` | Bit buffer for assembling codewords |
| `src/encode.ts` | UTF-8 byte mode, version selection, padding |
| `src/qr.ts` | Function patterns, data placement, masking, BCH info bits |
| `src/render.ts` | ASCII, SVG and JSON renderers |
| `src/png.ts` | PNG encoder on top of `node:zlib` |
| `src/args.ts` | Argument parsing and dispatch (injectable IO) |
| `src/cli.ts` | Executable entry point |

## Tests

```sh
npm test    # or: node --test test/*.test.ts
```

The suite covers GF(256) field properties, Reed-Solomon root properties,
version-selection boundaries, table consistency across all 160 version/level
combinations, format and version BCH codes, mask penalties, every renderer,
and the PNG bytes (chunks, CRCs, exact pixels). It also includes
`test/helpers/decode.ts`, an independent decoder, and reference matrices
produced by a different encoder in `test/fixtures/`, so the layout is checked
against an outside implementation rather than only against itself.

## Limits

- Byte mode only. Numeric, alphanumeric and Kanji modes are not implemented,
  so symbols for digit- or uppercase-only text are larger than they could be.
- One segment per symbol, no ECI. Text is always UTF-8 bytes.
- No Micro QR, structured append or logo image embedding. SVG styling covers module shape (squares, rounded, dots), foreground/background colors and a caption line; PNG output stays greyscale.
- PNG output is 8-bit greyscale (no colour) and capped at 4096x4096 pixels to bound memory.
- No decoder in the shipped CLI; the decoder exists only in the test suite.

## License

MIT. See [LICENSE](LICENSE).
