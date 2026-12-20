import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { runCli } from "../src/args.ts";
import type { CliIO } from "../src/args.ts";

function fakeIo(): {
  io: CliIO;
  out: string[];
  err: string[];
  files: Map<string, string | Uint8Array>;
} {
  const out: string[] = [];
  const err: string[] = [];
  const files = new Map<string, string | Uint8Array>();
  const io: CliIO = {
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    writeFile: (path, data) => files.set(path, data),
  };
  return { io, out, err, files };
}

test("--help prints usage and exits 0", () => {
  const { io, out } = fakeIo();
  assert.equal(runCli(["--help"], io), 0);
  const help = out.join("");
  for (const flag of ["--ec", "--out", "--json", "--scale", "--style", "--fg", "--bg", "--logo-text", "--help"]) {
    assert.ok(help.includes(flag), `help mentions ${flag}`);
  }
});

test("missing text is a usage error", () => {
  const { io, err } = fakeIo();
  assert.equal(runCli([], io), 2);
  assert.match(err.join(""), /missing text/);
});

test("two texts are a usage error", () => {
  const { io, err } = fakeIo();
  assert.equal(runCli(["one", "two"], io), 2);
  assert.match(err.join(""), /one text argument/);
});

test("unknown options are usage errors", () => {
  const { io, err } = fakeIo();
  assert.equal(runCli(["hello", "--wat"], io), 2);
  assert.match(err.join(""), /unknown option "--wat"/);
});

test("--ec accepts any case but rejects unknown levels", () => {
  const ok = fakeIo();
  assert.equal(runCli(["hello", "--ec", "h"], ok.io), 0);
  const bad = fakeIo();
  assert.equal(runCli(["hello", "--ec", "Z"], bad.io), 2);
  assert.match(bad.err.join(""), /invalid --ec/);
});

test("default output is the ASCII symbol", () => {
  const { io, out } = fakeIo();
  assert.equal(runCli(["hello"], io), 0);
  assert.match(out.join(""), /\u2588\u2588/);
});

test("--json prints a parseable matrix", () => {
  const { io, out } = fakeIo();
  assert.equal(runCli(["hello", "--json"], io), 0);
  const parsed = JSON.parse(out.join("").trim());
  assert.equal(parsed.size, 21);
  assert.equal(parsed.modules.length, 21);
});

test("--out writes the format implied by the extension", () => {
  const cases: [string, (content: string | Uint8Array) => void][] = [
    ["qr.svg", (content) => assert.match(content.toString(), /^<svg /)],
    ["qr.txt", (content) => assert.match(content.toString(), /\u2588\u2588/)],
    ["qr.json", (content) => assert.equal(JSON.parse(content.toString()).version, 1)],
    ["qr.png", (content) => assert.equal((content as Uint8Array)[0], 0x89)],
  ];
  for (const [file, check] of cases) {
    const { io, files } = fakeIo();
    assert.equal(runCli(["hello", "--out", file], io), 0, file);
    const content = files.get(file);
    assert.ok(content !== undefined, `${file} was written`);
    check(content);
  }
});

test("--json and --out are different output modes", () => {
  const { io, err, files } = fakeIo();
  assert.equal(runCli(["hello", "--json", "--out", "qr.json"], io), 2);
  assert.equal(files.size, 0);
  assert.match(err.join(""), /cannot be combined/);
});

test("reads text from stdin with -", () => {
  const direct = fakeIo();
  assert.equal(runCli(["from stdin", "--json"], direct.io), 0);
  const piped = fakeIo();
  const io: CliIO = { ...piped.io, readStdin: () => "from stdin" };
  assert.equal(runCli(["-", "--json"], io), 0);
  assert.equal(piped.out.join(""), direct.out.join(""));
});

test("--out with an unknown extension is a usage error", () => {
  const { io, err, files } = fakeIo();
  assert.equal(runCli(["hello", "--out", "qr.gif"], io), 2);
  assert.equal(files.size, 0);
  assert.match(err.join(""), /cannot infer output format/);
});

test("--style, --fg, --bg and --logo-text reach the SVG", () => {
  const { io, files } = fakeIo();
  const code = runCli(
    ["hello", "--out", "qr.svg", "--style", "dots", "--fg", "#112233", "--bg", "white", "--logo-text", "hi there"],
    io,
  );
  assert.equal(code, 0);
  const svg = String(files.get("qr.svg"));
  assert.match(svg, /<circle /);
  assert.match(svg, /fill="#112233"/);
  assert.match(svg, /fill="white"/);
  assert.match(svg, />hi there<\/text>/);
});

test("styling options need SVG output", () => {
  const cases = [
    ["hello", "--style", "dots"],
    ["hello", "--fg", "#fff"],
    ["hello", "--out", "qr.png", "--logo-text", "x"],
    ["hello", "--json", "--bg", "black"],
  ];
  for (const args of cases) {
    const { io, err, files } = fakeIo();
    assert.equal(runCli(args, io), 2, args.join(" "));
    assert.match(err.join(""), /need SVG output/);
    assert.equal(files.size, 0);
  }
});

test("styling values are validated", () => {
  const badStyle = fakeIo();
  assert.equal(runCli(["hello", "--out", "qr.svg", "--style", "wavy"], badStyle.io), 2);
  assert.match(badStyle.err.join(""), /invalid --style/);

  const badColor = fakeIo();
  assert.equal(runCli(["hello", "--out", "qr.svg", "--fg", "url(x)"], badColor.io), 2);
  assert.match(badColor.err.join(""), /invalid --fg color/);

  const missing = fakeIo();
  assert.equal(runCli(["hello", "--out", "qr.svg", "--style"], missing.io), 2);
  assert.match(missing.err.join(""), /--style needs a value/);
});

test("data that cannot fit exits 1 with the maximum in the message", () => {
  const { io, err } = fakeIo();
  assert.equal(runCli(["z".repeat(3000), "--ec", "H"], io), 1);
  assert.match(err.join(""), /too long/);
});

test("-- terminates option parsing", () => {
  const { io, out } = fakeIo();
  assert.equal(runCli(["--", "--not-a-flag"], io), 0);
  assert.match(out.join(""), /\u2588\u2588/);
});

test("the real executable works end to end", () => {
  const cli = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
  const help = execFileSync(process.execPath, [cli, "--help"], { encoding: "utf8" });
  assert.match(help, /Usage:/);
  const directory = mkdtempSync(join(tmpdir(), "qrgen-"));
  try {
    const target = join(directory, "qr.png");
    execFileSync(process.execPath, [cli, "hello", "--out", target]);
    const written = readFileSync(target);
    assert.equal(written[0], 0x89);
    assert.equal(written.subarray(1, 4).toString("ascii"), "PNG");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
