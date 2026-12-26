/**
 * Orion-Synthexis Verify language adapters (phase-2 part 2).
 *
 * Lazy sibling module: loaded only when verification of a language
 * other than the host's built-in JS/TS path is requested, never in
 * the default plugin payload path.
 *
 * Eighteen adapters: JavaScript, TypeScript, Python, Rust, C, C++,
 * Java, Kotlin, C#, Go, PHP, Ruby, Swift, Lua, SQL, HTML/CSS,
 * shell (bash), WebAssembly text (WAT).
 *
 * Honesty contract — execution is never claimed unless it happened:
 *  - JavaScript / TypeScript: execution 'worker'. check() itself is
 *    static; runInWorker() really runs code only when the host
 *    provides a Web Worker (Blob + Worker). TypeScript additionally
 *    needs host type-stripping first: runInWorker refuses raw TS
 *    unless the caller passes already-transpiled code.
 *  - WebAssembly text: execution 'wasm'. WAT structure is validated
 *    statically; there is no wat2wasm assembler in this repo, so WAT
 *    text is NEVER compiled or run here. Only a caller-supplied
 *    binary module is compiled, via the WebAssembly API
 *    (validateWasmBinary / compileWasmBinary), and compilation is
 *    reported as compiled, not executed (no instantiation).
 *  - SQL: execution 'sql-engine'. A bounded in-memory mini-engine
 *    really executes a SELECT/WHERE/GROUP BY/ORDER BY/LIMIT subset
 *    against caller-supplied tables. Anything outside the subset
 *    returns executed:false with the reason; it is not faked.
 *  - Python: execution 'static-only'. Verified 2026-12-26: this
 *    repo ships no Python runtime (no Pyodide/Brython/MicroPython),
 *    so Python is never executed here.
 *  - Every other language: execution 'static-only'.
 * capability(lang) returns that table per language, and every
 * check() result carries executed:false plus the capability, so a
 * caller cannot mistake a static pass for a run.
 *
 * Static checks are tokenizer-level: strings and comments are
 * masked per language comment/string syntax first (length and
 * newlines preserved, quote characters kept), then balanced
 * delimiters, assignment-in-condition, ==null idioms, unsafe APIs,
 * and idiom/security rules run on the masked text, so a bug
 * pattern inside a string or comment never fires. Also: type/shape
 * hints from annotations, contract annotations (@pre/@post and
 * friends in comments), a loop-nesting complexity estimate, and a
 * generated test skeleton in each language's own syntax.
 *
 * Bounded inputs throughout (code cap, finding cap, example cap,
 * SQL row cap); NaN- and prototype-safe (Map-based lookups, no
 * caller key is ever assigned onto a plain object).
 * GPL-2.0-or-later (part of StanPress Beyond).
 */
