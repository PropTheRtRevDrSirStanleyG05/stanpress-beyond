// Static HTML <-> Gutenberg block markup conversion. GPLv2+.
//
// Design rule: recognized simple content (headings, paragraphs, lists,
// images, quotes, code, separators) becomes native core blocks; anything
// custom or unrecognized (sections, headers/footers/nav, forms, tables,
// embeds, inline <style>/<script>, custom elements, classed containers)
// becomes a wp:html Custom HTML block preserved VERBATIM, so export can
// never mangle a hand-built static site. Theme/plugin CSS+JS asset paths
// are collected and re-injected on export.
import type { BlockState, PageDoc } from "./types";

export interface HtmlImport {
  title: string;
  lang?: string;
  description?: string;
  blocks: string;
  css: string;
  js: string;
  stylesheetHrefs: string[];
  scriptSrcs: string[];
  /** Other preserved <head> markup (og meta, favicon links, ...). */
  headExtra: string[];
  htmlAttrs: Record<string, string>;
  bodyAttrs: Record<string, string>;
}
function attrsOf(el: Element | null, skip: string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  if (!el) return out;
  for (const a of Array.from(el.attributes ?? []))
    if (!skip.includes(a.name)) out[a.name] = a.value;
  return out;
}
const attrString = (attrs?: Record<string, string>): string =>
  Object.entries(attrs ?? {}).map(([k, v]) => ` ${k}="${escapeHtml(v)}"`).join("");

