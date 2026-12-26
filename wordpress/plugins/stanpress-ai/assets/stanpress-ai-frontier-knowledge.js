/**
 * Orion-Synthexis frontier-knowledge module (Stanley, 2026-12-25,
 * frontier-gap items 2/3/4): benchmark error-taxonomy tooling,
 * knowledge-coverage ingestion, and long-document hierarchical
 * memory. ONE lazy sibling module: loaded only when one of these
 * surfaces is needed, never in the default plugin payload path.
 *
 * Web-standard client-side JavaScript only: no server-side
 * execution, no GGUF, no Seed weights, no downloads beyond this
 * file, no network calls. Everything runs and persists on-device
 * (injected storage adapter, else IndexedDB / localStorage /
 * in-memory fallback), sealed with version + CRC32, fail-closed.
 *
 * Benchmark protocol (Stanley, 2026-12-25): no benchmark suite is
 * run by this module or its tests in this round — taxonomy,
 * coverage, and hierarchical-memory checks use fixtures only.
 * Later protocol, recorded here for docs only: a pre-memory run
 * uses reasoning preset OFF, a post-memory run uses preset 9B,
 * and benchmarking happens only when Stanley orders it.
 *
 * Disclosures (non-removable, true by construction): Orion-Synthexis
 * is an Educational AI Technology developed by STANBEYOND / The
 * Stanley Garland Institute. It runs locally in your browser. Your
 * personal Knowledge Packs and chats stay on your device — the
 * website you are visiting never harvests them to improve this AI
 * or to help build other AI. Documents, taxonomy runs, and memory
 * slots handled here persist only in this browser's own storage.
 *
 * There are no content/safety filters in this module. The only
 * guards are security/resource guards: HTML is stripped to text
 * (script/style content dropped, tags never executed or inserted
 * as markup), bounded document/chunk/slot/byte caps with
 * truncation flagged, and CRC/version fail-closed persistence.
 * GPL-2.0-or-later (part of StanPress Beyond).
 */
