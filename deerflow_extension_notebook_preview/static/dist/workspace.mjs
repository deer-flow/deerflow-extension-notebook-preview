import { maxBytes } from "./parse.mjs";
import { mountSingle } from "./single-view.mjs";

// A page surface is available even on hosts without an artifact preview slot.
// All file handles belong to this mount. No thread ID or Gateway calls needed.
export function mountWorkspace(root, context, mountNotebook) {
  const zh = context.locale.startsWith("zh");
  const t = (en, cn) => zh ? cn : en;
  const add = (parent, tag, text = "") => {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  };
  function button(parent, id, label, action) {
    const b = add(parent, "button", label);
    b.type = "button";
    b.dataset.action = id;
    b.onclick = action;
    return b;
  }
  const workspace = add(root, "div");
  workspace.dataset.replayWorkspace = "";
  workspace.lang = zh ? "zh" : "en";
  add(workspace, "style", styles);
  const controls = add(workspace, "div");
  controls.className = "nr-controls";
  const privacy = add(controls, "span", t("Files stay in this browser", "文件仅在此浏览器中读取"));
  privacy.className = "nr-private";
  const reset = button(controls, "reset", t("Start over", "重新选择"), () => clear());
  const setup = add(workspace, "div");
  setup.className = "nr-setup";
  add(setup, "h2", t("Review saved notebooks", "检查已保存的笔记本"));
  add(setup, "p", t("Check a confusion matrix against a classification report in the first file, or compare two runs of the same code. No cells run.",
    "核对第一个文件中的混淆矩阵与分类报告，或对比相同代码的两次运行结果。不会执行任何单元格。"));
  const slots = add(setup, "div");
  slots.className = "nr-slots";
  const files = [null, null];
  const cards = files.map((_, i) => {
    const id = i ? "second" : "first";
    const title = i ? t("Second notebook", "第二个笔记本") : t("First notebook", "第一个笔记本");
    const slot = add(slots, "div");
    const input = add(slot, "input");
    input.hidden = true;
    input.type = "file";
    input.accept = ".ipynb";
    input.dataset.pick = id;
    const card = button(slot, id, "", () => input.click());
    card.className = "nr-file";
    const heading = add(card, "span");
    add(heading, "span", i ? "02" : "01").setAttribute("aria-hidden", "true");
    add(heading, "strong", title);
    const name = add(card, "bdi");
    const hint = add(card, "small");
    function refresh() {
      const file = files[i];
      card.dataset.ready = String(!!file);
      name.textContent = file?.name ?? t("Choose a file", "选择文件");
      name.title = file?.name ?? "";
      hint.textContent = file
        ? Math.ceil(file.size / 1024) + t(" KiB · Click to replace", " KiB · 点击替换")
        : t("or drop an .ipynb here", "或将 .ipynb 文件拖放到此处");
    }
    function choose(list) {
      if (!list?.length || stopped || setup.hidden) return;
      const file = list[0];
      const valid = list.length === 1 && /\.ipynb$/i.test(file.name) && file.size <= maxBytes;
      files[i] = valid ? file : null;
      setError(valid ? "" : t("Choose one .ipynb file up to 8 MiB.", "请选择一个不超过 8 MiB 的 .ipynb 文件。"));
      update();
    }
    input.onchange = () => { choose(input.files); input.value = ""; };
    card.ondragover = event => {
      event.preventDefault();
      card.dataset.drag = "true";
    };
    card.ondragleave = () => { delete card.dataset.drag; };
    card.ondrop = event => {
      event.preventDefault();
      event.stopPropagation();
      delete card.dataset.drag;
      choose(event.dataTransfer?.files);
    };
    return { card, refresh };
  });
  const alert = add(setup, "p");
  alert.setAttribute("role", "alert");
  const footer = add(setup, "div");
  footer.className = "nr-footer";
  add(footer, "small", t("Up to 8 MiB and 200 cells per file", "每个文件最多 8 MiB、200 个单元格"));
  const actions = add(footer, "div");
  const single = button(actions, "single", t("Check one notebook", "检查单个笔记本"), () => open(true));
  const swap = button(actions, "swap", t("Swap files", "交换文件"), () => {
    files.reverse();
    update();
  });
  const compare = button(actions, "compare", t("Compare outputs →", "对比输出 →"), () => open(false));
  const view = add(workspace, "div");
  view.className = "nr-view";
  let active;
  let stopped = false;
  function setError(text) {
    alert.hidden = !text;
    alert.textContent = text;
  }
  function update() {
    cards.forEach(item => item.refresh());
    reset.hidden = !files.some(Boolean) && view.hidden;
    single.disabled = !files[0];
    compare.disabled = swap.disabled = !files.every(Boolean);
  }
  function clear(error = "") {
    if (stopped) return;
    active?.dispose();
    active = undefined;
    files.fill(null);
    view.hidden = true;
    setup.hidden = false;
    update();
    setError(error);
    cards[0].card.focus();
  }
  function open(one) {
    if (stopped || active || !files[0] || (!one && !files[1])) return;
    const [first, second] = files;
    setup.hidden = true;
    view.hidden = false;
    reset.focus({ preventScroll:true });
    const onError = () => clear(t("Could not read the first notebook. Choose a valid nbformat 4 file.",
      "无法读取第一个笔记本。请选择有效的 nbformat 4 文件。"));
    if (one) {
      active = mountSingle(view, first, {add, button, t, onError});
      return;
    }
    active = mountNotebook(view, {
      locale:context.locale, signal:context.signal, filename:first.name,
      localPair:second, readFile:() => first.arrayBuffer(),
      onError,
    });
  }
  function dispose() {
    if (stopped) return;
    stopped = true;
    context.signal.removeEventListener("abort", dispose);
    active?.dispose();
    active = undefined;
    files.fill(null);
    workspace.remove();
  }
  view.hidden = true;
  setError("");
  update();
  if (context.signal.aborted) dispose();
  else context.signal.addEventListener("abort", dispose, { once:true });
  return { dispose };
}

