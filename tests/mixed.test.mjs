import {test} from "node:test";
import assert from "node:assert/strict";
import {review} from "../deerflow_extension_notebook_preview/static/dist/single.mjs";
import {cases} from "./printed-controls.mjs";

const plain=cases().find(x=>x.id==="plain").book;
const [mat,rep]=plain.cells;
const stream=(text,name="stdout")=>({output_type:"stream",name,text});
const code=(source,...outputs)=>({cell_type:"code",metadata:{},source,outputs});
const m=code(mat.source,...mat.outputs),r=code(rep.source,...rep.outputs);
function check(...cells){
  let n=0;
  return review({...plain,cells:cells.map(c=>c.cell_type==="code" ? {...c,execution_count:++n}:c)}).checked;
}
const names=code("from sklearn import metrics\nfrom sklearn.metrics import classification_report");
const qualified=code("print(metrics.confusion_matrix(y_test, pred))",...m.outputs);
test("qualified and direct calls need compatible imports at the time of each call",()=>{
  assert.equal(check(names,qualified,r).length,1);
  assert.deepEqual(check(qualified,r),[]);
  assert.deepEqual(check(code("from sklearn import metrics"),r,code("from sklearn.metrics import classification_report"),qualified),[]);
  assert.deepEqual(check(names,code("metrics = another_module"),qualified,r),[]);
  assert.deepEqual(check(names,code("def classification_report(y,p):\n    return old_report"),qualified,r),[]);
  assert.deepEqual(check(code("from sklearn import metrics"),code("cr = classification_report(y_test, pred)"),
    code("from sklearn.metrics import classification_report"),qualified,code("print(cr)",...r.outputs)),[]);
});
test("do not treat a different score's name or a saved matrix as predictions",()=>{
  assert.deepEqual(check(code("score = accuracy_score(y_test, pred2)"),m,
      code("print('score',score)\n"+r.source,stream("score 0.8\n"),...r.outputs)),[]);
  assert.deepEqual(check(code("pred = confusion_matrix(y_test, other)"),m,r),[]);
});
test("direct alias preserves the calculation site, including through reversed prints",()=>{
  const result=check(code("cm = confusion_matrix(y_test, pred)"),code("alias = cm"),r,code("print(alias)",...m.outputs));
  assert.deepEqual(result[0].link.origins,[{cell:1,run:1}]);
  assert.deepEqual(result[0].link.steps,[{cell:1,run:1},{cell:2,run:2}]);
  assert.deepEqual(check(code("cm = confusion_matrix(y_test, pred)"),code("alias = other"),r,code("print(alias)",...m.outputs)),[]);
});
const warning="/env/sklearn/metrics/_classification.py:1221: UndefinedMetricWarning: Precision and F-score are ill-defined and being set to 0.0 in labels with no predicted samples. Use \x60zero_division\x60 parameter to control this behavior.\n  _warn_prf(average, modifier, msg_start, len(result))\n";
const zero=code(m.source,stream("[[10 0]\n [5 0]]\n"));
const warn=t=>code(r.source,...r.outputs,stream(t,"stderr"));
test("a known terminal sklearn warning is attached only to undefined precision",()=>{
  const checked=check(zero,warn(warning.repeat(3)));
  assert.equal(checked[0].link.warning,true);
  assert.equal(checked[0].conflict,true);
  assert.deepEqual(check(m,warn(warning)),[]);
  for(const w of [warning+"other output\n",warning.repeat(7),"Warning: bad values\n",warning.replace("sklearn","my_tool")])
    assert.deepEqual(check(zero,warn(w)),[]);
});
const png={output_type:"display_data",metadata:{},data:{"image/png":"iVBORw0KGgoAAAAA","text/plain":"<Figure size 400x320 with 2 Axes>"}};
const src="cm = confusion_matrix(y_test, pred)\nprint(cm)\nplt.imshow(cm)\nplt.show()";
test("skip only a terminal plot of the printed matrix",()=>{
  const plot=code(src,...m.outputs,png);
  assert.equal(check(r,plot)[0].link.figure,true);
  assert.deepEqual(check(plot,r),[]);
  assert.deepEqual(check(r,code(src.replace("imshow(cm)","imshow(prev)"),...m.outputs,png)),[]);
  assert.deepEqual(check(r,code(src.replace("plt.show()","pred = old\nplt.show()"),...m.outputs,png)),[]);
  assert.deepEqual(check(r,code(src,...m.outputs,{...png,data:{...png.data,"text/html":"unsafe"}})),[]);
});
test("an explanatory paragraph may refer back to the matrix, but may not introduce a model",()=>{
  const caption={cell_type:"markdown",source:"The previous confusion matrix shows 12 correctly classified examples."};
  assert.equal(check(m,caption,r).length,1);
  for(const s of [" Next split."," Model B.","\n## Evaluation"," <img>"," Another classifier."])
    assert.deepEqual(check(m,{...caption,source:caption.source+s},r),[]);
});

