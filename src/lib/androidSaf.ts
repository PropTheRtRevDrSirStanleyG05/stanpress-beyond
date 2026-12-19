// Android Storage Access Framework (SAF) folder import/export. GPLv2+.
//
// On Android, "Open local folder" / "Save to folder" go through the
// system document-tree picker (ACTION_OPEN_DOCUMENT_TREE) via the
// maintained tauri-plugin-android-fs (MIT OR Apache-2.0): the user
// grants access to one folder tree, we take a persistable URI
// permission so the same folder can be written back later, and all
// reads/writes are DocumentsContract operations on that tree. No
// broad storage permission is requested, and files outside the
// exported set are never deleted.
//
// This module holds the platform logic behind an injectable bridge so
// it is unit-testable without a device; libAdapter supplies the real
// plugin functions. Real-device interaction still needs a phone —
// the logic here is verified against a mocked bridge only.
import { fileBytes, sanitizeSitePath, type LocalSiteFile } from "./localSite";

/** Opaque SAF URI (tauri-plugin-android-fs FsUri shape). */
export interface SafUri {
  uri: string;
  documentTopTreeUri: string | null;
}

export interface SafEntry {
  name: string;
  type: "Dir" | "File";
  uri: SafUri;
  byteLength?: number;
}

/** The slice of tauri-plugin-android-fs-api this app uses. */
export interface SafBridge {
  showOpenDirPicker(): Promise<SafUri | null>;
  persistPickerUriPermission(uri: SafUri): Promise<void>;
  checkPersistedPickerUriPermission(
    uri: SafUri,
    state: "Read" | "Write" | "ReadAndWrite" | "ReadOrWrite",
  ): Promise<boolean>;
  readDir(uri: SafUri): Promise<SafEntry[]>;
  readFile(uri: SafUri): Promise<Uint8Array>;
  writeFile(uri: SafUri, data: Uint8Array): Promise<void>;
  createNewFile(baseDirUri: SafUri, relativePath: string, mimeType: string | null): Promise<SafUri>;
  getName(uri: SafUri): Promise<string>;
}

export class SafPermissionError extends Error {
  readonly code = "saf_permission";
  constructor(message: string) {
    super(message);
    this.name = "SafPermissionError";
  }
}

const REPICK =
  "Android no longer allows StanPress to use that folder (the permission was revoked or the folder moved). Pick the folder again to continue — your site and drafts in the app are safe.";

/** True when an error looks like a SAF permission/security failure. */
export function isSafPermissionError(err: unknown): boolean {
  const text = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return /securityexception|permission denied|permission.*(revoked|denied|not granted)|no permission|uri permission|not permitted|access.*denied/i.test(
    text,
  );
}

function rethrowAsPermission(err: unknown): never {
  if (isSafPermissionError(err)) throw new SafPermissionError(REPICK);
  throw err;
}

const SKIP_DIRS = new Set([".git", "node_modules", ".svn", ".hg", "__MACOSX"]);

export interface SafImportResult {
  /** Display name of the picked folder. */
  name: string;
  /** Persisted tree URI — store it to write back to the same folder. */
  treeUri: SafUri;
  entries: Array<{ path: string; bytes: Uint8Array }>;
}

type ProgressFn = (done: number, total: number, label: string) => void;

/**
 * Pick a folder tree, persist the URI permission, and read it
 * recursively. Returns null when the user cancels the picker.
 */
export async function importSafFolder(
  bridge: SafBridge,
  onProgress?: ProgressFn,
  signal?: AbortSignal,
): Promise<SafImportResult | null> {
  let tree: SafUri | null;
  try {
    tree = await bridge.showOpenDirPicker();
  } catch (err) {
    rethrowAsPermission(err);
  }
  if (!tree) return null;
  // Persist first so a later write-back survives app/device restarts.
  // Some providers do not support persistable permissions; import can
  // still proceed for this session, write-back will re-pick.
  try {
    await bridge.persistPickerUriPermission(tree);
  } catch {
    /* non-persistable provider — session access still works */
  }
  const entries: SafImportResult["entries"] = [];
  async function walk(dir: SafUri, rel: string): Promise<void> {
    let children: SafEntry[];
    try {
      children = await bridge.readDir(dir);
    } catch (err) {
      rethrowAsPermission(err);
    }
    for (const child of children!) {
      if (signal?.aborted) throw new Error("Import cancelled — nothing was changed.");
      const childRel = rel ? `${rel}/${child.name}` : child.name;
      if (child.type === "Dir") {
        if (SKIP_DIRS.has(child.name)) {
          // Synthetic entry so importEntries surfaces the skip notice.
          entries.push({ path: `${childRel}/skipped.txt`, bytes: new Uint8Array() });
          continue;
        }
        await walk(child.uri, childRel);
      } else {
        let bytes: Uint8Array;
        try {
          bytes = await bridge.readFile(child.uri);
        } catch (err) {
          rethrowAsPermission(err);
        }
        entries.push({ path: childRel, bytes: bytes! });
        onProgress?.(entries.length, 0, `Reading ${childRel}`);
      }
    }
  }
  await walk(tree, "");
  let name = "Local site";
  try {
    name = (await bridge.getName(tree)) || name;
  } catch {
    /* display name only */
  }
  return { name, treeUri: tree, entries };
}

