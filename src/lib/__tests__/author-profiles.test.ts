// Author profile importing: generic detection (archives, bylines,
// schema Person, wp-json users, pfps), settings.json preservation
// (no passwords/private emails, pfp byte-identical, unedited diff
// clean), WP restore PHP contract. GPLv2+.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  authorInitials, buildRestoreAuthorsPhp, detectAuthors, mergeAuthors,
  sanitizeAuthorProfile, sanitizeAuthors, slugifyAuthor,
  type AuthorProfile,
} from "../authorProfiles";
import {
  emptyProfile, inferSettingsFromExport, mergeProfiles, parseProfile,
  serializeProfile, settingsProfileChange,
} from "../siteSettings";
import { buildImportPhp, buildPageImports } from "../wpSiteSync";

function loadFixture(dir: string, base = dir): Array<{ path: string; content: string; base64?: string }> {
  const out: Array<{ path: string; content: string; base64?: string }> = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...loadFixture(full, base));
    else {
      const rel = full.slice(base.length + 1).split("\\").join("/");
      if (/\.(png|jpe?g|gif|webp)$/i.test(name))
        out.push({ path: rel, content: "", base64: readFileSync(full).toString("base64") });
      else out.push({ path: rel, content: readFileSync(full, "utf8") });
    }
  }
  return out;
}

const fixtureFiles = loadFixture(join(process.cwd(), "qa/fixtures/multi-author"));
const detection = detectAuthors(fixtureFiles);
const bySlug = new Map(detection.authors.map((a) => [a.slug, a]));

describe("generic multi-author detection", () => {
  it("finds all three authors, deduped across every source", () => {
    expect(detection.authors.map((a) => a.slug))
      .toEqual(["jane-doe", "marco-ruiz", "noor-haddad"]);
    expect(bySlug.get("jane-doe")!.sources)
      .toEqual(expect.arrayContaining(["wp-json", "author-archive", "schema-person", "byline"]));
  });
  it("local uploaded pfp: exact URL + repo path, classified local", () => {
    expect(bySlug.get("jane-doe")!.avatar).toEqual({
      url: "/wp-content/uploads/avatars/jane-doe.png",
      source: "local",
      path: "public/wp-content/uploads/avatars/jane-doe.png",
    });
  });
  it("Gravatar pfp preserved byte-identical (wp-json size wins)", () => {
    expect(bySlug.get("marco-ruiz")!.avatar).toEqual({
      url: "https://secure.gravatar.com/avatar/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa?s=96&d=mm&r=g",
      source: "gravatar",
    });
  });
  it("bio, website, socials, public email only where public", () => {
    const jane = bySlug.get("jane-doe")!;
    expect(jane.bio).toContain("local-first");
    expect(jane.url).toBe("https://janedoe.example.com/");
    expect(jane.socials.github).toBe("https://github.com/janedoe-example");
    expect(jane.publicEmail).toBeUndefined();
    const marco = bySlug.get("marco-ruiz")!;
    expect(marco.publicEmail).toBe("marco.public@example.com");
    expect(marco.socials.twitter).toBe("https://x.com/marcoruiz_example");
  });
  it("no pfp in export -> no avatar (initials fallback only then)", () => {
    expect(bySlug.get("noor-haddad")!.avatar).toBeUndefined();
    expect(authorInitials("Noor Haddad")).toBe("NH");
    expect(authorInitials("StanleyG")).toBe("ST");
  });
  it("conservative roles: authored -> author, archive-only -> contributor", () => {
    expect(bySlug.get("jane-doe")!.role).toBe("author");
    expect(bySlug.get("marco-ruiz")!.role).toBe("author");
    expect(bySlug.get("noor-haddad")!.role).toBe("contributor");
  });
  it("page assignment: single/archive assigned, listings never", () => {
    expect(detection.authorByPath["public/2026/01/jane-post/index.html"]).toBe("jane-doe");
    expect(detection.authorByPath["public/2026/01/marco-post/index.html"]).toBe("marco-ruiz");
    expect(detection.authorByPath["public/author/noor-haddad/index.html"]).toBe("noor-haddad");
    expect(detection.authorByPath["public/index.html"]).toBeUndefined();
    expect(detection.authorByPath["public/category/news/index.html"]).toBeUndefined();
    expect(bySlug.get("jane-doe")!.postPaths).toContain("public/2026/01/jane-post/index.html");
  });
  it("organization email is never attributed to a person", () => {
    const files = [{
      path: "public/author/solo/index.html",
      content: `<html><head><title>Solo</title><script type="application/ld+json">
        {"@graph":[{"@type":"Organization","name":"Org","email":"org@example.com"},
        {"@type":"Person","@id":"/author/solo","name":"Solo Person"}]}</script></head>
        <body class="author"><h1>Solo Person</h1></body></html>`,
    }];
    const [solo] = detectAuthors(files).authors;
    expect(solo!.publicEmail).toBeUndefined();
    expect(solo!.displayName).toBe("Solo Person");
  });
  it("meta-author name-only profile dedupes into slug profile", () => {
    const files = [
      { path: "public/author/jane-doe/index.html",
        content: `<html><body class="author"><h1>Jane Doe</h1></body></html>` },
      { path: "public/2026/02/x/index.html",
        content: `<html><head><meta name="author" content="Jane Doe"></head>
          <body class="single single-post"><h1>X</h1></body></html>` },
    ];
    const d = detectAuthors(files);
    expect(d.authors.map((a) => a.slug)).toEqual(["jane-doe"]);
    expect(d.authorByPath["public/2026/02/x/index.html"]).toBe("jane-doe");
  });
  it("slugify + initials", () => {
    expect(slugifyAuthor("Trenten Hewitt")).toBe("trenten-hewitt");
    expect(slugifyAuthor("StanleyG")).toBe("stanleyg");
  });
});

