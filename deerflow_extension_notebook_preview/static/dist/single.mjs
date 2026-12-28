// Read untrusted saved output as text. Never evaluate notebook source or MIME data.
import {interval, shapedReport} from "./interval.mjs";
import {nearbyPrediction,inspectArguments} from "./operands.mjs";
import {scorecard,checkFollowingScores} from "./scorecard.mjs";
import {checkSummary} from "./precomputed.mjs";
import {metricPath} from "./metric-path.mjs";
import { readClassificationReport } from "./classification.mjs";
import {horizon, definitions, displays, caption, trackImports, warningText, beforePlot, beforeCrossTab, imported} from "./trace.mjs";

const cap = 8 * 1024 * 1024;
function join(parts, max) {
  if (typeof parts === "string") return parts.length <= max ? parts : null;
  if (!Array.isArray(parts) || parts.length > 32768) return null;
  let result = "";
  for (const part of parts) {
    if (typeof part !== "string" || result.length + part.length > max) return null;
    result += part;
  }
  return result;
}

// Only plain square integer arrays are eligible. Python's repr may wrap a
// single row across many lines. Never fill in a suppressed or partial row.
function matrix(raw) {
  const repr = raw.startsWith("array(");
  if (repr) {
    if (!/\]\](?:, *dtype=u?int(?:8|16|32|64))?\)$/.test(raw)) return;
    raw = raw.slice(6,raw.lastIndexOf("]]")+2);
  }
  if (!raw.startsWith("[[") || !raw.endsWith("]]") || /[^0-9 ,\[\]\t\n]/.test(raw)) return;
  const rows = raw.slice(2,-2).split(repr ? /\]\s*,\s*\[/ : /\]\s+\[/, 41);
  if (rows.length<2 || rows.length>40) return;
  let total=0;
  const data=[];
  for (const row of rows) {
    const values = row.trim().split(repr ? /,/ : /\s+/,41).map(s=>s.trim());
    if (values.length!==rows.length || !values.every(s=>/^(?:0|[1-9]\d{0,7})$/.test(s))) return;
    const counts=values.map(Number);
    const n=sum(counts);
    if (!n || n>99999999) return;
    total+=n;
    data.push(counts);
  }
  return {matrix:data,n:rows.length,total};
}
const sum = a=>a.reduce((s,n)=>s+n,0);
const starts = /^(?:[^\[\]\x00-\x1f]{0,159}[ \t:=])?((?:array\()?\[\[)/;
const header = /^ *precision +recall +f1-score +support *$/;
function readBlock(lines,i,limited) {
  const first=lines[i].trim();
  const match=starts.exec(first);
  if (match) {
    const index=first.indexOf(match[1]);
    let raw=first.slice(index);
    const end=raw.startsWith("array(") ? ")" : "]]";
    for (let j=i;j<Math.min(lines.length,i+1024);j++) {
      if (j>i) {
        if (!lines[j].trim() || starts.test(lines[j].trim())) return;
        raw+="\n"+lines[j].trimEnd();
      }
      if (raw.length>65536) {limited();return;}
      if (!raw.endsWith(end)) continue;
      const parsed=matrix(raw);
      if (parsed) return {...parsed,raw,end:j,prefix:!!index};
      return;
    }
  } else if (header.test(lines[i])) {
    let pos=i+2;
    while (pos<lines.length && lines[pos].trim() && pos-i<=102) pos++;
    const n=pos-i-2;
    if (n<2 || n>100 || pos+1>=lines.length) return;
    const legacy = lines[pos+1].trimStart().startsWith("avg / total ");
    const end=pos+(legacy?1:3);
    if (end>=lines.length) return;
    const raw=lines.slice(i,end+1).join("\n").trim();
    const parsed=readClassificationReport(raw);
    if (parsed?.rows.length===n) return {...parsed,n,raw,end,prefix:false};
  }
}

// Match displayed decimals to intervals. Include both half-way boundaries.
// Counts and decimal products are bounded; use exact integers for the products.
function fits(text,hits,support) {
  const denominator=BigInt(support);
  const x = 2n*BigInt(hits)*10n**BigInt(text.length-2) -
            2n*BigInt(text.replace(".",""))*denominator;
  return x>=-denominator && x<=denominator;
}

// Equal counts need not identify a class. A compatible association must
// assign every report row to a DIFFERENT matrix row, not just some row.
function possible(edges) {
  const owners=Array(edges.length).fill(-1);
  function assign(i,seen){
    for(const j of edges[i]) {
      if (seen.has(j)) continue;
      seen.add(j);
      if (owners[j]<0 || assign(owners[j],seen)) {
        owners[j]=i;
        return true;
      }
    }
    return false;
  }
  return edges.every((_,i)=>assign(i,new Set()));
}

export function compare(m,r,orderedLabels=false) {
  if (!m?.matrix || !r?.rows || m.n!==r.n) return null;
  const support=m.matrix.map(sum);
  const totals=m.matrix.map((_,j)=>sum(m.matrix.map(row=>row[j])));
  const correct=sum(m.matrix.map((row,i)=>row[i]));
  const total=sum(support);
  const accuracyConflict=r.accuracy===null ? null : !fits(r.accuracy,correct,total);
  const key=a=>a.slice().sort((x,y)=>x-y).join(",");
  const supportConflict=orderedLabels ? r.rows.some((v,i)=>v.support!==support[i]) :
    key(support)!==key(r.rows.map(x=>x.support));
  let recallConflict=null,metricsConflict=null;
  if(!supportConflict) {
    const recall=[],all=[];
    for(const [index,row] of r.rows.entries()){
      const picks=[],full=[];
      for(let j=0;j<m.n;j++){
        const tp=m.matrix[j][j];
        if(orderedLabels && index!==j)continue;
        if(row.support!==support[j] || !fits(row.recall,tp,support[j]))continue;
        picks.push(j);
        // Undefined precision has no unique value across zero_division settings.
        if((!totals[j] || fits(row.precision,tp,totals[j])) &&
           fits(row.f1,2*tp,totals[j]+support[j])) full.push(j);
      }
      recall.push(picks);
      all.push(full);
    }
    recallConflict=!possible(recall);
    metricsConflict=!possible(all);
  }
  return {matrixCell:m.cell,reportCell:r.cell,correct,total,reportAccuracy:r.accuracy,
      accuracyConflict,supportConflict,recallConflict,metricsConflict,undefinedPrecision:totals.includes(0),
    conflict:!!(accuracyConflict||supportConflict||metricsConflict)};
}

const keyword = new Set(("False None True and as assert async await break class continue " +
  "def del elif else except finally for from global if import in is lambda nonlocal " +
  "not or pass raise return try while with yield").split(" "));
const call=/^print[ \t]*\([ \t]*(confusion_matrix|classification_report)[ \t]*\([ \t]*([A-Za-z_]\w*)[ \t]*,[ \t]*([A-Za-z_]\w*)[ \t]*(?:,[ \t]*digits[ \t]*=[ \t]*([1-6])[ \t]*)?\)[ \t]*\)$/;
function expressions(source) {
  if (source===null || /"""|'''|\\[ \t]*\r?\n|\r(?!\n)|[\p{Cf}\u2028\u2029]/u.test(source)) return [];
  return source.replace(/\r\n/g,"\n").split("\n").map(line=>line.split("#",1)[0].trimEnd()).filter(Boolean)
    .map(line=>{
      const hit=call.exec(line);
      if(!hit || keyword.has(hit[2]) || keyword.has(hit[3]) ||
         (hit[4] && hit[1]!=="classification_report"))return null;
      return {matrix:hit[1]==="confusion_matrix",args:hit[2]+","+hit[3],digits:Number(hit[4])};
    });
}

function collect(cell,index,out,budget,history,source,scope){
  const limited=()=>{out.limited=true;};
  const items=cell.outputs;
  if (!Array.isArray(items) || !items.length) {
    const plan=Array.isArray(items) && definitions(source,history,index,cell.execution_count,scope);
    if(plan)return plan;
    if(expressions(source).some(Boolean))out.missing.push(index);
    return;
  }
  out.hasOutput=true;
  if(items.length>2048){limited();return;}
  let plain=true,raw="",chunks=[],newlines=0,failed=false;
  const found=[],trace=[];
  let warning=false,figure,crossTab;
  const expression=Number.isSafeInteger(cell.execution_count) && cell.execution_count>0 &&
    items.length===1 && items[0]?.output_type==="execute_result" &&
    items[0].execution_count===cell.execution_count && Object.keys(items[0].data??{}).length===1;
  function flush() {
    if (!raw) return;
    // A table may straddle stdout records. Locate its first printed
    // character in the original records instead of the combined stream.
    const lines=raw.split("\n",32770);
    const locations=chunks;
    raw="";chunks=[];newlines=0;
    if(lines.length>32768){limited();failed=true;return;}
    let active=0,offset=0;
    const positions=lines.map((s,i)=>{
      const start=offset+s.length-s.trimStart().length;
      while(active+1<locations.length && locations[active+1].offset<=start)active++;
      const part=locations[active];
      offset+=s.length+1;
      return {output:part.output,line:i+1-part.first};
    });
    for(let i=0;i<lines.length-1;i++)lines[i]=lines[i].replace(/\r$/,"");
    for(let i=0;i<lines.length;i++){
      if(!lines[i].trim())continue;
      if(--budget.lines<0){limited();failed=true;return;}
      const parsed=readBlock(lines,i,limited);
      if(!parsed){
        if(trace.length<=64)trace.push(lines[i].trim());
        continue;
      }
      if (--budget.blocks<0){limited();failed=true;return;}
      const block={cell:index,...positions[i],...parsed};
      found.push(block);
      if(trace.length<=64)trace.push(block);
      (block.matrix ? out.matrices : out.reports).push(block);
      i=parsed.end;
    }
  }
  for(const [j,item] of items.entries()){
    if(failed)break;
    const stream=item?.output_type==="stream" && item.name==="stdout";
    if(!stream) {
      if(plain && (j===0 || j===items.length-1) && item?.output_type==="stream" &&
         item.name==="stderr" && warningText(join(item.text,8192))){
        warning=true;continue;
      }
      if(plain && j===items.length-1 && raw){
        figure=beforePlot(source,item,join);
        crossTab=beforeCrossTab(source,item,join,cell.execution_count);
        if(figure || crossTab){source=(figure || crossTab).prefix;continue;}
      }
      plain=false;
      if(item?.output_type==="stream" && item.name==="stderr")continue;
      flush();
      if(item?.output_type==="error"){failed=true;break;}
      if(!["display_data","execute_result"].includes(item?.output_type) ||
         !item.data || !Object.hasOwn(item.data,"text/plain"))continue;
    }
    const value=join(stream ? item.text : item.data["text/plain"],1048576);
    if(value===null || raw.length+value.length>1048576 || (budget.chars-=value.length)<0){
      limited();failed=true;break;
    }
    if(value)chunks.push({offset:raw.length,output:j+1,first:newlines});
    for(let k=0;k<value.length;k++)if(value[k]==="\n")newlines++;
    raw+=value;
    if(!stream)flush();
  }
  if(!failed)flush();
  if(failed || found.length>2)return;
  if((plain || expression) && !found.some(block=>block.prefix)){
    let plan=displays(source,trace,expression,history,index,cell.execution_count);
    if(!plan && plain && !warning && !figure && !crossTab){
      plan=scorecard(source,trace) || shapedReport(source,trace);
      if(plan){
        const reads=plan.reads ?? plan.records[0].args.split(",");
        if(history.some(step=>step.writes.some(key=>reads.includes(key))))return;
      }
    }
    if(plan && (!warning || plan.records.some(r=>!r.block.matrix)) &&
       (!figure || plan.records.some(r=>r.block.matrix))){
      if(figure?.variable || crossTab){
        const [row]=plan.records;
        if(plan.records.length!==1 || !row.block.matrix)return;
        if(figure?.variable && (plan.write!==figure.variable ||
            (row.model && figure.model && row.model!==figure.model)))return;
        if(crossTab && (row.args!==crossTab.args || crossTab.table.length!==row.block.n ||
           !crossTab.table.every((values,i)=>values.every((v,j)=>Number(v)===row.block.matrix[i][j]))))return;
        row.labels=(figure || crossTab).labels;
        row.model??=figure?.model;
      }
      for(const row of plan.records)Object.assign(row,{order:cell.execution_count,warning,figure:!!figure,crossTab:!!crossTab});
      for(const row of plan.records)row.proven=imported(row,scope);
      if(plan.defs)for(const value of plan.defs.values())value.proven=imported(value,scope);
      plan.terminal=!!(figure || crossTab);
      return plan;
    }
  }
  if(!found.length)return;
  const statements=expressions(source);
  const calls=statements.filter(Boolean);
  if(calls.length!==found.length || calls.some((c,i)=>c.matrix!==!!found[i].matrix ||
     (c.digits && c.digits!==found[i].digits)))return;
  const records=found.map((block,i)=>({block,args:calls[i].args,order:cell.execution_count}));
  // Extra statements, warnings or log messages always require reader selection.
  if(records.length===2 && calls[0].args===calls[1].args && calls[0].matrix!==calls[1].matrix &&
     statements.indexOf(calls[1])===statements.indexOf(calls[0])+1) {
    const [m,r]=found[0].matrix ? found : [found[1],found[0]];
    const selected=compare(m,r);
    if(selected)out.suggested.push(selected);
  }
}

export function review(book) {
  if(book?.nbformat!==4 || !Array.isArray(book.cells) || book.cells.length>200)
    throw new TypeError("Expected nbformat 4, up to 200 cells");
  const out={checked:[],suggested:[],matrices:[],reports:[],missing:[],limited:false,hasOutput:false};
  const budget={chars:cap,blocks:100,lines:65536};
  const candidates=[],used=new Map();
  const frequencies=new Map();
  for(const cell of book.cells){
    const n=cell?.execution_count;
    if(cell?.cell_type==="code" && n!=null)frequencies.set(n,(frequencies.get(n)||0)+1);
  }
  const imports=new Map();
  let recent=[],previous;
  function pair(a,b,lesson){
    if(a.args!==b.args || !!a.block.matrix===!!b.block.matrix ||
       (a.model && b.model && a.model!==b.model))return;
    if(a.api!==b.api && (!a.proven || !b.proven))return;
    if((a.series || b.series) && (!a.proven || !b.proven || a.series!==b.series ||
       b.block.cell!==a.block.cell+1))return;
    if((a.shaped || b.shaped) && !lesson?.info?.shape)return;
    const operands=a.args.split(",");
    const [m,r]=a.block.matrix ? [a.block,b.block] : [b.block,a.block];
    const labels=a.labels || b.labels;
    if(labels && (labels.length!==r.n || !labels.every((v,i)=>v===r.rows[i].label)))return;
    const distance=Math.abs(m.cell-r.cell);
    const start=Math.min(a.from?.cell??a.block.cell,b.from?.cell??b.block.cell);
    const steps=lesson?.steps ?? recent.filter(s=>s.index>=start);
    if(distance && (steps[0]?.index!==start || b.block.cell-start>horizon))return;
    // The preparation of the first call may create its prediction vector.
    // No later step (even before the first print) may replace an operand.
    if(steps.some(x=>(x.args && x.args!==a.args) ||
       (x.index!==start && x.writes.some(k=>operands.includes(k)))))return;
    if(new Set([a.model,b.model,...steps.map(s=>s.model)].filter(Boolean)).size>1)return;
    const summaries=steps.filter(s=>s.summary);
    if(a.precomputed || b.precomputed || summaries.length){
      if(!a.precomputed || !b.precomputed || !a.from || a.from!==b.from ||
         summaries.length!==1 || steps.length!==3 || summaries[0]!==steps[1] ||
         r.rows.map(v=>v.label).join(",")!=="0,1" ||
         !checkSummary(summaries[0].summary,m,a.from))return;
    }
    const run=[...steps.map(x=>x.order),b.order];
    if(a.pendingScores || b.pendingScores){
      if(!a.pendingScores || a.block!==r || m.cell!==r.cell+1 ||
         !checkFollowingScores(a.pendingScores,m,book.cells[m.cell],book.cells[m.cell-1]))return;
      run.push(book.cells[m.cell].execution_count);
    }
    const predictor=distance && !a.shaped && !a.prepared && !a.from &&
      nearbyPrediction(book.cells,start,operands[0],operands[1],join,frequencies);
    const stale=run.some(n=>n!=null && (!Number.isSafeInteger(n) || n<=0)) ? "invalid" :
      !distance ? null : run.some(n=>n==null) ? "missing" :
      predictor?.reused || run.some(n=>frequencies.get(n)!==1) ? "reused" :
      run.some((n,i)=>n!==run[0]+i) ? "gap" : null;
    const [actual,predicted]=operands;
    const link={actual,predicted,via:distance===0?"same":distance===1?"adjacent":"bridge",
      skipped:Math.max(0,distance-1),matrixRun:(a.block.matrix ? a.order:b.order)??null,
      reportRun:(a.block.matrix ? b.order:a.order)??null};
    if(a.from && b.from===a.from)link.producer=a.from;
    if(a.from || b.from)link.origins=[...new Set([a.from,b.from].filter(Boolean))];
    if(steps.length>1)link.steps=steps.filter(s=>s.index!==a.block.cell).map(s=>({cell:s.index,run:s.order}));
    if(predictor?.firstPrediction)link.firstPrediction=predictor.firstPrediction;
    if(a.pendingScores){
      link.steps=[{cell:m.cell+1,run:run.at(-1)}];
      link.metricValues=4;
    }else if(a.metricValues || b.metricValues){
      link.metricValues=a.metricValues || b.metricValues;
    }
    if(lesson?.method)link.lesson=lesson.method;
    if(lesson?.info)Object.assign(link,lesson.info);
    if(a.series){
      link.series=a.series;
      link.metricValues=5;
      const row=a.block.matrix ? a:b;
      if(row.captionConflict)Object.assign(link,{captionConflict:true,
        captionMetric:row.captionMetric,captionYear:row.captionYear});
    }
    if(summaries.length)Object.assign(link,{metricValues:4,
      uncheckedAuc:summaries[0].summary.uncheckedAuc});
    if(a.warning || b.warning)link.warning=true;
    if(a.figure || b.figure)link.figure=true;
    if(a.crossTab || b.crossTab)link.crossTab=true;
    if(labels || summaries.length)link.orderedLabels=true;
    candidates.push({m,r,stale,link});
    for(const n of new Set([m.cell,r.cell]))used.set(n,(used.get(n)||0)+1);
  }
  for(const [i,cell] of book.cells.entries()){
    if(!cell || !["code","markdown","raw"].includes(cell.cell_type))throw new TypeError("Invalid cell");
    recent=recent.filter(step=>i+1-step.index<=horizon);
    if(cell.cell_type==="markdown" && cell.execution_count==null && !cell.outputs?.length &&
       caption(join(cell.source,1536),recent.at(-1)))continue;
    const code=cell.cell_type==="code";
    const source=code ? join(cell.source,32768) : null;
    const order=cell.execution_count;
    if(code)trackImports(imports,source,order,frequencies.get(order)===1);
    const plan=code && collect(cell,i+1,out,budget,recent,source,imports);
    if(out.limited)break;
    if(!plan || plan.records.length===2){
      if(plan || out.matrices.at(-1)?.cell===i+1 || out.reports.at(-1)?.cell===i+1)previous=undefined;
      recent=[];
      if(plan)pair(...plan.records);
      continue;
    }
    if(plan.prepared){recent=[];if(plan.records[0])plan.records[0].prepared=true;}
    const row=plan.records[0];
    if(row){

      // A lesson may contain formula cells that end the ordinary trace.
      // Reconstruct the entire interval, keeping the same ambiguity and
      // execution checks as every other candidate. Never jump a table.
      const simple=!row.from && !plan.prepared && !plan.terminal && !row.warning && !row.series;
      let extended;
      if(simple && previous && i+1-previous.block.cell<=horizon){
        extended=interval(book.cells,previous,row);
        if(!extended && !previous.shaped && !recent.some(s=>s.row===previous))
          extended=metricPath(book.cells,previous,row);
        if(extended)pair(previous,row,extended);
      }
      for(const step of recent){
        if(step.row && !(extended && step.row===previous))pair(step.row,row);
      }
      previous=(simple || row.shaped) ? row:undefined;
    }
    if(plan.terminal){recent=[];continue;}
    recent.push({index:i+1,row,order,args:plan.scoreArgs,summary:plan.summary,model:plan.model,writes:plan.writes,defs:plan.defs});
  }
  // An incomplete scan can hide overlaps and must not emit automatic findings.
  if(out.limited) return {...out,checked:[],suggested:[],matrices:[],reports:[]};
  const languages=[book.metadata?.language_info?.name,book.metadata?.kernelspec?.language].filter(x=>x!=null);
  const python=languages.length>0 && languages.every(lang=>typeof lang==="string" && /^python[23]?$/i.test(lang));
  if(python){
    for(const m of out.matrices){
      const index=m.cell;
      if(!out.reports.some(r=>r.cell===index) || out.reports.filter(r=>r.cell===index).length!==1 ||
         out.matrices.filter(t=>t.cell===index).length!==1)continue;
      const cell=book.cells[index-1],prev=book.cells[index-2],n=cell.execution_count;
      if(!Number.isSafeInteger(n) || n<=0 || frequencies.get(n)!==1 || !Array.isArray(cell.outputs) ||
         cell.outputs.length>32 || cell.outputs.some(t=>t?.output_type!=="stream" || t.name!=="stdout"))continue;
      const prior=prev?.cell_type==="code" && prev.execution_count===n-1 && n>1 &&
        frequencies.get(n-1)===1 && Array.isArray(prev.outputs) && !prev.outputs.length &&
        join(prev.source,4096);
      const note=inspectArguments(join(cell.source,8192),index,prior);
      if(note)(out.operandNotes??=[]).push(note);
    }
  }
  for(const {m,r,stale,link} of candidates){
    if(used.get(m.cell)>1 || used.get(r.cell)>1) continue;
    const result=compare(m,r,link.orderedLabels);
    if(result){
      if(stale)out.suggested.push({...result,orderIssue:stale});
      else if(!python || (link.warning && !result.undefinedPrecision))out.suggested.push(result);
      else out.checked.push({...result,link});
    }
  }
  return out;
}
