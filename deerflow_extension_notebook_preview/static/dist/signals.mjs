// Compare the saved decimal literals, including trailing precision and units.
// The notebook need not import anything. No thresholds are inferred from code.
function decimal(token) {
  if (typeof token !== "string" || token.length > 48) return null;
  const m = /^([+-]?)(\d+|\d*\.\d+)(?:[Ee]([+-]?\d{1,3}))?$/.exec(token);
  if (!m) return null;
  const exponent = Number(m[3] || 0) - (m[2].split(".")[1]?.length || 0);
  if (Math.abs(exponent) > 324) return null;
  return {digits:BigInt((m[1] === "-" ? "-" : "") + m[2].replace(".", "")), exponent};
}

export function testPrinted(record, op, threshold) {
  if (!["<", "<=", ">", ">="].includes(op)) return null;
  const bound = decimal(threshold);
  const values = record.tokens.map(decimal);
  if (!bound || !values.every(Boolean)) return null;
  const scale = Math.min(bound.exponent, ...values.map(v => v.exponent));
  const exact = v => v.digits * 10n ** BigInt(v.exponent - scale);
  const t = exact(bound);
  const outcomes = values.map(v => {
    const n = exact(v);
    return op === "<" ? n < t : op === "<=" ? n <= t : op === ">" ? n > t : n >= t;
  });
  return {outcomes, kind:outcomes[0] === outcomes[1] ? "stable" : "changed"};
}

// An entire labelled line only. Avoid stderr, composite quantities, rich
// fallbacks, hidden output, stack traces and positional guessing across cells.
function candidates(cell) {
  const found = new Map();
  for (let i=0; i<cell.shown; i++) {
    const out = cell.outputs[i];
    const text = out.output_type === "stream" && out.name === "stdout" ? out.text :
      out.data && Object.keys(out.data).length === 1 ? out.data["text/plain"] : null;
    if (!text) continue;
    if (text.length > 20000 || text !== cell.visible[i]) return new Map();
    const lines = text.split(/\r?\n/);
    if (lines.length > 256) return new Map();
    for (const [j,line] of lines.entries()) {
      const start = /^\s*(\p{L}[\p{L}\p{M}\p{N} .()%_/-]{0,117})(?:[:=]| is )/u.exec(line);
      if (!start) continue;
      const label = start[1].trim();
      const match = line.length <= 200 && !/[\p{Cf}\p{Cc}]/u.test(line) &&
        /^\s*(\S+?)[ ]*(%|ms|s|kg|g|m|cm|mm|Hz|MB|GB|MiB|GiB)?\s*$/u.exec(line.slice(start[0].length));
      const unit = match?.[2] || "";
      const hint = /\((%|ms|s|kg|g|m|cm|mm|Hz|MB|GB|MiB|GiB)\)$/.exec(label);
      if (hint && unit && hint[1] !== unit) {
        found.set(label,null);
        continue;
      }
      // Duplicate labels are ambiguous even if position appears to match.
      found.set(label, found.has(label) || !match || !decimal(match[1]) ? null :
        {label, unit, token:match[1], output:i+1, line:j+1, type:out.output_type});
    }
  }
  return found;
}

export function measurements(a,b) {
  const left = candidates(a), right = candidates(b), result = [];
  for (const [label,x] of left) {
    const y = right.get(label);
    if (!x || !y || x.unit !== y.unit || x.type !== y.type ||
        x.output !== y.output || x.line !== y.line) continue;
    result.push({label, unit:x.unit, output:x.output, line:x.line, tokens:[x.token,y.token]});
    if (result.length === 12) break;
  }
  return result;
}

export function metricPanel(parent, records, t, add, titles) {
  const block = add(parent,"div");
  block.className = "native-data";
  block.dataset.source = "text";
  add(block,"strong",t("Printed measurements","已打印的测量值"));
  const names = add(block,"select");
  names.dataset.metric = "";
  names.setAttribute("aria-label",t("Printed measurement","已打印的测量值"));
  for (const [index,r] of records.entries()) names.add(new Option(r.label, index));
  const values = add(block,"div");
  values.className = "readings";
  const controls = add(block,"div");
  controls.className = "trial-controls";
  const op = add(controls,"select");
  op.dataset.op = "";
  op.setAttribute("aria-label",t("Comparison operator","比较运算符"));
  for (const symbol of [">=",">","<=","<"]) op.add(new Option(symbol,symbol));
  const input = add(controls,"input");
  input.type = "number";
  input.step = "any";
  input.dataset.threshold = "";
  input.placeholder = t("Your threshold","自定阈值");
  input.setAttribute("aria-label",input.placeholder);
  const status = add(controls,"output");
  status.setAttribute("aria-live","polite");
  const source = add(block,"small");
  const current = () => records[names.selectedIndex];
  function update() {
    const trial = testPrinted(current(),op.value,input.value);
    status.dataset.trial = trial?.kind || "unset";
    status.textContent = trial ? trial.outcomes.map(b => b ? t("Yes","是") : t("No","否")).join(" → ") +
      " · " + (trial.kind === "changed" ? t("Crossed","跨过阈值") : t("Same side","同侧")) :
      t("Set a threshold to compare","输入阈值以比较");
  }
  function selectRecord() {
    const r = current();
    input.value = "";
    op.value = ">=";
    values.replaceChildren();
    r.tokens.forEach((token,i)=>{
      const col = add(values,"div");
      add(col,"small",titles[i]);
      add(col,"b",token+(r.unit ? " "+r.unit : ""));
    });
    source.textContent = t("Output "+r.output+", line "+r.line+". This tests printed values only. Rounding can hide a change. The notebook supplies no rule here.",
      "输出 "+r.output+"，第 "+r.line+" 行。仅比较打印的数值，舍入可能掩盖变化。这里的规则由你设定。");
    update();
  }
  names.onchange = selectRecord;
  op.onchange = input.oninput = update;
  selectRecord();
}
