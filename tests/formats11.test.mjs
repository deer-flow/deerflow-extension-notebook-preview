import {test} from "node:test";
import assert from "node:assert/strict";
import {describe} from "../deerflow_extension_notebook_preview/static/dist/links.mjs";
import {review} from "../deerflow_extension_notebook_preview/static/dist/single.mjs";
import {cases} from "./printed-controls.mjs";

const fixtures=cases().filter(c=>["plain","wrong-accuracy"].includes(c.id));
const code=(source,text)=>({cell_type:"code",metadata:{},source,
  outputs:[{output_type:"stream",name:"stdout",text}]});
const result=(source,text,execution_count)=>({cell_type:"code",metadata:{},source,
  outputs:[{output_type:"execute_result",metadata:{},execution_count,data:{"text/plain":text}}]});
const markdown=source=>({cell_type:"markdown",metadata:{},source});
const cm="confusion_matrix(y_test, pred)",cr="classification_report(y_test, pred)";
const text=cell=>cell.outputs[0].text;

// Keep both agreeing and contradictory tables throughout. A new display
// format must neither choose a matching result nor hide a disagreement.
function scenario(name,exercise){
  test(name,()=>{
    for(const {id,book,expect} of fixtures){
      function check(pair,...cells){
        let run=0;
        const out=review({...book,cells:cells.map((c,i)=>({...c,id:"format-"+i,
          ...(c.cell_type==="code" ? {execution_count:++run} : {})}))});
        assert.ok(out.matrices.length && out.reports.length && !out.limited,id);
        const actual=out.checked.map(p=>[p.matrixCell,p.reportCell,p.conflict,p.link.actual,p.link.predicted]);
        assert.deepEqual(actual,pair ? [[...pair,expect==="conflict","y_test","pred"]] : [],
          id+" / "+cells.map(c=>c.source).join("\n"));
      }
      exercise(check,...book.cells);
    }
  });
}

scenario("table keywords determine ordered roles and retain presentation checks",(check,m,r)=>{
  const matrix=result("confusion_matrix(y_true=y_test, y_pred=pred)",
    "array("+text(m).trim().replace(/\s+/g,", ")+")",1);
  const report=args=>code("print(classification_report("+args+"))",text(r));
  check([1,2],matrix,report("y_pred = pred, y_true = y_test, digits=2, target_names=['0','1']"));
  check([1,2],matrix,report("y_test, y_pred=pred,"));
  check([1,2],m,report("y_true=y_test, y_pred=pred"));
  for(const args of ["y_true=pred, y_pred=y_test","y_true=y_test, pred","y_test, y_true=pred",
    "y_true=y_test, y_true=pred","y_pred=pred, y_pred=y_test","y_test, y_pred=pred, y_true=y_test",
    "y_true=y_test, y_pred=pred[idx]","y_true=y_test, y_pred=run()","y_true=y_test, **opts",
    "y_true=y_test, y_pred=pred, labels=[0,1]","y_true=y_test, y_pred=pred, sample_weight=w",
    "y_true=y_test, y_pred=pred, digits=4","y_true=y_test, y_pred=pred, target_names=['1','0']"]){
    check(null,matrix,report(args));
  }
  for(const tail of [", normalize='true'",", labels=names",", digits=2",", **kw"]){
    check(null,{...matrix,source:matrix.source.slice(0,-1)+tail+")"},r);
  }
});

scenario("a literal underline and a numbered step stay attached to their own heading",(check,m,r)=>{
  const titled=(cell,title,line="=".repeat(title.length))=>code(
    "print('"+title+"')\nprint('"+line+"')\n"+cell.source,title+"\n"+line+"\n"+text(cell));
  const a=titled(m,"Confusion Matrix"),b=titled(r,"Classification Report");
  const heading="Step 11: Generate confusion matrix";
  check([3,1],b,markdown(heading),a);
  check(null,b,markdown(heading+" for fold 2"),a);
  check(null,b,markdown(heading+"\n# New experiment"),a);
  check(null,titled(m,"Classification Report"),b);
  check(null,titled(m,"Confusion Matrix","==="),b);
  check(null,code(a.source,text(a).replace("=","-")),b);
  check(null,code(a.source.replace("print('=","print('================')\nprint('="),text(a)),b);
  check(null,code(a.source.replace("print('=","pred=other\nprint('="),text(a)),b);
});

