import { describe, expect, it, vi } from "vitest";
import {
  advancedSearchUrl,
  buildUploaderQuery,
  handleIaBridgeRequest,
  iaAccountEmail,
  iaFeaturedImageRequest,
  iaGalleryDescriptor,
  iaInsertDescriptor,
  iaInsertHtml,
  isAllowedIaBridgeOrigin,
  isHiddenIaFile,
  listIaItemFiles,
  listOwnIaItems,
  parseAdvancedSearch,
  parseItemFiles,
  parseS3BucketList,
} from "../iaBrowse";
import type { FetchFn } from "../types";

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

describe("uploader query", () => {
  it("queries own uploads by account email", () => {
    expect(buildUploaderQuery("stanley@example.com")).toBe(
      'uploader:"stanley@example.com"',
    );
  });

  it("narrows with search words over title/identifier and escapes quotes", () => {
    const q = buildUploaderQuery('a"b@example.com', 'cat "video"');
    expect(q).toContain('uploader:"a\\"b@example.com"');
    expect(q).toContain('title:("cat"*)');
    expect(q).toContain('identifier:("cat"*)');
  });

  it("builds a paginated advancedsearch URL", () => {
    const url = new URL(advancedSearchUrl({ email: "s@example.com", page: 3, rows: 24 }));
    expect(url.origin + url.pathname).toBe("https://archive.org/advancedsearch.php");
    expect(url.searchParams.get("q")).toBe('uploader:"s@example.com"');
    expect(url.searchParams.get("page")).toBe("3");
    expect(url.searchParams.get("rows")).toBe("24");
    expect(url.searchParams.get("output")).toBe("json");
    expect(url.searchParams.getAll("fl[]")).toContain("identifier");
  });
});

describe("parseAdvancedSearch", () => {
  it("maps docs to items with thumbnails and total", () => {
    const { items, total } = parseAdvancedSearch({
      response: {
        numFound: 42,
        docs: [
          {
            identifier: "my-cat-video",
            title: "My Cat Video",
            mediatype: "movies",
            publicdate: "2026-12-01T00:00:00Z",
            creator: ["Stanley"],
          },
          { title: "no identifier — dropped" },
        ],
      },
    });
    expect(total).toBe(42);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      identifier: "my-cat-video",
      title: "My Cat Video",
      mediatype: "movies",
      creator: "Stanley",
      thumbnailUrl: "https://archive.org/services/img/my-cat-video",
    });
  });

  it("tolerates empty/garbage responses", () => {
    expect(parseAdvancedSearch(null)).toEqual({ items: [], total: 0 });
    expect(parseAdvancedSearch({})).toEqual({ items: [], total: 0 });
  });
});

describe("parseS3BucketList", () => {
  it("extracts bucket names as identifiers, deduped", () => {
    const xml =
      "<ListAllMyBucketsResult><Buckets>" +
      "<Bucket><Name>item-one</Name></Bucket>" +
      "<Bucket><Name>item-two</Name></Bucket>" +
      "<Bucket><Name>item-one</Name></Bucket>" +
      "</Buckets></ListAllMyBucketsResult>";
    expect(parseS3BucketList(xml)).toEqual(["item-one", "item-two"]);
  });
});

describe("parseItemFiles", () => {
  const payload = {
    metadata: { title: "Beach Day", mediatype: "image", uploader: "s@example.com" },
    files: [
      { name: "__ia_thumb.jpg", source: "original", format: "JPEG Thumb", size: "100" },
      { name: "beach day photo.jpg", source: "original", format: "JPEG", size: "204800" },
      { name: "beach day photo_thumb.jpg", source: "derivative", format: "JPEG Thumb", size: "5000" },
      { name: "clip.mp4", source: "original", format: "h.264", size: "10485760" },
      { name: "song.mp3", source: "original", format: "VBR MP3", size: "3145728" },
      { name: "notes.pdf", source: "original", format: "Text PDF", size: "10240" },
      { name: "item_files.xml", source: "metadata", format: "Metadata", size: "900" },
      { name: "item_archive.torrent", source: "metadata", format: "Archive BitTorrent", size: "800" },
    ],
  };

  it("keeps insertable media, hides IA bookkeeping, encodes hotlinks", () => {
    const item = parseItemFiles("beach-day", payload);
    expect(item.title).toBe("Beach Day");
    expect(item.hiddenCount).toBe(4);
    expect(item.files.map((f) => f.filename)).toEqual([
      "beach day photo.jpg",
      "clip.mp4",
      "song.mp3",
      "notes.pdf",
    ]);
    const photo = item.files[0]!;
    expect(photo.url).toBe(
      "https://archive.org/download/beach-day/beach%20day%20photo.jpg",
    );
    expect(photo.kind).toBe("image");
    expect(photo.alt).toBe("Beach Day");
    expect(photo.sizeLabel).toBe("200 KB");
    expect(item.files[1]!.thumbnailUrl).toBe(
      "https://archive.org/services/img/beach-day",
    );
  });

  it("handles items with no media files", () => {
    const item = parseItemFiles("empty-item", {
      metadata: { title: "Empty" },
      files: [{ name: "empty_files.xml", source: "metadata" }],
    });
    expect(item.files).toEqual([]);
    expect(item.hiddenCount).toBe(1);
  });

  it("isHiddenIaFile covers derivatives and metadata", () => {
    expect(isHiddenIaFile("x_thumb.jpg", "derivative")).toBe(true);
    expect(isHiddenIaFile("x.mp4", "original")).toBe(false);
    expect(isHiddenIaFile("anything.txt", "metadata")).toBe(true);
  });
});

