// A deliberately small grammar for saved Python cells. Bind calls to output
// positions, never to the values of the metrics. Do not execute input code.
const metricNames=new Set(("confusion_matrix classification_report accuracy_score recall_score " +
  "precision_score f1_score roc_auc_score average_precision_score matthews_corrcoef r2_score ConfusionMatrixDisplay").split(" "));
const keywords = new Set(("False None True and as assert async await break class continue " +
  "def del elif else except finally for from global if import in is lambda nonlocal " +
  "not or pass raise return try while with yield print round list metrics skmetrics sklearn").split(" "));
const variable = s=>/^[A-Za-z_]\w{0,99}$/.test(s) && !keywords.has(s) && !metricNames.has(s);
const score = /^(?:accuracy|precision|recall|f1)_score\(\s*(\w+)\s*,\s*(\w+)\s*\)$/;
const averaged=/^(?:precision|recall|f1)_score\(\s*(\w+)\s*,\s*(\w+)\s*,\s*average\s*=\s*(['"])(macro|micro|weighted)\3\s*\)$/;
const scalar = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const metric = /^(?:(?:metrics|skmetrics|sklearn\.metrics)\.)?(confusion_matrix|classification_report)\s*\((.*)\)$/;
const pair = /^\s*(?:(y_true|y_pred)\s*=\s*)?(\w+)\s*,\s*(?:(y_true|y_pred)\s*=\s*)?(\w+)\s*(,.*)?$/;
const imported=/^from\s+sklearn\.metrics\s+import\s+(.+)$/;
const display=/^print\s*\(\s*(.*?)\s*\)$/;
const binding=/^([A-Za-z_]\w*)\s*=\s*(.+)$/;

// Only complete, top-level statements. Join continuations inside an open
// call, but reject magic, suites, hidden controls and multiline strings.
function statements(source) {
  if(!source || source.length>16384 || /[^\S \r\n\t]/.test(source) || /[\p{Cf}\u2028\u2029;\x00-\x08\x0b\x0c\x0e-\x1f]|\r(?!\n)|"""|'''|\\\s*\n/u.test(source))return;
  const lines=[];
  let current="",depth=0;
  for(const raw of source.split(/\r?\n/)){
    const line=raw.split("#",1)[0].trimEnd();
    if(!line)continue;
    if(!depth && /^\s/.test(line))return;
    let quote="";
    for(const c of line){
      if(quote){if(quote===c)quote="";continue;}
      if(c==="'" || c==='"')quote=c;
      if(c==="(")depth++;
      if(c===")")depth--;
      if(depth<0 || depth>4)return;
    }
    if(quote)return;
    current+=(current?" ":"")+line.trim();
    if(current.length>1536 || lines.length>=48)return;
    if(!depth){lines.push(current);current="";}
  }
  if(!depth)return lines;
}
function tableCall(s) {
  const match=metric.exec(s);
  const args=match && pair.exec(match[2]);
  if(!args)return;
  const kind=match[1];
  const [,left,x,right,y,rest=""]=args;
  // Only Python's two positional arguments, a trailing named prediction,
  // or two distinct named roles. Names determine the order, never values.
  const reversed=left==="y_pred";
  if((left || right) && right!==(reversed ? "y_true" : "y_pred"))return;
  const [a,b]=reversed ? [y,x] : [x,y];
  if(!variable(a) || !variable(b) || a===b)return;
  const matrix=kind==="confusion_matrix";
  const item={matrix,args:a+","+b,api:s.slice(0,s.indexOf(kind))};
  let tail=rest.trim();
  if (tail && tail!==",") {
    if(matrix || !tail.startsWith(","))return;
    tail=tail.slice(1).trim().replace(/,\s*$/,"");
    // Literal labels or plain names change presentation only. Never accept
    // labels=, sample_weight=, **options, slicing, calls or normalisation.
    const options=tail.split(/,\s*(?=(?:target_names|digits|zero_division)\s*=)/);
    const used=new Set();
    for(const opt of options){
      const option=/^(\w+)\s*=\s*(.+)$/.exec(opt.trim());
      if(!option || used.has(option[1]))return;
      const [,key,value]=option;
      used.add(key);
      if(key==="digits" && /^[1-6]$/.test(value))item.digits=Number(value);
      else if(key==="target_names"){
        if(/^\[.*\]$/.test(value)){
          const labels=value.slice(1,-1).trim().replace(/,\s*$/,"").split(",").map(s=>s.trim());
          if(!labels.every(s=>/^(['"])[^'"\\]{1,96}\1$/.test(s)))return;
          item.names=labels.map(s=>s.slice(1,-1));
        }else{
          const ref=/^(\w+)(?:\.(?:classes_|target_names))?$/.exec(value);
          if(!ref || !variable(ref[1]))return;
          item.nameSource=value;
        }
      }else if(key!=="zero_division" || !/^[01]$/.test(value))return;
    }
  }
  return item;
}

const heading=/^(?:(svm|logistic regression|random forest|decision tree|knn|naive bayes) )?(confusion matrix|classification report) *:?$/i;
function literal(s){
  const m=/^(['"])([^'"]*)\1$/.exec(s);
  if(m && !/\\(?!n)/.test(m[2]))return m[2].replace(/\\n/g,"\n").trim();
}

function metricImport(line){
  const from=imported.exec(line);
  if(!from)return false;
  const src=from[1], wrapped=src.startsWith("(") && src.endsWith(")");
  const names=(wrapped ? src.slice(1,-1).trim().replace(/,$/,"") : src).split(",");
  return names.every(s=>metricNames.has(s.trim()));
}
function matches(call,block){
  return block && typeof block!=="string" && !!block.matrix===call.matrix &&
    (!call.digits || call.digits===block.digits) &&
    (!call.names || (call.names.length===block.n && call.names.every((name,i)=>name===block.rows[i].label)));
}

// Common estimator construction is allowed only before the first output.
// No user-defined functions, callbacks, unpacking or nested arguments.
const estimators=new Map([
  ["SVC","svm"],["LinearSVC","svm"],["svm.SVC","svm"],["svm.LinearSVC","svm"],
  ["LogisticRegression","logistic regression"],["KNeighborsClassifier","knn"],
  ["DecisionTreeClassifier","decision tree"],["tree.DecisionTreeClassifier","decision tree"],
  ["RandomForestClassifier","random forest"],["GaussianNB","naive bayes"],["MultinomialNB","naive bayes"],
  ["GradientBoostingClassifier","gradient boosting"],["AdaBoostClassifier","adaboost"],["XGBClassifier","xgboost"]
]);
function estimator(rhs){
  const m=/^([\w.]+)\(([^()]*)\)$/.exec(rhs);
  if(!m || !estimators.has(m[1]))return;
  if(!m[2].trim())return estimators.get(m[1]);
  const seen=new Set();
  for(const field of m[2].trim().replace(/,$/,"").split(",")){
    const opt=/^([A-Za-z_]\w*)\s*=\s*(True|False|None|-?\d+(?:\.\d+)?|'[\w.-]+'|"[\w.-]+")$/.exec(field.trim());
    if(!opt || !variable(opt[1]) || seen.has(opt[1]))return;
    seen.add(opt[1]);
  }
  return estimators.get(m[1]);
}

const prediction=/^(\w+)\s*=\s*(\w+)\.predict\(\s*(\w+)\s*\)$/;

// Two narrow prefixes for one printed table. Leave the prediction, table
// call and display in place for the ordinary argument and output checks.
// In particular, a module import is not an inert statement elsewhere.
function tablePrefix(lines){
  if(lines.length!==2 && lines.length!==3)return;
  const printed=display.exec(lines.at(-1))?.[1];
  if(!printed)return;
  const index=lines.indexOf("from sklearn import metrics");
  if(index>=0){
    const call=tableCall(printed);
    if(call?.api!=="metrics." || call.nameSource)return;
    const [truth,pred]=call.args.split(",");
    let reads=[truth,pred];
    if(lines.length===3){
      const step=prediction.exec(lines[1-index]);
      if(!step || step[1]!==pred || step.slice(2).includes(truth))return;
      reads=[truth,step[2],step[3]];
    }
    lines.splice(index,1);
    return {name:"metrics",reads};
  }
  // A fresh truth name may feed an immediately assigned and printed
  // report. Both endpoints must still use that name, never its source.
  if(lines.length!==3)return;
  const alias=binding.exec(lines[0]),result=binding.exec(lines[1]);
  if(!alias || !result || printed!==result[1])return;
  const call=tableCall(result[2]);
  if(!call || call.matrix || call.api || call.nameSource)return;
  const [truth,pred]=call.args.split(",");
  const names=[truth,alias[2],pred,result[1]];
  if(truth!==alias[1] || !names.every(variable) || new Set(names).size!==names.length)return;
  lines.shift();
  return {name:truth,reads:[alias[2],pred],alias:true};
}

// Only the first prediction can feed the table. A second prediction must
// use the same model on a distinct input and write a separate name.
function preparation(lines,writes){
  let owner,proba;
  const init=binding.exec(lines[0]);
  const best=init && /^(\w+)\.best_estimator_$/.exec(init[2]),model=init && estimator(init[2]);
  if(best || model){
    owner=init[1];
    if(!variable(owner))return;
    writes.add(owner);
    lines.shift();
    if(best){
      if(!variable(best[1]) || best[1]===owner)return;
    }else{
      const fit=/^(\w+)\.fit\(\s*(\w+)\s*,\s*(\w+)(?:\.ravel\(\))?\s*\)$/.exec(lines.shift());
      if(!fit || fit[1]!==owner || ![fit[2],fit[3]].every(x=>variable(x) && x!==owner))return;
    }
  }
  // A single, literal binary threshold, with no callbacks or filters.
  const binary=/^(\w+)\s*=\s*\[\s*1\s+if\s+(\w+)\s*>=?\s*0\.\d{1,6}\s+else\s+0\s+for\s+\2\s+in\s+(\w+)\s*\]$/.exec(lines[0]);
  if(binary && !owner){
    const [,predicted,local,source]=binary;
    if(!binary.slice(1).every(variable) || new Set(binary.slice(1)).size!==3)return;
    lines.shift();
    writes.add(predicted);
    return {predicted,binary:true,inputs:[local,source]};
  }
  const predict=prediction.exec(lines[0]);
  if(!predict)return owner ? undefined : {};
  const [,predicted,object,features]=predict;
  if(![predicted,object,features].every(variable) || new Set(predict.slice(1)).size!==3 ||
     (owner && owner!==object))return;
  lines.shift();
  writes.add(predicted);
  const converted=/^(\w+)\s*=\s*\(\s*(\w+)\s*>=?\s*0\.\d{1,6}\s*\)\.astype\(int\)\.flatten\(\)$/.exec(lines[0]);
  if(converted){
    const dest=converted[1];
    if(converted[2]!==predicted || !variable(dest) || predict.includes(dest) ||
       predict.includes("int") || dest==="int")return;
    lines.shift();
    writes.add(dest);
    return {predicted:dest,binary:true,inference:true,inputs:[object,features],model};
  }
  const second=prediction.exec(lines[0]);
  if(second){
    const [,other,estimator,split]=second;
    if(estimator!==object || !variable(other) || !variable(split) ||
       new Set([predicted,object,features,other,split]).size!==5)return;
    lines.shift();
    writes.add(other);
    return {predicted,inputs:[object,features,split],model};
  }
  const probability=/^(\w+)\s*=\s*(\w+)\.predict_proba\(\s*(\w+)\s*\)\[\s*:\s*,\s*1\s*\]$/.exec(lines[0]);
  if(probability){
    proba=probability[1];
    if(!variable(proba) || predict.includes(proba) || probability[2]!==object || probability[3]!==features)return;
    lines.shift();
    writes.add(proba);
  }
  return {predicted,proba,model};
}

// A single completed prediction progress line, with either plain text or
// the exact Keras styling. Never strip arbitrary terminal control sequences.
function progress(line){
  if(typeof line!=="string" || line.length>128)return false;
  return /^([1-9]\d{0,6})\/\1 ━{20} \d{1,5}s \d{1,5}ms\/step$/.test(line) ||
    /^\x1b\[1m([1-9]\d{0,6})\/\1\x1b\[0m \x1b\[32m━{20}\x1b\[0m\x1b\[37m\x1b\[0m \x1b\[1m\d{1,5}s\x1b\[0m \d{1,5}ms\/step$/.test(line);
}

// A literal heading and one bounded integer vector. A NumPy display may
// contain a single interior ellipsis. A list must be completely printed.
function vector(line,label,list){
  if(typeof line!=="string" || line.length>32768 || !line.startsWith(label+" [") || !line.endsWith("]"))return false;
  const tokens=line.slice(label.length+2,-1).trim().split(list ? ", " : / +/,4097);
  const gap=tokens.indexOf("...");
  return tokens.length<=4096 && tokens.every((s,i)=>/^(?:0|[1-9]\d{0,7})$/.test(s) ||
    (!list && i===gap && i>0 && i<tokens.length-1));
}

function formattedScore(body,{dest,kind,average},line){
  const f=/^f(['"])((accuracy|precision|recall|f1)(?:[ -]score)?: )\{(\w+)(\s*\*\s*100)?:\.([1-6])([f%])\}(%?)\1$/i.exec(body);
  if(!f || average || typeof line!=="string")return false;
  const [,,label,title,name,scale,places,format,suffix]=f;
  if(name!==dest || title.toLowerCase()!==kind || !!scale!==!!suffix || (scale && format==="%") ||
     !line.startsWith(label))return false;
  const percent=format==="%" || !!suffix;
  if(percent!==line.endsWith("%"))return false;
  const value=line.slice(label.length,line.length-Number(percent));
  return /^(?:0|[1-9]\d{0,2})\.\d{1,6}$/.test(value) &&
    value.split(".")[1].length===Number(places) && Number(value)<=(percent?100:1);
}

// A trace contains exact table locations and individual non-table lines.
// Distinguish an unexplained log from a label or score printed by the code.
export function describe(source,trace,expression=false) {
  const lines=statements(source);
  if(!lines?.length || trace.length>64)return;
  const setup=!expression && trace.length===1 && tablePrefix(lines);
  let importedAccuracy=false;
  while(lines.length && metricImport(lines[0])){
    if(/\baccuracy_score\b/.test(lines.shift()))importedAccuracy=true;
  }
  const writes=new Set(),prep=preparation(lines,writes);
  if(!prep || !lines.length)return;
  const prepared=!!prep.predicted;
  let index=0,scoreArgs,logs=0,write,operands,label,matrix,vectors=0,auc=false;
  let names,generator,multiple=false;
  let model=prep.model;
  const records=[],pending=new Map(),counts=new Map(),scores=[];
  if(prep.inference && !expression && progress(trace[0]))index++;
  function sameInputs(args){
    if(operands && args!==operands)return false;
    const [a,b]=args.split(",");
    if(!variable(a) || !variable(b) || a===b || (prepared && b!==prep.predicted) || prep.inputs?.includes(a) ||
       writes.has(a) || (!prepared && writes.has(b)) || a===generator || b===generator)return false;
    operands=args;
    return true;
  }
  function printed(s){
    if(!s)return true;
    const h=heading.exec(s.replace(/^--- (Confusion Matrix|Classification Report) ---$/i,"$1")
      .replace(/^The (confusion matrix|classification report) is[=:]$/i,"$1"));
    if(!h || label || trace[index++]!==s)return false;
    if(h[1]){
      const name=h[1].toLowerCase();
      if(model && name!==model)return false;
      model=name;
    }
    label=h[2].toLowerCase();
    return true;
  }
  function acceptScore(args,prefix="",digits,exact=false){
    const value=trace[index++];
    if(typeof value!=="string" || (prefix && !value.startsWith(prefix+" ")) ||
       (args && !sameInputs(args)))return false;
    const text=value.slice(prefix.length).trim();
    if((exact && prefix && value!==prefix+" "+text) || !scalar.test(text) || !Number.isFinite(Number(text)) ||
       (args && (Number(text)<0 || Number(text)>1)) ||
       (digits && (!/^[01]\.\d{1,6}$/.test(text) || text.length>digits+2)))return false;
    logs++;
    if(args)scoreArgs=args;
    return true;
  }
  function entry(s){
    const ref=/^(\w+)\[\s*([01])\s*(?:,|\]\[)\s*([01])\s*\]$/.exec(s);
    if(ref && matrix && ref[1]===matrix.dest && matrix.block.n>=2)
      return matrix.block.matrix[ref[2]][ref[3]];
  }
  // Only a report using this exact local name can consume the class list.
  function useTable(call){
    if(!sameInputs(call.args) || (names && call.nameSource!==names))return false;
    names=undefined;
    return true;
  }
  if(expression){
    // Jupyter displays only the last expression. A local assignment must
    // be followed immediately by the same name, never a second expression.
    if(trace.length!==1 || lines.length>2)return;
    const dest=lines.length===2 ? binding.exec(lines[0]) : null;
    if(lines.length===2 && (!dest || !variable(dest[1]) || lines[1]!==dest[1] || writes.has(dest[1])))return;
    const call=tableCall(dest ? dest[2] : lines[0]),block=trace[0];
    if(call?.matrix && matches(call,block) && (!prep.binary || block.n===2) && block.raw.startsWith("array(")){
      if(dest)writes.add(dest[1]);
      if(!sameInputs(call.args) || prep.proba)return;
      return {records:[{block,args:call.args,api:call.api,model}],prepared,write:dest?.[1],writes:[...writes]};
    }
    const rhs=dest ? dest[2] : lines[0];
    const stat=score.exec(rhs) || averaged.exec(rhs);
    if(dest)writes.add(dest[1]);
    if(prepared || !stat || !acceptScore(stat[1]+","+stat[2]))return;
    return {records,scoreArgs,writes:[...writes]};
  }
  for(const [i,line] of lines.entries()){
    if(metricImport(line))continue;
    const assign=binding.exec(line);
    if(assign){
      const [,dest,rhs]=assign,call=tableCall(rhs);
      if(!variable(dest) || writes.has(dest) || operands?.split(",").includes(dest) || generator===dest)return;
      writes.add(dest);
      if(call){
        if(!useTable(call) || records.length+pending.size>=2)return;
        write=dest;
        pending.set(dest,call);
        continue;
      }
      const classes=/^list\(\s*(\w+)\.class_indices\.keys\(\)\s*\)$/.exec(rhs);
      if(classes){
        if(generator || pending.size || scores.length || (label && label!=="classification report") ||
           !variable(classes[1]) || writes.has(classes[1]) || operands?.split(",").includes(classes[1]))return;
        names=dest;
        generator=classes[1];
        continue;
      }
      if(label || names || pending.size)return;
      const stat=score.exec(rhs) || averaged.exec(rhs);
      if(stat){
        const kind=rhs.split("_",1)[0],average=stat[4];
        if(!sameInputs(stat[1]+","+stat[2]) || scores.length>=4 ||
           scores.some(s=>s.kind===kind && s.average===average))return;
        scores.push({dest,kind,average});
        if(scores.length>1)multiple=true;
        scoreArgs=operands;
        continue;
      }
      const n=entry(rhs);
      if(n===undefined || scores.length || counts.size>=4)return;
      counts.set(dest,n);
      continue;
    }
    const print=display.exec(line);
    if(!print)return;
    let body=print[1],prefix="";
    const text=literal(body);
    if(text!==undefined || !body){
      // Only a separate, exact underline immediately after a bare heading.
      if(label && text==="=".repeat(label.length) &&
         literal(display.exec(lines[i-1])?.[1])?.toLowerCase()===label){
        if(trace[index++]!==text)return;
        continue;
      }
      if((text && scores.length) || !printed(text))return;
      continue;
    }
    const first=/^((['"])[^'"]*\2)\s*,\s*(.+)$/.exec(body);
    if(first){
      prefix=literal(first[1]);
      if(prefix===undefined)return;
      body=first[3];
    }
    // Consume named scores in assignment order. Never use a matching score
    // value to decide which table or variable a line belongs to.
    if(scores.length){
      const {dest,kind,average}=scores.shift();
      if(body===dest){
        if(multiple || kind!=="accuracy"){
          const title=/^(accuracy|precision|recall|f1)(?: score)?(?: \((macro|micro|weighted)\))?:$/i.exec(prefix);
          if(!title || first[1].slice(1,-1)!==prefix ||
             title[1].toLowerCase()!==kind || title[2]?.toLowerCase()!==average)return;
        }else if(prefix && !/^accuracy(?: score)?\s*:?$/i.test(prefix))return;
        if(!acceptScore(scoreArgs,prefix,undefined,multiple || kind!=="accuracy"))return;
      }else{
        if(first || !formattedScore(body,{dest,kind,average},trace[index++]))return;
        logs++;
      }
      continue;
    }
    const rounded=/^round\(\s*(accuracy_score|roc_auc_score)\(\s*(\w+)\s*,\s*(\w+)\s*\)\s*,\s*([1-6])\s*\)$/.exec(body);
    if(rounded){
      const [,metric,truth,value,digits]=rounded,roc=metric==="roc_auc_score";
      const named=/^(svm|logistic regression|random forest|decision tree|knn|naive bayes) model accuracy is *:$/i.exec(prefix);
      if(roc){
        if(auc || value!==prep.proba || !/^roc[-_ ]auc\s*:?$/i.test(prefix))return;
        auc=true;
      }else if(named){
        const name=named[1].toLowerCase();
        if(model && model!==name)return;
        model=name;
        prefix=first[1].slice(1,-1);
      }else if(!/^(?:accuracy(?: score)?|정확도)\s*:?$/i.test(prefix))return;
      if(!acceptScore(truth+","+(roc ? prep.predicted : value),prefix,Number(digits),!!named))return;
      continue;
    }
    const n=counts.get(body) ?? entry(body);
    if(n!==undefined){
      // These captions identify literal coordinates only. Do not infer a
      // positive class, or use these values to decide which tables to link.
      if(/^(?:TP|TN|FP|FN) is$/i.test(prefix))prefix=first[1].slice(1,-1);
      else if(!/^[\p{L}][\p{L} _-]{0,62}:$/u.test(prefix))return;
      if(trace[index++]!==prefix+" "+n)return;
      counts.delete(body);
      continue;
    }
    if(pending.size===2 && (prefix==="Predicted class:" || prefix==="Actual class:")){
      const [a,b]=operands.split(","),list=prefix==="Actual class:";
      if(vectors!==Number(list) || body!==(list?a+".tolist()":b) || !vector(trace[index++],prefix,list))return;
      vectors++;
      continue;
    }
    const averagedCall=averaged.exec(body);
    if(averagedCall){
      const title=/^(macro|micro|weighted) (f1|precision|recall)(?:[ -]score)?:?$/i.exec(prefix);
      if(!title || first[1].slice(1,-1)!==prefix || title[1].toLowerCase()!==averagedCall[4] ||
         title[2].toLowerCase()!==body.split("_",1)[0] ||
         !acceptScore(averagedCall[1]+","+averagedCall[2],prefix,undefined,true))return;
      continue;
    }
    const stat=score.exec(body);
    if(stat || (!writes.has(body) && /^(?:score|accuracy|recall|precision|f1)$/i.test(body))){
      if(prefix && !/^(?:accuracy(?:[ _]score)?|score|precision|recall|f1)\s*:?$/i.test(prefix))return;
      let args=stat ? stat[1]+","+stat[2] : null;
      // Unweighted accuracy is symmetric. Only an immediately following
      // table assignment can establish the order for this auxiliary print.
      if(importedAccuracy && !operands && !prepared && !first && stat && body.startsWith("accuracy_score(")){
        const next=binding.exec(lines[i+1]);
        const table=next && tableCall(next[2]);
        if(table?.args===stat[2]+","+stat[1])args=table.args;
      }
      if(!acceptScore(args,prefix))return;
      continue;
    }
    const call=pending.size ? pending.get(body) : tableCall(body);
    if(!call || !useTable(call) || !printed(prefix) ||
       (label && (label==="confusion matrix")!==call.matrix))return;
    const block=trace[index++];
    if(!matches(call,block) || (prep.binary && block.n!==2) || (block.matrix && block.raw.startsWith("array(")) ||
       records.some(r=>!!r.block.matrix===call.matrix))return;
    if(call.matrix && pending.has(body))matrix={dest:body,block};
    pending.delete(body);
    label=undefined;
    records.push({block,args:call.args,api:call.api,model});
  }
  if(pending.size || counts.size || label || scores.length || names || vectors===1 || (!!prep.proba!==auc) ||
     index!==trace.length || records.length>2 || (!records.length && (prepared || logs!==1)))return;
  if(model)for(const record of records)record.model=model;
  if(setup)writes.add(setup.name);
  const plan={records,prepared:prepared || !!setup?.alias,scoreArgs,model,write,writes:[...writes]};
  if(setup)plan.reads=setup.reads;
  return plan;
}

// Only cross an ordinary metric heading. Free prose may announce another
// test split, dataset or model, even though Markdown itself does not run.
export function isMetricHeading(text){
  if(typeof text!=="string" || text.length>256)return false;
  return /^(?:or (?:a |the )?)?(?:confusion matrix|classification report)[: ]*$/i.test(text.trim()) ||
    /^#{1,6} +print and plot (?:the )?confusion matrix[.:]?$/i.test(text.trim()) ||
    /^(?:#{1,6} +)?step [1-9]\d{0,2}: generate (?:confusion matrix|classification report):?$/i.test(text.trim()) ||
    /^(?:#{1,6}\s*)?(?:\d{1,3}[.)]\s+)?(?:classification (?:metrics|report)|confusion matrix|metrics|evaluation|results|model evaluation|classification results|calculating accuracy metrics)?[ :]*$/i.test(text.trim());
}

export {statements, variable, tableCall, score, metricImport, binding, matches};

// Python's default float print is shortest-roundtrip. An explicit fixed
// precision uses nearest-even on exact halfway values of the binary float.
export function printed(value,digits) {
  if(!digits)return Number.isInteger(value) ? value.toFixed(1) :
    value<1e-4 ? value.toExponential().replace(/e-(\d)$/,"e-0$1") : String(value);
  const d=Number(digits), scale=10**d;
  if(value*2**(d+1)%2===1) {
    const lower=Math.floor(value*scale);
    value=(lower+lower%2)/scale;
  }
  return value.toFixed(d);
}
