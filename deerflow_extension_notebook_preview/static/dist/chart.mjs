// Read the arrays already present in Jupyter. This is intentionally not a
// Plotly/Vega runtime. No expressions, templates, URLs or custom renderers run.
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const label = value => typeof value === "string" && value.length > 0 && value.length <= 96 &&
  value === value.trim() && !/[\p{Cf}\p{Cc}\p{Zl}\p{Zp}]/u.test(value);
const only = (obj,keys) => object(obj) && Object.keys(obj).every(k=>keys.includes(k));
function requireData(ok) { if (!ok) throw Error("Unsupported saved chart"); }
const cap = 4096;

// Plotly encodes NumPy arrays as little-endian bytes. Accept 1D only.
function vector(v) {
  if (Array.isArray(v)) {
    requireData(v.length <= cap);
    return v;
  }
  const formats = {f8:[8,"getFloat64"], f4:[4,"getFloat32"], i4:[4,"getInt32"],
    u4:[4,"getUint32"], i2:[2,"getInt16"], u2:[2,"getUint16"], i1:[1,"getInt8"], u1:[1,"getUint8"]};
  requireData(only(v,["dtype","bdata"]) && typeof v.dtype === "string" &&
    Object.hasOwn(formats,v.dtype) && typeof v.bdata === "string" && v.bdata.length <= 44000);
  const [size,read] = formats[v.dtype];
  const bytes = atob(v.bdata);
  requireData(bytes.length % size === 0 && bytes.length / size <= cap);
  const view = new DataView(Uint8Array.from(bytes,c=>c.charCodeAt(0)).buffer);
  return Array.from({length:bytes.length / size},(_,i)=>view[read](i*size,true));
}

function series(name, keys, values) {
  requireData(label(name) && keys.length >= 2 && keys.length <= cap && keys.length === values.length);
  requireData(keys.every(Number.isFinite) || keys.every(label));
  requireData(new Set(keys).size === keys.length && values.every(Number.isFinite));
  return {name,keys,values};
}

// Ignore only a narrow, validated list of numeric font sizes. Other visual
// settings may carry meaning, even if a chart appears almost identical.
function removeSize(container, parent, key) {
  if (!object(container[parent]) || !Object.hasOwn(container[parent],key)) return;
  const size=container[parent][key];
  requireData(Number.isFinite(size) && size >= 5 && size <= 100);
  container[parent] = {...container[parent]};
  delete container[parent][key];
  if (!Object.keys(container[parent]).length) delete container[parent];
}

function plotly(spec) {
  requireData(only(spec,["data","layout","config"]) && Array.isArray(spec.data) &&
    spec.data.length > 0 && spec.data.length <= 8 && (spec.layout === undefined || object(spec.layout)));
  const layout = {...spec.layout};
  requireData(spec.config === undefined || object(spec.config));
  // Renderer/export UI fields have no role in the sampled coordinates.
  const config={...spec.config};
  for (const key of ["linkText","plotlyServerURL","showLink"]) {
    if (typeof config[key] === (key === "showLink" ? "boolean":"string")) delete config[key];
  }
  requireData(!["updatemenus","sliders","grid","selections"].some(k=>k in layout));
  removeSize(layout,"font","size");
  const traces=[];
  const data = spec.data.map((trace,index)=>{
    requireData(object(trace) && [undefined,"scatter","bar","scattergl"].includes(trace.type));
    requireData(trace.orientation === undefined ||
      (trace.type === "bar" && ["v","h"].includes(trace.orientation)));
    if (spec.data.length > 1 || trace.name !== undefined) requireData(label(trace.name));
    for (const axis of ["x","y"]) {
      const ref=trace[axis+"axis"];
      requireData(ref === undefined || (typeof ref==="string" && ref[0]===axis &&
        /^[xy](?:[2-9]|[1-9]\d+)?$/.test(ref)));
    }
    const {x,y,...rest}=trace;
    if (typeof rest.uid === "string") delete rest.uid;
    requireData(!["transforms","stackgroup","groupnorm","xsrc","ysrc","xperiod","yperiod","base",
      "aggregate","filter","ids"].some(k=>k in trace) && (trace.visible === undefined || trace.visible === true));
    const horizontal = trace.type==="bar" && trace.orientation==="h";
    const name=trace.name ?? "#"+(index+1);
    traces.push(series(name,vector(horizontal ? y : x),vector(horizontal ? x : y)));
    return rest;
  });
  requireData(new Set(traces.map(t=>t.name)).size === traces.length);
  return {traces, contract:{layout,data,config}};
}

