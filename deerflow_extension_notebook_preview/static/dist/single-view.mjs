// Read and inspect the file in a disposable module worker. The UI receives
// bounded source excerpts and saved tables, never executable notebook content.
import {maxBytes} from "./parse.mjs";
import {review, compare} from "./single.mjs";

if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  self.onmessage = ({data}) => {
    try {
      if (!(data instanceof ArrayBuffer) || data.byteLength > maxBytes) throw Error();
      const book = JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(data));
      if (book?.nbformat !== 4 || !Array.isArray(book.cells) || book.cells.length > 200) throw Error();
      const result = review(book);
      const sources = book.cells.map(cell => {
        if (cell?.cell_type !== "code") return "";
        const text = Array.isArray(cell.source) ? cell.source.join("") : cell.source;
        if (typeof text !== "string") return "";
        return text.length > 1200 ? text.slice(0,1200)+"…" : text;
      });
      self.postMessage({result,sources});
    } catch {
      self.postMessage(null);
    }
  };
}

export function mountSingle(view, file, {add, button, t, onError}) {
  const panel = add(view, "section");
  panel.dataset.singleReview = "loading";
  panel.tabIndex = -1;
  add(panel, "style", styles);
  add(panel, "bdi", file.name);
  add(panel, "h2", t("Matrix and classification report", "混淆矩阵与分类报告"));
  const status = add(panel, "p", t("Reading saved outputs…", "正在读取已保存的输出…"));
  status.setAttribute("role","status");
  const cell = n => t("Cell ", "单元格 ")+n;

  function explainLink(card, {matrixCell, reportCell, link}, sources) {
    const {actual, predicted, via, skipped, matrixRun, reportRun} = link;
    const cells = [[matrixCell, matrixRun]];
    if (reportCell !== matrixCell) cells.push([reportCell, reportRun]);
    for (const step of [...(link.origins??[]),...(link.steps??[])]) {
      if (!cells.some(([n])=>n===step.cell)) cells.push([step.cell,step.run]);
    }
    cells.sort(([a], [b]) => a - b);
    const reason = link.producer ? t("Two saved results from one cell", "两个结果出自同一单元格") :
      link.origins ? t("Saved result printed later", "后续单元格输出的已保存结果") :
      via === "same" ? t("Same cell", "同一单元格") :
      via === "adjacent" ? t("Adjacent cells", "相邻单元格") :
        t(skipped === 1 ? "1 intervening cell" : skipped+" intervening cells", "中间隔了 "+skipped+" 个单元格");
    const note = add(card, "section");
    note.dataset.autoLink = via;
    add(note, "header", t("Linked automatically", "自动配对")+" · "+reason);
    const names = add(note, "div", t("Both calls pass ", "两次调用均传入 "));
    add(names, "code", actual);
    add(names, "span", t(" first and ", " 作为第一项，"));
    add(names, "code", predicted);
    add(names, "span", t(" second.", " 作为第二项。"));
    if (link.firstPrediction) add(note,"div",t("Check the input order. "+actual+" comes from predict() in cell "+link.firstPrediction+
      " and is passed as ground truth.", "请核对参数顺序。"+actual+" 来自单元格 "+link.firstPrediction+" 的 predict()，却作为真实标签传入。")).dataset.captionWarning="";
    if (link.series) add(note,"div",t("Season "+link.series,"赛季 "+link.series));
    if (link.captionConflict) {
      const flag=add(note,"div",t(link.captionMetric+" says "+link.captionYear+
        ". The matrix and report both say "+link.series+". Check the heading.",
        link.captionMetric+" 的标题写着 "+link.captionYear+"，矩阵和报告均为 "+link.series+"。请核对标题。"));
      flag.dataset.captionWarning="";
    }
    if (link.shape) add(note,"div",t("Both saved input lengths match the "+link.shape+" samples.",
      "保存的两个输入长度均与 "+link.shape+" 个样本一致。"));
    if (link.metricValues) add(note,"div",t(link.metricValues===1 ? "One additional score matches the matrix." :
      link.metricValues+" additional values match the matrix.", "另有 "+link.metricValues+" 个数值与矩阵一致。"));
    if (link.uncheckedAuc) add(note,"div",t("AUC was printed separately. Checking it would require the original prediction scores.",
      "AUC 单独输出。核对 AUC 需要原始预测分数。"));
    if (link.exampleTable) {
      const noteText=link.exampleDiffers ?
        t("The example table in the notes has different counts. Only the two saved outputs were compared.",
          "说明中的示例表与实际计数不同。仅比较两个已保存的输出。") :
        t("I skipped the example table in the notes.", "已跳过说明中的示例表。");
      add(note,"div",noteText).dataset.captionWarning="";
    }
    if (link.warning) add(note, "div", t("sklearn warned that a class had no predicted samples. Precision is undefined for that class.",
      "sklearn 警告某类别没有预测样本，该类别的精确率未定义。"));
    if (link.lesson) add(note, "div", t("I checked the intermediate calculations against the matrix.",
      "已根据混淆矩阵核对中间计算。"));
    if (link.crossTab) add(note, "div", t("The printed cross-tabulation matches the counts and row labels.",
      "交叉表与打印计数和行标签一致。"));
    if (link.figure || link.lesson==="heatmap") add(note, "div", t("I checked the printed counts. The accompanying image was skipped.",
      "已核对打印的计数，未分析附图。"));
    add(note, "div", cells.map(([n, run]) => cell(n) +
      (run == null ? "" : t(" (execution "+run+")", "（执行序号 "+run+"）"))).join(" → "));
    const source = add(note, "details");
    add(source, "summary", t("View saved code", "查看已保存的代码"));
    const excerpts = add(source, "div");
    for (const [n] of cells) {
      const col = add(excerpts, "div");
      add(col, "span", cell(n));
      add(col, "pre", sources[n-1]);
    }
  }

  function pair(parent, item, sources) {
    const card = add(parent, "article");
    const {matrixCell, reportCell, correct, total, reportAccuracy, accuracyConflict,
      supportConflict, recallConflict, metricsConflict, conflict} = item;
    const partial = item.undefinedPrecision || [accuracyConflict,recallConflict,metricsConflict].includes(null);
    card.dataset.singlePair = conflict ? "conflict" : partial ? "partial" : "compatible";
    add(card, "strong", conflict ? t("Conflicting values", "数值有冲突") :
      partial ? t("Partial check", "仅核对了部分数值") : t("No conflict in checked values", "核对的数值未见冲突"));
    const facts = add(card, "div");
    for (const [label, value] of [
      [t("Matrix", "矩阵")+" · "+cell(matrixCell), correct+" / "+total],
      [t("Report accuracy", "报告准确率")+" · "+cell(reportCell), reportAccuracy ?? t("Not printed", "未打印")],
    ]) {
      const col = add(facts, "div");
      add(col, "small", label);
      add(col, "b", value);
    }
    if (accuracyConflict) add(card, "p", t("The diagonal total disagrees with the printed accuracy.",
      "矩阵对角线之和与报告中的准确率不符。"));
    if (item.link?.orderedLabels && (supportConflict || recallConflict || metricsConflict)) {
      add(card,"p",t("The class counts or scores disagree in the saved label order.",
        "按保存的类别顺序核对时，类别计数或分数不一致。"));
    } else if (supportConflict) add(card, "p", t("Class counts differ, even allowing for a different order.",
      "即使调整类别顺序，各类样本数仍不一致。"));
    else if (recallConflict) add(card, "p", t("No class order fits both the counts and the printed recall.",
      "没有一种类别顺序能同时符合样本数和打印的召回率。"));
    else if (metricsConflict) add(card, "p", t("No class order also fits the printed precision and F1 scores.",
      "没有一种类别顺序还能同时符合打印的精确率和 F1 分数。"));
    if (partial) add(card, "small", t("Unchecked fields", "未核对的字段")+" · "+[
      accuracyConflict === null && t("Accuracy","准确率"),
      recallConflict === null && t("Recall","召回率"),
      metricsConflict === null && t("Precision and F1","精确率和 F1"),
      metricsConflict !== null && item.undefinedPrecision && t("Precision for classes with no predictions","没有预测样本的类别的精确率"),
    ].filter(Boolean).join(" · "));
    if (item.link) explainLink(card, item, sources);
  }

  function picker({matrices, reports, suggested}, sources, expand) {
    if (!matrices.length || !reports.length) return;
    const manual = add(panel, "details");
    // Valid pairs elsewhere must not hide missing or repeated run numbers.
    manual.open = expand || suggested.some(item=>item.orderIssue);
    add(manual, "summary", t("Choose two tables manually", "手动选择两张表"));
    add(manual, "p", t("Check the source and saved text before choosing tables from the same predictions.",
      "检查代码与保存的文本，确认两张表来自同一组预测。"));
    const links = add(manual, "div");
    const fields = add(manual, "div");
    fields.className = "nr-pickers";
    const menus=[];
    const choices = [
      ["matrix", t("Confusion matrix","混淆矩阵"), matrices],
      ["report", t("Classification report","分类报告"), reports],
    ].map(([kind, title, records]) => {
      const col = add(fields,"div");
      const label = add(col, "label", title);
      const select = add(label, "select");
      menus.push(select);
      select.dataset.block = kind;
      add(select, "option", t("Choose a table…", "选择表格…")).value = "";
      for (const [i,r] of records.entries()) {
        add(select,"option",cell(r.cell)+t(" · Output "," · 输出 ")+r.output+
          t(" · Line "," · 行 ")+r.line+t(" · Classes "," · 类别数 ")+r.n).value = String(i);
      }
      const preview = add(col,"div");
      const current = () => select.value === "" ? null : records[Number(select.value)];
      select.onchange = () => {
        answer.replaceChildren();
        check.disabled = !choices.every(read => read());
        preview.replaceChildren();
        const item = current();
        if (!item) return;
        const source = sources[item.cell-1];
        if (source) add(preview,"pre",source);
        add(preview,"pre",item.raw);
      };
      return current;
    });
    const check = button(manual,"check-selected",t("Check selected tables","核对所选表格"), () => {
      answer.replaceChildren();
      const [m,r] = choices.map(read => read());
      if (!m || !r) return;
      const item = compare(m,r);
      if (item) pair(answer,item);
      else add(answer,"p",t("These tables could not be compared. Check their class counts and formats.",
        "无法核对这两张表。请检查类别数和格式。"));
    });
    check.disabled = true;
    const answer = add(manual, "div");
    answer.dataset.manualResult = "";
    answer.setAttribute("aria-live","polite");
    const warnings={
      missing:t("Missing execution numbers. Check whether these cells ran together.", "缺少执行序号，请核实这两个单元格是否在同一轮中执行。"),
      reused:t("Repeated execution numbers. Check for separate runs.", "执行序号重复，请核实是否来自不同轮次。"),
      gap:t("The execution sequence skips or reverses a step.", "执行序号有间隔或顺序颠倒。"),
      invalid:t("Invalid execution numbers. Check the original run.", "执行序号无效，请核对原始运行记录。")
    };
    for(const item of suggested) {
      const row=add(links,"div");
      if(item.orderIssue){
        const note=add(row,"p",warnings[item.orderIssue]);
        note.dataset.orderIssue=item.orderIssue;
      }
      button(row,"show-candidate",t("Inspect cells ","查看单元格 ")+[...new Set([item.matrixCell,item.reportCell])].join(" + "),()=>{
        menus[0].value=String(matrices.findIndex(m=>m.cell===item.matrixCell));
        menus[1].value=String(reports.findIndex(r=>r.cell===item.reportCell));
        menus.forEach(menu=>menu.onchange());
      });
    }
  }

  function reportRanges(reports) {
    const eligible=reports.filter(r=>r.bounds);
    if (!eligible.length) return;
    const details=add(panel,"details");
    details.open=true;
    details.dataset.reportBounds="";
    add(details,"summary",t("Report only · bounds on correct predictions","仅报告 · 正确预测数范围"));
    add(details,"p",t("These bounds use the rounded accuracy, recall and class counts. They do not reconstruct a matrix or verify a run.",
      "这些范围只依据舍入后的准确率、召回率和各类样本数。无法据此还原混淆矩阵或验证运行结果。"));
    for (const {cell:n,output,line,bounds,raw} of eligible) {
      const {minCorrect:lo,maxCorrect:hi,total}=bounds;
      const item=add(details,"details");
      add(item,"summary",cell(n)+t(" · Output "," · 输出 ")+output+t(" · Line "," · 行 ")+line+
        " — "+(lo===hi?String(lo):lo+"–"+hi)+" / "+total);
      add(item,"pre",raw);
    }
  }

  function render({result, sources}) {
    const {checked, suggested, missing, limited, hasOutput} = result;
    status.textContent = checked.length ? t("Table pairs checked", "已核对的表格对数")+" · "+checked.length :
      hasOutput ? t("No tables were paired automatically.", "未自动配对任何表格。") :
        t("No saved outputs to check.", "没有可核对的已保存输出。");
    if (limited) add(panel, "p", t("A limit was reached. Some content was not checked.", "已达到限制，部分内容未核对。"));
    if (missing.length) add(panel, "p", t("Missing saved outputs in cells ", "以下单元格缺少已保存的输出 ")+missing.join(", "));
    if (checked.length || (result.matrices.length && result.reports.length)) {
      add(panel, "small", t("Only saved numbers are compared. Matching values cannot establish that the predictions came from the same run.",
        "仅核对已保存的数值。数值相符无法证明预测来自同一次运行。"));
    }
    for (const note of result.operandNotes??[]) {
      const section=add(panel,"section");
      section.dataset.operandWarning=note.kind;
      add(section,"strong",cell(note.cell)+" · "+t("Check the predictions", "请核对预测值"));
      add(section,"div",note.kind==="different" ?
        t("The matrix uses "+note.matrixArg+". The report uses "+note.reportArg+".",
          "矩阵使用 "+note.matrixArg+"，报告使用 "+note.reportArg+"。") :
        t(cell(note.prior)+" saved "+note.saved+". Both tables here use "+note.used+".",
          cell(note.prior)+" 保存了 "+note.saved+"。此处两张表均使用 "+note.used+"。"));
      const details=add(section,"details");
      add(details,"summary",t("View saved code", "查看已保存的代码"));
      for(const i of [note.prior,note.cell].filter(Boolean))add(details,"pre",sources[i-1]);
    }
    for (const item of checked) pair(panel, item, sources);
    if (!checked.length) reportRanges(result.reports);
    if (suggested.length) add(panel,"p",t("Other tables need your review before comparison.", "其他表格需要你确认后再核对。"));
    picker(result, sources, !checked.length);
    panel.dataset.singleReview = "ready";
    panel.focus({preventScroll:true});
  }

  let stopped = false, worker, timer;
  function stopWorker() {
    clearTimeout(timer);
    worker?.terminate();
    worker = undefined;
  }
  function dispose() {
    stopped = true;
    stopWorker();
    panel.remove();
  }
  function fail() {
    if (stopped) return;
    dispose();
    onError();
  }
  async function load() {
    const bytes = await file.arrayBuffer();
    if (stopped) return;
    worker = new Worker(new URL("./single-view.mjs", import.meta.url), {type:"module"});
    worker.onerror = worker.onmessageerror = fail;
    timer = setTimeout(fail, 10000);
    worker.onmessage = ({data}) => {
      if (stopped) return;
      stopWorker();
      if (!data) return fail();
      render(data);
    };
    worker.postMessage(bytes, [bytes]);
  }
  load().catch(fail);
  return {dispose};
}

