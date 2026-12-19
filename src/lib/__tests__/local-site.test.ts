import { describe, expect, it } from "vitest";
import { unzipSync, zipSync } from "fflate";
import {
  blankLocalSiteFiles,
  exportFiles,
  exportZip,
  fileBytes,
  importEntries,
  importZip,
  sanitizeSitePath,
} from "../localSite";

const enc = (s: string) => new TextEncoder().encode(s);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1, 2, 3, 255, 254]);
const FONT = new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0, 9, 8, 7, 6, 5]);

function fixtureZip(): Uint8Array {
  return zipSync({
    "mysite/index.html":
      enc('<!DOCTYPE html>\n<html lang="en"><head><title>Home</title><link rel="stylesheet" href="wp-content/themes/demo/style.css"><style>.hero{color:red}</style></head><body><header class="site-head"><nav>Menu</nav></header><h1>Hello</h1><script>console.log("hi")</script></body></html>\n'),
    "mysite/style.css": enc("body{margin:0}\n"),
    "mysite/app.js": enc("export const x = 1;\n"),
    "mysite/img/logo.png": PNG,
    "mysite/fonts/demo.woff2": FONT,
    "mysite/wp-content/themes/demo/style.css": enc(".demo{color:blue}\n"),
    "mysite/wp-content/plugins/demo/demo.js": enc("window.demo=true;\n"),
    "mysite/.git/config": enc("[core]\n"),
    "mysite/node_modules/pkg/index.js": enc("junk"),
  });
}

describe("local site import/export (no GitHub)", () => {
  it("round-trips zip import -> edit -> export zip, assets byte-identical", () => {
    const imported = importZip(fixtureZip());
    const paths = imported.files.map((f) => f.path);
    expect(paths).toContain("index.html"); // wrapper folder stripped
    expect(paths).toContain("wp-content/themes/demo/style.css");
    expect(paths).toContain("wp-content/plugins/demo/demo.js");
    expect(paths.some((p) => p.includes(".git") || p.includes("node_modules"))).toBe(false);
    expect(imported.notices.join(" ")).toMatch(/Skipped/);

    const edited = imported.files
      .find((f) => f.path === "index.html")!
      .content!.replace("<h1>Hello</h1>", "<h1>Hello, edited</h1>");
    const out = unzipSync(exportZip(imported.files, { "index.html": edited }));

    expect(new TextDecoder().decode(out["index.html"])).toContain("Hello, edited");
    expect(new TextDecoder().decode(out["index.html"])).toContain('<header class="site-head">');
    expect(new TextDecoder().decode(out["index.html"])).toContain('console.log("hi")');
    expect(out["img/logo.png"]).toEqual(PNG);
    expect(out["fonts/demo.woff2"]).toEqual(FONT);
    expect(new TextDecoder().decode(out["wp-content/themes/demo/style.css"])).toBe(".demo{color:blue}\n");
    expect(Object.keys(out).some((p) => p.startsWith("mysite/"))).toBe(false);
  });

  it("rejects zip-slip / traversal entries", () => {
    const evil = zipSync({ "../evil.html": enc("x"), "index.html": enc("<h1>x</h1>") });
    expect(() => importZip(evil)).toThrow(/outside the site folder/);
    expect(sanitizeSitePath("/etc/passwd")).toBeNull();
    expect(sanitizeSitePath("C:/windows/x.html")).toBeNull();
    expect(sanitizeSitePath("a/../../b.html")).toBeNull();
    expect(sanitizeSitePath("a\\b\\c.html")).toBe("a/b/c.html");
  });

  it("rejects duplicates, empty and oversized imports with plain errors", () => {
    expect(() =>
      importEntries([
        { path: "site/index.html", bytes: enc("a") },
        { path: "index.html", bytes: enc("b") },
      ]),
    ).not.toThrow(); // different roots: no strip, no collision
    expect(() =>
      importEntries([
        { path: "index.html", bytes: enc("a") },
        { path: "./index.html", bytes: enc("b") },
      ]),
    ).toThrow(/more than once/);
    expect(() => importEntries([])).toThrow(/No site files/);
    expect(() => importZip(enc("not a zip"))).toThrow(/could not be read as a .zip/);
  });

  it("exports clean HTML: Gutenberg block comments stripped, assets kept", () => {
    const base = importEntries([
      { path: "index.html", bytes: enc("<h1>Old</h1>") },
      { path: "img/logo.png", bytes: PNG },
    ]).files;
    const draft =
      "<!-- wp:heading -->\n<h1>New</h1>\n<!-- /wp:heading -->\n\n<!-- wp:html -->\n<div class=\"custom\">keep me</div>\n<!-- /wp:html -->";
    const out = exportFiles(base, { "index.html": draft });
    const html = out.find((f) => f.path === "index.html")!.content!;
    expect(html).not.toContain("wp:");
    expect(html).toContain("<h1>New</h1>");
    expect(html).toContain('<div class="custom">keep me</div>');
    expect(fileBytes(out.find((f) => f.path === "img/logo.png")!)).toEqual(PNG);
  });

  it("blank local site is editable and exportable", () => {
    const files = blankLocalSiteFiles("Tregan <Films>");
    expect(files.map((f) => f.path)).toEqual(["index.html", "style.css"]);
    expect(files[0]!.content).toContain("Tregan &lt;Films&gt;");
    const out = unzipSync(exportZip(files));
    expect(Object.keys(out).sort()).toEqual(["index.html", "style.css"]);
  });

  it("loose files keep their names; binary detected by content", () => {
    const result = importEntries([
      { path: "page.html", bytes: enc("<p>hi</p>") },
      { path: "photo.jpg", bytes: PNG },
      { path: "notes", bytes: new Uint8Array([1, 0, 2]) },
    ]);
    expect(result.files.find((f) => f.path === "page.html")!.content).toBe("<p>hi</p>");
    expect(result.files.find((f) => f.path === "photo.jpg")!.base64).toBeTruthy();
    expect(result.files.find((f) => f.path === "notes")!.base64).toBeTruthy();
  });
});

describe("bug hunt 2026-12-19: zip bomb + export traversal", () => {
  it("rejects a zip whose central directory claims huge uncompressed size before inflating", async () => {
    const { zipSync } = await import("fflate");
    const zip = zipSync({ "index.html": new TextEncoder().encode("<h1>hi</h1>") });
    // Patch central-directory uncompressed size to 500MB (zip bomb header).
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    for (let i = 0; i + 4 <= zip.length; i++) {
      if (view.getUint32(i, true) === 0x02014b50) { view.setUint32(i + 24, 500 * 1024 * 1024, true); break; }
    }
    expect(() => importZip(zip)).toThrow(/expands to more than/);
  });
  it("exportFiles sanitizes hostile base paths (no zip-slip entries)", () => {
    const out = exportFiles([
      { path: "../evil.html", content: "x" },
      { path: "ok/index.html", content: "y" },
      { path: "/abs.html", content: "z" },
    ]);
    expect(out.map((f) => f.path)).toEqual(["ok/index.html"]);
  });
});
