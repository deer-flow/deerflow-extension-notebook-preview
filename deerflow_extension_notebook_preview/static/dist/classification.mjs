// Read one complete classification_report from one visible stdout stream.
// Keep the original decimal strings. Counts of correct predictions cannot
// generally be recovered from rounded recall and support alone.
import {testPrinted} from "./signals.mjs";

const reserved = /^(?:accuracy|(?:macro|micro|samples|weighted) avg|avg \/ total)$/i;
const fraction = /^(?:0\.[0-9]{1,6}|1\.0{1,6})$/;
const positive = /^[1-9][0-9]{0,7}$/;
const units = value=>Number(value.replace(".",""));

// Keep both endpoints: implementations can round a half step either way.
// The caps on precision, rows and support keep every product below 2^53.
function possibleHits(value, support, scale) {
  const centre = 2*units(value);
  return [
    Math.max(0,Math.ceil((centre-1)*support/(2*scale))),
    Math.min(support,Math.floor((centre+1)*support/(2*scale)))
  ];
}

// F1 is the harmonic mean of precision and recall. Work in half units of
// the last decimal place, allowing all three scores to be rounded.
function possibleF1([p,r,f]) {
  const x = Math.max(0,2*p-1), y = Math.max(0,2*r-1);
  return 2*x*y <= (2*f+1)*(x+y) &&
    2*(2*p+1)*(2*r+1) >= (2*f-1)*(2*p+2*r+2);
}

function read(cell, includeMetrics = false) {
  if (cell.limited || cell.omitted || cell.outputs.length !== 1) return;
  const [out] = cell.outputs;
  if (out.output_type !== "stream" || out.name !== "stdout" || out.text !== cell.visible[0]) return;
  const text = out.text.replace(/\r\n/g,"\n");
  if (text.length > 20000 ||
      /[\p{Cf}\p{Cc}\p{Z}\p{Default_Ignorable_Code_Point}]/u.test(text.replace(/[ \n]/g,""))) return;
  const raw = text.trim().split("\n");
  const lines = raw.map(line=>line.trim().replace(/ +/g," "));
  const maxRows=includeMetrics ? 100 : 40;
  if (lines.length > maxRows+6 || lines[0] !== "precision recall f1-score support" || lines[1] !== "") return;
  const split = lines.indexOf("",2);
  if (split < 4 || split > maxRows+2) return;
  let digits;
  const score = token => {
    if (!fraction.test(token)) return false;
    digits ??= token.length-2;
    return token.length === digits+2;
  };
  const names = new Set(), rows = [], sums = [0,0,0], weightedSums = [0,0,0];
  let total = 0, minHits = 0, maxHits = 0;
  let minPredictions = 0, maxPredictions = 0, requiredErrors = 0;
  for (let i=2;i<split;i++) {
    const cells = lines[i].split(" ");
    const label = cells.slice(0,-4).join(" ");
    const [precision,recall,f1,support] = cells.slice(-4);
    const key = label.normalize("NFC");
    if (!label || label.length>96 || names.has(key) || reserved.test(label) ||
        !raw[i].trimStart().startsWith(label+" ") ||
        !positive.test(support) || ![precision,recall,f1].every(score)) return;
    const metrics = [precision,recall,f1].map(units);
    const [min,max] = possibleHits(recall,Number(support),10**digits);
    if (min>max || !possibleF1(metrics)) return;
    // Precision bounds the size of each predicted class. All predicted
    // counts must sum to the same total as the actual counts.
    const centre=2*metrics[0], scale=2*10**digits;
    const low=Math.max(min,Math.ceil(min*scale/(centre+1)));
    const high=centre ? Math.floor(max*scale/(centre-1)) : 4000000000;
    if (low>high) return;
    // False positives and false negatives for this class are disjoint.
    // Even their lower bound cannot exceed the total number of mistakes.
    requiredErrors=Math.max(requiredErrors,low+Number(support)-2*max);
    minPredictions+=low;
    maxPredictions+=Math.min(high,4000000000);
    minHits += min;
    maxHits += max;
    metrics.forEach((v,j)=>{
      sums[j] += v;
      weightedSums[j] += v*Number(support);
    });
    names.add(key);
    rows.push(includeMetrics ? {label, precision, recall, f1, support:Number(support)} :
      {label, recall, support:Number(support)});
    total += Number(support);
    if(total>4000000000)return;
  }
  if (total<minPredictions || total>maxPredictions) return;
  const tail = lines.slice(split+1);
  // Accuracy and weighted recall can round to opposite sides of a tie.
  // Require a common possible integer count, including legacy summaries.
  const common = (...values) => {
    let low=minHits, high=maxHits;
    for (const value of values) {
      const [a,b]=possibleHits(value,total,10**digits);
      low=Math.max(low,a);
      high=Math.min(high,b);
    }
    return low<=high;
  };
  // Rounding each row and the mean independently can cost one last-place unit.
  const mean = (line, name, weighted) => {
    if (!line.startsWith(name+" ")) return false;
    const values = line.slice(name.length+1).split(" ");
    if (values.length!==4 || values[3]!==String(total) || !values.slice(0,3).every(score)) return false;
    const n = weighted ? total : rows.length;
    return (weighted ? weightedSums : sums).every((sum,j)=>Math.abs(sum-units(values[j])*n)<=n);
  };
  // Older reports have no accuracy line. Never substitute avg / total.
  if (tail.length===1 && mean(tail[0],"avg / total",true) && common(tail[0].split(" ")[4]))
    return {rows, digits, accuracy:null};
  if (tail.length!==3 || !mean(tail[1],"macro avg",false) || !mean(tail[2],"weighted avg",true)) return;
  // Some historical reports print a micro average without an accuracy line.
  // A micro average need not be accuracy. Leave accuracy unknown.
  if (includeMetrics && tail[0].startsWith("micro avg ")) {
    const micro = tail[0].split(" ").slice(2);
    if (micro.length!==4 || !micro.slice(0,3).every(score) || micro[3]!==String(total) ||
        !possibleF1(micro.slice(0,3).map(units)) || !common(micro[1],tail[2].split(" ")[3])) return;
    return {rows, digits, accuracy:null};
  }
  const parts = tail[0].split(" ");
  if (requiredErrors>total-minHits) return;
  if (parts.length!==3 || parts[0]!=="accuracy" || !score(parts[1]) || parts[2]!==String(total) ||
      !common(parts[1],tail[2].split(" ")[3])) return;
  if (!includeMetrics) return {rows, digits, accuracy:parts[1]};
  // Show how much rounded accuracy and per-class recall together constrain
  // the diagonal, even when the matrix is missing. This is a bound only.
  const [low,high]=possibleHits(parts[1],total,10**digits);
  const bounds={minCorrect:Math.max(low,minHits),maxCorrect:Math.min(high,maxHits),total};
  return {rows, digits, accuracy:parts[1], bounds};
}

