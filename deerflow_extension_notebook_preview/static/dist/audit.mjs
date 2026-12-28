// Compare saved Jupyter output data, without executing code or evaluating MIME content.
import {maxBytes, previewNotebook, staticChunks} from "./parse.mjs";
import {assess} from "./findings.mjs";
import {compareCharts} from "./chart.mjs";
import {measurements} from "./signals.mjs";
import {compareClassification} from "./classification.mjs";

function reject() {
  throw Error("Unsupported notebook");
}

function record(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) reject();
  return value;
}

function lines(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.every(s => typeof s === "string")) return value.join("");
  reject();
}

// JSON.parse can round two distinct measurements to the same number. Reject lossy
// inputs in engines with reviver source support, and unsafe integers everywhere.
function numberGuard(key, value, context) {
  if (typeof value !== "number") return value;
  if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) reject();
  if (context?.source && context.source !== String(value)) {
    if (context.source.length > 128) reject();
    const digits = s => s.split(/[eE]/)[0].replace(".", "").replace(/^-?0*|0+$/g, "");
    if (digits(context.source) !== digits(String(value))) reject();
  }
  return value;
}

function checkDepth(value, depth = 0) {
  if (depth > 32) reject();
  if (value && typeof value === "object") {
    for (const key of Object.keys(value)) checkDepth(value[key], depth + 1);
  }
}

// Compare JSON objects independent of key order. Preserve array order and avoid
// serializing entire cells (including large images) into additional strings.
function equal(a, b, skipPng = false) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((v, i) => equal(v, b[i]));
  }
  if (Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every(k => Object.hasOwn(b, k) && ((skipPng && k === "image/png") || equal(a[k], b[k])));
}

// Skip only top-level PNG values in corresponding MIME bundles. Their keys,
// output positions, sibling values and even nested JSON keys must still match.
function sameExceptPng(a, b) {
  return a.length === b.length && a.every((out, i) => out.data ?
    out.output_type === b[i].output_type && equal(out.data, b[i].data, true) :
    equal(out, b[i]));
}

// Matplotlib also changes its plain-text size description on DPI changes.
// Only ignore that exact representation, preserving the number of axes.
// Any other sibling MIME or output change prevents a cosmetic verdict.
function sameOutsideFigure(a, b, index) {
  const normalizeSize = outputs => outputs.map((out, i) => {
    if (i !== index || !out.data?.["image/png"]) return out;
    const text = out.data["text/plain"];
    if (typeof text !== "string" || !/^<Figure size \d+x\d+ with \d+ Axes>$/.test(text)) return out;
    return {...out, data:{...out.data,"text/plain":text.replace(/\d+x\d+/, "#")}};
  });
  return sameExceptPng(normalizeSize(a), normalizeSize(b));
}

function png(value) {
  const data = lines(value).replace(/[ \r\n\t]/g, "");
  const bytes = atob(data);
  if (!bytes.startsWith("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR") ||
      bytes.length < 33 || !staticChunks(bytes)) reject();
  return btoa(bytes);
}

function checkCounter(value) {
  if (value != null && (!Number.isSafeInteger(value) || value < 0)) reject();
}

const fields = {
  stream: ["output_type", "name", "text"],
  error: ["output_type", "ename", "evalue", "traceback"],
  display_data: ["output_type", "data", "metadata"],
  execute_result: ["output_type", "data", "metadata", "execution_count"],
};

