// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildImportPhp, buildPageImports, mapExportsToDraft } from "../wpSiteSync";

const files = [
  { path: "public/about/index.html", content: "<!DOCTYPE html><html><head><title>About</title></head><body class=\"page\"><h1>About</h1><p>Old</p></body></html>" },
  { path: "public/index.html", content: "<!DOCTYPE html><html><head><title>Home</title><meta property=\"og:title\" content=\"Home\"></head><body class=\"home\"><h1>Home</h1></body></html>" },
  { path: "public/style.css", content: "body{}" },
  { path: "public/img.png", content: "", base64: "AA==" },
];

describe("whole-site WP sync", () => {
  it("imports every HTML page, homepage first, no assets", () => {
    const pages = buildPageImports(files);
    expect(pages.map((p) => p.path)).toEqual(["public/index.html", "public/about/index.html"]);
    expect(pages[0]!.blocks).toContain("wp:heading");
  });
  it("import PHP upserts by _stanpress_path and prunes stale", () => {
    const php = buildImportPhp(buildPageImports(files), "Site");
    expect(php).toContain("_stanpress_path");
    expect(php).toContain("wp_delete_post");
    expect(php).not.toContain("public/index.html"); // payload is base64
  });
  it("unedited WP pages produce no draft change; edited preserve shell", () => {
    const pages = buildPageImports(files);
    const unedited = pages.map((p) => ({ ...p, baseline: p.blocks }));
    expect(mapExportsToDraft(unedited, files)).toEqual({});
    const edited = unedited.map((p) => p.path.includes("about")
      ? { ...p, blocks: p.blocks.replace("Old", "New") } : p);
    const changes = mapExportsToDraft(edited, files);
    expect(Object.keys(changes)).toEqual(["public/about/index.html"]);
    expect(changes["public/about/index.html"]).toContain("New");
    expect(changes["public/about/index.html"]).toContain('class="page"');
  });
  it("Editor tab has no host file selector or per-page tabs", () => {
    const editor = readFileSync(join(process.cwd(), "src/components/EditorScreen.tsx"), "utf8");
    for (const banned of ["Filter files", "page-list", "Visual editor", "Code (HTML)", "Blocks (advanced)", "onSelectPath", "Import into draft"])
      expect(editor).not.toContain(banned);
    expect(editor).toContain("Review &amp; publish");
    expect(editor).toContain("syncToDraft");
  });
});
