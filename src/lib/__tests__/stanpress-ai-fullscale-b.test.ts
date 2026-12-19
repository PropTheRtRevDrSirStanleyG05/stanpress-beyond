// Full-scale replacement pass B (seams/caps): browser decode/fetch/MCP
// adapters in core stanpress-ai.js, uncapped chunked-async JEPA in
// stanpress-ai-ml.js, force-load fluency Voice for finalize/summary.
// Browser APIs are mocked; the shipped JS runs in a vm sandbox exactly
// as exported static sites run it. Rust caps/specs: pseudo_multimodal.rs
// (MAX_PAYLOAD_BYTES 8MiB, MAX_IMAGE_PIXELS 4M, MAX_IMAGE_SIDE 4096,
// MAX_AUDIO_SAMPLES 48000*120, MAX_FRAMES 64, MAX_VIDEO_TOTAL_PIXELS
// 8M), pseudo_tools.rs fetch_and_summarize/Fetcher + MCP execute_plan,
// jepa.rs train_predictor_pairs (caller-driven, no caps).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const assetsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
const asset = (name: string) => readFileSync(join(assetsDir, name), "utf8");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

function makeSandbox(extra: Record<string, unknown> = {}): Any {
  const sandbox: Record<string, unknown> = {
    console,
    TextEncoder,
    TextDecoder,
    setTimeout,
    clearTimeout,
    Blob,
    URL,
    atob,
    AbortController,
    ...extra,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  return sandbox;
}

function load(sandbox: Any, ...files: string[]) {
  for (const f of files) vm.runInContext(asset(f), sandbox);
  return sandbox;
}

/** OffscreenCanvas mock: getImageData returns pattern(w,h,frameIndex). */
function mockOffscreenCanvas(
  pattern: (w: number, h: number, frame: number) => Uint8ClampedArray,
) {
  let frame = 0;
  return class MockOffscreenCanvas {
    width: number;
    height: number;
    constructor(width: number, height: number) {
      this.width = width;
      this.height = height;
    }
    getContext() {
      const self = this;
      return {
        drawImage() {},
        getImageData(_x: number, _y: number, w: number, h: number) {
          return { width: w, height: h, data: pattern(w, h, frame++) };
        },
      };
    }
  };
}

function solidPattern(r: number, g: number, b: number) {
  return (w: number, h: number) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) {
      data[i * 4] = r;
      data[i * 4 + 1] = g;
      data[i * 4 + 2] = b;
      data[i * 4 + 3] = 255;
    }
    return data;
  };
}

/** 5x7 'H' glyph, scale 3, white background — ocrLite reads it as H. */
function glyphHPattern(w: number, h: number) {
  const glyph = ["10001", "10001", "10001", "11111", "10001", "10001", "10001"];
  const scale = 3;
  const pad = 3;
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < 7; y++) {
    for (let x = 0; x < 5; x++) {
      if (glyph[y]?.[x] !== "1") continue;
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const px = pad + x * scale + dx;
          const py = pad + y * scale + dy;
          const i = (py * w + px) * 4;
          data[i] = data[i + 1] = data[i + 2] = 0;
        }
      }
    }
  }
  return data;
}

describe("seam limits mirror pseudo_multimodal.rs caps", () => {
  it("exports the Rust cap constants", () => {
    const sandbox = load(makeSandbox(), "stanpress-ai.js");
    expect(sandbox.StanPressAI.SEAM_LIMITS).toEqual({
      maxPayloadBytes: 8 * 1024 * 1024,
      maxVideoPayloadBytes: 16 * 1024 * 1024,
      maxImagePixels: 4_000_000,
      maxImageSide: 4096,
      maxAudioSamples: 48_000 * 120,
      maxFrames: 64,
      maxVideoTotalPixels: 8_000_000,
    });
  });
});