/** Recursively index existing files in a tree: site path -> URI. */
export async function indexSafTree(
  bridge: SafBridge,
  tree: SafUri,
): Promise<Map<string, SafUri>> {
  const index = new Map<string, SafUri>();
  async function walk(dir: SafUri, rel: string): Promise<void> {
    let children: SafEntry[];
    try {
      children = await bridge.readDir(dir);
    } catch (err) {
      rethrowAsPermission(err);
    }
    for (const child of children!) {
      const childRel = rel ? `${rel}/${child.name}` : child.name;
      if (child.type === "Dir") await walk(child.uri, childRel);
      else index.set(childRel, child.uri);
    }
  }
  await walk(tree, "");
  return index;
}

export interface SafWriteResult {
  folderName: string;
  treeUri: SafUri;
  written: number;
  overwritten: number;
}

/**
 * Write export files into a SAF tree. Existing same-named files are
 * overwritten only after `confirmOverwrite` approves the exact list;
 * new files are created (parent folders auto-created); nothing is
 * ever deleted. Returns null when the user cancels the picker or
 * declines the overwrite confirmation.
 */
export async function writeSafFolder(
  bridge: SafBridge,
  files: LocalSiteFile[],
  opts: {
    /** Reuse this previously persisted tree instead of picking. */
    treeUri?: SafUri | null;
    confirmOverwrite?: (paths: string[]) => boolean | Promise<boolean>;
    onProgress?: ProgressFn;
  } = {},
): Promise<SafWriteResult | null> {
  let tree = opts.treeUri ?? null;
  if (tree) {
    let stillAllowed = false;
    try {
      stillAllowed = await bridge.checkPersistedPickerUriPermission(tree, "ReadAndWrite");
    } catch {
      stillAllowed = false;
    }
    if (!stillAllowed) tree = null; // revoked/moved — fall through to re-pick
  }
  if (!tree) {
    try {
      tree = await bridge.showOpenDirPicker();
    } catch (err) {
      rethrowAsPermission(err);
    }
    if (!tree) return null;
    try {
      await bridge.persistPickerUriPermission(tree);
    } catch {
      /* session-only access; write still proceeds */
    }
  }

  const existing = await indexSafTree(bridge, tree);
  const planned = files.map((file) => {
    const clean = sanitizeSitePath(file.path);
    if (!clean) throw new Error(`Refusing to write unsafe path “${file.path}”.`);
    return { file, clean };
  });
  const overwrites = planned.filter((p) => existing.has(p.clean)).map((p) => p.clean);
  if (overwrites.length > 0 && opts.confirmOverwrite) {
    if (!(await opts.confirmOverwrite(overwrites))) return null;
  }

  let written = 0;
  for (const { file, clean } of planned) {
    const bytes = fileBytes(file);
    try {
      const target = existing.get(clean);
      if (target) {
        await bridge.writeFile(target, bytes);
      } else {
        // createNewFile would append a sequential number if the name
        // existed, so it is only used for genuinely new files.
        const created = await bridge.createNewFile(tree, clean, null);
        await bridge.writeFile(created, bytes);
      }
    } catch (err) {
      rethrowAsPermission(err);
    }
    written++;
    opts.onProgress?.(written, planned.length, `Writing ${clean}`);
  }

  let folderName = "the chosen folder";
  try {
    folderName = (await bridge.getName(tree)) || folderName;
  } catch {
    /* display name only */
  }
  return { folderName, treeUri: tree, written, overwritten: overwrites.length };
}
