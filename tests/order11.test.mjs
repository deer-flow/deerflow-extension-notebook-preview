import {test} from "node:test";
import assert from "node:assert/strict";
import {review, compare} from "../deerflow_extension_notebook_preview/static/dist/single.mjs";
import {cases} from "./printed-controls.mjs";

// Synthetic saved outputs. Agreement or disagreement must never supply a missing run number.
const controls = cases();
const fixture = id => structuredClone(controls.find(row => row.id === id).book);

function manual(book, conflict, reason, orderIssue) {
  const {checked, suggested, matrices, reports} = review(book);
  assert.deepEqual(checked, [], reason);
  assert.equal(suggested[0]?.orderIssue, orderIssue, reason);
  assert.equal(matrices.length, 1, reason);
  assert.equal(reports.length, 1, reason);
  assert.equal(compare(matrices[0], reports[0])?.conflict, conflict, reason);
}

test("adjacent tables with uncertain order remain selectable in either display order", () => {
  for (const id of ["plain", "plain-reverse", "wrong-accuracy", "wrong-accuracy-reverse"]) {
    const book = fixture(id);
    for (const [first, second, issue] of [
      [null, null, "missing"], [null, 2, "missing"], [1, null, "missing"],
      [2, 1, "gap"], [1, 1, "reused"], [1, 3, "gap"],
      [0, 1, "invalid"], [-2, -1, "invalid"], [1.5, 2.5, "invalid"],
      ["1", 2, "invalid"], [true, 2, "invalid"],
      [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER + 1, "invalid"]
    ]) {
      book.cells[0].execution_count = first;
      book.cells[1].execution_count = second;
      manual(book, id.startsWith("wrong"), JSON.stringify([id, first, second]), issue);
    }
  }
});

test("unknown order in one pair leaves an independent ordered pair intact", () => {
  const book = fixture("saved-no-counters");
  for (const cell of fixture("wrong-accuracy").cells) {
    book.cells.push({...cell, id: "later-" + cell.id, source: cell.source.replace("pred", "pred_b")});
  }
  const {checked, suggested} = review(book);
  assert.deepEqual(suggested.map(p => [p.matrixCell, p.reportCell, p.orderIssue]), [[1, 2, "missing"]]);
  assert.deepEqual(checked.map(p => [p.matrixCell, p.reportCell, p.conflict]), [[3, 4, true]]);
});

test("one cell still establishes local print order when its run number is unavailable", () => {
  for (const id of ["two-calls", "two-calls-reverse"]) {
    const book = fixture(id);
    for (const count of [null, undefined]) {
      if (count === undefined) delete book.cells[0].execution_count;
      else book.cells[0].execution_count = count;
      assert.deepEqual(review(book).checked.map(p => [p.link.via, p.conflict]),
        [["same", id === "two-calls-reverse"]]);
    }
  }
});

const code = source => ({cell_type: "code", source, outputs: [], metadata: {}});
const steps = [
  {cell_type: "markdown", source: "## Classification metrics", metadata: {}},
  code("from sklearn.metrics import accuracy_score"),
  code("score = accuracy_score(y_test, pred)"),
  {...code("print(score)"), outputs: [{output_type: "stream", name: "stdout", text: "0.8\n"}]}
];

// Count cell boundaries from the original calculation, including Markdown.
// The report is displayed before the matrix, which is read through an alias.
function delayed(id, distance) {
  const book = fixture(id);
  const [matrix, report] = book.cells;
  const cells = [
    code("cm = confusion_matrix(y_test, pred)"), code("saved_cm = cm"), report,
    ...Array.from({length: distance - 3}, (_, i) => steps[i % steps.length]),
    {...matrix, source: "print(saved_cm)"}
  ];
  let run = 40;
  book.cells = cells.map((cell, i) => ({...cell, id: "order-" + i,
    ...(cell.cell_type === "code" ? {execution_count: ++run} : {})}));
  return book;
}

for (const distance of [8, 12, 24]) test("ordered delayed display across " + distance + " boundaries", () => {
  for (const id of ["plain", "wrong-accuracy"]) {
    const book = delayed(id, distance);
    const conflict = id === "wrong-accuracy";
    const {checked} = review(book);
    assert.deepEqual(checked.map(p => [p.matrixCell, p.reportCell, p.conflict]), [[distance + 1, 3, conflict]]);
    const {link} = checked[0];
    assert.deepEqual(link.origins, [{cell: 1, run: 41}]);
    assert.equal(link.matrixRun, book.cells.at(-1).execution_count);
    assert.equal(link.reportRun, 43);
    // Alter only a read-only step. Both outputs and all execution counts stay intact.
    book.cells[4].source = "pred = next_predictions";
    manual(book, conflict, "predictions replaced");
  }
});

test("execution evidence covers the producer, alias, intervening code and both displays", () => {
  const book = delayed("wrong-accuracy", 24);
  for (const [i, cell] of book.cells.entries()) {
    if (cell.cell_type !== "code") continue;
    const copy = structuredClone(book);
    copy.cells[i].execution_count = null;
    manual(copy, true, "missing execution at cell " + (i + 1), "missing");
  }
  const gap = structuredClone(book);
  for (const cell of gap.cells.slice(12)) if (cell.cell_type === "code") cell.execution_count++;
  manual(gap, true, "increasing counts with a skipped execution", "gap");
  book.cells.push({...code("x = 0"), id: "later", execution_count: book.cells[4].execution_count});
  manual(book, true, "an intervening count reused beyond the display", "reused");
});
