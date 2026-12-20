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

/** Module shapes for the SVG renderer. */
export const QR_STYLES = ["squares", "rounded", "dots"] as const;
export type QrStyle = (typeof QR_STYLES)[number];

export interface SvgOptions {
  quietZone?: number;
  /** Pixels per module for the width/height attributes. */
  scale?: number;
  dark?: string;
  light?: string;
  /** Module shape (default: squares, merged horizontal runs in one path). */
  style?: QrStyle;
  /** Caption line rendered under the symbol. */
  logoText?: string;
}

function escapeXml(text: string): string {
  const entities: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&apos;",
  };
  return text.replace(/[&<>"']/g, (char) => entities[char] as string);
}

/** One path command per horizontal run of dark modules. */
function darkRunsPath(qr: QrCode, quiet: number): string {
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
  return commands.join("");
}

/** One element per dark module for the rounded and dotted styles. */
function shapedModules(qr: QrCode, quiet: number, style: Exclude<QrStyle, "squares">, fill: string): string {
  const shapes: string[] = [];
  for (let row = 0; row < qr.size; row++) {
    for (let col = 0; col < qr.size; col++) {
      if (!qr.modules[row][col]) continue;
      const x = quiet + col;
      const y = quiet + row;
      shapes.push(
        style === "dots"
          ? `<circle cx="${x + 0.5}" cy="${y + 0.5}" r="0.45"/>`
          : `<rect x="${x + 0.02}" y="${y + 0.02}" width="0.96" height="0.96" rx="0.28"/>`,
      );
    }
  }
  return `<g fill="${fill}">${shapes.join("")}</g>`;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Renders a self-contained SVG. The viewBox is in module units, so the
 * image stays crisp at any size. Squares are merged into one path; the
 * rounded and dots styles draw one shape per dark module. A caption extends
 * the canvas below the symbol and shrinks to fit its width.
 */
export function toSvg(qr: QrCode, options: SvgOptions = {}): string {
  const quiet = options.quietZone ?? 4;
  const scale = options.scale ?? 8;
  if (!Number.isInteger(scale) || scale < 1) {
    throw new RangeError(`scale must be a positive integer, got ${scale}`);
  }
  const style = options.style ?? "squares";
  if (!(QR_STYLES as readonly string[]).includes(style)) {
    throw new RangeError(`unknown style "${style}": expected one of ${QR_STYLES.join(", ")}`);
  }
  const dark = escapeXml(options.dark ?? "#000000");
  const light = escapeXml(options.light ?? "#ffffff");
  const dimension = qr.size + quiet * 2;

  const caption = (options.logoText ?? "").replace(/\s*\r?\n\s*/g, " ").trim();
  // Fit the caption inside the symbol width; 0.62em is a safe average glyph width.
  const fontSize = caption === "" ? 0 : Math.min(3, (dimension - 2) / (0.62 * caption.length));
  const height = dimension + (caption === "" ? 0 : fontSize + 3);

  const modules =
    style === "squares"
      ? `<path d="${darkRunsPath(qr, quiet)}" fill="${dark}"/>`
      : shapedModules(qr, quiet, style, dark);
  const captionElement =
    caption === ""
      ? ""
      : `<text x="${round3(dimension / 2)}" y="${round3(dimension + fontSize + 1)}" ` +
        `font-family="sans-serif" font-size="${round3(fontSize)}" text-anchor="middle" fill="${dark}">` +
        `${escapeXml(caption)}</text>`;

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${round3(dimension * scale)}" height="${round3(height * scale)}" ` +
    `viewBox="0 0 ${dimension} ${round3(height)}" shape-rendering="crispEdges" role="img" aria-label="QR code">` +
    `<rect width="${dimension}" height="${round3(height)}" fill="${light}"/>` +
    modules +
    captionElement +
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
