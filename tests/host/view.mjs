import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import fs from "node:fs";

const gateway = "http://127.0.0.1:8001";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
const api = page.request;
const thread = "notebook-" + Date.now();
const filename = "loss.ipynb";
const png = fs.readFileSync("probe/tests/host/loss.png").toString("base64");
const notebook = {nbformat:4,nbformat_minor:5,metadata:{},cells:[
  {id:"title",cell_type:"markdown",metadata:{},source:["# Training loss"]},
  {id:"plot",cell_type:"code",metadata:{},execution_count:1,source:["plot(loss)"],outputs:[
    {output_type:"stream",name:"stdout",text:["Saved output: epoch 10"]},
    {output_type:"display_data",metadata:{},data:{"image/png":png}}
  ]}
]};
const bytes = Buffer.from(JSON.stringify(notebook));
page.on("pageerror", e=>console.log("Page error",e.message));
page.on("response", r=>{
  const path = new URL(r.url()).pathname;
  if (path.startsWith("/api/") || r.status() >= 400) console.log(r.status(),path);
});
async function checked(response) {
  assert(response.ok(), (await response.text()).slice(0,500));
  return response.json();
}
try {
  const plugins = await checked(await api.get(gateway+"/api/plugins"));
  console.log("Plugin listed:", JSON.stringify(plugins).includes("notebook-preview"));
  await checked(await api.post(gateway+"/api/threads", {data:{thread_id:thread}}));
  const upload = await checked(await api.post(gateway+"/api/threads/"+thread+"/uploads", {
    multipart:{files:{name:filename,mimeType:"application/x-ipynb+json",buffer:bytes}}
  }));
  const path = upload.files[0].virtual_path;
  assert(path.endsWith(filename));
  const stored = await api.get(gateway+"/api/threads/"+thread+"/artifacts"+path);
  assert(stored.ok());
  assert((await stored.body()).equals(bytes));
  console.log("Gateway round trip verified",path,bytes.length);
  const target = new URLSearchParams({thread_id:thread,path});
  const contract = fs.readFileSync("host/frontend/src/core/extensions/contracts.ts", "utf8");
  const isStable = process.env.HOST === "2.2.0";
  assert.equal(contract.includes("artifactPreviews"), !isStable);
  const artifact = page.waitForEvent("requestfinished", {predicate: r => r.url().includes("/artifacts/mnt/") && r.method() === "GET", timeout:180000});
  await page.goto("http://localhost:3000/artifacts/view?"+target, {waitUntil:"domcontentloaded",timeout:180000});
  const response = await (await artifact).response();
  assert(response.ok());
  assert.equal(await response.finished(), null);
  const loaded = await response.body();
  assert(loaded.length > 0 && bytes.subarray(0,loaded.length).equals(loaded));
  console.log("Browser read", loaded.length, "bytes from the saved notebook");
  const cells = page.locator(".nb section");
  if (process.env.HOST === "2.2.0") {
    await page.getByRole("link",{name:"View source"}).waitFor();
    await page.locator("main").waitFor();
    await page.waitForFunction(() => document.querySelector("main")?.childElementCount === 0);
    assert.equal(await page.locator("main").innerText(), "");
    assert.equal(await cells.count(),0);
    console.log("Negative control: no artifactPreviews contract, empty viewer, no rendered notebook cells.");
  } else {
    await cells.nth(1).waitFor({timeout:45000});
    assert.equal(await cells.count(),2);
    assert.match(await cells.first().innerText(),/Training loss/);
    const cell = cells.nth(1);
    assert.match(await cell.innerText(),/plot\(loss\)/);
    assert.match(await cell.innerText(),/Saved output: epoch 10/);
    const img = cell.locator("img");
    assert.equal(await img.getAttribute("src"),"data:image/png;base64,"+png);
    assert(await img.evaluate(async el=>{await el.decode();return el.naturalWidth>0}));
    console.log("Verified Markdown, source, saved text and exact decoded PNG in the second cell.");
  }
} finally {
  console.log((await page.locator("body").innerText()).slice(0,320));
  await page.screenshot({path:"evidence/viewer.png"});
  await browser.close();
}