describe("PNG/JPEG decode seam (createImageBitmap + OffscreenCanvas)", () => {
  it("decodes a Blob into the imageStats shape and analyzes it", async () => {
    const sandbox = load(
      makeSandbox({
        OffscreenCanvas: mockOffscreenCanvas(solidPattern(200, 30, 30)),
        createImageBitmap: async () => ({
          width: 20,
          height: 10,
          close() {},
        }),
      }),
      "stanpress-ai.js",
      "stanpress-ai-ml.js",
    );
    const AI = sandbox.StanPressAI;
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    const image = await AI.decodeImageBlob(
      new Blob([pngBytes], { type: "image/png" }),
    );
    expect(image.width).toBe(20);
    expect(image.height).toBe(10);
    expect(image.data.length).toBe(20 * 10 * 4);
    expect(image.downscaled).toBe(false);

    const result = await AI.analyzeImageBlob(pngBytes, { type: "image/png" });
    expect(result.stats.width).toBe(20);
    expect(result.stats.meanRgb[0]).toBeCloseTo(200, 0);
    expect(result.caption).toContain("20x10");
    expect(result.caption).toContain("no vision model");
  });

  it("downscales oversize images into the Rust pixel/side caps", async () => {
    const sandbox = load(
      makeSandbox({
        OffscreenCanvas: mockOffscreenCanvas(solidPattern(10, 10, 10)),
        createImageBitmap: async () => ({
          width: 8000,
          height: 4000,
          close() {},
        }),
      }),
      "stanpress-ai.js",
    );
    const image = await sandbox.StanPressAI.decodeImageBlob(
      new Uint8Array([0xff, 0xd8, 0xff]),
    );
    expect(image.originalWidth).toBe(8000);
    expect(image.downscaled).toBe(true);
    expect(image.width).toBeLessThanOrEqual(4096);
    expect(image.width * image.height).toBeLessThanOrEqual(4_000_000);
    await expect(
      sandbox.StanPressAI.decodeImageBlob(new Uint8Array([1]), {
        downscale: false,
      }),
    ).rejects.toThrow(/over the Rust caps/);
  });

  it("feeds ocrLite: decoded glyph image OCRs as H", async () => {
    const sandbox = load(
      makeSandbox({
        OffscreenCanvas: mockOffscreenCanvas(glyphHPattern),
        createImageBitmap: async () => ({ width: 21, height: 27, close() {} }),
      }),
      "stanpress-ai.js",
      "stanpress-ai-ml.js",
    );
    const ocr = await sandbox.StanPressAI.ocrImageBlob(
      new Blob([new Uint8Array([0x89, 0x50])], { type: "image/png" }),
    );
    expect(ocr.text).toBe("H");
    expect(ocr.meanScore).toBeGreaterThan(0.9);
  });

  it("refuses file: text payloads and wires the file-input adapter", async () => {
    const sandbox = load(makeSandbox(), "stanpress-ai.js");
    const AI = sandbox.StanPressAI;
    await expect(AI.decodeImageBlob("file:///etc/passwd")).rejects.toThrow(
      /file input/,
    );
    expect(() => AI.inputToBlob("file:photo.png")).toThrow(/file input/);
    // data: URL input adapter
    const blob = AI.inputToBlob("data:image/png;base64,iVBORw==");
    expect(blob.type).toBe("image/png");
    expect(blob.size).toBe(4);
    // payload cap is a plain error, caller may raise it
    expect(() => AI.inputToBlob(new Uint8Array(16), { maxBytes: 8 })).toThrow(
      /over the 8-byte cap/,
    );
    expect(AI.inputToBlob(new Uint8Array(16), { maxBytes: 64 }).size).toBe(16);

    const listeners: Record<string, (e: Any) => void> = {};
    const input = {
      files: [{ name: "photo.jpg", type: "image/jpeg" }],
      accept: "",
      addEventListener(name: string, fn: (e: Any) => void) {
        listeners[name] = fn;
      },
      removeEventListener(name: string) {
        delete listeners[name];
      },
    };
    const seen: string[] = [];
    const detach = AI.attachFileInput(
      input,
      (file: Any) => seen.push(file.name),
      { accept: "image/*" },
    );
    expect(input.accept).toBe("image/*");
    listeners.change?.({ target: input });
    expect(seen).toEqual(["photo.jpg"]);
    detach();
    expect(listeners.change).toBeUndefined();
  });

  it("plain error when createImageBitmap is unavailable", async () => {
    const sandbox = load(makeSandbox(), "stanpress-ai.js");
    await expect(
      sandbox.StanPressAI.decodeImageBlob(new Uint8Array([1, 2])),
    ).rejects.toThrow(/createImageBitmap is not available/);
  });
});

