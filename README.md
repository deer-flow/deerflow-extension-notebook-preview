# Notebook preview for DeerFlow

Compare two Jupyter notebooks in the workspace or open a saved notebook in a compatible artifact panel. The preview reads UTF-8 nbformat 4 files. It shows code, raw text, basic Markdown, saved streams, error summaries, plain text and static PNGs. The browser never runs notebook code or renders saved HTML, JavaScript, SVG or widgets.

The extension uses the [artifactPreviews contract](https://github.com/bytedance/deer-flow/blob/14d1fb83fb27d34f9afd253c0b1518f0229fd528/frontend/src/core/extensions/contracts.ts) and uses the installed extension's assets. Serve the assets from the UI origin so the browser can start the module worker. The extension requests no tools or backend routes.

## Review a notebook

Open the outline to jump to a cell. On wide panels it opens alongside the
notebook. On narrow panels use the outline button in the toolbar.
The filters change only the outline, leaving surrounding code in place.

- **Errors** lists cells with a saved Jupyter error, including errors beyond the
  output limit. The arrows cycle through those cells. Text on stderr alone
  does not count as an error.
- **Limited** lists cells with shortened or omitted content. A cell can appear
  in both filters. The summary and outline cover only the first 200 cells.
- **In [n]** shows the saved execution count. It does not prove that the output
  is current or that the notebook ran from top to bottom.

## Check one saved notebook

Select an .ipynb file in the first slot and check the saved classification
results locally. Replay compares the diagonal count, class sizes and rounded
per-class recall, precision and F1. It looks for a one-to-one assignment
of classes, since the printed matrix does not identify its rows. A possible
assignment does not establish that the predictions came from the same run.

Replay connects printed tables by matching both variable names in order,
before checking any numbers. It follows simple Python calls, locally printed
assignments and a small set of display options. A bare confusion matrix
must have one plain NumPy result with the same execution counter. The
matrix and report may be assigned separately, aliased and displayed in
either order. The source view shows the intervening code and the original
assignments. From the first calculation to the final display Replay follows
at most 24 cell boundaries, counting Markdown as well as code.

Recognized steps include metric headings, short explanations of a matrix,
sklearn metric imports, scalar scores and tables for independent predictions.
Replay preserves a recognized undefined-precision warning on a partial
check and can skip a terminal PNG plot after printed counts. It never uses
the image as data. An assignment to either input breaks the link.
Cross-cell links need consecutive, unique positive execution counts, even
when the calls are adjacent. Missing, invalid, repeated or discontinuous
numbers require reader confirmation.

For binary classes 0 and 1 Replay also recognizes a limited set of metric
walkthroughs. It checks the source of each intermediate step, the operands
and the saved scalar values against the matrix. It can follow a sequence of
precision, recall and F1 calculations or an unpacking of the four counts.
Raw formula text and metric explanations are inert. The optional heatmap
is never decoded. A trailing cross-tabulation is checked as plain text only.
These checks do not establish which class should be positive or whether the
author supplied ground truth first.

Replay also checks selected multiclass paths with per-class arrays, macro
averages and explicit input lengths. A clearly marked teaching example in
Markdown can be skipped. Its numbers never supply evidence for a link.
When a cell stores a binary report and matrix together, the intervening
score summary must agree with the counts. ROC AUC uses scores unavailable
from the table and remains unverified. For paired season summaries Replay
flags a single conflicting metric heading and shows both years.

A simple prediction followed by a metrics import, or a single alias of the
truth vector, may start a new trace. A saved report can precede a matrix
and a score summary when all four displayed scores agree with that matrix.
The viewer calls out different prediction arguments, a newly saved vector
followed by tables using a different one, and a direct prediction passed
as ground truth. These are reading cues. Only the author knows which model
and split were intended.

A new prediction, an unexplained output, an unsupported statement or a
competing link stops automatic pairing. The UI shows the calls and their
saved run numbers. This is static evidence. Edited outputs and changes in
kernel state cannot always be detected.

Other tables require an explicit choice. Check the code and
the raw outputs before selecting them. Only use unweighted counts from the
same single-label classification task. Historical reports with no accuracy
line get a partial check. Micro averages are never substituted for accuracy.
When a class has no predictions, its precision is left unchecked.

Without a paired matrix, Replay can still bound the number of correct
predictions from printed accuracy, per-class recall and counts for up to
100 classes. It includes both endpoints for half-way rounding. An interval
cannot establish that any particular matrix produced the report.

Pair comparisons accept 2 to 40 classes with positive integer supports, square
integer matrices and complete reports with one to six decimal places. It
does not reconstruct missing rows, evaluate code, or inspect a heatmap to
recover counts. Large or incomplete outputs may be skipped. An empty
result gives no assurance that a notebook is consistent.

## Notebook Replay

On DeerFlow 2.2.0 and newer, open **Notebook Replay** in the workspace
at `/workspace/extensions/notebook-preview/replay`. Select two saved
`.ipynb` files, check their order and choose **Compare outputs**.
Both files stay in the browser. **Start over** clears the current pair.
Replay accepts up to 8 MiB and 200 cells per notebook.

On hosts with artifact previews, open an artifact and choose **Replay** to select a second, already executed
`.ipynb` from disk. The browser compares the original artifact bytes with
the selected file in a worker. It neither uploads the second file nor starts
a kernel. Choose a cell number to return to the original notebook.

The raw comparison requires the same code in the same order. It ignores
Markdown and output metadata. Changed PNG bytes alone may reflect plotting libraries
or fonts. An execution error or missing evidence is shown separately.
Two matching files do not establish that either came from a clean run.
Use a trusted environment to generate the second file.

### Reading ordinary notebook outputs

Open two executed notebooks with matching code and declared kernels. No setup
inside either notebook is required. Replay looks for these kinds of evidence.

- **Stored samples.** A single direct Plotly scatter or bar chart or a
  Vega-Lite chart with inline rows can expose its original data. Choose a
  series, compare its largest sampled value and all tied keys, then expand
  the value table. The chart is redrawn from those samples. A PNG fallback
  may be stale. Changes in axes, labels, order or adjacent outputs can
  require review. Transforms and external datasets are never evaluated.
- **Category leaders.** Grouped Plotly bars with the same categorical keys
  and a shared linear scale also show the highest series at each key.
  A new leader and a change involving a tie are counted separately.
  Both series can keep the same peak while the lead changes in one category.
  This comparison covers stored values only. Stacked bars, mixed axes,
  templates and unaligned categories receive no category verdict.
- **Printed measurements.** Select a labelled number such as `MAE: 313.00 g`
  and set your own inequality. Replay pairs a unique label and unit at the
  same output and line within the aligned code cell. It compares the printed
  decimals exactly, including scientific notation. They may already be
  rounded. A rule applies only to that measurement.
- **Recall by class.** For example, two classifiers can both get 42 out of
  45 examples right while recall for one class drops from 0.93 to 0.80.
  Enter a floor such as 0.85 to see whether every printed recall meets it.
  Replay compares a single complete scikit-learn classification report in
  each matching cell's stdout. Labels, row order, positive integer supports
  and decimal precision must match. A legacy `avg / total` line leaves
  accuracy blank. Multiple reports in one cell remain raw output.
  The comparison assumes unweighted counts. It excludes impossible rounded
  counts, inconsistent F1 or aggregate values and ambiguous class names.
  These checks cannot authenticate a report.
  Each report supports 2–40 classes with 1–6 decimal places, up to 160
  class rows per comparison. The threshold is inclusive and stays local.
  Equal printed accuracy can result from rounding. Equal supports do not
  establish that the examples or training procedures were the same.

The browser never guesses a threshold from source code or a numerical
conclusion from pixels. The summary download includes chart classifications
and counts of measurements and class recall changes only. There are limits of 16 charts, 4,096 samples
per chart, 16,000 samples overall, and 12 measurements per cell (64 total).
Only the first 16 output positions in a cell are eligible and an incomplete
cell preview can prevent pairing.

### Plot evidence (experimental)

The worker checks a separate optional record on each PNG output, even when
the image bytes match. Put these eight keys in `output.metadata.replay_v1`.

| Key | Meaning |
|---|---|
| `png` | Lowercase SHA-256 of the decoded PNG |
| `data` | Same digest format, over an ordered representation of the plotted series |
| `axes` | Digest of scales, direction, labels, units, series mapping and other meaningful encodings |
| `rule`, `metric` | Stable, nonempty labels up to 160 UTF-16 units each |
| `op` | One of `<`, `<=`, `>`, `>=` |
| `value`, `threshold` | Finite numbers in the same units, before display rounding |

Use the same canonical serialization in both runs. Include colors in the
semantic record if they encode categories. Each cell needs exactly one
visible plot at the same output position. For comparable records, Replay
recomputes the decision, distinguishes data drift from presentation-only
changes, and shows the exact interval of thresholds that would separate
the measurements. Trying a threshold does not edit the file or verdict.

Choose **Compare overlay** to slide between saved and local plots in the
same frame. The browser fits each image without changing its aspect ratio.
The overlay is a visual aid. It does not align coordinate systems or
contribute to the decision.

Changed axes or rules require review. Missing, malformed, or stale records
cannot justify a verdict. Verification needs Web Crypto in a secure context.
The PNG check detects an accidental mismatch. It cannot authenticate the
producer, verify the supplied measurements or detect a misleading encoding
omitted by the producer. A verdict applies only to the stated question,
never to all possible interpretations of a chart.

## Host compatibility

DeerFlow **2.2.0** supports the standalone workspace page in this prototype.
The [page contract](https://github.com/bytedance/deer-flow/blob/58fc5bd5b8e6ea46538e9481ba06ca2a46e14e2a/frontend/src/core/extensions/contracts.ts#L9-L31)
does not pass the notebook from a chat to the page. Select both files locally.
The original artifact panel still cannot preview a notebook. Its Gateway can load the package,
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
The Gateway needs Python 3.12+. The local comparison page uses the workspace
page API. Opening a chat artifact also requires the artifact preview API.

```sh
cd backend
uv run deerflow extensions install /path/to/deerflow-extension-notebook-preview --yes
```

Restart the Gateway and refresh the browser. Open **Notebook Replay** and
select two saved notebooks. On compatible hosts, also open an `.ipynb` artifact
with saved outputs. A code cell and its plot should appear together. A notebook saved
without outputs shows the cell sources only. To disable the viewer, set
`config.enabled` to `false` for this plugin and restart the Gateway.

## Limits

The host supplies the complete file. The viewer rejects files over 8 MiB before parsing. Closing the preview terminates the worker. A parse taking over ten seconds falls back to the host's error handler.

- Up to 200 cells and 120 saved outputs, with at most 16 outputs per cell.
- Up to 20,000 UTF-16 code units per text block and 240,000 total.
- Up to 2 MiB per PNG, 4 MiB total, 4,096 pixels per side and 12 million pixels in total.

A single banner groups cells whose outputs were skipped entirely at the
notebook limit. Partly shown cells and cells with a skipped error keep their
own notes. The viewer checks skipped output types until it finds an error,
without displaying its details.
When a plot exceeds a limit the viewer tries its plain-text representation.

## Test the installed package

Use Python 3.12+, Node 22 and [DeerFlow at 14d1fb83](https://github.com/bytedance/deer-flow/commit/14d1fb83fb27d34f9afd253c0b1518f0229fd528) to match the `compatible-release` CI job. Run these commands from this directory in a fresh virtual environment. Pass the browser test a small static PNG.

```sh
uv build --wheel
uv pip install /path/to/deer-flow/backend/packages/extension-api dist/*.whl playwright
python -m playwright install chromium
python tests/test_registration.py -v
node --test tests/*.test.mjs
python tests/browser.py /path/to/plot.png --screen preview.png
```

Regular CI and release candidate builds use
[`release-check.sh`](.github/scripts/release-check.sh) to run this Chromium
test against the installed wheel. For a release tag, the workflow reuses
verified evidence for the same source tree, wheel and required host.
Otherwise, it rebuilds and reruns the test. The Gateway and Next.js
integration test and future Replay checks are separate.

The browser test serves the installed modules on loopback and supplies a test artifact context. It checks which cell owns the plot, cancellation, inert content, and malformed or oversized files. A live Gateway and frontend are still needed to verify integration in a deployment.

This branch tests an unreleased prototype. The 0.1.0 package does not include Replay.
