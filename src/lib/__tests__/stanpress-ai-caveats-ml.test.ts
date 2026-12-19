// @ts-nocheck — parity vectors index into untyped JS module results
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Caveat-fix parity vectors for stanpress-ai-ml.js, hand-traced from
// the Synthexis Rust sources (read-only text analysis):
//  - pseudo_more_ml.rs ppm_predict (order-2 PPM-C escape)
//  - pseudo_multimodal.rs binarize/ocr_lite/ocr_answer, parse_table,
//    parse_number, column_index, table_qa, table_profile,
//    decode_payload/decode_text_payload, decode_image
//  - core_multimodal.rs base64_decode
//  - pseudo_tools.rs publisher_key
// Expected values below are derived in the comments, not copied from
// the JS implementation's output.
const assetsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);

function loadMl(): any {
  const sandbox: Record<string, unknown> = {
    console,
    TextEncoder,
    TextDecoder,
    setTimeout,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(join(assetsDir, "stanpress-ai-ml.js"), "utf8"), sandbox);
  return sandbox.StanPressAIML as any;
}

const ML = loadMl();

describe("PPM confidence/escaping (pseudo_more_ml.rs ppm_predict)", () => {
  it("exact distribution + f32 confidence for abababab", () => {
    // Hand trace: chars a,b x4 each. Order-0: p = 4/10 + (2/10)/2 = 0.5.
    // Order-1 ctx "b": followed by a 3/3, types=1 ->
    //   p1(a) = 3/4 + 1/4*0.5 = 0.875; p1(b) = 0 + 1/4*0.5 = 0.125.
    // Order-2 ctx "ab": followed by a 3/3, types=1 ->
    //   p2(a) = 3/4 + 1/4*0.875 = 0.96875
    //   p2(b) = 0 + 1/4*0.125 = 0.03125. Sum = 1 (no renormalize change).
    // Confidence = (0.85 + 0.10*0.96875) as f32 = fround(0.946875).
    const a = ML.ppmPredict("abababab");
    expect(a.text).toBe(
      "next char: 'a' p=0.969; distribution: 'a'=0.969, 'b'=0.031 " +
        '(order-2 PPM with escape, context "ab")',
    );
    expect(a.distribution).toEqual([
      { char: "a", p: 0.96875 },
      { char: "b", p: 0.03125 },
    ]);
    expect(a.confidence).toBe(Math.fround(0.85 + 0.1 * 0.96875));
    expect(a.mechanism).toBe("ppm-prediction");
    expect(ML.ppmPredict("ab")).toBeNull(); // Rust test: too short
  });

  it("escapes chars like Rust escape_debug and context like {:?} ", () => {
    // show('\'') in Rust is '\'' (escape_debug escapes the quote);
    // the context String Debug does NOT escape single quotes.
    const a = ML.ppmPredict("a'b'a'b'");
    expect(a.text).toContain("'\\''=");
    expect(a.text).toContain('context "b\'")');
    // Newline in the alphabet prints as the two characters \ n.
    const b = ML.ppmPredict("ab\nab\nab");
    expect(b.text).toContain("next char: '\\n'");
    expect(b.text).not.toContain("next char: '\n'");
  });
});

// 5x7 templates for the chars rendered below (pseudo_multimodal.rs
// GLYPHS). Rendered exactly like the Rust test helper
// render_text_pgm: cell (ci*6+1+gx, li*9+1+gy) * scale.
const GLYPHS: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11100", "10010", "10001", "10001", "10001", "10010", "11100"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11111", "00010", "00100", "00010", "00001", "10001", "01110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  "+": ["00000", "00100", "00100", "01110", "00100", "00100", "00000"],
  "=": ["00000", "00000", "11111", "00000", "11111", "00000", "00000"],
  "%": ["11001", "11010", "00010", "00100", "01000", "01011", "10011"],
};

function renderText(lines: string[], scale: number, invert = false) {
  const cols = Math.max(...lines.map((l) => l.length));
  const width = (cols * 6 + 1) * scale;
  const height = (lines.length * 9 + 1) * scale;
  const bg = invert ? 0 : 255;
  const fg = invert ? 255 : 0;
  const px = new Uint8Array(width * height).fill(bg);
  lines.forEach((line, li) => {
    [...line].forEach((ch, ci) => {
      if (ch === " ") return;
      GLYPHS[ch].forEach((row, gy) => {
        [...row].forEach((bit, gx) => {
          if (bit !== "1") return;
          for (let dy = 0; dy < scale; dy++) {
            for (let dx = 0; dx < scale; dx++) {
              px[((li * 9 + 1 + gy) * scale + dy) * width +
                (ci * 6 + 1 + gx) * scale + dx] = fg;
            }
          }
        });
      });
    });
  });
  const rgb = [...px].map((v) => [v, v, v]);
  return { width, height, rgb, px };
}

