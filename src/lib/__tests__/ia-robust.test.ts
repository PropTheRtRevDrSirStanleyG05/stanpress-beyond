import { describe, expect, it, vi } from "vitest";
import {
  IaError, IaUploadQueue, buildEmbedMarkup, checkIdentifierExists,
  checkUploadLimit, defaultMetadata, describeFileForUpload, describeIaError,
  iaBackoffMs, iaCodeFromReason, iaCodeFromStatus, iaLogin, iaUpload,
  inferMediatype, mediaKind, suggestIdentifier, validateIaKeys,
  validateMetadata, verifyHotlink,
} from "../ia";

const keys = { access: "ACCESS", secret: "SECRET" };
const noSleep = async () => {};
const zeroRandom = () => 0;

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

describe("error taxonomy", () => {
  it("maps statuses by context", () => {
    expect(iaCodeFromStatus(429)).toBe("rate_limited");
    expect(iaCodeFromStatus(413)).toBe("upload_too_large");
    expect(iaCodeFromStatus(409)).toBe("identifier_taken");
    expect(iaCodeFromStatus(503)).toBe("server");
    expect(iaCodeFromStatus(403, "s3")).toBe("invalid_keys");
    expect(iaCodeFromStatus(401, "login")).toBe("bad_credentials");
    expect(iaCodeFromStatus(400)).toBe("unknown");
  });
  it("maps reason text, two-factor first", () => {
    expect(iaCodeFromReason("two-factor authentication required")).toBe("two_factor");
    expect(iaCodeFromReason("Please enter your authenticator code")).toBe("two_factor");
    expect(iaCodeFromReason("bad password")).toBe("bad_credentials");
    expect(iaCodeFromReason("SlowDown")).toBe("rate_limited");
    expect(iaCodeFromReason("BucketAlreadyExists")).toBe("identifier_taken");
    expect(iaCodeFromReason("EntityTooLarge")).toBe("upload_too_large");
    expect(iaCodeFromReason("InvalidAccessKeyId")).toBe("invalid_keys");
    expect(iaCodeFromReason("something else entirely")).toBeUndefined();
  });
  it("describeIaError gives plain title/message/nextStep for every code", () => {
    for (const code of [
      "bad_credentials", "two_factor", "invalid_keys", "identifier_taken",
      "upload_too_large", "rate_limited", "network", "timeout", "server", "unknown",
    ] as const) {
      const d = describeIaError(new IaError("raw detail", undefined, code));
      expect(d.code).toBe(code);
      expect(d.title.length).toBeGreaterThan(3);
      expect(d.message).toBe("raw detail");
      expect(d.nextStep.length).toBeGreaterThan(10);
    }
    expect(describeIaError(new Error("fetch failed")).code).toBe("network");
    expect(describeIaError("nope").code).toBe("unknown");
    expect(new IaError("x", 503).retryable).toBe(true);
    expect(new IaError("x", 403).retryable).toBe(false);
  });
  it("backoff grows, jitters, and honours Retry-After with a cap", () => {
    expect(iaBackoffMs({ attempt: 0, baseMs: 500, random: zeroRandom })).toBe(250);
    expect(iaBackoffMs({ attempt: 1, baseMs: 500, random: zeroRandom })).toBe(500);
    expect(iaBackoffMs({ attempt: 9, baseMs: 500, capMs: 8000, random: () => 1 })).toBe(8000);
    expect(iaBackoffMs({ attempt: 0, retryAfterMs: 3000 })).toBe(3000);
    expect(iaBackoffMs({ attempt: 0, retryAfterMs: 999_000 })).toBe(60_000);
  });
});

