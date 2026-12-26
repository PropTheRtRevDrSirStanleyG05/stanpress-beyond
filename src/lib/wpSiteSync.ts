// Whole-site WordPress sync: every pulled HTML page lives inside the
// WordPress Editor as a page; the host never picks individual files.
// Import maps path -> WP page (_stanpress_path meta, _stanpress_blocks
// baseline); export maps edited WP pages back through
// reconstructEditedPage so paths/URLs/head/assets are preserved and
// unedited pages produce no draft change at all. GPLv2+.
import { htmlToBlocks, reconstructEditedPage } from "./transform";
import { detectAuthors } from "./authorProfiles";

export interface SiteFileLike { path: string; content: string; base64?: string }
export interface WpPageImport { path: string; title: string; blocks: string; authorSlug?: string }
export interface WpPageExport { path: string; title: string; blocks: string; baseline: string; authorSlug?: string }

export const isHtmlPagePath = (p: string) => /\.html?$/i.test(p) && !/(^|\/)wp-(admin|includes|content|json)\//.test(p);

/** Editable page files of a pulled site, homepage (shallowest index) first. */
export function orderedPageFiles(files: SiteFileLike[]): SiteFileLike[] {
  return files
    .filter((f) => isHtmlPagePath(f.path) && !f.base64)
    .sort((a, b) => {
      const rank = (p: string) => (/(^|\/)index\.html?$/i.test(p) ? p.split("/").length : 99);
      return rank(a.path) - rank(b.path) || a.path.localeCompare(b.path);
    });
}

/** Convert one slice of page files (lazy per batch: a 412-page site
 *  never holds every page's blocks + one giant payload at once). */
export function buildPageImportBatch(
  files: SiteFileLike[], dirty: Record<string, string> = {},
  authorByPath: Record<string, string> = {},
): WpPageImport[] {
  return files.map((f) => {
    const imp = htmlToBlocks(dirty[f.path] ?? f.content);
    const authorSlug = authorByPath[f.path];
    return { path: f.path, title: imp.title || f.path, blocks: imp.blocks,
      ...(authorSlug ? { authorSlug } : {}) };
  });
}

/** All editable pages of a pulled site, homepage first. */
export function buildPageImports(files: SiteFileLike[], dirty: Record<string, string> = {}): WpPageImport[] {
  // Confident primary author per page (archive/single byline/schema);
  // listing pages stay with the administrator.
  return buildPageImportBatch(orderedPageFiles(files), dirty,
    detectAuthors(files).authorByPath);
}

/** Pages per runPHP import call. 412 pages = 17 small calls instead of
 *  one multi-MB payload + 412 upserts in a single PHP request, used only as fallback. */
export const IMPORT_BATCH_SIZE = 25;
export const IMPORT_BATCH_RETRIES = 3;

export interface ImportProgress {
  phase: "importing" | "retrying" | "finalizing" | "done" | "cancelled";
  /** Pages confirmed imported so far (including resumed batches). */
  donePages: number;
  totalPages: number;
  /** 1-based batch currently running / just finished. */
  batch: number;
  batches: number;
  attempt?: number;
}

export class ImportCancelledError extends Error {
  progress: ImportProgress;
  constructor(progress: ImportProgress) {
    super("WordPress import cancelled — progress is saved, resume any time.");
    this.name = "ImportCancelledError";
    this.progress = progress;
  }
}

export interface ImportCheckpoint {
  key: string;
  nextBatch: number;
  batches: number;
  totalPages: number;
  imported: number;
}

/** Stable identity for a checkpoint: same site version + same page set
 *  resumes; a new pull (different head/paths) starts fresh. */
export function importCheckpointKey(siteKey: string, paths: string[]): string {
  let h = 5381;
  const s = `${siteKey}|${paths.length}|${paths.join("\n")}`;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return `${siteKey}:${paths.length}:${h.toString(36)}`;
}

export function parseImportCheckpoint(raw: string | null, key: string): ImportCheckpoint | null {
  if (!raw) return null;
  try {
    const c = JSON.parse(raw) as ImportCheckpoint;
    if (c.key !== key || !Number.isInteger(c.nextBatch) || c.nextBatch < 0
      || !Number.isInteger(c.batches) || c.nextBatch > c.batches) return null;
    return c;
  } catch { return null; }
}

