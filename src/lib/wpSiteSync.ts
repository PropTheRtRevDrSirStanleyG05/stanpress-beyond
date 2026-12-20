// Whole-site WordPress sync: every pulled HTML page lives inside the
// WordPress Editor as a page; the host never picks individual files.
// Import maps path -> WP page (_stanpress_path meta, _stanpress_blocks
// baseline); export maps edited WP pages back through
// reconstructEditedPage so paths/URLs/head/assets are preserved and
// unedited pages produce no draft change at all. GPLv2+.
import { htmlToBlocks, reconstructEditedPage } from "./transform";

export interface SiteFileLike { path: string; content: string; base64?: string }
export interface WpPageImport { path: string; title: string; blocks: string }
export interface WpPageExport { path: string; title: string; blocks: string; baseline: string }

export const isHtmlPagePath = (p: string) => /\.html?$/i.test(p) && !/(^|\/)wp-(admin|includes|content)\//.test(p);

/** All editable pages of a pulled site, homepage first. */
export function buildPageImports(files: SiteFileLike[], dirty: Record<string, string> = {}): WpPageImport[] {
  return files
    .filter((f) => isHtmlPagePath(f.path) && !f.base64)
    .sort((a, b) => {
      const rank = (p: string) => (/(^|\/)index\.html?$/i.test(p) ? p.split("/").length : 99);
      return rank(a.path) - rank(b.path) || a.path.localeCompare(b.path);
    })
    .map((f) => {
      const imp = htmlToBlocks(dirty[f.path] ?? f.content);
      return { path: f.path, title: imp.title || f.path, blocks: imp.blocks };
    });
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

export const EXPORT_PHP = `<?php require '/wordpress/wp-load.php';
$out = [];
foreach (get_posts(['post_type' => ['page','post'], 'post_status' => ['publish','draft','private'],
  'posts_per_page' => -1, 'meta_key' => '_stanpress_path']) as $p) {
  $out[] = ['path' => get_post_meta($p->ID, '_stanpress_path', true),
    'title' => $p->post_title, 'blocks' => $p->post_content,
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
    if (!ex.path || ex.blocks === ex.baseline) continue;
    const original = byPath.get(ex.path);
    if (!original) continue;
    const html = reconstructEditedPage(dirty[ex.path] ?? original.content, ex.blocks);
    if (html !== (dirty[ex.path] ?? original.content)) changes[ex.path] = html;
  }
  return changes;
}
