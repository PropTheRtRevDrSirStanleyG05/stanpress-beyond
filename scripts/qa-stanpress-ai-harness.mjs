#!/usr/bin/env node
// QA Orion-Synthexis coding harness: fixture static export served under
// a project subpath, driven in headless Chromium — harness mounts,
// visitor pack import outranks site with layer citation, workspace
// edit, sandboxed verify run, proposal diff accept, skills export.
// Evidence qa/stanpress-ai/harness-evidence.json + screenshot. GPLv2+.
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "qa/stanpress-ai");
const SITE = join(OUT, "harness-fixture-site");
mkdirSync(join(SITE, "stanpress-ai"), { recursive: true });

const assetsDir = join(root, "wordpress/plugins/stanpress-ai/assets");
const engine = readFileSync(join(assetsDir, "stanpress-ai.js"), "utf8");
const sandbox = { console, TextEncoder, setTimeout };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(engine, sandbox);
const AI = sandbox.StanPressAI;

const index = AI.buildIndex([
  { url: "index.html", title: "Home", source: "site",
    text: "The frobnicate widget is blue and ships on Tuesdays." },
  { url: "knowledge-pack/guide.md", title: "guide.md", source: "knowledge-pack",
    text: "The frobnicate widget is green in the developer guide." },
], { siteName: "Fixture", identity: {
  soul: "# SOUL.md\n\nI am the fixture studio assistant.",
  memory: "# MEMORY.md\n\n- Site memory says the widget is green.",
  personality: "# PERSONALITY.md\n\n- Warm and direct.",
} });

writeFileSync(join(SITE, "index.html"),
  "<!DOCTYPE html><html><body><h1>Fixture</h1></body></html>");
writeFileSync(join(SITE, "ai-chat.html"),
  `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Ask Orion-Synthexis</title></head>
<body><h1>Ask Orion-Synthexis</h1>
<p class="spai-disclosure">Orion-Synthexis is an Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute.</p>
<p class="spai-privacy-disclosure">Orion-Synthexis runs locally in your browser. Your personal Knowledge Packs and chats stay on your device — the website you are visiting never harvests them to improve this AI or to help build other AI.</p>
<div data-stanpress-ai-harness></div>
<script src="stanpress-ai/stanpress-ai.js" defer></script></body></html>`);
for (const name of ["stanpress-ai.js", "stanpress-ai-harness.js",
  "stanpress-ai-reason.js", "stanpress-ai-kb.js", "stanpress-ai-fluency.js",
  "stanpress-ai-symbolic.js", "stanpress-ai-ml.js", "stanpress-ai-extra.js"]) {
  writeFileSync(join(SITE, "stanpress-ai", name),
    readFileSync(join(assetsDir, name), "utf8"));
}
writeFileSync(join(SITE, "stanpress-ai/knowledge.json"), JSON.stringify(index));
writeFileSync(join(OUT, "visitor-pack.md"),
  "# My notes\n\nThe frobnicate widget is purple in my notes.\n\n" +
  "```js\nconsole.log('from my pack');\nwindow.__spaiAssert('pack code ran', true);\n```\n");