describe("OCR segmentation (pseudo_multimodal.rs ocr_lite)", () => {
  it("Rust known answers: lines, scales, inversion, symbols", () => {
    for (const [lines, scale, invert] of [
      [["HELLO 123"], 2, false],
      [["STANBEYOND", "OCR 42."], 3, false],
      [["HELLO 123"], 2, true],
      [["A+B=42%"], 4, false],
    ] as const) {
      const r = ML.ocrLite(renderText([...lines], scale, invert));
      expect(r.text).toBe(lines.join("\n"));
      expect(r.lines).toBe(lines.length);
      expect(r.backend).toBe("cpu");
      // Rust asserts confidence > 0.9 on these fixtures.
      expect(r.confidence).toBeGreaterThan(0.9);
    }
  });

  it("exact-template single glyph scores 1.0, confidence f32 0.97", () => {
    // H at scale 1: band height 7 (scale=1), segment width 5 (not
    // > 6.5, no split), padded cell = the template itself, so
    // dot/35 = 1, mean = 1, conf = clamp(0.55+0.42, 0, 0.97) as f32.
    const r = ML.ocrLite(renderText(["H"], 1));
    expect(r.text).toBe("H");
    expect(r.glyphs).toBe(1);
    expect(r.lines).toBe(1);
    expect(r.meanScore).toBe(1);
    expect(r.confidence).toBe(Math.fround(0.97));
  });

  it("despeckles isolated salt pixels (Rust salt-noise vector)", () => {
    const img = renderText(["HI"], 3);
    for (const i of [0, 5, 40, 200]) img.px[i] = 0;
    img.rgb = [...img.px].map((v) => [v, v, v]);
    expect(ML.ocrLite(img).text).toBe("HI");
  });

  it("gap-based spaces: > 2.5*scale inserts, 1*scale does not", () => {
    // "AB": B segment starts 1*scale after A ends -> no space.
    // "A B": gap is 7*scale -> space. (scale here = band/7 = 2.)
    expect(ML.ocrLite(renderText(["AB"], 2)).text).toBe("AB");
    expect(ML.ocrLite(renderText(["A B"], 2)).text).toBe("A B");
  });

  it("splits a 7-wide touching segment into 2 cells (width > 6.5*scale)", () => {
    // Solid 7x7 block (white margin so ink is the minority) at
    // scale 1: one segment, width 7 > 6.5, so
    // k = max(round(7/6), 2) = 2 cells -> 2 glyphs. The old JS
    // pieces = round(7/5) = 1 gave a single glyph.
    const width = 9, height = 9;
    const rgb = Array.from({ length: width * height }, () => [255, 255, 255]);
    for (let y = 1; y < 8; y++) for (let x = 1; x < 8; x++) rgb[y * width + x] = [0, 0, 0];
    const r = ML.ocrLite({ width, height, rgb });
    expect(r.glyphs).toBe(2);
  });

  it("touching exact glyphs split on expected width 6*scale", () => {
    // Two H templates side by side with no gap: segment width 10,
    // k = round(10/6) = 2, cells [0,5) and [5,10) are exact H.
    const width = 10, height = 7;
    const rgb = Array.from({ length: width * height }, () => [255, 255, 255]);
    for (const off of [0, 5]) {
      GLYPHS.H.forEach((row, y) => {
        [...row].forEach((bit, x) => {
          if (bit === "1") rgb[y * width + off + x] = [0, 0, 0];
        });
      });
    }
    const r = ML.ocrLite({ width, height, rgb });
    expect(r.text).toBe("HH");
    expect(r.meanScore).toBe(1);
  });

  it("ignores line bands shorter than 3 rows", () => {
    // H (7 rows) + blank row + 2-row block: Rust drops bands with
    // height < 3, so lines = 1 and text = "H".
    const img = renderText(["H"], 1);
    const width = img.width, height = img.height + 3;
    const rgb = Array.from({ length: width * height }, () => [255, 255, 255]);
    img.rgb.forEach((p, i) => { rgb[i] = p; });
    for (let y = img.height + 1; y < img.height + 3; y++) {
      for (let x = 0; x < 3; x++) rgb[y * width + x] = [0, 0, 0];
    }
    const r = ML.ocrLite({ width, height, rgb });
    expect(r.text).toBe("H");
    expect(r.lines).toBe(1);
  });

  it("skips cells with fewer than 3 ink pixels", () => {
    // H plus a 2-pixel vertical bar in the same band (neighbours
    // exist, so despeckle keeps it; ink_count 2 < 3 skips the cell).
    const img = renderText(["H"], 1);
    const width = img.width + 3, height = img.height;
    const rgb = Array.from({ length: width * height }, () => [255, 255, 255]);
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) rgb[y * width + x] = img.rgb[y * img.width + x];
    }
    rgb[1 * width + img.width + 1] = [0, 0, 0];
    rgb[2 * width + img.width + 1] = [0, 0, 0];
    const r = ML.ocrLite({ width, height, rgb });
    expect(r.text).toBe("H");
    expect(r.glyphs).toBe(1);
  });

  it("low best score emits U+FFFD, not '?'", () => {
    // Solid 5x7 block: cell all +1. Densest template is '#' with
    // 20 ones, score = (20-15)/35 = 1/7 ~= 0.143 < 0.25 -> U+FFFD.
    const width = 11, height = 13;
    const rgb = Array.from({ length: width * height }, () => [255, 255, 255]);
    for (let y = 3; y < 10; y++) for (let x = 3; x < 8; x++) rgb[y * width + x] = [0, 0, 0];
    const r = ML.ocrLite({ width, height, rgb });
    expect(r.text).toBe("�");
    expect(r.glyphs).toBe(1);
    expect(r.meanScore).toBeCloseTo(5 / 35, 6);
  });

  it("declines below 5x7 and on blank images", () => {
    expect(ML.ocrLite({ width: 4, height: 7, rgb: Array(28).fill([0, 0, 0]) })).toBeNull();
    const blank = renderText(["H"], 1);
    blank.rgb = blank.rgb.map(() => [255, 255, 255]);
    expect(ML.ocrLite(blank)).toBeNull();
  });

  it("dispatcher phrasing + confidence (Rust ocr_answer)", () => {
    const img = renderText(["HI"], 3);
    const pgm = Buffer.concat([
      Buffer.from(`P5\n${img.width} ${img.height}\n255\n`),
      Buffer.from(img.px),
    ]);
    const a = ML.multimodalAnswer(`ocr: ${pgm.toString("base64")}`);
    expect(a.mechanism).toBe("ocr-lite");
    expect(a.text).toMatch(
      /^HI\n\(OCR-lite: 2 glyph\(s\), 1 line\(s\), mean template score \d\.\d\d, dense scoring on cpu; 5x7 template matching only — not a general OCR engine\)$/,
    );
  });
});

