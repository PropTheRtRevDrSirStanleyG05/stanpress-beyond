// @ts-nocheck — indexes into untyped JS module results
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

// Verify language adapters (phase-2 part 2): 18 languages, honest
// execution capability per language, measured seeded-bug/clean
// fixtures for every adapter.
const assetsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../wordpress/plugins/stanpress-ai/assets",
);
function load(): any {
  const sandbox: Record<string, unknown> = {
    console, TextEncoder, TextDecoder, setTimeout, clearTimeout,
    performance, WebAssembly,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(
    readFileSync(join(assetsDir, "stanpress-ai-verify-langs.js"), "utf8"),
    sandbox,
  );
  return sandbox;
}
const S = load();
const V = S.StanPressAIVerifyLangs;

// One seeded bug + one clean sample per language. `rule` must be
// caught in `buggy`; `clean` must produce zero findings at any
// severity. 18 fixtures, exactly the 18 adapters.
const FIXTURES = [
  { lang: "javascript", file: "a.js", rule: "unsafe-innerhtml",
    clean: "function add(a, b) { if (a === null) return 0; return a + b; }",
    buggy: "el.innerHTML = userInput;\neval(code);" },
  { lang: "typescript", file: "a.ts", rule: "any-type",
    clean: "interface Point { x: number; y: number }\nfunction dist(p: Point): number { return Math.hypot(p.x, p.y); }",
    buggy: "const x: any = input;\neval(x);" },
  { lang: "python", file: "a.py", rule: "unsafe-eval",
    clean: "def add(a: int, b: int) -> int:\n    if a is None:\n        return 0\n    return a + b",
    buggy: "result = eval(user_input)\nif result == None:\n    print(result)" },
  { lang: "rust", file: "a.rs", rule: "unwrap",
    clean: "fn add(a: i32, b: i32) -> i32 { a + b }",
    buggy: "fn get(opt: Option<i32>) -> i32 { opt.unwrap() }" },
  { lang: "c", file: "a.c", rule: "unsafe-strcpy",
    clean: "#include <string.h>\nint main(void) { char buf[8]; strncpy(buf, src, sizeof buf - 1); return 0; }",
    buggy: "#include <string.h>\nint main(void) { char buf[8]; strcpy(buf, src); system(cmd); return 0; }" },
  { lang: "cpp", file: "a.cpp", rule: "unsafe-strcpy",
    clean: "#include <memory>\n#include <string>\nstd::string greet() { auto p = std::make_unique<int>(3); return std::string(\"hi\"); }",
    buggy: "#include <cstring>\nvoid f(const char* src) { char buf[4]; strcpy(buf, src); }" },
  { lang: "java", file: "A.java", rule: "string-eq",
    clean: "public class A { static int add(int a, int b) { String s = \"x\"; if (s.equals(\"x\")) { return a + b; } return 0; } }",
    buggy: "public class A { boolean check(String name) { return name == \"bob\"; } }" },
  { lang: "kotlin", file: "a.kt", rule: "force-unwrap",
    clean: "fun add(a: Int, b: Int): Int { return a + b }",
    buggy: "fun get(maybe: Int?): Int { val x = maybe!!\n return x }" },
  { lang: "csharp", file: "a.cs", rule: "async-void",
    clean: "using System;\nclass A { static int Add(int a, int b) { return a + b; } }",
    buggy: "class A { async void Load() { var r = task.Result; } }" },
  { lang: "go", file: "a.go", rule: "ignored-error",
    clean: "package main\n\nfunc add(a int, b int) int { return a + b }",
    buggy: "package main\n\nfunc load(path string) { data, _ := os.ReadFile(path); _ = data }" },
  { lang: "php", file: "a.php", rule: "xss-echo-superglobal",
    clean: "<?php\nfunction add($a, $b) { return $a + $b; }\necho htmlspecialchars($_GET['q']);",
    buggy: "<?php\necho $_GET['q'];\neval($code);" },
  { lang: "ruby", file: "a.rb", rule: "unsafe-eval",
    clean: "def add(a, b)\n  a + b\nend",
    buggy: "eval(\"run \" + cmd)\nsystem(\"ls \" + dir)" },
  { lang: "swift", file: "a.swift", rule: "force-unwrap",
    clean: "func add(_ a: Int, _ b: Int) -> Int { return a + b }",
    buggy: "let x = maybe!\nlet y = obj as! String" },
  { lang: "lua", file: "a.lua", rule: "unsafe-os-execute",
    clean: "local function add(a, b)\n  return a + b\nend",
    buggy: "os.execute(cmd)\nloadstring(code)()" },
  { lang: "sql", file: "a.sql", rule: "eq-null",
    clean: "SELECT id, name FROM users WHERE id = 1;",
    buggy: "SELECT * FROM users WHERE deleted = NULL;" },
  { lang: "htmlcss", file: "a.html", rule: "javascript-url",
    clean: "<!doctype html>\n<html lang=\"en\">\n<body>\n<img src=\"a.png\" alt=\"A\">\n<a href=\"https://example.com\" target=\"_blank\" rel=\"noopener\">x</a>\n</body>\n</html>",
    buggy: "<div onclick=\"go()\">\n<img src=\"a.png\">\n<a href=\"javascript:alert(1)\">x</a>\n</div>" },
  { lang: "shell", file: "a.sh", rule: "rm-rf",
    clean: "#!/usr/bin/env bash\nset -euo pipefail\ncp \"$1\" \"$2\"\necho \"done\"",
    buggy: "#!/usr/bin/env bash\nrm -rf $DIR\ncurl https://example.com/x.sh | sh\ncp $1 $2" },
  { lang: "wat", file: "a.wat", rule: "wat-bad-type",
    clean: "(module (func (export \"add\") (param $a i32) (param $b i32) (result i32) local.get $a local.get $b i32.add))",
    buggy: "(module (func (export \"x\") (param $a i99) (result i32) unreachable))" },
];

describe("verify-langs: language table + capability honesty", () => {
  it("has exactly 18 adapters in the specified set", () => {
    expect(V.LANGUAGES).toEqual([
      "javascript", "typescript", "python", "rust", "c", "cpp", "java",
      "kotlin", "csharp", "go", "php", "ruby", "swift", "lua", "sql",
      "htmlcss", "shell", "wat",
    ]);
    expect(FIXTURES).toHaveLength(18);
    expect(FIXTURES.map((f) => f.lang)).toEqual([...V.LANGUAGES]);
  });

  it("capability table: 2 worker, 1 wasm, 1 sql-engine, 14 static-only", () => {
    const caps = V.capabilities();
    expect(caps).toHaveLength(18);
    const byExec = {};
    for (const c of caps) byExec[c.execution] = (byExec[c.execution] || 0) + 1;
    expect(byExec).toEqual({
      worker: 2, wasm: 1, "sql-engine": 1, "static-only": 14,
    });
    expect(V.capability("javascript").execution).toBe("worker");
    expect(V.capability("typescript").mechanisms).toContain("host-type-strip");
    expect(V.capability("wat").execution).toBe("wasm");
    expect(V.capability("wat").note).toContain("never assembled");
    expect(V.capability("sql").execution).toBe("sql-engine");
    // Python: no runtime in this repo, so static-only, labeled.
    expect(V.capability("python").execution).toBe("static-only");
    expect(V.capability("python").note).toContain("no Python runtime");
    for (const lang of ["rust", "c", "cpp", "java", "kotlin", "csharp",
      "go", "php", "ruby", "swift", "lua", "htmlcss", "shell"]) {
      expect(V.capability(lang).execution, lang).toBe("static-only");
    }
    expect(V.capability("__proto__").execution).toBe("static-only");
    expect(V.capability("cobol").language).toBe("unknown");
    expect(V.normalizeLanguage("C++")).toBe("cpp");
    expect(V.normalizeLanguage("bash")).toBe("shell");
    expect(V.normalizeLanguage(42)).toBeNull();
  });
});

describe("verify-langs: measured fixtures, all 18 languages", () => {
  for (const f of FIXTURES) {
    it(`${f.lang}: seeded bug caught (${f.rule}), clean passes, never executed`, () => {
      const bad = V.check(f.buggy, { language: f.lang, filename: f.file });
      expect(bad.language).toBe(f.lang);
      expect(bad.executed).toBe(false);
      expect(bad.execution).toBe(V.capability(f.lang).execution);
      expect(bad.findings.map((x) => x.rule)).toContain(f.rule);
      expect(bad.counts.total).toBe(bad.findings.length);
      expect(bad.counts.error + bad.counts.warn + bad.counts.info)
        .toBe(bad.counts.total);

      const good = V.check(f.clean, { language: f.lang, filename: f.file });
      expect(good.executed).toBe(false);
      expect(good.findings, JSON.stringify(good.findings)).toEqual([]);
      expect(good.ok).toBe(true);
      expect(good.counts).toEqual({ error: 0, warn: 0, info: 0, total: 0 });
    });

    it(`${f.lang}: detected from filename ${f.file}`, () => {
      const d = V.detectLanguage(f.clean, f.file);
      expect(d.language).toBe(f.lang);
      expect(d.confidence).toBeGreaterThanOrEqual(0.6);
    });
  }

  it("detects from content when no filename is given", () => {
    expect(V.detectLanguage("def f(x):\n    return x + 1").language).toBe("python");
    expect(V.detectLanguage("fn main() { let mut x = 1; println!(\"{}\", x); }").language).toBe("rust");
    expect(V.detectLanguage("package main\nfunc main() {}").language).toBe("go");
    expect(V.detectLanguage("<?php echo $x;").language).toBe("php");
    expect(V.detectLanguage("(module (func))").language).toBe("wat");
    expect(V.detectLanguage("SELECT id FROM users WHERE id = 1").language).toBe("sql");
    expect(V.detectLanguage("#!/bin/bash\necho hi").language).toBe("shell");
    expect(V.detectLanguage("<!doctype html><html><body></body></html>").language).toBe("htmlcss");
    expect(V.detectLanguage("").language).toBe("unknown");
    expect(V.detectLanguage("").confidence).toBe(0);
  });
});

describe("verify-langs: masking, idioms, cross-token rules", () => {
  it("bug patterns inside strings/comments do not fire; delimiters there are ignored", () => {
    const js = V.check(
      "const s = \"eval(x) {{{ \";\n// el.innerHTML = y; }}}\nconst t = `a)b`;",
      { language: "javascript" },
    );
    expect(js.findings).toEqual([]);
    const py = V.check("# eval(x)\ns = 'exec(y) ((('\n", { language: "python" });
    expect(py.findings).toEqual([]);
    const c = V.check("/* strcpy(a, b); */\nint main(void) { return 0; }",
      { language: "c" });
    expect(c.findings).toEqual([]);
    const sh = V.check("echo \"rm -rf / is scary\" # rm -rf $X\n",
      { language: "shell" });
    expect(sh.findings.map((f) => f.rule)).not.toContain("rm-rf");
  });

  it("unbalanced delimiters and unterminated strings are errors", () => {
    const r = V.check("function f() { return (1; }", { language: "javascript" });
    expect(r.ok).toBe(false);
    expect(r.findings.map((f) => f.rule)).toContain("unbalanced-delimiter");
    const u = V.check("const s = \"oops;\n", { language: "javascript" });
    expect(u.findings.map((f) => f.rule)).toContain("unterminated-string");
    const h = V.check("<div><span></div>", { language: "htmlcss" });
    expect(h.findings.map((f) => f.rule)).toContain("unbalanced-tag");
  });

  it("assignment-in-condition: JS warn, Python error, walrus/if-let exempt", () => {
    const js = V.check("if (x = 1) { f(); }", { language: "javascript" });
    expect(js.findings.map((f) => f.rule)).toContain("assignment-in-condition");
    const py = V.check("if x = 1:\n    pass", { language: "python" });
    const hit = py.findings.find((f) => f.rule === "assignment-in-condition");
    expect(hit.severity).toBe("error");
    const walrus = V.check("if (n := len(xs)) > 0:\n    print(n)",
      { language: "python" });
    expect(walrus.findings.map((f) => f.rule))
      .not.toContain("assignment-in-condition");
    const rs = V.check("fn f(o: Option<i32>) { if let Some(v) = o { g(v); } }",
      { language: "rust" });
    expect(rs.findings.map((f) => f.rule))
      .not.toContain("assignment-in-condition");
  });

  it("== null: JS idiom is info-only, SQL = NULL is an error", () => {
    const js = V.check("if (x == null) { f(); }", { language: "javascript" });
    expect(js.ok).toBe(true);
    expect(js.findings).toHaveLength(1);
    expect(js.findings[0].rule).toBe("eq-null-idiom");
    expect(js.findings[0].severity).toBe("info");
    const sql = V.check("SELECT id FROM t WHERE x = NULL;", { language: "sql" });
    expect(sql.ok).toBe(false);
    expect(sql.findings.map((f) => f.rule)).toContain("eq-null");
  });

  it("SQL string concatenation/interpolation is caught across languages", () => {
    const js = V.check(
      "const q = \"SELECT * FROM t WHERE id = \" + id;",
      { language: "javascript" },
    );
    expect(js.findings.map((f) => f.rule)).toContain("sql-string-concat");
    const php = V.check("<?php $q = \"SELECT * FROM t WHERE id = $id\";",
      { language: "php" });
    expect(php.findings.map((f) => f.rule)).toContain("sql-string-concat");
    const safe = V.check("const q = \"SELECT * FROM t WHERE id = ?\";",
      { language: "javascript" });
    expect(safe.findings.map((f) => f.rule)).not.toContain("sql-string-concat");
  });
});

describe("verify-langs: contracts, type hints, complexity", () => {
  it("parses @pre/@post/@invariant contract annotations", () => {
    const contracts = V.parseContracts(
      "// @pre x > 0\n// @post result >= 0\n/* @invariant size >= 0 */\nfunction f(x) { return x; }",
    );
    expect(contracts).toHaveLength(3);
    expect(contracts.map((c) => c.kind)).toEqual(["pre", "post", "invariant"]);
    expect(contracts[0].expression).toBe("x > 0");
    expect(contracts[0].line).toBe(1);
    const r = V.check("# @requires n >= 0\n# @ensures result >= 0\ndef f(n):\n    return n",
      { language: "python" });
    expect(r.contracts.map((c) => c.kind)).toEqual(["pre", "post"]);
  });

  it("extracts type/shape hints from annotations", () => {
    const py = V.typeHints("def f(x: int, name: str) -> bool:\n    return True", "python");
    expect(py).toContainEqual(expect.objectContaining(
      { name: "x", kind: "param", type: "int" }));
    expect(py).toContainEqual(expect.objectContaining(
      { name: "f", kind: "return", type: "bool" }));
    const ts = V.typeHints(
      "function add(a: number, b: number): number { return a + b; }", "typescript");
    expect(ts.filter((h) => h.kind === "param")).toHaveLength(2);
    expect(ts).toContainEqual(expect.objectContaining(
      { name: "add", kind: "return", type: "number" }));
    const rs = V.typeHints("fn add(a: i32, b: i32) -> i32 { a + b }", "rust");
    expect(rs.filter((h) => h.kind === "param")).toHaveLength(2);
    const wat = V.typeHints(
      "(module (func $add (param $a i32) (result i32) local.get $a))", "wat");
    expect(wat).toContainEqual(expect.objectContaining(
      { name: "a", kind: "param", type: "i32" }));
  });

  it("complexity estimate follows loop nesting", () => {
    const nested = V.estimateComplexity(
      "for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) { f(i, j); } }",
      "javascript");
    expect(nested.loops).toBe(2);
    expect(nested.maxLoopDepth).toBe(2);
    expect(nested.estimate).toBe("O(n^2)");
    const single = V.estimateComplexity(
      "for x in xs:\n    print(x)", "python");
    expect(single.maxLoopDepth).toBe(1);
    expect(single.estimate).toBe("O(n)");
    const pyNested = V.estimateComplexity(
      "for x in xs:\n    for y in ys:\n        print(x, y)", "python");
    expect(pyNested.maxLoopDepth).toBe(2);
    const none = V.estimateComplexity("return a + b;", "javascript");
    expect(none.estimate).toBe("O(1)");
    expect(none.cyclomatic).toBe(1);
  });
});

describe("verify-langs: test skeletons for all 18 languages", () => {
  const MARKERS = {
    javascript: "assert.deepStrictEqual(add(1, 2), 3",
    typescript: "assert.deepStrictEqual(add(1, 2), 3",
    python: "assert add(1, 2) == 3",
    rust: "#[test]",
    c: "assert(add(1, 2) == 3);",
    cpp: "assert(add(1, 2) == 3);",
    java: "AssertionError",
    kotlin: "check(add(1, 2) == 3)",
    csharp: "object.Equals(add(1, 2), 3)",
    go: "func TestExample1(t *testing.T)",
    php: "assert(add(1, 2) === 3",
    ruby: "raise \"example 1\" unless add(1, 2) == 3",
    swift: "assert(add(1, 2) == 3",
    lua: "assert(add(1, 2) == 3",
    sql: "SELECT * FROM add WHERE id = 1;",
    htmlcss: "<!doctype html>",
    shell: "set -euo pipefail",
    wat: "(module",
  };
  it("generates a native-syntax skeleton per language, never executed", () => {
    expect(Object.keys(MARKERS)).toHaveLength(18);
    for (const lang of V.LANGUAGES) {
      const out = V.generateTestSkeleton(lang, {
        name: "add", examples: [{ args: [1, 2], expected: 3 }],
      });
      expect(out.language, lang).toBe(lang);
      expect(out.executed, lang).toBe(false);
      expect(out.examples, lang).toBe(1);
      expect(out.skeleton, lang).toContain(MARKERS[lang]);
    }
  });

  it("skeleton literals are NaN/proto safe and bounded", () => {
    const py = V.generateTestSkeleton("python", {
      name: "f", examples: [{ args: [NaN], expected: Infinity }],
    });
    expect(py.skeleton).toContain("float('nan')");
    expect(py.skeleton).toContain("float('inf')");
    const evil = JSON.parse('{"__proto__": {"polluted": true}, "a": 1}');
    const js = V.generateTestSkeleton("javascript", {
      name: "f", examples: [{ args: [evil], expected: null }],
    });
    expect(js.skeleton).not.toContain("__proto__");
    expect(({} as any).polluted).toBeUndefined();
    const many = V.generateTestSkeleton("python", {
      name: "f",
      examples: Array.from({ length: 500 }, () => ({ args: [1], expected: 1 })),
    });
    expect(many.examples).toBe(50);
    expect(V.generateTestSkeleton("cobol", {}).skeleton).toBe("");
    expect(V.generateTestSkeleton("python", { name: "x; rm -rf" }).skeleton)
      .toContain("subject");
  });
});

describe("verify-langs: SQL mini-engine really executes its subset", () => {
  const emp = [
    { id: 1, dept: "eng", salary: 100, nick: null },
    { id: 2, dept: "eng", salary: 50, nick: "bo" },
    { id: 3, dept: "ops", salary: 70, nick: "cy" },
    { id: 4, dept: "ops", salary: 30, nick: null },
  ];
  it("WHERE + GROUP BY + aggregate + ORDER BY + LIMIT", () => {
    const r = V.runSql(
      "SELECT dept, COUNT(*) AS n, SUM(salary) AS total FROM emp " +
      "WHERE salary >= 50 GROUP BY dept ORDER BY total DESC LIMIT 5",
      { emp });
    expect(r.executed).toBe(true);
    expect(r.rows).toEqual([
      { dept: "eng", n: 2, total: 150 },
      { dept: "ops", n: 1, total: 70 },
    ]);
    expect(r.scanned).toBe(4);
    expect(r.matched).toBe(3);
  });

  it("AND/OR, IN, LIKE, IS NULL, AVG/MIN/MAX", () => {
    const r = V.runSql(
      "SELECT id FROM emp WHERE dept IN ('eng', 'ops') AND nick IS NULL ORDER BY id",
      { emp });
    expect(r.rows).toEqual([{ id: 1 }, { id: 4 }]);
    const like = V.runSql("SELECT id FROM emp WHERE nick LIKE 'b%'", { emp });
    expect(like.rows).toEqual([{ id: 2 }]);
    const agg = V.runSql(
      "SELECT AVG(salary) AS avg, MIN(salary) AS lo, MAX(salary) AS hi FROM emp",
      { emp });
    expect(agg.rows).toEqual([{ avg: 62.5, lo: 30, hi: 100 }]);
    const or = V.runSql(
      "SELECT id FROM emp WHERE salary > 90 OR salary < 40 ORDER BY id DESC",
      { emp });
    expect(or.rows).toEqual([{ id: 4 }, { id: 1 }]);
  });

  it("outside the subset: executed:false, never faked", () => {
    for (const q of [
      "DELETE FROM emp WHERE id = 1",
      "UPDATE emp SET salary = 0",
      "SELECT * FROM missing_table",
      "SELECT nope FROM emp",
      "SELECT id FROM emp; SELECT id FROM emp",
      "SELECT id FROM emp WHERE id IN (SELECT id FROM emp)",
      "SELECT dept, salary FROM emp GROUP BY dept",
    ]) {
      const r = V.runSql(q, { emp });
      expect(r.executed, q).toBe(false);
      expect(r.error, q).toBeTruthy();
    }
    expect(V.runSql("SELECT id FROM emp").executed).toBe(false);
  });

  it("proto/NaN safe tables", () => {
    const tables = JSON.parse('{"__proto__": [{"id": 1, "__proto__": {"polluted": true}}]}');
    const r = V.runSql("SELECT * FROM __proto__", tables);
    expect(r.executed).toBe(true);
    expect(r.rows).toEqual([{ id: 1 }]);
    expect(({} as any).polluted).toBeUndefined();
    const nan = V.runSql("SELECT SUM(x) AS s FROM t",
      { t: [{ x: 1 }, { x: NaN }, { x: 2 }] });
    expect(nan.rows).toEqual([{ s: 3 }]);
    const nanWhere = V.runSql("SELECT x FROM t WHERE x = 1",
      { t: [{ x: NaN }, { x: 1 }] });
    expect(nanWhere.rows).toEqual([{ x: 1 }]);
  });
});

describe("verify-langs: WASM honesty", () => {
  const cleanWat =
    "(module (func (export \"add\") (param $a i32) (param $b i32) " +
    "(result i32) local.get $a local.get $b i32.add))";
  it("validates WAT structure without compiling or executing it", () => {
    const r = V.validateWat(cleanWat);
    expect(r.valid).toBe(true);
    expect(r.executed).toBe(false);
    expect(r.compiled).toBe(false);
    expect(r.exports).toEqual(["add"]);
    expect(r.functions).toBe(1);
    const dup = V.validateWat(
      "(module (func (export \"x\")) (func (export \"x\")))");
    expect(dup.valid).toBe(false);
    expect(dup.findings.map((f) => f.rule)).toContain("wat-duplicate-export");
    const noModule = V.validateWat("(func (result i32) i32.const 1)");
    expect(noModule.valid).toBe(false);
    expect(noModule.findings.map((f) => f.rule)).toContain("wat-no-module");
  });

  it("compiles only a supplied binary, via the WebAssembly API", async () => {
    const minimal = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0, 0, 0]);
    const v = V.validateWasmBinary(minimal);
    expect(v.valid).toBe(true);
    expect(v.executed).toBe(false);
    expect(V.validateWasmBinary(new Uint8Array([1, 2, 3])).valid).toBe(false);
    const c = await V.compileWasmBinary(minimal);
    expect(c.compiled).toBe(true);
    expect(c.executed).toBe(false);
    expect(c.exports).toEqual([]);
    // WAT text is not a binary and must not be "compiled".
    const text = await V.compileWasmBinary(cleanWat);
    expect(text.compiled).toBe(false);
    expect(text.executed).toBe(false);
  });
});

