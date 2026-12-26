// Keep the second notebook local. The host grants access to the open artifact only.
import {maxBytes} from "./parse.mjs";
import {sensitivity, pngDigest} from "./findings.mjs";
import {chartPanel} from "./chart.mjs";
import {metricPanel} from "./signals.mjs";
import {classificationPanel} from "./classification.mjs";

export async function answerDigest(bytes, port) {
  let value = null;
  try {
    if (bytes instanceof ArrayBuffer && bytes.byteLength <= 2 * 1024 * 1024)
      value = await pngDigest(bytes);
  } catch {
    // Outside a secure context the verdict must remain unknown.
  }
  port.postMessage(value);
  port.close();
}

export function enableReplay({viewer, replay, bytes, zh, add, jump, context}) {
  const t = (en, cn) => zh ? cn : en;
  const firstLabel = context.localPair ? t("First notebook", "第一个笔记本") : t("Saved artifact", "已保存的文件");
  const secondLabel = context.localPair ? t("Second notebook", "第二个笔记本") : t("Local rerun", "本地重跑结果");
  const sides = context.localPair ? [t("First","第一个"), t("Second","第二个")] :
    [t("Saved","已保存"), t("Local rerun","本地重跑")];
  const original = [...viewer.children];
  const input = add(viewer, "input");
  input.type = "file";
  input.accept = ".ipynb";
  input.dataset.replay = "";
  input.hidden = true;
  const pane = add(viewer, "div");
  pane.className = "comparison";
  pane.hidden = true;
  pane.tabIndex = -1;
  pane.setAttribute("role", "region");
  pane.setAttribute("aria-label", t("Notebook comparison", "笔记本对比"));
  let generation = 0, worker, timer;
  function cancel() {
    generation++;
    clearTimeout(timer);
    worker?.terminate();
    worker = undefined;
  }
  function close() {
    cancel();
    pane.replaceChildren();
    pane.hidden = true;
    delete pane.dataset.replayState;
    for (const el of original) el.inert = false;
    replay.focus({preventScroll:true});
  }
  function action(parent, name, text, run) {
    const b = add(parent, "button", text);
    b.type = "button";
    b.dataset.action = name;
    b.onclick = run;
    return b;
  }
  pane.onkeydown = e => {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  };
  replay.onclick = () => input.click();
  function open(file) {
    for (const el of original) el.inert = true;
    pane.hidden = false;
    pane.replaceChildren();
    pane.scrollTop = 0;
    pane.dataset.replayState = "loading";
    const bar = add(pane, "div");
    bar.className = "compare-bar";
    action(bar, "back", t("← Notebook", "← 返回笔记本"), close);
    add(bar, "strong", "Notebook Replay");
    action(bar, "choose", t("Change file", "更换文件"), replay.onclick);
    const inner = add(pane, "div");
    inner.className = "compare-inner";
    const files = add(inner, "div");
    files.className = "compare-files";
    for (const [label, name] of [
      [firstLabel, context.filename || "DeerFlow"],
      [secondLabel, file.name],
    ]) {
      const col = add(files, "div");
      add(col, "small", label);
      add(col, "bdi", name).title = name;
    }
    const result = add(inner, "div");
    result.setAttribute("aria-live", "polite");
    add(result, "p", t("Comparing saved outputs…", "正在对比保存的输出…"));
    pane.focus({preventScroll:true});
    return result;
  }

  function finding(card, row) {
    const f = row.impact;
    const block = add(card, "div");
    block.className = "finding";
    block.dataset.impact = f.kind;
    const names = {
      presentation:t("Presentation only", "仅外观变化"),
      changed:t("Decision changed", "判断改变"),
      stable:t("Same decision", "判断不变"),
      review:t("Review required", "需要复核"),
      unknown:t("Not enough evidence", "证据不足"),
      match:t("Figure matched", "图表一致"),
    };
    const reasons = {
      absent:t("Missing plot records. A PNG alone cannot establish what changed.", "缺少图表记录，单凭图片无法判断变化。"),
      invalid:t("A plot record is malformed.", "图表记录格式无效。"),
      stale:t("The recorded digest does not match the saved PNG.", "记录的摘要与 PNG 不匹配。"),
      unverified:t("This browser could not verify the PNG digest.", "浏览器无法验证 PNG 摘要。"),
      execution:t("Resolve execution errors or incomplete runs first.", "请先处理执行错误或不完整的运行。"),
      pairing:t("Expected one visible plot in the same output position on each side.", "每个单元格需要在相同输出位置有且仅有一张可见图表。"),
      axes:t("Axis or annotation settings differ. Check the scale, direction, labels and legend.", "坐标轴或标注有变化，请检查刻度、方向、标签和图例。"),
      rule:t("The metric or decision rule changed. Use the same rule on both runs.", "指标或判断规则已改变，请使用相同的规则。"),
      inconsistent:t("The metric differs despite identical recorded data. Check the calculation.", "记录的数据一致但指标不同，请检查计算过程。"),
      mixed:t("Other output data in this cell changed. Check the text or alternate formats before attributing this to styling.", "此单元格的其他输出有变化，请先检查文本或其他格式。"),
      stable:t("Plot data changed without crossing the threshold.", "图表数据已改变，但没有跨过阈值。"),
      presentation:t("PNG bytes differ. Recorded data, axes and metric agree.", "PNG 字节不同，记录的数据、坐标轴和指标一致。"),
      changed:t("The recorded metric crossed the threshold.", "记录的指标跨过了阈值。"),
      match:t("The PNG and plot records agree.", "PNG 和图表记录均一致。"),
    };
    const title = add(block, "div");
    add(title, "strong", names[f.kind]);
    if (f.rule) add(title, "bdi", f.rule);
    add(block, "p", reasons[f.reason || f.kind]);
    if (f.rules) for (const [i, rule] of f.rules.entries()) {
      const line = add(block, "div");
      add(line, "small", sides[i]);
      add(line, "bdi", rule[0] + " · " + rule.slice(1).join(" "));
    }
    if (!f.values) return;
    const op = ({"<=":"≤", ">=":"≥"})[f.op] || f.op;
    const rule = add(block, "div");
    rule.className = "test-rule";
    add(rule, "bdi", f.metric + " " + op + " " + f.threshold);
    const numbers = add(block, "div");
    numbers.className = "readings";
    const all = [...f.values, f.threshold];
    // Drop redundant digits only if distinct values remain distinguishable.
    const short = x => String(Number(x.toPrecision(6)));
    const compact = new Set(all.map(short)).size === new Set(all).size;
    f.values.forEach((value, i) => {
      const col = add(numbers, "div");
      add(col, "small", sides[i]);
      add(col, "b", compact && short(value) !== String(value) ? "≈" + short(value) : String(value)).title = String(value);
      add(col, "span", f.outcomes[i] ? t("Yes", "是") : t("No", "否")).className = f.outcomes[i] ? "met" : "unmet";
    });
    const {interval} = sensitivity(f, f.threshold);
    if (!interval) return;
    const lab = add(block, "details");
    lab.className = "sensitivity";
    add(lab, "summary", t("Which thresholds separate these runs?", "哪些阈值会让两次判断不同？"));
    add(lab, "p", t("With these two measurements the decisions differ only over ", "这两个测量值仅在以下区间内产生不同判断 ") + interval);
    const label = add(lab, "label", t("Try a threshold", "尝试阈值") + " " + op + " ");
    const input = add(label, "input");
    input.type = "number";
    input.step = "any";
    input.value = String(f.threshold);
    const outcome = add(lab, "output");
    outcome.setAttribute("aria-live","polite");
    input.oninput = () => {
      const trial = sensitivity(f, input.valueAsNumber);
      outcome.textContent = trial ? trial.outcomes.map(met => met ? t("Yes","是") : t("No","否")).join(" → ")
        : t("Enter a number", "请输入数字");
    };
    input.oninput();
    add(lab, "small", t("What-if only. The recorded rule stays unchanged.", "仅作模拟，原始规则不变。"));
  }

  function show(result, report) {
    result.replaceChildren();
    const {state, rows, comparable, changed, total} = report;
    const title = {
      same:t("Saved outputs match", "保存的输出一致"),
      different:t("Outputs differ", "输出存在差异"),
      error:t("Execution error found", "发现执行错误"),
      incompatible:t("Code or kernel differs", "代码或内核不同"),
      incomplete:t("Not enough execution evidence", "执行信息不足"),
    };
    const figures = rows.filter(r => r.impact);
    const native = rows.filter(r => r.chart || r.metrics || r.classification);
    const reports = rows.filter(r => r.classification);
    const moved = reports.filter(r=>r.classification.rows.some(v=>v.kind!=="same"));
    const groups = rows.flatMap(r => r.chart?.leaders ? [r.chart.leaders] : []);
    const flips = groups.reduce((n, item) => n + item.flips, 0);
    const ties = groups.reduce((n, item) => n + item.ties, 0);
    const priority = ["changed", "review", "stable", "presentation", "unknown", "match"];
    const focus = figures.some(r => ["changed", "stable", "review"].includes(r.impact.kind));
    const headline = add(result, "div");
    headline.className = "compare-head";
    if ((figures.length || native.length) && ["same","different"].includes(state)) headline.classList.add("with-plots");
    let heading = title[state];
    if (state === "same" && focus) heading = t("Matching outputs, different plot records", "输出一致，但图表记录不同");
    if (ties) heading = t("Category tie changed", "类别并列情况有变化");
    if (flips) heading = t("Category leader changed", "类别领先者变更");
    if (flips + ties > 1) heading = t("Category leaders changed", "多个类别的领先者有变化");
    if (moved.length && !flips && !ties) heading=t("Class recall changed","类别召回率有变化");
    add(headline, "h2", heading);
    if (moved.length) {
      const {classification,cell} = moved[0];
      const lower = classification.rows.filter(r=>r.kind==="lower");
      const pool = lower.length ? lower : classification.rows.filter(r=>r.kind==="higher");
      const size = r=>Math.abs(Number(r.after.replace(".",""))-Number(r.before.replace(".","")));
      const chosen = pool.reduce((a,b)=>size(a)>=size(b)?a:b);
      const line = add(headline,"div");
      line.dataset.recallSummary = "";
      add(line,"span",t("Cell ","单元格 ")+cell+" · "+t("Recall","召回率"));
      add(line,"bdi",chosen.label);
      add(line,"strong",chosen.before+" → "+chosen.after);
      if (moved.length>1) add(line,"small",t("Reports with changes: ","有变化的报告数：")+moved.length);
    }
    if (flips || ties) {
      const line = add(headline,"div");
      line.dataset.leaderSummary = "";
      if (flips + ties === 1) {
        const row = rows.find(r => r.chart?.leaders?.changed);
        const {traces, leaders} = row.chart;
        const {index, before, after} = leaders.rows.find(item => item.kind !== "stable");
        add(line,"bdi",traces[0].keys[index]);
        for (const [prefix, top] of [["·", before], ["→", after]]) {
          add(line,"span",prefix);
          const names = add(line,"strong");
          for (const i of top.at) {
            if (names.childElementCount) names.append(" + ");
            add(names,"bdi",traces[i].name);
          }
        }
        if (row.chart.raster === false && row.from && row.from === row.to && !row.images)
          add(line,"em",t("Saved PNG unchanged","保存的 PNG 未变")).dataset.samePng = "";
      } else {
        line.textContent = t("Lead changes " + flips + " · Tie changes " + ties,
          "领先者变更 " + flips + " 项 · 并列变更 " + ties + " 项");
      }
    }
    if (comparable) {
      add(headline, "p", t(
        "Code cells matched: " + total + ". Cells with different outputs: " + changed + ".",
        total + " 个代码单元格的代码相同，其中 " + changed + " 个输出不同。"));
    } else {
      add(headline, "p", report.kernelDiff
        ? t("The notebooks declare different kernels or languages.", "内核或语言不同。")
        : t("Code or cell order differs. Compare a rerun of the same code.", "代码或单元格顺序不同，请选择同一份代码的重跑结果。"));
      if (total !== report.rightTotal) add(headline, "p", t("Code cells", "代码单元格") + ": " + total + " → " + report.rightTotal);
    }
    if (state === "incomplete") add(headline, "p", t(
      "Check for missing execution counts, cleared outputs or empty runs.",
      "请检查是否缺少执行计数、输出已清空或运行结果为空。"));
    if (native.length) add(headline,"small",t(
      "Reading stored samples and printed measurements. No notebook code or chart scripts run.",
      "只读取保存的数据点和打印数值，不执行笔记本代码或图表脚本。"));
    if (figures.some(r=>r.impact.values)) add(headline, "small", t(
      "Each verdict covers one recorded rule. Replay checks the PNG link but cannot authenticate the recorded measurements.",
      "每项判断仅针对一条记录的规则。Replay 会检查 PNG 关联，无法验证记录的测量值是否真实。"));
    const rank = r => moved.includes(r) ? -5 : r.chart?.leaders?.changed ? -4 : r.chart ? -3 :
      r.classification || r.metrics ? -2 : r.impact ? priority.indexOf(r.impact.kind) : priority.length;
    const highlight = r => r.changed || r.error || r.classification || r.metrics || r.chart || (r.impact && r.impact.kind !== "match");
    const changes = rows.filter(r => comparable ? highlight(r) : !r.sourceSame);
    if (focus || native.length) changes.sort((a,b) => rank(a) - rank(b));
    const unchanged = rows.filter(r => comparable && !highlight(r));
    function overlay(bar, group) {
      const placements = [...group.querySelectorAll("img")].map(image =>
        ({image, parent:image.parentNode, next:image.nextSibling}));
      if (placements.length !== 2) return;
      const label = t("Compare overlay", "叠加对比");
      const layer = document.createElement("div");
      layer.className = "plot-overlay";
      const pictures = add(layer, "div");
      pictures.className = "layers";
      const divider = add(pictures, "i");
      divider.setAttribute("aria-hidden", "true");
      const controls = add(layer, "div");
      add(controls, "small", sides[0]);
      const range = add(controls, "input");
      range.type = "range";
      range.setAttribute("aria-label",t("Overlay position", "分隔线位置"));
      range.value = "50";
      range.oninput = () => pictures.style.setProperty("--split",range.value + "%");
      add(controls, "small",context.localPair ? sides[1] : t("Rerun", "重跑"));
      const button = action(bar,"overlay",label,()=>{
        const open = !layer.parentNode;
        if (open) {
          if (!placements.every(({image,parent}) => image.parentNode === parent)) return;
          group.before(layer);
          for (const {image} of placements) pictures.append(image);
          group.hidden = !group.querySelector("pre");
        } else {
          for (const {image,parent,next} of placements) {
            if (image.parentNode === pictures) parent.insertBefore(image,next);
          }
          layer.remove();
          group.hidden = false;
        }
        button.textContent = open ? t("Side by side", "并排对比") : label;
        button.setAttribute("aria-expanded",String(open));
      });
      button.setAttribute("aria-expanded","false");
    }
    function pair(card, row, code) {
      const group = add(card, "div");
      group.className = "compare-pair";
      const useDiff = !code && row.diff;
      for (const i of [0,1]) {
        const col = add(group, "div");
        add(col, "small", i ? secondLabel : firstLabel);
        const png = i ? row.to : row.from;
        if ((row.images || row.impact) && png) {
          const image = add(col, "img");
          image.alt = (i ? t("Local plot", "本地图表") : t("Saved plot", "保存的图表")) + " · " + (i ? row.other : row.cell);
          image.loading = "lazy";
          image.src = "data:image/png;base64," + png;
          image.onerror = () => image.replaceWith(t("Image unavailable", "无法加载图片"));
        }
        let text = i ? row.replay : row.saved;
        if (code) text = i ? row.otherSource : row.source;
        else if (useDiff) text = i ? row.diff.replay : row.diff.saved;
        if (text) {
          const pre = add(col, "pre");
          const other = useDiff ? (i ? row.diff.saved : row.diff.replay) : "";
          if (other && other !== text) {
            let start = 0, end = 0;
            while (text[start] === other[start] && start < text.length) start++;
            while (end < Math.min(text.length, other.length) - start &&
                   text.at(-1 - end) === other.at(-1 - end)) end++;
            pre.append(text.slice(0, start));
            add(pre, "mark", text.slice(start, text.length - end));
            pre.append(text.slice(text.length - end));
          } else pre.textContent = text;
        }
        else if ((!row.images && !row.impact) || !png) add(col, "p", t("No preview available", "没有可用预览"));
      }
      if (row.impact && row.from && row.to && row.impact.reason !== "pairing")
        overlay(card.firstElementChild,group);
      if (useDiff) add(card, "small",t("Excerpt from output ", "输出片段 #") + row.diff.output);
      if (row.limited) add(card, "small", t("Only part of this cell is shown.", "仅显示部分内容。"));
    }
    function entry(parent, row) {
      const card = add(parent, "div");
      card.className = "compare-cell";
      const top = add(card, "div");
      const label = t("Cell ", "单元格 ") + row.cell;
      const go = action(top, "jump", label + " ↗", () => { close(); jump(row.cell - 1); });
      go.title = t("Show saved cell", "查看已保存的单元格");
      const reason = !comparable ? t("Different code", "代码不同")
        : row.error ? t("Error", "错误")
        : row.missing ? t("Missing output", "缺少输出")
        : row.pngOnly ? t("Only PNG changed", "仅 PNG 不同")
        : row.images ? t("PNG changed", "PNG 不同")
        : row.changed ? t("Output changed", "输出不同")
        : row.hasOutput ? t("Same output", "输出一致") : t("No output", "没有输出");
      add(top, "strong", reason);
      if (row.other && row.other !== row.cell) add(top, "small", t("Local cell ", "本地单元格 ") + row.other);
      if (row.chart) chartPanel(card,row.chart,t,add,sides);
      if (row.metrics) metricPanel(card,row.metrics,t,add,sides);
      if (row.classification) classificationPanel(card,row.classification,t,add,sides);
      if (row.impact && !(row.chart && row.impact.reason==="absent")) finding(card, row);
      const needsPair = !row.chart || row.impact || row.diff || row.saved || row.replay;
      if (!comparable || (needsPair && (row.changed || row.error || row.impact || row.metrics))) pair(card, row, !comparable);
    }
    for (const row of changes) entry(result, row);
    if (unchanged.length) {
      const rest = add(result, "details");
      rest.open = changes.length === 0;
      add(rest, "summary", t("Other cells", "其他单元格") + " · " + unchanged.length);
      for (const row of unchanged) entry(rest, row);
    }
    add(result, "p", t(
      "Compared saved code and output data in order. Markdown and execution history are excluded. This does not verify how either file was produced.",
      "按顺序对比代码和输出数据，不含 Markdown 和运行历史。无法验证文件的生成过程。")).className = "compare-foot";
    pane.dataset.replayState = state;
  }

  async function compareFile(file) {
    if (!file) return;
    cancel();
    const current = generation;
    const result = open(file);
    function fail() {
      if (current !== generation) return;
      cancel();
      pane.dataset.replayState = "invalid";
      result.replaceChildren();
      add(result, "p", t(
        "Could not compare these files. Choose a valid nbformat 4 notebook with code, up to 8 MiB and 200 cells.",
        "无法对比。请选择包含代码的 nbformat 4 笔记本，最多 8 MiB 和 200 个单元格。"));
    }
    if (!/\.ipynb$/i.test(file.name) || file.size > maxBytes) return fail();
    timer = setTimeout(fail, 10000);
    try {
      const other = await file.arrayBuffer();
      if (current !== generation) return;
      worker = new Worker(new URL("./audit.mjs", import.meta.url), {type:"module"});
      worker.onerror = worker.onmessageerror = fail;
      worker.onmessage = ({data,ports}) => {
        if (current !== generation) return;
        if (data?.type === "plot-digest" && ports?.length === 1)
          return answerDigest(data.bytes, ports[0]);
        if (!data) return fail();
        cancel();
        show(result, data);
      };
      worker.postMessage([bytes, other], [other]);
    } catch { fail(); }
  }
  input.onchange = () => {
    const file = input.files[0];
    input.value = "";
    compareFile(file);
  };
  if (context.localPair) compareFile(context.localPair);
  return () => { cancel(); input.onchange = replay.onclick = null; };
}
