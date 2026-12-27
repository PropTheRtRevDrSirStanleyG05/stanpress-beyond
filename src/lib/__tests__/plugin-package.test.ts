import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs packaging script
import { buildZip, crc32, packagePlugin, pluginVersion } from "../../../scripts/package-plugin.mjs";

const pluginDir = join(process.cwd(), "wordpress/plugins/stanpress-ai");
const php = readFileSync(join(pluginDir, "stanpress-ai.php"), "utf8");
const readme = readFileSync(join(pluginDir, "readme.txt"), "utf8");
const uninstall = readFileSync(join(pluginDir, "uninstall.php"), "utf8");

describe("standalone WordPress plugin package", () => {
  it("header is WP.org-style, honest versions, both disclosures", () => {
    expect(php).toContain("Plugin Name:       Orion-Synthexis by STANBEYOND");
    expect(php).toContain("License:           GPL-2.0-or-later");
    expect(php).toContain("Requires at least: 6.3");
    expect(php).toContain("Tested up to:      7.2");
    expect(php).toContain("Requires PHP:      7.4");
    expect(php).toContain("Educational AI Technology developed by");
    expect(php).toContain("never harvests them to improve this AI");
    expect(pluginVersion(php)).toBe("0.6.12");
  });

  it("no StanPress-core dependency; graceful standalone paths", () => {
    // Only host coupling is a filter that is a no-op without StanPress.
    expect(php).toContain("add_filter( 'stanpress_site_profile'");
    expect(php).not.toMatch(/StanPress_(Core|Host|Export)::/);
    expect(php).toContain("register_activation_hook");
    expect(php).toContain("get_permalink( $post )"); // standard-WP citation URLs
    expect(php).toContain("'harness' => ''"); // [stanpress_ai_chat harness="yes"]
    expect(php).toContain("data-stanpress-ai-harness");
    expect(uninstall).toContain("WP_UNINSTALL_PLUGIN");
    expect(uninstall).toContain("delete_option( 'stanpress_ai_settings' )");
  });

  it("readme.txt carries disclosures and standalone install", () => {
    expect(readme).toContain("=== Orion-Synthexis by STANBEYOND ===");
    expect(readme).toContain("Stable tag: 0.6.12");
    expect(readme).toContain("Educational AI Technology developed by");
    expect(readme).toContain("never harvests them to improve this AI");
    expect(readme).toContain("no StanPress");
  });

  it("zip is deterministic, slug-rooted, plugin files only", () => {
    const a = packagePlugin(mkdtempSync(join(tmpdir(), "spai-a-")));
    const b = packagePlugin(mkdtempSync(join(tmpdir(), "spai-b-")));
    expect(a.outPath.endsWith("Orion-Synthexis_0.6.12_wordpress.zip")).toBe(true);
    expect(a.sha256).toBe(b.sha256);
    const names = a.entries.map((e: { name: string }) => e.name);
    expect(names.every((n: string) => n.startsWith("stanpress-ai/"))).toBe(true);
    expect(names).toContain("stanpress-ai/stanpress-ai.php");
    expect(names).toContain("stanpress-ai/uninstall.php");
    expect(names).toContain("stanpress-ai/readme.txt");
    expect(names).toContain("stanpress-ai/LICENSE");
    expect(names).toContain("stanpress-ai/assets/stanpress-ai-harness.js");
    // Phase-2 verify + additions + widget loader ship (20 assets).
    expect(names).toContain("stanpress-ai/assets/stanpress-ai-verify.js");
    expect(names).toContain("stanpress-ai/assets/stanpress-ai-verify-langs.js");
    expect(names).toContain("stanpress-ai/assets/stanpress-ai-additions.js");
    expect(names).toContain("stanpress-ai/assets/stanpress-ai-loader.js");
    expect(names.filter((n: string) => n.startsWith("stanpress-ai/assets/"))).toHaveLength(20);
    expect(names.some((n: string) => /qa|test|scripts|\.mjs/.test(n))).toBe(false);
    // Central directory is parseable and CRC helper is correct.
    const zip = readFileSync(a.outPath);
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
    expect(buildZip([["x.txt", Buffer.from("hi")]]).length).toBeGreaterThan(50);
  });
});

describe("Plugins-screen source of truth (Stanley 2026-12-20)", () => {
  it("settings live under Plugins with action link + master toggle", () => {
    expect(php).toContain("add_plugins_page(");
    expect(php).not.toContain("add_options_page(");
    expect(php).toContain("plugin_action_links_' . plugin_basename( __FILE__ )");
    expect(php).toContain("plugins.php?page=stanpress-ai");
    expect(php).toContain("'enabled'   => true");
    expect(php).toContain("[enabled]\" value=\"1\"");
    expect(php).toContain("manage_options");
    expect(php).toContain("settings_fields( 'stanpress_ai' )"); // nonce
    for (const f of ["chat_page", "widget", "editor", "persona_name", "persona_voice"])
      expect(php).toContain(`[${f}]`);
    expect(php).toContain("[<?php echo esc_attr( $key ); ?>_md]"); // SOUL/MEMORY/PERSONALITY
  });
  it("host Editor is a read-only mirror synced from WP options", () => {
    const editor = readFileSync(join(process.cwd(), "src/components/EditorScreen.tsx"), "utf8");
    const adapter = readFileSync(join(process.cwd(), "src/components/libAdapter.ts"), "utf8");
    expect(editor).toContain("WordPress Admin → Plugins → Orion-Synthexis");
    expect(editor).not.toContain("onToggleStanpressAi");
    expect(editor).not.toContain("onStanpressAiIdentity");
    expect(adapter).toContain("stanpress_ai_settings");
    expect(adapter).toContain("is_plugin_active('stanpress-ai/stanpress-ai.php')");
  });
});
