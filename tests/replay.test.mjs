import {test} from "node:test";
import assert from "node:assert/strict";
import {compare, summary} from "../deerflow_extension_notebook_preview/static/dist/audit.mjs";

const encode = text => new TextEncoder().encode(text).buffer;
const book = (cells, metadata = {}) => encode(JSON.stringify({nbformat:4, metadata, cells}));
const code = (outputs, source = "run()", execution_count = 1) =>
  ({cell_type:"code", source, execution_count, outputs});
const one = (...outputs) => book([code(outputs)]);
const stream = text => ({output_type:"stream", name:"stdout", text});
const display = data => ({output_type:"display_data", metadata:{}, data});
const error = {output_type:"error", ename:"ValueError", evalue:"secret", traceback:["private"]};
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDvMbAAAAABJRU5ErkJggg==";
const other = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const plot = (image, text = "plot") => display({"image/png":image, "text/plain":text});

test("align code by position, preserving notebook cell numbers and Jupyter multiline strings", () => {
  const saved = book([{cell_type:"markdown", source:"# Demo"}, code([stream(["a", "b"])], ["run", "()"])]);
  const replay = book([code([stream("ab")], "run()", 32)]);
  const result = compare(saved, replay);
  assert.equal(result.state, "same");
  assert.equal(result.total, 1);
  assert.equal(result.rows[0].cell, 2);
  assert.equal(result.rows[0].other, 1);
  assert.equal(result.rows[0].diff, null);
  assert.equal(compare(replay, one({...stream("ab"), name:"stderr"})).state, "different");
});

test("different source, code cell count, or declared kernels stop comparison", () => {
  const cell = code([stream("value")], "private source".repeat(20));
  const saved = book([cell]);
  const changed = compare(saved, one(stream("value")));
  assert.equal(changed.state, "incompatible");
  assert.equal(changed.changed, 0);
  assert.equal(changed.rows[0].source.length, 120);
  assert.equal(changed.rows[0].otherSource, "run()");
  assert.doesNotMatch(JSON.stringify(summary(changed)), /private|run\(\)|value/);
  const two = book([cell, cell]);
  assert.equal(compare(saved, two).rightTotal, 2);
  assert.equal(compare(two, saved).state, "incompatible");
  const kernel = name => book([cell], {kernelspec:{name, language:"python"}});
  assert.equal(compare(kernel("python3"), kernel("python2")).kernelDiff, true);
  assert.equal(compare(kernel("python3"), saved).state, "incompatible");
});

