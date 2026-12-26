// An explicit origin for a report that prints both input lengths and maps
// consecutive integer classes to display names. Those names are presentation
// only. The prediction is a write, so this report can only start a path.
import {binding,statements,tableCall,variable,matches} from "./links.mjs";
import {vectorPath} from "./vector-path.mjs";
import {exampleNotes} from "./example-notes.mjs";

export function shapedReport(source,trace){
  if(trace.length!==2 || typeof trace[0]!=="string" || !trace[1]?.rows)return;
  const lines=statements(source);
  if(lines?.length!==7 || lines[0]!=="from sklearn.metrics import classification_report")return;
  const assignments=lines.slice(1,5).map(s=>binding.exec(s));
  if(assignments.some(a=>!a || !variable(a[1])))return;
  const [truth,pred,labels,names]=assignments;
  const predict=/^(\w+)\.predict\(\s*(\w+)\s*\)$/.exec(pred[2]);
  const list=/^\[\s*(\d+(?:\s*,\s*\d+){2,39})\s*\]$/.exec(labels[2]);
  const transform=/^(\w+)\.inverse_transform\(\s*(\w+)\s*\)$/.exec(names[2]);
  if(!predict || !list || !transform || transform[2]!==labels[1])return;
  const writes=assignments.map(a=>a[1]);
  const deps=[truth[2],predict[1],predict[2],transform[1]];
  if(!deps.every(variable) || new Set([...writes,...deps]).size!==8)return;
  const shape=/^print\s*\(\s*(\w+)\.shape\s*,\s*(\w+)\.shape\s*\)$/.exec(lines[5]);
  if(!shape || shape[1]!==truth[1] || shape[2]!==pred[1])return;
  const display=/^print\s*\(\s*(.+?)\s*\)$/.exec(lines[6]);
  const call=display && tableCall(display[1]),block=trace[1];
  if(!call || call.matrix || call.api!=="" || call.nameSource!==names[1] ||
     call.args!==truth[1]+","+pred[1] || !matches(call,block))return;
  if(list[1].split(/\s*,\s*/).join(",")!==block.rows.map((_,i)=>i).join(","))return;
  const n=block.rows.reduce((s,row)=>s+row.support,0);
  if(n<=0 || trace[0]!=="("+n+",) ("+n+",)")return;
  return {prepared:true,writes,reads:deps,records:[{block,args:call.args,api:call.api,shaped:n}]};
}

function direct(cell,row){
  const source=cell.source;
  if(Array.isArray(source) && (source.length>32768 || source.some(x=>typeof x!=="string")))return false;
  const lines=statements(Array.isArray(source)?source.join(""):source);
  if(!lines?.length || lines.length>2)return false;
  const kind=row.block.matrix?"confusion_matrix":"classification_report";
  if(lines.length===2 && (row.api || lines[0]!=="from sklearn.metrics import "+kind))return false;
  const text=lines.at(-1),display=/^print\s*\(\s*(.+?)\s*\)$/.exec(text);
  const call=tableCall(display ? display[1]:text);
  return !!call && call.args===row.args && call.api===row.api && matches(call,row.block);
}

// Rebuild every intermediate step. The caller still enforces a single
// uninterrupted execution sequence with no counter reused anywhere.
export function interval(cells,a,b){
  const start=a.block.cell,end=b.block.cell;
  if(start>=end-1 || a.api!==b.api || a.args!==b.args || a.series || b.series ||
     !!a.block.matrix===!!b.block.matrix || !direct(cells[end-1],b) ||
     (!a.shaped && !direct(cells[start-1],a)))return;
  const [m,r]=a.block.matrix?[a.block,b.block]:[b.block,a.block];
  if(m.n!==r.n || (a.shaped && m.total!==a.shaped))return;
  const steps=[{index:start,order:a.order,writes:[]}];
  for(let i=start;i<end-1;i++){
    const c=cells[i];
    if(c?.cell_type==="code")steps.push({index:i+1,order:c.execution_count,writes:[]});
  }
  if(steps.length===1 && a.block.matrix){
    const sample=exampleNotes(cells,start,end,m,r);
    if(sample)return {steps,info:{exampleTable:true,exampleDiffers:sample.exampleDiffers}};
    return;
  }
  const scores=vectorPath(cells,start,end,m,r,a.args,a.api);
  if(scores)return {steps,info:{metricValues:scores.values,...(a.shaped ? {shape:a.shaped}:{})}};
}