const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname)
    .replace(/^\/project-subpath\//, "").replace(/^\//, "") || "index.html";
  try {
    const body = readFileSync(join(SITE, path));
    res.writeHead(200, { "Content-Type":
      (path.endsWith(".json") ? "application/json"
        : path.endsWith(".js") ? "text/javascript" : "text/html") + "; charset=utf-8" });
    res.end(body);
  } catch { res.writeHead(404); res.end("not found"); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/project-subpath`;

const evidence = { pass: false, checks: {}, pageErrors: [] };
let browser;
try {
  const { chromium } = await import(
    pathToFileURL(join(root, "qa/tools/node_modules/playwright-core/index.mjs")).href);
  browser = await chromium.launch({
    executablePath: join(root,
      "qa/tools/browsers/chromium_headless_shell-1260/chrome-headless-shell-linux64/chrome-headless-shell"),
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage({ viewport: { width: 1100, height: 900 } });
  page.on("pageerror", (e) => evidence.pageErrors.push(String(e)));
  page.on("dialog", (d) => d.accept("notes.md"));

  await page.goto(`${base}/ai-chat.html`);
  await page.waitForSelector(".spai-h-tabs");
  await page.waitForFunction(() =>
    document.body.textContent.includes("Ready."));
  evidence.checks.harnessMounted = true;
  evidence.checks.workerOrFallbackReported = await page.evaluate(() =>
    /Web Worker|main thread/.test(document.body.textContent));
  evidence.checks.disclosureVisible = await page.evaluate(() =>
    document.body.textContent.includes(
      "Educational AI Technology developed by STANBEYOND / The Stanley Garland Institute."));
  evidence.checks.privacyDisclosureVisible = await page.evaluate(() =>
    document.body.textContent.includes(
      "runs locally in your browser. Your personal Knowledge Packs and " +
      "chats stay on your device — the website you are visiting never " +
      "harvests them to improve this AI or to help build other AI.") &&
    !!document.querySelector(".spai-h-privacy-disclosure"));

  // Import visitor pack via the real file input.
  await page.click(".spai-h-tab:text-is('Knowledge Packs')");
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.click("text=Import pack files…"),
  ]);
  await chooser.setFiles(join(OUT, "visitor-pack.md"));
  await page.waitForFunction(() =>
    document.body.textContent.includes("outranks the developer pack"));
  evidence.checks.packImported = true;

  // Ask: visitor layer wins, citation names the layer.
  await page.click(".spai-h-tab:text-is('Chat')");
  await page.fill(".spai-h-input", "What color is the frobnicate widget?");
  await page.click("button:text-is('Send')");
  try {
    await page.waitForFunction(() =>
      document.querySelector(".spai-h-log")?.textContent?.includes("purple"),
      null, { timeout: 8000 });
  } catch (e) {
    console.log("DEBUG BODY:", await page.evaluate(() => document.body.textContent.slice(0, 2500)));
    console.log("DEBUG ERRORS:", evidence.pageErrors);
    throw e;
  }
  evidence.checks.visitorPrecedence = true;
  evidence.checks.layerCitation = await page.evaluate(() =>
    document.querySelector(".spai-h-log")?.textContent?.includes("[Your pack"));

  // Proposal from pack code block -> diff -> accept.
  await page.fill(".spai-h-input", "change main.js code from my pack");
  await page.click("button:text-is('Send')");
  try { await page.waitForSelector(".spai-h-diff", { timeout: 8000 }); }
  catch (e) {
    console.log("DEBUG BODY:", await page.evaluate(() => document.body.textContent.slice(0, 2000)));
    console.log("DEBUG ERRORS:", evidence.pageErrors);
    throw e;
  }
  evidence.checks.proposalDiff = await page.evaluate(() =>
    document.querySelector(".spai-h-diff")?.textContent?.includes("from my pack"));
  await page.waitForFunction(() =>
    document.body.textContent.includes("Verifier passed"));
  evidence.checks.proposalVerified = true;
  await page.click("button:text-is('Accept change')");
  await page.waitForFunction(() =>
    document.querySelector(".spai-h-log")?.textContent?.includes("Applied to main.js"));
  evidence.checks.proposalAccepted = true;

  // Workspace: file present with accepted content, edit persists.
  await page.click(".spai-h-tab:text-is('Workspace')");
  evidence.checks.workspaceShowsAccepted = await page.evaluate(() =>
    document.querySelector(".spai-h-code textarea")?.value?.includes("from my pack"));

  // Verify: sandbox run captures console + assertion.
  await page.click(".spai-h-tab:text-is('Verify')");
  await page.click("button:text-is('Run workspace in sandbox')");
  await page.waitForFunction(() =>
    document.body.textContent.includes("Sandbox run clean"));
  evidence.checks.sandboxClean = await page.evaluate(() =>
    document.body.textContent.includes("pack code ran"));
  await page.click("button:text-is('Check current file')");
  await page.waitForFunction(() =>
    document.body.textContent.includes("Passed"));
  evidence.checks.staticCheck = true;

  // Skills export downloads a portable pack.
  await page.click(".spai-h-tab:text-is('Knowledge Packs')");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.click("text=Export skills + my packs (.json)"),
  ]);
  const skillsPath = join(OUT, "skills-export.json");
  await download.saveAs(skillsPath);
  const skills = JSON.parse(readFileSync(skillsPath, "utf8"));
  evidence.checks.skillsExport = skills.format === "orion-synthexis-skills" &&
    skills.macros.length >= 1 && skills.visitorPacks.length === 1 &&
    Array.isArray(skills.rls.readout) && skills.identity !== null;

  // Identity tab: edit MEMORY.md, remember-that approval, answers reflect it.
  await page.click(".spai-h-tab:text-is('Identity')");
  evidence.checks.identityTabDefaults = await page.evaluate(() =>
    document.body.textContent.includes("SOUL.md") &&
    document.body.textContent.includes("MEMORY.md") &&
    document.body.textContent.includes("PERSONALITY.md") &&
    document.body.textContent.includes("Website default"));
  const memoryBox = page.locator("textarea[aria-label='Edit MEMORY.md']");
  await memoryBox.fill("# MEMORY.md\n\n- The frobnicate widget is orange in my memory.\n- My cat is named Biscuit.");
  await page.click("button:text-is('Save MEMORY.md')");
  await page.waitForFunction(() =>
    document.body.textContent.includes("Your version (this browser only)"));
  evidence.checks.identitySaved = true;
  await page.click(".spai-h-tab:text-is('Chat')");
  await page.fill(".spai-h-input", "remember that I prefer tea over coffee");
  await page.click("button:text-is('Send')");
  await page.waitForFunction(() =>
    document.body.textContent.includes("Add to your MEMORY.md?"));
  await page.click("button:text-is('Remember it')");
  await page.waitForFunction(() =>
    document.querySelector(".spai-h-log")?.textContent?.includes("Saved to your MEMORY.md"));
  evidence.checks.memoryProposalAccepted = true;
  await page.fill(".spai-h-input", "What do you remember about me?");
  await page.click("button:text-is('Send')");
  await page.waitForFunction(() =>
    document.querySelector(".spai-h-log")?.textContent?.includes("Biscuit"));
  evidence.checks.identityAnswerReflects = await page.evaluate(() =>
    document.querySelector(".spai-h-log")?.textContent?.includes("tea over coffee"));
  await page.fill(".spai-h-input", "Who are you?");
  await page.click("button:text-is('Send')");
  await page.waitForFunction(() =>
    document.querySelector(".spai-h-log")?.textContent?.includes("fixture studio assistant"));
  evidence.checks.soulAnswer = true;

  // Reload: pack + workspace restored from IndexedDB.
  await page.reload();
  await page.waitForFunction(() => document.body.textContent.includes("Ready."));
  await page.click(".spai-h-tab:text-is('Knowledge Packs')");
  evidence.checks.packPersisted = await page.evaluate(() =>
    document.body.textContent.includes("visitor-pack"));
  await page.click(".spai-h-tab:text-is('Identity')");
  evidence.checks.identityPersisted = await page.evaluate(() =>
    document.querySelector("textarea[aria-label='Edit MEMORY.md']")?.value
      ?.includes("Biscuit") &&
    document.querySelector("textarea[aria-label='Edit MEMORY.md']")?.value
      ?.includes("tea over coffee"));

  await page.screenshot({ path: join(OUT, "harness.png") });
  evidence.pass = Object.values(evidence.checks).every(Boolean) &&
    evidence.pageErrors.length === 0;
} finally {
  if (browser) await browser.close();
  server.close();
}
writeFileSync(join(OUT, "harness-evidence.json"),
  JSON.stringify(evidence, null, 2) + "\n");
console.log(JSON.stringify(evidence, null, 2));
process.exit(evidence.pass ? 0 : 1);