describe("iaLogin failures", () => {
  it("maps xauth reason to two_factor / bad_credentials", async () => {
    const twoFactor = vi.fn(async () =>
      jsonResponse({ success: false, values: { reason: "two-factor code required" } }));
    await expect(iaLogin("s@example.com", "pw", twoFactor))
      .rejects.toMatchObject({ code: "two_factor" });
    const bad = vi.fn(async () =>
      jsonResponse({ success: false, values: { reason: "bad password" } }));
    await expect(iaLogin("s@example.com", "pw", bad))
      .rejects.toMatchObject({ code: "bad_credentials" });
  });
  it("maps HTTP 429/503 and network failures", async () => {
    await expect(iaLogin("s@example.com", "pw", async () => new Response("slow", { status: 429 })))
      .rejects.toMatchObject({ code: "rate_limited", status: 429 });
    await expect(iaLogin("s@example.com", "pw", async () => new Response("oops", { status: 503 })))
      .rejects.toMatchObject({ code: "server" });
    await expect(iaLogin("s@example.com", "pw", async () => { throw new TypeError("fetch failed"); }))
      .rejects.toMatchObject({ code: "network" });
  });
  it("times out even if fetch ignores the abort signal", async () => {
    const hanging = () => new Promise<Response>(() => {});
    await expect(iaLogin("s@example.com", "pw", hanging, { timeoutMs: 20 }))
      .rejects.toMatchObject({ code: "timeout" });
  });
  it("honours caller cancellation and rejects empty credentials offline", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(iaLogin("s@example.com", "pw", async () => jsonResponse({}), { signal: controller.signal }))
      .rejects.toMatchObject({ code: "cancelled" });
    const fn = vi.fn(async () => jsonResponse({}));
    await expect(iaLogin("", "", fn)).rejects.toMatchObject({ code: "bad_credentials" });
    expect(fn).not.toHaveBeenCalled();
  });
});

describe("key validation + upload limit", () => {
  it("validateIaKeys: 200 ok, 403 invalid, missing keys offline, network soft-fails", async () => {
    const okFn = vi.fn(async () => new Response("<ListAllMyBucketsResult/>", { status: 200 }));
    await expect(validateIaKeys(keys, okFn)).resolves.toMatchObject({ ok: true, status: 200 });
    const [url, init] = okFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://s3.us.archive.org/");
    expect((init.headers as Record<string, string>).Authorization).toBe("LOW ACCESS:SECRET");

    await expect(validateIaKeys(keys, async () => new Response("denied", { status: 403 })))
      .resolves.toMatchObject({ ok: false, code: "invalid_keys" });
    await expect(validateIaKeys(keys, async () => new Response("?", { status: 418 })))
      .resolves.toMatchObject({ ok: false, code: "unknown" });
    const never = vi.fn(async () => new Response(""));
    await expect(validateIaKeys({ access: "", secret: "" }, never))
      .resolves.toMatchObject({ ok: false, code: "invalid_keys" });
    expect(never).not.toHaveBeenCalled();
    await expect(validateIaKeys(keys, async () => { throw new TypeError("fetch failed"); }))
      .resolves.toMatchObject({ ok: false, code: "network" });
  });
  it("checkUploadLimit parses IA JSON defensively and never throws on shape", async () => {
    const fn = vi.fn(async () => jsonResponse({ bucket_limit: 100, over_limit: 0, detail: "fine" }));
    await expect(checkUploadLimit(keys, "my-item", fn))
      .resolves.toMatchObject({ ok: true, overLimit: false, bucketLimit: 100, detail: "fine" });
    expect((fn.mock.calls[0] as unknown as [string])[0])
      .toBe("https://s3.us.archive.org/my-item?check_limit=1");

    await expect(checkUploadLimit(keys, "my-item", async () =>
      jsonResponse({ over_limit: 1, detail: "too many concurrent uploads" })))
      .resolves.toMatchObject({ ok: false, overLimit: true, code: "rate_limited" });
    // Weird shapes: string numbers, non-JSON, empty object, network error.
    await expect(checkUploadLimit(keys, "my-item", async () =>
      jsonResponse({ bucket_limit: "42", over_limit: "1" })))
      .resolves.toMatchObject({ overLimit: true, bucketLimit: 42 });
    await expect(checkUploadLimit(keys, "my-item", async () => new Response("<html>", { status: 200 })))
      .resolves.toMatchObject({ ok: true, overLimit: false });
    await expect(checkUploadLimit(keys, "my-item", async () => jsonResponse({})))
      .resolves.toMatchObject({ ok: true });
    await expect(checkUploadLimit(keys, "my-item", async () => new Response("denied", { status: 403 })))
      .resolves.toMatchObject({ ok: false, code: "invalid_keys" });
    await expect(checkUploadLimit(keys, "my-item", async () => { throw new Error("down"); }))
      .resolves.toMatchObject({ ok: false, overLimit: false });
    await expect(checkUploadLimit(keys, "ab", async () => jsonResponse({})))
      .resolves.toMatchObject({ ok: false, code: "invalid_identifier" });
  });
});

