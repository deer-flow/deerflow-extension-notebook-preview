import test from "node:test";
import assert from "node:assert/strict";
import {prepareMetrics,summaryMetrics,checkSummary} from "../deerflow_extension_notebook_preview/static/dist/precomputed.mjs";

const source=`a = metrics.accuracy_score(y, pred)
auc = metrics.roc_auc_score(y, probs[1])
m = metrics.confusion_matrix(y, pred)
report = metrics.classification_report(y, pred)
p = metrics.precision_score(y, pred, pos_label=1)
r = metrics.recall_score(y, pred, pos_label=1)
f = metrics.f1_score(y, pred, pos_label=1)`;
const display=`print("accuracy: ", a)
print("AUC: ", auc)
print("Precision: ", p)
print("Recall: ", r)
print("F1 Score: ", f)`;
const trace=["accuracy:  0.8125","AUC:  0.85","Precision:  0.8",
  "Recall:  0.6666666666666666","F1 Score:  0.7272727272727273"];
const matrix={n:2,matrix:[[9,1],[2,4]]};

test("the producer binds all seven names without overwriting an input or changing the positive class",()=>{
  const {defs,writes,scoreArgs,probabilities}=prepareMetrics(source);
  assert.deepEqual(writes,["a","auc","m","report","p","r","f"]);
  assert.equal(scoreArgs,"y,pred");
  assert.equal(probabilities,"probs");
  assert.equal(defs.get("m").matrix,true);
  assert.equal(defs.get("report").matrix,false);
  assert.equal(defs.get("m").from,defs.get("report").from);
  for(const [a,b] of [["pos_label=1","pos_label=0"],["probs[1]","probs[0]"],["probs","pred"],
    ["y, probs","train, probs"],["report(y, pred)","report(y, old)"],["p =","m ="],["m =","probs ="],
    ["a =","pred ="],["f1_score","recall_score"],["metrics.","other."],["r =","train()\nr ="]]){
    assert.equal(prepareMetrics(source.replace(a,b)),undefined);
  }
});

test("a summary must print each original statistic under its own caption",()=>{
  const {defs}=prepareMetrics(source),saved=name=>defs.get(name);
  for(const [a,b] of [["p)","r)"],["Recall","Precision"],["f)","old)"],["a)","a())"]])
    assert.equal(summaryMetrics(display.replace(a,b),trace,saved),undefined);
  for(const bad of ["AUC: 0.85","AUC:  1.01","AUC:  NaN","AUC:  0.850","Other:  0.85"])
    assert.equal(summaryMetrics(display,trace.with(1,bad),saved),undefined);
  const other=prepareMetrics(source).defs;
  assert.equal(summaryMetrics(display,trace,k=>k==="r"?other.get(k):saved(k)),undefined);
});

test("the shared owner and four recomputed scores are required, AUC remains unchecked",()=>{
  const from={cell:3,run:11},plan=prepareMetrics(source,from);
  const show=out=>summaryMetrics(display,out,k=>plan.defs.get(k));
  const {summary,scoreArgs}=show(trace);
  assert.equal(scoreArgs,"y,pred");
  assert.equal(summary.uncheckedAuc,true);
  assert.equal(checkSummary(summary,matrix,from),true);
  assert.equal(checkSummary(summary,matrix,{...from}),false);
  for(const counts of [[[9,1]],[[9,1],[2,4,0]],[[9,1],[0,0]]])
    assert.equal(checkSummary(summary,{n:2,matrix:counts},from),false);
  for(const i of [0,2,3,4]){
    const changed=show(trace.with(i,trace[i].replace(/0\..*$/,"0.5")));
    assert.equal(checkSummary(changed.summary,matrix,from),false);
  }
});
