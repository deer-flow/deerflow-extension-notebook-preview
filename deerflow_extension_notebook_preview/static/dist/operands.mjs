// An operand warning is evidence about the calls, never permission to pair
// tables. Use only a single top-level prediction and direct, saved displays.
import {statements,tableCall,variable,binding,metricImport} from "./links.mjs";

const predict=/^(\w+)\s*=\s*(\w+)\.predict\(\s*(\w+)\s*\)$/;
function prediction(line){
  const found=predict.exec(line);
  if(!found || !found.slice(1).every(variable) || new Set(found.slice(1)).size!==3)return;
  return {dest:found[1],model:found[2],features:found[3]};
}
function output(line){
  const print=/^print\(\s*(?:(['"])[a-zA-Z :]+(?:\\n)?\1\s*,\s*)?((?:metrics\.|sklearn\.metrics\.)?(?:confusion_matrix|classification_report)\s*\(.+\))\s*\)$/.exec(line);
  return print && tableCall(print[2]);
}

export function inspectArguments(source,index,prior){
  const lines=statements(source);
  if(!lines?.length || lines.length>24)return;
  const tables=[];
  let assigned,trained,other;
  for(const line of lines){
    const value=prediction(line),call=output(line);
    if(value){
      if(assigned || tables.length || (trained && value.model!==trained))return;
      assigned=value;
    }else if(call){
      tables.push(call);
    }else if(!assigned && !tables.length && /^\w+\s*=\s*[A-Z]\w*\((?:random_state\s*=\s*\d+)?\)$/.test(line)){
      if(trained)return;
      trained=binding.exec(line)[1];
    }else if(!assigned && !tables.length && trained && line.startsWith(trained+".fit(") &&
             /^\w+\.fit\(\s*\w+\s*,\s*\w+\s*\)$/.test(line)){
      continue;
    }else if(!tables.length && !other && /^\w+\s*=\s*accuracy_score\(\s*\w+\s*,\s*\w+\s*\)$/.test(line)){
      other=binding.exec(line)[1];
    }else if(!/^print\((?:f?['"][A-Za-z0-9 ._:{}-]+['"](?:,\s*accuracy_score\(\s*\w+\s*,\s*\w+\s*\))?)?\)$/.test(line))return;
  }
  if(tables.length!==2 || tables[0].matrix===tables[1].matrix)return;
  const [m,r]=tables[0].matrix?tables:[tables[1],tables[0]];
  const [actual,matrixArg]=m.args.split(","),[second,reportArg]=r.args.split(",");
  if(actual!==second || m.api!==r.api || [actual,matrixArg,reportArg].includes(other))return;
  if(assigned && matrixArg!==reportArg && [matrixArg,reportArg].includes(assigned.dest)){
    return {kind:"different",cell:index,matrixArg,reportArg,actual};
  }
  if(!assigned && !trained && matrixArg===reportArg && prior){
    const prev=statements(prior);
    const fresh=prev?.length===1 && prediction(prev[0]);
    if(fresh && ![actual,matrixArg,other].includes(fresh.dest)){
      return {kind:"prior",cell:index,prior:index-1,saved:fresh.dest,used:matrixArg};
    }
  }
}

// Recognise prediction-first argument order across inert imports. A repeated
// run near the producer is separately flagged for reader confirmation.
export function nearbyPrediction(cells,start,actual,predicted,join,frequencies){
  const first=cells[start-1];
  if(!Number.isSafeInteger(first.execution_count))return;
  let transparent=true;
  for(let i=start-2;i>=Math.max(0,start-5);i--){
    const cell=cells[i];
    if(cell?.cell_type!=="code")break;
    const source=join(cell.source,4096);
    if(source===null)return;
    const lines=source.trim()===""?[]:statements(source);
    if(!lines)return;
    for(let n=lines.length-1;n>=0;n--){
      const line=lines[n],p=prediction(line);
      if(p && (p.dest===actual || p.dest===predicted)){
        if(frequencies.get(cell.execution_count)>1)return {reused:true};
        if(p.dest===actual && transparent && n===0 && lines.length===1 &&
           cell.execution_count===first.execution_count-(start-1-i))
          return {firstPrediction:i+1};
        return;
      }
      const a=binding.exec(line);
      if(a && [actual,predicted].includes(a[1]))return;
      if(!metricImport(line))transparent=false;
    }
  }
}
