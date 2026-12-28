import test from "node:test";
import assert from "node:assert/strict";
import {describe,metricImport} from "../deerflow_extension_notebook_preview/static/dist/links.mjs";
import {review} from "../deerflow_extension_notebook_preview/static/dist/single.mjs";
import {cases} from "./printed-controls.mjs";

const controls=cases().filter(x=>["plain","wrong-accuracy"].includes(x.id));
const moduleLine="from sklearn import metrics";
const predict="pred = model.predict(features)";
const matrix="print(metrics.confusion_matrix(y_test, pred))";
const report="print(metrics.classification_report(y_test, pred))";
const alias="truth = y_test\nr = classification_report(truth, pred)\nprint(r)";
const heading={cell_type:"markdown",source:"#### Print and plot the confusion matrix"};
const code=(source,cell)=>({cell_type:"code",source,outputs:cell?.outputs??[]});
function check(...cells){
  let run=0;
  return review({...controls[0].book,cells:cells.map(c=>c.cell_type==="code" ?
    {...c,execution_count:++run} : c)}).checked;
}

test("a local sklearn module import stays tied to one qualified output",()=>{
  assert.equal(metricImport(moduleLine),false);
  for(const {book,expect} of controls){
    const [m,r]=book.cells;
    for(const lines of [[moduleLine,matrix],[predict,moduleLine,matrix],[moduleLine,predict,matrix]]){
      const checked=check(code(lines.join("\n"),m),code(report,r));
      assert.deepEqual(checked.map(p=>[p.matrixCell,p.reportCell,p.conflict]),[[1,2,expect==="conflict"]]);
    }
    const first=code(moduleLine+"\n"+report,r);
    const last=code("cm = metrics.confusion_matrix(y_test, pred)\nprint(cm)",m);
    assert.deepEqual(check(first,heading,last).map(p=>[p.matrixCell,p.reportCell,p.conflict]),[[3,1,expect==="conflict"]]);
    assert.deepEqual(check(first,last,last),[]);
    assert.deepEqual(check(first,first,last),[]);
    assert.deepEqual(check(first,{...heading,source:heading.source+" for a new split"},last),[]);
  }
});

test("late imports, rebindings, other predictions and unqualified calls are barriers",()=>{
  const [m,r]=controls[0].book.cells;
  const src=[predict,moduleLine,matrix].join("\n");
  for(const bad of [
    [predict,matrix,moduleLine].join("\n"),src.replace("import metrics","import metrics as other"),
    src.replace(moduleLine,moduleLine+"\n"+moduleLine),src.replace(moduleLine,moduleLine+"\nmetrics = other"),
    src.replace("features","y_test"),src.replace("model","y_test"),src.replace("model","metrics"),
    src.replace("pred =","other ="),src.replace("metrics.",""),src.replace("metrics.","skmetrics."),
    src.replace("y_test, pred","pred, y_test"),src.replace("features","load()"),src+"\ntrain()"
  ])assert.deepEqual(check(code(bad,m),code(report,r)),[],bad);
  assert.deepEqual(check(code(matrix,m),code(moduleLine),code(report,r)),[]);
  assert.deepEqual(check(code(matrix,m),code(moduleLine+"\n"+report,r)),[]);
  assert.deepEqual(check(code(report,r),code(src,m)),[]);
  assert.deepEqual(check(code("features = confusion_matrix(y, other)"),code(src,m),code(report,r)),[]);
  const plan=describe(src,[{matrix:[[1,0],[0,1]],raw:"[[1 0]\n [0 1]]"}]);
  assert.deepEqual(plan.reads,["y_test","model","features"]);
  assert.ok(plan.prepared && plan.writes.includes("metrics") && plan.writes.includes("pred"));
});

test("a fresh truth alias is written once and both endpoints keep its exact name",()=>{
  const [m,r]=controls[0].book.cells;
  const last=code("confusion_matrix(truth, pred)",{outputs:[{output_type:"execute_result",
    execution_count:2,data:{"text/plain":"array([[8, 2], [1, 4]])"}}]});
  const [pair]=check(code(alias,r),last);
  assert.deepEqual([pair.link.actual,pair.link.predicted],["truth","pred"]);
  const plan=describe(alias,[{rows:[],raw:"report"}]);
  assert.deepEqual(plan.reads,["y_test","pred"]);
  assert.ok(plan.prepared && plan.writes.includes("truth"));
  assert.deepEqual(check(code(alias,r),m),[]);
  const prior=code("print(confusion_matrix(truth, pred))",m);
  assert.deepEqual(check(prior,code(alias,r)),[]);
  assert.deepEqual(check(code("y_test = accuracy_score(y, other)"),code(alias,r),prior),[]);
  assert.deepEqual(review({...controls[0].book,cells:[{...code(alias,r),execution_count:8},
    {...prior,execution_count:10}]}).checked,[]);
  for(const bad of [
    alias.replace("y_test","pred"),alias.replace("y_test","truth"),alias.replace("y_test","r"),
    alias.replace("y_test","metrics"),alias.replace("y_test","y_test[0]"),alias.replace("y_test","get_labels()"),
    alias.replace("truth =","other ="),alias.replace("truth, pred","pred, truth"),
    alias.replace("print(r)","print(old)"),alias.replace("r =","pred =").replace("print(r)","print(pred)"),
    "truth = other\n"+alias,alias+"\npred=other"
  ])assert.deepEqual(check(code(bad,r),last),[],bad);
});
