import {test} from "node:test";
import assert from "node:assert/strict";
import {checkHeatmap} from "../deerflow_extension_notebook_preview/static/dist/heatmap.mjs";
import {review} from "../deerflow_extension_notebook_preview/static/dist/single.mjs";
import {cases} from "./printed-controls.mjs";

// Synthetic saved text only. The PNG is an opaque signature stub.
const base=cases().find(row=>row.id==="plain").book;
const [matrix,report]=base.cells;
const code=(source,...outputs)=>({cell_type:"code",metadata:{},source,outputs});
const markdown=source=>({cell_type:"markdown",metadata:{},source});
const stdout=text=>({output_type:"stream",name:"stdout",text});
function example() {
  const cells=[
    {...matrix,source:["table = confusion_matrix(y_test, pred)\n","print(table)"]},
    code("plt.figure(figsize=(5, 4))\n"+
      "sns.heatmap(table, annot=True, fmt='d', cmap='Reds', xticklabels=['Predicted Negative', 'Predicted Positive'], "+
      "yticklabels=['Actual Negative', 'Actual Positive'])\n"+
      "plt.xlabel('Predicted')\nplt.ylabel('Actual')\nplt.title('Confusion Matrix')\nplt.show()",
      {output_type:"display_data",metadata:{},data:{"image/png":"iVBORw0KGgoAAAAA","text/plain":["<Figure size 500x400 with 2 Axes>"]}}),
    markdown("## Unpack the confusion matrix into TN, FP, FN, TP"),
    markdown("ravel() flattens the confusion matrix into a one-dimensional array."),
    code("tn, fp, fn, tp = table.ravel()"),
    code('print(f"True Positives (TP): {tp}")\nprint(f"False Positives (FP): {fp}")\n'+
      'print(f"False Negatives (FN): {fn}")\nprint(f"True Negatives (TN): {tn}")',
      stdout(["True Positives (TP): 4\n","False Positives (FP): 2\n"]),
      stdout("False Negatives (FN): 1\nTrue Negatives (TN): 8\n")),
    markdown("# Compute performance metrics"),
    code("acc = accuracy_score(y_test, pred)\np = precision_score(y_test, pred)\n"+
      "r = recall_score(y_test, pred)\nf = f1_score(y_test, pred)"),
    code('print("Accuracy:", acc)\nprint("Precision:", p)\nprint("Recall:", r)\nprint("F1 Score:", f)',
      stdout("Accuracy: 0.8\nPrecision: 0.6666666666666666\nRecall: 0.8\nF1 Score: 0.7272727272727273\n")),
    report
  ];
  let run=0;
  return cells.map((c,i)=>({...c,id:"lesson-"+i,...(c.cell_type==="code" ? {execution_count:++run} : {})}));
}
const check=(cells,counts=[[8,2],[1,4]])=>checkHeatmap(cells,1,cells.length,
  {cell:1,n:2,matrix:counts},{cell:cells.length,rows:[{label:"0"},{label:"1"}]},"y_test,pred");

test("the full review requires an ordered lesson and keeps both tables when a count is missing",()=>{
  const cells=example();
  const {checked}=review({...base,cells});
  assert.deepEqual(checked.map(p=>[p.matrixCell,p.reportCell,p.link.lesson,p.conflict]),[[1,10,"heatmap",false]]);
  cells[4].execution_count=null;
  const stale=review({...base,cells});
  assert.deepEqual(stale.checked,[]);
  assert.deepEqual([stale.matrices.length,stale.reports.length],[1,1]);
});

test("binary lesson matches the two exact F1 computations and rejects a different last digit",()=>{
  const cells=example();
  assert.equal(check(cells),true);
  const out=cells[8].outputs[0];
  out.text=out.text.replace("7273","7272");
  assert.equal(check(cells),true);
  out.text=out.text.replace("7272\n","7271\n");
  assert.equal(check(cells),false);
});

test("decimal rounding needs an explicit format and follows Python's nearest-even tie rule",()=>{
  const cells=example(), output=cells[8].outputs[0];
  output.text=output.text.replace("0.6666666666666666","0.67");
  assert.equal(check(cells),false);
  cells[8].source=cells[8].source.replace('print("Precision:", p)','print(f"Precision: {p:.2f}")')
    .replace("acc)","round(acc, 2))");
  assert.equal(check(cells),true);
  const counts=[[3,7],[1,1]];
  cells[0].outputs=[stdout("[[3 7]\n [1 1]]\n")];
  cells[5].outputs=[stdout("True Positives (TP): 1\nFalse Positives (FP): 7\nFalse Negatives (FN): 1\nTrue Negatives (TN): 3\n")];
  output.text="Accuracy: 0.33\nPrecision: 0.12\nRecall: 0.5\nF1 Score: 0.2\n";
  assert.equal(check(cells,counts),true);
  output.text=output.text.replace("0.12","0.13");
  assert.equal(check(cells,counts),false);
});

test("every printed count and score must agree with the original matrix",()=>{
  for(const [index,name] of [[5,"True Positives (TP)"],[5,"False Positives (FP)"],[5,"True Negatives (TN)"],
    [5,"False Negatives (FN)"],[8,"Accuracy"],[8,"Precision"],[8,"Recall"],[8,"F1 Score"]]) {
    const cells=example();
    const text=cells[index].outputs.flatMap(out=>out.text).join("");
    cells[index].outputs=[stdout(text.replace(name+": ",name+": 9"))];
    assert.equal(check(cells),false,name);
  }
});

test("different inputs, matrix aliases, unrecognized steps and unsafe displays break the lesson",()=>{
  for(const [i,before,after] of [
    [0,"y_test, pred","pred, y_test"],[1,"heatmap(table","heatmap(other"],[1,"Predicted Negative","Predicted Positive"],
    [1,"plt.show()","pred = old\nplt.show()"],[1,"'Reds'","select_map()"],[2,"TP","FP"],
    [3,"array.","array.\n## New model"],[4,"table.","other."],[4,"fp, fn","fn, fp"],[4,"ravel()","ravel('F')"],
    [5,"{tp}","{fp}"],[5,"{tn}","{mutate(tn)}"],[6,"metrics","metrics for fold 2"],
    [7,"p =","pred ="],[7,"r =","table ="],[7,"recall_score(y_test, pred)","recall_score(y_test, other)"],
    [8,"acc)","r)"],[8,"print","evaluate()\nprint"]
  ]) {
    const cells=example();
    cells[i].source=[cells[i].source].flat().join("").replace(before,after);
    assert.equal(check(cells),false,after);
  }
  for(const change of [
    cells=>cells[1].outputs[0].data["text/html"]="<b>extra</b>",
    cells=>cells[1].outputs[0].data["image/png"]="not a PNG",
    cells=>cells[2].execution_count=2,
    cells=>cells[4].outputs.push(stdout("extra")),
    cells=>cells[5].outputs.push({...stdout("warning"),name:"stderr"}),
    cells=>cells[8].outputs.push(stdout("Accuracy: 0.8\n")),
    cells=>cells.splice(1,1), cells=>cells.splice(5,1), cells=>cells.splice(8,1)
  ]) {
    const cells=example();
    change(cells);
    assert.equal(check(cells),false,change.toString());
  }
});
