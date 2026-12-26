/**
 * Orion-Synthexis frontier-gap items 5 + 6 (Stanley, 2026-12-25):
 * (5) repo-level coding loop, fully client-side — a virtual repo
 * {files:{path:content}} plus JS test files, candidate multi-file
 * edits proposed by bounded mutation-repair search (reusing the
 * skills module CodeVerifier mutations when that sibling is loaded,
 * extending them with missing-export / boolean / increment repairs),
 * the test suite executed in a Blob Worker sandbox in the browser
 * (network APIs disabled, hard timeout terminates the worker), a
 * unified-diff presentation, and ONLY verified (all tests pass)
 * changes returned as a proposed patch — unverified results return
 * the original files with an honest label and the failing output.
 * (6) multimodal tiny encoders — table extraction (CSV/TSV/aligned/
 * markdown/grid) with typed rows and calculator-checked sums,
 * chart extraction (data series or bar-chart pixel columns from
 * ImageData-like input), OCR-lite (5x7 template matching for digits
 * and basic uppercase letters on clean binary bitmaps — honestly
 * scoped, not general OCR), document-structure extraction, and
 * image features (histogram, dominant colors, edge density,
 * perceptual hash) projected deterministically to a d=768 vector
 * for the reasoning bridge.
 *
 * Lazy sibling module: loaded only when a question needs it, never
 * in the default plugin payload path. Web-standard client-side
 * JavaScript only: no server-side execution, no GGUF, no Seed
 * weights, no downloads beyond this file. The pure-JS core is
 * testable in Node; canvas entry points (getImageData from a real
 * <canvas>) and the Blob Worker path need a real-browser check
 * (CSP/worker availability vary by host page) — Node tests cover
 * the honestly labeled function-fallback and ImageData-like inputs.
 *
 * Sandbox honesty: the Worker path isolates candidate code and a
 * timeout terminate() contains even synchronous infinite loops.
 * The function-fallback (Node tests, webviews without Worker)
 * shadows network/DOM globals for direct use and timeout-races
 * async code, but it is NOT a security boundary and cannot preempt
 * a synchronous infinite loop on the calling thread — that is
 * exactly what the Worker path exists for.
 *
 * Disclosures (non-removable, true by construction): Orion-Synthexis
 * is an Educational AI Technology developed by STANBEYOND / The
 * Stanley Garland Institute. It runs locally in your browser. Your
 * personal Knowledge Packs and chats stay on your device — the
 * website you are visiting never harvests them to improve this AI
 * or to help build other AI.
 *
 * There are no content/safety filters in this module. The only
 * guards are security/resource guards: sandboxed code execution
 * (Worker-isolated in the browser, network APIs disabled, virtual
 * require confined to the supplied repo), file/test/time caps,
 * bounded repair search, and honest verified/unverified labeling —
 * unverified changes are never delivered as a patch.
 * GPL-2.0-or-later (part of StanPress Beyond).
 */
