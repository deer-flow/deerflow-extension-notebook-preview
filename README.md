# Notebook preview for DeerFlow

Open a saved Jupyter notebook in the artifact panel to see a plot with the cell that produced it. The preview reads UTF-8 nbformat 4 files. It shows code, raw text, basic Markdown, saved streams, error summaries, plain text and static PNGs. The browser never runs notebook code or renders saved HTML, JavaScript, SVG or widgets.

The extension uses the [artifactPreviews contract](https://github.com/bytedance/deer-flow/blob/14d1fb83fb27d34f9afd253c0b1518f0229fd528/frontend/src/core/extensions/contracts.ts) and uses the installed extension's assets. Serve the assets from the UI origin so the browser can start the module worker. The extension requests no tools or backend routes.

## Host compatibility

DeerFlow **2.2.0 cannot preview notebooks**. Its Gateway can load the package,
but the frontend lacks `artifactPreviews`. [The browser check](https://github.com/deer-flow/deerflow-extension-notebook-preview/actions/runs/51085525467/job/157741593555)
retrieved the file and showed an empty viewer.

On [DeerFlow 2.3.0-dev at f8fa22e2](https://github.com/bytedance/deer-flow/commit/f8fa22e2e23adef1ad27a17b9a006b7f39b56f8f),
[Notebook Preview 0.1.0](https://pypi.org/project/deerflow-extension-notebook-preview/0.1.0/)
shows saved text and plots alongside the code that produced them.

The [Chromium test](https://github.com/deer-flow/deerflow-extension-notebook-preview/actions/runs/51085525467/job/157741594388) uploads a notebook through the Gateway
and opens it in the Next.js viewer. See the [test script](https://github.com/deer-flow/deerflow-extension-notebook-preview/blob/a5aa63f5e603c9230bc8e7b0d59c27d3fdba4d51/tests/host/view.mjs)
and [host setup](https://github.com/deer-flow/deerflow-extension-notebook-preview/blob/a5aa63f5e603c9230bc8e7b0d59c27d3fdba4d51/.github/workflows/check-host.yml)
for both builds.

## Install from source

In a configured DeerFlow checkout, use the absolute path to this extension.
The Gateway needs Python 3.12+ and a host with browser preview support.

```sh
cd backend
uv run deerflow extensions install /path/to/deerflow-extension-notebook-preview --yes
```

Restart the Gateway and refresh the browser. Open an `.ipynb` artifact with saved
outputs. A code cell and its plot should appear together. A notebook saved
without outputs shows the cell sources only. To disable the viewer, set
`config.enabled` to `false` for this plugin and restart the Gateway.

## Limits

The host supplies the complete file. The viewer rejects files over 8 MiB before parsing. Closing the preview terminates the worker. A parse taking over ten seconds falls back to the host's error handler.

- Up to 200 cells and 120 saved outputs, with at most 16 outputs per cell.
- Up to 20,000 UTF-16 code units per text block and 240,000 total.
- Up to 2 MiB per PNG, 4 MiB total, 4,096 pixels per side and 12 million pixels in total.

A notice indicates omitted or shortened content. The note under each cell
counts only the outputs skipped because of an output limit. The viewer checks
their types until it finds an error and flags it without showing its contents.
When a plot exceeds a limit the viewer tries its plain-text representation.

## Test the installed package

Use Python 3.12+, Node 22 and [DeerFlow at 14d1fb83](https://github.com/bytedance/deer-flow/commit/14d1fb83fb27d34f9afd253c0b1518f0229fd528) to match the `compatible-release` CI job. Run these commands from this directory in a fresh virtual environment. Pass the browser test a small static PNG.

```sh
uv build --wheel
uv pip install /path/to/deer-flow/backend/packages/extension-api dist/*.whl playwright
python -m playwright install chromium
python tests/test_registration.py -v
node --test tests/parse.test.mjs
python tests/browser.py /path/to/plot.png --screen preview.png
```

Regular CI and release candidate builds use
[`release-check.sh`](.github/scripts/release-check.sh) to run this Chromium
test against the installed wheel. For a release tag, the workflow reuses
verified evidence for the same source tree, wheel and required host.
Otherwise, it rebuilds and reruns the test. The Gateway and Next.js
integration test and future Replay checks are separate.

The browser test serves the installed modules on loopback and supplies a test artifact context. It checks which cell owns the plot, cancellation, inert content, and malformed or oversized files. A live Gateway and frontend are still needed to verify integration in a deployment.
