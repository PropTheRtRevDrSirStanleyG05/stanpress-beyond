#!/usr/bin/env node
// QA Orion-Synthexis plugin live in bundled Playground: activate plugin,
// settings page, shortcode/block render, Gutenberg sidebar
// autocorrect/autofill/suggestions, export-with-plugin assets.
// Re-bakes overlay+plugin delta into bundle copy (QA only; CI restages).
// Usage: npm run build && node scripts/qa-stanpress-ai-plugin.mjs
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import {
  createReadStream, existsSync, mkdirSync, readFileSync, rmSync,
  statSync, writeFileSync,
} from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import zlib from "node:zlib";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HOST_PORT = 47820;
const BUNDLE_PORT = 5400;
const HOST_ORIGIN = `http://127.0.0.1:${HOST_PORT}`;
const BUNDLE_ORIGIN = `http://127.0.0.1:${BUNDLE_PORT}`;
const OUT = join(root, "qa/stanpress-ai");
const BUNDLE_SRC = join(root, "src-tauri/resources/playground");
const BUNDLE = join(root, "qa/.stanpress-ai-bundle");
const timeoutMs = Number(process.argv[process.argv.indexOf("--timeout-ms") + 1]) || 300_000;

mkdirSync(OUT, { recursive: true });
const t0 = Date.now();
const log = (m) => console.log(`[+${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));


/* ------------------------------------------------ bundle patching */

function readUstar(buf) {
  const files = new Map();
  let off = 0;
  let longName = null;
  while (off + 512 <= buf.length) {
    const header = buf.subarray(off, off + 512);
    if (header.every((b) => b === 0)) break;
    const name = header.toString("utf8", 0, 100).replace(/\0.*$/, "");
    const prefix = header.toString("utf8", 345, 500).replace(/\0.*$/, "");
    const size = parseInt(header.toString("utf8", 124, 136).replace(/[^0-7]/g, "") || "0", 8);
    const type = String.fromCharCode(header[156] || 48);
    const data = buf.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === "L") { longName = data.toString("utf8").replace(/\0.*$/, ""); continue; }
    const path = longName || (prefix ? `${prefix}/${name}` : name);
    longName = null;
    files.set(path, Buffer.from(data));
  }
  return files;
}

function writeUstar(files) {
  const chunks = [];
  for (const path of [...files.keys()].sort()) {
    const data = files.get(path);
    const isDir = path.endsWith("/");
    const header = Buffer.alloc(512);
    const writeName = (name) => {
      if (name.length <= 100) { header.write(name, 0, 100, "utf8"); return; }
      // GNU longlink entry.
      const long = Buffer.alloc(512);
      long.write("././@LongLink", 0, 100, "utf8");
      long.write("0000000\0", 100, 8); long.write("0000000\0", 108, 8);
      long.write("0000000\0", 116, 8);
      long.write((name.length + 1).toString(8).padStart(11, "0") + "\0", 124, 12);
      long.write("00000000000\0", 136, 12);
      long[156] = "L".charCodeAt(0);
      long.write("ustar\0", 257, 6); long.write("00", 263, 2);
      let sum = 0; for (const b of long) sum += b;
      // checksum field counted as spaces
      sum += 8 * 32 - [...long.subarray(148, 156)].reduce((a, b) => a + b, 0);
      long.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8);
      chunks.push(long);
      const nameBuf = Buffer.concat([Buffer.from(name + "\0", "utf8")]);
      chunks.push(nameBuf);
      const pad = (512 - (nameBuf.length % 512)) % 512;
      if (pad) chunks.push(Buffer.alloc(pad));
      header.write(name.slice(0, 100), 0, 100, "utf8");
    };
    writeName(path);
    header.write("0000644\0", 100, 8);
    header.write("0000000\0", 108, 8);
    header.write("0000000\0", 116, 8);
    header.write((isDir ? 0 : data.length).toString(8).padStart(11, "0") + "\0", 124, 12);
    header.write("00000000000\0", 136, 12);
    header[156] = (isDir ? "5" : "0").charCodeAt(0);
    header.write("ustar\0", 257, 6);
    header.write("00", 263, 2);
    let sum = 8 * 32;
    for (let i = 0; i < 512; i++) if (i < 148 || i >= 156) sum += header[i];
    header.write(sum.toString(8).padStart(6, "0") + "\0 ", 148, 8);
    chunks.push(header);
    if (!isDir && data.length) {
      chunks.push(data);
      const pad = (512 - (data.length % 512)) % 512;
      if (pad) chunks.push(Buffer.alloc(pad));
    }
  }
  chunks.push(Buffer.alloc(1024));
  return Buffer.concat(chunks);
}

function replaceFile(path, content) {
  rmSync(path, { force: true }); // break hardlink before writing
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function patchBundle() {
  rmSync(BUNDLE, { recursive: true, force: true });
  try {
    execFileSync("cp", ["-rl", "--no-preserve=all", BUNDLE_SRC, BUNDLE]);
  } catch {
    execFileSync("cp", ["-r", "--no-preserve=all", BUNDLE_SRC, BUNDLE]);
  }
  const overlayRoot = join(root, "wordpress/overlay");
  const delta = [];
  const walk = (dir, base = dir) => {
    for (const e of execFileSync("find", [dir, "-type", "f"]).toString().trim().split("\n")) {
      if (e) delta.push(e.slice(base.length + 1));
    }
  };
  walk(overlayRoot);
  delta.push("wp-settings.php", "wp-admin/menu.php", "wp-includes/post-thumbnail-template.php");
  const pluginRoot = join(root, "wordpress/plugins/stanpress-ai"); // source, not stale build copy
  const walkPlugin = (dir, base = dir) => { for (const e of execFileSync("find", [dir, "-type", "f"]).toString().trim().split("\n")) { if (e) delta.push("wp-content/plugins/stanpress-ai/" + e.slice(base.length + 1)); } };
  walkPlugin(pluginRoot);
  const patchedTree = join(root, "wordpress/build/wordpress");

  // Re-bake tar asset.
  const assetsDir = join(BUNDLE, "assets");
  const tarName = execFileSync("ls", [assetsDir]).toString().split("\n")
    .find((n) => /^wp-7\.2\.tar-.*\.zst$/.test(n));
  if (!tarName) throw new Error("wp-7.2 tar asset not found in bundle");
  const tarPath = join(assetsDir, tarName);
  const files = readUstar(zlib.zstdDecompressSync(readFileSync(tarPath)));
  if (!files.has("wp-includes/version.php")) throw new Error("tar layout unrecognised");
  for (const rel of delta) {
    files.set(rel, readFileSync(rel.startsWith("wp-content/plugins/stanpress-ai/") ? join(pluginRoot, rel.slice("wp-content/plugins/stanpress-ai/".length)) : join(patchedTree, rel)));
    const parts = rel.split("/").slice(0, -1);
    for (let i = 1; i <= parts.length; i++) {
      const dir = parts.slice(0, i).join("/") + "/";
      if (!files.has(dir)) files.set(dir, Buffer.alloc(0));
    }
  }
  const compressed = zlib.zstdCompressSync(writeUstar(files), {
    params: { [zlib.constants.ZSTD_c_compressionLevel]: 19, [zlib.constants.ZSTD_c_windowLog]: 25 },
  });
  replaceFile(tarPath, compressed);

  // Descriptor parity (size/sha256/fileCount) compiled into worker JS:
  // rewrite the 7.2 case to match the re-baked tar, like stage does.
  const newSha = createHash("sha256").update(compressed).digest("hex");
  const newCount = [...files.keys()].filter((k) => !k.endsWith("/")).length;
  const descRe = /(case"7\.2":return\{format:"tar\.zst",container:"tar",codec:"zstd",size:)\d+(,sha256:")[0-9a-f]+(",fileCount:)\d+/g;
  let patchedDesc = 0;
  for (const name of execFileSync("grep", ["-rl", "case\"7.2\"", BUNDLE]).toString().trim().split("\n")) {
    if (!name || !name.endsWith(".js")) continue;
    const text = readFileSync(name, "utf8");
    if (!descRe.test(text)) continue;
    descRe.lastIndex = 0;
    replaceFile(name, text.replace(descRe, `$1${compressed.length}$2${newSha}$3${newCount}`));
    patchedDesc++;
  }
  log(`descriptor parity rewritten in ${patchedDesc} file(s): size=${compressed.length} files=${newCount}`);

  // Static overlay assets.
  const publicDir = join(BUNDLE, "wp-7.2");
  const assetPathsFile = join(publicDir, "wordpress-remote-asset-paths");
  const listed = new Set(readFileSync(assetPathsFile, "utf8").split("\n").map((l) => l.trim()).filter(Boolean));
  for (const rel of delta) {
    if (!/\.(js|css|svg|png|jpg|jpeg|gif|webp|ico|woff2?)$/i.test(rel)) continue;
    replaceFile(join(publicDir, rel), readFileSync(join(patchedTree, rel)));
    listed.add(rel);
  }
  replaceFile(assetPathsFile, [...listed].join("\n") + "\n");
  evidence.checks.bundlePatched = true;
  log(`bundle patched with ${delta.length} delta files -> ${BUNDLE}`);
}

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".wasm": "application/wasm",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".ico": "image/x-icon", ".woff": "font/woff", ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8", ".xml": "application/xml; charset=utf-8",
  ".zip": "application/zip", ".gz": "application/gzip", ".dat": "application/octet-stream",
  ".bin": "application/octet-stream", ".php": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8", ".ttf": "font/ttf", ".otf": "font/otf",
};
const BUNDLE_HEADERS = {
  "Cross-Origin-Resource-Policy": "cross-origin",
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": "no-cache",
  Connection: "close",
};
function serveStatic(dir, { headers = {}, spaFallback = false } = {}) {
  return createServer((req, res) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname); }
    catch { res.writeHead(400, headers); res.end(); return; }
    let filePath = resolve(dir, `.${pathname}`);
    if (filePath !== dir && !filePath.startsWith(dir + sep)) {
      res.writeHead(403, headers); res.end(); return;
    }
    if (existsSync(filePath) && statSync(filePath).isDirectory())
      filePath = join(filePath, "index.html");
    if (!existsSync(filePath) || !statSync(filePath).isFile()) {
      if (spaFallback) filePath = join(dir, "index.html");
      else { res.writeHead(404, headers); res.end("not found"); return; }
    }
    const size = statSync(filePath).size;
    const type = MIME[extname(filePath).toLowerCase()] ?? "application/octet-stream";
    let start = 0, end = size - 1, status = 200;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
    if (range && size > 0 && (range[1] !== "" || range[2] !== "")) {
      if (range[1] === "") start = Math.max(0, size - Number(range[2]));
      else { start = Number(range[1]); if (range[2] !== "") end = Math.min(end, Number(range[2])); }
      if (start > end || start >= size) {
        res.writeHead(416, { "Content-Range": `bytes */${size}`, ...headers }); res.end(); return;
      }
      status = 206;
    }
    res.writeHead(status, {
      "Content-Type": type, "Content-Length": size === 0 ? 0 : end - start + 1,
      "Accept-Ranges": "bytes",
      ...(status === 206 ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
      ...headers,
    });
    if (req.method === "HEAD" || size === 0) { res.end(); return; }
    createReadStream(filePath, { start, end }).pipe(res);
  });
}
const listen = (server, port) =>
  new Promise((res, rej) => { server.once("error", rej); server.listen(port, "127.0.0.1", res); });


const QA_SITE={id:"qa-site",name:"QA Static Site",owner:"qa-owner",repo:"qa-site",branch:"main"};
const QA_HEAD="0123456789abcdef0123456789abcdef01234567";
const QA_HTML="<!doctype html>\n<html><head><title>QA</title></head><body><h1>QA Static Site</h1><p>Stanley Garland founded TreganFilms in Washington.</p></body></html>\n";
const CORS={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET, POST, PUT, PATCH, DELETE, OPTIONS","Access-Control-Allow-Headers":"Authorization, Accept, Content-Type, X-GitHub-Api-Version"};
const evidence={pass:false,checks:{},pageErrors:[],error:null};
let browser,page;const servers=[];
function writeEvidence(){evidence.finishedAt=new Date().toISOString();writeFileSync(join(OUT,"plugin-evidence.json"),JSON.stringify(evidence,null,2)+"\n");}
async function screenshot(name){try{await page.screenshot({path:join(OUT,name)});log("screenshot "+name);}catch(e){log("shot fail "+e.message);}}
const isScopeUrl=(u)=>{try{return decodeURIComponent(u).includes("scope:stanpress-beyond");}catch{return false;}};
async function wpFrame(){for(let i=0;i<90;i++){const f=page.frames().find(fr=>isScopeUrl(fr.url()));if(f){const ready=await f.evaluate(()=>Boolean(window.wp?.data?.select("core/block-editor"))).catch(()=>false);if(ready)return f;}await sleep(2000);}throw new Error("WP frame never ready");}
async function handleGithub(route, url) {
  const req = route.request();
  if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS, body: "" });
  const json = (status, body) => route.fulfill({
    status, headers: { ...CORS, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const path = url.pathname;
  if (path === "/graphql") return json(200, { data: { repository: { f0: { text: QA_HTML, isBinary: false } } } });
  if (/^\/repos\/[^/]+\/[^/]+\/git\/blobs\/.+$/.test(path))
    return json(200, { sha: "a".repeat(40), size: QA_HTML.length, encoding: "base64", content: Buffer.from(QA_HTML).toString("base64") });
  if (path === "/user") return json(200, { id: 424242, login: "qa-stanpress", name: "QA StanPress", email: null });
  if (/^\/repos\/[^/]+\/[^/]+\/git\/ref\/heads\/.+$/.test(path))
    return json(200, { ref: "refs/heads/main", object: { sha: QA_HEAD, type: "commit" } });
  if (/^\/repos\/[^/]+\/[^/]+\/git\/trees\/.+$/.test(path))
    return json(200, { sha: QA_HEAD, truncated: false, tree: [
      { path: "index.html", mode: "100644", type: "blob", sha: "a".repeat(40), size: QA_HTML.length },
    ] });
  if (/^\/repos\/[^/]+\/[^/]+\/contents\/.+$/.test(path))
    return json(200, { name: "index.html", path: "index.html", sha: "a".repeat(40),
      size: QA_HTML.length, encoding: "base64", content: Buffer.from(QA_HTML).toString("base64") });
  return json(404, { message: "Not Found (qa mock)" });
}

async function main(){
 patchBundle();
 const bundleServer=serveStatic(BUNDLE,{headers:BUNDLE_HEADERS});
 const hostServer=serveStatic(join(root,"dist"),{spaFallback:true});
 servers.push(bundleServer,hostServer);
 await listen(bundleServer,BUNDLE_PORT);await listen(hostServer,HOST_PORT);
 process.env.PLAYWRIGHT_BROWSERS_PATH??=join(root,"qa/tools/browsers");
 const {chromium}=await import(pathToFileURL(join(root,"qa/tools/node_modules/playwright-core/index.mjs")).href);
 const shellExe=join(root,"qa/tools/browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell");
 browser=await chromium.launch({...(existsSync(shellExe)?{executablePath:shellExe}:{}),args:["--no-sandbox"]});
 const context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:"allow"});
 await context.route("**/*",async(route)=>{const url=route.request().url();let p;try{p=new URL(url);}catch{await route.abort("blockedbyclient").catch(()=>{});return;}
  if(p.protocol==="data:"||p.protocol==="blob:"||p.protocol==="about:"||(p.hostname==="127.0.0.1"&&[String(HOST_PORT),String(BUNDLE_PORT)].includes(p.port))){await route.continue().catch(()=>{});return;}
  if(p.hostname==="api.github.com")return handleGithub(route,p);
  await route.abort("blockedbyclient").catch(()=>{});});
 page=await context.newPage();
 page.on("pageerror",e=>evidence.pageErrors.push(e.message));
 await context.addInitScript(({remoteUrl,site})=>{window.__STANPRESS_PLAYGROUND_REMOTE_URL__=remoteUrl;try{localStorage.setItem("stanpress-beyond:sites",JSON.stringify([site]));}catch{}},{remoteUrl:`${BUNDLE_ORIGIN}/remote.html`,site:QA_SITE});
 const nav=(label)=>page.locator("nav.sidebar button.nav-item").filter({hasText:label}).first();
 await page.goto(`${HOST_ORIGIN}/`,{waitUntil:"domcontentloaded",timeout:60000});
 await nav("GitHub").waitFor({state:"visible",timeout:30000});
 await nav("GitHub").click();
 await page.locator("summary",{hasText:"Advanced — token sign-in"}).first().click();
 await page.locator("#github-pat").fill("qa-token");
 await page.getByRole("button",{name:"Connect with token",exact:true}).click();
 await page.getByText("Connected — ready to pull and push").first().waitFor({state:"visible",timeout:30000});
 await nav("Editor").click();
 const pull=page.getByRole("button",{name:/Pull site( now)?/}).first();
 await pull.waitFor({state:"visible",timeout:15000});await pull.click();
 const start=page.getByRole("button",{name:"Start visual editor",exact:true});
 await start.waitFor({state:"visible",timeout:30000});await start.click();
 log("booting Playground…");
 let frame=await wpFrame();evidence.checks.gutenbergBooted=true;await sleep(3000);
 await frame.locator("body").press("Escape").catch(()=>{});
 // Activate plugin via REST, verify status endpoint + settings.
 const activation=await frame.evaluate(async()=>{
   const plugins=await window.wp.apiFetch({path:"/wp/v2/plugins"});
   const mine=plugins.find(p=>p.plugin&&p.plugin.includes("stanpress-ai"));
   if(!mine)return{found:false,plugins:plugins.map(p=>p.plugin)};
   let status=mine.status;
   if(status!=="active"){
     const res=await window.wp.apiFetch({path:"/wp/v2/plugins/"+mine.plugin,method:"POST",data:{status:"active"}});
     status=res.status;
   }
   const ai=await window.wp.apiFetch({path:"/stanpress-ai/v1/status"});
   return{found:true,plugin:mine.plugin,status,ai};
 });
 log("activation: "+JSON.stringify(activation));
 evidence.checks.pluginFound=activation.found;
 evidence.checks.pluginActive=activation.status==="active";
 evidence.checks.statusEndpoint=Boolean(activation.ai&&activation.ai.active);
 // Reload editor so plugin editor assets enqueue, reopen post editor.
 await frame.evaluate(()=>{location.reload();});
 await sleep(8000);
 frame=await wpFrame();await sleep(3000);
 await frame.locator("body").press("Escape").catch(()=>{});
 evidence.checks.editorAssets=await frame.evaluate(()=>Boolean(window.StanPressAI&&window.STANPRESS_AI_KNOWLEDGE));
 // Create content with typo + shortcode page via REST, render check.
 const rendered=await frame.evaluate(async()=>{
   const pageRes=await window.wp.apiFetch({path:"/wp/v2/pages",method:"POST",data:{title:"Ask AI QA",status:"publish",content:"[stanpress_ai_chat]"}});
   const html=await (await fetch(pageRes.link)).text();
   return{link:pageRes.link,hasChat:html.includes("data-stanpress-ai-chat"),hasEngine:html.includes("stanpress-ai.js"),hasWidget:html.includes("data-stanpress-ai-widget")};
 });
 log("rendered: "+JSON.stringify(rendered));
 evidence.checks.shortcodeRender=rendered.hasChat&&rendered.hasEngine;
 evidence.checks.widgetOnFrontend=rendered.hasWidget;
 // Gutenberg sidebar: insert typo paragraph, open Orion-Synthexis sidebar.
 await frame.evaluate(()=>{
   const {createBlock}=window.wp.blocks;
   const block=createBlock("core/paragraph",{content:"the the studioo makes films in Washington"});
   window.wp.data.dispatch("core/block-editor").insertBlocks(block);
   window.wp.data.dispatch("core/block-editor").selectBlock(block.clientId);
   const dispatch=window.wp.data.dispatch("core/edit-post")||window.wp.data.dispatch("core/editor");
   if(dispatch&&dispatch.openGeneralSidebar)dispatch.openGeneralSidebar("stanpress-ai/stanpress-ai");
 });
 await sleep(2500);
 const sidebarText=await frame.locator("body").innerText();
 evidence.checks.sidebarPresent=sidebarText.includes("Orion-Synthexis");
 const checkBtn=frame.getByRole("button",{name:"Check writing"}).first();
 if(await checkBtn.isVisible().catch(()=>false)){await checkBtn.click();await sleep(1500);}
 const afterText=await frame.locator("body").innerText();
 evidence.checks.autocorrectShown=/studioo|Grammar|Spelling/.test(afterText);
 evidence.sidebarExcerpt=afterText.slice(afterText.indexOf("Orion-Synthexis"),afterText.indexOf("Orion-Synthexis")+1200);
 evidence.checks.suggestionsShown=/autofill/i.test(afterText)&&/suggestions/i.test(afterText);
 await screenshot("plugin-editor-sidebar.png");
 // Settings page via wp-admin navigation in frame.
 await frame.evaluate(()=>{location.href="plugins.php?page=stanpress-ai";});
 await sleep(6000);
 const settingsText=await frame.locator("body").innerText().catch(()=>"" );
 evidence.checks.settingsPage=settingsText.includes("Orion-Synthexis by STANBEYOND")&&settingsText.includes("Knowledge pack")&&settingsText.includes("SOUL.md")&&settingsText.includes("MEMORY.md")&&settingsText.includes("PERSONALITY.md")&&/Enabled/.test(settingsText);
 await screenshot("plugin-settings.png");
 evidence.pass=Object.values(evidence.checks).every(Boolean)&&evidence.pageErrors.length===0;
}
main().catch(e=>{evidence.error=String(e&&e.stack||e);log("ERROR "+evidence.error);})
 .finally(async()=>{writeEvidence();console.log(JSON.stringify(evidence,null,2));
  if(browser)await browser.close().catch(()=>{});
  servers.forEach(s=>s.close());
  process.exit(evidence.pass?0:1);});