const b64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
};

/** PHP: upsert every page (matched by _stanpress_path), prune pages
 *  whose path left the site, set homepage. Payload is base64 JSON so
 *  arbitrary markup never breaks quoting. */
export function buildImportPhp(pages: WpPageImport[], siteName: string): string {
  const payload = b64(JSON.stringify({ pages, siteName }));
  return `<?php require '/wordpress/wp-load.php';
$d = json_decode(base64_decode('${payload}'), true);
if (!is_array($d)) { echo json_encode(['error' => 'bad payload']); return; }
update_option('blogname', $d['siteName']);
$keep = []; $home = 0; $count = 0;
foreach ($d['pages'] as $p) {
  $found = get_posts(['post_type' => ['page','post'], 'post_status' => 'any', 'posts_per_page' => 1,
    'meta_key' => '_stanpress_path', 'meta_value' => $p['path']]);
  $arr = ['post_type' => 'page', 'post_title' => $p['title'],
    'post_content' => $p['blocks'], 'post_status' => 'publish'];
  if (!empty($p['authorSlug'])) {
    $author = get_user_by('slug', $p['authorSlug']);
    if ($author) $arr['post_author'] = $author->ID;
  }
  if ($found) $arr['ID'] = $found[0]->ID;
  else $arr['post_name'] = sanitize_title(basename(dirname($p['path'])) === '.' ? basename($p['path'], '.html') : basename(dirname($p['path'])));
  $id = wp_insert_post(wp_slash($arr), true);
  if (is_wp_error($id)) continue;
  update_post_meta($id, '_stanpress_path', $p['path']);
  update_post_meta($id, '_stanpress_blocks', $p['blocks']);
  $keep[] = $id; $count++;
  if (preg_match('#(^|/)index\\.html?$#', $p['path']) && (!$home || substr_count($p['path'],'/') < 2)) $home = $id;
}
foreach (get_posts(['post_type' => ['page','post'], 'post_status' => 'any', 'posts_per_page' => -1,
  'meta_key' => '_stanpress_path']) as $old) {
  if (!in_array($old->ID, $keep, true)) wp_delete_post($old->ID, true);
}
if ($home) { update_option('show_on_front', 'page'); update_option('page_on_front', $home); }
echo json_encode(['imported' => $count, 'home' => $home]);`;
}

/** PHP for ONE import batch: upsert only, no prune/homepage (finalize
 *  does that once). Returns {imported, failed:[paths]} so a partial
 *  batch is retried instead of silently dropping pages. */
export function buildImportBatchPhp(pages: WpPageImport[], siteName: string): string {
  const payload = b64(JSON.stringify({ pages, siteName }));
  return `<?php require '/wordpress/wp-load.php';
$d = json_decode(base64_decode('${payload}'), true);
if (!is_array($d)) { echo json_encode(['error' => 'bad payload']); return; }
update_option('blogname', $d['siteName']);
$count = 0; $failed = [];
foreach ($d['pages'] as $p) {
  $found = get_posts(['post_type' => ['page','post'], 'post_status' => 'any', 'posts_per_page' => 1,
    'meta_key' => '_stanpress_path', 'meta_value' => $p['path']]);
  $arr = ['post_type' => 'page', 'post_title' => $p['title'],
    'post_content' => $p['blocks'], 'post_status' => 'publish'];
  if (!empty($p['authorSlug'])) {
    $author = get_user_by('slug', $p['authorSlug']);
    if ($author) $arr['post_author'] = $author->ID;
  }
  if ($found) $arr['ID'] = $found[0]->ID;
  else $arr['post_name'] = sanitize_title(basename(dirname($p['path'])) === '.' ? basename($p['path'], '.html') : basename(dirname($p['path'])));
  $id = wp_insert_post(wp_slash($arr), true);
  if (is_wp_error($id) || !$id) { $failed[] = $p['path']; continue; }
  update_post_meta($id, '_stanpress_path', $p['path']);
  update_post_meta($id, '_stanpress_blocks', $p['blocks']);
  $count++;
}
echo json_encode(['imported' => $count, 'failed' => $failed]);`;
}

/** PHP run once after the last batch: prune WP pages whose path left
 *  the site and point the front page at the shallowest index page.
 *  Payload is paths only (small even for 412 pages). */
