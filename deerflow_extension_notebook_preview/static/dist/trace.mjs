// Static provenance for a small subset of Python. A saved value may cross
// cells only through statements whose reads and writes we can account for.
import {statements, variable, tableCall, score, metricImport, binding, matches,
  describe, isMetricHeading} from "./links.mjs";

import {prepareMetrics, summaryMetrics} from "./precomputed.mjs";

export const horizon=24;

function lookup(name,history){
  for(let i=history.length-1;i>=0;i--){
    const step=history[i];
    if(step.writes.includes(name))return step.defs?.get(name);
  }
}

// Keep the original creation site even through result aliases. Only metric
// calls, direct aliases of known results and exact metric imports are inert.
export function definitions(source,history,index,run,scope){
  const lines=statements(source);
  if(!lines || lines.length>16)return;
  // A numbered, comment-only code cell is a real execution step. It
  // has no bindings but still participates in every order check.
  if(!lines.length && !source.trim().startsWith("#"))return;
  const defs=new Map(),from={cell:index,run};
  if(scope.has("metrics") && lines.length===7){
    const bundle=prepareMetrics(source,from);
    if(bundle && ![...bundle.scoreArgs.split(","),bundle.probabilities].some(k=>lookup(k,history))){
      for(const value of bundle.defs.values())value.proven=true;
      return bundle;
    }
  }
  let scoreArgs;
  const reads=new Set();
  for(const line of lines){
    if(metricImport(line))continue;
    const a=binding.exec(line);
    if(!a || !variable(a[1]) || defs.has(a[1]) || reads.has(a[1]))return;
    const [,dest,rhs]=a;
    const s=score.exec(rhs);
    let value;
    if(s){
      if(!variable(s[1]) || !variable(s[2]) || s[1]===s[2])return;
      value={stat:rhs.split("_")[0],args:s[1]+","+s[2],from};
    }else if(variable(rhs)){
      value=defs.get(rhs) || lookup(rhs,history);
      if(!value || rhs===dest)return;
    }else{
      const call=tableCall(rhs);
      if(!call)return;
      value={...call,from,proven:imported(call,scope)};
    }
    const names=value.args.split(",");
    if(names.some(k=>k===dest || defs.has(k) || lookup(k,history)))return;
    if(value.stat){
      if(scoreArgs && scoreArgs!==value.args)return;
      scoreArgs=value.args;
    }
    names.forEach(k=>reads.add(k));
    defs.set(dest,value);
  }
  return {defs,records:[],scoreArgs,writes:[...defs.keys()]};
}