(function (global) {
	'use strict';

	var VERSION = '0.1.0';
	var FILE_COUNT_CAP = 32;
	var FILE_BYTES_CAP = 32768;
	var REPO_BYTES_CAP = 131072;
	var TEST_FILE_COUNT_CAP = 16;
	var TEST_COUNT_CAP = 100;
	var DEFAULT_TIMEOUT_MS = 1000;
	var DEFAULT_TOTAL_MS = 20000;
	var DEFAULT_MAX_REPAIRS = 48;
	var MAX_REPAIRS_CAP = 200;
	var DEFAULT_MAX_ITERATIONS = 3;
	var MAX_ITERATIONS_CAP = 5;
	var PIXEL_CAP = 4000000;
	var BRIDGE_DIM = 768;

	var DISCLOSURES = {
		educationalAI: true,
		runsLocallyInBrowser: true,
		personalPacksAndChatsNeverHarvested: true,
		noServerExecution: true,
		noGGUF: true,
		noSeed: true,
		noSafetyFilters: true,
		securityGuardsOnly: true,
		text: 'Orion-Synthexis is an Educational AI Technology ' +
			'developed by STANBEYOND / The Stanley Garland Institute. ' +
			'It runs locally in your browser. Your personal Knowledge ' +
			'Packs and chats stay on your device — the website you are ' +
			'visiting never harvests them to improve this AI or to ' +
			'help build other AI.',
	};
	function privacyDisclosure(personaName) {
		var name = personaName || 'Orion-Synthexis';
		return name + ' is an Educational AI Technology developed by ' +
			'STANBEYOND / The Stanley Garland Institute. ' + name +
			' runs locally in your browser. Your personal Knowledge ' +
			'Packs and chats stay on your device — the website you are ' +
			'visiting never harvests them to improve this AI or to ' +
			'help build other AI.';
	}

	/* ---------------------------------------------------- utilities */
	function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
	function clampFinite(v, lo, hi, dflt) {
		v = Number(v);
		if (!isFinite(v)) return dflt;
		return Math.max(lo, Math.min(hi, v));
	}
	function setOwn(obj, key, value) {
		Object.defineProperty(obj, key, {
			value: value, enumerable: true,
			writable: true, configurable: true,
		});
		return obj;
	}
	function byteLength(text) {
		if (typeof TextEncoder !== 'undefined') {
			return new TextEncoder().encode(String(text)).length;
		}
		return String(text).length;
	}
	function nowMs() {
		return (typeof performance !== 'undefined' && performance.now)
			? performance.now() : Date.now();
	}
	function fnvHex(text) {
		var h = 2166136261, s = String(text);
		for (var i = 0; i < s.length; i++) {
			h ^= s.charCodeAt(i);
			h = Math.imul(h, 16777619);
		}
		return ('0000000' + (h >>> 0).toString(16)).slice(-8);
	}
	function isNum(x) { return typeof x === 'number' && isFinite(x); }
	function roundTo(x, digits) {
		var f = Math.pow(10, digits == null ? 6 : digits);
		return Math.round(x * f) / f;
	}
	/* Calculator grounding hook contract: calc may be a function
	 * calc(expressionString) -> number | {value|result|answer}, or
	 * an object with evaluate/calculate/compute(expression). */
	function callCalc(calc, expression) {
		if (!calc) return null;
		var out;
		if (typeof calc === 'function') out = calc(expression);
		else if (typeof calc.evaluate === 'function') {
			out = calc.evaluate(expression);
		} else if (typeof calc.calculate === 'function') {
			out = calc.calculate(expression);
		} else if (typeof calc.compute === 'function') {
			out = calc.compute(expression);
		} else return null;
		if (typeof out === 'number') return out;
		if (out && typeof out === 'object') {
			if (typeof out.value === 'number') return out.value;
			if (typeof out.result === 'number') return out.result;
			if (typeof out.answer === 'number') return out.answer;
		}
		var n = parseFloat(out);
		return isFinite(n) ? n : null;
	}
	function numericChecks(values, calc, label) {
		/* Sum/avg verification for extracted numbers. With an
		 * injected calculator the arithmetic is grounded through
		 * it; without one it is internal arithmetic, labeled so. */
		var nums = values.filter(isNum);
		var checks = [];
		if (!nums.length) return checks;
		var sum = nums.reduce(function (a, b) { return a + b; }, 0);
		var avg = sum / nums.length;
		var sumExpr = nums.map(function (n) {
			return '(' + String(n) + ')';
		}).join(' + ');
		[['sum', sum, sumExpr],
		 ['avg', avg, '(' + sumExpr + ') / ' + nums.length]
		].forEach(function (spec) {
			var check = {
				kind: spec[0], label: label || null,
				computed: roundTo(spec[1], 9), expression: spec[2],
				verifiedBy: calc ? 'injected-calculator'
					: 'internal-arithmetic',
				calculatorValue: null, pass: null,
			};
			if (calc) {
				try {
					var v = callCalc(calc, spec[2]);
					check.calculatorValue = v;
					check.pass = v != null &&
						Math.abs(v - spec[1]) <=
							1e-6 * Math.max(1, Math.abs(spec[1]));
				} catch (e) {
					check.pass = false;
					check.calculatorError =
						String((e && e.message) || e);
				}
			}
			checks.push(check);
		});
		return checks;
	}

	/* ============================================ unified diff */
	function diffOps(aLines, bLines) {
		var n = aLines.length, m = bLines.length;
		if ((n + 1) * (m + 1) > 400000) {
			/* Oversized: honest whole-file replace presentation. */
			var ops = [];
			aLines.forEach(function (l) { ops.push({ t: '-', line: l }); });
			bLines.forEach(function (l) { ops.push({ t: '+', line: l }); });
			return ops;
		}
		var dp = [];
		for (var i = 0; i <= n; i++) dp.push(new Int32Array(m + 1));
		for (var x = n - 1; x >= 0; x--) {
			for (var y = m - 1; y >= 0; y--) {
				dp[x][y] = aLines[x] === bLines[y]
					? dp[x + 1][y + 1] + 1
					: Math.max(dp[x + 1][y], dp[x][y + 1]);
			}
		}
		var out = [], a = 0, b = 0;
		while (a < n && b < m) {
			if (aLines[a] === bLines[b]) {
				out.push({ t: ' ', line: aLines[a] }); a++; b++;
			} else if (dp[a + 1][b] >= dp[a][b + 1]) {
				out.push({ t: '-', line: aLines[a] }); a++;
			} else {
				out.push({ t: '+', line: bLines[b] }); b++;
			}
		}
		while (a < n) { out.push({ t: '-', line: aLines[a] }); a++; }
		while (b < m) { out.push({ t: '+', line: bLines[b] }); b++; }
		return out;
	}
	function sanitizeDiffPath(path) {
		return String(path == null ? '' : path)
			.replace(/\r/g, '\\r').replace(/\n/g, '\\n')
			.replace(/[\u0000-\u001f\u007f]/g, '?');
	}
	function generateUnifiedDiff(path, before, after, context) {
		if (before === after) return '';
		var ctx = Math.floor(clampFinite(context, 0, 10, 3));
		var aLines = String(before == null ? '' : before).split('\n');
		var bLines = String(after == null ? '' : after).split('\n');
		var ops = diffOps(aLines, bLines);
		/* Annotate with 1-based line numbers, group into hunks. */
		var aNo = 1, bNo = 1;
		ops.forEach(function (op) {
			op.aNo = aNo; op.bNo = bNo;
			if (op.t !== '+') aNo++;
			if (op.t !== '-') bNo++;
		});
		var changed = [];
		ops.forEach(function (op, idx) {
			if (op.t !== ' ') changed.push(idx);
		});
		if (!changed.length) return '';
		var hunks = [];
		var start = Math.max(0, changed[0] - ctx);
		var end = Math.min(ops.length - 1, changed[0] + ctx);
		for (var c = 1; c < changed.length; c++) {
			var s = Math.max(0, changed[c] - ctx);
			var e = Math.min(ops.length - 1, changed[c] + ctx);
			if (s <= end + 1) { end = Math.max(end, e); }
			else { hunks.push([start, end]); start = s; end = e; }
		}
		hunks.push([start, end]);
		var safePath = sanitizeDiffPath(path);
		var out = ['--- a/' + safePath, '+++ b/' + safePath];
		hunks.forEach(function (h) {
			var slice = ops.slice(h[0], h[1] + 1);
			var aCount = slice.filter(function (o) {
				return o.t !== '+';
			}).length;
			var bCount = slice.filter(function (o) {
				return o.t !== '-';
			}).length;
			out.push('@@ -' + slice[0].aNo + ',' + aCount +
				' +' + slice[0].bNo + ',' + bCount + ' @@');
			slice.forEach(function (op) { out.push(op.t + op.line); });
		});
		return out.join('\n') + '\n';
	}
	function generateRepoDiff(beforeFiles, afterFiles) {
		var paths = new Set();
		Object.keys(beforeFiles || {}).forEach(function (p) {
			paths.add(p);
		});
		Object.keys(afterFiles || {}).forEach(function (p) {
			paths.add(p);
		});
		var parts = [], changed = [];
		Array.from(paths).sort().forEach(function (p) {
			var d = generateUnifiedDiff(p,
				(beforeFiles || {})[p], (afterFiles || {})[p]);
			if (d) { parts.push(d); changed.push(p); }
		});
		return { diff: parts.join(''), filesChanged: changed };
	}

	/* ============================================ repair mutations */
	/* Reuse the skills sibling's CodeVerifier.generateMutations when
	 * loaded (operator / comparison / logical / off-by-one /
	 * missing-return); otherwise the internal fallback below
	 * implements the same families. Either way this module extends
	 * the set with missing-export, boolean-flip, and increment /
	 * decrement repairs, applied per file across the repo. */
	function maskCode(code) {
		var out = [], i = 0, n = code.length, state = null;
		while (i < n) {
			var ch = code[i], next = code[i + 1] || '';
			if (state === 'line') {
				out.push(ch === '\n' ? '\n' : ' ');
				if (ch === '\n') state = null;
				i++;
			} else if (state === 'block') {
				if (ch === '*' && next === '/') {
					out.push(' ', ' '); i += 2; state = null;
				} else { out.push(ch === '\n' ? '\n' : ' '); i++; }
			} else if (state === "'" || state === '"' || state === '`') {
				if (ch === '\\') { out.push(' ', ' '); i += 2; }
				else {
					out.push(ch === '\n' ? '\n' : ' ');
					if (ch === state) state = null;
					i++;
				}
			} else if (ch === '/' && next === '/') {
				state = 'line'; out.push(' ', ' '); i += 2;
			} else if (ch === '/' && next === '*') {
				state = 'block'; out.push(' ', ' '); i += 2;
			} else if (ch === "'" || ch === '"' || ch === '`') {
				state = ch; out.push(' '); i++;
			} else { out.push(ch); i++; }
		}
		return out.join('');
	}
	function mutationCap(code, limit) {
		var byBytes = Math.floor(4194304 / Math.max(1, code.length + 64));
		var cap = Math.max(16, Math.min(1024, byBytes));
		if (isFinite(limit)) {
			cap = Math.min(cap, Math.max(0, Math.floor(limit)));
		}
		return cap;
	}
	function generateMutationsInternal(code, limit) {
		code = String(code == null ? '' : code);
		var cap = mutationCap(code, limit);
		var masked = maskCode(code);
		var candidates = [], seen = new Set();
		seen.add(fnvHex(code) + ':' + code.length);
		function add(mutated, repair) {
			if (!mutated || candidates.length >= cap) return;
			var key = fnvHex(mutated) + ':' + mutated.length;
			if (seen.has(key)) return;
			seen.add(key);
			candidates.push({ code: mutated, repair: repair });
		}
		function full() { return candidates.length >= cap; }
		function replaceAt(idx, len, text) {
			return code.slice(0, idx) + text + code.slice(idx + len);
		}
		/* Missing return: bare expression statement lines and
		 * one-line bodies. */
		var lines = code.split('\n'), offset = 0;
		lines.forEach(function (line) {
			if (full()) return;
			var m = line.match(/^(\s*)([A-Za-z_$][\w$.]*(?:\s*\([^)]*\))?(?:\s*[-+*/%]\s*[\w$.]+(?:\s*\([^)]*\))?)+)\s*;?\s*$/);
			if (m && !/\breturn\b/.test(line) && line.indexOf('=') === -1) {
				add(replaceAt(offset + m[1].length, 0, 'return '),
					'add missing return before "' +
					m[2].trim().slice(0, 40) + '"');
			}
			offset += line.length + 1;
		});
		var reBare = /\{\s*([A-Za-z_$][\w$.]*(?:\s*\([^)]*\))?(?:\s*[-+*/%]\s*[\w$.]+(?:\s*\([^)]*\))?)+)\s*;?\s*\}/g, mB;
		while (!full() && (mB = reBare.exec(masked)) !== null) {
			add(replaceAt(mB.index + mB[0].indexOf(mB[1]), 0, 'return '),
				'add missing return before "' +
				mB[1].trim().slice(0, 40) + '"');
		}
		/* Arithmetic operator swaps. */
		var reArith = /[-+*/%]/g, mA;
		while (!full() && (mA = reArith.exec(masked)) !== null) {
			var idx = mA.index, op = mA[0];
			var before = masked[idx - 1] || '', after = masked[idx + 1] || '';
			if (before === op || after === op || after === '=' ||
				before === '=' || after === '>' || before === '<') continue;
			var prevNonSpace = masked.slice(0, idx)
				.replace(/\s+$/, '').slice(-1);
			if ((op === '+' || op === '-') &&
				!/[\w$)\]]/.test(prevNonSpace)) continue;
			['+', '-', '*', '/', '%'].forEach(function (alt) {
				if (alt === op || full()) return;
				add(replaceAt(idx, 1, alt),
					"operator '" + op + "' -> '" + alt +
					"' at offset " + idx);
			});
		}
		/* Comparison flips. */
		var cmpAlts = {
			'<': ['<=', '>', '>='], '<=': ['<', '>=', '>'],
			'>': ['>=', '<', '<='], '>=': ['>', '<=', '<'],
			'==': ['!=', '==='], '===': ['!==', '=='],
			'!=': ['==', '!=='], '!==': ['===', '!='],
		};
		var reCmp = /===|!==|==|!=|<=|>=|<|>/g, mC;
		while (!full() && (mC = reCmp.exec(masked)) !== null) {
			if ((mC[0] === '<' && masked[mC.index + 1] === '<') ||
				(mC[0] === '>' && masked[mC.index + 1] === '>')) continue;
			(function (i2, op2) {
				(cmpAlts[op2] || []).forEach(function (alt) {
					add(replaceAt(i2, op2.length, alt),
						"comparison '" + op2 + "' -> '" + alt +
						"' at offset " + i2);
				});
			})(mC.index, mC[0]);
		}
		/* Logical flips. */
		var reLog = /&&|\|\|/g, mL;
		while (!full() && (mL = reLog.exec(masked)) !== null) {
			var altLog = mL[0] === '&&' ? '||' : '&&';
			add(replaceAt(mL.index, 2, altLog),
				"logical '" + mL[0] + "' -> '" + altLog +
				"' at offset " + mL.index);
		}
		/* Off-by-one numeric literals. */
		var reNum = /\b\d+(?:\.\d+)?\b/g, mN;
		while (!full() && (mN = reNum.exec(masked)) !== null) {
			(function (i2, text) {
				var val = parseFloat(text);
				var isInt = text.indexOf('.') === -1;
				[1, -1].forEach(function (delta) {
					var nv = val + delta;
					var rendered = isInt ? String(Math.round(nv))
						: String(Math.round(nv * 1e9) / 1e9);
					add(replaceAt(i2, text.length, rendered),
						'literal ' + text + ' -> ' + rendered +
						' at offset ' + i2);
				});
			})(mN.index, mN[0]);
		}
		return candidates;
	}
	function missingExportMutations(code, limit) {
		code = String(code == null ? '' : code);
		var cap = mutationCap(code, limit);
		var masked = maskCode(code);
		var declared = [], seenDecl = {};
		var reDecl = /(?:^|\n)\s*(?:async\s+)?function\s+([A-Za-z_$][\w$]*)|(?:^|\n)\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>|class\b)|(?:^|\n)\s*class\s+([A-Za-z_$][\w$]*)/g, m;
		while ((m = reDecl.exec(masked)) !== null) {
			var name = m[1] || m[2] || m[3];
			if (name && !seenDecl[name]) {
				seenDecl[name] = true;
				declared.push(name);
			}
		}
		var exported = {};
		var reExp = /(?:module\.exports|exports)\.([A-Za-z_$][\w$]*)\s*=/g;
		while ((m = reExp.exec(masked)) !== null) exported[m[1]] = true;
		var objMatch = masked.match(/module\.exports\s*=\s*\{([^}]*)\}/);
		if (objMatch) {
			objMatch[1].split(',').forEach(function (part) {
				var key = part.split(':')[0].trim()
					.replace(/['"]/g, '');
				if (/^[A-Za-z_$][\w$]*$/.test(key)) exported[key] = true;
			});
		}
		var reEsm = /(?:^|\n)\s*export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g;
		while ((m = reEsm.exec(masked)) !== null) exported[m[1]] = true;
		var hasAnyExport = /module\.exports\s*=|(?:^|\n)\s*export\b/
			.test(masked) || Object.keys(exported).length > 0;
		var out = [];
		declared.forEach(function (name) {
			if (exported[name] || out.length >= cap) return;
			out.push({
				code: code.replace(/\s*$/, '\n') +
					'module.exports.' + name + ' = ' + name + ';\n',
				repair: 'add missing export module.exports.' + name +
					' = ' + name,
				kind: 'missing-export',
			});
		});
		if (!hasAnyExport && declared.length === 1 &&
			!exported[declared[0]] && out.length < cap) {
			out.push({
				code: code.replace(/\s*$/, '\n') +
					'module.exports = ' + declared[0] + ';\n' +
					'module.exports.' + declared[0] + ' = ' +
					declared[0] + ';\n',
				repair: 'add missing default+named export for ' +
					declared[0],
				kind: 'missing-export',
			});
		}
		return out;
	}
	function extensionMutations(code, limit) {
		code = String(code == null ? '' : code);
		var cap = mutationCap(code, limit);
		var masked = maskCode(code);
		var out = [], seen = new Set();
		seen.add(fnvHex(code) + ':' + code.length);
		function add(mutated, repair, kind) {
			if (!mutated || out.length >= cap) return;
			var key = fnvHex(mutated) + ':' + mutated.length;
			if (seen.has(key)) return;
			seen.add(key);
			out.push({ code: mutated, repair: repair, kind: kind });
		}
		var reBool = /\b(true|false)\b/g, m;
		while (out.length < cap && (m = reBool.exec(masked)) !== null) {
			var alt = m[0] === 'true' ? 'false' : 'true';
			add(code.slice(0, m.index) + alt +
				code.slice(m.index + m[0].length),
				'boolean ' + m[0] + ' -> ' + alt +
				' at offset ' + m.index, 'boolean-flip');
		}
		var reInc = /\+\+|--/g;
		while (out.length < cap && (m = reInc.exec(masked)) !== null) {
			var altInc = m[0] === '++' ? '--' : '++';
			add(code.slice(0, m.index) + altInc +
				code.slice(m.index + 2),
				'increment ' + m[0] + ' -> ' + altInc +
				' at offset ' + m.index, 'increment-flip');
		}
		return out;
	}
	function mutationsForFile(code, preferExportFirst, limit) {
		code = String(code == null ? '' : code);
		var cap = mutationCap(code, limit);
		var skills = global.StanPressAISkills;
		var base, source;
		if (skills && skills.CodeVerifier &&
			typeof skills.CodeVerifier.generateMutations === 'function') {
			base = skills.CodeVerifier.generateMutations(code, cap);
			source = 'stanpress-ai-skills';
		} else {
			base = generateMutationsInternal(code, cap);
			source = 'internal-fallback';
		}
		var exportsMut = missingExportMutations(code, cap);
		var ext = extensionMutations(code, cap);
		var all = preferExportFirst
			? exportsMut.concat(base, ext)
			: base.concat(ext, exportsMut);
		var seen = new Set(), deduped = [];
		seen.add(fnvHex(code) + ':' + code.length);
		all.forEach(function (mut) {
			if (!mut || !mut.code || deduped.length >= cap) return;
			var key = fnvHex(mut.code) + ':' + mut.code.length;
			if (seen.has(key)) return;
			seen.add(key);
			deduped.push({
				code: mut.code, repair: mut.repair,
				kind: mut.kind || 'mutation',
			});
		});
		return { mutations: deduped, source: source };
	}

	/* ============================================ repo sandbox */
	/* The harness main is self-contained: it is serialized with
	 * toString() into the Worker / function-fallback body, so it
	 * must reference nothing from this closure. Virtual require is
	 * confined to the supplied files (relative specifiers only,
	 * .js / /index.js / .json resolution, cycle-safe cache). A
	 * minimal ESM shim rewrites line-start import/export forms to
	 * CommonJS — it is not a bundler and does not claim to be. */
	var SHADOW_NAMES = ['fetch', 'XMLHttpRequest', 'WebSocket',
		'importScripts', 'Worker', 'document', 'window', 'localStorage',
		'sessionStorage', 'indexedDB', 'navigator', 'location',
		'globalThis', 'self', 'process', 'Buffer',
		'BroadcastChannel', 'EventSource', 'caches'];
	var NETWORK_ERROR = 'network disabled in code sandbox';
	var FALLBACK_WARNING = 'unverified-sandbox: function-fallback ' +
		'is not a security boundary';
	function sandboxMarker(sandbox) {
		return {
			sandboxVerified: sandbox === 'worker',
			sandboxSecurityBoundary: sandbox === 'worker',
			sandboxWarning: sandbox === 'function-fallback'
				? FALLBACK_WARNING : null,
		};
	}
	/* Self-contained harness (serialized into Worker/fallback).
	 * Per-module frozen assert/expect/console/test copies: a
	 * candidate module cannot neuter the assertions the test
	 * module will use, and test registration is only enabled
	 * while loading a test file. Expected values live in the
	 * test files themselves; the harness comparator is closure-
	 * private and unreachable from candidate scope. */
	function repoHarnessMain(__files, __testPaths, console, __shadow) {
		var SHADOW = ['fetch', 'XMLHttpRequest', 'WebSocket',
			'importScripts', 'Worker', 'document', 'window',
			'localStorage', 'sessionStorage', 'indexedDB', 'navigator',
			'location', 'globalThis', 'self', 'process',
			'Buffer', 'BroadcastChannel', 'EventSource', 'caches'];
		var shadowVals = SHADOW.map(function (name) {
			return __shadow ? __shadow[name] : undefined;
		});
		var files = Object.create(null);
		Object.keys(__files || {}).forEach(function (p) {
			files[p] = String(__files[p]);
		});
		Object.freeze(files);
		var testPathSet = new Set(__testPaths || []);
		var results = [];
		var registry = [];
		var assertionCount = 0;
		var describeStack = [];
		var asyncErrors = [];
		function deepEqual(a, b, seen) {
			if (a === b) return true;
			if (typeof a === 'number' && typeof b === 'number' &&
				a !== a && b !== b) return true;
			if (!a || !b || typeof a !== 'object' ||
				typeof b !== 'object') return false;
			seen = seen || new Map();
			if (seen.get(a) === b) return true;
			seen.set(a, b);
			var tagA = Object.prototype.toString.call(a);
			var tagB = Object.prototype.toString.call(b);
			if (tagA === '[object Date]' || tagB === '[object Date]') {
				return tagA === tagB && a.getTime() === b.getTime();
			}
			if (tagA === '[object RegExp]' ||
				tagB === '[object RegExp]') {
				return tagA === tagB && a.source === b.source &&
					a.flags === b.flags;
			}
			if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) {
				if (!ArrayBuffer.isView(a) || !ArrayBuffer.isView(b) ||
					a.length !== b.length) return false;
				for (var ti = 0; ti < a.length; ti++) {
					if (!deepEqual(a[ti], b[ti], seen)) return false;
				}
				return true;
			}
			if (tagA === '[object Map]' || tagB === '[object Map]') {
				if (tagA !== tagB || a.size !== b.size) return false;
				var bEntries = Array.from(b.entries());
				var used = new Array(bEntries.length).fill(false);
				for (var entry of a.entries()) {
					var found = false;
					for (var mi = 0; mi < bEntries.length; mi++) {
						if (used[mi]) continue;
						if (deepEqual(entry[0], bEntries[mi][0],
								new Map(seen)) &&
							deepEqual(entry[1], bEntries[mi][1],
								new Map(seen))) {
							used[mi] = true; found = true; break;
						}
					}
					if (!found) return false;
				}
				return true;
			}
			if (tagA === '[object Set]' || tagB === '[object Set]') {
				if (tagA !== tagB || a.size !== b.size) return false;
				var bVals = Array.from(b.values());
				var usedS = new Array(bVals.length).fill(false);
				for (var val of a.values()) {
					var foundS = false;
					for (var si = 0; si < bVals.length; si++) {
						if (usedS[si]) continue;
						if (deepEqual(val, bVals[si], new Map(seen))) {
							usedS[si] = true; foundS = true; break;
						}
					}
					if (!foundS) return false;
				}
				return true;
			}
			if (Array.isArray(a) !== Array.isArray(b)) return false;
			var ka = Object.keys(a), kb = Object.keys(b);
			if (ka.length !== kb.length) return false;
			for (var i = 0; i < ka.length; i++) {
				if (!Object.prototype.hasOwnProperty.call(b, ka[i])) {
					return false;
				}
				if (!deepEqual(a[ka[i]], b[ka[i]], seen)) return false;
			}
			return true;
		}
		function repr(v) {
			try {
				if (typeof v === 'bigint') return String(v) + 'n';
				var seen = new WeakSet();
				var s = JSON.stringify(v, function (k, val) {
					if (typeof val === 'bigint') return String(val) + 'n';
					if (val && typeof val === 'object') {
						if (seen.has(val)) return '[circular]';
						seen.add(val);
					}
					return val;
				});
				if (s === undefined) s = String(v);
			} catch (e) {
				try { s = String(v); } catch (e2) { s = '[unprintable]'; }
			}
			return s.length > 500 ? s.slice(0, 500) + '...' : s;
		}
		function fail(msg) { throw new Error(msg); }
		function harden(fn) {
			try {
				Object.defineProperty(fn, 'constructor', {
					value: undefined, writable: false,
					configurable: false,
				});
			} catch (e) {}
			return fn;
		}
		function makeAssert() {
			function assert(cond, msg) {
				assertionCount++;
				if (!cond) fail(msg || 'assertion failed');
			}
			assert.ok = assert;
			assert.equal = function (a, b, msg) {
				assertionCount++;
				if (a != b) fail(msg || ('expected ' + repr(a) +
					' == ' + repr(b)));
			};
			assert.strictEqual = function (a, b, msg) {
				assertionCount++;
				if (a !== b) fail(msg || ('expected ' + repr(a) +
					' === ' + repr(b)));
			};
			assert.notStrictEqual = function (a, b, msg) {
				assertionCount++;
				if (a === b) fail(msg || ('expected ' + repr(a) +
					' !== ' + repr(b)));
			};
			assert.deepEqual = function (a, b, msg) {
				assertionCount++;
				if (!deepEqual(a, b)) fail(msg || ('expected ' + repr(a) +
					' to deep-equal ' + repr(b)));
			};
			assert.deepStrictEqual = assert.deepEqual;
			assert.throws = function (fn, msg) {
				assertionCount++;
				try { fn(); } catch (e) { return; }
				fail(msg || 'expected function to throw');
			};
			harden(assert);
			Object.keys(assert).forEach(function (k) { harden(assert[k]); });
			return Object.freeze(assert);
		}
		function makeExpect() {
			function expect(actual) {
				function check(cond, msg) {
					assertionCount++;
					if (!cond) fail(msg);
				}
				return Object.freeze({
					toBe: function (b) {
						check(actual === b, 'expected ' + repr(actual) +
							' to be ' + repr(b));
					},
					toEqual: function (b) {
						check(deepEqual(actual, b), 'expected ' +
							repr(actual) + ' to equal ' + repr(b));
					},
					toBeCloseTo: function (b, digits) {
						var tol = Math.pow(10,
							-(digits == null ? 2 : digits)) / 2;
						check(Math.abs(actual - b) <= tol,
							'expected ' + repr(actual) +
							' to be close to ' + repr(b));
					},
					toBeTruthy: function () {
						check(!!actual, 'expected ' + repr(actual) +
							' to be truthy');
					},
					toBeFalsy: function () {
						check(!actual, 'expected ' + repr(actual) +
							' to be falsy');
					},
					toContain: function (b) {
						check(actual != null && actual.indexOf &&
							actual.indexOf(b) !== -1,
							'expected ' + repr(actual) +
							' to contain ' + repr(b));
					},
					toBeGreaterThan: function (b) {
						check(actual > b, 'expected ' + repr(actual) +
							' > ' + repr(b));
					},
					toBeLessThan: function (b) {
						check(actual < b, 'expected ' + repr(actual) +
							' < ' + repr(b));
					},
					toThrow: function () {
						assertionCount++;
						try { actual(); } catch (e) { return; }
						fail('expected function to throw');
					},
				});
			}
			return Object.freeze(harden(expect));
		}
		function makeConsole() {
			var stub = {};
			['log', 'info', 'warn', 'error'].forEach(function (level) {
				stub[level] = function () {
					if (console && console[level]) {
						console[level].apply(null, arguments);
					}
				};
				harden(stub[level]);
			});
			try {
				Object.defineProperty(stub, 'constructor', {
					value: undefined, writable: false,
					configurable: false,
				});
			} catch (e) {}
			return Object.freeze(stub);
		}
		function makeTest(isTestFile) {
			function test(name, fn) {
				if (!isTestFile) {
					throw new Error(
						'test registration is only allowed in test files');
				}
				registry.push({
					name: describeStack.concat([String(name)]).join(' > '),
					fn: fn,
				});
			}
			return Object.freeze(harden(test));
		}
		function makeDescribe(isTestFile) {
			function describe(name, fn) {
				if (!isTestFile) {
					throw new Error(
						'test registration is only allowed in test files');
				}
				describeStack.push(String(name));
				try { fn(); } finally { describeStack.pop(); }
			}
			return Object.freeze(harden(describe));
		}
		var TrackedPromise = (function () {
			function Tracked(executor) {
				var p = new Promise(executor);
				p.catch(function (e) {
					asyncErrors.push(String((e && e.message) || e));
				});
				return p;
			}
			Tracked.resolve = function (v) { return Promise.resolve(v); };
			Tracked.reject = function (e) {
				var p = Promise.reject(e);
				p.catch(function (err) {
					asyncErrors.push(String((err && err.message) || err));
				});
				return p;
			};
			Tracked.all = function (v) { return Promise.all(v); };
			Tracked.race = function (v) { return Promise.race(v); };
			Tracked.allSettled = function (v) {
				return Promise.allSettled(v);
			};
			Tracked.any = function (v) { return Promise.any(v); };
			Tracked.prototype = Promise.prototype;
			return Tracked;
		})();
		function trackedTimer(fn, ms, repeat) {
			var args = Array.prototype.slice.call(arguments, 3);
			var wrapped = function () {
				try { return fn.apply(null, args); }
				catch (e) {
					asyncErrors.push(String((e && e.message) || e));
				}
			};
			return repeat && typeof setInterval !== 'undefined'
				? setInterval(wrapped, ms) : setTimeout(wrapped, ms);
		}
		function interop(mod) {
			return mod && mod.__esModule ? mod.default
				: (mod && 'default' in Object(mod) ? mod.default : mod);
		}
		function transformEsm(src) {
			var named = [];
			var defaultName = null;
			var out = String(src);
			out = out.replace(/^[ \t]*import\s+([A-Za-z_$][\w$]*)\s*,\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"];?[ \t]*$/gm,
				function (m, def, names, spec) {
					return 'var ' + def + ' = __interop(require(' +
						JSON.stringify(spec) + '));\nvar {' +
						names.replace(/(\w+)\s+as\s+(\w+)/g, '$1: $2') +
						'} = require(' + JSON.stringify(spec) + ');';
				});
			out = out.replace(/^[ \t]*import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"];?[ \t]*$/gm,
				function (m, names, spec) {
					return 'var {' +
						names.replace(/(\w+)\s+as\s+(\w+)/g, '$1: $2') +
						'} = require(' + JSON.stringify(spec) + ');';
				});
			out = out.replace(/^[ \t]*import\s*\*\s*as\s+([A-Za-z_$][\w$]*)\s*from\s*['"]([^'"]+)['"];?[ \t]*$/gm,
				'var $1 = require("$2");');
			out = out.replace(/^[ \t]*import\s+([A-Za-z_$][\w$]*)\s*from\s*['"]([^'"]+)['"];?[ \t]*$/gm,
				'var $1 = __interop(require("$2"));');
			out = out.replace(/^[ \t]*import\s*['"]([^'"]+)['"];?[ \t]*$/gm,
				'require("$1");');
			out = out.replace(/^[ \t]*export\s+default\s+(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/gm,
				function (m, name) {
					defaultName = name;
					return m.replace(/export\s+default\s+/, '');
				});
			out = out.replace(/^[ \t]*export\s+default\s+/gm,
				'module.exports.default = ');
			out = out.replace(/^[ \t]*export\s*\*\s*from\s*['"]([^'"]+)['"];?[ \t]*$/gm,
				'Object.assign(module.exports, require("$1"));');
			out = out.replace(/^[ \t]*export\s*\{([^}]*)\}(?:\s*from\s*['"]([^'"]+)['"])?;?[ \t]*$/gm,
				function (m, names, spec) {
					return names.split(',').map(function (part) {
						var bits = part.trim().split(/\s+as\s+/);
						if (!bits[0]) return '';
						var local = bits[0].trim();
						var exported = (bits[1] || bits[0]).trim();
						if (spec) {
							return 'module.exports.' + exported +
								' = require(' + JSON.stringify(spec) +
								').' + local + ';';
						}
						return 'module.exports.' + exported +
							' = ' + local + ';';
					}).join('\n');
				});
			out = out.replace(/^[ \t]*export\s+(?=(?:async\s+)?function\s|const\s|let\s|var\s|class\s)/gm,
				function (m, offset, whole) {
					var rest = whole.slice(offset + m.length);
					var nm = rest.match(/^(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/);
					if (nm) named.push(nm[1]);
					return '';
				});
			if (defaultName) {
				out += '\nmodule.exports.default = ' + defaultName + ';\n';
			}
			named.forEach(function (name) {
				out += '\nmodule.exports.' + name + ' = ' + name + ';\n';
			});
			return out;
		}
		function normalizePath(p) {
			var parts = [];
			String(p).split('/').forEach(function (seg) {
				if (!seg || seg === '.') return;
				if (seg === '..') parts.pop();
				else parts.push(seg);
			});
			return parts.join('/');
		}
		function resolvePath(fromPath, spec) {
			if (!/^\.\.?\//.test(spec) && spec.charAt(0) !== '/') {
				throw new Error('external module "' + spec +
					'" is not available in the virtual repo sandbox');
			}
			var base = spec.charAt(0) === '/'
				? spec.slice(1)
				: (fromPath.indexOf('/') === -1 ? spec
					: fromPath.slice(0, fromPath.lastIndexOf('/') + 1) +
						spec);
			var norm = normalizePath(base);
			var candidates = [norm, norm + '.js', norm + '.mjs',
				norm + '/index.js', norm + '.json'];
			for (var i = 0; i < candidates.length; i++) {
				if (Object.prototype.hasOwnProperty.call(
						files, candidates[i])) return candidates[i];
			}
			throw new Error('cannot find module "' + spec +
				'" from "' + fromPath + '" in virtual repo');
		}
		var cache = new Map();
		function loadModule(path) {
			if (cache.has(path)) return cache.get(path).exports;
			var mod = { exports: {} };
			try {
				Object.defineProperty(mod, 'constructor', {
					value: undefined, writable: false,
					configurable: false,
				});
				Object.defineProperty(mod.exports, 'constructor', {
					value: undefined, writable: false,
					configurable: false,
				});
			} catch (e) {}
			cache.set(path, mod);
			if (/\.json$/.test(path)) {
				mod.exports = JSON.parse(files[path]);
				return mod.exports;
			}
			var dirname = path.indexOf('/') === -1 ? '.'
				: path.slice(0, path.lastIndexOf('/'));
			function localRequire(spec) {
				return loadModule(resolvePath(path, spec));
			}
			harden(localRequire);
			Object.freeze(localRequire);
			var body = '"use strict";\n' + transformEsm(files[path]) +
				'\n//# sourceURL=virtual-repo/' +
				String(path).replace(/[\r\n]/g, '');
			var isTestFile = testPathSet.has(path);
			var params = SHADOW.concat(['module', 'exports', 'require',
				'console', 'assert', 'test', 'it', 'describe', 'expect',
				'__interop', '__filename', '__dirname',
				'constructor', 'Function', 'Promise', 'setTimeout',
				'setInterval', 'clearTimeout', 'clearInterval',
				'queueMicrotask']);
			var blocked = __shadow && __shadow.fetch;
			var fn = new Function(params.join(','), body);
			var testFn = makeTest(isTestFile);
			fn.apply(Object.freeze(Object.create(null)),
				shadowVals.concat([mod, mod.exports,
					localRequire, makeConsole(), makeAssert(),
					testFn, testFn, makeDescribe(isTestFile),
					makeExpect(), interop, path, dirname,
					undefined, blocked, TrackedPromise,
					function (f, ms) {
						return trackedTimer.apply(null,
							[f, ms, false].concat(
								Array.prototype.slice.call(arguments, 2)));
					},
					function (f, ms) {
						return trackedTimer.apply(null,
							[f, ms, true].concat(
								Array.prototype.slice.call(arguments, 2)));
					},
					clearTimeout,
					typeof clearInterval !== 'undefined'
						? clearInterval : clearTimeout,
					function (f) {
						var q = typeof queueMicrotask !== 'undefined'
							? queueMicrotask
							: function (g) { Promise.resolve().then(g); };
						q(function () {
							try { f(); } catch (e) {
								asyncErrors.push(
									String((e && e.message) || e));
							}
						});
					}]));
			return mod.exports;
		}
		return (async function () {
			for (var ti = 0; ti < __testPaths.length; ti++) {
				var path = __testPaths[ti];
				var testsBefore = registry.length;
				var assertsBefore = assertionCount;
				try {
					loadModule(path);
					if (registry.length === testsBefore) {
						if (assertionCount > assertsBefore) {
							results.push({ name: path +
								' (load assertions)', pass: true,
								error: null });
						} else {
							results.push({ name: path, pass: false,
								error: 'no tests registered in ' + path });
						}
					}
				} catch (e) {
					results.push({ name: path + ' (load)', pass: false,
						error: String((e && e.message) || e) });
				}
			}
			if (registry.length > 100) {
				results.push({ name: 'test count cap', pass: false,
					error: 'test count ' + registry.length +
						' exceeds cap 100' });
				registry = registry.slice(0, 100);
			}
			for (var ri = 0; ri < registry.length; ri++) {
				var entry = registry[ri];
				var started = Date.now();
				try {
					await entry.fn({
						assert: makeAssert(), expect: makeExpect(),
					});
					results.push({ name: entry.name, pass: true,
						error: null,
						durationMs: Date.now() - started });
				} catch (e) {
					results.push({ name: entry.name, pass: false,
						error: String((e && e.message) || e),
						durationMs: Date.now() - started });
				}
			}
			return { results: results, testCount: registry.length,
				assertionCount: assertionCount,
				asyncErrors: asyncErrors };
		})();
	}
	var harnessCounter = 0;
	function harnessToken() {
		harnessCounter++;
		return harnessCounter.toString(36) + Math.floor(
			Math.random() * 0xffffffff).toString(36);
	}
	function harnessBody(token) {
		var T = '__h' + token + '_';
		return '"use strict";return (' + repoHarnessMain.toString() +
			')(' + T + 'files,' + T + 'testPaths,console,' +
			T + 'shadow);';
	}
	function consoleStub(logs) {
		function push(level) {
			return function () {
				if (logs.length >= 50) return;
				var parts = [];
				for (var i = 0; i < arguments.length; i++) {
					try { parts.push(String(arguments[i])); }
					catch (e) { parts.push('[unprintable]'); }
				}
				logs.push(level + ': ' + parts.join(' ').slice(0, 500));
			};
		}
		var stub = { log: push('log'), info: push('info'),
			warn: push('warn'), error: push('error') };
		try {
			Object.defineProperty(stub, 'constructor', {
				value: undefined, writable: false, configurable: false,
			});
			Object.freeze(stub);
		} catch (e) {}
		return stub;
	}
	function shadowValues() {
		function blocked() { throw new Error(NETWORK_ERROR); }
		try {
			Object.defineProperty(blocked, 'constructor', {
				value: undefined, writable: false, configurable: false,
			});
			Object.freeze(blocked);
		} catch (e) {}
		var byName = {
			fetch: blocked, XMLHttpRequest: blocked, WebSocket: blocked,
			importScripts: blocked, Worker: blocked,
			BroadcastChannel: blocked, EventSource: blocked,
		};
		return SHADOW_NAMES.map(function (name) {
			return Object.prototype.hasOwnProperty.call(byName, name)
				? byName[name] : undefined;
		});
	}
	function shadowObject() {
		var vals = shadowValues(), obj = Object.create(null);
		SHADOW_NAMES.forEach(function (name, i) { obj[name] = vals[i]; });
		return Object.freeze(obj);
	}
	function summarizeRun(out, sandbox, logs, timedOut, error) {
		var results = (out && out.results) || [];
		var asyncErrors = (out && out.asyncErrors) || [];
		var ok = !error && !timedOut && !asyncErrors.length &&
			results.length > 0 &&
			results.every(function (r) { return r.pass; });
		var firstErr = error || null;
		results.forEach(function (r) {
			if (!firstErr && !r.pass) {
				firstErr = r.name + ': ' + (r.error || 'failed');
			}
		});
		if (!firstErr && asyncErrors.length) {
			firstErr = 'unhandled async error: ' + asyncErrors[0];
		}
		var marker = sandboxMarker(sandbox);
		return {
			ok: ok, sandbox: sandbox,
			sandboxVerified: marker.sandboxVerified,
			sandboxSecurityBoundary: marker.sandboxSecurityBoundary,
			sandboxWarning: marker.sandboxWarning,
			results: results, logs: logs,
			timedOut: !!timedOut, asyncErrors: asyncErrors,
			testCount: (out && out.testCount) || results.length,
			assertionCount: (out && out.assertionCount) || 0,
			passed: results.filter(function (r) { return r.pass; }).length,
			error: ok ? null : (firstErr || 'test failure'),
		};
	}
	function runFunctionFallback(files, testPaths, timeoutMs) {
		timeoutMs = clampFinite(timeoutMs, 10, 10000, DEFAULT_TIMEOUT_MS);
		var logs = [];
		var token = harnessToken();
		var T = '__h' + token + '_';
		var run;
		var unhandled = [];
		var onUnhandled = null;
		try {
			if (typeof global.addEventListener === 'function') {
				onUnhandled = function (ev) {
					unhandled.push(String(
						(ev && ev.reason && ev.reason.message) ||
						(ev && ev.reason) || 'unhandled rejection'));
					if (ev && ev.preventDefault) ev.preventDefault();
				};
				global.addEventListener('unhandledrejection', onUnhandled);
			} else if (global.process &&
				typeof global.process.on === 'function') {
				onUnhandled = function (reason) {
					unhandled.push(String(
						(reason && reason.message) || reason));
				};
				global.process.on('unhandledRejection', onUnhandled);
			}
		} catch (e) { onUnhandled = null; }
		function cleanup() {
			try {
				if (onUnhandled &&
					typeof global.removeEventListener === 'function') {
					global.removeEventListener(
						'unhandledrejection', onUnhandled);
				} else if (onUnhandled && global.process &&
					global.process.removeListener) {
					global.process.removeListener(
						'unhandledRejection', onUnhandled);
				}
			} catch (e) {}
		}
		try {
			var fn = new Function(
				T + 'files,' + T + 'testPaths,console,' + T + 'shadow',
				harnessBody(token));
			run = Promise.resolve(fn(files, testPaths,
				consoleStub(logs), shadowObject()));
		} catch (e) {
			cleanup();
			return Promise.resolve(summarizeRun(null,
				'function-fallback', logs, false,
				String((e && e.message) || e)));
		}
		return new Promise(function (resolve) {
			var settled = false;
			var timer = setTimeout(function () {
				if (settled) return;
				settled = true;
				cleanup();
				resolve(summarizeRun(null, 'function-fallback', logs,
					true, 'timeout after ' + timeoutMs + 'ms'));
			}, timeoutMs);
			function done(out, error) {
				if (settled) return;
				setTimeout(function () {
					if (settled) return;
					settled = true;
					clearTimeout(timer);
					cleanup();
					if (unhandled.length && out) {
						out.asyncErrors = (out.asyncErrors || [])
							.concat(unhandled);
					} else if (unhandled.length && !error) {
						error = 'unhandled async error: ' + unhandled[0];
					}
					resolve(summarizeRun(out, 'function-fallback',
						logs, false, error));
				}, 0);
			}
			run.then(function (out) { done(out, null); },
				function (e) {
					done(null, String((e && e.message) || e));
				});
		});
	}
	var WORKER_BOOTSTRAP = [
		'(function(){',
		'var origPost=self.postMessage.bind(self);',
		'var origAdd=self.addEventListener?self.addEventListener.bind(self):null;',
		'var blocked=function(){throw new Error(' +
			JSON.stringify(NETWORK_ERROR) + ');};',
		'var BlockedCtor=function(){throw new Error(' +
			JSON.stringify(NETWORK_ERROR) + ');};',
		'function lock(obj,name,value){try{' +
			'Object.defineProperty(obj,name,{value:value,' +
			'writable:false,configurable:false});}' +
			'catch(e){try{obj[name]=value;}catch(e2){}}}',
		'var asyncErrors=[];',
		'if(origAdd){origAdd("unhandledrejection",function(ev){' +
			'asyncErrors.push(String((ev.reason&&ev.reason.message)||ev.reason));' +
			'if(ev.preventDefault)ev.preventDefault();});}',
		'lock(self,"fetch",blocked);',
		'lock(self,"XMLHttpRequest",BlockedCtor);',
		'lock(self,"WebSocket",BlockedCtor);',
		'lock(self,"importScripts",blocked);',
		'lock(self,"Worker",BlockedCtor);',
		'lock(self,"indexedDB",undefined);',
		'lock(self,"caches",undefined);',
		'lock(self,"BroadcastChannel",BlockedCtor);',
		'lock(self,"EventSource",BlockedCtor);',
		'try{lock(self.navigator,"sendBeacon",blocked);}catch(e){}',
		'lock(self,"postMessage",blocked);',
		'lock(self,"addEventListener",blocked);',
		'lock(self,"removeEventListener",blocked);',
		'lock(self,"close",blocked);',
		'var handler=function(ev){',
		'var d=ev.data||{};var logs=[];var nonce=d.nonce;',
		'var con={log:function(){if(logs.length<50)' +
			'logs.push("log: "+Array.prototype.join.call(arguments," ")' +
			'.slice(0,500));},info:function(){},warn:function(){},' +
			'error:function(){}};',
		'try{Object.defineProperty(con,"constructor",' +
			'{value:undefined,writable:false,configurable:false});' +
			'Object.freeze(con);}catch(e){}',
		'var names=' + JSON.stringify(SHADOW_NAMES) + ';',
		'var byName={fetch:blocked,XMLHttpRequest:BlockedCtor,' +
			'WebSocket:BlockedCtor,importScripts:blocked,' +
			'Worker:BlockedCtor,BroadcastChannel:BlockedCtor,' +
			'EventSource:BlockedCtor};',
		'var shadow={};names.forEach(function(n){shadow[n]=' +
			'Object.prototype.hasOwnProperty.call(byName,n)?byName[n]:undefined;});',
		'Promise.resolve().then(function(){',
		'var fn=new Function(d.paramNames.join(","),d.body);',
		'return fn(d.files,d.testPaths,con,shadow);',
		'}).then(function(out){',
		'out=out||{};out.asyncErrors=(out.asyncErrors||[]).concat(asyncErrors);',
		'origPost({nonce:nonce,out:out,logs:logs,error:null});',
		'},function(e){',
		'origPost({nonce:nonce,out:null,logs:logs,' +
			'error:String((e&&e.message)||e)});',
		'});};',
		/* Register via captured addEventListener BEFORE locking:
		 * defining onmessage as a data property shadows the IDL
		 * event handler and message dispatch never calls it
		 * (real-browser bug, 2026-12-26). Then lock onmessage
		 * itself so candidate code cannot replace the handler. */
		'if(origAdd){origAdd("message",handler);}',
		'lock(self,"onmessage",blocked);',
		'})();',
	].join('\n');
	function workerAvailable() {
		return typeof Worker !== 'undefined' &&
			typeof Blob !== 'undefined' &&
			typeof URL !== 'undefined' && !!URL.createObjectURL;
	}
	function runWorker(files, testPaths, timeoutMs) {
		timeoutMs = clampFinite(timeoutMs, 10, 10000, DEFAULT_TIMEOUT_MS);
		return new Promise(function (resolve) {
			var url = null, worker = null, settled = false;
			var nonce = harnessToken() + harnessToken();
			function finish(out) {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				try { if (worker) worker.terminate(); } catch (e) {}
				try { if (url) URL.revokeObjectURL(url); } catch (e) {}
				resolve(out);
			}
			var timer = setTimeout(function () {
				finish(summarizeRun(null, 'worker', [], true,
					'timeout after ' + timeoutMs + 'ms'));
			}, timeoutMs);
			try {
				url = URL.createObjectURL(new Blob([WORKER_BOOTSTRAP],
					{ type: 'text/javascript' }));
				worker = new Worker(url);
			} catch (e) {
				var loadErr = summarizeRun(null, 'worker', [], false,
					String((e && e.message) || e));
				loadErr.workerLoadError = true;
				finish(loadErr);
				return;
			}
			worker.onmessage = function (ev) {
				var d = ev.data || {};
				if (d.nonce !== nonce) return;
				finish(summarizeRun(d.out, 'worker', d.logs || [],
					false, d.error || null));
			};
			worker.onerror = function (ev) {
				var err = summarizeRun(null, 'worker', [], false,
					String((ev && ev.message) || 'worker error'));
				err.workerLoadError = true;
				finish(err);
			};
			try {
				var token = harnessToken();
				var T = '__h' + token + '_';
				worker.postMessage({
					nonce: nonce,
					paramNames: [T + 'files', T + 'testPaths',
						'console', T + 'shadow'],
					body: harnessBody(token),
					files: files, testPaths: testPaths,
				});
			} catch (e) {
				var postErr = summarizeRun(null, 'worker', [], false,
					String((e && e.message) || e));
				postErr.workerLoadError = true;
				finish(postErr);
			}
		});
	}
	function runRepoSandbox(files, testPaths, timeoutMs, sandboxPref) {
		var pref = sandboxPref == null ? 'auto' : sandboxPref;
		if (pref !== 'auto' && pref !== 'worker' &&
			pref !== 'function-fallback') {
			var bad = summarizeRun(null, 'none', [], false,
				'invalid sandbox preference: ' + String(pref));
			bad.sandboxWarning = 'invalid sandbox preference: ' +
				String(pref);
			return Promise.resolve(bad);
		}
		timeoutMs = clampFinite(timeoutMs, 10, 10000, DEFAULT_TIMEOUT_MS);
		if (pref === 'function-fallback' ||
			(pref === 'auto' && !workerAvailable())) {
			return runFunctionFallback(files, testPaths, timeoutMs);
		}
		if (pref === 'worker' && !workerAvailable()) {
			return Promise.resolve(summarizeRun(null, 'worker', [],
				false, 'Worker unavailable in this environment'));
		}
		return runWorker(files, testPaths, timeoutMs).then(function (out) {
			if (out.workerLoadError && pref === 'auto') {
				return runFunctionFallback(files, testPaths, timeoutMs)
					.then(function (fb) {
						fb.workerLoadError = out.error;
						return fb;
					});
			}
			return out;
		});
	}

	/* ============================================ repo coding loop */
	function copyFiles(files) {
		var out = {};
		Object.keys(files || {}).forEach(function (p) {
			setOwn(out, p, files[p]);
		});
		return out;
	}
	function repoHash(files) {
		/* Streaming bounded hash: no giant joined string. */
		var h = 0x811c9dc5;
		var paths = Object.keys(files).sort();
		for (var i = 0; i < paths.length; i++) {
			var content = String(files[paths[i]]);
			var text = paths[i] + '\0' + content.length + '\0' +
				fnvHex(content) + '\0' + content;
			var limit = Math.min(text.length, 262144);
			for (var j = 0; j < limit; j++) {
				h ^= text.charCodeAt(j);
				h = Math.imul(h, 0x01000193) >>> 0;
			}
		}
		return ('0000000' + h.toString(16)).slice(-8);
	}
	function isTestPath(p) {
		return /(^|\/)(test|tests|__tests__)\//.test(p) ||
			/\.(test|spec)\.(js|mjs|cjs)$/.test(p);
	}
	function formatFailing(run) {
		if (!run) return '';
		var lines = (run.results || []).filter(function (r) {
			return !r.pass;
		}).map(function (r) {
			return 'FAIL ' + r.name + ': ' + (r.error || 'failed');
		});
		if (run.timedOut) lines.push('TIMEOUT: ' + run.error);
		else if (!lines.length && run.error) lines.push(run.error);
		return lines.join('\n');
	}
	/**
	 * runRepoRepair({repo:{files}|files, task:{description,
	 * testFiles, editableFiles}|testFiles, timeoutMs, totalMs,
	 * maxRepairs, maxIterations, sandbox, onVerifiedTrace, brain})
	 * Test files are JS using virtual require + test/it/describe/
	 * assert/expect helpers. Only an all-tests-pass candidate is
	 * returned as proposedPatch; otherwise the ORIGINAL files come
	 * back with label 'unverified', proposedPatch null, and the
	 * failing output. Verified traces go to onVerifiedTrace (and
	 * to the skills trainVerified hook when a brain is supplied).
	 */
	function runRepoRepair(opts) {
		opts = opts || {};
		var started = nowMs();
		var task = opts.task || {};
		var problem = String(opts.problem || task.description ||
			task.problem || opts.description || '');
		var inputFiles = (opts.repo && opts.repo.files) || opts.files ||
			task.files || {};
		var originalFiles = {};
		Object.keys(inputFiles).forEach(function (p) {
			setOwn(originalFiles, p, String(inputFiles[p]));
		});
		var timeoutMs = clampFinite(opts.timeoutMs, 10, 10000,
			DEFAULT_TIMEOUT_MS);
		var totalMs = clampFinite(
			opts.totalMs != null ? opts.totalMs : opts.totalTimeoutMs,
			timeoutMs, 120000, DEFAULT_TOTAL_MS);
		var maxRepairs = Math.floor(clampFinite(
			opts.maxRepairs != null ? opts.maxRepairs : task.maxRepairs,
			0, MAX_REPAIRS_CAP, DEFAULT_MAX_REPAIRS));
		var maxIterations = Math.floor(clampFinite(
			opts.maxIterations, 1, MAX_ITERATIONS_CAP,
			DEFAULT_MAX_ITERATIONS));
		function finish(fields) {
			fields.durationMs = roundTo(nowMs() - started, 3);
			fields.label = fields.verified ? 'verified' : 'unverified';
			fields.verificationLabel = fields.verified &&
				fields.sandbox === 'function-fallback'
				? 'verified (unverified-sandbox)' : fields.label;
			var marker = sandboxMarker(fields.sandbox || 'none');
			fields.sandboxVerified = marker.sandboxVerified;
			fields.sandboxSecurityBoundary =
				marker.sandboxSecurityBoundary;
			if (fields.sandboxWarning == null) {
				fields.sandboxWarning = marker.sandboxWarning;
			}
			fields.mechanism = 'repo-coding-loop';
			return fields;
		}
		function unverifiedEarly(error) {
			return Promise.resolve(finish({
				verified: false, files: copyFiles(originalFiles),
				repo: { files: copyFiles(originalFiles) },
				proposedPatch: null, patch: null, diff: '',
				filesChanged: [], repairs: [], attempts: 0,
				repairsTried: 0, iterations: 0, sandbox: 'none',
				results: [], logs: [], timedOut: false,
				error: error, failingOutput: error,
			}));
		}
		/* Caps and path safety (security/resource guards only). */
		var paths = Object.keys(originalFiles);
		if (!paths.length) return unverifiedEarly('empty virtual repo');
		if (paths.length > FILE_COUNT_CAP) {
			return unverifiedEarly('repo exceeds file count cap ' +
				FILE_COUNT_CAP);
		}
		var totalBytes = 0;
		for (var pi = 0; pi < paths.length; pi++) {
			var p = paths[pi];
			if (!p || p.charAt(0) === '/' || p.indexOf('..') !== -1 ||
				/[\u0000-\u001f\u007f]/.test(p)) {
				return unverifiedEarly('unsafe repo path: ' + p);
			}
			var bytes = byteLength(originalFiles[p]);
			if (bytes > FILE_BYTES_CAP) {
				return unverifiedEarly('file ' + p +
					' exceeds size cap ' + FILE_BYTES_CAP + ' bytes');
			}
			totalBytes += bytes;
		}
		if (totalBytes > REPO_BYTES_CAP) {
			return unverifiedEarly('repo exceeds total size cap ' +
				REPO_BYTES_CAP + ' bytes');
		}
		/* Test-file spec: paths in the repo, {path, content}
		 * entries merged into the execution copy only, or inferred
		 * test paths. */
		var testSpec = opts.testFiles || task.testFiles || opts.tests ||
			task.tests || null;
		var execFiles = copyFiles(originalFiles);
		var testPaths = [];
		var testCollision = null;
		function addTestContent(tp, content) {
			var text = String(content);
			var exists = Object.prototype.hasOwnProperty.call(
				originalFiles, tp);
			if (exists && originalFiles[tp] !== text) {
				testCollision = 'testFiles entry collides with ' +
					'existing path: ' + tp;
				return;
			}
			if (!exists && !isTestPath(tp)) {
				testCollision = 'testFiles content path is not a ' +
					'test path: ' + tp;
				return;
			}
			setOwn(execFiles, tp, text);
		}
		if (Array.isArray(testSpec)) {
			for (var ti = 0; ti < testSpec.length; ti++) {
				var entry = testSpec[ti];
				if (typeof entry === 'string') {
					testPaths.push(entry);
				} else if (entry && entry.path) {
					testPaths.push(entry.path);
					if (entry.content != null || entry.code != null) {
						addTestContent(entry.path,
							entry.content != null
								? entry.content : entry.code);
					}
				}
			}
		} else if (testSpec && typeof testSpec === 'object') {
			Object.keys(testSpec).forEach(function (tp) {
				testPaths.push(tp);
				addTestContent(tp, testSpec[tp]);
			});
		}
		if (testCollision) return unverifiedEarly(testCollision);
		if (opts.sandbox != null && opts.sandbox !== 'auto' &&
			opts.sandbox !== 'worker' &&
			opts.sandbox !== 'function-fallback') {
			var badPref = unverifiedEarly(
				'invalid sandbox preference: ' + String(opts.sandbox));
			return badPref.then(function (out) {
				out.sandboxWarning = out.error;
				return out;
			});
		}
		if (!testPaths.length) {
			testPaths = paths.filter(isTestPath).sort();
		}
		if (!testPaths.length) {
			return unverifiedEarly(
				'no test files supplied or found; cannot verify');
		}
		if (testPaths.length > TEST_FILE_COUNT_CAP) {
			return unverifiedEarly('test file count exceeds cap ' +
				TEST_FILE_COUNT_CAP);
		}
		for (var tj = 0; tj < testPaths.length; tj++) {
			if (!Object.prototype.hasOwnProperty.call(
				execFiles, testPaths[tj])) {
				return unverifiedEarly('test file not in repo: ' +
					testPaths[tj]);
			}
			if (byteLength(execFiles[testPaths[tj]]) > FILE_BYTES_CAP) {
				return unverifiedEarly('test file ' + testPaths[tj] +
					' exceeds size cap ' + FILE_BYTES_CAP + ' bytes');
			}
		}
		var editableSpec = opts.editableFiles || task.editableFiles ||
			null;
		var editable = Array.isArray(editableSpec)
			? editableSpec.filter(function (ep) {
				return Object.prototype.hasOwnProperty.call(
						originalFiles, ep) &&
					testPaths.indexOf(ep) === -1 && !isTestPath(ep);
			})
			: paths.filter(function (ep) {
				return testPaths.indexOf(ep) === -1 && !isTestPath(ep) &&
					/\.(js|mjs|cjs)$/.test(ep);
			}).sort();
		var attempts = 0;
		var repairsTried = 0;
		var mutationSource = null;
		var tried = {};
		function attempt(candidateExecFiles) {
			attempts++;
			tried[repoHash(candidateExecFiles)] = true;
			return runRepoSandbox(candidateExecFiles, testPaths,
				timeoutMs, opts.sandbox);
		}
		function success(candidateFiles, repairs, run, iterations) {
			var diffInfo = generateRepoDiff(originalFiles,
				candidateFiles);
			var out = finish({
				verified: true, files: copyFiles(candidateFiles),
				repo: { files: copyFiles(candidateFiles) },
				proposedPatch: diffInfo.diff, patch: diffInfo.diff,
				diff: diffInfo.diff,
				filesChanged: diffInfo.filesChanged,
				repairs: repairs.map(function (r) {
					return r.path + ': ' + r.repair;
				}),
				repairDetails: repairs,
				attempts: attempts, repairsTried: repairsTried,
				iterations: iterations, sandbox: run.sandbox,
				sandboxWarning: run.sandboxWarning || null,
				results: run.results, logs: run.logs,
				timedOut: false, error: null, failingOutput: '',
				testCount: run.testCount,
				assertionCount: run.assertionCount,
				mutationSource: mutationSource,
				editableFiles: editable, testFiles: testPaths,
			});
			var trace = {
				kind: 'repo-repair-verified', problem: problem,
				repairs: out.repairs, diff: out.diff,
				filesChanged: out.filesChanged,
				testsPassed: run.passed, testCount: run.testCount,
				sandbox: run.sandbox,
				repoHash: repoHash(candidateFiles),
			};
			out.trace = trace;
			var cb = opts.onVerifiedTrace || opts.onTrace ||
				opts.traceCallback;
			if (typeof cb === 'function') {
				try { cb(trace); out.traceEmitted = true; }
				catch (e) {
					out.traceEmitted = false;
					out.traceError = String((e && e.message) || e);
				}
			}
			var skills = global.StanPressAISkills;
			if (opts.brain && skills && skills.trainVerified) {
				try {
					out.trained = skills.trainVerified(opts.brain,
						problem || 'repo repair',
						out.diff || '(already verified)');
				} catch (e) { out.trained = null; }
			}
			return out;
		}
		return attempt(execFiles).then(function (first) {
			if (first.ok) return success(originalFiles, [], first, 0);
			var preferExportFirst =
				/is not a function|not exported|Cannot read propert/.test(
					String(first.error || '') + formatFailing(first));
			var best = [{ files: copyFiles(originalFiles), repairs: [],
				passed: first.passed }];
			var bestPassed = first.passed;
			var iterationsUsed = 0;
			var deadlineHit = false;
			function round(iteration) {
				if (iteration > maxIterations ||
					repairsTried >= maxRepairs) {
					return Promise.resolve(null);
				}
				iterationsUsed = iteration;
				var frontier = [];
				var frontierCap = Math.max(0, Math.min(256,
					maxRepairs - repairsTried));
				best.slice(0, 3).forEach(function (parent) {
					editable.forEach(function (ep) {
						if (frontier.length >= frontierCap) return;
						var generated = mutationsForFile(
							parent.files[ep], preferExportFirst,
							frontierCap - frontier.length);
						mutationSource = generated.source;
						generated.mutations.forEach(function (mut) {
							if (frontier.length >= frontierCap ||
								byteLength(mut.code) > FILE_BYTES_CAP) {
								return;
							}
							var candFiles = copyFiles(parent.files);
							setOwn(candFiles, ep, mut.code);
							var candExec = copyFiles(execFiles);
							Object.keys(candFiles).forEach(function (cp) {
								if (testPaths.indexOf(cp) === -1) {
									setOwn(candExec, cp, candFiles[cp]);
								}
							});
							if (tried[repoHash(candExec)]) return;
							frontier.push({
								files: candFiles, exec: candExec,
								repairs: parent.repairs.concat([{
									path: ep, repair: mut.repair,
									kind: mut.kind,
								}]),
							});
						});
					});
				});
				if (!frontier.length) return Promise.resolve(null);
				var scored = [];
				var chain = Promise.resolve(null);
				frontier.forEach(function (cand) {
					chain = chain.then(function (won) {
						if (won || repairsTried >= maxRepairs) return won;
						if (nowMs() - started > totalMs) {
							deadlineHit = true;
							return won;
						}
						repairsTried++;
						return attempt(cand.exec).then(function (run) {
							if (run.ok) {
								return success(cand.files,
									cand.repairs, run, iteration);
							}
							if (run.passed > bestPassed) {
								bestPassed = run.passed;
							}
							scored.push({ files: cand.files,
								repairs: cand.repairs,
								passed: run.passed });
							return null;
						});
					});
				});
				return chain.then(function (won) {
					if (won) return won;
					if (!scored.length || deadlineHit) return null;
					scored.sort(function (a, b) {
						return b.passed - a.passed ||
							a.repairs.length - b.repairs.length;
					});
					var improved = scored[0].passed > best[0].passed;
					best = scored.slice(0, 3);
					if (repairsTried < maxRepairs &&
						(improved || iteration < 2)) {
						return round(iteration + 1);
					}
					return null;
				});
			}
			return round(1).then(function (won) {
				if (won) return won;
				return finish({
					verified: false,
					files: copyFiles(originalFiles),
					repo: { files: copyFiles(originalFiles) },
					proposedPatch: null, patch: null, diff: '',
					filesChanged: [], repairs: [],
					attempts: attempts, repairsTried: repairsTried,
					iterations: iterationsUsed, sandbox: first.sandbox,
					results: first.results, logs: first.logs,
					timedOut: !!first.timedOut,
					deadlineHit: deadlineHit,
					bestPassed: bestPassed,
					testCount: first.testCount,
					mutationSource: mutationSource,
					editableFiles: editable, testFiles: testPaths,
					error: first.error || 'tests failed',
					failingOutput: formatFailing(first),
				});
			});
		});
	}

	/* ============================================ table encoder */
	function parseDelimitedLine(line, delim) {
		var cells = [], cur = '', inQuotes = false;
		for (var i = 0; i < line.length; i++) {
			var ch = line[i];
			if (inQuotes) {
				if (ch === '"') {
					if (line[i + 1] === '"') { cur += '"'; i++; }
					else inQuotes = false;
				} else cur += ch;
			} else if (ch === '"') inQuotes = true;
			else if (ch === delim) { cells.push(cur); cur = ''; }
			else cur += ch;
		}
		cells.push(cur);
		return cells.map(function (c) { return c.trim(); });
	}
	function parseTypedCell(raw) {
		if (raw == null) return null;
		if (typeof raw === 'number') return isFinite(raw) ? raw : null;
		if (typeof raw === 'boolean') return raw;
		var s = String(raw).trim();
		if (s === '' || s === '-' || /^n\/?a$/i.test(s)) return null;
		if (/^(true|false)$/i.test(s)) return /^true$/i.test(s);
		var negParen = /^\((.*)\)$/.test(s);
		var cleaned = s.replace(/^\((.*)\)$/, '$1')
			.replace(/[$€£¥]/g, '').replace(/,/g, '')
			.replace(/%$/, '').trim();
		if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(cleaned)) {
			var n = parseFloat(cleaned);
			if (!isFinite(n)) return null;
			return negParen ? -n : n;
		}
		return s;
	}
	function tableFromGrid(grid, opts, provenance) {
		opts = opts || {};
		var truncated = Array.isArray(grid) && grid.length > 1000;
		var rowsRaw = (Array.isArray(grid) ? grid.slice(0, 1000) : [])
			.filter(function (r) {
			return Array.isArray(r) && r.some(function (c) {
				return String(c == null ? '' : c).trim() !== '';
			});
		}).map(function (r) {
			if (r.length > 100) truncated = true;
			return r.slice(0, 100).map(function (c) {
				var text = c == null ? '' : String(c).trim();
				if (text.length > 1000) truncated = true;
				return text.slice(0, 1000);
			});
		});
		if (!rowsRaw.length) {
			return { kind: 'table', headers: [], rows: [], records: [],
				columns: [], checks: [], confidence: 0,
				provenance: provenance, error: 'no table rows found' };
		}
		var width = Math.max.apply(null, rowsRaw.map(function (r) {
			return r.length;
		}));
		var ragged = rowsRaw.some(function (r) {
			return r.length !== width;
		});
		var paddedCells = 0;
		rowsRaw = rowsRaw.map(function (r) {
			while (r.length < width) { r.push(''); paddedCells++; }
			return r;
		});
		var firstNumeric = rowsRaw[0].filter(function (c) {
			return typeof parseTypedCell(c) === 'number';
		}).length;
		var secondNumeric = rowsRaw.length > 1
			? rowsRaw[1].filter(function (c) {
				return typeof parseTypedCell(c) === 'number';
			}).length : 0;
		var hasHeader = opts.header === true ||
			(opts.header !== false && rowsRaw.length > 1 &&
				firstNumeric < width / 2 &&
				(secondNumeric > 0 || firstNumeric === 0));
		var headers = hasHeader ? rowsRaw[0].map(function (h, i) {
			return h || ('column' + (i + 1));
		}) : rowsRaw[0].map(function (h, i) {
			return 'column' + (i + 1);
		});
		var dataRaw = hasHeader ? rowsRaw.slice(1) : rowsRaw;
		var totalRowIndex = -1;
		dataRaw.forEach(function (r, i) {
			if (/^(grand\s+)?(total|sum)\b/i.test(r[0] || '')) {
				totalRowIndex = i;
			}
		});
		var rows = dataRaw.map(function (r) {
			return r.map(parseTypedCell);
		});
		var duplicateHeaders = headers.filter(function (h, i) {
			return headers.indexOf(h) !== i;
		});
		var records = rows.map(function (r) {
			var rec = {};
			headers.forEach(function (h, i) { setOwn(rec, h, r[i]); });
			return rec;
		});
		var calc = opts.calc || opts.calculator || null;
		var checks = [];
		var columns = headers.map(function (h, ci) {
			var values = rows.filter(function (r, ri) {
				return ri !== totalRowIndex;
			}).map(function (r) { return r[ci]; });
			var nums = values.filter(isNum);
			var type = nums.length === values.filter(function (v) {
				return v != null;
			}).length && nums.length ? 'number'
				: (nums.length ? 'mixed' : 'string');
			var col = {
				name: h, index: ci, type: type,
				numericCount: nums.length, values: values,
			};
			if (nums.length) {
				col.sum = roundTo(nums.reduce(function (a, b) {
					return a + b;
				}, 0), 9);
				col.avg = roundTo(col.sum / nums.length, 9);
				col.min = Math.min.apply(null, nums);
				col.max = Math.max.apply(null, nums);
				numericChecks(nums, calc, h).forEach(function (chk) {
					chk.column = h;
					var expected = null;
					if (chk.kind === 'sum' && opts.expectedSums &&
						typeof opts.expectedSums[h] === 'number') {
						expected = opts.expectedSums[h];
					}
					if (chk.kind === 'avg' && opts.expectedAverages &&
						typeof opts.expectedAverages[h] === 'number') {
						expected = opts.expectedAverages[h];
					}
					if (chk.kind === 'sum' && totalRowIndex >= 0 &&
						typeof rows[totalRowIndex][ci] === 'number') {
						expected = rows[totalRowIndex][ci];
						chk.source = 'total-row';
					}
					if (expected != null) {
						chk.expected = expected;
						var arithmeticOk = Math.abs(
							chk.computed - expected) <=
							1e-6 * Math.max(1, Math.abs(expected));
						chk.pass = calc
							? (chk.pass === true && arithmeticOk)
							: arithmeticOk;
					}
					checks.push(chk);
				});
			}
			return col;
		});
		return {
			kind: 'table', headers: headers, rows: rows,
			records: records, columns: columns, checks: checks,
			rowCount: rows.length, columnCount: width,
			hasHeader: hasHeader, totalRowIndex: totalRowIndex,
			ragged: ragged, paddedCells: paddedCells,
			duplicateHeaders: duplicateHeaders,
			truncated: truncated,
			confidence: !rows.length ? 0
				: (ragged || truncated || duplicateHeaders.length
					? 0.7 : 0.95),
			provenance: provenance,
		};
	}
	/**
	 * extractTable(input, {calc, expectedSums, expectedAverages,
	 * header}) — input: CSV/TSV/semicolon/pipe/markdown/aligned
	 * text, an HTML <table> string, an array of row arrays, or
	 * {rows|grid}. Extracted numeric columns are sum/avg-checked,
	 * through the injected calculator when one is provided.
	 */
	function extractTable(input, opts) {
		opts = opts || {};
		if (Array.isArray(input)) {
			return tableFromGrid(input, opts,
				{ source: 'grid-array' });
		}
		if (input && typeof input === 'object' &&
			(Array.isArray(input.rows) || Array.isArray(input.grid))) {
			return tableFromGrid(input.rows || input.grid, opts,
				{ source: 'grid-object' });
		}
		var text = String(input == null ? '' : input).slice(0, 1048576);
		if (/<table[\s>]/i.test(text)) {
			var grid = [];
			var trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi, tr;
			while ((tr = trRe.exec(text)) !== null) {
				var cells = [];
				var tdRe = /<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi, td;
				while ((td = tdRe.exec(tr[1])) !== null) {
					cells.push(stripTags(td[1]));
				}
				if (cells.length) grid.push(cells);
			}
			return tableFromGrid(grid, opts, { source: 'html-table' });
		}
		var lines = text.split(/\r?\n/).filter(function (l) {
			return l.trim() !== '';
		});
		if (!lines.length) {
			return tableFromGrid([], opts, { source: 'text-empty' });
		}
		/* Markdown separator row. */
		var isMarkdown = lines.some(function (l) {
			return /^\s*\|?[\s:|-]+\|?\s*$/.test(l) &&
				l.indexOf('-') !== -1 && l.indexOf('|') !== -1;
		});
		if (isMarkdown) {
			lines = lines.filter(function (l) {
				return !(/^\s*\|?[\s:|-]+\|?\s*$/.test(l) &&
					l.indexOf('-') !== -1);
			});
		}
		var delims = ['\t', ',', ';', '|'];
		var best = null;
		delims.forEach(function (d) {
			var counts = lines.map(function (l) {
				return parseDelimitedLine(l, d).length;
			});
			var multi = counts.filter(function (c) { return c > 1; })
				.length;
			var score = multi * 10 +
				(counts.length ? Math.min.apply(null, counts) : 0);
			if (multi && (!best || score > best.score)) {
				best = { delim: d, score: score };
			}
		});
		if (best) {
			var grid2 = lines.map(function (l) {
				var cells = parseDelimitedLine(l, best.delim);
				if (best.delim === '|') {
					if (cells[0] === '') cells.shift();
					if (cells[cells.length - 1] === '') cells.pop();
				}
				return cells;
			});
			return tableFromGrid(grid2, opts, {
				source: isMarkdown ? 'markdown-table' : 'delimited-text',
				delimiter: best.delim === '\t' ? 'tab' : best.delim,
			});
		}
		/* Aligned columns: split on runs of 2+ spaces. */
		var aligned = lines.map(function (l) {
			return l.trim().split(/\s{2,}|\t/).map(function (c) {
				return c.trim();
			});
		});
		if (aligned.some(function (r) { return r.length > 1; })) {
			return tableFromGrid(aligned, opts,
				{ source: 'aligned-text' });
		}
		return tableFromGrid(lines.map(function (l) { return [l.trim()]; }),
			opts, { source: 'single-column-text' });
	}
	function stripTags(html) {
		return String(html == null ? '' : html)
			.replace(/<br\s*\/?>/gi, ' ')
			.replace(/<[^>]+>/g, ' ')
			.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
			.replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
			.replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
			.replace(/\s+/g, ' ').trim();
	}

	/* ============================================ chart encoder */
	function chartFromSeries(values, labels, opts, provenance) {
		var truncated = values.length > 10000;
		var capped = values.slice(0, 10000);
		var nums = capped.map(function (v) {
			return typeof v === 'object' && v !== null ? v.value : v;
		}).map(Number);
		var finite = nums.filter(isNum);
		var invalidCount = nums.length - finite.length;
		var points = nums.map(function (v, i) {
			return {
				label: (labels && labels[i] != null
					? String(labels[i])
					: (capped[i] && capped[i].label != null
						? String(capped[i].label) : String(i + 1)))
					.slice(0, 256),
				value: isFinite(v) ? v : null,
				confidence: isFinite(v) ? 0.99 : 0,
			};
		});
		var calc = opts.calc || opts.calculator || null;
		return {
			kind: 'chart', chartType: 'series', points: points,
			bars: points,
			values: points.map(function (pt) { return pt.value; }),
			labels: points.map(function (p) { return p.label; }),
			maxValue: finite.length ? Math.max.apply(null, finite)
				: null,
			minValue: finite.length ? Math.min.apply(null, finite)
				: null,
			invalidCount: invalidCount, truncated: truncated,
			error: !nums.length ? 'no chart values'
				: (!finite.length ? 'no finite chart values' : null),
			scaleKnown: finite.length > 0,
			confidence: !nums.length ? 0
				: roundTo(0.99 * finite.length / nums.length *
					(truncated ? 0.9 : 1), 4),
			checks: numericChecks(finite, calc, 'chart-values'),
			provenance: provenance,
		};
	}
	function chartFromPixels(image, opts) {
		opts = opts || {};
		var width = image.width, height = image.height;
		var data = image.data;
		if (!Number.isInteger(width) || !Number.isInteger(height) ||
			width <= 0 || height <= 0 || !data ||
			typeof data.length !== 'number' ||
			data.length < width * height * 4) {
			throw new Error('chart pixel input needs ImageData-like ' +
				'{width, height, data} RGBA');
		}
		if (width * height > PIXEL_CAP) {
			throw new Error('chart pixel input exceeds pixel cap ' +
				PIXEL_CAP);
		}
		var plot = opts.plotArea || {};
		var x0 = Math.floor(clampFinite(plot.x0, 0, width - 1, 0));
		var y0 = Math.floor(clampFinite(plot.y0, 0, height - 1, 0));
		var x1 = Math.floor(clampFinite(plot.x1, x0 + 1, width, width));
		var y1 = Math.floor(clampFinite(plot.y1, y0 + 1, height,
			height));
		function px(x, y) {
			var i = (y * width + x) * 4;
			return [data[i], data[i + 1], data[i + 2], data[i + 3]];
		}
		/* Background from the plot corners (median-ish average). */
		var corners = [px(x0, y0), px(x1 - 1, y0), px(x0, y1 - 1),
			px(x1 - 1, y1 - 1)];
		var bg = [0, 1, 2].map(function (c) {
			return corners.reduce(function (a, p) {
				return a + p[c];
			}, 0) / corners.length;
		});
		var threshold = clampFinite(opts.threshold, 0, 1000, 60);
		var barColor = Array.isArray(opts.barColor) &&
			opts.barColor.length >= 3 &&
			opts.barColor.slice(0, 3).every(isNum)
			? opts.barColor : null;
		function isForeground(x, y) {
			var p = px(x, y);
			if (p[3] < 10) return false;
			if (barColor) {
				var d = Math.sqrt(
					Math.pow(p[0] - barColor[0], 2) +
					Math.pow(p[1] - barColor[1], 2) +
					Math.pow(p[2] - barColor[2], 2));
				return d <= clampFinite(opts.colorTolerance, 0, 1000, 90);
			}
			var dist = Math.sqrt(
				Math.pow(p[0] - bg[0], 2) +
				Math.pow(p[1] - bg[1], 2) +
				Math.pow(p[2] - bg[2], 2));
			return dist > threshold;
		}
		var plotW = x1 - x0, plotH = y1 - y0;
		/* Exclude axis lines: near-full rows/columns of foreground. */
		var rowFg = [], colFg = new Array(plotW).fill(0);
		for (var y = y0; y < y1; y++) {
			var count = 0;
			for (var x = x0; x < x1; x++) {
				if (isForeground(x, y)) { count++; colFg[x - x0]++; }
			}
			rowFg.push(count);
		}
		/* Only near-edge lines count as axes — a full-height bar
		 * in the plot interior must never be mistaken for one. */
		var axisRows = {};
		rowFg.forEach(function (count, i) {
			if (count > plotW * 0.85 &&
				(i < 3 || i >= plotH - 3)) axisRows[y0 + i] = true;
		});
		var axisCols = {};
		colFg.forEach(function (count, i) {
			if (count > plotH * 0.85 &&
				(i < 3 || i >= plotW - 3)) axisCols[x0 + i] = true;
		});
		var baselineY = y1 - 1;
		while (baselineY > y0 && axisRows[baselineY]) baselineY--;
		var topY = y0;
		while (topY < baselineY && axisRows[topY]) topY++;
		var usableH = Math.max(1, baselineY - topY + 1);
		/* Column heights from the topmost foreground pixel. */
		var heights = [];
		for (var cx = x0; cx < x1; cx++) {
			if (axisCols[cx]) { heights.push(0); continue; }
			var top = -1, filled = 0;
			for (var cy = topY; cy <= baselineY; cy++) {
				if (axisRows[cy]) continue;
				if (isForeground(cx, cy)) {
					if (top === -1) top = cy;
					filled++;
				}
			}
			heights.push(top === -1 ? 0
				: { height: baselineY - top + 1, filled: filled });
		}
		var minHeight = Math.max(2, usableH * 0.02);
		var groups = [], current = null;
		heights.forEach(function (h, i) {
			var hv = typeof h === 'object' ? h.height : 0;
			if (hv >= minHeight) {
				if (!current) {
					current = { start: i, end: i, heights: [],
						filled: 0 };
					groups.push(current);
				}
				current.end = i;
				current.heights.push(hv);
				current.filled += h.filled;
			} else if (current && i - current.end > 1) {
				current = null;
			}
		});
		/* Drop narrow axis remnants when real bars are wider. */
		if (groups.length > 1) {
			var widths = groups.map(function (g) {
				return g.end - g.start + 1;
			}).sort(function (a, b) { return a - b; });
			var medianW = widths[Math.floor(widths.length / 2)];
			groups = groups.filter(function (g) {
				return (g.end - g.start + 1) >=
					Math.max(2, medianW * 0.3);
			});
		}
		var maxValue = [opts.maxValue, opts.yAxisMax, opts.scaleMax]
			.filter(isNum)[0];
		if (maxValue === undefined) maxValue = null;
		var labels = opts.labels || [];
		var bars = groups.map(function (g, i) {
			var sorted = g.heights.slice().sort(function (a, b) {
				return a - b;
			});
			var medianH = sorted[Math.floor(sorted.length / 2)];
			var widthPx = g.end - g.start + 1;
			var fillFraction = clamp(g.filled /
				Math.max(1, widthPx * medianH), 0, 1);
			var fraction = medianH / usableH;
			return {
				label: labels[i] != null ? String(labels[i])
					: String(i + 1),
				value: maxValue != null
					? roundTo(fraction * maxValue, 6)
					: roundTo(fraction, 6),
				heightPx: medianH, widthPx: widthPx,
				fillFraction: roundTo(fillFraction, 4),
				confidence: roundTo(0.55 + 0.4 * fillFraction, 4),
			};
		});
		var calc = opts.calc || opts.calculator || null;
		var confidence = bars.length
			? bars.reduce(function (a, b) {
				return a + b.confidence;
			}, 0) / bars.length : 0;
		if (maxValue == null) confidence *= 0.8;
		return {
			kind: 'chart', chartType: 'bar', bars: bars,
			points: bars,
			values: bars.map(function (b) { return b.value; }),
			labels: bars.map(function (b) { return b.label; }),
			maxValue: maxValue, scaleKnown: maxValue != null,
			valueUnit: maxValue != null ? 'axis-units' : 'normalized',
			confidence: roundTo(confidence, 4),
			checks: numericChecks(
				bars.map(function (b) { return b.value; }),
				calc, 'chart-values'),
			provenance: {
				source: 'bar-chart-pixels', width: width,
				height: height, plotArea: { x0: x0, y0: topY,
					x1: x1, y1: baselineY + 1 },
				axisRowsExcluded: Object.keys(axisRows).length,
				axisColsExcluded: Object.keys(axisCols).length,
				note: maxValue == null
					? 'no axis scale supplied; values are normalized ' +
						'fractions of plot height'
					: 'values scaled by supplied axis maximum',
			},
		};
	}
	/**
	 * extractChart(input, opts) — input: number array,
	 * {values|series|data, labels}, or ImageData-like pixels for a
	 * bar chart (opts.maxValue = axis maximum for absolute values;
	 * without it values are honestly labeled normalized).
	 */
	function extractChart(input, opts) {
		opts = opts || {};
		if (Array.isArray(input)) {
			return chartFromSeries(input, opts.labels, opts,
				{ source: 'data-series' });
		}
		if (input && typeof input === 'object') {
			var series = input.values || input.series || input.data;
			if (Array.isArray(series) &&
				!(input.width && input.data)) {
				return chartFromSeries(series,
					input.labels || opts.labels, opts,
					{ source: 'data-series' });
			}
			if (input.width && input.height && input.data) {
				return chartFromPixels(input, opts);
			}
		}
		throw new Error('extractChart needs a data series or ' +
			'ImageData-like {width, height, data}');
	}

	/* ============================================ OCR-lite */
	/* 5x7 template font, digits + basic uppercase letters. Scope
	 * is honest: clean binary bitmaps in (or near) this font family,
	 * projection segmentation, Hamming template matching. It is
	 * not general OCR and does not claim to read arbitrary fonts,
	 * handwriting, lowercase, or photographed text. */
	var OCR_SCOPE = 'OCR-lite: 5x7 template matching for digits and ' +
		'basic uppercase letters on clean binary bitmaps; not ' +
		'general OCR (no arbitrary fonts, handwriting, or photos)';
	var FONT_5X7 = {
		'0': '01110/10001/10011/10101/11001/10001/01110',
		'1': '00100/01100/00100/00100/00100/00100/01110',
		'2': '01110/10001/00001/00010/00100/01000/11111',
		'3': '11111/00010/00100/00010/00001/10001/01110',
		'4': '00010/00110/01010/10010/11111/00010/00010',
		'5': '11111/10000/11110/00001/00001/10001/01110',
		'6': '00110/01000/10000/11110/10001/10001/01110',
		'7': '11111/00001/00010/00100/01000/01000/01000',
		'8': '01110/10001/10001/01110/10001/10001/01110',
		'9': '01110/10001/10001/01111/00001/00010/01100',
		'A': '01110/10001/10001/11111/10001/10001/10001',
		'B': '11110/10001/10001/11110/10001/10001/11110',
		'C': '01110/10001/10000/10000/10000/10001/01110',
		'D': '11100/10010/10001/10001/10001/10010/11100',
		'E': '11111/10000/10000/11110/10000/10000/11111',
		'F': '11111/10000/10000/11110/10000/10000/10000',
		'G': '01110/10001/10000/10111/10001/10001/01111',
		'H': '10001/10001/10001/11111/10001/10001/10001',
		'I': '01110/00100/00100/00100/00100/00100/01110',
		'J': '00111/00010/00010/00010/00010/10010/01100',
		'K': '10001/10010/10100/11000/10100/10010/10001',
		'L': '10000/10000/10000/10000/10000/10000/11111',
		'M': '10001/11011/10101/10101/10001/10001/10001',
		'N': '10001/11001/10101/10011/10001/10001/10001',
		'O': '01110/10001/10001/10001/10001/10001/01110',
		'P': '11110/10001/10001/11110/10000/10000/10000',
		'Q': '01110/10001/10001/10001/10101/10010/01101',
		'R': '11110/10001/10001/11110/10100/10010/10001',
		'S': '01111/10000/10000/01110/00001/00001/11110',
		'T': '11111/00100/00100/00100/00100/00100/00100',
		'U': '10001/10001/10001/10001/10001/10001/01110',
		'V': '10001/10001/10001/10001/10001/01010/00100',
		'W': '10001/10001/10001/10101/10101/10101/01010',
		'X': '10001/01010/00100/00100/00100/01010/10001',
		'Y': '10001/10001/01010/00100/00100/00100/00100',
		'Z': '11111/00001/00010/00100/01000/10000/11111',
		' ': '00000/00000/00000/00000/00000/00000/00000',
	};
	function glyphGrid(ch) {
		return FONT_5X7[ch].split('/').map(function (row) {
			return row.split('').map(function (c) {
				return c === '1' ? 1 : 0;
			});
		});
	}
	/**
	 * renderBitmapText(text, {scale, spacing, lineSpacing}) ->
	 * {width, height, rows:['#..#.', ...]} using the OCR-lite
	 * templates (uppercase; unknown chars render as space).
	 * Fixture generator for tests and synthetic labels.
	 */
	function renderBitmapText(text, opts) {
		opts = opts || {};
		var scale = Math.floor(clampFinite(opts.scale, 1, 8, 1));
		var spacing = Math.floor(clampFinite(opts.spacing, 0, 32, scale));
		var lineSpacing = Math.floor(clampFinite(
			opts.lineSpacing, 0, 32, scale));
		var lines = String(text == null ? '' : text).slice(0, 10000)
			.toUpperCase().split('\n').slice(0, 100)
			.map(function (line) { return line.slice(0, 500); });
		var rows = [];
		lines.forEach(function (line, li) {
			if (li > 0) {
				for (var s = 0; s < lineSpacing; s++) rows.push('');
			}
			for (var y = 0; y < 7; y++) {
				var rowText = '';
				line.split('').forEach(function (ch, ci) {
					if (ci > 0) rowText += ' '.repeat(spacing);
					var glyph = FONT_5X7[ch] ? glyphGrid(ch)
						: glyphGrid(' ');
					glyph[y].forEach(function (bit) {
						rowText += (bit ? '#' : '.').repeat(scale);
					});
				});
				for (var r = 0; r < scale; r++) rows.push(rowText);
			}
		});
		var width = rows.reduce(function (a, r) {
			return Math.max(a, r.length);
		}, 0);
		rows = rows.map(function (r) {
			return (r + '.'.repeat(width)).slice(0, width)
				.replace(/ /g, '.');
		});
		return { width: width, height: rows.length, rows: rows,
			scale: scale };
	}
	function bitmapFromInput(input, opts) {
		opts = opts || {};
		if (input && Array.isArray(input.rows)) input = input.rows;
		if (Array.isArray(input)) {
			if (!input.length) return [];
			if (input.length > 4096) {
				throw new Error('OCR bitmap exceeds row cap 4096');
			}
			if (typeof input[0] === 'string') {
				return input.map(function (row) {
					var text = String(row);
					if (text.length > 4096) {
						throw new Error('OCR bitmap exceeds column cap 4096');
					}
					return text.split('').map(function (c) {
						return (c === '#' || c === '1' || c === '*' ||
							c === 'X' || c === 'x') ? 1 : 0;
					});
				});
			}
			return input.map(function (row) {
				if (!row || typeof row.length !== 'number' ||
					row.length > 4096) {
					throw new Error('OCR bitmap row invalid or too wide');
				}
				return Array.prototype.map.call(row, function (v) {
					return v ? 1 : 0;
				});
			});
		}
		if (input && input.width && input.height && input.data) {
			var width = input.width, height = input.height;
			if (!Number.isInteger(width) ||
				!Number.isInteger(height) || width <= 0 || height <= 0 ||
				typeof input.data.length !== 'number' ||
				input.data.length < width * height * 4) {
				throw new Error('OCR pixel input needs valid ImageData-like ' +
					'{width, height, data} RGBA');
			}
			if (width * height > PIXEL_CAP) {
				throw new Error('OCR pixel input exceeds pixel cap ' +
					PIXEL_CAP);
			}
			var threshold = clampFinite(opts.threshold, 0, 255, 128);
			function lum(x, y) {
				var i = (y * width + x) * 4;
				if (input.data[i + 3] < 10) return 255;
				return 0.2126 * input.data[i] +
					0.7152 * input.data[i + 1] +
					0.0722 * input.data[i + 2];
			}
			/* Auto-invert when dark pixels are the majority
			 * (light text on a dark background); ink is normally
			 * the minority, even in a tight crop. */
			var darkCount = 0;
			for (var by = 0; by < height; by++) {
				for (var bx = 0; bx < width; bx++) {
					if (lum(bx, by) < threshold) darkCount++;
				}
			}
			var invert = opts.invert != null ? !!opts.invert
				: darkCount > (width * height) / 2;
			var grid = [];
			for (var y = 0; y < height; y++) {
				var row = [];
				for (var x = 0; x < width; x++) {
					var dark = lum(x, y) < threshold;
					row.push((invert ? !dark : dark) ? 1 : 0);
				}
				grid.push(row);
			}
			return grid;
		}
		throw new Error('OCR-lite needs bitmap rows, a 2D array, or ' +
			'ImageData-like {width, height, data}');
	}
	function cropGrid(grid) {
		var minX = Infinity, maxX = -1, minY = Infinity, maxY = -1;
		grid.forEach(function (row, y) {
			row.forEach(function (v, x) {
				if (v) {
					if (x < minX) minX = x;
					if (x > maxX) maxX = x;
					if (y < minY) minY = y;
					if (y > maxY) maxY = y;
				}
			});
		});
		if (maxX === -1) return [];
		return grid.slice(minY, maxY + 1).map(function (row) {
			return row.slice(minX, maxX + 1);
		});
	}
	function normalizeGlyph(grid) {
		/* Area-sample a cropped glyph to 5x7 binary cells. */
		var cropped = cropGrid(grid);
		if (!cropped.length) return new Array(35).fill(0);
		var h = cropped.length, w = cropped[0].length;
		var out = [];
		for (var cy = 0; cy < 7; cy++) {
			for (var cx = 0; cx < 5; cx++) {
				var y0 = Math.floor(cy * h / 7);
				var y1 = Math.max(y0 + 1, Math.floor((cy + 1) * h / 7));
				var x0 = Math.floor(cx * w / 5);
				var x1 = Math.max(x0 + 1, Math.floor((cx + 1) * w / 5));
				var sum = 0, count = 0;
				for (var y = y0; y < Math.min(y1, h); y++) {
					for (var x = x0; x < Math.min(x1, w); x++) {
						sum += cropped[y][x] ? 1 : 0;
						count++;
					}
				}
				out.push(count && sum / count > 0.35 ? 1 : 0);
			}
		}
		return out;
	}
	var TEMPLATE_VECTORS = null;
	function templateVectors() {
		if (TEMPLATE_VECTORS) return TEMPLATE_VECTORS;
		TEMPLATE_VECTORS = {};
		Object.keys(FONT_5X7).forEach(function (ch) {
			if (ch === ' ') return;
			TEMPLATE_VECTORS[ch] = normalizeGlyph(glyphGrid(ch));
		});
		return TEMPLATE_VECTORS;
	}
	/**
	 * ocrLite(input, {charset:'alphanumeric'|'digits'|'letters',
	 * threshold, invert, calc}) — projection segmentation into
	 * lines/characters, then 5x7 template matching. Returns text,
	 * per-character confidence, the honest scope label, and (when
	 * the text is numeric and a calculator is injected) a
	 * calculator-grounded check of the recognized number.
	 */
	function ocrLite(input, opts) {
		opts = opts || {};
		var grid = bitmapFromInput(input, opts);
		var height = grid.length;
		var width = height ? Math.max.apply(null, grid.map(function (r) {
			return r.length;
		})) : 0;
		grid = grid.map(function (row) {
			var copy = row.slice();
			while (copy.length < width) copy.push(0);
			return copy;
		});
		var charset = opts.charset || 'alphanumeric';
		var allowed = Object.keys(templateVectors()).filter(
			function (ch) {
				if (charset === 'digits') return /[0-9]/.test(ch);
				if (charset === 'letters') return /[A-Z]/.test(ch);
				return true;
			});
		/* Line segmentation by row projection. */
		var lineBands = [], bandStart = -1;
		for (var y = 0; y <= height; y++) {
			var rowHasInk = y < height && grid[y].some(function (v) {
				return !!v;
			});
			if (rowHasInk && bandStart === -1) bandStart = y;
			if (!rowHasInk && bandStart !== -1) {
				lineBands.push([bandStart, y - 1]);
				bandStart = -1;
			}
		}
		var characters = [];
		var textLines = [];
		lineBands.forEach(function (band) {
			var y0 = band[0], y1 = band[1];
			var lineHeight = y1 - y0 + 1;
			var colHasInk = [];
			for (var x = 0; x < width; x++) {
				var ink = false;
				for (var yy = y0; yy <= y1; yy++) {
					if (grid[yy][x]) { ink = true; break; }
				}
				colHasInk.push(ink);
			}
			var segments = [], segStart = -1;
			for (var cx = 0; cx <= width; cx++) {
				var has = cx < width && colHasInk[cx];
				if (has && segStart === -1) segStart = cx;
				if (!has && segStart !== -1) {
					segments.push([segStart, cx - 1]);
					segStart = -1;
				}
			}
			var lineText = '';
			var prevEnd = null;
			segments.forEach(function (seg) {
				if (prevEnd != null &&
					seg[0] - prevEnd - 1 > lineHeight * 0.45) {
					lineText += ' ';
				}
				prevEnd = seg[1];
				var glyph = [];
				for (var gy = y0; gy <= y1; gy++) {
					glyph.push(grid[gy].slice(seg[0], seg[1] + 1));
				}
				var vec = normalizeGlyph(glyph);
				var scored = allowed.map(function (ch) {
					var tv = templateVectors()[ch];
					var dist = 0;
					for (var i = 0; i < 35; i++) {
						if (vec[i] !== tv[i]) dist++;
					}
					return { ch: ch, distance: dist };
				}).sort(function (a, b) {
					return a.distance - b.distance;
				});
				var best = scored[0];
				var second = scored[1] || { distance: 35 };
				var confidence = clamp(
					1 - best.distance / 35 +
					Math.min(0.1, (second.distance -
						best.distance) / 350), 0, 1);
				var recognized = best.distance > 14 ? '?' : best.ch;
				lineText += recognized;
				characters.push({
					char: recognized, candidate: best.ch,
					confidence: roundTo(confidence, 4),
					distance: best.distance,
					runnerUp: second.ch,
					runnerUpDistance: second.distance,
					box: { x: seg[0], y: y0,
						width: seg[1] - seg[0] + 1,
						height: lineHeight },
				});
			});
			textLines.push(lineText);
		});
		var text = textLines.join('\n');
		var confidence = characters.length
			? characters.reduce(function (a, c) {
				return a + c.confidence;
			}, 0) / characters.length : 0;
		var out = {
			kind: 'ocr-lite', text: text, lines: textLines,
			characters: characters,
			confidence: roundTo(confidence, 4),
			scope: OCR_SCOPE, charset: charset,
			provenance: { source: 'binary-bitmap-templates',
				width: width, height: height,
				segmentation: 'row/column projection' },
		};
		var calc = opts.calc || opts.calculator || null;
		var numericText = text.replace(/\s+/g, '');
		if (calc && /^\d+$/.test(numericText)) {
			out.checks = numericChecks([parseFloat(numericText)],
				calc, 'ocr-number');
		} else {
			out.checks = [];
		}
		return out;
	}

	/* ============================================ document encoder */
	function buildOutline(headings) {
		var root = [], stack = [{ level: 0, children: root }];
		headings.forEach(function (h) {
			var node = { level: h.level, text: h.text, children: [] };
			while (stack.length > 1 &&
				stack[stack.length - 1].level >= h.level) stack.pop();
			stack[stack.length - 1].children.push(node);
			stack.push(node);
		});
		return root;
	}
	/**
	 * extractDocumentStructure(input, {calc}) — headings, lists,
	 * tables (via extractTable), and paragraphs from an HTML
	 * string or plain/markdown text. Regex-based so Node and the
	 * browser agree; a real-browser DOM check is still worthwhile
	 * for pathological markup.
	 */
	function extractDocumentStructure(input, opts) {
		opts = opts || {};
		var rawText = String(input == null ? '' : input);
		var truncated = rawText.length > 1048576;
		var text = rawText.slice(0, 1048576);
		var headings = [], lists = [], tables = [], paragraphs = [];
		var title = null;
		var isHtml = /<(h[1-6]|p|ul|ol|table|title)[\s>]/i.test(text);
		if (isHtml) {
			var clean = text
				.replace(/<script[\s\S]*?(?:<\/script\s*>|$)/gi, ' ')
				.replace(/<style[\s\S]*?(?:<\/style\s*>|$)/gi, ' ')
				.replace(/<iframe[\s\S]*?(?:<\/iframe\s*>|$)/gi, ' ');
			var titleMatch = clean.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
			if (titleMatch) title = stripTags(titleMatch[1]);
			var hRe = /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, hm;
			while ((hm = hRe.exec(clean)) !== null &&
				headings.length < 1000) {
				headings.push({ level: parseInt(hm[1], 10),
					text: stripTags(hm[2]).slice(0, 512) });
			}
			var listRe = /<(ul|ol)[^>]*>([\s\S]*?)<\/\1>/gi, lm;
			while ((lm = listRe.exec(clean)) !== null &&
				lists.length < 100) {
				var items = [];
				var liRe = /<li[^>]*>([\s\S]*?)<\/li>/gi, li;
				while ((li = liRe.exec(lm[2])) !== null &&
					items.length < 1000) {
					items.push(stripTags(li[1]).slice(0, 1000));
				}
				if (items.length) {
					lists.push({ ordered: lm[1].toLowerCase() === 'ol',
						items: items });
				}
			}
			var tableRe = /<table[\s\S]*?<\/table>/gi, tm;
			while ((tm = tableRe.exec(clean)) !== null &&
				tables.length < 50) {
				tables.push(extractTable(tm[0], opts));
			}
			var pRe = /<p[^>]*>([\s\S]*?)<\/p>/gi, pm;
			while ((pm = pRe.exec(clean)) !== null &&
				paragraphs.length < 1000) {
				var pText = stripTags(pm[1]).slice(0, 10000);
				if (pText) paragraphs.push(pText);
			}
		} else {
			var lines = text.split(/\r?\n/).slice(0, 20000);
			var currentList = null, tableLines = [], paraLines = [];
			function flushList() {
				if (currentList && lists.length < 100) {
					currentList.items = currentList.items.slice(0, 1000);
					lists.push(currentList);
				}
				currentList = null;
			}
			function flushTable() {
				if (tableLines.length && tables.length < 50) {
					tables.push(extractTable(
						tableLines.join('\n'), opts));
				}
				tableLines = [];
			}
			function flushPara() {
				if (paraLines.length && paragraphs.length < 1000) {
					paragraphs.push(
						paraLines.join(' ').trim().slice(0, 10000));
				}
				paraLines = [];
			}
			lines.forEach(function (line) {
				var trimmed = line.trim();
				var mdHeading = trimmed.match(/^(#{1,6})\s+(.+)$/);
				var ulItem = trimmed.match(/^[-*+]\s+(.+)$/);
				var olItem = trimmed.match(/^\d+[.)]\s+(.+)$/);
				var isTableLine = trimmed.indexOf('|') !== -1 &&
					trimmed.split('|').length > 2;
				if (mdHeading) {
					flushList(); flushTable(); flushPara();
					if (headings.length < 1000) {
						headings.push({ level: mdHeading[1].length,
							text: mdHeading[2].trim().slice(0, 512) });
					}
				} else if (isTableLine) {
					flushList(); flushPara();
					tableLines.push(trimmed);
				} else if (ulItem || olItem) {
					flushTable(); flushPara();
					var ordered = !!olItem;
					if (!currentList ||
						currentList.ordered !== ordered) {
						flushList();
						currentList = { ordered: ordered, items: [] };
					}
					if (currentList.items.length < 1000) {
						currentList.items.push(
							(ulItem || olItem)[1].trim().slice(0, 1000));
					}
				} else if (!trimmed) {
					flushList(); flushTable(); flushPara();
				} else if (trimmed.length <= 80 &&
					/^[A-Z][A-Z0-9 ,:'&()/-]+$/.test(trimmed) &&
					/[A-Z]{3,}/.test(trimmed)) {
					flushList(); flushTable(); flushPara();
					if (headings.length < 1000) {
						headings.push({ level: 2,
							text: trimmed.slice(0, 512) });
					}
				} else {
					flushList(); flushTable();
					paraLines.push(trimmed);
				}
			});
			flushList(); flushTable(); flushPara();
		}
		if (!title && headings.length) title = headings[0].text;
		return {
			kind: 'document', title: title, headings: headings,
			outline: buildOutline(headings), lists: lists,
			tables: tables, paragraphs: paragraphs,
			truncated: truncated,
			error: !headings.length && !lists.length &&
				!tables.length && !paragraphs.length
				? 'no document structure found' : null,
			confidence: !headings.length && !lists.length &&
				!tables.length && !paragraphs.length ? 0
				: (truncated ? 0.7 : (isHtml ? 0.95 : 0.8)),
			provenance: { source: isHtml ? 'html' : 'text' },
		};
	}

	/* ============================================ image encoder */
	function grayscaleGrid(image) {
		/* Accepts ImageData-like RGBA or a 2D grayscale array. */
		if (Array.isArray(image)) {
			if (!image.length || image.length > 4096) {
				throw new Error('image features need a non-empty ' +
					'grayscale grid within size caps');
			}
			var invalid = 0, cells = 0;
			var h = image.length;
			var w = 0;
			image.forEach(function (row) {
				if (!row || typeof row.length !== 'number') {
					throw new Error('grayscale rows must be arrays');
				}
				if (row.length > 4096) {
					throw new Error('grayscale grid exceeds column cap');
				}
				w = Math.max(w, row.length);
			});
			if (!w || w * h > PIXEL_CAP) {
				throw new Error('image exceeds pixel cap ' + PIXEL_CAP);
			}
			var ragged = image.some(function (row) {
				return row.length !== w;
			});
			return { width: w, height: h, rgba: null, ragged: ragged,
				invalidFraction: 0,
				gray: image.map(function (row) {
					var out = [];
					for (var x = 0; x < w; x++) {
						var v = Number(row[x]);
						cells++;
						if (!isFinite(v) || v < 0 || v > 255) invalid++;
						out.push(clampFinite(v, 0, 255, 0));
					}
					return out;
				}),
				invalidCount: invalid, cellCount: cells };
		}
		if (!image || !image.width || !image.height || !image.data) {
			throw new Error('image features need ImageData-like ' +
				'{width, height, data} or a 2D grayscale array');
		}
		var width = image.width, height = image.height;
		if (!Number.isInteger(width) || !Number.isInteger(height) ||
			width <= 0 || height <= 0 ||
			typeof image.data.length !== 'number' ||
			image.data.length < width * height * 4) {
			throw new Error('image features need valid ImageData-like ' +
				'{width, height, data} RGBA');
		}
		if (width * height > PIXEL_CAP) {
			throw new Error('image exceeds pixel cap ' + PIXEL_CAP);
		}
		var gray = [], invalidPx = 0;
		for (var y = 0; y < height; y++) {
			var row = [];
			for (var x = 0; x < width; x++) {
				var i = (y * width + x) * 4;
				var r = Number(image.data[i]);
				var g = Number(image.data[i + 1]);
				var b = Number(image.data[i + 2]);
				var a = Number(image.data[i + 3]);
				if (![r, g, b, a].every(function (v) {
						return isFinite(v) && v >= 0 && v <= 255;
					})) invalidPx++;
				row.push(0.2126 * clampFinite(r, 0, 255, 0) +
					0.7152 * clampFinite(g, 0, 255, 0) +
					0.0722 * clampFinite(b, 0, 255, 0));
			}
			gray.push(row);
		}
		return { width: width, height: height, rgba: image,
			ragged: false, gray: gray, invalidCount: invalidPx,
			cellCount: width * height };
	}
	function resizeGray(gray, width, height, outW, outH) {
		var out = [];
		for (var oy = 0; oy < outH; oy++) {
			var row = [];
			var y0 = Math.floor(oy * height / outH);
			var y1 = Math.max(y0 + 1, Math.floor((oy + 1) * height / outH));
			for (var ox = 0; ox < outW; ox++) {
				var x0 = Math.floor(ox * width / outW);
				var x1 = Math.max(x0 + 1,
					Math.floor((ox + 1) * width / outW));
				var sum = 0, count = 0;
				for (var y = y0; y < Math.min(y1, height); y++) {
					for (var x = x0; x < Math.min(x1, width); x++) {
						sum += gray[y][x];
						count++;
					}
				}
				row.push(count ? sum / count : 0);
			}
			out.push(row);
		}
		return out;
	}
	function bitsToHex(bits) {
		var hex = '';
		for (var i = 0; i < bits.length; i += 4) {
			var nibble = 0;
			for (var j = 0; j < 4; j++) {
				nibble = (nibble << 1) | (bits[i + j] ? 1 : 0);
			}
			hex += nibble.toString(16);
		}
		return hex;
	}
	function hashDistance(a, b) {
		var ha = String(a || ''), hb = String(b || '');
		var dist = Math.abs(ha.length - hb.length) * 4;
		var n = Math.min(ha.length, hb.length);
		for (var i = 0; i < n; i++) {
			var x = parseInt(ha[i], 16) ^ parseInt(hb[i], 16);
			while (x) { dist += x & 1; x >>= 1; }
		}
		return dist;
	}
	function projectToBridge(base) {
		/* Deterministic seeded projection base(64) -> d=768,
		 * tanh-squashed and L2-normalized for the reasoning
		 * bridge. Same input always yields the same vector. */
		var out = new Float32Array(BRIDGE_DIM);
		var scale = 1 / Math.sqrt(base.length);
		for (var i = 0; i < BRIDGE_DIM; i++) {
			var state = (2166136261 ^
				Math.imul(i + 1, 16777619)) >>> 0;
			var sum = 0;
			for (var j = 0; j < base.length; j++) {
				state ^= state << 13;
				state ^= state >>> 17;
				state ^= state << 5;
				state = state >>> 0;
				var weight = (state / 4294967295) * 2 - 1;
				sum += base[j] * weight;
			}
			out[i] = Math.tanh(sum * scale);
		}
		var norm = 0;
		for (var k = 0; k < BRIDGE_DIM; k++) norm += out[k] * out[k];
		norm = Math.max(1e-9, Math.sqrt(norm));
		for (var m = 0; m < BRIDGE_DIM; m++) out[m] /= norm;
		return out;
	}
	/**
	 * imageFeatures(image, opts) — histogram (16-bin luminance +
	 * 4-bin/channel color), dominant colors, edge density,
	 * perceptual hash (8x8 aHash + dHash), a fixed 64-length base
	 * feature vector, and its deterministic d=768 projection.
	 */
	function imageFeatures(image, opts) {
		opts = opts || {};
		var parsed = grayscaleGrid(image);
		var width = parsed.width, height = parsed.height;
		var gray = parsed.gray;
		if (!width || !height) {
			throw new Error('image features need a non-empty image');
		}
		var lumHist = new Array(16).fill(0);
		var colorHist = { r: new Array(4).fill(0),
			g: new Array(4).fill(0), b: new Array(4).fill(0) };
		var sum = [0, 0, 0], sumSq = [0, 0, 0];
		var lumSum = 0, lumSq = 0, alphaSum = 0;
		var satSum = 0, dark = 0, bright = 0;
		var colorBins = {};
		var total = width * height;
		for (var y = 0; y < height; y++) {
			for (var x = 0; x < width; x++) {
				var lum = gray[y][x];
				lumHist[clamp(Math.floor(lum / 16), 0, 15)]++;
				lumSum += lum;
				lumSq += lum * lum;
				if (lum < 64) dark++;
				if (lum > 192) bright++;
				var r, g, b, a;
				if (parsed.rgba) {
					var i = (y * width + x) * 4;
					r = clampFinite(parsed.rgba.data[i], 0, 255, 0);
					g = clampFinite(parsed.rgba.data[i + 1], 0, 255, 0);
					b = clampFinite(parsed.rgba.data[i + 2], 0, 255, 0);
					a = clampFinite(parsed.rgba.data[i + 3], 0, 255, 0);
				} else { r = g = b = lum; a = 255; }
				sum[0] += r; sum[1] += g; sum[2] += b;
				sumSq[0] += r * r; sumSq[1] += g * g; sumSq[2] += b * b;
				alphaSum += a;
				colorHist.r[clamp(Math.floor(r / 64), 0, 3)]++;
				colorHist.g[clamp(Math.floor(g / 64), 0, 3)]++;
				colorHist.b[clamp(Math.floor(b / 64), 0, 3)]++;
				var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
				satSum += mx === 0 ? 0 : (mx - mn) / mx;
				var binKey = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
				if (!colorBins[binKey]) {
					colorBins[binKey] = { count: 0, r: 0, g: 0, b: 0 };
				}
				var bin = colorBins[binKey];
				bin.count++; bin.r += r; bin.g += g; bin.b += b;
			}
		}
		var mean = sum.map(function (s) { return s / total; });
		var std = sumSq.map(function (s, c) {
			return Math.sqrt(Math.max(0, s / total - mean[c] * mean[c]));
		});
		var lumMean = lumSum / total;
		var lumStd = Math.sqrt(Math.max(0,
			lumSq / total - lumMean * lumMean));
		var dominantColors = Object.keys(colorBins).map(function (k) {
			var bin = colorBins[k];
			return {
				rgb: [Math.round(bin.r / bin.count),
					Math.round(bin.g / bin.count),
					Math.round(bin.b / bin.count)],
				fraction: roundTo(bin.count / total, 6),
				count: bin.count,
			};
		}).sort(function (a, b) { return b.count - a.count; })
			.slice(0, 5);
		/* Edge density: neighbor luminance step over threshold. */
		var edgeThreshold = clampFinite(opts.edgeThreshold, 0, 255, 32);
		var edgeCount = 0, edgeTotal = 0;
		for (var ey = 0; ey < height; ey++) {
			for (var ex = 0; ex < width; ex++) {
				if (ex + 1 < width) {
					edgeTotal++;
					if (Math.abs(gray[ey][ex] - gray[ey][ex + 1]) >
						edgeThreshold) edgeCount++;
				}
				if (ey + 1 < height) {
					edgeTotal++;
					if (Math.abs(gray[ey][ex] - gray[ey + 1][ex]) >
						edgeThreshold) edgeCount++;
				}
			}
		}
		var edgeDensity = edgeTotal ? edgeCount / edgeTotal : 0;
		/* Perceptual hashes. */
		var small = resizeGray(gray, width, height, 8, 8);
		var smallMean = 0;
		small.forEach(function (row) {
			row.forEach(function (v) { smallMean += v; });
		});
		smallMean /= 64;
		var aBits = [];
		small.forEach(function (row) {
			row.forEach(function (v) { aBits.push(v >= smallMean ? 1 : 0); });
		});
		var dSmall = resizeGray(gray, width, height, 9, 8);
		var dBits = [];
		dSmall.forEach(function (row) {
			for (var dx = 0; dx < 8; dx++) {
				dBits.push(row[dx] > row[dx + 1] ? 1 : 0);
			}
		});
		var perceptualHash = bitsToHex(aBits);
		var dHash = bitsToHex(dBits);
		/* Quadrant luminance means. */
		var quadrants = [0, 0, 0, 0], quadrantCounts = [0, 0, 0, 0];
		for (var qy = 0; qy < height; qy++) {
			for (var qx = 0; qx < width; qx++) {
				var qi = (qy >= height / 2 ? 2 : 0) +
					(qx >= width / 2 ? 1 : 0);
				quadrants[qi] += gray[qy][qx];
				quadrantCounts[qi]++;
			}
		}
		quadrants = quadrants.map(function (s, i) {
			return quadrantCounts[i] ? s / quadrantCounts[i] / 255 : 0;
		});
		var base = new Array(64).fill(0);
		base[0] = mean[0] / 255; base[1] = mean[1] / 255;
		base[2] = mean[2] / 255;
		base[3] = std[0] / 255; base[4] = std[1] / 255;
		base[5] = std[2] / 255;
		base[6] = lumMean / 255; base[7] = lumStd / 255;
		base[8] = edgeDensity;
		base[9] = clamp(Math.log(width / height) / 4, -1, 1);
		lumHist.forEach(function (count, i) {
			base[10 + i] = count / total;
		});
		['r', 'g', 'b'].forEach(function (channel, ci) {
			colorHist[channel].forEach(function (count, i) {
				base[26 + ci * 4 + i] = count / total;
			});
		});
		dominantColors.forEach(function (color, i) {
			base[38 + i] = color.fraction;
		});
		if (dominantColors.length) {
			base[43] = dominantColors[0].rgb[0] / 255;
			base[44] = dominantColors[0].rgb[1] / 255;
			base[45] = dominantColors[0].rgb[2] / 255;
		}
		base[46] = satSum / total;
		base[47] = alphaSum / total / 255;
		base[48] = dark / total;
		base[49] = bright / total;
		quadrants.forEach(function (q, i) { base[50 + i] = q; });
		aBits.slice(0, 10).forEach(function (bit, i) {
			base[54 + i] = bit ? 1 : -1;
		});
		var bridge = projectToBridge(base);
		return {
			kind: 'image-features', width: width, height: height,
			meanRgb: mean.map(function (v) { return roundTo(v, 3); }),
			stdRgb: std.map(function (v) { return roundTo(v, 3); }),
			luminance: { mean: roundTo(lumMean, 3),
				std: roundTo(lumStd, 3),
				histogram16: lumHist.map(function (c) {
					return roundTo(c / total, 6);
				}) },
			colorHistogram: {
				r: colorHist.r.map(function (c) {
					return roundTo(c / total, 6);
				}),
				g: colorHist.g.map(function (c) {
					return roundTo(c / total, 6);
				}),
				b: colorHist.b.map(function (c) {
					return roundTo(c / total, 6);
				}),
			},
			dominantColors: dominantColors,
			edgeDensity: roundTo(edgeDensity, 6),
			perceptualHash: perceptualHash, dHash: dHash,
			featureVector: base,
			bridgeVector: bridge, vector768: bridge,
			dimension: BRIDGE_DIM, baseDimension: 64,
			invalidCount: parsed.invalidCount || 0,
			ragged: !!parsed.ragged,
			confidence: roundTo(Math.max(0, 1 -
				(parsed.invalidCount || 0) /
					Math.max(1, parsed.cellCount || total) -
				(parsed.ragged ? 0.1 : 0)), 4),
			provenance: { source: parsed.rgba
				? 'image-data-pixels' : 'grayscale-grid',
				note: 'features exact for supplied pixels; ' +
					'perceptual hash is approximate by design' },
		};
	}

	/* ============================================ canvas entry */
	/* Browser-only convenience: pull ImageData from a real canvas
	 * (or 2D context), then run the pure-JS encoders. Needs a
	 * real-browser check — canvas tainting/CSP vary by host page,
	 * and Node has no canvas. */
	function imageDataFromCanvas(canvas, opts) {
		opts = opts || {};
		var ctx = null, width = 0, height = 0;
		if (canvas && typeof canvas.getContext === 'function') {
			ctx = canvas.getContext('2d');
			width = canvas.width; height = canvas.height;
		} else if (canvas && typeof canvas.getImageData === 'function') {
			ctx = canvas;
			width = opts.width || (canvas.canvas && canvas.canvas.width);
			height = opts.height ||
				(canvas.canvas && canvas.canvas.height);
		}
		if (!ctx || !width || !height) {
			throw new Error('canvas unavailable in this environment; ' +
				'pass ImageData-like {width, height, data} instead ' +
				'(real-browser canvas check needed)');
		}
		return ctx.getImageData(0, 0, width, height);
	}
	function imageFeaturesFromCanvas(canvas, opts) {
		return imageFeatures(imageDataFromCanvas(canvas, opts), opts);
	}
	function chartFromCanvas(canvas, opts) {
		return extractChart(imageDataFromCanvas(canvas, opts), opts);
	}
	function ocrFromCanvas(canvas, opts) {
		return ocrLite(imageDataFromCanvas(canvas, opts), opts);
	}

	/* ============================================ exports */
	function estimateResidentBytes() {
		/* Templates + code-resident tables; no weights at all. */
		var templateBytes = Object.keys(FONT_5X7).reduce(
			function (a, ch) { return a + FONT_5X7[ch].length + 16; },
			0);
		return 16384 + templateBytes + BRIDGE_DIM * 4;
	}
	var FRONTIER_CODE_ASSET_INFO = {
		file: 'stanpress-ai-frontier-code.js',
		version: VERSION,
		lazy: true,
		clientSide: true,
		serverExecution: false,
		gguf: false,
		seed: false,
		safetyFilters: false,
		securityGuardsOnly: true,
		disclosures: DISCLOSURES,
		features: ['repo-level-coding-loop',
			'multimodal-tiny-encoders'],
		ocrScope: OCR_SCOPE,
		bridgeDim: BRIDGE_DIM,
		caps: {
			files: FILE_COUNT_CAP, fileBytes: FILE_BYTES_CAP,
			repoBytes: REPO_BYTES_CAP,
			testFiles: TEST_FILE_COUNT_CAP, tests: TEST_COUNT_CAP,
			maxRepairs: MAX_REPAIRS_CAP,
			maxIterations: MAX_ITERATIONS_CAP, pixels: PIXEL_CAP,
		},
		sandbox: workerAvailable() ? 'worker' : 'function-fallback',
		realBrowserChecksNeeded: [
			'Blob Worker sandbox under host-page CSP',
			'canvas getImageData (tainting) entry points',
		],
	};
	var RepoCodingLoop = {
		run: runRepoRepair,
		repair: runRepoRepair,
		verify: runRepoRepair,
		generateMutations: mutationsForFile,
		generateUnifiedDiff: generateUnifiedDiff,
		generateRepoDiff: generateRepoDiff,
		sandboxKind: function () {
			return workerAvailable() ? 'worker' : 'function-fallback';
		},
		CAPS: FRONTIER_CODE_ASSET_INFO.caps,
	};
	var TinyEncoders = {
		extractTable: extractTable,
		extractChart: extractChart,
		ocrLite: ocrLite,
		renderBitmapText: renderBitmapText,
		extractDocumentStructure: extractDocumentStructure,
		imageFeatures: imageFeatures,
		hashDistance: hashDistance,
		imageDataFromCanvas: imageDataFromCanvas,
		imageFeaturesFromCanvas: imageFeaturesFromCanvas,
		chartFromCanvas: chartFromCanvas,
		ocrFromCanvas: ocrFromCanvas,
		OCR_SCOPE: OCR_SCOPE,
		FONT_5X7: FONT_5X7,
		BRIDGE_DIM: BRIDGE_DIM,
	};
	global.StanPressAIFrontierCode = {
		version: VERSION,
		DISCLOSURES: DISCLOSURES,
		privacyDisclosure: privacyDisclosure,
		FRONTIER_CODE_ASSET_INFO: FRONTIER_CODE_ASSET_INFO,
		ASSET_INFO: FRONTIER_CODE_ASSET_INFO,
		estimateResidentBytes: estimateResidentBytes,
		RepoCodingLoop: RepoCodingLoop,
		TinyEncoders: TinyEncoders,
		Multimodal: TinyEncoders,
		runRepoRepair: runRepoRepair,
		repairRepo: runRepoRepair,
		generateUnifiedDiff: generateUnifiedDiff,
		generateRepoDiff: generateRepoDiff,
		mutationsForFile: mutationsForFile,
		extractTable: extractTable,
		extractChart: extractChart,
		ocrLite: ocrLite,
		renderBitmapText: renderBitmapText,
		extractDocumentStructure: extractDocumentStructure,
		imageFeatures: imageFeatures,
		hashDistance: hashDistance,
		imageDataFromCanvas: imageDataFromCanvas,
		imageFeaturesFromCanvas: imageFeaturesFromCanvas,
		chartFromCanvas: chartFromCanvas,
		ocrFromCanvas: ocrFromCanvas,
		numericChecks: numericChecks,
		OCR_SCOPE: OCR_SCOPE,
		FONT_5X7: FONT_5X7,
		BRIDGE_DIM: BRIDGE_DIM,
		CAPS: FRONTIER_CODE_ASSET_INFO.caps,
	};
	if (typeof module !== 'undefined' && module.exports) {
		module.exports = global.StanPressAIFrontierCode;
	}
})(typeof window !== 'undefined' ? window : globalThis);