describe("audio decode seam (WebAudio decodeAudioData)", () => {
  function mockAudioContext(fail = false) {
    return class MockAudioContext {
      decodeAudioData(
        _buf: ArrayBuffer,
        ok: (b: Any) => void,
        bad: (e: Error) => void,
      ) {
        if (fail) {
          bad(new Error("EncodingError"));
          return undefined;
        }
        const sampleRate = 8000;
        const length = sampleRate; // 0.25s silence, 0.5s tone, 0.25s silence
        const left = new Float32Array(length);
        const right = new Float32Array(length);
        for (let i = sampleRate / 4; i < (3 * sampleRate) / 4; i++) {
          left[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
          right[i] = left[i] ?? 0;
        }
        ok({
          numberOfChannels: 2,
          length,
          sampleRate,
          getChannelData: (c: number) => (c === 0 ? left : right),
        });
        return undefined;
      }
      close() {}
    };
  }

  it("mixes down to the analyzeAudio shape and analyzes pitch", async () => {
    const sandbox = load(
      makeSandbox({ AudioContext: mockAudioContext() }),
      "stanpress-ai.js",
      "stanpress-ai-ml.js",
    );
    const AI = sandbox.StanPressAI;
    const decoded = await AI.decodeAudioBlob(
      new Blob([new Uint8Array([0x49, 0x44, 0x33])], { type: "audio/mpeg" }),
    );
    expect(decoded.sampleRate).toBe(8000);
    expect(decoded.channels).toBe(2);
    expect(decoded.samples.length).toBe(8000);
    expect(decoded.truncated).toBe(false);

    const { analysis } = await AI.analyzeAudioBlob(new Uint8Array([1, 2, 3]));
    expect(analysis.durationSec).toBeCloseTo(1, 5);
    expect(analysis.medianPitchHz).toBeGreaterThan(400);
    expect(analysis.medianPitchHz).toBeLessThan(480);
  });

  it("decode failure is a plain error, not a silent decline", async () => {
    const sandbox = load(
      makeSandbox({ AudioContext: mockAudioContext(true) }),
      "stanpress-ai.js",
    );
    await expect(
      sandbox.StanPressAI.decodeAudioBlob(new Uint8Array([9])),
    ).rejects.toThrow(/could not decode this audio/);
  });
});

describe("video frame extraction seam (<video> + canvas)", () => {
  function mockVideo() {
    const listeners: Record<string, Array<() => void>> = {};
    const video: Any = {
      muted: false,
      playsInline: false,
      preload: "",
      readyState: 0,
      videoWidth: 64,
      videoHeight: 48,
      duration: 4,
      addEventListener(name: string, fn: () => void) {
        (listeners[name] ||= []).push(fn);
      },
      removeEventListener(name: string, fn: () => void) {
        listeners[name] = (listeners[name] || []).filter((f) => f !== fn);
      },
      pause() {},
      removeAttribute() {},
      load() {},
    };
    const emit = (name: string) =>
      setTimeout(() => (listeners[name] || []).slice().forEach((f) => f()), 0);
    let src = "";
    let time = 0;
    Object.defineProperty(video, "src", {
      get: () => src,
      set: (v: string) => {
        src = v;
        video.readyState = 1;
        emit("loadedmetadata");
      },
    });
    Object.defineProperty(video, "currentTime", {
      get: () => time,
      set: (v: number) => {
        time = v;
        emit("seeked");
      },
    });
    return video;
  }

  it("extracts frames into analyzeFrames and detects the cut", async () => {
    // Frames 0-1 dark, frames 2-3 bright: a scene cut before frame 3.
    const pattern = (w: number, h: number, frame: number) =>
      solidPattern(frame % 4 < 2 ? 10 : 240, frame % 4 < 2 ? 10 : 240, 10)(w, h);
    const sandbox = load(
      makeSandbox({ OffscreenCanvas: mockOffscreenCanvas(pattern) }),
      "stanpress-ai.js",
      "stanpress-ai-ml.js",
    );
    const AI = sandbox.StanPressAI;
    const frames = await AI.extractVideoFrames("https://example.com/clip.mp4", {
      count: 4,
      createVideoElement: mockVideo,
    });
    expect(frames.length).toBe(4);
    expect(frames[0].width).toBe(64);
    expect(frames[0].timeSec).toBeCloseTo(0.5, 5);
    expect(frames[3].timeSec).toBeCloseTo(3.5, 5);

    const { analysis } = await AI.analyzeVideoBlob(
      "https://example.com/clip.mp4",
      { count: 4, createVideoElement: mockVideo },
    );
    expect(analysis.frames).toBe(4);
    expect(analysis.sceneCuts).toContain(3);
  });

  it("more than MAX_FRAMES is an error, not a silent clamp", async () => {
    const sandbox = load(
      makeSandbox({
        OffscreenCanvas: mockOffscreenCanvas(solidPattern(0, 0, 0)),
      }),
      "stanpress-ai.js",
    );
    await expect(
      sandbox.StanPressAI.extractVideoFrames("https://example.com/clip.mp4", {
        count: 65,
        createVideoElement: mockVideo,
      }),
    ).rejects.toThrow(/MAX_FRAMES/);
  });
});

function mockResponse(body: string, init: Any = {}) {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    statusText: init.statusText ?? "OK",
    url: init.url ?? "",
    headers: {
      get: (name: string) =>
        name.toLowerCase() === "content-type"
          ? (init.contentType ?? "text/html")
          : null,
    },
    text: async () => body,
  };
}