scenario("an averaged score and its own last expression can bridge two tables",(check,m,r)=>{
  const assignment="s = f1_score(y_test, pred, average='macro')\ns";
  const scalar=(source=assignment,value="0.76",run=2)=>result(source,value,run);
  check([1,3],m,scalar(),r);
  check([3,1],r,scalar("precision_score(y_test, pred, average='weighted')"),m);
  for(const src of [assignment.replace("pred","other"),assignment.replace("y_test, pred","pred, y_test"),
    assignment.replace("s =","pred =").replace("\ns","\npred"),assignment.replace("\ns","\nold"),
    assignment.replace("'macro'","get_average()"),assignment.replace("average","labels"),
    assignment.replace("\ns","\ny_test = other\ns"),assignment+"\npred = old"]){
    check(null,m,scalar(src),r);
  }
  check(null,m,scalar(assignment,"0.76",3),r);
  check(null,m,scalar(assignment,"1.7"),r);
  check(null,m,code(assignment,"0.76\n"),r);
});

scenario("direct averaged labels agree with the function, mode and saved line",(check,m,r)=>{
  const src=r.source+"\nprint('Micro F1:', f1_score(y_test, pred, average='micro'))"+
    "\nprint('Macro F1', f1_score(y_test, pred, average='macro'))";
  const out=text(r)+"Micro F1: 0.79\nMacro F1 0.76\n";
  check([2,1],code(src,out),m);
  for(const bad of [src.replace("'micro'","'macro'"),src.replace("f1_score","precision_score"),
    src.replace("f1_score(y_test, pred","f1_score(y_test, other"),src.replace("average=","labels="),
    src.replace("Macro F1","Train F1"),src.replace("f1_score(","f1_score(update(),")]){
    check(null,code(bad,out),m);
  }
  for(const bad of [out.replace("Macro","Micro"),out.replace("0.79","NaN"),out.replace("0.76"," 0.76")]){
    check(null,code(src,bad),m);
  }
});

scenario("only an imported auxiliary accuracy may have reversed arguments",(check,m,r)=>{
  const imports="from sklearn.metrics import accuracy_score, confusion_matrix, matthews_corrcoef, r2_score\n";
  const src=imports+"print(accuracy_score(pred,y_test))\ncm = "+cm+"\nprint(cm)";
  const out="0.8\n"+text(m);
  check([1,2],code(src,out),r);
  for(const bad of [src.slice(imports.length),src.replace("pred,y_test","pred,y_val"),
    src.replace("accuracy_score(","precision_score("),src.replace("matthews_corrcoef","rewrite"),
    src.replace("cm =","pred = stale\ncm ="),src.replace(cm,"confusion_matrix(pred, y_test)"),
    src.replace("pred,y_test","pred,y_test,sample_weight=w")]){
    check(null,code(bad,out),r);
  }
  check(null,code(src,out),code(r.source.replace("y_test, pred","pred, y_test"),text(r)));
});

scenario("a second prediction has a separate input, output and the same owner",(check,m,r)=>{
  const prep="pred = clf.predict(features)\ntrain_pred = clf.predict(train_features)\n";
  const src=prep+r.source;
  check([2,1],code(src,text(r)),m);
  check(null,m,code(src,text(r)));
  for(const bad of [src.replace("train_pred","pred"),src.replace("train_pred","y_test"),
    src.replace("train_features","features"),src.replace("train_features","load()"),
    src.replace("train_features","pred"),src.replace("clf.predict(train","other.predict(train"),
    src.replace("pred))","train_pred))"),prep+"pred = other\n"+r.source]){
    check(null,code(bad,text(r)),m);
  }
});

scenario("literal binary labels and f-string scores retain each assignment and role",(check,m,r)=>{
  const binary="pred = [1 if p >= 0.5 else 0 for p in probs]\n";
  const src="prec = precision_score(y_test, pred)\nprint(f'Precision: {prec:.2f}')\n"+
    "rec = recall_score(y_test, pred)\nprint(f'Recall: {rec:.2f}')\n"+
    "f = f1_score(y_test, pred)\nprint(f'F1-Score: {f:.2f}')\n"+r.source;
  const out="Precision: 0.81\nRecall: 0.72\nF1-Score: 0.75\n"+text(r);
  const matrix=code(binary+m.source,text(m));
  check([1,2],matrix,code(src,out));
  check(null,r,matrix);
  for(const bad of [binary.replace("for p","for q"),binary.replace("0.5","threshold()"),
    binary.replace("probs","probs if ok"),binary.replace("probs","pred"),binary.replace("probs","y_test"),
    binary.replace("pred =","other ="),binary+"retrain()\n"]){
    check(null,code(bad+m.source,text(m)),r);
  }
  for(const bad of [src.replace("precision_score","recall_score"),src.replace("prec:","other:"),
    src.replace("prec:","change():"),src.replace("y_test","y_val"),src.replace("pred","old"),
    src.replace("f1_score(y_test, pred)","f1_score(y_test, pred, average='micro')")]){
    check(null,matrix,code(bad,out));
  }
  for(const bad of [out.replace("Recall","Precision"),out.replace("0.81","0.810"),out.replace("0.72","1.72")]){
    check(null,matrix,code(src,bad));
  }
});

