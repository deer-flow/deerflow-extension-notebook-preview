import {test} from "node:test";
import assert from "node:assert/strict";
import {review} from "../deerflow_extension_notebook_preview/static/dist/single.mjs";
import {cases} from "./printed-controls.mjs";

const plain = cases().find(row => row.id === "plain").book;
const [matrix, report] = plain.cells;
const heading = {cell_type: "markdown", source: "### Classification metrics", metadata: {}};
const stdout = text => ({output_type: "stream", name: "stdout", text});
const code = (source, ...outputs) => ({cell_type: "code", metadata: {}, source, outputs});
const log = code("print('score', score)", stdout("score 0.8\n"));
const metric = args => ({...report, source: `print(classification_report(${args}))`});

// Markdown consumes a cell number but no execution count. Explicit counts
// override the defaults for tests simulating stale or re-executed cells.
function notebook(cells) {
  let count = 0;
  return structuredClone({...plain, cells: cells.map((cell, i) => ({
    ...(cell.cell_type === "code" ? {execution_count: ++count} : {}),
    ...cell, id: "link-" + i
  }))});
}

test("the original adjacent fixture still links without changing the saved notebook", () => {
  const book = structuredClone(plain);
  const {checked} = review(book);
  assert.deepEqual(book, plain);
  assert.equal(checked.length, 1);
  assert.equal(checked[0].matrixCell, 1);
  assert.equal(checked[0].reportCell, 2);
  assert.equal(checked[0].conflict, false);
});

// Both matrices have the same size and supports. Only the first agrees with
// the saved report. Neither agreement nor disagreement establishes provenance.
function scenario(name, build, pair) {
  test("cross-cell evidence / " + name, () => {
    for (const conflict of [false, true]) {
      const m = code(matrix.source, conflict ? stdout("[[7 3]\n [2 3]]\n") : matrix.outputs[0]);
      const r = code(report.source, report.outputs[0]);
      const result = review(notebook(build(m, r, conflict)));
      const variant = conflict ? "conflicting scores" : "matching scores";
      assert.ok(result.matrices.length && result.reports.length, "missing saved tables for " + variant);
      const links = result.checked.map(({matrixCell, reportCell, conflict}) =>
        ({matrixCell, reportCell, conflict}));
      assert.deepEqual(links, pair ? [{matrixCell: pair[0], reportCell: pair[1], conflict}] : [], variant);
    }
  });
}

scenario("markdown", (m, r) => [m, heading, r], [1, 3]);
scenario("reverse order across a scalar log", (m, r) => [r, log, m], [3, 1]);
scenario("markdown and a scalar log", (m, r) => [m, heading, log, r], [1, 4]);
scenario("display names", m => [m, metric("y_test, pred, target_names=['0', '1']")], [1, 2]);
scenario("explicit precision", m => [m, metric("y_test, pred, digits=2")], [1, 2]);

for (const [name, source, ...outputs] of [
  ["reassigned predictions", "pred = model.predict(X_test)"],
  ["in-place change", "pred[:] = pred_b"],
  ["changed truth", "y_test, y_valid = y_valid, y_test"],
  ["indirect mutation", "postprocess(pred, inplace=True)"],
  ["assignment in a log", "print('score', (pred := next_run()))", stdout("score 0.8\n")],
  ["log with a method call", "print('score', model.evaluate())", stdout("score 0.8\n")],
  ["log with a second statement", log.source + "; pred = pred_b", ...log.outputs],
  ["assignment in a source fragment", [log.source + "\n", "pr", "ed = pred_b"], ...log.outputs],
  ["assignment after a bare carriage return", log.source + "\rpred = pred_b", ...log.outputs],
  ["different split announced", "print('Validation fold 2')", stdout("Validation fold 2\n")],
  ["log interrupted by a warning", log.source, ...log.outputs,
    {output_type: "stream", name: "stderr", text: "RuntimeWarning: invalid value\n"}],
  ["log with an error", log.source, ...log.outputs,
    {output_type: "error", ename: "ValueError", evalue: "aborted", traceback: []}],
  ["log with a saved table", log.source, ...log.outputs, report.outputs[0]]
]) scenario(name, (m, r) => [m, code(source, ...outputs), r]);

for (const [name, args] of [
  ["different prediction run", "y_test, pred_2"],
  ["different truth split", "y_valid, pred"],
  ["reversed argument roles", "pred, y_test"],
  ["indexed predictions", "y_test, pred[mask]"],
  ["new predictions", "y_test, model.predict(X_test)"],
  ["selected labels", "y_test, pred, labels=[0, 1]"],
  ["weighted rows", "y_test, pred, sample_weight=w"],
  ["expanded options", "y_test, pred, **settings"],
  ["dynamic target names", "y_test, pred, target_names=get_names()"],
  ["digits disagree with saved precision", "y_test, pred, digits=4"]
]) scenario(name, m => [m, heading, metric(args)]);

