import {test} from "node:test";
import assert from "node:assert/strict";
import {inspect, summary} from "../deerflow_extension_notebook_preview/static/dist/audit.mjs";
import {testPrinted} from "../deerflow_extension_notebook_preview/static/dist/signals.mjs";
import {checkFloor} from "../deerflow_extension_notebook_preview/static/dist/classification.mjs";
import {maximumLabel} from "../deerflow_extension_notebook_preview/static/dist/chart.mjs";

const book = (outputs, overrides = {}, kernel = "python") => new TextEncoder().encode(JSON.stringify({
  nbformat:4, metadata:{kernelspec:{name:kernel}},
  cells:[{cell_type:"code", source:"fit()", execution_count:1, outputs, ...overrides}],
})).buffer;
const stream = (text, name = "stdout") => ({output_type:"stream", name, text});
const data = data => ({output_type:"display_data", metadata:{}, data});
const chart = (traces, layout={}) => data({"application/vnd.plotly.v1+json":{data:traces, layout}});
const vega = spec => data({"application/vnd.vegalite.v5+json":spec});
const simple = {name:"secret-series", type:"bar", x:["west","east","south"], y:[4,3,4]};
const row = async (x,y=x) => (await inspect(book([x]),book([y]))).rows[0];

test("unique labelled lines in matching outputs retain precision, units, position and inequality direction", async () => {
  const a = stream(["Report\n","MAE (train) is 313.00 g\n", "Accuracy: 98%\r\n"]);
  const b = stream("Report\nMAE (train) is 344.30 g\nAccuracy: 9.8e1%\r\n");
  const {metrics} = await row(a,b);
  assert.deepEqual(metrics[0],{label:"MAE (train)", unit:"g", line:2, output:1, tokens:["313.00","344.30"]});
  assert.deepEqual(testPrinted(metrics[0],"<=","313"), {kind:"changed",outcomes:[true,false]});
  assert.deepEqual(testPrinted(metrics[0],">","313"), {kind:"changed",outcomes:[false,true]});
  assert.deepEqual(testPrinted(metrics[1],">=","98"), {kind:"stable",outcomes:[true,true]});
  assert.deepEqual(testPrinted(metrics[1],"<","98"), {kind:"stable",outcomes:[false,false]});
  for (const invalid of ["","NaN","-","1e999","0x99","3,2",">=3"]) {
    assert.equal(testPrinted(metrics[0],"<=",invalid),null);
  }
  assert.equal(testPrinted(metrics[1],"==","98"),null);
});

test("stored decimal strings only a fraction of a floating-point step apart still cross", async () => {
  const plain = s => data({"text/plain":"R2 = "+s});
  const {metrics} = await row(plain(".1"),plain("0.10000000000000001"));
  assert.deepEqual(testPrinted(metrics[0],"<=","1E-1"), {kind:"changed",outcomes:[true,false]});
  assert.deepEqual(testPrinted({tokens:["-0.01","-2e-2"]},">=","-.01").outcomes,[true,false]);
});

test("abstain when text is ambiguous, not visible, relabelled, differently scaled or accompanied by active MIME", async () => {
  const text = stream("MAE: 30 g");
  for (const x of [stream("MAE: 28 kg"),stream("Error: 28 g"),stream("\nMAE: 30 g"),
    stream("MAE: 1.0 g\nMAE: 2.0 g"),stream("MAE: 30 g\nMAE: NaN"),stream("MAE: 30 g","stderr"),
    stream("MAE: 30 g ± 3"),stream("MAE: 30 g\nMAE: 2 ± 1"),stream("MAE: 30 g\n"+"x".repeat(20001)),stream("MAE:\u202e30 g")]) {
    assert.equal((await row(x,text)).metrics, undefined);
  }
  const rich = data({"text/plain":"score=9","text/html":"<script>throw 1</script>"});
  assert.equal((await row(rich)).metrics,undefined);
  const stale = {...data({"text/plain":"score=9"}),output_type:"execute_result",execution_count:8};
  assert.equal((await row(stale)).metrics,undefined);
  const extra = book([text,...Array(16).fill(stream("x"))]);
  assert.equal((await inspect(extra,extra)).rows[0].metrics,undefined);
});

