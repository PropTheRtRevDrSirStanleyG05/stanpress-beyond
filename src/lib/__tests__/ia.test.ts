import { describe, expect, it, vi } from "vitest";
import {
  buildEmbedMarkup, buildUploadRequest, generateIdentifier, hotlinkUrl,
  iaLogin, isValidIdentifier, mediaKind, parseIaKeys, sanitizeIdentifier,
} from "../ia";

const keys = { access: "ACCESS", secret: "SECRET" };

describe("xauth login", () => {
  it("posts email/password to xauthn and returns only S3 keys", async () => {
    const fn = vi.fn(async () => new Response(JSON.stringify({
      success: true,
      values: { screenname: "stanley", email: "s@example.com",
                s3: { access: "A1", secret: "S1" } },
    }), { status: 200 }));
    const result = await iaLogin("s@example.com", "hunter2", fn);
    expect(result).toEqual({ access: "A1", secret: "S1", screenname: "stanley", email: "s@example.com" });
    expect(JSON.stringify(result)).not.toContain("hunter2");
    const [url, init] = fn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://archive.org/services/xauthn/?op=login");
    expect(init.body as string).toContain("email=s%40example.com");
  });
  it("parseIaKeys handles alternate nestings and failure", () => {
    expect(parseIaKeys({ s3: { access: "a", secret: "b" } }).access).toBe("a");
    expect(() => parseIaKeys({ success: false, values: { reason: "bad password" } }))
      .toThrow(/bad password/);
    expect(() => parseIaKeys({ success: true, values: {} })).toThrow(/no S3 keys/);
  });
});

describe("identifiers", () => {
  it("sanitizes and validates", () => {
    expect(sanitizeIdentifier("My Cool Video!! 2026")).toBe("my-cool-video-2026");
    expect(isValidIdentifier("my-cool-video-2026")).toBe(true);
    expect(isValidIdentifier("Bad ID")).toBe(false);
    expect(() => sanitizeIdentifier("ab")).toThrow(/too short/);
    expect(generateIdentifier("Hello World", "abc123xyz")).toBe("hello-world-abc123xy");
  });
});

describe("S3 upload request builder", () => {
  it("builds LOW-auth PUT with auto-make-bucket and metadata headers", () => {
    const req = buildUploadRequest({
      identifier: "My Item", filename: "my video.mp4", keys,
      contentType: "video/mp4",
      metadata: { title: "My Video", mediatype: "movies", subject: ["cats", "dogs"] },
    });
    expect(req.method).toBe("PUT");
    expect(req.url).toBe("https://s3.us.archive.org/my-item/my%20video.mp4");
    expect(req.headers.Authorization).toBe("LOW ACCESS:SECRET");
    expect(req.headers["x-amz-auto-make-bucket"]).toBe("1");
    expect(req.headers["x-amz-meta-title"]).toBe("My Video");
    expect(req.headers["x-amz-meta-mediatype"]).toBe("movies");
    expect(req.headers["x-amz-meta01-subject"]).toBe("cats");
    expect(req.headers["x-amz-meta02-subject"]).toBe("dogs");
    expect(req.headers["Content-Type"]).toBe("video/mp4");
  });
  it("URI-encodes non-ASCII metadata", () => {
    const req = buildUploadRequest({
      identifier: "item-one", filename: "f.txt", keys, metadata: { title: "café" },
    });
    expect(req.headers["x-amz-meta-title"]).toMatch(/^uri\(/);
  });
});

describe("hotlink + embed", () => {
  it("builds download hotlink", () => {
    expect(hotlinkUrl("my-item", "a b.mp4"))
      .toBe("https://archive.org/download/my-item/a%20b.mp4");
  });
  it("classifies media kinds", () => {
    expect(mediaKind("x.MP4")).toBe("video");
    expect(mediaKind("x.mp3")).toBe("audio");
    expect(mediaKind("x.png")).toBe("image");
    expect(mediaKind("x.zip")).toBe("file");
  });
  it("video embed has preload=metadata, controls, poster", () => {
    const html = buildEmbedMarkup({
      identifier: "my-item", filename: "v.mp4", poster: "/p.jpg", width: 640,
    });
    expect(html).toContain('<video preload="metadata" controls poster="/p.jpg" width="640"');
    expect(html).toContain("https://archive.org/download/my-item/v.mp4");
  });
  it("audio + image embeds (alt, lazy, fallback)", () => {
    expect(buildEmbedMarkup({ identifier: "my-item", filename: "a.mp3" }))
      .toContain('<audio preload="metadata" controls');
    const img = buildEmbedMarkup({ identifier: "my-item", filename: "cat-pic.jpg" });
    expect(img).toContain('alt="cat pic"');
    expect(img).toContain('loading="lazy"');
    expect(img).toContain("onerror=");
  });
  it("escapes caption/alt", () => {
    const html = buildEmbedMarkup({
      identifier: "my-item", filename: "v.mp4", caption: "<script>x</script>",
    });
    expect(html).not.toContain("<script>x");
    expect(html).toContain("&lt;script&gt;");
  });
});