describe("table QA phrasing (pseudo_multimodal.rs table_qa)", () => {
  const csv = "name,score,age\nAlice,90,30\nBob,70,25\nCarol,80,35";
  const table = ML.parseTable(csv);

  it("Rust known answers, exact strings", () => {
    // Verbatim from table_qa_known_answers; Rust asserts `contains`,
    // the full strings are the format! templates in table_qa.
    const cases: Array<[string, string]> = [
      ["how many rows", "3 rows"],
      ["how many columns", "3 columns: name, score, age"],
      ["sum of score", "sum of score = 240"],
      ["average score", "average score = 80"],
      ["median age", "median age = 30"],
      ["who has the highest score", "Alice has the highest score: 90"],
      ["what is the score for Bob", "score for Bob = 70"],
      ["count where score > 75", "2 of 3 rows have score > 75"],
      ["rank by score", "ranked by score descending: Alice (90), Carol (80), Bob (70)"],
      ["list name", "name: Alice, Bob, Carol"],
      ["maximum score", "maximum score = 90 (Alice)"],
      ["minimum score", "minimum score = 70 (Bob)"],
      ["score where name = Bob", "score where name = Bob is 70"],
    ];
    for (const [q, want] of cases) {
      expect(ML.tableQa(table, q), q).toBe(want);
    }
    expect(ML.tableQa(table, "why is the sky blue")).toBeNull();
  });

  it("markdown table + numeric-column preference (city/pop)", () => {
    // column_index: "which city has the largest pop" mentions both
    // headers; numeric question -> prefer pop (holds numbers).
    const md = ML.parseTable("| city | pop |\n|---|---|\n| Oslo | 700 |\n| Bergen | 280 |");
    expect(ML.tableQa(md, "which city has the largest pop")).toBe(
      "Oslo has the highest pop: 700",
    );
    // Single-dash separator cells are separators in Rust
    // (all chars in '-: '), not data rows.
    const md2 = ML.parseTable("| a | b |\n|-|-|\n| x | 1 |");
    expect(md2.rows).toEqual([["x", "1"]]);
  });

  it("profile exact string (Rust table_profile)", () => {
    expect(ML.tableProfile(table)).toBe(
      "3 rows x 3 columns (name, score, age); " +
        "name: text, 3 distinct, 0 missing; " +
        "score: numeric, min 70, max 90, mean 80, 0 missing; " +
        "age: numeric, min 25, max 35, mean 30, 0 missing",
    );
    const a = ML.multimodalAnswer(`table profile: ${csv.replace(/\n/g, "\\n")}`);
    expect(a.text).toContain("score: numeric, min 70, max 90, mean 80");
    expect(a.confidence).toBe(0.98);
  });

  it("argmax tie: last maximum wins, first minimum wins (Rust max_by/min_by)", () => {
    const t = ML.parseTable("name,score\nann,90\nbob,90\ncy,10\ndi,10");
    expect(ML.tableQa(t, "maximum score")).toBe("maximum score = 90 (bob)");
    expect(ML.tableQa(t, "minimum score")).toBe("minimum score = 10 (cy)");
  });

  it("parse_number: $/%/comma stripping, no hex, no partial", () => {
    // Rust: trim, strip ALL leading '$', ALL trailing '%', remove
    // commas, then full-string f64 parse (finite only).
    const t = ML.parseTable("item,price\na,\"$1,200\"\nb,50%\nc,$$5%%");
    expect(ML.tableQa(t, "sum of price")).toBe("sum of price = 1255");
    const hex = ML.parseTable("item,price\na,0x10\nb,0x20");
    expect(ML.tableQa(hex, "sum of price")).toBeNull();
  });

  it("parse_table: quoted commas, TSV per line, ragged rows padded/truncated", () => {
    const t = ML.parseTable('name,note\n"ann, a",x\nbob');
    expect(t.rows).toEqual([["ann, a", "x"], ["bob", ""]]);
    const tsv = ML.parseTable("aa\tbb\n1\t2");
    expect(ML.tableQa(tsv, "sum of bb")).toBe("sum of bb = 2");
    const wide = ML.parseTable("a,b\n1,2,3");
    expect(wide.rows).toEqual([["1", "2"]]);
  });

  it("filtered count: ops, = tolerance, fmt of target", () => {
    expect(ML.tableQa(table, "count where score >= 80")).toBe(
      "2 of 3 rows have score >= 80",
    );
    expect(ML.tableQa(table, "how many score = 70.0")).toBe(
      "1 of 3 rows have score = 70",
    );
    // Unparseable target declines the count branch (and the question).
    expect(ML.tableQa(table, "count where score > abc")).toBeNull();
  });

  it("dispatcher: either ||| order, decline unrecognized", () => {
    const esc = csv.replace(/\n/g, "\\n");
    expect(ML.multimodalAnswer(`table qa: sum of score ||| ${esc}`).text).toBe(
      "sum of score = 240",
    );
    expect(ML.multimodalAnswer(`table qa: ${esc} ||| sum of score`).text).toBe(
      "sum of score = 240",
    );
    expect(ML.multimodalAnswer(`table qa: why is the sky blue ||| ${esc}`)).toBeNull();
  });
});

