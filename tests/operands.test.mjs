import test from "node:test";
import assert from "node:assert/strict";
import {review} from "../deerflow_extension_notebook_preview/static/dist/single.mjs";
import {nearbyPrediction,inspectArguments} from "../deerflow_extension_notebook_preview/static/dist/operands.mjs";
const code=(n,source,stdout)=>({cell_type:"code",execution_count:n,source,
 outputs:stdout==null?[]:[{output_type:"stream",name:"stdout",text:stdout}]});
const matrix="[[3 0]\n [0 2]]\n";
const report="precision recall f1-score support\n\n0 1.00 1.00 1.00 3\n1 1.00 1.00 1.00 2\n\naccuracy 1.00 5\nmacro avg 1.00 1.00 1.00 5\nweighted avg 1.00 1.00 1.00 5\n";
const book=cells=>({nbformat:4,cells,metadata:{kernelspec:{language:"python"}}});
const cm="print(confusion_matrix(target, first))";
const cr="print(classification_report(target, first))";
const predict="second = model.predict(features)";
test("matching scores cannot overrule different arguments",()=>{
  const text=[predict,cm,cr.replace("first","second")].join("\n");
  const x=review(book([code(8,text,matrix+report)]));
  assert.equal(x.checked.length,0);
  assert.deepEqual(x.operandNotes,[{kind:"different",cell:1,matrixArg:"first",reportArg:"second",actual:"target"}]);
  for(const src of [text+"\nmodify()",text.replace("second =","other ="),text.replace("target,","train,")]){
    assert.equal(inspectArguments(src,1),undefined);
  }
  assert.equal(review(book([code(1,text,null)])).operandNotes,undefined);
});
test("describe the prediction actually used without assuming the author's intent",()=>{
  const b=book([code(3,predict),code(4,cm+"\n"+cr,matrix+report)]);
  assert.deepEqual(review(b).operandNotes,[{kind:"prior",cell:2,prior:1,saved:"second",used:"first"}]);
  b.cells[1].execution_count=5;
  assert.equal(review(b).operandNotes,undefined);
  assert.equal(inspectArguments(cm+"\n"+cr,2,predict.replace("second","first")),undefined);
  assert.equal(inspectArguments(cm+"\n"+cr,2,predict+"\nfirst=second"),undefined);
});
test("check the argument role when a model output is passed first",()=>{
  const c=[code(1,predict),code(2,"from sklearn.metrics import confusion_matrix"),
    code(3,cm.replace("target","second"),matrix),code(4,cr.replace("target","second"),report)];
  assert.equal(review(book(c)).checked[0].link.firstPrediction,1);
  c[1].source="second = data";
  assert.equal(nearbyPrediction(c,3,"second","first",x=>x,new Map()),undefined);
});
test("a terminal annotated plot must refer to the displayed matrix",()=>{
  const prefix="m = confusion_matrix(target,first)\nprint(m)\n";
  const plot="import seaborn as sns\nimport matplotlib.pyplot as plt\nplt.figure(figsize=(7, 5))\n"+
    "sns.heatmap(m, annot=True, fmt='d', cmap='Blues')\nplt.xlabel('Predicted')\nplt.ylabel('True')\nplt.show()";
  const c=[code(1,cr,report),code(2,prefix+plot,matrix)];
  c[1].outputs.push({output_type:"display_data",data:{"text/plain":"<Figure size 700x500 with 2 Axes>","image/png":"iVBORw0KGgoAAAA="}});
  assert.equal(review(book(c)).checked[0]?.link.figure,true);
  for(const src of [plot.replace("(m,","(other,"),plot.replace("annot=True","annot=False"),plot+"\nreset()"]){
    c[1].source=prefix+src;
    assert.equal(review(book(c)).checked.length,0);
  }
});