test("same-sample maximum preserves ties, including the loss of only one winner", async () => {
  const a = chart([simple]);
  const b = chart([{...simple,y:[4,3,3]}]);
  const {chart:c} = await row(a,b);
  assert.equal(c.kind,"changed");
  assert.equal(maximumLabel(c.traces[0],0),"west, south");
  assert.equal(maximumLabel(c.traces[0],1),"west");
  assert.equal((await row(a,chart([{...simple,y:[5,3,5]}]))).chart.kind,"stable");
  assert.equal((await row(a,chart([simple],{font:{size:14}}))).chart.kind,"presentation");
  assert.equal((await row(a,chart([simple],{yaxis:{type:"log"}}))).chart.kind,"review");
  assert.equal((await row(a,chart([{...simple,x:["south","east","west"]}]))).chart.kind,"review");
});

// Plotly Lab notebook "Offline iplot and export", cell 6. Only the LA
// orangutan count varies in the controls. Both peaks can stay at monkeys.
const zooKeys=["giraffes","orangutans","monkeys"];
const zooBars=(value=18)=>[
  {name:"SF Zoo",type:"bar",x:zooKeys,y:[20,14,23]},
  {name:"LA Zoo",type:"bar",x:zooKeys,y:[12,value,29]},
];
const grouped={barmode:"group",xaxis:{type:"category",autorange:true,range:[-.5,2.5]},
  yaxis:{type:"linear",autorange:true,range:[0,31]}};

test("category leaders can flip or tie without moving either series peak", async () => {
  const saved=chart(zooBars(),grouped);
  for (const [value,peak,kind,at,top] of [
    [13,"stable","changed",[0],14], [14,"stable","tie",[0,1],14],
    [17,"stable","stable",[1],17], [30,"changed","stable",[1],30],
    [18,"match","stable",[1],18],
  ]) {
    const {chart:c}=await row(saved,chart(zooBars(value),grouped));
    assert.equal(c.kind,peak);
    const {leaders}=c;
    assert.equal(leaders.kind,kind);
    assert.equal(leaders.total,3);
    assert.equal(leaders.changed,Number(kind!=="stable"));
    assert.equal(leaders.flips,Number(kind==="changed"));
    assert.equal(leaders.ties,Number(kind==="tie"));
    assert.deepEqual(leaders.rows.map(r=>r.kind),["stable",kind,"stable"]);
    assert.deepEqual(leaders.rows[1],{index:1,kind,before:{value:18,at:[1]},after:{value:top,at}});
  }
  const report=summary(await inspect(book([saved]),book([chart(zooBars(13),grouped)])));
  const {categories,leadChanges,tieChanges}=report.rows[0];
  assert.deepEqual([categories,leadChanges,tieChanges],[3,1,0]);
  assert.doesNotMatch(JSON.stringify(report),/giraffes|orangutans|monkeys|Zoo|before|after/);
});

test("category and peak decisions are reversible across both equality boundaries", async () => {
  const original=chart(zooBars(),grouped);
  for (let value=0; value<=35; value++) {
    const updated=chart(zooBars(value),grouped);
    // The competing zoo has 14 orangutans. The competing bar in LA has 29 monkeys.
    const winners=value<14 ? [0] : value===14 ? [0,1] : [1];
    const maxima=value<29 ? [2] : value===29 ? [1,2] : [1];
    for (const reverse of [false,true]) {
      const {chart:c}=await (reverse ? row(updated,original) : row(original,updated));
      const pair=(a,b)=>reverse ? [b,a] : [a,b];
      const category=c.leaders.rows[1];
      assert.deepEqual([category.before.at,category.after.at],pair([1],winners));
      assert.deepEqual(c.traces[1].peaks.map(peak=>peak.at),pair([2],maxima));
      assert.equal(c.leaders.flips,Number(value<14));
      assert.equal(c.leaders.ties,Number(value===14));
      assert.equal(c.kind==="changed",value>=29);
    }
  }
});

test("horizontal grouped bars distinguish broken and changed ties from outright flips", async () => {
  const bars=values=>chart(values.map((x,i)=>({type:"bar",orientation:"h",name:"Team "+i,
    x,y:["a","b","c","d","e"]})),{barmode:"group",xaxis:{type:"linear"},yaxis:{type:"category"}});
  const saved=bars([[2,2,2,2,-2],[2,2,1,2,-3],[1,1,1,1,-1]]);
  const rerun=bars([[2,2,1,3,-2],[1,1,2,3,-3],[1,2,1,1,-1]]);
  const {leaders:l}=(await row(saved,rerun)).chart;
  assert.equal(l.kind,"changed");
  assert.deepEqual([l.total,l.changed,l.flips,l.ties],[5,3,1,2]);
  assert.deepEqual(l.rows.map(r=>r.kind),["tie","tie","changed","stable","stable"]);
  assert.deepEqual(l.rows[1].before.at,[0,1]);
  assert.deepEqual(l.rows[1].after.at,[0,2]);
  assert.deepEqual(l.rows[4].after,{value:-1,at:[2]});
});

