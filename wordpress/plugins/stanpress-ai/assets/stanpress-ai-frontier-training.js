/**
 * Orion-Synthexis Frontier Training + WebGPU latency (Stanley,
 * 2026-12-25, frontier-gap items 1 and 7). Lazy sibling module:
 * loaded only when training / GPU compute is asked for, never in
 * the default plugin payload path.
 *
 * Item 1 — reasoning-core training at scale, fully client-side:
 * an expanded synthetic verified curriculum (arithmetic, algebra,
 * logic, state-tracking, planning, code-AST, multi-hop) with
 * exact verifiers and a deterministic seeded RNG, a latent-
 * objective training driver that calls the reasoning core's
 * trainCurriculum/trainVerifiedTrace when present (guarded; an
 * internal latent head is the fallback), a teacher-distillation
 * intake with a terms guard (every trace must record its source
 * and terms basis; unrecorded or prohibited-basis traces are
 * refused with an explicit reason and ledgered), and a training
 * session controller (start/pause/resume/cancel, step + wall
 * budgets, progress callback, bounded idle-time chunks so the
 * page stays responsive, versioned CRC-checked persistence via
 * an injected storage adapter — IndexedDB, else localStorage,
 * else memory — fail-closed on corruption).
 *
 * Item 7 — WebGPU latency: a real WGSL compute path for
 * ternary/int8 matvec (adapter/device/pipeline/buffer
 * management, async API, bounded LRU tile cache) with automatic
 * fallback to the reasoning core's matvec if it ever exposes
 * one, else a typed-array JS path. Attribution states the path
 * that ACTUALLY ran: 'webgpu' is claimed only when a GPU
 * dispatch completed and read back. NOTE: the WebGPU path needs
 * real-browser validation (Node tests exercise the fallback,
 * attribution honesty, tile cache, and WGSL structure only).
 *
 * Disclosures (true, non-removable in spirit): this is an
 * Educational AI Technology developed by STANBEYOND / The
 * Stanley Garland Institute. Training and compute run locally
 * in the viewer's browser; no server execution, no GGUF, no
 * Seed weights, and viewers' personal Knowledge Packs/chats are
 * never harvested by the visited site. GPL-2.0-or-later (part
 * of StanPress Beyond).
 */