function vega(spec) {
  requireData(only(spec,["$schema","title","description","width","height","background","config",
    "data","datasets","encoding","mark","padding","autosize"]));
  const {encoding,mark,data,datasets,...rest}=spec;
  const shape=object(mark) ? mark.type : mark;
  requireData(["bar","line","point","circle","square"].includes(shape) &&
    only(encoding,["x","y","tooltip"]) && only(data,["values","name"]));
  for (const axis of [encoding.x,encoding.y]) {
    requireData(only(axis,["field","type","title","axis","scale","sort","format"]) &&
      label(axis.field) && !/[.[\]\\]/.test(axis.field));
  }
  const horizontal = ["nominal","ordinal"].includes(encoding.y.type);
  const [key,metric] = horizontal ? [encoding.y,encoding.x] : [encoding.x,encoding.y];
  requireData(["nominal","ordinal","quantitative"].includes(key.type) &&
    metric.type === "quantitative" && key.field !== metric.field);
  let rows;
  if (Object.hasOwn(data,"values")) {
    requireData(!datasets && data.name === undefined);
    rows=data.values;
  } else {
    requireData(label(data.name) && only(datasets,[data.name]) && Object.hasOwn(datasets, data.name));
    rows=datasets[data.name];
  }
  requireData(Array.isArray(rows) && rows.length <= cap && rows.every(r=>object(r) &&
    Object.hasOwn(r,key.field) && Object.hasOwn(r,metric.field)));
  const trace = series(metric.field,rows.map(r=>r[key.field]),rows.map(r=>r[metric.field]));
  requireData(key.type !== "quantitative" || trace.keys.every(Number.isFinite));
  requireData(!rest.config || object(rest.config));
  const config={...rest.config};
  removeSize(config,"axis","labelFontSize");
  const other=rows.map(({[metric.field]:value,...fields})=>fields);
  return {traces:[trace],contract:{...rest,config,encoding,mark,other,name:data.name}};
}

function find(cell) {
  const charts=[];
  for (let i=0; i<cell.shown; i++) {
    for (const mime of Object.keys(cell.outputs[i].data||{})) {
      if (mime === "application/vnd.plotly.v1+json") charts.push({i,mime,source:"plotly"});
      else if (/^application\/vnd\.vegalite\.v[2-6]\+json$/.test(mime)) charts.push({i,mime,source:"vega"});
    }
  }
  return charts;
}

function peak(values) {
  const value = Math.max(...values);
  return {value, at:values.flatMap((v,i)=>v===value?[i]:[])};
}

// Compare series at a shared category, independently of each series' peak.
// Only direct, grouped bars on a single category/value axis pair qualify.
function categoryLeaders({layout,data}, traces, equal) {
  if (traces.length<2 || layout.barmode!=="group" ||
      !only(layout,["barmode","xaxis","yaxis","title","font","autosize","height","width",
        "margin","showlegend","legend","paper_bgcolor","plot_bgcolor","bargap","bargroupgap"])) return;
  const orientation=data[0].orientation ?? "v";
  if (!data.every(s=>s.type==="bar" && (s.orientation ?? "v")===orientation &&
      (s.xaxis ?? "x")==="x" && (s.yaxis ?? "y")==="y" &&
      only(s,["name","type","orientation","xaxis","yaxis","visible","marker","showlegend","text"]))) return;
  const plainAxis=(axis={},type)=>only(axis,["type","title","autorange","range","showgrid","zeroline"]) &&
    (axis.type===undefined || axis.type===type) &&
    (axis.autorange===true || (axis.autorange===undefined && axis.range===undefined));
  const horizontal=orientation==="h";
  if (!plainAxis(horizontal?layout.yaxis:layout.xaxis,"category") ||
      !plainAxis(horizontal?layout.xaxis:layout.yaxis,"linear")) return;
  const keys=traces[0].keys;
  if (!keys.every(label) || !traces.every(s=>equal(keys,s.keys) &&
      [s.before,s.after].every(values=>values.every(v=>Math.abs(v)<=Number.MAX_SAFE_INTEGER)))) return;

  let flips=0, ties=0;
  const rows=keys.map((_,index)=>{
    const before=peak(traces.map(s=>s.before[index]));
    const after=peak(traces.map(s=>s.after[index]));
    const kind=equal(before.at,after.at) ? "stable" :
      before.at.length===1 && after.at.length===1 ? "changed" : "tie";
    if (kind==="changed") flips++;
    if (kind==="tie") ties++;
    return {index,kind,before,after};
  });
  return {kind:flips?"changed":ties?"tie":"stable", total:rows.length, changed:flips+ties, flips, ties, rows};
}

