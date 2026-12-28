// Synthetic nbformat 4 data only. No imports from the parser under test.
// Each expectation is fixed by construction. "partial" is a valid legacy
// report with recall/support but no printed accuracy.
const sum = a => a.reduce((x, y) => x + y, 0);
const sequence = (n, fn) => Array.from({length: n}, (_, i) => fn(i));
const ring = (hits, support = 10) => hits.map((h, i) => {
  const n = Array.isArray(support) ? support[i] : support;
  return sequence(hits.length, j => i === j ? h : j === (i + 1) % hits.length ? n - h : 0);
});

function matrixText(m, wrap = 0) {
  const width = String(Math.max(...m.flat())).length;
  return "[" + m.map(row => "[" + row.map((n, i) =>
    (!i ? "" : wrap && i % wrap === 0 ? "\n  " : " ") + String(n).padStart(width)
  ).join("") + "]").join("\n ") + "]\n";
}

// Generate all fields from an integer confusion matrix, including averages
// from unrounded scores. Order applies to display only.
function reportText(m, {digits = 2, labels, order, legacy = false} = {}) {
  labels ??= sequence(m.length, String);
  order ??= sequence(m.length, i => i);
  const width = Math.max(12, ...labels.map(s => [...s].length));
  const title = s => " ".repeat(width - [...s].length) + s + " ";
  const field = s => " " + s.padStart(9);
  const metric = x => field(x.toFixed(digits));
  const support = m.map(sum), total = sum(support);
  const scores = m.map((row, i) => {
    const tp = row[i], n = support[i], predicted = sum(m.map(r => r[i]));
    return [predicted ? tp / predicted : 0, tp / n, 2 * tp / (predicted + n)];
  });
  const accuracy = sum(m.map((r, i) => r[i])) / total;
  const mean = weighted => sequence(3, j =>
    sum(scores.map((r, i) => r[j] * (weighted ? support[i] : 1))) / (weighted ? total : m.length));
  const row = (label, values, n) => title(label) + values.map(metric).join("") + field(String(n));
  const lines = [
    title("") + ["precision", "recall", "f1-score", "support"].map(field).join(""), "",
    ...order.map(i => row(labels[i], scores[i], support[i])), ""
  ];
  if (legacy) lines.push(row("avg / total", mean(true), total));
  else lines.push(title("accuracy") + field("") + field("") + metric(accuracy) + field(String(total)),
    row("macro avg", mean(false), total), row("weighted avg", mean(true), total));
  return lines.join("\n") + "\n\n";
}

const matrixCall = "print(confusion_matrix(y_test, pred))";
const reportCall = "print(classification_report(y_test, pred))";
const stream = text => ({output_type: "stream", name: "stdout", text});
const code = (source, ...outputs) => ({
  cell_type: "code", metadata: {}, source,
  outputs: outputs.map(out => typeof out === "string" || Array.isArray(out) ? stream(out) : out)
});
const matrixCell = text => code(matrixCall, text);
const reportCell = text => code(reportCall, text);

