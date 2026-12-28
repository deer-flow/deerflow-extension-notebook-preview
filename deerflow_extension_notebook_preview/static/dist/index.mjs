import { theme } from "./theme.mjs";
import { enableReplay } from "./replay.mjs";
import { maxBytes } from "./parse.mjs";
import { mountWorkspace } from "./workspace.mjs";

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
    const detail = count === 1 ? "（错误信息）" : "，其中包含错误";
    return `已达到输出上限，跳过了最后 ${count} 条输出${hasError ? detail : ""}。`;
  }
  const tail = count === 1 ? "output" : `${count} outputs`;
  const detail = count === 1 ? " (an error)" : ", including an error";
  return `Output limit reached. Skipped the last ${tail}${hasError ? detail : ""}.`;
}

function summaryOnly(cell) {
  return cell.omitted && !cell.omitted.hasError && !cell.outputs.length;
}

function limitSummary(cells, zh) {
  const count = cells.filter(summaryOnly).length;
  const message = zh ? "部分内容被截断或省略。" : "Some content was shortened or omitted.";
  if (!count) return message;
  return message + (zh
    ? `已达到输出上限，${count} 个单元格的输出已省略。`
    : ` Output limit reached. Skipped output from ${count} cell${count === 1 ? "" : "s"}.`);
}

const icons = {
  replay: "M3 7h17l-4-4M21 17H4l4 4",
  code: "M8 6l-6 6 6 6m8-12 6 6-6 6M14 4l-4 16",
  markdown: "M4 5h16M12 5v14m-4 0h8",
  raw: "M4 5h16M4 12h16M4 19h11",
  output: "M4 4v9h15m-5-5 5 5-5 5",
  error: "M12 8v5m0 3v.2M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0",
  limit: "M12 9v4m0 3v.1M10.3 4a2 2 0 0 1 3.4 0l8 13.5A1.7 1.7 0 0 1 20 20H4a1.7 1.7 0 0 1-1.7-2.5Z",
  back: "M6 15l6-6 6 6",
  next: "M6 9l6 6 6-6",
  outline: "M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM14 4v16",
  book: "M5 4a1 1 0 0 1 1-1h13v18H6a1 1 0 0 1-1-1ZM3 8h4m-4 8h4m4-8h4",
};

function icon(parent, name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", icons[name]);
  svg.append(path);
  parent.append(svg);
}

function button(parent, action, label, symbol) {
  const el = add(parent, "button");
  el.type = "button";
  el.dataset.action = action;
  el.setAttribute("aria-label", label);
  el.title = label;
  icon(el, symbol);
  return el;
}

