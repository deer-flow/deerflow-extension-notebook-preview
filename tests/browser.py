"""Run with Playwright and the wheel installed. Serve only the packaged modules."""

import argparse
import base64
import json
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import expect, sync_playwright
import deerflow_extension_notebook_preview as package

DIST = Path(package.__file__).parent / "static/dist"


class Assets(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/":
            data = b'<meta charset=utf-8><main style="width:min(720px,100%);height:95vh;margin:auto"></main>'
            mime = "text/html"
        elif self.path in [
            "/parse.mjs", "/index.mjs", "/theme.mjs", "/replay.mjs", "/workspace.mjs",
            "/audit.mjs", "/findings.mjs", "/chart.mjs", "/signals.mjs",
            "/classification.mjs", "/single.mjs", "/single-view.mjs", "/links.mjs",
            "/trace.mjs", "/metric-path.mjs", "/heatmap.mjs", "/walkthrough.mjs",
            "/example-notes.mjs", "/interval.mjs", "/precomputed.mjs",
            "/operands.mjs",
            "/scorecard.mjs", "/vector-path.mjs",
        ]:
            data = (DIST / self.path[1:]).read_bytes()
            mime = "text/javascript"
        else:
            return self.send_error(404)
        self.send_response(200)
        self.send_header("Content-Type", mime)
        if mime == "text/javascript":
            self.send_header("Content-Security-Policy", "sandbox")
        self.end_headers()
        self.wfile.write(data)


def check_output_limits(page):
    full = [{"output_type": "stream", "text": "ok"}] * 16
    error = {"output_type": "error", "ename": "Hidden", "evalue": "private detail"}
    extra = {"output_type": "stream", "text": "hidden text"}
    batches = [
        full, full + [error], full + [extra], full + [error, extra],
        full + [extra, error], full + [extra, extra],
    ]
    # Use the remaining 24 slots, then put an error in a cell with no visible outputs.
    batches += [full, full[:8], [error]]
    cells = [{"cell_type": "code", "source": "run()", "outputs": b} for b in batches]
    data = json.dumps({"nbformat": 4, "cells": cells})
    labels = {
        "en-US": [
            "Output limit reached. Skipped the last output (an error).",
            "Output limit reached. Skipped the last output.",
            "Output limit reached. Skipped the last 2 outputs, including an error.",
            "Output limit reached. Skipped the last 2 outputs, including an error.",
            "Output limit reached. Skipped the last 2 outputs.",
        ],
        "zh-CN": [
            "已达到输出上限，跳过了最后 1 条输出（错误信息）。",
            "已达到输出上限，跳过了最后 1 条输出。",
            "已达到输出上限，跳过了最后 2 条输出，其中包含错误。",
            "已达到输出上限，跳过了最后 2 条输出，其中包含错误。",
            "已达到输出上限，跳过了最后 2 条输出。",
        ],
    }
    for locale, messages in labels.items():
        page.evaluate("([d, locale]) => render(d, undefined, locale)", [data, locale])
        sections = page.locator(".nb section")
        sections.last.wait_for()
        assert page.locator(".nb > [role=status]").count() == 1
        assert page.locator(".nb [role=status]").count() == 1
        assert page.locator(".nb [role=note]").count() == 6
        assert not sections.first.locator("[role=note]").count()
        for i, message in enumerate(messages, 1):
            cell = sections.nth(i)
            assert cell.locator(".result pre").count() == 16
            assert cell.locator(".result [role=note]").inner_text() == message
        assert not sections.last.locator(".result pre").count()
        assert sections.last.locator(".result [role=note]").inner_text() == messages[0]
        assert "hidden" not in page.locator(".nb").inner_text().lower()
        assert "private detail" not in page.locator(".nb").inner_text()


def check_long_notebook(page):
    log = {"output_type": "stream", "text": "ok"}
    error = {"output_type": "error", "ename": "Hidden", "evalue": "private"}
    cells = [
        {"cell_type": "code", "source": str(i), "outputs": [log] * 3}
        for i in range(200)
    ]
    cells[189]["outputs"][-1] = error
    data = json.dumps({"nbformat": 4, "cells": cells})
    page.set_viewport_size({"width": 360, "height": 640})
    for locale, summary, marker in [
        ("en-US", "159 cells", "including an error"),
        ("zh-CN", "159 个单元格", "其中包含错误"),
    ]:
        page.evaluate("([d, l]) => render(d, undefined, l)", [data, locale])
        cells_view = page.locator(".nb section")
        cells_view.nth(199).wait_for(state="attached")
        assert summary in page.locator(".nb [role=status]").inner_text()
        assert page.locator(".nb [role=note]").count() == 1
        assert page.locator(".nb .result pre").count() == 120
        assert not cells_view.nth(40).locator(".result").count()
        assert marker in cells_view.nth(189).locator("[role=note]").inner_text()
        assert "private" not in page.locator(".nb").inner_text()
        page.locator(".nb button[data-action=next-error]").click()
        expect(cells_view.nth(189)).to_be_focused()
        page.locator(".nb button[data-action=outline]").click()
        current = page.locator('.nb nav button[aria-current="true"]')
        expect(current).to_have_attribute("data-cell", "190")
        expect(current).to_be_in_viewport(ratio=0.95)
        page.locator(".nb button[data-filter=errors]").click()
        page.locator(".nb button[data-filter=all]").click()
        expect(current).to_be_in_viewport(ratio=0.95)
    page.set_viewport_size({"width": 790, "height": 780})


def check_width(viewer):
    assert viewer.evaluate("""root => {
      const elements = [root, ...root.querySelectorAll('header, aside, nav, .pages, section')];
      return elements.every(el => el.scrollWidth <= el.clientWidth + 1);
    }"""), "Notebook content overflowed its panel"


def check_navigation(page):
    stream = {"output_type": "stream", "text": "ok"}
    error = {"output_type": "error", "ename": "ValueError", "evalue": "missing column"}
    omitted = {"output_type": "error", "ename": "SecretError", "evalue": "private detail"}
    cells = [
        {"cell_type": "markdown", "source": "# Results"},
        {"cell_type": "code", "execution_count": 9876, "source": "load()", "outputs": [error]},
        {"cell_type": "raw", "source": "x" * 20000 + "clipped text"},
        {"cell_type": "code", "source": "train()", "outputs": [stream] * 16 + [omitted]},
        {"cell_type": "code", "source": "done()", "outputs": []},
    ]
    data = json.dumps({"nbformat": 4, "cells": cells})
    viewer = page.locator(".nb")
    outline = viewer.locator("header button[data-action=outline]")
    sidebar = viewer.locator("aside")
    links = sidebar.locator("nav button[data-cell]")
    sections = viewer.locator("section[data-cell]")
    next_error = viewer.locator("button[data-action=next-error]")
    prev_error = viewer.locator("button[data-action=prev-error]")

    def check_jump(number):
        target = viewer.locator(f'section[data-cell="{number}"]')
        expect(target).to_be_focused()
        expect(target).to_be_in_viewport()
        expect(sidebar.locator('nav button[aria-current="true"]')).to_have_attribute(
            "data-cell", str(number)
        )

    def filter_outline(name, expected):
        sidebar.locator(f"button[data-filter={name}]").click()
        expect(sidebar.locator('button[data-filter][aria-pressed="true"]')).to_have_attribute(
            "data-filter", name
        )
        visible = links.evaluate_all("items => items.filter(b => !b.hidden).map(b => +b.dataset.cell)")
        assert visible == expected
        assert sections.count() == len(cells)
        assert viewer.locator("section[data-cell]:visible").count() == len(cells)

    # The host can give the same viewer a full tab or a narrow artifact panel.
    main = page.locator("main")
    original_width = main.evaluate("el => el.style.width")
    original_viewport = page.viewport_size
    main.evaluate("el => el.style.width = '100%'")
    for locale, label in [("en-US", "error"), ("zh-CN", "错误")]:
        page.set_viewport_size({"width": 1120, "height": 720})
        page.evaluate("([d, l]) => render(d, undefined, l)", [data, locale])
        expect(sidebar).to_be_visible()
        expect(outline).to_have_attribute("aria-expanded", "true")
        expect(links).to_have_count(len(cells))
        expect(next_error).to_have_accessible_name(re.compile(label, re.I))
        expect(prev_error).to_have_accessible_name(re.compile(label, re.I))
        expect(sections.nth(1)).to_contain_text("9876")
        expect(sections.nth(1).locator(".result")).to_contain_text("ValueError: missing column")
        expect(viewer.locator("[role=note]")).to_have_count(1)
        expect(page.locator(".nb > [role=status]")).to_have_count(1)
        for secret in ["SecretError", "private detail", "clipped text"]:
            assert secret not in viewer.inner_html()
        check_width(viewer)

        filter_outline("errors", [2, 4])
        filter_outline("limited", [3, 4])
        filter_outline("all", [1, 2, 3, 4, 5])
        sidebar.locator('button[data-cell="2"]').press("Enter")
        check_jump(2)
        next_error.press("Space")
        check_jump(4)
        next_error.click()
        check_jump(2)
        prev_error.click()
        check_jump(4)

        page.set_viewport_size({"width": 360, "height": 640})
        page.evaluate("([d, l]) => render(d, undefined, l)", [data, locale])
        expect(outline).to_have_attribute("aria-expanded", "false")
        expect(sidebar).to_be_hidden()
        check_width(viewer)
        outline.press("Enter")
        expect(outline).to_have_attribute("aria-expanded", "true")
        expect(sidebar).to_be_visible()
        check_width(viewer)
        sidebar.locator('button[data-cell="5"]').click()
        check_jump(5)
        check_width(viewer)

        page.evaluate("l => render(JSON.stringify({nbformat:4,cells:[]}), undefined, l)", locale)
        expect(viewer).to_be_visible()
        assert not viewer.locator("section, nav button[data-cell]").count()
    main.evaluate("(el, width) => el.style.width = width", original_width)
    page.set_viewport_size(original_viewport)


def check_replay(page):
    def example(value):
        return json.dumps({"nbformat": 4, "cells": [
            {"cell_type": "markdown", "source": "# Model"},
            {"cell_type": "code", "execution_count": 1, "source": "print(epoch)",
             "outputs": [{"output_type": "stream", "name": "stdout", "text": value}]},
        ]})

    original = page.viewport_size
    viewer = page.locator(".nb")
    panel = viewer.locator(".comparison")
    replay = viewer.locator("button[data-action=replay]")
    picker = viewer.locator("input[data-replay]")
    for locale, width in [("en-US", 360), ("zh-CN", 1120)]:
        page.set_viewport_size({"width": width, "height": 640})
        page.evaluate("([s,l]) => render(s, undefined, l)", [example("epoch 4"), locale])
        expect(replay).to_be_visible()
        check_width(viewer)
        with page.expect_file_chooser() as info:
            replay.press("Enter")
        info.value.set_files({"name": "other.ipynb", "mimeType": "application/json",
                              "buffer": example("epoch 6 <script>window.ran=true</script>").encode()})
        expect(panel).to_have_attribute("data-replay-state", "different")
        expect(panel.locator("mark").first).to_have_text("4")
        assert not panel.locator("script").count()
        assert panel.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        panel.locator("button[data-action=jump]").click()
        expect(viewer.locator('section[data-cell="2"]')).to_be_focused()
        expect(panel).to_be_hidden()
        for data, state in [(b"{", "invalid"), (example("epoch 4").encode(), "same")]:
            picker.set_input_files({"name": "test.ipynb", "mimeType": "application/json", "buffer": data})
            expect(panel).to_have_attribute("data-replay-state", state)
            panel.press("Escape")
            expect(panel).to_be_hidden()
            expect(replay).to_be_focused()
    page.set_viewport_size(original)


def check_classification(page):
    examples = Path(__file__).resolve().parents[1] / ".github/scripts/reports"
    first = (examples / "iris-first.ipynb").read_text(encoding="utf-8")
    second = (examples / "iris-second.ipynb").read_bytes()
    original = page.viewport_size
    for locale, width, answer in [("en-US", 360, "Yes → No"), ("zh-CN", 1120, "是 → 否")]:
        page.set_viewport_size({"width": width, "height": 720})
        page.evaluate("([s,l]) => render(s, undefined, l)", [first, locale])
        viewer = page.locator(".nb")
        expect(viewer.locator("button[data-action=replay]")).to_be_visible()
        viewer.locator("input[data-replay]").set_input_files({
            "name": "iris.ipynb", "mimeType": "application/json", "buffer": second,
        })
        card = viewer.locator("[data-classification]")
        expect(card.locator("[data-recall=lower] bdi")).to_have_text("versicolor")
        card.locator("[data-recall-floor]").fill("0.85")
        expect(card.locator("output")).to_have_text(answer)
        assert card.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
        viewer.locator("[data-action=jump]").click()
        expect(viewer.locator('section[data-cell="2"]')).to_be_focused()
    page.set_viewport_size(original)


def workspace_lifecycle(page):
    """Drop files, interrupt a read, and make sure no previous result comes back."""
    for locale in ("en-US", "zh-CN"):
        page.evaluate("""async locale => {
          const ext = (await import('/index.mjs')).default;
          const [surface] = ext.surfaces;
          if (surface.slot !== 'page' || surface.id !== 'replay') throw Error('missing Replay page');
          const host = document.querySelector('main').shadowRoot;
          const root = document.createElement('div');
          host.append(root);
          const controller = new AbortController();
          const active = surface.mount(root, {locale, signal:controller.signal});
          const pick = side => root.querySelector('[data-action='+side+']');
          const fail = name => { throw Error(name); };
          const drop = side => {
            const transfer = new DataTransfer();
            transfer.items.add(new File(['{}'], '<b>local</b>.ipynb'));
            pick(side).dispatchEvent(new DragEvent('drop', {dataTransfer:transfer, cancelable:true}));
            if (pick(side).querySelector('bdi').textContent !== '<b>local</b>.ipynb' ||
                pick(side).querySelector('bdi b')) fail('filename interpreted as markup');
          };
          if (locale==='zh-CN' && !pick('compare').innerText.includes('对比')) fail('locale');
          const read = File.prototype.arrayBuffer;
          let finish;
          try {
            File.prototype.arrayBuffer = () => new Promise(resolve => {
              finish = () => resolve(new TextEncoder().encode('{"nbformat":4,"cells":[]}').buffer);
            });
            for (const stop of ['reset', 'dispose']) {
              finish = undefined;
              drop('first');
              drop('second');
              pick('compare').click();
              if (!finish) fail('no file read');
              if (stop === 'reset') pick('reset').click();
              else { controller.abort(); active.dispose(); active.dispose(); }
              finish();
              await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
              if (root.querySelector('.nb, [role=alert]:not([hidden])')) fail('late update');
              if (stop === 'reset' && !pick('compare').disabled) fail('retained files');
            }
            if (root.childElementCount) fail('surface leaked');
          } finally {
            File.prototype.arrayBuffer = read;
            active.dispose();
            root.remove();
          }
        }""", locale)


def exercise(engine, origin, image, screen):
    browser = engine.launch()
    page = browser.new_page(viewport={"width": 790, "height": 780})
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on(
        "request",
        lambda r: errors.append(r.url[:80]) if not r.url.startswith(origin) else None,
    )
    page.goto(origin)
    page.evaluate("""async () => {
      const ext = (await import('/index.mjs')).default;
      const view = ext.artifactPreviews[0];
      if (ext.module !== 'notebook-preview' || view.extensions.join() !== 'ipynb') throw Error();
      const host = document.querySelector('main').attachShadow({mode:'open'});
      const root = document.createElement('div');
      root.style.height = '100%';
      host.append(root);
      window.failed = 0;
      window.render = (text, mode, locale='en-US') => {
        window.ctrl?.dispose();
        window.abort = new AbortController();
        const bytes = new TextEncoder().encode(text).buffer;
        window.ctrl = view.mount(root, {
          filename:'example.ipynb',locale,signal:abort.signal,
          onError:()=>failed++,
          readFile:()=>mode==='delayed' ? new Promise(resolve=>window.finish=()=>resolve(bytes)) : Promise.resolve(bytes)
        });
        if (mode === 'cancel') queueMicrotask(() => abort.abort());
      };
    }""")
    notebook = {
        "nbformat": 4,
        "cells": [
            {
                "cell_type": "markdown",
                "source": [
                    "# Training history\n",
                    "How does the model perform on unseen data?",
                ],
            },
            {
                "cell_type": "code",
                "source": "plot_loss(history)\nprint('12 epochs')",
                "outputs": [
                    {"output_type": "stream", "text": "12 epochs"},
                    {
                        "output_type": "display_data",
                        "data": {
                            "image/png": image,
                            "text/html": "<script>window.ran=true</script>",
                        },
                    },
                ],
            },
            {
                "cell_type": "code",
                "source": "history['loss'][-1]",
                "outputs": [
                    {"output_type": "execute_result", "data": {"text/plain": "0.372"}}
                ],
            },
        ],
    }
    data = json.dumps(notebook)
    page.evaluate("d => render(d)", data)
    page.locator("section img").evaluate("img => img.decode()")
    assert page.locator("section").count() == 3
    assert "12 epochs" in page.locator("section").nth(1).locator(".result").inner_text()
    assert page.locator("section").nth(2).locator(".result pre").inner_text() == "0.372"
    if screen:
        page.screenshot(path=screen)
    check_output_limits(page)
    check_long_notebook(page)
    check_navigation(page)
    check_replay(page)
    check_classification(page)
    page.evaluate("""() => render(JSON.stringify({nbformat:4,cells:[
      {cell_type:'markdown',source:'<img src=https://invalid.example/x>'},
      {cell_type:'code',source:'window.ran=true',outputs:[{data:{'text/html':'<iframe src=https://invalid.example></iframe>'}}]}
    ]}))""")
    page.locator(".nb [role=status]").wait_for()
    assert not page.locator("iframe, img, script").count()
    assert not page.evaluate("window.ran")
    page.evaluate("d=>render(d,'delayed')", data)
    page.evaluate("()=>{abort.abort();finish()}")
    page.evaluate("d=>render(d,'cancel')", data)
    page.evaluate(
        "()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))"
    )
    assert not page.locator(".nb").count()
    assert page.evaluate("failed") == 0
    page.evaluate("()=>render('{')")
    page.wait_for_function("failed===1")
    page.evaluate("()=>render('x'.repeat(8388609))")
    page.wait_for_function("failed===2")
    page.evaluate("()=>{ctrl.dispose(); ctrl.dispose()}")
    workspace_lifecycle(page)
    assert not errors, errors
    browser.close()
    print(
        engine.name,
        "OK: cells, navigation, output limits, image, inert HTML, cancellation, invalid and oversized inputs",
    )


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("png", type=Path)
    cli.add_argument("--screen")
    args = cli.parse_args()
    with (
        ThreadingHTTPServer(("127.0.0.1", 0), Assets) as server,
        sync_playwright() as pw,
    ):
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            exercise(
                pw.chromium,
                f"http://127.0.0.1:{server.server_port}/",
                base64.b64encode(args.png.read_bytes()).decode(),
                args.screen,
            )
        finally:
            server.shutdown()