test("compare after the preview cap and show the actual changed fragment, never in the report", () => {
  const full = Array(16).fill(stream("stable"));
  const value = label => one(...full, display({"text/plain":["x".repeat(21000), label, "\n"]}));
  const r = compare(value("apple"), value("pear"));
  assert.equal(r.state, "different");
  assert.equal(r.changed, 1);
  const [row] = r.rows;
  assert.equal(row.limited, true);
  assert.equal(row.saved, "stable");
  assert.equal(row.diff.output, 17);
  assert.match(row.diff.saved, /apple\\n/);
  assert.match(row.diff.replay, /pear\\n/);
  assert.ok(row.diff.saved.length < 150);
  assert.doesNotMatch(JSON.stringify(summary(r)), /apple|pear|stable|diff"/);
});

test("errors past the preview limit never yield success or expose their message", () => {
  const file = one(...Array(16).fill(stream("ok")), error);
  const result = compare(file, file);
  assert.equal(result.state, "error");
  assert.equal(result.rows[0].error, true);
  assert.doesNotMatch(JSON.stringify(result), /secret|private/);
  assert.equal(compare(one(error), one(error)).state, "error");
});

test("missing execution evidence or absent output is incomplete", () => {
  for (const n of [null, 0, undefined]) {
    const file = book([{...code([stream("result")]), execution_count:n}]);
    assert.equal(compare(file, file).state, "incomplete");
  }
  assert.equal(compare(one(), one()).state, "incomplete");
  assert.equal(compare(one(), one(stream("new"))).state, "incomplete");
  const unrun = book([code([], "import math", null), code([stream("ok")])]);
  assert.equal(compare(unrun, unrun).state, "incomplete");
});

test("compare rich data by value, keeping metadata and active content out of the preview", () => {
  const result = (n, data) => one({
    output_type:"execute_result", metadata:{duration:n}, execution_count:n, data,
  });
  const html = "<script>private</script>";
  const a = result(1, {"text/html":[html], "application/json":{a:[1, 2], b:3}, "text/plain":"1"});
  const b = result(2, {"text/plain":["1"], "application/json":{b:3, a:[1, 2]}, "text/html":html});
  assert.equal(compare(a, b).state, "same");
  const changed = compare(a, result(3, {"text/html":"secret", "application/json":{b:3, a:[2, 1]}, "text/plain":"1"}));
  assert.equal(changed.state, "different");
  assert.equal(changed.rows[0].diff, null);
  assert.doesNotMatch(JSON.stringify(changed), /script|private|secret/);
});

test("locate a changed PNG and distinguish a simultaneous change in other data", () => {
  const file = one(plot(png), plot(png));
  assert.equal(compare(file, one(plot(png), plot([png, "\n"]))).state, "same");
  const result = compare(file, one(plot(png), plot(other)));
  assert.equal(result.state, "different");
  assert.equal(result.images, 1);
  const [row] = result.rows;
  assert.equal(row.pngOnly, true);
  assert.equal(row.from, png);
  assert.equal(row.to, other);
  assert.equal(summary(result).rows[0].pngOnly, true);
  assert.doesNotMatch(JSON.stringify(summary(result)), /iVBOR|plot/);
  assert.equal(compare(file, one(plot(png), plot(other, "new"))).rows[0].pngOnly, false);
  assert.equal(compare(file, one(plot(png), display({"text/plain":"plot"}))).rows[0].pngOnly, false);
  const nested = (image, value) => one(display({"image/png":image, "application/json":{"image/png":value}}));
  assert.equal(compare(nested(png, 1), nested(other, 2)).rows[0].pngOnly, false);
});

test("optional earlier notebook records edits without including source or output in the report", () => {
  const prior = book([code([], "weight = 1"), code([stream("checkpoint 4")])]);
  const run = text => book([code([], "weight = 0"), code([stream(text)])]);
  const result = compare(run("checkpoint 4"), run("checkpoint 6"), prior);
  assert.deepEqual(result.edits, [{cell:1, before:"weight = 1", after:"weight = 0"}]);
  assert.equal(result.rows[1].samePrior, true);
  assert.deepEqual(summary(result).edits, [1]);
  assert.doesNotMatch(JSON.stringify(summary(result)), /weight|checkpoint/);
});

test("reject malformed notebooks and unsupported output instead of matching them", () => {
  const invalid = [
    new ArrayBuffer(8 * 1024 * 1024 + 1), new Uint8Array([0xff]).buffer,
    encode("{"), encode('{"nbformat":3,"cells":[]}'), book([]),
    book([{cell_type:"markdown", source:"title"}]), book([code(null)]),
    book(Array(201).fill(code([]))), one(...Array(2001).fill(stream(""))),
    book([code([stream("ok")], "run()", -1)]), book([code([], [false])]),
    one({output_type:"other"}), one({...stream("a"), name:"out"}),
    one({...stream("a"), text:["a", 3]}), one({...error, traceback:"wrong"}),
    one(display({})), one(display({"text/plain":42})), one(plot("not a PNG")),
    one(display({"application/json":{big:2 ** 53}})),
    encode('{"nbformat":4,"cells":[{"cell_type":"code","source":"run()","execution_count":1,"outputs":[{"output_type":"display_data","data":{"application/json":1.00000000000000001}}]}]}'),
  ];
  for (const file of invalid) assert.throws(() => compare(file, file));
});