describe("identifier existence + suggestion", () => {
  it("checkIdentifierExists: metadata/files mean taken, {}/404 mean free", async () => {
    await expect(checkIdentifierExists("my-item", async () =>
      jsonResponse({ metadata: { identifier: "my-item" }, files: [{ name: "a.mp4" }] })))
      .resolves.toBe(true);
    await expect(checkIdentifierExists("my-item", async () => jsonResponse({}))).resolves.toBe(false);
    await expect(checkIdentifierExists("my-item", async () => new Response("", { status: 404 })))
      .resolves.toBe(false);
    const fn = vi.fn(async () => jsonResponse({}));
    await checkIdentifierExists("My Item", fn);
    expect((fn.mock.calls[0] as unknown as [string])[0])
      .toBe("https://archive.org/metadata/my-item");
  });
  it("checkIdentifierExists throws on indeterminate answers", async () => {
    await expect(checkIdentifierExists("my-item", async () => new Response("", { status: 503 })))
      .rejects.toMatchObject({ code: "server" });
    await expect(checkIdentifierExists("my-item", async () => new Response("nope", { status: 200 })))
      .rejects.toMatchObject({ code: "unknown" });
  });
  it("suggestIdentifier walks -2, -3, then the date suffix, bounded", async () => {
    const taken = new Set(["my-item", "my-item-2"]);
    await expect(suggestIdentifier("My Item", async (id) => taken.has(id)))
      .resolves.toBe("my-item-3");
    await expect(suggestIdentifier("free-item", async () => false)).resolves.toBe("free-item");
    const date = new Date(2026, 11, 18);
    await expect(suggestIdentifier("busy-item", async (id) => !id.includes("20261218"),
      { maxAttempts: 3, date })).resolves.toBe("busy-item-20261218");
    await expect(suggestIdentifier("busy-item", async () => true, { maxAttempts: 3, date }))
      .rejects.toMatchObject({ code: "identifier_taken" });
    await expect(suggestIdentifier("ab", async () => false)).resolves.toBe("ab-item");
  });
});

describe("metadata defaults + validation", () => {
  it("humanizes title, infers mediatype, injects date, omits collection", () => {
    const meta = defaultMetadata({
      filename: "my-cool_video.mp4", creator: " Stanley ", date: new Date("2026-12-18T12:00:00Z"),
    });
    expect(meta).toEqual({
      title: "My cool video", creator: "Stanley", date: "2026-12-18", mediatype: "movies",
    });
    expect(meta.collection).toBeUndefined();
    expect(defaultMetadata({ filename: "song.flac" }).mediatype).toBe("audio");
    expect(defaultMetadata({ filename: "pic.png" }).mediatype).toBe("image");
    expect(defaultMetadata({ filename: "book.pdf" }).mediatype).toBe("texts");
    expect(defaultMetadata({ filename: "archive.zip" }).mediatype).toBe("data");
    expect(defaultMetadata({ title: "Given", filename: "x.mp4", collection: "opensource_movies" }))
      .toMatchObject({ title: "Given", collection: "opensource_movies" });
    expect(inferMediatype("noext", "video/webm")).toBe("movies");
    expect(inferMediatype("x.bin", "application/pdf")).toBe("texts");
  });
  it("validateMetadata separates warnings from errors", () => {
    expect(validateMetadata({ title: "T", creator: "C", mediatype: "movies", date: "2026-12-18" }))
      .toEqual({ ok: true, warnings: [], errors: [] });
    const bad = validateMetadata({ mediatype: "bogus" as never, date: "18/12/2026" });
    expect(bad.ok).toBe(false);
    expect(bad.errors.length).toBe(2);
    expect(bad.warnings.some((w) => /title/i.test(w))).toBe(true);
  });
  it("describeFileForUpload gives kind/mediatype/size warnings", () => {
    expect(describeFileForUpload({ name: "v.mp4", size: 1024 }))
      .toMatchObject({ kind: "video", mediatype: "movies", warnings: [] });
    const big = describeFileForUpload({ name: "v.mp4", size: 3 * 1024 ** 3 });
    expect(big.warnings.some((w) => /very large/i.test(w))).toBe(true);
    const mid = describeFileForUpload({ name: "v.mp4", size: 150 * 1024 ** 2 });
    expect(mid.warnings.some((w) => /upload limit/i.test(w))).toBe(true);
    expect(describeFileForUpload({ name: "setup.exe", size: 10 }).warnings
      .some((w) => /executable/i.test(w))).toBe(true);
    expect(describeFileForUpload({ name: "empty.mp3", size: 0 }).warnings
      .some((w) => /empty/i.test(w))).toBe(true);
    expect(describeFileForUpload({ name: "doc.pdf", size: 10 }))
      .toMatchObject({ kind: "pdf", mediatype: "texts" });
  });
});

