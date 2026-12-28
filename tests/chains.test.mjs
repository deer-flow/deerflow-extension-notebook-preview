import {test} from "node:test";
import assert from "node:assert/strict";
import {review} from "../deerflow_extension_notebook_preview/static/dist/single.mjs";
import {cases} from "./printed-controls.mjs";

const controls = cases();
const fixtures = ["plain", "wrong-accuracy"].map(id => controls.find(row => row.id === id));
const code = (source, ...outputs) => ({
  cell_type: "code", metadata: {}, source,
  outputs: outputs.map(out => typeof out === "string" ? {output_type: "stream", name: "stdout", text: out} : out)
});
const markdown = source => ({cell_type: "markdown", metadata: {}, source});
const run = (cell, execution_count) => ({...cell, execution_count});
const result = (text, execution_count) => ({
  output_type: "execute_result", metadata: {}, execution_count, data: {"text/plain": text}
});
const heading = markdown("## Classification metrics");
const imports = code("from sklearn.metrics import (accuracy_score, confusion_matrix, classification_report)");
const score = code("score = accuracy_score(y_test, pred)");
const printScore = code("print(score)", "0.8\n");
const log = code("print('score', score)", "score 0.8\n");
const matrix = code("cm = confusion_matrix(y_test, pred)");
const report = code("cr = classification_report(y_test, pred)");
const both = code(report.source + "\n" + matrix.source);
const showMatrix = m => ({...m, source: "print(cm)"});
const showReport = r => ({...r, source: "print(cr)"});
const bareMatrix = (m, count) => code("confusion_matrix(y_test, pred)",
  result("array(" + m.outputs[0].text.trim().replace(/\s+/g, ", ") + ")", count));
const bareScore = count => code("accuracy_score(y_test, pred)", result("0.8", count));
const steps = n => Array.from({length: n}, (_, i) => [heading, imports, log][i % 3]);

// Use the same sources with agreeing and disagreeing numbers. Only the
// source and execution history can establish the link. Locations identify
// displays, even when the calls were in different, earlier cells.
function scenario(name, build, expected) {
  test("metric chain / " + name, () => {
    for (const {id, book, expect} of fixtures) {
      const inputs = book.cells.map(({source, outputs}) => code(source, ...outputs));
      let n = 0;
      const cells = build(...inputs).map((cell, i) => ({
        ...(cell.cell_type === "code" ? {execution_count: ++n} : {}), ...cell, id: "chain-" + i
      }));
      const out = review(structuredClone({...book, cells}));
      assert.equal(out.limited, false, id);
      assert.ok(out.matrices.length && out.reports.length, "saved tables unavailable in " + id);
      const links = out.checked.map(({matrixCell, reportCell, conflict, link}) => [
        matrixCell, reportCell, conflict, link.actual, link.predicted, link.matrixRun, link.reportRun
      ]);
      const [m, r] = expected ?? [];
      assert.deepEqual(links, expected ? [[m, r, expect === "conflict", "y_test", "pred",
        cells[m - 1].execution_count, cells[r - 1].execution_count]] : [], id);
    }
  });
}

scenario("adjacent explicit nulls leave the order unknown", (m, r) => [run(m, null), run(r, null)]);
scenario("seven steps across imports, headings and logs", (m, r) => [m, ...steps(6), r], [1, 8]);
scenario("reverse order over twelve steps", (m, r) => [r, ...steps(11), m], [13, 1]);
scenario("score assigned then printed", (m, r) => [m, score, printScore, r], [1, 4]);
scenario("named score printed after a heading", (m, r) => [
  m, code("test_f1 = f1_score(y_test, pred)"), heading,
  code("print('F1:', test_f1)", "F1: 0.7272727272727273\n"), r
], [1, 5]);
scenario("delayed matrix then a direct report", (m, r) => [
  matrix, heading, score, printScore, showMatrix(m), imports, log, markdown("## Classification report"), r
], [5, 9]);
scenario("delayed report then a direct matrix", (m, r) => [
  report, heading, log, showReport(r), imports, markdown("## Confusion matrix"), log, m
], [8, 4]);
scenario("separate assignments with reversed displays", (m, r) => [
  matrix, heading, report, score, printScore, showReport(r), imports, heading, showMatrix(m)
], [9, 6]);
scenario("shared assignment cell with delayed displays", (m, r) => [
  both, imports, heading, showMatrix(m), log, heading, showReport(r)
], [4, 7]);
scenario("24 steps from the earliest assignment", (m, r) => [
  matrix, ...steps(22), showMatrix(m), r
], [24, 25]);
scenario("25 steps even though displays are adjacent", (m, r) => [
  matrix, ...steps(23), showMatrix(m), r
]);

