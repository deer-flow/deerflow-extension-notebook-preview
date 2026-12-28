import test from "node:test";
import assert from "node:assert/strict";
import {review} from "../deerflow_extension_notebook_preview/static/dist/single.mjs";

const run=(source,text,n)=>({source,cell_type:"code",execution_count:n,outputs:text==null?[]:
  [{output_type:"stream",name:"stdout",text}]});
const read=cells=>review({nbformat:4,metadata:{language_info:{name:"python"}},cells});
const report="precision    recall  f1-score   support\n\n"+
  "     a       1.00      1.00      1.00         2\n"+
  "     b       1.00      1.00      1.00         1\n"+
  "     c       1.00      1.00      1.00         3\n\n"+
  "accuracy                         1.00         6\n"+
  "macro avg    1.00      1.00      1.00         6\n"+
  "weighted avg 1.00      1.00      1.00         6\n";
const cells=()=>[
  run("from sklearn.metrics import classification_report\n"+
      "truth = target\npred = classifier.predict(batch)\n"+
      "order = [0,1,2]\nlabels = encoder.inverse_transform(order)\n"+
      "print(truth.shape, pred.shape)\nprint(classification_report(truth, pred, target_names=labels))",
      "(6,) (6,)\n"+report,11),
  run("from sklearn.metrics import accuracy_score\nprint(accuracy_score(truth,pred))","1.0\n",12),
  run("from sklearn.metrics import confusion_matrix\nprint(confusion_matrix(truth,pred))",
      "[[2 0 0]\n [0 1 0]\n [0 0 3]]",13)
];

test("a report can start a path through explicitly bound class names",()=>{
  const result=read(cells());
  assert.equal(result.checked.length,1);
  const x=result.checked[0];
  assert.deepEqual([x.matrixCell,x.reportCell,x.link.shape,x.link.metricValues,x.total,x.conflict],[3,1,6,1,6,false]);
  for(const change of [
    c=>c[0].outputs[0].text=c[0].outputs[0].text.replace("(6,)","(8,)"),
    c=>c[0].source=c[0].source.replace("0,1,2","1,0,2"),
    c=>c[1].source=c[1].source.replace("truth,pred","pred,truth"),
    c=>c[1].outputs[0].text="0.9\n",
    c=>c[1].outputs.push({output_type:"stream",name:"stderr",text:"error"}),
    c=>c[2].source="pred = unknown\n"+c[2].source,
    c=>c[2].source=c[2].source.replace("truth,pred","truth,other"),
    c=>c[0].source=c[0].source.replace("encoder","truth"),
    c=>c[1].source+="\nmutate()"
  ]){
    const c=cells();change(c);
    assert.equal(read(c).checked.length,0,String(change));
  }
});

test("reused or non-consecutive runs still need confirmation",()=>{
  for(const [n,issue] of [[12,"reused"],[14,"gap"],[null,"missing"]]){
    const c=cells();
    c[2].execution_count=n;
    const r=read(c);
    assert.equal(r.checked.length,0);
    assert.equal(r.suggested[0]?.orderIssue,issue);
  }
  const c=cells();
  c.push(run("print(1)","1",11));
  assert.equal(read(c).checked.length,0);
});

test("a vector may corroborate a link only when every entry agrees",()=>{
  const [,score,m]=cells();
  const program=[{...m,execution_count:11}, {...score,source:"print(precision_score(truth,pred,average=None))",
    outputs:[{output_type:"stream",name:"stdout",text:"[1. 1. 1.]\n"}]},
    run("print(classification_report(truth,pred))",report,13)];
  assert.equal(read(program).checked[0]?.link.metricValues,3);
  program[1].outputs[0].text="[0. 1. 1.]\n";
  assert.equal(read(program).checked.length,0);
});

test("mixed spellings require live imports, including the sklearn root", async()=>{
  const {trackImports,imported}=await import("../deerflow_extension_notebook_preview/static/dist/trace.mjs");
  const scope=new Map();
  const check=()=>imported({api:"sklearn.metrics.",matrix:true},scope);
  trackImports(scope,"import sklearn.metrics\nfrom sklearn.metrics import classification_report",1,true);
  trackImports(scope,"a = sklearn.metrics.recall_score(y, pred)",2,true);
  assert.equal(check(),true);
  assert.equal(imported({api:"",matrix:false},scope),true);
  trackImports(scope,"sklearn = another_package",3,true);
  assert.equal(check(),false);
  trackImports(scope,"import sklearn.metrics",4,true);
  trackImports(scope,"sklearn.metrics = local_module",5,true);
  assert.equal(check(),false);
  trackImports(scope,"import sklearn.metrics",6,true);
  trackImports(scope,"pred = predict(data)",8,true);
  assert.equal(check(),false);
});