describe("iaUpload robustness", () => {
  it("retries 503 then succeeds, reporting phases", async () => {
    let calls = 0;
    const phases: string[] = [];
    const result = await iaUpload({
      identifier: "my-item", filename: "v.mp4", keys, body: new Uint8Array([1, 2, 3]),
      sleep: noSleep, random: zeroRandom,
      onProgress: (p) => phases.push(`${p.phase}:${p.attempt}`),
      fetchFn: async () => (++calls < 3
        ? new Response("<Error><Code>SlowDown</Code></Error>", { status: 503 })
        : new Response("", { status: 200 })),
    });
    expect(result.attempts).toBe(3);
    expect(result.hotlink).toBe("https://archive.org/download/my-item/v.mp4");
    expect(phases).toEqual(["start:1", "retry:1", "start:2", "retry:2", "start:3", "done:3"]);
  });
  it("retries network errors and honours Retry-After", async () => {
    let calls = 0;
    const delays: number[] = [];
    const result = await iaUpload({
      identifier: "my-item", filename: "v.mp4", keys, body: "data",
      sleep: async (ms) => { delays.push(ms); }, random: zeroRandom,
      fetchFn: async () => {
        calls++;
        if (calls === 1) throw new TypeError("fetch failed");
        if (calls === 2) return new Response("", { status: 429, headers: { "Retry-After": "2" } });
        return new Response("", { status: 200 });
      },
    });
    expect(result.attempts).toBe(3);
    expect(delays).toEqual([250, 2000]);
  });
  it("never retries 403 and maps it to invalid_keys without leaking the secret", async () => {
    let calls = 0;
    const err = await iaUpload({
      identifier: "my-item", filename: "v.mp4", keys, body: "data", sleep: noSleep,
      fetchFn: async () => {
        calls++;
        return new Response(
          "<Error><Code>InvalidAccessKeyId</Code><Message>bad key SECRET</Message></Error>",
          { status: 403 },
        );
      },
    }).catch((e: unknown) => e);
    expect(calls).toBe(1);
    expect(err).toMatchObject({ code: "invalid_keys", status: 403 });
    expect((err as Error).message).not.toContain("SECRET");
  });
  it("maps 409/413 without retrying", async () => {
    await expect(iaUpload({
      identifier: "my-item", filename: "v.mp4", keys, body: "x", sleep: noSleep,
      fetchFn: async () => new Response("<Error><Code>BucketAlreadyExists</Code></Error>", { status: 409 }),
    })).rejects.toMatchObject({ code: "identifier_taken" });
    await expect(iaUpload({
      identifier: "my-item", filename: "v.mp4", keys, body: "x", sleep: noSleep,
      fetchFn: async () => new Response("", { status: 413 }),
    })).rejects.toMatchObject({ code: "upload_too_large" });
  });
  it("gives up after maxRetries and does not retry stream bodies", async () => {
    let calls = 0;
    await expect(iaUpload({
      identifier: "my-item", filename: "v.mp4", keys, body: "x",
      maxRetries: 2, sleep: noSleep, random: zeroRandom,
      fetchFn: async () => { calls++; return new Response("", { status: 500 }); },
    })).rejects.toMatchObject({ code: "server" });
    expect(calls).toBe(3);

    let streamCalls = 0;
    const warnings: string[] = [];
    await expect(iaUpload({
      identifier: "my-item", filename: "v.mp4", keys,
      body: new ReadableStream(), sleep: noSleep,
      onWarning: (w) => warnings.push(w),
      fetchFn: async () => { streamCalls++; return new Response("", { status: 500 }); },
    })).rejects.toMatchObject({ code: "server" });
    expect(streamCalls).toBe(1);
    expect(warnings.some((w) => /one-shot stream/.test(w))).toBe(true);
  });
  it("aborts via signal (pre-aborted and mid-backoff)", async () => {
    const pre = new AbortController();
    pre.abort();
    await expect(iaUpload({
      identifier: "my-item", filename: "v.mp4", keys, body: "x", signal: pre.signal,
      fetchFn: async () => new Response("", { status: 200 }),
    })).rejects.toMatchObject({ code: "cancelled" });

    const controller = new AbortController();
    await expect(iaUpload({
      identifier: "my-item", filename: "v.mp4", keys, body: "x",
      signal: controller.signal, random: zeroRandom,
      sleep: async () => { controller.abort(); await new Promise(() => {}); },
      fetchFn: async () => new Response("", { status: 503 }),
    })).rejects.toMatchObject({ code: "cancelled" });
  });
  it("pre-flights check_limit for large files and fails plainly when over", async () => {
    const urls: string[] = [];
    await expect(iaUpload({
      identifier: "my-item", filename: "big.mp4", keys, body: "x",
      sizeBytes: 200 * 1024 * 1024, sleep: noSleep,
      fetchFn: async (url) => {
        urls.push(url);
        return jsonResponse({ over_limit: 1, detail: "too many concurrent uploads" });
      },
    })).rejects.toMatchObject({ code: "rate_limited" });
    expect(urls).toEqual(["https://s3.us.archive.org/my-item?check_limit=1"]);

    // Small files skip the check entirely; a soft check failure only warns.
    const smallUrls: string[] = [];
    await iaUpload({
      identifier: "my-item", filename: "small.mp4", keys, body: "x", sleep: noSleep,
      fetchFn: async (url) => { smallUrls.push(url); return new Response("", { status: 200 }); },
    });
    expect(smallUrls).toEqual(["https://s3.us.archive.org/my-item/small.mp4"]);

    const warned = await iaUpload({
      identifier: "my-item", filename: "big.mp4", keys, body: "x",
      sizeBytes: 200 * 1024 * 1024, sleep: noSleep,
      fetchFn: async (url) => url.includes("check_limit")
        ? new Response("", { status: 503 })
        : new Response("", { status: 200 }),
    });
    expect(warned.warnings.some((w) => /upload-limit check/i.test(w))).toBe(true);
  });
});

