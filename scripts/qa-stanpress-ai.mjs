#!/usr/bin/env node
// QA Orion-Synthexis: builds a fixture static export (engine + knowledge
// pack from whole site + knowledge-pack/ + ai-chat.html + per-page
// widget), serves it, and drives a real headless Chromium: chat page
// answers from fixture knowledge with citations, declines unknown,
// per-page widget summarizes. Evidence qa/stanpress-ai/. GPLv2+.
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "qa/stanpress-ai");
const SITE = join(OUT, "fixture-site");
mkdirSync(join(SITE, "stanpress-ai"), { recursive: true });
mkdirSync(join(SITE, "knowledge-pack"), { recursive: true });

const engine = readFileSync(
  join(root, "wordpress/plugins/stanpress-ai/assets/stanpress-ai.js"), "utf8");
const sandbox = { console, TextEncoder, setTimeout };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(engine, sandbox);
const AI = sandbox.StanPressAI;

const pages = {
  "index.html": `<!DOCTYPE html><html><head><meta charset="utf-8"><title>TreganFilms Home</title></head>
<body data-stanpress-ai-widget><main><h1>TreganFilms</h1>
<p>TreganFilms makes independent films in Washington. Our studio opened in 2020 to tell faith and family stories.</p>
<p>Screenings are free for churches and schools across the region. Every screening includes a discussion guide for families.</p>
</main><script src="stanpress-ai/stanpress-ai.js" defer></script></body></html>`,
  "about.html": `<!DOCTYPE html><html><head><meta charset="utf-8"><title>About</title></head>
<body data-stanpress-ai-widget><main><h1>About</h1>
<p>Stanley Garland founded TreganFilms. The studio focuses on faith and family storytelling.</p>
</main><script src="stanpress-ai/stanpress-ai.js" defer></script></body></html>`,
  "knowledge-pack/faq.md": "# FAQ\n\nTickets cost five dollars at the door. Students get in free.",
};
const documents = Object.entries(pages).map(([path, content]) => ({
  url: path,
  title: path.endsWith(".html") ? AI.extractTitle(content, path) : "faq.md",
  source: path.startsWith("knowledge-pack/") ? "knowledge-pack" : "site",
  text: path.endsWith(".html") ? AI.htmlToText(content) : content.replace(/^#.*$/gm, ""),
}));
const index = AI.buildIndex(documents, { siteName: "TreganFilms" });
for (const [path, content] of Object.entries(pages)) {
  mkdirSync(dirname(join(SITE, path)), { recursive: true });
  writeFileSync(join(SITE, path), content);
}
writeFileSync(join(SITE, "stanpress-ai/stanpress-ai.js"), engine);
const moduleBytes = {};
for (const name of ["stanpress-ai-reason.js", "stanpress-ai-kb.js",
  "stanpress-ai-fluency.js", "stanpress-ai-symbolic.js", "stanpress-ai-ml.js"]) {
  const src = readFileSync(join(root, "wordpress/plugins/stanpress-ai/assets", name), "utf8");
  writeFileSync(join(SITE, "stanpress-ai", name), src);
  moduleBytes[name] = Buffer.byteLength(src);
}
const reason = readFileSync(join(root, "wordpress/plugins/stanpress-ai/assets/stanpress-ai-reason.js"), "utf8");
writeFileSync(join(SITE, "stanpress-ai/knowledge.json"), JSON.stringify(index));
writeFileSync(join(SITE, "ai-chat.html"), `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Ask Orion-Synthexis — TreganFilms</title></head>
<body><h1>Ask Orion-Synthexis about TreganFilms</h1><p class="spai-disclosure">Orion-Synthexis is an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute.</p><div data-stanpress-ai-chat></div>
<script src="stanpress-ai/stanpress-ai.js" defer></script></body></html>`);

const sizes = {
  engineBytes: Buffer.byteLength(engine),
  reasonBytes: Buffer.byteLength(reason),
  moduleBytes,
  knowledgeBytes: Buffer.byteLength(JSON.stringify(index)),
  chunks: index.chunks.length,
};

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname)
    .replace(/^\/project-subpath\//, "").replace(/^\//, "") || "index.html";
  try {
    const body = readFileSync(join(SITE, path));
    res.writeHead(200, { "Content-Type": (path.endsWith(".json") ? "application/json" : path.endsWith(".js") ? "text/javascript" : "text/html") + "; charset=utf-8" });
    res.end(body);
  } catch {
    res.writeHead(404); res.end("not found");
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/project-subpath`;

const evidence = { pass: false, sizes, checks: {}, pageErrors: [] };
let browser;
try {
  const { chromium } = await import(
    pathToFileURL(join(root, "qa/tools/node_modules/playwright-core/index.mjs")).href);
  browser = await chromium.launch({
    executablePath: join(root,
      "qa/tools/browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell"),
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  page.on("pageerror", (e) => evidence.pageErrors.push(String(e)));

  // Chat page: grounded answer + citation.
  await page.goto(`${base}/ai-chat.html`);
  await page.waitForSelector(".spai-input");
  await page.fill(".spai-input", "Who founded TreganFilms?");
  await page.click(".spai-btn");
  await page.waitForFunction(() =>
    document.querySelector(".spai-log")?.textContent?.includes("Stanley Garland founded"));
  evidence.checks.chatAnswer = true;
  evidence.checks.knowledgePersonaOrionSynthexis =
    index.persona?.personaName === "Orion-Synthexis";
  // Identity: the AI carries its original name by default.
  await page.fill(".spai-input", "Who are you?");
  await page.click(".spai-btn");
  await page.waitForFunction(() =>
    document.querySelector(".spai-log")?.textContent?.includes("Orion-Synthexis"));
  evidence.checks.identityOrionSynthexis = true;
  evidence.checks.disclosureVisible = await page.evaluate(() =>
    document.body.textContent.includes(
      "Orion-Synthexis is an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute."));
  evidence.checks.chatCitation = await page.evaluate(() =>
    [...document.querySelectorAll(".spai-cites a")].some((a) => a.getAttribute("href") === "about.html"));
  // Knowledge-pack answer.
  await page.fill(".spai-input", "How much do tickets cost?");
  await page.click(".spai-btn");
  await page.waitForFunction(() =>
    document.querySelector(".spai-log")?.textContent?.includes("five dollars"));
  evidence.checks.knowledgePackAnswer = true;
  // Honest decline.
  await page.fill(".spai-input", "What is the quantum flux capacitance of Jupiter?");
  await page.click(".spai-btn");
  await page.waitForFunction(() =>
    document.querySelector(".spai-log")?.textContent?.includes("could not find"));
  evidence.checks.honestDecline = true;
  // Lazy reason module: math question loads stanpress-ai-reason.js.
  await page.fill(".spai-input", "What is 15% of 200?");
  await page.click(".spai-btn");
  await page.waitForFunction(() =>
    document.querySelector(".spai-log")?.textContent?.includes("Answer: 30"));
  evidence.checks.mathViaReasonModule = true;
  await page.fill(".spai-input", "Who founded TreganFilms? (A) Stanley Garland (B) Mars (C) Ocean");
  await page.click(".spai-btn");
  await page.waitForFunction(() =>
    document.querySelector(".spai-log")?.textContent?.includes("Answer: (A)"));
  evidence.checks.mcSolver = true;
  // KB fact tables (lazy module) under subpath.
  await page.fill(".spai-input", "What is the capital of France?");
  await page.click(".spai-btn");
  await page.waitForFunction(() =>
    document.querySelector(".spai-log")?.textContent?.toLowerCase().includes("paris"));
  evidence.checks.kbFactViaLazyModule = true;
  // Symbolic payload (lazy module) under subpath.
  await page.fill(".spai-input", "sat: (a or b) and (not a)");
  await page.click(".spai-btn");
  await page.waitForFunction(() =>
    document.querySelector(".spai-log")?.textContent?.includes("sat:"));
  evidence.checks.symbolicViaLazyModule = true;
  evidence.checks.subpathServing = true;
  await page.screenshot({ path: join(OUT, "ai-chat-page.png") });

  // Per-page widget: summarize this page.
  await page.goto(`${base}/index.html`);
  await page.waitForSelector(".spai-fab");
  evidence.checks.widgetLabelOrionSynthexis = await page.evaluate(() =>
    document.querySelector(".spai-fab")?.textContent?.includes("Orion-Synthexis"));
  await page.click(".spai-fab");
  await page.waitForSelector(".spai-panel:not([hidden])");
  await page.click("text=Summarize this page");
  await page.waitForFunction(() => {
    const log = document.querySelector(".spai-panel .spai-log");
    return log && log.textContent.includes("TreganFilms makes independent films");
  });
  evidence.checks.widgetSummarize = true;
  await page.screenshot({ path: join(OUT, "per-page-widget.png") });

  evidence.pass = Object.values(evidence.checks).every(Boolean) && evidence.pageErrors.length === 0;
} finally {
  if (browser) await browser.close();
  server.close();
}
writeFileSync(join(OUT, "evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
console.log(JSON.stringify(evidence, null, 2));
process.exit(evidence.pass ? 0 : 1);
