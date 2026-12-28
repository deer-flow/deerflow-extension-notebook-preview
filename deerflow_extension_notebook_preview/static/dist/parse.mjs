// Parse in a dedicated worker so closing the preview can interrupt JSON.parse.
export const maxBytes = 8 * 1024 * 1024;

function joined(value) {
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.every(line => typeof line === "string")) {
    return value.join("");
  }
  return "";
}

export function staticChunks(bytes) {
  let hasPixels = false;
  for (let offset = 33; offset + 12 <= bytes.length;) {
    const length = bytes.charCodeAt(offset) * 0x1000000 +
      (bytes.charCodeAt(offset + 1) << 16) +
      (bytes.charCodeAt(offset + 2) << 8) + bytes.charCodeAt(offset + 3);
    const type = bytes.slice(offset + 4, offset + 8);
    offset += length + 12;
    if (type === "acTL" || type === "IHDR") return false;
    if (type === "IDAT" && length) hasPixels = true;
    if (type === "IEND") return hasPixels && length === 0 && offset === bytes.length;
  }
  return false;
}

function png(value, budget) {
  const data = joined(value).replace(/\s/g, "");
  if (!data || data.length > 2800000 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(data)) return;
  let bytes;
  try {
    bytes = atob(data);
  } catch {
    return;
  }
  if (!bytes.startsWith("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR") || bytes.length < 33) return;
  const header = new DataView(Uint8Array.from(bytes.slice(16, 24), c => c.charCodeAt(0)).buffer);
  const width = header.getUint32(0);
  const height = header.getUint32(4);
  if (!width || !height || width > 4096 || height > 4096 ||
      width * height > budget.pixels || bytes.length > 2097152 ||
      bytes.length > budget.png || !staticChunks(bytes)) return;
  budget.pixels -= width * height;
  budget.png -= bytes.length;
  return data;
}

// Inspect only skipped output types. Never copy or decode their payloads.
function hasSkippedError(outputs, start) {
  for (let i = start; i < outputs.length; i++) {
    if (outputs[i]?.output_type === "error") return true;
  }
  return false;
}

export function parseNotebook(buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength > maxBytes) throw Error();
  const book = JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(buffer));
  return previewNotebook(book);
}

export function previewNotebook(book, visibleText) {
  if (book?.nbformat !== 4 || !Array.isArray(book.cells)) throw Error();
  const budget = {text: 240000, png: 4194304, pixels: 12000000, outputs: 120};
  const totalCells = book.cells.length;
  const cells = book.cells.slice(0, 200).map(cell => {
    const kind = cell?.cell_type;
    if (!["code", "markdown", "raw"].includes(kind)) throw Error();
    const outputs = [];
    const preview = {kind, outputs};
    function text(value) {
      const full = joined(value);
      const part = full.slice(0, Math.min(20000, budget.text));
      budget.text -= part.length;
      if (full.length === part.length) return part;
      preview.limited = true;
      return part + "…";
    }
    preview.source = text(cell.source);
    if (kind === "code" && Number.isSafeInteger(cell.execution_count) && cell.execution_count >= 0) {
      preview.executionCount = cell.execution_count;
    }
    if (kind === "code" && Array.isArray(cell.outputs)) {
      for (const [index, out] of cell.outputs.entries()) {
        if (budget.outputs === 0 || outputs.length === 16) {
          preview.limited = true;
          preview.omitted = {
            count: cell.outputs.length - index,
            hasError: hasSkippedError(cell.outputs, index),
          };
          if (preview.omitted.hasError) preview.hasError = true;
          break;
        }
        budget.outputs--;
        if (out?.output_type === "stream") {
          const value = text(out.text);
          visibleText?.(out,value);
          outputs.push({text:value});
        } else if (out?.output_type === "error") {
          preview.hasError = true;
          outputs.push({text: text([out.ename, ": ", out.evalue]), error: true});
        } else {
          const image = png(out?.data?.["image/png"], budget);
          if (image) outputs.push({image});
          else {
            const fallback = text(out?.data?.["text/plain"]);
            if (out?.data?.["image/png"] || !fallback) preview.limited = true;
            if (fallback) {
              visibleText?.(out,fallback);
              outputs.push({text: fallback});
            }
          }
        }
      }
    }
    return preview;
  });
  const limited = totalCells > cells.length || cells.some(cell => cell.limited);
  return {cells, totalCells, limited};
}

if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  self.onmessage = ({data}) => {
    try {
      self.postMessage(parseNotebook(data));
    } catch {
      self.postMessage(null);
    }
  };
}