describe("verifyHotlink", () => {
  it("retries through propagation 404s until live", async () => {
    let calls = 0;
    const result = await verifyHotlink("https://archive.org/download/my-item/v.mp4", {
      retries: 5, sleep: noSleep, random: zeroRandom,
      fetchFn: async () => new Response("", { status: ++calls < 3 ? 404 : 200 }),
    });
    expect(result).toMatchObject({ ok: true, status: 200, attempts: 3 });
  });
  it("reports not-live after exhausting retries, incl. network errors", async () => {
    await expect(verifyHotlink("https://archive.org/download/my-item/v.mp4", {
      retries: 2, sleep: noSleep, random: zeroRandom,
      fetchFn: async () => new Response("", { status: 404 }),
    })).resolves.toMatchObject({ ok: false, status: 404, attempts: 3 });
    await expect(verifyHotlink("https://archive.org/download/my-item/v.mp4", {
      retries: 1, sleep: noSleep, random: zeroRandom,
      fetchFn: async () => { throw new TypeError("fetch failed"); },
    })).resolves.toMatchObject({ ok: false, status: 0, attempts: 2 });
  });
  it("falls back to ranged GET when HEAD is refused; validates the URL", async () => {
    const methods: string[] = [];
    const result = await verifyHotlink("https://archive.org/download/my-item/v.mp4", {
      sleep: noSleep,
      fetchFn: async (_url, init) => {
        methods.push(init?.method ?? "GET");
        return new Response("", { status: init?.method === "HEAD" ? 405 : 206 });
      },
    });
    expect(methods).toEqual(["HEAD", "GET"]);
    expect(result.ok).toBe(true);
    await expect(verifyHotlink("not a url")).resolves.toMatchObject({ ok: false, attempts: 0 });
  });
});

