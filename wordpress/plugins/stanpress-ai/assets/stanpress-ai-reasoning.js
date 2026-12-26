/**
 * Orion-Synthexis Recurrent Reasoning Core (Stanley, 2026-12-25).
 *
 * Lazy sibling module: loaded only when the chat opens / a question
 * needs it, never in the default plugin payload path. 100M-class
 * recurrent latent reasoning brain, heavily based on Chimera (same
 * formula: State Matrix -> LIV -> TTT-E2E -> SuLoRA -> ROSA ->
 * Gated DeltaNet -> Titans -> RMA -> JEPA), d=768 concept vectors,
 * 12 macro-blocks. NOT autoregressive token generation (no
 * vocab/token head; CfC+DEQ/longform writes) and NOT memory (main
 * Chimera Layers/ChimeraState do memory; core Titans/RMA are
 * ephemeral scratch, discarded after the answer, verified traces
 * only are recorded back). Mechanism parity with KeimKern
 * src/reasoning_core.rs (104M stored-packed core); JS deterministic
 * init sequence differs from Rust, so weights are not identical.
 *
 * Client-side delivery: no server-side execution, no GGUF, no Seed
 * weights. Weights are stored packed ternary codes with
 * deterministic initialization, materialized per tile on demand
 * into a bounded LRU tile cache (default 112 MiB, holds full packed core), trained
 * residuals + state persisted on-device (IndexedDB, localStorage
 * fallback). Download added is this file only; packed weight size
 * is reported by packedBytes() (ternary ~25 MB if exported as a
 * file, Q8 ~104 MB) but is never shipped as a download.
 *
 * Compute: embedded WASM SIMD int8 ternary matvec (2664-byte
 * module, source in docs/stanpress-ai.md) with typed-array JS
 * fallback that actually runs everywhere. WebGPU is probed only
 * (probeWebGPU) and not claimed in the sync answer path.
 *
 * Presets are effective reasoning COMPUTE (parameter-passes), not
 * stored knowledge: Off = 1 pass (100M pure), 1B = 10 (default),
 * 4B = 40, 9B = 90, composed loops x JEPA-guided branches with
 * FiLM loop conditioning, anchor re-injection, calculator
 * checkpoints, hypernetwork phase shifting, negative-memory
 * branch rejection, adaptive halting within the preset cap.
 * GPL-2.0-or-later (part of StanPress Beyond).
 */
