import {binding, printed, score, statements, variable} from "./links.mjs";

// A season heading must be printed literally. The stream reader trims
// margins, but the space before a value printed with end="" is significant.
const heading=/^print\s*\(\s*(['"])(([A-Za-z0-9 ]{2,24}) for ([1-9]\d{3})(?:-(\d{2}))? Season: ?)\1\s*(?:,\s*end\s*=\s*(['"])\6\s*)?\)$/;
const displayed=line=>/^print\s*\((.*)\)$/.exec(line)?.[1].trim();
const call=/^(sklearn\.metrics\.)?(\w+)\s*\(\s*(\w+)\s*,\s*(\w+)\s*(,\s*pos_label\s*=\s*0\s*)?\)$/;

function season(line,kind,output,values){
  const hit=heading.exec(line);
  if(!hit)return;
  const [,,label,title,year,end,continued]=hit;
  if(title!==kind || !!continued!==!!values || (end && Number(end)!==(Number(year)+1)%100))return;
  if(values){
    if(!values.some(v=>Number.isFinite(v) && output===label+printed(v)))return;
  }else if(output!==label.trimEnd())return;
  return year;
}

function metric(expression,method,negative=false){
  const hit=call.exec(expression);
  if(!hit || hit[2]!==method || !!hit[5]!==negative)return;
  const [,api="",,a,b]=hit;
  if(!variable(a) || !variable(b) || a===b)return;
  return {api,args:a+","+b};
}

function scores(block){
  if(block?.n!==2 || block.prefix || !block.matrix || !block.raw?.startsWith("[["))return;
  const [[tn,fp],[fn,tp]]=block.matrix;
  if(!(tp+fp) || !(tn+fn))return;
  const p=tp/(tp+fp),r=tp/(tp+fn);
  // sklearn has printed F1 from counts and from the harmonic mean.
  // Accept only the exact float string for one of those expressions.
  return {accuracy:[(tn+tp)/(tn+fp+fn+tp)],recall:[r],specificity:[tn/(tn+fp)],
    precision:[p],f1:[2*tp/(2*tp+fp+fn),2*p*r/(p+r)].filter(Number.isFinite)};
}

// Only an explicit positive class, an optional literal caption and an
// exact value printed right after the matrix in the same stdout stream.
const positive=/^(?:(['"])(([A-Za-z0-9 ]{2,16}): ?)\1\s*,\s*)?(precision|recall|f1)_score\(\s*(\w+)\s*,\s*(\w+)\s*,\s*pos_label\s*=\s*1\s*\)$/;
const kindOf=title=>title.toLowerCase().replace(/ score$/,"");
function inlineScores(lines,trace){
  const [block]=trace,values=scores(block);
  if(!values || trace.length>4 || lines?.length!==trace.length)return;
  const matrix=metric(displayed(lines[0]),"confusion_matrix");
  if(matrix?.api!=="")return;
  const seen=new Set();
  for(let i=1;i<lines.length;i++){
    const match=positive.exec(displayed(lines[i]));
    if(!match)return;
    const [,,label,title,kind,a,b]=match;
    if(seen.has(kind) || (title && kindOf(title)!==kind) || a+","+b!==matrix.args)return;
    if(!values[kind].some(v=>trace[i]===(label ? label+" " : "")+printed(v)))return;
    seen.add(kind);
  }
  return {records:[{block,...matrix,labels:["0","1"],metricValues:seen.size}],writes:[],scoreArgs:matrix.args};
}

function caption(line,expected){
  const hit=/^(['"])([A-Za-z ]{2,24}:?)\1$/.exec(displayed(line));
  if(hit && hit[2].toLowerCase().replace(/:$/,"")===expected)return hit[2];
}

// A report can precede both the matrix and the display of four local
// score variables. The report is provisional until checkFollowingScores.
function pendingReport(lines,[title,block]){
  const imports=new Set(["classification_report","confusion_matrix","accuracy_score",
    "precision_score","recall_score","f1_score"]);
  let i=0;
  while(i<lines.length){
    const list=/^from\s+sklearn\.metrics\s+import\s+([a-z0-9_, ]+)$/.exec(lines[i]);
    if(!list)break;
    for(const name of list[1].split(","))if(!imports.delete(name.trim()))return;
    i++;
  }
  if(imports.size || lines.length-i!==7 || caption(lines.at(-2),"classification report")!==title)return;
  const report=metric(displayed(lines.at(-1)),"classification_report");
  const predict=/^(\w+)\s*=\s*(\w+)\.predict\(\s*(\w+)\s*\)$/.exec(lines[i++]);
  if(report?.api!=="" || !predict)return;
  const [actual,predicted]=report.args.split(","),reads=[actual,predict[2],predict[3]];
  if(predict[1]!==predicted || !reads.every(variable) || new Set([...reads,predicted]).size!==4)return;
  const names={},writes=[predicted];
  for(const line of lines.slice(i,-2)){
    const assign=binding.exec(line),stat=assign && score.exec(assign[2]);
    if(!stat || stat[1]+","+stat[2]!==report.args)return;
    const kind=assign[2].split("_")[0],name=assign[1];
    if(Object.hasOwn(names,kind) || !variable(name) || reads.includes(name) || writes.includes(name))return;
    names[kind]=name;
    writes.push(name);
  }
  const pendingScores={args:report.args,names};
  const row={...report,block,labels:["0","1"],pendingScores,prepared:true};
  return {records:[row],prepared:true,scoreArgs:report.args,reads,writes};
}

function text(value){
  if(Array.isArray(value)){
    if(value.length>128 || !value.every(s=>typeof s==="string" && s.length<=4096))return;
    value=value.join("");
  }
  if(typeof value==="string" && value.length<=4096)return value;
}
function plain(cell){
  if(cell?.cell_type!=="code" || !Array.isArray(cell.outputs) || cell.outputs.length!==1)return;
  const [out]=cell.outputs;
  if(out?.output_type!=="stream" || out.name!=="stdout")return;
  const lines=statements(text(cell.source)),stdout=text(out.text);
  if(lines && stdout)return {lines,stdout:stdout.replaceAll("\r\n","\n").replace(/\n$/,"")};
}

const formatted=/^f(['"])(([A-Za-z0-9 ]{2,16}): )\{(\w+):\.([1-6])f\}\1$/;
export function checkFollowingScores(pending,block,followingCell,matrixCell){
  const values=scores(block),matrix=plain(matrixCell),following=plain(followingCell);
  if(!pending || !values || !matrix || !following || following.lines.length!==4)return false;
  // The intervening cell must contain only the printed matrix. An
  // assignment here could silently replace one of the four saved scores.
  const [first,last]=matrix.lines;
  const title=caption(first,"confusion matrix");
  const call=metric(displayed(title ? last : first),"confusion_matrix");
  if(matrix.lines.length!==(title ? 2 : 1) || call?.api!=="" || call.args!==pending.args ||
     matrix.stdout!==(title ? title+"\n" : "")+block.raw)return false;
  const outputs=following.stdout.split("\n"),seen=new Set();
  if(outputs.length!==4)return false;
  for(const [i,line] of following.lines.entries()){
    const hit=formatted.exec(displayed(line));
    if(!hit)return false;
    const [,,label,heading,name,digits]=hit,kind=kindOf(heading);
    if(seen.has(kind) || !Object.hasOwn(pending.names,kind) || pending.names[kind]!==name ||
       !values[kind].some(v=>outputs[i]===label+printed(v,digits)))return false;
    seen.add(kind);
  }
  return true;
}

export function scorecard(source,trace){
  if(trace.length<2 || trace.length>7)return;
  if(trace[0]?.matrix)return inlineScores(statements(source),trace);
  const block=trace[1];
  if(block?.n!==2 || block.prefix || (trace.length!==2 && trace.length!==7))return;
  const lines=statements(source);
  if(!lines)return;
  if(trace.length===2){
    if(block.digits!==2 || !block.accuracy || block.rows?.[0]?.label!=="0" || block.rows[1]?.label!=="1")return;
    if(lines.length!==3)return pendingReport(lines,trace);
    if(displayed(lines[1])!=="")return;
    const series=season(lines[0],"Classification Report",trace[0]);
    const report=metric(displayed(lines[2]),"classification_report");
    if(series && report)return {records:[{block,series,...report}],writes:[]};
    return;
  }

  const values=scores(block);
  if(!values)return;
  const fields=[
    ["Confusion Matrix","confusion_matrix"],
    ["Accuracy","accuracy_score",values.accuracy],
    ["Recall","recall_score",values.recall],
    ["Specificity","recall_score",values.specificity],
    ["Precision","precision_score",values.precision],
    ["F1","f1_score",values.f1]
  ];
  // Each assignment has exactly two prints. Only the matrix gets a
  // separate heading line, with the five remaining values inline.
  if(lines.length!==3*fields.length)return;
  const row={block,api:"sklearn.metrics.",labels:["0","1"]},writes=[];
  for(const [i,[kind,method,values]] of fields.entries()){
    const assign=binding.exec(lines[3*i]);
    const stat=assign && metric(assign[2],method,kind==="Specificity");
    if(!stat || stat.api!==row.api || (row.args && stat.args!==row.args))return;
    row.args=stat.args;
    const dest=assign[1];
    if(!variable(dest) || writes.includes(dest) || row.args.split(",").includes(dest) ||
       displayed(lines[3*i+2])!==dest)return;
    writes.push(dest);
    const year=season(lines[3*i+1],kind,trace[i ? i+1 : 0],values);
    if(!year)return;
    if(!i)row.series=year;
    else if(year!==row.series){
      // Keep one contradictory auxiliary caption visible to the reader.
      // Any second discrepancy makes the scorecard ambiguous.
      if(row.captionConflict)return;
      Object.assign(row,{captionConflict:true,captionMetric:kind,captionYear:year});
    }
  }
  return {records:[row],writes,write:writes[0],scoreArgs:row.args};
}
