// A labelled illustration can explain a saved matrix. It is never a
// candidate output, a source of class names or a copy of the saved counts.
function markdown(cell){
  if(cell?.cell_type!=="markdown" ||
     Object.keys(cell).some(k=>!["cell_type","source","metadata","id"].includes(k)) ||
     (cell.id!==undefined && (typeof cell.id!=="string" || !/^[A-Za-z0-9_-]{1,64}$/.test(cell.id))) ||
     (cell.metadata!==undefined && (!cell.metadata || typeof cell.metadata!=="object" ||
       Array.isArray(cell.metadata) || Object.keys(cell.metadata).length)))return;
  const parts=Array.isArray(cell.source) ? cell.source : [cell.source];
  if(parts.length>256)return;
  let text="";
  for(const s of parts){
    if(typeof s!=="string" || text.length+s.length>16384)return;
    text+=s;
  }
  text=text.replaceAll("\r\n","\n");
  if(/[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}]/u.test(text.replace(/[ \n]/g,"")))return;
  const lines=text.split("\n").map(s=>s.trimEnd());
  if(lines.length>96 || lines.some(s=>s.length>1024 || s.startsWith(" ")))return;
  return lines;
}

const tableTitle=/^#{1,6} +(?:(?:表|混同行列)の見方|how to read (?:the )?(?:table|confusion matrix))$/i;
const exampleTitle=/^#{1,6} +(?:(?:表|混同行列)の例|example confusion matrix|confusion matrix example)$/i;
const english=/^(?:example only|(?:this|the above) (?:table|matrix) is (?:only )?an example|(?:the )?(?:values|numbers|counts)(?: above| in (?:this|the) (?:table|matrix))? are (?:illustrative|examples))(?: only)?\.$/i;
const marker=/(?:^|[（。．])(?:上記の|上の|この)?(?:表|混同行列)(?:の数?値)?は一?例(?:です|である)?[。．]/;
const fraction="\\\\frac\\{\\d{1,8}\\}\\{\\d{1,8}(?:\\+(?:\\d{1,8}|\\\\ldots)){0,40}\\}";
const equation=new RegExp("^\\$\\$"+fraction+"(?: *= *"+fraction+")? *= *(?:0(?:\\.\\d{1,8})?|1(?:\\.0{1,8})?)\\$\\$$");
const subjects=[/表示|例|分類器の設定|誤分類|間違|真のラベル|予測/,/適合率|再現率|分子|分母|対角線|割合/,/\x60classification_report\x60/];

// Keep only short notes on reading class errors, precision/recall and
// the report. Inline formatting has a closed vocabulary, including math.
function explanation(s,topic,labels){
  if(topic===0 && english.test(s))return true;
  if(topic===1 && (equation.test(s) || /^となる[。．]$/.test(s)))return true;
  if(/学習|検証|比較|分割|訓練|試験|次|別|異な|他の|変更|新|実験|評価|再実行|更新|切替|切り替|ではな|ではあり/.test(s))return false;
  const sentences=s.split(/[。．]/).filter(p=>/[^ （）]/.test(p));
  if(!sentences.length || !sentences.every(p=>subjects[topic].test(p)))return false;
  let plain=s.replace(/\$(\d{1,8}|k)\$/g,(_,name)=>labels.includes(name) || (topic===1 && name==="k") ? "数" : "?");
  if(topic===1)plain=plain.replace(/\*\*(?:適合率 \(precision\)|再現率 \(recall\))\*\*/g,"率");
  if(topic===2)plain=plain.replace("\x60classification_report\x60","表");
  return /^[\p{Script=Han}\p{Script=Hiragana}，。．、（） ]+$/u.test(plain.replace(/ラベル|データ|サンプル|クラス/g,"項"));
}

function columns(line,n){
  if(!line?.startsWith("|") || !line.endsWith("|"))return;
  const fields=line.slice(1,-1).split("|").map(s=>s.trim());
  if(fields.length===n+1)return fields;
}
const named=(s,label)=>s===label || s==="$"+label+"$";

export function exampleNotes(cells,start,end,m,r){
  if(!Array.isArray(cells) || !Number.isInteger(start) || !Number.isInteger(end) ||
     start<1 || end>cells.length || end-start<2 || end-start>4 ||
     !Array.isArray(m?.matrix) || !Array.isArray(r?.rows) ||
     (m.cell!==undefined && m.cell!==start) || (r.cell!==undefined && r.cell!==end))return;
  const n=m.matrix.length;
  if(n<2 || n>40 || r.rows.length!==n ||
     (m.n!==undefined && m.n!==n) || (r.n!==undefined && r.n!==n))return;
  const labels=[];
  for(const [i,row] of r.rows.entries()){
    if(typeof row?.label!=="string" || !/^(?:0|[1-9]\d{0,7})$/.test(row.label) ||
       (i && +row.label<=+labels[i-1]))return;
    labels.push(row.label);
  }
  const lines=markdown(cells[start]);
  if(!lines)return;
  const title=lines.shift();
  const marked=exampleTitle.test(title);
  if(!marked && !tableTitle.test(title))return;
  while(lines[0]==="")lines.shift();
  const head=columns(lines.shift(),n),alignment=columns(lines.shift(),n);
  if(!head || !alignment?.every(s=>/^:?-{2,48}:?$/.test(s)))return;
  const axes=/^(?:actual|true) *\/ *predicted$/i.test(head[0]);
  if(!axes){
    const first=/^(?:分類器の予測は|予測ラベルは|predicted(?: class| label)?) +(.+)$/i.exec(head[1]);
    if(head[0] || !first)return;
    head[1]=first[1];
  }
  if(!labels.every((label,j)=>named(head[j+1],label)))return;
  let exampleDiffers=false;
  for(const [i,label] of labels.entries()){
    const row=columns(lines.shift(),n),saved=m.matrix[i];
    if(!row || !Array.isArray(saved) || saved.length!==n)return;
    const name=axes ? row[0] : /^(?:真のラベルは|(?:true|actual)(?: class| label)?) +(.+)$/i.exec(row[0])?.[1];
    if(!named(name,label))return;
    for(let j=0;j<n;j++){
      if(!/^(?:0|[1-9]\d{0,7})$/.test(row[j+1]) || !Number.isSafeInteger(saved[j]) || saved[j]<0)return;
      if(Number(row[j+1])!==saved[j])exampleDiffers=true;
    }
  }
  // Without a blank line, the proposed caption could itself be another
  // table row. Require the illustration marker in the title or first caption.
  if(lines[0])return;
  const captions=lines.filter(Boolean);
  if(!marked && !marker.test(captions[0]) && !english.test(captions[0]))return;
  if(!captions.every(s=>explanation(s,0,labels)))return;
  let last=0;
  for(const cell of cells.slice(start+1,end-1)){
    const note=markdown(cell);
    if(!note)return;
    const heading=note.shift();
    const topic=/^#{1,6} +(?:適合率と再現率|precision and recall)$/i.test(heading) ? 1 :
      /^#{1,6} +(?:classification report|分類レポート)$/i.test(heading) ? 2 : 0;
    if(topic<=last || !note.every(s=>!s || explanation(s,topic,labels)))return;
    last=topic;
  }
  return {exampleDiffers};
}