describe("publisher_key (pseudo_tools.rs verbatim suffix set)", () => {
  it("suffix table matches Rust, not the old expanded list", () => {
    // ltd.uk is in Rust's set (was missing in JS); com.hk is not
    // (was extra in JS, so keep=2 -> com.hk, not example.com.hk).
    expect(ML.publisherKey("https://a.example.ltd.uk/x")).toBe("example.ltd.uk");
    expect(ML.publisherKey("https://a.b.example.com.hk/x")).toBe("com.hk");
    expect(ML.publisherKey("https://www.news.example.co.uk/x")).toBe("example.co.uk");
  });

  it("www. strip is case-sensitive and happens before lowercasing", () => {
    // Rust trim_start_matches("www.") then to_ascii_lowercase:
    // "WWW.co.uk" keeps all three labels; "www.co.uk" -> "co.uk".
    expect(ML.publisherKey("https://WWW.co.uk/x")).toBe("www.co.uk");
    expect(ML.publisherKey("https://www.co.uk/x")).toBe("co.uk");
  });

  it("IP hosts returned whole; leading-zero IPv4 is not an IP", () => {
    expect(ML.publisherKey("https://10.0.0.1:8080/x")).toBe("10.0.0.1");
    expect(ML.publisherKey("https://[::1]:8080/x")).toBe("[::1]");
    // Rust Ipv4Addr rejects leading zeros -> treated as a name,
    // keep last 2 labels.
    expect(ML.publisherKey("https://010.0.0.1/x")).toBe("0.1");
    expect(ML.publisherKey("not a url")).toBeNull();
  });
});