// Neither kind of maximum establishes what the notebook author intended.
export function compareCharts(a,b,equal,budget) {
  const left=find(a),right=find(b);
  if (!left.length && !right.length) return;
  const source=(left[0]||right[0]).source;
  const unknown=reason=>({source,kind:"unknown",reason});
  const review=reason=>({source,kind:"review",reason});
  if (left.length!==1 || right.length!==1 || left[0].i!==right[0].i ||
      left[0].mime!==right[0].mime || a.omitted || b.omitted) return unknown("pairing");
  const {i,mime}=left[0];
  if ([a,b].some(cell=>cell.outputs[i].output_type==="execute_result" &&
      cell.unverified?.includes(i))) return unknown("pairing");
  const read=source==="plotly" ? plotly : vega;
  let x,y;
  try {
    x=read(a.outputs[i].data[mime]);
    y=read(b.outputs[i].data[mime]);
  } catch { return unknown("structure"); }
  if (!equal(x.contract,y.contract)) return review("contract");
  if (x.traces.some((t,k)=>!equal(t.keys,y.traces[k].keys))) return review("alignment");
  const png = "image/png";
  const hasRaster = a.outputs[i].data[png] && b.outputs[i].data[png];
  const other=outputs=>outputs.map((o,n)=>{
    if (i!==n) return o;
    const {[mime]:ignored,...rest}=o.data;
    if (hasRaster) delete rest[png];
    return {...o,data:rest};
  });
  if (!equal(other(a.outputs),other(b.outputs))) return review("mixed");
  const count=x.traces.reduce((n,t)=>n+t.keys.length,0);
  if (count>cap || count>budget.points || budget.plots<=0) return unknown("budget");
  budget.points-=count;
  budget.plots--;
  const traces=x.traces.map((s,k)=>{
    const before=s.values, after=y.traces[k].values;
    const peaks=[peak(before),peak(after)];
    const kind=!equal(peaks[0].at,peaks[1].at) ? "changed" : !equal(before,after) ? "stable" : "match";
    return {name:s.name,keys:s.keys,before,after,peaks,kind};
  });
  const changed=traces.some(t=>t.kind==="changed");
  const drift=traces.some(t=>t.kind==="stable");
  // A PNG is a separate rendering. The extracted series cannot authenticate
  // that raster. Never use PNG similarity to infer the winner.
  const raster = hasRaster ? a.outputs[i].data[png]!==b.outputs[i].data[png] : null;
  const font = spec => source==="plotly" ? spec.layout?.font?.size : spec.config?.axis?.labelFontSize;
  const resized=font(a.outputs[i].data[mime])!==font(b.outputs[i].data[mime]);
  const leaders=source==="plotly" && categoryLeaders(x.contract,traces,equal);
  return {source,output:i+1,traces,raster,...(leaders?{leaders}:{}),kind:changed?"changed":drift?"stable":
    resized || raster ? "presentation":"match"};
}

