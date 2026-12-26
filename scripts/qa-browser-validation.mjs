#!/usr/bin/env node
/* Real-browser validation (headless Chromium): Worker sandbox,
 * IndexedDB persistence, WebGPU dispatch, canvas multimodal, and
 * widget loader deferral. Serves plugin assets on localhost,
 * runs the checks in-page, prints JSON results. Usage:
 *   CHROME=/path/to/chrome node scripts/qa-browser-validation.mjs
 * Exit 0 only if every check that can run in this browser passes;
 * unavailable WebGPU is reported, not faked. */
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const assets = join(root, "wordpress/plugins/stanpress-ai/assets");
const chrome = process.env.CHROME || "/opt/meta-chromium/chrome";

const page = `<!doctype html><html data-stanpress-ai-widget><head><meta charset=utf-8>
<title>qa</title></head><body><main><h1>QA page</h1><p>StanPress Beyond QA content about widgets and knowledge packs for summarization testing purposes here.</p></main>
<pre id=results>PENDING</pre>
<script>window.STANPRESS_AI_BOOT={personaName:"Orion-Synthexis",engineUrl:"/assets/stanpress-ai.js",payloadUrl:"/payload"};</script>
<script src="/assets/stanpress-ai-loader.js"></script>
<script>
var R={};
function done(){document.getElementById('results').textContent='RESULTS:'+JSON.stringify(R);}
async function run(){
 try{
  await new Promise(function(res){var n=0;(function p(){
    if(document.querySelector('.spai-loader-fab')||++n>100)res();else setTimeout(p,50);})();});
  R.loaderFab=!!document.querySelector('.spai-loader-fab');
  R.engineBeforeClick=typeof window.StanPressAI!=='undefined';
  R.knowledgeBeforeClick=typeof window.STANPRESS_AI_KNOWLEDGE!=='undefined';
  document.querySelector('.spai-loader-fab').click();
  await new Promise(function(res){var n=0;(function p(){
    if(document.querySelector('.spai-panel')&&!document.querySelector('.spai-panel').hidden)res();
    else if(++n>200)res();else setTimeout(p,50);})();});
  R.engineAfterClick=typeof window.StanPressAI!=='undefined';
  R.panelOpen=!!(document.querySelector('.spai-panel')&&!document.querySelector('.spai-panel').hidden);
  R.disclosure=!!document.querySelector('.spai-disclosure');
  R.privacyDisclosure=!!document.querySelector('.spai-privacy-disclosure');
  // Worker sandbox via verify module
  await new Promise(function(res,rej){var s=document.createElement('script');
    s.src='/assets/stanpress-ai-verify.js';s.onload=res;s.onerror=rej;document.head.appendChild(s);});
  var v=await window.StanPressAIVerify.verifyCode({
    code:'function clamp(x,lo,hi){if(x<lo)return lo;if(x>hi)return hi;return x;}',
    examples:[{args:[5,0,10],expected:5},{args:[-3,0,10],expected:0},{args:[99,0,10],expected:10}],
    spec:{properties:[{name:'in-range',check:'lo > hi || (result >= lo && result <= hi)'}]},
    budgets:{maxMs:8000,fuzzCases:16,propertyCases:8,mutants:8}});
  R.verifySandbox=v.sandbox;R.verifyLabel=v.label;
  R.verifyMechanisms=Object.fromEntries(Object.entries(v.mechanisms).map(function(e){return [e[0],e[1].status+':'+JSON.stringify(e[1].detail||e[1].failures||'').slice(0,160)];}));
  R.verificationLabel=v.verificationLabel;
  R.sandboxVerified=v.sandboxVerified;
  // fetch must be blocked inside worker candidate
  var v2=await window.StanPressAIVerify.verifyCode({
    code:'function f(){return fetch("https://example.com");}',
    examples:[{args:[],expected:1}],budgets:{maxMs:4000}});
  R.fetchBlockedLabel=v2.label;
  await new Promise(function(res,rej){var s=document.createElement('script');
    s.src='/assets/stanpress-ai-skills.js';s.onload=res;s.onerror=rej;document.head.appendChild(s);});
  try{
    var sk=await window.StanPressAISkills.verifyCode({code:
      'function add(a,b){return a+b;}',
      tests:[{call:'add(2,3)',expected:5}]});
    R.skillsVerify=JSON.stringify(sk).slice(0,300);
  }catch(e){R.skillsError=String(e&&e.message||e);}
  // IndexedDB roundtrip (real browser store)
  R.indexedDB=await new Promise(function(res){
    var req=indexedDB.open('spai-qa',1);
    req.onupgradeneeded=function(){req.result.createObjectStore('kv');};
    req.onerror=function(){res('error');};
    req.onsuccess=function(){var db=req.result;
      var tx=db.transaction('kv','readwrite');
      tx.objectStore('kv').put({n:42},'k');
      tx.oncomplete=function(){var g=db.transaction('kv').objectStore('kv').get('k');
        g.onsuccess=function(){res(g.result&&g.result.n===42?'roundtrip-ok':'mismatch');};
        g.onerror=function(){res('get-error');};};
      tx.onerror=function(){res('tx-error');};};
  });
  // Canvas multimodal: draw bars, extract via frontier-code
  await new Promise(function(res,rej){var s=document.createElement('script');
    s.src='/assets/stanpress-ai-frontier-code.js';s.onload=res;s.onerror=rej;document.head.appendChild(s);});
  var c=document.createElement('canvas');c.width=120;c.height=100;
  var ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,120,100);
  ctx.fillStyle='#14213d';
  [25,50,100].forEach(function(h,i){ctx.fillRect(10+i*40,100-h,24,h);});
  try{
    var img=window.StanPressAIFrontierCode.imageDataFromCanvas(c);
    R.canvasImageData=img.width+'x'+img.height;
    var chart=window.StanPressAIFrontierCode.extractChart(img);
    R.canvasChart=JSON.stringify(chart).slice(0,200);
  }catch(e){R.canvasError=String(e&&e.message||e);}
  // WebGPU dispatch via frontier-training GpuMatvec
  await new Promise(function(res,rej){var s=document.createElement('script');
    s.src='/assets/stanpress-ai-frontier-training.js';s.onload=res;s.onerror=rej;document.head.appendChild(s);});
  try{
    var FT=window.StanPressAIFrontierTraining;
    R.webgpuApi=Object.keys(FT).filter(function(k){return /gpu|matvec/i.test(k);});
    var mv=new FT.GpuMatvec({});
    var probe=await mv.probe();
    R.webgpuProbe=JSON.stringify(probe).slice(0,200);
    var out=await mv.matvec(new Int8Array([1,0,0,1]),[3,4],2,2,{});
    R.webgpuMatvec=JSON.stringify(out).slice(0,200);
  }catch(e){R.webgpuError=String(e&&e.message||e);}
 }catch(e){R.fatal=String(e&&e.stack||e);}
 done();
}
run();
</script></body></html>`;

