// Verify the saved steps of a binary classification walkthrough. The caller
// checks execution order and the two endpoints, including their output types.
import {printed} from "./trace.mjs";
import {statements, variable, binding, tableCall, metricImport, isMetricHeading} from "./links.mjs";

function text(value) {
  if(Array.isArray(value) && value.length<=256 && value.every(x=>typeof x==="string" && x.length<=8192))value=value.join("");
  return typeof value==="string" && value.length<=8192 ? value : null;
}

function lesson(source) {
  if(!source || source.length>256 || /[^\x20-\x7e\r\n]/.test(source))return false;
  const line=source.trim().replace(/^#{1,6} +/,"");
  if(isMetricHeading(line) || /^(?:calculate|compute|display) (?:various )?(?:performance|classification) metrics:?$/i.test(line))return true;
  if(/^(?:the )?ravel\(\)(?: method)? (?:is used to flatten|flattens) (?:the )?confusion matrix into a (?:1D|one-dimensional) array\.?$/i.test(line))return true;
  const parts=/^(?:split|unpack) (?:the )?confusion matrix into ([tf][pn](?:, *[tf][pn]){3}):?$/i.exec(line);
  return !!parts && new Set(parts[1].toLowerCase().split(/, */)).size===4;
}

function plot(lines,output,name) {
  // The image is opaque. Check only the single figure envelope and PNG signature.
  const data=output?.data, png=data?.["image/png"];
  if(output?.output_type!=="display_data" || typeof png!=="string" || png.length>1048576 ||
     !png.startsWith("iVBORw0KGgo") || Object.keys(data).length!==2 ||
     !/^<Figure size \d{1,5}x\d{1,5} with [12] Axes>$/.test(text(data["text/plain"])))return false;
  const rows=lines.map(s=>s.replace(/'([A-Za-z0-9_ ]+)'/g,'"$1"').replace(/ *([(),=\[\]]) */g,"$1"));
  if(/^plt\.figure\((?:figsize=\([1-9]\d?,[1-9]\d?\))?\)$/.test(rows[0]))rows.shift();
  const heat=/^sns\.heatmap\((\w+),annot=True,fmt="d"(?:,cmap="[A-Za-z][A-Za-z0-9_]{0,24}")?(?:,xticklabels=\["Predicted Negative","Predicted Positive"\],yticklabels=\["Actual Negative","Actual Positive"\])?\)$/.exec(rows.shift());
  if(heat?.[1]!==name)return false;
  if(rows[0]==='plt.xlabel("Predicted")' && rows[1]==='plt.ylabel("Actual")')rows.splice(0,2);
  if(/^plt\.title\("Confusion Matrix(?: Heatmap)?"\)$/.test(rows[0]))rows.shift();
  return rows.length===1 && rows[0]==="plt.show()";
}

export function checkHeatmap(cells,start,end,m,r,args) {
  if(!Array.isArray(cells) || !Number.isInteger(start) || !Number.isInteger(end) ||
     start<1 || end>cells.length || start>=end || start!==m?.cell || end!==r?.cell ||
     m.n!==2 || !Array.isArray(r.rows) || r.rows.length!==2 || !r.rows.every((row,i)=>row?.label===String(i)) ||
     !Array.isArray(m.matrix) || m.matrix.length!==2 || !m.matrix.every(row=>Array.isArray(row) &&
       row.length===2 && row.every(n=>Number.isSafeInteger(n) && n>=0 && n<1e8)))return false;
  const source=statements(text(cells[start-1]?.source));
  const def=source && binding.exec(source.at(-2));
  const matrix=def && tableCall(def[2]), name=def?.[1];
  if(!matrix?.matrix || matrix.args!==args || !variable(name) || !source.slice(0,-2).every(metricImport) ||
     (source.at(-1)!==name && source.at(-1)!=="print("+name+")"))return false;
  const protectedNames=new Set([...args.split(","),"plt","sns"]);
  if(protectedNames.size!==4 || protectedNames.has(name))return false;
  protectedNames.add(name);

  const [[tn,fp],[fn,tp]]=m.matrix;
  if(!(tn+fp) || !(tp+fp) || !(tp+fn))return false;
  const p=tp/(tp+fp), recall=tp/(tp+fn);
  // Both sklearn formulas occur in saved results. Their final bits may differ.
  const scores={
    accuracy:["Accuracy",(tp+tn)/(tp+tn+fp+fn)], precision:["Precision",p], recall:["Recall",recall],
    f1:["F1 Score",2*tp/(2*tp+fp+fn),p+recall ? 2*p*recall/(p+recall) : 0]
  };
  const counts=[
    ["True Negatives (TN)",tn],["False Positives (FP)",fp],
    ["False Negatives (FN)",fn],["True Positives (TP)",tp]
  ];
  const names=new Map(), bound=new Set(), shown=new Set();
  function bind(key,entry) {
    if(!variable(key) || protectedNames.has(key) || names.has(key) || bound.has(entry))return false;
    names.set(key,entry);
    bound.add(entry);
    return true;
  }

  let plotted=false;
  for(const cell of cells.slice(start,end-1)) {
    const raw=text(cell?.source);
    if(cell?.cell_type==="markdown" && cell.execution_count==null && cell.outputs===undefined && lesson(raw))continue;
    const lines=statements(raw), outputs=cell?.outputs;
    if(cell?.cell_type!=="code" || !lines?.length || !Array.isArray(outputs) || outputs.length>16)return false;
    if(!plotted && outputs.length===1 && plot(lines,outputs[0],name)){plotted=true;continue;}
    let stdout="";
    for(const out of outputs) {
      const part=text(out?.text);
      if(out?.output_type!=="stream" || out.name!=="stdout" || !part || stdout.length+part.length>8192)return false;
      stdout+=part;
    }
    const saved=stdout ? stdout.replace(/\r\n/g,"\n").replace(/\n$/,"").split("\n") : [];
    for(const line of lines) {
      if(metricImport(line))continue;
      const unpack=/^(\w+)\s*,\s*(\w+)\s*,\s*(\w+)\s*,\s*(\w+)\s*=\s*(\w+)\.ravel\(\)$/.exec(line);
      if(unpack) {
        if(unpack[5]!==name || unpack.slice(1,5).join(",").toLowerCase()!=="tn,fp,fn,tp" ||
           !counts.every((entry,i)=>bind(unpack[i+1],entry)))return false;
        continue;
      }
      const score=/^(\w+)\s*=\s*(accuracy|precision|recall|f1)_score\(\s*(\w+)\s*,\s*(\w+)\s*\)$/.exec(line);
      if(score) {
        if(score[3]+","+score[4]!==args || !bind(score[1],scores[score[2]]))return false;
        continue;
      }
      const rounded=/^print\((['"])([A-Za-z0-9 ()]+):\1,\s*round\((\w+),\s*([1-6])\)\)$/.exec(line);
      const call=rounded || /^print\((['"])([A-Za-z0-9 ()]+):\1,\s*(\w+)\)$/.exec(line) ||
        /^print\(f(['"])([A-Za-z0-9 ()]+): \{(\w+)(?::\.([1-6])f)?\}\1\)$/.exec(line);
      const entry=call && names.get(call[3]);
      if(!entry || entry[0]!==call[2] || shown.has(entry) || (counts.includes(entry) && call[4]))return false;
      const value=saved.shift(), matches=entry.slice(1).some(n=>{
        const s=counts.includes(entry) ? String(n) : printed(n,call[4]);
        return value===entry[0]+": "+(rounded ? printed(Number(s)) : s);
      });
      if(!matches)return false;
      shown.add(entry);
    }
    if(saved.length)return false;
  }
  return plotted && shown.size===8;
}
