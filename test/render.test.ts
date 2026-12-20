import { test } from "node:test";
import assert from "node:assert/strict";

import { encodeText } from "../src/qr.ts";
import type { QrCode } from "../src/qr.ts";
import { toAscii, toJson, toSvg } from "../src/render.ts";

const qr = encodeText("render me", { ec: "M" });

function firstDarkModule(code: QrCode): { row: number; col: number } {
  for (let row = 0; row < code.size; row++) {
    for (let col = 0; col < code.size; col++) {
      if (code.modules[row][col]) return { row, col };
    }
  }
  throw new Error("no dark module");
}

test("ASCII output has a four-module quiet zone and two characters per module", () => {
  // The output ends with a newline; drop the empty element instead of
  // trimming, which would eat the all-space quiet-zone lines.
  const lines = toAscii(qr).split("\n").slice(0, -1);
  assert.equal(lines.length, qr.size + 8);
  for (const line of lines) assert.equal([...line].length, (qr.size + 8) * 2);
  assert.equal(lines[0].trim(), "");
  assert.equal(lines[4].slice(0, 8), "        ");
  const { row, col } = firstDarkModule(qr);
  const offset = (4 + col) * 2;
  assert.equal(lines[4 + row].slice(offset, offset + 2), "\u2588\u2588");
});

test("ASCII quiet zone can be disabled", () => {
  const lines = toAscii(qr, { quietZone: 0 }).split("\n").slice(0, -1);
  assert.equal(lines.length, qr.size);
});

test("SVG is self-contained with a module-unit viewBox", () => {
  const svg = toSvg(qr);
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /viewBox="0 0 29 29"/);
  assert.match(svg, /width="232" height="232"/);
  assert.match(svg, /shape-rendering="crispEdges"/);
  assert.match(svg, /<rect width="29" height="29" fill="#ffffff"\/>/);
  assert.match(svg, /<\/svg>\n$/);
  assert.equal((svg.match(/<path /g) ?? []).length, 1);
});

test("SVG merges horizontal dark runs into path commands", () => {
  const svg = toSvg(qr);
  let runs = 0;
  for (const row of qr.modules) {
    let inRun = false;
    for (const dark of row) {
      if (dark && !inRun) runs++;
      inRun = dark;
    }
  }
  const match = /<path d="([^"]*)"/.exec(svg);
  assert.ok(match);
  assert.equal((match[1].match(/M/g) ?? []).length, runs);
});

test("the SVG path draws exactly the dark modules", () => {
  const svg = toSvg(qr, { quietZone: 0 });
  const match = /<path d="([^"]*)"/.exec(svg);
  assert.ok(match);
  const drawn = Array.from({ length: qr.size }, () => new Array<boolean>(qr.size).fill(false));
  const command = /M(\d+) (\d+)h(\d+)v1h-(\d+)z/g;
  let count = 0;
  for (let m = command.exec(match[1]); m !== null; m = command.exec(match[1])) {
    const x = Number(m[1]);
    const y = Number(m[2]);
    const width = Number(m[3]);
    assert.equal(Number(m[4]), width);
    for (let i = 0; i < width; i++) drawn[y][x + i] = true;
    count++;
  }
  assert.ok(count > 0);
  assert.deepEqual(drawn, qr.modules.map((row) => [...row]));
});

test("SVG scale controls the pixel size", () => {
  assert.match(toSvg(qr, { scale: 2 }), /width="58" height="58"/);
  assert.throws(() => toSvg(qr, { scale: 0 }), RangeError);
});

test("SVG styles draw every dark module as a dot or a rounded square", () => {
  const darkCount = qr.modules.flat().filter(Boolean).length;
  const dots = toSvg(qr, { style: "dots" });
  assert.equal((dots.match(/<circle /g) ?? []).length, darkCount);
  assert.ok(!dots.includes("<path "));
  const rounded = toSvg(qr, { style: "rounded" });
  assert.equal((rounded.match(/<rect [^>]*rx=/g) ?? []).length, darkCount);
  assert.ok(!rounded.includes("<path "));
  assert.match(toSvg(qr, { style: "squares" }), /<path /);
});

test("SVG foreground and background colors are applied", () => {
  const svg = toSvg(qr, { dark: "#0f172a", light: "ivory" });
  assert.match(svg, /<rect width="29" height="29" fill="ivory"\/>/);
  assert.match(svg, /<path d="[^"]*" fill="#0f172a"\/>/);
});

test("SVG caption extends the canvas and is XML-escaped", () => {
  const plain = toSvg(qr, { logoText: "scan me" });
  assert.match(plain, /viewBox="0 0 29 35"/);
  assert.match(plain, /<text /);
  assert.match(plain, />scan me<\/text>/);
  const escaped = toSvg(qr, { logoText: '<b>&"hi"' });
  assert.match(escaped, /&lt;b&gt;&amp;&quot;hi&quot;/);
  assert.ok(!escaped.includes("<b>"));
});

test("SVG caption shrinks to fit long text", () => {
  const fontSize = (text: string): number =>
    Number(/font-size="([\d.]+)"/.exec(toSvg(qr, { logoText: text }))?.[1]);
  assert.equal(fontSize("short"), 3);
  assert.ok(fontSize("a much longer caption that would overflow") < 3);
});

test("SVG rejects unknown styles", () => {
  assert.throws(() => toSvg(qr, { style: "wavy" as never }), RangeError);
});

test("JSON output matches the symbol", () => {
  const parsed = JSON.parse(toJson(qr));
  assert.equal(parsed.version, qr.version);
  assert.equal(parsed.size, qr.size);
  assert.equal(parsed.ec, qr.ec);
  assert.equal(parsed.mask, qr.mask);
  assert.equal(parsed.modules.length, qr.size);
  parsed.modules.forEach((row: number[], r: number) => {
    assert.equal(row.length, qr.size);
    row.forEach((value, c) => assert.equal(value, qr.modules[r][c] ? 1 : 0));
  });
});
