// @vitest-environment jsdom
// Compatibility regression: shape of PropTheRtRevDrSirStanleyG05/stanbeyond
// (private, public/ Blocksy static export, wrangler.jsonc, 10k+ files).
// Read-only test fixture — nothing here touches that repo.
import { describe, expect, it } from "vitest";
import { zipSync } from "fflate";
import { detectSiteProfile, buildDiff, gitBlobSha } from "../github";
import { htmlToBlocks, reconstructEditedPage } from "../transform";
import { importZipEntries } from "../localSite";

const PAGE = `<!DOCTYPE html>
<html lang="en-US" data-wp-dark-mode-active="true" prefix="og: https://ogp.me/ns#">
<head><meta charset="utf-8"><title>The Stanley Garland Citizen</title>
<link rel="dns-prefetch" href="//secure.gravatar.com">
<link rel="stylesheet" href="/wp-content/themes/blocksy/static/bundle/main.min.css">
<meta property="og:title" content="Home"></head>
<body class="home blog wp-theme-blocksy" data-header="type-1">
<header class="ct-header"><nav><a href="/about-me/">About</a></nav></header>
<main><h1>Welcome</h1><p>Hello <a href="https://archive.org/details/x">hotlink</a></p>
<img src="/wp-content/uploads/2025/01/a.jpg" srcset="/wp-content/uploads/2025/01/a.jpg 1x"></main>
<script src="/wp-content/themes/blocksy/static/bundle/main.min.js"></script>
</body></html>`;

function fixtureTree() {
  const paths = [
    "public/index.html", "public/about-me/index.html", "public/404.html",
    "public/wrangler.jsonc",
    "public/wp-content/themes/blocksy/style.css",
    "public/wp-content/themes/blocksy/static/bundle/main.min.css",
    "public/wp-content/uploads/2025/01/a.jpg",
    "public/wp-includes/js/dist/components.js",
    "public/feed/index.html", "public/main-sitemap.xsl",
  ];
  return paths.map((path) => ({ path, type: "blob" as const, sha: gitBlobSha(path), size: 10 }));
}

describe("stanbeyond compatibility", () => {
  it("detects public/ WordPress static export + Blocksy + wrangler", () => {
    const d = detectSiteProfile(fixtureTree());
    expect(d.root).toBe("public");
    expect(d.kind).toBe("wordpress-static-export");
    expect(d.theme).toBe("blocksy");
    expect(d.hasWrangler).toBe(true);
    expect(d.htmlPages).toBe(4);
  });

  it("edited page reconstruction preserves head, assets, attrs, URLs", () => {
    const imp = htmlToBlocks(PAGE);
    const edited = imp.blocks.replace("Welcome", "Welcome home");
    const out = reconstructEditedPage(PAGE, edited);
    expect(out).toContain("Welcome home");
    expect(out).toContain('data-wp-dark-mode-active="true"');
    expect(out).toContain('class="home blog wp-theme-blocksy"');
    expect(out).toContain('data-header="type-1"');
    expect(out).toContain("//secure.gravatar.com");
    expect(out).toContain("main.min.css");
    expect(out).toContain("main.min.js");
    expect(out).toContain("https://archive.org/details/x");
    expect(out).toContain('property="og:title"');
    expect(out.startsWith("<!DOCTYPE html>")).toBe(true);
  });

  it("publish diff empty when unedited; binaries tree-only never deleted", () => {
    const remote = fixtureTree();
    const local = remote
      .filter((t) => /\.(html?|css|jsonc)$/.test(t.path))
      .map((t) => ({ path: t.path, content: t.path }));
    // local content hashes won't match fixture shas (sha of path) — use
    // content=path so gitBlobSha(content) equals fixture sha by construction
    const diff = buildDiff(local, remote);
    expect(diff.every((d) => d.status === "unchanged")).toBe(true);
    expect(diff.some((d) => d.status === "deleted")).toBe(false);
  });

  it("zipball selective extraction strips wrapper, skips binaries", () => {
    const zip = zipSync({
      "owner-repo-abc/public/index.html": new TextEncoder().encode(PAGE),
      "owner-repo-abc/public/wrangler.jsonc": new TextEncoder().encode("{}"),
      "owner-repo-abc/public/wp-content/uploads/a.jpg": new Uint8Array([1, 2, 3]),
    });
    const wanted = new Map([
      ["public/index.html", { sha: "s1" }],
      ["public/wrangler.jsonc", { sha: "s2" }],
    ]);
    const got = importZipEntries(zip, wanted);
    expect(got.map((g) => g.path)).toEqual(["public/index.html", "public/wrangler.jsonc"]);
    expect(got[0]!.content).toContain("Stanley Garland Citizen");
    expect(got[0]!.sha).toBe("s1");
  });
});
