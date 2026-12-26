/* Orion-Synthexis Weight-Space Editor / Maximizer (Stanley, */
(function (global) {
	'use strict';

	var VERSION = 1;
	var ADAPTER_MAGIC = 'STANPRESS-FRONTIER-WEIGHTS-ADAPTER-1';
	var STATE_MAGIC = 'STANPRESS-FRONTIER-WEIGHTS-STATE-1';
	var DISCLOSURES = Object.freeze({
		educational: 'Orion-Synthexis is an Educational AI Technology ' +
			'developed by STANBEYOND / The Stanley Garland Institute.',
		local: 'It runs locally in your browser. Your personal ' +
			'Knowledge Packs, chats, weight edits and adapters stay ' +
			'on your device and are never harvested by the visited ' +
			'site to improve this AI or to help build other AI.',
		clientSideOnly: true, serverExecution: false, gguf: false,
		seed: false, safetyFilters: false, securityGuardsOnly: true,
		neverHarvested: true,
	});
	var DEFAULTS = Object.freeze({
		enabled: true,
		maxEvaluations: 240,
		maxMs: 8000,
		maxDeltaNorm: 1.0,
		populationSize: 12,
		eliteCount: 2,
		mutationRate: 0.25,
		maxCoordinates: 8192,
		canaryTolerance: 0.01,
		minImprovement: 1e-6,
		seed: 20261225,
		chunkMs: 12,
		latencyBudgetMs: 0, /* 0 = no per-candidate latency cap */
		ramBudgetBytes: 32 * 1024 * 1024,
		finiteDifference: true,
		finiteDifferenceCoords: 12,
		gradientStep: 0.25, /* fraction of maxDeltaNorm per step */
		applyInPlace: false,
		useWorker: false,
		/* Chimera Memory Layer programming (Stanley 2026-12-25): */
		chimeraEnabled: true,
		branchBudget: 0.35,
		branchBudgets: null, /* {branch: normCap} overrides */
		maxCoordinatesPerBranch: 512,
	});
	function clampNum(v, lo, hi, dflt) {
		v = Number(v);
		if (!isFinite(v)) return dflt;
		return Math.min(hi, Math.max(lo, v));
	}
	function clampInt(v, lo, hi, dflt) {
		return Math.round(clampNum(v, lo, hi, dflt));
	}
	function boolSetting(v, dflt) {
		if (v == null) return dflt;
		if (typeof v === 'string') {
			var t = v.trim().toLowerCase();
			if (t === 'false' || t === '0' || t === 'no' || t === 'off') {
				return false;
			}
			if (t === 'true' || t === '1' || t === 'yes' || t === 'on') {
				return true;
			}
			return dflt;
		}
		return !!v;
	}
	function normalizeSettings(s) {
		s = s || {};
		var d = DEFAULTS;
		return {
			enabled: boolSetting(s.enabled, d.enabled),
			maxEvaluations: clampInt(s.maxEvaluations, 2, 100000,
				d.maxEvaluations),
			maxMs: clampInt(s.maxMs, 1, 3600000, d.maxMs),
			maxDeltaNorm: clampNum(s.maxDeltaNorm, 1e-9, 1e6,
				d.maxDeltaNorm),
			populationSize: clampInt(s.populationSize, 2, 256,
				d.populationSize),
			eliteCount: clampInt(s.eliteCount, 1, 32, d.eliteCount),
			mutationRate: clampNum(s.mutationRate, 0.001, 1,
				d.mutationRate),
			maxCoordinates: clampInt(s.maxCoordinates, 1, 1048576,
				d.maxCoordinates),
			canaryTolerance: clampNum(s.canaryTolerance, 0, 1e6,
				d.canaryTolerance),
			minImprovement: clampNum(s.minImprovement, 0, 1e6,
				d.minImprovement),
			seed: (s.seed == null ? d.seed : s.seed) >>> 0,
			chunkMs: clampInt(s.chunkMs, 1, 1000, d.chunkMs),
			latencyBudgetMs: clampNum(s.latencyBudgetMs, 0, 1e9,
				d.latencyBudgetMs),
			ramBudgetBytes: clampInt(s.ramBudgetBytes, 4096,
				2 * 1024 * 1024 * 1024, d.ramBudgetBytes),
			finiteDifference: boolSetting(s.finiteDifference,
				d.finiteDifference),
			finiteDifferenceCoords: clampInt(s.finiteDifferenceCoords,
				1, 128, d.finiteDifferenceCoords),
			gradientStep: clampNum(s.gradientStep, 0.001, 1,
				d.gradientStep),
			applyInPlace: boolSetting(s.applyInPlace, false),
			useWorker: boolSetting(s.useWorker, false),
			chimeraEnabled: boolSetting(s.chimeraEnabled,
				d.chimeraEnabled),
			branchBudget: clampNum(s.branchBudget, 0, 1e6,
				d.branchBudget),
			branchBudgets: normalizeBranchBudgets(s.branchBudgets),
			maxCoordinatesPerBranch: clampInt(
				s.maxCoordinatesPerBranch, 0, 1048576,
				d.maxCoordinatesPerBranch),
		};
	}
	function normalizeBranchBudgets(map) {
		var out = Object.create(null);
		if (map && typeof map === 'object') {
			Object.keys(map).forEach(function (k) {
				var v = Number(map[k]);
				if (isFinite(v) && v >= 0) out[String(k)] = v;
			});
		}
		return out;
	}
	/* Settings from WP Admin -> Plugins, exported by PHP / the */
	function settingsFromGlobalConfig(cfg) {
		cfg = cfg || global.STANPRESS_AI_CONFIG || {};
		return normalizeSettings({
			enabled: boolSetting(cfg.weightEditorEnabled, true),
			maxEvaluations: cfg.weightEditorMaxEvaluations,
			maxMs: cfg.weightEditorMaxMs,
			maxDeltaNorm: cfg.weightEditorMaxDelta,
			chimeraEnabled: boolSetting(
				cfg.chimeraWeightEditorEnabled, true),
			branchBudget: cfg.chimeraWeightBranchBudget,
			maxCoordinatesPerBranch:
				cfg.chimeraWeightMaxCoordinatesPerBranch,
		});
	}

	/* ---------- deterministic RNG, CRC, hash, base64 ---------- */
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
	function gaussian(rng) { /* Box-Muller, deterministic via rng */
		var u = Math.max(rng(), 1e-12), v = rng();
		return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
	}
	function crc32(str) {
		/* Full UTF-8 bytes: the low-byte truncation collided */
		var s = String(str == null ? '' : str);
		var bytes = typeof TextEncoder !== 'undefined'
			? new TextEncoder().encode(s)
			: unescape(encodeURIComponent(s)).split('')
				.map(function (ch) { return ch.charCodeAt(0); });
		var c = 0xffffffff;
		for (var i = 0; i < bytes.length; i++) {
			c ^= bytes[i] & 0xff;
			for (var k = 0; k < 8; k++) {
				c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
			}
		}
		return (c ^ 0xffffffff) >>> 0;
	}
	function canonical(value) {
		/* Cycle-safe: evaluator components / proof traces with */
		var seen = [];
		function walk(v) {
			if (v === null || typeof v !== 'object') {
				if (typeof v === 'bigint') return JSON.stringify(String(v));
				if (typeof v === 'function' || typeof v === 'symbol') {
					return 'null';
				}
				return JSON.stringify(v === undefined ? null : v);
			}
			if (seen.indexOf(v) !== -1) return '"[Circular]"';
			seen.push(v);
			var out;
			if (Array.isArray(v)) {
				out = '[' + v.map(walk).join(',') + ']';
			} else {
				out = '{' + Object.keys(v).sort().map(function (k) {
					return JSON.stringify(k) + ':' + walk(v[k]);
				}).join(',') + '}';
			}
			seen.pop();
			return out;
		}
		return walk(value);
	}
	/* Deep-clone JSON-shaped data with cycles replaced, so */
	function safeValue(value) {
		var seen = [];
		function walk(v) {
			if (v === null || typeof v !== 'object') {
				if (typeof v === 'number' && !isFinite(v)) return null;
				if (typeof v === 'bigint') return String(v);
				if (typeof v === 'function' || typeof v === 'symbol' ||
					typeof v === 'undefined') return null;
				return v;
			}
			if (seen.indexOf(v) !== -1) return '[Circular]';
			seen.push(v);
			var out;
			if (Array.isArray(v)) {
				out = v.map(walk);
			} else if (ArrayBuffer.isView(v)) {
				out = Array.from(v);
			} else {
				out = {};
				Object.keys(v).forEach(function (k) {
					Object.defineProperty(out, k, {
						value: walk(v[k]), enumerable: true,
						writable: true, configurable: true,
					});
				});
			}
			seen.pop();
			return out;
		}
		return walk(value);
	}
	function hashString(text) { /* cyrb53, seals traces vs drift */
		var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
		var s = String(text == null ? '' : text);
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
	/* Byte-exact hash over target names + Float32 bit patterns. */
	function hashTargets(targets) {
		var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
		function mix(x) {
			h1 = Math.imul(h1 ^ x, 2654435761);
			h2 = Math.imul(h2 ^ x, 1597334677);
		}
		var dv = typeof DataView !== 'undefined'
			? new DataView(new ArrayBuffer(8)) : null;
		(targets || []).forEach(function (t) {
			var name = String(t.name || '');
			for (var i = 0; i < name.length; i++) mix(name.charCodeAt(i));
			var data = t.data;
			mix(data.length);
			if (data instanceof Float32Array) {
				var u32 = new Uint32Array(data.buffer, data.byteOffset,
					data.length);
				for (var j = 0; j < u32.length; j++) mix(u32[j] | 0);
			} else {
				/* Plain arrays: exact double bit patterns, so a */
				for (var j2 = 0; j2 < data.length; j2++) {
					if (dv) {
						dv.setFloat64(0, Number(data[j2]));
						mix(dv.getInt32(0));
						mix(dv.getInt32(4));
					} else mix(Number(data[j2]) | 0);
				}
			}
		});
		h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
			Math.imul(h2 ^ (h2 >>> 13), 3266489909);
		h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
			Math.imul(h1 ^ (h1 >>> 13), 3266489909);
		return (h2 >>> 0).toString(16).padStart(8, '0') +
			(h1 >>> 0).toString(16).padStart(8, '0');
	}
	function f32ToB64(arr) {
		var f = arr instanceof Float32Array ? arr
			: Float32Array.from(arr || []);
		var bytes = new Uint8Array(f.buffer, f.byteOffset, f.byteLength);
		var bin = '', CHUNK = 0x8000;
		for (var i = 0; i < bytes.length; i += CHUNK) {
			bin += String.fromCharCode.apply(null,
				bytes.subarray(i, Math.min(i + CHUNK, bytes.length)));
		}
		if (typeof btoa === 'function') return btoa(bin);
		return Buffer.from(bin, 'binary').toString('base64');
	}
	function b64ToF32(text, expectedLength) {
		var bin;
		if (typeof atob === 'function') bin = atob(String(text));
		else bin = Buffer.from(String(text), 'base64').toString('binary');
		if (bin.length % 4 !== 0) throw new Error('array byte length');
		var bytes = new Uint8Array(bin.length);
		for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
		var out = new Float32Array(bytes.buffer);
		if (expectedLength != null && out.length !== expectedLength) {
			throw new Error('array dimension mismatch');
		}
		for (var j = 0; j < out.length; j++) {
			if (!isFinite(out[j])) throw new Error('non-finite value');
		}
		return Float32Array.from(out);
	}
	function utf8Bytes(text) {
		text = String(text == null ? '' : text);
		if (typeof TextEncoder !== 'undefined') {
			return new TextEncoder().encode(text).length;
		}
		return unescape(encodeURIComponent(text)).length;
	}
	function nowMs() {
		return (typeof performance !== 'undefined' && performance.now)
			? performance.now() : Date.now();
	}
	function normOf(arr) {
		var s = 0;
		for (var i = 0; i < arr.length; i++) s += arr[i] * arr[i];
		return Math.sqrt(s);
	}

	/* ---------------- targets ---------------- */
	/* A target: {name, kind, layer, expert, rows, cols, data, */
	function normalizeTargets(list) {
		if (!Array.isArray(list) || !list.length) {
			throw new Error('weight targets: non-empty array required');
		}
		var seen = Object.create(null);
		return list.map(function (t, idx) {
			if (!t || typeof t !== 'object') {
				throw new Error('weight target ' + idx + ' not an object');
			}
			var raw = t.data || t.weights || t.array;
			/* String data is not a weight array: it has a */
			if (!raw || typeof raw === 'string' ||
				(!Array.isArray(raw) && !ArrayBuffer.isView(raw)) ||
				!raw.length) {
				throw new Error('weight target ' + idx + ' has no data');
			}
			var name = String(t.name || ('target-' + idx));
			if (seen[name]) throw new Error('duplicate target ' + name);
			seen[name] = true;
			for (var i = 0; i < raw.length; i++) {
				if (typeof raw[i] !== 'number' || !isFinite(raw[i])) {
					throw new Error('target ' + name + ' non-finite at ' + i);
				}
			}
			var rows = t.rows | 0, cols = t.cols | 0;
			if (!(rows > 0 && cols > 0 && rows * cols === raw.length)) {
				rows = 1; cols = raw.length;
			}
			return {
				name: name,
				kind: String(t.kind || 'vector'),
				layer: t.layer == null ? null : t.layer,
				expert: t.expert == null ? null : t.expert,
				branch: t.branch == null
					? (t.layer == null ? null : String(t.layer))
					: String(t.branch),
				role: t.role == null ? null : String(t.role),
				/* [lo, hi] value clamp (gate/scalar/gain safety */
				clamp: Array.isArray(t.clamp) && t.clamp.length === 2 &&
					typeof t.clamp[0] === 'number' &&
					typeof t.clamp[1] === 'number' &&
					isFinite(t.clamp[0]) && isFinite(t.clamp[1])
					? [Math.min(t.clamp[0], t.clamp[1]),
						Math.max(t.clamp[0], t.clamp[1])] : null,
				rows: rows, cols: cols,
				data: raw,
				activations: t.activations || null,
				gradients: t.gradients || null,
				/* Scalar-holder sync (branch gains, SuLoRA alpha): */
				onWrite: typeof t.onWrite === 'function'
					? t.onWrite : null,
				/* External scalar holders (branch gains): exact */
				_captureExternal: typeof t._captureExternal ===
					'function' ? t._captureExternal : null,
				_restoreExternal: typeof t._restoreExternal ===
					'function' ? t._restoreExternal : null,
				_isF32: raw instanceof Float32Array,
			};
		});
	}
	function targetFloat32(t) {
		return t._isF32 ? t.data : Float32Array.from(t.data);
	}
	function writeTarget(t, f32) {
		if (t._isF32) t.data.set(f32);
		else for (var i = 0; i < f32.length; i++) t.data[i] = f32[i];
		if (t.onWrite) t.onWrite(targetFloat32(t));
	}
	function snapshotTargets(targets) {
		return targets.map(function (t) {
			return {
				name: t.name, kind: t.kind, layer: t.layer,
				expert: t.expert, branch: t.branch, role: t.role,
				rows: t.rows, cols: t.cols,
				data: Float32Array.from(targetFloat32(t)),
				/* Original type/values: plain-array targets */
				_isF32: !!t._isF32,
				rawData: t._isF32 ? null : Array.from(t.data),
				external: t._captureExternal
					? t._captureExternal() : undefined,
			};
		});
	}
	function restoreSnapshot(targets, snap) {
		/* Match by name when the snapshot carries names. */
		var byName = Object.create(null);
		(snap || []).forEach(function (entry) {
			if (entry && entry.name != null &&
				!(entry.name in byName)) byName[entry.name] = entry;
		});
		targets.forEach(function (t, i) {
			var entry = byName[t.name] || snap[i];
			if (!entry) return;
			if (!t._isF32 && entry.rawData) {
				for (var j = 0; j < entry.rawData.length; j++) {
					t.data[j] = entry.rawData[j];
				}
				if (t.onWrite) t.onWrite(targetFloat32(t));
			} else {
				writeTarget(t, entry.data);
			}
			if (t._restoreExternal && entry.external !== undefined) {
				t._restoreExternal(entry.external);
			}
		});
	}
	function liveHash(targets) {
		return hashTargets(targets.map(function (t) {
			return { name: t.name, data: t.data };
		}));
	}
	function snapshotHashOf(targets) {
		return liveHash(targets);
	}
	function rollbackExact(targets, snap) {
		var byName = Object.create(null);
		(snap || []).forEach(function (entry) {
			if (entry && entry.name != null &&
				!(entry.name in byName)) byName[entry.name] = entry;
		});
		return targets.every(function (t, i) {
			var entry = byName[t.name] || snap[i];
			if (!entry) return false;
			if (!t._isF32 && entry.rawData) {
				if (t.data.length !== entry.rawData.length) return false;
				for (var j = 0; j < entry.rawData.length; j++) {
					if (!Object.is(t.data[j], entry.rawData[j])) {
						return false;
					}
				}
				return true;
			}
			var cur = targetFloat32(t);
			if (cur.length !== entry.data.length) return false;
			var a = new Uint32Array(cur.buffer, cur.byteOffset,
				cur.length);
			var b = new Uint32Array(entry.data.buffer,
				entry.data.byteOffset, entry.data.length);
			for (var k = 0; k < a.length; k++) {
				if (a[k] !== b[k]) return false;
			}
			return true;
		});
	}
	/* Host helpers: pull editable arrays out of the reasoning */
	function targetsFromReasoningCore(core) {
		if (!core || !core.readout) return [];
		core.readout.ensureResidual();
		var r = core.readout;
		return [
			{ name: 'reasoning-residual-U', kind: 'reasoning-residual',
				rows: r.rows, cols: r.rank, data: r.resU },
			{ name: 'reasoning-residual-V', kind: 'reasoning-residual',
				rows: r.rank, cols: r.cols, data: r.resV },
		];
	}
	/* ---------- Chimera Memory Layer weight programming ---------- */
	/* Every editable parameter of the core Chimera layer, by */
	var CHIMERA_MEMORY_BRANCHES = ['liv', 'stateMatrix',
		'gatedDelta', 'rosa', 'sulora', 'ttt', 'jepa', 'titans',
		'gate'];
	function chimeraDim(chimera) {
		if (chimera && chimera.gateW && chimera.gateW.length) {
			return Math.round(chimera.gateW.length /
				(CHIMERA_MEMORY_BRANCHES.length - 1));
		}
		return 32;
	}
	/* [branch, param, rows, cols, role, clamp?] — rows/cols in */
	function chimeraParamSpec(chimera) {
		var D = chimeraDim(chimera);
		var su = chimera && chimera.branches &&
			chimera.branches.sulora;
		var rank = su && su.rank ? su.rank : 4;
		var experts = su && su.expertCount ? su.expertCount : 8;
		var GAIN = [0.1, 24], GATEB = [-4, 4];
		function m(branch, param, rows, cols, role, clamp) {
			return { branch: branch, param: param, rows: rows,
				cols: cols, role: role, clamp: clamp || null };
		}
		return [
			m('liv', 'inW', D, D, 'matrix'),
			m('liv', 'recW', D, D, 'matrix'),
			m('liv', 'tauInW', D, D, 'gate'),
			m('liv', 'tauRecW', D, D, 'gate'),
			m('liv', 'bias', 1, D, 'bias'),
			m('liv', 'tauBias', 1, D, 'gate'),
			m('liv', 'gain', 1, 1, 'gain', GAIN),
			m('stateMatrix', 'keyW', D, D, 'matrix'),
			m('stateMatrix', 'valueW', D, D, 'matrix'),
			m('stateMatrix', 'queryW', D, D, 'matrix'),
			m('stateMatrix', 'rowW', D, D, 'gate'),
			m('stateMatrix', 'colW', D, D, 'gate'),
			m('stateMatrix', 'writeW', 1, D, 'gate'),
			m('stateMatrix', 'readoutW', D, D, 'matrix'),
			m('stateMatrix', 'skipW', D, D, 'matrix'),
			m('stateMatrix', 'rowBias', 1, D, 'gate'),
			m('stateMatrix', 'colBias', 1, D, 'gate'),
			m('stateMatrix', 'readoutBias', 1, D, 'bias'),
			m('stateMatrix', 'initialState', D, D, 'initial-state'),
			m('stateMatrix', 'writeBias', 1, 1, 'scalar', GATEB),
			m('stateMatrix', 'gain', 1, 1, 'gain', GAIN),
			m('gatedDelta', 'queryW', D, D, 'matrix'),
			m('gatedDelta', 'keyW', D, D, 'matrix'),
			m('gatedDelta', 'valueW', D, D, 'matrix'),
			m('gatedDelta', 'gateW', 2, D, 'gate'),
			m('gatedDelta', 'gateBias', 1, 2, 'gate', GATEB),
			m('gatedDelta', 'readoutW', D, D, 'matrix'),
			m('gatedDelta', 'readoutBias', 1, D, 'bias'),
			m('gatedDelta', 'gain', 1, 1, 'gain', GAIN),
			m('rosa', 'codes', 256, D, 'codes'),
			m('rosa', 'gain', 1, 1, 'gain', GAIN),
			m('sulora', 'basis', rank, D, 'basis'),
			m('sulora', 'router', experts, D, 'router'),
			m('sulora', 'subspaces', experts, D, 'subspace'),
			m('sulora', 'alpha', 1, 1, 'scalar', [1, 64]),
			m('sulora', 'gain', 1, 1, 'gain', GAIN),
			m('ttt', 'projK', D, D, 'matrix'),
			m('ttt', 'projQ', D, D, 'matrix'),
			m('ttt', 'projV', D, D, 'matrix'),
			m('ttt', 'w0', D, D, 'initial-state'),
			m('ttt', 'eta', 1, 1, 'scalar', [0.05, 0.9]),
			m('ttt', 'gain', 1, 1, 'gain', GAIN),
			m('jepa', 'contextW', D, D, 'encoder'),
			m('jepa', 'predW', D, D, 'predictor'),
			m('jepa', 'targetW', D, D, 'ema-target'),
			m('jepa', 'gain', 1, 1, 'gain', GAIN),
			m('titans', 'w1', 64, D, 'matrix'),
			m('titans', 'w2', D, 64, 'matrix'),
			m('titans', 'b1', 1, 64, 'bias'),
			m('titans', 'b2', 1, D, 'bias'),
			m('titans', 'persistent', 4, D, 'persistent'),
			m('titans', 'gain', 1, 1, 'gain', GAIN),
			m('gate', 'gateW', CHIMERA_MEMORY_BRANCHES.length - 1,
				D, 'gate'),
			m('gate', 'gateBias', 1,
				CHIMERA_MEMORY_BRANCHES.length - 1, 'gate', GATEB),
		];
	}
	var CHIMERA_EXCLUDED = {
		liv: [['state', 'live liquid state'],
			['scalars', 'step/error counters']],
		stateMatrix: [['state',
			'live memory matrix (reset from editable initialState)'],
			['scalars[0,1,3]', 'counters (scalars[2]=writeBias is a target)']],
		gatedDelta: [['state', 'live delta-rule memory matrix'],
			['scalars', 'counters']],
		rosa: [['counts', 'accumulated next-bit statistics (memory content)'],
			['history', 'sign-bit suffix state'],
			['prevPatterns', 'last pattern state'],
			['scalars', 'counters']],
		sulora: [['scalars', 'counters'],
			['rank/expertCount', 'structural constants']],
		ttt: [['w', 'fast weights (live test-time memory; reset from editable w0)'],
			['scalars[0,1,3]', 'counters (scalars[2]=eta is a target)']],
		jepa: [['prev', 'previous latent'],
			['scalars', 'energy/SIGReg statistics + hasPrev flag']],
		titans: [['momentum/momentumB', 'optimizer state'],
			['surpriseEma/lastSurprise/updates/skipped',
				'statistics/counters'],
			['eta/theta/alpha + surprise threshold',
				'code constants in TitansMemory.write, not stored parameters']],
		gate: [['lastWeights/lastBranchOutputs/lastOutput',
			'ChimeraState trace of the last step']],
		rma: [['(whole branch)',
			'no RMA branch in the plugin ChimeraLayer; RMA is KeimKern-only, nothing to edit']],
	};
	/* Live array (or subarray view) for a spec entry, or null */
	function chimeraArrayFor(chimera, branch, param) {
		if (!chimera) return null;
		if (param === 'gain' || param === 'alpha') return null;
		if (branch === 'titans') return chimera.titans[param];
		if (branch === 'gate') return chimera[param];
		var b = chimera.branches && chimera.branches[branch];
		if (!b) return null;
		if (param === 'writeBias') return b.scalars.subarray(2, 3);
		if (param === 'eta') return b.scalars.subarray(2, 3);
		return b[param];
	}
	function chimeraScalarValue(chimera, branch, param) {
		if (param === 'gain') return chimera.branchGains[branch];
		if (param === 'alpha') return chimera.branches.sulora.alpha;
		return null;
	}
	function setChimeraScalar(chimera, branch, param, value) {
		if (param === 'gain') chimera.branchGains[branch] = value;
		else if (param === 'alpha') {
			chimera.branches.sulora.alpha = value;
		}
	}
	/* Activation-guided importance inputs: per-column RMS of a */
	function chimeraActivations(spec, data, probeVectors) {
		var act = new Float32Array(data.length).fill(1);
		if (probeVectors && probeVectors.length && spec.cols > 1) {
			var rms = new Float32Array(spec.cols);
			probeVectors.forEach(function (v) {
				for (var c = 0; c < spec.cols; c++) {
					var x = v[c % v.length] || 0;
					rms[c] += x * x / probeVectors.length;
				}
			});
			for (var c2 = 0; c2 < spec.cols; c2++) {
				rms[c2] = Math.sqrt(rms[c2]);
			}
			for (var i = 0; i < data.length; i++) {
				act[i] = rms[i % spec.cols];
			}
		}
		return act;
	}
	function targetsFromChimera(chimera, options) {
		var o = options || {};
		if (!chimera || !chimera.branches || !chimera.titans) {
			throw new Error('targetsFromChimera: ChimeraLayer required');
		}
		var only = o.branches || null;
		var out = [];
		chimeraParamSpec(chimera).forEach(function (spec) {
			if (only && only.indexOf(spec.branch) === -1) return;
			var name = 'chimera.' + spec.branch + '.' + spec.param;
			var arr = chimeraArrayFor(chimera, spec.branch,
				spec.param);
			var target;
			if (arr) {
				if (arr.length !== spec.rows * spec.cols) {
					throw new Error('chimera param dimension: ' +
						name);
				}
				target = { name: name, kind: 'chimera-' +
					spec.branch, branch: spec.branch,
					role: spec.role, layer: spec.branch,
					rows: spec.rows, cols: spec.cols, data: arr,
					clamp: spec.clamp };
			} else {
				var holder = new Float32Array([
					chimeraScalarValue(chimera, spec.branch,
						spec.param)]);
				target = { name: name, kind: 'chimera-' +
					spec.branch, branch: spec.branch,
					role: spec.role, layer: spec.branch,
					rows: 1, cols: 1, data: holder,
					clamp: spec.clamp,
					onWrite: function (f32) {
						setChimeraScalar(chimera, spec.branch,
							spec.param, f32[0]);
					},
					_captureExternal: function () {
						return chimeraScalarValue(chimera,
							spec.branch, spec.param);
					},
					_restoreExternal: function (v) {
						setChimeraScalar(chimera, spec.branch,
							spec.param, v);
					} };
			}
			target.activations = chimeraActivations(spec,
				target.data, o.probeVectors);
			target.gradients = Float32Array.from(target.data);
			out.push(target);
		});
		return out;
	}
	function chimeraBranchInventory(chimera) {
		var spec = chimeraParamSpec(chimera || null);
		var branches = Object.create(null);
		CHIMERA_MEMORY_BRANCHES.concat(['rma']).forEach(
			function (branch) {
				var params = spec.filter(function (sp) {
					return sp.branch === branch;
				}).map(function (sp) {
					return { name: 'chimera.' + branch + '.' +
						sp.param, param: sp.param, role: sp.role,
						rows: sp.rows, cols: sp.cols,
						length: sp.rows * sp.cols,
						clamp: sp.clamp };
				});
				branches[branch] = {
					present: branch !== 'rma' && !!chimera,
					parameters: params,
					totalParameters: params.reduce(function (a, p) {
						return a + p.length;
					}, 0),
					excluded: (CHIMERA_EXCLUDED[branch] || []).map(
						function (e) {
							return { name: e[0], reason: e[1] };
						}),
				};
			});
		return { dim: chimeraDim(chimera),
			branches: branches,
			totalParameters: Object.keys(branches).reduce(
				function (a, k) {
					return a + branches[k].totalParameters;
				}, 0) };
	}
	/* One explicit per-branch edit operator application. Pure */
	function applyChimeraBranchEdit(input, branch, operator,
		options) {
		var o = options || {};
		var rawTargets = Array.isArray(input) ? input
			: targetsFromChimera(input, { branches: [branch],
				probeVectors: o.probeVectors });
		var targets = normalizeTargets(rawTargets).filter(
			function (t) { return t.branch === branch; });
		if (!targets.length) {
			throw new Error('no editable targets for branch ' +
				branch);
		}
		var rng = o.rng || mulberry32(o.seed == null ? 11 : o.seed);
		var settings = normalizeSettings(o.settings || {});
		var budget = o.budget != null ? Number(o.budget)
			: settings.branchBudgets[branch] != null
				? settings.branchBudgets[branch]
				: settings.branchBudget;
		/* NaN/negative budget is rejected, never treated as */
		if (!isFinite(budget) || budget < 0) {
			throw new Error('branch budget must be finite and >= 0');
		}
		['factor', 'temperature', 'shift', 'blend', 'scale',
			'sigma', 'coefficient', 'fraction'].forEach(function (k) {
			if (o[k] != null && !isFinite(Number(o[k]))) {
				throw new Error('branch edit ' + k + ' must be finite');
			}
		});
		if (o.rank != null &&
			(!Number.isInteger(Number(o.rank)) || Number(o.rank) < 1)) {
			throw new Error('branch edit rank must be a positive integer');
		}
		var deltas = targets.map(function (t) {
			var data = targetFloat32(t);
			var delta = new Float32Array(data.length);
			var i;
			if (operator === 'scale') {
				var factor = o.factor != null ? Number(o.factor)
					: 1 + (rng() - 0.5) * 0.6;
				for (i = 0; i < data.length; i++) {
					delta[i] = (factor - 1) * data[i];
				}
			} else if (operator === 'low-rank') {
				if (t.rows > 1 && t.cols > 1) {
					var lr = makeLowRankDelta(t.rows, t.cols,
						o.rank || 1, rng,
						o.scale == null ? 0.02 : o.scale);
					delta.set(lr.delta);
				}
			} else if (operator === 'gate') {
				if (['gate', 'router', 'gain', 'scalar', 'bias']
					.indexOf(t.role) !== -1) {
					var temp = o.temperature != null
						? Number(o.temperature) : 0.8 + rng() * 0.5;
					var shift = o.shift != null ? Number(o.shift)
						: (rng() - 0.5) * 0.2;
					for (i = 0; i < data.length; i++) {
						delta[i] = data[i] / temp - data[i] + shift;
					}
				}
			} else if (operator === 'ternary') {
				var q = tuneTernaryThreshold(data);
				var blend = o.blend == null ? 0.5 : o.blend;
				for (i = 0; i < data.length; i++) {
					delta[i] = blend * (q.dequantized[i] - data[i]);
				}
			} else if (operator === 'prune') {
				var p = pruneWeights(data,
					{ fraction: o.fraction == null ? 0.1
						: o.fraction,
						importance: importanceScores(t) });
				for (i = 0; i < data.length; i++) {
					delta[i] = p.pruned[i] - data[i];
				}
			} else if (operator === 'task-vector') {
				var vec = o.vectors && (o.vectors[t.name] ||
					o.vectors[t.param]);
				if (vec) {
					if (vec.length !== data.length) {
						throw new Error('task vector length: ' +
							t.name);
					}
					var combo = taskVectorArithmetic(null, [vec],
						[o.coefficient == null ? 1
							: o.coefficient], 'add');
					delta.set(combo);
				}
			} else if (operator === 'sulora' && branch === 'sulora') {
				if (t.role === 'router' || t.role === 'subspace') {
					var routerT = targets.filter(function (x) {
						return x.role === 'router';
					})[0];
					var subT = targets.filter(function (x) {
						return x.role === 'subspace';
					})[0];
					var edit = suloraEdit(targetFloat32(routerT),
						targetFloat32(subT),
						{ experts: routerT.rows,
							temperature: o.temperature || 0.9,
							subspaceScale: o.scale || 0.02,
							dim: routerT.cols, rng: rng });
					var src = t.role === 'router' ? edit.router
						: edit.subspaces;
					for (i = 0; i < data.length; i++) {
						delta[i] = src[i] - data[i];
					}
				}
			} else if (operator === 'gaussian') {
				var imp = importanceScores(t);
				var sigma = o.sigma == null ? 0.01 : o.sigma;
				for (i = 0; i < data.length; i++) {
					delta[i] = gaussian(rng) * sigma *
						(0.5 + imp[i]);
				}
			} else {
				throw new Error('unknown branch operator ' +
					operator);
			}
			if (t.clamp) {
				for (i = 0; i < data.length; i++) {
					var v = Math.min(t.clamp[1],
						Math.max(t.clamp[0], data[i] + delta[i]));
					delta[i] = v - data[i];
				}
			}
			return { target: t, name: t.name,
				param: t.name.split('.').pop(), role: t.role,
				delta: delta };
		});
		deltas.forEach(function (d) {
			for (var fi = 0; fi < d.delta.length; fi++) {
				if (!isFinite(d.delta[fi])) {
					throw new Error('branch edit produced a ' +
						'non-finite delta for ' + d.name);
				}
			}
		});
		/* Explicit per-branch coordinate cap: only the */
		var coordCap = o.maxCoordinatesPerBranch != null
			? o.maxCoordinatesPerBranch
			: (o.settings &&
				o.settings.maxCoordinatesPerBranch != null
				? o.settings.maxCoordinatesPerBranch : null);
		if (coordCap != null) {
			if (!isFinite(Number(coordCap)) || Number(coordCap) < 0) {
				throw new Error(
					'maxCoordinatesPerBranch must be finite and >= 0');
			}
			coordCap = Math.floor(Number(coordCap));
			var ranked = [];
			deltas.forEach(function (d, di) {
				var imp = importanceScores(d.target);
				for (var ci = 0; ci < d.delta.length; ci++) {
					if (d.delta[ci] !== 0) {
						ranked.push({ di: di, idx: ci,
							imp: imp[ci] || 0 });
					}
				}
			});
			ranked.sort(function (a, b) {
				return (b.imp - a.imp) || (a.di - b.di) ||
					(a.idx - b.idx);
			});
			var keep = Object.create(null);
			ranked.slice(0, coordCap).forEach(function (r) {
				keep[r.di + ':' + r.idx] = true;
			});
			deltas.forEach(function (d, di) {
				for (var zi = 0; zi < d.delta.length; zi++) {
					if (!keep[di + ':' + zi]) d.delta[zi] = 0;
				}
			});
		}
		var normSq = 0;
		deltas.forEach(function (d) {
			d.delta.forEach(function (v) { normSq += v * v; });
		});
		var norm = Math.sqrt(normSq), projected = false;
		if (budget >= 0 && norm > budget && norm > 0) {
			var s = budget / norm;
			deltas.forEach(function (d) {
				for (var i = 0; i < d.delta.length; i++) {
					d.delta[i] *= s;
				}
			});
			norm = budget; projected = true;
		}
		deltas.forEach(function (d) {
			d.deltaNorm = normOf(d.delta);
			if (o.apply) {
				var cur = Float32Array.from(
					targetFloat32(d.target));
				for (var i = 0; i < cur.length; i++) {
					cur[i] += d.delta[i];
				}
				writeTarget(d.target, cur);
			}
			delete d.target;
		});
		return { branch: branch, operator: operator,
			budget: budget, branchDeltaNorm: norm,
			projected: projected, applied: !!o.apply,
			deltas: deltas };
	}
	/* Seeded verified memory fixtures. Objective and canary */
	var FIXTURE_SYLLABLES = ['ka', 'ren', 'sol', 'mi', 'ta', 'vor',
		'zel', 'an', 'bri', 'os', 'quen', 'dal', 'fi', 'gor',
		'hal', 'is', 'jor', 'kel', 'lu', 'mar', 'ni', 'or',
		'pel', 'rin', 'sa', 'tor', 'ul', 'ven', 'wil', 'ya'];
	function makeChimeraMemoryFixtures(seed, options) {
		var o = options || {};
		var rng = mulberry32((seed == null ? DEFAULTS.seed
			: seed) >>> 0);
		var exclude = o.exclude || {};
		var used = Object.create(null);
		function entity() {
			for (var tries = 0; tries < 200; tries++) {
				var e = FIXTURE_SYLLABLES[Math.floor(rng() *
					FIXTURE_SYLLABLES.length)] +
					FIXTURE_SYLLABLES[Math.floor(rng() *
						FIXTURE_SYLLABLES.length)] + '-' +
					Math.floor(rng() * 900 + 100);
				if (!used[e] && !exclude[e]) {
					used[e] = true; return e;
				}
			}
			throw new Error('fixture entity space exhausted');
		}
		var pairCount = clampInt(o.pairs, 2, 32, 6);
		var pairs = [], i;
		for (i = 0; i < pairCount; i++) {
			pairs.push({ cue: 'memory cue ' + entity() + ' ' +
				entity(), value: 'memory value ' + entity() +
				' ' + entity() });
		}
		var distractors = [];
		var distractorCount = clampInt(o.distractors, 0, 64, 8);
		for (i = 0; i < distractorCount; i++) {
			distractors.push('distractor topic ' + entity() +
				' ' + entity() + ' unrelated');
		}
		var chains = [];
		var chainCount = clampInt(o.chains, 0, 8, 2);
		for (i = 0; i < chainCount; i++) {
			chains.push({ a: 'hop start ' + entity(),
				b: 'hop middle ' + entity(),
				c: 'hop final ' + entity() });
		}
		return { seed: seed, pairs: pairs,
			distractors: distractors, chains: chains,
			contradiction: { cue: pairs[0].cue,
				oldValue: pairs[0].value,
				newValue: 'memory value ' + entity() + ' ' +
					entity() },
			texts: used };
	}
	function cosineOf(a, b) {
		var d = 0, na = 0, nb = 0;
		for (var i = 0; i < a.length; i++) {
			d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i];
		}
		return d / Math.max(Math.sqrt(na * nb), 1e-12);
	}
	function mseOf(a, b) {
		var s = 0;
		for (var i = 0; i < a.length; i++) {
			var d = a[i] - b[i]; s += d * d;
		}
		return s / a.length;
	}
	var CHIMERA_OBJECTIVE_WEIGHTS = { recall: 1, delayed: 0.7,
		hop: 0.7, exact: 0.35, delayedExact: 0.35,
		contradiction: 0.5, contradictionExact: 0.2,
		hopExact: 0.3, trace: 0.1 };
	function chimeraObjectiveScore(c, weights) {
		var w = Object.assign({}, CHIMERA_OBJECTIVE_WEIGHTS,
			weights || {});
		return -(w.recall * c.recallMse + w.delayed * c.delayedMse +
			w.hop * c.hopMse) + w.exact * c.recallExact +
			w.delayedExact * c.delayedExact +
			w.contradiction * Math.max(-0.2,
				Math.min(0.2, c.contradictionMargin)) +
			w.contradictionExact * c.contradictionExact +
			w.hopExact * c.hopExact + w.trace * c.traceFidelity;
	}
	/* Memory objective over a scratch clone of the live layer: */
	function makeChimeraMemoryEvaluator(chimera, options) {
		var o = options || {};
		var core = o.core || global.StanPressAI;
		if (!core || !core.ChimeraLayer || !core.bundle) {
			throw new Error('chimera memory evaluator needs the ' +
				'core engine (StanPressAI.ChimeraLayer/bundle) ' +
				'loaded first');
		}
		var bundle = o.bundle || core.bundle;
		var seed = o.seed == null ? DEFAULTS.seed : o.seed;
		var fixtures = o.fixtures ||
			makeChimeraMemoryFixtures(seed, o.fixtureOptions);
		var canaryFixtures = o.canaryFixtures ||
			makeChimeraMemoryFixtures(seed ^ 0x5eed1234,
				Object.assign({}, o.canaryFixtureOptions || {
					pairs: 4, distractors: 5, chains: 1 },
					{ exclude: fixtures.texts }));
		var writes = clampInt(o.writes, 1, 8, 2);
		var scratch = o.chimeraFactory ? o.chimeraFactory()
			: new core.ChimeraLayer({ mode: chimera.mode,
				jepaEnabled: chimera.jepaEnabled });
		var basePack = chimera.serializePack();
		var baseGains = Object.assign({}, chimera.branchGains);
		var baseAlpha = chimera.branches.sulora.alpha;
		function prep(fx) {
			return {
				pairs: fx.pairs.map(function (p) {
					return { cue: bundle(p.cue),
						value: bundle(p.value) };
				}),
				distractors: fx.distractors.map(bundle),
				chains: fx.chains.map(function (ch) {
					return { a: bundle(ch.a), b: bundle(ch.b),
						c: bundle(ch.c) };
				}),
				contra: { cue: bundle(fx.contradiction.cue),
					oldValue: bundle(fx.contradiction.oldValue),
					newValue: bundle(
						fx.contradiction.newValue) },
			};
		}
		var heldPrep = prep(fixtures), canaryPrep = prep(canaryFixtures);
		function restore(view) {
			scratch.loadPack(basePack);
			scratch.branchGains = Object.assign({}, baseGains);
			scratch.branches.sulora.alpha = baseAlpha;
			(view || []).forEach(function (t) {
				var parts = String(t.name).split('.');
				if (parts[0] !== 'chimera' || parts.length !== 3) {
					return;
				}
				if (parts[2] === 'gain' || parts[2] === 'alpha') {
					setChimeraScalar(scratch, parts[1], parts[2],
						t.data[0]);
					return;
				}
				var arr = chimeraArrayFor(scratch, parts[1],
					parts[2]);
				if (arr && arr.length === t.data.length) {
					arr.set(t.data);
				}
			});
			scratch.resetState();
			scratch.lastWeights = null;
			scratch.lastBranchOutputs = null;
			scratch.lastOutput = null;
		}
		function recall(prepped) {
			var mse = 0, exact = 0, trace = null;
			prepped.pairs.forEach(function (p, pi) {
				var r = scratch.step(p.cue);
				mse += mseOf(r.output, p.value);
				var best = -Infinity, bestIdx = -1;
				prepped.pairs.forEach(function (q, qi) {
					var c = cosineOf(r.output, q.value);
					if (c > best) { best = c; bestIdx = qi; }
				});
				if (bestIdx === pi) exact++;
				if (!trace) trace = r;
			});
			return { mse: mse / prepped.pairs.length,
				exact: exact / prepped.pairs.length, trace: trace };
		}
		function runSet(prepped, view) {
			restore(view);
			var rep, i;
			for (rep = 0; rep < writes; rep++) {
				prepped.pairs.forEach(function (p) {
					scratch.trainVerified(p.cue, p.value);
				});
			}
			var first = recall(prepped);
			prepped.distractors.forEach(function (d) {
				scratch.step(d);
			});
			var delayed = recall(prepped);
			/* Contradiction: rewrite pair 0, memory must move */
			for (rep = 0; rep < writes; rep++) {
				scratch.trainVerified(prepped.contra.cue,
					prepped.contra.newValue);
			}
			var contraOut = scratch.step(prepped.contra.cue).output;
			var margin = mseOf(contraOut, prepped.contra.oldValue) -
				mseOf(contraOut, prepped.contra.newValue);
			/* Multi-hop on a fresh restore: A->B, B->C, query A */
			restore(view);
			for (rep = 0; rep < writes; rep++) {
				prepped.chains.forEach(function (ch) {
					scratch.trainVerified(ch.a, ch.b);
					scratch.trainVerified(ch.b, ch.c);
				});
			}
			var hopMse = 0, hopExact = 0;
			prepped.chains.forEach(function (ch) {
				var o1 = scratch.step(ch.a).output;
				var o2 = scratch.step(o1).output;
				hopMse += mseOf(o2, ch.c);
				var cands = [ch.b, ch.c,
					prepped.pairs[0].value];
				var best = -Infinity, bestIdx = -1;
				cands.forEach(function (cand, ci) {
					var c = cosineOf(o2, cand);
					if (c > best) { best = c; bestIdx = ci; }
				});
				if (bestIdx === 1) hopExact++;
			});
			/* ChimeraState trace fidelity from the recall step: */
			var tr = first.trace, sumW = 0, nonFinite = 0;
			Object.keys(tr.weights).forEach(function (k) {
				sumW += tr.weights[k];
				if (!isFinite(tr.branchNorms[k])) nonFinite++;
			});
			var outNorm = normOf(tr.output);
			var fidelity = Math.max(0, Math.min(1,
				1 - 10 * Math.abs(sumW - 1) - 0.25 * nonFinite -
				(outNorm > 4 || outNorm < 0.01 ? 0.25 : 0)));
			var topBranch = null, topW = -1;
			Object.keys(tr.weights).forEach(function (k) {
				if (tr.weights[k] > topW) {
					topW = tr.weights[k]; topBranch = k;
				}
			});
			return {
				recallMse: first.mse, recallExact: first.exact,
				delayedMse: delayed.mse,
				delayedExact: delayed.exact,
				contradictionMargin: margin,
				contradictionExact: cosineOf(contraOut,
					prepped.contra.newValue) >
					cosineOf(contraOut,
						prepped.contra.oldValue) ? 1 : 0,
				hopMse: prepped.chains.length
					? hopMse / prepped.chains.length : 0,
				hopExact: prepped.chains.length
					? hopExact / prepped.chains.length : 0,
				traceFidelity: fidelity,
				traceTopBranch: topBranch,
				pairs: prepped.pairs.length,
				chains: prepped.chains.length,
			};
		}
		var evaluator = function (view) {
			var components = runSet(heldPrep, view);
			var canaryComponents = runSet(canaryPrep, view);
			return {
				score: chimeraObjectiveScore(components, o.weights),
				canary: chimeraObjectiveScore(canaryComponents,
					o.weights),
				components: components,
				canaryComponents: canaryComponents,
				heldOutTasks: fixtures.pairs.length +
					fixtures.chains.length + 1,
				canaryTasks: canaryFixtures.pairs.length +
					canaryFixtures.chains.length + 1,
				source: 'chimera-memory-fixtures',
			};
		};
		evaluator.source = 'chimera-memory-fixtures';
		evaluator.fixtures = fixtures;
		evaluator.canaryFixtures = canaryFixtures;
		evaluator.runSet = function (view, canary) {
			return runSet(canary ? canaryPrep : heldPrep, view);
		};
		return evaluator;
	}
	function chimeraSessionWiring(chimera, options) {
		var o = options || {};
		var settings = normalizeSettings(Object.assign({},
			settingsFromGlobalConfig(o.config), o.settings || {}));
		if (!settings.chimeraEnabled) settings.enabled = false;
		var evaluator = o.evaluator ||
			makeChimeraMemoryEvaluator(chimera, o);
		var core = o.core || global.StanPressAI;
		var probeVectors = o.probeVectors || null;
		if (!probeVectors && core && core.bundle &&
			evaluator.fixtures) {
			probeVectors = evaluator.fixtures.pairs.map(
				function (p) { return core.bundle(p.cue); })
				.concat(evaluator.fixtures.distractors.map(
					core.bundle));
		}
		var targets = targetsFromChimera(chimera,
			{ branches: o.branches, probeVectors: probeVectors });
		return { settings: settings, evaluator: evaluator,
			targets: targets };
	}
	/* Synchronous bounded Chimera memory session. */
	function optimizeChimeraMemory(chimera, options) {
		var o = options || {};
		var wiring = chimeraSessionWiring(chimera, o);
		var result = optimizeWeights(wiring.targets,
			Object.assign({}, o, { settings: wiring.settings,
				evaluator: wiring.evaluator }));
		result.chimeraBranches = CHIMERA_MEMORY_BRANCHES.filter(
			function (b) {
				return wiring.targets.some(function (t) {
					return t.branch === b;
				});
			});
		result.evaluatorSource = wiring.evaluator.source;
		return result;
	}
	/* Idle/Worker-bounded Chimera memory session (Worker only */
	function createChimeraMemorySession(chimera, options) {
		var o = options || {};
		var wiring = chimeraSessionWiring(chimera, o);
		var session = createSession(wiring.targets,
			Object.assign({}, o, { settings: wiring.settings,
				evaluator: wiring.evaluator }));
		session.chimeraTargets = wiring.targets;
		session.evaluator = wiring.evaluator;
		return session;
	}
	/* Chimera-layer delta export/import/persistence: the */
	function branchDeltaSummary(deltas) {
		var out = Object.create(null);
		(deltas || []).forEach(function (d) {
			var branch = String(d.name).split('.')[1] || 'unknown';
			out[branch] = out[branch] ||
				{ deltaNorm: 0, targets: 0 };
			out[branch].deltaNorm = Math.sqrt(
				out[branch].deltaNorm * out[branch].deltaNorm +
				(d.deltaNorm || 0) * (d.deltaNorm || 0));
			out[branch].targets++;
		});
		return out;
	}
	function exportChimeraDelta(chimera, baseSnap, options) {
		var o = options || {};
		var adapter = exportAdapterDelta(
			targetsFromChimera(chimera, o), baseSnap, o);
		adapter.kind = 'chimera-layer-delta';
		adapter.branches = branchDeltaSummary(adapter.deltas);
		delete adapter.crc; delete adapter.sizeBytes;
		adapter.crc = crc32(canonical(adapter));
		adapter.sizeBytes = 0;
		for (var i = 0; i < 4; i++) {
			var bytes = utf8Bytes(JSON.stringify(adapter));
			if (bytes === adapter.sizeBytes) break;
			adapter.sizeBytes = bytes;
		}
		return adapter;
	}
	function importChimeraDelta(chimera, json, options) {
		var o = options || {};
		var adapter;
		try {
			adapter = typeof json === 'string'
				? JSON.parse(json) : json;
		} catch (e) {
			return { ok: false, imported: false,
				reason: 'adapter is not valid JSON' };
		}
		if (adapter && adapter.kind &&
			adapter.kind !== 'chimera-layer-delta' &&
			adapter.kind !== 'weight-delta') {
			return { ok: false, imported: false,
				reason: 'adapter kind mismatch' };
		}
		var settings = normalizeSettings(Object.assign({},
			settingsFromGlobalConfig(o.config), o.settings || {}));
		/* Aggregated duplicate deltas, per-branch budgets */
		return importAdapterDelta(targetsFromChimera(chimera, o),
			adapter, Object.assign({}, o, {
				settings: settings, _enforceBranchBudget: true,
			}));
	}
	function persistChimeraDelta(storage, chimera, baseSnap,
		options) {
		var o = options || {};
		return saveState(storage, o.key || 'chimera-delta', {
			adapter: exportChimeraDelta(chimera, baseSnap, o),
		}, o);
	}
	function restoreChimeraDelta(storage, chimera, options) {
		var o = options || {};
		return loadState(storage, o.key || 'chimera-delta')
			.then(function (loaded) {
				if (!loaded.ok || !loaded.state ||
					!loaded.state.adapter) {
					return { ok: false, imported: false,
						reason: loaded.reason ||
							'no persisted chimera delta' };
				}
				return importChimeraDelta(chimera,
					loaded.state.adapter, o);
			});
	}
	function targetsFromBrain(brain) {
		var out = [];
		if (!brain) return out;
		if (brain.reasoningCore) {
			out = out.concat(targetsFromReasoningCore(
				brain.reasoningCore));
		}
		if (!brain.chimera && brain.ensure) brain.ensure();
		if (brain.chimera) {
			out = out.concat(targetsFromChimera(brain.chimera));
		}
		return out;
	}

	/* ---------------- edit operators (pure) ---------------- */
	function scaleWeights(data, factor, rows, cols) {
		var out = Float32Array.from(data);
		if (Array.isArray(factor) || factor instanceof Float32Array) {
			/* per-row (per-layer/expert slice) factors */
			var r = rows || factor.length;
			var c = cols || Math.floor(out.length / r);
			for (var i = 0; i < r; i++) {
				var f = Number(factor[i]);
				if (!isFinite(f)) throw new Error('scale factor non-finite');
				for (var j = 0; j < c; j++) out[i * c + j] *= f;
			}
			return out;
		}
		var s = Number(factor);
		if (!isFinite(s)) throw new Error('scale factor non-finite');
		for (var k = 0; k < out.length; k++) out[k] *= s;
		return out;
	}
	/* Low-rank delta: sum_k u_k (x) v_k. uList[k] length rows, */
	function lowRankDelta(rows, cols, uList, vList) {
		if (!uList.length || uList.length !== vList.length) {
			throw new Error('low-rank factors mismatch');
		}
		var delta = new Float32Array(rows * cols);
		for (var k = 0; k < uList.length; k++) {
			if (uList[k].length !== rows || vList[k].length !== cols) {
				throw new Error('low-rank factor dimension mismatch');
			}
			for (var i = 0; i < rows; i++) {
				var u = uList[k][i], base = i * cols;
				for (var j = 0; j < cols; j++) {
					delta[base + j] += u * vList[k][j];
				}
			}
		}
		return { delta: delta, rank: uList.length, rows: rows, cols: cols,
			u: uList, v: vList, deltaNorm: normOf(delta) };
	}
	function makeLowRankDelta(rows, cols, rank, rng, scale) {
		rng = rng || mulberry32(1);
		var s = scale == null ? 0.01 : scale;
		var u = [], v = [], k, i;
		for (k = 0; k < rank; k++) {
			var uk = new Float32Array(rows), vk = new Float32Array(cols);
			for (i = 0; i < rows; i++) uk[i] = gaussian(rng) * s;
			for (i = 0; i < cols; i++) vk[i] = gaussian(rng) * s;
			u.push(uk); v.push(vk);
		}
		return lowRankDelta(rows, cols, u, v);
	}
	/* SuLoRA edit: router logits get a temperature + per-expert */
	function suloraEdit(router, subspaces, options) {
		var o = options || {};
		var rng = o.rng || mulberry32(o.seed == null ? 7 : o.seed);
		var temp = clampNum(o.temperature, 0.05, 20, 1);
		var shift = o.expertShift || null;
		var newRouter = Float32Array.from(router);
		var experts = o.experts || (shift ? shift.length : 0);
		if (experts > 0 && newRouter.length % experts === 0) {
			var per = newRouter.length / experts;
			for (var e = 0; e < experts; e++) {
				var sh = shift ? Number(shift[e]) || 0 : 0;
				for (var j = 0; j < per; j++) {
					newRouter[e * per + j] =
						newRouter[e * per + j] / temp + sh;
				}
			}
		} else {
			for (var i = 0; i < newRouter.length; i++) {
				newRouter[i] /= temp;
			}
		}
		var newSub = subspaces ? Float32Array.from(subspaces) : null;
		var subDeltaNorm = 0;
		if (newSub && o.subspaceScale) {
			var dim = o.dim || (experts ? newSub.length / experts
				: newSub.length);
			var rows = Math.floor(newSub.length / dim);
			var lr = makeLowRankDelta(rows, dim, o.rank || 1, rng,
				o.subspaceScale);
			for (var k = 0; k < newSub.length; k++) {
				newSub[k] += lr.delta[k];
			}
			subDeltaNorm = lr.deltaNorm;
		}
		var rd = 0;
		for (var m = 0; m < newRouter.length; m++) {
			var d = newRouter[m] - router[m]; rd += d * d;
		}
		return { router: newRouter, subspaces: newSub,
			routerDeltaNorm: Math.sqrt(rd),
			subspaceDeltaNorm: subDeltaNorm,
			deltaNorm: Math.sqrt(rd + subDeltaNorm * subDeltaNorm) };
	}
	function softmax(logits) {
		var n = logits ? logits.length : 0;
		var out = new Float32Array(n);
		if (!n) return out;
		var max = -Infinity, i, v;
		for (i = 0; i < n; i++) {
			v = Number(logits[i]);
			if (v === Infinity) max = Infinity;
			else if (isFinite(v) && v > max) max = v;
		}
		if (max === Infinity) {
			var infCount = 0;
			for (i = 0; i < n; i++) {
				if (Number(logits[i]) === Infinity) infCount++;
			}
			for (i = 0; i < n; i++) {
				out[i] = Number(logits[i]) === Infinity
					? 1 / infCount : 0;
			}
			return out;
		}
		if (!isFinite(max)) {
			/* All NaN/-Infinity: uniform, never NaN out. */
			out.fill(1 / n);
			return out;
		}
		var sum = 0;
		for (i = 0; i < n; i++) {
			v = Number(logits[i]);
			out[i] = isFinite(v) ? Math.exp(v - max) : 0;
			sum += out[i];
		}
		for (i = 0; i < n; i++) out[i] /= sum;
		return out;
	}
	/* Ternary re-quantization at a threshold: |w| <= t -> 0, */
	function ternaryQuantize(data, threshold) {
		var t = Math.abs(Number(threshold) || 0);
		var codes = new Int8Array(data.length);
		var sum = 0, nz = 0, i;
		for (i = 0; i < data.length; i++) {
			if (Math.abs(data[i]) > t) { sum += Math.abs(data[i]); nz++; }
		}
		var scale = nz ? sum / nz : 0;
		var deq = new Float32Array(data.length), mse = 0;
		for (i = 0; i < data.length; i++) {
			codes[i] = Math.abs(data[i]) > t
				? (data[i] > 0 ? 1 : -1) : 0;
			deq[i] = codes[i] * scale;
			var d = deq[i] - data[i]; mse += d * d;
		}
		return { codes: codes, dequantized: deq, threshold: t,
			scale: scale, sparsity: data.length
				? 1 - nz / data.length : 0,
			mse: data.length ? mse / data.length : 0 };
	}
	/* Tune the threshold over a quantile grid: the threshold */
	function tuneTernaryThreshold(data, options) {
		var o = options || {};
		var sorted = Array.from(data, function (v) {
			return Math.abs(v);
		}).sort(function (a, b) { return a - b; });
		var grid = o.thresholds || null;
		if (!grid) {
			grid = [0];
			var steps = o.steps || 24;
			for (var s = 1; s <= steps; s++) {
				var idx = Math.min(sorted.length - 1,
					Math.floor(sorted.length * s / (steps + 1)));
				grid.push(sorted[idx]);
			}
		}
		var best = null;
		grid.forEach(function (t) {
			var q = ternaryQuantize(data, t);
			if (!best || q.mse < best.mse - 1e-12 ||
				(Math.abs(q.mse - best.mse) <= 1e-12 &&
					q.threshold > best.threshold)) {
				best = q;
			}
		});
		return best;
	}
	/* Magnitude/importance pruning: zero the smallest-importance */
	function pruneWeights(data, options) {
		var o = options || {};
		var imp = o.importance || null;
		var scores = new Float32Array(data.length);
		for (var i = 0; i < data.length; i++) {
			var sv = imp ? Math.abs(Number(imp[i]))
				: Math.abs(Number(data[i]));
			scores[i] = isFinite(sv) ? sv : 0;
		}
		var cut;
		if (o.threshold != null) {
			if (!isFinite(Number(o.threshold))) {
				throw new Error('prune threshold must be finite');
			}
			cut = Math.abs(Number(o.threshold));
		} else {
			var fraction = clampNum(o.fraction, 0, 0.999, 0.1);
			var sorted = Array.from(scores).sort(function (a, b) {
				return a - b;
			});
			var idx = Math.min(sorted.length - 1,
				Math.floor(sorted.length * fraction));
			cut = sorted.length ? sorted[idx] : 0;
		}
		var out = Float32Array.from(data);
		var mask = new Uint8Array(data.length); /* 1 = kept */
		var pruned = 0;
		for (var j = 0; j < data.length; j++) {
			if (scores[j] <= cut && data[j] !== 0) {
				out[j] = 0; pruned++;
			} else {
				mask[j] = 1;
			}
		}
		return { pruned: out, mask: mask, threshold: cut,
			prunedCount: pruned,
			sparsity: data.length ? pruned / data.length : 0 };
	}
	/* Task-vector / adapter arithmetic over equal-length deltas. */
	function taskVectorArithmetic(base, vectors, coefficients, op) {
		if (!vectors || !vectors.length) {
			throw new Error('task vectors: at least one required');
		}
		var n = vectors[0].length;
		vectors.forEach(function (v) {
			if (v.length !== n) throw new Error('task vector length');
		});
		var coeffs = coefficients || vectors.map(function () { return 1; });
		if (op === 'merge') {
			var total = coeffs.reduce(function (a, c) {
				return a + Math.abs(c);
			}, 0) || 1;
			coeffs = coeffs.map(function (c) { return c / total; });
		}
		var out = new Float32Array(n);
		if (base) {
			if (base.length !== n) throw new Error('base length');
			out.set(base);
		}
		for (var k = 0; k < vectors.length; k++) {
			var c = Number(coeffs[k]);
			if (!isFinite(c)) throw new Error('coefficient non-finite');
			if (op === 'subtract' && k > 0) c = -Math.abs(c);
			for (var i = 0; i < n; i++) out[i] += c * vectors[k][i];
		}
		return out;
	}
	/* Activation-guided importance, normalized to max 1: */
	function importanceScores(target) {
		var data = target.data, n = data.length;
		var act = target.activations, grad = target.gradients;
		var out = new Float32Array(n), max = 0;
		for (var i = 0; i < n; i++) {
			var s;
			if (act && grad) s = Math.abs((act[i] || 0) * (grad[i] || 0));
			else if (act) s = Math.abs(act[i] || 0);
			else if (grad) s = Math.abs(grad[i] || 0);
			else s = Math.abs(data[i]);
			if (!isFinite(s)) s = 0;
			out[i] = s;
			if (s > max) max = s;
		}
		if (max > 0) for (var j = 0; j < n; j++) out[j] /= max;
		return out;
	}
	/* Pick the edit coordinates: top maxCoordinates by importance */
	function selectCoordinates(targets, maxCoordinates,
		maxPerBranch) {
		var cap = Math.max(1, maxCoordinates | 0);
		var perBranch = maxPerBranch > 0 ? maxPerBranch | 0 : 0;
		var all = [];
		targets.forEach(function (t, ti) {
			var imp = importanceScores(t);
			t._importance = imp;
			for (var i = 0; i < t.data.length; i++) {
				all.push({ ti: ti, idx: i, imp: imp[i],
					branch: t.branch || t.kind || 'default' });
			}
		});
		all.sort(function (a, b) {
			return (b.imp - a.imp) || (a.ti - b.ti) || (a.idx - b.idx);
		});
		/* Per-branch coordinate cap: a huge branch (ROSA codes) */
		var chosen = [], branchTaken = Object.create(null);
		for (var ci = 0; ci < all.length && chosen.length < cap;
			ci++) {
			var cand = all[ci];
			if (perBranch &&
				(branchTaken[cand.branch] || 0) >= perBranch) {
				continue;
			}
			branchTaken[cand.branch] =
				(branchTaken[cand.branch] || 0) + 1;
			chosen.push(cand);
		}
		var perTarget = targets.map(function () { return []; });
		chosen.forEach(function (c) { perTarget[c.ti].push(c); });
		var coords = perTarget.map(function (list) {
			list.sort(function (a, b) { return a.idx - b.idx; });
			return {
				indices: Uint32Array.from(list.map(function (c) {
					return c.idx;
				})),
				importance: Float32Array.from(list.map(function (c) {
					return c.imp;
				})),
			};
		});
		return { coords: coords, total: chosen.length,
			totalWeights: all.length };
	}
	function projectDelta(delta, maxNorm) {
		/* Fail-closed guards: a NaN/negative cap freezes the */
		var cap = Number(maxNorm);
		if (!isFinite(cap) || cap < 0) cap = 0;
		for (var i = 0; i < delta.length; i++) {
			if (!isFinite(delta[i])) delta[i] = 0;
		}
		var n = normOf(delta);
		if (n > cap && n > 0) {
			var s = cap / n;
			for (var j = 0; j < delta.length; j++) delta[j] *= s;
			return { norm: cap, projected: true };
		}
		return { norm: n, projected: false };
	}

	/* ---------------- default evaluator ---------------- */
	function embedTextLocal(text, dim) {
		var ft = global.StanPressAIFrontierTraining;
		if (ft && typeof ft.embedText === 'function') {
			return Float32Array.from(ft.embedText(text, dim));
		}
		var v = new Float32Array(dim);
		String(text || '').toLowerCase().split(/[^a-z0-9]+/)
			.filter(Boolean).forEach(function (tok) {
				var h = parseInt(hashString(tok).slice(0, 8), 16);
				for (var i = 0; i < dim; i++) {
					h = Math.imul(h, 2654435761) >>> 0;
					v[i] += (h & 1) ? 1 : -1;
				}
			});
		var n = Math.max(normOf(v), 1e-6);
		for (var j = 0; j < dim; j++) v[j] /= n;
		return v;
	}
	function syntheticVerifiedTasks(seed, count, offset) {
		var rng = mulberry32(seed + offset);
		var tasks = [];
		for (var i = 0; i < count; i++) {
			var a = 2 + Math.floor(rng() * 90);
			var b = 2 + Math.floor(rng() * 80);
			var kind = i % 4, prompt, answer;
			if (kind === 0) { prompt = 'what is ' + a + ' + ' + b; answer = String(a + b); }
			else if (kind === 1) { prompt = 'what is ' + a + ' times ' + b; answer = String(a * b); }
			else if (kind === 2) {
				prompt = 'state tracking: start ' + a + ', add ' + b +
					', subtract 3';
				answer = String(a + b - 3);
			} else {
				prompt = 'logic: if x=' + a + ' and y=' + b +
					', is x greater than y';
				answer = a > b ? 'yes' : 'no';
			}
			tasks.push({ prompt: prompt, answer: answer, kind: 'synthetic' });
		}
		return tasks;
	}
	/* Held-out verified objective: weights act as a linear */
	function makeDefaultEvaluator(options) {
		var o = options || {};
		var dim = clampInt(o.dim, 4, 128, 16);
		var seed = o.seed == null ? DEFAULTS.seed : o.seed;
		var ft = global.StanPressAIFrontierTraining;
		var heldOut, canary, source;
		if (ft && typeof ft.generateCurriculum === 'function' &&
			!o.forceSynthetic) {
			var cur = ft.generateCurriculum({
				seed: seed, trainCount: 8,
				heldOutCount: o.heldOutCount || 24,
			});
			heldOut = cur.heldOut;
			var cur2 = ft.generateCurriculum({
				seed: seed ^ 0x5eed, trainCount: 8,
				heldOutCount: o.canaryCount || 12,
			});
			canary = cur2.heldOut;
			source = 'frontier-training-curriculum';
		} else {
			heldOut = syntheticVerifiedTasks(seed,
				o.heldOutCount || 24, 101);
			canary = syntheticVerifiedTasks(seed,
				o.canaryCount || 12, 7919);
			source = 'internal-synthetic-verified';
		}
		function prep(tasks) {
			return tasks.map(function (t) {
				return { x: embedTextLocal(t.prompt, dim),
					y: embedTextLocal(t.answer, dim) };
			});
		}
		var heldPrep = prep(heldOut), canaryPrep = prep(canary);
		function scoreSet(flat, set) {
			var n = flat.length, mse = 0;
			var scale = 1 / Math.sqrt(dim);
			for (var t = 0; t < set.length; t++) {
				for (var i = 0; i < dim; i++) {
					var pred = 0;
					for (var j = 0; j < dim; j++) {
						pred += flat[(i * dim + j) % n] * set[t].x[j];
					}
					var d = Math.tanh(pred * scale) - set[t].y[i];
					mse += d * d;
				}
			}
			return -(mse / Math.max(1, set.length * dim));
		}
		var evaluator = function (view) {
			var flat = [];
			var cap = 4096;
			view.forEach(function (t) {
				var stride = Math.max(1,
					Math.floor(t.data.length / cap));
				for (var i = 0; i < t.data.length && flat.length < cap;
					i += stride) {
					flat.push(t.data[i]);
				}
			});
			if (!flat.length) flat = [0];
			return { score: scoreSet(flat, heldPrep),
				canary: scoreSet(flat, canaryPrep),
				heldOutTasks: heldPrep.length,
				canaryTasks: canaryPrep.length, source: source };
		};
		evaluator.source = source;
		evaluator.heldOutTasks = heldOut;
		evaluator.canaryTasks = canary;
		return evaluator;
	}

	/* ---------------- optimizer core (steppable) ---------------- */
	var OPERATORS = ['gaussian', 'scale', 'low-rank', 'ternary',
		'prune', 'task-vector', 'sulora', 'gate', 'crossover',
		'gradient', 'finite-difference'];
	function createOptimizer(targetsIn, options) {
		var o = options || {};
		var settings = normalizeSettings(o.settings || o);
		var targets = normalizeTargets(targetsIn);
		var evaluator = o.evaluator ||
			makeDefaultEvaluator({ seed: settings.seed });
		var canaryEvaluator = o.canaryEvaluator || null;
		var gradientFn = o.gradient || evaluator.gradient || null;
		var taskVectors = o.taskVectors || null;
		var rng = mulberry32(settings.seed);
		var snap = snapshotTargets(targets);
		var snapHash = snapshotHashOf(targets);
		var selection = selectCoordinates(targets,
			settings.maxCoordinates,
			settings.maxCoordinatesPerBranch);
		var coords = selection.coords;
		var offsets = [], totalCoords = 0, fullLength = 0;
		coords.forEach(function (c, ti) {
			offsets.push(totalCoords);
			totalCoords += c.indices.length;
			fullLength += targets[ti].data.length;
		});
		/* RAM bound: snapshot + one candidate view + population */
		var popSize = settings.populationSize;
		function estimateBytes(pop) {
			return fullLength * 4 * 2 + pop * totalCoords * 4 +
				totalCoords * 8 + 65536;
		}
		while (popSize > 4 &&
			estimateBytes(popSize) > settings.ramBudgetBytes) {
			popSize--;
		}
		var ramEstimate = estimateBytes(popSize);
		var state = {
			settings: settings, targets: targets, snap: snap,
			snapHash: snapHash, coords: coords, offsets: offsets,
			totalCoords: totalCoords, fullLength: fullLength,
			populationSize: popSize, ramEstimateBytes: ramEstimate,
			ramOverBudget: ramEstimate > settings.ramBudgetBytes,
			evaluations: 0, canaryEvaluations: 0,
			rejected: 0, projections: 0,
			generation: 0, startedAt: nowMs(), elapsedMs: 0,
			baseline: null, baselineCanary: null,
			baselineComponents: null, bestComponents: null,
			baselineCanaryComponents: null,
			bestCanaryComponents: null,
			best: null, bestScore: -Infinity, bestCanary: null,
			bestOperator: 'identity',
			/* Best canary-eligible candidate (committable), */
			bestEligible: null, bestEligibleScore: -Infinity,
			bestEligibleCanary: null,
			bestEligibleOperator: 'identity',
			bestEligibleComponents: null,
			bestEligibleCanaryComponents: null,
			population: [],
			operatorCounts: {}, operatorCountsByBranch:
				Object.create(null),
			_lastBranch: null, edits: [], done: false,
			budgetExhausted: null, sigma: 0,
			evaluatorSource: evaluator.source || 'host-supplied',
		};
		state.sigma = settings.maxDeltaNorm /
			Math.sqrt(Math.max(1, totalCoords)) * 0.7;
		OPERATORS.forEach(function (op) { state.operatorCounts[op] = 0; });

		function branchOf(ti) {
			return targets[ti].branch || targets[ti].kind ||
				'default';
		}
		function branchCap(branch) {
			if (settings.branchBudgets[branch] != null) {
				return settings.branchBudgets[branch];
			}
			/* The default per-branch cap binds Chimera branch */
			return CHIMERA_MEMORY_BRANCHES.indexOf(branch) !== -1
				? settings.branchBudget : null;
		}
		/* Enforce value clamps, then per-branch delta budgets, */
		function projectAll(delta) {
			coords.forEach(function (c, ti) {
				var t = targets[ti];
				if (!t.clamp) return;
				var off = offsets[ti];
				for (var k = 0; k < c.indices.length; k++) {
					var base = snap[ti].data[c.indices[k]];
					var v = Math.min(t.clamp[1],
						Math.max(t.clamp[0],
							base + delta[off + k]));
					delta[off + k] = v - base;
				}
			});
			var branchNorms = Object.create(null);
			coords.forEach(function (c, ti) {
				var b = branchOf(ti), off = offsets[ti], sq = 0;
				for (var k = 0; k < c.indices.length; k++) {
					sq += delta[off + k] * delta[off + k];
				}
				branchNorms[b] = (branchNorms[b] || 0) + sq;
			});
			var projected = false;
			Object.keys(branchNorms).forEach(function (b) {
				var cap = branchCap(b);
				var norm = Math.sqrt(branchNorms[b]);
				if (cap != null && norm > cap) {
					projected = true;
					var scale = cap / norm;
					coords.forEach(function (c, ti) {
						if (branchOf(ti) !== b) return;
						var off = offsets[ti];
						for (var k = 0; k < c.indices.length;
							k++) {
							delta[off + k] *= scale;
						}
					});
				}
			});
			var globalProj = projectDelta(delta,
				settings.maxDeltaNorm);
			return { norm: globalProj.norm,
				projected: projected || globalProj.projected };
		}
		function branchDeltaNorms(delta) {
			var sq = Object.create(null);
			coords.forEach(function (c, ti) {
				var b = branchOf(ti), off = offsets[ti];
				sq[b] = sq[b] || 0;
				for (var k = 0; k < c.indices.length; k++) {
					sq[b] += delta[off + k] * delta[off + k];
				}
			});
			var out = Object.create(null);
			Object.keys(sq).forEach(function (b) {
				out[b] = Math.sqrt(sq[b]);
			});
			return out;
		}
		function candidateView(delta) {
			return snap.map(function (s, ti) {
				var data = Float32Array.from(s.data);
				var idx = coords[ti].indices, off = offsets[ti];
				for (var k = 0; k < idx.length; k++) {
					data[idx[k]] += delta[off + k];
				}
				return { name: s.name, kind: s.kind, layer: s.layer,
					expert: s.expert, branch: s.branch,
					role: s.role, rows: s.rows, cols: s.cols,
					data: data };
			});
		}
		function parseResult(raw) {
			if (typeof raw === 'number') return { score: raw };
			if (raw && typeof raw === 'object') {
				return { score: Number(raw.score),
					canary: raw.canary == null ? null
						: Number(raw.canary),
					components: raw.components
						? safeValue(raw.components) : null,
					canaryComponents: raw.canaryComponents
						? safeValue(raw.canaryComponents) : null,
					latencyMs: raw.latencyMs, ramBytes: raw.ramBytes };
			}
			return { score: NaN };
		}
		function evaluate(delta, operator) {
			if (state.evaluations >= settings.maxEvaluations) {
				state.budgetExhausted = state.budgetExhausted ||
					'evaluations';
				return null;
			}
			for (var di = 0; di < delta.length; di++) {
				if (!isFinite(delta[di])) delta[di] = 0;
			}
			var proj = projectAll(delta);
			if (proj.projected) state.projections++;
			var view = candidateView(delta);
			var t0 = nowMs(), raw;
			try {
				if (settings.applyInPlace) {
					view.forEach(function (v, ti) {
						writeTarget(targets[ti], v.data);
					});
				}
				raw = evaluator(view, {
					deltaNorm: proj.norm, operator: operator,
					evaluation: state.evaluations,
					generation: state.generation,
				});
			} catch (e) {
				raw = { score: NaN };
			} finally {
				if (settings.applyInPlace) {
					restoreSnapshot(targets, snap);
				}
			}
			var ms = nowMs() - t0;
			state.evaluations++;
			var parsed = parseResult(raw);
			if (canaryEvaluator) {
				state.canaryEvaluations++;
				try {
					var c = parseResult(canaryEvaluator(view, {}));
					parsed.canary = c.canary != null ? c.canary : c.score;
					if (c.canaryComponents) {
						parsed.canaryComponents = c.canaryComponents;
					}
				} catch (e2) { parsed.canary = NaN; }
			} else if (parsed.canary != null) {
				state.canaryEvaluations++;
			}
			var latency = parsed.latencyMs == null ? ms
				: Number(parsed.latencyMs);
			var ram = parsed.ramBytes == null ? ramEstimate
				: Number(parsed.ramBytes);
			/* NaN latency/RAM rejects: NaN comparisons are */
			if (!isFinite(parsed.score) ||
				(parsed.canary != null && !isFinite(parsed.canary)) ||
				!isFinite(latency) || latency < 0 ||
				!isFinite(ram) || ram < 0 ||
				(settings.latencyBudgetMs > 0 &&
					latency > settings.latencyBudgetMs) ||
				ram > settings.ramBudgetBytes) {
				state.rejected++;
				return { score: -Infinity, canary: parsed.canary,
					rejected: true, deltaNorm: proj.norm };
			}
			var result = { score: parsed.score,
				canary: parsed.canary == null ? parsed.score
					: parsed.canary,
				components: parsed.components,
				canaryComponents: parsed.canaryComponents,
				deltaNorm: proj.norm, latencyMs: latency };
			if (state.baseline == null && operator === 'identity') {
				state.baseline = result.score;
				state.baselineCanary = result.canary;
			}
			if (state.baselineComponents == null &&
				parsed.components) {
				state.baselineComponents = parsed.components;
				state.baselineCanaryComponents =
					parsed.canaryComponents;
			}
			if (result.score > state.bestScore) {
				var before = state.bestScore;
				state.bestScore = result.score;
				state.bestCanary = result.canary;
				state.best = Float32Array.from(delta);
				state.bestOperator = operator;
				state.bestComponents = parsed.components;
				state.bestCanaryComponents =
					parsed.canaryComponents;
				if (isFinite(before) && state.edits.length < 200) {
					state.edits.push({
						evaluation: state.evaluations,
						generation: state.generation,
						operator: operator,
						branch: state._lastBranch,
						targets: targets.map(function (t) {
							return t.name;
						}),
						deltaNorm: proj.norm,
						scoreBefore: before,
						scoreAfter: result.score,
					});
				}
			}
			/* Canary-aware selection: the committable best is */
			var canaryEligible = state.baselineCanary == null ||
				result.canary >= state.baselineCanary -
					settings.canaryTolerance;
			if (canaryEligible &&
				result.score > state.bestEligibleScore) {
				state.bestEligibleScore = result.score;
				state.bestEligibleCanary = result.canary;
				state.bestEligible = Float32Array.from(delta);
				state.bestEligibleOperator = operator;
				state.bestEligibleComponents = parsed.components;
				state.bestEligibleCanaryComponents =
					parsed.canaryComponents;
			}
			return result;
		}
		function mutate(parent, operator) {
			var delta = Float32Array.from(parent);
			var ti, k, idx, off;
			state._lastBranch = null;
			function noteBranch(ti2) {
				state._lastBranch = branchOf(ti2);
				var key = state._lastBranch + ':' + operator;
				state.operatorCountsByBranch[key] =
					(state.operatorCountsByBranch[key] || 0) + 1;
			}
			if (operator === 'scale') {
				ti = Math.floor(rng() * targets.length);
				noteBranch(ti);
				var factor = 1 + (rng() - 0.5) * 0.6;
				idx = coords[ti].indices; off = offsets[ti];
				for (k = 0; k < idx.length; k++) {
					var cur = snap[ti].data[idx[k]] + delta[off + k];
					delta[off + k] += (factor - 1) * cur;
				}
			} else if (operator === 'low-rank') {
				var matrices = targets.map(function (t, i) { return i; })
					.filter(function (i) {
						return targets[i].rows > 1 && targets[i].cols > 1;
					});
				ti = matrices.length
					? matrices[Math.floor(rng() * matrices.length)]
					: Math.floor(rng() * targets.length);
				noteBranch(ti);
				var rank = 1 + Math.floor(rng() * 3);
				var lr = makeLowRankDelta(targets[ti].rows,
					targets[ti].cols, rank, rng, state.sigma * 2);
				idx = coords[ti].indices; off = offsets[ti];
				for (k = 0; k < idx.length; k++) {
					delta[off + k] += lr.delta[idx[k]];
				}
			} else if (operator === 'ternary') {
				ti = Math.floor(rng() * targets.length);
				noteBranch(ti);
				idx = coords[ti].indices; off = offsets[ti];
				var vals = new Float32Array(idx.length);
				for (k = 0; k < idx.length; k++) {
					vals[k] = snap[ti].data[idx[k]] + delta[off + k];
				}
				var q = tuneTernaryThreshold(vals);
				/* blend toward the tuned ternary codes */
				var blend = 0.3 + rng() * 0.7;
				for (k = 0; k < idx.length; k++) {
					delta[off + k] += blend *
						(q.dequantized[k] - vals[k]);
				}
			} else if (operator === 'prune') {
				ti = Math.floor(rng() * targets.length);
				noteBranch(ti);
				idx = coords[ti].indices; off = offsets[ti];
				var cand = new Float32Array(idx.length);
				for (k = 0; k < idx.length; k++) {
					cand[k] = snap[ti].data[idx[k]] + delta[off + k];
				}
				var p = pruneWeights(cand,
					{ fraction: 0.05 + rng() * 0.2 });
				for (k = 0; k < idx.length; k++) {
					if (!p.mask[k]) delta[off + k] = -snap[ti].data[idx[k]];
				}
			} else if (operator === 'task-vector' && taskVectors &&
				taskVectors.length) {
				var tv = taskVectors[Math.floor(rng() *
					taskVectors.length)];
				var coeff = (rng() - 0.35) * 1.2;
				var flat = flattenTaskVector(tv);
				for (k = 0; k < totalCoords && k < flat.length; k++) {
					delta[k] += coeff * flat[k];
				}
			} else if (operator === 'sulora') {
				var suloraIdx = targets.map(function (t, i) { return i; })
					.filter(function (i) {
						return targets[i].kind.indexOf('sulora') === 0;
					});
				ti = suloraIdx.length
					? suloraIdx[Math.floor(rng() * suloraIdx.length)]
					: Math.floor(rng() * targets.length);
				noteBranch(ti);
				idx = coords[ti].indices; off = offsets[ti];
				var isRouter = targets[ti].kind === 'sulora-router';
				var temp = 0.7 + rng() * 0.7;
				for (k = 0; k < idx.length; k++) {
					var cur2 = snap[ti].data[idx[k]] + delta[off + k];
					delta[off + k] += isRouter
						? cur2 / temp - cur2
						: gaussian(rng) * state.sigma;
				}
			} else if (operator === 'gate') {
				/* Gate/threshold tuning: temperature-scale + */
				var gateIdx = targets.map(function (t, i) {
					return i;
				}).filter(function (i) {
					return ['gate', 'router', 'gain', 'scalar',
						'bias'].indexOf(targets[i].role) !== -1;
				});
				ti = gateIdx.length
					? gateIdx[Math.floor(rng() * gateIdx.length)]
					: Math.floor(rng() * targets.length);
				noteBranch(ti);
				idx = coords[ti].indices; off = offsets[ti];
				var temp = 0.75 + rng() * 0.6;
				var shift = (rng() - 0.5) * 0.3;
				for (k = 0; k < idx.length; k++) {
					var curG = snap[ti].data[idx[k]] +
						delta[off + k];
					delta[off + k] += curG / temp - curG + shift;
				}
			} else { /* gaussian, importance-biased */
				for (ti = 0; ti < targets.length; ti++) {
					idx = coords[ti].indices; off = offsets[ti];
					var imp = coords[ti].importance;
					for (k = 0; k < idx.length; k++) {
						var pMut = settings.mutationRate *
							(0.35 + imp[k]);
						if (rng() < pMut) {
							delta[off + k] += gaussian(rng) *
								state.sigma * (0.5 + imp[k]);
						}
					}
				}
			}
			projectAll(delta);
			return delta;
		}
		function flattenTaskVector(tv) {
			if (Array.isArray(tv) && tv.length &&
				typeof tv[0] === 'object' && tv[0] !== null &&
				'data' in tv[0]) {
				/* per-target deltas -> restrict to edit coords */
				var out = new Float32Array(totalCoords);
				tv.forEach(function (entry, ti0) {
					var ti = ti0;
					if (entry && entry.name != null) {
						ti = targets.findIndex(function (t) {
							return t.name === entry.name;
						});
						if (ti === -1) return;
					}
					if (ti >= targets.length) return;
					var idx = coords[ti].indices, off = offsets[ti];
					for (var k = 0; k < idx.length; k++) {
						out[off + k] = entry.data[idx[k]] || 0;
					}
				});
				return out;
			}
			return Float32Array.from(tv || []);
		}
		function pickOperator() {
			var pool = ['gaussian', 'gaussian', 'gaussian', 'scale',
				'low-rank', 'ternary', 'prune', 'sulora', 'gate',
				'gate'];
			if (taskVectors && taskVectors.length) {
				pool.push('task-vector', 'task-vector');
			}
			return pool[Math.floor(rng() * pool.length)];
		}
		function tournament() {
			var best = null;
			for (var i = 0; i < 3; i++) {
				var cand = state.population[Math.floor(rng() *
					state.population.length)];
				if (cand && (!best || cand.score > best.score)) {
					best = cand;
				}
			}
			return best;
		}
		function gradientCandidate() {
			/* Analytic gradient if supplied, else finite */
			var base = state.best || new Float32Array(totalCoords);
			var grad = null, operator = 'gradient';
			if (gradientFn) {
				try {
					var raw = gradientFn(candidateView(base), {});
					grad = flattenGradient(raw);
				} catch (e) { grad = null; }
			}
			if (!grad && settings.finiteDifference) {
				operator = 'finite-difference';
				grad = new Float32Array(totalCoords);
				var order = [];
				for (var i = 0; i < totalCoords; i++) order.push(i);
				var impFlat = flatImportance();
				order.sort(function (a, b) {
					return impFlat[b] - impFlat[a];
				});
				var k = Math.min(settings.finiteDifferenceCoords,
					totalCoords);
				var eps = Math.max(state.sigma * 0.5, 1e-4);
				var baseScore = state.bestScore;
				for (var j = 0; j < k; j++) {
					if (state.evaluations >=
						settings.maxEvaluations - 1) break;
					var probe = Float32Array.from(base);
					probe[order[j]] += eps;
					var r = evaluate(probe, operator);
					if (r && isFinite(r.score) && isFinite(baseScore)) {
						grad[order[j]] = (r.score - baseScore) / eps;
					}
				}
			}
			if (!grad) return null;
			var gn = normOf(grad);
			if (!(gn > 0) || !isFinite(gn)) return null;
			var step = settings.gradientStep * settings.maxDeltaNorm;
			var delta = Float32Array.from(base);
			for (var m = 0; m < totalCoords; m++) {
				delta[m] += step * grad[m] / gn;
			}
			projectAll(delta);
			state.operatorCounts[operator]++;
			return { delta: delta, operator: operator };
		}
		function flatImportance() {
			var out = new Float32Array(totalCoords);
			coords.forEach(function (c, ti) {
				out.set(c.importance, offsets[ti]);
			});
			return out;
		}
		function flattenGradient(raw) {
			if (!raw) return null;
			if (Array.isArray(raw) && raw.length &&
				typeof raw[0] === 'object' && raw[0] !== null &&
				'data' in raw[0]) {
				var out = new Float32Array(totalCoords);
				raw.forEach(function (entry, ti0) {
					var ti = ti0;
					if (entry && entry.name != null) {
						ti = targets.findIndex(function (t) {
							return t.name === entry.name;
						});
						if (ti === -1) return;
					}
					if (ti >= targets.length) return;
					var idx = coords[ti].indices, off = offsets[ti];
					for (var k = 0; k < idx.length; k++) {
						out[off + k] = entry.data[idx[k]] || 0;
					}
				});
				return out;
			}
			if (typeof raw.length === 'number') {
				if (raw.length === totalCoords) {
					return Float32Array.from(raw);
				}
				if (raw.length === fullLength) {
					var out2 = new Float32Array(totalCoords);
					var pos = 0;
					coords.forEach(function (c, ti) {
						for (var k = 0; k < c.indices.length; k++) {
							out2[offsets[ti] + k] =
								raw[pos + c.indices[k]] || 0;
						}
						pos += targets[ti].data.length;
					});
					return out2;
				}
			}
			return null;
		}
		function initPopulation() {
			var zero = new Float32Array(totalCoords);
			var r0 = evaluate(zero, 'identity');
			state.baseline = r0 ? r0.score : -Infinity;
			state.baselineCanary = r0 ? r0.canary : -Infinity;
			state.population.push({ delta: zero,
				score: state.baseline });
			for (var i = 1; i < popSize; i++) {
				if (state.evaluations >= settings.maxEvaluations - 1) {
					break;
				}
				if (nowMs() - state.startedAt > settings.maxMs) {
					state.budgetExhausted = state.budgetExhausted ||
						'time';
					state.done = true;
					break;
				}
				var op = pickOperator();
				state.operatorCounts[op]++;
				var delta = mutate(zero, op);
				var r = evaluate(delta, op);
				state.population.push({ delta: delta,
					score: r ? r.score : -Infinity });
			}
		}
		function generation() {
			state.generation++;
			state.population.sort(function (a, b) {
				return b.score - a.score;
			});
			var next = state.population.slice(0,
				Math.min(settings.eliteCount, state.population.length));
			/* one gradient/FD step from the incumbent */
			var gc = gradientCandidate();
			if (gc && state.evaluations < settings.maxEvaluations - 1) {
				var gr = evaluate(gc.delta, gc.operator);
				next.push({ delta: gc.delta,
					score: gr ? gr.score : -Infinity });
			}
			while (next.length < popSize &&
				state.evaluations < settings.maxEvaluations - 1) {
				var p1 = tournament(), p2 = tournament();
				var child, op;
				if (p1 && p2 && p1 !== p2 && rng() < 0.5) {
					/* Block crossover: whole target segments */
					op = 'crossover';
					child = new Float32Array(totalCoords);
					coords.forEach(function (c, ti) {
						var src = rng() < 0.5 ? p1.delta
							: p2.delta;
						child.set(src.subarray(offsets[ti],
							offsets[ti] + c.indices.length),
							offsets[ti]);
					});
					child = mutate(child, 'gaussian');
				} else {
					op = pickOperator();
					child = mutate(p1 ? p1.delta
						: new Float32Array(totalCoords), op);
				}
				state.operatorCounts[op]++;
				var r = evaluate(child, op);
				next.push({ delta: child,
					score: r ? r.score : -Infinity });
			}
			state.population = next;
			state.sigma *= 0.88;
		}
		/* Advance until evalChunk evaluations are spent, the */
		state.step = function (evalChunk) {
			if (state.done) return true;
			if (!settings.enabled || state.ramOverBudget) {
				state.done = true;
				return true;
			}
			var startEvals = state.evaluations;
			if (!state.population.length) initPopulation();
			while (!state.done &&
				state.evaluations - startEvals < (evalChunk || 24)) {
				if (state.evaluations >= settings.maxEvaluations - 1) {
					state.budgetExhausted = state.budgetExhausted ||
						'evaluations';
					state.done = true;
					break;
				}
				if (nowMs() - state.startedAt > settings.maxMs) {
					state.budgetExhausted = state.budgetExhausted ||
						'time';
					state.done = true;
					break;
				}
				generation();
			}
			state.elapsedMs = nowMs() - state.startedAt;
			return state.done;
		};
		/* Consolidation gate: commit the best delta only if the */
		state.finish = function (finishOptions) {
			var fo = finishOptions || {};
			var cancelled = !!fo.cancelled;
			/* Candidate choice: best-overall if its canary */
			var bestOverallOk = state.bestCanary != null &&
				state.baselineCanary != null &&
				state.bestCanary >= state.baselineCanary -
					settings.canaryTolerance;
			/* Eligible fallback must improve by more than */
			var eligibleImproves = state.bestEligible &&
				isFinite(state.bestEligibleScore) &&
				isFinite(state.baseline) &&
				state.bestEligibleScore >
					state.baseline + settings.minImprovement +
						settings.canaryTolerance &&
				/* ...and a substantial share of the best */
				state.bestEligibleScore - state.baseline >=
					0.5 * Math.max(0,
						state.bestScore - state.baseline);
			var useEligible = !bestOverallOk && eligibleImproves;
			var bestDelta = useEligible ? state.bestEligible
				: state.best || new Float32Array(totalCoords);
			var finalScore = useEligible ? state.bestEligibleScore
				: state.bestScore;
			var finalCanary = useEligible ? state.bestEligibleCanary
				: state.bestCanary;
			if (useEligible) {
				state.bestComponents = state.bestEligibleComponents;
				state.bestCanaryComponents =
					state.bestEligibleCanaryComponents;
			}
			var confirmationFailed = false;
			if (!cancelled && settings.enabled &&
				!state.ramOverBudget && state.best &&
				state.evaluations < settings.maxEvaluations) {
				/* One reserved confirmation evaluation. A NaN */
				var confirm = evaluate(
					Float32Array.from(bestDelta), 'confirm');
				if (confirm && !confirm.rejected &&
					isFinite(confirm.score) &&
					isFinite(confirm.canary)) {
					finalScore = confirm.score;
					finalCanary = confirm.canary;
					if (confirm.components) {
						state.bestComponents =
							confirm.components;
						state.bestCanaryComponents =
							confirm.canaryComponents;
					}
				} else {
					confirmationFailed = true;
					finalScore = confirm ? confirm.score : NaN;
					finalCanary = confirm ? confirm.canary : null;
				}
			}
			var improved = isFinite(finalScore) &&
				isFinite(state.baseline) &&
				finalScore > state.baseline + settings.minImprovement;
			var canaryOk = finalCanary != null &&
				isFinite(finalCanary) &&
				state.baselineCanary != null &&
				finalCanary >= state.baselineCanary -
					settings.canaryTolerance;
			var commit = !cancelled && settings.enabled &&
				!state.ramOverBudget && improved && canaryOk &&
				!confirmationFailed;
			var deltaNorm = normOf(bestDelta);
			var writeFailed = false;
			try {
				if (commit) {
					var view = candidateView(bestDelta);
					view.forEach(function (v, ti) {
						writeTarget(targets[ti], v.data);
					});
				} else {
					restoreSnapshot(targets, snap);
				}
			} catch (e) {
				writeFailed = true;
				if (commit) {
					commit = false;
					try { restoreSnapshot(targets, snap); }
					catch (e2) { /* verified flag below is honest */ }
				}
			}
			var candBranchNorms = branchDeltaNorms(bestDelta);
			var branchSummary = Object.create(null);
			targets.forEach(function (t, ti) {
				var b = branchOf(ti);
				branchSummary[b] = branchSummary[b] || {
					budget: branchCap(b),
					candidateDeltaNorm: candBranchNorms[b] || 0,
					deltaNorm: 0, coordinates: 0, targets: [],
				};
				branchSummary[b].coordinates +=
					coords[ti].indices.length;
				branchSummary[b].targets.push(t.name);
			});
			Object.keys(branchSummary).forEach(function (b) {
				branchSummary[b].deltaNorm = commit
					? branchSummary[b].candidateDeltaNorm : 0;
			});
			var finalHash = liveHash(targets);
			/* Honest verified flag: exact value comparison */
			var rollbackVerified = commit ? null
				: !writeFailed && finalHash === snapHash &&
					rollbackExact(targets, snap);
			state.elapsedMs = nowMs() - state.startedAt;
			var trace = {
				version: VERSION, seed: settings.seed,
				operators: Object.keys(state.operatorCounts)
					.filter(function (op) {
						return state.operatorCounts[op] > 0;
					}),
				operatorCounts: state.operatorCounts,
				operatorCountsByBranch:
					state.operatorCountsByBranch,
				branches: branchSummary,
				objectiveComponentsBefore:
					state.baselineComponents,
				objectiveComponentsAfter: state.bestComponents,
				canaryComponentsBefore:
					state.baselineCanaryComponents,
				canaryComponentsAfter:
					state.bestCanaryComponents,
				edits: state.edits,
				targets: targets.map(function (t) {
					return { name: t.name, kind: t.kind,
						layer: t.layer, expert: t.expert,
						branch: t.branch, role: t.role,
						length: t.data.length };
				}),
				coordinatesEdited: totalCoords,
				totalWeights: fullLength,
				evaluations: state.evaluations,
				canaryEvaluations: state.canaryEvaluations,
				rejected: state.rejected,
				projections: state.projections,
				generations: state.generation,
				objectiveBefore: state.baseline,
				objectiveAfter: finalScore,
				canaryBefore: state.baselineCanary,
				canaryAfter: finalCanary,
				deltaNorm: commit ? deltaNorm : 0,
				candidateDeltaNorm: deltaNorm,
				maxDeltaNorm: settings.maxDeltaNorm,
				budgets: { maxEvaluations: settings.maxEvaluations,
					maxMs: settings.maxMs,
					ramBudgetBytes: settings.ramBudgetBytes,
					latencyBudgetMs: settings.latencyBudgetMs },
				budgetExhausted: state.budgetExhausted,
				committed: commit, cancelled: cancelled,
				rolledBack: !commit,
				rollbackVerified: rollbackVerified,
				snapshotHash: snapHash, finalHash: finalHash,
				evaluatorSource: state.evaluatorSource,
				path: fo.path || 'main-thread',
				elapsedMs: Math.round(state.elapsedMs * 100) / 100,
				ramEstimateBytes: ramEstimate,
				disclosures: { educational: DISCLOSURES.educational,
					local: DISCLOSURES.local },
			};
			trace.crc = crc32(canonical(trace));
			return {
				ok: true, committed: commit, cancelled: cancelled,
				disabled: !settings.enabled,
				ramOverBudget: state.ramOverBudget,
				objectiveBefore: state.baseline,
				objectiveAfter: finalScore,
				improvement: isFinite(finalScore) &&
					isFinite(state.baseline)
					? finalScore - state.baseline : 0,
				canaryBefore: state.baselineCanary,
				canaryAfter: finalCanary,
				deltaNorm: commit ? deltaNorm : 0,
				candidateDeltaNorm: deltaNorm,
				evaluations: state.evaluations,
				canaryEvaluations: state.canaryEvaluations,
				rejected: state.rejected,
				generations: state.generation,
				budgetExhausted: state.budgetExhausted,
				elapsedMs: trace.elapsedMs,
				rollbackVerified: rollbackVerified,
				snapshotHash: snapHash, finalHash: finalHash,
				branchDeltas: branchSummary,
				componentsBefore: state.baselineComponents,
				componentsAfter: state.bestComponents,
				canaryComponentsBefore:
					state.baselineCanaryComponents,
				canaryComponentsAfter:
					state.bestCanaryComponents,
				bestDelta: bestDelta, coords: coords,
				offsets: offsets, proofTrace: trace,
				path: trace.path,
				reason: commit ? 'committed: held-out improved, ' +
					'canary held'
					: cancelled ? 'cancelled: rolled back'
					: !settings.enabled ? 'disabled in settings'
					: state.ramOverBudget
						? 'RAM estimate over budget: no edits'
						: confirmationFailed
							? 'confirmation evaluation failed: rolled back'
							: writeFailed
								? 'write failed: rolled back'
								: !improved
									? 'no held-out improvement: rolled back'
									: 'canary regression beyond tolerance: rolled back',
			};
		};
		state.candidateView = candidateView;
		state.evaluate = evaluate;
		return state;
	}
	/* Synchronous bounded run (tests, small budgets). */
	function optimizeWeights(targets, options) {
		var opt = createOptimizer(targets, options);
		while (!opt.step(64)) { /* bounded by budgets */ }
		return opt.finish({ path: 'main-thread-sync' });
	}

	/* ---------------- idle session controller ---------------- */
	function scheduleIdle(fn, timeoutMs) {
		if (typeof global.requestIdleCallback === 'function') {
			return global.requestIdleCallback(function () { fn(); },
				{ timeout: timeoutMs || 250 });
		}
		return setTimeout(fn, 0);
	}
	function cancelIdle(handle) {
		if (typeof global.cancelIdleCallback === 'function' &&
			typeof handle === 'number') {
			try { global.cancelIdleCallback(handle); return; }
			catch (e) { /* fall through */ }
		}
		clearTimeout(handle);
	}
	/* Session: start/pause/resume/cancel, progress callback, */
	function createSession(targetsIn, options) {
		var o = options || {};
		var settings = normalizeSettings(o.settings || o);
		var onProgress = typeof o.onProgress === 'function'
			? o.onProgress : null;
		var session = {
			state: 'idle', path: 'main-thread-idle-fallback',
			result: null, _handle: null, _resolve: null,
			_optimizer: null, _cancelled: false,
			_pendingWorker: null,
		};
		function progress() {
			if (!onProgress || !session._optimizer) return;
			var opt = session._optimizer;
			onProgress({
				state: session.state, path: session.path,
				evaluations: opt.evaluations,
				maxEvaluations: settings.maxEvaluations,
				generation: opt.generation,
				bestScore: opt.bestScore,
				baseline: opt.baseline,
				elapsedMs: Math.round(nowMs() - opt.startedAt),
			});
		}
		function runChunks() {
			if (session.state !== 'running') return;
			var opt = session._optimizer;
			var chunkStart = nowMs();
			var evalsBefore = opt.evaluations;
			/* at least one generation per chunk, then yield */
			opt.step(1);
			while (!opt.done && nowMs() - chunkStart < settings.chunkMs &&
				opt.evaluations < settings.maxEvaluations - 1) {
				opt.step(Math.max(1, opt.populationSize));
				if (opt.evaluations === evalsBefore) break;
			}
			progress();
			if (opt.done) {
				session.state = 'done';
				session.result = opt.finish({
					cancelled: session._cancelled,
					path: session.path,
				});
				if (session._resolve) session._resolve(session.result);
				return;
			}
			session._handle = scheduleIdle(runChunks, 250);
		}
		function startMainThread(pathLabel) {
			session.path = pathLabel;
			session._optimizer = createOptimizer(targetsIn, o);
			session.state = 'running';
			session._handle = scheduleIdle(runChunks, 250);
		}
		session.start = function () {
			if (session.state === 'running' ||
				session.state === 'paused') return session.promise;
			/* Fresh run after done/cancel: no stale flags. */
			session._cancelled = false;
			session.result = null;
			session._optimizer = null;
			session._pendingWorker = null;
			session.promise = new Promise(function (resolve) {
				session._resolve = resolve;
			});
			if (settings.useWorker && typeof o.workerFactory ===
				'function' && o.evaluatorSource && o.evaluator) {
				try {
					var worker = o.workerFactory();
					session.path = 'worker';
					session.state = 'running';
					var targets = normalizeTargets(targetsIn);
					var snap = snapshotTargets(targets);
					var handleWorkerMessage = function (ev) {
						var msg = (ev && ev.data) || {};
						if (msg.type !== 'result' || !msg.deltas) {
							startMainThread(
								'worker-failed-main-thread-fallback');
							return;
						}
						/* Gate on the main thread: replay the */
						var opt = createOptimizer(targetsIn,
							Object.assign({}, o, {
								settings: Object.assign({}, settings, {
									maxEvaluations: 4,
								}),
								taskVectors: [msg.deltas.map(
									function (d) {
										return { name: d.name,
											data: b64ToF32(d.deltaB64) };
									})],
							}));
						session._optimizer = opt;
						opt.step(1); /* baseline + population */
						var flat = new Float32Array(opt.totalCoords);
						msg.deltas.forEach(function (d) {
							var ti = opt.targets.findIndex(
								function (t) { return t.name === d.name; });
							if (ti === -1) return;
							var full = b64ToF32(d.deltaB64);
							var idx = opt.coords[ti].indices;
							for (var k = 0; k < idx.length; k++) {
								flat[opt.offsets[ti] + k] =
									full[idx[k]] || 0;
							}
						});
						projectDelta(flat, settings.maxDeltaNorm);
						opt.evaluate(flat, 'task-vector');
						opt.done = true;
						session.state = 'done';
						session.result = opt.finish({
							cancelled: session._cancelled,
							path: 'worker',
						});
						if (session._resolve) {
							session._resolve(session.result);
						}
					};
					worker.onmessage = function (ev) {
						/* A worker result arriving while paused */
						if (session.state === 'paused') {
							session._pendingWorker =
								{ message: ev };
							return;
						}
						if (session.state !== 'running') return;
						handleWorkerMessage(ev);
					};
					worker.onerror = function () {
						if (session.state === 'paused') {
							session._pendingWorker = { error: true };
							return;
						}
						if (session.state !== 'running') return;
						startMainThread(
							'worker-failed-main-thread-fallback');
					};
					session._handleWorkerMessage = handleWorkerMessage;
					worker.postMessage({
						type: 'optimize',
						settings: settings,
						evaluatorSource: String(o.evaluatorSource),
						targets: snap.map(function (s) {
							return { name: s.name, kind: s.kind,
								rows: s.rows, cols: s.cols,
								dataB64: f32ToB64(s.data) };
						}),
					});
					return session.promise;
				} catch (e) {
					startMainThread(
						'worker-failed-main-thread-fallback');
					return session.promise;
				}
			}
			startMainThread(settings.useWorker
				? 'main-thread-idle-fallback (no worker factory/source)'
				: 'main-thread-idle-fallback');
			return session.promise;
		};
		session.pause = function () {
			if (session.state !== 'running') return false;
			session.state = 'paused';
			if (session._handle != null) cancelIdle(session._handle);
			progress();
			return true;
		};
		session.resume = function () {
			if (session.state !== 'paused') return false;
			session.state = 'running';
			var pending = session._pendingWorker;
			session._pendingWorker = null;
			if (pending && pending.error) {
				startMainThread(
					'worker-failed-main-thread-fallback');
			} else if (pending && session._handleWorkerMessage) {
				session._handleWorkerMessage(pending.message);
			} else {
				session._handle = scheduleIdle(runChunks, 250);
			}
			return true;
		};
		session.cancel = function () {
			if (session.state === 'done') return false;
			if (session.state === 'idle') {
				/* Cancel-before-start resets to a clean idle */
				session._cancelled = false;
				session.result = null;
				session._optimizer = null;
				session._pendingWorker = null;
				return false;
			}
			session._cancelled = true;
			session._pendingWorker = null;
			if (session._handle != null) cancelIdle(session._handle);
			if (session._optimizer) {
				session.state = 'done';
				session.result = session._optimizer.finish({
					cancelled: true, path: session.path,
				});
				if (session._resolve) session._resolve(session.result);
			} else {
				session.state = 'done';
				session.result = { ok: true, cancelled: true,
					committed: false, rolledBack: true,
					path: session.path };
				if (session._resolve) session._resolve(session.result);
			}
			return true;
		};
		return session;
	}

	/* ---------------- adapter export / import ---------------- */
	var SULORA_FIELDS = {
		'sulora-basis': 'basis', 'sulora-router': 'router',
		'sulora-subspaces': 'subspaces', 'sulora-subspace': 'subspaces',
		'sulora-scalars': 'scalars', 'chimera-gateW': 'gateW',
		'chimera-gateBias': 'gateBias',
		'chimera.sulora.basis': 'basis',
		'chimera.sulora.router': 'router',
		'chimera.sulora.subspaces': 'subspaces',
		'chimera.gate.gateW': 'gateW',
		'chimera.gate.gateBias': 'gateBias',
	};
	/* Export per-target deltas (current minus base snapshot). */
	function exportAdapterDelta(targetsIn, baseSnap, options) {
		var o = options || {};
		var targets = normalizeTargets(targetsIn);
		var baseByName = Object.create(null);
		var baseHasNames = false;
		(baseSnap || []).forEach(function (entry) {
			if (entry && entry.name != null) {
				baseHasNames = true;
				if (!(entry.name in baseByName)) {
					baseByName[entry.name] = entry;
				}
			}
		});
		var deltas = targets.map(function (t, ti) {
			var cur = targetFloat32(t);
			/* Match the base snapshot by name, not position: */
			var baseEntry = baseSnap
				? (baseHasNames ? baseByName[t.name] : baseSnap[ti])
				: null;
			if (baseSnap && baseHasNames && !baseEntry) {
				throw new Error('adapter base snapshot missing ' +
					t.name);
			}
			var base = baseEntry
				? baseEntry.data : new Float32Array(cur.length);
			if (base.length !== cur.length) {
				throw new Error('adapter base dimension mismatch: ' +
					t.name);
			}
			var delta = new Float32Array(cur.length);
			for (var i = 0; i < cur.length; i++) {
				delta[i] = cur[i] - base[i];
			}
			return { name: t.name, kind: t.kind, layer: t.layer,
				expert: t.expert, rows: t.rows, cols: t.cols,
				length: cur.length, deltaB64: f32ToB64(delta),
				deltaNorm: normOf(delta) };
		});
		var sulora = null;
		deltas.forEach(function (d) {
			var field = SULORA_FIELDS[d.name] ||
				SULORA_FIELDS[d.kind];
			if (field) {
				sulora = sulora || {};
				sulora[field] = d.deltaB64;
			}
		});
		var adapter = {
			magic: ADAPTER_MAGIC, version: VERSION,
			siteId: o.siteId || '', userId: o.userId || '',
			kind: 'weight-delta', sulora: sulora,
			suloraCarriesDeltas: true,
			deltas: deltas,
			proofTrace: o.proofTrace ? safeValue(o.proofTrace) : null,
			disclosures: { educational: DISCLOSURES.educational,
				local: DISCLOSURES.local },
		};
		adapter.crc = crc32(canonical(adapter));
		adapter.sizeBytes = 0;
		for (var i = 0; i < 4; i++) {
			var bytes = utf8Bytes(JSON.stringify(adapter));
			if (bytes === adapter.sizeBytes) break;
			adapter.sizeBytes = bytes;
		}
		return adapter;
	}
	/* Atomic, fail-closed: magic, version, CRC, site/user, */
	function importAdapterDelta(targetsIn, json, options) {
		var o = options || {};
		var reject = function (reason) {
			return { ok: false, imported: false, reason: reason };
		};
		var adapter;
		try {
			adapter = typeof json === 'string' ? JSON.parse(json) : json;
		} catch (e) { return reject('adapter is not valid JSON'); }
		if (!adapter || adapter.magic !== ADAPTER_MAGIC) {
			return reject('adapter magic mismatch');
		}
		if (adapter.version !== VERSION) {
			return reject('adapter version unsupported');
		}
		var sealed = Object.create(null);
		Object.keys(adapter).forEach(function (k) {
			if (k !== 'crc' && k !== 'sizeBytes') sealed[k] = adapter[k];
		});
		if (crc32(canonical(sealed)) !== adapter.crc) {
			return reject('adapter CRC mismatch');
		}
		if (o.siteId != null && adapter.siteId !== o.siteId) {
			return reject('adapter siteId mismatch');
		}
		if (o.userId != null && adapter.userId !== o.userId) {
			return reject('adapter userId mismatch');
		}
		if (!Array.isArray(adapter.deltas) || !adapter.deltas.length) {
			return reject('adapter has no deltas');
		}
		var scale = o.scale == null ? 1 : Number(o.scale);
		if (!isFinite(scale)) return reject('scale non-finite');
		var targets;
		try { targets = normalizeTargets(targetsIn); }
		catch (e2) { return reject(String(e2.message || e2)); }
		var byName = Object.create(null);
		targets.forEach(function (t) { byName[t.name] = t; });
		/* Validate and aggregate EVERYTHING before writing: */
		var aggregated = Object.create(null);
		var order = [];
		try {
			adapter.deltas.forEach(function (d) {
				if (!d || typeof d !== 'object') {
					throw new Error('adapter delta not an object');
				}
				var t = byName[d.name];
				if (!t) throw new Error('unknown target ' + d.name);
				if (d.length !== t.data.length) {
					throw new Error('dimension mismatch ' + d.name);
				}
				var delta = b64ToF32(d.deltaB64, t.data.length);
				if (!aggregated[t.name]) {
					aggregated[t.name] = {
						target: t,
						delta: new Float64Array(t.data.length),
					};
					order.push(t.name);
				}
				var agg = aggregated[t.name].delta;
				for (var i = 0; i < delta.length; i++) {
					agg[i] += scale * delta[i];
					if (!isFinite(agg[i])) {
						throw new Error('delta overflow for ' + t.name);
					}
				}
			});
		} catch (e3) { return reject(String(e3.message || e3)); }
		var entries = order.map(function (name) {
			return aggregated[name];
		});
		/* Per-branch budgets: enforced for chimera imports */
		var settings = normalizeSettings(o.settings || {});
		var enforceBudget = !!o._enforceBranchBudget ||
			(o.settings && (o.settings.branchBudget != null ||
				o.settings.branchBudgets != null));
		if (enforceBudget) {
			var branchSq = Object.create(null);
			entries.forEach(function (entry) {
				var branch = entry.target.branch ||
					entry.target.kind || 'default';
				var sq = 0;
				for (var i = 0; i < entry.delta.length; i++) {
					sq += entry.delta[i] * entry.delta[i];
				}
				branchSq[branch] = (branchSq[branch] || 0) + sq;
			});
			var over = Object.keys(branchSq).filter(function (b) {
				var cap = settings.branchBudgets[b] != null
					? settings.branchBudgets[b]
					: CHIMERA_MEMORY_BRANCHES.indexOf(b) !== -1
						? settings.branchBudget : null;
				return cap != null &&
					Math.sqrt(branchSq[b]) > cap + 1e-6;
			});
			if (over.length) {
				return reject('branch budget exceeded: ' +
					over.join(','));
			}
		}
		/* Result validation: finite (no Float32 overflow) */
		var planned = [];
		for (var ei = 0; ei < entries.length; ei++) {
			var entry2 = entries[ei];
			var cur = targetFloat32(entry2.target);
			var next = new Float32Array(cur.length);
			for (var j = 0; j < cur.length; j++) {
				var v = cur[j] + entry2.delta[j];
				next[j] = v;
				if (!isFinite(v) || !isFinite(next[j])) {
					return reject('import result overflow for ' +
						entry2.target.name);
				}
				if (entry2.target.clamp &&
					(next[j] < entry2.target.clamp[0] - 1e-6 ||
						next[j] > entry2.target.clamp[1] + 1e-6)) {
					return reject('import result outside clamp for ' +
						entry2.target.name);
				}
			}
			planned.push({ target: entry2.target, next: next });
		}
		/* Atomic write: snapshot first; an onWrite throw */
		var before = snapshotTargets(targets);
		try {
			planned.forEach(function (plan) {
				writeTarget(plan.target, plan.next);
			});
		} catch (e4) {
			try { restoreSnapshot(targets, before); }
			catch (e5) { /* rejection below still reports */ }
			return reject('import write failed: ' +
				String(e4.message || e4));
		}
		return { ok: true, imported: true,
			targets: planned.map(function (plan) {
				return plan.target.name;
			}),
			sizeBytes: adapter.sizeBytes ||
				utf8Bytes(JSON.stringify(adapter)) };
	}

	/* ---------------- persistence ---------------- */
	function MemoryStorage() { this._map = Object.create(null); }
	MemoryStorage.prototype.get = function (k) {
		return Promise.resolve(
			Object.prototype.hasOwnProperty.call(this._map, k)
				? this._map[k] : null);
	};
	MemoryStorage.prototype.set = function (k, v) {
		this._map[k] = String(v);
		return Promise.resolve(true);
	};
	MemoryStorage.prototype.remove = function (k) {
		delete this._map[k];
		return Promise.resolve(true);
	};
	var sharedMemory = new MemoryStorage();
	var DB_NAME = 'stanpress-ai-frontier-weights';
	function idbOpen() {
		return new Promise(function (resolve) {
			try {
				if (!global.indexedDB) return resolve(null);
				var req = global.indexedDB.open(DB_NAME, 1);
				req.onupgradeneeded = function () {
					req.result.createObjectStore('kv');
				};
				req.onsuccess = function () { resolve(req.result); };
				req.onerror = function () { resolve(null); };
			} catch (e) { resolve(null); }
		});
	}
	function idbOp(mode, fn) {
		return idbOpen().then(function (db) {
			if (!db) return null;
			return new Promise(function (resolve) {
				try {
					var tx = db.transaction('kv', mode);
					var req = fn(tx.objectStore('kv'));
					tx.oncomplete = function () {
						resolve(req ? req.result : true);
					};
					tx.onerror = function () { resolve(null); };
				} catch (e) { resolve(null); }
			});
		});
	}
	/* Injected storage may be {get,set,remove} (sync or async) */
	function wrapStorage(storage) {
		if (!storage) {
			return {
				backend: 'indexeddb>localstorage>memory',
				get: function (k) {
					return idbOp('readonly', function (s) {
						return s.get(k);
					}).then(function (v) {
						if (v != null) return v;
						try {
							var ls = global.localStorage &&
								global.localStorage.getItem(
									'stanpress-weights-' + k);
							if (ls != null) return ls;
						} catch (e) { /* memory below */ }
						return sharedMemory.get(k);
					});
				},
				set: function (k, v) {
					return idbOp('readwrite', function (s) {
						return s.put(v, k);
					}).then(function (ok) {
						if (ok) return true;
						try {
							global.localStorage.setItem(
								'stanpress-weights-' + k, v);
							return true;
						} catch (e) { return sharedMemory.set(k, v); }
					});
				},
				remove: function (k) {
					return idbOp('readwrite', function (s) {
						return s.delete(k);
					}).then(function () {
						try {
							global.localStorage.removeItem(
								'stanpress-weights-' + k);
						} catch (e) { /* ignore */ }
						return sharedMemory.remove(k);
					});
				},
			};
		}
		if (typeof storage.getItem === 'function') {
			return {
				backend: 'localstorage-like',
				get: function (k) {
					return Promise.resolve(storage.getItem(k));
				},
				set: function (k, v) {
					storage.setItem(k, v);
					return Promise.resolve(true);
				},
				remove: function (k) {
					storage.removeItem(k);
					return Promise.resolve(true);
				},
			};
		}
		return {
			backend: 'injected',
			get: function (k) {
				return Promise.resolve(storage.get(k));
			},
			set: function (k, v) {
				return Promise.resolve(storage.set(k, v))
					.then(function () { return true; });
			},
			remove: function (k) {
				return storage.remove
					? Promise.resolve(storage.remove(k))
						.then(function () { return true; })
					: Promise.resolve(false);
			},
		};
	}
	var MAX_PERSIST_BYTES = 4 * 1024 * 1024;
	function sealState(state) {
		var body = JSON.stringify(state);
		return JSON.stringify({ magic: STATE_MAGIC, version: VERSION,
			crc: crc32(body), body: body });
	}
	function unsealState(text) {
		try {
			var outer = JSON.parse(text);
			if (!outer || outer.magic !== STATE_MAGIC) return null;
			if (outer.version !== VERSION) return null;
			if (crc32(outer.body) !== outer.crc) return null;
			return JSON.parse(outer.body);
		} catch (e) { return null; }
	}
	function saveState(storage, key, state, options) {
		var o = options || {};
		var text = sealState(state);
		var bytes = utf8Bytes(text);
		var capNum = o.maxBytes == null ? NaN : Number(o.maxBytes);
		var cap = isFinite(capNum) && capNum > 0
			? Math.floor(capNum) : MAX_PERSIST_BYTES;
		if (bytes > cap) {
			return Promise.resolve({ ok: false, bytes: bytes,
				capBytes: cap,
				reason: 'state exceeds bounded cap' });
		}
		var store = wrapStorage(storage);
		return store.set(key || 'session', text).then(function (ok) {
			return { ok: !!ok, bytes: bytes, backend: store.backend };
		});
	}
	function loadState(storage, key) {
		var store = wrapStorage(storage);
		return store.get(key || 'session').then(function (text) {
			if (!text) return { ok: false, state: null,
				reason: 'not found' };
			var state = unsealState(text);
			if (!state) return { ok: false, state: null,
				reason: 'corrupt or unsupported state (fail-closed)' };
			return { ok: true, state: state, backend: store.backend };
		});
	}

	function estimateResidentBytes(targetsIn, settingsIn) {
		var settings = normalizeSettings(settingsIn);
		var full = 0;
		(targetsIn || []).forEach(function (t) {
			var raw = t.data || t.weights || t.array || [];
			full += raw.length || 0;
		});
		var coords = Math.min(full, settings.maxCoordinates);
		return {
			total: full * 8 + settings.populationSize * coords * 4 +
				coords * 8 + 65536,
			snapshotBytes: full * 4, viewBytes: full * 4,
			populationBytes: settings.populationSize * coords * 4,
			coordinates: coords, totalWeights: full,
		};
	}

	var api = {
		version: VERSION,
		DEFAULTS: DEFAULTS,
		normalizeSettings: normalizeSettings,
		settingsFromGlobalConfig: settingsFromGlobalConfig,
		DISCLOSURES: DISCLOSURES,
		DISCLOSURE: DISCLOSURES.educational + ' ' + DISCLOSURES.local,
		ASSET_INFO: {
			version: VERSION,
			module: 'stanpress-ai-frontier-weights.js',
			lazy: true, clientSideOnly: true, serverExecution: false,
			gguf: false, seed: false, safetyFilters: false,
			securityGuardsOnly: true,
			mechanisms: ['weight-space-evolutionary-search',
				'gradient-finite-difference-step',
				'consolidation-gate-rollback',
				'adapter-delta-export-import',
				'chimera-memory-layer-programming',
				'per-branch-delta-budgets',
				'memory-fixture-objective'],
			benchmarkProtocol: 'only when ordered: pre-memory ' +
				'preset off, post-memory preset 9b',
		},
		OPERATORS: OPERATORS,
		mulberry32: mulberry32,
		crc32: crc32,
		hashTargets: hashTargets,
		normalizeTargets: normalizeTargets,
		snapshotTargets: snapshotTargets,
		targetsFromReasoningCore: targetsFromReasoningCore,
		targetsFromBrain: targetsFromBrain,
		/* Chimera Memory Layer programming */
		CHIMERA_MEMORY_BRANCHES: CHIMERA_MEMORY_BRANCHES,
		CHIMERA_OBJECTIVE_WEIGHTS: CHIMERA_OBJECTIVE_WEIGHTS,
		chimeraParamSpec: chimeraParamSpec,
		chimeraBranchInventory: chimeraBranchInventory,
		targetsFromChimera: targetsFromChimera,
		applyChimeraBranchEdit: applyChimeraBranchEdit,
		makeChimeraMemoryFixtures: makeChimeraMemoryFixtures,
		makeChimeraMemoryEvaluator: makeChimeraMemoryEvaluator,
		chimeraObjectiveScore: chimeraObjectiveScore,
		optimizeChimeraMemory: optimizeChimeraMemory,
		createChimeraMemorySession: createChimeraMemorySession,
		exportChimeraDelta: exportChimeraDelta,
		importChimeraDelta: importChimeraDelta,
		persistChimeraDelta: persistChimeraDelta,
		restoreChimeraDelta: restoreChimeraDelta,
		/* operators */
		scaleWeights: scaleWeights,
		lowRankDelta: lowRankDelta,
		makeLowRankDelta: makeLowRankDelta,
		suloraEdit: suloraEdit,
		softmax: softmax,
		ternaryQuantize: ternaryQuantize,
		tuneTernaryThreshold: tuneTernaryThreshold,
		pruneWeights: pruneWeights,
		taskVectorArithmetic: taskVectorArithmetic,
		importanceScores: importanceScores,
		selectCoordinates: selectCoordinates,
		projectDelta: projectDelta,
		/* objective + search */
		makeDefaultEvaluator: makeDefaultEvaluator,
		createOptimizer: createOptimizer,
		optimizeWeights: optimizeWeights,
		createSession: createSession,
		scheduleIdle: scheduleIdle,
		/* adapter + persistence */
		exportAdapterDelta: exportAdapterDelta,
		importAdapterDelta: importAdapterDelta,
		MemoryStorage: MemoryStorage,
		saveState: saveState,
		loadState: loadState,
		sealState: sealState,
		unsealState: unsealState,
		estimateResidentBytes: estimateResidentBytes,
	};
	global.StanPressAIFrontierWeights = api;
	if (typeof module !== 'undefined' && module.exports) {
		module.exports = api;
	}
})(typeof window !== 'undefined' ? window : globalThis);