export function buildFinalizeImportPhp(allPaths: string[]): string {
  const payload = b64(JSON.stringify({ paths: allPaths }));
  return `<?php require '/wordpress/wp-load.php';
$d = json_decode(base64_decode('${payload}'), true);
if (!is_array($d)) { echo json_encode(['error' => 'bad payload']); return; }
$keep = array_flip($d['paths']); $home = 0; $homeDepth = PHP_INT_MAX; $total = 0;
foreach (get_posts(['post_type' => ['page','post'], 'post_status' => 'any', 'posts_per_page' => -1,
  'meta_key' => '_stanpress_path']) as $old) {
  $path = (string) get_post_meta($old->ID, '_stanpress_path', true);
  if (!isset($keep[$path])) { wp_delete_post($old->ID, true); continue; }
  $total++;
  if (preg_match('#(^|/)index\\.html?$#', $path) && substr_count($path, '/') < $homeDepth) {
    $home = $old->ID; $homeDepth = substr_count($path, '/');
  }
}
if ($home) { update_option('show_on_front', 'page'); update_option('page_on_front', $home); }
echo json_encode(['total' => $total, 'home' => $home]);`;
}

export interface ChunkedImportOptions {
  totalPages: number;
  allPaths: string[];
  siteName: string;
  /** Convert+return batch i (0-based) on demand. */
  getBatch: (batchIndex: number) => WpPageImport[];
  batchSize?: number;
  /** Resume: first batch to run (earlier batches already in WP). */
  startBatch?: number;
  /** Pages already imported by resumed batches. */
  alreadyImported?: number;
  runPhp: (php: string) => Promise<string>;
  onProgress?: (p: ImportProgress) => void;
  /** Persist checkpoint after each batch (null clears on completion). */
  onCheckpoint?: (c: ImportCheckpoint | null) => void;
  checkpointKey?: string;
  signal?: AbortSignal;
  retries?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** Chunked whole-site import: 25 pages per runPHP call, homepage batch
 *  first (caller orders), per-batch retry with backoff, cancel between
 *  batches, checkpoint after every batch so resume skips finished work.
 *  Upserts are idempotent, so retrying/resuming a batch is safe. */
export async function runChunkedImport(opts: ChunkedImportOptions): Promise<{ imported: number; batches: number }> {
  const batchSize = opts.batchSize ?? IMPORT_BATCH_SIZE;
  const retries = opts.retries ?? IMPORT_BATCH_RETRIES;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const batches = Math.max(1, Math.ceil(opts.totalPages / batchSize));
  let imported = opts.alreadyImported ?? 0;
  const progress = (phase: ImportProgress["phase"], batch: number, attempt?: number): ImportProgress =>
    ({ phase, donePages: imported, totalPages: opts.totalPages, batch, batches, attempt });

  for (let b = opts.startBatch ?? 0; b < batches; b++) {
    if (opts.signal?.aborted) {
      const p = progress("cancelled", b);
      opts.onProgress?.(p);
      throw new ImportCancelledError(p);
    }
    const pages = opts.getBatch(b);
    let lastError: Error | null = null;
    for (let attempt = 1; attempt <= retries; attempt++) {
      opts.onProgress?.(progress(attempt > 1 ? "retrying" : "importing", b + 1, attempt));
      try {
        const out = await opts.runPhp(buildImportBatchPhp(pages, opts.siteName));
        const parsed = JSON.parse(out) as { imported?: number; failed?: string[]; error?: string };
        if (parsed.error) throw new Error(parsed.error);
        if (parsed.failed?.length)
          throw new Error(`${parsed.failed.length} page(s) failed in batch ${b + 1}: ${parsed.failed.slice(0, 3).join(", ")}`);
        imported += parsed.imported ?? pages.length;
        lastError = null;
        break;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (attempt < retries) await sleep(500 * attempt);
      }
    }
    if (lastError)
      throw new Error(`Import batch ${b + 1}/${batches} failed after ${retries} tries: ${lastError.message}. Progress is saved — resume to continue from this batch.`);
    opts.onCheckpoint?.({
      key: opts.checkpointKey ?? "", nextBatch: b + 1, batches,
      totalPages: opts.totalPages, imported,
    });
    opts.onProgress?.(progress("importing", b + 1));
  }

  opts.onProgress?.(progress("finalizing", batches));
  const fin = JSON.parse(await opts.runPhp(buildFinalizeImportPhp(opts.allPaths))) as
    { total?: number; error?: string };
  if (fin.error) throw new Error(`Import finalize failed: ${fin.error}`);
  opts.onCheckpoint?.(null);
  const done = progress("done", batches);
  done.donePages = opts.totalPages;
  opts.onProgress?.(done);
  return { imported: fin.total ?? imported, batches };
}

/** Single-payload import is PRIMARY (proven fast on Stanley's phone at
 *  412 pages). Chunked import is a silent fallback engaged only when the
 *  single payload fails, times out, or is oversize; progress/cancel UI
 *  appears only then (onProgress fires solely from the fallback). */
export const SINGLE_PAYLOAD_MAX_BYTES = 48 * 1024 * 1024;
export const SINGLE_PAYLOAD_TIMEOUT_MS = 120_000;

export interface SiteImportOptions extends ChunkedImportOptions {
  getAllPages: () => WpPageImport[];
  singleMaxBytes?: number;
  singleTimeoutMs?: number;
}

export async function runSiteImport(
  opts: SiteImportOptions,
): Promise<{ imported: number; batches: number; mode: "single" | "chunked-fallback" }> {
  const fallback = async () => ({ ...(await runChunkedImport(opts)), mode: "chunked-fallback" as const });
  // A saved checkpoint means the fallback already engaged and was
  // interrupted: resume it directly instead of retrying single.
  if ((opts.startBatch ?? 0) > 0) return fallback();
  const php = buildImportPhp(opts.getAllPages(), opts.siteName);
  if (new TextEncoder().encode(php).length > (opts.singleMaxBytes ?? SINGLE_PAYLOAD_MAX_BYTES))
    return fallback();
  const timeoutMs = opts.singleTimeoutMs ?? SINGLE_PAYLOAD_TIMEOUT_MS;
  try {
    const out = await Promise.race([
      opts.runPhp(php),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`single-payload import timed out after ${timeoutMs}ms`)), timeoutMs)),
    ]);
    const parsed = JSON.parse(out) as { imported?: number; error?: string };
    if (parsed.error) throw new Error(parsed.error);
    if (typeof parsed.imported !== "number") throw new Error("single-payload import returned no count");
    opts.onCheckpoint?.(null);
    return { imported: parsed.imported, batches: 1, mode: "single" };
  } catch (err) {
    if (opts.signal?.aborted) throw err;
    // Partial single import is safe: chunked upserts key on
    // _stanpress_path, so fallback creates no duplicate pages.
    return fallback();
  }
}