const styles = `
[data-single-review] {
  --nr-danger:light-dark(#a4283d,#ffacb9); height:100%; overflow:auto; box-sizing:border-box;
  padding:clamp(16px,3cqw,30px); overflow-wrap:anywhere; font-variant-numeric:tabular-nums;
}
[data-single-review] h2 { font-size:clamp(20px,3cqw,25px); margin:4px 0 }
[data-single-review] p { margin:6px 0 }
[data-single-review] :is(small,bdi) { display:block; font-size:13px; color:var(--nr-muted) }
[data-single-pair],[data-single-review] details {
  margin-top:16px; border:1px solid var(--nr-edge); border-radius:12px; padding:14px;
}
[data-single-pair]>div,.nr-pickers { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; margin:10px 0 }
[data-single-pair]>div>div { padding:10px; border-radius:8px; background:var(--nr-soft) }
[data-single-pair] b { font-size:19px }
[data-single-pair=conflict] :is(strong,p) { color:var(--nr-danger) }
[data-single-review] summary { cursor:pointer; font-weight:600; color:var(--nr-tone) }
[data-single-review] :is(select,button) {
  color:inherit; font:inherit; cursor:pointer; border:1px solid var(--nr-edge); padding:8px; border-radius:8px;
}
[data-single-review] select { background:var(--nr-soft); display:block; width:100%; margin-top:4px; text-overflow:ellipsis }
[data-single-review] button { background:#4a49cc; color:white; padding-inline:14px; font-weight:600 }
[data-single-review] button:disabled { opacity:.55; cursor:default }
[data-single-review] pre { background:var(--nr-soft); padding:10px; overflow:auto; max-height:12rem;
  font:12px/1.5 ui-monospace,monospace; white-space:pre; margin:6px 0; border-radius:6px }
[data-auto-link] { border-top:1px solid var(--nr-edge); padding-top:10px; margin-top:12px; font-size:13px }
[data-operand-warning] { border-left:3px solid #d99020; background:rgba(207,135,0,.1); padding:12px; margin:10px 0; overflow-wrap:anywhere }
[data-operand-warning] pre { white-space:pre-wrap }
[data-caption-warning] { padding:8px 10px; margin:6px 0; border-left:3px solid #d99020; background:rgba(207,135,0,.1); font-weight:600 }
[data-auto-link] header { font-weight:600; margin-bottom:4px }
[data-auto-link] code { color:var(--nr-tone); background:var(--nr-tint); padding:1px 3px; border-radius:4px }
[data-auto-link] details { border:none; padding:0; margin-top:8px }
[data-auto-link] details>div { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr));
  gap:8px; margin-top:8px; color:var(--nr-muted) }
[data-auto-link] pre { margin:2px 0 0; white-space:pre-wrap; color:var(--nr-ink) }
@container (max-width: 520px) {
  .nr-pickers { grid-template-columns:minmax(0,1fr) }
}
`;