describe("fetch_and_summarize seam (fetch adapter, CORS/plain errors)", () => {
  const pageHtml =
    "<html><head><title>Seeded Weights</title><script>evil()</script></head>" +
    "<body><p>Seeded weights are generated on demand and discarded after use.</p>" +
    "<p>The library keeps no stored model weights between runs.</p></body></html>";

  it("fetches missing bodies, keeps snippets on failure, summarizes", async () => {
    const sandbox = load(makeSandbox(), "stanpress-ai.js", "stanpress-ai-ml.js");
    const AI = sandbox.StanPressAI;
    const fetchImpl = async (url: string) => {
      if (url.includes("blocked")) throw new TypeError("Failed to fetch");
      return mockResponse(pageHtml, { url });
    };
    const out = await AI.fetchAndSummarize(
      "seeded weights generated demand",
      [
        { title: "Page", url: "https://example.com/p", snippet: "short", body: "" },
        {
          title: "Blocked",
          url: "https://blocked.example.com/q",
          snippet:
            "Seeded weights are generated on demand and discarded after " +
            "every single use in this design.",
          body: "",
        },
        { title: "Bad", url: "not a url", snippet: "ignored", body: "" },
      ],
      { fetchImpl, maxSentences: 2 },
    );
    expect(out.fetchedOk).toBe(1);
    expect(out.fetchedFailed).toBe(1);
    expect(out.failures[0].url).toContain("blocked");
    expect(out.failures[0].error).toContain("CORS");
    expect(out.results[0].body).toContain("generated on demand");
    expect(out.results[0].body).not.toContain("evil");
    expect(out.summary).not.toBeNull();
    expect(out.summary.text).toContain("generated on demand");
  });

  it("fetchUrlText: HTTP errors and bad URLs are plain errors", async () => {
    const sandbox = load(makeSandbox(), "stanpress-ai.js");
    const AI = sandbox.StanPressAI;
    await expect(
      AI.fetchUrlText("https://example.com/missing", {
        fetchImpl: async () =>
          mockResponse("nope", { ok: false, status: 404, statusText: "Not Found" }),
      }),
    ).rejects.toThrow(/HTTP 404/);
    await expect(AI.fetchUrlText("file:///etc/passwd")).rejects.toThrow(
      /Only http\(s\) URLs/,
    );
    const page = await AI.fetchUrlText("https://example.com/p", {
      fetchImpl: async (url: string) => mockResponse(pageHtml, { url }),
    });
    expect(page.title).toBe("Seeded Weights");
    expect(page.text).toContain("generated on demand");
  });
});