export function readClassificationReport(text) {
  if (typeof text!=="string") return;
  return read({outputs:[{output_type:"stream", name:"stdout", text}], visible:[text]}, true);
}

export function compareClassification(a,b) {
  const x = read(a);
  if (!x) return;
  const y = read(b);
  if (!y || x.digits!==y.digits || x.rows.length!==y.rows.length) return;
  const rows = [];
  for (const [i,{label, support, recall:before}] of x.rows.entries()) {
    const other = y.rows[i];
    if (label!==other.label || support!==other.support) return;
    const after = other.recall;
    // Exactly one digit before the point and identical fractional widths.
    const kind = before===after ? "same" : before>after ? "lower" : "higher";
    rows.push({label,support,before,after,kind});
  }
  return {accuracy:[x.accuracy,y.accuracy],rows};
}

export function checkFloor(report, threshold) {
  if (typeof threshold!=="string" || !/^(?:0|1|0?\.\d{1,6}|1\.0{1,6})$/.test(threshold)) return null;
  const checks=report.rows.map(r=>testPrinted({tokens:[r.before,r.after]},">=",threshold).outcomes);
  return {checks, outcomes:[0,1].map(i=>checks.every(result=>result[i]))};
}

export function classificationPanel(parent, report, t, add, titles) {
  const block = add(parent,"div");
  block.dataset.classification = "";
  const {rows,accuracy} = report;
  const [a,b] = accuracy;
  const heading = add(block,"div");
  add(heading,"strong",t("Recall by class","各类别召回率"));
  const available = a!==null && b!==null;
  const score = available && a===b ? t("Same printed accuracy · ","打印准确率相同 · ")+a :
    t("Printed accuracy · ","打印准确率 · ")+(a??"—")+" → "+(b??"—");
  add(heading,"span",score).dataset.accuracy = "";
  if (!available) add(block,"small",t("A dash means no accuracy was printed.","横线表示未打印准确率。"));
  const rule = add(block,"div");
  rule.className = "recall-floor";
  const label = add(rule,"label",t("All classes ≥ ","所有类别 ≥ "));
  const input = add(label,"input");
  input.type = "text";
  input.inputMode = "decimal";
  input.maxLength = 48;
  input.placeholder = "0–1";
  input.dataset.recallFloor = "";
  const answer = add(rule,"output");
  answer.setAttribute("aria-live","polite");
  const table = add(block,"table");
  table.setAttribute("aria-label",t("Printed recall by class","各类别打印召回率"));
  const header = add(table,"tr");
  for (const name of [t("Class","类别"),...titles,t("Change","变化")]) add(header,"th",name).scope="col";
  const cells = rows.map(r=>{
    const tr = add(table,"tr");
    tr.dataset.recall = r.kind;
    const key = add(tr,"th");
    key.scope = "row";
    add(key,"bdi",r.label);
    add(key,"small",t("Support ","支持数 ")+r.support);
    const values = [r.before,r.after].map(v=>add(tr,"td",v));
    const diff = Number(r.after.replace(".",""))-Number(r.before.replace(".",""));
    const delta = add(tr,"td",diff===0 ? "—" :
      (diff>0?"+":"−")+(Math.abs(diff)/10**(r.before.length-2)).toFixed(r.before.length-2));
    delta.dataset.delta = "";
    return values;
  });
  const yes = t("Yes","是"), no = t("No","否");
  function update() {
    const value = input.value.trim().replace(",",".");
    const trial = checkFloor(report,value);
    answer.textContent = trial ? trial.outcomes.map(met=>met?yes:no).join(" → ") :
      value ? t("Enter 0 to 1","请输入 0 到 1") : t("Try a threshold","试设阈值");
    input.setAttribute("aria-invalid",String(!!value && !trial));
    cells.forEach((cols,i)=>cols.forEach((td,j)=>{
      td.querySelector("small")?.remove();
      if (trial && !trial.checks[i][j]) add(td,"small",t("Below","低于阈值"));
    }));
  }
  input.oninput=update;
  update();
  add(block,"small",t(
    "Only printed values are compared. Rounding can hide changes. Equal supports do not establish that the same examples were used.",
    "只比较打印的数值。舍入可能掩盖变化，支持数相同也不代表样本相同。"));
}
