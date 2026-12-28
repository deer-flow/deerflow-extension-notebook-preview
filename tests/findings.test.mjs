import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {inspect, compare, summary} from "../deerflow_extension_notebook_preview/static/dist/audit.mjs";
import {sensitivity} from "../deerflow_extension_notebook_preview/static/dist/findings.mjs";
import {answerDigest} from "../deerflow_extension_notebook_preview/static/dist/replay.mjs";

const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDvMbAAAAABJRU5ErkJggg==";
const other = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const sha = s => createHash("sha256").update(s).digest("hex");
const tag = (image, extra) => ({
  png:sha(Buffer.from(image, "base64")), data:sha("data"), axes:sha("axes"),
  rule:"Private experiment", metric:"Measured change", value:-1,
  op:"<", threshold:0, ...extra,
});
const output = (image=png, extra={}) => ({
  output_type:"display_data", data:{"image/png":image},
  metadata:extra === null ? {} : {replay_v1:tag(image, extra)},
});
const write = (outputs, overrides) => new TextEncoder().encode(JSON.stringify({
  nbformat:4, cells:[{cell_type:"code", source:"draw()", execution_count:1, outputs, ...overrides}],
})).buffer;
const baseline = write([output()]);
const finding = async (target, start=baseline) => (await inspect(start, target)).rows[0].impact;
const diff = extra => finding(write([output(other, extra)]));

test("only classify appearance when PNG bytes differ and the complete records agree", async () => {
  assert.equal((await finding(baseline)).kind, "match");
  assert.equal((await diff({})).kind, "presentation");
  assert.equal((await diff({data:sha("changed")})).kind, "stable");
  const next = await diff({data:sha("changed"), value:-0.00000000001});
  assert.equal(next.kind, "stable");
  assert.deepEqual(next.outcomes, [true,true]);
  const flip = await diff({data:sha("changed"), value:1});
  assert.equal(flip.kind, "changed");
  assert.deepEqual(flip.outcomes, [true,false]);
});

test("the browser digest bridge handles approved bytes and fails closed if unavailable", async () => {
  const hash = bytes => new Promise(resolve => {
    const {port1,port2} = new MessageChannel();
    port1.onmessage = event => { port1.close(); resolve(event.data); };
    answerDigest(bytes,port2);
  });
  const b = write([output(other)]);
  assert.equal((await inspect(baseline,b,undefined,hash)).rows[0].impact.kind,"presentation");
  assert.equal(await hash(new ArrayBuffer(2097153)),null);
  assert.equal(await hash("string"),null);
  for (const unavailable of [() => null, () => { throw Error(); }]) {
    const r = await inspect(baseline,b,undefined,unavailable);
    assert.deepEqual(r.rows[0].impact,{kind:"unknown",reason:"unverified"});
  }
});

test("never call a changed sibling format cosmetic, except for Matplotlib's exact size repr", async () => {
  const withData = (image, extra) => {
    const o = output(image);
    Object.assign(o.data, extra);
    return write([o]);
  };
  const text = s => ({"text/plain":s});
  const a = withData(png, text("<Figure size 640x480 with 1 Axes>"));
  const b = withData(other, text("<Figure size 960x720 with 1 Axes>"));
  assert.equal((await finding(b,a)).kind,"presentation");
  assert.equal((await finding(withData(other,text("<Figure size 960x720 with 2 Axes>")),a)).reason,"mixed");
  for (const image of [png,other]) {
    const x = withData(png, {"application/json":{pass:true}});
    const y = withData(image, {"application/json":{pass:false}});
    assert.deepEqual(await finding(y,x),{kind:"review",reason:"mixed"});
  }
  assert.equal((await finding(write([{...output(other),output_type:"execute_result",execution_count:1}]))).reason,"mixed");
});

