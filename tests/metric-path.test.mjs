import test from "node:test";
import assert from "node:assert/strict";
import {review} from "../deerflow_extension_notebook_preview/static/dist/single.mjs";
import {cases} from "./printed-controls.mjs";

// Only unit controls. The observational probe reads original notebook bytes.
const plain=cases().find(x=>x.id==="plain").book;
const [mat,rep]=plain.cells.map(c=>c.outputs[0].text);
const [matrix,report]=plain.cells.map(c=>c.source);
const cell=(source,text)=>({cell_type:"code",source,outputs:text===undefined?[]:[
  {output_type:"stream",name:"stdout",text}]});
const prose=(source,cell_type="markdown")=>({cell_type,source});
const book=cells=>{
  let run=0;
  for(const c of cells)if(c.cell_type==="code")c.execution_count=++run;
  return {...plain,cells};
};
const pairs=cells=>review(book(cells)).checked;

test("delayed outputs require the right saved name, heading, order and scalar",()=>{
  const delayed=()=>[
    cell("s = accuracy_score(y_test, pred)\nm = confusion_matrix(y_test, pred)\nr = classification_report(y_test, pred)"),
    cell('print("Accuracy Score --> ", s)',"Accuracy Score -->  0.8\n"),
    cell('print("Confusion Matrix -->\\n\\n", m)',"Confusion Matrix -->\n\n "+mat),
    cell('print("Classification Report -->\\n\\n", r)',"Classification Report -->\n\n "+rep)
  ];
  assert.equal(pairs(delayed())[0]?.link.producer.cell,1);
  for(const mutate of [
    b=>b[2].source='print("Classification Report -->\\n", m)',
    b=>b[2].outputs[0].text="Confusion Matrix\n"+mat,
    b=>b[1].outputs[0].text="Accuracy Score --> 2.8\n",
    b=>b[0].source=b[0].source.replace("y_test","y_train"),
    b=>b[2].source="retrain()\n"+b[2].source,
  ]){
    const b=delayed();mutate(b);assert.equal(pairs(b).length,0);
  }
});

test("numbered comment cells can bridge a pair, live code or a hidden control cannot",()=>{
  for(const [src,n] of [["# a\n# train()",1],["# a\ntrain()",0],["# a\u2028train()",0]]){
    assert.equal(pairs([cell(report,rep),cell(src),cell(matrix,mat)]).length,n);
  }
});

test("an accompanying cross-tabulation must match the source, counter, labels and counts",()=>{
  const tab=()=>{
    const m=cell("a = confusion_matrix(y_test, pred)\nprint(a)\npd.crosstab(y_test, pred)",mat);
    m.outputs.push({output_type:"execute_result",execution_count:2,
      data:{"text/plain":"col_0 0 1\nrow_0\n0 8 2\n1 1 4","text/html":"ignored"}});
    return [cell(report,rep),m];
  };
  assert.equal(pairs(tab())[0]?.link.crossTab,true);
  for(const mutate of [
    (c,t)=>t.execution_count=3,
    (c,t)=>t.data["text/plain"]=t.data["text/plain"].replace("8","9"),
    (c,t)=>t.data["text/plain"]=t.data["text/plain"].replace("0 1","1 0"),
    (c,t)=>t.data["text/plain"]=t.data["text/plain"].replace("1 1 4","0 1 4"),
    (c,t)=>t.data["text/javascript"]="ignored",
    c=>c.source=c.source.replace("tab(y_test","tab(alt")
  ]){
    const x=tab();mutate(x[1],x[1].outputs[1]);assert.equal(pairs(x).length,0);
  }
});

test("a terminal labeled display binds to the same matrix and exact report labels",()=>{
  function plot(ref="a",labels='"0","1"'){
    const c=cell("from sklearn.metrics import confusion_matrix, ConfusionMatrixDisplay\na = confusion_matrix(y_test, pred)\nprint(a)\nConfusionMatrixDisplay(confusion_matrix="+ref+", display_labels=["+labels+"]).plot()\nplt.show()",mat);
    c.outputs.push({output_type:"display_data",data:{"text/plain":"<Figure size 640x480 with 2 Axes>","image/png":"iVBORw0KGgoA"}});
    return pairs([cell(report,rep),c]);
  }
  assert.equal(plot()[0]?.link.figure,true);
  assert.equal(plot("b").length,0);
  assert.equal(plot("a",'"1","0"').length,0);
});

