/**
 * Command-line parsing and dispatch for qrgen.
 *
 * Kept separate from the executable entry point so tests can call runCli
 * with in-memory IO instead of spawning a process or touching the disk.
 */

import { encodeText } from "./qr.ts";
import type { QrCode } from "./qr.ts";
import { encodePng } from "./png.ts";
import { QR_STYLES, toAscii, toJson, toSvg } from "./render.ts";
import type { QrStyle } from "./render.ts";
import { EC_LEVELS } from "./tables.ts";
import type { EcLevel } from "./tables.ts";

export class UsageError extends Error {}

export interface CliOptions {
  text?: string;
  ec: EcLevel;
  out?: string;
  json: boolean;
  scale?: number;
  style?: QrStyle;
  fg?: string;
  bg?: string;
  logoText?: string;
  help: boolean;
}

export const HELP_TEXT = `qrgen - QR Code generator (ISO/IEC 18004)

Usage:
  qrgen <text> [options]
  qrgen - [options]                read the text from stdin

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

  --style, --fg, --bg and --logo-text apply to SVG output, so they need
  --out <file>.svg.

Examples:
  qrgen "Hello, QR!"
  qrgen "Hello, QR!" --ec H
  qrgen "Hello, QR!" --out qr.svg --style dots --fg "#0f172a" --logo-text "scan me"
  qrgen "Hello, QR!" --out qr.png --scale 12
  qrgen "Hello, QR!" --json

Exit codes: 0 success, 1 encoding failure, 2 usage error.
`;

function isEcLevel(value: string): value is EcLevel {
  return (EC_LEVELS as readonly string[]).includes(value);
}

function isStyle(value: string): value is QrStyle {
  return (QR_STYLES as readonly string[]).includes(value);
}

/** Hex color (#rgb, #rrggbb, #rrggbbaa) or a plain CSS color name. */
function isColor(value: string): boolean {
  return /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(value) || /^[a-zA-Z]+$/.test(value);
}

export function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = { ec: "M", json: false, help: false };
  const positionals: string[] = [];
  let flagsDone = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (flagsDone || !arg.startsWith("-") || arg === "-") {
      positionals.push(arg);
      continue;
    }
    switch (arg) {
      case "--":
        flagsDone = true;
        break;
      case "-h":
      case "--help":
        options.help = true;
        break;
      case "--json":
        options.json = true;
        break;
      case "--ec": {
        const value = argv[++i];
        if (value === undefined) throw new UsageError("--ec needs a value: L, M, Q or H");
        const level = value.toUpperCase();
        if (!isEcLevel(level)) throw new UsageError(`invalid --ec value "${value}"; expected L, M, Q or H`);
        options.ec = level;
        break;
      }
      case "--out": {
        const value = argv[++i];
        if (value === undefined) throw new UsageError("--out needs a file path");
        options.out = value;
        break;
      }
      case "--scale": {
        const value = argv[++i];
        if (value === undefined) throw new UsageError("--scale needs a positive integer");
        const scale = Number(value);
        if (!Number.isInteger(scale) || scale < 1) {
          throw new UsageError(`invalid --scale value "${value}"; expected a positive integer`);
        }
        options.scale = scale;
        break;
      }
      case "--style": {
        const value = argv[++i];
        if (value === undefined) throw new UsageError(`--style needs a value: ${QR_STYLES.join(", ")}`);
        if (!isStyle(value)) {
          throw new UsageError(`invalid --style value "${value}"; expected ${QR_STYLES.join(", ")}`);
        }
        options.style = value;
        break;
      }
      case "--fg":
      case "--bg": {
        const value = argv[++i];
        if (value === undefined) throw new UsageError(`${arg} needs a color value`);
        if (!isColor(value)) {
          throw new UsageError(`invalid ${arg} color "${value}"; expected #rgb, #rrggbb, #rrggbbaa or a CSS color name`);
        }
        if (arg === "--fg") options.fg = value;
        else options.bg = value;
        break;
      }
      case "--logo-text": {
        const value = argv[++i];
        if (value === undefined) throw new UsageError("--logo-text needs a value");
        options.logoText = value;
        break;
      }
      default:
        throw new UsageError(`unknown option "${arg}"`);
    }
  }
  if (!options.help) {
    if (positionals.length === 0) throw new UsageError("missing text to encode; run qrgen --help");
    if (positionals.length > 1) throw new UsageError(`expected one text argument, got ${positionals.length}`);
    options.text = positionals[0];
    if (options.json && options.out !== undefined) {
      throw new UsageError("--json and --out cannot be combined; use --out <file>.json or --json");
    }
    const styled =
      options.style !== undefined ||
      options.fg !== undefined ||
      options.bg !== undefined ||
      options.logoText !== undefined;
    if (styled && (options.out === undefined || !/\.svg$/i.test(options.out))) {
      throw new UsageError("--style, --fg, --bg and --logo-text need SVG output: pass --out <file>.svg");
    }
  }
  return options;
}

export interface CliIO {
  stdout(text: string): void;
  stderr(text: string): void;
  writeFile(path: string, data: string | Uint8Array): void;
  /** Read all of stdin; required only when the text argument is "-". */
  readStdin?(): string;
}

interface RenderedFile {
  content: string | Uint8Array;
}

function renderFile(path: string, qr: QrCode, options: CliOptions): RenderedFile {
  const extension = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase();
  switch (extension) {
    case "svg":
      return {
        content: toSvg(qr, {
          scale: options.scale,
          style: options.style,
          dark: options.fg,
          light: options.bg,
          logoText: options.logoText,
        }),
      };
    case "txt":
    case "text":
      return { content: toAscii(qr) };
    case "png":
      return { content: encodePng(qr, options.scale === undefined ? {} : { scale: options.scale }) };
    case "json":
      return { content: toJson(qr) + "\n" };
    default:
      throw new UsageError(`cannot infer output format from "${path}"; use .svg, .txt, .png or .json`);
  }
}

/** Runs the CLI with the given arguments and IO; returns the exit code. */
export function runCli(argv: readonly string[], io: CliIO): number {
  let options: CliOptions;
  try {
    options = parseArgs(argv);
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(`qrgen: ${error.message}\n`);
      return 2;
    }
    throw error;
  }
  if (options.help) {
    io.stdout(HELP_TEXT);
    return 0;
  }
  try {
    let text = options.text ?? "";
    if (text === "-") {
      if (io.readStdin === undefined) {
        throw new UsageError('reading text from stdin is not available in this environment; pass the text as an argument');
      }
      text = io.readStdin();
    }
    const qr = encodeText(text, { ec: options.ec });
    if (options.json) io.stdout(toJson(qr) + "\n");
    if (options.out !== undefined) {
      const { content } = renderFile(options.out, qr, options);
      io.writeFile(options.out, content);
    } else if (!options.json) {
      io.stdout(toAscii(qr));
    }
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(`qrgen: ${error.message}\n`);
      return 2;
    }
    io.stderr(`qrgen: ${(error as Error).message}\n`);
    return 1;
  }
}