scenario("skipped execution across markdown", (m, r) => [m, heading, {...r, execution_count: 3}]);
scenario("re-run log", (m, r) => [m, {...log, execution_count: 4}, r]);
scenario("unknown log execution", (m, r) => [m, {...log, execution_count: null}, r]);
scenario("call in a multiline example", (m, r) =>
  [m, heading, {...r, source: 'example = """\n' + r.source + '\n"""\nprint(saved_report)'}]);
scenario("substituted input inside the report cell", (m, r) =>
  [m, heading, {...r, source: "pred = pred_b\n" + r.source}]);
// Even when just the last matrix agrees, the two runs are ambiguous.
scenario("two matrices for one report", (m, r) =>
  [m, heading, r, log, code(matrix.source, matrix.outputs[0])]);
scenario("two reports for one matrix", (m, r) => [r, log, m, heading, r]);

// A bare expression and a print produce different saved output types.
const scoreCall = "accuracy_score(y_test, pred)";
const resultAt = (text, execution_count = 2) => ({
  output_type: "execute_result", execution_count, metadata: {}, data: {"text/plain": text}
});
scenario("bare accuracy with its result", (m, r) => [m, code(scoreCall, resultAt("0.8")), r], [1, 3]);
scenario("bare accuracy with only stdout", (m, r) => [m, code(scoreCall, stdout("0.8\n")), r]);
scenario("result from an earlier execution", (m, r) => [m, code(scoreCall, resultAt("0.8", 1)), r]);
scenario("printed score saved as a result", (m, r) => [m, code(log.source, resultAt("score 0.8")), r]);
scenario("missing separator after score label", (m, r) => [m, code(log.source, stdout("score007\n")), r]);
scenario("wrong table announced", (m, r) =>
  [m, code("print('Confusion matrix')", stdout("Confusion matrix\n")), r]);

// A generic heading can describe the same evaluation. A named experiment
// or split can introduce a different run even when variable names recur.
scenario("blank markdown", (m, r) => [m, {...heading, source: " \n"}, r], [1, 3]);
scenario("report heading", (m, r) => [m, {...heading, source: "## Classification report"}, r], [1, 3]);
for (const source of ["## Model B", "### Validation split", "## Fold 2", "## Model B — validation fold 2"]) {
  scenario("possible run change " + source, (m, r) => [m, {...heading, source}, r]);
}

// The old two-name parser must not revive a link rejected by the source checks.
scenario("prediction name rebound by an import", (m, r) => [
  {...m, source: "print(confusion_matrix(y_test, accuracy_score))"},
  code("from sklearn.metrics import accuracy_score\n" + log.source, ...log.outputs),
  {...r, source: "print(classification_report(y_test, accuracy_score))"}
]);
scenario("truth also used as predictions", m => [
  {...m, source: "print(confusion_matrix(y_test, y_test))"}, metric("y_test, y_test")
]);
scenario("keywords in prediction preparation", (m, r) =>
  [{...m, source: "pred = for.predict(in)\n" + m.source}, r]);
scenario("keyword as a class name source", m => [m, metric("y_test, pred, target_names=class.classes_")]);
scenario("nonbreaking space as Python syntax", m => [m, metric("y_test,\u00a0pred")]);

test("neither null nor omitted execution counts establish the order of adjacent cells", () => {
  const book = structuredClone(plain);
  book.cells[0].execution_count = book.cells[1].execution_count = null;
  assert.deepEqual(review(book).checked, []);
  delete book.cells[0].execution_count;
  assert.deepEqual(review(book).checked, []);
  delete book.cells[1].execution_count;
  assert.deepEqual(review(book).checked, []);
});

const bareMatrix = "confusion_matrix(y_test, pred)";
const arrayResult = (conflict, count = 1) => resultAt(conflict
  ? "array([[7, 3],\n       [2, 3]])"
  : "array([[8, 2],\n       [1, 4]])", count);
scenario("bare matrix with its result", (_, r, bad) =>
  [code(bareMatrix, arrayResult(bad)), r], [1, 2]);
scenario("bare matrix after a report and heading", (_, r, bad) =>
  [r, heading, code(bareMatrix, arrayResult(bad, 2))], [3, 1]);
scenario("bare matrix with mixed MIME", (_, r, bad) => {
  const out = arrayResult(bad);
  out.data["text/html"] = "<table></table>";
  return [code(bareMatrix, out), r];
});
scenario("printed matrix with an expression result", (m, r, bad) =>
  [code(m.source, arrayResult(bad)), r]);
scenario("bare matrix with stale result count", (_, r, bad) =>
  [code(bareMatrix, arrayResult(bad, 9)), r]);
scenario("bare matrix with only stdout", (m, r) => [{...m, source: bareMatrix}, r]);

