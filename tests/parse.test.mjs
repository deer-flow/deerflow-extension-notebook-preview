import assert from "node:assert/strict";
import test from "node:test";
import { maxBytes, parseNotebook } from "../deerflow_extension_notebook_preview/static/dist/parse.mjs";

const encode = value => new TextEncoder().encode(JSON.stringify(value)).buffer;
const code = outputs => ({cell_type:"code", source:["a\n", "b"], outputs});
const parse = (...cells) => parseNotebook(encode({nbformat:4, cells}));
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDvMbAAAAABJRU5ErkJggg==";

test("outputs remain attached to their own source cell", () => {
  const notebook = parse({cell_type:"markdown", source:"# Demo"}, code([
    {output_type:"stream", text:["ok", "\n"]},
    {output_type:"display_data", data:{"image/png":[png], "text/plain":"fallback"}},
  ]));
  assert.deepEqual(notebook.cells[1], {kind:"code",source:"a\nb",outputs:[{text:"ok\n"},{image:png}]});
  assert.equal(notebook.limited, false);
});

test("omit active output and prefer text if available", () => {
  const result = parse(code([{data:{"text/html":"<script>bad()</script>"}},
    {data:{"image/svg+xml":"<svg/>","text/plain":"ok"}}]));
  assert.deepEqual(result.cells[0].outputs,[{text:"ok"}]);
  assert.ok(result.limited);
});

test("unsupported versions, malformed and oversized files", () => {
  for (const raw of [encode({nbformat:3,cells:[]}), encode(null), encode({nbformat:4,cells:[null]}),
    new ArrayBuffer(maxBytes+1),new Uint8Array([0xff]).buffer]) {
    assert.throws(() => parseNotebook(raw));
  }
});

test("bound per-cell output and aggregate resources", () => {
  const output = {output_type:"stream",text:"x".repeat(22000)};
  const result = parse(...Array(8).fill(code(Array(17).fill(output))), ...Array(193).fill(code([])));
  assert.equal(result.cells.length,200);
  assert.equal(result.cells[0].outputs.length,16);
  assert.equal(result.cells[0].outputs[0].text.length,20001);
  assert.equal(result.cells.flatMap(c=>c.outputs).length,120);
  assert.ok(result.limited);
});

test("distinguish animation chunks from text mentioning acTL", () => {
  const bytes = Buffer.from(png, "base64");
  function withChunk(type, payload) {
    const chunk = Buffer.alloc(12 + payload.length);
    chunk.writeUInt32BE(payload.length);
    chunk.write(type, 4);
    chunk.write(payload, 8);
    // The parser checks structure. Decoding and CRC checks belong to the browser.
    return Buffer.concat([bytes.subarray(0, 33), chunk, bytes.subarray(33)]).toString("base64");
  }
  const still = withChunk("tEXt", "Note\0acTL");
  const frames = withChunk("acTL", "\0\0\0\x02\0\0\0\0");
  const outputs = [still, frames, bytes.subarray(0, 33).toString("base64")]
    .map(image => ({data:{"image/png":image, "text/plain":"skipped"}}));
  assert.deepEqual(parse(code(outputs)).cells[0].outputs,
    [{image:still},{text:"skipped"},{text:"skipped"}]);
});

test("reject malformed and excessively large PNGs", () => {
  const large = Buffer.from(png,"base64");
  large.writeUInt32BE(50000,16);
  for (const invalid of ["not a PNG", "a".repeat(2800001), large.toString("base64")]) {
    const result = parse(code([{data:{"image/png":invalid}}]));
    assert.deepEqual(result.cells[0].outputs, []);
    assert.ok(result.limited);
  }
});
