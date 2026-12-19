// Browser "Save to folder" via the File System Access API. GPLv2+.
//
// Chromium browsers expose showDirectoryPicker(), letting the web
// build write the exported site straight into a folder the user
// picks (with a read/write permission grant). Firefox/Safari do not
// implement it; callers fall back to Export .zip with a clear notice.
import { fileBytes, sanitizeSitePath, type LocalSiteFile } from "./localSite";

/** Minimal structural types (lib.dom lacks these in some TS configs). */
export interface FsaWritable {
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
}
export interface FsaFileHandle {
  kind: "file";
  name: string;
  createWritable(): Promise<FsaWritable>;
}
export interface FsaDirectoryHandle {
  kind: "directory";
  name: string;
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<FsaDirectoryHandle>;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FsaFileHandle>;
  queryPermission?(opts: { mode: "read" | "readwrite" }): Promise<string>;
  requestPermission?(opts: { mode: "read" | "readwrite" }): Promise<string>;
  values?(): AsyncIterable<FsaFileHandle | FsaDirectoryHandle>;
}

export type DirectoryPicker = (opts?: {
  mode?: "read" | "readwrite";
}) => Promise<FsaDirectoryHandle>;

/** The picker when this browser supports it, else undefined. */
export function directoryPicker(
  host: Record<string, unknown> = globalThis as Record<string, unknown>,
): DirectoryPicker | undefined {
  const picker = host.showDirectoryPicker;
  return typeof picker === "function"
    ? (picker as DirectoryPicker).bind(host)
    : undefined;
}

export function supportsSaveToFolder(
  host: Record<string, unknown> = globalThis as Record<string, unknown>,
): boolean {
  return directoryPicker(host) !== undefined;
}

export const FSA_UNSUPPORTED_NOTICE =
  "This browser cannot save straight into a folder (that needs Chrome/Edge or the StanPress app). Use Export .zip instead — the zip contains the same files.";

type ProgressFn = (done: number, total: number, label: string) => void;

/** List existing file paths under a directory handle (best effort). */
export async function listExistingPaths(
  root: FsaDirectoryHandle,
): Promise<Set<string>> {
  const found = new Set<string>();
  async function walk(dir: FsaDirectoryHandle, rel: string): Promise<void> {
    if (!dir.values) return;
    for await (const entry of dir.values()) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.kind === "directory") await walk(entry, childRel);
      else found.add(childRel);
    }
  }
  await walk(root, "");
  return found;
}

/**
 * Write export files into a picked directory handle. Same-named
 * files are overwritten only after `confirmOverwrite` approves the
 * exact list; other files are never deleted.
 */
export async function writeToDirectoryHandle(
  root: FsaDirectoryHandle,
  files: LocalSiteFile[],
  opts: {
    confirmOverwrite?: (paths: string[]) => boolean | Promise<boolean>;
    onProgress?: ProgressFn;
  } = {},
): Promise<{ folder: string; written: number; overwritten: number } | null> {
  // Permission flow: picker grants are per-session; re-request when
  // a stored handle comes back as "prompt".
  if (root.queryPermission && root.requestPermission) {
    let state = await root.queryPermission({ mode: "readwrite" });
    if (state === "prompt") state = await root.requestPermission({ mode: "readwrite" });
    if (state !== "granted") {
      throw new Error(
        "The browser did not grant write access to that folder. Pick the folder again and allow editing, or use Export .zip.",
      );
    }
  }

  const planned = files.map((file) => {
    const clean = sanitizeSitePath(file.path);
    if (!clean) throw new Error(`Refusing to write unsafe path “${file.path}”.`);
    return { file, clean };
  });
  const existing = await listExistingPaths(root).catch(() => new Set<string>());
  const overwrites = planned.filter((p) => existing.has(p.clean)).map((p) => p.clean);
  if (overwrites.length > 0 && opts.confirmOverwrite) {
    if (!(await opts.confirmOverwrite(overwrites))) return null;
  }

  let written = 0;
  for (const { file, clean } of planned) {
    const parts = clean.split("/");
    let dir = root;
    for (const part of parts.slice(0, -1)) {
      dir = await dir.getDirectoryHandle(part, { create: true });
    }
    const handle = await dir.getFileHandle(parts[parts.length - 1]!, { create: true });
    const writable = await handle.createWritable();
    try {
      await writable.write(fileBytes(file));
    } finally {
      await writable.close();
    }
    written++;
    opts.onProgress?.(written, planned.length, `Writing ${clean}`);
  }
  return { folder: root.name, written, overwritten: overwrites.length };
}

/**
 * Pick a folder and write into it. Returns null when the user
 * cancels the picker or declines the overwrite confirmation.
 * Throws with FSA_UNSUPPORTED_NOTICE when unsupported.
 */
export async function pickAndWriteToFolder(
  files: LocalSiteFile[],
  opts: {
    confirmOverwrite?: (paths: string[]) => boolean | Promise<boolean>;
    onProgress?: ProgressFn;
    picker?: DirectoryPicker;
  } = {},
): Promise<{ folder: string; written: number; overwritten: number } | null> {
  const picker = opts.picker ?? directoryPicker();
  if (!picker) throw new Error(FSA_UNSUPPORTED_NOTICE);
  let root: FsaDirectoryHandle;
  try {
    root = await picker({ mode: "readwrite" });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") return null; // cancelled
    throw err;
  }
  return writeToDirectoryHandle(root, files, opts);
}
