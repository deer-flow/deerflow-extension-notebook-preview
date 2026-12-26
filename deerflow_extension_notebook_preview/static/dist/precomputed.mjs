import {statements, variable, printed} from "./links.mjs";

// Require the entire set in one cell. The probability column belongs
// only to ROC AUC, all other calls must use the same two bare names.
const methods=new Map([
  ["accuracy_score",{stat:"accuracy"}],
  ["roc_auc_score",{stat:"auc"}],
  ["confusion_matrix",{matrix:true}],
  ["classification_report",{matrix:false,digits:2}],
  ["precision_score",{stat:"precision"}],
  ["recall_score",{stat:"recall"}],
  ["f1_score",{stat:"f1"}]
]);
const assignment=/^(\w+)\s*=\s*metrics\.(\w+)\s*\(\s*(\w+)\s*,\s*(\w+)\s*(?:(\[\s*1\s*\])|(,\s*pos_label\s*=\s*1))?\s*\)$/;

export function prepareMetrics(source,from={}){
  const lines=statements(source);
  if(lines?.length!==methods.size)return;
  const defs=new Map(),seen=new Set();
  let actual,predicted,probabilities;
  for(const line of lines){
    const match=assignment.exec(line);
    if(!match)return;
    const [,name,method,a,b,column,positive]=match;
    const spec=methods.get(method);
    if(!spec || seen.has(method) || !variable(name) || defs.has(name))return;
    if((spec.stat==="auc")!==!!column ||
       ["precision","recall","f1"].includes(spec.stat)!==!!positive)return;
    actual??=a;
    if(column)probabilities=b;
    else predicted??=b;
    if(a!==actual || (!column && b!==predicted))return;
    seen.add(method);
    defs.set(name,{...spec,name,api:"metrics.",from,precomputed:true});
  }
  const inputs=[actual,predicted,probabilities];
  if(new Set(inputs).size!==3 || inputs.some(x=>!variable(x) || defs.has(x)))return;
  const scoreArgs=actual+","+predicted;
  for(const def of defs.values())def.args=scoreArgs;
  return {defs,from,probabilities,records:[],scoreArgs,writes:[...defs.keys()]};
}

const display=/^print\s*\(\s*(['"])(([A-Za-z0-9 ]{2,16}): ?)\1\s*,\s*(\w+)\s*\)$/;
function scalar(s){
  if(typeof s!=="string" || s.length>24)return false;
  const value=Number(s);
  return value>=0 && value<=1 && printed(value)===s;
}

// Bind every literal title and its exact stdout line to the original
// assignment. Even equal decimal values cannot substitute for a name.
export function summaryMetrics(source,trace,saved){
  if(trace.length!==5)return;
  const lines=statements(source);
  if(lines?.length!==5)return;
  const summary={uncheckedAuc:true};
  let scoreArgs;
  for(const [i,line] of lines.entries()){
    const match=display.exec(line);
    if(!match)return;
    const [,,label,title,name]=match;
    const def=saved(name);
    if(!def?.precomputed || !def.stat || !def.from || name!==def.name ||
       Object.hasOwn(summary,def.stat) || title.toLowerCase()!==(def.stat==="f1"?"f1 score":def.stat))return;
    summary.from??=def.from;
    scoreArgs??=def.args;
    if(summary.from!==def.from || scoreArgs!==def.args)return;
    const output=trace[i],prefix=label+" ";
    if(typeof output!=="string" || !output.startsWith(prefix))return;
    const value=output.slice(prefix.length);
    if(!scalar(value))return;
    summary[def.stat]=value;
  }
  return {records:[],writes:[],scoreArgs,summary};
}

// An operating point does not determine the area under the ROC curve.
// The AUC above is checked only for display and range, never inferred.
export function checkSummary(summary,block,owner){
  if(!owner || summary?.from!==owner || !summary.uncheckedAuc || !scalar(summary.auc) ||
     block?.n!==2 || !Array.isArray(block.matrix) || block.matrix.length!==2 ||
     !block.matrix.every(row=>Array.isArray(row) && row.length===2 &&
       row.every(n=>Number.isSafeInteger(n) && n>=0) && row[0]+row[1]>0))return false;
  const [[tn,fp],[fn,tp]]=block.matrix;
  if(!(tp+fp) || !(tn+fn))return false;
  const p=tp/(tp+fp),r=tp/(tp+fn);
  return summary.accuracy===printed((tn+tp)/(tn+fp+fn+tp)) &&
    summary.precision===printed(p) && summary.recall===printed(r) &&
    (summary.f1===printed(2*tp/(2*tp+fp+fn)) ||
     (p+r>0 && summary.f1===printed(2*p*r/(p+r))));
}
