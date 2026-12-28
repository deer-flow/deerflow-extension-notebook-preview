// Scoped to the extension root. Inherit the host's color scheme.
export const theme = `
.nb {
  --ink: light-dark(#192539,#edf2fc);
  --muted: light-dark(#56667f,#b2c0d7);
  --line: light-dark(#dce3ed,#384458);
  --bg: light-dark(#fff,#151c29);
  --soft: light-dark(#f6f8fc,#101722);
  --accent: light-dark(#4a49cc,#b3aeff);
  --tint: light-dark(#eeefff,#2c2d50);
  --green: light-dark(#007869,#56d4bf);
  --red: light-dark(#bb3044,#ff99a2);
  --blush: light-dark(#fff0f2,#421f2d);
  --amber: light-dark(#875112,#f4c679);
  --sand: light-dark(#fff8e9,#352b1e);
  background:var(--bg); color:var(--ink); font:14px/1.55 system-ui,sans-serif;
  display:flex; flex-direction:column; height:100%; min-width:0; container-type:inline-size; position:relative;
}
.nb *, .nb *::before { box-sizing:border-box; }
.nb [hidden] { display:none !important; }
.nb svg { width:17px; height:17px; flex:none; fill:none; stroke:currentColor;
  stroke-linecap:round; stroke-linejoin:round; stroke-width:1.75; }
.nb button { appearance:none; cursor:pointer; padding:0; border:0; background:none;
  color:inherit; font:inherit; border-radius:7px; }
.nb button:hover { background:var(--soft); color:var(--accent); }
.nb :focus-visible { outline:2px solid var(--accent); outline-offset:-2px; }
.nb header, .nb .file, .nb .tools, .nb .tools button, .nb .error-count,
.nb .cell-head, .nb .caption, .nb nav button, .nb [role=status] {
  display:flex; align-items:center;
}
.nb header { justify-content:space-between; padding:10px 22px; border-bottom:1px solid var(--line); gap:8px; }
.nb .file { min-width:0; gap:9px; }
.nb .file svg { color:var(--accent); width:21px; height:21px; }
.nb .file strong, .nb nav button > span:first-of-type {
  min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;
}
.nb .file span { color:var(--muted); font-size:11px; background:var(--soft);
  border:1px solid var(--line); border-radius:6px; padding:1px 6px; white-space:nowrap; }
.nb .tools { gap:3px; font-size:12px; color:var(--muted); flex:none; }
.nb .tools button { width:32px; height:32px; justify-content:center; }
.nb .tools button:last-child { margin-left:6px; border:1px solid var(--line); }
.nb .tools button[aria-expanded=true] { color:var(--accent); background:var(--tint); border-color:transparent; }
.nb .error-count { color:var(--red); gap:6px; font-weight:600; padding-right:8px; }
.nb .error-count svg { width:15px; }
.nb [role=status], .nb [role=note] { font-size:12px; line-height:1.5; background:var(--sand); color:var(--amber); }
.nb [role=status] { padding:7px 24px; gap:9px; border-bottom:1px solid var(--line); }
.nb [role=note] { padding:10px 12px; border-radius:6px; margin:9px 0 0; }
.nb .body { flex:1; display:flex; min-height:0; }
.nb .pages, .nb nav { position:relative; overflow:auto; overscroll-behavior:contain;
  scrollbar-width:thin; scrollbar-color:var(--line) transparent; }
.nb .pages { flex:1; min-width:0; padding:6px clamp(16px,4cqw,60px) 36px; }
.nb section { max-width:860px; margin:20px auto; overflow-wrap:anywhere; border-radius:12px; }
.nb section:focus-visible { outline-offset:3px; }
.nb h2, .nb h3, .nb h4, .nb h5, .nb h6 { font-weight:680; letter-spacing:-.03em; margin:0 0 6px; line-height:1.24; }
.nb h2 { font-size:clamp(22px,2.4cqw,30px); }
.nb h3 { font-size:20px; }
.nb p { white-space:pre-wrap; overflow-wrap:anywhere; margin:.4em 0; color:var(--muted); }
.nb > p { padding:16px; }
.nb .panel { border:1px solid var(--line); background:var(--soft); overflow:hidden; }
.nb .failed { border-color:color-mix(in srgb,var(--red) 40%,var(--line)); }
.nb .cell-head, .nb .caption { gap:7px; font:600 12px/1.5 system-ui,sans-serif; }
.nb .cell-head { color:var(--accent); padding:12px 18px 0; }
.nb .cell-head small { margin-left:auto; color:var(--muted); font:12px ui-monospace,Consolas,monospace; }
.nb .badge { color:var(--red); font-size:11px; border-radius:6px; padding:1px 7px; background:var(--blush); }
.nb pre { margin:0; padding:12px 18px 16px; font:13px/1.65 ui-monospace,Consolas,monospace;
  white-space:pre-wrap; overflow-wrap:anywhere; tab-size:4; }
.nb .keyword { color:light-dark(#8a35a8,#d9a8ff); }
.nb .number { color:light-dark(#105da8,#7bc3fe); }
.nb .call { color:var(--accent); }
.nb .string, .nb .caption { color:var(--green); }
.nb .comment { color:var(--muted); }
.nb .result { background:var(--bg); border-top:1px solid var(--line); padding:12px 18px 16px; }
.nb .caption { margin-bottom:6px; }
.nb .result pre { padding:0; }
.nb .result .exception { background:var(--blush); color:var(--red); padding:10px 12px; border-radius:6px; }
.nb img { display:block; max-width:100%; height:auto; background:white; border-radius:7px; margin:6px auto 0; }
.nb aside { width:clamp(272px,26cqw,320px); border-left:1px solid var(--line);
  padding:22px 14px 0; display:flex; flex-direction:column; }
.nb aside > strong { padding:0 6px; font-size:15px; letter-spacing:-.02em; }
.nb .counts, .nb aside > p { padding:3px 6px 12px; color:var(--muted); font-size:12px; }
.nb .filters { display:flex; gap:2px; padding:3px; border-radius:9px; background:var(--soft); }
.nb .filters button { flex:auto; padding:6px 2px; color:var(--muted); font-size:12px; font-weight:550; white-space:nowrap; }
.nb .filters [aria-pressed=true] { background:var(--bg); color:var(--accent); box-shadow:0 1px 4px #18274824; }
.nb nav { margin:12px -5px 0; padding:0 4px 14px; }
.nb nav button { width:100%; font-size:13px; gap:9px; text-align:start; padding:10px 8px; margin-bottom:3px; }
.nb nav small { font:11px ui-monospace,Consolas,monospace; color:var(--muted); }
.nb nav button > svg { width:15px; color:var(--muted); }
.nb nav button[aria-current=true] { color:var(--accent); background:var(--tint); font-weight:600; }
.nb nav button[aria-current=true] > * { color:inherit; }
.nb nav .red, .nb nav .amber { display:flex; margin-left:auto; }
.nb nav button .red { color:var(--red); }
.nb nav button .amber { color:var(--amber); }
.nb .tools button[data-action=replay] { width:auto; padding:0 10px; margin-left:3px;
  font-weight:600; color:var(--accent); background:var(--tint); gap:5px; }
.nb .tools button[data-action=replay]:hover { box-shadow:inset 0 0 0 1px var(--accent); }
.nb .comparison { position:absolute; inset:0; background:var(--bg); overflow:auto;
  overscroll-behavior:contain; scrollbar-width:thin; outline:none; }
.nb .compare-bar, .nb .compare-cell > div:first-child {
  display:flex; align-items:center; gap:10px; flex-wrap:wrap; font-size:13px;
}
.nb .compare-bar { position:sticky; top:0; z-index:1; padding:9px 16px; background:var(--bg);
  justify-content:space-between; border-bottom:1px solid var(--line); }
.nb .comparison button { font-size:12px; font-weight:600; padding:6px 9px;
  background:var(--tint); color:var(--accent); }
.nb .comparison button:hover { text-decoration:underline; }
.nb .compare-inner { max-width:1100px; margin:auto; padding:18px clamp(14px,3cqw,38px) 28px; }
.nb .compare-files, .nb .compare-pair { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:14px; }
.nb .compare-files bdi { font-weight:600; display:block; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
.nb .comparison small, .nb .compare-foot { display:block; font-size:12px; color:var(--muted); }
.nb .compare-head { margin:16px 0; padding:16px 20px; border-radius:12px; background:var(--sand); }
.nb .compare-head h2 { font-size:21px; color:var(--amber); }
.nb [data-replay-state=same] .compare-head { background:color-mix(in srgb,var(--green) 8%,var(--bg)); }
.nb [data-replay-state=same] h2 { color:var(--green); }
.nb [data-replay-state=error] .compare-head { background:var(--blush); }
.nb [data-replay-state=error] h2 { color:var(--red); }
.nb .compare-head p { font-size:13px; margin:2px 0; color:var(--ink); }
.nb .compare-cell { border:1px solid var(--line); border-radius:12px; margin:12px 0; overflow:hidden; }
.nb .compare-cell > div:first-child { padding:9px 13px; }
.nb .compare-cell > small { padding:0 14px 9px; }
.nb .compare-pair { padding:12px 14px; border-top:1px solid var(--line); background:var(--soft); }
.nb .compare-pair > div { min-width:0; }
.nb .compare-pair > div + div { position:relative; }
.nb .compare-pair > div + div::before { content:""; position:absolute; inset:0 auto 0 -7px; width:1px; background:var(--line); }
.nb .comparison [data-action=overlay] { margin-inline-start:auto; }
.nb .plot-overlay { padding:12px 14px; border-top:1px solid var(--line); background:var(--soft); }
.nb .layers { position:relative; display:grid; background:white; --split:50%; overflow:hidden; }
.nb .layers i { position:absolute; left:var(--split); inset-block:0; z-index:1; width:2px; background:var(--accent); }
.nb .layers img { grid-area:1 / 1; width:100%; height:100%; max-height:440px; object-fit:contain; margin:0; border-radius:0; }
.nb .layers img + img { clip-path:inset(0 0 0 var(--split)); }
.nb .plot-overlay > div + div { display:flex; align-items:center; gap:9px; padding-top:8px; }
.nb .plot-overlay input { min-width:0; width:100%; accent-color:var(--accent); cursor:ew-resize; }
.nb .compare-pair small { color:var(--amber); font-weight:600; }
.nb .compare-pair > div + div small { color:var(--green); }
.nb .compare-pair mark { color:var(--amber); background:color-mix(in srgb,var(--amber) 14%,var(--bg)); font-weight:650; }
.nb .compare-pair > div + div mark { color:var(--green); background:color-mix(in srgb,var(--green) 14%,var(--bg)); }
.nb .compare-pair pre { padding:5px 0 0; max-height:190px; overflow:auto; unicode-bidi:plaintext; }
.nb .compare-pair img { max-height:440px; object-fit:contain; }
.nb .comparison summary { cursor:pointer; padding:7px 0; color:var(--muted); font-weight:600; }
.nb p.compare-foot { margin-top:1em; }
.nb .compare-head.with-plots { background:var(--soft); padding:10px 14px; margin:12px 0; }
.nb .compare-head.with-plots h2 { color:var(--ink); font-size:16px; }
.nb [data-leader-summary] { display:flex; flex-wrap:wrap; align-items:center;
  gap:4px 8px; margin:4px 0 7px; color:var(--ink); overflow-wrap:anywhere; }
.nb [data-leader-summary] span { color:var(--muted); }
.nb [data-same-png] { font:600 12px/1.5 system-ui,sans-serif; padding:2px 9px;
  color:var(--amber); background:var(--sand); border-radius:12px; }
.nb .finding { --tone:var(--amber); padding:12px 15px; border-top:1px solid var(--line);
  overflow-wrap:anywhere; background:color-mix(in srgb,var(--tone) 5%,var(--bg)); }
.nb .finding[data-impact=changed] { --tone:var(--red); }
.nb .finding[data-impact=stable], .nb .finding[data-impact=match] { --tone:var(--green); }
.nb .finding[data-impact=presentation] { --tone:var(--accent); }
.nb .finding > div:first-child, .nb .readings > div { display:flex; flex-wrap:wrap; gap:4px 10px; align-items:center; }
.nb .finding strong { font-size:16px; color:var(--tone); }
.nb .finding strong::before { content:""; display:inline-block; width:8px; height:8px;
  border-radius:50%; margin-inline-end:7px; background:var(--tone); }
.nb .finding p { font-size:13px; margin:2px 0; }
.nb .test-rule { font-weight:600; margin:9px 0 4px; font-size:13px; }
.nb .readings { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
.nb .readings > div { padding:7px 10px; border:1px solid var(--line); background:var(--bg); border-radius:8px; }
.nb .readings b { font-size:16px; font-variant-numeric:tabular-nums; letter-spacing:-.02em; }
.nb .readings span { margin-inline-start:auto; font-size:12px; font-weight:700; padding:2px 8px; border-radius:20px; }
.nb .readings .met { color:var(--green); background:color-mix(in srgb,var(--green) 10%,var(--bg)); }
.nb .readings .unmet { color:var(--red); background:var(--blush); }
.nb .sensitivity { font-size:13px; }
.nb .sensitivity summary { padding:8px 0 0; color:var(--ink); }
.nb .sensitivity input { max-width:100%; width:10em; font:inherit; border:1px solid var(--line); padding:5px 8px;
  color:var(--ink); background:var(--bg); border-radius:6px; margin:4px 6px 6px 0; }
.nb .sensitivity input:focus-visible { outline:2px solid var(--accent); }
.nb .sensitivity output { font-weight:650; }
.nb [data-leaders] { --tone:var(--green); padding:12px 15px; overflow-wrap:anywhere; border-top:1px solid var(--line); }
.nb [data-leaders=changed], .nb [data-leader-row=changed] { --tone:var(--red); }
.nb [data-leaders=tie], .nb [data-leader-row=tie] { --tone:var(--amber); }
.nb [data-leaders] > div { display:flex; flex-wrap:wrap; align-items:center;
  justify-content:space-between; gap:4px 12px; }
.nb [data-leaders] strong { font-size:16px; }
.nb [data-leaders] span { padding:3px 10px; border-radius:20px; font-size:12px;
  color:var(--tone); background:color-mix(in srgb,var(--tone) 9%,var(--bg)); }
.nb [data-leaders] table { width:100%; table-layout:fixed; border-collapse:collapse; margin-top:5px;
  font-size:13px; font-variant-numeric:tabular-nums; }
.nb [data-leaders] :is(th,td) { text-align:start; vertical-align:top; padding:6px 9px; }
.nb [data-leaders] :is([scope=col],caption) { font-size:12px; color:var(--muted); }
.nb [data-leaders] caption { caption-side:bottom; padding-top:5px; }
.nb [data-leader-row] { border-top:1px solid var(--line); }
.nb [data-leader-row]:not([data-leader-row=stable]) { background:color-mix(in srgb,var(--tone) 6%,var(--bg)); }
.nb [data-leader-row]:not([data-leader-row=stable]) :is(th small,[data-after]) { color:var(--tone); }
.nb [data-leaders] [data-others]:empty { display:none; }
.nb [data-recall-summary], .nb [data-classification] > div { display:flex; flex-wrap:wrap;
  align-items:center; gap:5px 10px; margin-bottom:6px; overflow-wrap:anywhere; }
.nb [data-recall-summary] strong { font-variant-numeric:tabular-nums; }
.nb [data-classification] { padding:12px; border-top:1px solid var(--line); overflow-wrap:anywhere; }
.nb [data-classification] strong { font-size:16px; }
.nb [data-accuracy] { padding:3px 8px; border-radius:12px; color:var(--accent); background:var(--tint); font-size:12px; }
.nb .recall-floor { background:var(--soft); border-radius:8px; padding:7px 10px; margin:9px 0; font-size:13px; }
.nb .recall-floor input { width:6em; padding:4px 7px; color:var(--ink); background:var(--bg); font:inherit;
  border:1px solid var(--line); border-radius:6px; }
.nb .recall-floor input:focus-visible { outline:2px solid var(--accent); }
.nb .recall-floor output { font-weight:650; }
.nb [data-classification] table { width:100%; table-layout:fixed; border-collapse:collapse; font-variant-numeric:tabular-nums; margin:8px 0; }
.nb [data-classification] :is(th,td) { text-align:end; padding:6px 3px; vertical-align:top; }
.nb [data-classification] th:first-child { width:34%; text-align:start; }
.nb [data-classification] [scope=col] { color:var(--muted); font-size:12px; }
.nb [data-recall] { border-top:1px solid var(--line); }
.nb [data-recall] th small { font-weight:400; }
.nb [data-recall] td small, .nb [data-recall=lower] [data-delta] { color:var(--red); font-weight:650; }
.nb [data-recall=lower] { background:color-mix(in srgb,var(--red) 5%,var(--bg)); }
.nb [data-recall=higher] [data-delta] { color:var(--green); font-weight:650; }
.nb .native-data { padding:13px 15px; border-top:1px solid var(--line); background:var(--soft); overflow-wrap:anywhere; }
.nb .native-data strong { font-size:16px; color:var(--accent); display:block; }
.nb .native-data[data-native=changed] strong, .nb [data-trial=changed] { color:var(--red); }
.nb .native-data:is([data-native=review],[data-native=unknown]) strong { color:var(--amber); }
.nb .native-data:is([data-native=match],[data-native=stable]) strong, .nb [data-trial=stable] { color:var(--green); }
.nb .native-data p { font-size:13px; }
.nb .native-data input, .nb .native-data select { padding:7px; color:var(--ink); background:var(--bg);
  border:1px solid var(--line); border-radius:7px; font:inherit; font-size:13px; max-width:100%; min-width:0; }
.nb .native-data > select { margin:8px 0; }
.nb .native-data canvas { background:#fff; display:block; width:100%; border:1px solid var(--line);
  border-radius:9px; margin:9px 0; }
.nb .native-data table { table-layout:fixed; width:100%; border-collapse:collapse; font-size:12px; }
.nb .native-data :is(th,td) { text-align:left; padding:5px; border-bottom:1px solid var(--line); }
.nb .native-data .trial-controls { display:flex; flex-wrap:wrap; align-items:center; gap:7px; margin:10px 0 6px; }
.nb .native-data input { width:13em; }
.nb .native-data output { font-size:13px; font-weight:650; }
@container (width < 520px) {
  .nb [data-leaders] { padding:10px 8px; }
  .nb [data-leaders] :is(th,td) { padding:5px 3px; font-size:12px; }
  .nb .readings { grid-template-columns:1fr; }
  .nb .readings b { font-size:14px; }
  .nb .compare-pair { grid-template-columns:minmax(0,1fr); gap:10px; }
  .nb .compare-pair > div + div { border-top:1px solid var(--line); padding:9px 0 0; }
  .nb .compare-pair > div + div::before { display:none; }
  .nb .compare-bar { padding:8px 10px; }
  .nb .compare-bar strong { display:none; }
}
@container (width < 385px) {
  .nb button[data-action=replay] span, .nb .error-count svg { display:none; }
}
@container (width < 780px) {
  .nb aside { width:100%; padding:16px 14px 0; border:0; }
  .nb header { padding:8px 12px; }
  .nb [role=status] { padding:7px 14px; }
  .nb section { margin:15px auto; }
}
@container (width < 560px) {
  .nb header { flex-wrap:wrap; gap:5px; }
  .nb .tools { width:100%; }
  .nb .tools > span { margin-right:auto; }
  .nb .file { width:100%; }
  .nb .pages { padding:3px 12px 20px; }
  .nb .cell-head, .nb .result, .nb .panel > pre { padding-inline:12px; }
}
`;