// An execute_result belongs to a particular execution, including a scalar
// between tables. Markdown consumes a cell number but no run number.
scenario("bare matrix and scalar with their own counts", (m, r) => [
  bareMatrix(m, 1), heading, imports, bareScore(3), ...steps(3), r
], [1, 8]);
scenario("stale bare matrix", (m, r) => [bareMatrix(m, 9), heading, imports, bareScore(3), ...steps(3), r]);
scenario("stale bare scalar", (m, r) => [bareMatrix(m, 1), heading, imports, bareScore(2), ...steps(3), r]);
scenario("missing bare scalar result count", (m, r) => {
  const scalar = bareScore(3);
  delete scalar.outputs[0].execution_count;
  return [bareMatrix(m, 1), heading, imports, scalar, ...steps(3), r];
});
scenario("late assignment run", (m, r) => [run(matrix, 7), heading, imports, showMatrix(m), r]);
scenario("unexecuted assignment", (m, r) => [run(matrix, null), heading, showMatrix(m), r]);
scenario("zero first count", (m, r) => [run(matrix, 0), run(showMatrix(m), 1), run(r, 2)]);
scenario("gap between assignment and display", (m, r) => [matrix, run(showMatrix(m), 3), run(r, 4)]);
scenario("duplicated internal count", (m, r) => [m, score, run(printScore, 2), r]);
scenario("producer count duplicated elsewhere", (m, r) => [matrix, showMatrix(m), r, run(code("x = 0"), 1)]);

for (const [name, step] of [
  ["mutated predictions", code("pred[:] = pred_b")],
  ["mutated truth", code("y_test.sort()")],
  ["overwritten matrix", code("cm = other_matrix")],
  ["mutated stored matrix", code("cm[0, 0] += 1")],
  ["unrecognised statement", code("evaluate()")],
  ["score overwrites input", code("pred = accuracy_score(y_test, pred)")],
  ["statement after import", code(imports.source + "\npred = other")],
  ["extra statement inside split source", code([log.source + "\n", "pr", "ed = other"], "score 0.8\n")],
  ["new model announced in markdown", markdown("## Classification metrics for model B")],
  ["executed markdown heading", run(heading, 2)]
]) scenario(name, (m, r) => [matrix, step, showMatrix(m), r]);

scenario("different model in score", (m, r) => [
  m, code("score = accuracy_score(y_test, pred_b)"), printScore, r
]);
scenario("side effect in score argument", (m, r) => [
  m, code("score = accuracy_score(y_test, update(pred))"), printScore, r
]);
scenario("score reassigned before print", (m, r) => [m, score, code("score = old_score"), printScore, r]);
scenario("report uses different predictions", (m, r) => [
  matrix, showMatrix(m), code("cr = classification_report(y_test, pred_b)"), heading, showReport(r)
]);
scenario("same input pair computed twice", (m, r) => [m, ...steps(6), m, r]);
scenario("another report beyond the old window", (m, r) => [m, r, ...steps(6), r]);
scenario("second print of a stored matrix", (m, r) => [both, showMatrix(m), showReport(r), showMatrix(m)]);
scenario("second print of a stored report", (m, r) => [both, showReport(r), showMatrix(m), showReport(r)]);
scenario("injected statement in a stored print", (m, r) => [
  matrix, heading, {...showMatrix(m), source: "print(cm); pred = other"}, r
]);