// Color common tokens without evaluating code or building unbounded DOM trees.
function codeBlock(cell, source, budget) {
  const pre = add(cell, "pre");
  const tokens = /#[^\n]*|"[^"\n]*"|'[^'\n]*'|\b(?:from|import|as|def|class|in|for|if|else|elif|while|return|raise|try|except|with|not|None|True|False)\b|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*(?=\()/g;
  let start = 0;
  for (const match of source.matchAll(tokens)) {
    if (!budget.left) break;
    budget.left--;
    const part = match[0];
    pre.append(source.slice(start, match.index));
    const token = add(pre, "span", part);
    start = match.index + part.length;
    token.className = part.startsWith("#") ? "comment" : /^["']/.test(part) ? "string" :
      /^\d/.test(part) ? "number" : source[start] === "(" ? "call" : "keyword";
  }
  pre.append(source.slice(start));
}

function renderCell(pages, item, number, zh, tokens) {
  const {kind, source, outputs, omitted, executionCount} = item;
  const cell = add(pages, "section");
  cell.dataset.cell = number;
  cell.tabIndex = -1;
  const label = (zh ? "单元格 " : "Cell ") + number;
  cell.setAttribute("aria-label", label);
  if (kind === "markdown") {
    markdown(cell, source);
    return cell;
  }
  cell.className = item.hasError ? "panel failed" : "panel";
  const bar = add(cell, "div");
  bar.className = "cell-head";
  icon(bar, kind);
  add(bar, "strong", label);
  if (item.hasError) add(bar, "span", zh ? "有错误" : "Error").className = "badge";
  if (executionCount !== undefined) add(bar, "small", "In [" + executionCount + "]");
  if (kind === "code") codeBlock(cell, source, tokens);
  else add(cell, "pre", source);
  if ((!outputs.length && !omitted) || summaryOnly(item)) return cell;
  const result = add(cell, "div");
  result.className = "result";
  const caption = add(result, "div");
  caption.className = "caption";
  icon(caption, "output");
  add(caption, "span", zh ? "保存的输出" : "Saved output");
  for (const output of outputs) {
    if (output.image) {
      const image = add(result, "img");
      image.alt = (zh ? "图表来自单元格 " : "Saved plot from cell ") + number;
      image.loading = "lazy";
      image.onerror = () => image.replaceWith(zh ? "无法加载图片" : "Image unavailable");
      image.src = "data:image/png;base64," + output.image;
    } else {
      const line = add(result, "pre", output.text);
      if (output.error) line.className = "exception";
    }
  }
  if (omitted) add(result, "p", omissionMessage(omitted, zh)).setAttribute("role", "note");
  return cell;
}

function draw(root, book, context, zh, bytes) {
  const {cells, totalCells} = book;
  root.replaceChildren();
  add(root, "style", theme);
  const viewer = add(root, "div");
  viewer.className = "nb";
  viewer.lang = zh ? "zh" : "en";
  const header = add(viewer, "header");
  const file = add(header, "div");
  file.className = "file";
  icon(file, "book");
  add(file, "strong", context.filename || (zh ? "笔记本" : "Notebook"));
  add(file, "span", zh ? "只读" : "Read only");
  if (!cells.length) {
    add(viewer, "p", zh ? "没有单元格" : "No cells");
    return;
  }
  const errors = cells.flatMap((c, i) => c.hasError ? [i] : []);
  const limited = cells.filter(c => c.limited).length;
  const tools = add(header, "div");
  tools.className = "tools";
  const counter = add(tools, "span");
  if (errors.length) {
    counter.className = "error-count";
    icon(counter, "error");
    add(counter, "span", zh ? `${errors.length} 个单元格有错误` :
      `${errors.length} cell${errors.length === 1 ? "" : "s"} with errors`);
  } else {
    counter.textContent = zh ? "未发现已保存的错误" : "No saved errors found";
  }
  const prev = button(tools, "prev-error", zh ? "上一个错误" : "Previous error", "back");
  const next = button(tools, "next-error", zh ? "下一个错误" : "Next error", "next");
  prev.hidden = next.hidden = !errors.length;
  const replay = button(tools, "replay", zh ? "与本地重跑结果比较" : "Compare with a local rerun", "replay");
  add(replay, "span", zh ? "对比" : "Replay");
  replay.title = zh ? "选择本地 .ipynb 文件进行比较，不会上传或运行代码。" :
    "Choose a local .ipynb to compare. No upload or code execution.";
  replay.hidden = totalCells > 200 || !cells.some(c => c.kind === "code");
  const toggle = button(tools, "outline", zh ? "单元格导航" : "Cell outline", "outline");
  if (book.limited) {
    const status = add(viewer, "div");
    status.setAttribute("role", "status");
    icon(status, "limit");
    let message = limitSummary(cells, zh);
    if (cells.length < totalCells) {
      message += zh ? `仅检查前 ${cells.length} 个单元格（共 ${totalCells} 个）。`
        : ` Checked only the first ${cells.length} of ${totalCells} cells.`;
    }
    add(status, "span", message);
  }

  const body = add(viewer, "div");
  body.className = "body";
  const pages = add(body, "div");
  pages.className = "pages";
  pages.tabIndex = 0;
  pages.setAttribute("role", "region");
  pages.setAttribute("aria-label", zh ? "已保存的单元格" : "Saved cells");
  const budget = {left: 3000};
  const sections = cells.map((item, i) => renderCell(pages, item, i + 1, zh, budget));
  const aside = add(body, "aside");
  const outlineTitle = zh ? "单元格导航" : "Cell outline";
  add(aside, "strong", outlineTitle);
  const counts = add(aside, "div");
  counts.className = "counts";
  const code = cells.filter(c => c.kind === "code").length;
  const md = cells.filter(c => c.kind === "markdown").length;
  const raw = cells.length - code - md;
  counts.textContent = [
    zh ? `${code} 个代码` : `${code} code`,
    `${md} Markdown`,
    raw && (zh ? `${raw} 个原始` : `${raw} raw`),
  ].filter(Boolean).join("  ·  ");
  const filters = add(aside, "div");
  filters.className = "filters";
  const nav = add(aside, "nav");
  nav.setAttribute("aria-label", outlineTitle);
  const empty = add(aside, "p", zh ? "没有匹配的单元格" : "No matching cells");
  const links = cells.map((c, i) => {
    const link = add(nav, "button");
    link.type = "button";
    link.dataset.cell = i + 1;
    const label = (zh ? "单元格 " : "Cell ") + (i + 1);
    add(link, "small", String(i + 1).padStart(2, "0"));
    icon(link, c.kind);
    const title = c.source.trim().split("\n", 1)[0].replace(/^#+\s*/, "").slice(0, 100) || label;
    const heading = add(link, "span", title);
    heading.dir = "auto";
    const flags = [];
    if (c.hasError) flags.push(zh ? "错误" : "Error");
    if (c.limited) flags.push(zh ? "预览受限" : "Limited preview");
    if (flags.length) {
      const marker = add(link, "span");
      marker.className = c.hasError ? "red" : "amber";
      icon(marker, c.hasError ? "error" : "limit");
    }
    link.title = [label, title, ...flags].join(" · ");
    link.setAttribute("aria-label", link.title);
    link.onclick = () => jump(i);
    return link;
  });
  let active = -1;
  const modes = [
    ["all", zh ? "全部" : "All", cells.length, () => true],
    ["errors", zh ? "错误" : "Errors", errors.length, c => c.hasError],
    ["limited", zh ? "受限" : "Limited", limited, c => c.limited],
  ];
  for (const [mode, title, count, matches] of modes) {
    const tab = add(filters, "button", title + " " + count);
    tab.type = "button";
    tab.dataset.filter = mode;
    tab.onclick = () => {
      for (const el of filters.children) el.setAttribute("aria-pressed", String(tab === el));
      links.forEach((link, i) => { link.hidden = !matches(cells[i]); });
      empty.hidden = count > 0;
      nav.scrollTop = 0;
      revealActive();
    };
  }
  filters.firstElementChild.click();

  let narrow;
  let anchor = -1;
  function revealActive() {
    const row = links[active];
    if (aside.hidden || !row || row.hidden) return;
    if (row.offsetTop < nav.scrollTop) nav.scrollTop = row.offsetTop;
    if (row.offsetTop + row.offsetHeight > nav.scrollTop + nav.clientHeight) {
      nav.scrollTop = row.offsetTop + row.offsetHeight - nav.clientHeight;
    }
  }
  function setActive(i) {
    if (i === active) return;
    if (active >= 0) links[active].removeAttribute("aria-current");
    active = i;
    links[i].setAttribute("aria-current", "true");
    revealActive();
  }
  function showOutline(visible) {
    aside.hidden = !visible;
    pages.hidden = narrow && visible;
    toggle.setAttribute("aria-expanded", String(visible));
    if (visible) revealActive();
  }
  function layout() {
    const compact = viewer.clientWidth < 780;
    if (compact === narrow) return;
    narrow = compact;
    showOutline(!compact);
  }
  function jump(i) {
    if (narrow) showOutline(false);
    const section = sections[i];
    section.focus({preventScroll: true});
    pages.scrollTop = section.offsetTop - 14;
    anchor = pages.scrollTop;
    setActive(i);
  }
  layout();
  const observer = new ResizeObserver(layout);
  observer.observe(viewer);
  toggle.onclick = () => {
    showOutline(aside.hidden);
    if (narrow && !aside.hidden) filters.querySelector("[aria-pressed=true]").focus();
  };
  aside.onkeydown = event => {
    if (event.key === "Escape") {
      showOutline(false);
      toggle.focus();
    }
  };
  prev.onclick = () => jump(errors.findLast(i => i < active) ?? errors.at(-1));
  next.onclick = () => jump(errors.find(i => i > active) ?? errors[0]);
  pages.onscroll = () => {
    if (pages.hidden || pages.scrollTop === anchor) return;
    anchor = -1;
    const top = pages.scrollTop + 30;
    setActive(Math.max(0, sections.findLastIndex(section => section.offsetTop <= top)));
  };
  setActive(0);
  const stopReplay = enableReplay({viewer, replay, bytes, zh, add, jump, context});
  return () => {
    stopReplay();
    observer.disconnect();
  };
}

function mount(root, context) {
  const zh = context.locale.startsWith("zh");
  let cleanup;
  let worker;
  let deadline;
  let stopped = false;
  function dispose() {
    if (stopped) return;
    stopped = true;
    context.signal.removeEventListener("abort", dispose);
    clearTimeout(deadline);
    cleanup?.();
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
      if (!data || (context.localPair && (!data.cells.length || data.totalCells > 200))) return fail();
      cleanup = draw(root, data, context, zh, bytes);
    };
    // Keep the original artifact for an optional comparison without fetching it again.
    worker.postMessage(bytes);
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
  surfaces: [{
    id:"replay", slot:"page", title:"Notebook Replay",
    navigation:{label:"Notebook Replay", labelZh:"笔记本对比", icon:"file-json"},
    mount:(root, context) => mountWorkspace(root, context, mount),
  }],
  artifactPreviews: [{id:"notebook", extensions:["ipynb"], mount}],
};
