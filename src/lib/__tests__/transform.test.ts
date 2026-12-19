// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  blocksToStaticHtml, htmlToBlocks, htmlToPageDoc, pageDocToStaticHtml,
  parseBlocks, serializeBlocks,
} from "../transform";

const SOURCE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>My Site</title>
<meta name="description" content="A test site">
<link rel="stylesheet" href="/assets/theme.css">
<style>.hero { color: red; }</style>
<script src="/assets/app.js"></script>
</head>
<body>
<header class="site-header"><nav><a href="/">Home</a></nav></header>
<main>
<h1>Welcome</h1>
<p>Hello <a href="/about">about us</a> world.</p>
<h2>Things</h2>
<ul><li>One</li><li>Two</li></ul>
<img src="/img/cat.jpg" alt="A cat">
<section class="custom-widget" data-x="1"><style>.w{color:blue}</style><p>Custom!</p><script>console.log("hi")</script></section>
<blockquote><p>Wise words</p></blockquote>
</main>
<footer id="foot">Bye</footer>
<script src="/assets/footer.js"></script>
</body>
</html>`;

describe("htmlToBlocks", () => {
  const imp = htmlToBlocks(SOURCE);
  it("extracts title/lang/description", () => {
    expect(imp.title).toBe("My Site");
    expect(imp.lang).toBe("en");
    expect(imp.description).toBe("A test site");
  });
  it("collects preserved asset paths and head css", () => {
    expect(imp.stylesheetHrefs).toEqual(["/assets/theme.css"]);
    expect(imp.scriptSrcs).toEqual(["/assets/app.js", "/assets/footer.js"]);
    expect(imp.css).toContain(".hero");
  });
  it("converts headings/paragraphs/lists/images/quotes to core blocks", () => {
    expect(imp.blocks).toContain('<!-- wp:heading {"level":1} -->');
    expect(imp.blocks).toContain("<h1>Welcome</h1>");
    expect(imp.blocks).toContain("<!-- wp:paragraph -->");
    expect(imp.blocks).toContain('<a href="/about">about us</a>');
    expect(imp.blocks).toContain("<!-- wp:list -->");
    expect(imp.blocks).toContain("<li>One</li>");
    expect(imp.blocks).toContain("<!-- wp:image -->");
    expect(imp.blocks).toContain('alt="A cat"');
    expect(imp.blocks).toContain("<!-- wp:quote -->");
  });
  it("preserves custom sections/header/footer verbatim as wp:html", () => {
    expect(imp.blocks).toContain("<!-- wp:html -->");
    expect(imp.blocks).toContain('<section class="custom-widget" data-x="1">');
    expect(imp.blocks).toContain('<script>console.log("hi")</script>');
    expect(imp.blocks).toContain("<style>.w{color:blue}</style>");
    expect(imp.blocks).toContain('<header class="site-header">');
    expect(imp.blocks).toContain('<footer id="foot">Bye</footer>');
  });
});

describe("export + round-trip", () => {
  const page = htmlToPageDoc("index.html", SOURCE);
  const exported = pageDocToStaticHtml(page);
  it("strips block comments, keeps custom HTML verbatim", () => {
    expect(exported).not.toContain("wp:");
    expect(exported).toContain('<section class="custom-widget" data-x="1">');
    expect(exported).toContain('<script>console.log("hi")</script>');
    expect(exported).toContain("<h1>Welcome</h1>");
  });
  it("re-injects title, assets, and page CSS", () => {
    expect(exported).toContain("<title>My Site</title>");
    expect(exported).toContain('<link rel="stylesheet" href="/assets/theme.css">');
    expect(exported).toContain('<script src="/assets/app.js"></script>');
    expect(exported).toContain('<script src="/assets/footer.js"></script>');
    expect(exported).toContain(".hero { color: red; }");
    expect(exported.startsWith("<!DOCTYPE html>")).toBe(true);
  });
  it("round-trips: html -> blocks -> html -> same blocks", () => {
    const again = htmlToBlocks(exported);
    expect(again.blocks).toBe(page.blocks);
    expect(again.stylesheetHrefs).toEqual(page.stylesheetHrefs);
    expect(again.title).toBe("My Site");
  });
  it("injects page CSS/JS on export", () => {
    const html = blocksToStaticHtml("<!-- wp:paragraph -->\n<p>Hi</p>\n<!-- /wp:paragraph -->",
      { title: "T", css: "p{color:green}", js: "alert(1)" });
    expect(html).toContain("<style>\np{color:green}\n</style>");
    expect(html).toContain("<script>\nalert(1)\n</script>");
    expect(html).toContain("<p>Hi</p>");
  });
});

describe("parseBlocks/serializeBlocks", () => {
  it("parses names, attributes, inner HTML", () => {
    const blocks = parseBlocks(htmlToBlocks(SOURCE).blocks);
    const names = blocks.map((b) => b.name);
    expect(names).toContain("core/heading");
    expect(names).toContain("core/html");
    const heading = blocks.find((b) => b.name === "core/heading");
    expect(heading?.attributes.level).toBe(1);
    expect(heading?.innerHTML).toContain("Welcome");
  });
  it("serialize(parse(x)) preserves block names", () => {
    const markup = '<!-- wp:paragraph -->\n<p>Hi</p>\n<!-- /wp:paragraph -->';
    expect(serializeBlocks(parseBlocks(markup))).toBe(markup);
  });
  it("escapes title HTML on export", () => {
    const html = blocksToStaticHtml("<p>x</p>", { title: "<b>bad</b>" });
    expect(html).toContain("<title>&lt;b&gt;bad&lt;/b&gt;</title>");
  });
});
