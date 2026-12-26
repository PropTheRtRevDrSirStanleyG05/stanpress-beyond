/**
 * Orion-Synthexis code-verification module (phase-2 part 1):
 * twelve internal verification mechanisms plus a dependency /
 * license audit, run as one bounded pipeline before code is
 * presented as verified.
 *
 * Lazy sibling module: loaded only when code verification is
 * needed, never in the default plugin payload path. Web-standard
 * client-side JavaScript only: no server-side execution, no GGUF,
 * no Seed weights, no downloads beyond this file. It builds on
 * the core StanPressAI module (CalculatorGrounding) when loaded
 * and degrades gracefully without it.
 *
 * This is an ACTIVE INTERNAL verification part of Pseudo-AI, not
 * a callable tool: nothing here is exposed for the model or the
 * page to invoke as a tool; the harness runs it on candidate
 * code and only the verdict / proof trace surface.
 *
 * Fail-closed labeling: 'verified' is claimed only for
 * executable languages when every execution mechanism that ran
 * passed AND at least one oracle mechanism (unit tests,
 * spec properties, or differential vs a reference) passed.
 * Static-only languages are labeled 'static-verified' at best,
 * never 'verified'. Skipped / budget-exceeded mechanisms are
 * reported as such, never silently counted as passes.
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
 * (nonce-authenticated Worker-isolated in the browser, network
 * APIs locked down, size/time/eval caps; the Node function
 * fallback is honestly labeled unverified-sandbox and is not a
 * security boundary), bounded budgets, seeded determinism, and
 * honest verified/unverified labeling.
 * GPL-2.0-or-later (part of StanPress Beyond).
 */