// Normalize the private parsed copy. Output metadata and execution numbers
// describe the run. Do not silently drop unknown fields.
function normalize(out) {
  record(out);
  const type = out.output_type;
  if (typeof type !== "string" || !Object.hasOwn(fields, type) ||
      Object.keys(out).some(k => !fields[type].includes(k))) reject();
  if (out.metadata !== undefined) record(out.metadata);
  switch (type) {
    case "stream":
      if (out.name !== "stdout" && out.name !== "stderr") reject();
      out.text = lines(out.text);
      break;
    case "error":
      if (typeof out.ename !== "string" || typeof out.evalue !== "string" ||
          !Array.isArray(out.traceback) || out.traceback.some(s => typeof s !== "string")) reject();
      break;
    case "execute_result":
    case "display_data": {
      if (type === "execute_result") {
        checkCounter(out.execution_count);
        delete out.execution_count;
      }
      const data = record(out.data);
      const keys = Object.keys(data);
      if (!keys.length) reject();
      for (const mime of keys) {
        if (!/^[^\s/]+\/[^\s/]+$/.test(mime)) reject();
        if (mime === "image/png") data[mime] = png(data[mime]);
        else if (mime === "application/json" || mime.endsWith("+json")) checkDepth(data[mime]);
        else data[mime] = lines(data[mime]);
      }
      break;
    }
    default: reject();
  }
  delete out.metadata;
}

function field(value) {
  if (value === undefined) return "";
  if (typeof value !== "string" || !value.trim()) reject();
  return value;
}

function read(buffer, preview = true) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength > maxBytes) reject();
  const book = JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(buffer), numberGuard);
  if (book?.nbformat !== 4 || !Array.isArray(book.cells) || book.cells.length > 200) reject();
  const meta = book.metadata === undefined ? {} : record(book.metadata);
  const info = meta.language_info === undefined ? {} : record(meta.language_info);
  const spec = meta.kernelspec === undefined ? {} : record(meta.kernelspec);
  const language = field(info.name).toLowerCase();
  const kernelLanguage = field(spec.language).toLowerCase();
  if (language && kernelLanguage && language !== kernelLanguage) reject();

  const cells = [];
  for (const [index, cell] of book.cells.entries()) {
    record(cell);
    const source = lines(cell.source);
    if (cell.cell_type === "markdown" || cell.cell_type === "raw") {
      if (cell.outputs !== undefined) reject();
      continue;
    }
    const outputs = cell.outputs;
    if (cell.cell_type !== "code" || !Array.isArray(outputs) || outputs.length > 2000) reject();
    checkCounter(cell.execution_count);
    const figures = [];
    const unverified = [];
    let conflictingPlotCount = false, conflictingTextCount = false;
    outputs.forEach((out, index) => {
      const evidence = out?.metadata?.replay_v1;
      if (out?.output_type === "execute_result" && out.execution_count == null) unverified.push(index);
      if (out?.output_type === "execute_result" && out.data?.["text/plain"] !== undefined &&
          out.execution_count !== cell.execution_count)
        conflictingTextCount = true;
      if (out?.output_type === "execute_result" &&
          Object.keys(out.data || {}).some(m => m === "image/png" || /^application\/vnd\.(plotly|vegalite)\./.test(m)) &&
          out.execution_count != null && out.execution_count !== cell.execution_count)
        conflictingPlotCount = true;
      normalize(out);
      if (out.data?.["image/png"]) figures.push({index, record:evidence, png:out.data["image/png"]});
    });
    cells.push({
      n: index + 1, source, outputs, figures, conflictingTextCount, unverified,
      error: outputs.some(o => o.output_type === "error"),
      incomplete: conflictingPlotCount || (!(cell.execution_count > 0) && !!(source.trim() || outputs.length)),
      pngs: outputs.flatMap(o => o.data?.["image/png"] ? [o.data["image/png"]] : []),
    });
  }
  if (!cells.length) reject();
  if (preview) {
    // Only the existing bounded viewer can approve image data for display.
    const visible = new WeakMap();
    const display = previewNotebook(book,(output,text)=>visible.set(output,text));
    for (const cell of cells) {
      const shown = display.cells[cell.n - 1];
      cell.shown = Math.min(cell.outputs.length,16);
      cell.omitted = !!shown.omitted || cell.outputs.length > cell.shown;
      cell.visible = cell.outputs.slice(0,cell.shown).map(o=>visible.get(o));
      cell.images = shown.outputs.filter(o => o.image).map(o => o.image);
      cell.text = shown.outputs.find(o => o.text)?.text.slice(0, 600) || "";
      cell.limited = cell.omitted || !!shown.limited;
    }
  }
  return {cells, language: language || kernelLanguage, kernel: field(spec.name)};
}

