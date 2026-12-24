from pathlib import Path
import nbformat as nb
from nbclient import NotebookClient

code = """import matplotlib.pyplot as plt

epoch = [1, 2, 3, 4, 5, 6]
train = [0.78, 0.53, 0.36, 0.24, 0.17, 0.12]
valid = [0.82, 0.57, 0.39, 0.31, 0.36, 0.44]
best = valid.index(min(valid))
print(f"Best epoch {epoch[best]} (validation loss {valid[best]})")

fig, ax = plt.subplots(figsize=(7, 2.8), layout="constrained")
ax.plot(epoch, train, "o-", color="#126782", label="Training")
ax.plot(epoch, valid, "o-", color="#bb4b13", label="Validation")
ax.annotate("Minimum", (epoch[best], valid[best]), (3.4, 0.55),
            arrowprops={"arrowstyle": "->"})
ax.set(xlabel="Epoch", ylabel="Loss", xticks=epoch)
ax.legend(frameon=False)
plt.show()"""
cells = [
    nb.v4.new_markdown_cell("# Which checkpoint would you keep?\nSix epochs, two loss curves. The values are illustrative.", id="question"),
    nb.v4.new_code_cell(code, id="loss"),
]
book = nb.v4.new_notebook(cells=cells)
NotebookClient(book, kernel_name="python3", timeout=45, record_timing=False).execute()
assert "Best epoch 4 (validation loss 0.31)" in book.cells[1].outputs[0].text
assert "image/png" in book.cells[1].outputs[1].data
book.metadata.pop("language_info", None)
for case in ("loss", "cleared"):
    if case == "cleared":
        book.cells[1].outputs = []
        book.cells[1].execution_count = None
    nb.validate(book)
    nb.write(book, Path(f"evidence/{case}.ipynb"))