(function (global) {
	'use strict';

	var VERSION = '0.1.0';
	var MAGIC = 'STANPRESS-FRONTIER-KNOWLEDGE-1';
	var STATE_VERSION = 1;

	var CAPS = {
		maxDocuments: 500,
		maxDocChars: 262144, /* 256 Ki chars per ingested document */
		maxChunks: 10000,
		maxChunkChars: 1600,
		maxSectionsPerDoc: 2000,
		maxSummaryChars: 360,
		maxSectionSlotChars: 4096,
		defaultMaxSlots: 128,
		defaultMaxMemoryBytes: 262144, /* 256 KiB episodic+outline */
		maxTaxonomyRecords: 10000,
		maxExamplesPerCategory: 3,
		maxStoredRuns: 32,
		maxPersistBytes: 4194304, /* 4 MiB sealed state ceiling */
	};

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

	/* -------------------------------------------------- utilities */
	function isObj(v) { return v !== null && typeof v === 'object'; }
	function str(v) { return v == null ? '' : String(v); }
	function clamp(n, lo, hi) {
		n = Number(n);
		if (!isFinite(n)) return lo;
		return Math.max(lo, Math.min(hi, n));
	}
	function byteLength(text) {
		var s = str(text);
		if (typeof TextEncoder !== 'undefined') {
			return new TextEncoder().encode(s).length;
		}
		return unescape(encodeURIComponent(s)).length;
	}
	function nowMs(opts) {
		if (opts && typeof opts.now === 'number') return opts.now;
		if (opts && opts.now instanceof Date) return opts.now.getTime();
		if (opts && typeof opts.now === 'string') {
			var t = Date.parse(opts.now);
			if (isFinite(t)) return t;
		}
		return Date.now();
	}
	function iso(ms) { return new Date(ms).toISOString(); }

	/* cyrb53 content hash (deterministic, not cryptographic): chunk
	 * identity/dedup and document change detection. */
	function hashString(text) {
		var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
		var s = str(text);
		for (var i = 0; i < s.length; i++) {
			var ch = s.charCodeAt(i);
			h1 = Math.imul(h1 ^ ch, 2654435761);
			h2 = Math.imul(h2 ^ ch, 1597334677);
		}
		h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
			Math.imul(h2 ^ (h2 >>> 13), 3266489909);
		h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
			Math.imul(h1 ^ (h1 >>> 13), 3266489909);
		return (h2 >>> 0).toString(16).padStart(8, '0') +
			(h1 >>> 0).toString(16).padStart(8, '0');
	}
	/* CRC32 sealing stored state against accidental drift/corruption
	 * (same scheme as the plus/reasoning modules). */
	function crc32(text) {
		var c = 0xffffffff;
		var s = str(text);
		for (var i = 0; i < s.length; i++) {
			c ^= s.charCodeAt(i) & 0xff;
			for (var k = 0; k < 8; k++) {
				c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
			}
		}
		return (c ^ 0xffffffff) >>> 0;
	}

	var STOP = {};
	('the a an and or of to in is are was were be been for on with as ' +
	 'by at from it its this that these those i you he she we they my ' +
	 'your his her our their what when where who whom how why which ' +
	 'can could do does did will would about into over under more ' +
	 'most other some such only also than too very just')
		.split(' ').forEach(function (w) { STOP[w] = true; });
	function tokens(text, keepStop) {
		var out = [];
		var parts = str(text).toLowerCase().split(/[^a-z0-9]+/);
		for (var i = 0; i < parts.length; i++) {
			var w = parts[i];
			if (!w) continue;
			if (!keepStop && (STOP[w] || w.length < 2)) continue;
			out.push(w);
		}
		return out;
	}
	function unique(list) {
		var seen = {}, out = [];
		list.forEach(function (v) {
			if (!seen[v]) { seen[v] = true; out.push(v); }
		});
		return out;
	}
	function termFreq(text) {
		var freq = {};
		tokens(text).forEach(function (w) {
			freq[w] = (freq[w] || 0) + 1;
		});
		return freq;
	}
	/* Term-overlap score of a query against a text: unique-term
	 * coverage plus a small log-tf bonus, normalized to ~[0,1]. */
	function overlapScore(queryTerms, freq) {
		if (!queryTerms.length) return { score: 0, matched: [], missing: [] };
		var matched = [], missing = [], tfBonus = 0;
		queryTerms.forEach(function (term) {
			if (freq[term]) {
				matched.push(term);
				tfBonus += Math.log(1 + freq[term]);
			} else {
				missing.push(term);
			}
		});
		var coverage = matched.length / queryTerms.length;
		var score = coverage * 0.85 +
			Math.min(0.15, tfBonus / (queryTerms.length * 4));
		return { score: score, coverage: coverage,
			matched: matched, missing: missing };
	}

	/* --------------------------------------- sealed persistence */
	function sealState(kind, payload, opts) {
		var body = JSON.stringify(payload == null ? null : payload);
		return JSON.stringify({
			magic: MAGIC, version: STATE_VERSION, kind: kind,
			savedAt: iso(nowMs(opts)), crc: crc32(body), body: body,
		});
	}
	/* Fail-closed: any magic/version/kind/CRC/JSON problem -> null.
	 * Callers validate fully before mutating live state (atomic). */
	function unsealState(text, kind) {
		if (typeof text !== 'string' || !text) return null;
		if (byteLength(text) > CAPS.maxPersistBytes) return null;
		var outer;
		try { outer = JSON.parse(text); } catch (e) { return null; }
		if (!isObj(outer) || outer.magic !== MAGIC ||
			outer.version !== STATE_VERSION ||
			(kind && outer.kind !== kind) ||
			typeof outer.body !== 'string' ||
			crc32(outer.body) !== outer.crc) {
			return null;
		}
		try { return JSON.parse(outer.body); } catch (e) { return null; }
	}

	/* Storage adapters: injected {getItem,setItem,removeItem} or
	 * {get,set,remove|delete} (sync or Promise), else the browser's
	 * localStorage, else an in-memory map. IndexedDB is the async
	 * default when no adapter is injected and IDB exists. */
	function createMemoryStorage() {
		var map = {};
		return {
			kind: 'memory',
			getItem: function (k) {
				return Object.prototype.hasOwnProperty.call(map, k)
					? map[k] : null;
			},
			setItem: function (k, v) { map[k] = String(v); },
			removeItem: function (k) { delete map[k]; },
			_dump: function () { return map; },
		};
	}
	function defaultSyncStorage(injected) {
		if (injected) return injected;
		try {
			if (global.localStorage) return global.localStorage;
		} catch (e) { /* storage may throw in some contexts */ }
		return createMemoryStorage();
	}
	function storageGet(storage, key) {
		if (!storage) return null;
		if (typeof storage.getItem === 'function') {
			return storage.getItem(key);
		}
		if (typeof storage.get === 'function') return storage.get(key);
		return null;
	}
	function storageSet(storage, key, value) {
		if (!storage) return false;
		if (typeof storage.setItem === 'function') {
			storage.setItem(key, value); return true;
		}
		if (typeof storage.set === 'function') {
			storage.set(key, value); return true;
		}
		return false;
	}
	function storageRemove(storage, key) {
		if (!storage) return false;
		if (typeof storage.removeItem === 'function') {
			storage.removeItem(key); return true;
		}
		if (typeof storage.remove === 'function') {
			storage.remove(key); return true;
		}
		if (typeof storage.delete === 'function') {
			storage.delete(key); return true;
		}
		return false;
	}
	function idbOpen() {
		return new Promise(function (resolve) {
			try {
				if (!global.indexedDB) return resolve(null);
				var req = global.indexedDB.open(
					'stanpress-ai-frontier-knowledge', 1);
				req.onupgradeneeded = function () {
					req.result.createObjectStore('kv');
				};
				req.onsuccess = function () { resolve(req.result); };
				req.onerror = function () { resolve(null); };
			} catch (e) { resolve(null); }
		});
	}
	function idbPut(key, value) {
		return idbOpen().then(function (db) {
			if (!db) return false;
			return new Promise(function (resolve) {
				try {
					var tx = db.transaction('kv', 'readwrite');
					tx.objectStore('kv').put(value, key);
					tx.oncomplete = function () { resolve(true); };
					tx.onerror = function () { resolve(false); };
				} catch (e) { resolve(false); }
			});
		});
	}
	function idbGet(key) {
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
	/* Shared save/load plumbing for the three stores below. `self`
	 * must expose serialize(), load(text)->bool, storage,
	 * storageKey, _injectedStorage (bool). */
	function syncStorageFor(self) {
		if (self.storage) return self.storage;
		if (!self._fallbackStorage) {
			self._fallbackStorage = defaultSyncStorage(null);
		}
		return self._fallbackStorage;
	}
	function storeSave(self) {
		var text = self.serialize();
		if (byteLength(text) > CAPS.maxPersistBytes) return false;
		try {
			return storageSet(syncStorageFor(self), self.storageKey, text);
		} catch (e) { return false; }
	}
	function storeLoad(self) {
		try {
			var text = storageGet(syncStorageFor(self), self.storageKey);
			return text ? self.load(text) : false;
		} catch (e) { return false; }
	}
	function storeSaveAsync(self) {
		var text = self.serialize();
		if (byteLength(text) > CAPS.maxPersistBytes) {
			return Promise.resolve(false);
		}
		if (self.storage) {
			return Promise.resolve().then(function () {
				return storageSet(self.storage, self.storageKey, text);
			}).then(function (ok) { return !!ok; })
				.catch(function () { return false; });
		}
		return idbPut(self.storageKey, text).then(function (ok) {
			return ok ? true : storeSave(self);
		});
	}
	function storeLoadAsync(self) {
		var selfRef = self;
		if (self.storage) {
			return Promise.resolve().then(function () {
				return storageGet(self.storage, self.storageKey);
			}).then(function (text) {
				return text ? selfRef.load(text) : false;
			}).catch(function () { return false; });
		}
		return idbGet(self.storageKey).then(function (text) {
			return text ? selfRef.load(text) : storeLoad(selfRef);
		});
	}

	/* ============================================================
	 * Item 2 — benchmark error-taxonomy tooling (fixtures only in
	 * this round; see the benchmark protocol in the header).
	 * ============================================================ */
	var CATEGORIES = [
		'parse', 'knowledge', 'reasoning', 'arithmetic', 'format',
		'retrieval', 'code', 'timeout', 'unknown',
	];
	/* Tie-break priority when rule weights are equal: hard,
	 * mechanical failures outrank soft judgment categories. */
	var CATEGORY_PRIORITY = {
		timeout: 8, parse: 7, code: 6, retrieval: 5, arithmetic: 4,
		format: 3, knowledge: 2, reasoning: 1, unknown: 0,
	};

	function recordField(record, names) {
		for (var i = 0; i < names.length; i++) {
			if (record[names[i]] !== undefined &&
				record[names[i]] !== null) {
				return record[names[i]];
			}
		}
		return undefined;
	}
	function lastNumber(text) {
		var matches = str(text).match(/-?\d[\d,]*(?:\.\d+)?%?/g);
		if (!matches || !matches.length) return null;
		var raw = matches[matches.length - 1].replace(/,/g, '');
		var pct = raw.charAt(raw.length - 1) === '%';
		var value = parseFloat(raw);
		return isFinite(value) ? { value: value, percent: pct } : null;
	}
	function tryParseJson(text) {
		var s = str(text).trim();
		if (!s || (s.charAt(0) !== '{' && s.charAt(0) !== '[')) {
			return { attempted: false, ok: false, value: null };
		}
		try {
			return { attempted: true, ok: true, value: JSON.parse(s) };
		} catch (e) {
			return { attempted: true, ok: false, value: null };
		}
	}

	/* classifyFailure(record) -> {category, isFailure, confidence,
	 * evidence:[{rule,category,weight,detail}], secondary:[...]}.
	 * Deterministic weighted rules; every point scored is explained
	 * by an evidence entry so a human can audit the label. Passing
	 * records classify as category 'none', isFailure false. */
	function classifyFailure(record) {
		record = isObj(record) ? record : {};
		var id = recordField(record, ['id', 'caseId', 'name']);
		var passed = recordField(record, ['passed', 'correct', 'ok', 'pass']);
		if (passed === true) {
			return {
				id: id == null ? null : id, category: 'none',
				isFailure: false, confidence: 1,
				evidence: [{ rule: 'record-passed', category: 'none',
					weight: 1, detail: 'record is marked passed' }],
				secondary: [],
			};
		}
		var question = str(recordField(record,
			['question', 'prompt', 'input', 'problem']));
		var expected = recordField(record,
			['expected', 'gold', 'reference', 'answerKey']);
		var actual = recordField(record,
			['actual', 'output', 'answer', 'response', 'prediction']);
		var error = str(recordField(record,
			['error', 'errorMessage', 'exception', 'stderr']));
		var errorType = str(recordField(record,
			['errorType', 'exceptionType', 'kind']));
		var haystack = (error + ' ' + errorType).toLowerCase();

		var scores = {}, evidence = [];
		function add(category, weight, rule, detail) {
			scores[category] = (scores[category] || 0) + weight;
			evidence.push({ rule: rule, category: category,
				weight: weight, detail: detail });
		}

		/* Explicit label from the harness, when present and valid. */
		var explicit = str(recordField(record,
			['failureCategory', 'category', 'failureKind']))
			.toLowerCase();
		if (CATEGORIES.indexOf(explicit) >= 0 && explicit !== 'unknown') {
			add(explicit, 6, 'explicit-category',
				'harness labelled this failure "' + explicit + '"');
		}

		/* timeout */
		var durationMs = Number(recordField(record,
			['durationMs', 'elapsedMs', 'latencyMs']));
		var timeoutMs = Number(recordField(record,
			['timeoutMs', 'deadlineMs', 'limitMs']));
		if (record.timedOut === true || record.timeout === true) {
			add('timeout', 10, 'timed-out-flag', 'record timedOut flag set');
		}
		if (/timed?\s*out|deadline exceeded|timeout/.test(haystack)) {
			add('timeout', 9, 'timeout-error',
				'error mentions timeout/deadline: ' + error.slice(0, 120));
		}
		if (isFinite(durationMs) && isFinite(timeoutMs) &&
			timeoutMs > 0 && durationMs >= timeoutMs) {
			add('timeout', 8, 'duration-over-limit',
				'duration ' + durationMs + 'ms >= limit ' + timeoutMs + 'ms');
		}

		/* parse: output could not be parsed at all */
		if (/syntaxerror|parse error|failed to parse|invalid json|unexpected token|unterminated|not valid json|json\.parse/.test(haystack)) {
			add('parse', 9, 'parse-error',
				'error is a parse/syntax failure: ' + error.slice(0, 120));
		}
		var expectedJson = tryParseJson(expected);
		var actualJson = tryParseJson(actual);
		if (expectedJson.attempted && expectedJson.ok &&
			actual !== undefined && !actualJson.ok) {
			add('parse', 8, 'expected-json-actual-unparseable',
				'expected is valid JSON but actual does not parse as JSON');
		}

		/* code: the produced/ran code failed */
		if (/referenceerror|typeerror|runtimeerror|traceback|assertionerror|exit code|segfault|stack trace|nameerror|indexerror|keyerror/.test(haystack)) {
			add('code', 9, 'code-runtime-error',
				'error is a code runtime failure: ' + error.slice(0, 120));
		}
		var testResults = recordField(record, ['testResults', 'tests']);
		if (Array.isArray(testResults) && testResults.length &&
			testResults.some(function (t) {
				return isObj(t) && (t.pass === false || t.passed === false);
			})) {
			add('code', 8, 'code-tests-failed',
				'one or more code tests failed');
		}
		if (record.code !== undefined &&
			(record.exitCode !== undefined && Number(record.exitCode) !== 0)) {
			add('code', 8, 'code-exit-nonzero',
				'code exited with code ' + record.exitCode);
		}

		/* retrieval: evidence was missing or wrong */
		var retrieved = recordField(record,
			['retrieved', 'retrieval', 'contextChunks', 'sources']);
		var citations = recordField(record, ['citations', 'citation']);
		if (Array.isArray(retrieved) && retrieved.length === 0) {
			add('retrieval', 8, 'retrieval-empty',
				'retrieval returned zero chunks');
		}
		if (/no (evidence|results|context|documents)|retrieval (failed|empty|miss)|not found in (the )?(context|documents|knowledge)|empty context/.test(haystack)) {
			add('retrieval', 8, 'retrieval-error',
				'error reports missing retrieved evidence');
		}
		if (record.requiresCitation === true &&
			(!citations || (Array.isArray(citations) &&
				citations.length === 0))) {
			add('retrieval', 7, 'citation-missing',
				'citations required but none produced');
		}
		if (record.hallucinatedCitation === true ||
			record.citationValid === false) {
			add('retrieval', 8, 'citation-invalid',
				'citation does not resolve to retrieved evidence');
		}

		/* arithmetic: numeric answer, wrong value */
		var expectedNum = lastNumber(expected);
		var actualNum = lastNumber(actual);
		var numericMismatch = expectedNum && actualNum &&
			Math.abs(expectedNum.value - actualNum.value) >
				Math.max(1e-9, Math.abs(expectedNum.value) * 1e-9);
		if (/arithmetic|calculation error|miscalculat|numeric (error|mismatch)/.test(haystack)) {
			add('arithmetic', 8, 'arithmetic-error',
				'error reports an arithmetic/calculation failure');
		}
		if (numericMismatch &&
			/[\d]\s*[+\-*/x×÷%]|\bpercent\b|\bsum\b|\btotal\b|\bhow many\b|\bcalculate\b/i
				.test(question)) {
			add('arithmetic', 8, 'numeric-mismatch-math-question',
				'expected ' + expectedNum.value + ' but got ' +
				actualNum.value + ' on a math question');
		} else if (numericMismatch && expectedNum && actualNum &&
			str(expected).trim().match(/^-?[\d,.]+%?$/)) {
			add('arithmetic', 6, 'numeric-mismatch',
				'expected numeric ' + expectedNum.value +
				' but got ' + actualNum.value);
		}
		if (record.calculatorMismatch === true) {
			add('arithmetic', 7, 'calculator-mismatch',
				'calculator grounding disagrees with the answer');
		}

		/* format: parseable, but shape/constraints violated */
		if (/format|schema|missing (field|key)|unexpected (field|key)|wrong (case|length)|regex|pattern mismatch|validation failed/.test(haystack) &&
			!/parse|invalid json/.test(haystack)) {
			add('format', 8, 'format-error',
				'error reports a format/schema violation');
		}
		if (expectedJson.ok && actualJson.ok &&
			isObj(expectedJson.value) && isObj(actualJson.value) &&
			!Array.isArray(expectedJson.value) &&
			!Array.isArray(actualJson.value)) {
			var expectedKeys = Object.keys(expectedJson.value).sort();
			var actualKeys = Object.keys(actualJson.value).sort();
			if (expectedKeys.join(',') !== actualKeys.join(',')) {
				add('format', 8, 'json-key-mismatch',
					'JSON keys differ: expected [' +
					expectedKeys.join(',') + '] got [' +
					actualKeys.join(',') + ']');
			}
		}
		if (record.formatValid === false || record.schemaValid === false) {
			add('format', 8, 'format-invalid-flag',
				'format/schema validation flag is false');
		}
		var maxLen = Number(recordField(record,
			['maxLength', 'maxChars', 'lengthLimit']));
		if (isFinite(maxLen) && maxLen > 0 &&
			str(actual).length > maxLen) {
			add('format', 6, 'length-limit-exceeded',
				'actual length ' + str(actual).length +
				' exceeds limit ' + maxLen);
		}

		/* knowledge: wrong/missing fact, entity, or date */
		if (/unknown fact|missing knowledge|knowledge gap|wrong (entity|fact|date|name)|factual error|hallucinat/.test(haystack) &&
			!/citation/.test(haystack)) {
			add('knowledge', 8, 'knowledge-error',
				'error reports a factual/knowledge failure');
		}
		if (record.knowledgeGap === true || record.wrongEntity === true ||
			record.factCorrect === false) {
			add('knowledge', 8, 'knowledge-flag',
				'record flags a knowledge/fact failure');
		}
		if (!numericMismatch && expected !== undefined &&
			actual !== undefined && str(expected).trim() &&
			str(actual).trim() &&
			str(expected).trim().toLowerCase() !==
				str(actual).trim().toLowerCase() &&
			/^(who|when|where|what is the (name|capital|author|founder))/i
				.test(question.trim())) {
			add('knowledge', 5, 'factoid-answer-mismatch',
				'factoid question answered with a different entity/value');
		}

		/* reasoning: logic/inference went wrong */
		if (/logic(al)? error|reasoning (error|failure)|contradiction|invalid inference|multi-?step|chain.of.thought/.test(haystack)) {
			add('reasoning', 8, 'reasoning-error',
				'error reports a reasoning/logic failure');
		}
		if (record.reasoningFlawed === true ||
			record.logicCorrect === false) {
			add('reasoning', 8, 'reasoning-flag',
				'record flags a reasoning failure');
		}
		if (Array.isArray(record.steps) && record.steps.length >= 2 &&
			passed === false && !numericMismatch) {
			add('reasoning', 4, 'multi-step-wrong-conclusion',
				record.steps.length +
				' reasoning steps ending in a wrong conclusion');
		}

		var ranked = Object.keys(scores).sort(function (a, b) {
			if (scores[b] !== scores[a]) return scores[b] - scores[a];
			return CATEGORY_PRIORITY[b] - CATEGORY_PRIORITY[a];
		});
		if (!ranked.length) {
			return {
				id: id == null ? null : id, category: 'unknown',
				isFailure: true, confidence: 0.2,
				evidence: [{ rule: 'no-rule-matched',
					category: 'unknown', weight: 0,
					detail: 'no taxonomy rule matched this record' }],
				secondary: [],
			};
		}
		var top = ranked[0];
		var secondWeight = ranked.length > 1 ? scores[ranked[1]] : 0;
		var confidence = Math.min(0.99,
			scores[top] / (scores[top] + secondWeight + 1));
		return {
			id: id == null ? null : id,
			category: top,
			isFailure: true,
			confidence: confidence,
			score: scores[top],
			evidence: evidence.filter(function (e) {
				return e.category === top;
			}),
			allEvidence: evidence,
			secondary: ranked.slice(1).map(function (cat) {
				return { category: cat, score: scores[cat] };
			}),
		};
	}

	/* Fixture records: one clear case per category plus unknown and
	 * a pass. Fixtures only — no benchmark suite runs in this round. */
	var TAXONOMY_FIXTURES = [
		{ id: 'fx-parse', question: 'Return JSON with a name field.',
			expected: '{"name":"Ada"}', actual: '{"name":"Ada"',
			error: 'SyntaxError: Unexpected end of JSON input',
			passed: false },
		{ id: 'fx-knowledge', question: 'Who founded Acme Industries?',
			expected: 'Jane Quill', actual: 'Hank Scorpio',
			passed: false },
		{ id: 'fx-reasoning',
			question: 'If all Bloops are Razzies and all Razzies are ' +
				'Lazzies, are all Bloops Lazzies?',
			expected: 'Yes', actual: 'No',
			steps: ['Bloops are Razzies', 'Razzies are Lazzies',
				'Therefore Bloops are not Lazzies'],
			error: 'logical error: invalid inference', passed: false },
		{ id: 'fx-arithmetic', question: 'What is 20% of 150?',
			expected: '30', actual: 'The answer is 35.', passed: false },
		{ id: 'fx-format', question: 'Return JSON with name and age.',
			expected: '{"name":"Ada","age":36}',
			actual: '{"fullName":"Ada","years":36}', passed: false },
		{ id: 'fx-retrieval',
			question: 'According to the docs, what is the Zorblax ' +
				'warranty period?',
			expected: '2 years', actual: 'It is probably 5 years.',
			retrieved: [], requiresCitation: true, citations: [],
			passed: false },
		{ id: 'fx-code', question: 'Write add(a, b).',
			code: 'function add(a,b){ return a - b; }',
			testResults: [{ pass: false }, { pass: false }],
			error: 'AssertionError: expected 5, got -1', passed: false },
		{ id: 'fx-timeout', question: 'Summarize the archive.',
			expected: 'summary', actual: '', timedOut: true,
			durationMs: 30000, timeoutMs: 30000, passed: false },
		{ id: 'fx-unknown', question: 'Do the thing.',
			expected: 'done', actual: 'hmm', passed: false },
		{ id: 'fx-pass', question: 'What is 2 + 2?',
			expected: '4', actual: '4', passed: true },
	];

	/* aggregateRun(records, opts) -> run report with per-category
	 * counts, rates, and capped examples. */
	function aggregateRun(records, opts) {
		opts = opts || {};
		var list = Array.isArray(records) ? records : [];
		var truncated = list.length > CAPS.maxTaxonomyRecords;
		if (truncated) list = list.slice(0, CAPS.maxTaxonomyRecords);
		var maxExamples = clamp(
			opts.maxExamplesPerCategory == null
				? CAPS.maxExamplesPerCategory
				: opts.maxExamplesPerCategory, 0, 25);
		var categories = {};
		CATEGORIES.forEach(function (cat) {
			categories[cat] = { category: cat, count: 0,
				rateOfTotal: 0, rateOfFailures: 0, examples: [] };
		});
		var passed = 0, failed = 0;
		var classifications = list.map(function (record, index) {
			var result = classifyFailure(record);
			result.index = index;
			if (!result.isFailure) {
				passed++;
			} else {
				failed++;
				var bucket = categories[result.category];
				bucket.count++;
				if (bucket.examples.length < maxExamples) {
					bucket.examples.push({
						id: result.id,
						question: str(recordField(record,
							['question', 'prompt', 'input', 'problem']))
							.slice(0, 200),
						expected: str(recordField(record,
							['expected', 'gold', 'reference']))
							.slice(0, 200),
						actual: str(recordField(record,
							['actual', 'output', 'answer', 'response']))
							.slice(0, 200),
						confidence: result.confidence,
						evidence: result.evidence,
					});
				}
			}
			return result;
		});
		var total = list.length;
		CATEGORIES.forEach(function (cat) {
			var bucket = categories[cat];
			bucket.rateOfTotal = total ? bucket.count / total : 0;
			bucket.rateOfFailures = failed ? bucket.count / failed : 0;
		});
		return {
			kind: 'taxonomy-run-report',
			version: STATE_VERSION,
			name: str(opts.name || 'run'),
			generatedAt: iso(nowMs(opts)),
			total: total, passed: passed, failed: failed,
			passRate: total ? passed / total : 0,
			failureRate: total ? failed / total : 0,
			truncated: truncated,
			categories: categories,
			classifications: classifications,
		};
	}
	function asReport(input, opts) {
		if (Array.isArray(input)) return aggregateRun(input, opts);
		if (isObj(input) && isObj(input.categories)) return input;
		return aggregateRun([], opts);
	}
	/* compareRuns(a, b): reports or raw record arrays. Deltas are
	 * b - a; a category "improved" when its failure count fell. */
	function compareRuns(a, b, opts) {
		var ra = asReport(a, opts), rb = asReport(b, opts);
		var categories = {}, improved = [], worsened = [], unchanged = [];
		CATEGORIES.forEach(function (cat) {
			var ca = ra.categories[cat] || { count: 0, rateOfTotal: 0 };
			var cb = rb.categories[cat] || { count: 0, rateOfTotal: 0 };
			var countDelta = cb.count - ca.count;
			categories[cat] = {
				category: cat,
				countA: ca.count, countB: cb.count,
				countDelta: countDelta,
				rateA: ca.rateOfTotal, rateB: cb.rateOfTotal,
				rateDelta: cb.rateOfTotal - ca.rateOfTotal,
			};
			if (countDelta < 0) improved.push(cat);
			else if (countDelta > 0) worsened.push(cat);
			else unchanged.push(cat);
		});
		return {
			kind: 'taxonomy-run-comparison',
			version: STATE_VERSION,
			nameA: ra.name, nameB: rb.name,
			totalA: ra.total, totalB: rb.total,
			totalDelta: rb.total - ra.total,
			passedA: ra.passed, passedB: rb.passed,
			passRateA: ra.passRate, passRateB: rb.passRate,
			passRateDelta: rb.passRate - ra.passRate,
			failedA: ra.failed, failedB: rb.failed,
			failureDelta: rb.failed - ra.failed,
			categories: categories,
			improved: improved, worsened: worsened,
			unchanged: unchanged,
		};
	}
	function pct(rate) { return (rate * 100).toFixed(1) + '%'; }
	function mdCell(text) {
		return str(text).replace(/\|/g, '\\|').replace(/\n+/g, ' ');
	}
	function exportReportJSON(report) {
		return JSON.stringify(asReport(report), null, 2);
	}
	function exportReportMarkdown(report, comparison) {
		var r = asReport(report);
		var lines = [];
		lines.push('# Error taxonomy report: ' + mdCell(r.name));
		lines.push('');
		lines.push('- Generated: ' + r.generatedAt);
		lines.push('- Total: ' + r.total + ' · Passed: ' + r.passed +
			' (' + pct(r.passRate) + ') · Failed: ' + r.failed +
			' (' + pct(r.failureRate) + ')');
		if (r.truncated) {
			lines.push('- Note: input truncated at ' +
				CAPS.maxTaxonomyRecords + ' records.');
		}
		lines.push('');
		lines.push('| Category | Count | % of total | % of failures |');
		lines.push('|---|---:|---:|---:|');
		CATEGORIES.forEach(function (cat) {
			var b = r.categories[cat];
			lines.push('| ' + cat + ' | ' + b.count + ' | ' +
				pct(b.rateOfTotal) + ' | ' + pct(b.rateOfFailures) + ' |');
		});
		CATEGORIES.forEach(function (cat) {
			var b = r.categories[cat];
			if (!b.examples.length) return;
			lines.push('');
			lines.push('## ' + cat + ' examples (' + b.examples.length +
				' of ' + b.count + ')');
			b.examples.forEach(function (ex) {
				lines.push('- `' + mdCell(ex.id == null ? '?' : ex.id) +
					'` Q: ' + mdCell(ex.question) +
					' · expected: ' + mdCell(ex.expected) +
					' · actual: ' + mdCell(ex.actual) +
					' · evidence: ' + ex.evidence.map(function (e) {
						return e.rule;
					}).join(', '));
			});
		});
		if (comparison && isObj(comparison.categories)) {
			lines.push('');
			lines.push('## Comparison: ' + mdCell(comparison.nameA) +
				' -> ' + mdCell(comparison.nameB));
			lines.push('');
			lines.push('- Pass rate: ' + pct(comparison.passRateA) +
				' -> ' + pct(comparison.passRateB) + ' (' +
				(comparison.passRateDelta >= 0 ? '+' : '') +
				pct(comparison.passRateDelta) + ')');
			lines.push('');
			lines.push('| Category | Count A | Count B | Delta |');
			lines.push('|---|---:|---:|---:|');
			CATEGORIES.forEach(function (cat) {
				var c = comparison.categories[cat];
				lines.push('| ' + cat + ' | ' + c.countA + ' | ' +
					c.countB + ' | ' +
					(c.countDelta > 0 ? '+' : '') + c.countDelta + ' |');
			});
			lines.push('');
			lines.push('- Improved: ' +
				(comparison.improved.join(', ') || 'none'));
			lines.push('- Worsened: ' +
				(comparison.worsened.join(', ') || 'none'));
		}
		lines.push('');
		lines.push('_' + DISCLOSURES.text + '_');
		return lines.join('\n') + '\n';
	}

	/* TaxonomyStore: named run reports persisted locally through an
	 * injected storage adapter (version + CRC sealed, fail-closed). */
	function TaxonomyStore(opts) {
		opts = opts || {};
		this.storage = opts.storage || null;
		this.storageKey = opts.storageKey ||
			'stanpress-ai-frontier-taxonomy';
		this.maxRuns = clamp(opts.maxRuns || CAPS.maxStoredRuns,
			1, 256);
		this.runs = []; /* [{name, savedAt, report}] oldest first */
	}
	TaxonomyStore.prototype.addRun = function (name, records, opts) {
		opts = opts || {};
		opts.name = name || opts.name || 'run';
		var report = Array.isArray(records)
			? aggregateRun(records, opts) : asReport(records, opts);
		this.runs = this.runs.filter(function (r) {
			return r.name !== report.name;
		});
		this.runs.push({ name: report.name,
			savedAt: iso(nowMs(opts)), report: report });
		while (this.runs.length > this.maxRuns) this.runs.shift();
		return report;
	};
	TaxonomyStore.prototype.getRun = function (name) {
		for (var i = 0; i < this.runs.length; i++) {
			if (this.runs[i].name === name) return this.runs[i].report;
		}
		return null;
	};
	TaxonomyStore.prototype.listRuns = function () {
		return this.runs.map(function (r) {
			return { name: r.name, savedAt: r.savedAt,
				total: r.report.total, passed: r.report.passed,
				failed: r.report.failed, passRate: r.report.passRate };
		});
	};
	TaxonomyStore.prototype.compare = function (nameA, nameB) {
		var a = this.getRun(nameA), b = this.getRun(nameB);
		if (!a || !b) return null;
		return compareRuns(a, b);
	};
	TaxonomyStore.prototype.serialize = function () {
		return sealState('taxonomy', { runs: this.runs });
	};
	TaxonomyStore.prototype.load = function (text) {
		var payload = unsealState(text, 'taxonomy');
		if (!payload || !Array.isArray(payload.runs)) return false;
		var runs = [];
		for (var i = 0; i < payload.runs.length; i++) {
			var r = payload.runs[i];
			if (!isObj(r) || !isObj(r.report) ||
				!isObj(r.report.categories)) return false;
			runs.push({ name: str(r.name), savedAt: str(r.savedAt),
				report: r.report });
		}
		this.runs = runs.slice(-this.maxRuns);
		return true;
	};
	TaxonomyStore.prototype.save = function () { return storeSave(this); };
	TaxonomyStore.prototype.loadFromStorage = function () {
		return storeLoad(this);
	};
	TaxonomyStore.prototype.saveAsync = function () {
		return storeSaveAsync(this);
	};
	TaxonomyStore.prototype.loadAsync = function () {
		return storeLoadAsync(this);
	};
	TaxonomyStore.prototype.residentBytes = function () {
		return byteLength(JSON.stringify(this.runs)) + 512;
	};

	/* ============================================================
	 * Item 3 — knowledge coverage ingestion.
	 * Documents (markdown / text / HTML) -> sections -> chunks with
	 * provenance, dedup by content hash, delta updates against a
	 * previous manifest, index size accounting, coverage-gap and
	 * stale-chunk reports. Bounded caps; truncation is flagged.
	 * ============================================================ */
	function decodeEntities(text) {
		return str(text)
			.replace(/&#x([0-9a-fA-F]+);/g, function (m, hex) {
				var n = parseInt(hex, 16);
				return n > 0 && n < 0x110000
					? String.fromCodePoint(n) : m;
			})
			.replace(/&#(\d+);/g, function (m, dec) {
				var n = parseInt(dec, 10);
				return n > 0 && n < 0x110000
					? String.fromCodePoint(n) : m;
			})
			.replace(/&nbsp;/gi, ' ')
			.replace(/&quot;/gi, '"')
			.replace(/&apos;/gi, "'")
			.replace(/&#39;/g, "'")
			.replace(/&lt;/gi, '<')
			.replace(/&gt;/gi, '>')
			.replace(/&amp;/gi, '&');
	}
	/* HTML -> normalized markdown-like text. Script/style/iframe/
	 * object/embed/noscript/template content is dropped entirely;
	 * headings become markdown headings so section structure and
	 * paths survive; every other tag is stripped. The result is
	 * plain text only — never re-inserted as markup by this module. */
	function htmlToText(html) {
		var s = str(html);
		s = s.replace(/<!--[\s\S]*?-->/g, ' ');
		s = s.replace(
			/<(script|style|iframe|object|embed|noscript|template|svg|form|button|input|select|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
			' ');
		s = s.replace(
			/<(script|style|iframe|object|embed|noscript|template)\b[^>]*\/?>/gi,
			' ');
		s = s.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi,
			function (m, level, inner) {
				var title = decodeEntities(
					inner.replace(/<[^>]+>/g, ' '))
					.replace(/\s+/g, ' ').trim();
				var hashes = '';
				for (var i = 0; i < Number(level); i++) hashes += '#';
				return '\n\n' + hashes + ' ' + title + '\n\n';
			});
		s = s.replace(/<\s*br\s*\/?>/gi, '\n');
		s = s.replace(/<\/(p|div|li|tr|section|article|header|footer|main|blockquote|pre|table|ul|ol)\s*>/gi, '\n\n');
		s = s.replace(/<li\b[^>]*>/gi, '\n- ');
		s = s.replace(/<[^>]+>/g, ' ');
		s = decodeEntities(s);
		s = s.replace(/[ \t]+/g, ' ')
			.replace(/\n[ \t]+/g, '\n')
			.replace(/\n{3,}/g, '\n\n');
		return s.trim();
	}
	function detectFormat(doc) {
		var mime = str(doc.mime || doc.type).toLowerCase();
		var name = str(doc.name || doc.title).toLowerCase();
		if (mime.indexOf('html') >= 0 || /\.html?$/.test(name)) {
			return 'html';
		}
		if (mime.indexOf('markdown') >= 0 || /\.(md|markdown)$/.test(name)) {
			return 'markdown';
		}
		var head = str(doc.content).slice(0, 512).trim().toLowerCase();
		if (head.indexOf('<!doctype html') === 0 ||
			head.indexOf('<html') === 0 ||
			/<(div|p|h[1-6]|body)\b/.test(head)) {
			return 'html';
		}
		return mime.indexOf('text') >= 0 || /\.txt$/.test(name)
			? 'text' : 'markdown';
	}
	/* Minimal YAML-ish frontmatter: flat `key: value` lines between
	 * --- fences. Temporal metadata: validFrom/validTo (also
	 * valid_from / valid_until / expires). Values stay strings;
	 * dates are parsed where compared. */
	function parseFrontmatter(text) {
		var match = str(text).match(
			/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?/);
		if (!match) return { meta: {}, body: str(text) };
		var meta = {};
		match[1].split(/\r?\n/).forEach(function (line) {
			var kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
			if (!kv) return;
			var value = kv[2].trim().replace(/^["']|["']$/g, '');
			meta[kv[1]] = value;
		});
		return { meta: meta, body: str(text).slice(match[0].length) };
	}
	function temporalMeta(meta) {
		meta = meta || {};
		function pick(names) {
			for (var i = 0; i < names.length; i++) {
				if (meta[names[i]]) return str(meta[names[i]]);
			}
			return null;
		}
		return {
			validFrom: pick(['validFrom', 'valid_from', 'valid-from',
				'effectiveFrom', 'effective_from']),
			validTo: pick(['validTo', 'valid_to', 'valid-until',
				'validUntil', 'expires', 'expiry', 'effectiveTo']),
		};
	}
	/* Split normalized text into sections by markdown headings.
	 * Section: {title, level, path:[titles], charStart, charEnd,
	 * bodyStart, body}. Offsets index into the normalized text. */
	function splitSections(text, fallbackTitle, maxSections) {
		var lines = str(text).split('\n');
		var sections = [];
		var stack = []; /* [{title, level}] */
		var offset = 0;
		var current = null;
		function openSection(title, level, charStart, bodyStart) {
			while (stack.length &&
				(stack[stack.length - 1].level >= level ||
					(level >= 1 &&
						stack[stack.length - 1].level === 0))) {
				stack.pop();
			}
			stack.push({ title: title, level: level });
			current = {
				title: title, level: level,
				path: stack.map(function (s) { return s.title; }),
				charStart: charStart, bodyStart: bodyStart,
				charEnd: charStart, body: '',
			};
			sections.push(current);
		}
		openSection(fallbackTitle || '(preamble)', 0, 0, 0);
		lines.forEach(function (line) {
			var lineStart = offset;
			offset += line.length + 1; /* + newline */
			var heading = line.match(/^(#{1,6})[ \t]+(.+?)[ \t]*#*$/);
			if (heading && sections.length < maxSections) {
				if (current) current.charEnd = lineStart;
				openSection(heading[2].trim(), heading[1].length,
					lineStart, offset);
			}
		});
		if (current) current.charEnd = str(text).length;
		sections.forEach(function (section) {
			section.body = str(text)
				.slice(section.bodyStart, section.charEnd);
		});
		/* Drop an empty preamble when real headings follow. */
		if (sections.length > 1 && sections[0].level === 0 &&
			!sections[0].body.trim()) {
			sections.shift();
		}
		return sections;
	}
	/* parseDocument(doc, opts) -> normalized document with sections.
	 * doc: {name, content, mime?}. Caps: maxDocChars (truncation
	 * flagged), maxSectionsPerDoc. */
	function parseDocument(doc, opts) {
		opts = opts || {};
		doc = isObj(doc) ? doc : {};
		var maxDocChars = clamp(opts.maxDocChars || CAPS.maxDocChars,
			256, 4194304);
		var raw = str(doc.content == null ? doc.text : doc.content);
		var originalChars = raw.length;
		var truncated = originalChars > maxDocChars;
		if (truncated) raw = raw.slice(0, maxDocChars);
		var format = detectFormat(
			{ name: doc.name, mime: doc.mime, content: raw });
		var front = format === 'html'
			? { meta: {}, body: raw } : parseFrontmatter(raw);
		var meta = front.meta;
		/* Doc-level temporal metadata may also arrive as fields. */
		['validFrom', 'validTo', 'valid_from', 'valid_to'].forEach(
			function (key) {
				if (doc[key] && !meta[key]) meta[key] = str(doc[key]);
			});
		var text = format === 'html'
			? htmlToText(front.body)
			: front.body.replace(/\r\n/g, '\n').trim();
		var name = str(doc.name || doc.title || meta.title ||
			'untitled');
		var sections = splitSections(text,
			str(meta.title || name),
			clamp(opts.maxSectionsPerDoc || CAPS.maxSectionsPerDoc,
				1, 10000));
		var temporal = temporalMeta(meta);
		return {
			name: name,
			mime: str(doc.mime || ''),
			format: format,
			meta: meta,
			title: str(meta.title || name),
			text: text,
			sections: sections,
			hash: hashString(text),
			originalChars: originalChars,
			chars: text.length,
			bytes: byteLength(text),
			truncated: truncated,
			validFrom: temporal.validFrom,
			validTo: temporal.validTo,
		};
	}
	/* Split a section body into chunk slices with exact offsets
	 * (relative to the normalized document text via bodyStart).
	 * Breaks prefer paragraph > sentence > space boundaries. */
	function chunkSlices(body, bodyStart, maxChunkChars) {
		var slices = [];
		var pos = 0;
		var len = body.length;
		while (pos < len) {
			while (pos < len && /\s/.test(body.charAt(pos))) pos++;
			if (pos >= len) break;
			var end = Math.min(len, pos + maxChunkChars);
			if (end < len) {
				var floor = pos + Math.floor(maxChunkChars * 0.5);
				var window = body.slice(floor, end);
				var breakAt = -1;
				var para = window.lastIndexOf('\n\n');
				if (para >= 0) breakAt = floor + para;
				if (breakAt < 0) {
					var sentence = Math.max(
						window.lastIndexOf('. '),
						window.lastIndexOf('! '),
						window.lastIndexOf('? '));
					if (sentence >= 0) breakAt = floor + sentence + 1;
				}
				if (breakAt < 0) {
					var space = window.lastIndexOf(' ');
					if (space >= 0) breakAt = floor + space;
				}
				if (breakAt > pos) end = breakAt;
			}
			var sliceEnd = end;
			while (sliceEnd > pos && /\s/.test(body.charAt(sliceEnd - 1))) {
				sliceEnd--;
			}
			if (sliceEnd > pos) {
				slices.push({
					text: body.slice(pos, sliceEnd),
					charStart: bodyStart + pos,
					charEnd: bodyStart + sliceEnd,
				});
			}
			pos = end;
		}
		return slices;
	}

	/* CoverageIndex: the ingested chunk store + manifest + reports.
	 * ingest(docs) replaces the corpus and returns the delta versus
	 * the previous manifest (first ingest: everything added). */
	function CoverageIndex(opts) {
		opts = opts || {};
		this.storage = opts.storage || null;
		this.storageKey = opts.storageKey ||
			'stanpress-ai-frontier-coverage';
		this.maxDocuments = clamp(opts.maxDocuments ||
			CAPS.maxDocuments, 1, 5000);
		this.maxDocChars = clamp(opts.maxDocChars ||
			CAPS.maxDocChars, 256, 4194304);
		this.maxChunks = clamp(opts.maxChunks || CAPS.maxChunks,
			1, 100000);
		this.maxChunkChars = clamp(opts.maxChunkChars ||
			CAPS.maxChunkChars, 64, 65536);
		this.chunks = []; /* deduped chunk records */
		this.documents = {}; /* name -> manifest entry */
		this.manifestData = null;
		this.duplicates = 0;
		this.droppedChunks = 0;
		this.droppedDocuments = 0;
	}
	CoverageIndex.prototype.ingest = function (docs, opts) {
		opts = opts || {};
		var ingestedAtMs = nowMs(opts);
		var previous = this.manifestData;
		var list = Array.isArray(docs) ? docs : [];
		this.droppedDocuments = Math.max(0,
			list.length - this.maxDocuments);
		list = list.slice(0, this.maxDocuments);

		var byHash = {};
		var chunks = [];
		var documents = {};
		var duplicates = 0, droppedChunks = 0;
		var self = this;
		list.forEach(function (doc) {
			var parsed = parseDocument(doc, {
				maxDocChars: self.maxDocChars,
			});
			var entry = {
				name: parsed.name, format: parsed.format,
				hash: parsed.hash, bytes: parsed.bytes,
				chars: parsed.chars,
				originalChars: parsed.originalChars,
				truncated: parsed.truncated,
				sections: parsed.sections.length,
				chunkHashes: [],
				validFrom: parsed.validFrom,
				validTo: parsed.validTo,
				ingestedAt: iso(ingestedAtMs),
			};
			parsed.sections.forEach(function (section) {
				chunkSlices(section.body, section.bodyStart,
					self.maxChunkChars).forEach(function (slice) {
					var hash = hashString(slice.text);
					entry.chunkHashes.push(hash);
					if (byHash[hash]) {
						/* Dedup by hash: keep first provenance,
						 * record every additional source. */
						duplicates++;
						byHash[hash].sources.push({
							source: parsed.name,
							sectionPath: section.path.slice(),
							charStart: slice.charStart,
							charEnd: slice.charEnd,
						});
						return;
					}
					if (chunks.length >= self.maxChunks) {
						droppedChunks++;
						return;
					}
					var chunk = {
						id: 'chunk-' + hash,
						hash: hash,
						text: slice.text,
						source: parsed.name,
						sectionPath: section.path.slice(),
						sectionTitle: section.title,
						level: section.level,
						charStart: slice.charStart,
						charEnd: slice.charEnd,
						chars: slice.text.length,
						bytes: byteLength(slice.text),
						ingestedAt: iso(ingestedAtMs),
						validFrom: parsed.validFrom,
						validTo: parsed.validTo,
						truncated: parsed.truncated,
						sources: [{
							source: parsed.name,
							sectionPath: section.path.slice(),
							charStart: slice.charStart,
							charEnd: slice.charEnd,
						}],
					};
					byHash[hash] = chunk;
					chunks.push(chunk);
				});
			});
			entry.chunks = entry.chunkHashes.length;
			documents[parsed.name] = entry;
		});

		this.chunks = chunks;
		this.documents = documents;
		this.duplicates = duplicates;
		this.droppedChunks = droppedChunks;
		this.manifestData = {
			kind: 'coverage-manifest',
			version: STATE_VERSION,
			generatedAt: iso(ingestedAtMs),
			documents: documents,
			chunkHashes: chunks.map(function (c) { return c.hash; }),
			index: this.sizeReport(),
		};
		return {
			manifest: this.manifestData,
			delta: diffManifests(previous, this.manifestData),
			chunks: chunks,
			duplicates: duplicates,
			droppedChunks: droppedChunks,
			droppedDocuments: this.droppedDocuments,
			truncatedDocuments: Object.keys(documents)
				.filter(function (name) {
					return documents[name].truncated;
				}),
		};
	};
	/* Delta between two manifests (either may be null): document
	 * level added/changed/removed/unchanged by name+hash, and
	 * chunk level added/removed hashes. */
	function diffManifests(previous, next) {
		var prevDocs = previous && previous.documents
			? previous.documents : {};
		var nextDocs = next && next.documents ? next.documents : {};
		var added = [], changed = [], removed = [], unchanged = [];
		Object.keys(nextDocs).forEach(function (name) {
			if (!prevDocs[name]) added.push(name);
			else if (prevDocs[name].hash !== nextDocs[name].hash) {
				changed.push(name);
			} else unchanged.push(name);
		});
		Object.keys(prevDocs).forEach(function (name) {
			if (!nextDocs[name]) removed.push(name);
		});
		var prevChunks = {};
		(previous && previous.chunkHashes || []).forEach(function (h) {
			prevChunks[h] = true;
		});
		var nextChunks = {};
		(next && next.chunkHashes || []).forEach(function (h) {
			nextChunks[h] = true;
		});
		var addedChunks = Object.keys(nextChunks).filter(function (h) {
			return !prevChunks[h];
		});
		var removedChunks = Object.keys(prevChunks).filter(function (h) {
			return !nextChunks[h];
		});
		return {
			addedDocuments: added, changedDocuments: changed,
			removedDocuments: removed, unchangedDocuments: unchanged,
			addedChunks: addedChunks, removedChunks: removedChunks,
			counts: {
				addedDocuments: added.length,
				changedDocuments: changed.length,
				removedDocuments: removed.length,
				unchangedDocuments: unchanged.length,
				addedChunks: addedChunks.length,
				removedChunks: removedChunks.length,
			},
		};
	}
	CoverageIndex.prototype.manifest = function () {
		return this.manifestData;
	};
	/* Index size accounting: measured serialized bytes of chunks +
	 * manifest, text bytes, counts, averages. */
	CoverageIndex.prototype.sizeReport = function () {
		var textBytes = 0, textChars = 0;
		this.chunks.forEach(function (chunk) {
			textBytes += chunk.bytes;
			textChars += chunk.chars;
		});
		var indexBytes = byteLength(JSON.stringify({
			chunks: this.chunks, documents: this.documents,
		}));
		return {
			documents: Object.keys(this.documents).length,
			chunks: this.chunks.length,
			textBytes: textBytes,
			textChars: textChars,
			indexBytes: indexBytes,
			avgChunkBytes: this.chunks.length
				? Math.round(textBytes / this.chunks.length) : 0,
			avgChunkChars: this.chunks.length
				? Math.round(textChars / this.chunks.length) : 0,
			duplicates: this.duplicates,
			droppedChunks: this.droppedChunks,
			droppedDocuments: this.droppedDocuments,
			caps: {
				maxDocuments: this.maxDocuments,
				maxDocChars: this.maxDocChars,
				maxChunks: this.maxChunks,
				maxChunkChars: this.maxChunkChars,
			},
		};
	};
	CoverageIndex.prototype.search = function (query, limit) {
		var queryTerms = unique(tokens(query));
		var scored = [];
		this.chunks.forEach(function (chunk) {
			var result = overlapScore(queryTerms,
				termFreq(chunk.sectionPath.join(' ') + ' ' + chunk.text));
			if (result.matched.length) {
				scored.push({ chunk: chunk, score: result.score,
					coverage: result.coverage,
					matchedTerms: result.matched,
					missingTerms: result.missing,
					citation: citationOf(chunk) });
			}
		});
		scored.sort(function (a, b) { return b.score - a.score; });
		return scored.slice(0, clamp(limit || 5, 1, 100));
	};
	function citationOf(chunk) {
		return {
			source: chunk.source,
			sectionPath: chunk.sectionPath.slice(),
			charStart: chunk.charStart,
			charEnd: chunk.charEnd,
			hash: chunk.hash,
			label: chunk.source + ' > ' +
				chunk.sectionPath.join(' > ') +
				' [' + chunk.charStart + '-' + chunk.charEnd + ']',
		};
	}
	/* gapReport(topics, opts): for each owner topic/query, aggregate
	 * term coverage across the corpus. status: 'zero' (no term
	 * found), 'weak' (coverage below opts.weakThreshold, default
	 * 0.6), else 'covered'. Best chunk cited for follow-up. */
	CoverageIndex.prototype.gapReport = function (topics, opts) {
		opts = opts || {};
		var weakThreshold = clamp(
			opts.weakThreshold == null ? 0.6 : opts.weakThreshold,
			0, 1);
		var corpusFreq = {};
		var chunkFreqs = this.chunks.map(function (chunk) {
			var freq = termFreq(
				chunk.sectionPath.join(' ') + ' ' + chunk.text);
			Object.keys(freq).forEach(function (term) {
				corpusFreq[term] = (corpusFreq[term] || 0) + freq[term];
			});
			return freq;
		});
		var self = this;
		var results = (Array.isArray(topics) ? topics : [])
			.map(function (topic) {
				var label = isObj(topic)
					? str(topic.topic || topic.query || topic.name)
					: str(topic);
				var queryText = isObj(topic)
					? str(topic.query || topic.topic || topic.name)
					: str(topic);
				var terms = unique(tokens(
					isObj(topic) && Array.isArray(topic.terms)
						? topic.terms.join(' ') : queryText));
				var aggregate = overlapScore(terms, corpusFreq);
				var best = null;
				self.chunks.forEach(function (chunk, i) {
					var result = overlapScore(terms, chunkFreqs[i]);
					if (!best || result.score > best.score) {
						best = { chunk: chunk, score: result.score,
							coverage: result.coverage };
					}
				});
				var status = aggregate.matched.length === 0
					? 'zero'
					: aggregate.coverage < weakThreshold
						? 'weak' : 'covered';
				return {
					topic: label,
					status: status,
					score: aggregate.coverage,
					matchedTerms: aggregate.matched,
					missingTerms: aggregate.missing,
					bestChunkScore: best ? best.score : 0,
					bestChunk: best && best.score > 0
						? citationOf(best.chunk) : null,
				};
			});
		var summary = { total: results.length, covered: 0,
			weak: 0, zero: 0 };
		results.forEach(function (r) { summary[r.status]++; });
		return {
			kind: 'coverage-gap-report',
			version: STATE_VERSION,
			generatedAt: iso(nowMs(opts)),
			weakThreshold: weakThreshold,
			topics: results,
			gaps: results.filter(function (r) {
				return r.status !== 'covered';
			}),
			summary: summary,
			index: this.sizeReport(),
		};
	};
	/* staleReport(opts): chunks expired (validTo past), not yet
	 * valid (validFrom future), or older than opts.maxAgeMs by
	 * ingestedAt. opts.now pins the clock for tests/fixtures. */
	CoverageIndex.prototype.staleReport = function (opts) {
		opts = opts || {};
		var at = nowMs(opts);
		var maxAgeMs = opts.maxAgeMs == null
			? null : Number(opts.maxAgeMs);
		var expired = [], notYetValid = [], stale = [];
		this.chunks.forEach(function (chunk) {
			var entry = { citation: citationOf(chunk),
				validFrom: chunk.validFrom, validTo: chunk.validTo,
				ingestedAt: chunk.ingestedAt };
			var to = chunk.validTo ? Date.parse(chunk.validTo) : NaN;
			var from = chunk.validFrom
				? Date.parse(chunk.validFrom) : NaN;
			if (isFinite(to) && to < at) expired.push(entry);
			if (isFinite(from) && from > at) notYetValid.push(entry);
			if (maxAgeMs != null && isFinite(maxAgeMs)) {
				var ingested = Date.parse(chunk.ingestedAt);
				if (isFinite(ingested) && at - ingested > maxAgeMs) {
					stale.push(entry);
				}
			}
		});
		return {
			kind: 'coverage-stale-report',
			version: STATE_VERSION,
			at: iso(at),
			maxAgeMs: maxAgeMs,
			expired: expired, notYetValid: notYetValid, stale: stale,
			counts: { expired: expired.length,
				notYetValid: notYetValid.length, stale: stale.length,
				chunks: this.chunks.length },
		};
	};
	CoverageIndex.prototype.serialize = function () {
		return sealState('coverage', {
			chunks: this.chunks, documents: this.documents,
			manifest: this.manifestData,
			duplicates: this.duplicates,
			droppedChunks: this.droppedChunks,
			droppedDocuments: this.droppedDocuments,
		});
	};
	CoverageIndex.prototype.load = function (text) {
		var payload = unsealState(text, 'coverage');
		if (!payload || !Array.isArray(payload.chunks) ||
			!isObj(payload.documents)) return false;
		for (var i = 0; i < payload.chunks.length; i++) {
			var chunk = payload.chunks[i];
			if (!isObj(chunk) || typeof chunk.text !== 'string' ||
				hashString(chunk.text) !== chunk.hash) return false;
		}
		this.chunks = payload.chunks.slice(0, this.maxChunks);
		this.documents = payload.documents;
		this.manifestData = payload.manifest || null;
		this.duplicates = payload.duplicates || 0;
		this.droppedChunks = payload.droppedChunks || 0;
		this.droppedDocuments = payload.droppedDocuments || 0;
		return true;
	};
	CoverageIndex.prototype.save = function () { return storeSave(this); };
	CoverageIndex.prototype.loadFromStorage = function () {
		return storeLoad(this);
	};
	CoverageIndex.prototype.saveAsync = function () {
		return storeSaveAsync(this);
	};
	CoverageIndex.prototype.loadAsync = function () {
		return storeLoadAsync(this);
	};
	CoverageIndex.prototype.residentBytes = function () {
		return this.sizeReport().indexBytes + 512;
	};
	/* Convenience: ingest into a fresh index; delta versus an
	 * optional previous manifest (object) is reported. */
	function ingestDocuments(docs, opts) {
		opts = opts || {};
		var index = new CoverageIndex(opts);
		if (opts.previousManifest) {
			index.manifestData = opts.previousManifest;
		}
		var result = index.ingest(docs, opts);
		result.index = index;
		return result;
	}

	/* ============================================================
	 * Item 4 — long-document hierarchical memory.
	 * Outline tree (sections/subsections) + extractive per-section
	 * summaries are always retained (bounded); full section text
	 * lives in a bounded episodic slot store simulating Titans/RMA
	 * slots: fixed slot count, decay by age, eviction by
	 * LRU + importance. Cross-section retrieval ranks sections and
	 * assembles cited evidence across distant sections. RAM is
	 * accounted in bytes and the cap is enforced after every ingest
	 * and retrieval touch. Persistence: injected adapter, else
	 * IndexedDB (async) / localStorage / memory, version + CRC.
	 * ============================================================ */
	function splitSentences(text) {
		var parts = str(text).replace(/\s+/g, ' ').trim()
			.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g);
		return (parts || []).map(function (s) { return s.trim(); })
			.filter(Boolean);
	}
	/* Extractive summary: sentences scored by in-section term
	 * frequency, position, and numeric/entity density; top picks
	 * restored to document order, capped at maxChars. */
	function summarizeSection(body, maxChars) {
		maxChars = clamp(maxChars || CAPS.maxSummaryChars, 40, 4000);
		var sentences = splitSentences(body);
		if (!sentences.length) return '';
		var freq = termFreq(body);
		var scored = sentences.map(function (sentence, index) {
			var terms = unique(tokens(sentence));
			var score = 0;
			terms.forEach(function (term) {
				score += Math.log(1 + (freq[term] || 0));
			});
			score /= Math.max(1, Math.sqrt(terms.length));
			if (index === 0) score += 1.5;
			if (index === 1) score += 0.5;
			if (/\d/.test(sentence)) score += 0.75;
			if (/[A-Z][a-z]+ [A-Z][a-z]+/.test(sentence)) score += 0.5;
			return { sentence: sentence, index: index, score: score };
		});
		var ranked = scored.slice().sort(function (a, b) {
			return b.score - a.score;
		});
		var picks = [];
		var used = 0;
		for (var i = 0; i < ranked.length && picks.length < 3; i++) {
			var candidate = ranked[i].sentence;
			if (picks.length && used + candidate.length + 1 > maxChars) {
				continue;
			}
			picks.push(ranked[i]);
			used += candidate.length + 1;
		}
		picks.sort(function (a, b) { return a.index - b.index; });
		var summary = picks.map(function (p) { return p.sentence; })
			.join(' ');
		if (summary.length > maxChars) {
			summary = summary.slice(0, maxChars - 1).trim() + '…';
		}
		return summary;
	}
	function sectionImportance(section, body) {
		/* Shallower headings, longer bodies, and fact-dense text
		 * (numbers, capitalized entities) matter more. ~[0.2, 2]. */
		var levelBonus = Math.max(0, 4 - section.level) * 0.2;
		var lengthBonus = Math.min(0.6, body.length / 4000);
		var numbers = (body.match(/\d+/g) || []).length;
		var entities = (body.match(/[A-Z][a-z]+ [A-Z][a-z]+/g) ||
			[]).length;
		var densityBonus = Math.min(0.6,
			(numbers + entities) / Math.max(20, body.length / 50));
		return 0.2 + levelBonus + lengthBonus + densityBonus;
	}

	function HierarchicalMemory(opts) {
		opts = opts || {};
		this.storage = opts.storage || null;
		this.storageKey = opts.storageKey ||
			'stanpress-ai-frontier-memory';
		this.maxSlots = clamp(opts.maxSlots || CAPS.defaultMaxSlots,
			1, 10000);
		this.maxBytes = clamp(opts.maxBytes ||
			CAPS.defaultMaxMemoryBytes, 1024, 67108864);
		this.maxDocChars = clamp(opts.maxDocChars ||
			CAPS.maxDocChars, 256, 4194304);
		this.maxSectionsPerDoc = clamp(opts.maxSectionsPerDoc ||
			CAPS.maxSectionsPerDoc, 1, 10000);
		this.maxSummaryChars = clamp(opts.maxSummaryChars ||
			CAPS.maxSummaryChars, 40, 4000);
		this.maxSectionSlotChars = clamp(opts.maxSectionSlotChars ||
			CAPS.maxSectionSlotChars, 128, 65536);
		/* Decay half-life for slot strength (Titans-style forgetting
		 * pressure); default 7 days, tests pin it small. */
		this.decayHalfLifeMs = clamp(
			opts.decayHalfLifeMs || 7 * 24 * 3600 * 1000,
			1, 365 * 24 * 3600 * 1000);
		this.documents = {}; /* name -> {name, hash, ingestedAt, ...} */
		this.sections = []; /* flat section records, all docs */
		this.slots = {}; /* sectionId -> episodic slot */
		this.evictions = 0;
		this.prunedSections = 0;
		this.accessCounter = 0;
	}
	HierarchicalMemory.prototype._sectionId = function (docName, path,
		charStart) {
		return 'sec-' + hashString(
			docName + '|' + path.join('/') + '|' + charStart);
	};
	/* Ingest one long document (or replace a same-named one):
	 * outline + summaries retained, section text placed in bounded
	 * episodic slots, cap enforced before returning. */
	HierarchicalMemory.prototype.ingestDocument = function (doc, opts) {
		opts = opts || {};
		var at = nowMs(opts);
		var parsed = parseDocument(doc, {
			maxDocChars: this.maxDocChars,
			maxSectionsPerDoc: this.maxSectionsPerDoc,
		});
		/* Replace any previous version of this document. */
		var self = this;
		this.sections = this.sections.filter(function (section) {
			if (section.doc === parsed.name) {
				delete self.slots[section.id];
				return false;
			}
			return true;
		});
		var added = [];
		parsed.sections.forEach(function (section) {
			var body = section.body.trim();
			var record = {
				id: self._sectionId(parsed.name, section.path,
					section.charStart),
				doc: parsed.name,
				title: section.title,
				level: section.level,
				path: section.path.slice(),
				charStart: section.charStart,
				charEnd: section.charEnd,
				bodyStart: section.bodyStart,
				summary: summarizeSection(body, self.maxSummaryChars),
				importance: sectionImportance(section, body),
				ingestedAt: iso(at),
				validFrom: parsed.validFrom,
				validTo: parsed.validTo,
				truncated: parsed.truncated,
			};
			self.sections.push(record);
			added.push(record);
			if (body) {
				var slotText = body.slice(0, self.maxSectionSlotChars);
				self.slots[record.id] = {
					sectionId: record.id,
					text: slotText,
					truncated: body.length > slotText.length,
					importance: record.importance,
					strength: record.importance,
					createdAt: at,
					lastAccessAt: at,
					accessCount: 0,
					accessSeq: ++self.accessCounter,
				};
			}
		});
		this.documents[parsed.name] = {
			name: parsed.name, format: parsed.format,
			hash: parsed.hash, bytes: parsed.bytes,
			chars: parsed.chars, truncated: parsed.truncated,
			sections: added.length, ingestedAt: iso(at),
			validFrom: parsed.validFrom, validTo: parsed.validTo,
		};
		var enforcement = this.enforceCaps(at);
		return {
			doc: parsed.name, sections: added.length,
			outline: this.outline(parsed.name),
			truncated: parsed.truncated,
			evicted: enforcement.evicted,
			size: this.sizeReport(),
		};
	};
	HierarchicalMemory.prototype.ingest = function (docs, opts) {
		var list = Array.isArray(docs) ? docs : [docs];
		var results = [];
		for (var i = 0; i < list.length; i++) {
			results.push(this.ingestDocument(list[i], opts));
		}
		return results;
	};
	/* Outline tree for one document (or all): nested nodes with
	 * title/level/path/offsets/summary/children. */
	HierarchicalMemory.prototype.outline = function (docName) {
		var sections = this.sections.filter(function (section) {
			return !docName || section.doc === docName;
		});
		var roots = [], stack = [];
		sections.forEach(function (section) {
			var node = {
				id: section.id, doc: section.doc,
				title: section.title, level: section.level,
				path: section.path.slice(),
				charStart: section.charStart,
				charEnd: section.charEnd,
				summary: section.summary,
				importance: section.importance,
				slotPresent: false, children: [],
			};
			while (stack.length &&
				stack[stack.length - 1].level >= section.level) {
				stack.pop();
			}
			if (stack.length) {
				stack[stack.length - 1].children.push(node);
			} else {
				roots.push(node);
			}
			stack.push(node);
		});
		var slots = this.slots;
		(function mark(nodes) {
			nodes.forEach(function (node) {
				node.slotPresent = !!slots[node.id];
				mark(node.children);
			});
		})(roots);
		return roots;
	};
	/* Decayed strength of a slot at time `at`: importance halved
	 * every half-life since last access, plus an access bonus.
	 * This is the eviction key (low strength evicts first), which
	 * combines LRU recency with importance. */
	HierarchicalMemory.prototype._slotStrength = function (slot, at) {
		var age = Math.max(0, at - slot.lastAccessAt);
		var decayed = slot.importance *
			Math.pow(0.5, age / this.decayHalfLifeMs);
		return decayed + Math.min(0.5, slot.accessCount * 0.05);
	};
	HierarchicalMemory.prototype.applyDecay = function (at) {
		at = at == null ? Date.now() : at;
		var self = this;
		Object.keys(this.slots).forEach(function (id) {
			self.slots[id].strength =
				self._slotStrength(self.slots[id], at);
		});
		return this.sizeReport();
	};
	/* RAM accounting: outline/summary bytes + slot bytes +
	 * per-record overhead, against the configured cap. */
	HierarchicalMemory.prototype.sizeReport = function () {
		var outlineBytes = byteLength(JSON.stringify({
			documents: this.documents, sections: this.sections,
		}));
		var slotBytes = 0, slotCount = 0;
		var slots = this.slots;
		Object.keys(slots).forEach(function (id) {
			slotCount++;
			slotBytes += byteLength(slots[id].text) + 128;
		});
		var bytes = outlineBytes + slotBytes;
		return {
			documents: Object.keys(this.documents).length,
			sections: this.sections.length,
			slots: slotCount, maxSlots: this.maxSlots,
			outlineBytes: outlineBytes, slotBytes: slotBytes,
			bytes: bytes, maxBytes: this.maxBytes,
			withinCap: slotCount <= this.maxSlots &&
				bytes <= this.maxBytes,
			evictions: this.evictions,
			prunedSections: this.prunedSections,
		};
	};
	HierarchicalMemory.prototype._outlineBytes = function () {
		return byteLength(JSON.stringify({
			documents: this.documents, sections: this.sections,
		}));
	};
	/* Shrink the retained outline toward targetBytes, least
	 * important first: shorten summaries, then clear them, then
	 * prune whole section records (deepest/least important first,
	 * document roots last). Pruning is counted and reported —
	 * never silent. */
	HierarchicalMemory.prototype._pruneOutline = function (targetBytes) {
		var byImportance = this.sections.slice().sort(function (a, b) {
			if (a.importance !== b.importance) {
				return a.importance - b.importance;
			}
			return b.level - a.level;
		});
		/* Track bytes incrementally (exact re-measure every 32
		 * actions) so pruning a long document stays linear-ish. */
		var estimated = this._outlineBytes();
		var actions = 0;
		var self = this;
		function saved(bytes) {
			estimated -= bytes;
			if (++actions % 32 === 0) {
				estimated = self._outlineBytes();
			}
		}
		var i, section;
		for (i = 0; i < byImportance.length &&
			estimated > targetBytes; i++) {
			section = byImportance[i];
			if (section.summary.length > 40) {
				saved(byteLength(section.summary) - 40);
				section.summary = section.summary.slice(0, 40);
				section.summaryTruncated = true;
			}
		}
		for (i = 0; i < byImportance.length &&
			estimated > targetBytes; i++) {
			section = byImportance[i];
			if (section.summary) {
				saved(byteLength(section.summary));
				section.summary = '';
				section.summaryTruncated = true;
			}
		}
		for (i = 0; i < byImportance.length &&
			estimated > targetBytes &&
			this.sections.length > 1; i++) {
			section = byImportance[i];
			if (section.level <= 1 &&
				this.sections.some(function (s) {
					return s.level > 1;
				})) {
				continue; /* keep roots while deeper sections remain */
			}
			var index = this.sections.indexOf(section);
			if (index < 0) continue;
			saved(byteLength(JSON.stringify(section)) + 1);
			this.sections.splice(index, 1);
			delete this.slots[section.id];
			this.prunedSections++;
		}
	};
	/* Enforce slot-count and byte caps by evicting lowest-strength
	 * slots (LRU + importance + decay). The byte cap is a hard
	 * bound: if the outline alone would bust it, the outline is
	 * pruned (above) before slots are sacrificed wholesale. */
	HierarchicalMemory.prototype.enforceCaps = function (at) {
		at = at == null ? Date.now() : at;
		var evicted = [];
		var self = this;
		function weakestSlotId() {
			var weakest = null, weakestStrength = Infinity;
			Object.keys(self.slots).forEach(function (id) {
				var slot = self.slots[id];
				var strength = self._slotStrength(slot, at);
				if (strength < weakestStrength ||
					(strength === weakestStrength && weakest &&
						slot.accessSeq <
							self.slots[weakest].accessSeq)) {
					weakest = id;
					weakestStrength = strength;
				}
			});
			return weakest;
		}
		function evictWeakest() {
			var victim = weakestSlotId();
			if (!victim) return false;
			delete self.slots[victim];
			evicted.push(victim);
			self.evictions++;
			return true;
		}
		while (Object.keys(this.slots).length > this.maxSlots) {
			if (!evictWeakest()) break;
		}
		if (this._outlineBytes() > this.maxBytes * 0.7) {
			this._pruneOutline(Math.floor(this.maxBytes * 0.7));
		}
		var totalBytes = this.sizeReport().bytes;
		while (totalBytes > this.maxBytes &&
			Object.keys(this.slots).length > 0) {
			var victimId = weakestSlotId();
			if (!victimId) break;
			totalBytes -= byteLength(this.slots[victimId].text) + 128;
			if (!evictWeakest()) break;
		}
		if (this.sizeReport().bytes > this.maxBytes) {
			this._pruneOutline(this.maxBytes);
		}
		return { evicted: evicted, size: this.sizeReport() };
	};
	HierarchicalMemory.prototype._touch = function (sectionId, at) {
		var slot = this.slots[sectionId];
		if (!slot) return;
		slot.lastAccessAt = at;
		slot.accessCount++;
		slot.accessSeq = ++this.accessCounter;
		slot.strength = this._slotStrength(slot, at);
	};
	/* Cross-section retrieval: rank every section by term overlap
	 * over title/path/summary plus slot text when present (evicted
	 * sections still match on outline+summary, flagged as such).
	 * Hits are touched, strengthening their slots against eviction. */
	HierarchicalMemory.prototype.retrieve = function (query, opts) {
		opts = opts || {};
		var at = nowMs(opts);
		var limit = clamp(opts.limit || 5, 1, 100);
		var queryTerms = unique(tokens(query));
		var self = this;
		var scored = [];
		this.sections.forEach(function (section) {
			var slot = self.slots[section.id];
			var haystack = section.path.join(' ') + ' ' +
				section.summary + (slot ? ' ' + slot.text : '');
			var result = overlapScore(queryTerms, termFreq(haystack));
			if (!result.matched.length) return;
			var titleResult = overlapScore(queryTerms,
				termFreq(section.path.join(' ')));
			var score = result.score +
				titleResult.coverage * 0.25 +
				Math.min(0.1, section.importance * 0.03);
			var evidenceSource = slot ? slot.text : section.summary;
			scored.push({
				sectionId: section.id,
				doc: section.doc,
				title: section.title,
				sectionPath: section.path.slice(),
				charStart: section.charStart,
				charEnd: section.charEnd,
				score: score,
				coverage: result.coverage,
				matchedTerms: result.matched,
				missingTerms: result.missing,
				summary: section.summary,
				evidence: evidenceSource.slice(0, 800),
				slotPresent: !!slot,
				evicted: !slot,
				citation: {
					doc: section.doc,
					sectionPath: section.path.slice(),
					charStart: section.charStart,
					charEnd: section.charEnd,
					label: section.doc + ' > ' +
						section.path.join(' > ') + ' [' +
						section.charStart + '-' + section.charEnd + ']',
				},
			});
		});
		scored.sort(function (a, b) { return b.score - a.score; });
		var hits = scored.slice(0, limit);
		hits.forEach(function (hit) { self._touch(hit.sectionId, at); });
		return hits;
	};
	/* Assemble cited evidence across sections for a question:
	 * ranked sections, citations, and a joined evidence text with
	 * citation markers. Honest `answered:false` when nothing
	 * matches — no fabricated evidence. */
	HierarchicalMemory.prototype.assembleEvidence = function (query,
		opts) {
		var hits = this.retrieve(query, opts);
		var evidenceText = hits.map(function (hit, i) {
			return '[' + (i + 1) + '] ' + hit.evidence +
				' (' + hit.citation.label + ')';
		}).join('\n');
		return {
			query: str(query),
			answered: hits.length > 0,
			sections: hits,
			citations: hits.map(function (hit) { return hit.citation; }),
			evidenceText: evidenceText,
			size: this.sizeReport(),
		};
	};
	HierarchicalMemory.prototype.answer = function (query, opts) {
		return this.assembleEvidence(query, opts);
	};
	HierarchicalMemory.prototype.serialize = function () {
		return sealState('memory', {
			documents: this.documents, sections: this.sections,
			slots: this.slots, evictions: this.evictions,
			prunedSections: this.prunedSections,
			accessCounter: this.accessCounter,
			config: {
				maxSlots: this.maxSlots, maxBytes: this.maxBytes,
				decayHalfLifeMs: this.decayHalfLifeMs,
			},
		});
	};
	HierarchicalMemory.prototype.load = function (text) {
		var payload = unsealState(text, 'memory');
		if (!payload || !isObj(payload.documents) ||
			!Array.isArray(payload.sections) ||
			!isObj(payload.slots)) return false;
		for (var i = 0; i < payload.sections.length; i++) {
			var section = payload.sections[i];
			if (!isObj(section) || typeof section.id !== 'string' ||
				!Array.isArray(section.path)) return false;
		}
		var slotIds = Object.keys(payload.slots);
		for (var j = 0; j < slotIds.length; j++) {
			var slot = payload.slots[slotIds[j]];
			if (!isObj(slot) || typeof slot.text !== 'string') {
				return false;
			}
		}
		this.documents = payload.documents;
		this.sections = payload.sections;
		this.slots = payload.slots;
		this.evictions = payload.evictions || 0;
		this.prunedSections = payload.prunedSections || 0;
		this.accessCounter = payload.accessCounter || 0;
		this.enforceCaps(Date.now());
		return true;
	};
	HierarchicalMemory.prototype.save = function () {
		return storeSave(this);
	};
	HierarchicalMemory.prototype.loadFromStorage = function () {
		return storeLoad(this);
	};
	HierarchicalMemory.prototype.saveAsync = function () {
		return storeSaveAsync(this);
	};
	HierarchicalMemory.prototype.loadAsync = function () {
		return storeLoadAsync(this);
	};
	HierarchicalMemory.prototype.residentBytes = function () {
		return this.sizeReport().bytes + 512;
	};

	/* ------------------------------------------------ asset info */
	function estimateResidentBytes(extra) {
		var base = 4096 +
			String(classifyFailure).length +
			String(aggregateRun).length +
			String(parseDocument).length +
			String(CoverageIndex).length +
			String(HierarchicalMemory).length;
		var extraBytes = 0;
		if (extra && typeof extra.residentBytes === 'function') {
			extraBytes = extra.residentBytes();
		} else if (extra && typeof extra === 'object') {
			try { extraBytes = byteLength(JSON.stringify(extra)); }
			catch (e) { extraBytes = 0; }
		}
		return base + extraBytes;
	}
	var ASSET_INFO = {
		file: 'stanpress-ai-frontier-knowledge.js',
		version: VERSION,
		lazy: true,
		clientSide: true,
		serverExecution: false,
		gguf: false,
		seed: false,
		safetyFilters: false,
		securityGuardsOnly: true,
		items: {
			2: 'benchmark error-taxonomy tooling',
			3: 'knowledge coverage ingestion',
			4: 'long-document hierarchical memory',
		},
		/* Stanley, 2026-12-25: no benchmark suite runs in this
		 * round (fixtures only). Later, only when he orders
		 * benchmarking: pre-memory preset OFF, post-memory 9B. */
		benchmarkProtocol: {
			runInThisRound: false,
			fixturesOnly: true,
			preMemoryPreset: 'off',
			postMemoryPreset: '9b',
			onlyWhenOrderedByOwner: true,
		},
		caps: CAPS,
		persistence: 'injected adapter / IndexedDB / localStorage / ' +
			'memory, version + CRC32, fail-closed',
	};
	function createFrontierKnowledge(opts) {
		opts = opts || {};
		return {
			taxonomy: new TaxonomyStore(opts.taxonomy || {}),
			coverage: new CoverageIndex(opts.coverage || {}),
			memory: new HierarchicalMemory(opts.memory || {}),
			classifyFailure: classifyFailure,
			aggregateRun: aggregateRun,
			compareRuns: compareRuns,
		};
	}

	global.StanPressAIFrontierKnowledge = {
		version: VERSION,
		DISCLOSURES: DISCLOSURES,
		privacyDisclosure: privacyDisclosure,
		ASSET_INFO: ASSET_INFO,
		FRONTIER_KNOWLEDGE_ASSET_INFO: ASSET_INFO,
		CAPS: CAPS,
		estimateResidentBytes: estimateResidentBytes,
		crc32: crc32,
		hashString: hashString,
		byteLength: byteLength,
		createMemoryStorage: createMemoryStorage,
		sealState: sealState,
		unsealState: unsealState,
		/* item 2 */
		CATEGORIES: CATEGORIES,
		TAXONOMY_FIXTURES: TAXONOMY_FIXTURES,
		classifyFailure: classifyFailure,
		aggregateRun: aggregateRun,
		compareRuns: compareRuns,
		exportReportJSON: exportReportJSON,
		exportReportMarkdown: exportReportMarkdown,
		reportToJSON: exportReportJSON,
		reportToMarkdown: exportReportMarkdown,
		TaxonomyStore: TaxonomyStore,
		/* item 3 */
		parseDocument: parseDocument,
		htmlToText: htmlToText,
		ingestDocuments: ingestDocuments,
		diffManifests: diffManifests,
		CoverageIndex: CoverageIndex,
		KnowledgeCoverage: CoverageIndex,
		/* item 4 */
		summarizeSection: summarizeSection,
		HierarchicalMemory: HierarchicalMemory,
		createFrontierKnowledge: createFrontierKnowledge,
	};
	if (typeof module !== 'undefined' && module.exports) {
		module.exports = global.StanPressAIFrontierKnowledge;
	}
})(typeof window !== 'undefined' ? window : globalThis);