interface DomParserLike { parseFromString(html: string, type: string): Document }
function getParser(injected?: DomParserLike): DomParserLike {
  if (injected) return injected;
  const DP = (globalThis as { DOMParser?: new () => DomParserLike }).DOMParser;
  if (!DP) throw new Error("DOMParser unavailable: run in a webview/browser or provide a parser (jsdom in tests).");
  return new DP();
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function blockComment(name: string, attrs: Record<string, unknown>, inner: string): string {
  const keys = Object.keys(attrs);
  const attrJson = keys.length
    ? " " + JSON.stringify(attrs).replace(/--/g, "\\u002d\\u002d") : "";
  return `<!-- wp:${name}${attrJson} -->\n${inner}\n<!-- /wp:${name} -->`;
}
export const htmlBlock = (verbatim: string): string => blockComment("html", {}, verbatim.trim());

const HEADINGS = new Set(["H1", "H2", "H3", "H4", "H5", "H6"]);
const INLINE = new Set(["A", "SPAN", "STRONG", "EM", "B", "I", "U", "S", "CODE", "SMALL",
  "SUB", "SUP", "MARK", "ABBR", "CITE", "Q", "TIME", "BR", "WBR"]);
/** Containers recursed into only when they carry no identity of their own. */
const TRANSPARENT = new Set(["MAIN", "ARTICLE", "DIV"]);

function classAttr(el: Element): Record<string, unknown> {
  const cls = el.getAttribute("class");
  return cls ? { className: cls } : {};
}
function isBareContainer(el: Element): boolean {
  return TRANSPARENT.has(el.tagName) && !el.getAttribute("class") &&
    !el.getAttribute("id") && !el.getAttribute("style");
}

function elementToBlocks(el: Element, out: string[]): void {
  const tag = el.tagName;
  if (HEADINGS.has(tag)) {
    const level = Number(tag[1]);
    out.push(blockComment("heading", { level, ...classAttr(el) }, el.outerHTML));
  } else if (tag === "P") {
    // A paragraph wrapping only an image becomes an image block.
    const only = el.children.length === 1 ? el.firstElementChild : null;
    if (only?.tagName === "IMG" && (el.textContent ?? "").trim() === "") imageBlock(only, out);
    else out.push(blockComment("paragraph", classAttr(el), el.outerHTML));
  } else if (tag === "UL" || tag === "OL") {
    out.push(blockComment("list", tag === "OL" ? { ordered: true } : {}, el.outerHTML));
  } else if (tag === "IMG") {
    imageBlock(el, out);
  } else if (tag === "FIGURE" && el.querySelector("img") &&
             el.querySelectorAll("img").length === 1 && !el.querySelector("video,iframe,table")) {
    const cls = el.getAttribute("class");
    out.push(blockComment("image", cls && cls !== "wp-block-image" ? { className: cls } : {}, el.outerHTML));
  } else if (tag === "BLOCKQUOTE") {
    out.push(blockComment("quote", classAttr(el), el.outerHTML));
  } else if (tag === "PRE") {
    out.push(blockComment("code", {}, el.outerHTML));
  } else if (tag === "HR") {
    out.push(blockComment("separator", {}, el.outerHTML));
  } else if (isBareContainer(el)) {
    childrenToBlocks(el, out);
  } else {
    // Custom/unrecognized: preserve byte-for-byte as Custom HTML.
    out.push(htmlBlock(el.outerHTML));
  }
}
function imageBlock(img: Element, out: string[]): void {
  const figure = `<figure class="wp-block-image">${img.outerHTML}</figure>`;
  out.push(blockComment("image", {}, figure));
}

function childrenToBlocks(parent: Element, out: string[]): void {
  let inlineRun: string[] = [];
  const flush = () => {
    const joined = inlineRun.join("").trim();
    if (joined) out.push(blockComment("paragraph", {}, `<p>${joined}</p>`));
    inlineRun = [];
  };
  parent.childNodes.forEach((node) => {
    if (node.nodeType === 3) { // text
      if ((node.textContent ?? "").trim()) inlineRun.push(escapeHtml(node.textContent ?? ""));
      return;
    }
    if (node.nodeType !== 1) return; // comments etc. are not content blocks
    const el = node as Element;
    if (INLINE.has(el.tagName)) { inlineRun.push(el.outerHTML); return; }
    flush();
    elementToBlocks(el, out);
  });
  flush();
}

export function htmlToBlocks(html: string, parser?: DomParserLike): HtmlImport {
  const doc = getParser(parser).parseFromString(html, "text/html");
  const stylesheetHrefs: string[] = [];
  const scriptSrcs: string[] = [];
  const headExtra: string[] = [];
  let css = ""; let js = "";
  let description: string | undefined;

  doc.head?.childNodes.forEach((node) => {
    if (node.nodeType !== 1) return;
    const el = node as Element; const tag = el.tagName;
    if (tag === "TITLE" || tag === "META" && (el.getAttribute("charset") ||
        el.getAttribute("name") === "viewport")) return;
    if (tag === "META" && el.getAttribute("name") === "description") {
      description = el.getAttribute("content") ?? undefined; return;
    }
    if (tag === "LINK" && (el.getAttribute("rel") ?? "").includes("stylesheet")) {
      const href = el.getAttribute("href"); if (href) stylesheetHrefs.push(href); return;
    }
    if (tag === "STYLE") { css += (css ? "\n" : "") + (el.textContent ?? "").trim(); return; }
    if (tag === "SCRIPT") {
      const src = el.getAttribute("src");
      if (src) scriptSrcs.push(src);
      else js += (js ? "\n" : "") + (el.textContent ?? "").trim();
      return;
    }
    headExtra.push(el.outerHTML);
  });

  // External scripts anywhere in body: asset paths, not content blocks.
  // (Inline body scripts and <style> stay in-flow as Custom HTML blocks.)
  const body = doc.body;
  if (body) {
    body.querySelectorAll("script[src]").forEach((s) => {
      const src = s.getAttribute("src"); if (src) scriptSrcs.push(src);
      s.remove();
    });
    body.querySelectorAll('link[rel~="stylesheet"]').forEach((l) => {
      const href = l.getAttribute("href"); if (href) stylesheetHrefs.push(href);
      l.remove();
    });
  }

  const blocks: string[] = [];
  if (body) childrenToBlocks(body, blocks);
  return {
    title: doc.title ?? "",
    lang: doc.documentElement.getAttribute("lang") ?? undefined,
    description, blocks: blocks.join("\n\n"), css, js,
    stylesheetHrefs, scriptSrcs, headExtra,
    htmlAttrs: attrsOf(doc.documentElement, ["lang"]),
    bodyAttrs: attrsOf(body),
  };
}

export function htmlToPageDoc(path: string, html: string, parser?: DomParserLike): PageDoc {
  const imp = htmlToBlocks(html, parser);
  return {
    path, title: imp.title, blocks: imp.blocks, css: imp.css, js: imp.js,
    stylesheetHrefs: imp.stylesheetHrefs, scriptSrcs: imp.scriptSrcs,
    lang: imp.lang, description: imp.description, headExtra: imp.headExtra,
    htmlAttrs: imp.htmlAttrs, bodyAttrs: imp.bodyAttrs,
  };
}

// ------------------------------------------------------------ block parsing
const BLOCK_RE = /<!--\s+(\/?)wp:([a-z0-9/_-]+)(\s+\{[\s\S]*?\})?\s*(\/?)-->/g;

export function parseBlocks(markup: string): BlockState[] {
  const root: BlockState[] = [];
  const stack: BlockState[] = [];
  let counter = 0;
  let last = 0;
  const current = (): BlockState[] => stack.length ? stack[stack.length - 1]!.innerBlocks : root;
  const pushFreeform = (text: string) => {
    if (text.trim()) current().push({
      clientId: `b${++counter}`, name: "core/freeform", attributes: {},
      innerHTML: text.trim(), innerBlocks: [],
    });
  };
  for (const m of markup.matchAll(BLOCK_RE)) {
    const text = markup.slice(last, m.index);
    const [, closing, rawName, attrJson, selfClose] = m;
    const name = rawName!.includes("/") ? rawName! : `core/${rawName}`;
    if (closing) {
      const open = stack.pop();
      if (open) {
        // innerHTML = raw content minus nested block markup already captured:
        // keep the literal slice since last token when no inner blocks.
        if (open.innerBlocks.length === 0) open.innerHTML = text.trim();
        else if (text.trim()) open.innerHTML += text.trim();
      }
    } else {
      pushFreeform(text);
      let attributes: Record<string, unknown> = {};
      if (attrJson) { try { attributes = JSON.parse(attrJson) as Record<string, unknown>; } catch { /* keep {} */ } }
      const block: BlockState = {
        clientId: `b${++counter}`, name, attributes, innerHTML: "", innerBlocks: [],
      };
      current().push(block);
      if (!selfClose) stack.push(block);
    }
    last = m.index + m[0].length;
  }
  pushFreeform(markup.slice(last));
  return root;
}

export function serializeBlocks(blocks: BlockState[]): string {
  return blocks.map((b) => {
    const short = b.name.startsWith("core/") ? b.name.slice(5) : b.name;
    if (b.name === "core/freeform") return b.innerHTML;
    const inner = b.innerBlocks.length
      ? `${b.innerHTML}\n${serializeBlocks(b.innerBlocks)}`.trim()
      : b.innerHTML;
    return blockComment(short, b.attributes, inner);
  }).join("\n\n");
}

/** Strip block comments, keeping rendered HTML (Custom HTML verbatim). */
export function blocksToHtml(markup: string): string {
  return markup.replace(BLOCK_RE, "").replace(/\n{3,}/g, "\n\n").trim();
}

export interface ExportOptions {
  title: string;
  lang?: string;
  description?: string;
  css?: string;
  js?: string;
  stylesheetHrefs?: string[];
  scriptSrcs?: string[];
  headExtra?: string[];
  htmlAttrs?: Record<string, string>;
  bodyAttrs?: Record<string, string>;
}

/** Blocks -> complete clean static HTML document. */
export function blocksToStaticHtml(markup: string, opts: ExportOptions): string {
  const body = blocksToHtml(markup);
  const head: string[] = [
    `<meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width, initial-scale=1">`,
    `<title>${escapeHtml(opts.title)}</title>`,
  ];
  if (opts.description)
    head.push(`<meta name="description" content="${escapeHtml(opts.description)}">`);
  for (const extra of opts.headExtra ?? []) head.push(extra);
  for (const href of opts.stylesheetHrefs ?? [])
    head.push(`<link rel="stylesheet" href="${escapeHtml(href)}">`);
  if (opts.css?.trim()) head.push(`<style>\n${opts.css.trim().replace(/<\/style/gi, "<\\/style")}\n</style>`);
  const tail: string[] = [];
  for (const src of opts.scriptSrcs ?? [])
    tail.push(`<script src="${escapeHtml(src)}"></script>`);
  if (opts.js?.trim()) tail.push(`<script>\n${opts.js.trim().replace(/<\/script/gi, "<\\/script")}\n</script>`);
  return [
    "<!DOCTYPE html>",
    `<html lang="${escapeHtml(opts.lang ?? "en")}"${attrString(opts.htmlAttrs)}>`,
    "<head>", ...head, "</head>",
    `<body${attrString(opts.bodyAttrs)}>`, body, ...tail, "</body>",
    "</html>", "",
  ].join("\n");
}

export function pageDocToStaticHtml(page: PageDoc, headExtra?: string[]): string {
  return blocksToStaticHtml(page.blocks, {
    title: page.title, lang: page.lang, description: page.description,
    css: page.css, js: page.js, stylesheetHrefs: page.stylesheetHrefs,
    scriptSrcs: page.scriptSrcs, headExtra: headExtra ?? page.headExtra,
    htmlAttrs: page.htmlAttrs, bodyAttrs: page.bodyAttrs,
  });
}

/** Apply edited block markup back onto the ORIGINAL full document:
 *  head, stylesheet/script assets, html/body attributes and extra head
 *  markup are preserved; only the body content is replaced. Applying
 *  blocksToHtml alone would destroy a full static-export page. */
export function reconstructEditedPage(
  originalHtml: string,
  blocksMarkup: string,
  parser?: DomParserLike,
  titleOverride?: string,
): string {
  const imp = htmlToBlocks(originalHtml, parser);
  return blocksToStaticHtml(blocksMarkup, {
    title: titleOverride ?? imp.title, lang: imp.lang, description: imp.description,
    css: imp.css, js: imp.js, stylesheetHrefs: imp.stylesheetHrefs,
    scriptSrcs: imp.scriptSrcs, headExtra: imp.headExtra,
    htmlAttrs: imp.htmlAttrs, bodyAttrs: imp.bodyAttrs,
  });
}