// Render a comparison of the extracted samples on shared axes, not a
// screenshot of the notebook. The input can only provide text and numbers.
export function drawSeries(canvas, series, titles) {
  const scale=2, width=760, height=236;
  canvas.width=width*scale;
  canvas.height=height*scale;
  const c=canvas.getContext("2d");
  if (!c) return;
  c.scale(scale,scale);
  c.fillStyle="#ffffff";
  c.fillRect(0,0,width,height);
  const {keys,before,after,peaks}=series;
  const all=before.concat(after);
  const extent=Math.max(1e-300, ...all.map(Math.abs));
  const low=Math.min(0,...all)/extent, high=Math.max(0,...all)/extent;
  const valueY=v=>190-(v/extent-low)/(high-low || 1)*131;
  const positions=keys.every(Number.isFinite) && keys.length>12;
  const span=positions ? Math.max(...keys.map(Math.abs)) || 1 : 1;
  const coord=positions ? keys.map(k=>k/span) : keys.map((_,i)=>i);
  const xmin=Math.min(...coord), xmax=Math.max(...coord);
  const colors=["#5744d7","#007e70"];
  function labelAt(value,x,y,limit=98,weight=500) {
    c.font=weight+" 13px system-ui, sans-serif";
    c.fillText(String(value),x,y,limit);
  }
  for (const [j,values] of [before,after].entries()) {
    const start=j*380;
    const px=i=>start+46+288*(coord[i]-xmin)/(xmax-xmin || 1);
    c.textAlign="left";
    c.fillStyle=colors[j];
    labelAt(titles[j],start+18,24,168,650);
    c.textAlign="right";
    labelAt(String(peaks[j].value),start+360,24,170,650);
    c.fillStyle="#edf0f7";
    for (const y of [59,124.5,190]) c.fillRect(start+18,y,342,1);
    c.fillStyle="#a5adc2";
    c.fillRect(start+18,valueY(0),342,1);
    const winners=new Set(peaks[j].at);
    c.textAlign="center";
    for (const [i,v] of values.entries()) {
      const first=winners.has(i), x=px(i), y=valueY(v);
      c.fillStyle=first ? colors[j] : "#a8b4cf";
      if (keys.length<=12) {
        const w=Math.min(38,210/keys.length);
        c.fillRect(x-w/2,Math.min(valueY(0),y),w,Math.max(1,Math.abs(valueY(0)-y)));
        c.fillStyle=first ? colors[j] : "#485369";
        const s=String(keys[i]);
        labelAt(s.length>12?s.slice(0,10)+"…":s,x,214,Math.min(84,276/(keys.length-1)),first?700:500);
      } else {
        c.beginPath(); c.arc(x,y,first?4:1.75,0,Math.PI*2); c.fill();
      }
    }
    if (keys.length>12) {
      c.fillStyle="#485369";
      labelAt(positions ? Number(Math.min(...keys).toPrecision(5)) : keys[0],start+48,214,78);
      labelAt(positions ? Number(Math.max(...keys).toPrecision(5)) : keys.at(-1),start+330,214,78);
    }
  }
  c.fillStyle="#e1e5ef"; c.fillRect(380,8,1,height-16);
}

export function maximumLabel(trace, side) {
  const {at}=trace.peaks[side];
  return at.slice(0,4).map(n=>trace.keys[n]).join(", ")+(at.length>4?" … +"+(at.length-4):"");
}

function leaderPanel(parent,{leaders,traces},t,add,titles) {
  const block=add(parent,"div");
  block.dataset.leaders=leaders.kind;
  const title=add(block,"div");
  add(title,"strong",t("Category leaders","各类别领先者"));
  const count=add(title,"span",t("Changed ","有变化 "));
  add(count,"b",leaders.changed+" / "+leaders.total).dataset.leaderCount="";
  const table=add(block,"table");
  table.setAttribute("aria-label",t("Highest stored values by category","各类别保存的最大值"));
  const head=add(table,"tr");
  for (const text of [t("Category","类别"),...titles])
    add(head,"th",text).scope="col";
  const limit=12;
  let rows=leaders.rows;
  if (rows.length>limit) {
    rows=[...rows].sort((a,b)=>Number(a.kind==="stable")-Number(b.kind==="stable")).slice(0,limit);
    add(table,"caption",t("Showing 12 categories, changes first.","显示 12 个类别，优先列出变化。"));
  }
  for (const {index,kind,before,after} of rows) {
    const row=add(table,"tr");
    row.dataset.leaderRow=kind;
    row.dataset.keyIndex=String(index);
    const key=add(row,"th");
    key.scope="row";
    add(key,"bdi",traces[0].keys[index]).dataset.key="";
    if (kind==="changed") add(key,"small",t("Lead changed","领先者变更"));
    else if (kind==="tie") add(key,"small",
      before.at.length===1?t("New tie","出现并列"):
      after.at.length===1?t("Tie broken","打破并列"):t("Tie changed","并列者变更"));
    else if (after.at.length>1) add(key,"small",t("Tie","并列"));
    for (const [side,top] of [["before",before],["after",after]]) {
      const cell=add(row,"td");
      const winners=add(cell,"b");
      winners.dataset[side]="";
      const others=add(cell,"small");
      others.dataset.others="";
      for (const [i,s] of traces.entries()) {
        const group=top.at.includes(i)?winners:others;
        if (group.childElementCount) group.append(" · ");
        add(group,"bdi",s.name);
        group.append(" "+s[side][index]);
      }
    }
  }
}