function tutorial(){
  const score=(stat,name,number)=>cell("out_"+stat+" = "+stat+"_score(y_test, pred, average='binary')\nprint(f'"+name+": {out_"+stat+":.3f}')",name+": "+number+"\n");
  return [cell(matrix,mat),prose("## Precision"),score("precision","Precision","0.667"),
    prose("Recall = TP / (TP + FN)","raw"),score("recall","Recall","0.800"),
    score("f1","F1","0.727"),prose("### Classification report"),cell(report,rep)];
}
test("every fixed-format intermediate is checked, missing run numbers never suffice",()=>{
  const yes=pairs(tutorial())[0];
  assert.equal(yes?.link.lesson,"scalars");
  assert.deepEqual(yes.link.steps.map(x=>x.cell),[3,5,6]);
  const original=book(tutorial());
  original.cells[4].execution_count=null;
  const manual=review(original);
  assert.equal(manual.checked.length,0);
  assert.equal(manual.suggested[0].orderIssue,"missing");
  for(const defect of [
    x=>x[2].source=x[2].source.replace("y_test","y_train"),
    x=>x[4].outputs[0].text="Recall: 0.799",
    x=>x[4].source=x[4].source.replaceAll("out_recall","pred"),
    x=>x[4].source=x[4].source.replace("out_recall:","call():"),
    x=>x[3].source="pred = model.predict(x)",
    x=>x[3]=prose("### Precision on a new split"),
    x=>x[3]=prose("Precision = TP / (TP + FN)","raw"),
    x=>x[3]=prose("Precision = new model using validation split"),
    x=>x[3]=prose("### Recall for another dataset"),
    x=>x[3]=cell("pred = other"),
    x=>x[3]=cell("touch(pred)"),
    x=>x[3]=cell(matrix,mat),
    x=>x[5].outputs.push({output_type:"error"}),
    x=>x[7].source=x[7].source.replace("pred","other")
  ]){
    const cells=tutorial();defect(cells);
    assert.ok(!pairs(cells).some(c=>c.matrixCell===1 && c.reportCell===8));
  }
});

test("qualified score expressions and diagonal counts require an exact saved scalar",()=>{
  const result=(run,source,text)=>({cell_type:"code",source,
    outputs:[{output_type:"execute_result",execution_count:run,data:{"text/plain":text}}]});
  const chain=[cell("cm = metrics.confusion_matrix(y_test, pred)\nprint(cm)",mat),
    result(2,"sum([1 if p[0] == p[1] else 0 for p in zip(y_test, pred)])","12"),
    result(3,"cm.diagonal().sum()","12"),
    result(4,"metrics.precision_score(y_test, pred, pos_label=0)",String(8/9)),
    result(5,"metrics.precision_score(y_test, pred)",String(4/6)),
    result(6,"metrics.recall_score(y_test, pred)","0.8"),
    result(7,"metrics.f1_score(y_test, pred)",String(8/11)),
    cell("print(metrics.classification_report(y_test, pred))",rep)];
  assert.equal(pairs(chain)[0]?.link.lesson,"scalars");
  for(let i=1;i<=6;i++){
    const bad=structuredClone(chain);bad[i].outputs[0].data["text/plain"]="0.01";
    assert.equal(pairs(bad).length,0);
  }
});

test("known cross-tabulation labels preclude swapping equal-support report rows",()=>{
  const matrix=cell("a = confusion_matrix(y_test, pred)\nprint(a)\npd.crosstab(y_test, pred)","[[8 2]\n [4 6]]\n");
  matrix.outputs.push({output_type:"execute_result",execution_count:2,
    data:{"text/plain":"col_0 0 1\nrow_0\n0 8 2\n1 4 6"}});
  const swapped=cell(report,[
    "              precision    recall  f1-score   support","",
    "           0       0.75      0.60      0.67        10",
    "           1       0.67      0.80      0.73        10","",
    "    accuracy                           0.70        20",
    "   macro avg       0.71      0.70      0.70        20",
    "weighted avg       0.71      0.70      0.70        20",""].join("\n"));
  const [checked]=pairs([swapped,matrix]);
  assert.equal(checked?.link.orderedLabels,true);
  assert.equal(checked?.metricsConflict,true);
});