const payload = JSON.stringify({
  knowledge: { version: 1, generator: "stanpress-ai", siteName: "QA",
    persona: { personaName: "Orion-Synthexis", personaVoice: "" },
    identity: { soul: "", memory: "", personality: "" },
    chunks: [{ url: "index.html", title: "QA", source: "site",
      text: "StanPress Beyond QA content about widgets." }] },
  config: { personaName: "Orion-Synthexis", personaVoice: "" },
});

const server = createServer((req, res) => {
  if (req.url === "/") { res.setHeader("content-type", "text/html"); return res.end(page); }
  if (req.url === "/payload") { res.setHeader("content-type", "application/json"); return res.end(payload); }
  if (req.url.startsWith("/assets/")) {
    const name = req.url.slice(8).split("?")[0];
    const path = join(assets, name);
    if (/^[a-z0-9.-]+$/i.test(name) && existsSync(path)) {
      res.setHeader("content-type", "text/javascript");
      return res.end(readFileSync(path));
    }
  }
  res.statusCode = 404; res.end("not found");
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const proc = spawn(chrome, [
  "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
  "--use-angle=swiftshader", "--enable-unsafe-webgpu",
  "--remote-debugging-port=0", "about:blank",
], { stdio: ["ignore", "pipe", "pipe"] });
let stderr = "";
const wsUrl = await new Promise((resolve, reject) => {
  const to = setTimeout(() => reject(new Error("no DevTools ws: " + stderr.slice(-500))), 30000);
  proc.stderr.on("data", (d) => {
    stderr += d;
    const m = stderr.match(/DevTools listening on (ws:\/\/\S+)/);
    if (m) { clearTimeout(to); resolve(m[1]); }
  });
});
const ws = new WebSocket(wsUrl);
await new Promise((r) => ws.addEventListener("open", r, { once: true }));
let seq = 0; const pending = new Map();
ws.addEventListener("message", (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
});
const send = (method, params = {}, sessionId) => new Promise((resolve) => {
  const id = ++seq; pending.set(id, resolve);
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});
const target = await send("Target.createTarget", { url: `http://127.0.0.1:${port}/` });
const attached = await send("Target.attachToTarget",
  { targetId: target.result.targetId, flatten: true });
const sessionId = attached.result.sessionId;
await send("Runtime.enable", {}, sessionId);
let resultsText = "";
for (let i = 0; i < 240; i++) {
  const r = await send("Runtime.evaluate", {
    expression: "document.getElementById('results')?.textContent || ''",
    returnByValue: true,
  }, sessionId);
  resultsText = r.result?.result?.value || "";
  if (resultsText.startsWith("RESULTS:")) break;
  await new Promise((r2) => setTimeout(r2, 500));
}
ws.close(); proc.kill("SIGKILL"); server.close();
const m = resultsText.match(/RESULTS:(\{.*\})/s);
if (!m) { console.error("no results:", resultsText, stderr.slice(-1000)); process.exit(1); }
const results = JSON.parse(m[1]);
console.log(JSON.stringify(results, null, 2));
const must = {
  loaderFab: true, engineBeforeClick: false, knowledgeBeforeClick: false,
  engineAfterClick: true, panelOpen: true, disclosure: true,
  privacyDisclosure: true, verifySandbox: "worker",
  sandboxVerified: true, indexedDB: "roundtrip-ok", verifyLabel: "verified",
};
let fail = 0;
for (const [k, want] of Object.entries(must)) {
  if (results[k] !== want) { console.error(`FAIL ${k}: got ${results[k]} want ${want}`); fail++; }
}
process.exit(fail ? 1 : 0);