describe("sanitizing for settings.json", () => {
  it("passwords and private emails can never ride along", () => {
    const clean = sanitizeAuthorProfile({
      slug: "jane-doe", displayName: "Jane Doe", role: "author",
      password: "hunter2", user_pass: "$P$hash", email: "private@example.com",
      publicEmail: "not-an-email", socials: { github: "https://github.com/x", evil: "javascript:alert(1)" },
      avatar: { url: "https://user:pass@cdn.example.com/a.png", source: "remote" },
      sources: [], postPaths: [],
    } as unknown);
    const json = JSON.stringify(clean);
    expect(json).not.toContain("hunter2");
    expect(json).not.toContain("private@example.com");
    expect(json).not.toContain("javascript:");
    expect(json).not.toContain("user:pass");
    expect(clean!.publicEmail).toBeUndefined();
  });
  it("role allowlist + dedupe by slug", () => {
    const authors = sanitizeAuthors([
      { slug: "a", displayName: "A", role: "superadmin", socials: {}, sources: [], postPaths: [] },
      { slug: "a", displayName: "A2", role: "author", socials: {}, sources: [], postPaths: [] },
    ]);
    expect(authors).toHaveLength(1);
    expect(authors[0]!.role).toBe("contributor");
  });
});

describe("settings.json preservation + round-trip stability", () => {
  it("inferred profile carries authors; serialize/parse lossless", () => {
    const inferred = inferSettingsFromExport(fixtureFiles);
    expect(inferred.authors.map((a) => a.slug))
      .toEqual(["jane-doe", "marco-ruiz", "noor-haddad"]);
    const once = serializeProfile(inferred);
    expect(serializeProfile(parseProfile(once)!)).toBe(once);
    expect(once).toContain("jane-doe.png");
    expect(once).not.toContain("password");
  });
  it("captured-from-WP merge is idempotent: unedited publish = no diff", () => {
    const inferred = inferSettingsFromExport(fixtureFiles);
    // Simulate WP capture after restoring the inferred profiles:
    // same fields, sources gain "captured", selection persisted.
    const captured = emptyProfile("captured");
    captured.authors = inferred.authors.map((a): AuthorProfile => ({
      ...a, sources: [...a.sources, "captured"].sort(),
    }));
    captured.authorSelection = "jane-doe";
    const merged = mergeProfiles(inferred, captured);
    const published = serializeProfile(merged);
    // Next pull: infer again, merge with the published profile.
    const repulled = mergeProfiles(
      inferSettingsFromExport(fixtureFiles), parseProfile(published));
    expect(serializeProfile(repulled)).toBe(published);
    expect(settingsProfileChange(published, repulled)).toBeNull();
    expect(repulled.authorSelection).toBe("jane-doe");
  });
  it("mergeAuthors: captured wins, inferred fills gaps", () => {
    const merged = mergeAuthors(detection.authors, [{
      slug: "jane-doe", displayName: "Jane D.", role: "editor",
      socials: {}, sources: ["captured"], postPaths: [],
    }]);
    const jane = merged.find((a) => a.slug === "jane-doe")!;
    expect(jane.displayName).toBe("Jane D.");
    expect(jane.role).toBe("editor"); // captured role preserved
    expect(jane.avatar?.path).toContain("jane-doe.png"); // inferred pfp kept
    expect(jane.postPaths.length).toBeGreaterThan(0);
  });
});

describe("WordPress restore/import PHP contract", () => {
  it("restore delegates to core class, payload scrubbed", () => {
    const php = buildRestoreAuthorsPhp(detection.authors,
      { selection: "jane-doe", source: "inferred" });
    expect(php).toContain("StanPress_Authors::restore_profiles");
    const payload = php.match(/base64_decode\('([^']+)'\)/)![1]!;
    const decoded = Buffer.from(payload, "base64").toString("utf8");
    expect(decoded).toContain("jane-doe");
    expect(decoded).not.toContain("password");
  });
  it("page imports carry authorSlug; import PHP assigns post_author", () => {
    const pages = buildPageImports(fixtureFiles);
    const janePost = pages.find((p) => p.path.includes("jane-post"))!;
    expect(janePost.authorSlug).toBe("jane-doe");
    const home = pages.find((p) => p.path === "public/index.html")!;
    expect(home.authorSlug).toBeUndefined();
    const php = buildImportPhp(pages, "Fixture");
    expect(php).toContain("get_user_by('slug', $p['authorSlug'])");
    expect(php).toContain("$arr['post_author'] = $author->ID");
  });
  it("overlay switcher is local-only gated, labeled, switch-back present", () => {
    const php = readFileSync(join(process.cwd(),
      "wordpress/overlay/wp-includes/stanpress/authors.php"), "utf8");
    expect(php).toContain("STANPRESS_AUTO_ADMIN");
    expect(php).toContain("switching_allowed");
    expect(php).toContain("Local Playground only — no password");
    expect(php).toContain("admin_bar_menu");
    expect(php).toContain("users_screen_switcher");
    expect(php).toContain("wp_generate_password( 32");
    expect(php).toContain("stanpress.local");
    // Handler refuses before any cookie work when gate is off.
    const handler = php.slice(php.indexOf("function handle_switch"));
    expect(handler.indexOf("switching_allowed"))
      .toBeLessThan(handler.indexOf("wp_set_auth_cookie"));
  });
});
