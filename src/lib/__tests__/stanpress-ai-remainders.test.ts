// @ts-nocheck
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const php = readFileSync(
  join(root, "wordpress/plugins/stanpress-ai/stanpress-ai.php"), "utf8");
const loaderSrc = readFileSync(
  join(root, "wordpress/plugins/stanpress-ai/assets/stanpress-ai-loader.js"),
  "utf8");

describe("frontend widget deferral (standard WP)", () => {
  it("enqueue_frontend enqueues only the loader, no engine/knowledge", () => {
    const fn = php.slice(php.indexOf("function enqueue_frontend"));
    const body = fn.slice(0, fn.indexOf("\n\t}\n"));
    expect(body).toContain("stanpress-ai-loader");
    expect(body).not.toContain("inline_knowledge");
    expect(body).not.toContain("inline_config");
    expect(body.split("wp_enqueue_script").length - 1).toBe(1);
    expect(body).toContain("widget-payload");
  });
  it("widget-payload route gated on enabled+widget", () => {
    expect(php).toContain("'/widget-payload'");
    const route = php.slice(php.indexOf("'/widget-payload'"));
    expect(route.slice(0, 900)).toContain("empty( $s['widget'] )");
    expect(route.slice(0, 900)).toContain("403");
  });
  it("loader renders FAB with disclosure, fetches only on click", async () => {
    const listeners = {};
    const fab = {
      style: {}, dataset: {}, disabled: false, textContent: "",
      setAttribute(k, v) { this[k] = v; },
      removeAttribute(k) { delete this[k]; },
      addEventListener(k, fn) { listeners[k] = fn; },
      remove() { this.removed = true; },
    };
    let fetches = 0;
    const sandbox = {
      console, setTimeout, Promise,
      STANPRESS_AI_BOOT: { personaName: "Orion-Synthexis",
        engineUrl: "/e.js", payloadUrl: "/payload" },
    };
    sandbox.globalThis = sandbox; sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(loaderSrc, sandbox);
    const doc = {
      body: { appendChild() {} },
      head: { appendChild(s) { s.onload && s.onload(); } },
      createElement: () => fab,
      querySelector: () => null,
    };
    const made = sandbox.StanPressAILoader.init(doc, async () => {
      fetches++;
      return { ok: true, json: async () => ({
        knowledge: { chunks: [] }, config: {} }) };
    });
    expect(made).toBe(fab);
    expect(fab.textContent).toContain("Ask Orion-Synthexis");
    expect(fab["aria-label"]).toContain("Educational AI Technology");
    expect(fab["aria-label"]).toContain("never harvested");
    expect(fetches).toBe(0);
    listeners.click(); await new Promise((r) => setTimeout(r, 50));
    expect(fetches).toBe(1);
    expect(sandbox.STANPRESS_AI_KNOWLEDGE).toEqual({ chunks: [] });
  });
  it("loader failure restores retry button", async () => {
    const sandbox = { console, setTimeout, Promise,
      STANPRESS_AI_BOOT: { personaName: "X", engineUrl: "/e.js",
        payloadUrl: "/p" } };
    sandbox.globalThis = sandbox; sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(loaderSrc, sandbox);
    const fab = { style: {}, setAttribute() {}, removeAttribute() {} };
    const state = await sandbox.StanPressAILoader.activate(
      fab, { head: { appendChild() {} }, querySelector: () => null },
      async () => ({ ok: false, status: 403 }));
    expect(state).toBe("error");
    expect(fab.disabled).toBe(false);
    expect(fab.textContent).toContain("retry");
  });
});

describe("additions toggles plumbing", () => {
  const keys = ["failure_curriculum", "self_consistency",
    "citation_verifier", "golden_regression", "red_team",
    "proof_checker", "provenance_manifest", "diagnostics",
    "multilingual", "accessibility"];
  it("PHP defaults/sanitize/config/profile/UI carry all 10", () => {
    for (const k of keys) {
      const occurrences = php.split(`${k}_enabled`).length - 1;
      expect(occurrences, k).toBeGreaterThanOrEqual(5);
    }
  });
  it("verify fallback label carries unverified-sandbox", () => {
    const verify = readFileSync(join(root,
      "wordpress/plugins/stanpress-ai/assets/stanpress-ai-verify.js"),
      "utf8");
    expect(verify).toContain("verificationLabel: verified");
    expect(verify).toContain("verified (unverified-sandbox)");
    expect(verify).toContain("sandboxSecurityBoundary: ctx.sandbox === 'worker'");
  });
});
