# Reference fixtures

These matrices come from an independent QR encoder (the public
`api.qrserver.com` QR image service), not from qrgen. Each file holds one
`0`/`1` line per module row (`1` = dark), with no quiet zone.

They exist so the test suite can prove two things the encoder cannot prove
about itself:

- `test/helpers/decode.ts` (an independent decoder written for the tests)
  reads these symbols back to the original text, which validates the
  function-pattern layout, format information, zigzag placement, block
  interleaving and payload parsing against another implementation.
- A round trip through qrgen's own encoder and decoder alone would hide a
  mistake that both sides share (this actually happened during
  development: the first format-information copy was transposed in both).

| File | Version | Level | Original text |
| --- | --- | --- | --- |
| `reference-v1-M.txt` | 1 | M | `hello qr world` |
| `reference-v4-Q.txt` | 4 | Q | `https://example.com/qrgen/reference` |
| `reference-v14-H.txt` | 14 | H | `qrgen reference fixture: the quick brown fox jumps over the lazy dog, again and again, until the message is long enough to need a bigger symbol with alignment patterns and version information.` |

The matrices were extracted from the service's PNG output by sampling module
centres at an exact integer pixel-per-module scale, after confirming the
version from the embedded version information (v14) or the symbol size.
