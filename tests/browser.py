"""Run with Playwright and the wheel installed. Bind only the two packaged assets."""

import argparse
import base64
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright
import deerflow_extension_notebook_preview as package

DIST = Path(package.__file__).parent / "static/dist"


class Assets(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/":
            data = b'<meta charset=utf-8><main style="width:min(720px,100%);height:95vh;margin:auto"></main>'
            mime = "text/html"
        elif self.path in ["/parse.mjs", "/index.mjs"]:
            data = (DIST / self.path[1:]).read_bytes()
            mime = "text/javascript"
        else:
            return self.send_error(404)
        self.send_response(200)
        self.send_header("Content-Type", mime)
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
            "已达到输出上限，跳过了最后一条输出（错误信息）。",
            "已达到输出上限，跳过了最后一条输出。",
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
        assert page.locator(".nb [role=note]").count() == len(messages) + 1
        assert not sections.first.locator("[role=note]").count()
        for i, message in enumerate(messages, 1):
            cell = sections.nth(i)
            assert cell.locator(".result pre").count() == 16
            assert cell.locator(".result [role=note]").inner_text() == message
        assert not sections.last.locator(".result pre").count()
        assert sections.last.locator(".result [role=note]").inner_text() == messages[0]
        assert "hidden" not in page.locator(".nb").inner_text().lower()
        assert "private detail" not in page.locator(".nb").inner_text()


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
    assert not errors, errors
    browser.close()
    print(
        engine.name,
        "OK: cells, output limits, image, inert HTML, cancellation, invalid and oversized inputs",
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