scenario("only a completed prediction may have the bounded Keras progress line",(check,m,r)=>{
  const src="probs = model.predict(x)\npred = (probs > 0.5).astype(int).flatten()\n"+m.source;
  const bar="━".repeat(20);
  const plain="42/42 "+bar+" 3s 1ms/step\n";
  const styled="\x1b[1m42/42\x1b[0m \x1b[32m"+bar+"\x1b[0m\x1b[37m\x1b[0m \x1b[1m3s\x1b[0m 1ms/step\n";
  for(const progress of ["",plain,styled])check([1,2],code(src,progress+text(m)),r);
  for(const bad of [plain.replace("42/","41/"),plain+plain,plain+"other model\n",
    styled.replace("[32m","[2J"),styled.replace("[32m","[31m"),"\x1b[2J"+plain]){
    check(null,code(src,bad+text(m)),r);
  }
  for(const bad of [m.source,src.replace("(probs >","(old >"),src.replace("int","get_type()"),
    src.replace("0.5","threshold"),src.replace("flatten()","flatten(change())"),
    src.replace("probs =","pred ="),src.replace("pred =","other ="),src.replace("predict(x)","predict(y_test)")]){
    check(null,code(bad,plain+text(m)),r);
  }
});

scenario("chained matrix indexes bind to exact printed entries",(check,m,r)=>{
  const src="cm = "+cm+"\nprint('The confusion matrix is= ')\nprint(cm)\n"+
    "print('TP is ', cm[0][0])\nprint('FP is ', cm[0][1])";
  const [a,b]=text(m).match(/\d+/g);
  const out="The confusion matrix is=\n"+text(m)+"TP is  "+a+"\nFP is  "+b+"\n";
  check([1,2],code(src,out),r);
  for(const bad of [src.replace("cm[0]","old[0]"),src.replace("[0][1]","[0][0]"),
    src.replace("[0][1]","[0][get()]"),src.replace("TP is","Last run"),
    src.replace("matrix is","report is"),src.replace("print(cm)","print(cm)\ncm = old")]){
    check(null,code(bad,out),r);
  }
  check(null,code(src,out.replace("FP is  ","FP is ")),r);
});

test("coordinates on a multiclass matrix do not reduce it to two classes",()=>{
  const {book}=cases().find(c=>c.id==="only-precision-changed");
  const [m,r]=book.cells;
  const src="cm = "+cm+"\nprint(cm)\nprint('TP is ', cm[0][0])\nprint('FN is ', cm[1][0])";
  const log=text(m)+"TP is  8\nFN is  1\n";
  const {checked}=review({...book,cells:[{...code(src,log),execution_count:1},r]});
  assert.equal(checked.length,1);
  assert.equal(checked[0].total,30);
  assert.equal(checked[0].correct,24);
  const binary="pred = [1 if p >= 0.5 else 0 for p in probs]\n";
  assert.deepEqual(review({...book,cells:[{...m,source:binary+m.source},r]}).checked,[]);
});

scenario("a rounded model-labelled score carries its model and the exact operand order",(check,m,r)=>{
  const src="print('SVM Model Accuracy is : ', round(accuracy_score(y_test, pred), 2))";
  const out="SVM Model Accuracy is :  0.80\n";
  assert.equal(describe(src,[out.trim()]).model,"svm");
  check([1,3],m,code(src,out),r);
  const titled=model=>code("print('"+model+" Classification Report:')\n"+r.source,
    model+" Classification Report:\n"+text(r));
  check([1,3],m,code(src,out),titled("SVM"));
  check(null,m,code(src,out),titled("KNN"));
  for(const bad of [src.replace("SVM","Another"),src.replace("pred","old"),src.replace("2","places()"),
    src.replace("y_test, pred","pred, y_test")])check(null,m,code(bad,out),r);
  check(null,m,code(src,out.replace("SVM","KNN")),r);
  check(null,m,code(src,out.replace("0.80","0.801")),r);
});