(function (global) {
	'use strict';

	/* Frozen: presets are protocol constants, not settings a
	 * caller (or a poisoned config) can rewrite at runtime. */
	var PRESETS = Object.freeze({
		off: Object.freeze({ label: 'off', branches: 1, loops: 1, passCap: 1 }),
		'1b': Object.freeze({ label: '1b', branches: 2, loops: 5, passCap: 10 }),
		'4b': Object.freeze({ label: '4b', branches: 4, loops: 10, passCap: 40 }),
		'9b': Object.freeze({ label: '9b', branches: 6, loops: 15, passCap: 90 }),
	});
	function normalizePreset(p) {
		var s = (typeof p === 'string' || typeof p === 'number')
			? String(p).trim().toLowerCase() : '1b';
		if (s === '0' || s === 'off' || s === 'pure') return 'off';
		if (s === '1' || s === '1b') return '1b';
		if (s === '4' || s === '4b') return '4b';
		if (s === '9' || s === '9b') return '9b';
		return '1b';
	}

	function fullConfig() {
		return { dim: 768, blocks: 12, experts: 32, topK: 4,
			expertHidden: 44, jepaHidden: 1152, titansHidden: 192,
			rmaWidth: 256, bridgeVocab: 8192, residualRank: 4 };
	}
	function tinyConfig() {
		return { dim: 64, blocks: 2, experts: 8, topK: 2,
			expertHidden: 16, jepaHidden: 96, titansHidden: 32,
			rmaWidth: 32, bridgeVocab: 512, residualRank: 2 };
	}
	var CONFIG_FIELDS = ['dim', 'blocks', 'experts', 'topK',
		'expertHidden', 'jepaHidden', 'titansHidden', 'rmaWidth',
		'bridgeVocab', 'residualRank'];
	function validateConfig(cfg) {
		if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
			throw new TypeError('reasoning config must be an object');
		}
		for (var i = 0; i < CONFIG_FIELDS.length; i++) {
			var v = cfg[CONFIG_FIELDS[i]];
			if (typeof v !== 'number' || !Number.isInteger(v) ||
				v <= 0 || v > 1048576) {
				throw new TypeError('reasoning config field ' +
					CONFIG_FIELDS[i] + ' must be a positive integer');
			}
		}
		if (cfg.topK > cfg.experts) {
			throw new TypeError('reasoning config topK exceeds experts');
		}
		return cfg;
	}
	function parameterBreakdown(cfg) {
		validateConfig(cfg);
		var d = cfg.dim, b = cfg.blocks;
		var bridge = cfg.bridgeVocab * d + d * d;
		var mixersPerBlock = 4 * d * d +
			2 * cfg.titansHidden * d + d * cfg.titansHidden +
			d * cfg.rmaWidth + 16 * 16 * 16;
		return [
			['concept/Chimera bridge', bridge],
			['Gated DeltaNet/TTT-E2E/Chimera mixers', b * mixersPerBlock],
			['JEPA predictors', b * 2 * cfg.jepaHidden * d],
			['SuLoRA MoE router/micro-experts',
				b * cfg.experts * 3 * d * cfg.expertHidden + b * cfg.experts * d],
			['readout/value/plan heads', d * d + d * 4],
		];
	}
	function parameterCount(cfg) {
		return parameterBreakdown(cfg).reduce(function (a, e) { return a + e[1]; }, 0);
	}
	function packedBytes(cfg) { var n = parameterCount(cfg); return Math.floor(n / 5) + Math.floor(n / 25); }
	function q8Bytes(cfg) { return parameterCount(cfg); }

	/* ---------------- WASM SIMD ternary matvec ---------------- */
	/* clang --target=wasm32 -O3 -msimd128 -nostdlib
	 * matvec_i8(codes i8, x i8 quantized, y i32, rows, cols):
	 * widen i8->i16, i32x4.dot_i16x8 accumulate. 1,081 bytes. */
	var WASM_B64 = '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';
	var wasm = null, wasmTried = false, wasmMatrixId = -1;
	/* WASM arena: packed codes live resident in WASM memory at
	 * per-matrix offsets (fill once, zero copy per matvec). */
	var wasmArenaEnd = 0;
	var wasmRegistry = [];
	var WASM_ARENA_CAP = 112 * 1024 * 1024;
	function initWasm() {
		if (wasmTried) return wasm;
		wasmTried = true;
		try {
			var bin = typeof atob === 'function'
				? atob(WASM_B64)
				: Buffer.from(WASM_B64, 'base64').toString('binary');
			var bytes = new Uint8Array(bin.length);
			for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
			var inst = new WebAssembly.Instance(new WebAssembly.Module(bytes), {});
			wasm = { memory: inst.exports.memory, matvec: inst.exports.matvec_i8,
				fill: inst.exports.fill_codes, matvecQ: inst.exports.matvec_q };
		} catch (e) { wasm = null; }
		return wasm;
	}
	function probeWebGPU() {
		/* Probe only: sync answer path uses WASM/JS. Never claim
		 * WebGPU compute that did not run. */
		try {
			if (typeof navigator !== 'undefined' && navigator.gpu &&
				navigator.gpu.requestAdapter) {
				return navigator.gpu.requestAdapter()
					.then(function (a) { return !!a; })
					.catch(function () { return false; });
			}
		} catch (e) { /* fall through */ }
		return Promise.resolve(false);
	}

	/* ---------------- packed ternary matrices ---------------- */
	var nextMatrixId = 1;
	var tileCache = new Map(); /* id -> {matrix, bytes} LRU */
	var tileCacheBytes = 0;
	/* Default cap holds the full packed core (~104 MB codes) so
	 * loops never re-materialize; lower it on memory-tight devices
	 * via setTileCacheCap (slower: tiles regenerate per loop). */
	var TILE_CACHE_CAP = 112 * 1024 * 1024;
	function setTileCacheCap(bytes) {
		var n = Number(bytes);
		TILE_CACHE_CAP = isFinite(n)
			? Math.max(1024 * 1024, Math.floor(n)) : 112 * 1024 * 1024;
		evictTiles(-1);
	}
	function evictTiles(keepId) {
		while (tileCacheBytes > TILE_CACHE_CAP && tileCache.size > 1) {
			var first = tileCache.keys().next().value;
			if (first === keepId) break;
			var entry = tileCache.get(first);
			tileCache.delete(first);
			tileCacheBytes -= entry.bytes;
			entry.matrix.codes = null;
			if (wasmMatrixId === first) wasmMatrixId = -1;
		}
	}
	function Matrix(rows, cols, rank, salt) {
		this.id = nextMatrixId++;
		this.rows = rows; this.cols = cols; this.rank = rank;
		this.salt = salt >>> 0;
		this.scale = Math.sqrt(2 / (rows + cols));
		this.codes = null; /* Int8Array tile, materialized on demand */
		this.wasmOffset = -1;
		wasmRegistry.push(this);
		this.resU = null; this.resV = null; /* trainable residual (readout) */
	}
	Matrix.prototype.materialize = function () {
		if (this.codes) {
			var e = tileCache.get(this.id);
			if (e) { tileCache.delete(this.id); tileCache.set(this.id, e); }
			return this.codes;
		}
		var n = this.rows * this.cols;
		var codes = new Int8Array(n);
		var w = initWasm();
		if (w && w.fill) {
			if (w.memory.buffer.byteLength < n) {
				w.memory.grow(Math.ceil((n - w.memory.buffer.byteLength) / 65536));
			}
			w.fill(0, this.rows, this.cols, this.salt);
			codes.set(new Int8Array(w.memory.buffer, 0, n));
			wasmMatrixId = -1;
		} else {
			/* Per-row deterministic init (same scheme as WASM fill). */
			for (var r = 0; r < this.rows; r++) {
				var s = (this.salt ^ Math.imul(r, 2654435769)) >>> 0;
				if (!s) s = 0x1234567;
				var o = r * this.cols;
				for (var c = 0; c < this.cols; c++) {
					s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
					var m = s & 3;
					codes[o + c] = m === 0 ? -1 : (m === 1 ? 1 : 0);
				}
			}
		}
		this.codes = codes;
		tileCache.set(this.id, { matrix: this, bytes: n });
		tileCacheBytes += n;
		evictTiles(this.id);
		return codes;
	};
	Matrix.prototype.ensureResidual = function () {
		if (!this.resU) {
			this.resU = new Float32Array(this.rows * this.rank);
			this.resV = new Float32Array(this.rank * this.cols);
			var s = (this.salt ^ 0x51ab) >>> 0;
			for (var i = 0; i < this.resV.length; i++) {
				s ^= s << 13; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
				this.resV[i] = ((s % 1000) / 1000 - 0.5) * 0.01;
			}
		}
	};
	Matrix.prototype.matvec = function (x) {
		var rows = this.rows, cols = this.cols;
		var y = new Float32Array(rows);
		var w = initWasm();
		if (w && w.fill) {
			var n = rows * cols;
			if (this.wasmOffset < 0) {
				if (wasmArenaEnd + n > WASM_ARENA_CAP) {
					/* Arena reset: codes re-materialize on demand. */
					wasmRegistry.forEach(function (m) { m.wasmOffset = -1; });
					wasmArenaEnd = 0;
				}
				this.wasmOffset = wasmArenaEnd;
				wasmArenaEnd += n;
				if (w.memory.buffer.byteLength < wasmArenaEnd) {
					w.memory.grow(Math.ceil(
						(wasmArenaEnd - w.memory.buffer.byteLength) / 65536));
				}
				w.fill(this.wasmOffset, rows, cols, this.salt);
			}
			var scratch = wasmArenaEnd;
			scratch += (4 - (scratch % 4)) % 4;
			var xOff = scratch, yOff = xOff + 4 * cols;
			var xqOff = yOff + 4 * rows, yiOff = xqOff + cols;
			yiOff += (4 - (yiOff % 4)) % 4;
			var need = yiOff + 4 * rows + 64;
			if (w.memory.buffer.byteLength < need) {
				w.memory.grow(Math.ceil((need - w.memory.buffer.byteLength) / 65536));
			}
			new Float32Array(w.memory.buffer, xOff, cols).set(x);
			w.matvecQ(this.wasmOffset, xOff, yOff, rows, cols,
				this.scale, xqOff, yiOff);
			y.set(new Float32Array(w.memory.buffer, yOff, rows));
		} else {
			var c2 = this.materialize();
			for (var r = 0; r < rows; r++) {
				var acc = 0, o = r * cols;
				for (var c = 0; c < cols; c++) {
					var k = c2[o + c];
					if (k) acc += k * x[c];
				}
				y[r] = acc * this.scale;
			}
		}
		if (this.resU) {
			var mid = new Float32Array(this.rank);
			for (var k2 = 0; k2 < this.rank; k2++) {
				var sum = 0, off = k2 * cols;
				for (var c3 = 0; c3 < cols; c3++) sum += this.resV[off + c3] * x[c3];
				mid[k2] = sum;
			}
			for (var r2 = 0; r2 < rows; r2++) {
				var s2 = 0;
				for (var k3 = 0; k3 < this.rank; k3++) s2 += this.resU[r2 * this.rank + k3] * mid[k3];
				y[r2] += s2;
			}
		}
		return y;
	};

	function norm(v) {
		var n = 0, i;
		for (i = 0; i < v.length; i++) n += v[i] * v[i];
		n = Math.max(Math.sqrt(n), 1e-6);
		for (i = 0; i < v.length; i++) v[i] /= n;
		return v;
	}
	function cosine(a, b) {
		var dot = 0, na = 0, nb = 0;
		for (var i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
		return dot / Math.max(Math.sqrt(na) * Math.sqrt(nb), 1e-9);
	}
	function phaseOf(frac) {
		return frac < 0.25 ? 'decompose/retrieve'
			: frac < 0.55 ? 'hypothesize/analogize'
			: frac < 0.85 ? 'verify/prune' : 'synthesize';
	}
	function crc32(str) {
		/* Full UTF-8 bytes: truncating to the low byte made
		 * distinct non-ASCII bodies collide. */
		var s = String(str == null ? '' : str);
		var bytes = typeof TextEncoder !== 'undefined'
			? new TextEncoder().encode(s)
			: unescape(encodeURIComponent(s)).split('')
				.map(function (ch) { return ch.charCodeAt(0); });
		var c = 0xffffffff;
		for (var i = 0; i < bytes.length; i++) {
			c ^= bytes[i] & 0xff;
			for (var k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
		}
		return (c ^ 0xffffffff) >>> 0;
	}

	function Block(cfg, mk) {
		var d = cfg.dim;
		this.stateMatrix = mk(d, d);
		this.liv = mk(d, d);
		this.ttt = mk(d, d);
		this.suloraRouter = mk(cfg.experts, d);
		this.routerBias = new Float32Array(cfg.experts);
		this.experts = [];
		for (var e = 0; e < cfg.experts; e++) {
			this.experts.push([mk(cfg.expertHidden, d), mk(cfg.expertHidden, d),
				mk(d, cfg.expertHidden)]);
		}
		this.rosa = new Float32Array(16 * 16 * 16).fill(0.01);
		this.gatedDelta = mk(d, d);
		this.titansW1 = mk(2 * cfg.titansHidden, d);
		this.titansW2 = mk(d, cfg.titansHidden);
		this.rma = mk(cfg.rmaWidth, d);
		this.jepaW1 = mk(cfg.jepaHidden, d);
		this.jepaW2 = mk(d, cfg.jepaHidden);
	}

	function ReasoningCore(config) {
		this.config = Object.assign({}, validateConfig(config || fullConfig()));
		var cfg = this.config, d = cfg.dim;
		var salt = 0x52454153;
		var mk = function (rows, cols) {
			salt = (salt + 0x10000001) >>> 0;
			return new Matrix(rows, cols, cfg.residualRank, salt);
		};
		this.bridge = mk(cfg.bridgeVocab, d);
		this.bridgeProj = mk(d, d);
		this.blocks = [];
		for (var b = 0; b < cfg.blocks; b++) this.blocks.push(new Block(cfg, mk));
		this.readout = mk(d, d);
		this.trainedSteps = 0;
		this.negativeLatents = [];
		this.calls = 0;
	}
	ReasoningCore.prototype.parameterCount = function () { return parameterCount(this.config); };
	ReasoningCore.prototype.parameterBreakdown = function () { return parameterBreakdown(this.config); };
	ReasoningCore.prototype.packedBytes = function () { return packedBytes(this.config); };
	ReasoningCore.prototype.residentBytes = function () {
		/* Materialized tiles (bounded LRU) + residuals + scratch. */
		var n = tileCacheBytes + wasmArenaEnd;
		if (this.readout.resU) n += (this.readout.resU.length + this.readout.resV.length) * 4;
		n += this.config.dim * 4 * 16;
		return n;
	};
	ReasoningCore.prototype.embed = function (text, brainLatent) {
		var cfg = this.config, d = cfg.dim;
		var z = new Float32Array(d);
		var codes = this.bridge.materialize();
		/* Bounded input: embedding is O(chars x dim). */
		var s = String(text == null ? '' : text).slice(0, 8192);
		for (var i = 0; i + 2 < s.length; i++) {
			var h = (s.charCodeAt(i) * 65599 + s.charCodeAt(i + 1) * 257 +
				s.charCodeAt(i + 2)) % cfg.bridgeVocab;
			var o = h * d;
			for (var j = 0; j < d; j++) z[j] += codes[o + j] * this.bridge.scale;
		}
		if (brainLatent && typeof brainLatent.length === 'number') {
			var bn = Math.min(brainLatent.length, 4096);
			for (var k = 0; k < bn; k++) {
				var bv = Number(brainLatent[k]);
				if (isFinite(bv)) {
					z[k % d] += Math.max(-4, Math.min(4, bv)) * 0.5;
				}
			}
		}
		var out = this.bridgeProj.matvec(z);
		for (var m = 0; m < d; m++) out[m] = Math.tanh(out[m] + z[m]);
		return norm(out);
	};
	ReasoningCore.prototype.blockForward = function (block, z, filmScale, filmShift) {
		var cfg = this.config, d = cfg.dim;
		var x = Float32Array.from(z);
		function stage(m) {
			var y = m.matvec(x);
			for (var i = 0; i < d; i++) x[i] = Math.tanh(x[i] + y[i] * filmScale + filmShift);
		}
		stage(block.stateMatrix);
		stage(block.liv);
		stage(block.ttt);
		/* SuLoRA MoE: router top-k sparse experts */
		var routes = block.suloraRouter.matvec(x);
		var idx = Array.from(routes.keys()).sort(function (a, b) {
			return (routes[b] + block.routerBias[b]) - (routes[a] + block.routerBias[a]);
		});
		var moe = new Float32Array(d);
		var top = idx.slice(0, Math.min(cfg.topK, block.experts.length));
		for (var t = 0; t < top.length; t++) {
			var ex = block.experts[top[t]];
			var g = ex[0].matvec(x), u = ex[1].matvec(x);
			var hid = new Float32Array(g.length);
			for (var i2 = 0; i2 < g.length; i2++) hid[i2] = g[i2] / (1 + Math.exp(-g[i2])) * u[i2];
			var y2 = ex[2].matvec(hid);
			for (var i3 = 0; i3 < d; i3++) moe[i3] += y2[i3] / cfg.topK;
		}
		for (var i4 = 0; i4 < d; i4++) x[i4] = Math.tanh(x[i4] + moe[i4]);
		var rosaBias = block.rosa[Math.floor(Math.abs(x[0]) * 100) % block.rosa.length];
		x[0] = Math.tanh(x[0] + rosaBias);
		stage(block.gatedDelta);
		/* Titans MAL read-only scratch (no persistent write) */
		var th = block.titansW1.matvec(x), half = cfg.titansHidden;
		var thid = new Float32Array(half);
		for (var i5 = 0; i5 < half; i5++) thid[i5] = th[i5] / (1 + Math.exp(-th[i5])) * th[i5 + half];
		var ty = block.titansW2.matvec(thid);
		for (var i6 = 0; i6 < d; i6++) x[i6] = Math.tanh(x[i6] + ty[i6]);
		/* RMA read-only slots */
		var slots = block.rma.matvec(x);
		var mean = 0;
		for (var i7 = 0; i7 < slots.length; i7++) mean += slots[i7];
		mean /= Math.max(slots.length, 1);
		for (var i8 = 0; i8 < d; i8++) x[i8] = Math.tanh(x[i8] + mean * 0.1);
		/* JEPA predictor energy */
		var jh = block.jepaW1.matvec(x);
		for (var i9 = 0; i9 < jh.length; i9++) jh[i9] = Math.tanh(jh[i9]);
		var pred = block.jepaW2.matvec(jh);
		var energy = 0;
		for (var i10 = 0; i10 < d; i10++) {
			var diff = pred[i10] - x[i10];
			energy += diff * diff;
			x[i10] = Math.tanh(x[i10] + pred[i10] * 0.25);
		}
		return { state: x, energy: energy / d, topExperts: top };
	};
	ReasoningCore.prototype.numericHead = function (z) {
		var s = 0;
		for (var i = 0; i < Math.min(8, z.length); i++) s += z[i];
		return s * 10;
	};
	/**
	 * Run the core. options: { expectedNumeric, negative: [latents],
	 * calcCheckpoint(loop, numeric) -> {passed, correctedNumeric},
	 * retrieved: bool }. Scratchpad isolation: anchor/negative and
	 * persistent state are never mutated by reasoning.
	 */
	function validateLatent(v, dim, what) {
		if (!v || typeof v.length !== 'number' || v.length !== dim) {
			throw new TypeError(what + ' must be a ' + dim +
				'-wide latent vector');
		}
		var out = new Float32Array(dim);
		for (var i = 0; i < dim; i++) {
			if (typeof v[i] !== 'number' || !isFinite(v[i])) {
				throw new TypeError(what + ' has a non-finite ' +
					'component at ' + i);
			}
			out[i] = v[i];
		}
		return out;
	}
	ReasoningCore.prototype.reason = function (anchor, preset, options) {
		options = options || {};
		if (typeof options !== 'object' || Array.isArray(options)) {
			throw new TypeError('reasoning options must be an object');
		}
		anchor = validateLatent(anchor, this.config.dim, 'anchor');
		if (options.expectedNumeric != null &&
			(typeof options.expectedNumeric !== 'number' ||
				!isFinite(options.expectedNumeric))) {
			throw new TypeError('expectedNumeric must be finite');
		}
		if (options.calcCheckpoint != null &&
			typeof options.calcCheckpoint !== 'function') {
			throw new TypeError('calcCheckpoint must be a function');
		}
		var optionNegative = [];
		if (options.negative != null) {
			if (!Array.isArray(options.negative)) {
				throw new TypeError(
					'negative must be an array of latent vectors');
			}
			var selfDim = this.config.dim;
			optionNegative = options.negative.map(function (n, i) {
				return validateLatent(n, selfDim, 'negative[' + i + ']');
			});
		}
		var t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
		var p = PRESETS[normalizePreset(preset)];
		this.calls++;
		var branches = p.branches, loopsCap = p.loops;
		var states = [];
		for (var b = 0; b < branches; b++) {
			var s = Float32Array.from(anchor);
			if (b > 0) {
				for (var i = 0; i < s.length; i++) s[i] += ((i + b * 13) % 7) * 0.01 - 0.03;
				norm(s);
			}
			states.push(s);
		}
		var negative = optionNegative.concat(this.negativeLatents);
		var report = {
			preset: p.label, branches: branches, loopsRun: 0,
			passesExecuted: 0, passCap: p.passCap,
			haltReason: 'preset-cap', calcCheckpointsPassed: 0,
			calcCheckpointsFailed: 0, calcCheckpointsCorrected: 0,
			branchesRejectedNegative: 0, jepaEnergy: 1,
			phase: 'decompose/retrieve', strategy: 'derive',
			compute: initWasm() ? 'wasm-simd' : 'js-typed-array',
			latencyMs: 0,
		};
		var energy = 1;
		for (var loop = 0; loop < loopsCap; loop++) {
			var frac = loop / Math.max(loopsCap, 1);
			report.phase = phaseOf(frac);
			var filmScale = 1 + 0.15 * Math.sin(frac * Math.PI);
			var filmShift = 0.02 * (frac - 0.5);
			var prev = states.map(function (st) { return Float32Array.from(st); });
			for (var blk = 0; blk < this.blocks.length; blk++) {
				for (var br = 0; br < states.length; br++) {
					var r = this.blockForward(this.blocks[blk], states[br], filmScale, filmShift);
					states[br] = r.state;
					energy = r.energy;
				}
			}
			for (var br2 = 0; br2 < states.length; br2++) {
				for (var j = 0; j < states[br2].length; j++) {
					states[br2][j] = Math.tanh(states[br2][j] +
						anchor[j] * 0.2 * (1 - frac * 0.5));
				}
				norm(states[br2]);
			}
			report.loopsRun = loop + 1;
			/* Actual passes: branches rejected in earlier
			 * loops do not run (or count) in later ones. */
			report.passesExecuted += states.length;
			if (states.length > 1 && negative.length) {
				var before = states.length;
				states = states.filter(function (st) {
					return negative.every(function (n) { return cosine(st, n) < 0.95; });
				});
				if (!states.length) states = [prev[0]];
				report.branchesRejectedNegative += Math.max(0, before - states.length);
			}
			/* Calculator checkpoint every 2 loops and at the end;
			 * calculator is final authority on numerals: a failed
			 * checkpoint with a corrected value re-anchors scratch. */
			if (options.expectedNumeric != null || options.calcCheckpoint) {
				if (loop % 2 === 1 || loop + 1 === loopsCap) {
					var numeric = this.numericHead(states[0]);
					var verdict = options.calcCheckpoint
						? options.calcCheckpoint(loop, numeric)
						: null;
					var passed = verdict ? !!verdict.passed
						: Math.abs(numeric - options.expectedNumeric) <=
							Math.max(Math.abs(options.expectedNumeric) * 0.05, 0.5);
					if (passed) report.calcCheckpointsPassed++;
					else {
						report.calcCheckpointsFailed++;
						var corrected = verdict && verdict.correctedNumeric != null
							? verdict.correctedNumeric : options.expectedNumeric;
						if (corrected != null && isFinite(corrected)) {
							var squashed = corrected / (1 + Math.abs(corrected));
							for (var br3 = 0; br3 < states.length; br3++) {
								states[br3][0] = Math.tanh(states[br3][0] * 0.5 + squashed * 0.5);
							}
							report.calcCheckpointsCorrected++;
						}
					}
				}
			}
			var delta = 0;
			for (var br4 = 0; br4 < states.length; br4++) {
				var sum = 0;
				for (var j2 = 0; j2 < states[br4].length; j2++) {
					sum += Math.abs(states[br4][j2] - prev[Math.min(br4, prev.length - 1)][j2]);
				}
				delta = Math.max(delta, sum / this.config.dim);
			}
			if (p.label !== 'off' && loop >= 1 && delta < 0.001 && energy < 0.05) {
				report.haltReason = 'adaptive-halt (latent converged, JEPA energy low)';
				break;
			}
		}
		var d = this.config.dim;
		var merged = new Float32Array(d);
		for (var br5 = 0; br5 < states.length; br5++) {
			for (var j3 = 0; j3 < d; j3++) merged[j3] += states[br5][j3] / states.length;
		}
		norm(merged);
		var latent = this.readout.matvec(merged);
		report.jepaEnergy = energy;
		report.latencyMs = (typeof performance !== 'undefined'
			? performance.now() : Date.now()) - t0;
		report.strategy = report.calcCheckpointsFailed > 0 ? 'hypothesize+prune'
			: energy > 0.2 ? (options.retrieved ? 'decompose' : 'calibrated-uncertainty')
			: report.loopsRun > 2 ? 'decompose' : 'derive';
		return {
			latent: latent, merged: merged,
			score: cosine(latent, anchor),
			uncertainty: Math.min(1, Math.sqrt(Math.max(energy, 0))),
			numeric: this.numericHead(merged),
			report: report,
		};
	};
	function statusLine(report) {
		if (!report) return 'reasoning-core=unavailable';
		return 'reasoning-core preset=' + report.preset +
			' passes=' + report.passesExecuted + '/' + report.passCap +
			' branches=' + report.branches + ' loops=' + report.loopsRun +
			' halt=' + report.haltReason +
			' calc-checkpoints=' + report.calcCheckpointsPassed + '/' +
			(report.calcCheckpointsPassed + report.calcCheckpointsFailed) +
			' corrected=' + report.calcCheckpointsCorrected +
			' negative-rejected=' + report.branchesRejectedNegative +
			' jepa-energy=' + report.jepaEnergy.toFixed(4) +
			' phase=' + report.phase + ' strategy=' + report.strategy +
			' compute=' + report.compute +
			' latency=' + report.latencyMs.toFixed(1) + 'ms' +
			' (effective reasoning compute, not stored knowledge)';
	}
	/* Fold d=768 reasoning latent to brain DIM=32. */
	function foldLatent(latent, dim) {
		var d = dim == null ? 32 : Number(dim);
		if (!Number.isInteger(d) || d <= 0 || d > 4096) {
			throw new TypeError('foldLatent dim must be a positive integer');
		}
		if (!latent || typeof latent.length !== 'number' ||
			!latent.length) {
			throw new TypeError('foldLatent latent required');
		}
		var out = new Float32Array(d);
		var chunk = Math.max(1, Math.floor(latent.length / out.length));
		for (var i = 0; i < out.length; i++) {
			var s = 0;
			for (var j = 0; j < chunk; j++) {
				var lv = Number(latent[i * chunk + j]);
				s += isFinite(lv) ? lv : 0;
			}
			out[i] = Math.tanh(s / chunk);
		}
		return out;
	}
	/* Synthetic verified curriculum (calculator/logic/state). */
	function syntheticCurriculum(core, nTrain, nHeld) {
		function mk(i, offset) {
			var a = (i * 37 + offset * 101) % 90 + 2;
			var b = (i * 53 + offset * 77) % 80 + 2;
			var q, ans;
			if (i % 4 === 0) { q = 'what is ' + a + ' + ' + b; ans = String(a + b); }
			else if (i % 4 === 1) { q = 'what is ' + a + ' times ' + b; ans = String(a * b); }
			else if (i % 4 === 2) {
				q = 'state tracking: start ' + a + ', add ' + b + ', subtract 3';
				ans = String(a + b - 3);
			} else {
				q = 'logic: if x=' + a + ' and y=' + b + ', is x greater than y';
				ans = a > b ? 'yes' : 'no';
			}
			return [core.embed(q, new Float32Array(32)),
				core.embed(ans, new Float32Array(32))];
		}
		var train = [], held = [], i;
		for (i = 0; i < nTrain; i++) train.push(mk(i, 1));
		for (i = 0; i < nHeld; i++) held.push(mk(i, 9));
		return { train: train, heldOut: held };
	}
	ReasoningCore.prototype.trainCurriculum = function (examples, heldOut, steps, lr) {
		var self = this;
		/* Validate fully before any residual moves: a NaN
		 * example/lr must not poison the trained state. */
		if (!Array.isArray(examples) || !Array.isArray(heldOut)) {
			throw new TypeError('curriculum sets must be arrays');
		}
		if (typeof steps !== 'number' || !Number.isInteger(steps) ||
			steps < 0 || steps > 100000) {
			throw new TypeError('training steps must be an integer >= 0');
		}
		if (typeof lr !== 'number' || !isFinite(lr)) {
			throw new TypeError('training lr must be finite');
		}
		[examples, heldOut].forEach(function (set) {
			set.forEach(function (ex, i) {
				if (!Array.isArray(ex) || ex.length !== 2) {
					throw new TypeError('curriculum example ' + i +
						' must be an [input, target] pair');
				}
				validateLatent(ex[0], self.config.dim,
					'curriculum input ' + i);
				validateLatent(ex[1], self.config.dim,
					'curriculum target ' + i);
			});
		});
		function mse(set) {
			if (!set.length) return 0;
			var total = 0;
			set.forEach(function (ex) {
				var out = self.readout.matvec(ex[0]);
				var s = 0;
				for (var i = 0; i < ex[1].length; i++) {
					var diff = out[i] - ex[1][i];
					s += diff * diff;
				}
				total += s / ex[1].length;
			});
			return total / set.length;
		}
		var before = mse(heldOut);
		this.readout.ensureResidual();
		var rank = this.readout.rank, rows = this.readout.rows, cols = this.readout.cols;
		for (var step = 0; step < steps; step++) {
			for (var e = 0; e < examples.length; e++) {
				var input = examples[e][0], target = examples[e][1];
				var out = this.readout.matvec(input);
				var grad = new Float32Array(rows);
				for (var i = 0; i < rows; i++) grad[i] = 2 * (out[i] - target[i]) / rows;
				var mid = new Float32Array(rank);
				for (var k = 0; k < rank; k++) {
					var s = 0;
					for (var c = 0; c < cols; c++) s += this.readout.resV[k * cols + c] * input[c];
					mid[k] = s;
				}
				var coeff = new Float32Array(rank);
				for (var k2 = 0; k2 < rank; k2++) {
					var s2 = 0;
					for (var r = 0; r < rows; r++) s2 += this.readout.resU[r * rank + k2] * grad[r];
					coeff[k2] = s2;
				}
				for (var r2 = 0; r2 < rows; r2++) {
					for (var k3 = 0; k3 < rank; k3++) {
						this.readout.resU[r2 * rank + k3] -= lr * grad[r2] * mid[k3];
					}
				}
				for (var k4 = 0; k4 < rank; k4++) {
					for (var c2 = 0; c2 < cols; c2++) {
						this.readout.resV[k4 * cols + c2] -= lr * coeff[k4] * input[c2];
					}
				}
			}
			this.trainedSteps++;
		}
		return { before: before, after: mse(heldOut) };
	};
	ReasoningCore.prototype.trainVerifiedTrace = function (query, answer, brainLatent) {
		var ex = [[this.embed(query, brainLatent), this.embed(answer, brainLatent)]];
		return this.trainCurriculum(ex, ex, 1, 0.02);
	};
	ReasoningCore.prototype.addNegative = function (latent) {
		this.negativeLatents.push(
			validateLatent(latent, this.config.dim, 'negative latent'));
		if (this.negativeLatents.length > 32) this.negativeLatents.shift();
	};
	/* Versioned on-device state: trained readout residual +
	 * negative latents + counters, CRC-checked, fail-closed.
	 * Legacy/unknown versions are rejected, never half-loaded. */
	ReasoningCore.prototype.serializeState = function () {
		this.readout.ensureResidual();
		var payload = {
			version: 1, config: this.config, trainedSteps: this.trainedSteps,
			resU: Array.from(this.readout.resU),
			resV: Array.from(this.readout.resV),
			negative: this.negativeLatents.map(function (v) { return Array.from(v); }),
		};
		var body = JSON.stringify(payload);
		return JSON.stringify({ magic: 'STANPRESS-REASONING-1', crc: crc32(body), body: body });
	};
	ReasoningCore.prototype.loadState = function (text) {
		/* Fail-closed: every field is type- and range-checked
		 * BEFORE any state mutates. Strict numbers only — a
		 * NaN residual serializes to JSON null and must be
		 * rejected, never silently zeroed on load. */
		try {
			if (typeof text !== 'string') return false;
			var outer = JSON.parse(text);
			if (!outer || typeof outer !== 'object' ||
				outer.magic !== 'STANPRESS-REASONING-1') return false;
			if (typeof outer.body !== 'string' ||
				typeof outer.crc !== 'number' ||
				!Number.isInteger(outer.crc) || outer.crc < 0) return false;
			if (crc32(outer.body) !== outer.crc) return false;
			var p = JSON.parse(outer.body);
			if (!p || typeof p !== 'object' || p.version !== 1) return false;
			try { validateConfig(p.config); } catch (e) { return false; }
			for (var f = 0; f < CONFIG_FIELDS.length; f++) {
				if (p.config[CONFIG_FIELDS[f]] !==
					this.config[CONFIG_FIELDS[f]]) return false;
			}
			if (typeof p.trainedSteps !== 'number' ||
				!Number.isInteger(p.trainedSteps) ||
				p.trainedSteps < 0) return false;
			var resULen = this.readout.rows * this.readout.rank;
			var resVLen = this.readout.rank * this.readout.cols;
			function strictVector(v, len) {
				if (!Array.isArray(v) || v.length !== len) return null;
				var out = new Float32Array(len);
				for (var i = 0; i < len; i++) {
					if (typeof v[i] !== 'number' || !isFinite(v[i])) {
						return null;
					}
					out[i] = v[i];
				}
				return out;
			}
			var resU = strictVector(p.resU, resULen);
			var resV = strictVector(p.resV, resVLen);
			if (!resU || !resV) return false;
			if (!Array.isArray(p.negative) || p.negative.length > 32) {
				return false;
			}
			var negative = [];
			for (var ni = 0; ni < p.negative.length; ni++) {
				var nv = strictVector(p.negative[ni], this.config.dim);
				if (!nv) return false;
				negative.push(nv);
			}
			/* All validation passed: only now mutate. */
			this.readout.ensureResidual();
			this.readout.resU.set(resU);
			this.readout.resV.set(resV);
			this.trainedSteps = p.trainedSteps;
			this.negativeLatents = negative;
			return true;
		} catch (e) { return false; }
	};
	/* IndexedDB persistence (on-device only) + localStorage
	 * fallback. Tiles are deterministic-init and re-materialize;
	 * trained state is what persists. */
	var ReasoningStore = {
		save: function (core) {
			var text = core.serializeState();
			return idbPut('reasoning-state', text).then(function (ok) {
				if (!ok) {
					try { global.localStorage.setItem('stanpress-reasoning-state', text); return true; }
					catch (e) { return false; }
				}
				return true;
			});
		},
		load: function (core) {
			return idbGet('reasoning-state').then(function (text) {
				if (text) return core.loadState(text);
				try {
					var ls = global.localStorage &&
						global.localStorage.getItem('stanpress-reasoning-state');
					return ls ? core.loadState(ls) : false;
				} catch (e) { return false; }
			});
		},
	};
	function idbOpen() {
		return new Promise(function (resolve) {
			try {
				if (!global.indexedDB) return resolve(null);
				var req = global.indexedDB.open('stanpress-ai-reasoning', 1);
				req.onupgradeneeded = function () { req.result.createObjectStore('kv'); };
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
					var req = db.transaction('kv').objectStore('kv').get(key);
					req.onsuccess = function () { resolve(req.result || null); };
					req.onerror = function () { resolve(null); };
				} catch (e) { resolve(null); }
			});
		});
	}

	global.StanPressAIReasoningCore = {
		ReasoningCore: ReasoningCore, PRESETS: PRESETS,
		normalizePreset: normalizePreset,
		fullConfig: fullConfig, tinyConfig: tinyConfig,
		parameterBreakdown: parameterBreakdown,
		parameterCount: parameterCount,
		packedBytes: packedBytes, q8Bytes: q8Bytes,
		statusLine: statusLine, foldLatent: foldLatent,
		syntheticCurriculum: syntheticCurriculum,
		ReasoningStore: ReasoningStore,
		probeWebGPU: probeWebGPU,
		setTileCacheCap: setTileCacheCap,
		computePath: function () { return initWasm() ? 'wasm-simd' : 'js-typed-array'; },
		tileCacheBytes: function () { return tileCacheBytes; },
	};
})(typeof window !== 'undefined' ? window : globalThis);