const styles = `
[data-replay-workspace] {
  --nr-ink:light-dark(#192539,#edf2fc); --nr-soft:light-dark(#f6f8fc,#141c29);
  --nr-muted:light-dark(#55657b,#b2c0d7); --nr-edge:light-dark(#dce3ed,#384458);
  --nr-tone:light-dark(#4a49cc,#c9c5ff); --nr-tint:light-dark(#eeefff,#2c2d50);
  color:var(--nr-ink); font:14px/1.5 system-ui,sans-serif; container-type:inline-size;
}
.nr-setup[hidden],.nr-view[hidden],.nr-controls [hidden],.nr-setup [hidden] {display:none!important}
.nr-controls,.nr-footer,.nr-footer>div,.nr-file>span,.nr-private {
  display:flex; align-items:center; gap:12px;
}
.nr-controls,.nr-footer { justify-content:space-between; flex-wrap:wrap }
.nr-footer>div { flex-wrap:wrap }
.nr-controls { margin-bottom:14px; min-height:36px }
.nr-private { font-weight:550; color:light-dark(#087662,#71ddba); font-size:13px; gap:8px }
.nr-private:before { content:""; width:7px; height:7px; border-radius:50%; background:currentColor }
.nr-setup,.nr-view { border:1px solid var(--nr-edge); border-radius:16px; overflow:hidden }
.nr-view { height:clamp(23rem,73dvh,62rem); min-width:0 }
.nr-setup { padding:clamp(18px,4cqw,42px) }
.nr-setup h2 { font-size:clamp(21px,3cqw,28px); letter-spacing:-.03em; margin:0 }
.nr-setup p { color:var(--nr-muted); max-width:64ch; margin:6px 0 0 }
.nr-setup [role=alert] { color:light-dark(#af143c,#ff99a2); margin:0 0 14px }
.nr-setup button,.nr-controls button { border:1px solid var(--nr-edge); background:transparent;
  font:inherit; font-weight:600; color:inherit; cursor:pointer; padding:8px 14px; border-radius:9px }
.nr-setup button:hover:enabled,.nr-controls button:hover { border-color:var(--nr-tone) }
.nr-setup button:focus-visible,.nr-controls button:focus-visible { outline:3px solid var(--nr-tone); outline-offset:3px }
.nr-slots { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:16px; margin:26px 0 }
.nr-setup .nr-file { display:flex; flex-direction:column; text-align:left; width:100%; align-items:start;
  border:1.5px dashed var(--nr-edge); padding:22px; background:var(--nr-soft); border-radius:12px }
.nr-setup .nr-file[data-ready=true] { border-style:solid; border-color:var(--nr-tone) }
.nr-setup .nr-file[data-drag=true],.nr-setup .nr-file:hover { background:var(--nr-tint) }
.nr-file>span>span { background:var(--nr-tint); color:var(--nr-tone); padding:4px 8px; border-radius:7px;
  font:600 12px/1.5 ui-monospace,monospace }
.nr-file bdi { margin-top:26px; font-size:17px; color:var(--nr-tone); max-width:100%;
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis }
.nr-setup small { font-size:13px; color:var(--nr-muted); font-weight:400 }
.nr-setup button[data-action=compare] { background:#4a49cc; color:white; border-color:#4a49cc }
.nr-setup button:disabled { opacity:.58; cursor:default }
@container (max-width: 610px) {
  .nr-slots { grid-template-columns:minmax(0,1fr); margin:16px 0; gap:12px }
  .nr-setup .nr-file { padding:15px }
  .nr-file bdi { margin-top:10px }
  .nr-footer>div { flex-wrap:wrap; gap:8px; width:100% }
  .nr-footer button { flex:auto; padding:8px; font-size:13px }
  .nr-controls button { padding:6px 8px; font-size:12px }
  .nr-private { font-size:12px }
}
`;