function plain(output) {
  if (output?.output_type === "stream") return output.text;
  return output?.data?.["text/plain"];
}

// Show a bounded window around the first changed character, even if a common
// prefix or earlier output consumes the whole preview. Never extract rich MIME
// bodies, tracebacks, or error payloads from omitted outputs.
function textDifference(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const left = plain(a[i]), right = plain(b[i]);
    if (left === right) continue;
    let offset = 0;
    if (left !== undefined && right !== undefined) {
      while (offset < left.length && left[offset] === right[offset]) offset++;
    }
    const start = Math.max(0, offset - 48);
    const end = offset + 92;
    const excerpt = s => s === undefined ? "" :
      (start ? "…" : "") + JSON.stringify(s.slice(start, end)) + (end < s.length ? "…" : "");
    return {output:i + 1, saved:excerpt(left), replay:excerpt(right)};
  }
  return null;
}

function sameKernel(a, b) {
  return a.language === b.language && a.kernel === b.kernel;
}

function build(left, right, previous, jobs) {
  const a = read(left), b = read(right);
  const prior = previous === undefined ? null : read(previous, false);
  const total = a.cells.length, rightTotal = b.cells.length;
  const aligned = total === rightTotal && a.cells.every((c, i) => c.source === b.cells[i].source);
  const kernelDiff = !sameKernel(a, b);
  const comparable = aligned && !kernelDiff;
  const usePrior = prior && prior.cells.length === total && sameKernel(a, prior);
  const edits = [];
  const rows = a.cells.map((c, i) => {
    const d = b.cells[i];
    const old = usePrior && prior.cells[i];
    if (old && old.source !== c.source) {
      edits.push({cell:c.n, before:old.source.slice(0, 180), after:c.source.slice(0, 180)});
    }
    const changed = comparable && !equal(c.outputs, d.outputs);
    if (jobs && comparable && (c.figures.length || d.figures.length))
      jobs.push({i, left:c.figures, right:d.figures, a:c.outputs, b:d.outputs});
    const images = changed && !equal(c.pngs, d.pngs);
    let image = 0;
    if (images) {
      while (image < c.pngs.length && c.pngs[image] === d.pngs[image]) image++;
    }
    const approved = cell => cell?.images.find(data => data === cell.pngs[image]);
    return {
      cell:c.n, other:d?.n, sourceSame:c.source === d?.source,
      source:comparable ? "" : c.source.slice(0, 120),
      otherSource:comparable ? "" : d?.source.slice(0, 120) || "",
      changed, images, pngOnly:images && sameExceptPng(c.outputs, d.outputs),
      diff:changed ? textDifference(c.outputs, d.outputs) : null,
      samePrior:!!(old && c.outputs.length && equal(c.outputs, old.outputs)),
      error:c.error || !!d?.error, hasOutput:!!(c.outputs.length || d?.outputs.length),
      missing:!!(d && Boolean(c.outputs.length) !== Boolean(d.outputs.length)),
      saved:c.text, replay:d?.text, from:approved(c), to:approved(d),
      limited:c.limited || !!d?.limited,
    };
  });
  const changed = rows.filter(r => r.changed).length;
  const incomplete = a.cells.some(c => c.incomplete) || b.cells.some(c => c.incomplete);
  const state = !comparable ? "incompatible" : rows.some(r => r.error) ? "error" :
    incomplete || rows.some(r => r.missing) || !rows.some(r => r.hasOutput) ? "incomplete" :
    changed ? "different" : "same";
  if (jobs && (state==="same" || state==="different")) {
    const budget = {plots:16, points:16000};
    let remaining = 64;
    let remainingClasses = 160;
    for (const [i,row] of rows.entries()) {
      const x = a.cells[i], y = b.cells[i];
      const chart = compareCharts(x,y,equal,budget);
      if (chart) row.chart=chart;
      if (remainingClasses && a.kernel && x.source.trim()) {
        const found = compareClassification(x,y);
        if (found && found.rows.length <= remainingClasses) {
          row.classification = found;
          remainingClasses -= found.rows.length;
        }
      }
      if (remaining && !x.omitted && !y.omitted && !x.conflictingTextCount && !y.conflictingTextCount) {
        const found = measurements(x,y).slice(0,remaining);
        if (found.length) row.metrics=found;
        remaining -= found.length;
      }
    }
  }
  return {state, comparable, kernelDiff, aligned, rows, edits, total, rightTotal,
    changed, images:rows.filter(r => r.images).length};
}

