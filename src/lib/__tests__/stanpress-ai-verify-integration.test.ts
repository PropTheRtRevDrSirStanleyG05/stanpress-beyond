// @ts-nocheck — indexes into untyped JS module results
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import {
  augmentExportWithAi, personaConfigScript, stanpressAiModuleBytes,
  STATIC_HOST_FILE_LIMIT,
} from "../stanpressAi";
import { buildRestoreSettingsPhp, emptyProfile, sanitizeOrionSettings } from "../siteSettings";
// @ts-expect-error plain .mjs packaging script
import { PLUGIN_ASSETS, pluginFiles } from "../../../scripts/package-plugin.mjs";

// Phase-2 code-verification integration: settings plumbing through
// PHP/export/host mirror/restore, lazy export gating (both toggles),
// packaging (20 assets), and Brain/MlBrain code-answer wiring with
// fail-closed labels (Titans trace only on oracle-backed 'verified').
const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const php = read("wordpress/plugins/stanpress-ai/stanpress-ai.php");
const core = read("wordpress/plugins/stanpress-ai/assets/stanpress-ai.js");
const VERIFY = ["stanpress-ai-verify.js", "stanpress-ai-verify-langs.js"];
const site = [{ path: "index.html", content: "<html><body>hi</body></html>" }];
const paths = (files: Array<{ path: string }>) => files.map((f) => f.path);

