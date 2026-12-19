// Caveat fixes: Android SAF folder import/export (mocked bridge),
// browser File System Access save-to-folder (mocked handles), and
// IndexedDB persistence with localStorage migration (fake-indexeddb).
import { describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import {
  importSafFolder,
  writeSafFolder,
  SafPermissionError,
  type SafBridge,
  type SafEntry,
  type SafUri,
} from "../androidSaf";
import {
  directoryPicker,
  pickAndWriteToFolder,
  supportsSaveToFolder,
  writeToDirectoryHandle,
  type FsaDirectoryHandle,
  type FsaFileHandle,
} from "../fileSystemAccess";
import { AppStorage, IndexedDbStore } from "../storage";
import { importEntries } from "../localSite";

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

/* ---------------------------------------------------------- SAF mock */

interface MockNode {
  name: string;
  type: "Dir" | "File";
  bytes?: Uint8Array;
  children?: Map<string, MockNode>;
}

function mockSafBridge(root: MockNode, opts: { persisted?: boolean } = {}) {
  const uriOf = (path: string): SafUri => ({
    uri: `content://tree/${path}`,
    documentTopTreeUri: "content://tree/",
  });
  const nodeAt = (uri: SafUri): MockNode => {
    const path = uri.uri.replace("content://tree/", "").replace(/\/$/, "");
    let node = root;
    if (path) {
      for (const part of path.split("/")) node = node.children!.get(part)!;
    }
    return node;
  };
  const calls: string[] = [];
  const bridge: SafBridge = {
    async showOpenDirPicker() {
      calls.push("pick");
      return uriOf("");
    },
    async persistPickerUriPermission() {
      calls.push("persist");
    },
    async checkPersistedPickerUriPermission() {
      return opts.persisted ?? false;
    },
    async readDir(uri) {
      const node = nodeAt(uri);
      const base = uri.uri.replace("content://tree/", "").replace(/\/$/, "");
      return [...(node.children?.values() ?? [])].map(
        (child): SafEntry => ({
          name: child.name,
          type: child.type,
          uri: uriOf(base ? `${base}/${child.name}` : child.name),
          byteLength: child.bytes?.length,
        }),
      );
    },
    async readFile(uri) {
      return nodeAt(uri).bytes!;
    },
    async writeFile(uri, data) {
      calls.push(`write:${uri.uri}`);
      nodeAt(uri).bytes = data;
    },
    async createNewFile(base, relativePath) {
      calls.push(`create:${relativePath}`);
      const parts = relativePath.split("/");
      let node = nodeAt(base);
      for (const part of parts.slice(0, -1)) {
        if (!node.children!.has(part)) {
          node.children!.set(part, { name: part, type: "Dir", children: new Map() });
        }
        node = node.children!.get(part)!;
      }
      const name = parts[parts.length - 1]!;
      node.children!.set(name, { name, type: "File", bytes: new Uint8Array() });
      const basePath = base.uri.replace("content://tree/", "").replace(/\/$/, "");
      return uriOf(basePath ? `${basePath}/${relativePath}` : relativePath);
    },
    async getName() {
      return root.name;
    },
  };
  return { bridge, calls };
}

function siteTree(): MockNode {
  return {
    name: "mysite",
    type: "Dir",
    children: new Map([
      ["index.html", { name: "index.html", type: "File", bytes: enc("<h1>Hi</h1>") }],
      [
        "img",
        {
          name: "img",
          type: "Dir",
          children: new Map([
            ["logo.png", { name: "logo.png", type: "File", bytes: new Uint8Array([0x89, 0, 1]) }],
          ]),
        },
      ],
      [
        ".git",
        {
          name: ".git",
          type: "Dir",
          children: new Map([["config", { name: "config", type: "File", bytes: enc("x") }]]),
        },
      ],
      ["keep.txt", { name: "keep.txt", type: "File", bytes: enc("unrelated") }],
    ]),
  };
}

describe("Android SAF folder import/export (mocked bridge)", () => {
  it("imports recursively, persists permission, skips .git with notice", async () => {
    const { bridge, calls } = mockSafBridge(siteTree());
    const picked = await importSafFolder(bridge);
    expect(picked?.name).toBe("mysite");
    expect(calls).toContain("persist");
    const result = importEntries(picked!.entries, { stripCommonRoot: false });
    expect(result.files.map((f) => f.path)).toEqual(["img/logo.png", "index.html", "keep.txt"]);
    expect(result.notices.join(" ")).toMatch(/Skipped \.git/);
  });

  it("cancelled picker returns null", async () => {
    const { bridge } = mockSafBridge(siteTree());
    bridge.showOpenDirPicker = async () => null;
    expect(await importSafFolder(bridge)).toBeNull();
  });

  it("write-back overwrites confirmed files, creates new ones, never deletes", async () => {
    const tree = siteTree();
    const { bridge } = mockSafBridge(tree);
    const seen: string[][] = [];
    const result = await writeSafFolder(
      bridge,
      [
        { path: "index.html", content: "<h1>Edited</h1>" },
        { path: "css/site.css", content: "body{}" },
      ],
      {
        confirmOverwrite: (paths) => {
          seen.push(paths);
          return true;
        },
      },
    );
    expect(seen).toEqual([["index.html"]]);
    expect(result).toMatchObject({ written: 2, overwritten: 1, folderName: "mysite" });
    expect(dec(tree.children!.get("index.html")!.bytes!)).toBe("<h1>Edited</h1>");
    expect(dec(tree.children!.get("css")!.children!.get("site.css")!.bytes!)).toBe("body{}");
    expect(dec(tree.children!.get("keep.txt")!.bytes!)).toBe("unrelated"); // untouched
  });

  it("declined overwrite confirmation writes nothing", async () => {
    const tree = siteTree();
    const { bridge, calls } = mockSafBridge(tree);
    const result = await writeSafFolder(bridge, [{ path: "index.html", content: "x" }], {
      confirmOverwrite: () => false,
    });
    expect(result).toBeNull();
    expect(calls.some((c) => c.startsWith("write:"))).toBe(false);
    expect(dec(tree.children!.get("index.html")!.bytes!)).toBe("<h1>Hi</h1>");
  });

  it("revoked persisted permission falls back to re-pick", async () => {
    const { bridge, calls } = mockSafBridge(siteTree(), { persisted: false });
    const result = await writeSafFolder(bridge, [{ path: "new.txt", content: "n" }], {
      treeUri: { uri: "content://tree/", documentTopTreeUri: "content://tree/" },
    });
    expect(calls).toContain("pick");
    expect(result?.written).toBe(1);
  });

  it("permission failures surface as a plain re-pick error", async () => {
    const { bridge } = mockSafBridge(siteTree());
    bridge.readDir = async () => {
      throw new Error("SecurityException: Permission Denial: reading content://…");
    };
    await expect(importSafFolder(bridge)).rejects.toBeInstanceOf(SafPermissionError);
    await expect(importSafFolder(bridge)).rejects.toThrow(/Pick the folder again/);
  });
});

/* ---------------------------------------------------------- FSA mock */

interface MockDir {
  handle: FsaDirectoryHandle;
  files: Map<string, Uint8Array>;
  dirs: Map<string, MockDir>;
}

function mockDir(name: string, existing: Record<string, string> = {}): MockDir {
  const files = new Map<string, Uint8Array>(
    Object.entries(existing).map(([k, v]) => [k, enc(v)]),
  );
  const dirs = new Map<string, MockDir>();
  const handle: FsaDirectoryHandle = {
    kind: "directory",
    name,
    async getDirectoryHandle(child, opts) {
      if (!dirs.has(child)) {
        if (!opts?.create) throw new Error("NotFoundError");
        dirs.set(child, mockDir(child));
      }
      return dirs.get(child)!.handle;
    },
    async getFileHandle(child, opts) {
      if (!files.has(child) && !opts?.create) throw new Error("NotFoundError");
      const fileHandle: FsaFileHandle = {
        kind: "file",
        name: child,
        async createWritable() {
          return {
            async write(data) {
              files.set(child, data);
            },
            async close() {},
          };
        },
      };
      return fileHandle;
    },
    async *values() {
      for (const [child] of files) {
        yield (await handle.getFileHandle(child)) as FsaFileHandle;
      }
      for (const [, dir] of dirs) yield dir.handle;
    },
  };
  return { handle, files, dirs };
}

describe("browser File System Access save-to-folder (mocked)", () => {
  it("detects support and writes nested files", async () => {
    expect(supportsSaveToFolder({})).toBe(false);
    expect(directoryPicker({})).toBeUndefined();
    const root = mockDir("site", { "keep.txt": "unrelated" });
    expect(supportsSaveToFolder({ showDirectoryPicker: async () => root.handle })).toBe(true);
    const result = await pickAndWriteToFolder(
      [
        { path: "index.html", content: "<h1>Hi</h1>" },
        { path: "css/site.css", content: "body{}" },
      ],
      { picker: async () => root.handle },
    );
    expect(result).toMatchObject({ folder: "site", written: 2, overwritten: 0 });
    expect(dec(root.files.get("index.html")!)).toBe("<h1>Hi</h1>");
    expect(dec(root.dirs.get("css")!.files.get("site.css")!)).toBe("body{}");
    expect(dec(root.files.get("keep.txt")!)).toBe("unrelated");
  });

  it("confirms overwrites with the exact list; decline writes nothing", async () => {
    const root = mockDir("site", { "index.html": "old" });
    const seen: string[][] = [];
    const declined = await writeToDirectoryHandle(root.handle, [{ path: "index.html", content: "new" }], {
      confirmOverwrite: (paths) => {
        seen.push(paths);
        return false;
      },
    });
    expect(seen).toEqual([["index.html"]]);
    expect(declined).toBeNull();
    expect(dec(root.files.get("index.html")!)).toBe("old");
  });

  it("unsupported browser throws the zip-fallback notice; cancel returns null", async () => {
    await expect(pickAndWriteToFolder([], { picker: undefined })).rejects.toThrow(
      /Export \.zip/,
    );
    const abort = new Error("aborted");
    abort.name = "AbortError";
    expect(
      await pickAndWriteToFolder([], {
        picker: async () => {
          throw abort;
        },
      }),
    ).toBeNull();
  });

  it("requests readwrite permission when the handle is in prompt state", async () => {
    const root = mockDir("site");
    let requested = false;
    root.handle.queryPermission = async () => "prompt";
    root.handle.requestPermission = async () => {
      requested = true;
      return "granted";
    };
    await writeToDirectoryHandle(root.handle, [{ path: "a.txt", content: "a" }]);
    expect(requested).toBe(true);
  });
});

/* ------------------------------------------------------ IndexedDB */

describe("IndexedDB persistence + localStorage migration", () => {
  it("stores local site files and drafts beyond localStorage scale", async () => {
    (globalThis as Record<string, unknown>).indexedDB = new IDBFactory();
    const storage = new AppStorage(new IndexedDbStore("test-db-1"));
    expect(storage.backend).toBe("indexedDB");
    const big = "x".repeat(2_000_000); // alone would strain LS quota with base64 peers
    await storage.saveLocalSiteFiles("site1", [
      { path: "index.html", content: big },
      { path: "img/logo.png", base64: "iVBORw==" },
    ]);
    await storage.saveDraftMap("site1", { "index.html": "<h1>draft</h1>" });
    const files = await storage.getLocalSiteFiles("site1");
    expect(files?.[0]?.content).toBe(big);
    expect(await storage.getDraftMap("site1")).toEqual({ "index.html": "<h1>draft</h1>" });
    await storage.deleteLocalSiteFiles("site1");
    expect(await storage.getLocalSiteFiles("site1")).toBeUndefined();
  });

  it("migrates legacy localStorage entries once and removes them", async () => {
    (globalThis as Record<string, unknown>).indexedDB = new IDBFactory();
    localStorage.clear();
    localStorage.setItem(
      "stanpress-beyond:local-sites",
      JSON.stringify({ s1: [{ path: "index.html", content: "hi" }] }),
    );
    localStorage.setItem(
      "stanpress-beyond:drafts",
      JSON.stringify({ s1: { "index.html": "draft" } }),
    );
    localStorage.setItem("unrelated:key", "keep me");
    const store = new IndexedDbStore("test-db-2");
    expect(await store.get("local-sites")).toEqual({ s1: [{ path: "index.html", content: "hi" }] });
    expect(await store.get("drafts")).toEqual({ s1: { "index.html": "draft" } });
    expect(localStorage.getItem("stanpress-beyond:local-sites")).toBeNull();
    expect(localStorage.getItem("stanpress-beyond:drafts")).toBeNull();
    expect(localStorage.getItem("unrelated:key")).toBe("keep me");
    localStorage.clear();
  });
});

describe("chunked local-site storage (unlimited sizes)", () => {
  it("stores a multi-chunk file as manifest + chunks and reassembles it", async () => {
    const kv = new IndexedDbStore("test-db-chunked");
    const storage = new AppStorage(kv);
    const big = "A".repeat(5_000_001); // >2 chunks at 2M chars
    await storage.saveLocalSiteFiles("bigsite", [
      { path: "index.html", content: "<h1>x</h1>" },
      { path: "media/huge.bin", base64: big },
    ]);
    const manifest = await kv.get<{ version: number; files: Array<{ chunks: number }> }>("localSite:bigsite");
    expect(manifest?.version).toBe(2);
    expect(manifest?.files[1]?.chunks).toBe(3);
    const back = await storage.getLocalSiteFiles("bigsite");
    expect(back?.[1]?.base64).toBe(big);
    // Shrink: stale chunks removed, no orphans.
    await storage.saveLocalSiteFiles("bigsite", [{ path: "index.html", content: "<h1>y</h1>" }]);
    expect(await kv.get("localSite:bigsite:chunk:1:0")).toBeUndefined();
    await storage.deleteLocalSiteFiles("bigsite");
    expect(await storage.getLocalSiteFiles("bigsite")).toBeUndefined();
    expect(await kv.get("localSite:bigsite:chunk:0:0")).toBeUndefined();
  });
});