(function (global) {
	'use strict';

	var VERSION = '0.1.0';
	var MAX_CODE = 262144; /* 256 KiB of source per check */
	var MAX_FINDINGS = 100;
	var MAX_EXAMPLES = 50;
	var MAX_SQL_ROWS = 10000;
	var MAX_SQL_LIMIT = 1000;

	/* ---------------- language table ----------------
	 * line: line-comment starters; block: [open, close] pairs;
	 * quotes: string delimiters; nestedBlock: block comments nest
	 * (Rust/Kotlin/Swift/WAT); triple: """ / ''' strings. */
	var LANG_DEFS = [
		{ id: 'javascript', label: 'JavaScript', ext: ['js', 'mjs', 'cjs', 'jsx'],
			execution: 'worker',
			mechanisms: ['static-checks', 'web-worker-sandbox'],
			line: ['//'], block: [['/*', '*/']], quotes: ['"', "'", '`'] },
		{ id: 'typescript', label: 'TypeScript', ext: ['ts', 'mts', 'cts', 'tsx'],
			execution: 'worker',
			mechanisms: ['static-checks', 'host-type-strip', 'web-worker-sandbox'],
			line: ['//'], block: [['/*', '*/']], quotes: ['"', "'", '`'] },
		{ id: 'python', label: 'Python', ext: ['py', 'pyi'],
			execution: 'static-only',
			mechanisms: ['static-checks'],
			note: 'no Python runtime ships in this repo (no Pyodide/Brython/MicroPython); static checks only',
			line: ['#'], block: [], quotes: ['"', "'"], triple: true },
		{ id: 'rust', label: 'Rust', ext: ['rs'],
			execution: 'static-only', mechanisms: ['static-checks'],
			line: ['//'], block: [['/*', '*/']], quotes: ['"'], nestedBlock: true },
		{ id: 'c', label: 'C', ext: ['c', 'h'],
			execution: 'static-only', mechanisms: ['static-checks'],
			line: ['//'], block: [['/*', '*/']], quotes: ['"', "'"] },
		{ id: 'cpp', label: 'C++', ext: ['cpp', 'cc', 'cxx', 'hpp', 'hh', 'hxx'],
			execution: 'static-only', mechanisms: ['static-checks'],
			line: ['//'], block: [['/*', '*/']], quotes: ['"', "'"] },
		{ id: 'java', label: 'Java', ext: ['java'],
			execution: 'static-only', mechanisms: ['static-checks'],
			line: ['//'], block: [['/*', '*/']], quotes: ['"', "'"], triple: true },
		{ id: 'kotlin', label: 'Kotlin', ext: ['kt', 'kts'],
			execution: 'static-only', mechanisms: ['static-checks'],
			line: ['//'], block: [['/*', '*/']], quotes: ['"'], triple: true, nestedBlock: true },
		{ id: 'csharp', label: 'C#', ext: ['cs'],
			execution: 'static-only', mechanisms: ['static-checks'],
			line: ['//'], block: [['/*', '*/']], quotes: ['"', "'"], triple: true },
		{ id: 'go', label: 'Go', ext: ['go'],
			execution: 'static-only', mechanisms: ['static-checks'],
			line: ['//'], block: [['/*', '*/']], quotes: ['"', "'", '`'] },
		{ id: 'php', label: 'PHP', ext: ['php'],
			execution: 'static-only', mechanisms: ['static-checks'],
			line: ['//', '#'], block: [['/*', '*/']], quotes: ['"', "'"] },
		{ id: 'ruby', label: 'Ruby', ext: ['rb'],
			execution: 'static-only', mechanisms: ['static-checks'],
			line: ['#'], block: [], quotes: ['"', "'"] },
		{ id: 'swift', label: 'Swift', ext: ['swift'],
			execution: 'static-only', mechanisms: ['static-checks'],
			line: ['//'], block: [['/*', '*/']], quotes: ['"'], triple: true, nestedBlock: true },
		{ id: 'lua', label: 'Lua', ext: ['lua'],
			execution: 'static-only', mechanisms: ['static-checks'],
			line: ['--'], block: [], quotes: ['"', "'"] },
		{ id: 'sql', label: 'SQL', ext: ['sql'],
			execution: 'sql-engine',
			mechanisms: ['static-checks', 'in-memory-select-engine'],
			note: 'mini-engine executes only the SELECT/WHERE/GROUP BY/ORDER BY/LIMIT subset; everything else is static-only and labeled executed:false',
			line: ['--'], block: [['/*', '*/']], quotes: ["'", '"', '`'] },
		{ id: 'htmlcss', label: 'HTML/CSS', ext: ['html', 'htm', 'css'],
			execution: 'static-only', mechanisms: ['static-checks'],
			line: [], block: [['/*', '*/']], quotes: ['"', "'"] },
		{ id: 'shell', label: 'Shell (bash)', ext: ['sh', 'bash', 'zsh'],
			execution: 'static-only', mechanisms: ['static-checks'],
			line: ['#'], block: [], quotes: ['"', "'"] },
		{ id: 'wat', label: 'WebAssembly text', ext: ['wat'],
			execution: 'wasm',
			mechanisms: ['static-checks', 'wat-structure-validation', 'wasm-binary-compile'],
			note: 'WAT text is validated, never assembled or run (no wat2wasm in this repo); only a caller-supplied binary is compiled via the WebAssembly API, without instantiation',
			line: [';;'], block: [['(;', ';)']], quotes: ['"'], nestedBlock: true },
	];
	var LANG_MAP = new Map();
	var EXT_MAP = new Map();
	LANG_DEFS.forEach(function (d) {
		LANG_MAP.set(d.id, d);
		d.ext.forEach(function (e) { EXT_MAP.set(e, d.id); });
	});
	var LANGUAGES = Object.freeze(LANG_DEFS.map(function (d) { return d.id; }));

	var ALIASES = new Map([
		['js', 'javascript'], ['javascript', 'javascript'], ['node', 'javascript'],
		['ts', 'typescript'], ['typescript', 'typescript'],
		['py', 'python'], ['python', 'python'], ['python3', 'python'],
		['rs', 'rust'], ['rust', 'rust'],
		['c', 'c'], ['cpp', 'cpp'], ['c++', 'cpp'], ['cplusplus', 'cpp'],
		['java', 'java'], ['kt', 'kotlin'], ['kotlin', 'kotlin'],
		['cs', 'csharp'], ['c#', 'csharp'], ['csharp', 'csharp'],
		['go', 'go'], ['golang', 'go'], ['php', 'php'],
		['rb', 'ruby'], ['ruby', 'ruby'], ['swift', 'swift'], ['lua', 'lua'],
		['sql', 'sql'], ['html', 'htmlcss'], ['css', 'htmlcss'],
		['htmlcss', 'htmlcss'], ['html/css', 'htmlcss'],
		['sh', 'shell'], ['bash', 'shell'], ['zsh', 'shell'], ['shell', 'shell'],
		['wat', 'wat'], ['wasm', 'wat'], ['webassembly', 'wat'],
		['webassembly text', 'wat'],
	]);

	function normalizeLanguage(lang) {
		if (typeof lang !== 'string') return null;
		var key = lang.trim().toLowerCase();
		return ALIASES.has(key) ? ALIASES.get(key) : null;
	}

	function capability(lang) {
		var id = normalizeLanguage(lang);
		if (!id) {
			return { language: 'unknown', execution: 'static-only',
				mechanisms: ['static-checks'],
				note: 'unknown language; generic static checks only, never executed' };
		}
		var d = LANG_MAP.get(id);
		var out = { language: id, label: d.label, execution: d.execution,
			mechanisms: d.mechanisms.slice() };
		if (d.note) out.note = d.note;
		if (id === 'javascript') {
			out.note = 'check() is static; runInWorker() executes only when the host provides a Web Worker';
		}
		if (id === 'typescript') {
			out.note = 'check() is static; execution needs host type-stripping, then runInWorker() with the transpiled code';
		}
		return out;
	}

	function capabilities() {
		return LANGUAGES.map(function (id) { return capability(id); });
	}

	/* ---------------- input hygiene ---------------- */
	function asCode(code) {
		if (typeof code === 'string') return code;
		if (code == null) return '';
		return String(code);
	}
	function clampCode(code) {
		var s = asCode(code);
		if (s.length <= MAX_CODE) return { code: s, truncated: false };
		return { code: s.slice(0, MAX_CODE), truncated: true };
	}
	var lineCache = { code: null, starts: null };
	function lineAt(code, index) {
		/* cached newline index + binary search: a naive rescan per
		 * delimiter is O(n^2) on delimiter-dense bounded input */
		if (lineCache.code !== code) {
			var starts = [0];
			for (var i = 0; i < code.length; i++) {
				if (code.charCodeAt(i) === 10) starts.push(i + 1);
			}
			lineCache = { code: code, starts: starts };
		}
		var lo = 0, hi = lineCache.starts.length - 1;
		while (lo < hi) {
			var mid = (lo + hi + 1) >> 1;
			if (lineCache.starts[mid] <= index) lo = mid; else hi = mid - 1;
		}
		return lo + 1;
	}
	function isIdentStart(ch) { return /[A-Za-z_$]/.test(ch || ''); }

	/* ---------------- masking ----------------
	 * Replace string/comment interiors with spaces, preserving
	 * length, newlines, and the quote delimiters themselves (so
	 * "x" + y concatenation stays visible while x cannot trigger
	 * a rule). Returns the masked text plus the string literals
	 * found (value/line/span) for SQL-concat style checks. */
	function maskCode(rawCode, langId) {
		var code = asCode(rawCode);
		var def = LANG_MAP.get(langId) || LANG_DEFS[0];
		var out = code.split('');
		var strings = [];
		var unterminated = [];
		var n = code.length;
		var i = 0;
		var line = 1;

		function blank(from, to, keepEnds) {
			for (var k = from; k < to && k < n; k++) {
				if (code[k] === '\n') continue;
				if (keepEnds && (k === from || k === to - 1)) continue;
				out[k] = ' ';
			}
		}
		function advance(to) {
			for (; i < to && i < n; i++) if (code[i] === '\n') line++;
		}
		function startsWithAt(s, at) { return code.slice(at, at + s.length) === s; }

		var htmlMode = langId === 'htmlcss' && /</.test(code);

		while (i < n) {
			var ch = code[i];
			if (ch === '\n') { line++; i++; continue; }

			/* HTML comments */
			if (htmlMode && startsWithAt('<!--', i)) {
				var hend = code.indexOf('-->', i + 4);
				var hto = hend === -1 ? n : hend + 3;
				if (hend === -1) unterminated.push({ kind: 'comment', line: line });
				blank(i, hto, false); advance(hto); continue;
			}
			/* Ruby =begin/=end block comments (column 0) */
			if (langId === 'ruby' && (i === 0 || code[i - 1] === '\n') &&
					startsWithAt('=begin', i)) {
				var rend = code.indexOf('\n=end', i);
				var rto = rend === -1 ? n : rend + 5;
				if (rend === -1) unterminated.push({ kind: 'comment', line: line });
				blank(i, rto, false); advance(rto); continue;
			}
			/* Lua long-bracket strings and comments */
			if (langId === 'lua' && (startsWithAt('--[[', i) || startsWithAt('[[', i))) {
				var isComment = startsWithAt('--[[', i);
				var openLen = isComment ? 4 : 2;
				var lend = code.indexOf(']]', i + openLen);
				var lto = lend === -1 ? n : lend + 2;
				if (lend === -1) unterminated.push({ kind: isComment ? 'comment' : 'string', line: line });
				if (!isComment) {
					strings.push({ value: code.slice(i + openLen, lend === -1 ? n : lend),
						line: line, start: i, end: lto, quote: '[[' });
				}
				blank(i, lto, false); advance(lto); continue;
			}
			/* Rust raw strings r#"..."# / r"..." and byte strings */
			if (langId === 'rust' && (ch === 'r' || ch === 'b') &&
					!isIdentStart(code[i - 1] || '')) {
				var rm = /^r(#+)"/.exec(code.slice(i, i + 16)) ||
					(ch === 'r' && code[i + 1] === '"' ? ['r"', ''] : null);
				if (rm) {
					var closer = '"' + rm[1];
					var rstart = i + rm[0].length;
					var rend2 = code.indexOf(closer, rstart);
					var rto2 = rend2 === -1 ? n : rend2 + closer.length;
					if (rend2 === -1) unterminated.push({ kind: 'string', line: line });
					strings.push({ value: code.slice(rstart, rend2 === -1 ? n : rend2),
						line: line, start: i, end: rto2, quote: '"' });
					blank(i, rto2, false); advance(rto2); continue;
				}
			}
			/* PHP heredoc <<<EOT ... EOT */
			if (langId === 'php' && startsWithAt('<<<', i)) {
				var hm = /^<<<\s*'?([A-Za-z_][A-Za-z0-9_]*)'?/.exec(code.slice(i, i + 64));
				if (hm) {
					var marker = '\n' + hm[1];
					var hend2 = code.indexOf(marker, i + hm[0].length);
					var hto2 = hend2 === -1 ? n : hend2 + marker.length;
					if (hend2 === -1) unterminated.push({ kind: 'string', line: line });
					strings.push({ value: code.slice(i + hm[0].length, hend2 === -1 ? n : hend2),
						line: line, start: i, end: hto2, quote: '<<<' });
					blank(i, hto2, false); advance(hto2); continue;
				}
			}

			/* block comments */
			var matchedBlock = false;
			for (var b = 0; b < def.block.length; b++) {
				var open = def.block[b][0], close = def.block[b][1];
				if (htmlMode) continue; /* CSS block comments are not HTML comments */
				if (!startsWithAt(open, i)) continue;
				var depth = 1;
				var j = i + open.length;
				while (j < n && depth > 0) {
					if (def.nestedBlock && startsWithAt(open, j)) { depth++; j += open.length; }
					else if (startsWithAt(close, j)) { depth--; j += close.length; }
					else j++;
				}
				if (depth > 0) unterminated.push({ kind: 'comment', line: line });
				blank(i, j, false); advance(j); matchedBlock = true; break;
			}
			if (matchedBlock) continue;

			/* line comments */
			var matchedLine = false;
			for (var l = 0; l < def.line.length; l++) {
				var lc = def.line[l];
				if (!startsWithAt(lc, i)) continue;
				/* shell/ruby/python #: only where a comment can start */
				if (lc === '#' && (langId === 'shell')) {
					var prev = i === 0 ? '\n' : code[i - 1];
					if (!/[\s;|&(]/.test(prev)) continue;
				}
				/* SQL -- needs whitespace/EOL after it (a--b is arithmetic) */
				if (lc === '--' && langId === 'sql') {
					var after = code[i + 2];
					if (after !== undefined && !/\s/.test(after)) continue;
				}
				var eol = code.indexOf('\n', i);
				var lto2 = eol === -1 ? n : eol;
				blank(i, lto2, false); advance(lto2); matchedLine = true; break;
			}
			if (matchedLine) continue;

			/* strings / chars */
			if (def.quotes.indexOf(ch) !== -1) {
				/* Rust/C-family lifetimes & labels: 'a with no closing
				 * quote on the token is not a char literal. */
				if (ch === "'" && (langId === 'rust' || langId === 'swift')) {
					var cm = /^'(\\.|[^'\\\n])'/.exec(code.slice(i, i + 8));
					if (!cm) { i++; continue; }
				}
				var triple = def.triple && startsWithAt(ch + ch + ch, i);
				var qlen = triple ? 3 : 1;
				var startLine = line;
				var k2 = i + qlen;
				var closed = false;
				/* no-escape string kinds */
				var noEscape = (langId === 'go' && ch === '`') ||
					(langId === 'shell' && ch === "'") ||
					(langId === 'sql' && ch === "'") ||
					(langId === 'csharp' && code[i - 1] === '@');
				while (k2 < n) {
					var c2 = code[k2];
					if (!noEscape && c2 === '\\') { k2 += 2; continue; }
					if (langId === 'sql' && ch === "'" && c2 === "'" && code[k2 + 1] === "'") {
						k2 += 2; continue; /* '' is an escaped quote */
					}
					if (triple && startsWithAt(ch + ch + ch, k2)) {
						k2 += 3; closed = true; break;
					}
					if (!triple && c2 === ch) { k2++; closed = true; break; }
					if (!triple && c2 === '\n' && ch !== '`') break;
					k2++;
				}
				if (!closed) unterminated.push({ kind: 'string', line: startLine });
				var valueEnd = closed ? k2 - qlen : k2;
				strings.push({ value: code.slice(i + qlen, Math.max(i + qlen, valueEnd)),
					line: startLine, start: i, end: k2, quote: ch });
				blank(i, k2, true);
				/* keepEnds kept first/last char; for triple quotes the
				 * inner quote chars are blanked, which is fine. */
				advance(k2); continue;
			}
			i++;
		}
		return { masked: out.join(''), strings: strings, unterminated: unterminated };
	}

	/* ---------------- detection ---------------- */
	var DETECT = [
		['php', /<\?php/, 10], ['wat', /\(\s*module\b/, 10],
		['htmlcss', /<!doctype\s+html|<html[\s>]/i, 10],
		['sql', /\bSELECT\b[\s\S]{0,200}?\bFROM\b/i, 7],
		['sql', /\b(CREATE\s+TABLE|INSERT\s+INTO|DELETE\s+FROM)\b/i, 7],
		['rust', /\bfn\s+\w+\s*\(/, 5], ['rust', /\blet\s+mut\b|\bimpl\b|\bprintln!/, 5],
		['go', /^\s*package\s+\w+/m, 8], ['go', /\bfunc\s+\w+\s*\(/, 4],
		['go', /\bfmt\.Print/, 5],
		['cpp', /#include\s*<(iostream|vector|string|memory)>/, 9],
		['cpp', /\bstd::|cout\s*<</, 7],
		['c', /#include\s*<(stdio|stdlib|string)\.h>/, 9],
		['c', /\bprintf\s*\(/, 3],
		['java', /\bpublic\s+(static\s+)?(class|void\s+main)\b/, 8],
		['java', /\bSystem\.out\.print/, 8],
		['kotlin', /\bfun\s+\w+\s*\(/, 6], ['kotlin', /\b(val|var)\s+\w+\s*[:=]/, 3],
		['csharp', /\busing\s+System\b/, 9], ['csharp', /\bConsole\.WriteLine\b/, 8],
		['csharp', /\bnamespace\s+[\w.]+\s*\{/, 5],
		['swift', /\bimport\s+(Foundation|SwiftUI|UIKit)\b/, 9],
		['swift', /\bfunc\s+\w+\s*\([^)]*\)\s*->/, 5],
		['python', /^\s*def\s+\w+\s*\([^)]*\)\s*:/m, 8],
		['python', /^\s*(import|from)\s+[\w.]+/m, 3],
		['python', /\bprint\s*\(/, 1],
		['ruby', /^\s*def\s+\w+/m, 4], ['ruby', /\bputs\b|\brequire\s+['"]/, 5],
		['ruby', /^\s*end\s*$/m, 2],
		['lua', /\blocal\s+\w+\s*=/, 6], ['lua', /\bfunction\s+\w+\s*\(/, 3],
		['lua', /\bthen\b[\s\S]*\bend\b/, 3],
		['shell', /^#!.*\b(bash|sh|zsh)\b/m, 10],
		['shell', /^\s*(echo|export|source)\s+/m, 3],
		['shell', /\b(fi|done|esac)\b/, 3],
		['typescript', /\b(interface|enum)\s+\w+\s*\{/, 7],
		['typescript', /:\s*(string|number|boolean|unknown|never)\b/, 5],
		['javascript', /\b(const|let|var)\s+\w+\s*=/, 3],
		['javascript', /=>|\bconsole\.log\b|\brequire\s*\(/, 4],
		['htmlcss', /[.#]?[\w-]+\s*\{[^}]*:[^}]*;[^}]*\}/, 5],
		['php', /\$\w+\s*=/, 3],
	];

	function detectLanguage(rawCode, filename) {
		var code = clampCode(rawCode).code;
		var evidence = [];
		if (typeof filename === 'string' && filename) {
			var base = filename.split(/[\\/]/).pop().toLowerCase();
			var dot = base.lastIndexOf('.');
			if (dot > 0) {
				var ext = base.slice(dot + 1);
				if (EXT_MAP.has(ext)) {
					var byExt = EXT_MAP.get(ext);
					evidence.push('extension .' + ext);
					if (ext === 'h') evidence.push('.h is ambiguous C/C++; reported as C');
					return { language: byExt, confidence: ext === 'h' ? 0.6 : 0.98,
						evidence: evidence };
				}
			}
			if (base === 'dockerfile' || base === 'makefile') {
				/* not one of the 18; fall through to content */
				evidence.push('filename ' + base + ' is not one of the 18 adapters');
			}
		}
		var scores = new Map();
		/* heuristics scan a bounded prefix only: several patterns
		 * backtrack quadratically on a giant single token */
		var sample = code.slice(0, 8192);
		DETECT.forEach(function (row) {
			if (row[1].test(sample)) {
				scores.set(row[0], (scores.get(row[0]) || 0) + row[2]);
			}
		});
		var best = null, bestScore = 0, total = 0;
		scores.forEach(function (score, id) {
			total += score;
			if (score > bestScore) { bestScore = score; best = id; }
		});
		if (!best) {
			return { language: 'unknown', confidence: 0,
				evidence: evidence.concat(['no filename extension or content signal matched']) };
		}
		evidence.push('content signals scored ' + bestScore + ' for ' + best);
		return { language: best,
			confidence: Math.round((bestScore / Math.max(total, bestScore)) * 100) / 100,
			evidence: evidence };
	}

	/* ---------------- static rules ----------------
	 * [rule, severity, regex, message] run per line on MASKED text. */
	var R = function (rule, severity, re, message) {
		return { rule: rule, severity: severity, re: re, message: message };
	};
	var RULES = {
		javascript: [
			R('unsafe-eval', 'error', /\beval\s*\(/, 'eval() executes arbitrary strings; parse data instead'),
			R('unsafe-function-constructor', 'warn', /\bnew\s+Function\s*\(/, 'Function constructor is eval by another name'),
			R('unsafe-innerhtml', 'error', /\.innerHTML\s*\+?=/, 'innerHTML assignment is an XSS sink; use textContent or sanitize'),
			R('unsafe-document-write', 'warn', /\bdocument\.write\s*\(/, 'document.write blocks parsing and is an XSS sink'),
			R('loose-equality', 'warn', /[^=!<>]==(?!=)(?!\s*(null|undefined)\b)/, 'loose == coerces types; use === (== null is the one idiomatic exception)'),
			R('var-declaration', 'info', /\bvar\s+\w+/, 'var is function-scoped and hoisted; prefer let/const'),
			R('empty-catch', 'warn', /catch\s*(\([^)]*\))?\s*\{\s*\}/, 'empty catch swallows the error silently'),
		],
		typescript: [
			R('unsafe-eval', 'error', /\beval\s*\(/, 'eval() executes arbitrary strings; parse data instead'),
			R('unsafe-innerhtml', 'error', /\.innerHTML\s*\+?=/, 'innerHTML assignment is an XSS sink; use textContent or sanitize'),
			R('any-type', 'warn', /:\s*any\b|\bas\s+any\b/, 'any disables type checking at this point; use unknown and narrow'),
			R('ts-ignore', 'warn', /@ts-ignore|@ts-nocheck/, 'ts-ignore suppresses a real diagnostic; fix or use @ts-expect-error with a reason'),
			R('non-null-assertion', 'info', /\w!(?=[.;,)\]])/, 'non-null assertion ! can crash at runtime if the value is actually null'),
			R('empty-catch', 'warn', /catch\s*(\([^)]*\))?\s*\{\s*\}/, 'empty catch swallows the error silently'),
		],
		python: [
			R('unsafe-eval', 'error', /\b(eval|exec)\s*\(/, 'eval/exec on strings is code injection; use ast.literal_eval for data'),
			R('unsafe-os-system', 'error', /\bos\.system\s*\(|\bshell\s*=\s*True\b/, 'shell=True / os.system invites command injection; pass an argv list'),
			R('unsafe-pickle', 'error', /\bpickle\.loads?\s*\(/, 'unpickling untrusted data executes arbitrary code'),
			R('bare-except', 'warn', /^\s*except\s*:/, 'bare except catches KeyboardInterrupt/SystemExit too; name the exception'),
			R('mutable-default-arg', 'warn', /def\s+\w+\s*\([^)]*=\s*(\[\]|\{\}|set\(\))/, 'mutable default argument is shared across calls'),
			R('eq-none', 'warn', /==\s*None\b|!=\s*None\b/, 'compare to None with is / is not, not =='),
			R('wildcard-import', 'info', /^\s*from\s+[\w.]+\s+import\s+\*/, 'wildcard import pollutes the namespace and hides origins'),
		],
		rust: [
			R('unwrap', 'warn', /\.unwrap\s*\(\s*\)/, 'unwrap() panics on None/Err; propagate with ? or handle the case'),
			R('expect-panic', 'info', /\.expect\s*\(/, 'expect() panics with a message; fine for invariants, risky on input'),
			R('unsafe-block', 'warn', /\bunsafe\s*\{/, 'unsafe block: memory safety is on you here; keep it minimal and commented'),
			R('todo-macro', 'info', /\b(todo|unimplemented)!\s*\(/, 'todo!/unimplemented! panics if reached'),
			R('clone-in-loop-hint', 'info', /\.clone\s*\(\s*\)/, 'clone() copies; check whether a borrow suffices'),
		],
		c: [
			R('unsafe-strcpy', 'error', /\b(strcpy|strcat|sprintf|gets|vsprintf)\s*\(/, 'unbounded string function overflows the destination; use the n-bounded variant'),
			R('unsafe-system', 'error', /\bsystem\s*\(|\bpopen\s*\(/, 'system()/popen() run a shell; command injection if input reaches it'),
			R('unsafe-scanf', 'warn', /\bscanf\s*\(/, 'scanf with %s and no field width overflows the buffer; bound every conversion'),
			R('malloc-no-free-hint', 'info', /\bmalloc\s*\(/, 'malloc: every path must free or transfer ownership'),
			R('implicit-int-main', 'warn', /^\s*main\s*\(/, 'main needs an explicit int return type'),
		],
		cpp: [
			R('unsafe-strcpy', 'error', /\b(strcpy|strcat|sprintf|gets)\s*\(/, 'unbounded C string function; use std::string or the n-bounded variant'),
			R('unsafe-system', 'error', /\bsystem\s*\(/, 'system() runs a shell; command injection if input reaches it'),
			R('raw-new', 'warn', /=\s*new\s+\w+/, 'raw new needs a matching delete; prefer make_unique/make_shared'),
			R('using-namespace-std', 'info', /using\s+namespace\s+std\s*;/, 'using namespace std pollutes scope, especially in headers'),
			R('c-style-cast', 'info', /\(\s*(int|float|double|char|long|void\s*\*)\s*\)\s*\w/, 'C-style cast hides intent; use static_cast/reinterpret_cast'),
		],
		java: [
			R('string-eq', 'error', /\w\s*==\s*"|"\s*==\s*\w/, '== on Strings compares references; use .equals()'),
			R('empty-catch', 'warn', /catch\s*\([^)]*\)\s*\{\s*\}/, 'empty catch swallows the exception silently'),
			R('catch-throwable', 'warn', /catch\s*\(\s*(Throwable|Exception)\b/, 'catching Throwable/Exception is over-broad; catch the specific type'),
			R('unsafe-runtime-exec', 'error', /Runtime\.getRuntime\(\)\.exec\s*\(|new\s+ProcessBuilder\s*\([^)]*\+/, 'shelling out with concatenated input is command injection'),
			R('system-out', 'info', /System\.out\.print/, 'System.out debug output; use a logger in shipped code'),
		],
		kotlin: [
			R('force-unwrap', 'warn', /\w!!(?=[.;,)\s]|$)/, '!! throws NullPointerException if null; use ?. or ?:'),
			R('unsafe-runtime-exec', 'error', /Runtime\.getRuntime\(\)\.exec\s*\(/, 'shelling out with concatenated input is command injection'),
			R('empty-catch', 'warn', /catch\s*\([^)]*\)\s*\{\s*\}/, 'empty catch swallows the exception silently'),
			R('global-scope', 'warn', /\bGlobalScope\.launch\b/, 'GlobalScope leaks coroutines; use a structured scope'),
		],
		csharp: [
			R('async-void', 'warn', /\basync\s+void\b/, 'async void exceptions cannot be awaited/caught by the caller (event handlers excepted)'),
			R('sync-over-async', 'warn', /\.Result\b|\.Wait\s*\(\s*\)/, '.Result/.Wait() can deadlock; await instead'),
			R('unsafe-process-start', 'error', /Process\.Start\s*\([^)]*\+/, 'Process.Start with concatenated input is command injection'),
			R('empty-catch', 'warn', /catch\s*(\([^)]*\))?\s*\{\s*\}/, 'empty catch swallows the exception silently'),
			R('sql-concat-hint', 'warn', /new\s+SqlCommand\s*\([^)]*\+/, 'SqlCommand built by concatenation; use parameters'),
		],
		go: [
			R('ignored-error', 'warn', /,\s*_\s*:=|_\s*=\s*\w+\(/, 'error assigned to _ is silently dropped; check it'),
			R('defer-in-loop', 'warn', /^\s*defer\s+/, 'defer inside a loop runs at function exit, not iteration exit (verify this is not in a loop)'),
			R('unsafe-exec-shell', 'error', /exec\.Command\s*\([^)]*(\+|Sprintf)/, 'exec.Command with formatted input is command injection; pass argv separately'),
			R('panic', 'info', /\bpanic\s*\(/, 'panic crashes the process; return an error unless this is unrecoverable'),
			R('fmt-print', 'info', /\bfmt\.Print(ln|f)?\s*\(/, 'fmt.Print debug output; use log/slog in shipped code'),
		],
		php: [
			R('unsafe-eval', 'error', /\beval\s*\(/, 'eval() executes arbitrary strings'),
			R('xss-echo-superglobal', 'error', /\b(echo|print)\b(?![^;]*htmlspecialchars)[^;]*\$_(GET|POST|REQUEST|COOKIE)\b/, 'echoing request data unescaped is XSS; use htmlspecialchars'),
			R('deprecated-mysql', 'error', /\bmysql_query\s*\(/, 'mysql_* is removed and injection-prone; use PDO with prepared statements'),
			R('extract-superglobal', 'error', /\bextract\s*\(\s*\$_(GET|POST|REQUEST)/, 'extract() on request data overwrites local variables'),
			R('loose-comparison', 'warn', /[^=!<>]==(?!=)/, 'loose == coerces ("0" == false); use ==='),
			R('unsafe-unserialize', 'error', /\bunserialize\s*\(/, 'unserialize on untrusted data is object injection'),
		],
		ruby: [
			R('unsafe-eval', 'error', /\b(eval|instance_eval|class_eval)\b\s*\(?\s*[^)]*(\+|#\{)/, 'eval on built strings is code injection'),
			R('unsafe-system', 'error', /\b(system|exec|spawn)\s*\(?[^)]*(\+|#\{)/, 'shelling out with interpolated input is command injection'),
			R('eq-nil', 'info', /==\s*nil\b/, 'prefer .nil? over == nil'),
			R('rescue-all', 'warn', /rescue\s+(Exception|StandardError)?\s*$/, 'bare rescue hides bugs; rescue the specific error'),
			R('global-var', 'info', /\$[a-z_]\w*/, 'global variable; prefer instance/class state'),
		],
		swift: [
			R('force-unwrap', 'warn', /\w!(?=[.;,)\s]|$)/, 'force unwrap ! crashes if nil; use if let / guard'),
			R('force-cast', 'warn', /\bas!\s*\w+/, 'force cast as! crashes on type mismatch; use as? with handling'),
			R('force-try', 'warn', /\btry!\s/, 'try! crashes on error; use do/catch'),
			R('implicitly-unwrapped', 'info', /:\s*\w+!(?=[\s,)=])/, 'implicitly unwrapped optional crashes if read before set'),
		],
		lua: [
			R('unsafe-loadstring', 'error', /\b(loadstring|load)\s*\(/, 'load/loadstring compiles arbitrary strings; code injection if input reaches it'),
			R('unsafe-os-execute', 'error', /\bos\.execute\s*\(/, 'os.execute runs a shell; command injection if input reaches it'),
			R('global-leak', 'info', /^[A-Za-z_]\w*\s*=[^=]/, 'assignment without local creates a global'),
			R('eq-nil-hint', 'info', /~=\s*nil\b/, 'x ~= nil is fine; x ~= nil and type checks often simplify to truthiness'),
		],
		sql: [
			R('eq-null', 'error', /(=|!=|<>)\s*NULL\b/i, '= NULL is never true in SQL; use IS NULL / IS NOT NULL'),
			R('select-star', 'warn', /\bSELECT\s+\*/i, 'SELECT * breaks when columns change and over-fetches; name columns'),
			R('delete-no-where', 'error', /\bDELETE\s+FROM\s+\w+\s*(;|$)/i, 'DELETE without WHERE empties the table'),
			R('update-no-where', 'warn', /\bUPDATE\s+\w+\s+SET\b[^;]*$/i, 'UPDATE: verify a WHERE clause exists or every row changes'),
			R('drop-table', 'warn', /\bDROP\s+(TABLE|DATABASE)\b/i, 'DROP is destructive and usually irreversible'),
			R('like-leading-wildcard', 'info', /\bLIKE\s+'%/, 'leading-% LIKE cannot use a normal index'),
		],
		htmlcss: [
			R('inline-event-handler', 'warn', /\son(click|load|error|mouseover|submit)\s*=/i, 'inline event handler mixes behavior into markup and is blocked by strict CSP'),
			R('javascript-url', 'error', /href\s*=\s*["']\s*javascript:/i, 'javascript: URL is an XSS vector'),
			R('img-no-alt', 'warn', /<img\b(?![^>]*\balt\s*=)[^>]*>/i, 'img without alt text is inaccessible'),
			R('target-blank-noopener', 'warn', /target\s*=\s*["']_blank["'](?![^>]*rel\s*=)/i, 'target=_blank without rel=noopener lets the new page script this one'),
			R('css-important', 'info', /!important\b/, '!important wins specificity wars by escalation; fix the cascade instead'),
			R('css-id-selector', 'info', /(^|[\s,])#[\w-]+\s*\{/, 'ID selector has very high specificity; a class is easier to override'),
		],
		shell: [
			R('rm-rf', 'error', /\brm\s+(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r)\b/, 'rm -rf is irreversible; double-check the path, especially with variables'),
			R('curl-pipe-shell', 'error', /\b(curl|wget)\b[^|]*\|\s*(sudo\s+)?(ba)?sh\b/, 'piping a download straight into a shell runs unreviewed code'),
			R('unsafe-eval', 'error', /^\s*eval\s+/, 'eval on built strings is command injection'),
			R('unquoted-var', 'warn', /\b(rm|cp|mv|cd|mkdir|cat|chmod|chown)\s+[^"'\n]*\$(\w+|\{[^}]+\}|[0-9@*#?])/, 'unquoted $variable word-splits and globs; quote it: "$var"'),
			R('unquoted-test-var', 'warn', /\[\s+\$(\w+|\{[^}]+\})\s+(=|!=|-eq|-ne|-lt|-gt)/, 'unquoted variable in [ ] breaks on spaces/empty; quote it or use [[ ]]'),
			R('backtick-substitution', 'info', /`[^`]+`/, 'backticks are legacy; use $(...) which nests'),
		],
		wat: [
			R('unreachable', 'info', /\(\s*unreachable\s*\)|\bunreachable\b/, 'unreachable traps if executed'),
			R('memory-export', 'info', /\(\s*export\s+"[^"]*"\s*\(\s*memory\b/, 'exporting memory lets the host read/write all of it'),
		],
	};

	/* ---------------- contracts ---------------- */
	function parseContracts(rawCode) {
		var code = clampCode(rawCode).code;
		var out = [];
		var lines = code.split('\n');
		var kindMap = new Map([['pre', 'pre'], ['requires', 'pre'],
			['post', 'post'], ['ensures', 'post'], ['invariant', 'invariant']]);
		for (var i = 0; i < lines.length && out.length < 200; i++) {
			var m = /@\s*(pre|post|requires|ensures|invariant)\b\s*:?\s*(.+)$/i.exec(lines[i]) ||
				/(?:^|[\s/*#;-])(PRE|POST|REQUIRES|ENSURES|INVARIANT)\s*:\s*(.+)$/.exec(lines[i]);
			if (!m) continue;
			var expr = m[2].replace(/(\*\/|-->|-->|\}\s*$)/g, '').trim();
			if (!expr) continue;
			out.push({ kind: kindMap.get(m[1].toLowerCase()),
				expression: expr.slice(0, 500), line: i + 1 });
		}
		return out;
	}

	/* ---------------- type/shape hints ---------------- */
	function typeHints(rawCode, lang) {
		var id = normalizeLanguage(lang) || detectLanguage(rawCode).language;
		/* bounded scan: drop minified mega-lines (regex backtracking
		 * guard) and cap total input; hints are best-effort */
		var code = clampCode(rawCode).code.split('\n')
			.filter(function (l) { return l.length <= 1000; })
			.join('\n').slice(0, 65536);
		var masked = maskCode(code, id === 'unknown' ? 'javascript' : id).masked;
		var hints = [];
		function add(name, kind, type, index) {
			if (!name || !type || hints.length >= 200) return;
			type = String(type).trim().replace(/\s+/g, ' ').slice(0, 120);
			if (!type || type === 'function') return;
			hints.push({ name: name, kind: kind, type: type,
				line: lineAt(masked, index || 0) });
		}
		var m;
		/* JSDoc @param {T} name / @returns {T} (JS/TS/PHP) */
		var jsdoc = /@(param|arg|argument)\s*\{([^}]+)\}\s*\[?(\w+)/g;
		while ((m = jsdoc.exec(code))) add(m[3], 'param', m[2], m.index);
		var jsret = /@(returns?|return)\s*\{([^}]+)\}/g;
		while ((m = jsret.exec(code))) add('return', 'return', m[2], m.index);

		if (id === 'typescript' || id === 'javascript') {
			var tsVar = /\b(?:const|let|var)\s+(\w+)\s*:\s*([A-Za-z_][\w<>\[\]| &.,?]*?)\s*(?=[=;,)\n])/g;
			while ((m = tsVar.exec(masked))) add(m[1], 'variable', m[2], m.index);
			var tsFn = /\bfunction\s+(\w+)\s*\(([^)]*)\)\s*(?::\s*([A-Za-z_][\w<>\[\]| &.,?]*?))?\s*\{/g;
			while ((m = tsFn.exec(masked))) {
				if (m[3]) add(m[1], 'return', m[3], m.index);
				m[2].split(',').forEach(function (p) {
					var pm = /^\s*(\w+)\??\s*:\s*(.+)$/.exec(p);
					if (pm) add(pm[1], 'param', pm[2], m.index);
				});
			}
		} else if (id === 'python') {
			var pyFn = /def\s+(\w+)\s*\(([^)]*)\)\s*(?:->\s*([^:]+))?:/g;
			while ((m = pyFn.exec(masked))) {
				if (m[3]) add(m[1], 'return', m[3], m.index);
				m[2].split(',').forEach(function (p) {
					var pm = /^\s*(\w+)\s*:\s*([^=]+)$/.exec(p);
					if (pm && pm[1] !== 'self') add(pm[1], 'param', pm[2], m.index);
				});
			}
			var pyVar = /^\s*(\w+)\s*:\s*([A-Za-z_][\w\[\], ]*?)\s*=/gm;
			while ((m = pyVar.exec(masked))) add(m[1], 'variable', m[2], m.index);
		} else if (id === 'rust') {
			var rsFn = /fn\s+(\w+)\s*(?:<[^>]*>)?\s*\(([^)]*)\)\s*(?:->\s*([^{]+))?\{/g;
			while ((m = rsFn.exec(masked))) {
				if (m[3]) add(m[1], 'return', m[3], m.index);
				m[2].split(',').forEach(function (p) {
					var pm = /^\s*(?:mut\s+)?(\w+)\s*:\s*(.+)$/.exec(p);
					if (pm && pm[1] !== 'self') add(pm[1], 'param', pm[2], m.index);
				});
			}
			var rsLet = /\blet\s+(?:mut\s+)?(\w+)\s*:\s*([^=;]+)=/g;
			while ((m = rsLet.exec(masked))) add(m[1], 'variable', m[2], m.index);
		} else if (id === 'go') {
			var goFn = /func\s+(?:\([^)]*\)\s*)?(\w+)\s*\(([^)]*)\)\s*(\([^)]*\)|[\w.\[\]*]+)?\s*\{/g;
			while ((m = goFn.exec(masked))) {
				if (m[3]) add(m[1], 'return', m[3].replace(/^\(|\)$/g, ''), m.index);
				m[2].split(',').forEach(function (p) {
					var pm = /^\s*(\w+)\s+(.+)$/.exec(p);
					if (pm) add(pm[1], 'param', pm[2], m.index);
				});
			}
		} else if (id === 'kotlin' || id === 'swift' || id === 'php') {
			var ksFn = /(?:fun|func|function)\s+(\w+)\s*\(([^)]*)\)\s*(?::|->)?\s*([\w<>\[\]?., ]+?)?\s*\{/g;
			while ((m = ksFn.exec(masked))) {
				if (m[3] && /[\w]/.test(m[3])) add(m[1], 'return', m[3], m.index);
				m[2].split(',').forEach(function (p) {
					var pm = /^\s*(?:\$\s*)?(\w+)\s*:\s*([^=]+)$/.exec(p) ||
						/^\s*([\w\\]+)\s+\$(\w+)$/.exec(p);
					if (pm && pm[2]) {
						if (/^\s*[\w\\]+\s+\$/.test(p)) add(pm[2], 'param', pm[1], m.index);
						else add(pm[1], 'param', pm[2], m.index);
					}
				});
			}
		} else if (['c', 'cpp', 'java', 'csharp'].indexOf(id) !== -1) {
			var cFn = /(?:^|[{};]\s*)(?:(?:public|private|protected|static|final|virtual|override|inline)\s+)*([A-Za-z_][\w:<>\[\]*&]*)\s+(\w+)\s*\(([^)]*)\)\s*(?:\{|;|throws)/gm;
			while ((m = cFn.exec(masked))) {
				if (['if', 'while', 'for', 'return', 'switch', 'new'].indexOf(m[2]) !== -1) continue;
				if (['if', 'while', 'for', 'return', 'switch', 'new', 'class'].indexOf(m[1]) !== -1) continue;
				if (m[1] && m[1].trim() !== m[2]) add(m[2], 'return', m[1], m.index);
				m[3].split(',').forEach(function (p) {
					var pm = /^\s*(?:final\s+)?([A-Za-z_][\w:<>\[\]*& ]*?)\s+(\w+)\s*$/.exec(p);
					if (pm) add(pm[2], 'param', pm[1], m.index);
				});
			}
		} else if (id === 'sql') {
			var col = /^\s*(\w+)\s+(INTEGER|INT|BIGINT|TEXT|VARCHAR\s*\(\d+\)|REAL|NUMERIC|BOOLEAN|DATE|TIMESTAMP)\b/gim;
			while ((m = col.exec(masked))) add(m[1], 'column', m[2], m.index);
		} else if (id === 'wat') {
			var watFn = /\(\s*func\s+(?:\$([\w-]+))?([\s\S]*?)(?=\(\s*(?:func|export|memory|table|global|import|start|elem|data)\b|$)/g;
			while ((m = watFn.exec(masked))) {
				var name = m[1] || 'func';
				var pm2 = /\(\s*param\s+(?:\$([\w-]+)\s+)?([\w ]+)\)/g, q;
				while ((q = pm2.exec(m[2]))) add(q[1] || 'param', 'param', q[2], m.index);
				var rm2 = /\(\s*result\s+([\w ]+)\)/g;
				while ((q = rm2.exec(m[2]))) add(name, 'return', q[1], m.index);
			}
		}
		return hints;
	}

	/* ---------------- complexity ---------------- */
	var LOOP_WORDS = new Set(['for', 'while', 'do', 'loop', 'foreach', 'until']);
	function estimateComplexity(rawCode, lang) {
		var id = normalizeLanguage(lang) || detectLanguage(rawCode).language;
		var code = clampCode(rawCode).code;
		var masked = maskCode(code, id === 'unknown' ? 'javascript' : id).masked;
		var loops = 0, branches = 0, maxDepth = 0;

		if (id === 'sql') {
			var joins = (masked.match(/\bJOIN\b/gi) || []).length;
			var subs = (masked.match(/\(\s*SELECT\b/gi) || []).length;
			loops = joins + subs;
			maxDepth = subs + (joins > 0 ? 1 : 0);
			branches = (masked.match(/\b(WHERE|AND|OR|CASE|WHEN)\b/gi) || []).length;
		} else if (id === 'htmlcss') {
			var depth = 0;
			for (var i = 0; i < masked.length; i++) {
				if (masked[i] === '{') { depth++; maxDepth = Math.max(maxDepth, depth); }
				if (masked[i] === '}') depth = Math.max(0, depth - 1);
			}
			loops = 0; branches = (masked.match(/@media\b/g) || []).length;
			maxDepth = Math.max(0, maxDepth - 1); /* one rule level is not nesting */
		} else if (id === 'wat') {
			var stack = [];
			var toks = masked.match(/\(|\)|[A-Za-z][\w.-]*/g) || [];
			for (var t = 0; t < toks.length; t++) {
				if (toks[t] === '(') {
					var head = toks[t + 1] || '';
					var isLoop = head === 'loop';
					stack.push(isLoop);
					if (isLoop) {
						loops++;
						var d = stack.filter(Boolean).length;
						maxDepth = Math.max(maxDepth, d);
					}
					if (head === 'if' || head === 'br_if') branches++;
				} else if (toks[t] === ')') stack.pop();
			}
		} else if (['python', 'ruby', 'lua', 'shell'].indexOf(id) !== -1) {
			/* indentation nesting: a loop's depth is 1 + number of
			 * enclosing loops at strictly smaller indentation. */
			var open = []; /* indents of enclosing loops */
			masked.split('\n').forEach(function (lineText) {
				if (!lineText.trim()) return;
				var indent = lineText.replace(/\t/g, '    ').match(/^ */)[0].length;
				while (open.length && indent <= open[open.length - 1]) open.pop();
				var word = /^\s*(\w+)/.exec(lineText);
				var isLoop = word && (LOOP_WORDS.has(word[1]) ||
					(id === 'shell' && word[1] === 'while') ||
					/\b(for|while|until)\b/.test(lineText) && id === 'shell');
				if (word && ['if', 'elif', 'elsif', 'case', 'when', 'match'].indexOf(word[1]) !== -1) branches++;
				if (isLoop) {
					loops++;
					maxDepth = Math.max(maxDepth, open.length + 1);
					open.push(indent);
				}
			});
		} else {
			/* brace languages: loop keyword arms the next { as a loop block */
			var tokens = masked.match(/[A-Za-z_]\w*|[{}();]/g) || [];
			var braceStack = [];
			var pendingLoop = false;
			var parenDepth = 0;
			tokens.forEach(function (tok) {
				if (tok === '(') parenDepth++;
				else if (tok === ')') parenDepth = Math.max(0, parenDepth - 1);
				else if (LOOP_WORDS.has(tok)) { loops++; pendingLoop = true; }
				else if (tok === 'if' || tok === 'case' || tok === 'catch' ||
						tok === 'match' || tok === 'switch' || tok === 'when') branches++;
				else if (tok === '{') {
					braceStack.push(pendingLoop);
					pendingLoop = false;
					var d2 = braceStack.filter(Boolean).length;
					maxDepth = Math.max(maxDepth, d2);
				} else if (tok === '}') braceStack.pop();
				else if (tok === ';' && pendingLoop && parenDepth === 0) {
					/* braceless loop body (semicolons inside a for
					 * header are at parenDepth > 0 and do not count) */
					maxDepth = Math.max(maxDepth,
						braceStack.filter(Boolean).length + 1);
					pendingLoop = false;
				}
			});
			if (loops > 0 && maxDepth === 0) maxDepth = 1;
		}
		var estimate = maxDepth === 0 ? 'O(1)'
			: maxDepth === 1 ? 'O(n)'
			: maxDepth === 2 ? 'O(n^2)'
			: 'O(n^' + maxDepth + ')';
		return { loops: loops, branches: branches,
			cyclomatic: 1 + branches, maxLoopDepth: maxDepth,
			estimate: estimate,
			basis: 'loop-nesting estimate from masked source; not a proof (recursion, library calls, and data-dependent loops are invisible here)' };
	}

	/* ---------------- delimiter / tag balance ---------------- */
	function balanceFindings(masked, id) {
		var findings = [];
		if (id === 'htmlcss' && /</.test(masked)) {
			var VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img',
				'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
			var stack = [];
			var re = /<\s*(\/?)\s*([A-Za-z][\w-]*)([^>]*)>/g, m;
			while ((m = re.exec(masked)) && findings.length < MAX_FINDINGS) {
				var tag = m[2].toLowerCase();
				if (VOID.has(tag) || /\/\s*$/.test(m[3])) continue;
				if (!m[1]) stack.push({ tag: tag, line: lineAt(masked, m.index) });
				else if (!stack.length || stack[stack.length - 1].tag !== tag) {
					findings.push({ rule: 'unbalanced-tag', severity: 'error',
						line: lineAt(masked, m.index),
						message: 'closing </' + tag + '> does not match ' +
							(stack.length ? 'open <' + stack[stack.length - 1].tag + '>' : 'any open tag') });
				} else stack.pop();
			}
			stack.slice(0, 5).forEach(function (openTag) {
				findings.push({ rule: 'unbalanced-tag', severity: 'error',
					line: openTag.line, message: '<' + openTag.tag + '> is never closed' });
			});
			return findings;
		}
		var pairs = { '(': ')', '[': ']', '{': '}' };
		var closers = { ')': '(', ']': '[', '}': '{' };
		var stack2 = [];
		for (var i = 0; i < masked.length && findings.length < MAX_FINDINGS; i++) {
			var ch = masked[i];
			if (id === 'wat' && (ch === '[' || ch === ']' || ch === '{' || ch === '}')) continue;
			if (pairs[ch]) stack2.push({ ch: ch, line: lineAt(masked, i) });
			else if (closers[ch]) {
				if (!stack2.length || stack2[stack2.length - 1].ch !== closers[ch]) {
					findings.push({ rule: 'unbalanced-delimiter', severity: 'error',
						line: lineAt(masked, i),
						message: "'" + ch + "' has no matching '" + closers[ch] + "'" });
				} else stack2.pop();
			}
		}
		stack2.slice(0, 5).forEach(function (open) {
			findings.push({ rule: 'unbalanced-delimiter', severity: 'error',
				line: open.line, message: "'" + open.ch + "' is never closed" });
		});
		return findings;
	}

	/* ---------------- custom cross-token checks ---------------- */
	function customFindings(code, masked, strings, id) {
		var findings = [];
		function push(rule, severity, line, message) {
			if (findings.length < MAX_FINDINGS) {
				findings.push({ rule: rule, severity: severity, line: line, message: message });
			}
		}
		var lines = masked.split('\n');

		/* assignment in condition: if/while ( ... = ... ) with a
		 * single =, excluding ==, !=, <=, >=, =>, +=, := etc. */
		if (['javascript', 'typescript', 'c', 'cpp', 'java', 'kotlin',
				'csharp', 'go', 'php', 'swift', 'rust'].indexOf(id) !== -1) {
			var condRe = /\b(if|while)\s*\(/g, m;
			while ((m = condRe.exec(masked))) {
				var start = condRe.lastIndex - 1;
				var depth = 0, end = -1;
				for (var i = start; i < masked.length; i++) {
					if (masked[i] === '(') depth++;
					else if (masked[i] === ')') { depth--; if (!depth) { end = i; break; } }
				}
				if (end === -1) break;
				var inner = masked.slice(start + 1, end);
				/* Rust/Kotlin/Swift if-let / Go if-init use = legally
				 * before a ; or as a binding; only flag a bare
				 * assignment that IS the whole condition. */
				if (/^\s*(let|val|var)\b/.test(inner)) continue;
				if (id === 'go' && inner.indexOf(';') !== -1) continue;
				var assign = /(^|[^=!<>+\-*\/%&|^:])=(?![=>])/.exec(inner);
				if (assign) {
					push('assignment-in-condition', 'warn', lineAt(masked, m.index),
						'assignment inside ' + m[1] + ' condition; did you mean == ? If intentional, parenthesize and compare explicitly');
				}
			}
		}
		if (id === 'python' || id === 'ruby') {
			lines.forEach(function (lineText, idx) {
				if (/^\s*(if|elif|elsif|while)\b[^=<>!:\n]*[^=<>!]=(?![=~>])/.test(lineText) &&
						lineText.indexOf(':=') === -1) {
					push('assignment-in-condition', 'error', idx + 1,
						id === 'python'
							? 'assignment in a condition is a syntax error in Python; use == or the walrus :='
							: 'assignment in a condition; did you mean == ?');
				}
			});
		}

		/* == null idioms, per language truth */
		if (id === 'javascript' || id === 'typescript') {
			lines.forEach(function (lineText, idx) {
				if (/[^=!<>]==(?!=)\s*(null|undefined)\b|\b(null|undefined)\s*==(?!=)/.test(lineText)) {
					push('eq-null-idiom', 'info', idx + 1,
						'== null matches both null and undefined; idiomatic if that is intended, === null if not');
				}
			});
		}
		if (id === 'kotlin' || id === 'swift') {
			lines.forEach(function (lineText, idx) {
				if (/\bnull\s*==|==\s*null\b/.test(lineText) && id === 'swift') {
					push('eq-null-idiom', 'warn', idx + 1, 'Swift uses nil, not null');
				}
			});
		}

		/* SQL built by string concatenation / interpolation */
		var sqlString = strings.some(function (s) {
			return /\b(SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b/i.test(s.value);
		});
		if (sqlString && ['javascript', 'typescript', 'python', 'php',
				'java', 'kotlin', 'csharp', 'go', 'ruby', 'swift'].indexOf(id) !== -1) {
			var concat = /["'`]\s*(\+|\.)\s*[$\w(]|[$\w)\]]\s*(\+|\.)\s*["'`]/.exec(masked);
			var interpolated = strings.some(function (s) {
				return /\b(SELECT|INSERT|UPDATE|DELETE)\b/i.test(s.value) &&
					(/\$(\w+|\{)/.test(s.value) || /#\{/.test(s.value) ||
					 /\{[^}]+\}/.test(s.value));
			});
			if (concat || interpolated) {
				push('sql-string-concat', 'error',
					concat ? lineAt(masked, concat.index) : 1,
					'SQL built by string concatenation/interpolation is SQL injection; use bound parameters');
			}
		}

		/* HTML attribute-value checks (values are masked, so read
		 * the extracted literals and their masked context) */
		if (id === 'htmlcss') {
			strings.forEach(function (s) {
				var before = masked.slice(Math.max(0, s.start - 40), s.start);
				if (/href\s*=\s*$/.test(before) && /^\s*javascript:/i.test(s.value)) {
					push('javascript-url', 'error', s.line,
						'javascript: URL is an XSS vector');
				}
				if (/target\s*=\s*$/.test(before) && s.value === '_blank') {
					var tagEnd = masked.indexOf('>', s.end);
					var tagText = masked.slice(Math.max(0, masked.lastIndexOf('<', s.start)),
						tagEnd === -1 ? masked.length : tagEnd);
					if (!/\brel\s*=/.test(tagText)) {
						push('target-blank-noopener', 'warn', s.line,
							'target=_blank without rel=noopener lets the new page script this one');
					}
				}
			});
		}
		if (id === 'sql') {
			strings.forEach(function (s) {
				var before = masked.slice(Math.max(0, s.start - 30), s.start);
				if (/\bLIKE\s*$/i.test(before) && s.value.charAt(0) === '%') {
					push('like-leading-wildcard', 'info', s.line,
						'leading-% LIKE cannot use a normal index');
				}
			});
			/* UPDATE without WHERE, statement-wise */
			masked.split(';').forEach(function (stmt) {
				if (/\bUPDATE\s+\w+\s+SET\b/i.test(stmt) && !/\bWHERE\b/i.test(stmt)) {
					push('update-no-where', 'warn',
						lineAt(masked, Math.max(0, masked.indexOf(stmt))),
						'UPDATE without WHERE changes every row');
				}
			});
		}
		if (id === 'shell') {
			lines.forEach(function (lineText, idx) {
				if (/^\s*set\s+/.test(lineText)) return;
				if (/\$\{?\w+\}?\s*$/.test(lineText) && /^\s*(rm|cp|mv)\b/.test(lineText) &&
						lineText.indexOf('"') === -1) {
					/* covered by unquoted-var rule; no duplicate */
				}
				if (/\bcd\s+\$/.test(lineText) && lineText.indexOf('"') === -1) {
					push('unquoted-var', 'warn', idx + 1,
						'unquoted $variable in cd word-splits; quote it: cd "$dir"');
				}
			});
		}
		if (id === 'wat') {
			validateWat(code).findings.forEach(function (f) {
				push(f.rule, f.severity, f.line, f.message);
			});
		}
		return findings;
	}

	/* ---------------- WAT validation ---------------- */
	var WAT_TOP_FORMS = new Set(['module', 'func', 'memory', 'table', 'global',
		'export', 'import', 'type', 'start', 'elem', 'data', 'custom']);
	var WAT_TYPES = new Set(['i32', 'i64', 'f32', 'f64', 'v128', 'externref', 'funcref']);
	function validateWat(rawCode) {
		var code = clampCode(rawCode).code;
		var maskedInfo = maskCode(code, 'wat');
		var masked = maskedInfo.masked;
		var findings = [];
		function push(rule, severity, line, message) {
			findings.push({ rule: rule, severity: severity, line: line, message: message });
		}
		balanceFindings(masked, 'wat').forEach(function (f) { findings.push(f); });
		var trimmed = masked.trim();
		if (!/^\(\s*module\b/.test(trimmed)) {
			push('wat-no-module', 'error', 1,
				'WAT text must be a single (module ...) form');
		}
		/* top-level forms: depth-1 heads inside (module ...) */
		var exportsList = [];
		var seenExports = new Set();
		var funcs = 0;
		var depth = 0;
		var tokenRe = /\(|\)|[^\s()]+/g, m, prevOpenDepth = -1;
		while ((m = tokenRe.exec(masked))) {
			var tok = m[0];
			if (tok === '(') { depth++; prevOpenDepth = depth; continue; }
			if (tok === ')') { depth--; continue; }
			if (prevOpenDepth === depth && depth === 2) {
				/* head of a form directly inside (module ...) */
				if (!WAT_TOP_FORMS.has(tok)) {
					push('wat-unknown-form', 'warn', lineAt(masked, m.index),
						'unknown top-level WAT form (' + tok + ' ...)');
				}
				if (tok === 'func') funcs++;
			}
			/* exports appear both top-level (export "x" (func $f))
			 * and inline (func (export "x") ...) */
			if (prevOpenDepth === depth && tok === 'export') {
				var rest = code.slice(m.index, m.index + 80);
				var em = /^export\s+"([^"]*)"/.exec(rest);
				if (em) {
					if (seenExports.has(em[1])) {
						push('wat-duplicate-export', 'error', lineAt(masked, m.index),
							'duplicate export name "' + em[1] + '"');
					}
					seenExports.add(em[1]);
					exportsList.push(em[1]);
				}
			}
			if (prevOpenDepth === depth && (tok === 'param' || tok === 'result' ||
					tok === 'local')) {
				var tail = masked.slice(tokenRe.lastIndex, tokenRe.lastIndex + 80);
				var close = tail.indexOf(')');
				var inner = (close === -1 ? tail : tail.slice(0, close)).trim();
				inner.split(/\s+/).filter(Boolean).forEach(function (t) {
					if (t.charAt(0) === '$') return;
					if (!WAT_TYPES.has(t)) {
						push('wat-bad-type', 'error', lineAt(masked, m.index),
							'unknown WAT value type "' + t + '" in (' + tok + ' ...)');
					}
				});
			}
			prevOpenDepth = -1;
		}
		maskedInfo.unterminated.forEach(function (u) {
			push('unterminated-' + u.kind, 'error', u.line,
				'unterminated ' + u.kind + ' starting on this line');
		});
		var valid = !findings.some(function (f) { return f.severity === 'error'; });
		return { valid: valid, executed: false, compiled: false,
			findings: findings.slice(0, MAX_FINDINGS),
			exports: exportsList, functions: funcs,
			note: 'structure validated only; WAT text was not assembled or executed (no wat2wasm in this repo)' };
	}

	function wasmBytes(input) {
		/* realm-safe: a Uint8Array from another frame/vm fails
		 * instanceof here but passes ArrayBuffer.isView */
		if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView &&
				ArrayBuffer.isView(input)) {
			return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
		}
		if (input instanceof ArrayBuffer ||
				Object.prototype.toString.call(input) === '[object ArrayBuffer]') {
			return new Uint8Array(input);
		}
		if (Array.isArray(input) && input.length <= 1048576 &&
				input.every(function (b) { return Number.isInteger(b) && b >= 0 && b <= 255; })) {
			return new Uint8Array(input);
		}
		return null;
	}
	function validateWasmBinary(input) {
		var bytes = wasmBytes(input);
		if (!bytes) {
			return { valid: false, executed: false, compiled: false,
				error: 'expected a Uint8Array/ArrayBuffer/byte array of a .wasm binary (WAT text is not a binary)' };
		}
		if (typeof WebAssembly === 'undefined' || !WebAssembly.validate) {
			return { valid: false, executed: false, compiled: false,
				error: 'WebAssembly API unavailable in this environment; nothing was validated' };
		}
		var ok = false;
		try { ok = WebAssembly.validate(bytes); } catch (e) { ok = false; }
		return { valid: ok, executed: false, compiled: false, bytes: bytes.length,
			note: 'WebAssembly.validate only; not compiled, not instantiated, not executed' };
	}
	function compileWasmBinary(input) {
		var bytes = wasmBytes(input);
		if (!bytes) {
			return Promise.resolve({ compiled: false, executed: false,
				error: 'expected a Uint8Array/ArrayBuffer/byte array of a .wasm binary (WAT text cannot be compiled here)' });
		}
		if (typeof WebAssembly === 'undefined' || !WebAssembly.compile) {
			return Promise.resolve({ compiled: false, executed: false,
				error: 'WebAssembly API unavailable in this environment; nothing was compiled' });
		}
		return WebAssembly.compile(bytes).then(function (mod) {
			var names = [];
			try {
				names = WebAssembly.Module.exports(mod).map(function (e) {
					return e.name;
				});
			} catch (e) { names = []; }
			return { compiled: true, executed: false, bytes: bytes.length,
				exports: names,
				note: 'compiled via WebAssembly.compile; not instantiated, so no code ran' };
		}, function (err) {
			return { compiled: false, executed: false,
				error: String(err && err.message || err) };
		});
	}

	/* ---------------- SQL mini-engine ----------------
	 * Executes exactly this subset, in memory, against caller
	 * tables { name: [ {col: value, ...}, ... ] }:
	 *   SELECT col|*|COUNT(*)|COUNT|SUM|AVG|MIN|MAX(col) [AS alias], ...
	 *   FROM table
	 *   [WHERE col op literal [AND|OR col op literal ...]]
	 *   [GROUP BY col] [ORDER BY col [ASC|DESC]] [LIMIT n]
	 * op: = != <> > < >= <= IS [NOT] NULL [NOT] LIKE IN (...)
	 * Anything else returns executed:false with the reason. */
	function sqlLiteral(text) {
		var t = text.trim();
		if (/^NULL$/i.test(t)) return { ok: true, value: null };
		if (/^TRUE$/i.test(t)) return { ok: true, value: true };
		if (/^FALSE$/i.test(t)) return { ok: true, value: false };
		if (/^-?\d+(\.\d+)?$/.test(t)) {
			var num = Number(t);
			return Number.isFinite(num) ? { ok: true, value: num } : { ok: false };
		}
		var sm = /^'((?:[^']|'')*)'$/.exec(t);
		if (sm) return { ok: true, value: sm[1].replace(/''/g, "'") };
		return { ok: false };
	}
	function sqlCompare(cell, op, value) {
		if (op === 'IS NULL') return cell === null || cell === undefined;
		if (op === 'IS NOT NULL') return cell !== null && cell !== undefined;
		if (cell === null || cell === undefined || value === null) return false;
		if (typeof cell === 'number' && typeof value === 'number' &&
				(Number.isNaN(cell) || Number.isNaN(value))) return false;
		switch (op) {
			case '=': return cell === value;
			case '!=': case '<>': return cell !== value;
			case '>': return cell > value;
			case '<': return cell < value;
			case '>=': return cell >= value;
			case '<=': return cell <= value;
			case 'LIKE': case 'NOT LIKE': {
				var pat = String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
					.replace(/%/g, '.*').replace(/_/g, '.');
				var hit = new RegExp('^' + pat + '$', 'i').test(String(cell));
				return op === 'LIKE' ? hit : !hit;
			}
			case 'IN': return value.some(function (v) { return cell === v; });
			case 'NOT IN': return !value.some(function (v) { return cell === v; });
			default: return false;
		}
	}
	function runSql(rawQuery, tables) {
		function fail(error) {
			return { executed: false, execution: 'sql-engine', error: error,
				note: 'query was not executed' };
		}
		var query = asCode(rawQuery).trim().replace(/;\s*$/, '');
		if (!query) return fail('empty query');
		if (query.length > MAX_CODE) return fail('query exceeds bounded input size');
		if (/;/.test(maskCode(query, 'sql').masked)) {
			return fail('multiple statements are outside the mini-engine subset');
		}
		if (!tables || typeof tables !== 'object') {
			return fail('no tables supplied; the mini-engine runs against caller-supplied in-memory tables only');
		}
		var tableMap = new Map();
		Object.keys(tables).slice(0, 100).forEach(function (name) {
			if (Array.isArray(tables[name])) tableMap.set(name.toLowerCase(), tables[name]);
		});
		var m = /^SELECT\s+([\s\S]+?)\s+FROM\s+([A-Za-z_]\w*)\s*([\s\S]*)$/i.exec(query);
		if (!m) {
			return fail('outside the mini-engine subset: only SELECT ... FROM table [WHERE] [GROUP BY] [ORDER BY] [LIMIT] executes; this was static-checked only');
		}
		var selectPart = m[1], tableName = m[2], rest = m[3] || '';
		if (!tableMap.has(tableName.toLowerCase())) {
			return fail('table "' + tableName + '" was not supplied; nothing executed');
		}
		var rows = tableMap.get(tableName.toLowerCase());
		if (rows.length > MAX_SQL_ROWS) {
			return fail('table exceeds bounded row cap (' + MAX_SQL_ROWS + '); nothing executed');
		}
		/* split trailing clauses in fixed order */
		var clauses = { where: null, groupBy: null, orderBy: null, limit: null };
		/* WHERE text may itself contain GROUP/ORDER/LIMIT keywords;
		 * peel clauses from the right instead. */
		var work = rest.trim();
		var lm = /\bLIMIT\s+(\d+)\s*$/i.exec(work);
		if (lm) { clauses.limit = Math.min(Number(lm[1]), MAX_SQL_LIMIT); work = work.slice(0, lm.index).trim(); }
		var om = /\bORDER\s+BY\s+([A-Za-z_]\w*)(?:\s+(ASC|DESC))?\s*$/i.exec(work);
		if (om) { clauses.orderBy = { col: om[1], dir: (om[2] || 'ASC').toUpperCase() }; work = work.slice(0, om.index).trim(); }
		var gm = /\bGROUP\s+BY\s+([A-Za-z_]\w*)\s*$/i.exec(work);
		if (gm) { clauses.groupBy = gm[1]; work = work.slice(0, gm.index).trim(); }
		if (work) {
			var wm = /^WHERE\s+([\s\S]+)$/i.exec(work);
			if (!wm) return fail('unsupported clause near "' + work.slice(0, 40) + '"; nothing executed');
			clauses.where = wm[1].trim();
		}

		function cellOf(row, col) {
			if (!row || typeof row !== 'object') return undefined;
			if (Object.prototype.hasOwnProperty.call(row, col)) return row[col];
			var keys = Object.keys(row);
			for (var i = 0; i < keys.length; i++) {
				if (keys[i].toLowerCase() === col.toLowerCase()) return row[keys[i]];
			}
			return undefined;
		}
		function knownCol(col) {
			if (!rows.length) return true; /* empty table: no schema to check */
			return rows.some(function (row) { return cellOf(row, col) !== undefined; });
		}

		/* WHERE: flat AND/OR chain, no parentheses, no subqueries */
		var filtered = rows.slice();
		if (clauses.where) {
			if (/[()]/.test(maskCode(clauses.where, 'sql').masked.replace(/\bIN\s*\([^)]*\)/gi, ''))) {
				return fail('parenthesized/subquery WHERE is outside the mini-engine subset; nothing executed');
			}
			var parts = clauses.where.split(/\s+(AND|OR)\s+/i);
			var conds = [], joiners = [];
			for (var p = 0; p < parts.length; p++) {
				if (p % 2 === 1) { joiners.push(parts[p].toUpperCase()); continue; }
				var cm = /^([A-Za-z_]\w*)\s+(IS\s+NOT\s+NULL|IS\s+NULL|NOT\s+LIKE|LIKE|NOT\s+IN|IN|!=|<>|>=|<=|=|>|<)\s*([\s\S]*)$/i
					.exec(parts[p].trim());
				if (!cm) return fail('unsupported WHERE condition "' + parts[p].trim().slice(0, 40) + '"; nothing executed');
				var op = cm[2].toUpperCase().replace(/\s+/g, ' ');
				var value = null;
				if (op.indexOf('IS') !== 0) {
					if (op === 'IN' || op === 'NOT IN') {
						var listM = /^\(([\s\S]*)\)$/.exec(cm[3].trim());
						if (!listM) return fail('IN needs a literal list; nothing executed');
						value = [];
						var items = listM[1].split(',');
						for (var li = 0; li < items.length; li++) {
							var lit = sqlLiteral(items[li]);
							if (!lit.ok) return fail('unsupported IN literal; nothing executed');
							value.push(lit.value);
						}
					} else {
						var lit2 = sqlLiteral(cm[3]);
						if (!lit2.ok) {
							return fail('WHERE value must be a literal in the mini-engine subset; nothing executed');
						}
						value = lit2.value;
					}
				}
				if (!knownCol(cm[1])) return fail('unknown column "' + cm[1] + '"; nothing executed');
				conds.push({ col: cm[1], op: op, value: value });
			}
			filtered = rows.filter(function (row) {
				var acc = sqlCompare(cellOf(row, conds[0].col), conds[0].op, conds[0].value);
				for (var c = 1; c < conds.length; c++) {
					var hit = sqlCompare(cellOf(row, conds[c].col), conds[c].op, conds[c].value);
					acc = joiners[c - 1] === 'OR' ? (acc || hit) : (acc && hit);
				}
				return acc;
			});
		}

		/* SELECT list */
		var cols = [];
		var selectItems = selectPart.split(',').map(function (s) { return s.trim(); })
			.filter(Boolean);
		if (!selectItems.length || selectItems.length > 100) {
			return fail('bad SELECT list; nothing executed');
		}
		for (var s2 = 0; s2 < selectItems.length; s2++) {
			var item = selectItems[s2];
			var am = /^([\s\S]+?)(?:\s+AS\s+([A-Za-z_]\w*))?$/i.exec(item);
			var expr = am[1].trim(), alias = am[2] || null;
			if (expr === '*') { cols.push({ kind: 'star', name: '*' }); continue; }
			var agg = /^(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(\*|[A-Za-z_]\w*)\s*\)$/i.exec(expr);
			if (agg) {
				if (agg[2] === '*' && agg[1].toUpperCase() !== 'COUNT') {
					return fail(agg[1].toUpperCase() + '(*) is not valid SQL; nothing executed');
				}
				cols.push({ kind: 'agg', fn: agg[1].toUpperCase(), col: agg[2],
					name: alias || expr.replace(/\s+/g, '') });
				continue;
			}
			if (/^[A-Za-z_]\w*$/.test(expr)) {
				if (!knownCol(expr)) return fail('unknown column "' + expr + '"; nothing executed');
				cols.push({ kind: 'col', col: expr, name: alias || expr });
				continue;
			}
			return fail('unsupported SELECT expression "' + expr.slice(0, 40) + '"; nothing executed');
		}
		var hasAgg = cols.some(function (c) { return c.kind === 'agg'; });
		if (hasAgg && cols.some(function (c) { return c.kind === 'star'; })) {
			return fail('SELECT * with aggregates is outside the subset; nothing executed');
		}
		if (clauses.groupBy && !knownCol(clauses.groupBy)) {
			return fail('unknown GROUP BY column "' + clauses.groupBy + '"; nothing executed');
		}
		if (hasAgg || clauses.groupBy) {
			for (var vc = 0; vc < cols.length; vc++) {
				if (cols[vc].kind === 'col' &&
						(!clauses.groupBy ||
						 cols[vc].col.toLowerCase() !== clauses.groupBy.toLowerCase())) {
					return fail('column "' + cols[vc].col + '" must appear in GROUP BY or an aggregate; nothing executed');
				}
			}
		}

		function aggregate(fn, col, groupRows) {
			if (fn === 'COUNT' && col === '*') return groupRows.length;
			var vals = groupRows.map(function (r) { return cellOf(r, col); })
				.filter(function (v) { return v !== null && v !== undefined &&
					!(typeof v === 'number' && Number.isNaN(v)); });
			if (fn === 'COUNT') return vals.length;
			if (!vals.length) return null;
			if (fn === 'SUM' || fn === 'AVG') {
				var sum = 0;
				for (var i2 = 0; i2 < vals.length; i2++) {
					if (typeof vals[i2] !== 'number' || !Number.isFinite(vals[i2])) return null;
					sum += vals[i2];
				}
				return fn === 'SUM' ? sum : sum / vals.length;
			}
			return vals.reduce(function (a, b) {
				return fn === 'MIN' ? (b < a ? b : a) : (b > a ? b : a);
			});
		}
		function project(groupRows) {
			var outRow = {};
			cols.forEach(function (c) {
				if (c.kind === 'star') {
					var first = groupRows[0] || {};
					Object.keys(first).forEach(function (k) {
						if (k === '__proto__' || k === 'constructor' || k === 'prototype') return;
						outRow[k] = first[k];
					});
				} else if (c.kind === 'col') {
					outRow[c.name] = groupRows.length ? cellOf(groupRows[0], c.col) : null;
				} else {
					outRow[c.name] = aggregate(c.fn, c.col, groupRows);
				}
			});
			return outRow;
		}

		var outRows;
		if (clauses.groupBy) {
			var groups = new Map();
			filtered.forEach(function (row) {
				var key = cellOf(row, clauses.groupBy);
				var mapKey = (key === null || key === undefined) ? '\0null'
					: typeof key + ':' + String(key);
				if (!groups.has(mapKey)) groups.set(mapKey, []);
				groups.get(mapKey).push(row);
			});
			outRows = Array.from(groups.values()).map(project);
		} else if (hasAgg) {
			outRows = [project(filtered)];
		} else {
			outRows = filtered.map(function (row) { return project([row]); });
		}

		if (clauses.orderBy) {
			var oc = clauses.orderBy.col, dir = clauses.orderBy.dir === 'DESC' ? -1 : 1;
			var orderable = outRows.length === 0 || outRows.some(function (r) {
				return Object.prototype.hasOwnProperty.call(r, oc);
			});
			if (!orderable) {
				return fail('ORDER BY "' + oc + '" is not an output column in the mini-engine subset; nothing executed');
			}
			outRows = outRows.slice().sort(function (a, b) {
				var av = a[oc], bv = b[oc];
				if (av === bv) return 0;
				if (av === null || av === undefined) return -1 * dir;
				if (bv === null || bv === undefined) return 1 * dir;
				return (av < bv ? -1 : 1) * dir;
			});
		}
		if (clauses.limit !== null) outRows = outRows.slice(0, clauses.limit);
		var columns = [];
		cols.forEach(function (c) {
			if (c.kind === 'star') {
				if (outRows[0]) Object.keys(outRows[0]).forEach(function (k) { columns.push(k); });
			} else columns.push(c.name);
		});
		return { executed: true, execution: 'sql-engine', columns: columns,
			rows: outRows, rowCount: outRows.length,
			scanned: rows.length, matched: filtered.length,
			note: 'executed by the in-memory mini-engine subset against caller-supplied tables' };
	}

	/* ---------------- test skeletons ---------------- */
	function safeIdent(name, fallback) {
		var s = typeof name === 'string' ? name.trim() : '';
		return /^[A-Za-z_$][\w$]*$/.test(s) ? s : fallback;
	}
	function literal(id, value, depth) {
		depth = depth || 0;
		if (depth > 4) return 'null';
		if (value === null || value === undefined) {
			if (id === 'python') return 'None';
			if (id === 'ruby' || id === 'lua' || id === 'swift') return 'nil';
			if (id === 'sql') return 'NULL';
			if (id === 'go') return 'nil';
			return 'null';
		}
		if (typeof value === 'boolean') {
			if (id === 'python') return value ? 'True' : 'False';
			if (id === 'sql') return value ? 'TRUE' : 'FALSE';
			return value ? 'true' : 'false';
		}
		if (typeof value === 'number') {
			if (Number.isNaN(value)) {
				if (id === 'python') return "float('nan')";
				if (id === 'rust') return 'f64::NAN';
				if (id === 'go') return 'math.NaN()';
				if (id === 'sql' || id === 'shell' || id === 'wat') return 'NULL /* NaN has no literal here */';
				return 'NaN';
			}
			if (!Number.isFinite(value)) {
				if (id === 'python') return value > 0 ? "float('inf')" : "float('-inf')";
				if (id === 'rust') return value > 0 ? 'f64::INFINITY' : 'f64::NEG_INFINITY';
				if (id === 'sql' || id === 'shell' || id === 'wat') return 'NULL /* Infinity has no literal here */';
				return value > 0 ? 'Infinity' : '-Infinity';
			}
			return String(value);
		}
		if (typeof value === 'string') {
			var clipped = value.slice(0, 500);
			if (id === 'sql') return "'" + clipped.replace(/'/g, "''") + "'";
			if (id === 'shell') return "'" + clipped.replace(/'/g, "'\\''") + "'";
			return JSON.stringify(clipped);
		}
		if (Array.isArray(value)) {
			var items = value.slice(0, 50).map(function (v) {
				return literal(id, v, depth + 1);
			});
			if (id === 'lua' || id === 'php') {
				return (id === 'php' ? 'array(' : '{') + items.join(', ') +
					(id === 'php' ? ')' : '}');
			}
			if (['c', 'cpp', 'java', 'csharp', 'go'].indexOf(id) !== -1) {
				return '{' + items.join(', ') + '}';
			}
			if (id === 'sql') return '(' + items.join(', ') + ')';
			if (id === 'shell') return items.join(' ');
			return '[' + items.join(', ') + ']';
		}
		if (typeof value === 'object') {
			var keys = Object.keys(value).filter(function (k) {
				return k !== '__proto__' && k !== 'constructor' && k !== 'prototype';
			}).slice(0, 50);
			var pairs = keys.map(function (k) {
				var v = literal(id, value[k], depth + 1);
				if (id === 'lua') return k + ' = ' + v;
				if (id === 'php') return JSON.stringify(k) + ' => ' + v;
				if (id === 'ruby') return k + ': ' + v;
				if (id === 'python' || id === 'sql') return JSON.stringify(k) + ': ' + v;
				return k + ': ' + v;
			});
			if (id === 'lua') return '{' + pairs.join(', ') + '}';
			if (id === 'php') return 'array(' + pairs.join(', ') + ')';
			return '{' + pairs.join(', ') + '}';
		}
		return 'null';
	}

	function generateTestSkeleton(lang, spec) {
		var id = normalizeLanguage(lang);
		if (!id) {
			return { language: 'unknown', executed: false, skeleton: '',
				error: 'unknown language; no skeleton generated' };
		}
		spec = (spec && typeof spec === 'object') ? spec : {};
		var name = safeIdent(spec.name || spec.functionName || spec.fn, 'subject');
		var examples = Array.isArray(spec.examples) ? spec.examples.slice(0, MAX_EXAMPLES) : [];
		var norm = examples.map(function (ex) {
			if (!ex || typeof ex !== 'object') return { args: [], expected: null };
			var args = Array.isArray(ex.args) ? ex.args.slice(0, 20)
				: (Object.prototype.hasOwnProperty.call(ex, 'input') ? [ex.input] : []);
			var expected = Object.prototype.hasOwnProperty.call(ex, 'expected') ? ex.expected
				: (Object.prototype.hasOwnProperty.call(ex, 'output') ? ex.output : null);
			return { args: args, expected: expected };
		});
		if (!norm.length) norm = [{ args: [], expected: null }];
		function call() {
			return name + '(' + arguments[0].args.map(function (a) {
				return literal(id, a);
			}).join(', ') + ')';
		}
		var L = [];
		var i;
		switch (id) {
			case 'javascript':
				L.push("import assert from 'node:assert/strict';",
					'// TODO: import { ' + name + " } from './subject.js';");
				norm.forEach(function (ex, idx) {
					L.push('assert.deepStrictEqual(' + call(ex) + ', ' +
						literal(id, ex.expected) + ", 'example " + (idx + 1) + "');");
				});
				L.push("console.log('all examples passed');");
				break;
			case 'typescript':
				L.push("import assert from 'node:assert/strict';",
					'// TODO: import { ' + name + " } from './subject.ts';");
				norm.forEach(function (ex, idx) {
					L.push('assert.deepStrictEqual(' + call(ex) + ', ' +
						literal(id, ex.expected) + ", 'example " + (idx + 1) + "');");
				});
				L.push("console.log('all examples passed');");
				break;
			case 'python':
				L.push('# TODO: from subject import ' + name);
				norm.forEach(function (ex, idx) {
					L.push('assert ' + call(ex) + ' == ' + literal(id, ex.expected) +
						', "example ' + (idx + 1) + '"');
				});
				L.push('print("all examples passed")');
				break;
			case 'rust':
				L.push('#[cfg(test)]', 'mod tests {', '    use super::*;');
				norm.forEach(function (ex, idx) {
					L.push('    #[test]',
						'    fn example_' + (idx + 1) + '() {',
						'        assert_eq!(' + call(ex) + ', ' + literal(id, ex.expected) + ');',
						'    }');
				});
				L.push('}');
				break;
			case 'c':
				L.push('#include <assert.h>', '#include <stdio.h>',
					'/* TODO: declare ' + name + ' */', 'int main(void) {');
				norm.forEach(function (ex) {
					L.push('    assert(' + call(ex) + ' == ' + literal(id, ex.expected) + ');');
				});
				L.push('    puts("all examples passed");', '    return 0;', '}');
				break;
			case 'cpp':
				L.push('#include <cassert>', '#include <iostream>',
					'// TODO: declare ' + name, 'int main() {');
				norm.forEach(function (ex) {
					L.push('    assert(' + call(ex) + ' == ' + literal(id, ex.expected) + ');');
				});
				L.push('    std::cout << "all examples passed\\n";', '    return 0;', '}');
				break;
			case 'java':
				L.push('public class SubjectTest {',
					'    public static void main(String[] args) {');
				norm.forEach(function (ex, idx) {
					L.push('        if (!java.util.Objects.equals(' + call(ex) + ', ' +
						literal(id, ex.expected) + ')) throw new AssertionError("example ' +
						(idx + 1) + '");');
				});
				L.push('        System.out.println("all examples passed");', '    }', '}');
				break;
			case 'kotlin':
				L.push('fun main() {');
				norm.forEach(function (ex, idx) {
					L.push('    check(' + call(ex) + ' == ' + literal(id, ex.expected) +
						') { "example ' + (idx + 1) + '" }');
				});
				L.push('    println("all examples passed")', '}');
				break;
			case 'csharp':
				L.push('using System;', 'class SubjectTest {',
					'    static void Main() {');
				norm.forEach(function (ex, idx) {
					L.push('        if (!object.Equals(' + call(ex) + ', ' +
						literal(id, ex.expected) + ')) throw new Exception("example ' +
						(idx + 1) + '");');
				});
				L.push('        Console.WriteLine("all examples passed");', '    }', '}');
				break;
			case 'go':
				L.push('package subject', '', 'import "testing"', '');
				norm.forEach(function (ex, idx) {
					L.push('func TestExample' + (idx + 1) + '(t *testing.T) {',
						'\tif got := ' + call(ex) + '; got != ' + literal(id, ex.expected) + ' {',
						'\t\tt.Errorf("example ' + (idx + 1) + ': got %v", got)', '\t}', '}', '');
				});
				break;
			case 'php':
				L.push('<?php', '// TODO: require the file defining ' + name + '()');
				norm.forEach(function (ex, idx) {
					L.push('assert(' + name + '(' + ex.args.map(function (a) {
						return literal(id, a);
					}).join(', ') + ') === ' + literal(id, ex.expected) +
						', "example ' + (idx + 1) + '");');
				});
				L.push('echo "all examples passed\\n";');
				break;
			case 'ruby':
				L.push('# TODO: require_relative "subject"');
				norm.forEach(function (ex, idx) {
					L.push('raise "example ' + (idx + 1) + '" unless ' + call(ex) +
						' == ' + literal(id, ex.expected));
				});
				L.push('puts "all examples passed"');
				break;
			case 'swift':
				norm.forEach(function (ex, idx) {
					L.push('assert(' + call(ex) + ' == ' + literal(id, ex.expected) +
						', "example ' + (idx + 1) + '")');
				});
				L.push('print("all examples passed")');
				break;
			case 'lua':
				L.push('-- TODO: local ' + name + ' = require("subject")');
				norm.forEach(function (ex, idx) {
					L.push('assert(' + call(ex) + ' == ' + literal(id, ex.expected) +
						', "example ' + (idx + 1) + '")');
				});
				L.push('print("all examples passed")');
				break;
			case 'sql':
				L.push('-- TODO: point FROM at the table under test;');
				L.push('-- expected rows are listed per example for comparison.');
				norm.forEach(function (ex, idx) {
					L.push('-- example ' + (idx + 1) + ': expected ' +
						literal(id, ex.expected));
					L.push('SELECT * FROM ' + name +
						(ex.args.length ? ' WHERE id = ' + literal(id, ex.args[0]) : '') + ';');
				});
				break;
			case 'htmlcss':
				L.push('<!doctype html>', '<html lang="en">', '<head>',
					'<meta charset="utf-8">', '<title>' + name + ' fixture</title>',
					'<!-- TODO: link the stylesheet under test -->', '</head>', '<body>');
				norm.forEach(function (ex, idx) {
					L.push('<!-- example ' + (idx + 1) + ': expected ' +
						String(JSON.stringify(ex.expected)).slice(0, 200) + ' -->',
						'<div class="' + name + '">' +
						String(ex.args.length ? ex.args[0] : '').replace(/[<>&]/g, '') +
						'</div>');
				});
				L.push('</body>', '</html>');
				break;
			case 'shell':
				L.push('#!/usr/bin/env bash', 'set -euo pipefail',
					'# TODO: source the file defining ' + name);
				norm.forEach(function (ex, idx) {
					L.push('result="$(' + name + ex.args.map(function (a) {
						return ' ' + literal(id, a);
					}).join('') + ')"',
						'[ "$result" = ' + literal(id, ex.expected) +
						' ] || { echo "example ' + (idx + 1) + ' failed: $result" >&2; exit 1; }');
				});
				L.push('echo "all examples passed"');
				break;
			case 'wat':
				L.push('(module', '  ;; TODO: import or define $' + name);
				norm.forEach(function (ex, idx) {
					L.push('  (func (export "test_example_' + (idx + 1) + '") (result i32)',
						'    ;; returns 1 when the example matches, 0 otherwise',
						'    (i32.eq (call $' + name +
						ex.args.map(function (a) {
							return ' (i32.const ' +
								(typeof a === 'number' && Number.isFinite(a) ? Math.trunc(a) : 0) + ')';
						}).join('') + ')',
						'            (i32.const ' +
						(typeof ex.expected === 'number' && Number.isFinite(ex.expected)
							? Math.trunc(ex.expected) : 0) + ')))');
				});
				L.push(')');
				break;
		}
		for (i = 0; i < L.length; i++) L[i] = L[i].slice(0, 1000);
		return { language: id, executed: false, examples: norm.length,
			skeleton: L.join('\n') + '\n',
			note: 'skeleton generated, not executed (' + capability(id).execution + ')' };
	}

	/* ---------------- JS/TS worker execution ---------------- */
	function workerScript() {
		return [
			"'use strict';",
			'self.onmessage = function (e) {',
			'  var d = e.data || {};',
			'  try {',
			'    var fn = new Function("return (async () => {\\n" + d.code + "\\n})()");',
			'    Promise.resolve(fn()).then(function (value) {',
			'      self.postMessage({ id: d.id, ok: true, value: value === undefined ? null : value });',
			'    }, function (err) {',
			'      self.postMessage({ id: d.id, ok: false, error: String(err && err.message || err) });',
			'    });',
			'  } catch (err) {',
			'    self.postMessage({ id: d.id, ok: false, error: String(err && err.message || err) });',
			'  }',
			'};',
		].join('\n');
	}
	function runInWorker(rawCode, opts) {
		opts = (opts && typeof opts === 'object') ? opts : {};
		var id = normalizeLanguage(opts.language || 'javascript') || 'javascript';
		function notRun(reason) {
			return Promise.resolve({ executed: false, execution: 'worker',
				language: id, error: reason });
		}
		if (id !== 'javascript' && id !== 'typescript') {
			return Promise.resolve({ executed: false,
				execution: capability(id).execution, language: id,
				error: id + ' has no worker execution path; static checks only' });
		}
		var code = rawCode;
		if (id === 'typescript') {
			if (typeof opts.transpiledCode !== 'string') {
				return notRun('TypeScript was not executed: host must type-strip/transpile first and pass transpiledCode');
			}
			code = opts.transpiledCode;
		}
		code = asCode(code);
		if (code.length > MAX_CODE) return notRun('code exceeds bounded input size; not executed');
		if (typeof Worker === 'undefined' || typeof Blob === 'undefined' ||
				typeof URL === 'undefined' || !URL.createObjectURL) {
			return notRun('no Web Worker in this environment; code was not executed');
		}
		var timeoutMs = Number.isFinite(opts.timeoutMs)
			? Math.min(Math.max(opts.timeoutMs, 50), 30000) : 5000;
		return new Promise(function (resolve) {
			var url = null, worker = null, done = false;
			function finish(result) {
				if (done) return;
				done = true;
				try { if (worker) worker.terminate(); } catch (e) { /* already gone */ }
				try { if (url) URL.revokeObjectURL(url); } catch (e) { /* ignore */ }
				resolve(result);
			}
			try {
				url = URL.createObjectURL(new Blob([workerScript()],
					{ type: 'text/javascript' }));
				worker = new Worker(url);
			} catch (err) {
				finish({ executed: false, execution: 'worker', language: id,
					error: 'worker could not start: ' + String(err && err.message || err) });
				return;
			}
			var timer = setTimeout(function () {
				finish({ executed: true, execution: 'worker', language: id,
					ok: false, timedOut: true,
					error: 'worker timed out after ' + timeoutMs + 'ms and was terminated' });
			}, timeoutMs);
			worker.onmessage = function (e) {
				clearTimeout(timer);
				var d = e.data || {};
				finish({ executed: true, execution: 'worker', language: id,
					ok: !!d.ok, value: d.ok ? d.value : undefined,
					error: d.ok ? undefined : d.error });
			};
			worker.onerror = function (e) {
				clearTimeout(timer);
				finish({ executed: true, execution: 'worker', language: id,
					ok: false, error: String(e && e.message || 'worker error') });
			};
			worker.postMessage({ id: 1, code: code });
		});
	}

	/* ---------------- main check ---------------- */
	function check(rawCode, opts) {
		opts = (opts && typeof opts === 'object') ? opts : {};
		var clamped = clampCode(rawCode);
		var code = clamped.code;
		var detected = detectLanguage(code, opts.filename);
		var id = normalizeLanguage(opts.language) ||
			(detected.language !== 'unknown' ? detected.language : 'javascript');
		var cap = capability(id);
		var maskedInfo = maskCode(code, id);
		var masked = maskedInfo.masked;
		var findings = [];

		if (clamped.truncated) {
			findings.push({ rule: 'input-truncated', severity: 'warn', line: 1,
				message: 'input exceeded ' + MAX_CODE + ' chars; only the first part was checked' });
		}
		maskedInfo.unterminated.forEach(function (u) {
			findings.push({ rule: 'unterminated-' + u.kind, severity: 'error',
				line: u.line, message: 'unterminated ' + u.kind + ' starting on this line' });
		});
		if (id !== 'wat') { /* validateWat already reports balance */
			balanceFindings(masked, id).forEach(function (f) { findings.push(f); });
		}
		var rules = RULES[id] || [];
		var lines = masked.split('\n');
		lines.forEach(function (lineText, idx) {
			rules.forEach(function (rule) {
				if (rule.re.test(lineText)) {
					/* htmlcss value-based rules are handled in
					 * customFindings from extracted literals */
					if (id === 'htmlcss' && (rule.rule === 'javascript-url' ||
							rule.rule === 'target-blank-noopener')) return;
					if (id === 'sql' && rule.rule === 'like-leading-wildcard') return;
					if (id === 'sql' && rule.rule === 'update-no-where') return;
					findings.push({ rule: rule.rule, severity: rule.severity,
						line: idx + 1, message: rule.message });
				}
			});
		});
		customFindings(code, masked, maskedInfo.strings, id)
			.forEach(function (f) { findings.push(f); });

		/* dedupe identical rule+line, cap, sort by line */
		var seen = new Set();
		findings = findings.filter(function (f) {
			var key = f.rule + '@' + f.line;
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		}).sort(function (a, b) { return a.line - b.line; })
			.slice(0, MAX_FINDINGS);

		var errors = findings.filter(function (f) { return f.severity === 'error'; }).length;
		var warnings = findings.filter(function (f) { return f.severity === 'warn'; }).length;
		var infos = findings.filter(function (f) { return f.severity === 'info'; }).length;
		return {
			language: id,
			detected: detected,
			ok: errors === 0,
			executed: false,
			execution: cap.execution,
			mechanisms: cap.mechanisms,
			capability: cap,
			findings: findings,
			counts: { error: errors, warn: warnings, info: infos,
				total: findings.length },
			contracts: parseContracts(code),
			typeHints: typeHints(code, id),
			complexity: estimateComplexity(code, id),
			stats: { chars: code.length, lines: lines.length,
				strings: maskedInfo.strings.length, truncated: clamped.truncated },
			note: 'static check only; nothing was executed' +
				(cap.execution === 'static-only' ? ' (' + id + ' is static-only here)' : ''),
		};
	}

	var api = {
		version: VERSION,
		LANGUAGES: LANGUAGES,
		MAX_CODE: MAX_CODE,
		normalizeLanguage: normalizeLanguage,
		detectLanguage: detectLanguage,
		capability: capability,
		capabilities: capabilities,
		check: check,
		analyze: check,
		verifyStatic: check,
		maskCode: function (code, lang) {
			var id = normalizeLanguage(lang) || 'javascript';
			var info = maskCode(clampCode(code).code, id);
			return { masked: info.masked, strings: info.strings,
				unterminated: info.unterminated };
		},
		parseContracts: parseContracts,
		typeHints: typeHints,
		estimateComplexity: estimateComplexity,
		generateTestSkeleton: generateTestSkeleton,
		validateWat: validateWat,
		validateWasmBinary: validateWasmBinary,
		compileWasmBinary: compileWasmBinary,
		runSql: runSql,
		runInWorker: runInWorker,
		workerScript: workerScript,
	};
	global.StanPressAIVerifyLangs = api;
	if (typeof module !== 'undefined' && module.exports) {
		module.exports = api;
	}
})(typeof window !== 'undefined' ? window : globalThis);