export function displays(source,trace,expression,history,index,run){
  const lines=statements(source);
  const ref=lines?.length===1 && (expression ? /^(\w+)$/.exec(lines[0]) :
    /^print\s*\(\s*(?:(['"])([A-Za-z0-9 _-]{1,48}(?:>|:)? *(?:\\n){0,2})\1\s*,\s*)?(\w+)\s*\)$/.exec(lines[0]));
  const name=ref && (expression ? ref[1] : ref[3]);
  const saved=name && lookup(name,history);
  if(saved){
    const prefix=expression ? "" : ref[2] || "";
    const block=trace.at(-1);
    if(saved.stat){
      if(saved.precomputed)return;
      if(trace.length!==1 || prefix.includes("\\"))return;
      if(typeof block!=="string" || (prefix && !block.startsWith(prefix+" ")))return;
      const label=prefix.trimEnd().toLowerCase().replace(/ *(?:--?>|:)$/,"").replace(/[ _]score$/,"");
      if(label && label!=="score" && label!==saved.stat)return;
      const v=block.slice(prefix.length).trim();
      if(!/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(v) || !(Number(v)<=1))return;
      return {records:[],scoreArgs:saved.args,writes:[]};
    }
    if(prefix){
      if(!prefix.endsWith("\\n") || trace.length!==2)return;
      const title=prefix.replace(/(?:\\n)+$/,"").trim();
      const topic=title.replace(/ *(?:--?>|:)$/,"").toLowerCase();
      if(trace[0]!==title || topic!==(saved.matrix?"confusion matrix":"classification report"))return;
    }else if(trace.length!==1)return;
    if(!matches(saved,block) || expression!==block.raw.startsWith("array("))return;
    return {records:[{block,args:saved.args,api:saved.api,from:saved.from,proven:saved.proven,precomputed:saved.precomputed}],writes:[]};
  }
  if(!expression && lines?.length===5){
    const multi=summaryMetrics(source,trace,name=>lookup(name,history));
    if(multi)return multi;
  }
  const plan=describe(source,trace,expression);
  if(!plan)return;
  if(plan.reads?.some(key=>history.some(step=>step.writes.includes(key))))return;
  if(plan.writes.includes("metrics") && !plan.prepared &&
     history.some(step=>step.row?.api==="metrics." && !step.row.proven))return;
  for(const record of plan.records){
    if(record.args.split(",").some(key=>lookup(key,history) && !plan.writes.includes(key)))return;
  }
  if(lines?.length>1)for(const line of lines){
    const stat=/^print\s*\(\s*(?:(['"])[^'"]*\1\s*,\s*)?(\w+)\s*\)$/.exec(line)?.[2];
    const input=stat && !plan.writes.includes(stat) && lookup(stat,history);
    if(!input)continue;
    if(input.precomputed || !input.stat || plan.records.some(r=>r.args!==input.args) || (plan.scoreArgs && plan.scoreArgs!==input.args))return;
    plan.scoreArgs=input.args;
  }
  // A local assignment followed by a display can be printed a second time.
  // Remember it as well so the first display never wins by accident.
  if(plan?.records.length===1 && plan.write){
    const r=plan.records[0];
    plan.defs=new Map([[plan.write,{matrix:!!r.block.matrix,args:r.args,api:r.api,from:{cell:index,run}}]]);
  }
  return plan;
}

// Glossaries may illustrate the four binary outcomes or define metrics in
// multiple languages. Only fixed topic headings and math/list lines qualify.
// Markdown and any reference URLs stay inert; none are followed or rendered.
function glossary(text){
  if(/[\p{Cf}\u2028\u2029<>]|(?:model|test|split|train|fold|valid|predictor|experiment|モデル|学習|検証|比較|分割|訓練|テスト|データ|次の|別の|変更)/iu.test(text))return false;
  const lines=text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  if(!lines.length || lines.length>32)return false;
  const header=/^#{1,6}\s+(?:(?:understanding (?:the )?|plot )?confusion matrix(?:\s*\^+)?|混同行列(?:の評価)?|(?:(?:precision|recall|f1[- ]score|適合率|再現率|F値)(?:\((?:precision|recall|f1-score)\))?[・, &/]{0,3}){1,3})$/i;
  if(!header.test(lines[0]))return false;
  const body=lines.slice(1);
  if(/^\[\[(?:TN,FP|TP,FN)\],\[(?:FN,TP|FP,TN)\]\]$/.test(body.join("").replace(/[ `]/g,"")))return true;
  if(body.length===1 && /^\[Confusion Matrix[\w &\[\]:-]{1,90}\]\(https:\/\/[a-z0-9./_-]{1,200}\)$/i.test(body[0]))return true;
  return body.every(line=>header.test(line) ||
    /^(?:[-*]\s+|`)(?:[\p{Script=Han}\p{Script=Hiragana}、。FTPN値 0-9 .,*=（）()+/%`-]+)$/u.test(line) &&
    /[=/%]/.test(line) && /\d/.test(line));
}

// An explicit backward reference to the matrix may span a short explanatory
// paragraph. No Markdown headings, links, code, new experiments or splits.
export function caption(text,last){
  if(isMetricHeading(text))return true;
  if(text && last?.row && text.length<=300){
    // A report first, then a short description of the documented matrix
    // function. Never resolve a reference or render the Markdown.
    if(last.row.block.rows && /^混同行列[（(]Confusion Matrix[）)]/.test(text.trim())){
      const tail=text.trim().slice("混同行列（Confusion Matrix）".length);
      // A bounded glossary, not arbitrary prose around a familiar URL.
      const doc=/\[confusion_matrix\]\(\(?https?:\/\/scikit-learn\.org\/stable\/modules\/generated\/sklearn\.metrics\.confusion_matrix\.html\)/;
      if(doc.test(tail) && !tail.replace(doc,"").replace(/(?:scikit-learn|matplotlib|推定|結果|理解|便利|計算|可視化|[ぁ-ん、。， ])/gu,""))return true;
    }
  }
  if(!text || !last?.row?.block.matrix || text.length>1536)return false;
  if(glossary(text))return true;
  if(text.length>384)return false;
  const prose=text.trim();
  return /^(?:(?:the )?(?:above|previous|preceding) confusion matrix|(?:as )?shown in the confusion matrix above)\b/i.test(prose) &&
    /^[a-z0-9 ,.%()+/=!-]+$/i.test(prose) &&
    /\b(?:classified|predicted|correctly|misclassified|false positives?|true negatives?)\b/i.test(prose) &&
    !/\b(?:split|fold|test|training|model|dataset|validation|new|another|next|other|different|classifier|experiment|switch|change|now|svm|tree|forest|knn|logistic|run)\b/i.test(prose);
}

export function imported(value,scope){
  if(value.proven!=null)return value.proven;
  if(value.api==="sklearn.metrics.")return scope.has("sklearn.metrics");
  if(value.api==="metrics.")return scope.has("metrics");
  return value.api==="" && scope.has((value.block?.matrix??value.matrix) ? "confusion_matrix":"classification_report");
}

// A separately imported, unqualified name can share sklearn.metrics with
// a qualified call only while that explicit import history stays intact.
export function trackImports(scope,source,run,unique){
  if(!source || !unique || !Number.isSafeInteger(run) || run<=0 ||
    /[\p{Cf};\\]\s*$|'''|"""|\b(?:exec|eval|globals|locals|setattr|delattr|reload)\s*\(|import\s+\*|^\s*[!%]/mu.test(source)){
    scope.clear();return;
  }
  if(scope.get("run")!==run-1)scope.clear();
  scope.set("run",run);
  let called=false;
  for(const line of source.split(/\r?\n/)){
    if(/\b(?:confusion_matrix|classification_report)\s*\(/.test(line))called=true;
    if(called && /^from sklearn(?:\.metrics)? import /.test(line)){scope.clear();return;}
    if(line.trimStart().startsWith("#"))continue;
    if(line.trimEnd()==="import sklearn.metrics"){
      if(called){scope.clear();return;}
      scope.set("sklearn.metrics",true);
      continue;
    }
    const mod=/^from sklearn import (metrics|tree)\s*$/.exec(line);
    if(mod){scope.set(mod[1],true);continue;}
    const names=/^from sklearn\.metrics import ([a-z_]+(?:,\s*[a-z_]+)*)\s*$/.exec(line);
    if(names){for(const k of names[1].split(/,\s*/))if(["confusion_matrix","classification_report"].includes(k))scope.set(k,true);continue;}
    if(/\b(?:def|class)\s+(?:metrics|tree|classification_report|confusion_matrix)\b/.test(line))scope.clear();
    const rest=line.replace(/\b(?:(?:sklearn\.)?metrics\.(?:confusion_matrix|classification_report|(?:accuracy|precision|recall|roc_auc|f1)_score)|tree\.DecisionTreeClassifier|classification_report|confusion_matrix)\s*\(/g,"(");
    if(/\bsklearn\b/.test(rest) && !/^from sklearn(?:\.\w+)* import [\w, ]+$/.test(line))
      scope.delete("sklearn.metrics");
    if(/\b(?:metrics|tree|classification_report|confusion_matrix)\b/.test(rest))scope.clear();
  }
}

export function warningText(text){
  if(!text || text.length>8192)return false;
  const lines=text.replaceAll("\r\n","\n").trimEnd().split("\n");
  if(lines.length%2 || lines.length>12)return false;
  for(let i=0;i<lines.length;i+=2){
    if(/^(?:[\w. :/\\-]{0,512}[\\/])?sklearn[\\/]metrics[\\/]classification\.py:\d{1,6}: UndefinedMetricWarning: Precision and F-score are ill-defined and being set to 0\.0 in labels with no predicted samples\.$/.test(lines[i]) &&
      lines[i+1]==="  'precision', 'predicted', average, warn_for)")continue;
    if(!/^(?:[\w. :/\\-]{0,512}[\\/])?sklearn[\\/]metrics[\\/]_classification\.py:\d{1,6}: UndefinedMetricWarning: Precision (?:and F-score are|is) ill-defined and being set to 0\.0 in labels with no predicted samples\. Use \x60zero_division\x60 parameter to control this behavior\.$/.test(lines[i]) ||
      !/^  _warn_prf\(average, modifier, (?:msg_start|f"\{metric\.capitalize\(\)\} is"), len\(result\)\)$/.test(lines[i+1]))return false;
  }
  return true;
}

// A trailing pandas result can confirm a *printed* matrix, never stand in
// for it. Check the operands, execution number, row and column names and
// every entry of the plain-text view. Ignore the HTML representation.
export function beforeCrossTab(source,item,join,run){
  if(item?.output_type!=="execute_result" || !Number.isSafeInteger(run) ||
     run<1 || item.execution_count!==run || !item.data ||
     Object.keys(item.data).some(k=>k!=="text/plain" && k!=="text/html"))return;
  const lines=statements(source);
  const tab=lines && /^pd\.crosstab\(\s*(\w+)\s*,\s*(\w+)\s*\)$/.exec(lines.at(-1));
  if(!tab)return;
  const raw=join(item.data["text/plain"],16384);
  if(!raw || !/^[a-z0-9_ .\r\n-]+$/.test(raw))return;
  const table=raw.trim().split(/\r?\n/).map(x=>x.trim().split(/ +/));
  const [col,...labels]=table.shift();
  if(col!=="col_0" || labels.length<2 || labels.length>40 || new Set(labels).size!==labels.length ||
     labels.some(x=>!/^-?\d{1,12}(?:\.\d{1,6})?$/.test(x)) ||
     table.shift()?.join("")!=="row_0" || table.length!==labels.length)return;
  if(!table.every((r,i)=>r.shift()===labels[i] && r.length===labels.length &&
    r.every(v=>/^(?:0|[1-9]\d{0,7})$/.test(v))))return;
  return {prefix:lines.slice(0,-1).join("\n"),args:tab[1]+","+tab[2],labels,table};
}

function labeledPlot(source){
  const lines=statements(source);
  if(!lines || lines.at(-1)!=="plt.show()")return;
  lines.pop();
  let model;
  if(lines.at(-1)?.startsWith("plt.title(")){
    const title=/^plt\.title\((['"])(?:(svm|logistic regression|random forest|decision tree|knn|naive bayes) )?confusion matrix\1\)$/i.exec(lines.pop());
    if(!title)return;
    model=title[2]?.toLowerCase();
  }
  const plot=/^ConfusionMatrixDisplay\(\s*confusion_matrix\s*=\s*(\w+)\s*,\s*display_labels\s*=\s*\[([^\]]+)\]\s*\)\.plot\(\)$/.exec(lines.pop());
  if(!plot || !variable(plot[1]) || !lines.some(s=>metricImport(s) && /\bConfusionMatrixDisplay\b/.test(s)))return;
  const labels=plot[2].split(",").map(x=>x.trim());
  if(labels.length>40 || !labels.every(s=>/^(['"])[A-Za-z0-9 _.-]{1,96}\1$/.test(s)))return;
  return {prefix:lines.join("\n"),labels:labels.map(s=>s.slice(1,-1)),variable:plot[1],model};
}

// A saved PNG after the printed table is never used as evidence. Require
// a terminal, read-only rendering of exactly that table and no other MIME.
export function beforePlot(source,item,join){
  const data=item?.data;
  if(!source || item?.output_type!=="display_data" || !data || Object.keys(data).length!==2 ||
     !/^<Figure size \d{1,5}x\d{1,5} with [1-9]\d? Axes>$/.test(join(data["text/plain"],128)))return;
  const png=join(data["image/png"],1048576);
  if(!png || !/^iVBORw0KGgo[A-Za-z0-9+/\r\n]+={0,2}$/.test(png.trimEnd()))return;
  if(source.includes('ConfusionMatrixDisplay('))return labeledPlot(source);
  if(source.includes("sns.heatmap(")){
    // Only skip a terminal, integer-annotated plot of the variable just
    // printed. The independently parsed matrix remains the sole input.
    const all=statements(source);
    if(!all || all.length<9)return;
    const plot=all.splice(-7);
    if(plot[0]!=="import seaborn as sns" || plot[1]!=="import matplotlib.pyplot as plt" ||
       !/^plt\.figure\(figsize=\(\d{1,2}, *\d{1,2}\)\)$/.test(plot[2]))return;
    const heat=/^sns\.heatmap\((\w+), *annot=True, *fmt=['"]d['"], *cmap=['"][a-zA-Z]{1,24}['"]\)$/.exec(plot[3]);
    if(!heat || !variable(heat[1]) || ["plt","sns"].includes(heat[1]) ||
       !/^plt\.xlabel\(['"]Predicted['"]\)$/.test(plot[4]) ||
       !/^plt\.ylabel\(['"]True['"]\)$/.test(plot[5]) || plot[6]!=="plt.show()")return;
    return {prefix:all.join("\n"),variable:heat[1]};
  }
  const lines=source.replaceAll("\r\n","\n").split("\n").filter(x=>x.trim()).map(x=>x.trimEnd());
  const start=lines.findIndex(x=>/^plt\.(?:figure|imshow)\(/.test(x));
  if(start<2 || lines.at(-1)!=="plt.show()")return;
  const prefix=lines.splice(0,start).join("\n");
  const matrix=lines.find(s=>s.startsWith("plt.imshow("));
  const name=/^plt\.imshow\((\w+)(?:,\s*cmap=(['"])[a-zA-Z0-9_]{1,32}\2)?\)$/.exec(matrix)?.[1];
  if(!name || !variable(name))return;
  const program=statements(prefix);
  if(!program?.some(s=>{const a=binding.exec(s);return a && a[1]===name && tableCall(a[2])?.matrix;}))return;
  const literal=/^plt\.(?:title|xlabel|ylabel)\((['"])[a-zA-Z _-]{1,60}\1\)$/;
  const loop=(a,b,c)=>{
    if(!a || !b || !c)return false;
    const lens=a==="for i in range(len("+name+")):" && b==="    for j in range(len("+name+")):";
    const shape=a==="for i in range("+name+".shape[0]):" && b==="    for j in range("+name+".shape[1]):";
    const prefix="        plt.text(j, i, "+name;
    return (lens || shape) && c.startsWith(prefix) &&
      /^(?:\[i\]\[j\]|\[i, j\]), ha='center', va='center'(?:, color='[a-zA-Z]{1,20}')?\)$/.test(c.slice(prefix.length));
  };
  for(let i=0;i<lines.length-1;i++){
    const s=lines[i];
    if(s===matrix || s==="plt.figure()" || s==="plt.colorbar()" || literal.test(s))continue;
    if(!loop(s,lines[i+1],lines[i+2]))return;
    i+=2;
  }
  return {prefix};
}

export {printed} from "./links.mjs";
