// Check a complete binary-classification walkthrough, without evaluating
// Python. Restrict both endpoints first. A coincidental numeric match alone
// cannot justify passing through unknown code or another model's outputs.
import {statements, variable, binding, tableCall} from "./links.mjs";
import {printed} from "./trace.mjs";
import {checkLesson} from "./walkthrough.mjs";
import {checkHeatmap} from "./heatmap.mjs";

function linesOf(value) {
  if(typeof value==="string")return value;
  if(!Array.isArray(value) || value.length>4096 || value.some(x=>typeof x!=="string"))return;
  return value.join("");
}
function scalar(cell,result){
  if(cell.outputs?.length!==1)return;
  const [o]=cell.outputs;
  if(!result && o?.output_type==="stream" && o.name==="stdout")return linesOf(o.text)?.trim();
  if(result && o?.output_type==="execute_result" && o.execution_count===cell.execution_count &&
     Object.keys(o.data??{}).length===1)return linesOf(o.data["text/plain"])?.trim();
}
function direct(lines,row){
  if(!lines || lines.length<1 || lines.length>2)return false;
  const first=binding.exec(lines[0]);
  const printed=/^print\s*\(\s*(.+?)\s*\)$/.exec(lines.at(-1))?.[1] ?? lines.at(-1);
  if(first ? (lines.length!==2 || printed!==first[1]) : lines.length!==1)return false;
  const call=tableCall(first ? first[2] : printed);
  return !!call && call.args===row.args && call.api===row.api && call.matrix===!!row.block.matrix;
}
function equation(line){
  const canonical=line.toLowerCase().replace(/^ *\* +/,"")
    .replaceAll("true positive (tp)","tp").replaceAll("false positive (fp)","fp")
    .replaceAll("false negative (fn)","fn").replaceAll(" ","");
  return ["precision=tp/(tp+fp)","recall=tp/(tp+fn)",
    "f-measure=(2*precision*recall)/(precision+recall)",
    "f1=2*tp/(2*tp+fp+fn)"].includes(canonical);
}
function lessonText(cell,text){
  if(cell.cell_type==="raw")return equation(text);
  if(/^(?:#{1,6}\s*)?(?:точность|полнота|f1 на основе точности и полноты\.?)$/i.test(text))return true;
  if(!/\b(?:precision|recall|f1|f-measure|classification report)\b/i.test(text) ||
     /[^A-Za-z0-9_\r\n \t()#+*/.,?!:'"…—%=-]|\b(?:split|fold|training|train|testing|test|baseline|rerun|validation|instead of using|next|(?:another|other|new|different) (?:model|data|dataset|classifier)|svm|tree|forest|knn|logistic|experiment)\b/i.test(text))return false;
  return text.split(/\r?\n/).every(line=>line.includes("=") ? equation(line) :
    !/^ *(?:#|\*\*)/.test(line) ||
    /^ *(?:#{1,6} *|\*\*)(?:the )?(?:precision|recall|f1|f-measure|classification report)\b/i.test(line));
}

// For positive class k, recompute the displayed scalar from the same
// 2x2 counts. sklearn versions can round the harmonic mean differently.
function ratios(matrix,k,kind) {
  const tp=matrix[k][k],fp=matrix[1-k][k],fn=matrix[k][1-k];
  const p=tp/(tp+fp),r=tp/(tp+fn);
  if(kind==="precision")return [p];
  if(kind==="recall")return [r];
  return [2*tp/(2*tp+fp+fn), 2*p*r/(p+r)];
}
function scalarLesson(span,m,args,api,alias){
  const operands=args.split(",");
  const seen=new Set(),written=new Set();
  for(const cell of span){
    const src=linesOf(cell.source).trim();
    if(cell.cell_type!=="code"){
      if(!lessonText(cell,src))return false;
      continue;
    }
    const lines=statements(linesOf(cell.source));
    if(!lines || !lines.length || lines.length>2)return false;
    const dest=binding.exec(lines[0]);
    const call=dest ? dest[2] : lines[0];
    const hit=/^(metrics\.)?(precision|recall|f1)_score\(\s*(\w+)\s*,\s*(\w+)\s*(?:,\s*(?:pos_label\s*=\s*([01])|average\s*=\s*(['"])binary\6)\s*)?\)$/.exec(call);
    if(!hit){
      if(dest || lines.length!==1 || !alias || api!=="metrics.")return false;
      const tally=/^sum\(\[1 if (\w+)\[0\] == \1\[1\] else 0 for \1 in zip\((\w+), *(\w+)\)\]\)$/.exec(call);
      const identity=tally && variable(tally[1]) && !operands.includes(tally[1]) &&
        tally[2]+","+tally[3]===args;
      const diagonal=call===alias+".diagonal().sum()";
      if((!identity && !diagonal) || scalar(cell,true)!==String(m[0][0]+m[1][1]))return false;
      continue;
    }
    if((hit[1]??"")!==api || hit[3]+","+hit[4]!==args)return false;
    const kind=hit[2], k=Number(hit[5]??1), values=ratios(m,k,kind).filter(Number.isFinite);
    if(!values.length || seen.has(kind+k))return false;
    seen.add(kind+k);
    if(!dest){
      const value=scalar(cell,true);
      if(lines.length!==1 || !values.some(v=>printed(v)===value))return false;
      continue;
    }
    if(!variable(dest[1]) || operands.includes(dest[1]) || written.has(dest[1]) || dest[1]===alias)return false;
    written.add(dest[1]);
    // No Python f-string evaluation: only a label, a known name and a
    // fixed decimal width, with no interpolation or format operators.
    const fmt=/^print\(f(['"])(Precision|Recall|F-Measure|F1): \{(\w+):\.([1-6])f\}\1\)$/i.exec(lines[1]);
    if(lines.length!==2 || !fmt || fmt[3]!==dest[1] || fmt[2].toLowerCase().replace("f-measure","f1")!==kind)return false;
    const saved=scalar(cell,false);
    if(!values.some(v=>saved===fmt[2]+": "+printed(v,fmt[4])))return false;
  }
  return ["precision","recall","f1"].every(k=>seen.has(k+"1"));
}

export function metricPath(cells,a,b){
  const m=a?.block,r=b?.block;
  if(!m?.matrix || !r?.rows || m.n!==2 || r.n!==2 || a.api!==b.api || a.args!==b.args ||
     !["","metrics."].includes(a.api) || r.rows.some((v,i)=>v.label!==String(i)))return;
  const start=m.cell,end=r.cell;
  const span=cells.slice(start,end-1);
  const steps=[{index:start,order:a.order,writes:[]}];
  for(const [j,c] of span.entries()){
    const src=linesOf(c.source);
    if(!src || src.length>4096 || /[\p{Cf}\u2028\u2029\x00-\x08\x0b\x0c\x0e-\x1f]|\r(?!\n)/u.test(src))return;
    if(c.cell_type==="code"){
      if(!Array.isArray(c.outputs) || c.outputs.some(o=>!o || typeof o!=="object"))return;
      steps.push({index:start+j+1,order:c.execution_count,writes:[]});
    }else if(c.execution_count!=null || (c.outputs!=null && (!Array.isArray(c.outputs) || c.outputs.length)))return;
  }
  const first=statements(linesOf(cells[start-1].source));
  if(!direct(first,a) || !direct(statements(linesOf(cells[end-1].source)),b))return;
  const alias=binding.exec(first[0])?.[1];
  const params=[cells,start,end,m,r,a.args];
  const method=scalarLesson(span,m.matrix,a.args,a.api,alias)?"scalars":
    a.api==="" && !alias && checkLesson(...params)?"formulas":
    a.api==="" && alias && checkHeatmap(...params)?"heatmap":null;
  if(method)return {method,steps};
}