export const EXPORT_PHP = `<?php require '/wordpress/wp-load.php';
$out = [];
foreach (get_posts(['post_type' => ['page','post'], 'post_status' => ['publish','draft','private'],
  'posts_per_page' => -1, 'meta_key' => '_stanpress_path']) as $p) {
  $author = get_user_by('id', $p->post_author);
  $out[] = ['path' => get_post_meta($p->ID, '_stanpress_path', true),
    'title' => $p->post_title, 'blocks' => $p->post_content,
    'authorSlug' => $author ? $author->user_nicename : null,
    'baseline' => (string) get_post_meta($p->ID, '_stanpress_blocks', true)];
}
echo json_encode($out);`;

/** Edited WP pages -> draft file changes. Unedited (blocks == baseline)
 *  pages yield nothing, so publish diff stays empty. */
export function mapExportsToDraft(
  exports_: WpPageExport[],
  files: SiteFileLike[],
  dirty: Record<string, string> = {},
): Record<string, string> {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const changes: Record<string, string> = {};
  for (const ex of exports_) {
    if (!ex.path) continue;
    const original = byPath.get(ex.path);
    if (!original) continue;
    const source = dirty[ex.path] ?? original.content;
    const sourceTitle = htmlToBlocks(source).title;
    const blocksChanged = ex.blocks !== ex.baseline;
    const titleChanged = ex.title !== sourceTitle;
    if (!blocksChanged && !titleChanged) continue;
    const html = reconstructEditedPage(source, blocksChanged ? ex.blocks : ex.baseline, undefined,
      titleChanged ? ex.title : undefined);
    if (html !== source) changes[ex.path] = html;
  }
  return changes;
}
