/**
 * Orion-Synthexis skills module (Stanley, 2026-12-25, architecture
 * additions part B): code-execution verification loop, multi-hop
 * retrieval, and a reusable skill library / program synthesis.
 *
 * Lazy sibling module: loaded only when a question needs it, never
 * in the default plugin payload path. Web-standard client-side
 * JavaScript only: no server-side execution, no GGUF, no Seed
 * weights, no downloads beyond this file. It builds on the core
 * StanPressAI module (Brain / KnowledgeBase / Bm25 / HDC bundle /
 * CalculatorGrounding) when loaded and degrades gracefully without
 * it; the Recurrent Reasoning Core is used opportunistically as a
 * retrieval bridge embedding when present.
 *
 * Disclosures (non-removable, true by construction): Orion-Synthexis
 * is an Educational AI Technology developed by STANBEYOND / The
 * Stanley Garland Institute. It runs locally in your browser. Your
 * personal Knowledge Packs and chats stay on your device — the
 * website you are visiting never harvests them to improve this AI
 * or to help build other AI. Skills learned here persist only in
 * this browser's own storage (IndexedDB / localStorage).
 *
 * There are no content/safety filters in this module. The only
 * guards are security/resource guards: sandboxed code execution
 * (Worker-isolated in the browser, network APIs disabled, size and
 * time caps), bounded repair search, bounded skill storage, and
 * honest verified/unverified labeling — unverified code is never
 * delivered as verified.
 * GPL-2.0-or-later (part of StanPress Beyond).
 */