test("category comparisons require directly comparable groups and a common value axis", async () => {
  const [a,b]=zooBars();
  await assert.rejects(row(chart([a,{...b,y:[1,2,2**53]}],grouped)),/Unsupported notebook/);
  const unsafe=Buffer.alloc(24);
  unsafe.writeDoubleLE(2**53,16);
  for (const tweak of [{barmode:"stack"},{barmode:"relative"},{barnorm:"percent"},
    {xaxis:{type:"date"}},{yaxis:{type:"log"}},{yaxis:{autorange:"reversed"}},
    {yaxis:{range:[0,20]}},{template:{}},{yaxis2:{overlaying:"y"}}]) {
    assert.equal((await row(chart([a,b],{...grouped,...tweak}))).chart.leaders,undefined);
  }
  for (const tweak of [{xaxis:"x2"},{yaxis:"y2"},{offsetgroup:"b"},{type:"scatter"},
    {x:[...zooKeys].reverse()},{x:["a","b","c"]},{y:{dtype:"f8",bdata:unsafe.toString("base64")}}]) {
    assert.equal((await row(chart([a,{...b,...tweak}],grouped))).chart.leaders,undefined);
  }
  assert.equal((await row(chart([a],grouped))).chart.leaders,undefined);
  assert.equal((await row(chart([a,b]))).chart.leaders,undefined);
});

test("read horizontal bars and finite little-endian arrays without running a renderer", async () => {
  const binary = values => {
    const bytes=Buffer.alloc(values.length*8);
    values.forEach((v,i)=>bytes.writeDoubleLE(v,8*i));
    return {dtype:"f8",bdata:bytes.toString("base64")};
  };
  const make = x => chart([{...simple,orientation:"h",y:simple.x,x}]);
  const actual = await row(make(binary([5,2,1])),make(binary([4,3,8])));
  assert.equal(actual.chart.kind,"changed");
  assert.equal(maximumLabel(actual.chart.traces[0],1),"south");
  for (const bad of [binary([1,NaN,2]),binary([1,Infinity,3]),{dtype:"f8",bdata:"AAAA"},
    {...binary([1,2,3]),shape:"3,1"}, {dtype:"__proto__",bdata:"AA=="}]) {
    assert.equal((await row(make(bad))).chart.kind,"unknown");
  }
});

test("Vega-Lite inline and named data, no transforms, URLs, nested field paths or sorting changes", async () => {
  const a = {mark:"bar",data:{name:"values"},datasets:{values:[{k:"C",v:5},{k:"D",v:4}]},
    encoding:{x:{field:"v",type:"quantitative"},y:{field:"k",type:"nominal"}}};
  const b = {...a,datasets:{values:[{k:"C",v:5},{k:"D",v:8}]}};
  assert.equal((await row(vega(a),vega(b))).chart.kind,"changed");
  const inline = {...b,data:{values:b.datasets.values},datasets:undefined};
  assert.equal((await row(vega(inline))).chart.kind,"match");
  const sorted = {...a,encoding:{...a.encoding,y:{...a.encoding.y,sort:"-x"}}};
  assert.equal((await row(vega(a),vega(sorted))).chart.kind,"review");
  for (const bad of [{transform:[{filter:"datum.v > 0"}]}, {data:{url:"https://example.invalid"}},
    {encoding:{...a.encoding,x:{field:"v.bad",type:"quantitative"}}}]) {
    assert.equal((await row(vega({...a,...bad}))).chart.kind,"unknown");
  }
});

test("unsupported, mixed, ambiguous and over-budget series never report a winner", async () => {
  for (const s of [{x:[1,1,2]}, {y:[1,null,3]}, {type:"pie"}, {transforms:[]}, {visible:false},
    {x:Array.from({length:4097},(_,i)=>i),y:Array(4097).fill(1)}]) {
    assert.equal((await row(chart([{...simple,...s}]))).chart.kind,"unknown");
  }
  const p = chart([simple]);
  const multi = book([p,p]);
  assert.equal((await inspect(multi,multi)).rows[0].chart.kind,"unknown");
  assert.equal((await inspect(book([p,stream("a")]),book([p,stream("b")]))).rows[0].chart.kind,"review");
  const q = chart([simple, {...simple,name:"other",y:[1,6,9]}]);
  assert.equal((await row(p,q)).chart.kind,"review");
});