describe("embed markup", () => {
  it("classifies pdf and embeds it with title + download fallback", () => {
    expect(mediaKind("doc.PDF")).toBe("pdf");
    const html = buildEmbedMarkup({ identifier: "my-item", filename: "my doc.pdf", title: 'A "Doc"' });
    expect(html).toContain("<iframe");
    expect(html).toContain('title="A &quot;Doc&quot;"');
    expect(html).toContain('width="100%" height="600"');
    expect(html).toContain("Download my doc.pdf");
    expect(html).toContain("https://archive.org/download/my-item/my%20doc.pdf");
  });
  it("video/audio get title attr + download fallback, opt-out works", () => {
    const video = buildEmbedMarkup({ identifier: "my-item", filename: "cool-clip.mp4" });
    expect(video).toContain('title="Cool clip"');
    expect(video).toContain("<p><a href=");
    expect(video).toContain("download>Download cool-clip.mp4</a>");
    const bare = buildEmbedMarkup({
      identifier: "my-item", filename: "a.mp3", downloadFallback: false,
    });
    expect(bare).not.toContain("Download");
    expect(bare).toContain('title="A"');
  });
  it("mediatype override drives kind; caption wraps fallback too", () => {
    const html = buildEmbedMarkup({
      identifier: "my-item", filename: "mystery.bin", mediatype: "movies", caption: "cap",
    });
    expect(html.startsWith("<figure><video")).toBe(true);
    expect(html).toContain("<figcaption>cap</figcaption></figure>");
    const file = buildEmbedMarkup({ identifier: "my-item", filename: "data.zip", alt: "Get it" });
    expect(file).toContain("download>Get it</a>");
  });
});

describe("IaUploadQueue", () => {
  it("tracks states, attempts and retry counts", () => {
    const q = new IaUploadQueue();
    const a = q.enqueue({ id: "a", identifier: "item-a", filename: "a.mp4" });
    q.enqueue({ id: "b", identifier: "item-b", filename: "b.mp4" });
    expect(a.status).toBe("queued");
    expect(q.next()?.id).toBe("a");
    q.markUploading("a");
    q.markFailed("a", new IaError("slow down", 429, "rate_limited"));
    expect(q.get("a")).toMatchObject({
      status: "failed", attempts: 1, retryCount: 0,
      error: { code: "rate_limited" },
    });
    expect(q.retry("a")).toBe(true);
    q.markUploading("a");
    expect(q.get("a")).toMatchObject({ status: "uploading", attempts: 2, retryCount: 1 });
    q.markDone("a", { hotlink: "https://archive.org/download/item-a/a.mp4" });
    expect(q.get("a")?.status).toBe("done");
    expect(q.cancel("a")).toBe(false); // done items cannot be cancelled
    expect(q.cancel("b")).toBe(true);
    expect(q.list("cancelled").map((i) => i.id)).toEqual(["b"]);
    expect(q.clearDone()).toBe(1);
    expect(q.size).toBe(1);
  });
  it("serializes/deserializes; interrupted uploads requeue", () => {
    const q = new IaUploadQueue();
    q.enqueue({ id: "a", identifier: "item-a", filename: "a.mp4", sizeBytes: 42 });
    q.enqueue({ id: "b", identifier: "item-b", filename: "b.mp4" });
    q.markUploading("a");
    const restored = IaUploadQueue.deserialize(q.serialize());
    expect(restored.size).toBe(2);
    expect(restored.get("a")).toMatchObject({ status: "queued", attempts: 1, sizeBytes: 42 });
    expect(restored.get("b")?.status).toBe("queued");
    expect(JSON.parse(JSON.stringify(q)).version).toBe(1);
    // Bare arrays and malformed entries are handled defensively.
    const messy = IaUploadQueue.deserialize([
      { identifier: "item-c", filename: "c.mp4", status: "bogus" },
      { nope: true }, "junk", null,
    ]);
    expect(messy.size).toBe(1);
    expect(messy.items[0]?.status).toBe("queued");
    expect(() => IaUploadQueue.deserialize("{not json")).toThrow(/corrupted/);
  });
});