test("late imports, hidden scalar logs and delayed result type changes",()=>{
  assert.deepEqual(check(code("from sklearn import metrics"),
    code(r.source+"\nfrom sklearn.metrics import classification_report",...r.outputs),qualified),[]);
  assert.deepEqual(check(code("score = accuracy_score(y_test, pred2)"),m,
    code("print()\nprint(score)",stream("\n0.8\n")),r),[]);
  assert.deepEqual(check(code("pred = accuracy_score(y_test,other)"),
    code("cm = confusion_matrix(y_test,pred)"),code("rep = classification_report(y_test,pred)"),
    code("print(cm)",...m.outputs),code("print(rep)",...r.outputs)),[]);
});
test("recognize warnings surrounding one complete report and reject intrusions",()=>{
  const text=r.outputs[0].text;
  const err=stream(warning,"stderr");
  const newer=stream(warning.replace("Precision and F-score are","Precision is")
    .replace("msg_start",'f"{metric.capitalize()} is"'),"stderr");
  assert.equal(check(zero,code(r.source,err,stream(text),err))[0].link.warning,true);
  assert.equal(check(zero,code(r.source,stream(text),newer))[0].link.warning,true);
  assert.deepEqual(check(zero,code(r.source,err,stream(text),stream("runtime error","stderr"))),[]);
  assert.deepEqual(check(zero,code(r.source,stream(text.slice(0,6)),err,stream(text.slice(6)))),[]);
});
test("metric definitions across languages, separate predictions and reassignment",()=>{
  const ref=code("cm = confusion_matrix(y_test, pred)");
  const another=code("print(confusion_matrix(y_train, train_pred))",...m.outputs);
  const a={cell_type:"markdown",source:"## 混同行列の評価\n[[TN, FP],[FN, TP]]"};
  const b={cell_type:"markdown",source:"## 適合率(precision)・再現率(recall)\n- P の率 (15 / 20 = 0.75)"};
  const cells=[ref,code("print(cm)",...m.outputs),another,a,b,code("from sklearn.metrics import classification_report"),r];
  assert.deepEqual(check(...cells).map(p=>[p.matrixCell,p.reportCell]),[[2,7]]);
  for(const barrier of [code("pred = new_pred"),{...a,source:a.source+"\n## Next dataset"},
    {...b,source:"### 訓練モデルの変更"},code("pred[:] = y_train")]){
    const cut=cells.slice();
    cut.splice(3,0,barrier);
    assert.deepEqual(check(...cut),[]);
  }
});
test("a terminal shape-indexed plot may label matrix counts",()=>{
  const source=src.replace("imshow(cm)","imshow(cm, cmap='Blues')").replace("plt.show()",
    "for i in range(cm.shape[0]):\n    for j in range(cm.shape[1]):\n"+
    "        plt.text(j, i, cm[i, j], ha='center', va='center', color='red')\nplt.show()");
  assert.equal(check(r,code(source,...m.outputs,png))[0].link.figure,true);
  assert.deepEqual(check(r,code(source.replace("cm[i, j]","other[i, j]"),...m.outputs,png)),[]);
});