describe("MCP/api execution seam (fetch JSON-RPC transport)", () => {
  it("requires a user-configured endpoint — no default server", () => {
    const sandbox = load(makeSandbox(), "stanpress-ai.js");
    const AI = sandbox.StanPressAI;
    expect(() => AI.createMcpFetchTransport()).toThrow(/must be configured/);
    expect(() => AI.createMcpFetchTransport("")).toThrow(/must be configured/);
    expect(() => AI.createMcpFetchTransport("localhost:8080")).toThrow(
      /must be configured/,
    );
  });

  it("executes a catalog plan over fetch with $prev and verification", async () => {
    const sandbox = load(makeSandbox(), "stanpress-ai.js", "stanpress-ai-ml.js");
    const AI = sandbox.StanPressAI;
    const ML = sandbox.StanPressAIML;
    const catalog = new ML.McpCatalog(false);
    catalog.registerServer("srv", {
      tools: [
        {
          name: "echo",
          description: "echo text back",
          inputSchema: {
            type: "object",
            properties: { text: { type: "string" } },
            required: ["text"],
          },
          annotations: { readOnlyHint: true },
        },
      ],
    });
    const requests: Any[] = [];
    const fetchImpl = async (url: string, init: Any) => {
      requests.push({ url, init });
      const request = JSON.parse(init.body);
      return mockResponse(
        JSON.stringify({
          jsonrpc: "2.0",
          id: request.id,
          result: {
            content: [
              { type: "text", text: "echo: " + request.params.arguments.text },
            ],
          },
        }),
        { contentType: "application/json" },
      );
    };
    const outputs = await AI.executeMcpPlanAsync(
      catalog,
      {
        steps: [
          { tool: "srv__echo", args: [["text", "hello world"]] },
          { tool: "srv__echo", args: [["text", "$prev"]] },
        ],
        missing: [],
      },
      "https://mcp.example.com/rpc",
      { fetchImpl, headers: { Authorization: "Bearer user-token" } },
    );
    expect(outputs).toEqual(["echo: hello world", "echo: echo: hello world"]);
    expect(requests.length).toBe(2);
    expect(requests[0].url).toBe("https://mcp.example.com/rpc");
    expect(requests[0].init.method).toBe("POST");
    expect(requests[0].init.headers.Authorization).toBe("Bearer user-token");
    const first = JSON.parse(requests[0].init.body);
    expect(first.jsonrpc).toBe("2.0");
    expect(first.method).toBe("tools/call");
    expect(first.params.name).toBe("echo");
  });

  it("HTTP, non-JSON, and timeout failures are plain errors", async () => {
    const sandbox = load(makeSandbox(), "stanpress-ai.js");
    const AI = sandbox.StanPressAI;
    const httpTransport = AI.createMcpFetchTransport(
      "https://mcp.example.com/rpc",
      {
        fetchImpl: async () =>
          mockResponse("boom", { ok: false, status: 500 }),
      },
    );
    await expect(httpTransport("{}")).rejects.toThrow(/HTTP 500/);

    const junkTransport = AI.createMcpFetchTransport(
      "https://mcp.example.com/rpc",
      { fetchImpl: async () => mockResponse("<html>no</html>") },
    );
    await expect(junkTransport("{}")).rejects.toThrow(/did not return JSON/);

    const slowTransport = AI.createMcpFetchTransport(
      "https://mcp.example.com/rpc",
      {
        timeoutMs: 20,
        fetchImpl: (_url: string, init: Any) =>
          new Promise((_resolve, reject) => {
            init.signal.addEventListener("abort", () => {
              const err = new Error("aborted");
              err.name = "AbortError";
              reject(err);
            });
          }),
      },
    );
    await expect(slowTransport("{}")).rejects.toThrow(/timed out after 20ms/);
  });

  it("postJsonToEndpoint posts to the configured endpoint only", async () => {
    const sandbox = load(makeSandbox(), "stanpress-ai.js");
    const AI = sandbox.StanPressAI;
    await expect(AI.postJsonToEndpoint(null, {})).rejects.toThrow(
      /must be configured/,
    );
    const out = await AI.postJsonToEndpoint(
      "https://api.example.com/tools",
      { query: "seeded weights" },
      {
        fetchImpl: async (_url: string, init: Any) => {
          expect(JSON.parse(init.body)).toEqual({ query: "seeded weights" });
          return mockResponse(JSON.stringify({ ok: true }), {
            contentType: "application/json",
          });
        },
      },
    );
    expect(out).toEqual({ ok: true });
  });
});

