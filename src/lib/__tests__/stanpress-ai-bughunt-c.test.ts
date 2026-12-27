// Bug-hunt batch C regressions: toggles that could never turn off,
// stale re-publish footprint, host-mirror drops, coercion, lazy
// loading, REST permissions, honest escalation text, disclosures.
// PHP has no binary in this environment: PHP fixes are asserted by
// careful source reading here, not executed. GPLv2+.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  augmentExportWithAi, coerceAiBool, injectWidget, isGeneratedAiChatPage,
  personaConfigScript, sanitizeEscalationUrl, stripAiFootprint,
  stripWidgetInjection,
} from "../stanpressAi";
import {
  buildRestoreSettingsPhp, emptyProfile, parseProfile,
  sanitizeOrionSettings, serializeProfile,
} from "../siteSettings";
// @ts-expect-error plain .mjs packaging script
import { checkVersionConsistency, PLUGIN_ASSETS, pluginFiles } from "../../../scripts/package-plugin.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const php = read("wordpress/plugins/stanpress-ai/stanpress-ai.php");
const editorJs = read("wordpress/plugins/stanpress-ai/assets/editor.js");
const editorScreen = read("src/components/EditorScreen.tsx");
const libAdapter = read("src/components/libAdapter.ts");
const app = read("src/App.tsx");

const site = [
  { path: "index.html", content: "<html><body><h1>Home</h1><p>Hello world, this is the home page.</p></body></html>" },
  { path: "docs/guide.html", content: "<html><body><p>Guide text here for visitors.</p></body></html>" },
];
const paths = (files: Array<{ path: string }>) => files.map((f) => f.path);
const byPath = (files: Array<{ path: string; content?: string }>) =>
  new Map(files.map((f) => [f.path, f.content ?? ""]));

describe("C1 feature toggles can turn off in Plugins UI", () => {
  it("every checkbox posts a hidden 0 fallback before it", () => {
    const checkboxes = php.match(/type="checkbox" name="<\?php echo esc_attr\( self::OPTION \); \?>\[([a-z_]+)\]"/g) ?? [];
    const hiddens = php.match(/type="hidden" name="<\?php echo esc_attr\( self::OPTION \); \?>\[([a-z_]+)\]" value="0"/g) ?? [];
    expect(checkboxes.length).toBe(34);
    expect(hiddens.length).toBe(checkboxes.length);
    for (const key of ["chimera_enabled", "frontier_training_enabled", "multimodal_enabled", "code_verify_enabled", "enabled"]) {
      expect(php).toContain(`[${key}]" value="0"><input type="checkbox"`);
    }
  });
  it("sanitize respects explicit 0/'false' instead of !isset||!empty", () => {
    expect(php).not.toContain("! isset( $input[");
    expect(php).toContain("array_key_exists( $key, $input )");
    expect(php).toContain("self::coerce_bool( $input[ $key ], true )");
  });
});

describe("C2 re-publish stale footprint", () => {
  const published = augmentExportWithAi(site, { enabled: true, siteName: "S" });
  it("injectWidget updates inline config in place on re-publish", () => {
    const once = injectWidget(site[0]!.content, "index.html", { personaName: "Ada" });
    const twice = injectWidget(once, "index.html", { personaName: "Grace" });
    expect(twice).toContain('"personaName":"Grace"');
    expect(twice).not.toContain('"personaName":"Ada"');
    expect(twice.match(/data-stanpress-ai-widget-loader/g)).toHaveLength(1);
    expect(injectWidget(twice, "index.html", { personaName: "Grace" })).toBe(twice);
  });
  it("mere text/comment mention is not an injection", () => {
    const mention = "<body><!-- stanpress-ai/stanpress-ai.js --><p>see stanpress-ai/stanpress-ai.js</p></body>";
    const out = injectWidget(mention, "index.html");
    expect(out).toContain("data-stanpress-ai-widget-loader");
    expect(stripWidgetInjection(mention)).toBe(mention);
  });
  it("disabled removes ai-chat.html, stanpress-ai/*, and injections", () => {
    const out = augmentExportWithAi(published, { enabled: false });
    // .nojekyll is a generic GitHub Pages file, kept on purpose.
    expect(paths(out)).toEqual([".nojekyll", "docs/guide.html", "index.html"]);
    expect(byPath(out).get("index.html")).not.toContain("stanpress-ai");
    expect(byPath(out).get("index.html")).toContain("Hello world");
  });
  it("chatPage off removes generated chat page; widget off removes injections", () => {
    const noChat = augmentExportWithAi(published, { enabled: true, chatPage: false });
    expect(paths(noChat)).not.toContain("ai-chat.html");
    expect(byPath(noChat).get("index.html")).toContain("data-stanpress-ai-widget");
    const noWidget = augmentExportWithAi(published, { enabled: true, widget: false });
    expect(paths(noWidget)).toContain("ai-chat.html");
    expect(byPath(noWidget).get("index.html")).not.toContain("stanpress-ai");
  });
  it("aiPushFiles plans deletions and atomicPush passes them through", () => {
    expect(libAdapter).toContain("deleted: true");
    expect(libAdapter).toContain("f.path.startsWith('stanpress-ai/')");
    expect(libAdapter).toContain("deleted: (f as Any).deleted === true");
    expect(app).toContain("byPath.delete(file.path)");
  });
  it("user's own ai-chat.html is never overwritten or deleted", () => {
    const user = [{ path: "ai-chat.html", content: "<html><body>My own chat page</body></html>" }, ...site];
    const on = augmentExportWithAi(user, { enabled: true });
    expect(byPath(on).get("ai-chat.html")).toContain("My own chat page");
    const off = augmentExportWithAi(user, { enabled: false });
    expect(byPath(off).get("ai-chat.html")).toContain("My own chat page");
    expect(isGeneratedAiChatPage(byPath(published).get("ai-chat.html")!)).toBe(true);
  });
});

