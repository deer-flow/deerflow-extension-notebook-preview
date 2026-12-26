import {test} from "node:test";
import assert from "node:assert/strict";
import {checkLesson} from "../deerflow_extension_notebook_preview/static/dist/walkthrough.mjs";

const code=(source,...outputs)=>({cell_type:"code",source,outputs});
const md=source=>({cell_type:"markdown",source});
const step=(name,expr,value,score=value)=>code("print("+expr+")\nprint("+name+"_score(labels, pred))",
  {output_type:"stream",name:"stdout",text:[value+"\n",score+"\n"]});
const example=()=>{
  const cells=[
    code("confusion_matrix(labels, pred)"),
    code("from sklearn.metrics import accuracy_score, precision_score\n"+
      "from sklearn.metrics import recall_score, f1_score, classification_report"),
    code(["a, b, c, d = confusion_matrix(labels,pred).ravel()\n","a,b,c,d"],{
      output_type:"execute_result",execution_count:3,data:{"text/plain":["(8, 2, 1, 4)"]}
    }),
    md("### Accuracy"),step("accuracy","(d+a)/(a+b+c+d)","0.8"),
    md("## Precision $\\frac{TP}{TP+FP}$ 精度"),
    step("precision","d/(d+b)","0.6666666666666666"),
    md("## Recall"),step("recall","d/(d+c)","0.8"),md("Metric summary"),
    md("## F1 score(F値) $\\frac{2・Recall・Precision}{Recall+Precision}$\n精度と再現率の調和平均"),
    // The two mathematically equivalent F1 formulas round differently.
    step("f1","(2*recall_score(labels,pred)*precision_score(labels,pred))/"+
      "(recall_score(labels,pred)+precision_score(labels,pred))","0.7272727272727272","0.7272727272727273"),
    code("print(classification_report(labels, pred))")
  ];
  let count=0;
  for(const cell of cells)if(cell.cell_type==="code")cell.execution_count=++count;
  return cells;
};
const check=(cells,matrix=[[8,2],[1,4]],args="labels,pred")=>checkLesson(cells,1,cells.length,
  {cell:1,n:2,matrix},{cell:cells.length,rows:[{label:"0"},{label:"1"}]},args);

test("the lesson follows bindings and each formula's own rounded result",()=>{
  const cells=example(),before=structuredClone(cells);
  assert.equal(check(cells),true);
  assert.deepEqual(cells,before);
  assert.equal(check(cells,undefined,"pred,labels"),false);
  assert.equal(check(cells,[[8,1],[2,4]]),false);
  assert.equal(check(cells,[[8,2,0],[1,4,0],[0,0,1]]),false);
  const tuple=cells[2].outputs[0].data;
  tuple["text/plain"]="(1, 0, 0, 2)";
  for(const i of [4,6,8,11])cells[i].outputs[0].text="1.0\r\n1.0\r\n";
  assert.equal(check(cells,[[1,0],[0,2]]),true);
});

test("source must bind each operand, tuple entry and score with no other operations",()=>{
  for(const [index,from,to] of [
    [1,"recall_score","recall_score as pred"],[1,"accuracy_score","unknown_function"],
    [2,"a, b, c","a, c, b"],[2,"a, b","pred, b"],[2,"a,b,c,d","a,c,b,d"],
    [2,".ravel()",".ravel(order='F')"],[2,"labels,pred","labels,other"],
    [4,"d+a","d+b"],[4,"labels, pred","pred, labels"],[4,"print(","pr int("],
    [6,"d+b","d+c"],[6,"d+b","d+update()"],[6,"d+b","d+(pred:=b)"],
    [8,"print(","pred = new\nprint("],[8,"print(","print('note')\nprint("],
    [11,"recall_score(labels,pred)","recall_score(other,pred)"],[11,"2*","3*"]
  ]){
    const cells=example(),cell=cells[index];
    const source=[cell.source].flat().join("");
    cell.source=source.replace(from,to);
    assert.notEqual(source,cell.source);
    assert.equal(check(cells),false,cell.source);
  }
});

test("stale, mixed, shortened, swapped or extra outputs fail the whole lesson",()=>{
  for(const change of [
    o=>o.execution_count=7,o=>o.data["text/html"]="<b>tuple</b>",o=>o.data["text/plain"]="(8, 1, 2, 4)"
  ]){
    const cells=example();
    change(cells[2].outputs[0]);
    assert.equal(check(cells),false);
  }
  for(const i of [4,6,8,11])for(const change of [
    o=>o.name="stderr",o=>o.text[0]="0.6667\n",o=>o.text[1]="0.7272727272727272\n",
    o=>o.text.push("other run\n"),o=>o.text[1]="NaN\n"
  ]){
    const cells=example();
    change(cells[i].outputs[0]);
    assert.equal(check(cells),false);
  }
  const cells=example();
  cells[6].outputs.push({output_type:"error"});
  assert.equal(check(cells),false);
});

test("headings, formulas and explanations must describe the next exact metric",()=>{
  for(const source of ["## Recall","## Precision for another model","## Precision\n別のモデル",
    "## Precision $\\frac{TP}{TP+FN}$","## Precision\n<a>","## Pre\u200bcision","## Precision\n[link](https://invalid)"]){
    const cells=example();
    cells[5]=md(source);
    assert.equal(check(cells),false,source);
  }
  for(const cell of [code("pred = new"),md("## Recall"),{...md("## Precision"),execution_count:9},
    {...md("## Precision"),outputs:[{}]},{cell_type:"raw",source:"## Precision"}]){
    const cells=example();
    cells[5]=cell;
    assert.equal(check(cells),false);
  }
  const cells=example();
  cells.splice(5,2);
  assert.equal(check(cells),false);
});
