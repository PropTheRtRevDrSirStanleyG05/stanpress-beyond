import { describe, it, expect } from "vitest";
import { hubDownloadUrl, hubInstallBlueprintStep, searchHubPlugins, assertHubSlug } from "../hub";
import type { FetchFn } from "../types";

describe("hub themes/plugins", () => {
  it("builds canonical downloads.wordpress.org URLs", () => {
    expect(hubDownloadUrl("plugin", "akismet", "5.3")).toBe("https://downloads.wordpress.org/plugin/akismet.5.3.zip");
    expect(hubDownloadUrl("theme", "twentytwentyfive")).toBe("https://downloads.wordpress.org/theme/twentytwentyfive.zip");
  });
  it("rejects bad slugs", () => {
    expect(() => assertHubSlug("../evil")).toThrow();
    expect(() => hubDownloadUrl("plugin", "a b")).toThrow();
  });
  it("blueprint steps install into local instance only", () => {
    expect(hubInstallBlueprintStep("plugin", { slug: "akismet", downloadLink: hubDownloadUrl("plugin", "akismet") }))
      .toMatchObject({ step: "installPlugin", options: { activate: true } });
    expect(hubInstallBlueprintStep("theme", { slug: "astra", downloadLink: hubDownloadUrl("theme", "astra") }))
      .toMatchObject({ step: "installTheme", options: { activate: false } });
    expect(() => hubInstallBlueprintStep("plugin", { slug: "x", downloadLink: "https://evil.example/x.zip" })).toThrow();
  });
  it("searches hub via api.wordpress.org", async () => {
    const fetchFn: FetchFn = async (input) => {
      expect(String(input)).toContain("api.wordpress.org/plugins/info/1.2/");
      return new Response(JSON.stringify({ plugins: [{ slug: "akismet", name: "Akismet", version: "5.3", author: "Automattic", rating: 90, active_installs: 5000000, download_link: "https://downloads.wordpress.org/plugin/akismet.5.3.zip", short_description: "Spam <b>protection</b>" }] }), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    const items = await searchHubPlugins(fetchFn, "spam");
    expect(items).toHaveLength(1);
    expect(items[0]?.description).toBe("Spam protection");
    expect(items[0]?.activeInstalls).toBe(5000000);
  });
});
