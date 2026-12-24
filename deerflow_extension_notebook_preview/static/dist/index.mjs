import { maxBytes } from "./parse.mjs";

function add(parent, tag, text = "") {
  const element = document.createElement(tag);
  element.textContent = text;
  parent.append(element);
  return element;
}

// Only plain text, headings and fenced blocks. Never interpret links or HTML.
function markdown(parent, text) {
  let fence = null;
  let paragraph = [];
  const flush = () => {
    if (paragraph.length) add(parent, fence ? "pre" : "p", paragraph.join("\n"));
    paragraph = [];
  };
  for (const line of text.split("\n")) {
    if (parent.childElementCount >= 100) {
      paragraph.push(line);
      continue;
    }
    const heading = /^(#{1,6})\s+(.+)/.exec(line);
    if (/^```/.test(line)) {
      flush();
      fence = !fence;
    } else if (!fence && heading) {
      flush();
      add(parent, "h" + Math.min(heading[1].length + 1, 6), heading[2]);
    } else if (!fence && !line.trim()) flush();
    else paragraph.push(line);
  }
  flush();
}

function omissionMessage({count, hasError}, zh) {
  if (zh) {
    const tail = count === 1 ? "一条输出" : ` ${count} 条输出`;
    const detail = count === 1 ? "（错误信息）" : "，其中包含错误";
    return `已达到输出上限，跳过了最后${tail}${hasError ? detail : ""}。`;
  }
  const tail = count === 1 ? "output" : `${count} outputs`;
  const detail = count === 1 ? " (an error)" : ", including an error";
  return `Output limit reached. Skipped the last ${tail}${hasError ? detail : ""}.`;
}

function draw(root, book, zh) {
  root.replaceChildren();
  add(root, "style", `
    .nb { height:100%; overflow:auto; color:inherit; font:14px/1.6 system-ui,sans-serif; }
    .nb header { display:flex; justify-content:space-between; gap:12px; font-size:12px; padding:14px 18px; }
    .nb section { border-top:1px solid #87979b4d; padding:16px 18px; }
    .nb p { white-space:pre-wrap; overflow-wrap:anywhere; margin:.5em 0; }
    .nb h2,.nb h3,.nb h4,.nb h5,.nb h6 { line-height:1.3; margin:.4em 0; overflow-wrap:anywhere; }
    .nb small { font:600 11px/1.4 system-ui; opacity:.76; }
    .nb pre { margin:.6em 0; padding:12px; border-radius:8px; background:#8295a117;
      font:13px/1.6 ui-monospace,monospace; white-space:pre-wrap; overflow-wrap:anywhere; }
    .nb .result { border-left:3px solid #19968e; padding-left:12px; margin-top:12px; }
    .nb .result pre { background:none; padding:0; }
    .nb img { display:block; max-width:100%; height:auto; background:white; margin-top:10px; }
    .nb [role=status], .nb [role=note] { padding:8px 18px; background:#db9b2024; }
  `);
  const viewer = add(root, "div");
  viewer.className = "nb";
  viewer.tabIndex = 0;
  const header = add(viewer, "header");
  add(header, "strong", zh ? "已保存的笔记本" : "Saved notebook");
  add(header, "span", zh ? "只读 · 不执行代码" : "Read only · No execution");
  if (book.limited) {
    add(viewer, "p", zh ? "部分内容被截断或省略。" : "Some content was shortened or omitted.").setAttribute("role", "status");
  }
  if (!book.cells.length) add(viewer, "section", zh ? "没有单元格" : "No cells");
  book.cells.forEach(({kind, source, outputs, omitted}, i) => {
    const cell = add(viewer, "section");
    if (kind === "markdown") return markdown(cell, source);
    add(cell, "small", (zh ? "单元格 " : "Cell ") + (i + 1));
    add(cell, "pre", source);
    if (!outputs.length && !omitted) return;
    const result = add(cell, "div");
    result.className = "result";
    add(result, "small", zh ? "保存的输出" : "Saved output");
    for (const output of outputs) {
      if (output.image) {
        const image = add(result, "img");
        image.alt = (zh ? "图表来自单元格 " : "Saved plot from cell ") + (i + 1);
        image.loading = "lazy";
        image.onerror = () => image.replaceWith(zh ? "无法加载图片" : "Image unavailable");
        image.src = "data:image/png;base64," + output.image;
      } else add(result, "pre", output.text);
    }
    if (omitted) add(result, "p", omissionMessage(omitted, zh)).setAttribute("role", "note");
  });
}

function mount(root, context) {
  const zh = context.locale.startsWith("zh");
  let worker;
  let deadline;
  let stopped = false;
  function dispose() {
    if (stopped) return;
    stopped = true;
    context.signal.removeEventListener("abort", dispose);
    clearTimeout(deadline);
    worker?.terminate();
    root.replaceChildren();
  }
  function fail() {
    if (stopped) return;
    dispose();
    context.onError();
  }
  async function load() {
    const bytes = await context.readFile();
    if (stopped) return;
    if (!(bytes instanceof ArrayBuffer) || bytes.byteLength > maxBytes) return fail();
    worker = new Worker(new URL("./parse.mjs", import.meta.url), {type: "module"});
    worker.onerror = worker.onmessageerror = fail;
    deadline = setTimeout(fail, 10000);
    worker.onmessage = ({data}) => {
      if (stopped) return;
      clearTimeout(deadline);
      worker.terminate();
      if (!data) return fail();
      draw(root, data, zh);
    };
    worker.postMessage(bytes, [bytes]);
  }
  if (context.signal.aborted) dispose();
  else {
    context.signal.addEventListener("abort", dispose, {once:true});
    add(root, "p", zh ? "正在读取笔记本…" : "Reading notebook…");
    load().catch(fail);
  }
  return {dispose};
}

export default {
  apiVersion: 1,
  module: "notebook-preview",
  artifactPreviews: [{id:"notebook", extensions:["ipynb"], mount}],
};