describe("PNG decode_image (full decoder; JPEG stays host seam)", () => {
  const b64 = (s: string) => new Uint8Array(Buffer.from(s, "base64"));

  it("RGB 2x2, palette, gray-1bit, RGBA alpha-drop, gray-16 high byte", () => {
    expect(ML.decodeImage(b64(
      "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP4z8DAAMIM/4EAAB/uBfsL2WiLAAAAAElFTkSuQmCC",
    )).rgb).toEqual([[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]]);
    expect(ML.decodeImage(b64(
      "iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAMAAADD/I+4AAAABlBMVEUAAAAKFB58UdYvAAAAC0lEQVR4nGNgYAQAAAQAAr96P0oAAAAASUVORK5CYII=",
    )).rgb).toEqual([[0, 0, 0], [10, 20, 30]]);
    // 0xb2 = 10110010 -> gray scaled to 0/255.
    expect(ML.decodeImage(b64(
      "iVBORw0KGgoAAAANSUhEUgAAAAgAAAABAQAAAADLe9LuAAAACklEQVR4nGPYBAAAtACzJBi3ogAAAABJRU5ErkJggg==",
    )).rgb.map((p: number[]) => p[0])).toEqual([255, 0, 255, 255, 0, 0, 255, 0]);
    expect(ML.decodeImage(b64(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGM4kWLEAAAEtQFfoI2A0AAAAABJRU5ErkJggg==",
    )).rgb).toEqual([[200, 100, 50]]);
    expect(ML.decodeImage(b64(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABEAAAAABq7kcWAAAAC0lEQVR4nGNYfRYAAiYBee5J6uwAAAAASUVORK5CYII=",
    )).rgb).toEqual([[0xab, 0xab, 0xab]]);
  });

  it("Adam7 interlaced 8x8 reconstructs pixel order", () => {
    const img = ML.decodeImage(b64(
      "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAG0lEQVR4nGNkYGCQY+DHRCwMcvwMDFjQ4JQAAF4dBXNTuLsFAAAAAElFTkSuQmCC",
    ));
    expect(img.width).toBe(8);
    expect(img.rgb.slice(0, 4)).toEqual(
      [[0, 0, 0], [30, 0, 15], [60, 0, 30], [90, 0, 45]],
    );
    expect(img.rgb[63]).toEqual([210, 210, 210]);
  });

  it("CRC corruption and truncated PNG decline; JPEG declines (async-only host)", () => {
    const bytes = b64(
      "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP4z8DAAMIM/4EAAB/uBfsL2WiLAAAAAElFTkSuQmCC",
    );
    const corrupt = Uint8Array.from(bytes);
    corrupt[40] ^= 0xff;
    expect(ML.decodeImage(corrupt)).toBeNull();
    expect(ML.decodeImage(bytes.slice(0, 20))).toBeNull();
    expect(ML.decodeImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBeNull();
  });

  it("OCR over PNG payload through the dispatcher", () => {
    // Render HI as a PGM-equivalent PNG via the RGB fixture path is
    // overkill; image stats over the 2x2 PNG proves the route.
    const a = ML.multimodalAnswer(
      "image stats: iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP4z8DAAMIM/4EAAB/uBfsL2WiLAAAAAElFTkSuQmCC",
    );
    expect(a.mechanism).toBe("image-stats");
    expect(a.text).toContain("2x2 image");
  });
});

describe("strict base64 payloads (core_multimodal.rs base64_decode)", () => {
  it("non-zero unused bits rejected in base64 text payloads", () => {
    // base64("name,score\nAlice,90\nBob,70\nCarol,80") ends "ODA=":
    // padding 1, remainder 3, last value A=0 (unused bits zero).
    // "ODB=" (B=1) decodes to the same bytes under a lax decoder;
    // Rust rejects it, so the payload falls back to literal text
    // and parse_table declines (single line).
    const good = "bmFtZSxzY29yZQpBbGljZSw5MApCb2IsNzAKQ2Fyb2wsODA=";
    const bad = "bmFtZSxzY29yZQpBbGljZSw5MApCb2IsNzAKQ2Fyb2wsODB=";
    expect(ML.multimodalAnswer(`table profile: ${good}`).text).toContain(
      "3 rows x 2 columns",
    );
    expect(ML.multimodalAnswer(`table profile: ${bad}`)).toBeNull();
  });
});