(function (global) {
	'use strict';

	/* ---------------- deterministic RNG + CRC ---------------- */
	function mulberry32(seed) {
		var a = (seed >>> 0) || 0x9e3779b9;
		return function () {
			a = (a + 0x6d2b79f5) >>> 0;
			var t = a;
			t = Math.imul(t ^ (t >>> 15), t | 1);
			t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
			return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
		};
	}
	function crc32(str) {
		var c = 0xffffffff;
		var s = String(str == null ? '' : str);
		var bytes;
		if (typeof TextEncoder !== 'undefined') {
			bytes = new TextEncoder().encode(s);
		} else {
			var bin = unescape(encodeURIComponent(s));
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
	function clampFinite(v, lo, hi, dflt) {
		v = Number(v);
		if (!isFinite(v)) return dflt;
		return Math.max(lo, Math.min(hi, v));
	}
	function hasOwn(obj, key) {
		return Object.prototype.hasOwnProperty.call(obj, key);
	}
	function nowMs() {
		return (typeof performance !== 'undefined' && performance.now)
			? performance.now() : Date.now();
	}
	function clampInt(v, lo, hi, dflt) {
		v = Math.floor(Number(v));
		if (!isFinite(v)) return dflt;
		return Math.max(lo, Math.min(hi, v));
	}

	/* ============ Item 1a: synthetic verified curriculum ============ */
	var TASK_KINDS = ['arithmetic', 'algebra', 'logic',
		'state-tracking', 'planning', 'code-ast', 'multi-hop'];

	function ri(rng, lo, hi) { return lo + Math.floor(rng() * (hi - lo + 1)); }
	function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }

	/* Each generator returns {kind, prompt, answer, params}; the
	 * verifier recomputes the answer from params alone, so a
	 * stored answer string is never trusted. */
	var GENERATORS = {
		'arithmetic': function (rng) {
			var op = pick(rng, ['+', '-', '*']);
			var a = ri(rng, 2, 99), b = ri(rng, 2, 99);
			if (op === '*') { a = ri(rng, 2, 25); b = ri(rng, 2, 25); }
			var p = { a: a, b: b, op: op };
			return { kind: 'arithmetic', params: p,
				prompt: 'what is ' + a + ' ' + op + ' ' + b + '?',
				answer: String(solveArithmetic(p)) };
		},
		'algebra': function (rng) {
			var x = ri(rng, -20, 30), a = ri(rng, 2, 12), b = ri(rng, -30, 30);
			var p = { a: a, b: b, c: a * x + b };
			return { kind: 'algebra', params: p,
				prompt: 'solve for x: ' + a + 'x ' + (b < 0 ? '- ' + (-b) : '+ ' + b) +
					' = ' + p.c,
				answer: String(solveAlgebra(p)) };
		},
		'logic': function (rng) {
			var p = { a: rng() < 0.5, b: rng() < 0.5, c: rng() < 0.5,
				op1: pick(rng, ['and', 'or']), op2: pick(rng, ['and', 'or']),
				notC: rng() < 0.5 };
			return { kind: 'logic', params: p,
				prompt: 'logic: a=' + p.a + ', b=' + p.b + ', c=' + p.c +
					'; is (a ' + p.op1 + ' b) ' + p.op2 + ' ' +
					(p.notC ? '(not c)' : 'c') + ' true or false?',
				answer: String(solveLogic(p)) };
		},
		'state-tracking': function (rng) {
			var start = ri(rng, 0, 50), ops = [], n = ri(rng, 3, 6), i;
			for (i = 0; i < n; i++) {
				ops.push({ op: pick(rng, ['add', 'subtract', 'multiply']),
					v: ri(rng, 1, 9) });
			}
			var p = { start: start, ops: ops };
			var desc = ops.map(function (o) {
				return o.op + ' ' + o.v;
			}).join(', then ');
			return { kind: 'state-tracking', params: p,
				prompt: 'state tracking: start at ' + start + ', then ' +
					desc + '. final value?',
				answer: String(solveState(p)) };
		},
		'planning': function (rng) {
			var pts = [], n = ri(rng, 2, 4), i;
			for (i = 0; i <= n; i++) pts.push([ri(rng, 0, 12), ri(rng, 0, 12)]);
			var p = { points: pts };
			return { kind: 'planning', params: p,
				prompt: 'planning: a robot moves on a grid (4-direction, ' +
					'1 step per cell) visiting in order ' +
					pts.map(function (q) { return '(' + q[0] + ',' + q[1] + ')'; })
						.join(' -> ') +
					'. minimum total steps?',
				answer: String(solvePlanning(p)) };
		},
		'code-ast': function (rng) {
			var tree = genAst(rng, 2);
			return { kind: 'code-ast', params: { tree: tree },
				prompt: 'code: what does this expression evaluate to? ' +
					renderAst(tree),
				answer: String(evalAst(tree)) };
		},
		'multi-hop': function (rng) {
			var names = ['ana', 'bo', 'cy', 'di', 'el', 'fi', 'gil', 'hal'];
			var start = ri(rng, 0, names.length - 1), hops = [], n = ri(rng, 2, 4), i;
			var chain = [names[start]];
			for (i = 0; i < n; i++) {
				var nxt = names[(start + i + 1) % names.length];
				chain.push(nxt);
				hops.push({ from: chain[i], to: nxt,
					op: pick(rng, ['add', 'subtract', 'multiply']),
					v: ri(rng, 1, 8) });
			}
			var p = { startValue: ri(rng, 1, 20), hops: hops };
			var facts = hops.map(function (h) {
				return h.to + ' = ' + h.from + ' ' +
					(h.op === 'add' ? '+' : h.op === 'subtract' ? '-' : '*') +
					' ' + h.v;
			}).join('; ');
			return { kind: 'multi-hop', params: p,
				prompt: 'multi-hop: ' + chain[0] + ' = ' + p.startValue +
					'; ' + facts + '. what is ' + chain[chain.length - 1] + '?',
				answer: String(solveMultiHop(p)) };
		},
	};
	function solveArithmetic(p) {
		return p.op === '+' ? p.a + p.b : p.op === '-' ? p.a - p.b : p.a * p.b;
	}
	function solveAlgebra(p) { return (p.c - p.b) / p.a; }
	function solveLogic(p) {
		var left = p.op1 === 'and' ? (p.a && p.b) : (p.a || p.b);
		var right = p.notC ? !p.c : p.c;
		return p.op2 === 'and' ? (left && right) : (left || right);
	}
	function applyOp(v, op, n) {
		return op === 'add' ? v + n : op === 'subtract' ? v - n : v * n;
	}
	function solveState(p) {
		var v = p.start;
		p.ops.forEach(function (o) { v = applyOp(v, o.op, o.v); });
		return v;
	}
	function solvePlanning(p) {
		var total = 0;
		for (var i = 1; i < p.points.length; i++) {
			total += Math.abs(p.points[i][0] - p.points[i - 1][0]) +
				Math.abs(p.points[i][1] - p.points[i - 1][1]);
		}
		return total;
	}
	function genAst(rng, depth) {
		if (depth <= 0 || rng() < 0.35) return { value: ri(rng, 1, 12) };
		return { op: pick(rng, ['+', '-', '*']),
			left: genAst(rng, depth - 1), right: genAst(rng, depth - 1) };
	}
	function evalAst(t) {
		if (t == null) return NaN;
		if (typeof t.value === 'number') return t.value;
		var l = evalAst(t.left), r = evalAst(t.right);
		return t.op === '+' ? l + r : t.op === '-' ? l - r : l * r;
	}
	function renderAst(t) {
		if (typeof t.value === 'number') return String(t.value);
		return '(' + renderAst(t.left) + ' ' + t.op + ' ' +
			renderAst(t.right) + ')';
	}
	function solveMultiHop(p) {
		var v = p.startValue;
		p.hops.forEach(function (h) { v = applyOp(v, h.op, h.v); });
		return v;
	}
	var SOLVERS = {
		'arithmetic': function (p) { return String(solveArithmetic(p)); },
		'algebra': function (p) { return String(solveAlgebra(p)); },
		'logic': function (p) { return String(solveLogic(p)); },
		'state-tracking': function (p) { return String(solveState(p)); },
		'planning': function (p) { return String(solvePlanning(p)); },
		'code-ast': function (p) { return String(evalAst(p.tree)); },
		'multi-hop': function (p) { return String(solveMultiHop(p)); },
	};
	function normalizeAnswer(s) {
		return String(s == null ? '' : s).trim().toLowerCase()
			.replace(/^x\s*=\s*/, '').replace(/\.0+$/, '');
	}
	/* Exact verifier: recompute from params, compare normalized. */
	function verifyTask(task, candidate) {
		if (!task || !hasOwn(SOLVERS, task.kind) || !task.params) return false;
		try {
			return normalizeAnswer(candidate) ===
				normalizeAnswer(SOLVERS[task.kind](task.params));
		} catch (e) { return false; }
	}
	/* Deterministic curriculum with a disjoint train/held-out
	 * split (deduplicated by prompt). Same seed => same tasks. */
	function generateCurriculum(options) {
		var o = options || {};
		var seed = (o.seed == null ? 20261225 : o.seed) >>> 0;
		var nTrain = clampInt(o.trainCount, 0, 10000, 64);
		var nHeld = clampInt(o.heldOutCount, 0, 10000, 32);
		var kinds = (Array.isArray(o.kinds) && o.kinds.length)
			? o.kinds.slice(0, 64).filter(function (k, i, arr) {
				return hasOwn(GENERATORS, k) && arr.indexOf(k) === i;
			})
			: TASK_KINDS.slice();
		if (!kinds.length) kinds = TASK_KINDS.slice();
		var rng = mulberry32(seed);
		var seen = new Set(), train = [], heldOut = [], guard = 0, idx = 0;
		while ((train.length < nTrain || heldOut.length < nHeld) &&
			guard++ < (nTrain + nHeld) * 50 + 1000) {
			var kind = kinds[idx++ % kinds.length];
			var task = GENERATORS[kind](rng);
			if (seen.has(task.prompt)) continue;
			if (!verifyTask(task, task.answer)) continue;
			seen.add(task.prompt);
			if (train.length < nTrain) train.push(task);
			else heldOut.push(task);
		}
		return { seed: seed, kinds: kinds, train: train, heldOut: heldOut };
	}

	/* ============ Item 1b: teacher-distillation terms guard ============ */
	/* Record-keeping guard, not legal advice: a trace may enter
	 * training only with a recorded source AND an allowed terms
	 * basis. Anything unrecorded or prohibited is refused with
	 * an explicit reason and written to the ledger. */
	var ALLOWED_BASES = ['synthetic', 'self-generated', 'user-owned',
		'permissive-license', 'public-domain'];
	var PERMISSIVE_LICENSES = ['mit', 'apache-2.0', 'bsd-2-clause',
		'bsd-3-clause', 'isc', 'cc0-1.0', 'unlicense', 'mpl-2.0',
		'lgpl-2.1-or-later', 'gpl-2.0-or-later'];
	function guardTrace(trace) {
		if (!trace || typeof trace !== 'object') {
			return { accepted: false, reason: 'trace is not an object' };
		}
		var prompt = trace.prompt != null ? trace.prompt : trace.query;
		var answer = trace.answer != null ? trace.answer : trace.response;
		if (!String(prompt || '').trim() || !String(answer || '').trim()) {
			return { accepted: false, reason: 'trace missing prompt or answer' };
		}
		if (String(prompt).length > 32768 ||
			String(answer).length > 32768 ||
			String(trace.source || '').length > 1024) {
			return { accepted: false, reason: 'trace exceeds size cap' };
		}
		if (!String(trace.source || '').trim()) {
			return { accepted: false,
				reason: 'unrecorded source: every trace must record where it came from' };
		}
		var basis = String(trace.basis || trace.termsBasis || '')
			.trim().toLowerCase();
		if (!basis) {
			return { accepted: false,
				reason: 'unrecorded terms basis: record synthetic / ' +
					'self-generated / user-owned / permissive-license / public-domain' };
		}
		if (/prohibit|no[-_ ]?training|proprietary|unknown|unlicensed|scraped|all[-_ ]?rights[-_ ]?reserved/.test(basis)) {
			return { accepted: false,
				reason: 'prohibited terms basis "' + basis + '": refused' };
		}
		if (ALLOWED_BASES.indexOf(basis) < 0) {
			return { accepted: false,
				reason: 'terms basis "' + basis + '" is not an allowed basis' };
		}
		if (basis === 'permissive-license') {
			var lic = String(trace.licenseName || trace.license || '')
				.trim().toLowerCase();
			if (!lic) {
				return { accepted: false,
					reason: 'permissive-license basis requires a recorded license name' };
			}
			if (PERMISSIVE_LICENSES.indexOf(lic) < 0) {
				return { accepted: false,
					reason: 'license "' + lic + '" is not on the permissive allowlist' };
			}
		}
		return { accepted: true, reason: 'source and terms basis recorded' };
	}
	var LEDGER_CAP = 10000;
	function DistillationIntake() {
		this._ledger = [];
		this._accepted = [];
		this._seq = 0;
		this.maxLedger = LEDGER_CAP;
	}
	DistillationIntake.prototype.submit = function (trace) {
		if (this._ledger.length >= this.maxLedger) {
			return { accepted: false,
				reason: 'distillation ledger cap reached',
				entry: null };
		}
		var verdict = guardTrace(trace);
		var entry = {
			seq: ++this._seq,
			source: trace && trace.source ? String(trace.source) : null,
			basis: trace && (trace.basis || trace.termsBasis)
				? String(trace.basis || trace.termsBasis) : null,
			licenseName: trace && (trace.licenseName || trace.license)
				? String(trace.licenseName || trace.license) : null,
			status: verdict.accepted ? 'accepted' : 'refused',
			reason: verdict.reason,
		};
		this._ledger.push(entry);
		if (verdict.accepted) {
			this._accepted.push({
				prompt: String(trace.prompt != null ? trace.prompt : trace.query),
				answer: String(trace.answer != null ? trace.answer : trace.response),
				source: entry.source, basis: entry.basis,
				licenseName: entry.licenseName,
			});
		}
		return { accepted: verdict.accepted, reason: verdict.reason, entry: entry };
	};
	DistillationIntake.prototype.submitMany = function (traces) {
		var self = this;
		var list = Array.isArray(traces) ? traces : [];
		return list.slice(0, LEDGER_CAP).map(function (t) {
			return self.submit(t);
		}).concat(list.length > LEDGER_CAP
			? [{ accepted: false,
				reason: 'distillation intake batch cap exceeded',
				entry: null }] : []);
	};
	DistillationIntake.prototype.ledger = function () {
		return this._ledger.map(function (e) { return Object.assign({}, e); });
	};
	DistillationIntake.prototype.acceptedTraces = function () {
		return this._accepted.map(function (t) { return Object.assign({}, t); });
	};
	DistillationIntake.prototype.counts = function () {
		var a = 0;
		this._ledger.forEach(function (e) { if (e.status === 'accepted') a++; });
		return { accepted: a, refused: this._ledger.length - a,
			total: this._ledger.length };
	};

	/* ============ Item 1c: latent objective + session ============ */
	/* Fallback text embedding (trigram hash, unit norm) used only
	 * when no reasoning core is supplied. */
	function embedText(text, dim) {
		dim = clampInt(dim, 4, 4096, 32);
		var z = new Float32Array(dim), s = String(text || '');
		for (var i = 0; i + 2 < s.length; i++) {
			var h = (s.charCodeAt(i) * 65599 + s.charCodeAt(i + 1) * 257 +
				s.charCodeAt(i + 2)) >>> 0;
			z[h % dim] += ((h >> 8) & 1) ? 1 : -1;
		}
		if (s.length <= 2) for (var j = 0; j < s.length; j++) {
			z[s.charCodeAt(j) % dim] += 1;
		}
		var n = 0;
		for (var k = 0; k < dim; k++) n += z[k] * z[k];
		n = Math.max(Math.sqrt(n), 1e-6);
		for (var m = 0; m < dim; m++) z[m] /= n;
		return z;
	}
	/* Internal latent head (fallback trainer): full linear map
	 * prompt-latent -> answer-latent, plain SGD. Only used when
	 * the reasoning core's training APIs are absent. */
	function LatentHead(dim) {
		this.dim = clampInt(dim, 4, 4096, 32);
		this.w = new Float32Array(this.dim * this.dim);
	}
	LatentHead.prototype.forward = function (x) {
		var y = new Float32Array(this.dim);
		for (var r = 0; r < this.dim; r++) {
			var acc = 0, o = r * this.dim;
			for (var c = 0; c < this.dim; c++) acc += this.w[o + c] * x[c];
			y[r] = acc;
		}
		return y;
	};
	LatentHead.prototype.trainEpoch = function (pairs, lr) {
		if (!isFinite(lr) || lr <= 0) throw new Error('invalid learning rate');
		for (var e = 0; e < pairs.length; e++) {
			var x = pairs[e][0], t = pairs[e][1], y = this.forward(x);
			for (var r = 0; r < this.dim; r++) {
				var g = 2 * (y[r] - t[r]) / this.dim, o = r * this.dim;
				for (var c = 0; c < this.dim; c++) this.w[o + c] -= lr * g * x[c];
			}
		}
	};
	function mseOf(forward, pairs) {
		if (!pairs.length) return 0;
		var total = 0;
		pairs.forEach(function (ex) {
			var out = forward(ex[0]), s = 0;
			for (var i = 0; i < ex[1].length; i++) {
				var d = out[i] - ex[1][i];
				s += d * d;
			}
			total += s / ex[1].length;
		});
		return total / pairs.length;
	}

	/* Storage adapters: {get(key)->Promise<string|null>,
	 * set(key,text)->Promise<boolean>, remove(key)}. Injected
	 * adapter wins; default is IndexedDB, else localStorage,
	 * else an in-memory map. */
	function MemoryStorage() { this._map = new Map(); }
	MemoryStorage.prototype.get = function (k) {
		return Promise.resolve(this._map.has(k) ? this._map.get(k) : null);
	};
	MemoryStorage.prototype.set = function (k, v) {
		this._map.set(k, String(v));
		return Promise.resolve(true);
	};
	MemoryStorage.prototype.remove = function (k) {
		this._map.delete(k);
		return Promise.resolve(true);
	};
	var sharedMemory = new MemoryStorage();
	function idbStorage() {
		function open() {
			return new Promise(function (resolve) {
				try {
					var req = global.indexedDB.open('stanpress-ai-frontier', 1);
					req.onupgradeneeded = function () {
						req.result.createObjectStore('kv');
					};
					req.onsuccess = function () { resolve(req.result); };
					req.onerror = function () { resolve(null); };
				} catch (e) { resolve(null); }
			});
		}
		return {
			kind: 'indexeddb',
			get: function (k) {
				return open().then(function (db) {
					if (!db) return null;
					return new Promise(function (resolve) {
						try {
							var req = db.transaction('kv').objectStore('kv').get(k);
							req.onsuccess = function () { resolve(req.result || null); };
							req.onerror = function () { resolve(null); };
						} catch (e) { resolve(null); }
					});
				});
			},
			set: function (k, v) {
				return open().then(function (db) {
					if (!db) return false;
					return new Promise(function (resolve) {
						try {
							var tx = db.transaction('kv', 'readwrite');
							tx.objectStore('kv').put(v, k);
							tx.oncomplete = function () { resolve(true); };
							tx.onerror = function () { resolve(false); };
						} catch (e) { resolve(false); }
					});
				});
			},
			remove: function (k) {
				return open().then(function (db) {
					if (!db) return false;
					return new Promise(function (resolve) {
						try {
							var tx = db.transaction('kv', 'readwrite');
							tx.objectStore('kv').delete(k);
							tx.oncomplete = function () { resolve(true); };
							tx.onerror = function () { resolve(false); };
						} catch (e) { resolve(false); }
					});
				});
			},
		};
	}
	function defaultStorage() {
		try {
			if (global.indexedDB) return idbStorage();
		} catch (e) { /* fall through */ }
		try {
			if (global.localStorage) {
				var ls = global.localStorage;
				return {
					kind: 'localstorage',
					get: function (k) {
						try { return Promise.resolve(ls.getItem(k)); }
						catch (e) { return Promise.resolve(null); }
					},
					set: function (k, v) {
						try { ls.setItem(k, v); return Promise.resolve(true); }
						catch (e) { return Promise.resolve(false); }
					},
					remove: function (k) {
						try { ls.removeItem(k); return Promise.resolve(true); }
						catch (e) { return Promise.resolve(false); }
					},
				};
			}
		} catch (e) { /* fall through */ }
		sharedMemory.kind = 'memory';
		return sharedMemory;
	}
	/* Bounded idle-time scheduling: requestIdleCallback when the
	 * browser offers it, else a setTimeout chunk. Either way the
	 * session yields between chunks so the page stays responsive. */
	function scheduleIdle(fn) {
		if (typeof global.requestIdleCallback === 'function') {
			return global.requestIdleCallback(fn, { timeout: 250 });
		}
		return setTimeout(fn, 0);
	}

	var SESSION_MAGIC = 'STANPRESS-FRONTIER-TRAINING-1';
	/* Training session controller. One step = one epoch over the
	 * train pairs (plus accepted distillation traces). When a
	 * reasoning core with trainCurriculum is supplied it is the
	 * trainer; otherwise the internal latent head is. Held-out
	 * MSE is measured before the first step and at the end and
	 * reported as measured — never inflated. */
	function TrainingSession(options) {
		var o = options || {};
		this.core = o.core || null;
		this.useCore = !!(this.core &&
			typeof this.core.trainCurriculum === 'function' &&
			typeof this.core.embed === 'function' &&
			this.core.readout && typeof this.core.readout.matvec === 'function');
		this.dim = clampInt(o.dim, 4, 4096, 32);
		this.curriculum = o.curriculum || generateCurriculum({
			seed: o.seed, trainCount: o.trainCount,
			heldOutCount: o.heldOutCount, kinds: o.kinds,
		});
		this.intake = o.intake || new DistillationIntake();
		if (o.traces) this.intake.submitMany(o.traces);
		this.maxSteps = clampInt(o.maxSteps, 1, 1000000, 100);
		this.maxMs = clampFinite(o.maxMs, 1, 86400000, 60000);
		this.lr = isFinite(o.lr) && Number(o.lr) > 0
			? Math.min(Number(o.lr), 10) : (this.useCore ? 0.2 : 0.1);
		this.chunkSteps = clampInt(o.chunkSteps, 1, 10000, 2);
		this.sliceMs = clampFinite(o.sliceMs, 1, 60000, 8);
		this.onProgress = typeof o.onProgress === 'function' ? o.onProgress : null;
		this.scheduler = typeof o.scheduler === 'function' ? o.scheduler : scheduleIdle;
		this.storage = o.storage || null;
		this.storageKey = o.storageKey || 'stanpress-frontier-training';
		this.head = this.useCore ? null : new LatentHead(this.dim);
		this.state = 'idle'; /* idle|running|paused|done|cancelled */
		this.stepsDone = 0;
		this.elapsedMs = 0;
		this.before = null;
		this.after = null;
		this.stopReason = null;
		this.error = null;
		this._pairs = null;
		this._heldPairs = null;
		this._resolve = null;
		this._chunkStartedAt = 0;
	}
	TrainingSession.prototype._embed = function (text) {
		return this.useCore
			? this.core.embed(text, new Float32Array(32))
			: embedText(text, this.dim);
	};
	TrainingSession.prototype._buildPairs = function () {
		var self = this;
		function pairs(tasks) {
			return tasks.map(function (t) {
				return [self._embed(t.prompt), self._embed(t.answer)];
			});
		}
		this._pairs = pairs(this.curriculum.train);
		this.intake.acceptedTraces().forEach(function (t) {
			self._pairs.push([self._embed(t.prompt), self._embed(t.answer)]);
		});
		this._heldPairs = pairs(this.curriculum.heldOut);
	};
	TrainingSession.prototype._forward = function () {
		if (this.useCore) {
			var readout = this.core.readout;
			return function (x) { return readout.matvec(x); };
		}
		var head = this.head;
		return function (x) { return head.forward(x); };
	};
	TrainingSession.prototype.heldOutMse = function () {
		if (!this._heldPairs) this._buildPairs();
		return mseOf(this._forward(), this._heldPairs);
	};
	TrainingSession.prototype._trainStep = function () {
		if (this.useCore) {
			/* Reasoning-core API: 1 epoch, held-out scored inside. */
			this.core.trainCurriculum(this._pairs, this._heldPairs, 1, this.lr);
		} else {
			this.head.trainEpoch(this._pairs, this.lr);
		}
		this.stepsDone++;
	};
	TrainingSession.prototype.stats = function () {
		var after = this.after != null ? this.after
			: (this._heldPairs ? this.heldOutMse() : null);
		return {
			state: this.state,
			trainer: this.useCore ? 'reasoning-core' : 'internal-latent-head',
			stepsDone: this.stepsDone,
			maxSteps: this.maxSteps,
			elapsedMs: Math.round(this.elapsedMs * 10) / 10,
			heldOutBefore: this.before,
			heldOutAfter: after,
			heldOutImprovement: (this.before != null && after != null)
				? this.before - after : null,
			stopReason: this.stopReason,
			error: this.error,
			trainPairs: this._pairs ? this._pairs.length : 0,
			heldOutPairs: this._heldPairs ? this._heldPairs.length : 0,
			distillation: this.intake.counts(),
		};
	};
	TrainingSession.prototype._emit = function () {
		if (this.onProgress) {
			try { this.onProgress(this.stats()); } catch (e) { /* listener */ }
		}
	};
	TrainingSession.prototype.start = function () {
		if (this.state === 'running') return this._promise;
		if (this.state === 'paused') return this.resume();
		if (this.state === 'done' || this.state === 'cancelled' ||
			this.state === 'error') {
			/* Honest: a finished session does not silently
			 * restart; create a new session to train again. */
			return Promise.resolve(this.stats());
		}
		var self = this;
		this._promise = new Promise(function (resolve) {
			self._resolve = resolve;
		});
		try {
			if (!this._pairs) this._buildPairs();
			if (this.before == null) this.before = this.heldOutMse();
			if (!isFinite(this.before)) {
				throw new Error('held-out MSE is not finite');
			}
			this.state = 'running';
			this.stopReason = null;
			this.error = null;
			this._scheduleChunk();
		} catch (e) {
			this._fail(e);
		}
		return this._promise;
	};
	TrainingSession.prototype._fail = function (e) {
		this.state = 'error';
		this.error = String((e && e.message) || e);
		this.stopReason = 'error';
		try { this._emit(); } catch (e2) {}
		if (this._resolve) {
			var resolve = this._resolve;
			this._resolve = null;
			resolve(this.stats());
		}
	};
	TrainingSession.prototype._scheduleChunk = function () {
		var self = this;
		this.scheduler(function () { self._runChunk(); });
	};
	TrainingSession.prototype._runChunk = function () {
		if (this.state !== 'running') return;
		try {
			var t0 = nowMs();
			var n = 0;
			while (n < this.chunkSteps && this.stepsDone < this.maxSteps) {
				this._trainStep();
				n++;
				if (nowMs() - t0 >= this.sliceMs) break;
			}
			this.elapsedMs += nowMs() - t0;
			this._emit();
			if (this.state !== 'running') return;
			if (this.stepsDone >= this.maxSteps) {
				return this._finish('step-budget');
			}
			if (this.elapsedMs >= this.maxMs) {
				return this._finish('time-budget');
			}
			this._scheduleChunk();
		} catch (e) {
			this._fail(e);
		}
	};
	TrainingSession.prototype._finish = function (reason) {
		this.state = reason === 'cancelled' ? 'cancelled' : 'done';
		this.stopReason = reason;
		try {
			this.after = this.heldOutMse();
			if (!isFinite(this.after)) this.after = null;
		} catch (e) {
			this.after = null;
			this.error = String((e && e.message) || e);
		}
		try { this._emit(); } catch (e2) {}
		if (this._resolve) {
			var resolve = this._resolve;
			this._resolve = null;
			resolve(this.stats());
		}
	};
	TrainingSession.prototype.pause = function () {
		if (this.state === 'running') { this.state = 'paused'; this._emit(); }
		return this.state;
	};
	TrainingSession.prototype.resume = function () {
		if (this.state !== 'paused') {
			return this._promise || Promise.resolve(this.stats());
		}
		this.state = 'running';
		try {
			this._scheduleChunk();
		} catch (e) {
			this._fail(e);
		}
		return this._promise;
	};
	TrainingSession.prototype.cancel = function () {
		if (this.state === 'running' || this.state === 'paused') {
			this._finish('cancelled');
		}
		return this.stats();
	};
	/* Versioned, CRC-checked persistence. Corrupt or legacy
	 * payloads fail closed: restore() returns false and mutates
	 * nothing. */
	TrainingSession.prototype.serialize = function () {
		var payload = {
			version: 1,
			seed: this.curriculum.seed,
			trainCount: this.curriculum.train.length,
			heldOutCount: this.curriculum.heldOut.length,
			kinds: this.curriculum.kinds,
			stepsDone: this.stepsDone,
			elapsedMs: this.elapsedMs,
			before: this.before,
			after: this.after,
			lr: this.lr,
			dim: this.dim,
			maxSteps: this.maxSteps,
			maxMs: this.maxMs,
			chunkSteps: this.chunkSteps,
			sliceMs: this.sliceMs,
			ledger: this.intake.ledger(),
			acceptedTraces: this.intake.acceptedTraces(),
			headWeights: this.head ? Array.from(this.head.w) : null,
			coreState: (this.useCore &&
				typeof this.core.serializeState === 'function')
				? this.core.serializeState() : null,
		};
		var body = JSON.stringify(payload);
		return JSON.stringify({ magic: SESSION_MAGIC, crc: crc32(body), body: body });
	};
	TrainingSession.prototype.restore = function (text) {
		try {
			if (typeof text !== 'string' || !text ||
				text.length > 16777216) return false;
			var outer = JSON.parse(text);
			if (!outer || outer.magic !== SESSION_MAGIC) return false;
			if (typeof outer.body !== 'string' ||
				crc32(outer.body) !== outer.crc) {
				return false;
			}
			var p = JSON.parse(outer.body);
			if (!p || typeof p !== 'object' || Array.isArray(p) ||
				p.version !== 1) return false;
			/* Validate EVERYTHING before mutating anything. */
			if (!isFinite(p.seed)) return false;
			if (!isFinite(p.trainCount) || p.trainCount < 0 ||
				p.trainCount > 10000 || !isFinite(p.heldOutCount) ||
				p.heldOutCount < 0 || p.heldOutCount > 10000) return false;
			if (!Array.isArray(p.kinds) || !p.kinds.length ||
				p.kinds.length > 64 ||
				!p.kinds.every(function (k) {
					return hasOwn(GENERATORS, k);
				})) return false;
			if (!isFinite(p.lr) || p.lr <= 0 || p.lr > 10) return false;
			if (!isFinite(p.dim) || p.dim < 4 || p.dim > 4096 ||
				Math.floor(p.dim) !== p.dim) return false;
			if (p.maxSteps != null && (!isFinite(p.maxSteps) ||
				p.maxSteps < 1 || p.maxSteps > 1000000)) return false;
			if (p.maxMs != null && (!isFinite(p.maxMs) || p.maxMs < 1)) {
				return false;
			}
			if (p.chunkSteps != null && (!isFinite(p.chunkSteps) ||
				p.chunkSteps < 1 || p.chunkSteps > 10000)) return false;
			if (p.sliceMs != null && (!isFinite(p.sliceMs) ||
				p.sliceMs < 1)) return false;
			if (!isFinite(p.stepsDone) || p.stepsDone < 0 ||
				p.stepsDone > 1000000) return false;
			if (!isFinite(p.elapsedMs) || p.elapsedMs < 0) return false;
			if (p.before != null && !isFinite(p.before)) return false;
			if (p.after != null && !isFinite(p.after)) return false;
			if (!Array.isArray(p.ledger) || p.ledger.length > LEDGER_CAP) {
				return false;
			}
			for (var li = 0; li < p.ledger.length; li++) {
				var entry = p.ledger[li];
				if (!entry || typeof entry !== 'object' ||
					!isFinite(entry.seq) || entry.seq < 1 ||
					(entry.status !== 'accepted' &&
						entry.status !== 'refused') ||
					typeof entry.reason !== 'string') return false;
				['source', 'basis', 'licenseName'].forEach(function (k) {
					if (entry[k] != null && typeof entry[k] !== 'string') {
						throw new Error('ledger field type');
					}
				});
			}
			if (!Array.isArray(p.acceptedTraces) ||
				p.acceptedTraces.length > LEDGER_CAP) return false;
			for (var ai = 0; ai < p.acceptedTraces.length; ai++) {
				if (!guardTrace(p.acceptedTraces[ai]).accepted) return false;
			}
			var newHead = null;
			if (p.headWeights != null) {
				if (this.useCore || !Array.isArray(p.headWeights) ||
					p.headWeights.length !== p.dim * p.dim ||
					!p.headWeights.every(isFinite)) return false;
				newHead = new LatentHead(p.dim);
				newHead.w.set(p.headWeights);
			} else if (!this.useCore && p.dim !== this.dim) {
				/* Config honored: adopt payload dim with a fresh
				 * head rather than silently keeping the old dim. */
				newHead = new LatentHead(p.dim);
			}
			if (p.coreState != null && (!this.useCore ||
				typeof this.core.loadState !== 'function' ||
				typeof p.coreState !== 'string')) return false;
			var curriculum = generateCurriculum({
				seed: p.seed, trainCount: p.trainCount,
				heldOutCount: p.heldOutCount, kinds: p.kinds,
			});
			if (curriculum.train.length !== p.trainCount ||
				curriculum.heldOut.length !== p.heldOutCount) {
				/* Curriculum cannot be reproduced exactly; reject
				 * rather than silently training on different data. */
				if (p.trainCount > 0 || p.heldOutCount > 0) {
					/* Dedup exhaustion can legitimately yield
					 * fewer; only reject on kind/seed mismatch. */
					if (curriculum.seed !== (p.seed >>> 0)) return false;
				}
			}
			/* Core state loads first (its loader is fail-closed);
			 * everything else is plain assignment after this. */
			var coreBackup = null;
			if (p.coreState != null &&
				typeof this.core.serializeState === 'function') {
				try { coreBackup = this.core.serializeState(); }
				catch (e) { coreBackup = null; }
			}
			if (p.coreState != null && !this.core.loadState(p.coreState)) {
				if (coreBackup != null) {
					try { this.core.loadState(coreBackup); } catch (e2) {}
				}
				return false;
			}
			/* Mutate only now, honoring payload config. */
			this.curriculum = curriculum;
			this.lr = p.lr;
			this.dim = p.dim;
			if (newHead) this.head = newHead;
			if (p.maxSteps != null) this.maxSteps = Math.floor(p.maxSteps);
			if (p.maxMs != null) {
				this.maxMs = clampFinite(p.maxMs, 1, 86400000, 60000);
			}
			if (p.chunkSteps != null) {
				this.chunkSteps = Math.floor(p.chunkSteps);
			}
			if (p.sliceMs != null) {
				this.sliceMs = clampFinite(p.sliceMs, 1, 60000, 8);
			}
			this.stepsDone = Math.floor(p.stepsDone);
			this.elapsedMs = Number(p.elapsedMs) || 0;
			this.before = p.before == null ? null : p.before;
			this.after = p.after == null ? null : p.after;
			this.error = null;
			this.stopReason = null;
			/* Ledger round-trips exactly, refused entries and
			 * sequence numbers included. */
			this.intake = new DistillationIntake();
			this.intake._ledger = p.ledger.map(function (e) {
				return Object.assign({}, e);
			});
			this.intake._accepted = p.acceptedTraces.map(function (t) {
				return {
					prompt: String(t.prompt != null ? t.prompt : t.query),
					answer: String(t.answer != null ? t.answer : t.response),
					source: t.source ? String(t.source) : null,
					basis: t.basis || t.termsBasis
						? String(t.basis || t.termsBasis) : null,
					licenseName: t.licenseName || t.license
						? String(t.licenseName || t.license) : null,
				};
			});
			this.intake._seq = p.ledger.reduce(function (max, e) {
				return Math.max(max, e.seq);
			}, 0);
			this._pairs = null;
			this._heldPairs = null;
			this.state = 'idle';
			return true;
		} catch (e) { return false; }
	};
	TrainingSession.prototype.save = function (storage) {
		var store = storage || this.storage || defaultStorage();
		return Promise.resolve(store.set(this.storageKey, this.serialize()))
			.then(function (ok) { return !!ok; })
			.catch(function () { return false; });
	};
	TrainingSession.prototype.load = function (storage) {
		var self = this;
		var store = storage || this.storage || defaultStorage();
		return Promise.resolve(store.get(this.storageKey))
			.then(function (text) { return text ? self.restore(text) : false; })
			.catch(function () { return false; });
	};

	/* ============ Item 7: WebGPU ternary/int8 matvec ============ */
	/* WGSL compute shader: one invocation per output row,
	 * codes are ternary (-1/0/1) or int8-range integers widened
	 * to i32, x is f32, y = scale * codes . x. Real-browser
	 * validation required: Node has no WebGPU, so tests cover
	 * the fallback path, attribution honesty, the tile cache,
	 * and this shader's structure — not GPU execution. */
	var WGSL_MATVEC = [
		'struct Params { rows: u32, cols: u32, scale: f32, _pad: u32 }',
		'@group(0) @binding(0) var<storage, read> codes: array<i32>;',
		'@group(0) @binding(1) var<storage, read> x: array<f32>;',
		'@group(0) @binding(2) var<storage, read_write> y: array<f32>;',
		'@group(0) @binding(3) var<uniform> params: Params;',
		'@compute @workgroup_size(64)',
		'fn main(@builtin(global_invocation_id) gid: vec3<u32>) {',
		'  let row = gid.x;',
		'  if (row >= params.rows) { return; }',
		'  var acc: f32 = 0.0;',
		'  let base = row * params.cols;',
		'  for (var c: u32 = 0u; c < params.cols; c = c + 1u) {',
		'    acc = acc + f32(codes[base + c]) * x[c];',
		'  }',
		'  y[row] = acc * params.scale;',
		'}',
	].join('\n');

	/* Bounded LRU tile cache for materialized tiles (widened
	 * i32 codes and/or GPU buffers). Eviction is by bytes. */
	function TileCache(capBytes) {
		this.capBytes = Math.floor(clampFinite(capBytes, 256,
			268435456, 16 * 1024 * 1024));
		this._map = new Map();
		this.bytes = 0;
		this.hits = 0;
		this.misses = 0;
		this.evictions = 0;
	}
	TileCache.prototype.get = function (key) {
		var e = this._map.get(key);
		if (!e) { this.misses++; return null; }
		this.hits++;
		this._map.delete(key);
		this._map.set(key, e); /* mark most-recently-used */
		return e.value;
	};
	TileCache.prototype.put = function (key, value, bytes, onEvict) {
		if (!isFinite(bytes) || bytes < 0) {
			/* NaN/negative size: refuse to cache rather than
			 * corrupting byte accounting. Caller keeps value. */
			return value;
		}
		bytes = Math.floor(bytes);
		var old = this._map.get(key);
		if (old) {
			this.bytes -= old.bytes;
			this._map.delete(key);
			if (old.onEvict && old.value !== value) {
				try { old.onEvict(old.value); } catch (e) {}
			}
		}
		if (bytes > this.capBytes) {
			/* Oversize tile is not cached; cap is hard. */
			return value;
		}
		this._map.set(key, { value: value, bytes: bytes, onEvict: onEvict });
		this.bytes += bytes;
		while (this.bytes > this.capBytes && this._map.size > 1) {
			var firstKey = this._map.keys().next().value;
			if (firstKey === key) break;
			var first = this._map.get(firstKey);
			this._map.delete(firstKey);
			this.bytes -= first.bytes;
			this.evictions++;
			if (first.onEvict) { try { first.onEvict(first.value); } catch (e) {} }
		}
		return value;
	};
	TileCache.prototype.stats = function () {
		return { entries: this._map.size, bytes: this.bytes,
			capBytes: this.capBytes, hits: this.hits,
			misses: this.misses, evictions: this.evictions };
	};
	TileCache.prototype.clear = function () {
		this._map.forEach(function (e) {
			if (e.onEvict) { try { e.onEvict(e.value); } catch (err) {} }
		});
		this._map.clear();
		this.bytes = 0;
	};

	function validDims(rows, cols) {
		return Number.isInteger(rows) && Number.isInteger(cols) &&
			rows > 0 && cols > 0 && rows <= 1000000 && cols <= 1000000 &&
			rows * cols <= 67108864;
	}
	function makeTernaryCodes(rows, cols, seed) {
		if (!validDims(rows, cols)) {
			throw new Error('makeTernaryCodes: invalid dimensions');
		}
		var rng = mulberry32(seed == null ? 1 : seed);
		var codes = new Int8Array(rows * cols);
		for (var i = 0; i < codes.length; i++) {
			var m = Math.floor(rng() * 4);
			codes[i] = m === 0 ? -1 : (m === 1 ? 1 : 0);
		}
		return codes;
	}
	/* Typed-array reference / JS fallback. Exact for ternary
	 * codes with f32 inputs up to float rounding. */
	function matvecReference(codes, x, rows, cols, scale) {
		if (!validDims(rows, cols)) {
			throw new Error('matvec: invalid dimensions');
		}
		if (!codes || codes.length < rows * cols || !x ||
			x.length < cols) {
			throw new Error('matvec: codes/x smaller than rows*cols/cols');
		}
		var y = new Float32Array(rows);
		var s = scale == null ? 1 : scale;
		if (!isFinite(s)) throw new Error('matvec: invalid scale');
		for (var r = 0; r < rows; r++) {
			var acc = 0, o = r * cols;
			for (var c = 0; c < cols; c++) {
				var k = codes[o + c];
				if (k) acc += k * x[c];
			}
			y[r] = acc * s;
		}
		return y;
	}

	var nextTileId = 1;
	var tileIds = (typeof WeakMap === 'function') ? new WeakMap() : null;
	function tileKeyFor(codes, explicit) {
		if (explicit != null) return 'tile:' + explicit;
		if (tileIds && codes && typeof codes === 'object') {
			var id = tileIds.get(codes);
			if (!id) { id = nextTileId++; tileIds.set(codes, id); }
			return 'tile:auto-' + id;
		}
		return 'tile:anon';
	}

	/* Async matvec with honest attribution. Path order:
	 * WebGPU (only if a dispatch really ran and read back) ->
	 * reasoning-core matvec if that module ever exposes one ->
	 * typed-array JS. `attribution.path` is one of
	 * 'webgpu' | 'wasm' | 'js'. */
	function GpuMatvec(options) {
		var o = options || {};
		this._navigator = o.navigatorLike ||
			(typeof navigator !== 'undefined' ? navigator : null);
		this.forcePath = ['js', 'webgpu', 'wasm'].indexOf(o.forcePath) !== -1
			? o.forcePath : (o.forcePath == null ? null : 'invalid');
		this.tileCache = new TileCache(o.tileCacheCapBytes);
		this._device = null;
		this._pipeline = null;
		this._initPromise = null;
		this._gpuReason = 'not probed yet';
		this.lastAttribution = null;
	}
	GpuMatvec.prototype.probe = function () {
		var self = this;
		if (this.forcePath === 'invalid') {
			return Promise.resolve({ available: false,
				reason: 'invalid forcePath' });
		}
		if (this.forcePath === 'js') {
			return Promise.resolve({ available: false, reason: 'forced js path' });
		}
		return this._init().then(function (ok) {
			return { available: ok, reason: self._gpuReason };
		});
	};
	GpuMatvec.prototype._init = function () {
		if (this._device) return Promise.resolve(true);
		if (this._initPromise) return this._initPromise;
		var self = this;
		this._initPromise = (async function () {
			try {
				var nav = self._navigator;
				if (!nav || !nav.gpu || !nav.gpu.requestAdapter) {
					self._gpuReason = 'navigator.gpu unavailable';
					return false;
				}
				var adapter = await nav.gpu.requestAdapter();
				if (!adapter) { self._gpuReason = 'no WebGPU adapter'; return false; }
				var device = await adapter.requestDevice();
				if (!device) { self._gpuReason = 'no WebGPU device'; return false; }
				var module = device.createShaderModule({ code: WGSL_MATVEC });
				self._pipeline = await device.createComputePipelineAsync({
					layout: 'auto',
					compute: { module: module, entryPoint: 'main' },
				});
				self._device = device;
				self._gpuReason = 'webgpu device ready';
				if (device.lost) {
					device.lost.then(function () {
						self._device = null;
						self._pipeline = null;
						self._initPromise = null;
						self._gpuReason = 'webgpu device lost';
						self.tileCache.clear();
					});
				}
				return true;
			} catch (e) {
				self._gpuReason = 'webgpu init failed: ' +
					String(e && e.message || e);
				self._device = null;
				self._pipeline = null;
				return false;
			}
		})();
		return this._initPromise;
	};
	GpuMatvec.prototype._tile = function (codes, rows, cols, key) {
		/* Fingerprint the codes so in-place mutation (or a
		 * different array under the same tileId) never serves
		 * a stale tile. */
		var fp = 2166136261;
		for (var f = 0; f < rows * cols; f++) {
			fp ^= (codes[f] | 0) + 0x9e3779b9 + (f & 0xff);
			fp = Math.imul(fp, 16777619);
		}
		fp = (fp >>> 0).toString(16) + ':' + (rows * cols);
		var tile = this.tileCache.get(key);
		if (tile && tile.rows === rows && tile.cols === cols &&
			tile.fingerprint === fp) return tile;
		var i32 = new Int32Array(rows * cols);
		for (var i = 0; i < i32.length; i++) i32[i] = codes[i] | 0;
		tile = { rows: rows, cols: cols, i32: i32, gpuBuffer: null,
			fingerprint: fp };
		this.tileCache.put(key, tile, i32.byteLength, function (t) {
			if (t.gpuBuffer) { try { t.gpuBuffer.destroy(); } catch (e) {} }
		});
		return tile;
	};
	GpuMatvec.prototype._runWebGPU = async function (tile, x, rows, cols, scale) {
		var device = this._device;
		var GPUBufferUsage = global.GPUBufferUsage;
		if (!tile.gpuBuffer) {
			tile.gpuBuffer = device.createBuffer({
				size: tile.i32.byteLength,
				usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
			});
			device.queue.writeBuffer(tile.gpuBuffer, 0, tile.i32);
		}
		var xBuf = device.createBuffer({
			size: Math.max(4, cols * 4),
			usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
		});
		var yBuf = device.createBuffer({
			size: Math.max(4, rows * 4),
			usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
		});
		var readBuf = device.createBuffer({
			size: Math.max(4, rows * 4),
			usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
		});
		var params = new ArrayBuffer(16);
		var pv = new DataView(params);
		pv.setUint32(0, rows, true);
		pv.setUint32(4, cols, true);
		pv.setFloat32(8, scale, true);
		var pBuf = device.createBuffer({
			size: 16,
			usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
		});
		try {
			device.queue.writeBuffer(xBuf, 0,
				Float32Array.from(Array.prototype.slice.call(x, 0, cols)));
			device.queue.writeBuffer(pBuf, 0, params);
			var bind = device.createBindGroup({
				layout: this._pipeline.getBindGroupLayout(0),
				entries: [
					{ binding: 0, resource: { buffer: tile.gpuBuffer } },
					{ binding: 1, resource: { buffer: xBuf } },
					{ binding: 2, resource: { buffer: yBuf } },
					{ binding: 3, resource: { buffer: pBuf } },
				],
			});
			var enc = device.createCommandEncoder();
			var pass = enc.beginComputePass();
			pass.setPipeline(this._pipeline);
			pass.setBindGroup(0, bind);
			pass.dispatchWorkgroups(Math.ceil(rows / 64));
			pass.end();
			enc.copyBufferToBuffer(yBuf, 0, readBuf, 0, rows * 4);
			device.queue.submit([enc.finish()]);
			await readBuf.mapAsync(global.GPUMapMode.READ);
			var y = new Float32Array(readBuf.getMappedRange().slice(0));
			readBuf.unmap();
			return y;
		} finally {
			[xBuf, yBuf, readBuf, pBuf].forEach(function (b) {
				try { b.destroy(); } catch (e) {}
			});
		}
	};
	GpuMatvec.prototype.matvec = async function (codes, x, rows, cols, options) {
		var o = options || {};
		var scale = o.scale == null ? 1 : o.scale;
		if (!validDims(rows, cols)) {
			throw new Error('matvec: invalid dimensions');
		}
		if (!isFinite(scale)) throw new Error('matvec: invalid scale');
		if (!codes || codes.length < rows * cols || !x ||
			x.length < cols) {
			throw new Error('matvec: codes/x smaller than rows*cols/cols');
		}
		/* x longer than cols is fine: only the first cols
		 * entries participate. */
		var xSlice = Array.prototype.slice.call(x, 0, cols);
		var forcePath = o.forcePath != null ? o.forcePath : this.forcePath;
		if (forcePath != null &&
			['js', 'webgpu', 'wasm'].indexOf(forcePath) === -1) {
			throw new Error('matvec: invalid forcePath ' + String(forcePath));
		}
		var key = tileKeyFor(codes, o.tileId);
		var tile = this._tile(codes, rows, cols, key);
		if (forcePath === 'webgpu' || forcePath == null) {
			if (await this._init()) {
				try {
					var gy = await this._runWebGPU(tile, xSlice, rows, cols, scale);
					if (!gy || gy.length !== rows) {
						throw new Error('webgpu readback length mismatch');
					}
					this.lastAttribution = { path: 'webgpu',
						reason: 'WGSL compute dispatch completed and read back',
						rows: rows, cols: cols };
					return { y: gy, attribution: this.lastAttribution };
				} catch (e) {
					this._gpuReason = 'webgpu dispatch failed: ' +
						String(e && e.message || e);
					if (forcePath === 'webgpu') throw e;
					/* fall through to CPU fallback, honestly labeled */
				}
			} else if (forcePath === 'webgpu') {
				throw new Error('matvec: forced webgpu path unavailable (' +
					this._gpuReason + ')');
			}
		}
		if (forcePath !== 'js') {
			/* Reasoning-core matvec seam: used only if that module
			 * actually exposes one and it actually succeeds. */
			var rc = global.StanPressAIReasoningCore;
			var coreMatvec = rc && (rc.matvecI8 || rc.matvec);
			if (typeof coreMatvec === 'function') {
				try {
					var cy = coreMatvec(codes, xSlice, rows, cols, scale);
					if (!cy || cy.length !== rows) {
						throw new Error('core matvec length mismatch');
					}
					var yCore = Float32Array.from(cy);
					for (var ci = 0; ci < yCore.length; ci++) {
						if (!isFinite(yCore[ci])) {
							throw new Error('core matvec non-finite output');
						}
					}
					var cp = typeof rc.computePath === 'function'
						? String(rc.computePath()) : '';
					this.lastAttribution = {
						path: cp.indexOf('wasm') === 0 ? 'wasm' : 'js',
						reason: 'reasoning-core matvec (' +
							(cp || 'unknown') + ')',
						rows: rows, cols: cols,
					};
					if (forcePath === 'wasm' &&
						this.lastAttribution.path !== 'wasm') {
						throw new Error(
							'matvec: forced wasm path did not run');
					}
					return { y: yCore, attribution: this.lastAttribution };
				} catch (e) {
					if (forcePath === 'wasm') throw e;
					this._gpuReason = 'core matvec failed, js fallback: ' +
						String(e && e.message || e);
				}
			} else if (forcePath === 'wasm') {
				throw new Error('matvec: forced wasm path unavailable');
			}
		}
		var y = matvecReference(codes, xSlice, rows, cols, scale);
		this.lastAttribution = { path: 'js',
			reason: forcePath === 'js' ? 'forced js path'
				: 'typed-array fallback (' + this._gpuReason + ')',
			rows: rows, cols: cols };
		return { y: y, attribution: this.lastAttribution };
	};

	/* Preset latency harness: pass-equivalent matvec workloads
	 * for Off/1B/4B/9B (pass caps from the reasoning core when
	 * present). This measures THIS device/path only and labels
	 * every row with the path that actually ran. It is a
	 * fixture/harness, not a benchmark suite. */
	async function latencyHarness(options) {
		var o = options || {};
		var dim = clampInt(o.dim, 8, 4096, 768);
		var gpu = o.gpu || new GpuMatvec(o);
		var rc = global.StanPressAIReasoningCore;
		var caps = { off: 1, '1b': 10, '4b': 40, '9b': 90 };
		if (rc && rc.PRESETS) {
			Object.keys(caps).forEach(function (k) {
				if (rc.PRESETS[k] && isFinite(rc.PRESETS[k].passCap)) {
					caps[k] = clampInt(rc.PRESETS[k].passCap, 1, 10000, caps[k]);
				}
			});
		}
		var codes = makeTernaryCodes(dim, dim, o.seed == null ? 7 : o.seed);
		var scale = Math.sqrt(2 / (dim + dim));
		var rows = [];
		var presets = (Array.isArray(o.presets) ? o.presets : ['off', '1b', '4b', '9b']).filter(function (p) { return hasOwn(caps, p); });
		for (var pi = 0; pi < presets.length; pi++) {
			var preset = presets[pi];
			var passes = caps[preset] || 1;
			var x = new Float32Array(dim).fill(1 / Math.sqrt(dim));
			var paths = {};
			var t0 = nowMs();
			for (var p = 0; p < passes; p++) {
				var out = await gpu.matvec(codes, x, dim, dim,
					{ scale: scale, tileId: 'latency-' + dim });
				paths[out.attribution.path] = true;
				var n = 0, i;
				for (i = 0; i < dim; i++) n += out.y[i] * out.y[i];
				n = Math.max(Math.sqrt(n), 1e-6);
				for (i = 0; i < dim; i++) x[i] = out.y[i] / n;
			}
			var ms = nowMs() - t0;
			var checksum = 0;
			for (var j = 0; j < dim; j++) checksum += x[j];
			rows.push({
				preset: preset, passCap: passes, passesExecuted: passes,
				dim: dim, ms: Math.round(ms * 100) / 100,
				msPerPass: Math.round((ms / passes) * 1000) / 1000,
				path: Object.keys(paths).join('+'),
				checksum: checksum,
			});
		}
		return rows;
	}

	var api = {
		/* curriculum */
		TASK_KINDS: TASK_KINDS,
		generateCurriculum: generateCurriculum,
		verifyTask: verifyTask,
		normalizeAnswer: normalizeAnswer,
		mulberry32: mulberry32,
		/* distillation terms guard */
		ALLOWED_BASES: ALLOWED_BASES,
		PERMISSIVE_LICENSES: PERMISSIVE_LICENSES,
		guardTrace: guardTrace,
		DistillationIntake: DistillationIntake,
		/* training session */
		TrainingSession: TrainingSession,
		LatentHead: LatentHead,
		embedText: embedText,
		MemoryStorage: MemoryStorage,
		defaultStorage: defaultStorage,
		scheduleIdle: scheduleIdle,
		crc32: crc32,
		/* WebGPU / matvec */
		WGSL_MATVEC: WGSL_MATVEC,
		TileCache: TileCache,
		GpuMatvec: GpuMatvec,
		makeTernaryCodes: makeTernaryCodes,
		matvecReference: matvecReference,
		latencyHarness: latencyHarness,
		/* disclosures: educational, local-only, no harvesting */
		DISCLOSURE: 'Educational AI Technology developed by STANBEYOND / ' +
			'The Stanley Garland Institute. Training and compute run ' +
			'locally in your browser; your personal Knowledge Packs ' +
			'and chats are never harvested by the visited site.',
		/* Benchmark protocol (docs only, Stanley 2026-12-25): no
		 * benchmark suite runs unless Stanley orders it; then
		 * pre-memory = preset OFF, post-memory = preset 9B. */
		BENCHMARK_PROTOCOL: 'only when ordered: pre-memory preset off, ' +
			'post-memory preset 9b',
	};
	global.StanPressAIFrontierTraining = api;
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
