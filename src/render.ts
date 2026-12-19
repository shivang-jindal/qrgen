/**
 * Text renderers for QR Code symbols: terminal ASCII, SVG and JSON.
 */

import type { QrCode } from "./qr.ts";

export interface AsciiOptions {
  /** Light border in modules; the spec recommends 4. */
  quietZone?: number;
  dark?: string;
  light?: string;
}

/** Renders the matrix as text, two characters per module. */
export function toAscii(qr: QrCode, options: AsciiOptions = {}): string {
  const quiet = options.quietZone ?? 4;
  const dark = options.dark ?? "\u2588\u2588";
  const light = options.light ?? "  ";
  const width = qr.size + quiet * 2;
  const lines: string[] = [];
  for (let row = 0; row < width; row++) {
    const moduleRow = row - quiet;
    let line = "";
    for (let col = 0; col < width; col++) {
      const moduleCol = col - quiet;
      const inSymbol = moduleRow >= 0 && moduleRow < qr.size && moduleCol >= 0 && moduleCol < qr.size;
      line += inSymbol && qr.modules[moduleRow][moduleCol] ? dark : light;
    }
    lines.push(line);
  }
  return lines.join("\n") + "\n";
}

export interface SvgOptions {
  quietZone?: number;
  /** Pixels per module for the width/height attributes. */
  scale?: number;
  dark?: string;
  light?: string;
}

/**
 * Renders a self-contained SVG. The viewBox is in module units, so the
 * image stays crisp at any size; dark runs are merged into one path.
 */
export function toSvg(qr: QrCode, options: SvgOptions = {}): string {
  const quiet = options.quietZone ?? 4;
  const scale = options.scale ?? 8;
  if (!Number.isInteger(scale) || scale < 1) {
    throw new RangeError(`scale must be a positive integer, got ${scale}`);
  }
  const dark = options.dark ?? "#000000";
  const light = options.light ?? "#ffffff";
  const dimension = qr.size + quiet * 2;
  const commands: string[] = [];
  for (let row = 0; row < qr.size; row++) {
    let col = 0;
    while (col < qr.size) {
      if (!qr.modules[row][col]) {
        col++;
        continue;
      }
      let end = col;
      while (end < qr.size && qr.modules[row][end]) end++;
      const length = end - col;
      commands.push(`M${quiet + col} ${quiet + row}h${length}v1h-${length}z`);
      col = end;
    }
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${dimension * scale}" height="${dimension * scale}" ` +
    `viewBox="0 0 ${dimension} ${dimension}" shape-rendering="crispEdges" role="img" aria-label="QR code">` +
    `<rect width="${dimension}" height="${dimension}" fill="${light}"/>` +
    `<path d="${commands.join("")}" fill="${dark}"/>` +
    `</svg>\n`
  );
}

/** Renders the symbol as JSON: metadata plus the 0/1 module matrix. */
export function toJson(qr: QrCode): string {
  return JSON.stringify({
    version: qr.version,
    size: qr.size,
    ec: qr.ec,
    mask: qr.mask,
    modules: qr.modules.map((row) => row.map((module) => (module ? 1 : 0))),
  });
}