describe("JEPA caps removed: caller-driven uncapped, chunked async", () => {
  const chunks = [
    { title: "A", text: "cats sleep all day long" },
    { title: "B", text: "dogs bark at night loudly" },
    { title: "C", text: "cats and dogs are pets" },
  ];
  function loadMl() {
    const sandbox = load(
      makeSandbox(),
      "stanpress-ai.js",
      "stanpress-ai-ml.js",
    );
    return sandbox.StanPressAIML;
  }

  it("sync form honors updates > 2000 and batch > 32 exactly", () => {
    const ML = loadMl();
    const many = ML.trainJepaOnKnowledgePack(chunks, {
      updates: 2001,
      batch: 1,
    });
    expect(many.updates).toBe(2001);
    expect(many.updatesCompleted).toBe(2001);
    expect(many.cancelled).toBe(false);
    const wide = ML.trainJepaOnKnowledgePack(chunks, {
      updates: 5,
      batch: 64,
    });
    expect(wide.batch).toBe(64);
    expect(wide.updatesCompleted).toBe(5);
    expect(() =>
      ML.trainJepaOnKnowledgePack(chunks, { updates: -1 }),
    ).toThrow(/uncapped/);
    expect(() => ML.trainJepaOnKnowledgePack(chunks, { batch: 0 })).toThrow(
      /uncapped/,
    );
  });

  it("async form is bit-identical to sync and reports progress", async () => {
    const ML = loadMl();
    const sync = ML.trainJepaOnKnowledgePack(chunks, { updates: 50 });
    const phases: string[] = [];
    let yields = 0;
    const asyncResult = await ML.trainJepaOnKnowledgePackAsync(chunks, {
      updates: 50,
      chunkMs: 0,
      yieldFn: async () => {
        yields++;
      },
      onProgress: (p: Any) => phases.push(p.phase + ":" + p.done + "/" + p.total),
    });
    expect(asyncResult.initialEnergy).toBe(sync.initialEnergy);
    expect(asyncResult.finalEnergy).toBe(sync.finalEnergy);
    expect(asyncResult.predictor.w1[0]).toBe(sync.predictor.w1[0]);
    expect(asyncResult.updatesCompleted).toBe(50);
    expect(asyncResult.cancelled).toBe(false);
    expect(phases[0]).toMatch(/^embed:/);
    expect(phases[phases.length - 1]).toBe("train:50/50");
    expect(yields).toBeGreaterThan(0);
  });

  it("pairs > 4096 are trained, not sliced", { timeout: 30000 }, async () => {
    const ML = loadMl();
    const manyChunks = Array.from({ length: 5001 }, (_, i) => ({
      title: "chunk " + i,
      text: "topic " + (i % 37) + " seeded weights generated demand " + i,
    }));
    const result = await ML.trainJepaOnKnowledgePackAsync(manyChunks, {
      updates: 2,
      batch: 64,
    });
    expect(result.pairs).toBe(5000);
    expect(result.batch).toBe(64);
    expect(result.updatesCompleted).toBe(2);
  });

  it("cancellation resolves with the partial predictor", async () => {
    const ML = loadMl();
    const token = { cancelled: false };
    const result = await ML.trainJepaOnKnowledgePackAsync(chunks, {
      updates: 100000,
      batch: 16,
      chunkMs: 0,
      cancelToken: token,
      onProgress: (p: Any) => {
        if (p.phase === "train") token.cancelled = true;
      },
    });
    expect(result.updates).toBe(100000);
    expect(result.cancelled).toBe(true);
    expect(result.updatesCompleted).toBeGreaterThan(0);
    expect(result.updatesCompleted).toBeLessThan(100000);
    expect(result.predictor).not.toBeNull();
    expect(Number.isFinite(result.finalEnergy)).toBe(true);
  });
});