test("identical pixels can mask a crossing. keep the raw comparison and private summary independent", async () => {
  const b = write([output(png, {data:sha("tiny"), value:1e-14})]);
  assert.equal(compare(baseline,b).state, "same");
  const r = await inspect(baseline, b);
  assert.equal(r.state, "same");
  assert.equal(r.rows[0].impact.kind, "changed");
  assert.equal(summary(r).rows[0].impact, "changed");
  const json = JSON.stringify(summary(r));
  for (const needle of ["Private", "Measured", sha("tiny"), "1e-14", "draw()", "iVBOR"]) assert(!json.includes(needle));
  assert.equal((await finding(baseline,b)).kind, "changed");
});

test("strict and inclusive boundaries in both directions. no rounding before comparison", async () => {
  for (const [op, equal, greater] of [["<",false,false],["<=",true,false],[">",false,true],[">=",true,true]]) {
    const a = write([output(png,{op, value:0})]);
    const b = write([output(other,{op, value:Number.EPSILON, data:sha("new")})]);
    const f = await finding(b,a);
    assert.deepEqual(f.outcomes, [equal, greater]);
    assert.equal(f.kind, equal === greater ? "stable" : "changed");
  }
});

test("axis, rule and calculation conflicts take precedence over a nominal crossing", async () => {
  for (const changes of [{axes:sha("reverse")}, {threshold:0.1}, {op:">"}, {metric:"Other"}, {rule:"Replace"}]) {
    const f = await diff({data:sha("b"),value:3,...changes});
    assert.equal(f.kind,"review");
    assert.equal(f.reason,changes.axes ? "axes" : "rule");
    assert(!f.outcomes);
  }
  assert.equal((await diff({value:2})).reason,"inconsistent");
});

test("the sensitivity interval respects strictness, order, exact endpoints and fixed recordings", () => {
  for (const op of ["<", ">", "<=", ">="]) {
    const recorded = Object.freeze({op,values:Object.freeze([2,-1]),threshold:0});
    const left = op === "<=" || op === ">";
    for (const [point, expected] of [[-2,false], [-1,left], [0,true], [2,!left], [3,false]]) {
      const {interval,outcomes} = sensitivity(recorded,point);
      assert.equal(interval, left ? "[-1, 2)" : "(-1, 2]");
      assert.equal(outcomes[0] !== outcomes[1], expected);
    }
    assert.equal(sensitivity(recorded,NaN),null);
    assert.equal(sensitivity({op,values:[0,0]},0).interval,null);
  }
});

test("incomplete or stale records, control characters and invented fields are not evidence", async () => {
  for (const extra of [null, {png:tag(png).png}, {axes:""}, {op:"=="}, {metric:"bad\u202e"}, {rule:" "},
    {value:"0"}, {value:null}, {threshold:false}, {data:"01"}, {pass:true}, {metric:"x".repeat(161)}]) {
    assert.equal((await diff(extra)).kind, "unknown");
  }
  assert.equal((await diff({png:tag(png).png})).reason,"stale");
  assert.equal((await finding(baseline,write([output(other,{png:tag(png).png})]))).reason,"stale");
  assert.equal((await finding(write([output(other, null)]),write([output(png,null)]))).kind,"unknown");
});

test("do not pair plots by guess or classify incompatible, failed, or partial executions", async () => {
  const ex = n => write([{...output(), output_type:"execute_result", execution_count:n}]);
  assert.equal((await finding(ex(2), ex(1))).reason, "execution");
  assert.equal((await inspect(baseline, write([output(png.replace(/=+$/, ""))]))).state, "same");
  const stream = {output_type:"stream",name:"stdout",text:"Before"};
  assert.equal((await finding(write([stream, output(other)]))).reason, "pairing");
  assert.equal((await finding(write([output(other), output()]))).reason,"pairing");
  assert.equal((await finding(write([output(other)], {source:"other()"}))), undefined);
  assert.equal((await finding(write([output(other)], {execution_count:null}))).reason, "execution");
  const err = {output_type:"error", ename:"E",evalue:"private",traceback:[]};
  assert.equal((await finding(write([output(other),err]))).reason,"execution");
});