function loadBrain(config?: Record<string, unknown>): any {
  const sandbox: Record<string, unknown> = {
    console, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    performance, WebAssembly, atob, Buffer,
    STANPRESS_AI_CONFIG: config ?? {},
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  for (const f of ["stanpress-ai.js", ...VERIFY, "stanpress-ai-ml.js"]) {
    vm.runInContext(
      readFileSync(join(root, "wordpress/plugins/stanpress-ai/assets", f), "utf8"),
      sandbox,
    );
  }
  return sandbox;
}
const JS_ANSWER = "Here:\n```js\nfunction add(a, b) { return a + b; }\n```";

describe("verify settings plumbing (full round-trip)", () => {
  it("PHP defaults/sanitize/inline/site_profile/settings UI", () => {
    expect(php).toContain("'code_verify_enabled' => true");
    expect(php).toContain("'code_verify_max_ms' => 5000");
    expect(php).toContain("'code_verify_enabled' => $feature( 'code_verify_enabled' )");
    expect(php).toContain(
      "self::coerce_number( $input['code_verify_max_ms'] ?? null, 5000, 100, 60000, true )");
    expect(php).toContain(
      "$s['code_verify_max_ms']            = self::coerce_number( $s['code_verify_max_ms'] ?? null, 5000, 100, 60000, true )");
    expect(php).toContain("$config['codeVerifyEnabled']");
    expect(php).toContain("$config['codeVerifyMaxMs']");
    expect(php).toContain("'code_verify_enabled' => ! empty( $s['code_verify_enabled'] )");
    expect(php).toContain("'code_verify_max_ms' => $s['code_verify_max_ms']");
    // Hidden-field checkbox pattern (bug hunt C): unchecked posts '0'.
    const hidden = php.indexOf('[code_verify_enabled]" value="0"');
    const box = php.indexOf('[code_verify_enabled]" value="1"');
    expect(hidden).toBeGreaterThan(-1);
    expect(box).toBeGreaterThan(hidden);
    expect(php).toContain('[code_verify_max_ms]" value=');
  });

  it("PHP registers lazy siblings gated, never enqueues them", () => {
    expect(php).toContain("function register_lazy_verify_scripts");
    expect(php).toContain("wp_register_script(\n\t\t\t'stanpress-ai-verify'");
    expect(php).toContain("'stanpress-ai-verify-langs'");
    expect(php).toContain("empty( $s['code_verification_enabled'] )");
    expect(php).toContain("empty( $s['code_verify_enabled'] )");
    expect(php).not.toMatch(/wp_enqueue_script\(\s*'stanpress-ai-verify/);
  });

  it("host mirror: EditorScreen sync, model/types, libAdapter whitelist", () => {
    const editor = read("src/components/EditorScreen.tsx");
    expect(editor).toContain(
      "codeVerifyEnabled: aiBool(st.code_verify_enabled, true)");
    expect(editor).toContain(
      "codeVerifyMaxMs: aiNum(st.code_verify_max_ms, 5000)");
    for (const f of ["src/lib/types.ts", "src/components/model.ts"]) {
      expect(read(f)).toContain(
        "codeVerifyEnabled?: boolean; codeVerifyMaxMs?: number;");
    }
    const adapter = read("src/components/libAdapter.ts");
    expect(adapter).toContain("codeVerifyEnabled: on(a.codeVerifyEnabled)");
    expect(adapter).toContain(
      "codeVerifyMaxMs: aiNum(a.codeVerifyMaxMs, 5000)");
  });

  it("export config defaults on, opt-out + budget clamp honored", () => {
    const on = personaConfigScript(
      { personaName: "Orion-Synthexis", personaVoice: "" }, {});
    expect(on).toContain('"codeVerifyEnabled":true');
    expect(on).toContain('"codeVerifyMaxMs":5000');
    const off = personaConfigScript(
      { personaName: "Orion-Synthexis", personaVoice: "" },
      { codeVerifyEnabled: false, codeVerifyMaxMs: 999999 });
    expect(off).toContain('"codeVerifyEnabled":false');
    expect(off).toContain('"codeVerifyMaxMs":60000');
    const low = personaConfigScript(
      { personaName: "Orion-Synthexis", personaVoice: "" },
      { codeVerifyMaxMs: 1 });
    expect(low).toContain('"codeVerifyMaxMs":100');
  });

  it("siteSettings restore sanitizer (TS + embedded PHP) round-trips", () => {
    expect(sanitizeOrionSettings({
      code_verify_enabled: "false", code_verify_max_ms: "2500",
    })).toEqual({ code_verify_enabled: false, code_verify_max_ms: 2500 });
    expect(sanitizeOrionSettings({
      code_verify_enabled: 1, code_verify_max_ms: 999999,
    })).toEqual({ code_verify_enabled: true, code_verify_max_ms: 60000 });
    expect(sanitizeOrionSettings({
      code_verify_max_ms: ["x"],
    })).toEqual({ code_verify_max_ms: 5000 });
    const restorePhp = buildRestoreSettingsPhp(emptyProfile("captured"));
    expect(restorePhp).toContain("'code_verify_enabled' => true");
    expect(restorePhp).toContain(
      "'code_verify_max_ms' => [5000, 100, 60000, true]");
  });
});

describe("verify lazy export gating + packaging", () => {
  it("exported only when BOTH toggles on; stale copies removed", () => {
    const both = augmentExportWithAi(site, { enabled: true });
    for (const name of VERIFY) {
      expect(paths(both)).toContain(`stanpress-ai/${name}`);
    }
    for (const opts of [
      { enabled: true, codeVerifyEnabled: false },
      { enabled: true, codeVerificationEnabled: false },
      { enabled: true, codeVerificationEnabled: false, codeVerifyEnabled: true },
    ]) {
      const out = augmentExportWithAi(both, opts);
      for (const name of VERIFY) {
        expect(paths(out)).not.toContain(`stanpress-ai/${name}`);
      }
    }
    // Never in the default payload: no script tag loads them, the
    // core engine lazy-loads them gated by both config toggles.
    const chat = both.find((f) => f.path === "ai-chat.html")!.content!;
    expect(chat).not.toContain("stanpress-ai-verify");
    expect(core).toContain("function codeVerifyConfigOn()");
    expect(core).toContain("if (codeVerifyConfigOn()) {");
    expect(core).toContain(
      "loadModule('stanpress-ai-verify.js',\n\t\t\t\t'StanPressAIVerify')");
    expect(core).toContain("StanPressAIVerifyLangs");
  });

  it("byte-accounted, under static-host limit, package has 20 assets", () => {
    const bytes = stanpressAiModuleBytes();
    for (const name of VERIFY) {
      const size = statSync(
        join(root, "wordpress/plugins/stanpress-ai/assets", name)).size;
      expect(bytes[name]).toBe(size);
      expect(size).toBeLessThan(STATIC_HOST_FILE_LIMIT);
      console.log(`verify asset ${name}=${size}B`);
    }
    expect(PLUGIN_ASSETS).toHaveLength(20);
    for (const name of VERIFY) expect(PLUGIN_ASSETS).toContain(name);
    const dests = pluginFiles().map(([, dest]: [string, string]) => dest);
    for (const name of VERIFY) {
      expect(dests).toContain(`stanpress-ai/assets/${name}`);
    }
    const assemble = read("wordpress/scripts/assemble.mjs");
    expect(assemble).toContain(
      "['wp-content/plugins/stanpress-ai/assets/stanpress-ai-verify.js', 'StanPressAIVerify']");
    expect(assemble).toContain(
      "['wp-content/plugins/stanpress-ai/assets/stanpress-ai-verify-langs.js', 'StanPressAIVerifyLangs']");
  });
});

describe("Brain/MlBrain code-answer wiring label honesty", () => {
  it("no oracle = unverified, no Titans trace; oracle = verified + trace, deduped", async () => {
    const S = loadBrain();
    const brain = new S.StanPressAI.Brain();
    expect(brain.architecture.codeVerifyEnabled).toBe(true);
    expect(brain.architecture.codeVerifyMaxMs).toBe(5000);
    const plain = await brain.verifyCodeAnswer(JS_ANSWER);
    expect(plain.label).toBe("unverified");
    expect(plain.verified).toBe(false);
    expect(plain.titansTraces).toBe(0);
    expect(plain.blocks[0].mechanisms.unit).toBe("skipped");
    const oracle = { examples: [{ args: [2, 3], expected: 5 }] };
    const verified = await brain.verifyCodeAnswer(JS_ANSWER, oracle);
    expect(verified.label).toBe("verified");
    expect(verified.verified).toBe(true);
    expect(verified.titansTraces).toBe(1);
    expect(verified.blocks[0].proofHash).toBeTruthy();
    const again = await brain.verifyCodeAnswer(JS_ANSWER, oracle);
    expect(again.label).toBe("verified");
    expect(again.titansTraces).toBe(0); // deduped by proof hash
  });

  it("static-only language caps at static-verified; adapter errors fail", async () => {
    const S = loadBrain();
    const brain = new S.StanPressAI.Brain();
    const py = await brain.verifyCodeAnswer(
      "```python\ndef add(a, b):\n    return a + b\n```");
    expect(py.label).toBe("static-verified");
    expect(py.verified).toBe(false);
    expect(py.staticVerified).toBe(true);
    expect(py.titansTraces).toBe(0);
    expect(py.blocks[0].capability.execution).toBe("static-only");
    expect(py.blocks[0].staticCheck.executed).toBe(false);
    const bad = await brain.verifyCodeAnswer(
      "```python\nresult = eval(user_input)\n```");
    expect(bad.label).toBe("failed");
    expect(bad.verified).toBe(false);
    expect(bad.titansTraces).toBe(0);
  });

  it("disabled toggle / no code block fail closed without verifying", async () => {
    const off = loadBrain({ codeVerifyEnabled: false, codeVerifyMaxMs: 1234 });
    const brain = new off.StanPressAI.Brain();
    expect(brain.architecture.codeVerifyEnabled).toBe(false);
    expect(brain.architecture.codeVerifyMaxMs).toBe(1234);
    const v = await brain.verifyCodeAnswer(JS_ANSWER,
      { examples: [{ args: [2, 3], expected: 5 }] });
    expect(v.label).toBe("unverified");
    expect(v.enabled).toBe(false);
    expect(v.titansTraces).toBe(0);
    const none = await brain.verifyCodeAnswer("plain prose, no code");
    expect(none.label).toBe("no-code");
    expect(none.blocks).toHaveLength(0);
  });

  it("MlBrain finalize path attaches label/proof to attribution + proof trace", async () => {
    const S = loadBrain();
    const ml = new S.StanPressAIML.MlBrain();
    const result = await ml.finalizeAnswerAsync(
      "write add", JS_ANSWER, "code", 0.9,
      { codeVerify: { examples: [{ args: [2, 3], expected: 5 }] } });
    expect(result.codeVerifyLabel).toBe("verified");
    expect(result.attribution).toContain("code-verify label=verified");
    expect(result.attribution).toContain("titans-traces=1");
    const withProof = S.StanPressAI.attachCodeVerification(
      { text: JS_ANSWER, attribution: "x", proofTrace: { traceHash: "h" },
        proofStatus: "proof trace=h" },
      result.codeVerification);
    expect(withProof.proofTrace.codeVerification.label).toBe("verified");
    expect(withProof.proofTrace.codeVerification.blocks[0].proofHash)
      .toBeTruthy();
    expect(withProof.proofStatus).toContain("code-verify label=verified");
    // Sync finalize stays honest: no verification claim attached.
    const sync = ml.finalizeAnswer("write add", JS_ANSWER, "code", 0.9);
    expect(sync.codeVerifyLabel).toBeUndefined();
    expect(sync.attribution).not.toContain("code-verify");
  });
});
