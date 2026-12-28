import test from "node:test";
import assert from "node:assert/strict";
import {scorecard,checkFollowingScores} from "../deerflow_extension_notebook_preview/static/dist/scorecard.mjs";

const source=`m = sklearn.metrics.confusion_matrix(y, pred)
print("Confusion Matrix for 2031 Season: ")
print(m)
a = sklearn.metrics.accuracy_score(y, pred)
print("Accuracy for 2031 Season: ", end="")
print(a)
r = sklearn.metrics.recall_score(y, pred)
print("Recall for 2031 Season: ", end="")
print(r)
s = sklearn.metrics.recall_score(y, pred, pos_label=0)
print("Specificity for 2031 Season: ", end="")
print(s)
p = sklearn.metrics.precision_score(y, pred)
print("Precision for 2031 Season: ", end="")
print(p)
f = sklearn.metrics.f1_score(y, pred)
print("F1 for 2031 Season: ", end="")
print(f)`;
const trace=["Confusion Matrix for 2031 Season:",
  {n:2,raw:"[[9 1]\n [2 4]]",matrix:[[9,1],[2,4]]},
  "Accuracy for 2031 Season: 0.8125","Recall for 2031 Season: 0.6666666666666666",
  "Specificity for 2031 Season: 0.9","Precision for 2031 Season: 0.8",
  "F1 for 2031 Season: 0.7272727272727273"];
const title="Classification Report for 2031-32 Season:";
const report='print("'+title+'")\nprint()\nprint(classification_report(y,pred))';
const block={n:2,rows:[{label:"0"},{label:"1"}],digits:2,accuracy:"0.81"};

test("the first year identifies a season and the endpoint records keep the API and operands",()=>{
  const {records:[m],writes}=scorecard(source,trace);
  const [r]=scorecard(report,[title,block]).records;
  assert.deepEqual(writes,["m","a","r","s","p","f"]);
  assert.deepEqual([m.series,r.series,m.args,r.args],["2031","2031","y,pred","y,pred"]);
  assert.deepEqual([m.api,r.api],["sklearn.metrics.",""]);
  assert.equal(m.captionConflict,undefined);
  assert.equal(scorecard(report,[title.replace("2031","2030"),block]),undefined);
  assert.equal(scorecard(report.replace("-32","-33"),[title.replace("-32","-33"),block]),undefined);
  assert.equal(scorecard(report,[title,{...block,rows:block.rows.slice().reverse()}]),undefined);
});

test("only a single stale auxiliary year with matching stdout is retained as a warning",()=>{
  const stale=source.replace("Precision for 2031","Precision for 2030");
  const out=trace.with(5,"Precision for 2030 Season: 0.8");
  const [m]=scorecard(stale,out).records;
  assert.deepEqual([m.series,m.captionConflict,m.captionMetric,m.captionYear],["2031",true,"Precision","2030"]);
  assert.equal(scorecard(stale,trace),undefined);
  assert.equal(scorecard(source,out),undefined);
  assert.equal(scorecard(stale.replace("F1 for 2031","F1 for 2030"),out.with(6,out[6].replace("2031","2030"))),undefined);
  assert.equal(scorecard(stale.replace("precision_score(y","precision_score(old"),out),undefined);
  assert.equal(scorecard(stale,out.with(5,out[5]+"1")),undefined);
});

test("each score needs the exact value, class, inputs, title and printed variable",()=>{
  for(let i=2;i<trace.length;i++)assert.equal(scorecard(source,trace.with(i,trace[i].slice(0,-1)+"1")),undefined);
  for(const bad of ["train()\n"+source, source.replace("pos_label=0","pos_label=1"),
    source.replace("accuracy_score(y, pred)","accuracy_score(pred, y)"),
    source.replace("sklearn.metrics.recall_score","recall_score"),source.replace("print(f)","print(r)"),
    source.replace("a =","pred =").replace("print(a)","print(pred)"),
    source.replace("Recall for","Precision for"),source.replace(', end=""','')]){
    assert.equal(scorecard(bad,trace),undefined);
  }
  assert.equal(scorecard(source,[...trace,"extra"]),undefined);
});

test("positive-class scores below a matrix match the call, optional caption and exact decimal",()=>{
  const src="print(confusion_matrix(y, pred)) # no, yes\nprint(recall_score(y, pred, pos_label=1))";
  const out=[trace[1],"0.6666666666666666"];
  const [row]=scorecard(src,out).records;
  assert.deepEqual([row.args,row.labels,row.metricValues],["y,pred",["0","1"],1]);
  const more=src+'\nprint("Precision:", precision_score(y,pred,pos_label=1))';
  assert.equal(scorecard(more,[...out,"Precision: 0.8"]).records[0].metricValues,2);
  assert.equal(scorecard(more.replace("Precision:","Recall:"),[...out,"Recall: 0.8"]),undefined);
  for(const bad of [src.replace("pos_label=1","pos_label=0"),src.replace("recall_score(y","recall_score(z"),
    src.replace("recall_score(y, pred","recall_score(pred, y"),src+"\nchange()",src.replace("print(","show(")])
    assert.equal(scorecard(bad,out),undefined);
  for(const bad of ["0.67","0.6666666666666667","Recall: 0.6666666666666666"])
    assert.equal(scorecard(src,[out[0],bad]),undefined);
});

const pending=`from sklearn.metrics import confusion_matrix, classification_report
from sklearn.metrics import precision_score, recall_score, f1_score, accuracy_score
pred = clf.predict(test)
a = accuracy_score(y,pred)
p = precision_score(y,pred)
r = recall_score(y,pred)
f = f1_score(y,pred)
print("Classification Report:")
print(classification_report(y,pred))`;
const cell=(source,text)=>({cell_type:"code",source,outputs:[{output_type:"stream",name:"stdout",text}]});
const middle=cell('print("Confusion Matrix:")\nprint(confusion_matrix(y,pred))',"Confusion Matrix:\n"+trace[1].raw+"\n");
const prints=`print(f"Accuracy: {a:.4f}")
print(f"Precision: {p:.4f}")
print(f"Recall: {r:.4f}")
print(f"F1 Score: {f:.4f}")`;
const stdout="Accuracy: 0.8125\nPrecision: 0.8000\nRecall: 0.6667\nF1 Score: 0.7273\n";

test("four delayed scores stay bound to the forecast and require a read-only matrix cell",()=>{
  const output=["Classification Report:",block];
  const plan=scorecard(pending,output);
  assert.equal(plan.prepared,true);
  assert.deepEqual(plan.writes,["pred","a","p","r","f"]);
  const check=(next,m=middle)=>checkFollowingScores(plan.records[0].pendingScores,trace[1],next,m);
  assert.ok(check(cell(prints,stdout)));
  for(const bad of [pending.replace("clf.predict(test)","clf.predict(y)"),pending.replace("p =","a ="),
    pending.replace("precision_score(y","precision_score(old"),pending.replace("f =","pred ="),
    pending.replace("Classification Report:","Test Report:"),pending.replace("f1_score, ","")])
    assert.equal(scorecard(bad,output),undefined);
  assert.equal(check(cell(prints,stdout),{...middle,source:"p = 0.8\n"+middle.source}),false);
  for(const bad of [prints.replace("{p:","{r:"),prints.replace(":.4f",":.3f"),prints+"\ntrain()"])
    assert.equal(check(cell(bad,stdout)),false);
  for(const v of ["0.8125","0.8000","0.6667","0.7273"])
    assert.equal(check(cell(prints,stdout.replace(v,"0.5000"))),false);
  assert.equal(check(cell(prints,stdout+"extra\n")),false);
});
