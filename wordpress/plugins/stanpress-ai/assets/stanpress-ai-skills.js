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
		'globalThis', 'self', 'require', 'process', 'Buffer',
		'BroadcastChannel', 'EventSource', 'caches'];
	var NETWORK_ERROR = 'network disabled in code sandbox';
	var FALLBACK_WARNING = 'unverified-sandbox: function-fallback ' +
		'is not a security boundary';
	function clampFinite(v, lo, hi, dflt) {
		v = Number(v);
		if (!isFinite(v)) return dflt;
		return Math.max(lo, Math.min(hi, v));
	}
	function sandboxMarker(sandbox) {
		return {
			sandbox: sandbox,
			sandboxVerified: sandbox === 'worker',
			sandboxSecurityBoundary: sandbox === 'worker',
			sandboxWarning: sandbox === 'function-fallback'
				? FALLBACK_WARNING : null,
		};
	}
	/* Host-side deep equality (expected values never enter the
	 * candidate scope): Map/Set/Date/RegExp/BigInt/typed arrays
	 * and circular structures compare structurally. */
	function deepEqualHost(a, b, seen) {
		if (a === b) return true;
		if (typeof a === 'number' && typeof b === 'number' &&
			a !== a && b !== b) return true;
		if (!a || !b || typeof a !== 'object' || typeof b !== 'object') {
			return false;
		}
		seen = seen || new Map();
		if (seen.get(a) === b) return true;
		seen.set(a, b);
		var tagA = Object.prototype.toString.call(a);
		var tagB = Object.prototype.toString.call(b);
		if (tagA === '[object Date]' || tagB === '[object Date]') {
			return tagA === tagB && a.getTime() === b.getTime();
		}
		if (tagA === '[object RegExp]' || tagB === '[object RegExp]') {
			return tagA === tagB && a.source === b.source &&
				a.flags === b.flags;
		}
		if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) {
			if (!ArrayBuffer.isView(a) || !ArrayBuffer.isView(b) ||
				a.constructor !== b.constructor ||
				a.length !== b.length) return false;
			for (var ti = 0; ti < a.length; ti++) {
				if (!deepEqualHost(a[ti], b[ti], seen)) return false;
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
					if (deepEqualHost(entry[0], bEntries[mi][0],
							new Map(seen)) &&
						deepEqualHost(entry[1], bEntries[mi][1],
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
					if (deepEqualHost(val, bVals[si], new Map(seen))) {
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
			if (!Object.prototype.hasOwnProperty.call(b, ka[i])) return false;
			if (!deepEqualHost(a[ka[i]], b[ka[i]], seen)) return false;
		}
		return true;
	}
	function reprValue(v) {
		try {
			if (typeof v === 'bigint') return String(v) + 'n';
			if (Object.prototype.toString.call(v) === '[object Date]') return 'Date(' + v.toISOString() + ')';
			if (Object.prototype.toString.call(v) === '[object Map]') return 'Map(' + v.size + ')';
			if (Object.prototype.toString.call(v) === '[object Set]') return 'Set(' + v.size + ')';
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
			return s.length > 500 ? s.slice(0, 500) + '...' : s;
		} catch (e) {
			try { return String(v).slice(0, 500); }
			catch (e2) { return '[unprintable]'; }
		}
	}
	/* Encode an actual value into structured-clone-safe data
	 * inside the harness (outside candidate scope); the host
	 * decodes and compares against the expected value, which
	 * the candidate never sees. */
	var ENCODE_FN = [
		'function(v,seen,depth,state){',
		'if(depth>50||++state.n>10000)return["truncated"];',
		'if(v===undefined)return["undef"];',
		'if(typeof v==="bigint")return["bigint",String(v)];',
		'if(typeof v==="number"){if(v!==v)return["nan"];',
		'if(v===Infinity)return["inf",1];',
		'if(v===-Infinity)return["inf",-1];return["prim",v];}',
		'if(v===null||typeof v==="string"||typeof v==="boolean")',
		'return["prim",v];',
		'if(typeof v!=="object")return["other",typeof v];',
		'if(seen.has(v))return["circular",seen.get(v)];',
		'var id=state.id++;seen.set(v,id);',
		'var enc=function(x){return ENCODE(x,seen,depth+1,state);};',
		'if(v instanceof Date)return["date",id,v.getTime()];',
		'if(v instanceof RegExp)return["regexp",id,v.source,v.flags];',
		'if(typeof Map!=="undefined"&&v instanceof Map){var me=[];',
		'v.forEach(function(val,key){me.push([enc(key),enc(val)]);});',
		'return["map",id,me];}',
		'if(typeof Set!=="undefined"&&v instanceof Set){var se=[];',
		'v.forEach(function(val){se.push(enc(val));});',
		'return["set",id,se];}',
		'if(ArrayBuffer.isView(v))return["typed",id,',
		'v.constructor&&v.constructor.name,Array.prototype.slice.call(v)];',
		'if(Array.isArray(v))return["array",id,v.map(enc)];',
		'var entries=Object.keys(v).map(function(k){',
		'return[k,enc(v[k])];});',
		'return["object",id,entries];}',
	].join('');
	function decodeActual(enc, memo) {
		memo = memo || new Map();
		if (!Array.isArray(enc)) return undefined;
		switch (enc[0]) {
		case 'undef': return undefined;
		case 'prim': return enc[1];
		case 'nan': return NaN;
		case 'inf': return enc[1] > 0 ? Infinity : -Infinity;
		case 'bigint':
			try { return BigInt(enc[1]); } catch (e) { return null; }
		case 'other': return { __unencodableType: enc[1] };
		case 'truncated': return { __truncated: true };
		case 'circular': return memo.get(enc[1]);
		case 'date': {
			var d = new Date(enc[2]); memo.set(enc[1], d); return d;
		}
		case 'regexp': {
			var r = new RegExp(enc[2], enc[3]); memo.set(enc[1], r);
			return r;
		}
		case 'map': {
			var m = new Map(); memo.set(enc[1], m);
			(enc[2] || []).forEach(function (pair) {
				m.set(decodeActual(pair[0], memo),
					decodeActual(pair[1], memo));
			});
			return m;
		}
		case 'set': {
			var st = new Set(); memo.set(enc[1], st);
			(enc[2] || []).forEach(function (item) {
				st.add(decodeActual(item, memo));
			});
			return st;
		}
		case 'typed': {
			var Ctor = global[enc[2]];
			var tv = typeof Ctor === 'function'
				? Ctor.from(enc[3] || []) : (enc[3] || []).slice();
			memo.set(enc[1], tv); return tv;
		}
		case 'array': {
			var arr = []; memo.set(enc[1], arr);
			(enc[2] || []).forEach(function (item) {
				arr.push(decodeActual(item, memo));
			});
			return arr;
		}
		case 'object': {
			var obj = {}; memo.set(enc[1], obj);
			(enc[2] || []).forEach(function (pair) {
				Object.defineProperty(obj, pair[0], {
					value: decodeActual(pair[1], memo),
					enumerable: true, writable: true, configurable: true,
				});
			});
			return obj;
		}
		default: return undefined;
		}
	}
	function cloneArg(v) {
		/* Isolate test args from candidate mutation when the
		 * value is encodable; functions/symbols pass through. */
		try {
			var state = { n: 0, id: 1 };
			var encode = new Function('ENCODE',
				'return ' + ENCODE_FN + ';');
			var encFn;
			encFn = encode(function (x, seen, depth, st) {
				return encFn(x, seen, depth, st);
			});
			/* ENCODE_FN references ENCODE for recursion; bind it
			 * to itself through a self-referential wrapper. */
			var selfEnc = function (x, seen, depth, st) {
				return encFn(x, seen, depth, st);
			};
			encFn = encode(selfEnc);
			var encoded = encFn(v, new Map(), 0, state);
			if (JSON.stringify(encoded).indexOf('"other"') !== -1) return v;
			return decodeActual(encoded);
		} catch (e) { return v; }
	}

	function testSpec(test) {
		if (!test || typeof test !== 'object') {
			return { expr: 'undefined', args: null };
		}
		if (typeof test.expr === 'string') {
			return { expr: test.expr, args: null };
		}
		var call = typeof test.call === 'string' ? test.call
			: typeof test.fn === 'string' ? test.fn : null;
		if (call != null) {
			if (/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/
					.test(call.trim())) {
				var args = Array.isArray(test.args) ? test.args
					: (Array.isArray(test.input) ? test.input : []);
				return { call: call.trim(), args: args };
			}
			return { expr: call, args: null };
		}
		return { expr: 'undefined', args: null };
	}
	function testExpr(test) {
		var spec = testSpec(test);
		return spec.expr || (spec.call + '(...)');
	}
	var harnessCounter = 0;
	function harnessToken() {
		harnessCounter++;
		return harnessCounter.toString(36) + Math.floor(
			Math.random() * 0xffffffff).toString(36);
	}
	/* Candidate + test thunks share an inner scope whose
	 * parameters shadow every harness name (expected values and
	 * the comparator are not in that scope at all; comparison
	 * happens host-side). Thunks are captured BEFORE candidate
	 * code runs, so a top-level return cannot skip the tests,
	 * and a returned thenable is awaited so async setup /
	 * rejection always settles. Harness identifiers carry a
	 * per-run random token the candidate cannot guess. */
	function harnessBody(code, tests, token) {
		var src = String(code || '');
		if (/^\s*(async\s*)?(\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.test(src) ||
			/^\s*(async\s+)?function\s*\(/.test(src)) {
			src = 'var fn = (' + src + '); var solution = fn; var main = fn;';
		}
		var T = '__h' + token + '_';
		var thunks = tests.map(function (t, i) {
			var spec = testSpec(t);
			if (spec.call) {
				return 'function(){ return (' + spec.call + ')(...(' +
					T + 'args[' + i + '] || [])); }';
			}
			return 'function(){ return (' + spec.expr + '); }';
		}).join(',');
		var shadowParams = SHADOW_NAMES.concat([
			'__expected', '__deepEqual', '__repr', '__results',
			'__thunks', '__capture', 'constructor', 'Function',
			'console', 'Promise', 'setTimeout', 'setInterval',
			'clearTimeout', 'clearInterval', 'queueMicrotask',
		]);
		return '"use strict";\nreturn (async function(){\n' +
			'var ' + T + 'thunks=null,' + T + 'load=null,' +
			T + 'captured=false,' + T + 'asyncErrors=[];\n' +
			'function ' + T + 'capture(list){if(!' + T + 'captured){' +
			T + 'captured=true;' + T + 'thunks=' +
			'Array.prototype.slice.call(list);}}\n' +
			'var ' + T + 'encode=(function(){var ENCODE=' +
			ENCODE_FN + ';return function(v){' +
			'return ENCODE(v,new Map(),0,{n:0,id:1});};})();\n' +
			'var ' + T + 'Promise=(function(){' +
			'function Tracked(executor){' +
			'var p=new Promise(executor);' +
			'p.catch(function(e){' + T + 'asyncErrors.push(' +
			'String((e&&e.message)||e));});return p;}' +
			'Tracked.resolve=function(v){return Promise.resolve(v);};' +
			'Tracked.reject=function(e){var p=Promise.reject(e);' +
			'p.catch(function(err){' + T + 'asyncErrors.push(' +
			'String((err&&err.message)||err));});return p;};' +
			'Tracked.all=function(v){return Promise.all(v);};' +
			'Tracked.race=function(v){return Promise.race(v);};' +
			'Tracked.allSettled=function(v){return Promise.allSettled(v);};' +
			'Tracked.any=function(v){return Promise.any(v);};' +
			'Tracked.prototype=Promise.prototype;return Tracked;})();\n' +
			'function ' + T + 'timer(fn,ms,repeat){' +
			'var args=Array.prototype.slice.call(arguments,3);' +
			'var wrapped=function(){try{return fn.apply(null,args);}' +
			'catch(e){' + T + 'asyncErrors.push(' +
			'String((e&&e.message)||e));}};' +
			'return repeat&&typeof setInterval!=="undefined"?setInterval(wrapped,ms):setTimeout(wrapped,ms);}\n' +
			'try{\n' +
			'var ' + T + 'ret=(function(' + shadowParams.join(',') + '){\n' +
			'var module={exports:{}};var exports=module.exports;\n' +
			T + 'capture([' + thunks + ']);\n' +
			src + '\n' +
			'}).apply(' + T + 'thisArg,' + T + 'shadowVals);\n' +
			'if(' + T + 'ret&&typeof ' + T + 'ret.then==="function"){' +
			'await ' + T + 'ret;}\n' +
			'}catch(e){' + T + 'load=e;}\n' +
			'var ' + T + 'results=[];\n' +
			'if(!' + T + 'thunks){' +
			'for(var i=0;i<' + tests.length + ';i++)' +
			T + 'results.push({actualEncoded:null,error:' +
			'String((' + T + 'load&&' + T + 'load.message)||' +
			T + 'load||"candidate failed to load")});\n' +
			'}else{\n' +
			'for(var i=0;i<' + T + 'thunks.length;i++){\n' +
			'try{var actual=await ' + T + 'thunks[i]();' +
			T + 'results.push({actualEncoded:' + T + 'encode(actual),' +
			'error:null});}\n' +
			'catch(e){' + T + 'results.push({actualEncoded:null,' +
			'error:String((e&&e.message)||e)});}\n' +
			'}}\n' +
			'return {results:' + T + 'results,loadError:' + T + 'load?' +
			'String((' + T + 'load.message)||' + T + 'load):null,' +
			'asyncErrors:' + T + 'asyncErrors};\n' +
			'})();';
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
	function blockedFn() {
		function blocked() { throw new Error(NETWORK_ERROR); }
		try {
			Object.defineProperty(blocked, 'constructor', {
				value: undefined, writable: false, configurable: false,
			});
			Object.freeze(blocked);
		} catch (e) {}
		return blocked;
	}
	function shadowValues(logs) {
		var blocked = blockedFn();
		var byName = {
			fetch: blocked, XMLHttpRequest: blocked, WebSocket: blocked,
			importScripts: blocked, Worker: blocked,
			BroadcastChannel: blocked, EventSource: blocked,
		};
		var vals = SHADOW_NAMES.map(function (name) {
			return Object.prototype.hasOwnProperty.call(byName, name)
				? byName[name] : undefined;
		});
		/* Extra shadow params after SHADOW_NAMES, in harnessBody
		 * order: __expected, __deepEqual, __repr, __results,
		 * __thunks, __capture, constructor, Function, eval,
		 * console, Promise, timers, queueMicrotask. Promise and
		 * timers are filled in by the harness itself via token
		 * variables, so placeholders here are replaced below. */
		return vals.concat([
			undefined, undefined, undefined, undefined, undefined,
			undefined, undefined, blocked,
			consoleStub(logs), null, null, null, null, null, null,
		]);
	}
	/* The harness references token-named outer variables for
	 * args / thisArg / shadowVals; wrap the body so those are
	 * bound from the Function parameters without exposing
	 * expected values. Promise/timer slots in shadowVals are
	 * patched by generated code referencing the token vars. */
	function harnessProgram(code, tests, token) {
		var T = '__h' + token + '_';
		var body = harnessBody(code, tests, token);
		/* Patch Promise/timer shadow slots (last six entries of
		 * the shadow list: Promise, setTimeout, setInterval,
		 * clearTimeout, clearInterval, queueMicrotask) inside
		 * the async runner where the tracked versions live. */
		var base = SHADOW_NAMES.length + 9;
		body = body.replace(
			'var ' + T + 'ret=(function(',
			T + 'shadowVals[' + base + ']=' + T + 'Promise;' +
			T + 'shadowVals[' + (base + 1) + ']=function(fn,ms){' +
			'return ' + T + 'timer.apply(null,[fn,ms,false]' +
			'.concat(Array.prototype.slice.call(arguments,2)));};' +
			T + 'shadowVals[' + (base + 2) + ']=function(fn,ms){' +
			'return ' + T + 'timer.apply(null,[fn,ms,true]' +
			'.concat(Array.prototype.slice.call(arguments,2)));};' +
			T + 'shadowVals[' + (base + 3) + ']=clearTimeout;' +
			T + 'shadowVals[' + (base + 4) + ']=typeof clearInterval' +
			'!=="undefined"?clearInterval:clearTimeout;' +
			T + 'shadowVals[' + (base + 5) + ']=function(fn){' +
			'(typeof queueMicrotask!=="undefined"?queueMicrotask:' +
			'function(f){Promise.resolve().then(f);})' +
			'(function(){try{fn();}catch(e){' +
			T + 'asyncErrors.push(String((e&&e.message)||e));}});};' +
			'var ' + T + 'ret=(function(');
		return body;
	}
	function finalizeRun(out, tests, sandbox, logs, timedOut, error) {
		var raw = (out && out.results) || [];
		var results = tests.map(function (t, i) {
			var r = raw[i] || { actualEncoded: null,
				error: error || 'no result' };
			var actual = r.error ? null : decodeActual(r.actualEncoded);
			var pass = !r.error && deepEqualHost(actual, t && t.expected);
			return {
				pass: pass,
				actual: r.error ? null : reprValue(actual),
				expected: reprValue(t && t.expected),
				error: r.error || null,
			};
		});
		var asyncErrors = (out && out.asyncErrors) || [];
		var ok = !error && !timedOut && !asyncErrors.length &&
			results.length === tests.length &&
			results.every(function (r) { return r.pass; });
		var firstErr = error || null;
		results.forEach(function (r) {
			if (!firstErr && r.error) firstErr = r.error;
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
			results: results, logs: logs, timedOut: !!timedOut,
			asyncErrors: asyncErrors,
			error: ok ? null : (firstErr || 'test failure'),
		};
	}
	function runFunctionFallback(code, tests, timeoutMs) {
		timeoutMs = clampFinite(timeoutMs, 10, 10000, DEFAULT_TIMEOUT_MS);
		var logs = [];
		var token = harnessToken();
		var T = '__h' + token + '_';
		var args = tests.map(function (t) {
			var spec = testSpec(t);
			return spec.args ? spec.args.map(cloneArg) : [];
		});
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
				T + 'args,' + T + 'thisArg,' + T + 'shadowVals',
				harnessProgram(code, tests, token));
			var thisArg = Object.freeze(Object.create(null));
			run = Promise.resolve(fn(args, thisArg, shadowValues(logs)));
		} catch (e) {
			cleanup();
			return Promise.resolve(finalizeRun(null, tests,
				'function-fallback', logs, false,
				String((e && e.message) || e)));
		}
		return new Promise(function (resolve) {
			var settled = false;
			var timer = setTimeout(function () {
				if (settled) return;
				settled = true;
				cleanup();
				resolve(finalizeRun(null, tests, 'function-fallback',
					logs, true, 'timeout after ' + timeoutMs + 'ms'));
			}, timeoutMs);
			function done(out, error) {
				if (settled) return;
				/* One macrotask grace period so immediately
				 * spawned unhandled rejections are recorded
				 * before settling. */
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
					resolve(finalizeRun(out, tests,
						'function-fallback', logs, false, error));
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
		'var vals=names.map(function(n){return ' +
			'Object.prototype.hasOwnProperty.call(byName,n)?byName[n]:undefined;});',
		'vals=vals.concat([undefined,undefined,undefined,undefined,' +
			'undefined,undefined,undefined,blocked,con,' +
			'null,null,null,null,null,null]);',
		'Promise.resolve().then(function(){',
		'var fn=new Function(d.paramNames.join(","),d.body);',
		'var thisArg=Object.freeze(Object.create(null));',
		'return fn(d.args,thisArg,vals);',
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
	function runWorker(code, tests, timeoutMs) {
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
				finish(finalizeRun(null, tests, 'worker', [], true,
					'timeout after ' + timeoutMs + 'ms'));
			}, timeoutMs);
			try {
				url = URL.createObjectURL(new Blob([WORKER_BOOTSTRAP],
					{ type: 'text/javascript' }));
				worker = new Worker(url);
			} catch (e) {
				var loadErr = finalizeRun(null, tests, 'worker', [],
					false, String((e && e.message) || e));
				loadErr.workerLoadError = true;
				finish(loadErr);
				return;
			}
			worker.onmessage = function (ev) {
				var d = ev.data || {};
				/* Authenticate: forged postMessage from candidate
				 * code cannot know the per-run nonce (and
				 * postMessage itself is locked in the worker). */
				if (d.nonce !== nonce) return;
				finish(finalizeRun(d.out, tests, 'worker',
					d.logs || [], false, d.error || null));
			};
			worker.onerror = function (ev) {
				var err = finalizeRun(null, tests, 'worker', [], false,
					String((ev && ev.message) || 'worker error'));
				err.workerLoadError = true;
				finish(err);
			};
			try {
				var token = harnessToken();
				var T = '__h' + token + '_';
				var args = tests.map(function (t) {
					var spec = testSpec(t);
					return spec.args ? spec.args.map(cloneArg) : [];
				});
				worker.postMessage({
					nonce: nonce,
					paramNames: [T + 'args', T + 'thisArg',
						T + 'shadowVals'],
					body: harnessProgram(code, tests, token),
					args: args,
				});
			} catch (e) {
				var postErr = finalizeRun(null, tests, 'worker', [],
					false, String((e && e.message) || e));
				postErr.workerLoadError = true;
				finish(postErr);
			}
		});
	}
	function runSandbox(code, tests, timeoutMs, sandboxPref) {
		var pref = sandboxPref == null ? 'auto' : sandboxPref;
		if (pref !== 'auto' && pref !== 'worker' &&
			pref !== 'function-fallback') {
			var marker = sandboxMarker('none');
			return Promise.resolve({
				ok: false, sandbox: 'none',
				sandboxVerified: false,
				sandboxSecurityBoundary: false,
				sandboxWarning: 'invalid sandbox preference: ' +
					String(pref),
				results: [], logs: [], timedOut: false,
				error: 'invalid sandbox preference: ' + String(pref),
			});
		}
		timeoutMs = clampFinite(timeoutMs, 10, 10000, DEFAULT_TIMEOUT_MS);
		if (pref === 'function-fallback' ||
			(pref === 'auto' && !workerAvailable())) {
			return runFunctionFallback(code, tests, timeoutMs);
		}
		if (pref === 'worker' && !workerAvailable()) {
			return Promise.resolve(finalizeRun(null, tests, 'worker',
				[], false, 'Worker unavailable in this environment'));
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
	/* Materialization cap: total candidate bytes bounded by
	 * code size, so a 32 KiB operator-dense file cannot expand
	 * into gigabytes of mutated copies. Seen-set stores hashes,
	 * not full candidate strings. */
	function mutationCap(code, limit) {
		var byBytes = Math.floor(4194304 / Math.max(1, code.length + 64));
		var cap = Math.max(16, Math.min(1024, byBytes));
		if (isFinite(limit)) {
			cap = Math.min(cap, Math.max(0, Math.floor(limit)));
		}
		return cap;
	}
	function generateMutations(code, limit) {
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
		/* 1. Missing return: bare expression statement lines. */
		var lines = code.split('\n'), offset = 0;
		lines.forEach(function (line) {
			if (full()) return;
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
		while (!full() && (mB = reBare.exec(masked)) !== null) {
			var exprStart = mB.index + mB[0].indexOf(mB[1]);
			add(replaceAt(exprStart, 0, 'return '),
				'add missing return before "' +
				mB[1].trim().slice(0, 40) + '"');
		}
		/* 2. Arithmetic operator swaps. */
		var arith = ['+', '-', '*', '/', '%'];
		var reArith = /[-+*/%]/g, mA;
		while (!full() && (mA = reArith.exec(masked)) !== null) {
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
				if (alt === op || full()) return;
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
		while (!full() && (mC = reCmp.exec(masked)) !== null) {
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
		while (!full() && (mL = reLog.exec(masked)) !== null) {
			var altLog = mL[0] === '&&' ? '||' : '&&';
			add(replaceAt(mL.index, 2, altLog),
				"logical '" + mL[0] + "' -> '" + altLog +
				"' at offset " + mL.index);
		}
		/* 5. Off-by-one numeric literals. */
		var reNum = /\b\d+(?:\.\d+)?\b/g, mN;
		while (!full() && (mN = reNum.exec(masked)) !== null) {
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
		var timeoutMs = clampFinite(opts.timeoutMs, 10, 10000,
			DEFAULT_TIMEOUT_MS);
		var maxRepairs = Math.floor(clampFinite(opts.maxRepairs, 0,
			MAX_REPAIRS_CAP, DEFAULT_MAX_REPAIRS));
		function finish(fields) {
			fields.durationMs = nowMs() - started;
			fields.label = fields.verified ? 'verified' : 'unverified';
			var marker = sandboxMarker(fields.sandbox || 'none');
			fields.sandboxVerified = marker.sandboxVerified;
			fields.sandboxSecurityBoundary =
				marker.sandboxSecurityBoundary;
			if (fields.sandboxWarning == null) {
				fields.sandboxWarning = marker.sandboxWarning;
			}
			/* Label contract kept ('verified'), but a fallback
			 * verification carries the explicit unverified-
			 * sandbox marker alongside it. */
			fields.verificationLabel = fields.verified
				? (fields.sandbox === 'function-fallback'
					? 'verified (unverified-sandbox)' : 'verified')
				: 'unverified';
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
			var spec0 = testSpec(tests[ti]);
			if (spec0.args && spec0.args.length > 100) {
				return Promise.resolve(finish({ verified: false,
					code: code, repairs: [], attempts: 0,
					sandbox: 'none', results: [], logs: [],
					error: 'test argument count exceeds cap' }));
			}
			if (testExpr(tests[ti]).length > TEST_EXPR_CAP) {
				return Promise.resolve(finish({ verified: false,
					code: code, repairs: [], attempts: 0,
					sandbox: 'none', results: [], logs: [],
					error: 'test expression exceeds size cap' }));
			}
		}
		var attempts = 0;
		var tried = new Set();
		tried.add(fnvHex(code) + ':' + code.length);
		function attempt(candidateCode) {
			attempts++;
			tried.add(fnvHex(candidateCode) + ':' + candidateCode.length);
			return runSandbox(candidateCode, tests, timeoutMs,
				opts.sandbox);
		}
		function success(candidateCode, repairs, run) {
			var out = finish({ verified: true, code: candidateCode,
				repairs: repairs, attempts: attempts,
				sandbox: run.sandbox,
				sandboxWarning: run.sandboxWarning || null,
				results: run.results,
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
				var frontierCap = Math.max(0, maxRepairs - repairsTried);
				best.slice(0, 3).forEach(function (parent) {
					if (frontier.length >= frontierCap) return;
					generateMutations(parent.code,
						frontierCap - frontier.length)
						.forEach(function (mut) {
							if (frontier.length >= frontierCap) return;
							if (!tried.has(fnvHex(mut.code) + ':' +
									mut.code.length)) {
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
					sandboxWarning: lastRun.sandboxWarning || null,
					results: first.results, logs: first.logs,
					timedOut: !!first.timedOut,
					error: first.error || 'tests failed' });
			});
		}).catch(function (e) {
			/* Always settle: any unexpected verifier failure is
			 * an unverified result, never a hang or rejection. */
			return finish({ verified: false, code: code, repairs: [],
				attempts: attempts, sandbox: 'none', results: [],
				logs: [], timedOut: false,
				error: String((e && e.message) || e) });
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
		this.maxHops = Math.floor(clampFinite(opts.maxHops, 1, 6, 3));
		this.perHop = Math.floor(clampFinite(opts.perHop, 1, 20, 5));
		this.threshold = isFinite(opts.threshold)
			? clamp(opts.threshold, 0, 1) : 0.12;
		this.now = opts.now || null;
		/* WeakMap keyed by chunk identity + exact title/text:
		 * a replaced or mutated chunk at the same index can
		 * never serve a stale bundle/bridge embedding. */
		this._bundleCache = new WeakMap();
		this._bridgeCache = new WeakMap();
		this._bundleCacheCount = 0;
		this._bridgeCacheCount = 0;
		this.reasoningBridgeUsed = false;
	}
	MultiHopRetriever.prototype._chunks = function () {
		return (this.kb && this.kb.chunks) || [];
	};
	MultiHopRetriever.prototype._chunkBundle = function (index, chunk) {
		var title = chunk.title || '', text = chunk.text || '';
		var hit = this._bundleCache.get(chunk);
		if (hit && hit.title === title && hit.text === text) return hit.v;
		var v = bundle(title + ' ' + text);
		if (this._bundleCacheCount >= BUNDLE_CACHE_CAP) {
			/* Evict wholesale (WeakMap has no iteration); the
			 * cap is a hard bound, not a stop-caching cliff. */
			this._bundleCache = new WeakMap();
			this._bundleCacheCount = 0;
		}
		if (!hit) this._bundleCacheCount++;
		this._bundleCache.set(chunk, { title: title, text: text, v: v });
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
		limit = Math.floor(clampFinite(limit, 1, 100, this.perHop));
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
				var title = hit.chunk.title || '';
				var text = hit.chunk.text || '';
				var cached = self._bridgeCache.get(hit.chunk);
				var emb = cached && cached.title === title &&
					cached.text === text ? cached.v : null;
				if (!emb) {
					emb = self._bridgeEmbed(title + ' ' + text);
					if (emb) {
						if (self._bridgeCacheCount >= BRIDGE_CACHE_CAP) {
							self._bridgeCache = new WeakMap();
							self._bridgeCacheCount = 0;
						}
						if (!cached) self._bridgeCacheCount++;
						self._bridgeCache.set(hit.chunk,
							{ title: title, text: text, v: emb });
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
		/* Per-call flag: never sticky from an earlier retrieve. */
		this.reasoningBridgeUsed = false;
		var decomposition = decomposeQuery(question);
		var maxHops = Math.floor(clampFinite(opts.maxHops, 1, 6, this.maxHops));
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
		return this._bundleCacheCount * 32 * 4 +
			this._bridgeCacheCount * 768 * 4 + 4096;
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
	function crc32Utf8(text) {
		var c = 0xffffffff;
		var bytes = typeof TextEncoder !== 'undefined'
			? new TextEncoder().encode(String(text))
			: null;
		if (!bytes) {
			var bin = unescape(encodeURIComponent(String(text)));
			bytes = new Uint8Array(bin.length);
			for (var b = 0; b < bin.length; b++) bytes[b] = bin.charCodeAt(b);
		}
		for (var i = 0; i < bytes.length; i++) {
			c ^= bytes[i];
			for (var k = 0; k < 8; k++) {
				c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
			}
		}
		return (c ^ 0xffffffff) >>> 0;
	}
	var skillStoreLastSavedAt = 0;
	function skillEnvelope(text) {
		var savedAt = Math.max(Date.now(), skillStoreLastSavedAt + 1);
		skillStoreLastSavedAt = savedAt;
		return JSON.stringify({ magic: 'STANPRESS-SKILLS-STORE-1',
			savedAt: savedAt, body: String(text) });
	}
	function skillUnwrap(text) {
		if (typeof text !== 'string' || !text) return null;
		try {
			var outer = JSON.parse(text);
			if (outer && outer.magic === 'STANPRESS-SKILLS-STORE-1') {
				if (typeof outer.body !== 'string' ||
					!isFinite(outer.savedAt)) return null;
				return { body: outer.body, savedAt: Number(outer.savedAt) };
			}
		} catch (e) {}
		return { body: text, savedAt: 0 };
	}
	function SkillLibrary(opts) {
		opts = opts || {};
		this.storageKey = opts.storageKey || 'stanpress-ai-skills';
		this.maxSkills = Math.floor(clampFinite(opts.maxSkills, 1, 4096,
			SKILL_MAX_DEFAULT));
		this.maxBytes = Math.floor(clampFinite(opts.maxBytes, 1024,
			4194304, SKILL_BYTES_DEFAULT));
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
		var problem = String(trace.problem || '').slice(0, 32768);
		var solution = trace.solution == null ? ''
			: String(trace.solution).slice(0, 32768);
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
		this._enforceCaps(id);
		var report = this.sizeReport();
		try {
			Object.defineProperty(skill, 'oversize', {
				value: !report.withinCaps, enumerable: false,
			});
			Object.defineProperty(skill, 'stored', {
				value: this.skills.has(id), enumerable: false,
			});
		} catch (e) {}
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
		return out.slice(0, Math.floor(clampFinite(limit, 0, 1000, 5)));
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
		var depth = isFinite(opts._depth) ? opts._depth : 0;
		var visited = opts._visited || new Set();
		if (depth > 10 || (skill.id && visited.has(skill.id))) {
			return { ok: false, text: '', value: null, bindings: null,
				skillId: skill.id || null, trace: [],
				error: 'compose recursion guard: cycle or depth exceeded' };
		}
		if (skill.id) visited.add(skill.id);
		if (!skill.stats || typeof skill.stats !== 'object') {
			skill.stats = { uses: 0, successes: 0, failures: 0,
				createdAt: this._now(), lastUsedAt: null };
		}
		['uses', 'successes', 'failures'].forEach(function (k) {
			if (!isFinite(skill.stats[k]) || skill.stats[k] < 0) {
				skill.stats[k] = 0;
			}
		});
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
						{ _nested: true, _depth: depth + 1,
							_visited: visited });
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
		}).filter(function (s) {
			return s && s.id && Array.isArray(s.steps);
		}).slice(0, 32);
		if (!list.length) return null;
		var self = this;
		list.forEach(function (s) {
			if (!self.skills.has(s.id)) self.skills.set(s.id, s);
		});
		var steps = [];
		list.forEach(function (s) {
			s.steps.forEach(function (step) {
				if (steps.length < 200) {
					steps.push(JSON.parse(JSON.stringify(step)));
				}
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
			examples: (list[0].examples || []).slice(0, 8),
			stats: { uses: 0, successes: 0, failures: 0,
				createdAt: now, lastUsedAt: null },
			bundle: (list[0].bundle || []).slice(),
			createdAt: now,
			updatedAt: now,
		};
		this.skills.set(skill.id, skill);
		this._enforceCaps(skill.id);
		try {
			Object.defineProperty(skill, 'oversize', {
				value: !this.sizeReport().withinCaps, enumerable: false,
			});
			Object.defineProperty(skill, 'stored', {
				value: this.skills.has(skill.id), enumerable: false,
			});
		} catch (e) {}
		return this._attachRecord(skill);
	};
	SkillLibrary.prototype.record = function (skillId, success) {
		var skill = this.skills.get(skillId);
		if (!skill) return false;
		if (!skill.stats) skill.stats = { uses: 0, successes: 0, failures: 0 };
		['uses', 'successes', 'failures'].forEach(function (k) {
			if (!isFinite(skill.stats[k]) || skill.stats[k] < 0) {
				skill.stats[k] = 0;
			}
		});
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
		var payload = { magic: 'STANPRESS-SKILLS-1',
			version: 1, skills: skills };
		payload.crc = crc32Utf8(JSON.stringify(payload));
		return JSON.stringify(payload);
	};
	function validSkill(skill) {
		if (!skill || typeof skill !== 'object' || Array.isArray(skill)) {
			return false;
		}
		if (typeof skill.id !== 'string' || !skill.id ||
			skill.id.length > 256) return false;
		if (typeof skill.pattern !== 'string' ||
			skill.pattern.length > 32768) return false;
		if (skill.name != null && (typeof skill.name !== 'string' ||
			skill.name.length > 1024)) return false;
		if (skill.kind != null && (typeof skill.kind !== 'string' ||
			skill.kind.length > 128)) return false;
		if (!Array.isArray(skill.steps) || !skill.steps.length ||
			skill.steps.length > 200) return false;
		for (var i = 0; i < skill.steps.length; i++) {
			var step = skill.steps[i];
			if (!step || typeof step !== 'object' ||
				Array.isArray(step)) return false;
			if (step.op === 'calc') {
				if (typeof step.template !== 'string' ||
					step.template.length > 8192) return false;
				if (step.as != null && typeof step.as !== 'string') {
					return false;
				}
			} else if (step.op === 'template') {
				if (typeof step.text !== 'string' ||
					step.text.length > 32768) return false;
			} else if (step.op === 'compose') {
				if (!Array.isArray(step.skillIds) ||
					step.skillIds.length > 100 ||
					!step.skillIds.every(function (id) {
						return typeof id === 'string' && id.length <= 256;
					})) return false;
			} else return false;
		}
		if (skill.examples != null &&
			(!Array.isArray(skill.examples) ||
				skill.examples.length > 100 ||
				!skill.examples.every(function (e) {
					return typeof e === 'string' && e.length <= 32768;
				}))) return false;
		if (skill.bundle != null &&
			(!Array.isArray(skill.bundle) || skill.bundle.length > 4096 ||
				!skill.bundle.every(function (v) {
					return isFinite(v);
				}))) return false;
		if (skill.stats != null) {
			if (typeof skill.stats !== 'object' ||
				Array.isArray(skill.stats)) return false;
			var statKeys = ['uses', 'successes', 'failures'];
			for (var k = 0; k < statKeys.length; k++) {
				var v = skill.stats[statKeys[k]];
				if (v != null && (!isFinite(v) || v < 0)) return false;
			}
		}
		if (skill.createdAt != null && !isFinite(skill.createdAt)) {
			return false;
		}
		if (skill.updatedAt != null && !isFinite(skill.updatedAt)) {
			return false;
		}
		return true;
	}
	SkillLibrary.prototype.load = function (text) {
		try {
			if (typeof text !== 'string' || !text ||
				byteLength(text) > 4194304) return false;
			var parsed = JSON.parse(text);
			if (!parsed || parsed.magic !== 'STANPRESS-SKILLS-1' ||
				parsed.version !== 1 ||
				!Array.isArray(parsed.skills) ||
				parsed.skills.length > 4096) return false;
			if (parsed.crc != null) {
				var sealed = { magic: parsed.magic,
					version: parsed.version, skills: parsed.skills };
				if (crc32Utf8(JSON.stringify(sealed)) !== parsed.crc) {
					return false;
				}
			}
			/* Deep-validate EVERY skill before mutating: a
			 * corrupt load never wipes the live library. */
			var next = new Map();
			for (var i = 0; i < parsed.skills.length; i++) {
				var skill = parsed.skills[i];
				if (!validSkill(skill) || next.has(skill.id)) return false;
				skill.stats = skill.stats ||
					{ uses: 0, successes: 0, failures: 0 };
				skill.examples = skill.examples || [];
				skill.bundle = skill.bundle || [];
				next.set(skill.id, skill);
			}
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
	SkillLibrary.prototype._enforceCaps = function (protectedId) {
		var now = this._now(), self = this;
		while (this.skills.size > this.maxSkills ||
			byteLength(this.serialize()) > this.maxBytes) {
			var worst = null, worstValue = Infinity;
			this.skills.forEach(function (skill) {
				/* Never evict the just-learned/composed skill. */
				if (protectedId && skill.id === protectedId) return;
				var v = skillValue(skill, now);
				if (v < worstValue) {
					worstValue = v; worst = skill;
				}
			});
			if (!worst) break;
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
		var minRate = isFinite(opts.minRate)
			? clamp(opts.minRate, 0, 1) : 0.34;
		var maxAgeMs = isFinite(opts.maxAgeMs) && opts.maxAgeMs >= 0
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
		var capSkills = isFinite(opts.maxSkills)
			? Math.max(0, Math.floor(opts.maxSkills)) : this.maxSkills;
		var capBytes = isFinite(opts.maxBytes)
			? Math.max(0, opts.maxBytes) : this.maxBytes;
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
	SkillLibrary.prototype._prepareSave = function () {
		if (byteLength(this.serialize()) > this.maxBytes) {
			this.consolidate();
		}
		if (byteLength(this.serialize()) > this.maxBytes) return null;
		return this.serialize();
	};
	SkillLibrary.prototype.save = function () {
		var storage = this._syncStorage();
		if (!storage) return false;
		var text = this._prepareSave();
		if (text == null) return false;
		try {
			var result = storage.setItem(this.storageKey,
				skillEnvelope(text));
			/* Sync save cannot claim success for async storage. */
			if (result && typeof result.then === 'function') {
				result.catch(function () {});
				return false;
			}
			return result !== false;
		} catch (e) { return false; }
	};
	SkillLibrary.prototype.loadFromStorage = function () {
		var storage = this._syncStorage();
		if (!storage) return false;
		try {
			var text = storage.getItem(this.storageKey);
			if (text && typeof text.then === 'function') {
				text.catch(function () {});
				return false;
			}
			var unwrapped = skillUnwrap(text);
			return unwrapped ? this.load(unwrapped.body) : false;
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
	function idbPutSkill(key, value) {
		return idbOpen().then(function (db) {
			if (!db) return false;
			return new Promise(function (resolve) {
				try {
					var tx = db.transaction('kv', 'readwrite');
					tx.objectStore('kv').put(value, key);
					tx.oncomplete = function () { resolve(true); };
					tx.onerror = function () { resolve(false); };
					tx.onabort = function () { resolve(false); };
				} catch (e) { resolve(false); }
			});
		});
	}
	function idbGetSkill(key) {
		return idbOpen().then(function (db) {
			if (!db) return null;
			return new Promise(function (resolve) {
				try {
					var req = db.transaction('kv')
						.objectStore('kv').get(key);
					req.onsuccess = function () {
						resolve(req.result == null ? null : req.result);
					};
					req.onerror = function () { resolve(null); };
				} catch (e) { resolve(null); }
			});
		});
	}
	/* Awaits the actual storage result (injected async adapter
	 * included) and writes BOTH backends inside a timestamp
	 * envelope so neither can shadow a newer copy. */
	SkillLibrary.prototype.saveAsync = function () {
		var self = this;
		var text = this._prepareSave();
		if (text == null) return Promise.resolve(false);
		var enveloped = skillEnvelope(text);
		if (this.storage) {
			return Promise.resolve()
				.then(function () {
					return self.storage.setItem(self.storageKey, enveloped);
				})
				.then(function (result) { return result !== false; })
				.catch(function () { return false; });
		}
		return idbPutSkill(this.storageKey, enveloped)
			.then(function (idbOk) {
				var lsOk = false;
				try {
					var ls = global.localStorage;
					if (ls) {
						ls.setItem(this.storageKey, enveloped);
						lsOk = true;
					}
				} catch (e) { lsOk = false; }
				return !!(idbOk || lsOk);
			}.bind(this))
			.catch(function () { return false; });
	};
	SkillLibrary.prototype.loadAsync = function () {
		var self = this;
		if (this.storage) {
			return Promise.resolve()
				.then(function () {
					return self.storage.getItem(self.storageKey);
				})
				.then(function (text) {
					var unwrapped = skillUnwrap(text);
					return unwrapped ? self.load(unwrapped.body) : false;
				})
				.catch(function () { return false; });
		}
		return idbGetSkill(this.storageKey).then(function (idbText) {
			var lsText = null;
			try {
				lsText = global.localStorage &&
					global.localStorage.getItem(self.storageKey);
			} catch (e) { lsText = null; }
			var candidates = [skillUnwrap(idbText), skillUnwrap(lsText)]
				.filter(Boolean)
				.sort(function (a, b) { return b.savedAt - a.savedAt; });
			/* Newest valid wins; a corrupt newest falls back to
			 * the older valid copy instead of wiping the library. */
			for (var i = 0; i < candidates.length; i++) {
				if (self.load(candidates[i].body)) return true;
			}
			return false;
		}).catch(function () { return false; });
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