describe("C3/C4/C9 host mirror carries every toggle + site_name, re-read at publish", () => {
  it("EditorScreen sync maps the frontier seven and site_name", () => {
    for (const snake of ["frontier_training_enabled", "webgpu_enabled", "error_taxonomy_enabled",
      "knowledge_coverage_enabled", "hierarchical_memory_enabled", "repo_coding_enabled",
      "multimodal_enabled", "site_name"]) {
      expect(editorScreen).toContain(`st.${snake}`);
    }
    for (const camel of ["frontierTrainingEnabled", "webgpuEnabled", "errorTaxonomyEnabled",
      "knowledgeCoverageEnabled", "hierarchicalMemoryEnabled", "repoCodingEnabled",
      "multimodalEnabled", "siteName"]) {
      expect(read("src/components/model.ts")).toContain(camel);
      expect(read("src/lib/types.ts")).toContain(camel);
      expect(libAdapter).toContain(camel);
    }
  });
  it("syncThen re-reads AI settings at publish/export time", () => {
    const sync = editorScreen.slice(editorScreen.indexOf("async function syncThen"));
    expect(sync).toContain("readAiSettings");
    expect(sync).toContain("action(freshAi)");
  });
  it("site_name reaches the static export (Plugins value wins)", () => {
    expect(app).toContain("ai?.siteName || activeSite?.name");
    const out = augmentExportWithAi(site, { enabled: true, siteName: "Plugins Name" });
    expect(byPath(out).get("ai-chat.html")).toContain("Plugins Name");
    expect(JSON.parse(byPath(out).get("stanpress-ai/knowledge.json")!).siteName)
      .toBe("Plugins Name");
  });
});

describe("C5 coercion across layers", () => {
  it("'false'/'0'/0 are OFF in TS config and export", () => {
    expect(coerceAiBool("false", true)).toBe(false);
    expect(coerceAiBool("0", true)).toBe(false);
    expect(coerceAiBool(0, true)).toBe(false);
    const script = personaConfigScript(
      { personaName: "Ada", personaVoice: "" },
      { chimeraEnabled: "false", webgpuEnabled: 0, escalationEnabled: "false" } as never);
    expect(script).toContain('"chimeraEnabled":false');
    expect(script).toContain('"webgpuEnabled":false');
    expect(script).toContain('"escalationEnabled":false');
    const out = augmentExportWithAi(site, { enabled: "false" } as never);
    expect(paths(out)).not.toContain("ai-chat.html");
  });
  it("personaConfigScript NaN/float numerics clamp to defaults/ints", () => {
    const script = personaConfigScript(
      { personaName: "Ada", personaVoice: "" },
      { weightEditorMaxEvaluations: NaN, weightEditorMaxMs: 1234.9, weightEditorMaxDelta: Infinity } as never);
    expect(script).toContain('"weightEditorMaxEvaluations":240');
    expect(script).toContain('"weightEditorMaxMs":1234');
    expect(script).toContain('"weightEditorMaxDelta":1');
  });
  it("restored AI settings are validated/coerced, unknown keys dropped", () => {
    const clean = sanitizeOrionSettings({
      enabled: "false", chimera_enabled: "0", weight_editor_max_ms: [1, 2],
      weight_editor_max_delta: "0.5", site_name: "x".repeat(300),
      escalation_url: "javascript:alert(1)", evil_option: "x",
      soul_md: "y".repeat(30000),
    });
    expect(clean.enabled).toBe(false);
    expect(clean.chimera_enabled).toBe(false);
    expect(clean.weight_editor_max_ms).toBe(8000);
    expect(clean.weight_editor_max_delta).toBe(0.5);
    expect((clean.site_name as string).length).toBe(200);
    expect(clean.escalation_url).toBe("");
    expect(clean.evil_option).toBeUndefined();
    expect((clean.soul_md as string).length).toBe(20000);
  });
  it("restore PHP allowlists plugin options and sanitizes AI settings", () => {
    const profile = emptyProfile("captured");
    profile.plugins.options = { default_role: "administrator", admin_email: "a@b.c", users_can_register: 1 };
    const restorePhp = buildRestoreSettingsPhp(profile);
    expect(restorePhp).toContain("$installed_prefixes");
    expect(restorePhp).toContain("'default_role'");
    expect(restorePhp).toContain("$sp_ai_bool");
    expect(restorePhp).toContain("is_numeric($raw_ai[$k])");
    // Sensitive options never even enter the committed profile.
    const serialized = serializeProfile(profile);
    expect(serialized).not.toContain("default_role");
    expect(serialized).not.toContain("admin_email");
  });
  it("PHP numeric guards use is_numeric (no array TypeError)", () => {
    expect(php).toContain("is_numeric( $value ) ? (float) $value");
    expect(php).not.toContain("intval( $input[");
    expect(php).not.toContain("floatval( $input[");
  });
});