export function chartPanel(parent, result, t, add, titles) {
  if (result.leaders) leaderPanel(parent,result,t,add,titles);
  const block=add(parent,"div");
  block.className="native-data";
  block.dataset.native=result.kind;
  block.dataset.source=result.source;
  const type=result.source==="plotly"?"Plotly":"Vega-Lite";
  const labels={
    changed:t("Peak moved","最大值位置改变"),
    stable:t("Same peak location, different values","数值变化，最大值位置不变"),
    match:t("Stored series match","保存的数据序列一致"),
    presentation:t("Same samples, different rendering","数据点相同，显示变化"),
    review:t("Check the chart settings","请检查图表设置"),
    unknown:t("No reliable series comparison","无法可靠比较序列"),
  };
  const reasons={
    pairing:t("Expected a single chart in the same output position.","同一输出位置应只有一张图表。"),
    alignment:t("Sample keys or order differ.","数据点的键或顺序不同。"),
    contract:t("Axes, labels or other chart settings differ.","坐标轴、标签或其他图表设置不同。"),
    mixed:t("Other outputs changed in this cell.","本单元格的其他输出有变化。"),
    structure:t("Only direct, finite arrays are supported. External data and transformations are never run.","仅支持直接保存的有限数值。不会加载外部数据或执行变换。"),
    budget:t("This series exceeds the comparison limit.","此序列超出比较限制。"),
  };
  const heading=add(block,"strong",type+" · "+labels[result.kind]);
  if (!result.traces) return void add(block,"p",reasons[result.reason]);
  const selector=add(block,"select");
  selector.dataset.series="";
  selector.setAttribute("aria-label",t("Stored series","保存的数据序列"));
  for (const [i,s] of result.traces.entries()) selector.add(new Option(s.name,i));
  selector.selectedIndex=Math.max(0,result.traces.findIndex(s=>s.kind===result.kind));
  const note=add(block,"p");
  const values=add(block,"div");
  values.className="readings";
  const canvas=add(block,"canvas");
  canvas.dataset.plot="";
  canvas.setAttribute("role","img");
  const disclaimer=t("Reconstructed from stored samples. This plot marks the highest points of the selected series, including ties.",
    "按保存的数据重绘。此图标出所选序列的最高点，包含并列值。");
  add(block,"small",disclaimer+(result.raster!==null ?
    t(" The saved PNG is a separate representation and may be stale.","已保存的 PNG 是独立表示，可能过时。"):""));
  const details=add(block,"details");
  const summary=add(details,"summary");
  const table=add(details,"table");
  const render=()=>{
    const s=result.traces[selector.selectedIndex];
    heading.textContent=type+" · "+labels[result.kind==="presentation" ? result.kind : s.kind];
    const changed=s.keys.flatMap((_,i)=>s.before[i]===s.after[i]?[]:[i]);
    values.replaceChildren();
    note.textContent=t("Largest sample in ","最大值所在位置 ")+s.name+" · "+s.keys.length+t(" points"," 个点");
    for (const [i,title] of titles.entries()) {
      const col=add(values,"div");
      add(col,"small",title);
      add(col,"b",maximumLabel(s,i));
      add(col,"small",String(s.peaks[i].value));
    }
    canvas.setAttribute("aria-label",s.name+" · "+maximumLabel(s,0)+" → "+maximumLabel(s,1));
    drawSeries(canvas,s,titles);
    summary.textContent=t("Inspect values","查看数值")+" · "+changed.length+t(" changed"," 处变化");
    table.replaceChildren();
    const header=add(table,"tr");
    for (const key of [t("Key","键"),...titles]) add(header,"th",key);
    const indices=changed.length ? changed : s.keys.map((_,i)=>i);
    for (const i of indices.slice(0,24)) {
      const row=add(table,"tr");
      for (const value of [s.keys[i],s.before[i],s.after[i]]) add(row,"td",String(value));
    }
    if (indices.length>24) add(table,"caption",t("First 24 rows shown","只显示前 24 行"));
  };
  selector.onchange=render;
  render();
}
