// A binary classification lesson is a closed sequence of saved examples.
// Match complete statements to fixed formulas. Never evaluate source or use
// the report's scores to establish provenance.
import {printed as decimal} from "./trace.mjs";
import {statements, variable} from "./links.mjs";

const formulas={
  accuracy:"{tp+tn}{tn+fp+fn+tp}", precision:"{tp}{tp+fp}",
  recall:"{tp}{tp+fn}", f1:"{2*recall*precision}{recall+precision}"
};
const labels={accuracy:"正解率",precision:"精度",recall:"再現率",f1:"f値"};
const scores=Object.keys(formulas);

function text(value){
  if(typeof value==="string")return value.length<=1536 ? value : undefined;
  if(!Array.isArray(value) || value.length>128)return;
  let s="";
  for(const part of value){
    if(typeof part!=="string" || s.length+part.length>1536)return;
    s+=part;
  }
  return s;
}

// A heading may include the corresponding fraction and a short definition.
// Keep both the math and the vocabulary bounded. No free-form Markdown.
function topic(source){
  const lines=source.toLowerCase().split(/\r?\n/).map(s=>s.replace(/[ \t]/g,"")).filter(Boolean);
  if(!lines.length || lines.length>2)return;
  const h=/^#{1,6}(accuracy|precision|recall|f1)(?:score)?(?:\(f値\))?(?:\$\\frac([^$]+)\$)?(正解率|精度|再現率|f値)?$/.exec(lines[0]);
  if(!h || (h[3] && h[3]!==labels[h[1]]) || (h[1]!=="f1" && h[0].includes("(f値)")))return;
  if(h[2] && h[2].replace(/・|\\cdot/g,"*")!==formulas[h[1]])return;
  if(lines.length===1)return h[1];
  const body=lines[1];
  if(h[1]==="f1" && /^(?:精度|適合率)と再現率の調和平均。?$/.test(body))return "f1";
  if(!/^(?:positive|分類|判定|データ|実際|割合|本来|推測|程度|全|中|数|正しく|された|だった|と|の|で|に|すべき|から|どの|できたか|\(tp(?:\+fp)?\))+。?$/.test(body))return;
  if(h[1]==="precision" && body.includes("(tp+fp)") && body.includes("(tp)") && body.includes("割合"))return "precision";
  if(h[1]==="recall" && !body.includes("(") && body.includes("positive") && body.includes("判定"))return "recall";
}

function examples(names,values,args){
  const [tn,fp,fn,tp]=names,[a,b,c,d]=values;
  const precision=d/(d+b),recall=d/(d+c);
  const p="precision_score("+args+")",q="recall_score("+args+")";
  // The harmonic mean and the count-based F1 can round differently.
  return {
    accuracy:["("+tp+"+"+tn+")/("+names.join("+")+")",(d+a)/(a+b+c+d)],
    precision:[tp+"/("+tp+"+"+fp+")",precision],
    recall:[tp+"/("+tp+"+"+fn+")",recall],
    f1:["(2*"+q+"*"+p+")/("+q+"+"+p+")",2*recall*precision/(recall+precision),2*d/(2*d+b+c)]
  };
}

export function checkLesson(cells,start,end,m,r,args){
  if(!Array.isArray(cells) || !Number.isInteger(start) || !Number.isInteger(end) ||
     start<1 || end>cells.length || end<=start || m?.cell!==start || r?.cell!==end ||
     m.n!==2 || !Array.isArray(m.matrix) || m.matrix.length!==2 ||
     !m.matrix.every(row=>Array.isArray(row) && row.length===2) || typeof args!=="string")return false;
  const values=m.matrix.flat(),inputs=args.split(",");
  if(values.length!==4 || !values.every(v=>Number.isSafeInteger(v) && v>=0 && v<1e8) ||
     !values[3] || !(values[0]+values[1]) || inputs.length!==2 || inputs[0]===inputs[1] || !inputs.every(variable))return false;
  const imported=new Set(),seen=new Set();
  let lesson,heading,summary=false;
  for(const cell of cells.slice(start,end-1)){
    const source=text(cell?.source);
    if(!source)return false;
    if(cell.cell_type==="markdown"){
      if(!lesson || heading || cell.execution_count!=null || cell.outputs!=null)return false;
      if(!summary && seen.size && seen.size<scores.length && /^(?:まとめて表示|Metric summary)$/.test(source)){
        summary=true;
        continue;
      }
      heading=topic(source);
      if(!heading)return false;
      continue;
    }
    if(cell.cell_type!=="code" || !Array.isArray(cell.outputs))return false;
    const lines=statements(source);
    if(!lines?.length)return false;
    if(!lesson && !cell.outputs.length){
      for(const line of lines){
        const from=/^from\s+sklearn\.metrics\s+import\s+(\w+(?:\s*,\s*\w+)*)$/.exec(line);
        if(!from)return false;
        for(const name of from[1].split(/\s*,\s*/)){
          if(imported.has(name) || !(name==="classification_report" || scores.some(k=>name===k+"_score")))return false;
          imported.add(name);
        }
      }
      continue;
    }
    // Whitespace may separate tokens, but must never join two identifiers.
    if(lines.length!==2 || lines.some(s=>/\w\s+\w/.test(s)) || cell.outputs.length!==1)return false;
    const [first,last]=lines.map(s=>s.replace(/[ \t]/g,"")),out=cell.outputs[0];
    if(!lesson){
      const names=last.split(",");
      if(names.length!==4 || new Set(names).size!==4 || names.some(n=>!variable(n) || inputs.includes(n)) ||
         first!==last+"=confusion_matrix("+args+").ravel()" ||
         !scores.every(k=>imported.has(k+"_score")) || out?.output_type!=="execute_result" ||
         !Number.isSafeInteger(out.execution_count) || out.execution_count<=0 ||
         out.execution_count!==cell.execution_count || Object.keys(out.data??{}).length!==1 ||
         text(out.data?.["text/plain"])!=="("+values.join(", ")+")")return false;
      lesson=examples(names,values,args);
      continue;
    }
    const key=scores.find(k=>last==="print("+k+"_score("+args+"))");
    if(!key || seen.has(key) || (heading && heading!==key) ||
       out?.output_type!=="stream" || out.name!=="stdout")return false;
    const [expression,manual,score=manual]=lesson[key];
    if(first!=="print("+expression+")" ||
       text(out.text)?.replaceAll("\r\n","\n")!==decimal(manual)+"\n"+decimal(score)+"\n")return false;
    seen.add(key);
    heading=undefined;
  }
  return !heading && seen.size===scores.length;
}
