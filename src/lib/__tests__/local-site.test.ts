import { describe, expect, it } from "vitest";
import { unzipSync, zipSync } from "fflate";
import {
  blankLocalSiteFiles,
  exportFiles,
  exportZip,
  fileBytes,
  exportZipParts,
  importEntries,
  importEntriesAsync,
  importZip,
  importZipStreaming,
  LOCAL_LIMITS,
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

  it("filters credential-shaped draft paths as well as imported files", () => {
    const out = exportFiles([{ path: "index.html", content: "<p>ok</p>" }], {
      ".env": "SECRET=1",
      "config/credentials.json": "{}",
      "keys/site.pem": "private key",
      "index.html": "<p>edited</p>",
    });
    expect(out.map((f) => f.path)).toEqual(["index.html"]);
    expect(out[0]!.content).toBe("<p>edited</p>");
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
    expect(() => importZip(zip)).toThrow(/zip bomb/);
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

describe("unlimited local import/export (Stanley 2026-12-19)", () => {
  it("has no artificial file-count or size caps", () => {
    expect(LOCAL_LIMITS.maxFiles).toBe(Number.POSITIVE_INFINITY);
    expect(LOCAL_LIMITS.maxTotalBytes).toBe(Number.POSITIVE_INFINITY);
    expect(LOCAL_LIMITS.maxFileBytes).toBe(Number.POSITIVE_INFINITY);
  });

  it("imports >5,000 files and >200 MB, exports round-trip, main.min.css byte-identical", async () => {
    const css = enc("/* remaster override */\n.hero{display:grid}\n".repeat(100));
    const bigLength = 201 * 1024 * 1024;
    const progress: number[] = [];
    const imported = await (async () => {
      const big = new Uint8Array(bigLength); // >200MB single file, zeros
      big[0] = 0x89; big[big.length - 1] = 0x42;
      return importEntriesAsync([
        { path: "index.html", bytes: enc("<h1>big site</h1>") },
        { path: "wp-content/themes/blocksy/static/bundle/main.min.css", bytes: css },
        { path: "media/huge.bin", bytes: big },
        ...Array.from({ length: 6000 }, (_, i) => ({
          path: `pages/page-${i}.html`,
          bytes: enc(`<p>${i}</p>`),
        })),
      ], { onProgress: (done) => progress.push(done) });
    })();
    expect(imported.files.length).toBe(6003);
    expect(imported.totalBytes).toBeGreaterThan(200 * 1024 * 1024);
    expect(progress.length).toBeGreaterThan(0);

    const parts = await exportZipParts(imported.files);
    // Verify by streaming-unzip (never hold the whole expanded site twice).
    let count = 0;
    let cssOut: Uint8Array | undefined;
    let hugeLength = 0;
    let hugeFirst = -1;
    let hugeLast = -1;
    async function* partStream() { for (const part of parts) yield part; }
    const { Unzip, UnzipInflate } = await import("fflate");
    await new Promise<void>((resolve, reject) => {
      const unzip = new Unzip((file) => {
        count++;
        file.ondata = (err, data, final) => {
          if (err) { reject(err); return; }
          if (file.name.endsWith("main.min.css")) {
            cssOut = cssOut ? new Uint8Array([...cssOut, ...data]) : data.slice();
          }
          if (file.name === "media/huge.bin" && data.length) {
            if (hugeFirst < 0) hugeFirst = data[0]!;
            hugeLast = data[data.length - 1]!;
            hugeLength += data.length;
          }
          void final;
        };
        file.start();
      });
      unzip.register(UnzipInflate);
      void (async () => {
        for await (const part of partStream()) unzip.push(part, false);
        unzip.push(new Uint8Array(), true);
        resolve();
      })().catch(reject);
    });
    expect(count).toBe(6003);
    expect(cssOut?.length).toBe(css.length);
    expect(cssOut?.every((b, i) => b === css[i])).toBe(true);
    expect(hugeLength).toBe(bigLength);
    expect(hugeFirst).toBe(0x89);
    expect(hugeLast).toBe(0x42);
  }, 120_000);

  it("streaming zip import works chunked and honours cancel", async () => {
    const zip = fixtureZip();
    async function* chunks() {
      for (let i = 0; i < zip.length; i += 64) yield zip.subarray(i, i + 64);
    }
    const imported = await importZipStreaming(chunks(), { totalCompressedBytes: zip.length });
    expect(imported.files.some((f) => f.path === "index.html")).toBe(true);

    const controller = new AbortController();
    controller.abort();
    await expect(importZipStreaming(chunks(), { signal: controller.signal }))
      .rejects.toThrow(/cancelled/);
    await expect(importEntriesAsync(
      [{ path: "index.html", bytes: enc("<p>x</p>") }],
      { signal: controller.signal },
    )).rejects.toThrow(/cancelled/);
  });

  it("security guards stay: traversal + credential files still blocked at any size", () => {
    expect(() => importEntries([{ path: "../evil.html", bytes: enc("x") }]))
      .toThrow(/outside the site folder/);
    const result = importEntries([
      { path: "index.html", bytes: enc("<p>ok</p>") },
      { path: ".env", bytes: enc("SECRET=1") },
      { path: "keys/id_rsa", bytes: enc("private") },
    ]);
    expect(result.files.map((f) => f.path)).toEqual(["index.html"]);
  });
});