// The evidence belongs to the two print cells, not the assignment cell.
const definitions = "cm = confusion_matrix(y_test, pred)\ncr = classification_report(y_test, pred)";
const showMatrix = m => ({...m, source: "print(cm)"});
const showReport = r => ({...r, source: "print(cr)"});
scenario("tables assigned together then printed", (m, r) =>
  [code(definitions), showMatrix(m), showReport(r)], [2, 3]);
scenario("import and assignments then reversed prints", (m, r) => [
  code("from sklearn.metrics import confusion_matrix, classification_report\n" + definitions),
  showReport(r), showMatrix(m)
], [3, 2]);
scenario("assignments re-executed after prints", (m, r) =>
  [{...code(definitions), execution_count: 4}, showMatrix(m), showReport(r)]);
scenario("gap between prints of assigned tables", (m, r) =>
  [code(definitions), showMatrix(m), {...showReport(r), execution_count: 4}]);
scenario("assigned matrix overwritten", (m, r) =>
  [code(definitions + "\ncm = other_cm"), showMatrix(m), showReport(r)]);
scenario("unrelated code before second print", (m, r) =>
  [code(definitions), showMatrix(m), code("evaluate()"), showReport(r)]);
scenario("assignments use different predictions", (m, r) =>
  [code(definitions.replace("classification_report(y_test, pred)", "classification_report(y_test, pred_b)")),
    showMatrix(m), showReport(r)]);
scenario("another saved report printed", (m, r) =>
  [code(definitions), showMatrix(m), {...r, source: "print(previous_report)"}]);

scenario("qualified metric calls", (m,r) => [
  {...m, source:"print(metrics.confusion_matrix(y_test, pred))"},
  {...r, source:"print(metrics.classification_report(y_test, pred))"}
], [1,2]);
scenario("inconsistent metric namespaces", (m,r) => [
  {...m, source:"print(other.confusion_matrix(y_test, pred))"}, r
]);
scenario("different qualified sources", (m,r) => [
  {...m, source:"print(skmetrics.confusion_matrix(y_test, pred))"}, r
]);
const prepare="model = SVC(kernel='linear', random_state=42)\nmodel.fit(x, y)\npred = model.predict(x_test)\n";
scenario("trained before both outputs", (m,r) => [{...m, source:prepare+m.source}, r], [1,2]);
scenario("trained between outputs", (m,r) => [m, {...r, source:prepare+r.source}]);
scenario("callback in constructor", (m,r) => [
  {...m, source:prepare.replace("42", "retrain()")+m.source}, r
]);
test("the stored result link also identifies the cell containing the calls", () => {
  const b=notebook([code(definitions), code("print(cm)",matrix.outputs[0]), code("print(cr)",report.outputs[0])]);
  assert.deepEqual(review(b).checked[0].link.producer,{cell:1,run:1});
});

const matrixImport = "from sklearn.metrics import confusion_matrix";
const numbered = {...heading, source: "# 6. Classification Report"};
scenario("only an import and a numbered heading", (m, r) =>
  [m, code(matrixImport), numbered, r], [1, 4]);
scenario("import and display a bare matrix", (_, r, bad) =>
  [code(matrixImport + "\n" + bareMatrix, arrayResult(bad)), r], [1, 2]);

const savedMatrix = (model, count, bad, name = "cm_" + model.toLowerCase()) =>
  code(`${name} = confusion_matrix(y_test, pred_${model})\n${name}`, arrayResult(bad, count));
const savedReport = (model, name = "r" + model.toLowerCase()) =>
  code(`${name} = classification_report(y_test, pred_${model})\nprint(${name})`, report.outputs[0]);

// Identical reports give no evidence about which matrix goes with which run.
for (const order of ["AB", "BA"]) test("interleaved predictions with reports in order " + order, () => {
  for (const bad of [false, true]) {
    const book = notebook([savedMatrix("A", 1, false), savedMatrix("B", 2, bad),
      savedReport(order[0]), savedReport(order[1])]);
    const pairs = review(book).checked.map(p => [p.matrixCell, p.reportCell, p.conflict]);
    assert.deepEqual(pairs.sort((a, b) => a[0] - b[0]), [
      [1, 3 + order.indexOf("A"), false], [2, 3 + order.indexOf("B"), bad]
    ]);
  }
});

for (const [name, middle] of [
  ["result overwrites earlier predictions", savedMatrix("B", 2, false, "pred_A")],
  ["predictions reassigned between saved results", code("pred_A = model.predict(X)")],
  ["unrecognised code between saved results", code("evaluate()")],
  ["two matrices for the same predictions", savedMatrix("A", 2, false, "another_cm")]
]) scenario(name, (_, r, bad) => [savedMatrix("A", 1, bad), middle, savedReport("A")]);
scenario("saved array missing its own execution count", (_, r, bad) => {
  const m = savedMatrix("A", 1, bad);
  delete m.outputs[0].execution_count;
  return [m, savedReport("A")];
});