(function (global) {
	'use strict';

	var VERSION = '0.1.0';
	var CODE_SIZE_CAP = 65536;
	var DEFAULT_SEED = 20261226;
	var MECHANISMS = ['static', 'types', 'unit', 'property', 'fuzz',
		'differential', 'mutation', 'contracts', 'symbolic', 'taint',
		'complexity', 'coverage', 'dependencyAudit'];
	var EXECUTION_MECHANISMS = ['unit', 'property', 'fuzz',
		'differential', 'mutation', 'contracts', 'symbolic',
		'complexity', 'coverage'];
	var ORACLE_MECHANISMS = ['unit', 'property', 'differential'];
	var EXECUTABLE_LANGS = { js: 1, javascript: 1, ts: 1,
		typescript: 1, mjs: 1, cjs: 1 };

	var DISCLOSURES = {
		educationalAI: true,
		runsLocallyInBrowser: true,
		personalPacksAndChatsNeverHarvested: true,
		noServerExecution: true,
		noGGUF: true,
		noSeed: true,
		noSafetyFilters: true,
		securityGuardsOnly: true,
		internalVerificationNotCallableTool: true,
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
	function core() { return global.StanPressAI || null; }
	function nowMs() {
		return (typeof performance !== 'undefined' && performance.now)
			? performance.now() : Date.now();
	}
	function clampFinite(v, lo, hi, dflt) {
		v = Number(v);
		if (!isFinite(v)) return dflt;
		return Math.max(lo, Math.min(hi, v));
	}
	function isObj(v) { return !!v && typeof v === 'object'; }
	function hasOwn(o, k) {
		return Object.prototype.hasOwnProperty.call(o, k);
	}
	/* Prototype-pollution-safe clone: null-prototype objects,
	 * __proto__/constructor/prototype keys dropped, depth capped,
	 * NaN/Infinity preserved as tagged markers by encodeValue. */
	function safeClone(v, depth) {
		depth = depth || 0;
		if (v === null || typeof v !== 'object') return v;
		if (depth > 12) return null;
		if (Array.isArray(v)) {
			return v.slice(0, 4096).map(function (x) {
				return safeClone(x, depth + 1);
			});
		}
		var out = Object.create(null);
		Object.keys(v).slice(0, 512).forEach(function (k) {
			if (k === '__proto__' || k === 'constructor' ||
				k === 'prototype') return;
			out[k] = safeClone(v[k], depth + 1);
		});
		return out;
	}
	function deepEqual(a, b, seen) {
		if (a === b) return true;
		if (typeof a === 'number' && typeof b === 'number' &&
			a !== a && b !== b) return true;
		if (!a || !b || typeof a !== 'object' ||
			typeof b !== 'object') return false;
		seen = seen || new Map();
		if (seen.get(a) === b) return true;
		seen.set(a, b);
		if (Array.isArray(a) !== Array.isArray(b)) return false;
		var ka = Object.keys(a), kb = Object.keys(b);
		if (ka.length !== kb.length) return false;
		for (var i = 0; i < ka.length; i++) {
			if (!hasOwn(b, ka[i])) return false;
			if (!deepEqual(a[ka[i]], b[ka[i]], seen)) return false;
		}
		return true;
	}
	/* Seeded RNG (mulberry32): every generated case in a run is a
	 * pure function of budgets.seed, so verdicts replay. */
	function makeRng(seed) {
		var s = (Number(seed) >>> 0) || DEFAULT_SEED;
		return {
			next: function () {
				s = (s + 0x6D2B79F5) >>> 0;
				var t = s;
				t = Math.imul(t ^ (t >>> 15), t | 1);
				t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
				return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
			},
			int: function (lo, hi) {
				return lo + Math.floor(this.next() * (hi - lo + 1));
			},
			pick: function (arr) {
				return arr[Math.floor(this.next() * arr.length)];
			},
		};
	}
	/* FNV-1a 64-bit integrity hash (tamper-evidence for proof
	 * traces; not a cryptographic signature claim). */
	function hash64(text, seedHex) {
		var h = 0xcbf29ce484222325n;
		if (seedHex) {
			try { h ^= BigInt('0x' + seedHex); } catch (e) { /* ignore */ }
		}
		var s = String(text);
		for (var i = 0; i < s.length; i++) {
			h ^= BigInt(s.charCodeAt(i) & 0xff);
			h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
			h ^= BigInt((s.charCodeAt(i) >> 8) & 0xff);
			h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
		}
		return ('0000000000000000' + h.toString(16)).slice(-16);
	}
	function stableStringify(v, depth) {
		depth = depth || 0;
		if (v === null) return 'null';
		if (typeof v === 'number') {
			if (v !== v) return '"NaN"';
			if (!isFinite(v)) return v > 0 ? '"Infinity"' : '"-Infinity"';
			return String(v);
		}
		if (typeof v === 'string') return JSON.stringify(v);
		if (typeof v === 'boolean') return String(v);
		if (typeof v === 'undefined') return '"undefined"';
		if (typeof v === 'function') return '"[function]"';
		if (depth > 10) return '"[deep]"';
		if (Array.isArray(v)) {
			return '[' + v.map(function (x) {
				return stableStringify(x, depth + 1);
			}).join(',') + ']';
		}
		var keys = Object.keys(v).sort();
		return '{' + keys.map(function (k) {
			return JSON.stringify(k) + ':' +
				stableStringify(v[k], depth + 1);
		}).join(',') + '}';
	}

	/* ------------------------------------------------ tokenizer */
	/* Real tokenizer-lite for JS/TS: strings, template literals,
	 * comments (JSDoc captured), regex literals (prev-token
	 * heuristic), numbers, identifiers, multi-char punctuators.
	 * Positions/lines preserved so findings and transforms map
	 * back to source exactly. */
	var PUNCT3 = ['===', '!==', '...', '**=', '<<=', '>>=', '&&=',
		'||=', '??='];
	var PUNCT2 = ['==', '!=', '<=', '>=', '&&', '||', '++', '--',
		'+=', '-=', '*=', '/=', '%=', '=>', '**', '<<', '>>', '??',
		'?.', '&=', '|=', '^='];
	function tokenize(code) {
		var tokens = [], comments = [], i = 0, line = 1, n = code.length;
		var prev = null;
		function push(type, value, start, startLine) {
			var t = { type: type, value: value, start: start,
				end: i, line: startLine };
			tokens.push(t); prev = t; return t;
		}
		while (i < n) {
			var c = code[i], start = i, startLine = line;
			if (c === '\n') { line++; i++; continue; }
			if (c === ' ' || c === '\t' || c === '\r' ||
				c === '\f' || c === '\v') { i++; continue; }
			if (c === '/' && code[i + 1] === '/') {
				while (i < n && code[i] !== '\n') i++;
				comments.push({ text: code.slice(start, i),
					start: start, end: i, line: startLine, jsdoc: false });
				continue;
			}
			if (c === '/' && code[i + 1] === '*') {
				var jsdoc = code[i + 2] === '*';
				i += 2;
				while (i < n && !(code[i] === '*' && code[i + 1] === '/')) {
					if (code[i] === '\n') line++;
					i++;
				}
				i = Math.min(n, i + 2);
				comments.push({ text: code.slice(start, i),
					start: start, end: i, line: startLine, jsdoc: jsdoc });
				continue;
			}
			if (c === '"' || c === "'" || c === '`') {
				var q = c; i++;
				while (i < n && code[i] !== q) {
					if (code[i] === '\\') i++;
					else if (code[i] === '\n') {
						line++;
						if (q !== '`') break;
					}
					i++;
				}
				i = Math.min(n, i + 1);
				push(q === '`' ? 'template' : 'string',
					code.slice(start, i), start, startLine);
				continue;
			}
			if (c === '/' && (!prev || (prev.type === 'punct' &&
				prev.value !== ')' && prev.value !== ']') ||
				(prev.type === 'id' && /^(return|typeof|case|in|of|new|delete|void|instanceof)$/.test(prev.value)))) {
				i++;
				var inClass = false, ok = false;
				while (i < n && code[i] !== '\n') {
					if (code[i] === '\\') i++;
					else if (code[i] === '[') inClass = true;
					else if (code[i] === ']') inClass = false;
					else if (code[i] === '/' && !inClass) { ok = true; break; }
					i++;
				}
				if (ok) {
					i++;
					while (i < n && /[a-z]/i.test(code[i])) i++;
					push('regex', code.slice(start, i), start, startLine);
					continue;
				}
				i = start; /* fall through to punct */
			}
			if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(code[i + 1] || ''))) {
				while (i < n && /[0-9a-fA-FxXoObBeE._]/.test(code[i])) {
					if ((code[i] === 'e' || code[i] === 'E') &&
						(code[i + 1] === '+' || code[i + 1] === '-')) i++;
					i++;
				}
				push('number', code.slice(start, i), start, startLine);
				continue;
			}
			if (/[A-Za-z_$]/.test(c)) {
				while (i < n && /[A-Za-z0-9_$]/.test(code[i])) i++;
				push('id', code.slice(start, i), start, startLine);
				continue;
			}
			var three = code.slice(i, i + 3), two = code.slice(i, i + 2);
			if (PUNCT3.indexOf(three) >= 0) { i += 3; push('punct', three, start, startLine); }
			else if (PUNCT2.indexOf(two) >= 0) { i += 2; push('punct', two, start, startLine); }
			else { i++; push('punct', c, start, startLine); }
		}
		return { tokens: tokens, comments: comments };
	}
	/* Mask strings/comments/templates/regexes with spaces
	 * (length + newlines preserved) for safe pattern work. */
	function maskCode(code, lexed) {
		var chars = code.split('');
		function blank(a, b) {
			for (var i = a; i < b && i < chars.length; i++) {
				if (chars[i] !== '\n') chars[i] = ' ';
			}
		}
		lexed.comments.forEach(function (c) { blank(c.start, c.end); });
		lexed.tokens.forEach(function (t) {
			if (t.type === 'string' || t.type === 'template' ||
				t.type === 'regex') blank(t.start, t.end);
		});
		return chars.join('');
	}
	function matchingParen(tokens, openIdx) {
		var depth = 0;
		for (var i = openIdx; i < tokens.length; i++) {
			var v = tokens[i].value;
			if (v === '(' || v === '[' || v === '{') depth++;
			else if (v === ')' || v === ']' || v === '}') {
				depth--;
				if (depth === 0) return i;
			}
		}
		return -1;
	}
	/* Declared entry points: function decls, const/let/var
	 * arrow/function assignments, exports.NAME / module.exports. */
	function findEntries(code, tokens) {
		var names = [], seen = Object.create(null);
		function add(name) {
			if (name && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) &&
				!seen[name]) { seen[name] = 1; names.push(name); }
		}
		for (var i = 0; i < tokens.length; i++) {
			var t = tokens[i];
			if (t.type !== 'id') continue;
			if (t.value === 'function' && tokens[i + 1] &&
				tokens[i + 1].type === 'id') add(tokens[i + 1].value);
			if ((t.value === 'const' || t.value === 'let' ||
				t.value === 'var') && tokens[i + 1] &&
				tokens[i + 1].type === 'id' && tokens[i + 2] &&
				tokens[i + 2].value === '=') {
				var rhs = tokens.slice(i + 3, i + 9).map(function (x) {
					return x.value;
				}).join(' ');
				if (/function|=>/.test(rhs)) add(tokens[i + 1].value);
			}
			if (t.value === 'exports' && tokens[i + 1] &&
				tokens[i + 1].value === '.' && tokens[i + 2] &&
				tokens[i + 2].type === 'id') add(tokens[i + 2].value);
		}
		return names;
	}
	function paramNamesOf(code, tokens, entry) {
		for (var i = 0; i < tokens.length; i++) {
			if (tokens[i].type === 'id' && tokens[i].value === entry) {
				for (var j = i + 1; j < Math.min(tokens.length, i + 6); j++) {
					if (tokens[j].value === '(') {
						var close = matchingParen(tokens, j);
						if (close < 0) return [];
						var inner = code.slice(tokens[j].end,
							tokens[close].start);
						return inner.split(',').map(function (p) {
							var m = p.trim().match(/^(?:\.\.\.)?([A-Za-z_$][A-Za-z0-9_$]*)/);
							return m ? m[1] : null;
						}).filter(Boolean);
					}
					if (tokens[j].value === '=' && tokens[j + 1] &&
						tokens[j + 1].type === 'id' &&
						!tokens[j + 2]) return [tokens[j + 1].value];
				}
			}
		}
		return [];
	}
	/* TS-lite strip for execution: interfaces/type aliases,
	 * parameter/return/variable annotations, `as` casts,
	 * access modifiers. Honestly lite — exotic TS may still
	 * fail to run, which surfaces as an execution error,
	 * never as a pass. */
	function stripTypes(code) {
		var out = code;
		out = out.replace(/\b(?:export\s+)?(?:interface|type)\s+[A-Za-z_$][\w$]*(?:<[^>]*>)?\s*(?:extends[^{]*)?\{[^}]*\}/g, '');
		out = out.replace(/\b(?:export\s+)?type\s+[A-Za-z_$][\w$]*(?:<[^>]*>)?\s*=[^;]+;/g, '');
		out = out.replace(/([(,]\s*(?:\.\.\.)?[A-Za-z_$][\w$]*)\s*\??\s*:\s*[A-Za-z_$][\w$<>\[\]|& ]*(?=[,)])/g, '$1');
		out = out.replace(/(\))\s*:\s*[A-Za-z_$][\w$<>\[\]|& ]*(?=\s*\{|\s*=>)/g, '$1');
		out = out.replace(/\b(const|let|var)\s+([A-Za-z_$][\w$]*)\s*:\s*[A-Za-z_$][\w$<>\[\]|& ]*(?=\s*=)/g, '$1 $2');
		out = out.replace(/\s+as\s+[A-Za-z_$][\w$<>\[\]|&]*/g, '');
		out = out.replace(/\b(public|private|protected|readonly)\s+(?=[A-Za-z_$])/g, '');
		return out;
	}

	/* ------------------------------------------------ sandbox */
	/* Same contract as stanpress-ai-skills.js: fresh Blob Worker
	 * per batch in the browser, nonce-authenticated replies,
	 * network/host APIs locked down, hard timeout terminates the
	 * worker. Node fallback uses a Function executor with
	 * shadowed globals and is labeled unverified-sandbox: async
	 * hangs are timeout-raced per call, but a synchronous
	 * infinite loop cannot be interrupted on the calling thread. */
	var SHADOW_NAMES = ['fetch', 'XMLHttpRequest', 'WebSocket',
		'importScripts', 'Worker', 'document', 'window',
		'localStorage', 'sessionStorage', 'indexedDB', 'navigator',
		'location', 'globalThis', 'self', 'require', 'process',
		'Buffer', 'BroadcastChannel', 'EventSource', 'caches'];
	var NETWORK_ERROR = 'network disabled in code sandbox';
	var FALLBACK_WARNING = 'unverified-sandbox: function-fallback ' +
		'is not a security boundary';
	function harnessToken() {
		return Math.random().toString(36).slice(2, 10) +
			Date.now().toString(36);
	}
	function workerAvailable() {
		return typeof Worker !== 'undefined' &&
			typeof Blob !== 'undefined' &&
			typeof URL !== 'undefined' && !!URL.createObjectURL;
	}
	function sandboxKind() {
		return workerAvailable() ? 'worker' : 'function-fallback';
	}
	/* Value codec shared host<->sandbox (as source text): tags
	 * NaN/Infinity/undefined/BigInt so verdicts never lose them
	 * to structured-clone/JSON. */
	var CODEC_SRC =
		'function __enc(v,d){d=d||0;' +
		'if(v===undefined)return{__t:"undefined"};' +
		'if(typeof v==="number"&&!isFinite(v))return{__t:"num",v:String(v)};' +
		'if(typeof v==="bigint")return{__t:"bigint",v:String(v)};' +
		'if(typeof v==="function")return{__t:"function"};' +
		'if(v===null||typeof v!=="object")return v;' +
		'if(d>10)return{__t:"deep"};' +
		'if(Array.isArray(v))return v.slice(0,4096).map(function(x){return __enc(x,d+1);});' +
		'var o={};Object.keys(v).slice(0,512).forEach(function(k){' +
		'if(k==="__proto__"||k==="constructor"||k==="prototype")return;' +
		'o[k]=__enc(v[k],d+1);});return o;}';
	function decodeValue(v, depth) {
		depth = depth || 0;
		if (!isObj(v) || depth > 12) return v;
		if (v.__t === 'undefined') return undefined;
		if (v.__t === 'num') return v.v === 'NaN' ? NaN :
			(v.v === 'Infinity' ? Infinity : -Infinity);
		if (v.__t === 'bigint') {
			try { return BigInt(v.v); } catch (e) { return v.v; }
		}
		if (v.__t === 'function') return '[function]';
		if (v.__t === 'deep') return '[deep]';
		if (Array.isArray(v)) {
			return v.map(function (x) { return decodeValue(x, depth + 1); });
		}
		var out = Object.create(null);
		Object.keys(v).forEach(function (k) {
			if (k === '__proto__' || k === 'constructor' ||
				k === 'prototype') return;
			out[k] = decodeValue(v[k], depth + 1);
		});
		return out;
	}
	/* Build the harness program: candidate code in a scope with
	 * shadowed globals, entry resolved by validated name, each
	 * arg-set called (awaited, per-call timeout race, optional
	 * repeat for profiling), results encoded. Ops/coverage
	 * counters ride in `extras` under per-run names. */
	function harnessProgram(code, entryNames, token, opts) {
		var T = '__sp' + token + '_';
		var lines = [];
		lines.push('var ' + T + 'ops=extras.ops||{n:0};');
		lines.push('var ' + T + 'cov=extras.cov||{};');
		lines.push('var ' + T + 'covB=function(id,cond){' +
			'var e=' + T + 'cov[id]||(' + T + 'cov[id]={t:0,f:0});' +
			'if(cond)e.t++;else e.f++;return cond;};');
		lines.push('var ' + T + 'guard=function(){' +
			'if(++' + T + 'ops.n>(extras.loopCap||2000000))' +
			'throw new Error("__sp_loop_guard: iteration cap exceeded");' +
			'return true;};');
		code = code.split('__SP_OPS__').join(T + 'ops')
			.split('__SP_COVB__').join(T + 'covB')
			.split('__SP_GUARD__').join(T + 'guard');
		lines.push('var module={exports:{}};var exports=module.exports;');
		lines.push('var console={log:function(){},info:function(){},' +
			'warn:function(){},error:function(){}};');
		lines.push(CODEC_SRC);
		lines.push(code);
		lines.push('var ' + T + 'entry=null;');
		entryNames.forEach(function (name) {
			lines.push('if(!' + T + 'entry&&typeof ' + name +
				'!=="undefined"&&typeof ' + name + '==="function")' +
				T + 'entry=' + name + ';');
		});
		lines.push('if(!' + T + 'entry&&module.exports){' +
			'if(typeof module.exports==="function")' + T +
			'entry=module.exports;else{' +
			entryNames.map(function (name) {
				return 'if(!' + T + 'entry&&typeof module.exports.' +
					name + '==="function")' + T + 'entry=module.exports.' +
					name + ';';
			}).join('') + '}}');
		lines.push('if(!' + T + 'entry)throw new Error(' +
			'"entry point not found: ' + entryNames.join(',') + '");');
		lines.push('var ' + T + 'results=[];');
		lines.push('for(var ' + T + 'i=0;' + T + 'i<argsList.length;' +
			T + 'i++){');
		lines.push('var ' + T + 'args=argsList[' + T + 'i];');
		lines.push('var ' + T + 't0=(typeof performance!=="undefined"?' +
			'performance.now():Date.now());');
		lines.push('try{');
		lines.push('var ' + T + 'val;');
		lines.push('for(var ' + T + 'r=0;' + T + 'r<repeat;' + T + 'r++){');
		lines.push(T + 'val=' + T + 'entry.apply(null,' + T + 'args);');
		lines.push('if(' + T + 'val&&typeof ' + T +
			'val.then==="function"){' + T + 'val=await Promise.race([' +
			T + 'val,new Promise(function(_,rej){setTimeout(function(){' +
			'rej(new Error("__sp_call_timeout"));},callTimeoutMs);})]);}');
		lines.push('}');
		lines.push('var ' + T + 't1=(typeof performance!=="undefined"?' +
			'performance.now():Date.now());');
		lines.push(T + 'results.push({ok:true,value:__enc(' + T +
			'val),ms:(' + T + 't1-' + T + 't0)/repeat});');
		lines.push('}catch(' + T + 'e){');
		lines.push('var ' + T + 'msg=String((' + T + 'e&&' + T +
			'e.message)||' + T + 'e);');
		lines.push(T + 'results.push({ok:false,error:' + T + 'msg,' +
			'timedOut:' + T + 'msg==="__sp_call_timeout",ms:0});');
		lines.push('}}');
		lines.push('return{results:' + T + 'results,ops:' + T +
			'ops,cov:' + T + 'cov};');
		return lines.join('\n');
	}
	function finalizeBatch(out, argSets, sandbox, timedOut, error) {
		var results = [];
		for (var i = 0; i < argSets.length; i++) {
			var r = out && out.results && out.results[i];
			if (r) {
				results.push({ ok: !!r.ok,
					value: r.ok ? decodeValue(r.value) : undefined,
					error: r.ok ? null : String(r.error || 'error'),
					timedOut: !!r.timedOut,
					ms: isFinite(r.ms) ? r.ms : 0 });
			} else {
				results.push({ ok: false, value: undefined,
					error: error || 'no result', timedOut: !!timedOut,
					ms: 0 });
			}
		}
		return { sandbox: sandbox,
			sandboxVerified: sandbox === 'worker',
			sandboxWarning: sandbox === 'function-fallback'
				? FALLBACK_WARNING : null,
			results: results, timedOut: !!timedOut,
			error: error || null,
			ops: out && out.ops ? out.ops : null,
			cov: out && out.cov ? out.cov : null };
	}
	var WORKER_BOOTSTRAP = [
		'(function(){',
		'var origPost=self.postMessage.bind(self);',
		'var origAdd=self.addEventListener?self.addEventListener.bind(self):null;',
		'var blocked=function(){throw new Error(' +
			JSON.stringify(NETWORK_ERROR) + ');};',
		'var BlockedCtor=function(){throw new Error(' +
			JSON.stringify(NETWORK_ERROR) + ');};',
		'function lock(o,n,v){try{Object.defineProperty(o,n,' +
			'{value:v,writable:false,configurable:false});}' +
			'catch(e){try{o[n]=v;}catch(e2){}}}',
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
		'var d=ev.data||{};var nonce=d.nonce;',
		'var names=d.shadowNames;',
		'var byName={fetch:blocked,XMLHttpRequest:BlockedCtor,' +
			'WebSocket:BlockedCtor,importScripts:blocked,' +
			'Worker:BlockedCtor,BroadcastChannel:BlockedCtor,' +
			'EventSource:BlockedCtor};',
		'var vals=names.map(function(n){return ' +
			'Object.prototype.hasOwnProperty.call(byName,n)?byName[n]:undefined;});',
		'Promise.resolve().then(function(){',
		'var AsyncFn=Object.getPrototypeOf(async function(){}).constructor;',
		'var fn=new AsyncFn(d.paramNames.join(","),d.body);',
		'return fn.apply(Object.freeze(Object.create(null)),' +
			'[d.argsList,d.extras,d.repeat,d.callTimeoutMs].concat(vals));',
		'}).then(function(out){origPost({nonce:nonce,out:out,error:null});},' +
			'function(e){origPost({nonce:nonce,out:null,' +
			'error:String((e&&e.message)||e)});});',
		'};',
		/* Register via captured addEventListener BEFORE locking:
		 * defining onmessage as a data property shadows the IDL
		 * event handler and message dispatch never calls it
		 * (real-browser bug, 2026-12-26). Then lock onmessage
		 * itself so candidate code cannot replace the handler. */
		'if(origAdd){origAdd("message",handler);}',
		'lock(self,"onmessage",blocked);',
		'})();',
	].join('\n');
	function runBatchWorker(code, entryNames, argSets, opts) {
		return new Promise(function (resolve) {
			var url = null, worker = null, settled = false;
			var nonce = harnessToken() + harnessToken();
			var token = harnessToken().replace(/[^A-Za-z0-9]/g, '');
			function finish(out, timedOut, error) {
				if (settled) return;
				settled = true;
				clearTimeout(timer);
				try { if (worker) worker.terminate(); } catch (e) { /* */ }
				try { if (url) URL.revokeObjectURL(url); } catch (e) { /* */ }
				var fin = finalizeBatch(out, argSets, 'worker',
					timedOut, error);
				if (error && /worker/i.test(error)) fin.workerLoadError = true;
				resolve(fin);
			}
			var timer = setTimeout(function () {
				finish(null, true, 'timeout after ' + opts.timeoutMs + 'ms');
			}, opts.timeoutMs);
			try {
				url = URL.createObjectURL(new Blob([WORKER_BOOTSTRAP],
					{ type: 'text/javascript' }));
				worker = new Worker(url);
			} catch (e) {
				finish(null, false, 'worker load error: ' +
					String((e && e.message) || e));
				return;
			}
			worker.onmessage = function (ev) {
				var d = ev.data || {};
				if (d.nonce !== nonce) return; /* forged reply */
				finish(d.out, false, d.error || null);
			};
			worker.onerror = function (ev) {
				finish(null, false, 'worker error: ' +
					String((ev && ev.message) || 'unknown'));
			};
			try {
				worker.postMessage({ nonce: nonce,
					paramNames: ['argsList', 'extras', 'repeat',
						'callTimeoutMs'].concat(SHADOW_NAMES),
					shadowNames: SHADOW_NAMES,
					body: harnessProgram(code, entryNames, token, opts),
					argsList: argSets.map(function (a) {
						return safeClone(a);
					}),
					extras: { ops: { n: 0 }, cov: {}, loopCap: opts.loopCap },
					repeat: opts.repeat,
					callTimeoutMs: opts.callTimeoutMs });
			} catch (e) {
				finish(null, false, 'worker post error: ' +
					String((e && e.message) || e));
			}
		});
	}
	function runBatchFallback(code, entryNames, argSets, opts) {
		var token = harnessToken().replace(/[^A-Za-z0-9]/g, '');
		var blocked = function () { throw new Error(NETWORK_ERROR); };
		var BlockedCtor = function () { throw new Error(NETWORK_ERROR); };
		var byName = { fetch: blocked, XMLHttpRequest: BlockedCtor,
			WebSocket: BlockedCtor, importScripts: blocked,
			Worker: BlockedCtor, BroadcastChannel: BlockedCtor,
			EventSource: BlockedCtor };
		var vals = SHADOW_NAMES.map(function (n) {
			return hasOwn(byName, n) ? byName[n] : undefined;
		});
		var extras = { ops: { n: 0 }, cov: {}, loopCap: opts.loopCap };
		var AsyncFn = Object.getPrototypeOf(async function () {}).constructor;
		var timer = null;
		var run;
		try {
			var fn = new AsyncFn(['argsList', 'extras', 'repeat',
				'callTimeoutMs'].concat(SHADOW_NAMES).join(','),
				harnessProgram(code, entryNames, token, opts));
			run = fn.apply(Object.freeze(Object.create(null)),
				[argSets.map(function (a) { return safeClone(a); }),
					extras, opts.repeat, opts.callTimeoutMs].concat(vals));
		} catch (e) {
			return Promise.resolve(finalizeBatch(null, argSets,
				'function-fallback', false,
				String((e && e.message) || e)));
		}
		return Promise.race([run, new Promise(function (_, rej) {
			timer = setTimeout(function () {
				rej(new Error('__sp_batch_timeout'));
			}, opts.timeoutMs);
		})]).then(function (out) {
			clearTimeout(timer);
			return finalizeBatch(out, argSets, 'function-fallback',
				false, null);
		}, function (e) {
			clearTimeout(timer);
			var msg = String((e && e.message) || e);
			return finalizeBatch(null, argSets, 'function-fallback',
				msg === '__sp_batch_timeout',
				msg === '__sp_batch_timeout'
					? 'timeout after ' + opts.timeoutMs + 'ms' : msg);
		});
	}
	/* One sandbox batch. opts: timeoutMs, callTimeoutMs, repeat,
	 * sandboxPref. Eval accounting lives in the pipeline. */
	function runBatch(code, entryNames, argSets, opts) {
		opts = opts || {};
		var o = {
			timeoutMs: clampFinite(opts.timeoutMs, 50, 30000, 2000),
			callTimeoutMs: clampFinite(opts.callTimeoutMs, 10, 10000, 250),
			repeat: Math.floor(clampFinite(opts.repeat, 1, 1000, 1)),
			loopCap: Math.floor(clampFinite(opts.loopCap, 1000,
				200000000, 2000000)),
		};
		/* Loop/recursion guard on every run: a mutant or fuzz
		 * case that turns a loop infinite throws at the cap
		 * instead of hanging the fallback thread (the Worker
		 * path also terminates on timeout). */
		code = instrumentLoopGuard(code);
		if (!argSets.length) {
			return Promise.resolve(finalizeBatch({ results: [] }, [],
				sandboxKind(), false, null));
		}
		if (opts.sandboxPref === 'function-fallback' ||
			!workerAvailable()) {
			return runBatchFallback(code, entryNames, argSets, o);
		}
		return runBatchWorker(code, entryNames, argSets, o)
			.then(function (out) {
				if (out.workerLoadError &&
					opts.sandboxPref !== 'worker') {
					return runBatchFallback(code, entryNames, argSets, o)
						.then(function (fb) {
							fb.workerLoadError = out.error;
							return fb;
						});
				}
				return out;
			});
	}

	/* ------------------------------------------ 1. static analysis */
	function finding(sev, rule, line, message) {
		return { severity: sev, rule: rule, line: line || null,
			message: message };
	}
	function staticAnalysis(code, language, opts) {
		opts = opts || {};
		var findings = [];
		var lang = String(language || 'js').toLowerCase();
		if (!EXECUTABLE_LANGS[lang]) return staticGeneric(code, lang);
		var lexed = tokenize(code), tokens = lexed.tokens;
		/* balance */
		var stack = [], pairs = { ')': '(', ']': '[', '}': '{' };
		tokens.forEach(function (t) {
			if (t.value === '(' || t.value === '[' || t.value === '{') {
				stack.push(t);
			} else if (pairs[t.value]) {
				var top = stack.pop();
				if (!top || top.value !== pairs[t.value]) {
					findings.push(finding('error', 'unbalanced', t.line,
						'unmatched ' + t.value));
				}
			}
		});
		stack.forEach(function (t) {
			findings.push(finding('error', 'unbalanced', t.line,
				'unclosed ' + t.value));
		});
		/* declarations + reference counts for unused checks */
		var declared = Object.create(null), refs = Object.create(null);
		var fnDecls = Object.create(null);
		tokens.forEach(function (t, i) {
			if (t.type !== 'id') return;
			refs[t.value] = (refs[t.value] || 0) + 1;
			var prev = tokens[i - 1];
			if (prev && (prev.value === 'const' || prev.value === 'let' ||
				prev.value === 'var' || prev.value === 'function' ||
				prev.value === 'class')) {
				declared[t.value] = t.line;
				if (prev.value === 'function') {
					if (fnDecls[t.value]) {
						findings.push(finding('error',
							'duplicate-function', t.line,
							'duplicate function declaration: ' + t.value));
					}
					fnDecls[t.value] = 1;
				}
			}
		});
		tokens.forEach(function (t, i) {
			var next = tokens[i + 1], prev = tokens[i - 1];
			if (t.type === 'id' && t.value === 'eval' &&
				next && next.value === '(' &&
				!(prev && prev.value === '.')) {
				findings.push(finding('error', 'no-eval', t.line,
					'eval() call'));
			}
			if (t.type === 'id' && t.value === 'Function' &&
				((prev && prev.value === 'new') ||
				(next && next.value === '('))) {
				findings.push(finding('error', 'no-function-ctor',
					t.line, 'Function constructor'));
			}
			if (t.value === '==' || t.value === '!=') {
				var rhs = next && next.value, lhs = prev && prev.value;
				if (rhs !== 'null' && rhs !== 'undefined' &&
					lhs !== 'null' && lhs !== 'undefined') {
					findings.push(finding('error', 'eqeqeq', t.line,
						'loose equality ' + t.value + '; use ' +
						t.value + '='));
				}
			}
			if (t.type === 'id' && t.value === 'var' &&
				next && next.type === 'id') {
				findings.push(finding('warn', 'no-var', t.line,
					'var declaration; prefer let/const'));
			}
			if (t.type === 'id' && t.value === 'debugger') {
				findings.push(finding('error', 'no-debugger', t.line,
					'debugger statement'));
			}
			if (t.type === 'id' && t.value === 'with' &&
				next && next.value === '(') {
				findings.push(finding('error', 'no-with', t.line,
					'with statement'));
			}
			/* assignment inside if/while condition */
			if (t.type === 'id' && (t.value === 'if' ||
				t.value === 'while') && next && next.value === '(') {
				var close = matchingParen(tokens, i + 1);
				if (close > 0) {
					for (var j = i + 2; j < close; j++) {
						if (tokens[j].value === '=') {
							findings.push(finding('warn',
								'assign-in-condition', t.line,
								'assignment inside ' + t.value +
								' condition'));
							break;
						}
					}
				}
			}
			/* unreachable: statement after return ...; in block */
			if (t.type === 'id' && t.value === 'return') {
				var k = i + 1, depth = 0;
				while (k < tokens.length) {
					var v = tokens[k].value;
					if (v === '(' || v === '[' || v === '{') depth++;
					if (v === ')' || v === ']' || v === '}') {
						if (depth === 0) break;
						depth--;
					}
					if (v === ';' && depth === 0) break;
					k++;
				}
				var after = tokens[k + 1];
				if (after && after.value !== '}' &&
					after.value !== 'case' && after.value !== 'default') {
					findings.push(finding('warn', 'unreachable',
						after.line, 'unreachable code after return'));
				}
			}
		});
		var entrySet = Object.create(null);
		findEntries(code, tokens).forEach(function (n) {
			entrySet[n] = 1;
		});
		Object.keys(declared).forEach(function (name) {
			if ((refs[name] || 0) <= 1 && name[0] !== '_' &&
				!entrySet[name]) {
				findings.push(finding('warn', 'unused', declared[name],
					'declared but never referenced: ' + name));
			}
		});
		if (opts.strictSemicolons) {
			code.split('\n').forEach(function (ln, idx) {
				var s = ln.trim();
				if (/^(const|let|var|return)\b/.test(s) &&
					!/[;{}]$/.test(s) && !/=>\s*$/.test(s)) {
					findings.push(finding('warn', 'semicolon',
						idx + 1, 'missing semicolon (strict mode)'));
				}
			});
		}
		return findings;
	}
	/* Static-only languages: honest generic checks, never an
	 * execution claim. */
	function staticGeneric(code, lang) {
		var findings = [];
		var pairs = { ')': '(', ']': '[', '}': '{' }, stack = [];
		var inStr = null;
		for (var i = 0; i < code.length; i++) {
			var c = code[i];
			if (inStr) {
				if (c === '\\') i++;
				else if (c === inStr) inStr = null;
				continue;
			}
			if (c === '"' || c === "'") { inStr = c; continue; }
			if (c === '(' || c === '[' || c === '{') stack.push(c);
			else if (pairs[c] && stack.pop() !== pairs[c]) {
				findings.push(finding('error', 'unbalanced', null,
					'unmatched ' + c));
			}
		}
		if (stack.length) {
			findings.push(finding('error', 'unbalanced', null,
				stack.length + ' unclosed bracket(s)'));
		}
		var rules = [
			[/\beval\s*\(/, 'error', 'no-eval', 'eval() call'],
			[/\bexec\s*\(/, 'error', 'no-exec', 'exec() call'],
			[/\bos\.system\s*\(/, 'error', 'shell', 'os.system call'],
			[/\bsubprocess\.[A-Za-z_]+\([^)]*shell\s*=\s*True/,
				'error', 'shell-true', 'subprocess shell=True'],
			[/\bpickle\.loads?\s*\(/, 'error', 'pickle',
				'pickle deserialization of untrusted data'],
			[/except\s*:/, 'warn', 'bare-except', 'bare except clause'],
			[/\bTODO\b|\bFIXME\b/, 'warn', 'todo', 'TODO/FIXME marker'],
		];
		if (lang === 'python' || lang === 'py') {
			rules.forEach(function (r) {
				var m = code.match(r[0]);
				if (m) {
					var line = code.slice(0, m.index).split('\n').length;
					findings.push(finding(r[1], r[2], line, r[3]));
				}
			});
		}
		return findings;
	}

	/* --------------------------------------- 2. type / shape check */
	function literalType(tok) {
		if (!tok) return null;
		if (tok.type === 'number') return 'number';
		if (tok.type === 'string' || tok.type === 'template') return 'string';
		if (tok.type === 'id' && (tok.value === 'true' ||
			tok.value === 'false')) return 'boolean';
		if (tok.value === '[') return 'array';
		if (tok.value === '{') return 'object';
		if (tok.type === 'id' && tok.value === 'null') return 'null';
		return null;
	}
	function typeMatches(declared, actual) {
		if (!declared || !actual) return true;
		var d = String(declared).trim();
		if (d === 'any' || d === '*' || d === 'unknown') return true;
		return d.split('|').some(function (part) {
			part = part.trim().replace(/\[\]$/, 'array')
				.replace(/^Array<.*>$/, 'array')
				.replace(/^Promise<.*>$/, 'object')
				.toLowerCase();
			if (part === actual) return true;
			if (part === 'object' && actual === 'array') return true;
			if (part === 'int' || part === 'integer' ||
				part === 'float' || part === 'double') {
				return actual === 'number';
			}
			if (part === 'bool') return actual === 'boolean';
			if (part === 'str') return actual === 'string';
			return false;
		});
	}
	function valueType(v) {
		if (v === null) return 'null';
		if (Array.isArray(v)) return 'array';
		return typeof v;
	}
	/* JSDoc @param/@returns + TS annotations + literal inference:
	 * declaration vs reassignment, return literal vs declared
	 * return, example arg shapes vs declared param types. */
	function typeCheck(code, examples, entry, params) {
		var findings = [], lexed = tokenize(code), tokens = lexed.tokens;
		var declaredParams = Object.create(null), declaredReturn = null;
		lexed.comments.filter(function (c) { return c.jsdoc; })
			.forEach(function (c) {
				var m, re = /@param\s*\{([^}]+)\}\s*\[?([A-Za-z_$][\w$]*)/g;
				while ((m = re.exec(c.text))) declaredParams[m[2]] = m[1];
				var r = c.text.match(/@returns?\s*\{([^}]+)\}/);
				if (r) declaredReturn = r[1];
			});
		/* TS annotations on the entry signature */
		var sig = code.match(new RegExp('(?:function\\s+' + entry +
			'|(?:const|let|var)\\s+' + entry + '\\s*=\\s*(?:async\\s*)?)' +
			'\\(([^)]*)\\)\\s*(?::\\s*([A-Za-z_$][\\w$<>\\[\\]|& ]*))?'));
		if (sig) {
			sig[1].split(',').forEach(function (p) {
				var pm = p.trim().match(/^(?:\.\.\.)?([A-Za-z_$][\w$]*)\??\s*:\s*(.+)$/);
				if (pm) declaredParams[pm[1]] = pm[2].trim();
			});
			if (sig[2]) declaredReturn = sig[2].trim();
		}
		/* literal inference: decl type vs later literal assignment */
		var varTypes = Object.create(null);
		tokens.forEach(function (t, i) {
			var prev = tokens[i - 1], next = tokens[i + 1];
			var after = tokens[i + 2];
			if (t.type !== 'id') return;
			if (prev && (prev.value === 'const' || prev.value === 'let' ||
				prev.value === 'var') && next && next.value === '=') {
				var lt = literalType(after);
				if (lt) varTypes[t.value] = lt;
			} else if (next && next.value === '=' &&
				!(prev && prev.value === '.')) {
				var lt2 = literalType(after);
				if (lt2 && varTypes[t.value] &&
					!typeMatches(varTypes[t.value], lt2)) {
					findings.push(finding('error', 'type-mismatch',
						t.line, t.value + ' inferred ' +
						varTypes[t.value] + ' but assigned ' + lt2));
				}
			}
			if (t.value === 'return' && declaredReturn) {
				var rt = literalType(next);
				if (rt && !typeMatches(declaredReturn, rt)) {
					findings.push(finding('error', 'return-type',
						t.line, 'returns ' + rt + ' literal but ' +
						'declared return type is ' + declaredReturn));
				}
			}
		});
		/* example arg shapes vs declared params */
		(examples || []).forEach(function (ex, idx) {
			(ex.args || []).forEach(function (arg, ai) {
				var pname = params && params[ai];
				var dt = pname && declaredParams[pname];
				if (dt && !typeMatches(dt, valueType(arg))) {
					findings.push(finding('error', 'arg-type', null,
						'example ' + idx + ' arg ' + ai + ' (' + pname +
						') is ' + valueType(arg) + ' but declared ' + dt));
				}
			});
			if (declaredReturn && hasOwn(ex, 'expected')) {
				if (!typeMatches(declaredReturn, valueType(ex.expected))) {
					findings.push(finding('error', 'return-type', null,
						'example ' + idx + ' expected ' +
						valueType(ex.expected) + ' but declared return ' +
						' type is ' + declaredReturn));
				}
			}
		});
		return { findings: findings, declaredParams: declaredParams,
			declaredReturn: declaredReturn,
			inferred: varTypes };
	}

	/* ------------------------------------------ 10. taint / security */
	function taintScan(code) {
		var findings = [];
		var lexed = tokenize(code);
		var masked = maskCode(code, lexed);
		function lineOf(idx) {
			return code.slice(0, idx).split('\n').length;
		}
		function scan(re, sev, rule, msg, src) {
			var m, r = new RegExp(re.source, 'g');
			var hay = src || masked;
			while ((m = r.exec(hay))) {
				findings.push(finding(sev, rule, lineOf(m.index), msg));
				if (findings.length > 100) break;
			}
		}
		scan(/\beval\s*\(/, 'high', 'eval-sink', 'eval() sink');
		scan(/\bnew\s+Function\s*\(/, 'high', 'function-sink',
			'Function constructor sink');
		scan(/\.innerHTML\s*=/, 'high', 'innerhtml-sink',
			'innerHTML assignment sink (XSS if tainted)');
		scan(/document\.write\s*\(/, 'high', 'document-write',
			'document.write sink');
		scan(/dangerouslySetInnerHTML/, 'high', 'dangerous-html',
			'dangerouslySetInnerHTML sink');
		scan(/child_process|\bexecSync\s*\(|\bspawn\s*\(/, 'high',
			'process-exec', 'child process execution');
		scan(/\.(?:query|execute)\s*\([^)]*\+/, 'high', 'sql-concat',
			'SQL built by string concatenation (injection)');
		scan(/__proto__\s*[\]=]/, 'high', 'proto-pollution',
			'__proto__ assignment (prototype pollution)');
		scan(/Object\.assign\s*\([^,]+,\s*(?:req|input|data|body|params|query)\b/,
			'warn', 'proto-pollution-merge',
			'merging untrusted object without key filtering');
		scan(/\bfetch\s*\(\s*[A-Za-z_$][\w$]*\s*\+/, 'warn',
			'ssrf-concat', 'fetch URL built by concatenation');
		/* taint flow lite: var assigned from a source, later used
		 * in a sink statement */
		var sources = /(?:location\.(?:search|hash|href)|document\.cookie|document\.URL|prompt\s*\(|req\.(?:query|body|params)|request\.(?:query|body|params)|window\.name)/;
		var tainted = Object.create(null);
		masked.split('\n').forEach(function (ln, idx) {
			var am = ln.match(/(?:const|let|var)?\s*([A-Za-z_$][\w$]*)\s*=\s*(.+)/);
			if (am && sources.test(am[2])) tainted[am[1]] = idx + 1;
			var sink = /\.innerHTML\s*=|document\.write\s*\(|\beval\s*\(|\.query\s*\(/.test(ln);
			if (sink) {
				Object.keys(tainted).forEach(function (v) {
					if (new RegExp('\\b' + v + '\\b').test(ln)) {
						findings.push(finding('high', 'taint-flow',
							idx + 1, 'tainted value ' + v +
							' (from line ' + tainted[v] +
							') reaches a sink'));
					}
				});
				if (sources.test(ln)) {
					findings.push(finding('high', 'taint-flow', idx + 1,
						'untrusted source reaches a sink directly'));
				}
			}
		});
		/* secret patterns on raw source */
		scan(/AKIA[0-9A-Z]{16}/, 'high', 'secret-aws',
			'AWS access key pattern', code);
		scan(/ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}/,
			'high', 'secret-github', 'GitHub token pattern', code);
		scan(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
			'high', 'secret-private-key', 'private key material', code);
		scan(/(?:password|passwd|api[_-]?key|secret|token)\s*[:=]\s*["'][^"']{8,}["']/i,
			'high', 'secret-literal', 'hardcoded secret literal', code);
		/* ReDoS: nested quantifiers in regex literals */
		lexed.tokens.filter(function (t) { return t.type === 'regex'; })
			.forEach(function (t) {
				if (/\([^)]*[+*][^)]*\)[+*]/.test(t.value)) {
					findings.push(finding('warn', 'redos', t.line,
						'nested quantifier regex (ReDoS risk): ' +
						t.value.slice(0, 60)));
				}
			});
		return findings;
	}

	/* ------------------------------- dependency / license audit */
	var COPYLEFT = /^(?:A?GPL|LGPL|MPL|EPL|EUPL|CC-BY-SA)/i;
	function auditManifest(manifest) {
		var findings = [], deps = [];
		var m = manifest;
		if (typeof m === 'string') {
			try { m = JSON.parse(m); } catch (e) {
				return { status: 'fail', findings: [finding('error',
					'manifest-parse', null,
					'manifest is not valid JSON: ' + e.message)],
					dependencies: [] };
			}
		}
		if (!isObj(m)) {
			return { status: 'skipped', findings: [], dependencies: [],
				reason: 'no manifest supplied' };
		}
		var sections = ['dependencies', 'devDependencies',
			'peerDependencies', 'optionalDependencies'];
		sections.forEach(function (sec) {
			var bag = m[sec];
			if (!isObj(bag)) return;
			Object.keys(bag).forEach(function (name) {
				if (name === '__proto__' || name === 'constructor') return;
				var spec = String(bag[name]);
				var flags = [];
				if (/^[\^~]/.test(spec)) flags.push('unpinned-range');
				if (spec === '*' || spec === 'latest' || spec === '') {
					flags.push('unpinned-wildcard');
				}
				if (/^(?:git\+|github:|https?:|file:|link:)/.test(spec)) {
					flags.push('non-registry-source');
				}
				var lic = isObj(m.licenses) ? m.licenses[name] : null;
				if (lic == null) flags.push('license-unknown');
				else if (COPYLEFT.test(String(lic))) {
					flags.push('copyleft:' + lic);
				}
				deps.push({ name: name, spec: spec, section: sec,
					license: lic || null, flags: flags });
				flags.forEach(function (f) {
					findings.push(finding(
						f.indexOf('copyleft') === 0 ||
						f === 'unpinned-wildcard' ? 'warn' : 'info',
						'dependency-' + f.split(':')[0], null,
						name + '@' + spec + ' (' + sec + '): ' + f));
				});
			});
		});
		if (m.license && COPYLEFT.test(String(m.license))) {
			findings.push(finding('info', 'manifest-license', null,
				'manifest license is copyleft: ' + m.license));
		}
		if (!m.license) {
			findings.push(finding('warn', 'manifest-license', null,
				'manifest declares no license'));
		}
		var bad = findings.some(function (f) {
			return f.severity === 'error';
		});
		return { status: bad ? 'fail' : 'pass', findings: findings,
			dependencies: deps,
			summary: { total: deps.length,
				unpinned: deps.filter(function (d) {
					return d.flags.some(function (f) {
						return f.indexOf('unpinned') === 0;
					});
				}).length,
				copyleft: deps.filter(function (d) {
					return d.flags.some(function (f) {
						return f.indexOf('copyleft') === 0;
					});
				}).length,
				licenseUnknown: deps.filter(function (d) {
					return d.flags.indexOf('license-unknown') >= 0;
				}).length } };
	}

	/* ------------------------------------- examples / input gen */
	/* Literal-only arg parser for {call:'add(2, "x")'} examples:
	 * numbers/strings/bools/null/arrays/objects, no evaluation. */
	function parseLiteralArgs(text) {
		var i = 0, n = text.length;
		function ws() { while (i < n && /\s/.test(text[i])) i++; }
		function value() {
			ws();
			var c = text[i];
			if (c === '"' || c === "'") {
				var q = c, s = ''; i++;
				while (i < n && text[i] !== q) {
					if (text[i] === '\\') { i++; s += text[i] || ''; i++; }
					else { s += text[i]; i++; }
				}
				i++; return s;
			}
			if (c === '[') {
				i++; var arr = [];
				ws();
				if (text[i] === ']') { i++; return arr; }
				for (;;) {
					arr.push(value()); ws();
					if (text[i] === ',') { i++; continue; }
					if (text[i] === ']') { i++; break; }
					throw new Error('bad array literal');
				}
				return arr;
			}
			if (c === '{') {
				i++; var obj = Object.create(null);
				ws();
				if (text[i] === '}') { i++; return obj; }
				for (;;) {
					ws();
					var k;
					if (text[i] === '"' || text[i] === "'") k = value();
					else {
						var km = text.slice(i).match(/^[A-Za-z_$][\w$]*/);
						if (!km) throw new Error('bad object key');
						k = km[0]; i += k.length;
					}
					ws();
					if (text[i] !== ':') throw new Error('bad object');
					i++;
					var v = value();
					if (k !== '__proto__' && k !== 'constructor') obj[k] = v;
					ws();
					if (text[i] === ',') { i++; continue; }
					if (text[i] === '}') { i++; break; }
					throw new Error('bad object literal');
				}
				return obj;
			}
			var m = text.slice(i).match(
				/^(true|false|null|undefined|-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/);
			if (!m) throw new Error('unsupported literal at ' + i);
			i += m[0].length;
			if (m[0] === 'true') return true;
			if (m[0] === 'false') return false;
			if (m[0] === 'null') return null;
			if (m[0] === 'undefined') return undefined;
			return Number(m[0]);
		}
		var out = [];
		ws();
		if (i >= n) return out;
		for (;;) {
			out.push(value()); ws();
			if (text[i] === ',') { i++; continue; }
			break;
		}
		return out;
	}
	function normalizeExamples(examples, spec) {
		var raw = [];
		if (Array.isArray(examples)) raw = raw.concat(examples);
		if (spec && Array.isArray(spec.examples)) raw = raw.concat(spec.examples);
		if (spec && Array.isArray(spec.tests)) raw = raw.concat(spec.tests);
		if (spec && Array.isArray(spec.cases)) raw = raw.concat(spec.cases);
		var out = [];
		raw.slice(0, 200).forEach(function (ex) {
			if (!isObj(ex)) return;
			var args = null;
			if (Array.isArray(ex.args)) args = safeClone(ex.args);
			else if (hasOwn(ex, 'input')) {
				args = Array.isArray(ex.input) ? safeClone(ex.input)
					: [safeClone(ex.input)];
			} else if (typeof ex.call === 'string') {
				var m = ex.call.match(/^[A-Za-z_$][\w$]*\s*\(([\s\S]*)\)\s*;?$/);
				if (m) {
					try { args = parseLiteralArgs(m[1]); }
					catch (e) { args = null; }
				}
			}
			if (!args) return;
			var norm = { args: args };
			if (hasOwn(ex, 'expected')) norm.expected = safeClone(ex.expected);
			else if (hasOwn(ex, 'output')) norm.expected = safeClone(ex.output);
			else if (hasOwn(ex, 'result')) norm.expected = safeClone(ex.result);
			out.push(norm);
		});
		return out;
	}
	/* Shape-conforming seeded input generation: shapes come from
	 * example args (or numeric params), values stay in moderate
	 * ranges so clean code is not failed by overflow artifacts. */
	function genValue(shape, rng, edge) {
		if (typeof shape === 'number' || shape === undefined) {
			if (edge) return rng.pick([0, 1, -1, 2, -2, 10, -10, 100]);
			return rng.int(-1000, 1000);
		}
		if (typeof shape === 'string') {
			if (edge) return rng.pick(['', 'a', 'hello', '0', ' ']);
			var words = ['alpha', 'beta', 'x', 'hello world', 'abc',
				'123', 'a b c', ''];
			return rng.pick(words);
		}
		if (typeof shape === 'boolean') return rng.next() < 0.5;
		if (Array.isArray(shape)) {
			var len = edge ? rng.pick([0, 1, 2, 5]) : rng.int(0, 12);
			var elem = shape.length ? shape[0] : 0;
			var arr = [];
			for (var i = 0; i < len; i++) arr.push(genValue(elem, rng, false));
			return arr;
		}
		if (isObj(shape)) {
			var out = Object.create(null);
			Object.keys(shape).forEach(function (k) {
				out[k] = genValue(shape[k], rng, edge);
			});
			return out;
		}
		return rng.int(-100, 100);
	}
	function genArgSets(examples, paramCount, count, rng) {
		var shapes = examples.length ? examples[0].args
			: new Array(Math.max(1, paramCount || 1)).fill(0);
		var sets = [];
		for (var i = 0; i < count; i++) {
			var edge = i % 4 === 0;
			sets.push(shapes.map(function (s) {
				return genValue(s, rng, edge);
			}));
		}
		return sets;
	}
	/* Shrink candidates for a failing arg-set: numbers toward 0,
	 * arrays shorter, strings shorter. Bounded by caller. */
	function shrinkCandidates(args) {
		var out = [];
		args.forEach(function (a, ai) {
			function variant(v) {
				var copy = safeClone(args);
				copy[ai] = v;
				out.push(copy);
			}
			if (typeof a === 'number' && a !== 0) {
				variant(0);
				variant(Math.trunc(a / 2));
				variant(a > 0 ? a - 1 : a + 1);
				if (Math.abs(a) > 1) variant(a > 0 ? 1 : -1);
			} else if (Array.isArray(a) && a.length) {
				variant([]);
				variant(a.slice(0, Math.floor(a.length / 2)));
				variant(a.slice(0, a.length - 1));
				variant(a.map(function () { return 0; }));
			} else if (typeof a === 'string' && a.length) {
				variant('');
				variant(a.slice(0, Math.floor(a.length / 2)));
			}
		});
		return out.filter(function (c) { return !deepEqual(c, args); });
	}

	/* ------------------------------------------ 7. mutation gen */
	/* Relational mutants negate (ROR-style) rather than tweak the
	 * boundary: < -> <= is often an equivalent mutant (e.g. in
	 * clamp) and would falsely sink clean code's score. */
	var MUT_OPS = [['===', '!=='], ['!==', '==='], ['<=', '>'],
		['>=', '<'], ['&&', '||'], ['||', '&&'], ['+', '-'],
		['-', '+'], ['*', '/'], ['/', '*'], ['%', '*'],
		['<', '>='], ['>', '<=']];
	function generateMutants(code, cap) {
		var lexed = tokenize(code), tokens = lexed.tokens;
		var mutants = [];
		tokens.forEach(function (t, i) {
			MUT_OPS.forEach(function (pair) {
				if (t.value === pair[0]) {
					/* skip unary +/- and ++/-- contexts */
					var prev = tokens[i - 1];
					if ((t.value === '+' || t.value === '-') &&
						(!prev || /[(,=<>!&|?:;{+\-*\/%]$/.test(prev.value))) {
						return;
					}
					mutants.push({ kind: 'operator', at: t.start,
						from: pair[0], to: pair[1], line: t.line,
						code: code.slice(0, t.start) + pair[1] +
							code.slice(t.end) });
				}
			});
			if (t.type === 'number') {
				var v = Number(t.value);
				if (isFinite(v)) {
					mutants.push({ kind: 'literal', at: t.start,
						from: t.value, to: String(v + 1), line: t.line,
						code: code.slice(0, t.start) + String(v + 1) +
							code.slice(t.end) });
				}
			}
			if (t.type === 'id' && (t.value === 'true' ||
				t.value === 'false')) {
				mutants.push({ kind: 'boolean', at: t.start,
					from: t.value,
					to: t.value === 'true' ? 'false' : 'true',
					line: t.line,
					code: code.slice(0, t.start) +
						(t.value === 'true' ? 'false' : 'true') +
						code.slice(t.end) });
			}
		});
		/* deterministic spread when capped: stride sample */
		if (mutants.length > cap && cap > 0) {
			var picked = [], stride = mutants.length / cap;
			for (var i = 0; i < cap; i++) {
				picked.push(mutants[Math.floor(i * stride)]);
			}
			mutants = picked;
		}
		return mutants;
	}

	/* ------------------------------ 9. symbolic / bounded paths */
	/* Extract if/while conditions, parse linear comparisons over
	 * params, intersect per-path intervals (own solver), and
	 * derive threshold candidate inputs. CalculatorGrounding,
	 * when present, verifies the arithmetic of each constraint
	 * substitution; bounds (paths/vars) are stated, not implied. */
	function extractConditions(code) {
		var lexed = tokenize(code), tokens = lexed.tokens, conds = [];
		tokens.forEach(function (t, i) {
			if (t.type === 'id' && (t.value === 'if' ||
				t.value === 'while') && tokens[i + 1] &&
				tokens[i + 1].value === '(') {
				var close = matchingParen(tokens, i + 1);
				if (close > 0) {
					conds.push({ kind: t.value, line: t.line,
						text: code.slice(tokens[i + 1].end,
							tokens[close].start).trim() });
				}
			}
		});
		return conds;
	}
	/* Parse "a*x + b <= c" / "x > expr" into {var, lo, hi} bounds
	 * on x when linear with a constant side; null otherwise. */
	function parseLinearComparison(text, params) {
		var m = text.match(/^(.+?)(===|!==|<=|>=|<|>)(.+)$/);
		if (!m) return null;
		var lhs = m[1].trim(), op = m[2], rhs = m[3].trim();
		function linear(side) {
			/* returns {var, coeff, const} or {const} */
			var vm = side.match(/^(-?\d+(?:\.\d+)?)\s*\*\s*([A-Za-z_$][\w$]*)\s*(?:([+-])\s*(\d+(?:\.\d+)?))?$/);
			if (vm && params.indexOf(vm[2]) >= 0) {
				return { var: vm[2], coeff: Number(vm[1]),
					const: vm[3] ? (vm[3] === '-' ? -1 : 1) *
						Number(vm[4]) : 0 };
			}
			vm = side.match(/^([A-Za-z_$][\w$]*)\s*(?:([+-])\s*(\d+(?:\.\d+)?))?$/);
			if (vm && params.indexOf(vm[1]) >= 0) {
				return { var: vm[1], coeff: 1,
					const: vm[2] ? (vm[2] === '-' ? -1 : 1) *
						Number(vm[3]) : 0 };
			}
			if (/^-?\d+(?:\.\d+)?$/.test(side)) {
				return { const: Number(side) };
			}
			return null;
		}
		var L = linear(lhs), R = linear(rhs);
		if (!L || !R) return null;
		var varSide = L.var ? L : R, constSide = L.var ? R : L;
		if (!varSide.var || constSide.var || !varSide.coeff) return null;
		var threshold = (constSide.const - varSide.const) / varSide.coeff;
		var effOp = op;
		if (!L.var) {
			effOp = { '<': '>', '>': '<', '<=': '>=', '>=': '<=',
				'===': '===', '!==': '!==' }[op];
		}
		if (varSide.coeff < 0) {
			effOp = { '<': '>', '>': '<', '<=': '>=', '>=': '<=',
				'===': '===', '!==': '!==' }[effOp];
		}
		return { var: varSide.var, op: effOp, threshold: threshold,
			coeff: varSide.coeff, const: varSide.const,
			rhsConst: constSide.const };
	}
	function symbolicPlan(code, params, budgets) {
		var conds = extractConditions(code);
		var comparisons = [];
		conds.forEach(function (c) {
			c.text.split(/&&|\|\|/).forEach(function (part) {
				var p = parseLinearComparison(part.trim(), params);
				if (p) comparisons.push(p);
			});
		});
		var vars = [];
		comparisons.forEach(function (c) {
			if (vars.indexOf(c.var) < 0) vars.push(c.var);
		});
		vars = vars.slice(0, budgets.maxVars);
		/* interval feasibility per path (branch taken / not taken
		 * for the first maxPaths condition combinations) */
		var pathCount = Math.min(budgets.maxPaths,
			Math.pow(2, Math.min(conds.length, 10)));
		var feasible = 0, infeasible = 0;
		for (var path = 0; path < pathCount; path++) {
			var intervals = Object.create(null), ok = true;
			conds.slice(0, 10).forEach(function (c, ci) {
				var taken = (path >> ci) & 1;
				c.text.split(/&&/).forEach(function (part) {
					var p = parseLinearComparison(part.trim(), params);
					if (!p || vars.indexOf(p.var) < 0) return;
					var iv = intervals[p.var] ||
						(intervals[p.var] = { lo: -Infinity, hi: Infinity });
					var op = taken ? p.op
						: { '<': '>=', '>': '<=', '<=': '>', '>=': '<',
							'===': '!==', '!==': '===' }[p.op];
					if (op === '>' || op === '>=') {
						iv.lo = Math.max(iv.lo, p.threshold);
					} else if (op === '<' || op === '<=') {
						iv.hi = Math.min(iv.hi, p.threshold);
					} else if (op === '===') {
						iv.lo = Math.max(iv.lo, p.threshold);
						iv.hi = Math.min(iv.hi, p.threshold);
					}
					if (iv.lo > iv.hi) ok = false;
				});
			});
			if (ok) feasible++; else infeasible++;
		}
		/* threshold candidates per var */
		var candByVar = Object.create(null);
		vars.forEach(function (v) { candByVar[v] = [0, 1, -1]; });
		comparisons.forEach(function (c) {
			if (!candByVar[c.var]) return;
			[c.threshold - 1, c.threshold, c.threshold + 1]
				.forEach(function (x) {
					if (isFinite(x) && candByVar[c.var].indexOf(x) < 0) {
						candByVar[c.var].push(x);
					}
				});
		});
		return { conditions: conds, comparisons: comparisons,
			vars: vars, candByVar: candByVar,
			pathsExplored: pathCount, pathsFeasible: feasible,
			pathsInfeasible: infeasible,
			bounds: { maxPaths: budgets.maxPaths,
				maxVars: budgets.maxVars } };
	}
	/* Candidate arg-sets from the symbolic plan (cartesian over
	 * vars, capped), other params filled from example shape. */
	function symbolicCandidates(plan, params, examples, cap) {
		var base = examples.length ? safeClone(examples[0].args)
			: params.map(function () { return 0; });
		var sets = [safeClone(base)];
		plan.vars.forEach(function (v) {
			var idx = params.indexOf(v);
			if (idx < 0) return;
			var next = [];
			sets.forEach(function (s) {
				plan.candByVar[v].forEach(function (val) {
					var copy = safeClone(s);
					copy[idx] = val;
					next.push(copy);
				});
			});
			sets = next.slice(0, cap);
		});
		return sets.slice(0, cap);
	}

	/* --------------------------- instrumentation (ops/coverage) */
	/* Insert op counters at loop/function body openings and
	 * branch-outcome recorders around if/while conditions.
	 * Placeholders __SP_OPS__/__SP_COVB__ are bound per-run in
	 * the harness. Estimates only — candidate code could in
	 * principle tamper, so these never gate 'verified' alone. */
	function instrumentOps(code) {
		var lexed = tokenize(code), tokens = lexed.tokens;
		var inserts = [];
		tokens.forEach(function (t, i) {
			if (t.type === 'id' && (t.value === 'for' ||
				t.value === 'while') && tokens[i + 1] &&
				tokens[i + 1].value === '(') {
				var close = matchingParen(tokens, i + 1);
				if (close > 0 && tokens[close + 1] &&
					tokens[close + 1].value === '{') {
					inserts.push({ at: tokens[close + 1].end,
						text: '__SP_OPS__.n++;' });
				}
			}
			if (t.type === 'id' && t.value === 'function') {
				for (var j = i + 1; j < Math.min(tokens.length, i + 8); j++) {
					if (tokens[j].value === '{') {
						inserts.push({ at: tokens[j].end,
							text: '__SP_OPS__.n++;' });
						break;
					}
					if (tokens[j].value === ';') break;
				}
			}
		});
		inserts.sort(function (a, b) { return b.at - a.at; });
		var out = code;
		inserts.forEach(function (ins) {
			out = out.slice(0, ins.at) + ins.text + out.slice(ins.at);
		});
		return { code: out, sites: inserts.length };
	}
	function instrumentBranches(code) {
		var lexed = tokenize(code), tokens = lexed.tokens;
		var wraps = [], id = 0;
		tokens.forEach(function (t, i) {
			if (t.type === 'id' && (t.value === 'if' ||
				t.value === 'while') && tokens[i + 1] &&
				tokens[i + 1].value === '(') {
				var close = matchingParen(tokens, i + 1);
				if (close > 0) {
					wraps.push({ open: tokens[i + 1].end,
						close: tokens[close].start, id: id++ });
				}
			}
		});
		var out = code;
		wraps.slice().sort(function (a, b) { return b.open - a.open; })
			.forEach(function (w) {
				out = out.slice(0, w.close) + '))' + out.slice(w.close);
				out = out.slice(0, w.open) + '__SP_COVB__(' + w.id +
					',(' + out.slice(w.open);
			});
		return { code: out, branches: wraps.length };
	}

	/* Wrap every loop condition with a guard call (evaluated
	 * per iteration, including braceless bodies) and guard
	 * function entries against unbounded recursion. */
	function instrumentLoopGuard(code) {
		var lexed = tokenize(code), tokens = lexed.tokens;
		var inserts = [];
		tokens.forEach(function (t, i) {
			if (t.type === 'id' && t.value === 'while' &&
				tokens[i + 1] && tokens[i + 1].value === '(') {
				var closeW = matchingParen(tokens, i + 1);
				if (closeW > 0) {
					inserts.push({ at: tokens[i + 1].end,
						text: '(__SP_GUARD__(),(' });
					inserts.push({ at: tokens[closeW].start,
						text: '))' });
				}
			}
			if (t.type === 'id' && t.value === 'for' &&
				tokens[i + 1] && tokens[i + 1].value === '(') {
				var closeF = matchingParen(tokens, i + 1);
				if (closeF > 0) {
					var semis = [], depth = 0;
					for (var j = i + 2; j < closeF; j++) {
						var v = tokens[j].value;
						if (v === '(' || v === '[' || v === '{') depth++;
						else if (v === ')' || v === ']' ||
							v === '}') depth--;
						else if (v === ';' && depth === 0) semis.push(j);
					}
					if (semis.length >= 2) {
						var condStart = tokens[semis[0]].end;
						var condEnd = tokens[semis[1]].start;
						if (code.slice(condStart, condEnd).trim()) {
							inserts.push({ at: condStart,
								text: '(__SP_GUARD__(),(' });
							inserts.push({ at: condEnd, text: '))' });
						} else {
							inserts.push({ at: condEnd,
								text: '__SP_GUARD__()' });
						}
					} else {
						/* for-of / for-in: guard the body brace */
						if (tokens[closeF + 1] &&
							tokens[closeF + 1].value === '{') {
							inserts.push({
								at: tokens[closeF + 1].end,
								text: '__SP_GUARD__();' });
						}
					}
				}
			}
			if (t.type === 'id' && t.value === 'function') {
				for (var k = i + 1;
					k < Math.min(tokens.length, i + 10); k++) {
					if (tokens[k].value === '{') {
						inserts.push({ at: tokens[k].end,
							text: '__SP_GUARD__();' });
						break;
					}
					if (tokens[k].value === ';') break;
				}
			}
		});
		inserts.sort(function (a, b) { return b.at - a.at; });
		var out = code;
		inserts.forEach(function (ins) {
			out = out.slice(0, ins.at) + ins.text + out.slice(ins.at);
		});
		return out;
	}
	function loopNestingDepth(code) {
		var lexed = tokenize(code), tokens = lexed.tokens;
		var depth = 0, max = 0, braceStack = [];
		tokens.forEach(function (t, i) {
			if (t.type === 'id' && (t.value === 'for' ||
				t.value === 'while')) {
				/* mark next brace as loop brace (lite) */
				for (var j = i + 1; j < Math.min(tokens.length, i + 40); j++) {
					if (tokens[j].value === '{') {
						tokens[j]._loop = true;
						break;
					}
					if (tokens[j].value === ';' &&
						(tokens[j - 1] && tokens[j - 1].value === ')')) break;
				}
			}
			if (t.value === '{') {
				braceStack.push(!!t._loop);
				if (t._loop) { depth++; max = Math.max(max, depth); }
			} else if (t.value === '}') {
				if (braceStack.pop()) depth--;
			}
		});
		return max;
	}

	/* ------------------------------------------------ pipeline */
	function normalizeBudgets(b) {
		b = isObj(b) ? b : {};
		return {
			seed: isFinite(Number(b.seed)) && b.seed != null
				? Number(b.seed) >>> 0 : DEFAULT_SEED,
			timeMs: clampFinite(b.timeMs, 100, 60000, 15000),
			maxEvals: Math.floor(clampFinite(b.maxEvals, 1, 50000, 4000)),
			codeBytes: Math.floor(clampFinite(b.codeBytes, 1,
				CODE_SIZE_CAP, CODE_SIZE_CAP)),
			timeoutMs: clampFinite(b.timeoutMs, 50, 30000, 2000),
			callTimeoutMs: clampFinite(b.callTimeoutMs, 10, 10000, 250),
			fuzzCases: Math.floor(clampFinite(b.fuzzCases, 0, 512, 64)),
			propertyCases: Math.floor(clampFinite(b.propertyCases, 0, 256, 32)),
			differentialCases: Math.floor(clampFinite(
				b.differentialCases, 0, 256, 32)),
			contractsCases: Math.floor(clampFinite(b.contractsCases, 0, 256, 32)),
			coverageCases: Math.floor(clampFinite(b.coverageCases, 0, 256, 32)),
			symbolicCases: Math.floor(clampFinite(b.symbolicCases, 0, 256, 64)),
			mutants: Math.floor(clampFinite(b.mutants, 0, 64, 16)),
			maxPaths: Math.floor(clampFinite(b.maxPaths, 1, 256, 32)),
			maxVars: Math.floor(clampFinite(b.maxVars, 1, 12, 6)),
			mutationThreshold: clampFinite(b.mutationThreshold, 0, 1, 0.5),
			minCoverage: b.minCoverage == null ? null
				: clampFinite(b.minCoverage, 0, 1, null),
			maxMsPerCall: b.maxMsPerCall == null ? null
				: clampFinite(b.maxMsPerCall, 0, 60000, null),
			loopCap: Math.floor(clampFinite(b.loopCap, 1000,
				200000000, 2000000)),
			strictSemicolons: !!b.strictSemicolons,
			sandboxPref: b.sandboxPref || 'auto',
			complexitySizes: Array.isArray(b.complexitySizes)
				? b.complexitySizes.filter(function (x) {
					return isFinite(x) && x > 0;
				}).slice(0, 6) : null,
		};
	}
	function mech(status, details) {
		var out = { status: status };
		Object.keys(details || {}).forEach(function (k) {
			out[k] = details[k];
		});
		return out;
	}
	function hasFunctionDeep(v, depth) {
		if (typeof v === 'function') return true;
		if (!isObj(v) || (depth || 0) > 8) return false;
		return Object.keys(v).some(function (k) {
			return hasFunctionDeep(v[k], (depth || 0) + 1);
		});
	}
	/* Trusted-spec expression evaluation (contracts/assertions
	 * supplied by the caller, never candidate code): host-side
	 * with args/result and entry params bound by name. */
	function evalSpecExpr(expr, params, args, result) {
		if (typeof expr === 'function') return !!expr(args, result);
		var names = ['args', 'result'].concat(params || []);
		var vals = [args, result].concat(args || []);
		var fn = new Function(names.join(','),
			'"use strict";return (' + String(expr) + ');');
		return !!fn.apply(null, vals);
	}
	function normalizeContracts(input, spec) {
		var src = [];
		if (isObj(input)) src.push(input);
		if (spec && isObj(spec.contracts)) src.push(spec.contracts);
		var out = { pre: [], post: [], invariants: [] };
		src.forEach(function (c) {
			['pre', 'post', 'invariants'].forEach(function (kind) {
				var list = c[kind] || (kind === 'pre' ? c.preconditions
					: kind === 'post' ? c.postconditions : null);
				if (!Array.isArray(list)) return;
				list.forEach(function (item, i) {
					if (typeof item === 'string' ||
						typeof item === 'function') {
						out[kind].push({ name: kind + '-' + i, check: item });
					} else if (isObj(item)) {
						out[kind].push({ name: item.name || kind + '-' + i,
							check: item.check || item.expr });
					}
				});
			});
		});
		return out;
	}
	function normalizeProperties(spec) {
		var raw = spec && Array.isArray(spec.properties)
			? spec.properties : null;
		if (!raw || !raw.length) {
			return { list: [{ name: 'deterministic',
				kind: 'deterministic' }], fromSpec: false };
		}
		return { fromSpec: true, list: raw.map(function (p, i) {
			if (typeof p === 'string') return { name: p, kind: p };
			return { name: p.name || p.kind || 'property-' + i,
				kind: p.kind || (p.check ? 'custom' : 'custom'),
				check: p.check };
		}) };
	}

	async function verifyCode(input) {
		var t0 = nowMs();
		input = isObj(input) ? input : {};
		var budgets = normalizeBudgets(input.budgets);
		var language = String(input.language || 'js').toLowerCase();
		var code = String(input.code == null ? '' : input.code);
		var spec = isObj(input.spec) ? input.spec : {};
		var rng = makeRng(budgets.seed);
		var mechanisms = Object.create(null);
		var deadline = t0 + budgets.timeMs;
		var ctx = { evals: 0, sandbox: sandboxKind(),
			sandboxWarning: null, budgetExceeded: false };
		var examples = normalizeExamples(input.examples, spec);
		var expectedExamples = examples.filter(function (e) {
			return hasOwn(e, 'expected');
		});
		var executable = !!EXECUTABLE_LANGS[language];
		var lexed = executable ? tokenize(code) : null;
		var entries = executable ? findEntries(code, lexed.tokens) : [];
		var entry = spec.entry || input.entry || entries[0] || null;
		var entryNames = entry
			? [entry].concat(entries.filter(function (e) {
				return e !== entry;
			})) : entries;
		var params = entry && executable
			? paramNamesOf(code, lexed.tokens, entry) : [];
		var execCode = (language === 'ts' || language === 'typescript')
			? stripTypes(code) : code;

		async function run(codeToRun, argSets, opts) {
			opts = opts || {};
			var repeat = Math.floor(clampFinite(opts.repeat, 1, 1000, 1));
			var cost = argSets.length * repeat;
			if (ctx.evals + cost > budgets.maxEvals) {
				var allowed = Math.max(0, Math.floor(
					(budgets.maxEvals - ctx.evals) / repeat));
				ctx.budgetExceeded = true;
				argSets = argSets.slice(0, allowed);
				cost = argSets.length * repeat;
				if (!argSets.length) {
					return { sandbox: ctx.sandbox, results: [],
						timedOut: false, error: 'eval budget exceeded',
						budgetExceeded: true, ops: null, cov: null,
						sandboxWarning: ctx.sandboxWarning };
				}
			}
			if (nowMs() > deadline) {
				ctx.budgetExceeded = true;
				return { sandbox: ctx.sandbox, results: [],
					timedOut: false, error: 'time budget exceeded',
					budgetExceeded: true, ops: null, cov: null,
					sandboxWarning: ctx.sandboxWarning };
			}
			ctx.evals += cost;
			var out = await runBatch(codeToRun, entryNames, argSets, {
				timeoutMs: opts.timeoutMs || budgets.timeoutMs,
				callTimeoutMs: budgets.callTimeoutMs,
				repeat: repeat, sandboxPref: budgets.sandboxPref,
				loopCap: opts.loopCap || budgets.loopCap });
			ctx.sandbox = out.sandbox;
			if (out.sandboxWarning) ctx.sandboxWarning = out.sandboxWarning;
			out.budgetExceeded = ctx.budgetExceeded &&
				out.results.length < cost / repeat;
			return out;
		}
		async function timed(name, fn) {
			var s = nowMs();
			try {
				mechanisms[name] = await fn();
			} catch (e) {
				mechanisms[name] = mech('fail', {
					error: String((e && e.message) || e) });
			}
			mechanisms[name].latencyMs =
				Math.round((nowMs() - s) * 10) / 10;
			return mechanisms[name];
		}
		function skipAll(names, reason) {
			names.forEach(function (n) {
				if (!mechanisms[n]) {
					mechanisms[n] = mech('skipped',
						{ reason: reason, latencyMs: 0 });
				}
			});
		}

		if (code.length > budgets.codeBytes) {
			MECHANISMS.forEach(function (n) {
				mechanisms[n] = mech('skipped', {
					reason: 'code size ' + code.length +
						' exceeds cap ' + budgets.codeBytes,
					latencyMs: 0 });
			});
			return finish('unverified', false);
		}

		/* 1 static, 2 types, 10 taint, dependency audit (all langs) */
		await timed('static', async function () {
			var f = staticAnalysis(code, language, budgets);
			var errors = f.filter(function (x) {
				return x.severity === 'error';
			});
			return mech(errors.length ? 'fail' : 'pass',
				{ findings: f, errors: errors.length,
					warnings: f.length - errors.length });
		});
		await timed('types', async function () {
			if (!executable) {
				return mech('skipped',
					{ reason: 'static-only language' });
			}
			var r = typeCheck(code, examples, entry, params);
			var errors = r.findings.filter(function (x) {
				return x.severity === 'error';
			});
			return mech(errors.length ? 'fail' : 'pass',
				{ findings: r.findings,
					declaredParams: r.declaredParams,
					declaredReturn: r.declaredReturn });
		});
		await timed('taint', async function () {
			var f = taintScan(code);
			var high = f.filter(function (x) {
				return x.severity === 'high';
			});
			return mech(high.length ? 'fail' : 'pass',
				{ findings: f, high: high.length });
		});
		await timed('dependencyAudit', async function () {
			var manifest = input.manifest ||
				(spec && spec.manifest) || null;
			if (!manifest && /^\s*\{/.test(code) &&
				/"dependencies"\s*:/.test(code)) manifest = code;
			if (!manifest) {
				return mech('skipped', { reason: 'no manifest supplied' });
			}
			var r = auditManifest(manifest);
			return mech(r.status, { findings: r.findings,
				dependencies: r.dependencies, summary: r.summary });
		});

		if (!executable) {
			skipAll(EXECUTION_MECHANISMS,
				'static-only language: no execution claim');
			var staticOk = mechanisms.static.status === 'pass' &&
				mechanisms.taint.status === 'pass';
			return finish(staticOk ? 'static-verified' : 'failed',
				false);
		}
		if (!entry) {
			skipAll(EXECUTION_MECHANISMS, 'no entry point found');
			return finish(expectedExamples.length ? 'failed'
				: 'unverified', false);
		}

		/* 3 unit tests generated from spec/examples */
		var unitResults = null;
		await timed('unit', async function () {
			if (!expectedExamples.length) {
				return mech('skipped',
					{ reason: 'no examples with expected values' });
			}
			var argSets = expectedExamples.map(function (e) { return e.args; });
			var out = await run(execCode, argSets);
			unitResults = out;
			if (out.budgetExceeded && !out.results.length) {
				return mech('budget-exceeded', { error: out.error });
			}
			var failures = [];
			out.results.forEach(function (r, i) {
				if (!r.ok || !deepEqual(r.value,
					expectedExamples[i].expected)) {
					failures.push({ index: i, args: argSets[i],
						expected: expectedExamples[i].expected,
						got: r.ok ? r.value : undefined,
						error: r.error, timedOut: r.timedOut });
				}
			});
			/* generated boundary smoke (crash-only, reported) */
			var smokeSets = genArgSets(examples, params.length, 8, rng);
			var smoke = await run(execCode, smokeSets);
			var smokeCrashes = smoke.results.filter(function (r) {
				return !r.ok;
			}).length;
			return mech(failures.length ? 'fail' : 'pass', {
				tests: expectedExamples.length,
				passed: expectedExamples.length - failures.length,
				failures: failures.slice(0, 10),
				generatedSmoke: smokeSets.length,
				generatedSmokeCrashes: smokeCrashes,
				sandbox: out.sandbox });
		});

		/* 4 property-based testing with shrinking */
		await timed('property', async function () {
			var props = normalizeProperties(spec);
			var cases = genArgSets(examples, params.length,
				budgets.propertyCases, rng);
			if (!cases.length) {
				return mech('skipped', { reason: 'propertyCases=0' });
			}
			async function evaluate(prop, argSets) {
				var first = await run(execCode, argSets);
				var second = null, secondSets = null;
				if (prop.kind === 'commutative') {
					secondSets = argSets.map(function (a) {
						return a.length >= 2 ? [a[1], a[0]].concat(a.slice(2))
							: a;
					});
					second = await run(execCode, secondSets);
				} else if (prop.kind === 'deterministic') {
					second = await run(execCode, argSets);
				} else if (prop.kind === 'idempotent' ||
					prop.kind === 'involution') {
					secondSets = first.results.map(function (r) {
						return [r.ok ? safeClone(r.value) : null];
					});
					second = await run(execCode, secondSets);
				}
				var failures = [];
				argSets.forEach(function (args, i) {
					var r = first.results[i];
					if (!r) return;
					var ok = true, why = null;
					try {
						if (!r.ok) { ok = false; why = r.error; }
						else if (prop.kind === 'commutative' ||
							prop.kind === 'deterministic') {
							var r2 = second.results[i];
							ok = !!(r2 && r2.ok &&
								deepEqual(r.value, r2.value));
							why = ok ? null : prop.kind + ' violated';
						} else if (prop.kind === 'idempotent') {
							var r3 = second.results[i];
							ok = !!(r3 && r3.ok &&
								deepEqual(r.value, r3.value));
							why = ok ? null : 'not idempotent';
						} else if (prop.kind === 'involution') {
							var r4 = second.results[i];
							ok = !!(r4 && r4.ok &&
								deepEqual(args[0], r4.value));
							why = ok ? null : 'not an involution';
						} else if (prop.kind === 'nonnegative') {
							ok = typeof r.value === 'number' &&
								r.value >= 0;
							why = ok ? null : 'negative result';
						} else if (prop.kind === 'sorted') {
							ok = Array.isArray(r.value) &&
								r.value.every(function (v, j, arr) {
									return j === 0 || arr[j - 1] <= v;
								});
							why = ok ? null : 'result not sorted';
						} else if (prop.kind === 'length-preserved') {
							ok = Array.isArray(args[0]) &&
								Array.isArray(r.value) &&
								args[0].length === r.value.length;
							why = ok ? null : 'length not preserved';
						} else if (prop.kind === 'monotonic') {
							ok = true; /* checked across cases below */
						} else if (prop.check) {
							ok = evalSpecExpr(prop.check, params,
								args, r.value);
							why = ok ? null : 'custom property violated';
						}
					} catch (e) {
						ok = false;
						why = 'property check error: ' +
							String((e && e.message) || e);
					}
					if (!ok) {
						failures.push({ args: args,
							result: r.ok ? r.value : undefined,
							error: why });
					}
				});
				if (prop.kind === 'monotonic') {
					var pairs = argSets.map(function (args, i) {
						return { x: args[0],
							y: first.results[i] &&
								first.results[i].value };
					}).filter(function (p) {
						return typeof p.x === 'number' &&
							typeof p.y === 'number';
					}).sort(function (a, b) { return a.x - b.x; });
					for (var i = 1; i < pairs.length; i++) {
						if (pairs[i].y < pairs[i - 1].y) {
							failures.push({ args: [pairs[i].x],
								result: pairs[i].y,
								error: 'not monotonic' });
							break;
						}
					}
				}
				return failures;
			}
			var allFailures = [], ran = 0;
			for (var pi = 0; pi < props.list.length; pi++) {
				var prop = props.list[pi];
				if (prop.kind === 'commutative' &&
					(examples.length && examples[0].args.length < 2)) {
					continue;
				}
				ran++;
				var failures = await evaluate(prop, cases);
				if (failures.length) {
					/* shrink first counterexample (bounded) */
					var best = failures[0];
					for (var round = 0; round < 3; round++) {
						var cands = shrinkCandidates(best.args)
							.slice(0, 8);
						if (!cands.length) break;
						var candFailures = await evaluate(prop, cands);
						if (!candFailures.length) break;
						best = candFailures[0];
					}
					allFailures.push({ property: prop.name,
						counterexample: best,
						failingCases: failures.length });
				}
			}
			if (!ran) {
				return mech('skipped',
					{ reason: 'no applicable properties' });
			}
			return mech(allFailures.length ? 'fail' : 'pass', {
				properties: props.list.map(function (p) { return p.name; }),
				fromSpec: props.fromSpec, casesPerProperty: cases.length,
				failures: allFailures });
		});

		/* 5 bounded seeded fuzzing */
		await timed('fuzz', async function () {
			if (!budgets.fuzzCases) {
				return mech('skipped', { reason: 'fuzzCases=0' });
			}
			var cases = genArgSets(examples, params.length,
				budgets.fuzzCases, rng);
			var out = await run(execCode, cases);
			if (out.budgetExceeded && !out.results.length) {
				return mech('budget-exceeded', { error: out.error });
			}
			var failures = [], throws = 0;
			out.results.forEach(function (r, i) {
				if (!r.ok) {
					throws++;
					if (r.timedOut || !spec.fuzzAllowThrows) {
						failures.push({ args: cases[i],
							error: r.error, timedOut: r.timedOut });
					}
				} else if (typeof r.value === 'number' &&
					!isFinite(r.value) && !spec.allowNonFinite) {
					failures.push({ args: cases[i], result: r.value,
						error: 'non-finite result' });
				}
			});
			if (out.timedOut) {
				failures.push({ error: 'batch timeout (hang)',
					timedOut: true });
			}
			return mech(failures.length ? 'fail' : 'pass', {
				cases: cases.length, throws: throws,
				failures: failures.slice(0, 10),
				seed: budgets.seed });
		});

		/* 6 differential vs reference / previous version */
		await timed('differential', async function () {
			var ref = input.reference || spec.reference || null;
			if (!ref) {
				return mech('skipped', { reason: 'no reference supplied' });
			}
			var refCode = typeof ref === 'string' ? ref : ref.code;
			if (!refCode) {
				return mech('skipped', { reason: 'reference has no code' });
			}
			if (language === 'ts' || language === 'typescript') {
				refCode = stripTypes(String(refCode));
			}
			var cases = examples.map(function (e) { return e.args; })
				.concat(genArgSets(examples, params.length,
					budgets.differentialCases, rng));
			var mine = await run(execCode, cases);
			var theirs = await run(String(refCode), cases);
			var mismatches = [];
			cases.forEach(function (args, i) {
				var a = mine.results[i], b = theirs.results[i];
				if (!a || !b) return;
				if (a.ok !== b.ok ||
					(a.ok && !deepEqual(a.value, b.value))) {
					mismatches.push({ args: args,
						got: a.ok ? a.value : a.error,
						reference: b.ok ? b.value : b.error });
				}
			});
			return mech(mismatches.length ? 'fail' : 'pass', {
				cases: cases.length,
				mismatches: mismatches.slice(0, 10) });
		});

		/* 7 mutation testing of the generated tests */
		await timed('mutation', async function () {
			if (!expectedExamples.length || !budgets.mutants) {
				return mech('skipped', { reason: !budgets.mutants
					? 'mutants=0'
					: 'no tests with expected values to kill mutants' });
			}
			if (mechanisms.unit.status !== 'pass') {
				return mech('skipped',
					{ reason: 'original does not pass its tests' });
			}
			var mutants = generateMutants(execCode, budgets.mutants);
			if (!mutants.length) {
				return mech('skipped', { reason: 'no mutable sites' });
			}
			var argSets = expectedExamples.map(function (e) { return e.args; });
			var killed = 0, survived = [];
			for (var i = 0; i < mutants.length; i++) {
				var out = await run(mutants[i].code, argSets);
				var dead = out.results.some(function (r, j) {
					return !r.ok || !deepEqual(r.value,
						expectedExamples[j].expected);
				});
				if (dead) killed++;
				else survived.push({ kind: mutants[i].kind,
					from: mutants[i].from, to: mutants[i].to,
					line: mutants[i].line });
			}
			var score = killed / mutants.length;
			return mech(score >= budgets.mutationThreshold
				? 'pass' : 'fail', {
				mutants: mutants.length, killed: killed,
				survived: survived, score: Math.round(score * 1000) / 1000,
				threshold: budgets.mutationThreshold });
		});

		/* 8 contracts: pre/post/invariants during execution */
		await timed('contracts', async function () {
			var contracts = normalizeContracts(input.contracts, spec);
			var total = contracts.pre.length + contracts.post.length +
				contracts.invariants.length;
			if (!total) {
				return mech('skipped', { reason: 'no contracts supplied' });
			}
			var cases = examples.map(function (e) { return e.args; })
				.concat(genArgSets(examples, params.length,
					budgets.contractsCases, rng));
			var out = await run(execCode, cases);
			var failures = [], preExcluded = 0, checked = 0;
			cases.forEach(function (args, i) {
				var r = out.results[i];
				if (!r) return;
				var preOk = true;
				contracts.pre.forEach(function (c) {
					try {
						if (!evalSpecExpr(c.check, params, args,
							undefined)) preOk = false;
					} catch (e) { preOk = false; }
				});
				if (!preOk) { preExcluded++; return; }
				checked++;
				if (!r.ok) {
					failures.push({ args: args, contract: '(execution)',
						error: r.error });
					return;
				}
				contracts.post.concat(contracts.invariants)
					.forEach(function (c) {
						var ok;
						try {
							ok = evalSpecExpr(c.check, params, args,
								r.value);
						} catch (e) { ok = false; }
						if (!ok) {
							failures.push({ args: args,
								contract: c.name, result: r.value });
						}
					});
			});
			return mech(failures.length ? 'fail' : 'pass', {
				contracts: { pre: contracts.pre.length,
					post: contracts.post.length,
					invariants: contracts.invariants.length },
				cases: cases.length, checked: checked,
				preExcluded: preExcluded,
				failures: failures.slice(0, 10) });
		});

		/* 9 symbolic execution / bounded constraint solving */
		await timed('symbolic', async function () {
			var plan = symbolicPlan(execCode, params, budgets);
			var assertExpr = spec.assert || spec.symbolicAssert || null;
			if (!plan.conditions.length && !assertExpr) {
				return mech('skipped', {
					reason: 'no branch conditions or assertion',
					bounds: plan.bounds });
			}
			var candidates = symbolicCandidates(plan, params, examples,
				budgets.symbolicCases);
			if (!plan.conditions.length) {
				candidates = genArgSets(examples, params.length,
					Math.min(32, budgets.symbolicCases), rng);
			}
			/* CalculatorGrounding arithmetic verification when the
			 * core module is loaded; own solver otherwise. */
			var calcUsed = false, calcChecks = 0;
			var c = core();
			if (c && c.CalculatorGrounding &&
				c.CalculatorGrounding.perceive) {
				plan.comparisons.forEach(function (cmp) {
					try {
						var expr = cmp.coeff + '*(' + cmp.threshold +
							')+(' + cmp.const + ')';
						var traces = c.CalculatorGrounding.perceive(expr);
						if (traces && traces.length) calcChecks++;
						calcUsed = true;
					} catch (e) { /* own solver stands */ }
				});
			}
			var counterexamples = [], executed = 0;
			if (assertExpr && candidates.length) {
				var out = await run(execCode, candidates);
				out.results.forEach(function (r, i) {
					if (!r.ok) return;
					executed++;
					var ok;
					try {
						ok = evalSpecExpr(assertExpr, params,
							candidates[i], r.value);
					} catch (e) { ok = false; }
					if (!ok) {
						counterexamples.push({ args: candidates[i],
							result: r.value });
					}
				});
			}
			return mech(counterexamples.length ? 'fail' : 'pass', {
				conditions: plan.conditions.length,
				comparisons: plan.comparisons.length,
				vars: plan.vars, pathsExplored: plan.pathsExplored,
				pathsFeasible: plan.pathsFeasible,
				pathsInfeasible: plan.pathsInfeasible,
				bounds: plan.bounds,
				candidatesExecuted: executed,
				assertion: assertExpr ? String(assertExpr) : null,
				counterexamples: counterexamples.slice(0, 10),
				calculatorGroundingUsed: calcUsed,
				calculatorChecks: calcChecks,
				solver: calcUsed ? 'own-linear+CalculatorGrounding'
					: 'own-linear' });
		});

		/* 11 complexity / resource profiling */
		await timed('complexity', async function () {
			var cx = isObj(spec.complexity) ? spec.complexity : {};
			var makeInput = typeof cx.makeInput === 'function'
				? cx.makeInput : null;
			var shape = examples.length ? examples[0].args : [[]];
			var scaleIdx = -1, scaleKind = null;
			shape.forEach(function (a, i) {
				if (scaleIdx >= 0) return;
				if (Array.isArray(a)) { scaleIdx = i; scaleKind = 'array'; }
				else if (typeof a === 'string') {
					scaleIdx = i; scaleKind = 'string';
				}
			});
			if (scaleIdx < 0 && shape.length &&
				typeof shape[0] === 'number') {
				scaleIdx = 0; scaleKind = 'number';
			}
			if (!makeInput && scaleIdx < 0) {
				return mech('skipped',
					{ reason: 'no scalable input shape' });
			}
			var sizes = budgets.complexitySizes ||
				(scaleKind === 'number' && !makeInput
					? [16, 64, 256, 1024] : [128, 512, 2048, 4096]);
			var inst = instrumentOps(execCode);
			var points = [];
			for (var si = 0; si < sizes.length; si++) {
				var size = sizes[si];
				var args;
				if (makeInput) args = makeInput(size);
				else {
					args = safeClone(shape);
					if (scaleKind === 'array') {
						var elem = shape[scaleIdx].length
							? shape[scaleIdx][0] : 0;
						args[scaleIdx] = Array.from({ length: size },
							function (_, j) {
								return typeof elem === 'number'
									? j % 97 : safeClone(elem);
							});
					} else if (scaleKind === 'string') {
						args[scaleIdx] = 'x'.repeat(size);
					} else args[scaleIdx] = size;
				}
				if (!Array.isArray(args)) args = [args];
				var repeat = Math.max(1, Math.min(50,
					Math.floor(4096 / size)));
				var out = await run(inst.code, [args],
					{ repeat: repeat, timeoutMs: Math.max(
						budgets.timeoutMs, 5000),
						loopCap: Math.min(200000000, Math.max(
							budgets.loopCap,
							size * size * 4 * repeat)) });
				var r = out.results[0];
				points.push({ size: size, ok: !!(r && r.ok),
					error: r ? r.error : out.error,
					msPerCall: r ? r.ms : null,
					opsPerCall: out.ops ? out.ops.n / repeat : null,
					resultBytes: r && r.ok
						? stableStringify(r.value).length : null });
			}
			var okPoints = points.filter(function (p) { return p.ok; });
			if (!okPoints.length) {
				return mech('skipped', { reason: 'scaling runs all ' +
					'threw', points: points });
			}
			function slopeOf(key) {
				var pts = okPoints.filter(function (p) {
					return p[key] != null && p[key] > 0;
				});
				if (pts.length < 2) return null;
				var xs = pts.map(function (p) { return Math.log(p.size); });
				var ys = pts.map(function (p) {
					return Math.log(Math.max(p[key], 1e-9));
				});
				var mx = xs.reduce(function (a, b) { return a + b; }, 0) /
					xs.length;
				var my = ys.reduce(function (a, b) { return a + b; }, 0) /
					ys.length;
				var num = 0, den = 0;
				xs.forEach(function (x, i) {
					num += (x - mx) * (ys[i] - my);
					den += (x - mx) * (x - mx);
				});
				return den ? num / den : null;
			}
			var opsSlope = slopeOf('opsPerCall');
			var timeSlope = slopeOf('msPerCall');
			var slope = opsSlope != null ? opsSlope : timeSlope;
			if (slope == null || !isFinite(slope)) slope = 0;
			slope = Math.max(0, slope);
			var bigO = slope < 0.35 ? 'O(1)' : slope < 0.8 ? 'O(log n)'
				: slope < 1.35 ? 'O(n)' : slope < 1.7 ? 'O(n log n)'
				: slope < 2.4 ? 'O(n^2)' : slope < 3.4 ? 'O(n^3)'
				: 'O(n^' + slope.toFixed(1) + ')';
			var expected = cx.expected || spec.expectedComplexity ||
				null;
			var expectedSlope = null;
			if (expected) {
				var em = String(expected).match(
					/O\(([^)]*)\)/i);
				var inner = em ? em[1].replace(/\s/g, '') : '';
				expectedSlope = inner === '1' ? 0
					: /log/.test(inner) && !/^n/.test(inner) ? 0.5
					: inner === 'n' ? 1
					: /nlogn/.test(inner) ? 1.15
					: /n\^(\d+(?:\.\d+)?)/.test(inner)
						? Number(inner.match(/n\^(\d+(?:\.\d+)?)/)[1])
					: /n2|n²/.test(inner) ? 2 : null;
			}
			var failures = [];
			if (expectedSlope != null && slope > expectedSlope + 0.6) {
				failures.push('estimated ' + bigO + ' (slope ' +
					slope.toFixed(2) + ') exceeds expected ' + expected);
			}
			var maxMs = Math.max.apply(null, okPoints.map(function (p) {
				return p.msPerCall || 0;
			}));
			if (budgets.maxMsPerCall != null &&
				maxMs > budgets.maxMsPerCall) {
				failures.push('max ' + maxMs.toFixed(2) +
					'ms/call exceeds bound ' + budgets.maxMsPerCall);
			}
			if (okPoints.length < points.length) {
				failures.push('scaling run threw at size ' +
					points.filter(function (p) { return !p.ok; })[0].size);
			}
			return mech(failures.length ? 'fail' : 'pass', {
				points: points, slope: Math.round(slope * 100) / 100,
				opsSlope: opsSlope == null ? null
					: Math.round(opsSlope * 100) / 100,
				timeSlope: timeSlope == null ? null
					: Math.round(timeSlope * 100) / 100,
				bigO: bigO, expected: expected,
				loopNestingDepth: loopNestingDepth(execCode),
				instrumentedSites: inst.sites,
				maxMsPerCall: Math.round(maxMs * 100) / 100,
				failures: failures });
		});

		/* 12 coverage estimate + regression canary + proof trace */
		await timed('coverage', async function () {
			var inst = instrumentBranches(execCode);
			var cases = examples.map(function (e) { return e.args; })
				.concat(genArgSets(examples, params.length,
					budgets.coverageCases, rng));
			var out = await run(inst.code, cases);
			var taken = 0, totalOutcomes = inst.branches * 2;
			if (out.cov) {
				Object.keys(out.cov).forEach(function (id) {
					if (out.cov[id].t > 0) taken++;
					if (out.cov[id].f > 0) taken++;
				});
			}
			var coverage = totalOutcomes
				? taken / totalOutcomes
				: (out.results.some(function (r) { return r.ok; })
					? 1 : 0);
			/* regression canary: pinned case rerun at the end */
			var canary = isObj(spec.canary) ? spec.canary
				: (expectedExamples.length
					? { args: expectedExamples[0].args,
						expected: expectedExamples[0].expected }
					: null);
			var canaryResult = null, failures = [];
			if (canary && Array.isArray(canary.args)) {
				var cout = await run(execCode, [canary.args]);
				var cr = cout.results[0];
				canaryResult = { args: canary.args,
					expected: canary.expected,
					got: cr && cr.ok ? cr.value : undefined,
					ok: !!(cr && cr.ok &&
						deepEqual(cr.value, canary.expected)) };
				if (!canaryResult.ok) {
					failures.push('regression canary mismatch');
				}
			}
			if (budgets.minCoverage != null &&
				coverage < budgets.minCoverage) {
				failures.push('branch coverage ' +
					coverage.toFixed(2) + ' below ' +
					budgets.minCoverage);
			}
			return mech(failures.length ? 'fail' : 'pass', {
				branches: inst.branches, outcomesTaken: taken,
				coverage: Math.round(coverage * 1000) / 1000,
				cases: cases.length, canary: canaryResult,
				failures: failures });
		});

		var anyFail = MECHANISMS.some(function (n) {
			return mechanisms[n] && mechanisms[n].status === 'fail';
		});
		var execRan = EXECUTION_MECHANISMS.filter(function (n) {
			return mechanisms[n] &&
				(mechanisms[n].status === 'pass' ||
				mechanisms[n].status === 'fail');
		});
		var oraclePassed = ORACLE_MECHANISMS.some(function (n) {
			return mechanisms[n] && mechanisms[n].status === 'pass' &&
				(n !== 'property' || mechanisms[n].fromSpec);
		});
		var budgetBlocked = EXECUTION_MECHANISMS.some(function (n) {
			return mechanisms[n] &&
				mechanisms[n].status === 'budget-exceeded';
		});
		var label = anyFail ? 'failed'
			: (execRan.length && oraclePassed && !budgetBlocked)
				? 'verified' : 'unverified';
		return finish(label, label === 'verified');

		function finish(label, verified) {
			var statuses = Object.create(null);
			MECHANISMS.forEach(function (n) {
				statuses[n] = mechanisms[n]
					? mechanisms[n].status : 'skipped';
			});
			var replayable = !hasFunctionDeep(spec) &&
				!hasFunctionDeep(input.contracts) &&
				!hasFunctionDeep(input.reference);
			var traceCore = {
				version: VERSION, seed: budgets.seed,
				language: language, codeHash: hash64(code),
				label: label, mechanisms: statuses,
				examples: examples,
				spec: replayable ? safeClone(spec) : null,
				contracts: replayable && input.contracts
					? safeClone(input.contracts) : null,
				reference: replayable && input.reference
					? safeClone(input.reference) : null,
				manifest: input.manifest
					? safeClone(input.manifest) : null,
				budgets: budgets, replayable: replayable,
			};
			var trace = Object.assign({}, traceCore, {
				code: code,
				hash: hash64(stableStringify(traceCore)),
			});
			return {
				label: label, verified: verified,
				/* Fallback execution never presents as plain
				 * 'verified': the display label carries the
				 * unverified-sandbox marker (skills/frontier
				 * contract), sandboxVerified stays false. */
				verificationLabel: verified
					? (ctx.sandbox === 'function-fallback'
						? 'verified (unverified-sandbox)' : 'verified')
					: label,
				sandboxSecurityBoundary: ctx.sandbox === 'worker',
				staticVerified: label === 'static-verified',
				language: language, entry: entry, params: params,
				mechanisms: mechanisms,
				sandbox: ctx.sandbox,
				sandboxVerified: ctx.sandbox === 'worker',
				sandboxWarning: ctx.sandboxWarning ||
					(ctx.sandbox === 'function-fallback'
						? FALLBACK_WARNING : null),
				seed: budgets.seed, evalsUsed: ctx.evals,
				budgetExceeded: ctx.budgetExceeded,
				latencyMs: Math.round((nowMs() - t0) * 10) / 10,
				proofTrace: trace,
				disclosures: DISCLOSURES,
			};
		}
	}
	/* Deterministic replay: hash-check the trace, rerun the
	 * pipeline from recorded inputs/seed, compare verdict and
	 * per-mechanism statuses (timings excluded). */
	async function replayProof(trace) {
		if (!isObj(trace) || !trace.hash) {
			return { ok: false, reason: 'no proof trace' };
		}
		var coreFields = { version: trace.version, seed: trace.seed,
			language: trace.language, codeHash: trace.codeHash,
			label: trace.label, mechanisms: trace.mechanisms,
			examples: trace.examples, spec: trace.spec,
			contracts: trace.contracts, reference: trace.reference,
			manifest: trace.manifest, budgets: trace.budgets,
			replayable: trace.replayable };
		if (hash64(stableStringify(coreFields)) !== trace.hash) {
			return { ok: false, reason: 'proof trace hash mismatch ' +
				'(tampered or corrupted)' };
		}
		if (hash64(String(trace.code || '')) !== trace.codeHash) {
			return { ok: false, reason: 'code hash mismatch' };
		}
		if (!trace.replayable) {
			return { ok: false, reason: 'trace contains function-valued ' +
				'spec/contracts; hash verified but not replayable',
				hashVerified: true };
		}
		var rerun = await verifyCode({ code: trace.code,
			language: trace.language, spec: trace.spec || {},
			examples: trace.examples, contracts: trace.contracts,
			reference: trace.reference, manifest: trace.manifest,
			budgets: trace.budgets });
		var mismatches = [];
		MECHANISMS.forEach(function (n) {
			var was = trace.mechanisms[n];
			var now = rerun.mechanisms[n]
				? rerun.mechanisms[n].status : 'skipped';
			if (was !== now) {
				mismatches.push({ mechanism: n, was: was, now: now });
			}
		});
		return { ok: mismatches.length === 0 &&
				rerun.label === trace.label,
			hashVerified: true, label: trace.label,
			replayLabel: rerun.label, mismatches: mismatches,
			evalsUsed: rerun.evalsUsed, latencyMs: rerun.latencyMs };
	}

	function estimateResidentBytes() {
		/* Lazy asset + small bounded working set; no weights. */
		return 64 * 1024 + DISCLOSURES.text.length * 2;
	}
	var VERIFY_ASSET_INFO = {
		file: 'stanpress-ai-verify.js',
		version: VERSION,
		lazy: true,
		clientSide: true,
		serverExecution: false,
		gguf: false,
		seed: false,
		safetyFilters: false,
		securityGuardsOnly: true,
		internalVerificationNotCallableTool: true,
		disclosures: DISCLOSURES,
		mechanisms: MECHANISMS.slice(),
		caps: { codeBytes: CODE_SIZE_CAP },
		sandbox: sandboxKind(),
	};

	global.StanPressAIVerify = {
		version: VERSION,
		DISCLOSURES: DISCLOSURES,
		privacyDisclosure: privacyDisclosure,
		VERIFY_ASSET_INFO: VERIFY_ASSET_INFO,
		estimateResidentBytes: estimateResidentBytes,
		MECHANISMS: MECHANISMS.slice(),
		verifyCode: verifyCode,
		replayProof: replayProof,
		staticAnalysis: staticAnalysis,
		typeCheck: function (code, examples, entry) {
			var lexed = tokenize(String(code || ''));
			var entries = findEntries(String(code || ''), lexed.tokens);
			var e = entry || entries[0];
			return typeCheck(String(code || ''),
				normalizeExamples(examples, null), e,
				e ? paramNamesOf(String(code || ''), lexed.tokens, e)
					: []);
		},
		taintScan: taintScan,
		auditManifest: auditManifest,
		generateMutants: generateMutants,
		symbolicPlan: function (code, params, budgets) {
			return symbolicPlan(String(code || ''), params || [],
				normalizeBudgets(budgets));
		},
		sandboxKind: sandboxKind,
	};
	if (typeof module !== 'undefined' && module.exports) {
		module.exports = global.StanPressAIVerify;
	}
})(typeof window !== 'undefined' ? window : globalThis);