describe("force-load fluency Voice: finalize + summary, no fallback", () => {
  /** Document mock whose script loader really loads sibling modules. */
  function scriptLoaderSandbox(failLoads = false) {
    const sandbox = makeSandbox();
    sandbox.document = {
      readyState: "loading",
      addEventListener() {},
      currentScript: { src: "stanpress-ai/stanpress-ai.js" },
      querySelector: () => null,
      createElement: () => ({}),
      head: {
        appendChild(script: Any) {
          if (failLoads) {
            setTimeout(() => script.onerror && script.onerror(), 0);
            return;
          }
          const file = String(script.src).split("/").pop();
          vm.runInContext(asset(file ?? ""), sandbox);
          setTimeout(() => script.onload && script.onload(), 0);
        },
      },
    };
    return load(sandbox, "stanpress-ai.js");
  }

  const raw =
    "The reservoir model retained accuracy on long sequences because the " +
    "frozen connectome provides a rich recurrent core for the readout layer.";

  it("finalizeAnswerAsync lazy-loads fluency+ml, varies with Voice", async () => {
    const sandbox = scriptLoaderSandbox();
    expect(sandbox.StanPressAIFluency).toBeUndefined();
    expect(sandbox.StanPressAIML).toBeUndefined();
    const out = await sandbox.StanPressAI.finalizeAnswerAsync(
      "explain the reservoir model",
      raw,
      "retrieval",
      0.8,
    );
    expect(sandbox.StanPressAIFluency.Voice).toBeDefined();
    expect(out.varySource).toBe("fluency-voice");
    expect(out.attribution).toContain("vary=fluency-voice");
  });

  it("finalizeAnswerAsync rejects instead of local-vary fallback", async () => {
    const sandbox = scriptLoaderSandbox(true);
    await expect(
      sandbox.StanPressAI.finalizeAnswerAsync(
        "explain the reservoir model",
        raw,
        "retrieval",
        0.8,
      ),
    ).rejects.toThrow(/refusing to substitute a fallback/);
  });

  it("summarizeAsync uses fluency extractiveSummary exactly", async () => {
    const sandbox = scriptLoaderSandbox();
    const text =
      "Cats sleep all day long in the sun. Dogs bark at night outside the house. " +
      "Cats nap in warm sunny places daily. Birds sing early in the morning trees.";
    const summary = await sandbox.StanPressAI.summarizeAsync(text, 2);
    const expected = sandbox.StanPressAIFluency.extractiveSummary(text, 2);
    expect(summary).toBe(expected);
    // Sync summarize now delegates to the same exact summary once loaded.
    expect(sandbox.StanPressAI.summarize(text, 2)).toBe(expected);
  });

  it("summarizeAsync rejects when fluency cannot load", async () => {
    const sandbox = scriptLoaderSandbox(true);
    await expect(
      sandbox.StanPressAI.summarizeAsync("One sentence here. Another one follows.", 1),
    ).rejects.toThrow(/refusing to substitute a fallback/);
  });
});
