import test from "node:test";
import assert from "node:assert/strict";
import {vectorPath} from "../deerflow_extension_notebook_preview/static/dist/vector-path.mjs";

// Small, asymmetric unit controls. The column and row rates differ.
const matrix=[[3,1,0],[0,2,1],[0,1,2]];
const result=(run,source,raw)=>({cell_type:"code",execution_count:run,source,
  outputs:[{output_type:"execute_result",execution_count:run,metadata:{},data:{"text/plain":raw}}]});
const stream=(source,text)=>({cell_type:"code",execution_count:2,source,
  outputs:[{output_type:"stream",name:"stdout",text}]});
function check(steps,reverse=false,api=""){
  const end=steps.length+2;
  const m={cell:reverse ? end : 1,n:3,matrix};
  const r={cell:reverse ? 1 : end,rows:[{support:4},{support:3},{support:3}]};
  return vectorPath([{},...steps,{}],1,end,m,r,"truth,pred",api);
}
const chain=()=>[
  result(2,"accuracy_score(truth, pred)","0.7"),
  result(3,"precision_score(truth, pred, average=None)",["array([1.        , 0.5       ,\n","       0.66666667])"]),
  result(4,"precision_score(truth, pred, average='macro')","0.7222222222222222")
];

test("all class entries, the full-precision macro and accuracy must agree",()=>{
  assert.deepEqual(check(chain()),{values:5});
  for(const [i,bad] of [[0,"0.71"],[1,"array([0.75, 0.66666667, 0.66666667])"],
    [1,"array([1., 0.5, 0.66666666])"],[1,"array([1., 0.5, 0.67])"],
    [1,"array([1., ..., 0.66666667])"],[1,"array([[1., 0.5, 0.66666667]])"],
    [1,"array([1., 0.5])"],[2,"0.7222222222222223"]]){
    const steps=chain();
    steps[i].outputs[0].data["text/plain"]=bad;
    assert.equal(check(steps),undefined,bad);
  }
});

test("macro means follow NumPy summation without loosening scalar equality",()=>{
  const rows=Array.from({length:8},()=>({support:10}));
  const counts=rows.map((_,i)=>rows.map((_,j)=>i===j ? 1 : j===(i+1)%8 ? 9 : 0));
  const step=result(2,'f1_score(truth, pred, average="macro")',"0.1");
  const run=()=>vectorPath([{},step,{}],1,3,{cell:1,n:8,matrix:counts},{cell:3,rows},"truth,pred","");
  assert.deepEqual(run(),{values:1});
  step.outputs[0].data["text/plain"]="0.09999999999999999";
  assert.equal(run(),undefined);
});

test("reject wrong operands, unknown options, other code and incomplete displays",()=>{
  assert.equal(check([]),undefined);
  for(const change of [
    c=>c.source=c.source.replace("truth, pred","pred, truth"),
    c=>c.source=c.source.replace("pred","train_pred"),
    c=>c.source="metrics."+c.source,
    c=>c.source=c.source.replace("None","None, axis=1"),
    c=>c.source=c.source.replace("None","None, sample_weight=w"),
    c=>c.source="pred=other\n"+c.source,
    c=>c.source+="\nretrain()",
    c=>c.execution_count=null,
    c=>c.outputs[0].execution_count++,
    c=>c.outputs[0].data["text/html"]="other",
    c=>c.outputs.push({output_type:"error"}),
    c=>c.cell_type="markdown"
  ]){
    const steps=chain();
    change(steps[1]);
    assert.equal(check(steps),undefined,String(change));
  }
});

test("a report may precede the matrix through an exact printed score",()=>{
  const source="from sklearn.metrics import accuracy_score\nprint(accuracy_score(truth, pred))";
  assert.deepEqual(check([stream(source,["0.7\n"])],true),{values:1});
  for(const bad of [stream(source,"0.8\n"),stream(source,"0.7\nextra\n"),
    stream(source.replace("import accuracy","import recall"),"0.7\n"),
    stream(source.replace("truth, pred","pred, truth"),"0.7\n"),result(2,source,"0.7")]){
    assert.equal(check([bad],true),undefined);
  }
  const recall=stream("print(metrics.recall_score(truth, pred, average=None))","[0.75       0.66666667 0.66666667]\n");
  assert.deepEqual(check([recall],false,"metrics."),{values:3});
});