test("require compatible, executed, error-free notebooks for all native inferences", async () => {
  const outputs = [stream("distance: 2 m"),chart([simple])];
  for (const other of [book(outputs,{source:"other()"}),book(outputs,{},"julia"),book(outputs,{execution_count:null}),
    book([...outputs,{output_type:"error",ename:"E",evalue:"x",traceback:[]}])]) {
    const first = (await inspect(book(outputs),other)).rows[0];
    assert.equal(first.metrics,undefined);
    assert.equal(first.chart,undefined);
  }
});

test("download summary contains only classifications and counts, never labels, rules or measurements", async () => {
  const a = book([stream("Secret score: 198.912 g"),chart([simple])]);
  const report = summary(await inspect(a,a));
  assert.equal(report.rows[0].chart,"match");
  assert.equal(report.rows[0].measurements,1);
  assert.doesNotMatch(JSON.stringify(report),/secret|west|198\.912|fit\(\)|tokens|threshold/i);
});

test("unnamed series, invalid orientation and coerced quantitative keys cannot identify a peak", async () => {
  const x = {x:[1,2],y:[1,2]}, y={...x,y:[2,1]};
  assert.equal((await row(chart([x,y]),chart([y,x]))).chart.kind,"unknown");
  for (const bad of [{type:null},{name:null},{xaxis:"y"},{orientation:"z"}]) {
    assert.equal((await row(chart([{...simple,...bad}]))).chart.kind,"unknown");
  }
  const spec = {mark:"line",encoding:{x:{field:"x",type:"quantitative"},y:{field:"y",type:"quantitative"}},
    data:{values:[{x:"01",y:2},{x:"1",y:1}]}};
  assert.equal((await row(vega(spec))).chart.kind,"unknown");
  assert.equal((await row(stream("time (ms): 1 s"))).metrics,undefined);
});

test("invisible MIME bundles cannot hide an extra measurement or chart after the scan cap", async () => {
  for (const x of [stream("loss: 2"),chart([simple])]) {
    const input=book([x,...Array(15).fill(data({"application/json":{}})),x]);
    const cell=(await inspect(input,input)).rows[0];
    assert.equal(cell.limited,true);
    assert.equal(cell.metrics,undefined);
    assert.equal(cell.chart?.traces,undefined);
  }
});

test("missing execution counters on a result do not establish native evidence", async () => {
  for (const o of [data({"text/plain":"time: 20 ms"}),chart([simple])]) {
    const cell=await row({...o,output_type:"execute_result",execution_count:null});
    assert.equal(cell.chart?.traces,undefined);
    assert.equal(cell.metrics,undefined);
  }
});

// Two real Iris runs have 42 correct out of 45 but trade two class recalls.
const table = [
  "              precision    recall  f1-score   support", "",
  "      setosa       1.00      1.00      1.00        15",
  "  versicolor       0.88      0.93      0.90        15",
  "   virginica       0.93      0.87      0.90        15", "",
  "    accuracy                           0.93        45",
  "   macro avg       0.93      0.93      0.93        45",
  "weighted avg       0.93      0.93      0.93        45", ""
].join("\n");
const rerun = table.replace("0.88      0.93      0.90","1.00      0.80      0.89")
  .replace("0.93      0.87      0.90","0.83      1.00      0.91")
  .replaceAll("0.93      0.93      0.93","0.94      0.93      0.93");

test("unchanged printed accuracy can conceal opposing class recall changes", async () => {
  const result = await inspect(book([stream(table)]),book([stream(rerun)]));
  const report = result.rows[0].classification;
  assert.equal(result.state,"different");
  assert.deepEqual(report.accuracy,["0.93","0.93"]);
  assert.deepEqual(report.rows.map(r=>[r.label,r.before,r.after,r.kind]),[
    ["setosa","1.00","1.00","same"], ["versicolor","0.93","0.80","lower"],
    ["virginica","0.87","1.00","higher"]]);
  assert.deepEqual(summary(result).rows[0].recall,{lower:1,higher:1,classes:3});
  assert.doesNotMatch(JSON.stringify(summary(result)),/versicolor|0\.93|setosa|0\.80/);
  const reverse=await row(stream(rerun),stream(table));
  assert.deepEqual(reverse.classification.rows.map(r=>r.kind),["same","higher","lower"]);
});