export function cases() {
  const rows = [];
  function add(id, expect, ...cells) {
    const book = {nbformat: 4, nbformat_minor: 5, metadata: {
      kernelspec: {name: "python3", display_name: "Python 3", language: "python"}
    }, cells: cells.map((cell, i) => ({id: "test-" + i,
      ...(cell.cell_type === "code" ? {execution_count: i + 1} : {}), ...cell}))};
    rows.push({id, book: structuredClone(book), expect});
  }
  function pair(id, expect, matrix, reference = matrix, options = {}) {
    const a = matrixCell(matrixText(matrix, options.wrap)), b = reportCell(reportText(reference, options));
    add(id, expect, ...(options.reverse ? [b, a] : [a, b]));
  }
  const good = [[8, 2], [1, 4]], bad = [[7, 3], [2, 3]];
  const m = matrixText(good), r = reportText(good), wrong = matrixText(bad);
  const M = matrixCell(m), R = reportCell(r);
  pair("plain", "match", good);
  pair("plain-reverse", "match", good, good, {reverse: true});
  pair("wrong-accuracy", "conflict", bad, good);
  pair("wrong-accuracy-reverse", "conflict", bad, good, {reverse: true});
  pair("permuted-classes", "match", good, good, {order: [1, 0]});
  pair("same-total-different-support", "conflict", [[6, 2], [1, 6]], good);
  pair("different-total-same-rates", "conflict", [[16, 4], [2, 8]], good);
  pair("same-accuracy-recall-conflict", "conflict", [[9, 1], [2, 3]], good);
  pair("only-precision-changed", "match",
    [[8, 2, 0], [1, 9, 0], [0, 3, 7]], [[8, 0, 2], [0, 9, 1], [3, 0, 7]]);
  // Both have 27 hits out of 60 and the same two multisets of support and
  // recall. No permutation preserves their association.
  pair("support-recall-coupling", "conflict",
    ring([5, 16, 6], [10, 20, 30]), ring([8, 4, 15], [10, 20, 30]));
  // Every row has some candidate. There are not enough distinct candidates.
  pair("multiplicity", "conflict", ring([7, 7, 8, 9, 9]), ring([7, 8, 8, 8, 9]));
  pair("repeated-support-permuted", "match", ring([9, 5, 8, 7]), undefined, {order: [3, 0, 2, 1]});
  pair("zero-hits", "match", [[0, 3], [4, 0]]);
  pair("perfect", "match", [[2, 0], [0, 3]]);
  pair("singleton-minority", "conflict", [[99, 0], [1, 0]], [[98, 1], [0, 1]]);

  // Do not infer the original integer hits by multiplying a printed score.
  const middle = ring([160, 160], 200);
  for (const [hits, expect] of [[158, "conflict"], [159, "match"], [161, "match"], [162, "conflict"]])
    pair("rounding-" + hits, expect, ring([hits, hits], 200), middle);
  // 161/200 fits both 0.80 and 0.81. 160/200 fits only 0.80.
  pair("greedy-trap", "match", ring([161, 160], 200), ring([160, 161], 200));
  pair("accuracy-only", "conflict", ring([161, 163], 200), ring([160, 161], 200));
  pair("masked-two-places", "match", ring([319, 321], 400), ring([320, 320], 400));
  pair("visible-four-places", "conflict", ring([319, 321], 400), ring([320, 320], 400), {digits: 4});
  pair("six-places", "match", good, good, {digits: 6});
  pair("one-place", "match", ring([81, 79], 100), ring([80, 80], 100), {digits: 1});
  const many = sequence(40, () => 8);
  pair("forty-classes", "match", ring(many));
  pair("forty-wrapped", "match", ring(many), undefined, {wrap: 20});
  pair("forty-last-two-differ", "conflict", ring([...many.slice(2), 7, 9]), ring(many), {wrap: 20});

  for (const [id, labels] of [
    ["unicode", ["Класс один", "候補 二"]], ["status-like", ["conflict", "no-auto"]],
    ["object-keys", ["__proto__", "constructor"]], ["numeric-labels", ["0.80", "10"]],
    ["similar-to-summary", ["accuracy score", "weighted average"]]
  ]) pair(id, "match", good, good, {labels});
  pair("legacy-no-implicit-accuracy", "partial", good, good, {legacy: true});

  // Positive controls for the transport and the source of the two prints.
  add("comments-crlf", "match",
    code(["# matrix\r\n", "print ( confusion_matrix ( truth , estimate ) ) # note"], m.replaceAll("\n", "\r\n")),
    code("print(classification_report(truth,estimate))", r.replaceAll("\n", "\r\n")));
  add("text-array", "match", matrixCell([m.slice(0, 3), m.slice(3)]), reportCell([r.slice(0, 8), r.slice(8)]));
  add("split-stdout", "match", code(matrixCall, m.slice(0, 4), m.slice(4)),
    code(reportCall, r.slice(0, 11), r.slice(11, 48), r.slice(48)));
  const calls = matrixCall + "\n" + reportCall;
  add("two-calls", "match", code(calls, m + r));
  add("two-calls-reverse", "conflict", code(reportCall + "\n" + matrixCall, r, wrong));
  add("two-calls-split", "match", code(calls, m + r.slice(0, 12), r.slice(12)));

  // Valid saved numbers without a safe association must not trigger warnings.
  add("saved-no-counters", "no-auto", {...M, execution_count: null}, {...R, execution_count: null});
  for (const [id, src] of [
    ["different-name", reportCall.replace("pred", "pred2")],
    ["reversed-arguments", reportCall.replace("y_test, pred", "pred, y_test")],
    ["keyword-for-name", reportCall.replace("pred", "class")],
    ["attribute", reportCall.replace("pred", "model.pred")],
    ["index", reportCall.replace("pred", "pred[0]")],
    ["expression", reportCall.replace("pred", "predict()")],
    ["subset", reportCall.replace("pred", "pred, labels=[0, 1]")],
    ["assignment", "pred = other\n" + reportCall],
    ["semicolon", reportCall + "; other()"],
    ["comment", "# " + reportCall],
    ["quoted-call", "'" + reportCall + "'"],
    ["magic", "%%capture\n" + reportCall],
    ["unreachable", "if False:\n    " + reportCall],
    ["indented", "  " + reportCall],
    ["invisible-source", reportCall.replace("pred", "pre\u200bd")],
    ["duplicate-call", reportCall + "\n" + reportCall]
  ]) add("source-" + id, "no-auto", matrixCell(wrong), code(src, r));
  add("overlap", "no-auto", matrixCell(wrong), R, M);
  add("overlap-reverse", "no-auto", R, matrixCell(wrong), R);
  add("intervening-code", "no-auto", matrixCell(wrong), code("pred = new_predictions"), R);
  add("wrong-output-order", "no-auto", code(calls, r + wrong));
  add("extra-printed-text", "no-auto", matrixCell(wrong), reportCell("older run\n" + r));
  add("two-reports", "no-auto", matrixCell(wrong), reportCell(r + r));
  add("mixed-streams", "no-auto", matrixCell(wrong), code(reportCall, {...stream("warning\n"), name: "stderr"}, r));
  add("partial-execution", "no-auto", matrixCell(wrong), code(reportCall, r,
    {output_type: "error", ename: "ValueError", evalue: "aborted", traceback: []}));

  // Missing, incomplete or corrupt records cannot establish a comparison.
  add("only-report", "no-comparison", R);
  add("only-matrix", "no-comparison", M);
  add("unexecuted", "no-comparison", M, {...code(reportCall), execution_count: null});
  add("stderr-only", "no-comparison", M, code(reportCall, {...stream(r), name: "stderr"}));
  for (const [id, invalid] of [
    ["negative", "[[8 -2]\n [1 4]]"], ["fractional", "[[8 2.5]\n [1 4]]"],
    ["exponent", "[[8 2e0]\n [1 4]]"], ["zero-total", "[[0 0]\n [0 0]]"],
    ["ragged", "[[8 2]\n [1]]"], ["rectangular", "[[8 2 0]\n [1 4 0]]"],
    ["ellipses", "[[8 ... 2]\n [1 ... 4]]"], ["huge", "[[9007199254740993 2]\n [1 4]]"],
    ["truncated", m.trimEnd().slice(0, -1)], ["one-class", "[[15]]"]
  ]) add("matrix-" + id, "no-comparison", matrixCell(invalid), R);

  for (const [id, labels] of [
    ["duplicate", ["A", "A"]], ["nfc-duplicate", ["é", "e\u0301"]],
    ["invisible", ["normal", "nor\u200bmal"]], ["bidi", ["one", "two\u202e"]],
    ["reserved", ["accuracy", "other"]], ["reserved-avg", ["weighted avg", "A"]]
  ]) pair("label-" + id, "no-comparison", good, good, {labels});
  const replaceLine = (index, fn) => r.split("\n").map((line, i) => i === index ? fn(line) : line).join("\n");
  for (const [id, invalid] of [
    ["missing-weighted", r.slice(0, r.indexOf("weighted avg"))],
    ["no-accuracy", r.replace(/^ +accuracy.*\n/m, "")],
    ["different-precision", replaceLine(2, line => line.replace("0.80", "0.800"))],
    ["noninteger-support", replaceLine(2, line => line.replace(/10$/, "10.5"))],
    ["wrong-total", replaceLine(5, line => line.replace(/15$/, "14"))],
    ["negative-precision", replaceLine(2, line => line.replace("0.89", "-0.89"))],
    ["impossible-f1", replaceLine(2, line => line.replace("0.84", "0.20"))],
    ["impossible-hits", r.replaceAll("0.80", "0.79")],
    ["weighted-recall", replaceLine(7, line => line.replace("0.80", "0.78"))],
    ["bad-macro", replaceLine(6, line => line.replace("0.80", "0.01"))]
  ]) add("report-" + id, "no-comparison", M, reportCell(invalid));
  return rows;
}