describe("C6 lazy loading and module gating", () => {
  it("widget defers engine+knowledge to first click (no eager script)", () => {
    const out = injectWidget(site[0]!.content, "index.html");
    expect(out).toContain("data-stanpress-ai-widget-loader");
    expect(out).toContain('type="text/plain" data-stanpress-ai-engine');
    expect(out).not.toMatch(/<script src="stanpress-ai\/stanpress-ai\.js" defer>/);
    expect(out).toContain('addEventListener("click"');
  });
  it("disabled-feature modules are not exported; stale copies removed", () => {
    const out = augmentExportWithAi(site, {
      enabled: true, frontierTrainingEnabled: false, multimodalEnabled: false,
      repoCodingEnabled: false, reasoningPreset: "off",
      weightEditorEnabled: false, chimeraWeightEditorEnabled: false,
    });
    for (const gone of ["stanpress-ai-frontier-training.js", "stanpress-ai-frontier-code.js",
      "stanpress-ai-ml.js", "stanpress-ai-reasoning.js", "stanpress-ai-frontier-weights.js"]) {
      expect(paths(out)).not.toContain(`stanpress-ai/${gone}`);
    }
    const republished = augmentExportWithAi(
      augmentExportWithAi(site, { enabled: true }),
      { enabled: true, frontierTrainingEnabled: false });
    expect(paths(republished)).not.toContain("stanpress-ai/stanpress-ai-frontier-training.js");
  });
  it("chatPage and widget both off writes no modules at all", () => {
    const out = augmentExportWithAi(site, { enabled: true, chatPage: false, widget: false });
    expect(paths(out).filter((p) => p.startsWith("stanpress-ai/"))).toEqual([]);
    expect(paths(out)).not.toContain("ai-chat.html");
  });
  it("PHP knowledge index is transient-cached and inlined once", () => {
    expect(php).toContain("get_transient( 'stanpress_ai_index_v1' )");
    expect(php).toContain("set_transient( 'stanpress_ai_index_v1', $index, 300 )");
    expect(php).toContain("static $inlined = false;");
    expect(php.match(/self::inline_knowledge\(/g)).toHaveLength(2); // shortcode+editor; widget defers via loader
  });
});

describe("C7/C8 site_profile and REST", () => {
  it("site_profile active reflects enabled, carries toggles + site_name", () => {
    const profile = php.slice(php.indexOf("function site_profile"));
    expect(profile).toContain("'active'        => $active");
    expect(profile).toContain("$active  = ! empty( $s['enabled'] );");
    for (const key of ["frontier_training_enabled", "webgpu_enabled", "multimodal_enabled", "site_name"]) {
      expect(profile).toContain(`'${key}'`);
    }
    expect(profile).toContain("$active ? $s['memory_md'] : ''");
  });
  it("REST status needs manage_options, knowledge edit_pages, both respect enabled", () => {
    const rest = php.slice(php.indexOf("function register_rest"), php.indexOf("function site_profile"));
    expect(rest).toContain("current_user_can( 'manage_options' )");
    expect(rest).toContain("current_user_can( 'edit_pages' )");
    expect(rest).not.toContain("edit_posts' )");
    expect(rest).toContain("stanpress_ai_disabled");
    expect(rest).toContain("'active'  => false");
  });
  it("stale profile after deactivation deactivates on restore", () => {
    const profile = emptyProfile("captured");
    profile.orionSynthexis = { pluginActive: false, settings: { enabled: true } };
    expect(buildRestoreSettingsPhp(profile)).toContain("deactivate_plugins($file, true)");
  });
});

describe("C10 escalation honesty and URL validation", () => {
  it("Plugins text does not claim the question leaves the browser", () => {
    expect(php).not.toContain("would leave their browser");
    expect(php).toContain("no network call is currently made");
    expect(php).toContain("never leave their browser for escalation");
  });
  it("javascript: escalation URLs are rejected on export", () => {
    expect(sanitizeEscalationUrl("javascript:alert(1)")).toBe("");
    expect(sanitizeEscalationUrl("data:text/html,x")).toBe("");
    expect(sanitizeEscalationUrl("https://user:pass@example.com/hook"))
      .toBe("https://example.com/hook");
    const script = personaConfigScript(
      { personaName: "Ada", personaVoice: "" },
      { escalationEnabled: true, escalationUrl: "javascript:alert(1)" });
    expect(script).toContain('"escalationUrl":""');
  });
});

describe("C11 disclosures in Gutenberg sidebar and host mirror", () => {
  it("editor.js carries both fixed disclosures", () => {
    expect(editorJs).toContain("is an Educational AI Technology");
    expect(editorJs).toContain("never harvests them to improve");
    expect(editorJs).toContain("stanpress-ai-privacy-disclosure");
  });
  it("host Editor mirror carries both fixed disclosures", () => {
    expect(editorScreen).toContain("is an Educational AI Technology developed by");
    expect(editorScreen).toContain("never harvests them to");
  });
});

describe("low-severity batch", () => {
  it("package-plugin ships only the known 20-asset allowlist", () => {
    expect(PLUGIN_ASSETS).toHaveLength(20);
    const names = pluginFiles().map(([, dest]: [string, string]) => dest);
    const assets = names.filter((n: string) => n.includes("/assets/"));
    expect(assets).toHaveLength(20);
    expect(read("scripts/package-plugin.mjs")).toContain("unknown plugin asset");
  });
  it("version consistency check catches header/constant/readme drift", () => {
    const readme = read("wordpress/plugins/stanpress-ai/readme.txt");
    expect(checkVersionConsistency(php, readme)).toBe("0.6.10");
    expect(() => checkVersionConsistency(php, readme.replace("Stable tag: 0.6.10", "Stable tag: 9.9.9")))
      .toThrow(/version mismatch/);
  });
  it("assemble markers cover all 20 assets", () => {
    const assemble = read("wordpress/scripts/assemble.mjs");
    for (const name of PLUGIN_ASSETS) {
      expect(assemble).toContain(`wp-content/plugins/stanpress-ai/assets/${name}`);
    }
  });
  it("PHP site_name and knowledge/identity file size caps", () => {
    expect(php).toContain("$site  = $cap( $site, 200 );");
    expect(php).toContain("file_get_contents( $path, false, null, 0, 65536 )");
    expect(php).toContain("file_get_contents( $path, false, null, 0, 262144 )");
  });
  it("sortDeep keeps explicit empty strings so clears round-trip", () => {
    const profile = emptyProfile("captured");
    profile.site.tagline = "";
    profile.orionSynthexis = {
      pluginActive: true,
      settings: { enabled: true, persona_voice: "", memory_md: "facts" },
    };
    const serialized = serializeProfile(profile);
    expect(serialized).toContain('"tagline": ""');
    expect(serialized).toContain('"persona_voice": ""');
    expect(parseProfile(serialized)!.site.tagline).toBe("");
  });
  it("committed profile scrubs identity/escalation while AI disabled", () => {
    const profile = emptyProfile("captured");
    profile.orionSynthexis = {
      pluginActive: true,
      settings: {
        enabled: false, memory_md: "private facts", soul_md: "soul",
        escalation_url: "https://example.com/hook?token=abc",
      },
    };
    const serialized = serializeProfile(profile);
    expect(serialized).not.toContain("private facts");
    expect(serialized).not.toContain("escalation_url");
    // While enabled they are already public in the export and kept
    // for restore; secret query params are still stripped.
    profile.orionSynthexis.settings.enabled = true;
    const enabledSerialized = serializeProfile(profile);
    expect(enabledSerialized).toContain("private facts");
    expect(enabledSerialized).not.toContain("token=abc");
  });
  it("stripAiFootprint is a no-op (same reference) with no footprint", () => {
    expect(stripAiFootprint(site)).toBe(site);
    expect(augmentExportWithAi(site, { enabled: false })).toBe(site);
  });
});