describe("insert descriptors (hotlink, no attachment)", () => {
  const item = parseItemFiles("beach-day", {
    metadata: { title: "Beach Day" },
    files: [
      { name: "photo.jpg", source: "original", format: "JPEG", size: "10" },
      { name: "clip.mp4", source: "original", format: "h.264", size: "10" },
      { name: "song.mp3", source: "original", format: "MP3", size: "10" },
      { name: "doc.pdf", source: "original", format: "PDF", size: "10" },
      { name: "data.zip", source: "original", format: "ZIP", size: "10" },
    ],
  });
  const byName = Object.fromEntries(item.files.map((f) => [f.filename, f])) as Record<string, (typeof item.files)[number]>;

  it("image -> core/image with hotlink URL and alt, no id", () => {
    const d = iaInsertDescriptor(byName["photo.jpg"]!);
    expect(d.block).toBe("core/image");
    expect(d.attributes).toMatchObject({
      url: "https://archive.org/download/beach-day/photo.jpg",
      alt: "Beach Day",
    });
    expect(d.attributes).not.toHaveProperty("id");
    expect(d.attachment).not.toHaveProperty("id");
    expect(d.attachment.url).toBe(d.attributes.url);
  });

  it("video/audio/pdf/other map to their blocks", () => {
    expect(iaInsertDescriptor(byName["clip.mp4"]!)).toMatchObject({
      block: "core/video",
      attributes: { src: "https://archive.org/download/beach-day/clip.mp4" },
    });
    expect(iaInsertDescriptor(byName["song.mp3"]!).block).toBe("core/audio");
    expect(iaInsertDescriptor(byName["doc.pdf"]!).block).toBe("core/file");
    const link = iaInsertDescriptor(byName["data.zip"]!);
    expect(link.block).toBe("core/paragraph");
    expect(String(link.attributes.content)).toContain(
      "https://archive.org/download/beach-day/data.zip",
    );
  });

  it("gallery -> core/gallery inner core/image hotlinks, no ids", () => {
    const g = iaGalleryDescriptor([byName["photo.jpg"]!, byName["clip.mp4"]!]);
    expect(g.block).toBe("core/gallery");
    expect(g.innerBlocks).toHaveLength(1); // video dropped
    expect(g.innerBlocks[0]).toMatchObject({
      block: "core/image",
      attributes: {
        url: "https://archive.org/download/beach-day/photo.jpg",
        alt: "Beach Day",
      },
    });
    expect(g.innerBlocks[0]!.attributes).not.toHaveProperty("id");
    expect(g.attachments[0]).not.toHaveProperty("id");
  });

  it("featured image -> hotlink meta request, no attachment id", () => {
    expect(iaFeaturedImageRequest(byName["photo.jpg"]!, 42)).toEqual({
      post_id: 42,
      url: "https://archive.org/download/beach-day/photo.jpg",
      alt: "Beach Day",
    });
    expect(iaFeaturedImageRequest(byName["clip.mp4"]!, 42)).toBeNull();
    expect(iaFeaturedImageRequest(byName["photo.jpg"]!, 0)).toBeNull();
  });

  it("classic HTML escapes and hotlinks", () => {
    expect(iaInsertHtml(byName["photo.jpg"]!)).toBe(
      '<img src="https://archive.org/download/beach-day/photo.jpg" alt="Beach Day" />',
    );
    expect(iaInsertHtml(byName["clip.mp4"]!)).toContain("<video controls");
  });
});