(function (global) {
	'use strict';

	var VERSION = '0.1.0';
	var CODE_SIZE_CAP = 32768;
	var TEST_COUNT_CAP = 100;
	var TEST_EXPR_CAP = 4096;
	var DEFAULT_TIMEOUT_MS = 1000;
	var DEFAULT_MAX_REPAIRS = 32;
	var MAX_REPAIRS_CAP = 200;
	var SKILL_MAX_DEFAULT = 128;
	var SKILL_BYTES_DEFAULT = 262144; /* 256 KiB, KB-scale storage */
	var BUNDLE_CACHE_CAP = 2000;
	var BRIDGE_CACHE_CAP = 64;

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

	/* ------------------------------------------------ core access */
	function core() { return global.StanPressAI || null; }
	var STOP = {};
	('the a an and or of to in is are was were be been for on with as by at from ' +
	 'it its this that these those i you he she we they my your his her our their ' +
	 'what when where who whom how why which can could do does did will would ' +
	 'about into over under more most other some such only also than too very just')
		.split(' ').forEach(function (w) { STOP[w] = true; });
	function words(text) {
		return String(text || '').toLowerCase()
			.split(/[^a-z0-9\u00C0-\uFFFF]+/i).filter(Boolean);
	}
	function contentWords(text) {
		var c = core();
		if (c && c.contentWords) return c.contentWords(text);
		return words(text).filter(function (w) {
			return !STOP[w] && w.length > 1;
		});
	}
	function splitSentences(text) {
		var c = core();
		if (c && c.splitSentences) return c.splitSentences(text);
		var clean = String(text || '').replace(/\s+/g, ' ').trim();
		if (!clean) return [];
		var parts = clean.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [clean];
		return parts.map(function (s) { return s.trim(); })
			.filter(function (s) { return s.length > 2; });
	}
	/* HDC bundle/cosine: core DIM=32 hypervectors when loaded; a
	 * same-shape deterministic fallback keeps this module usable
	 * standalone (still no weights, still local). */
	function bundle(text) {
		var c = core();
		if (c && c.bundle) return c.bundle(text);
		var v = new Float32Array(32);
		words(text).forEach(function (tok) {
			var h = 2166136261;
			for (var i = 0; i < tok.length; i++) {
				h ^= tok.charCodeAt(i);
				h = Math.imul(h, 16777619);
			}
			for (var d = 0; d < 32; d++) {
				h ^= h << 13; h ^= h >>> 17; h ^= h << 5;
				v[d] += (h & 1) ? 1 : -1;
			}
		});
		var n = 0;
		for (var j = 0; j < 32; j++) n += v[j] * v[j];
		n = Math.max(1e-6, Math.sqrt(n));
		for (var k = 0; k < 32; k++) v[k] /= n;
		return v;
	}
	function cosine(a, b) {
		var c = core();
		if (c && c.cosine && a.length === b.length) return c.cosine(a, b);
		var s = 0, na = 0, nb = 0, n = Math.min(a.length, b.length);
		for (var i = 0; i < n; i++) {
			s += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i];
		}
		return s / Math.max(1e-9, Math.sqrt(na) * Math.sqrt(nb));
	}
	function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
	function byteLength(text) {
		if (typeof TextEncoder !== 'undefined') {
			return new TextEncoder().encode(String(text)).length;
		}
		return String(text).length;
	}
	function fnvHex(text) {
		var h = 2166136261, s = String(text);
		for (var i = 0; i < s.length; i++) {
			h ^= s.charCodeAt(i);
			h = Math.imul(h, 16777619);
		}
		return ('0000000' + (h >>> 0).toString(16)).slice(-8);
	}
	function nowMs() {
		return (typeof performance !== 'undefined' && performance.now)
			? performance.now() : Date.now();
	}

	/* ============================================ 4. code verifier */
	/* Sandbox contract: in a browser the candidate runs in a fresh
	 * Blob Worker per attempt with fetch / XMLHttpRequest /
	 * WebSocket / importScripts overridden to throw (no network),
	 * a code-size cap checked before spawn, and a hard timeout that
	 * terminates the worker (contains even synchronous infinite
	 * loops). Where Worker is unavailable (Node tests, some
	 * webviews) a Function executor with shadowed globals is used
	 * and honestly labeled 'function-fallback': async code is
	 * timeout-raced, but a synchronous infinite loop cannot be
	 * interrupted on the calling thread — that is exactly what the
	 * Worker path exists for. */
	var SHADOW_NAMES = ['fetch', 'XMLHttpRequest', 'WebSocket',
		'importScripts', 'Worker', 'document', 'window', 'localStorage',
		'sessionStorage', 'indexedDB', 'navigator', 'location',
		'globalThis', 'self', 'require', 'process'];
	var NETWORK_ERROR = 'network disabled in code sandbox';
	var HARNESS_HELPERS =
		'function __deepEqual(a,b){if(a===b)return true;' +
		'if(typeof a==="number"&&typeof b==="number"&&a!==a&&b!==b)return true;' +
		'if(!a||!b||typeof a!=="object"||typeof b!=="object")return false;' +
		'if(Array.isArray(a)!==Array.isArray(b))return false;' +
		'var ka=Object.keys(a),kb=Object.keys(b);' +
		'if(ka.length!==kb.length)return false;' +
		'for(var i=0;i<ka.length;i++){var k=ka[i];' +
		'if(!Object.prototype.hasOwnProperty.call(b,k))return false;' +
		'if(!__deepEqual(a[k],b[k]))return false;}return true;}\n' +
		'function __repr(v){try{var s=JSON.stringify(v);' +
		'if(s===undefined)s=String(v);}catch(e){s=String(v);}' +
		'return s.length>500?s.slice(0,500)+"...":s;}\n';

	function testExpr(test) {
		if (!test || typeof test !== 'object') return 'undefined';
		if (typeof test.expr === 'string') return test.expr;
		if (typeof test.call === 'string') {
			if (/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(test.call.trim())) {
				var args = Array.isArray(test.args) ? test.args
					: (Array.isArray(test.input) ? test.input : []);
				return '(' + test.call.trim() + ')(' +
					args.map(function (a) { return JSON.stringify(a); })
						.join(',') + ')';
			}
			return test.call;
		}
		if (typeof test.fn === 'string') {
			return testExpr({ call: test.fn, args: test.args });
		}
		return 'undefined';
	}
	function harnessBody(code, tests) {
		var src = String(code || '');
		/* Bare function/arrow expression: bind fn/solution/main. */
		if (/^\s*(async\s*)?(\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.test(src) ||
			/^\s*(async\s+)?function\s*\(/.test(src)) {
			src = 'var fn = (' + src + '); var solution = fn; var main = fn;';
		}
		var thunks = tests.map(function (t) {
			return 'function(){ return (' + testExpr(t) + '); }';
		}).join(',');
		return HARNESS_HELPERS +
			'var module = { exports: {} }; var exports = module.exports;\n' +
			src + '\n' +
			';var __tests = [' + thunks + '];\n' +
			'return (async function () {\n' +
			'var __results = [];\n' +
			'for (var __i = 0; __i < __tests.length; __i++) {\n' +
			'try {\n' +
			'var __actual = await __tests[__i]();\n' +
			'__results.push({ pass: __deepEqual(__actual, __expected[__i]),' +
			' actual: __repr(__actual),' +
			' expected: __repr(__expected[__i]), error: null });\n' +
			'} catch (__e) {\n' +
			'__results.push({ pass: false, actual: null,' +
			' expected: __repr(__expected[__i]),' +
			' error: String((__e && __e.message) || __e) });\n' +
			'}}\nreturn __results;\n})();';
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
		return { log: push('log'), info: push('info'),
			warn: push('warn'), error: push('error') };
	}
	function shadowValues() {
		function blocked() { throw new Error(NETWORK_ERROR); }
		function BlockedCtor() { throw new Error(NETWORK_ERROR); }
		return [blocked, BlockedCtor, BlockedCtor, blocked, BlockedCtor,
			undefined, undefined, undefined, undefined, undefined,
			undefined, undefined, undefined, undefined, undefined,
			undefined];
	}
	function runFunctionFallback(code, tests, timeoutMs) {
		var logs = [];
		var expected = tests.map(function (t) { return t.expected; });
		var body = harnessBody(code, tests);
		var run;
		try {
			var fn = new Function(SHADOW_NAMES.concat(
				['__expected', 'console']).join(','), body);
			run = Promise.resolve(fn.apply(null,
				shadowValues().concat([expected, consoleStub(logs)])));
		} catch (e) {
			return Promise.resolve({ ok: false, sandbox: 'function-fallback',
				results: [], logs: logs, timedOut: false,
				error: String((e && e.message) || e) });
		}
		return new Promise(function (resolve) {
			var settled = false;
			var timer = setTimeout(function () {
				if (settled) return;
				settled = true;
				resolve({ ok: false, sandbox: 'function-fallback',
					results: [], logs: logs, timedOut: true,
					error: 'timeout after ' + timeoutMs + 'ms' });
			}, timeoutMs);
			run.then(function (results) {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				var ok = results.length === tests.length &&
					results.every(function (r) { return r.pass; });
				var firstErr = null;
				results.forEach(function (r) {
					if (!firstErr && r.error) firstErr = r.error;
				});
				resolve({ ok: ok, sandbox: 'function-fallback',
					results: results, logs: logs, timedOut: false,
					error: ok ? null : (firstErr || 'test failure') });
			}, function (e) {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				resolve({ ok: false, sandbox: 'function-fallback',
					results: [], logs: logs, timedOut: false,
					error: String((e && e.message) || e) });
			});
		});
	}
	var WORKER_BOOTSTRAP =
		'var __blocked=function(){throw new Error(' +
		JSON.stringify(NETWORK_ERROR) + ');};\n' +
		'var __BlockedCtor=function(){throw new Error(' +
		JSON.stringify(NETWORK_ERROR) + ');};\n' +
		'try{self.fetch=__blocked;}catch(e){}\n' +
		'try{self.XMLHttpRequest=__BlockedCtor;}catch(e){}\n' +
		'try{self.WebSocket=__BlockedCtor;}catch(e){}\n' +
		'try{self.importScripts=__blocked;}catch(e){}\n' +
		'try{self.Worker=__BlockedCtor;}catch(e){}\n' +
		'self.onmessage=function(ev){\n' +
		'var d=ev.data||{};var logs=[];\n' +
		'var con={log:function(){if(logs.length<50)' +
		'logs.push("log: "+Array.prototype.join.call(arguments," ").slice(0,500));},' +
		'info:function(){},warn:function(){},error:function(){}};\n' +
		'var names=' + JSON.stringify(SHADOW_NAMES) + ';\n' +
		'var vals=[__blocked,__BlockedCtor,__BlockedCtor,__blocked,' +
		'__BlockedCtor,undefined,undefined,undefined,undefined,' +
		'undefined,undefined,undefined,undefined,undefined,undefined,' +
		'undefined];\n' +
		'Promise.resolve().then(function(){\n' +
		'var fn=new Function(names.concat(["__expected","console"])' +
		'.join(","),d.body);\n' +
		'return fn.apply(null,vals.concat([d.expected,con]));\n' +
		'}).then(function(results){\n' +
		'self.postMessage({results:results,logs:logs,error:null});\n' +
		'},function(e){\n' +
		'self.postMessage({results:[],logs:logs,' +
		'error:String((e&&e.message)||e)});\n' +
		'});};';
	function workerAvailable() {
		return typeof Worker !== 'undefined' &&
			typeof Blob !== 'undefined' &&
			typeof URL !== 'undefined' && !!URL.createObjectURL;
	}
	function runWorker(code, tests, timeoutMs) {
		return new Promise(function (resolve) {
			var url = null, worker = null, settled = false;
			function finish(out) {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				try { if (worker) worker.terminate(); } catch (e) {}
				try { if (url) URL.revokeObjectURL(url); } catch (e) {}
				resolve(out);
			}
			var timer = setTimeout(function () {
				finish({ ok: false, sandbox: 'worker', results: [],
					logs: [], timedOut: true,
					error: 'timeout after ' + timeoutMs + 'ms' });
			}, timeoutMs);
			try {
				url = URL.createObjectURL(new Blob([WORKER_BOOTSTRAP],
					{ type: 'text/javascript' }));
				worker = new Worker(url);
			} catch (e) {
				finish({ ok: false, sandbox: 'worker', results: [],
					logs: [], timedOut: false, workerLoadError: true,
					error: String((e && e.message) || e) });
				return;
			}
			worker.onmessage = function (ev) {
				var d = ev.data || {};
				var results = d.results || [];
				var ok = !d.error && results.length === tests.length &&
					results.every(function (r) { return r.pass; });
				var firstErr = d.error || null;
				results.forEach(function (r) {
					if (!firstErr && r.error) firstErr = r.error;
				});
				finish({ ok: ok, sandbox: 'worker', results: results,
					logs: d.logs || [], timedOut: false,
					error: ok ? null : (firstErr || 'test failure') });
			};
			worker.onerror = function (ev) {
				/* Bootstrap catches candidate errors itself, so an
				 * error event means the worker failed to load
				 * (CSP etc.) — caller may fall back, labeled. */
				finish({ ok: false, sandbox: 'worker', results: [],
					logs: [], timedOut: false, workerLoadError: true,
					error: String((ev && ev.message) || 'worker error') });
			};
			try {
				worker.postMessage({
					body: harnessBody(code, tests),
					expected: tests.map(function (t) { return t.expected; }),
				});
			} catch (e) {
				finish({ ok: false, sandbox: 'worker', results: [],
					logs: [], timedOut: false, workerLoadError: true,
					error: String((e && e.message) || e) });
			}
		});
	}
	function runSandbox(code, tests, timeoutMs, sandboxPref) {
		var pref = sandboxPref || 'auto';
		if (pref === 'function-fallback' ||
			(pref === 'auto' && !workerAvailable())) {
			return runFunctionFallback(code, tests, timeoutMs);
		}
		if (pref === 'worker' && !workerAvailable()) {
			return Promise.resolve({ ok: false, sandbox: 'worker',
				results: [], logs: [], timedOut: false,
				error: 'Worker unavailable in this environment' });
		}
		return runWorker(code, tests, timeoutMs).then(function (out) {
			if (out.workerLoadError && pref === 'auto') {
				return runFunctionFallback(code, tests, timeoutMs)
					.then(function (fb) {
						fb.workerLoadError = out.error;
						return fb;
					});
			}
			return out;
		});
	}

	/* Repair mutations. Operators/literals are located on a masked
	 * copy (strings/comments blanked, offsets preserved) so edits
	 * never land inside a string literal. */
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
				if (ch === '\\') {
					out.push(' ', ' '); i += 2;
				} else {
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
	function generateMutations(code) {
		var masked = maskCode(code);
		var candidates = [], seen = {};
		seen[code] = true;
		function add(mutated, repair) {
			if (!mutated || seen[mutated]) return;
			seen[mutated] = true;
			candidates.push({ code: mutated, repair: repair });
		}
		function replaceAt(idx, len, text) {
			return code.slice(0, idx) + text + code.slice(idx + len);
		}
		/* 1. Missing return: bare expression statement lines. */
		var lines = code.split('\n'), offset = 0;
		lines.forEach(function (line) {
			var m = line.match(/^(\s*)([A-Za-z_$][\w$.]*(?:\s*\([^)]*\))?(?:\s*[-+*/%]\s*[\w$.]+(?:\s*\([^)]*\))?)+)\s*;?\s*$/);
			if (m && !/\breturn\b/.test(line) && line.indexOf('=') === -1) {
				var indentLen = m[1].length;
				add(replaceAt(offset + indentLen, 0, 'return '),
					'add missing return before "' +
					m[2].trim().slice(0, 40) + '"');
			}
			offset += line.length + 1;
		});
		/* One-line body: function f(a,b){ a + b; } */
		var reBare = /\{\s*([A-Za-z_$][\w$.]*(?:\s*\([^)]*\))?(?:\s*[-+*/%]\s*[\w$.]+(?:\s*\([^)]*\))?)+)\s*;?\s*\}/g, mB;
		while ((mB = reBare.exec(masked)) !== null) {
			var exprStart = mB.index + mB[0].indexOf(mB[1]);
			add(replaceAt(exprStart, 0, 'return '),
				'add missing return before "' +
				mB[1].trim().slice(0, 40) + '"');
		}
		/* 2. Arithmetic operator swaps. */
		var arith = ['+', '-', '*', '/', '%'];
		var reArith = /[-+*/%]/g, mA;
		while ((mA = reArith.exec(masked)) !== null) {
			var idx = mA.index, op = mA[0];
			var before = masked[idx - 1] || '', after = masked[idx + 1] || '';
			if (before === op || after === op || after === '=' ||
				before === '=' || after === '>' || before === '<') continue;
			/* Skip unary signs (start / after operator or bracket). */
			var prevNonSpace = masked.slice(0, idx)
				.replace(/\s+$/, '').slice(-1);
			if ((op === '+' || op === '-') &&
				!/[\w$)\]]/.test(prevNonSpace)) {
				continue;
			}
			arith.forEach(function (alt) {
				if (alt === op) return;
				add(replaceAt(idx, 1, alt),
					"operator '" + op + "' -> '" + alt +
					"' at offset " + idx);
			});
		}
		/* 3. Comparison flips. */
		var cmpAlts = {
			'<': ['<=', '>', '>='], '<=': ['<', '>=', '>'],
			'>': ['>=', '<', '<='], '>=': ['>', '<=', '<'],
			'==': ['!=', '==='], '===': ['!==', '=='],
			'!=': ['==', '!=='], '!==': ['===', '!='],
		};
		var reCmp = /===|!==|==|!=|<=|>=|<|>/g, mC;
		while ((mC = reCmp.exec(masked)) !== null) {
			/* Skip => arrows and << >> shifts. */
			if (masked[mC.index + 1] === '>' && mC[0] === '=') continue;
			if ((mC[0] === '<' && masked[mC.index + 1] === '<') ||
				(mC[0] === '>' && masked[mC.index + 1] === '>')) continue;
			(function (idx, op) {
				(cmpAlts[op] || []).forEach(function (alt) {
					add(replaceAt(idx, op.length, alt),
						"comparison '" + op + "' -> '" + alt +
						"' at offset " + idx);
				});
			})(mC.index, mC[0]);
		}
		/* 4. Logical flips. */
		var reLog = /&&|\|\|/g, mL;
		while ((mL = reLog.exec(masked)) !== null) {
			var altLog = mL[0] === '&&' ? '||' : '&&';
			add(replaceAt(mL.index, 2, altLog),
				"logical '" + mL[0] + "' -> '" + altLog +
				"' at offset " + mL.index);
		}
		/* 5. Off-by-one numeric literals. */
		var reNum = /\b\d+(?:\.\d+)?\b/g, mN;
		while ((mN = reNum.exec(masked)) !== null) {
			(function (idx, text) {
				var val = parseFloat(text);
				var isInt = text.indexOf('.') === -1;
				[1, -1].forEach(function (delta) {
					var nv = val + delta;
					var rendered = isInt ? String(Math.round(nv))
						: String(Math.round(nv * 1e9) / 1e9);
					add(replaceAt(idx, text.length, rendered),
						'literal ' + text + ' -> ' + rendered +
						' at offset ' + idx);
				});
			})(mN.index, mN[0]);
		}
		return candidates;
	}
	function passedCount(run) {
		return (run.results || []).filter(function (r) {
			return r.pass;
		}).length;
	}
	/* Record a verified trace into Titans / Chimera / reasoning
	 * core when present. Returns what actually trained. */
	function trainVerified(brain, problem, code) {
		var out = { trained: false, titans: false, chimera: false,
			reasoning: false };
		if (!brain) return out;
		try { if (brain.ensure) brain.ensure(); } catch (e) {}
		var x = bundle('verified code: ' + String(problem || ''));
		var y = bundle(String(code || ''));
		try {
			if (brain.titans && brain.titans.write) {
				brain.titans.write(x, y, 0);
				out.titans = true;
			}
		} catch (e) {}
		try {
			if (brain.chimera && brain.chimera.trainVerified) {
				brain.chimera.trainVerified(x, y);
				out.chimera = true;
			}
		} catch (e) {}
		try {
			if (brain.reasoningCore &&
				brain.reasoningCore.trainVerifiedTrace) {
				brain.reasoningCore.trainVerifiedTrace(
					String(problem || ''), String(code || ''), x);
				out.reasoning = true;
			}
		} catch (e) {}
		out.trained = out.titans || out.chimera || out.reasoning;
		return out;
	}
	/**
	 * verify({code, tests, timeoutMs, maxRepairs, sandbox, brain,
	 * problem}) -> Promise<{verified, code, repairs, attempts,
	 * label, error, sandbox, results, logs, durationMs, trained}>
	 * maxRepairs bounds repair candidates executed (original run is
	 * attempt 1). Unverified results return the ORIGINAL code with
	 * label 'unverified' — a mutated candidate is only delivered
	 * when it passes every test in the sandbox.
	 */
	function verifyCode(opts) {
		opts = opts || {};
		var started = nowMs();
		var code = String(opts.code == null ? '' : opts.code);
		var tests = Array.isArray(opts.tests) ? opts.tests : [];
		var timeoutMs = clamp(
			typeof opts.timeoutMs === 'number' ? opts.timeoutMs
				: DEFAULT_TIMEOUT_MS, 10, 10000);
		var maxRepairs = clamp(
			typeof opts.maxRepairs === 'number' ? opts.maxRepairs
				: DEFAULT_MAX_REPAIRS, 0, MAX_REPAIRS_CAP);
		function finish(fields) {
			fields.durationMs = nowMs() - started;
			fields.label = fields.verified ? 'verified' : 'unverified';
			return fields;
		}
		if (byteLength(code) > CODE_SIZE_CAP) {
			return Promise.resolve(finish({ verified: false, code: code,
				repairs: [], attempts: 0, sandbox: 'none',
				results: [], logs: [],
				error: 'code exceeds size cap ' + CODE_SIZE_CAP +
					' bytes' }));
		}
		if (!tests.length) {
			return Promise.resolve(finish({ verified: false, code: code,
				repairs: [], attempts: 0, sandbox: 'none',
				results: [], logs: [],
				error: 'no tests supplied; cannot verify' }));
		}
		if (tests.length > TEST_COUNT_CAP) tests = tests.slice(0, TEST_COUNT_CAP);
		for (var ti = 0; ti < tests.length; ti++) {
			if (testExpr(tests[ti]).length > TEST_EXPR_CAP) {
				return Promise.resolve(finish({ verified: false,
					code: code, repairs: [], attempts: 0,
					sandbox: 'none', results: [], logs: [],
					error: 'test expression exceeds size cap' }));
			}
		}
		var attempts = 0;
		var tried = {};
		tried[code] = true;
		function attempt(candidateCode) {
			attempts++;
			tried[candidateCode] = true;
			return runSandbox(candidateCode, tests, timeoutMs,
				opts.sandbox);
		}
		function success(candidateCode, repairs, run) {
			var out = finish({ verified: true, code: candidateCode,
				repairs: repairs, attempts: attempts,
				sandbox: run.sandbox, results: run.results,
				logs: run.logs, error: null });
			if (opts.brain) {
				out.trained = trainVerified(opts.brain,
					opts.problem || code, candidateCode);
			}
			return out;
		}
		return attempt(code).then(function (first) {
			if (first.ok) return success(code, [], first);
			var repairsTried = 0;
			var best = [{ code: code, repairs: [],
				passed: passedCount(first) }];
			var lastRun = first;
			function round() {
				/* Bounded BFS: mutate the best candidates so far,
				 * one repair per candidate, until the repair
				 * budget is spent. */
				var frontier = [];
				best.slice(0, 3).forEach(function (parent) {
					generateMutations(parent.code).forEach(function (mut) {
						if (!tried[mut.code]) {
							frontier.push({ code: mut.code,
								repairs: parent.repairs.concat(
									[mut.repair]) });
						}
					});
				});
				if (!frontier.length || repairsTried >= maxRepairs) {
					return Promise.resolve(null);
				}
				var scored = [];
				var chain = Promise.resolve(null);
				frontier.forEach(function (cand) {
					chain = chain.then(function (won) {
						if (won || repairsTried >= maxRepairs) return won;
						repairsTried++;
						return attempt(cand.code).then(function (run) {
							lastRun = run;
							if (run.ok) {
								return success(cand.code, cand.repairs,
									run);
							}
							scored.push({ code: cand.code,
								repairs: cand.repairs,
								passed: passedCount(run) });
							return null;
						});
					});
				});
				return chain.then(function (won) {
					if (won) return won;
					scored.sort(function (a, b) {
						return b.passed - a.passed;
					});
					var improved = scored.length &&
						scored[0].passed > best[0].passed;
					best = scored.slice(0, 3).length
						? scored.slice(0, 3) : best;
					if (repairsTried < maxRepairs &&
						(improved || best[0].repairs.length < 2)) {
						return round();
					}
					return null;
				});
			}
			return round().then(function (won) {
				if (won) return won;
				return finish({ verified: false, code: code,
					repairs: [], attempts: attempts,
					sandbox: lastRun.sandbox,
					results: first.results, logs: first.logs,
					timedOut: !!first.timedOut,
					error: first.error || 'tests failed' });
			});
		});
	}
	var CodeVerifier = {
		verify: verifyCode,
		trainVerified: trainVerified,
		generateMutations: generateMutations,
		sandboxKind: function () {
			return workerAvailable() ? 'worker' : 'function-fallback';
		},
		CAPS: { codeBytes: CODE_SIZE_CAP, tests: TEST_COUNT_CAP,
			timeoutMsMax: 10000, maxRepairsMax: MAX_REPAIRS_CAP },
	};

	/* ====================================== 5. multi-hop retrieval */
	var ENTITY_STOP = {};
	('The A An Who What When Where Why How Which It This That These ' +
	 'Those He She They We I In On At For With From By As Is Are Was Were')
		.split(' ').forEach(function (w) { ENTITY_STOP[w] = true; });
	function extractEntities(text) {
		var s = String(text || '');
		var found = [], seen = {};
		function push(name) {
			var clean = String(name || '').replace(/\s+/g, ' ').trim()
				.replace(/^(The|A|An)\s+/, '');
			if (!clean || ENTITY_STOP[clean]) return;
			var key = clean.toLowerCase();
			if (seen[key]) return;
			seen[key] = true;
			found.push(clean);
		}
		var quoted = s.match(/"([^"]{2,60})"|'([^']{2,60})'/g) || [];
		quoted.forEach(function (q) { push(q.slice(1, -1)); });
		var re = /[A-Z][a-z]+(?:\s+(?:[A-Z][a-z]+|of|the|de|van|von))*/g, m;
		while ((m = re.exec(s)) !== null) {
			var phrase = m[0].replace(/\s+(of|the|de|van|von)$/, '');
			var parts = phrase.split(' ');
			/* Sentence-initial single capitalized word is weak
			 * evidence; keep multiword phrases and mid-sentence
			 * singles. */
			var before = s.slice(0, m.index).trimEnd();
			var sentenceStart = !before ||
				/[.!?]$/.test(before);
			if (parts.length === 1 && sentenceStart &&
				ENTITY_STOP[parts[0]]) continue;
			if (parts.length === 1 && sentenceStart) {
				/* Keep only if it recurs capitalized mid-sentence. */
				var rest = s.slice(m.index + phrase.length);
				if (rest.indexOf(' ' + phrase) === -1 &&
					rest.indexOf(' ' + phrase + ' ') === -1) continue;
			}
			push(phrase);
		}
		var acronyms = s.match(/\b[A-Z]{2,}\b/g) || [];
		acronyms.forEach(push);
		return found;
	}
	/**
	 * Decompose a question into subqueries: relative-clause /
	 * wh-bridge split ("Who founded the company that makes X?" ->
	 * head "Who founded the company", tail "makes X"), conjunction
	 * splits, and capitalized-entity extraction. relationWords are
	 * the head's content words, reused to query the next hop once
	 * the bridge entity is known.
	 */
	function decomposeQuery(question) {
		var q = String(question || '').trim();
		var bridge = null;
		var bm = q.match(/^(.+?)\s+(?:that|which|who|where)\s+(.+)$/i);
		if (bm && bm[1].split(/\s+/).length >= 2) {
			bridge = {
				head: bm[1].trim(),
				tail: bm[2].replace(/\?+$/, '').trim(),
			};
		}
		var parts = q.replace(/\?+$/, '')
			.split(/\s+(?:and then|and|then)\s+|;\s*/i)
			.map(function (p) { return p.trim(); })
			.filter(function (p) { return p.length > 2; });
		var subqueries = [];
		function addSub(s) {
			var clean = String(s || '').trim();
			if (clean.length > 2 && subqueries.indexOf(clean) === -1) {
				subqueries.push(clean);
			}
		}
		if (bridge) { addSub(bridge.tail); addSub(bridge.head); }
		parts.forEach(addSub);
		if (!subqueries.length) addSub(q);
		var relationSource = bridge ? bridge.head
			: (parts.length > 1 ? parts[parts.length - 1] : q);
		var entities = extractEntities(q);
		var relationWords = contentWords(relationSource).filter(
			function (w) {
				return !entities.some(function (e) {
					return e.toLowerCase().split(' ').indexOf(w) !== -1;
				});
			});
		return {
			original: q,
			subqueries: subqueries,
			entities: entities,
			bridge: bridge,
			relationWords: relationWords,
			multiHopCue: !!bridge || parts.length > 1 ||
				/\b(of the|by the|from the)\b/i.test(q),
		};
	}
	var SOURCE_WEIGHTS = {
		identity: 1.0, site: 0.9, user: 0.85, pack: 0.8,
		'knowledge-pack': 0.8, knowledge: 0.8, web: 0.55,
	};
	function sourceTrust(chunk, now) {
		chunk = chunk || {};
		var base = SOURCE_WEIGHTS[String(chunk.source || '')
			.toLowerCase()];
		if (typeof base !== 'number') base = 0.65;
		var trust = base;
		if (typeof chunk.trust === 'number' && isFinite(chunk.trust)) {
			trust = base * (0.5 + 0.5 * clamp(chunk.trust, 0, 1));
		}
		var decay = 1;
		var dateRaw = chunk.date || chunk.publishedAt ||
			chunk.updatedAt || chunk.modifiedAt;
		if (dateRaw) {
			var t = typeof dateRaw === 'number' ? dateRaw
				: Date.parse(dateRaw);
			if (isFinite(t)) {
				var ageDays = Math.max(0,
					((now || Date.now()) - t) / 86400000);
				decay = 0.85 + 0.15 * Math.exp(-ageDays / 365);
			}
		}
		return { trust: clamp(trust * decay, 0, 1),
			sourceWeight: base, temporalDecay: decay };
	}
	function MultiHopRetriever(kb, opts) {
		opts = opts || {};
		this.kb = kb || null;
		this.brain = opts.brain || (kb && kb.brain) || null;
		this.maxHops = clamp(opts.maxHops || 3, 1, 6);
		this.perHop = clamp(opts.perHop || 5, 1, 20);
		this.threshold = typeof opts.threshold === 'number'
			? opts.threshold : 0.12;
		this.now = opts.now || null;
		this._bundleCache = new Map();
		this._bridgeCache = new Map();
		this.reasoningBridgeUsed = false;
	}
	MultiHopRetriever.prototype._chunks = function () {
		return (this.kb && this.kb.chunks) || [];
	};
	MultiHopRetriever.prototype._chunkBundle = function (index, chunk) {
		var hit = this._bundleCache.get(index);
		if (hit) return hit;
		var v = bundle((chunk.title || '') + ' ' + (chunk.text || ''));
		if (this._bundleCache.size < BUNDLE_CACHE_CAP) {
			this._bundleCache.set(index, v);
		}
		return v;
	};
	MultiHopRetriever.prototype._bridgeEmbed = function (text) {
		/* Reasoning-core bridge embedding, only when the lazy core
		 * is loaded AND a brain reasoning core exists. */
		var rc = this.brain && this.brain.reasoningCore;
		if (!global.StanPressAIReasoningCore || !rc || !rc.embed) {
			return null;
		}
		try {
			return rc.embed(text, bundle(text));
		} catch (e) { return null; }
	};
	/**
	 * Hybrid search: BM25 (kb.bm25) + HDC bundle cosine, reranked
	 * for top candidates by reasoning-bridge cosine when available,
	 * scaled by source trust. Returns [{chunk,index,score,bm25,
	 * hdc,bridge,trust}] best first.
	 */
	MultiHopRetriever.prototype.hybridSearch = function (query, limit,
		exclude) {
		var chunks = this._chunks();
		limit = limit || this.perHop;
		exclude = exclude || new Set();
		var bmMap = {}, maxBm = 0;
		if (this.kb && this.kb.bm25 && this.kb.bm25.search) {
			try {
				this.kb.bm25.search(query).forEach(function (hit) {
					bmMap[hit[0]] = hit[1];
					if (hit[1] > maxBm) maxBm = hit[1];
				});
			} catch (e) {}
		}
		var qBundle = bundle(query);
		var indices = [];
		if (chunks.length <= 5000) {
			for (var i = 0; i < chunks.length; i++) indices.push(i);
		} else {
			indices = Object.keys(bmMap).map(Number)
				.sort(function (a, b) { return bmMap[b] - bmMap[a]; })
				.slice(0, 200);
		}
		var self = this;
		var scored = [];
		indices.forEach(function (index) {
			if (exclude.has(index)) return;
			var chunk = chunks[index];
			if (!chunk) return;
			var bmNorm = maxBm > 0 ? (bmMap[index] || 0) / maxBm : 0;
			var hdc = Math.max(0, cosine(qBundle,
				self._chunkBundle(index, chunk)));
			if (bmNorm === 0 && hdc < 0.1) return;
			var trust = sourceTrust(chunk,
				self.now ? self.now() : undefined);
			scored.push({ chunk: chunk, index: index,
				bm25: bmMap[index] || 0, bmNorm: bmNorm, hdc: hdc,
				bridge: null, trust: trust.trust,
				score: (0.65 * bmNorm + 0.35 * hdc) *
					(0.7 + 0.3 * trust.trust) });
		});
		scored.sort(function (a, b) { return b.score - a.score; });
		/* Reasoning bridge rerank over top candidates only (embed
		 * cost is bounded; full-config embed is not run per chunk
		 * over the whole corpus). */
		var qBridge = this._bridgeEmbed(query);
		if (qBridge) {
			this.reasoningBridgeUsed = true;
			scored.slice(0, 25).forEach(function (hit) {
				var key = hit.index;
				var emb = self._bridgeCache.get(key);
				if (!emb) {
					emb = self._bridgeEmbed(
						(hit.chunk.title || '') + ' ' +
						(hit.chunk.text || ''));
					if (emb && self._bridgeCache.size < BRIDGE_CACHE_CAP) {
						self._bridgeCache.set(key, emb);
					}
				}
				if (emb) {
					hit.bridge = Math.max(0, cosine(qBridge, emb));
					hit.score = (0.55 * hit.bmNorm + 0.30 * hit.hdc +
						0.15 * hit.bridge) *
						(0.7 + 0.3 * hit.trust);
				}
			});
			scored.sort(function (a, b) { return b.score - a.score; });
		}
		return scored.slice(0, limit);
	};
	/**
	 * retrieve(question) -> evidence chain array
	 * [{chunk,index,hop,score,via,query,bm25,hdc,bridge,trust}]
	 * with .decomposition and .reasoningBridgeUsed attached. Hop 1
	 * resolves the bridge tail; each later hop follows an entity
	 * extracted from the previous chunk, chosen by lookahead probe
	 * (relation words + entity) so the chain actually advances
	 * toward the answer instead of wandering.
	 */
	MultiHopRetriever.prototype.retrieve = function (question, opts) {
		opts = opts || {};
		var decomposition = decomposeQuery(question);
		var maxHops = clamp(opts.maxHops || this.maxHops, 1, 6);
		if (!decomposition.multiHopCue && !opts.forceMultiHop) {
			maxHops = 1;
		}
		var chain = [];
		var visited = new Set();
		var queriedEntities = {};
		decomposition.entities.forEach(function (e) {
			queriedEntities[e.toLowerCase()] = true;
		});
		var query = decomposition.bridge
			? decomposition.bridge.tail
			: decomposition.subqueries[0];
		var via = decomposition.bridge
			? 'bridge tail: ' + query : 'query: ' + query;
		var pending = null;
		for (var hop = 1; hop <= maxHops; hop++) {
			var hit = pending ? pending.hit
				: this.hybridSearch(query, this.perHop, visited)[0];
			if (pending) { query = pending.query; via = pending.via; }
			pending = null;
			if (!hit || hit.score < this.threshold) break;
			chain.push({ chunk: hit.chunk, index: hit.index, hop: hop,
				score: hit.score, via: via, query: query,
				bm25: hit.bm25, hdc: hit.hdc, bridge: hit.bridge,
				trust: hit.trust });
			visited.add(hit.index);
			if (hop >= maxHops) break;
			/* Stop once the bridge relation is satisfied by this
			 * hop's chunk (e.g. hop 2 states who founded the
			 * company) instead of wandering to a further entity. */
			if (hop >= 2 && decomposition.relationWords.length) {
				var chunkWords = {};
				words((hit.chunk.title || '') + ' ' +
					(hit.chunk.text || '')).forEach(function (w) {
					chunkWords[w] = true;
				});
				var covered = decomposition.relationWords.filter(
					function (w) { return chunkWords[w]; }).length;
				if (covered / decomposition.relationWords.length >= 0.75) {
					break;
				}
			}
			var entities = extractEntities(
				(hit.chunk.title || '') + '. ' + (hit.chunk.text || ''))
				.filter(function (e) {
					return !queriedEntities[e.toLowerCase()];
				});
			var relation = decomposition.relationWords.join(' ');
			var bestProbe = null;
			var self = this;
			entities.slice(0, 6).forEach(function (entity) {
				var probeQuery = (relation + ' ' + entity).trim();
				var probes = self.hybridSearch(probeQuery, 3, visited);
				if (!probes.length) return;
				var bonus = (entity.indexOf(' ') !== -1 ? 0.05 : 0) +
					((hit.chunk.title || '').indexOf(entity) !== -1
						? 0.05 : 0);
				var probeScore = probes[0].score + bonus;
				if (!bestProbe || probeScore > bestProbe.probeScore) {
					bestProbe = { entity: entity, query: probeQuery,
						hit: probes[0], probeScore: probeScore };
				}
			});
			if (!bestProbe || bestProbe.hit.score < Math.max(
				this.threshold, 0.35 * hit.score)) break;
			queriedEntities[bestProbe.entity.toLowerCase()] = true;
			pending = { hit: bestProbe.hit, query: bestProbe.query,
				via: 'entity "' + bestProbe.entity + '" from hop ' + hop };
		}
		chain.decomposition = decomposition;
		chain.reasoningBridgeUsed = this.reasoningBridgeUsed;
		return chain;
	};
	/**
	 * answer(question) -> extractive composition: the best evidence
	 * sentence from each hop, in hop order, with citations. The
	 * final hop's sentence is always included, so a chained answer
	 * entity is present even when it shares no words with the
	 * original question.
	 */
	MultiHopRetriever.prototype.answer = function (question, opts) {
		var started = nowMs();
		var chain = this.retrieve(question, opts);
		if (!chain.length) {
			return { answered: false,
				text: 'I do not have evidence for that in the ' +
					'knowledge pack.',
				citations: [], confidence: 0,
				mechanism: 'multi-hop-retrieval', chain: chain,
				decomposition: chain.decomposition,
				reasoningBridgeUsed: this.reasoningBridgeUsed,
				durationMs: nowMs() - started };
		}
		var qWords = {};
		contentWords(question).forEach(function (w) { qWords[w] = true; });
		chain.decomposition.relationWords.forEach(function (w) {
			qWords[w] = true;
		});
		var entityWords = {};
		chain.forEach(function (link) {
			extractEntities(link.chunk.text || '').forEach(function (e) {
				e.toLowerCase().split(' ').forEach(function (w) {
					entityWords[w] = true;
				});
			});
		});
		var sentences = [];
		chain.forEach(function (link) {
			var candidates = splitSentences(link.chunk.text || '');
			var best = null, bestScore = -Infinity;
			candidates.forEach(function (sentence) {
				var score = 0;
				contentWords(sentence).forEach(function (w) {
					if (qWords[w]) score += 2;
					if (entityWords[w]) score += 1;
				});
				if (score > bestScore) {
					bestScore = score; best = sentence;
				}
			});
			if (best && sentences.indexOf(best) === -1) {
				sentences.push(best);
			}
		});
		var citations = [], seenUrl = {};
		chain.forEach(function (link) {
			var key = (link.chunk.url || '') + '|' +
				(link.chunk.title || '');
			if (seenUrl[key]) return;
			seenUrl[key] = true;
			citations.push({ url: link.chunk.url || '',
				title: link.chunk.title || '',
				source: link.chunk.source || '',
				hop: link.hop, score: link.score, via: link.via });
		});
		var avg = chain.reduce(function (s, l) { return s + l.score; },
			0) / chain.length;
		var confidence = clamp(0.3 + 0.55 * avg +
			(chain.length >= 2 ? 0.08 : 0), 0.05, 0.95);
		return { answered: true, text: sentences.join(' '),
			citations: citations, confidence: confidence,
			mechanism: 'multi-hop-retrieval', chain: chain,
			decomposition: chain.decomposition,
			reasoningBridgeUsed: this.reasoningBridgeUsed,
			durationMs: nowMs() - started };
	};
	MultiHopRetriever.prototype.residentBytes = function () {
		return this._bundleCache.size * 32 * 4 +
			this._bridgeCache.size * 768 * 4 + 4096;
	};

	/* ================================= 6. skill library / synthesis */
	function extractNumbers(text) {
		var out = [], re = /-?\d+(?:,\d{3})*(?:\.\d+)?/g, m;
		var s = String(text || '');
		while ((m = re.exec(s)) !== null) {
			out.push({ text: m[0], value: parseFloat(
				m[0].replace(/,/g, '')), index: m.index });
		}
		return out;
	}
	var PLACEHOLDER_NAMES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
	function placeholderName(i) {
		return PLACEHOLDER_NAMES[i] || ('n' + (i + 1));
	}
	/* Generalize a problem/solution string: numbers become {a},{b}…
	 * in order of appearance, capitalized entities {entity1}…. */
	function generalize(text, numbers, entities) {
		var out = String(text || '');
		(entities || []).forEach(function (entity, i) {
			out = out.split(entity).join('{entity' + (i + 1) + '}');
		});
		/* Replace longest number strings first so 150 is not
		 * partially rewritten by an earlier 15. */
		var order = (numbers || []).map(function (n, i) {
			return { text: n.text, name: placeholderName(i) };
		}).sort(function (x, y) { return y.text.length - x.text.length; });
		order.forEach(function (item) {
			var re = new RegExp('(^|[^0-9])' +
				item.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
				'(?![0-9])', 'g');
			out = out.replace(re, '$1{' + item.name + '}');
		});
		return out;
	}
	function deriveCalcTemplate(problem, numbers, entities) {
		var s = String(problem || '');
		function nameFor(valueText, occurrence) {
			var seen = 0;
			for (var i = 0; i < numbers.length; i++) {
				if (numbers[i].text === valueText) {
					if (seen === occurrence) return placeholderName(i);
					seen++;
				}
			}
			return placeholderName(occurrence);
		}
		var pct = s.match(/(\d+(?:\.\d+)?)\s*%\s*of\s*(-?\d+(?:\.\d+)?)/i);
		if (pct) {
			return '{' + nameFor(pct[1], 0) + '}% of {' +
				nameFor(pct[2], pct[1] === pct[2] ? 1 : 0) + '}';
		}
		var arith = s.match(/(-?\d+(?:\.\d+)?)\s*([+\-*/x×])\s*(-?\d+(?:\.\d+)?)/);
		if (arith) {
			var op = (arith[2] === 'x' || arith[2] === '×')
				? '*' : arith[2];
			return '{' + nameFor(arith[1], 0) + '} ' + op + ' {' +
				nameFor(arith[3], arith[1] === arith[3] ? 1 : 0) + '}';
		}
		var c = core();
		if (c && c.CalculatorGrounding && c.CalculatorGrounding.perceive) {
			try {
				var traces = c.CalculatorGrounding.perceive(s);
				if (traces && traces.length && traces[0].source) {
					return generalize(
						String(traces[0].source).replace(/\?+$/, ''),
						numbers, entities);
				}
			} catch (e) {}
		}
		return null;
	}
	function fallbackCalc(expr) {
		var s = String(expr || '').trim();
		var pct = s.match(/^(-?\d+(?:\.\d+)?)\s*%\s*of\s*(-?\d+(?:\.\d+)?)$/i);
		if (pct) return parseFloat(pct[1]) / 100 * parseFloat(pct[2]);
		if (!/^[0-9.+\-*/%() ]+$/.test(s)) return null;
		try {
			var v = new Function('"use strict"; return (' + s + ');')();
			return (typeof v === 'number' && isFinite(v)) ? v : null;
		} catch (e) { return null; }
	}
	function runCalc(expr) {
		var c = core();
		if (c && c.CalculatorGrounding && c.CalculatorGrounding.perceive) {
			try {
				var traces = c.CalculatorGrounding.perceive(expr);
				if (traces && traces.length &&
					typeof traces[0].value === 'number') {
					return { value: traces[0].value,
						resultText: traces[0].resultText ||
							String(traces[0].value),
						mechanism: 'calculator-grounding' };
				}
			} catch (e) {}
		}
		var v = fallbackCalc(expr);
		if (v === null) return null;
		return { value: v, resultText: String(v),
			mechanism: 'fallback-arithmetic' };
	}
	function substitute(template, env) {
		return String(template || '').replace(/\{(\w+)\}/g,
			function (whole, name) {
				return Object.prototype.hasOwnProperty.call(env, name)
					? String(env[name]) : whole;
			});
	}
	function patternRegex(pattern) {
		var escaped = String(pattern || '')
			.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
			.replace(/\\\{(\w+)\\\}/g, function (whole, name) {
				if (/^entity/.test(name)) {
					return '(?<' + name + '>[A-Z][\\w]*(?:\\s+[A-Z][\\w]*)*)';
				}
				return '(?<' + name + '>-?\\d+(?:\\.\\d+)?)';
			});
		try { return new RegExp(escaped, 'i'); }
		catch (e) { return null; }
	}
	function SkillLibrary(opts) {
		opts = opts || {};
		this.storageKey = opts.storageKey || 'stanpress-ai-skills';
		this.maxSkills = clamp(opts.maxSkills || SKILL_MAX_DEFAULT,
			1, 4096);
		this.maxBytes = clamp(opts.maxBytes || SKILL_BYTES_DEFAULT,
			1024, 4194304);
		this.storage = opts.storage || null; /* injectable for tests */
		this.skills = new Map();
		this._now = opts.now || function () { return Date.now(); };
	}
	SkillLibrary.prototype._attachRecord = function (skill) {
		var self = this;
		if (!skill.record) {
			Object.defineProperty(skill, 'record', {
				enumerable: false,
				value: function (success) {
					return self.record(skill.id, success);
				},
			});
		}
		return skill;
	};
	/**
	 * learnFromTrace({problem, solution, kind, name}) -> skill.
	 * Extracts a reusable macro/DSL program: numbers/entities in
	 * the problem become placeholders, a calc step is derived when
	 * the problem is computable (percent-of, arithmetic, or a
	 * CalculatorGrounding trace), and the solution becomes a
	 * template step with the result bound as {result}.
	 */
	SkillLibrary.prototype.learnFromTrace = function (trace) {
		trace = trace || {};
		var problem = String(trace.problem || '');
		var solution = trace.solution == null ? ''
			: String(trace.solution);
		var kind = trace.kind || 'macro';
		var numbers = extractNumbers(problem);
		var entities = extractEntities(problem);
		var pattern = generalize(problem, numbers, entities);
		var calcTemplate = (kind === 'template' || kind === 'code')
			? null : deriveCalcTemplate(problem, numbers, entities);
		var steps = [];
		if (calcTemplate) {
			steps.push({ op: 'calc', template: calcTemplate,
				as: 'result' });
		}
		var templateText = generalize(solution, numbers, entities);
		if (calcTemplate) {
			var probe = runCalc(substitute(calcTemplate,
				numbers.reduce(function (env, n, i) {
					env[placeholderName(i)] = n.text;
					return env;
				}, {})));
			if (probe) {
				var resultRe = new RegExp('(^|[^0-9.])' +
					String(probe.resultText)
						.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
					'(?![0-9])', 'g');
				templateText = templateText.replace(resultRe,
					'$1{result}');
			}
			if (!templateText.trim()) templateText = '{result}';
		}
		if (templateText.trim()) {
			steps.push({ op: 'template', text: templateText });
		}
		if (!steps.length) {
			steps.push({ op: 'template', text: solution });
		}
		var id = 'skill-' + fnvHex(pattern + '|' +
			JSON.stringify(steps));
		var existing = this.skills.get(id);
		var now = this._now();
		if (existing) {
			if (existing.examples.indexOf(problem) === -1 &&
				existing.examples.length < 8) {
				existing.examples.push(problem);
			}
			existing.updatedAt = now;
			return this._attachRecord(existing);
		}
		var skill = {
			id: id,
			name: trace.name || (kind + ': ' + pattern.slice(0, 60)),
			kind: kind,
			pattern: pattern,
			steps: steps,
			examples: problem ? [problem] : [],
			stats: { uses: 0, successes: 0, failures: 0,
				createdAt: now, lastUsedAt: null },
			bundle: Array.from(bundle(pattern)).map(function (v) {
				return Math.round(v * 1000) / 1000;
			}),
			createdAt: now,
			updatedAt: now,
		};
		this.skills.set(id, skill);
		this._enforceCaps();
		return this._attachRecord(skill);
	};
	SkillLibrary.prototype.extractBindings = function (skill, problem) {
		var re = patternRegex(skill.pattern);
		if (re) {
			var m = String(problem || '').match(re);
			if (m && m.groups && Object.keys(m.groups).length) {
				return Object.assign({}, m.groups);
			}
		}
		/* Fallback: numbers/entities in order of appearance. */
		var bindings = {};
		var numbers = extractNumbers(problem);
		var needed = (skill.pattern.match(/\{[a-h]\}/g) || []).length;
		if (numbers.length >= needed && needed > 0) {
			for (var i = 0; i < needed; i++) {
				bindings[placeholderName(i)] = numbers[i].text;
			}
			return bindings;
		}
		return null;
	};
	/**
	 * retrieve(problem, limit) -> [{skill, score, patternMatch,
	 * bindings}] ranked by pattern match + HDC bundle similarity
	 * between the generalized problem and each skill pattern,
	 * lightly weighted by past success rate.
	 */
	SkillLibrary.prototype.retrieve = function (problem, limit) {
		var numbers = extractNumbers(problem);
		var entities = extractEntities(problem);
		var generalized = generalize(problem, numbers, entities);
		var qBundle = bundle(generalized);
		var out = [];
		var self = this;
		this.skills.forEach(function (skill) {
			var bindings = self.extractBindings(skill, problem);
			var sim = Math.max(0, cosine(qBundle,
				Float32Array.from(skill.bundle || [])));
			var stats = skill.stats || {};
			var rate = (stats.successes + stats.failures)
				? stats.successes / Math.max(1, stats.successes + stats.failures) : 0.5;
			var score = 0.45 * sim + (bindings ? 0.45 : 0) +
				0.10 * rate;
			out.push({ skill: self._attachRecord(skill), score: score,
				patternMatch: !!bindings, bindings: bindings,
				similarity: sim });
		});
		out.sort(function (a, b) { return b.score - a.score; });
		return out.slice(0, limit || 5);
	};
	/**
	 * apply(skillOrRetrieveResult, problem, opts) executes the
	 * skill's steps: calc steps through CalculatorGrounding.perceive
	 * (fallback arithmetic without core), template steps by
	 * substitution, compose steps by chaining subskills over the
	 * shared environment. Returns {ok, text, value, bindings,
	 * skillId, trace}. Execution failure records a failure;
	 * success is recorded via record(id, true) once the caller
	 * validates the output (or opts.assumeSuccess).
	 */
	SkillLibrary.prototype.apply = function (skillOrResult, problem,
		opts) {
		opts = opts || {};
		var skill = skillOrResult && skillOrResult.skill
			? skillOrResult.skill : skillOrResult;
		if (!skill || !skill.steps) {
			return { ok: false, text: '', value: null, bindings: null,
				skillId: null, trace: [], error: 'no skill' };
		}
		var bindings = (skillOrResult && skillOrResult.bindings) ||
			this.extractBindings(skill, problem) || {};
		var env = Object.assign({}, bindings);
		var trace = [], text = '', value = null, ok = true, error = null;
		for (var i = 0; i < skill.steps.length; i++) {
			var step = skill.steps[i];
			if (step.op === 'calc') {
				var expr = substitute(step.template, env);
				var calc = runCalc(expr);
				if (!calc) {
					ok = false;
					error = 'calc step failed: ' + expr;
					trace.push({ op: 'calc', expr: expr, ok: false });
					break;
				}
				env[step.as || 'result'] = calc.resultText;
				env.result = calc.resultText;
				value = calc.value;
				text = calc.resultText;
				trace.push({ op: 'calc', expr: expr, ok: true,
					value: calc.value, mechanism: calc.mechanism });
			} else if (step.op === 'template') {
				text = substitute(step.text, env);
				if (/\{\w+\}/.test(text)) {
					ok = false;
					error = 'unbound placeholder in template: ' + text;
					trace.push({ op: 'template', text: text,
						ok: false });
					break;
				}
				trace.push({ op: 'template', text: text, ok: true });
			} else if (step.op === 'compose') {
				var ids = step.skillIds || [];
				for (var j = 0; j < ids.length; j++) {
					var sub = this.skills.get(ids[j]);
					if (!sub) {
						ok = false;
						error = 'composed skill missing: ' + ids[j];
						break;
					}
					var subOut = this.apply(sub, problem,
						{ _nested: true });
					trace.push({ op: 'compose', skillId: ids[j],
						ok: subOut.ok, text: subOut.text });
					if (!subOut.ok) {
						ok = false;
						error = subOut.error;
						break;
					}
					text = subOut.text;
					if (subOut.value !== null) {
						value = subOut.value;
						env.result = String(subOut.value);
					}
				}
				if (!ok) break;
			} else {
				ok = false;
				error = 'unknown step op: ' + step.op;
				break;
			}
		}
		if (!opts._nested) {
			skill.stats.uses++;
			skill.stats.lastUsedAt = this._now();
			if (!ok) skill.stats.failures++;
			else if (opts.assumeSuccess) skill.stats.successes++;
		}
		return { ok: ok, text: text, value: value, bindings: bindings,
			skillId: skill.id, trace: trace, error: error };
	};
	/**
	 * compose(skills, name) chains skills into one macro by
	 * inlining their steps (calc bindings flow into later template
	 * steps via {result}); the composed pattern is the first
	 * skill's pattern. Subskills are stored if not already present.
	 */
	SkillLibrary.prototype.compose = function (skills, name) {
		var list = (skills || []).map(function (s) {
			return s && s.skill ? s.skill : s;
		}).filter(Boolean);
		if (!list.length) return null;
		var self = this;
		list.forEach(function (s) {
			if (!self.skills.has(s.id)) self.skills.set(s.id, s);
		});
		var steps = [];
		list.forEach(function (s) {
			s.steps.forEach(function (step) {
				steps.push(JSON.parse(JSON.stringify(step)));
			});
		});
		/* Drop all but the last template step when a later calc
		 * supersedes it; keep final presentation template. */
		var now = this._now();
		var skill = {
			id: 'skill-' + fnvHex('compose|' +
				list.map(function (s) { return s.id; }).join('+') +
				'|' + JSON.stringify(steps)),
			name: name || ('composed: ' +
				list.map(function (s) { return s.name; }).join(' + ')
					.slice(0, 60)),
			kind: 'composed',
			pattern: list[0].pattern,
			steps: steps,
			examples: list[0].examples.slice(),
			stats: { uses: 0, successes: 0, failures: 0,
				createdAt: now, lastUsedAt: null },
			bundle: list[0].bundle.slice(),
			createdAt: now,
			updatedAt: now,
		};
		this.skills.set(skill.id, skill);
		this._enforceCaps();
		return this._attachRecord(skill);
	};
	SkillLibrary.prototype.record = function (skillId, success) {
		var skill = this.skills.get(skillId);
		if (!skill) return false;
		if (success) skill.stats.successes++;
		else skill.stats.failures++;
		skill.stats.lastUsedAt = this._now();
		skill.updatedAt = this._now();
		return true;
	};
	SkillLibrary.prototype.serialize = function () {
		var skills = [];
		this.skills.forEach(function (skill) {
			skills.push(JSON.parse(JSON.stringify(skill)));
		});
		return JSON.stringify({ magic: 'STANPRESS-SKILLS-1',
			version: 1, skills: skills });
	};
	SkillLibrary.prototype.load = function (text) {
		try {
			var parsed = JSON.parse(String(text || ''));
			if (!parsed || parsed.magic !== 'STANPRESS-SKILLS-1' ||
				!Array.isArray(parsed.skills)) return false;
			var next = new Map();
			parsed.skills.forEach(function (skill) {
				if (skill && skill.id && skill.pattern &&
					Array.isArray(skill.steps)) {
					skill.stats = skill.stats ||
						{ uses: 0, successes: 0, failures: 0 };
					next.set(skill.id, skill);
				}
			});
			this.skills = next;
			this._enforceCaps();
			return true;
		} catch (e) { return false; }
	};
	SkillLibrary.prototype.sizeReport = function () {
		var bytes = byteLength(this.serialize());
		return { skills: this.skills.size, bytes: bytes,
			maxSkills: this.maxSkills, maxBytes: this.maxBytes,
			withinCaps: this.skills.size <= this.maxSkills &&
				bytes <= this.maxBytes };
	};
	function skillValue(skill, now) {
		var stats = skill.stats || {};
		var rate = (stats.successes + stats.failures)
			? stats.successes / Math.max(1, stats.successes + stats.failures) : 0.5;
		var ageDays = Math.max(0,
			(now - (skill.updatedAt || skill.createdAt || now)) /
			86400000);
		return rate * 2 + Math.min(1, stats.uses / 10) -
			Math.min(1, ageDays / 90);
	}
	SkillLibrary.prototype._enforceCaps = function () {
		var now = this._now(), self = this;
		while (this.skills.size > this.maxSkills ||
			byteLength(this.serialize()) > this.maxBytes) {
			var worst = null, worstValue = Infinity;
			this.skills.forEach(function (skill) {
				var v = skillValue(skill, now) -
					(skill.updatedAt === now ? 0.001 : 0);
				if (v < worstValue) {
					worstValue = v; worst = skill;
				}
			});
			if (!worst) break;
			/* Never evict the only skill to satisfy byte cap if it
			 * alone exceeds it; report via sizeReport instead. */
			if (this.skills.size === 1) break;
			this.skills.delete(worst.id);
			if (self.skills.size === 0) break;
		}
	};
	/**
	 * consolidate(opts) — sleep-time pruning: drop low-success
	 * skills (uses>=3, success rate below opts.minRate, default
	 * 0.34), drop old unused skills (older than opts.maxAgeMs,
	 * default 90 days), then enforce count/byte caps keeping the
	 * highest-value skills. Returns {removed, kept, bytesBefore,
	 * bytesAfter}.
	 */
	SkillLibrary.prototype.consolidate = function (opts) {
		opts = opts || {};
		var now = this._now();
		var minRate = typeof opts.minRate === 'number'
			? opts.minRate : 0.34;
		var maxAgeMs = typeof opts.maxAgeMs === 'number'
			? opts.maxAgeMs : 90 * 86400000;
		var bytesBefore = byteLength(this.serialize());
		var removed = [];
		var self = this;
		Array.from(this.skills.values()).forEach(function (skill) {
			var stats = skill.stats || {};
			var rate = (stats.successes + stats.failures)
				? stats.successes / Math.max(1, stats.successes + stats.failures) : null;
			var age = now - (skill.updatedAt || skill.createdAt || now);
			var drop = (stats.successes + stats.failures >= 3 && rate !== null &&
				rate < minRate) ||
				(stats.uses === 0 && age > maxAgeMs);
			if (drop) {
				self.skills.delete(skill.id);
				removed.push(skill.id);
			}
		});
		var capSkills = typeof opts.maxSkills === 'number'
			? opts.maxSkills : this.maxSkills;
		var capBytes = typeof opts.maxBytes === 'number'
			? opts.maxBytes : this.maxBytes;
		while (this.skills.size > capSkills ||
			(this.skills.size > 1 &&
				byteLength(this.serialize()) > capBytes)) {
			var worst = null, worstValue = Infinity;
			this.skills.forEach(function (skill) {
				var v = skillValue(skill, now);
				if (v < worstValue) {
					worstValue = v; worst = skill;
				}
			});
			if (!worst) break;
			this.skills.delete(worst.id);
			removed.push(worst.id);
		}
		return { removed: removed, kept: this.skills.size,
			bytesBefore: bytesBefore,
			bytesAfter: byteLength(this.serialize()) };
	};
	SkillLibrary.prototype.prune = SkillLibrary.prototype.consolidate;
	/* Persistence: own kv in IndexedDB (async) with localStorage /
	 * injected storage fallback (sync). Bounded: refuses to save
	 * beyond maxBytes after consolidation. On-device only. */
	SkillLibrary.prototype._syncStorage = function () {
		if (this.storage) return this.storage;
		try {
			return global.localStorage || null;
		} catch (e) { return null; }
	};
	SkillLibrary.prototype.save = function () {
		var storage = this._syncStorage();
		if (!storage) return false;
		if (byteLength(this.serialize()) > this.maxBytes) {
			this.consolidate();
		}
		if (byteLength(this.serialize()) > this.maxBytes) return false;
		try {
			storage.setItem(this.storageKey, this.serialize());
			return true;
		} catch (e) { return false; }
	};
	SkillLibrary.prototype.loadFromStorage = function () {
		var storage = this._syncStorage();
		if (!storage) return false;
		try {
			var text = storage.getItem(this.storageKey);
			return text ? this.load(text) : false;
		} catch (e) { return false; }
	};
	function idbOpen() {
		return new Promise(function (resolve) {
			try {
				if (!global.indexedDB) return resolve(null);
				var req = global.indexedDB.open('stanpress-ai-skills', 1);
				req.onupgradeneeded = function () {
					req.result.createObjectStore('kv');
				};
				req.onsuccess = function () { resolve(req.result); };
				req.onerror = function () { resolve(null); };
			} catch (e) { resolve(null); }
		});
	}
	SkillLibrary.prototype.saveAsync = function () {
		var self = this;
		if (byteLength(this.serialize()) > this.maxBytes) {
			this.consolidate();
		}
		if (byteLength(this.serialize()) > this.maxBytes) {
			return Promise.resolve(false);
		}
		var text = this.serialize();
		return idbOpen().then(function (db) {
			if (!db) return self.save();
			return new Promise(function (resolve) {
				try {
					var tx = db.transaction('kv', 'readwrite');
					tx.objectStore('kv').put(text, self.storageKey);
					tx.oncomplete = function () { resolve(true); };
					tx.onerror = function () { resolve(self.save()); };
				} catch (e) { resolve(self.save()); }
			});
		});
	};
	SkillLibrary.prototype.loadAsync = function () {
		var self = this;
		return idbOpen().then(function (db) {
			if (!db) return self.loadFromStorage();
			return new Promise(function (resolve) {
				try {
					var req = db.transaction('kv')
						.objectStore('kv').get(self.storageKey);
					req.onsuccess = function () {
						resolve(req.result
							? self.load(req.result)
							: self.loadFromStorage());
					};
					req.onerror = function () {
						resolve(self.loadFromStorage());
					};
				} catch (e) { resolve(self.loadFromStorage()); }
			});
		});
	};
	SkillLibrary.prototype.residentBytes = function () {
		return byteLength(this.serialize()) +
			this.skills.size * (32 * 4 + 256);
	};

	/* ------------------------------------------------ asset info */
	function estimateResidentBytes(extra) {
		var base = 4096 +
			String(verifyCode).length +
			String(MultiHopRetriever).length +
			String(SkillLibrary).length +
			String(generateMutations).length +
			String(decomposeQuery).length;
		var extraBytes = 0;
		if (extra && typeof extra.residentBytes === 'function') {
			extraBytes = extra.residentBytes();
		} else if (extra && typeof extra === 'object') {
			try { extraBytes = byteLength(JSON.stringify(extra)); }
			catch (e) { extraBytes = 0; }
		}
		return base + extraBytes;
	}
	var SKILLS_ASSET_INFO = {
		file: 'stanpress-ai-skills.js',
		version: VERSION,
		lazy: true,
		clientSide: true,
		serverExecution: false,
		gguf: false,
		seed: false,
		safetyFilters: false,
		securityGuardsOnly: true,
		disclosures: DISCLOSURES,
		features: ['code-execution-verification-loop',
			'multi-hop-retrieval', 'skill-library-program-synthesis'],
		caps: {
			codeBytes: CODE_SIZE_CAP,
			tests: TEST_COUNT_CAP,
			maxRepairs: MAX_REPAIRS_CAP,
			skillMaxDefault: SKILL_MAX_DEFAULT,
			skillBytesDefault: SKILL_BYTES_DEFAULT,
			bundleCache: BUNDLE_CACHE_CAP,
		},
		sandbox: CodeVerifier.sandboxKind(),
	};
	function createSkills(kb, opts) {
		opts = opts || {};
		return {
			verifier: CodeVerifier,
			retriever: kb ? new MultiHopRetriever(kb, opts) : null,
			library: new SkillLibrary(opts.library || {}),
		};
	}

	global.StanPressAISkills = {
		version: VERSION,
		DISCLOSURES: DISCLOSURES,
		privacyDisclosure: privacyDisclosure,
		SKILLS_ASSET_INFO: SKILLS_ASSET_INFO,
		estimateResidentBytes: estimateResidentBytes,
		CodeVerifier: CodeVerifier,
		verifyCode: verifyCode,
		trainVerified: trainVerified,
		generateMutations: generateMutations,
		MultiHopRetriever: MultiHopRetriever,
		decomposeQuery: decomposeQuery,
		extractEntities: extractEntities,
		sourceTrust: sourceTrust,
		SkillLibrary: SkillLibrary,
		createSkills: createSkills,
	};
	if (typeof module !== 'undefined' && module.exports) {
		module.exports = global.StanPressAISkills;
	}
})(typeof window !== 'undefined' ? window : globalThis);
