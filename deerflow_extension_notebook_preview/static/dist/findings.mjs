// A recorded rule is one question about a plot, not a verdict on a notebook.
// The PNG digest catches stale attachments. A producer can still falsify a record.
const schema = ["png", "data", "axes", "rule", "metric", "value", "op", "threshold"];
const operators = new Map([
  ["<", (x, t) => x < t], ["<=", (x, t) => x <= t],
  [">", (x, t) => x > t], [">=", (x, t) => x >= t],
]);
const label = x => typeof x === "string" && x.trim() === x && x.length > 0 &&
  x.length <= 160 && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(x);
const digest = x => typeof x === "string" && /^[0-9a-f]{64}$/.test(x);
function valid(r) {
  return r && typeof r === "object" && !Array.isArray(r) &&
    Object.keys(r).length === schema.length && schema.every(k => Object.hasOwn(r, k)) &&
    digest(r.png) && digest(r.data) && digest(r.axes) && label(r.metric) && label(r.rule) &&
    operators.has(r.op) && Number.isFinite(r.value) && Number.isFinite(r.threshold);
}

export async function pngDigest(bytes) {
  const result = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(result), b => b.toString(16).padStart(2, "0")).join("");
}

export async function assess(left, right, hash = pngDigest) {
  if (left.length !== 1 || right.length !== 1 || left[0].index !== right[0].index)
    return {kind:"unknown", reason:"pairing"};
  const [a, b] = [left[0].record, right[0].record];
  if (!a || !b) return {kind:"unknown", reason:"absent"};
  if (!valid(a) || !valid(b)) return {kind:"unknown", reason:"invalid"};
  try {
    for (const [image, expected] of [[left[0].png,a.png],[right[0].png,b.png]]) {
      const actual = await hash(Uint8Array.from(atob(image), c => c.charCodeAt(0)).buffer);
      if (!digest(actual)) return {kind:"unknown", reason:"unverified"};
      if (actual !== expected) return {kind:"unknown", reason:"stale"};
    }
  } catch {
    return {kind:"unknown", reason:"unverified"};
  }
  if (a.axes !== b.axes) return {kind:"review", reason:"axes"};
  if (a.rule !== b.rule || a.metric !== b.metric || a.op !== b.op || a.threshold !== b.threshold)
    return {kind:"review", reason:"rule", rules:[a,b].map(x => [x.rule,x.metric,x.op,x.threshold])};
  if (a.data === b.data && a.value !== b.value) return {kind:"review", reason:"inconsistent"};

  const test = operators.get(a.op);
  const before = test(a.value, a.threshold), after = test(b.value, b.threshold);
  const kind = before !== after ? "changed" : a.data !== b.data ? "stable" :
    a.png !== b.png ? "presentation" : "match";
  return {kind, rule:a.rule, metric:a.metric, op:a.op, threshold:a.threshold,
    values:[a.value, b.value], outcomes:[before, after]};
}

// Hold both measurements fixed. These are the only thresholds that put
// the observations on opposite sides, with the original strictness.
export function sensitivity({op, values}, threshold) {
  const test = operators.get(op);
  if (!test || !Number.isFinite(threshold)) return null;
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  const leftClosed = op === "<=" || op === ">";
  const interval = lo === hi ? null : (leftClosed ? "[" : "(") + lo + ", " + hi + (leftClosed ? ")" : "]");
  return {interval, outcomes:values.map(x => test(x, threshold))};
}