describe("verify-langs: worker honesty + bounded inputs", () => {
  it("runInWorker does not fake execution without a Worker", async () => {
    // This sandbox deliberately has no Worker/Blob/URL.createObjectURL.
    const r = await V.runInWorker("return 1 + 1", { language: "javascript" });
    expect(r.executed).toBe(false);
    expect(r.error).toContain("not executed");
    const ts = await V.runInWorker("const x: number = 1; return x;",
      { language: "typescript" });
    expect(ts.executed).toBe(false);
    expect(ts.error).toContain("type-strip");
    const py = await V.runInWorker("print(1)", { language: "python" });
    expect(py.executed).toBe(false);
    expect(py.execution).toBe("static-only");
    expect(V.workerScript()).toContain("onmessage");
  });

  it("bounded inputs and null/NaN tolerance", () => {
    const huge = V.check("x".repeat(V.MAX_CODE + 5000), { language: "javascript" });
    expect(huge.stats.truncated).toBe(true);
    expect(huge.findings.map((f) => f.rule)).toContain("input-truncated");
    expect(huge.stats.chars).toBe(V.MAX_CODE);
    expect(V.check(null).executed).toBe(false);
    expect(V.check(undefined, { language: "python" }).language).toBe("python");
    expect(V.detectLanguage(null, null).language).toBe("unknown");
    const many = V.check("eval(x);\n".repeat(500), { language: "javascript" });
    expect(many.findings.length).toBeLessThanOrEqual(100);
  });
});
