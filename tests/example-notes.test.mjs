import test from "node:test";
import assert from "node:assert/strict";
import {exampleNotes} from "../deerflow_extension_notebook_preview/static/dist/example-notes.mjs";

const md=source=>({cell_type:"markdown",metadata:{},source});
const table=[
  "### 表の見方","",
  "| | 分類器の予測は $0$ | $1$ |",
  "|:-----|---:|:--:|",
  "| 真のラベルは $0$ | 3 | 1 |",
  "| 真のラベルは $1$ | 0 | 5 |","",
  "（この表の値は一例です。）"
].join("\n");
const precision="### 適合率と再現率\n\nラベル $0$ の再現率は\n\n$$\\frac{3}{3+1} = 0.75$$";
const report="## Classification report";
function check(notes,labels=["0","1"]){
  const cells=[{},...notes,{}];
  return exampleNotes(cells,1,cells.length,{matrix:[[3,1],[0,5]]},{rows:labels.map(label=>({label}))});
}

test("the illustration only determines whether the displayed example differs",()=>{
  assert.deepEqual(check([md(table),md(precision),md(report)]),{exampleDiffers:false});
  const changed=table.replace("| 3 |","| 9 |");
  assert.deepEqual(check([md(changed),md(precision),md(report)]),{exampleDiffers:true});
  const english=["## How to read the confusion matrix\n","| Actual / Predicted | 0 | 1 |\n",
    "|---|---|---|\n","| 0 | 3 | 1 |\n","| 1 | 0 | 5 |\n\n","The values above are illustrative."];
  assert.deepEqual(check([md(english)]),{exampleDiffers:false});
});

test("an explicit example and complete labelled axes are required",()=>{
  for(const bad of [
    table.split("（")[0],table.replace("一例です","例ではありません"),
    table.replace("\n\n（","\n（"),table+"この文章は無関係です。",
    table.replace("分類器の予測","真のラベル"),table.replace("真のラベル","分類器の予測"),
    table.replace("$1$","$0$"),table.replace("ラベルは $1$","ラベルは $2$"),
    table.replace("| 0 | 5 |","| 0 |"),table.replace("| 3 |","| ... |"),
    table.replace("| 3 |","| -1 |"),table.replace("---:","=:"),table+"\n"+table
  ])assert.equal(check([md(bad)]),undefined,bad);
  for(const labels of [["1","0"],["0","2"],["0"],["0","1","2"]]){
    assert.equal(check([md(table)],labels),undefined);
  }
});

test("hidden content, additional tables, code and experiment transitions stop the path",()=>{
  for(const bad of [
    md("### New model"),md(report+" for another split"),md(report+"\n### test"),
    md(precision+"\n別の分類器の適合率を比較する。"),md(precision+"\n新しいテストの再現率。"),
    md(precision+"\n|0|1|"),md(precision+"\n<details>"),md(precision+"\n[link](https://example.org)"),
    md(precision.replace("frac","href")),md(precision+"\u200b"),md(precision+"\n\`\`\`python\npredict()\n\`\`\`"),
    {...md(precision),metadata:{hidden:true}},{...md(precision),attachments:{image:{}}},{...md(precision),id:"\u200b"},
    {...md(precision),execution_count:3},{...md(precision),outputs:[]},{...md(precision),cell_type:"code"}
  ])assert.equal(check([md(table),bad]),undefined,JSON.stringify(bad));
  assert.equal(check([md(table),md(report),md(precision)]),undefined);
});