describe("listOwnIaItems", () => {
  it("uses advancedsearch when the account email is known", async () => {
    const fetchFn = vi.fn<FetchFn>(async () =>
      jsonResponse({
        response: { numFound: 1, docs: [{ identifier: "a-item", title: "A", mediatype: "image" }] },
      }),
    );
    const page = await listOwnIaItems(
      { email: "s@example.com", keys: { access: "A", secret: "S" } },
      { fetchFn },
    );
    expect(page.source).toBe("search");
    expect(page.items[0]!.identifier).toBe("a-item");
    const url = String(fetchFn.mock.calls[0]![0]);
    expect(url).toContain("advancedsearch.php");
    expect(decodeURIComponent(url)).toContain('uploader:"s@example.com"');
    // Keys are never sent on the public search route.
    const init = fetchFn.mock.calls[0]![1] as RequestInit;
    expect(JSON.stringify(init.headers)).not.toContain("LOW");
  });

  it("falls back to the S3 bucket list with manual keys only", async () => {
    const fetchFn = vi.fn<FetchFn>(async () =>
      new Response(
        "<ListAllMyBucketsResult><Buckets><Bucket><Name>zeta-item</Name></Bucket>" +
          "<Bucket><Name>alpha-item</Name></Bucket></Buckets></ListAllMyBucketsResult>",
        { status: 200 },
      ),
    );
    const page = await listOwnIaItems(
      { keys: { access: "AK", secret: "SK" } },
      { fetchFn, search: "alpha" },
    );
    expect(page.source).toBe("buckets");
    expect(page.total).toBe(1);
    expect(page.items[0]!.identifier).toBe("alpha-item");
    const init = fetchFn.mock.calls[0]![1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toBe("LOW AK:SK");
  });

  it("retries rate limits then succeeds; plain error after retries", async () => {
    let calls = 0;
    const flaky = vi.fn<FetchFn>(async () => {
      calls++;
      return calls < 3
        ? new Response("slow down", { status: 429 })
        : jsonResponse({ response: { numFound: 0, docs: [] } });
    });
    const page = await listOwnIaItems(
      { email: "s@example.com" },
      { fetchFn: flaky, sleep: async () => {}, random: () => 0.5 },
    );
    expect(page.total).toBe(0);
    expect(calls).toBe(3);

    const alwaysDown = vi.fn<FetchFn>(async () => new Response("err", { status: 503 }));
    await expect(
      listOwnIaItems(
        { email: "s@example.com" },
        { fetchFn: alwaysDown, sleep: async () => {}, random: () => 0.5 },
      ),
    ).rejects.toMatchObject({ code: "server" });
  });

  it("empty account is an empty page, not an error", async () => {
    const fetchFn = vi.fn<FetchFn>(async () =>
      jsonResponse({ response: { numFound: 0, docs: [] } }),
    );
    const page = await listOwnIaItems({ email: "new@example.com" }, { fetchFn });
    expect(page).toMatchObject({ items: [], total: 0 });
  });
});

describe("listIaItemFiles", () => {
  it("fetches metadata and parses files", async () => {
    const fetchFn = vi.fn<FetchFn>(async () =>
      jsonResponse({
        metadata: { title: "T", mediatype: "movies" },
        files: [{ name: "v.mp4", source: "original", format: "h.264", size: "5" }],
      }),
    );
    const item = await listIaItemFiles("my-item", { fetchFn });
    expect(item.files[0]!.url).toBe("https://archive.org/download/my-item/v.mp4");
    expect(String(fetchFn.mock.calls[0]![0])).toBe("https://archive.org/metadata/my-item");
  });

  it("rejects bogus identifiers without a request", async () => {
    const fetchFn = vi.fn<FetchFn>(async () => jsonResponse({}));
    await expect(listIaItemFiles("../etc", { fetchFn })).rejects.toMatchObject({
      code: "invalid_identifier",
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("host bridge", () => {
  const signedIn = { email: "s@example.com", keys: { access: "AK", secret: "SK" } };

  it("status reports signed-in without leaking keys", async () => {
    const res = await handleIaBridgeRequest(
      { source: "stanpress-ia-media", type: "status", id: "1" },
      signedIn,
    );
    expect(res).toMatchObject({ ok: true, signedIn: true, accountLabel: "s@example.com" });
    expect(JSON.stringify(res)).not.toContain("SK");
    expect(JSON.stringify(res)).not.toContain("AK");
  });

  it("signed-out list returns signedIn:false (tab shows sign-in state)", async () => {
    const res = await handleIaBridgeRequest(
      { source: "stanpress-ia-media", type: "list-items", id: "2" },
      null,
    );
    expect(res).toMatchObject({ ok: false, signedIn: false });
  });

  it("list-items round-trips through mocked IA and never includes keys", async () => {
    const fetchFn = vi.fn<FetchFn>(async () =>
      jsonResponse({
        response: {
          numFound: 1,
          docs: [{ identifier: "a-item", title: "A", mediatype: "image" }],
        },
      }),
    );
    const res = await handleIaBridgeRequest(
      { source: "stanpress-ia-media", type: "list-items", id: "3", page: 1 },
      signedIn,
      { fetchFn },
    );
    expect(res.ok).toBe(true);
    expect(res.page?.items[0]?.identifier).toBe("a-item");
    expect(JSON.stringify(res)).not.toContain("SK");
  });

  it("IA failures come back as plain language, not throws", async () => {
    const fetchFn = vi.fn<FetchFn>(async () => {
      throw new Error("fetch failed");
    });
    const res = await handleIaBridgeRequest(
      { source: "stanpress-ia-media", type: "list-items", id: "4" },
      signedIn,
      { fetchFn, sleep: async () => {}, random: () => 0.5 },
    );
    expect(res.ok).toBe(false);
    expect(res.error?.code).toBe("network");
    expect(res.error?.nextStep).toBeTruthy();
  });

  it("open-media-screen navigates host-side", async () => {
    const onOpenMediaScreen = vi.fn();
    const res = await handleIaBridgeRequest(
      { source: "stanpress-ia-media", type: "open-media-screen", id: "5" },
      null,
      { onOpenMediaScreen },
    );
    expect(res.ok).toBe(true);
    expect(onOpenMediaScreen).toHaveBeenCalledOnce();
  });

  it("upload-file uploads new media host-side and returns a hotlink file", async () => {
    const calls: Array<{ url: string; method: string; auth?: string }> = [];
    const fetchFn = vi.fn<FetchFn>(async (url, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url: String(url), method: init?.method ?? "GET", auth: headers.Authorization });
      if (String(url).includes("/metadata/")) return new Response("{}", { status: 404 });
      return new Response("", { status: 200 });
    });
    const bytes = new TextEncoder().encode("fake-jpeg-bytes").buffer as ArrayBuffer;
    const res = await handleIaBridgeRequest(
      {
        source: "stanpress-ia-media",
        type: "upload-file",
        id: "6",
        filename: "new photo.jpg",
        contentType: "image/jpeg",
        bytes,
      },
      signedIn,
      { fetchFn, sleep: async () => {}, random: () => 0.5 },
    );
    expect(res.ok).toBe(true);
    expect(res.file?.kind).toBe("image");
    expect(res.file?.url).toMatch(
      /^https:\/\/archive\.org\/download\/new-photo\/new%20photo\.jpg$/,
    );
    // Identifier check is public; the PUT carries LOW auth host-side only.
    const put = calls.find((c) => c.method === "PUT");
    expect(put?.url).toContain("s3.us.archive.org/new-photo/");
    expect(put?.auth).toBe("LOW AK:SK");
    expect(JSON.stringify(res)).not.toContain("SK");
  });

  it("upload-file signed out returns signedIn:false and uploads nothing", async () => {
    const fetchFn = vi.fn<FetchFn>(async () => new Response("", { status: 200 }));
    const res = await handleIaBridgeRequest(
      {
        source: "stanpress-ia-media",
        type: "upload-file",
        id: "7",
        filename: "x.jpg",
        bytes: new ArrayBuffer(4),
      },
      null,
      { fetchFn },
    );
    expect(res).toMatchObject({ ok: false, signedIn: false });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("origin allowlist is the Playground loopback only by default", () => {
    expect(isAllowedIaBridgeOrigin("http://127.0.0.1:5400")).toBe(true);
    expect(isAllowedIaBridgeOrigin("https://evil.example")).toBe(false);
    expect(isAllowedIaBridgeOrigin("http://127.0.0.1:47820")).toBe(false);
    expect(
      isAllowedIaBridgeOrigin("https://playground.wordpress.net", [
        "https://playground.wordpress.net",
      ]),
    ).toBe(true);
  });

  it("account email prefers keys email, ignores screenname-only", () => {
    expect(iaAccountEmail({ keys: { access: "A", secret: "S", email: "k@example.com" } })).toBe(
      "k@example.com",
    );
    expect(iaAccountEmail({ email: "not-an-email" })).toBe("");
    expect(iaAccountEmail(null)).toBe("");
  });
});
