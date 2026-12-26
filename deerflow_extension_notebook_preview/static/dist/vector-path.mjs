// Verify each complete intervening multiclass score against the matrix.
// The caller binds the endpoints and checks execution order and uniqueness.
import {statements, variable} from "./links.mjs";
import {printed} from "./trace.mjs";

function text(value){
  if(typeof value==="string")return value.length<=2048 ? value : undefined;
  if(!Array.isArray(value) || value.length>128)return;
  let s="";
  for(const part of value){
    if(typeof part!=="string" || s.length+part.length>2048)return;
    s+=part;
  }
  return s;
}

function saved(cell,stream){
  if(!Number.isSafeInteger(cell.execution_count) || cell.execution_count<=0 ||
     !Array.isArray(cell.outputs) || cell.outputs.length!==1)return;
  const [out]=cell.outputs;
  if(stream){
    if(out?.output_type!=="stream" || out.name!=="stdout" ||
       Object.keys(out).some(k=>!["output_type","name","text"].includes(k)))return;
    const raw=text(out.text)?.replaceAll("\r\n","\n");
    if(raw?.endsWith("\n"))return raw.slice(0,-1);
  }else if(out?.output_type==="execute_result" && out.execution_count===cell.execution_count &&
      Object.keys(out).every(k=>["output_type","data","execution_count","metadata"].includes(k)) &&
      Object.keys(out.data??{}).length===1){
    return text(out.data["text/plain"])?.replaceAll("\r\n","\n");
  }
}

// NumPy's default fixed-point vector display rounds to eight places,
// replacing trailing zeroes with alignment spaces. Never accept a prefix,
// ellipsis, nested array or a lower-precision approximation.
function vector(raw,stream,expected){
  const left=stream ? "[" : "array([",right=stream ? "]" : "])";
  if(!raw.startsWith(left) || !raw.endsWith(right))return false;
  const body=raw.slice(left.length,-right.length);
  if(/[^0-9., \n]/.test(body))return false;
  // Skip ranges for which NumPy normally switches to exponent notation.
  const smallest=Math.min(...expected.filter(x=>x>0));
  if(smallest<1e-4 || Math.max(...expected)/smallest>1000)return false;
  const fields=body.trim().split(stream ? /[ \n]+/ : /,/,41);
  return fields.length===expected.length &&
    fields.every((s,i)=>s.trim()===printed(expected[i],8).replace(/0+$/,""));
}

const score=/^((?:(?:metrics|skmetrics|sklearn\.metrics)\.)?)(accuracy|precision|recall|f1)_score\(\s*(\w+)\s*,\s*(\w+)\s*(?:,\s*average\s*=\s*(None|'macro'|"macro")\s*)?\)$/;
const sum=xs=>xs.reduce((a,b)=>a+b,0);

// Short contiguous NumPy means sum in groups of eight. Summing left to
// right instead can change the last displayed digit of the macro score.
function mean(xs){
  if(xs.length<8)return sum(xs)/xs.length;
  const lanes=xs.slice(0,8),end=xs.length-xs.length%8;
  for(let i=8;i<end;i++)lanes[i%8]+=xs[i];
  const [a,b,c,d,e,f,g,h]=lanes;
  let total=((a+b)+(c+d))+((e+f)+(g+h));
  for(let i=end;i<xs.length;i++)total+=xs[i];
  return total/xs.length;
}

export function vectorPath(cells,start,end,m,r,args,api){
  if(!Array.isArray(cells) || !Number.isInteger(start) || !Number.isInteger(end) ||
     start<1 || end>cells.length || end-start<2 || end-start>8 ||
     !((m?.cell===start && r?.cell===end) || (r?.cell===start && m?.cell===end)) ||
     !Number.isInteger(m.n) || m.n<3 || m.n>40 || !Array.isArray(r.rows) || r.rows.length!==m.n ||
     !Array.isArray(m.matrix) || m.matrix.length!==m.n || typeof args!=="string" || args.length>201)return;
  const inputs=args.split(",");
  if(inputs.length!==2 || !inputs.every(variable) || inputs[0]===inputs[1])return;
  const rows=[],cols=Array(m.n).fill(0),hits=[];
  for(const [i,row] of m.matrix.entries()){
    if(!Array.isArray(row) || row.length!==m.n)return;
    for(const [j,count] of row.entries()){
      if(!Number.isSafeInteger(count) || count<0 || count>=1e8)return;
      cols[j]+=count;
    }
    const support=sum(row);
    if(!support || support>=1e8)return;
    rows.push(support);
    hits.push(row[i]);
  }

  const seen=new Set();
  let values=0;
  for(const cell of cells.slice(start,end-1)){
    if(cell?.cell_type!=="code")return;
    const lines=statements(text(cell.source));
    if(!lines?.length || lines.length>2)return;
    const print=/^print\s*\(\s*(.+?)\s*\)$/.exec(lines.at(-1));
    const call=score.exec(print ? print[1] : lines.at(-1));
    if(!call || call[1]!==api || call[3]+","+call[4]!==args)return;
    const kind=call[2],average=call[5];
    if(lines.length===2 && (api || lines[0]!=="from sklearn.metrics import "+kind+"_score"))return;
    if(kind==="accuracy" ? average!==undefined : average===undefined)return;
    if(kind==="precision" && cols.includes(0))return;
    const perClass=average==="None",key=kind+perClass;
    if(seen.has(key))return;
    seen.add(key);
    const raw=saved(cell,!!print);
    if(!raw)return;
    if(kind==="accuracy"){
      if(raw!==printed(sum(hits)/sum(rows)))return;
    }else{
      const ratios=hits.map((x,i)=>kind==="precision" ? x/cols[i] :
        kind==="recall" ? x/rows[i] : 2*x/(rows[i]+cols[i]));
      if(perClass ? !vector(raw,!!print,ratios) : raw!==printed(mean(ratios)))return;
    }
    values+=perClass ? m.n : 1;
  }
  return {values};
}