export function compare(left, right, previous) {
  return build(left, right, previous);
}

// Keep raw comparisons independent of producer metadata. Even identical raw
// outputs can hide a numerical change below the plot's rendering resolution.
export async function inspect(left, right, previous, hash) {
  const jobs = [];
  const report = build(left, right, previous, jobs);
  for (const job of jobs) {
    const row = report.rows[job.i];
    if (report.state === "error" || report.state === "incomplete")
      row.impact = {kind:"unknown", reason:"execution"};
    else if (!row.from || !row.to)
      row.impact = {kind:"unknown", reason:"pairing"};
    else {
      row.impact = await assess(job.left, job.right, hash);
      if (row.changed && !row.pngOnly && ["match", "presentation"].includes(row.impact.kind)
          && !sameOutsideFigure(job.a, job.b, job.left[0].index))
        row.impact = {kind:"review", reason:"mixed"};
    }
  }
  return report;
}

// Keep the report free of source, output, kernel names, and MIME payloads.
export function summary(result) {
  const {state, comparable, kernelDiff, aligned, total, rightTotal, changed, images} = result;
  return {
    format:"notebook-replay/1", state, comparable, kernelDiff, aligned, total, rightTotal, changed, images,
    edits:result.edits.map(e => e.cell),
    rows:result.rows.map(({cell, other, sourceSame, changed, images, pngOnly, samePrior, error, hasOutput, missing, limited, impact, chart, metrics, classification}) =>
      ({cell, other, sourceSame, changed, images, pngOnly, samePrior, error, hasOutput, missing, limited,
        ...(impact ? {impact:impact.kind} : {}), ...(chart ? {chart:chart.kind} : {}),
        ...(chart?.leaders ? {categories:chart.leaders.total, leadChanges:chart.leaders.flips,
          tieChanges:chart.leaders.ties} : {}),
        ...(classification ? {recall:{
          classes:classification.rows.length,
          lower:classification.rows.filter(r=>r.kind==="lower").length,
          higher:classification.rows.filter(r=>r.kind==="higher").length,
        }} : {}),
        ...(metrics ? {measurements:metrics.length} : {})})),
  };
}

// Gateway serves plugin assets with CSP sandbox. A worker may therefore
// lack SubtleCrypto even on loopback. Pass only already-approved PNG bytes
// to the mounting page for the digest, never an algorithm, URL or rule.
function pageDigest(bytes) {
  return new Promise(resolve => {
    const {port1,port2} = new MessageChannel();
    port1.onmessage = ({data}) => { port1.close(); resolve(data); };
    self.postMessage({type:"plot-digest",bytes}, [bytes,port2]);
  });
}

if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  self.onmessage = async ({data}) => {
    try {
      if (!Array.isArray(data) || (data.length !== 2 && data.length !== 3)) reject();
      const hash = globalThis.crypto?.subtle ? undefined : pageDigest;
      self.postMessage(await inspect(data[0], data[1], data[2], hash));
    } catch {
      self.postMessage(null);
    }
  };
}
