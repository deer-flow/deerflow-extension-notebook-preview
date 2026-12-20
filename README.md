# Notebook preview for DeerFlow

Open a saved Jupyter notebook in the artifact panel to see a plot with the cell that produced it. The preview reads UTF-8 nbformat 4 files. It shows code, raw text, basic Markdown, saved streams, error summaries, plain text and static PNGs. The browser never runs notebook code or renders saved HTML, JavaScript, SVG or widgets.

The extension uses the [artifactPreviews contract](https://github.com/bytedance/deer-flow/blob/14d1fb83fb27d34f9afd253c0b1518f0229fd528/frontend/src/core/extensions/contracts.ts) and uses the installed extension's assets. Serve the assets from the UI origin so the browser can start the module worker. The extension requests no tools or backend routes.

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

A notice indicates omitted or shortened content. When a plot exceeds a limit the viewer tries its plain-text representation.

## Test the installed package

Use Python 3.12+, Node 22 and a DeerFlow checkout at the revision linked above. Run these commands from this directory in a fresh virtual environment. Pass the browser test a small static PNG.

```sh
uv build --wheel
uv pip install /path/to/deer-flow/backend/packages/extension-api dist/*.whl playwright
python -m playwright install chromium
python tests/test_registration.py -v
node --test tests/parse.test.mjs
python tests/browser.py /path/to/plot.png --screen preview.png
```

The browser test serves the installed modules on loopback and supplies a test artifact context. It checks which cell owns the plot, cancellation, inert content, and malformed or oversized files. A live Gateway and frontend are still needed to verify integration in a deployment.