test("a legacy weighted average never becomes a printed accuracy", async () => {
  const old=table.split("    accuracy")[0]+"avg / total       0.93      0.93      0.93        45\n";
  const res=await row(stream(old.replaceAll("\n","\r\n")),stream(rerun));
  assert.deepEqual(res.classification.accuracy,[null,"0.93"]);
  assert.equal(res.classification.rows[1].kind,"lower");
});

test("abstain when report evidence is not unique, complete and aligned", async () => {
  const entries = [
    rerun.replace("setosa","virginica"),rerun.replace("setosa","accuracy"),
    rerun.replace("setosa","set\u202eosa"),rerun.replace("setosa","SETOSA"),
    rerun.replace("setosa","change").replace("versicolor","setosa").replace("change","versicolor"),
    rerun.replace("15\n","0\n"),rerun.replace("15\n","15.0\n"),
    rerun.replace("15\n","16\n").replaceAll("45\n","46\n"),
    rerun.replace("45\n","40\n"),rerun.replace("0.80","1.05"),rerun.replace("0.80","0.800"),
    rerun.replace("0.80","NaN"),rerun.replace("0.80","0.01"),
    rerun.replace("accuracy","micro avg"),rerun.split("weighted avg")[0],rerun+rerun,
    "Accuracy: 1.0\n"+rerun,rerun+"trailing text",rerun+" ".repeat(20100)
  ];
  for (const bad of entries) {
    assert.equal((await row(stream(table),stream(bad))).classification,undefined,bad.slice(0,200));
  }
  for(const outputs of [[stream(rerun,"stderr")],[stream(rerun),stream(rerun)],
    [data({"text/plain":rerun,"text/html":"<p>1.0</p>"})],
    [data({"text/plain":rerun})], [stream(rerun),...Array(20).fill(stream(""))]]) {
    assert.equal((await inspect(book([stream(table)]),book(outputs))).rows[0].classification,undefined);
  }
  for(const other of [book([stream(rerun)],{source:"different()"}),book([stream(rerun)],{},"R"),
    book([stream(rerun)],{execution_count:null}),book([stream(rerun),{output_type:"error",ename:"x",evalue:"x",traceback:[]}])]) {
    assert.equal((await inspect(book([stream(table)]),other)).rows[0].classification,undefined);
  }
  const anon=s=>new TextEncoder().encode(JSON.stringify({nbformat:4,metadata:{},
    cells:[{cell_type:"code",execution_count:1,source:"f()",outputs:[stream(s)]}]})).buffer;
  assert.equal((await inspect(anon(table),anon(rerun))).rows[0].classification,undefined);
});

test("the optional recall floor applies to every row, including exact equality", async () => {
  const {classification:c}=await row(stream(table),stream(rerun));
  assert.deepEqual(checkFloor(c,"0.80").outcomes,[true,true]);
  assert.deepEqual(checkFloor(c,".800001").outcomes,[true,false]);
  assert.deepEqual(checkFloor(c,"0.87").checks,[[true,true],[true,false],[true,true]]);
  assert.deepEqual(checkFloor(c,"1").outcomes,[false,false]);
  for (const x of ["",1,"-0.1","1.1","0.8000001","2e-1","<1","0.8%","NaN","0."])
    assert.equal(checkFloor(c,x),null);
});

test("do not pair class labels with differing whitespace or changed report precision", async () => {
  const a=table.replace("setosa","class name");
  assert.equal((await row(stream(a),stream(a.replace("class name","class  name")))).classification,undefined);
  const b=table.replace(/(\d\.\d\d)\b/g,x=>x+"0");
  assert.equal((await row(stream(table),stream(b))).classification,undefined);
});

test("invisible or canonically duplicated labels cannot identify distinct classes", async () => {
  for (const name of ["setosa\uFE0F","\u034f","\u00a0iris"]) {
    assert.equal((await row(stream(table.replace("versicolor",name)))).classification,undefined);
  }
  const duplicate=table.replace("setosa","café").replace("versicolor","cafe\u0301");
  assert.equal((await row(stream(duplicate))).classification,undefined);
});

test("impossible rounded hit counts and conflicting summaries cannot change a floor", async () => {
  for(const bad of [
    table.replace("0.93      0.87","0.93      0.86"),
    table.replace("0.88      0.93","0.88      0.80").replace("0.93      0.87","0.93      1.00"),
    table.replace("macro avg       0.93","macro avg       0.42"),
    table.replaceAll("0.93        45","0.94        45").replace("avg       0.93      0.93","avg       0.93      0.94"),
    table.replace("0.88      0.93      0.90","0.88      0.93      0.93")
  ]) assert.equal((await row(stream(table),stream(bad))).classification,undefined);
});
