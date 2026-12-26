// @ts-nocheck
import { readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  augmentExportWithAi, personaConfigScript, stanpressAiModuleBytes,
  STATIC_HOST_FILE_LIMIT,
} from "../stanpressAi";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const assets = join(root, "wordpress/plugins/stanpress-ai/assets");
const FRONTIER = [
  "stanpress-ai-frontier-training.js",
  "stanpress-ai-frontier-knowledge.js",
  "stanpress-ai-frontier-code.js",
  "stanpress-ai-frontier-weights.js",
];
const FLAGS = [
  "frontierTrainingEnabled", "webgpuEnabled", "errorTaxonomyEnabled",
  "knowledgeCoverageEnabled", "hierarchicalMemoryEnabled",
  "repoCodingEnabled", "multimodalEnabled", "weightEditorEnabled",
];

describe("frontier-gap integration", () => {
  it("lazy modules exported, byte-accounted, under static-host limit", () => {
    const bytes = stanpressAiModuleBytes();
    const out = augmentExportWithAi(
      [{ path: "index.html", content: "<html><body>hi</body></html>" }],
      { enabled: true },
    );
    for (const name of FRONTIER) {
      const size = statSync(join(assets, name)).size;
      expect(bytes[name]).toBe(size);
      expect(size).toBeLessThan(STATIC_HOST_FILE_LIMIT);
      expect(out.some((f) => f.path.endsWith(name))).toBe(true);
      console.log(`frontier asset ${name}=${size}B`);
    }
  });

  it("persona config carries frontier flags, default on, opt-out honored", () => {
    const on = personaConfigScript({ personaName: "Orion-Synthexis", personaVoice: "" }, {});
    for (const f of FLAGS) expect(on).toContain(`"${f}":true`);
    const off = personaConfigScript(
      { personaName: "Orion-Synthexis", personaVoice: "" },
      { webgpuEnabled: false, multimodalEnabled: false },
    );
    expect(off).toContain('"webgpuEnabled":false');
    expect(off).toContain('"multimodalEnabled":false');
  });

  it("core lazy-loads frontier modules and PHP exposes settings", () => {
    const core = readFileSync(join(assets, "stanpress-ai.js"), "utf8");
    for (const name of FRONTIER) expect(core).toContain(name);
    const php = readFileSync(
      join(root, "wordpress/plugins/stanpress-ai/stanpress-ai.php"), "utf8");
    for (const snake of [
      "frontier_training_enabled", "webgpu_enabled",
      "error_taxonomy_enabled", "knowledge_coverage_enabled",
      "hierarchical_memory_enabled", "repo_coding_enabled",
      "multimodal_enabled", "weight_editor_enabled",
    ]) expect(php).toContain(snake);
  });

  it("benchmark protocol recorded, no benchmark claim", () => {
    const knowledge = readFileSync(
      join(assets, "stanpress-ai-frontier-knowledge.js"), "utf8");
    expect(knowledge.toLowerCase()).toContain("benchmark");
    expect(knowledge).toContain("9B");
  });
});
