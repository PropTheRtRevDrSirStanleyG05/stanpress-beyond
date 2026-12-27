/**
 * Orion-Synthexis ML/brain module (lazy-loaded) by STANBEYOND.
 *
 * Faithful JS ports of Synthexis KeimKern Studio (MIT, Stanley Garland)
 * mechanisms, CPU math only, deterministic seeded RNGs, bounded inputs
 * (oversized/malformed inputs decline with null / throw on shape abuse
 * in the gradient APIs, mirroring the Rust Result/Option contracts):
 *  - pseudo_sweep_ml.rs: online logistic/perceptron/passive-aggressive/
 *    FTRL/Pegasos-SVM, kNN, Gaussian+multinomial NB, regression tree,
 *    random forest, GBDT, GMM-EM, DBSCAN, spectral clustering, label
 *    propagation, isolation forest, kernel ridge/GP, conformal,
 *    isotonic, Platt, Mahalanobis-OOD, drift PSI/KL/JS, HMM
 *    (forward/posterior/Viterbi/Baum-Welch), Kalman 1-D + constant-
 *    velocity + RTS smoother, particle filter, Beta/Dirichlet
 *    posteriors, LinUCB, Q-learning, simulated annealing/tabu/PSO/
 *    differential evolution/sep-CMA-lite, LP simplex, symbolic
 *    regression, hyperplane LSH, t-digest, reservoir sampling,
 *    FFT/IFFT, DCT/IDCT, Haar DWT, autocorrelation/PACF, plus the
 *    answer() prefix dispatcher (sweepMlAnswer) with sweep-faithful
 *    Bloom/Count-Min/HyperLogLog/MinHash sketches (reason module
 *    carries its own variants; the dispatcher needs Rust hash64).
 *  - pseudo_more_ml.rs: anomaly (MAD/IQR), Holt forecast, user-user
 *    collaborative filtering, char-trigram language ID (en/es/fr/de/pt),
 *    LDA collapsed Gibbs, k-means (answer form), PCA power iteration,
 *    order-2 PPM. (PageRank/shortest-path already in reason module.)
 *  - pseudo_sweep_nlp.rs: Porter stemmer, syllables, readability,
 *    rule/lexicon POS, gazetteer NER, chunking, heuristic NLI, stance,
 *    claim, emotion, rhyme/meter, thesaurus, dictionary translation
 *    (es/fr/de, unknown words marked), cloze, cyclomatic/clone-hash/
 *    dead-code/big-O/api-diff, semver, license/secret scan,
 *    SQL/regex explain, JSONPath, CSV profile, image histogram/
 *    dominant color, average hash, pitch/VAD/tempo, palette/harmony,
 *    ReAct/ToT/debate plan scaffolds, PII redaction, fairness metrics,
 *    Laplace DP noise. Lexicon tables are the Rust tables verbatim.
 *  - pseudo_tools.rs client parts: tool specs/validation/argument
 *    extraction, adaptive intent routing (Beta reliability + UCB),
 *    slot-filling session, chaining plans, result verification,
 *    query planning/refinement, source-credibility scoring and
 *    credibility-ranked extractive synthesis over supplied results,
 *    MCP catalog (discover/build/parse/execute over a host
 *    transport), rank_with_context, and the api_* JSON seams.
 *    NO server fetch: fetch_and_summarize stays out (static
 *    hosting); execution/fetching stay host seams.
 *  - pseudo_multimodal.rs + pseudo_more_media.rs browser seams:
 *    image/audio/table/chart statistics from plain arrays, typed
 *    arrays, ImageData-like {width,height,data} and File metadata;
 *    Sobel/template match, spectral fingerprint, CSV cleaning,
 *    ASCII/SVG charts, physics closed forms, the answer() prefix
 *    dispatcher (multimodalAnswer) with its text wrappers, and a
 *    pure-JS PNM/BMP/PNG decode_image (decodeImage; full PNG
 *    decoder). JPEG bytes and file: payloads decline here: browser
 *    JPEG decoding is async-only and this API is synchronous, and
 *    static hosting has no filesystem.
 *  - entity_graph.rs: bounded assertion graph, conflicts, paths,
 *    as-of query, KEIMGR1 checksummed serialize/deserialize.
 *  - pseudo_brain.rs pending parts: widening, predictive coding,
 *    teacher distiller, negative memory, verifier-gated RSI, skill
 *    graph, MAP-Elites, denoising rewrite, discourse plan/style/
 *    coreference, protected spans, finalize candidate-vary bottleneck
 *    (StanPressAIFluency Voice/vary when that lazy module is loaded,
 *    looked up dynamically; local deterministic vary as fallback),
 *    consolidation/
 *    curriculum, KEIMBRN1-compatible versioned brain-state
 *    serialize/deserialize + IndexedDB/localStorage persistence
 *    (on-device only). Core HDC/CfC/DEQ/Titans/ESN/hypernetwork/
 *    MCTS/calibration/Brain.process stay in stanpress-ai.js and are
 *    reused via global.StanPressAI when present, never duplicated;
 *    a formula-identical HDC fallback keeps this module standalone.
 *  - pseudo_hypernet.rs: DIM=128 bipolar-HDC specialist mix.
 *  - pseudo_corpus.rs client parts: corpus-style BM25 (k1=1.2,
 *    b=0.45, title boost, light stemmer) over a knowledge pack,
 *    mc_bonus/mc_components and fact_answer with the Rust thresholds.
 *  - jepa.rs / jepa_bridge.rs CPU math: latent Predictor + analytic
 *    SGD training (caller-driven uncapped updates/batch/pairs as in
 *    Rust, deterministic seed, chunked-async form with progress +
 *    cancellation for large in-browser runs), residual predictor, SIGReg,
 *    ridge adapter, EMA, state predictor, masked-span JEPA, energy
 *    gate, alignment loss/grad, switch detector.
 *  - Mixer backward passes (gated_delta.rs, rosa.rs adapter grads,
 *    state_matrix.rs BPTT, sulora.rs): analytic gradient math for
 *    the forwards in stanpress-ai-reason.js, finite-difference
 *    checked in tests. Gradient clipping at 5.0 on apply, as Rust.
 *    These reason/ml mixer ports are the Rust-parity reference
 *    implementations (library-only); the production Chimera layer
 *    is the composed gated branch mix in stanpress-ai.js core,
 *    wired into Brain.process and MlBrain.finalizeAnswer below;
 *    calculator grounding (core CalculatorGrounding) also runs
 *    in finalizeAnswer: gate + latent + Titans traces,
 *    trained from verified traces via TeacherDistiller, and
 *    persisted in the KEIMBRN1 chimera tail (on-device only).
 *
 * Unified architecture: there is ONE executive (MlBrain over the
 * core Brain). Harness layered retrieval, KnowledgeBase tiers,
 * identity answers and every other answer surface are input
 * surfaces feeding candidate text into the same executive
 * selection (finalizeAnswer / selectAnswer) — calculator gate,
 * CfC/DEQ/Chimera/reasoning bottleneck, latent/uncertainty/
 * reasoning candidate scoring, calibrated confidence. No surface
 * is a separate path bypassing the executive; a realm where this
 * module is not loaded runs the degraded core-only form of the
 * same contract and says so in attribution.
 *
 * Honest scope: heuristic NLP/media answers say what they are and
 * carry heuristic confidence; no vision model, OCR engine or ASR is
 * claimed. Nothing here makes a network request.
 * GPL-2.0-or-later (part of StanPress Beyond); mechanisms MIT.
 */
(function (global) {
	'use strict';

	var Core = global.StanPressAI || null;

	/* ---------------------------------------------------------- utils */
	function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
	function isNum(v) { return typeof v === 'number' && isFinite(v); }
	function sigmoid(x) {
		if (x >= 0) return 1 / (1 + Math.exp(-x));
		var e = Math.exp(x); return e / (1 + e);
	}
	function dot(a, b) { var s = 0; for (var i = 0; i < Math.min(a.length, b.length); i++) s += a[i] * b[i]; return s; }
	function mean(v) { return v.length ? v.reduce(function (s, x) { return s + x; }, 0) / v.length : 0; }
	function dist2(a, b) { var s = 0; for (var i = 0; i < Math.min(a.length, b.length); i++) { var d = a[i] - b[i]; s += d * d; } return s; }
	function fmtNum(v) {
		if (!isFinite(v)) return String(v);
		if (Math.abs(v - Math.round(v)) < 1e-9 && Math.abs(v) < 1e15) return String(Math.round(v));
		return String(parseFloat(v.toFixed(6)));
	}
	function ans(text, confidence, mechanism) {
		return { text: text, confidence: clamp(confidence, 0, 1), mechanism: mechanism };
	}
	var MASK64 = (1n << 64n) - 1n;
	/** pseudo_sweep_ml.rs Rng: xorshift64* (seed 0 -> golden constant). */
	function Rng(seed) {
		var s = BigInt(seed == null ? 0 : seed) & MASK64;
		this.state = s === 0n ? 0x9E3779B97F4A7C15n : s;
	}
	Rng.prototype.nextU64 = function () {
		var x = this.state;
		x ^= x >> 12n; x ^= (x << 25n) & MASK64; x ^= x >> 27n;
		this.state = x & MASK64;
		return (this.state * 0x2545F4914F6CDD1Dn) & MASK64;
	};
	Rng.prototype.f64 = function () { return Number(this.nextU64() >> 11n) / 9007199254740992; };
	Rng.prototype.range = function (lo, hi) { return lo + this.f64() * (hi - lo); };
	Rng.prototype.usize = function (n) { return Number(this.nextU64() % BigInt(Math.max(1, n))); };
	Rng.prototype.normal = function () {
		var u1 = Math.max(this.f64(), 1e-12), u2 = this.f64();
		return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
	};
	Rng.prototype.shuffle = function (v) {
		for (var i = v.length - 1; i >= 1; i--) {
			var j = this.usize(i + 1), t = v[i]; v[i] = v[j]; v[j] = t;
		}
		return v;
	};
	/** jepa.rs Rng: splitmix64 stream. */
	function SplitmixRng(seed) { this.state = BigInt(seed == null ? 0 : seed) & MASK64; }
	SplitmixRng.prototype.nextU64 = function () {
		this.state = (this.state + 0x9e3779b97f4a7c15n) & MASK64;
		var z = this.state;
		z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
		z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
		return (z ^ (z >> 31n)) & MASK64;
	};
	SplitmixRng.prototype.below = function (n) { return Number(this.nextU64() % BigInt(Math.max(1, n))); };
	SplitmixRng.prototype.unit = function () { return Number(this.nextU64() >> 11n) / 9007199254740992; };
	SplitmixRng.prototype.gauss = function () {
		var u1 = Math.max(this.unit(), 1e-12), u2 = this.unit();
		return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
	};

	/* ------------------------------------------------- linear algebra */
	/* pseudo_sweep_ml.rs solve/inverse/matvec/cholesky/jacobi_eigen. */
	function solve(aIn, bIn) {
		var n = bIn.length;
		if (!n || aIn.length !== n || aIn.some(function (r) { return r.length !== n; })) return null;
		var a = aIn.map(function (r) { return r.slice(); }), b = bIn.slice();
		for (var col = 0; col < n; col++) {
			var piv = col;
			for (var i = col + 1; i < n; i++) if (Math.abs(a[i][col]) > Math.abs(a[piv][col])) piv = i;
			if (Math.abs(a[piv][col]) < 1e-12) return null;
			var ta = a[col]; a[col] = a[piv]; a[piv] = ta;
			var tb = b[col]; b[col] = b[piv]; b[piv] = tb;
			for (var row = 0; row < n; row++) {
				if (row === col) continue;
				var f = a[row][col] / a[col][col];
				if (f !== 0) {
					for (var k = col; k < n; k++) a[row][k] -= f * a[col][k];
					b[row] -= f * b[col];
				}
			}
		}
		return b.map(function (v, i) { return v / a[i][i]; });
	}
	function inverse(aIn) {
		var n = aIn.length;
		if (!n || aIn.some(function (r) { return r.length !== n; })) return null;
		var a = aIn.map(function (r, i) {
			return r.slice().concat(Array.from({ length: n }, function (_, j) { return i === j ? 1 : 0; }));
		});
		for (var col = 0; col < n; col++) {
			var piv = col;
			for (var i = col + 1; i < n; i++) if (Math.abs(a[i][col]) > Math.abs(a[piv][col])) piv = i;
			if (Math.abs(a[piv][col]) < 1e-12) return null;
			var t = a[col]; a[col] = a[piv]; a[piv] = t;
			var d = a[col][col];
			for (var k = 0; k < 2 * n; k++) a[col][k] /= d;
			for (var row = 0; row < n; row++) {
				if (row === col) continue;
				var f = a[row][col];
				if (f !== 0) for (var j = 0; j < 2 * n; j++) a[row][j] -= f * a[col][j];
			}
		}
		return a.map(function (r) { return r.slice(n); });
	}
	function matvec(a, x) { return a.map(function (r) { return dot(r, x); }); }
	/** Cholesky L (A = L L^T) with jitter retries; returns {l, logdet}. */
	function cholesky(aIn) {
		var n = aIn.length;
		for (var attempt = 0; attempt < 6; attempt++) {
			var jitter = attempt === 0 ? 0 : 1e-10 * Math.pow(10, attempt);
			var l = Array.from({ length: n }, function () { return new Array(n).fill(0); });
			var ok = true;
			for (var i = 0; i < n && ok; i++) {
				for (var j = 0; j <= i; j++) {
					var s = aIn[i][j] + (i === j ? jitter : 0);
					for (var k = 0; k < j; k++) s -= l[i][k] * l[j][k];
					if (i === j) {
						if (s <= 0) { ok = false; break; }
						l[i][j] = Math.sqrt(s);
					} else l[i][j] = s / l[j][j];
				}
			}
			if (ok) {
				var logdet = 0;
				for (var m = 0; m < n; m++) logdet += Math.log(l[m][m]);
				return { l: l, logdet: 2 * logdet };
			}
		}
		return null;
	}
	/** Symmetric eigendecomposition, cyclic Jacobi. Eigenvalues desc;
	 * vectors[i] is the eigenvector for values[i]. */
	function jacobiEigen(aIn) {
		var n = aIn.length;
		var a = aIn.map(function (r) { return r.slice(); });
		var v = Array.from({ length: n }, function (_, i) {
			return Array.from({ length: n }, function (_, j) { return i === j ? 1 : 0; });
		});
		for (var sweep = 0; sweep < 100; sweep++) {
			var off = 0;
			for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) if (i !== j) off += a[i][j] * a[i][j];
			if (Math.sqrt(off) < 1e-12) break;
			for (var p = 0; p < n; p++) for (var q = p + 1; q < n; q++) {
				if (Math.abs(a[p][q]) < 1e-14) continue;
				var theta = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
				var c = Math.cos(theta), s = Math.sin(theta), k, akp, akq, apk, aqk, vkp, vkq;
				for (k = 0; k < n; k++) { akp = a[k][p]; akq = a[k][q]; a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq; }
				for (k = 0; k < n; k++) { apk = a[p][k]; aqk = a[q][k]; a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk; }
				for (k = 0; k < n; k++) { vkp = v[k][p]; vkq = v[k][q]; v[k][p] = c * vkp - s * vkq; v[k][q] = s * vkp + c * vkq; }
			}
		}
		var idx = Array.from({ length: n }, function (_, i) { return i; })
			.sort(function (x, y) { return a[y][y] - a[x][x]; });
		return {
			values: idx.map(function (i) { return a[i][i]; }),
			vectors: idx.map(function (i) { return Array.from({ length: n }, function (_, k) { return v[k][i]; }); }),
		};
	}
	/** k-means, farthest-point init + Lloyd (pseudo_sweep_ml.rs).
	 * Returns {labels, centers, inertia}. */
	function kmeansCore(points, k, iters) {
		var n = points.length;
		k = clamp(k, 1, Math.max(1, n));
		var centers = [points[0].slice()];
		while (centers.length < k) {
			var bestI = 0, bestD = -Infinity;
			for (var i = 0; i < n; i++) {
				var d = Math.min.apply(null, centers.map(function (c) { return dist2(points[i], c); }));
				if (d >= bestD) { bestD = d; bestI = i; } // Rust max_by: last max wins
			}
			centers.push(points[bestI].slice());
		}
		var labels = new Array(n).fill(0);
		for (var it = 0; it < Math.max(1, iters || 100); it++) {
			var changed = false;
			for (var i2 = 0; i2 < n; i2++) {
				var best = 0, bd = Infinity;
				for (var c2 = 0; c2 < k; c2++) {
					var dd = dist2(points[i2], centers[c2]);
					if (dd < bd) { bd = dd; best = c2; }
				}
				if (best !== labels[i2]) { labels[i2] = best; changed = true; }
			}
			var dim = points[0].length;
			var sums = Array.from({ length: k }, function () { return new Array(dim).fill(0); });
			var counts = new Array(k).fill(0);
			points.forEach(function (p, pi) {
				counts[labels[pi]]++;
				for (var d2 = 0; d2 < dim; d2++) sums[labels[pi]][d2] += p[d2];
			});
			for (var c3 = 0; c3 < k; c3++) {
				if (counts[c3] > 0) centers[c3] = sums[c3].map(function (s) { return s / counts[c3]; });
			}
			if (!changed) break;
		}
		var inertia = points.reduce(function (s, p, i) { return s + dist2(p, centers[labels[i]]); }, 0);
		return { labels: labels, centers: centers, inertia: inertia };
	}

	/* --------------------------------------- online linear classifiers */
	/* Binary labels 0/1; true per-sample online updates. */
	function OnlineLogistic(dim, lr, l2) {
		this.w = new Array(dim).fill(0); this.b = 0;
		this.lr = lr == null ? 0.5 : lr; this.l2 = l2 || 0; this.steps = 0;
	}
	OnlineLogistic.prototype.predictProba = function (x) { return sigmoid(dot(this.w, x) + this.b); };
	OnlineLogistic.prototype.update = function (x, y) {
		this.steps++;
		var eta = this.lr / Math.sqrt(1 + 0.01 * this.steps);
		var err = this.predictProba(x) - y;
		for (var i = 0; i < this.w.length; i++) this.w[i] -= eta * (err * x[i] + this.l2 * this.w[i]);
		this.b -= eta * err;
	};
	OnlineLogistic.prototype.train = function (xs, ys, epochs) {
		for (var e = 0; e < epochs; e++) for (var i = 0; i < xs.length; i++) this.update(xs[i], ys[i]);
		return this;
	};
	function Perceptron(dim) {
		this.w = new Array(dim).fill(0); this.b = 0;
		this.avgW = new Array(dim).fill(0); this.avgB = 0; this.steps = 0; this.mistakes = 0;
	}
	Perceptron.prototype.score = function (x) { return dot(this.w, x) + this.b; };
	Perceptron.prototype.averagedScore = function (x) {
		if (!this.steps) return this.score(x);
		return dot(this.avgW, x) / this.steps + this.avgB / this.steps;
	};
	Perceptron.prototype.update = function (x, y01) {
		var y = y01 > 0.5 ? 1 : -1;
		if (y * this.score(x) <= 0) {
			this.mistakes++;
			for (var i = 0; i < this.w.length; i++) this.w[i] += y * x[i];
			this.b += y;
		}
		this.steps++;
		for (var j = 0; j < this.w.length; j++) this.avgW[j] += this.w[j];
		this.avgB += this.b;
	};
	Perceptron.prototype.train = function (xs, ys, epochs) {
		for (var e = 0; e < epochs; e++) for (var i = 0; i < xs.length; i++) this.update(xs[i], ys[i]);
		return this;
	};
	function PassiveAggressive(dim, c) {
		this.w = new Array(dim).fill(0); this.b = 0; this.c = c == null ? 1 : c;
	}
	PassiveAggressive.prototype.score = function (x) { return dot(this.w, x) + this.b; };
	PassiveAggressive.prototype.update = function (x, y01) {
		var y = y01 > 0.5 ? 1 : -1;
		var loss = Math.max(0, 1 - y * this.score(x));
		if (loss > 0) {
			var tau = Math.min(loss / (dot(x, x) + 1), this.c);
			for (var i = 0; i < this.w.length; i++) this.w[i] += tau * y * x[i];
			this.b += tau * y;
		}
	};
	PassiveAggressive.prototype.train = function (xs, ys, epochs) {
		for (var e = 0; e < epochs; e++) for (var i = 0; i < xs.length; i++) this.update(xs[i], ys[i]);
		return this;
	};
	function Ftrl(dim, alpha, l1, l2) {
		this.z = new Array(dim + 1).fill(0); this.n = new Array(dim + 1).fill(0);
		this.alpha = alpha == null ? 0.1 : alpha; this.beta = 1;
		this.l1 = l1 || 0; this.l2 = l2 || 0;
	}
	Ftrl.prototype.weights = function () {
		var self = this;
		return this.z.map(function (z, i) {
			var l1 = i + 1 === self.z.length ? 0 : self.l1;
			if (Math.abs(z) <= l1) return 0;
			return -(z - Math.sign(z) * l1) / ((self.beta + Math.sqrt(self.n[i])) / self.alpha + self.l2);
		});
	};
	Ftrl.prototype.predictProba = function (x) {
		var w = this.weights();
		return sigmoid(dot(w.slice(0, x.length), x) + w[x.length]);
	};
	Ftrl.prototype.update = function (x, y) {
		var w = this.weights();
		var p = sigmoid(dot(w.slice(0, x.length), x) + w[x.length]);
		var g0 = p - y;
		for (var i = 0; i <= x.length; i++) {
			var xi = i < x.length ? x[i] : 1;
			var g = g0 * xi;
			var sigma = (Math.sqrt(this.n[i] + g * g) - Math.sqrt(this.n[i])) / this.alpha;
			this.z[i] += g - sigma * w[i];
			this.n[i] += g * g;
		}
	};
	Ftrl.prototype.train = function (xs, ys, epochs) {
		for (var e = 0; e < epochs; e++) for (var i = 0; i < xs.length; i++) this.update(xs[i], ys[i]);
		return this;
	};
	function PegasosSvm(dim, lambda) {
		this.w = new Array(dim).fill(0); this.b = 0;
		this.lambda = Math.max(lambda == null ? 0.01 : lambda, 1e-9); this.t = 0;
	}
	PegasosSvm.prototype.score = function (x) { return dot(this.w, x) + this.b; };
	PegasosSvm.prototype.update = function (x, y01) {
		this.t++;
		var y = y01 > 0.5 ? 1 : -1;
		var eta = 1 / (this.lambda * this.t);
		var shrink = 1 - eta * this.lambda;
		this.w = this.w.map(function (w) { return w * shrink; });
		if (y * this.score(x) < 1) {
			for (var i = 0; i < this.w.length; i++) this.w[i] += eta * y * x[i];
			this.b += eta * y;
		}
		var norm = Math.sqrt(dot(this.w, this.w));
		var cap = 1 / Math.sqrt(this.lambda);
		if (norm > cap) { var s = cap / norm; this.w = this.w.map(function (w) { return w * s; }); }
	};
	PegasosSvm.prototype.train = function (xs, ys, epochs) {
		for (var e = 0; e < epochs; e++) for (var i = 0; i < xs.length; i++) this.update(xs[i], ys[i]);
		return this;
	};
	function Knn(xs, ys, k) { this.xs = xs; this.ys = ys; this.k = k || 3; }
	Knn.prototype.predict = function (x) {
		var self = this;
		var d = this.xs.map(function (xi, i) { return [Math.sqrt(dist2(xi, x)), self.ys[i]]; })
			.sort(function (a, b) { return a[0] - b[0]; });
		var votes = {}, total = 0;
		d.slice(0, clamp(this.k, 1, Math.max(1, d.length))).forEach(function (pair) {
			var w = 1 / (pair[0] + 1e-9);
			votes[pair[1]] = (votes[pair[1]] || 0) + w; total += w;
		});
		var bestLabel = 0, bestW = -1;
		Object.keys(votes).forEach(function (label) {
			if (votes[label] > bestW) { bestW = votes[label]; bestLabel = Number(label); }
		});
		return { label: bestLabel, confidence: total > 0 ? bestW / total : 0 };
	};
	Knn.prototype.predictRegression = function (x, ys) {
		var d = this.xs.map(function (xi, i) { return [Math.sqrt(dist2(xi, x)), ys[i]]; })
			.sort(function (a, b) { return a[0] - b[0]; });
		var num = 0, den = 0;
		d.slice(0, clamp(this.k, 1, Math.max(1, d.length))).forEach(function (pair) {
			var w = 1 / (pair[0] + 1e-9); num += w * pair[1]; den += w;
		});
		return num / Math.max(den, 1e-12);
	};
	function sortedClasses(ys) {
		return Array.from(new Set(ys)).sort(function (a, b) { return a - b; });
	}
	function GaussianNb() {}
	GaussianNb.fit = function (xs, ys, varSmoothing) {
		var dim = xs.length ? xs[0].length : 0;
		var classes = sortedClasses(ys);
		var globalVar = 0;
		for (var d = 0; d < dim; d++) {
			var col = xs.map(function (x) { return x[d]; });
			var m = mean(col);
			globalVar = Math.max(globalVar, mean(col.map(function (v) { return (v - m) * (v - m); })));
		}
		var eps = (varSmoothing == null ? 1e-9 : varSmoothing) * Math.max(globalVar, 1e-12);
		var model = new GaussianNb();
		model.classes = classes; model.logPrior = []; model.means = []; model.vars = [];
		classes.forEach(function (c) {
			var rows = xs.filter(function (_, i) { return ys[i] === c; });
			model.logPrior.push(Math.log(rows.length / xs.length));
			var mu = [], va = [];
			for (var d2 = 0; d2 < dim; d2++) {
				var col2 = rows.map(function (x) { return x[d2]; });
				mu.push(mean(col2));
				va.push(mean(col2.map(function (v) { return (v - mu[d2]) * (v - mu[d2]); })) + eps);
			}
			model.means.push(mu); model.vars.push(va);
		});
		return model;
	};
	GaussianNb.prototype.predictProba = function (x) {
		var self = this;
		var logp = this.classes.map(function (_, ci) {
			var s = self.logPrior[ci];
			for (var d = 0; d < x.length; d++) {
				var v = self.vars[ci][d];
				s += -0.5 * (Math.pow(x[d] - self.means[ci][d], 2) / v + Math.log(2 * Math.PI * v));
			}
			return s;
		});
		var m = Math.max.apply(null, logp);
		var exps = logp.map(function (l) { return Math.exp(l - m); });
		var sum = exps.reduce(function (s, e) { return s + e; }, 0);
		return exps.map(function (e) { return e / sum; });
	};
	GaussianNb.prototype.predict = function (x) {
		var p = this.predictProba(x);
		var best = 0;
		p.forEach(function (v, i) { if (v >= p[best]) best = i; });
		return { label: this.classes[best], confidence: p[best] };
	};
	function MultinomialNb() {}
	MultinomialNb.fit = function (xs, ys, alpha) {
		alpha = alpha == null ? 1 : alpha;
		var dim = xs.length ? xs[0].length : 0;
		var model = new MultinomialNb();
		model.classes = sortedClasses(ys); model.logPrior = []; model.logTheta = [];
		model.classes.forEach(function (c) {
			var rows = xs.filter(function (_, i) { return ys[i] === c; });
			model.logPrior.push(Math.log(rows.length / xs.length));
			var counts = new Array(dim).fill(alpha);
			rows.forEach(function (r) {
				for (var d = 0; d < dim; d++) counts[d] += Math.max(r[d], 0);
			});
			var total = counts.reduce(function (s, v) { return s + v; }, 0);
			model.logTheta.push(counts.map(function (v) { return Math.log(v / total); }));
		});
		return model;
	};
	MultinomialNb.prototype.predict = function (x) {
		var self = this;
		var scores = this.classes.map(function (_, ci) {
			return self.logPrior[ci] + dot(self.logTheta[ci], x);
		});
		var m = Math.max.apply(null, scores);
		var exps = scores.map(function (s) { return Math.exp(s - m); });
		var total = exps.reduce(function (s, e) { return s + e; }, 0);
		var best = 0;
		exps.forEach(function (v, i) { if (v >= exps[best]) best = i; });
		return { label: this.classes[best], confidence: exps[best] / total };
	};

	/* ------------------------------------------------ trees / forest */
	function RegTree(root) { this.root = root; }
	RegTree.fit = function (xs, ys, maxDepth, minLeaf, maxFeatures, rng) {
		var idx = xs.map(function (_, i) { return i; });
		return new RegTree(buildNode(xs, ys, idx, 0, maxDepth, Math.max(1, minLeaf || 1),
			maxFeatures || null, rng || new Rng(1)));
	};
	function buildNode(xs, ys, idx, depth, maxDepth, minLeaf, maxFeatures, rng) {
		var leafVal = idx.reduce(function (s, i) { return s + ys[i]; }, 0) / Math.max(1, idx.length);
		if (depth >= maxDepth || idx.length < 2 * minLeaf) return { leaf: leafVal };
		var sse = idx.reduce(function (s, i) { return s + Math.pow(ys[i] - leafVal, 2); }, 0);
		if (sse < 1e-12) return { leaf: leafVal };
		var dim = xs[0].length;
		var features = Array.from({ length: dim }, function (_, i) { return i; });
		if (maxFeatures) { rng.shuffle(features); features = features.slice(0, clamp(maxFeatures, 1, dim)); }
		var best = null;
		features.forEach(function (f) {
			var order = idx.slice().sort(function (a, b) { return xs[a][f] - xs[b][f]; });
			var sumL = 0, sqL = 0;
			var total = idx.reduce(function (s, i) { return s + ys[i]; }, 0);
			var totalSq = idx.reduce(function (s, i) { return s + ys[i] * ys[i]; }, 0);
			for (var pos = 0; pos < order.length - 1; pos++) {
				var y = ys[order[pos]];
				sumL += y; sqL += y * y;
				var nl = pos + 1, nr = order.length - nl;
				if (nl < minLeaf || nr < minLeaf) continue;
				if (Math.abs(xs[order[pos]][f] - xs[order[pos + 1]][f]) < 1e-12) continue;
				var sumR = total - sumL;
				var sseSplit = (sqL - sumL * sumL / nl) + ((totalSq - sqL) - sumR * sumR / nr);
				if (!best || sseSplit < best.sse) {
					best = { sse: sseSplit, feature: f, threshold: 0.5 * (xs[order[pos]][f] + xs[order[pos + 1]][f]) };
				}
			}
		});
		if (best && best.sse < sse - 1e-12) {
			var left = idx.filter(function (i) { return xs[i][best.feature] <= best.threshold; });
			var right = idx.filter(function (i) { return xs[i][best.feature] > best.threshold; });
			if (!left.length || !right.length) return { leaf: leafVal };
			return {
				feature: best.feature, threshold: best.threshold,
				left: buildNode(xs, ys, left, depth + 1, maxDepth, minLeaf, maxFeatures, rng),
				right: buildNode(xs, ys, right, depth + 1, maxDepth, minLeaf, maxFeatures, rng),
			};
		}
		return { leaf: leafVal };
	}
	function nodePredict(node, x) {
		while (node.leaf === undefined) node = x[node.feature] <= node.threshold ? node.left : node.right;
		return node.leaf;
	}
	RegTree.prototype.predict = function (x) { return nodePredict(this.root, x); };
	RegTree.prototype.refitLeaves = function (xs, r, h) {
		(function go(node, idx) {
			if (node.leaf !== undefined) {
				var num = idx.reduce(function (s, i) { return s + r[i]; }, 0);
				var den = idx.reduce(function (s, i) { return s + h[i]; }, 0) + 1e-6;
				node.leaf = num / den;
				return;
			}
			go(node.left, idx.filter(function (i) { return xs[i][node.feature] <= node.threshold; }));
			go(node.right, idx.filter(function (i) { return xs[i][node.feature] > node.threshold; }));
		})(this.root, xs.map(function (_, i) { return i; }));
	};
	function RandomForest() {}
	RandomForest.fit = function (xs, ys, nTrees, maxDepth, seed) {
		var model = new RandomForest();
		model.classes = sortedClasses(ys);
		var dim = xs.length ? xs[0].length : 1;
		var maxFeatures = Math.max(1, Math.ceil(Math.sqrt(dim)));
		var rng = new Rng(seed == null ? 42 : seed);
		model.trees = [];
		for (var t = 0; t < Math.max(1, nTrees || 50); t++) {
			var boot = xs.map(function () { return rng.usize(xs.length); });
			var bx = boot.map(function (i) { return xs[i]; });
			var by = boot.map(function (i) {
				return model.classes.length === 2
					? (ys[i] === model.classes[1] ? 1 : 0)
					: model.classes.indexOf(ys[i]);
			});
			model.trees.push(RegTree.fit(bx, by, maxDepth == null ? 8 : maxDepth, 1, maxFeatures, rng));
		}
		return model;
	};
	RandomForest.prototype.predictProba = function (x) {
		var votes = new Array(this.classes.length).fill(0);
		var self = this;
		this.trees.forEach(function (t) {
			if (self.classes.length === 2) {
				var p = clamp(t.predict(x), 0, 1);
				votes[1] += p; votes[0] += 1 - p;
			} else {
				votes[clamp(Math.round(t.predict(x)), 0, self.classes.length - 1)] += 1;
			}
		});
		var s = votes.reduce(function (a, b) { return a + b; }, 0);
		return votes.map(function (v) { return v / Math.max(s, 1e-12); });
	};
	RandomForest.prototype.predict = function (x) {
		var p = this.predictProba(x), best = 0;
		p.forEach(function (v, i) { if (v >= p[best]) best = i; });
		return { label: this.classes[best], confidence: p[best] };
	};
	function Gbdt() {}
	Gbdt.fit = function (xs, ys, nTrees, lr, maxDepth) {
		var model = new Gbdt();
		var p = clamp(mean(ys), 1e-6, 1 - 1e-6);
		model.initLogodds = Math.log(p / (1 - p));
		model.lr = lr == null ? 0.1 : lr;
		model.trees = [];
		var f = xs.map(function () { return model.initLogodds; });
		var rng = new Rng(0x6BD7123456789ABCn);
		for (var t = 0; t < Math.max(1, nTrees || 50); t++) {
			var probs = f.map(sigmoid);
			var r = ys.map(function (y, i) { return y - probs[i]; });
			var h = probs.map(function (pr) { return Math.max(pr * (1 - pr), 1e-6); });
			var tree = RegTree.fit(xs, r, maxDepth == null ? 3 : maxDepth, 1, null, rng);
			tree.refitLeaves(xs, r, h);
			xs.forEach(function (x, i) { f[i] += model.lr * tree.predict(x); });
			model.trees.push(tree);
		}
		return model;
	};
	Gbdt.prototype.predictProba = function (x) {
		var self = this;
		return sigmoid(this.initLogodds + this.lr *
			this.trees.reduce(function (s, t) { return s + t.predict(x); }, 0));
	};

	/* ------------------------------------ clustering / density / OOD */
	function Gmm() {}
	/** Full-covariance EM, k-means init (pseudo_sweep_ml.rs Gmm::fit). */
	Gmm.fit = function (points, k, maxIters, reg) {
		var n = points.length;
		if (!n || k === 0 || n < k) return null;
		reg = reg == null ? 1e-6 : reg;
		var dim = points[0].length;
		var init = kmeansCore(points, k, 50);
		var model = new Gmm();
		model.weights = new Array(k).fill(1 / k);
		model.means = init.centers.map(function (c) { return c.slice(); });
		model.covs = Array.from({ length: k }, function () {
			return Array.from({ length: dim }, function (_, i) {
				return Array.from({ length: dim }, function (_, j) { return i === j ? 1 : 0; });
			});
		});
		var resp = points.map(function (_, i) {
			var row = new Array(k).fill(0); row[init.labels[i]] = 1; return row;
		});
		var prevLl = -Infinity;
		model.loglik = -Infinity; model.iters = 0;
		for (var it = 0; it < Math.max(1, maxIters || 100); it++) {
			model.iters = it + 1;
			for (var c = 0; c < k; c++) {
				var nk = resp.reduce(function (s, r) { return s + r[c]; }, 0);
				if (nk < 1e-9) continue;
				model.weights[c] = nk / n;
				for (var d = 0; d < dim; d++) {
					model.means[c][d] = points.reduce(function (s, p, i) {
						return s + resp[i][c] * p[d];
					}, 0) / nk;
				}
				for (var i2 = 0; i2 < dim; i2++) for (var j2 = 0; j2 < dim; j2++) {
					model.covs[c][i2][j2] = points.reduce(function (s, p, pi) {
						return s + resp[pi][c] * (p[i2] - model.means[c][i2]) * (p[j2] - model.means[c][j2]);
					}, 0) / nk + (i2 === j2 ? reg : 0);
				}
			}
			var invs = [], logdets = [];
			for (var c2 = 0; c2 < k; c2++) {
				var chol = cholesky(model.covs[c2]);
				var inv = inverse(model.covs[c2]);
				if (!chol || !inv) return null;
				logdets.push(chol.logdet); invs.push(inv);
			}
			model.loglik = 0;
			for (var i3 = 0; i3 < n; i3++) {
				var logps = [];
				for (var c3 = 0; c3 < k; c3++) {
					var diff = points[i3].map(function (v, d3) { return v - model.means[c3][d3]; });
					var maha = dot(diff, matvec(invs[c3], diff));
					logps.push(Math.log(model.weights[c3]) -
						0.5 * (dim * Math.log(2 * Math.PI) + logdets[c3] + maha));
				}
				var m = Math.max.apply(null, logps);
				var ssum = logps.reduce(function (s, l) { return s + Math.exp(l - m); }, 0);
				model.loglik += m + Math.log(ssum);
				for (var c4 = 0; c4 < k; c4++) resp[i3][c4] = Math.exp(logps[c4] - m) / ssum;
			}
			if (Math.abs(model.loglik - prevLl) < 1e-9 * (1 + Math.abs(model.loglik))) break;
			prevLl = model.loglik;
		}
		model.responsibilities = resp;
		return model;
	};
	Gmm.prototype.predict = function (x) {
		var dim = x.length, best = 0, bestScore = -Infinity;
		for (var c = 0; c < this.means.length; c++) {
			var inv = inverse(this.covs[c]) || Array.from({ length: dim }, function (_, i) {
				return Array.from({ length: dim }, function (_, j) { return i === j ? 1 : 0; });
			});
			var diff = x.map(function (v, d) { return v - this.means[c][d]; }.bind(this));
			var chol = cholesky(this.covs[c]);
			var score = Math.log(this.weights[c]) -
				0.5 * ((chol ? chol.logdet : 0) + dot(diff, matvec(inv, diff)));
			if (score >= bestScore) { bestScore = score; best = c; }
		}
		return best;
	};
	/** DBSCAN; labels -1 = noise. */
	function dbscan(points, eps, minPts) {
		var n = points.length;
		var neighbors = points.map(function (p) {
			var out = [];
			points.forEach(function (q, j) { if (dist2(p, q) <= eps * eps) out.push(j); });
			return out;
		});
		var labels = new Array(n).fill(null);
		var cluster = 0;
		for (var i = 0; i < n; i++) {
			if (labels[i] !== null) continue;
			if (neighbors[i].length < minPts) { labels[i] = -1; continue; }
			labels[i] = cluster;
			var queue = neighbors[i].slice(), qi = 0;
			while (qi < queue.length) {
				var j = queue[qi++];
				if (labels[j] === -1) labels[j] = cluster;
				if (labels[j] !== null && labels[j] !== cluster) continue;
				if (labels[j] === cluster && j !== i && neighbors[j].length < minPts) continue;
				var wasUnvisited = labels[j] === null;
				labels[j] = cluster;
				if ((wasUnvisited || j === i) && neighbors[j].length >= minPts) {
					neighbors[j].forEach(function (m) { if (queue.indexOf(m) === -1) queue.push(m); });
				}
			}
			cluster++;
		}
		return labels.map(function (l) { return l === null ? -1 : l; });
	}
	function rbfAffinity(points, sigma) {
		var n = points.length;
		if (sigma == null) {
			var ds = [];
			for (var i = 0; i < n; i++) for (var j = i + 1; j < n; j++) ds.push(Math.sqrt(dist2(points[i], points[j])));
			ds.sort(function (a, b) { return a - b; });
			sigma = ds.length ? Math.max(ds[Math.floor(ds.length / 2)], 1e-9) : 1;
		}
		return points.map(function (p, i) {
			return points.map(function (q, j) {
				return i === j ? 0 : Math.exp(-dist2(p, q) / (2 * sigma * sigma));
			});
		});
	}
	/** Spectral clustering (Ng-Jordan-Weiss). */
	function spectralClustering(points, k) {
		var n = points.length;
		var w = rbfAffinity(points, null);
		var deg = w.map(function (r) { return Math.max(r.reduce(function (s, v) { return s + v; }, 0), 1e-12); });
		var norm = w.map(function (row, i) {
			return row.map(function (v, j) { return v / Math.sqrt(deg[i] * deg[j]); });
		});
		var eig = jacobiEigen(norm);
		var kk = clamp(k, 1, n);
		var embedding = Array.from({ length: n }, function (_, i) {
			var row = Array.from({ length: kk }, function (_, c) { return eig.vectors[c][i]; });
			var nr = Math.max(Math.sqrt(dot(row, row)), 1e-12);
			return row.map(function (v) { return v / nr; });
		});
		return kmeansCore(embedding, kk, 100).labels;
	}
	/** Label propagation (Zhu & Ghahramani); labels null = unlabeled.
	 * Returns {labels, confidence}. */
	function labelPropagation(points, labels, alpha) {
		alpha = alpha == null ? 0.8 : alpha;
		var n = points.length;
		var classes = sortedClasses(labels.filter(function (l) { return l != null; }));
		var c = Math.max(1, classes.length);
		var w = rbfAffinity(points, null);
		var deg = w.map(function (r) { return Math.max(r.reduce(function (s, v) { return s + v; }, 0), 1e-12); });
		var s = w.map(function (row, i) {
			return row.map(function (v, j) { return v / Math.sqrt(deg[i] * deg[j]); });
		});
		var y = labels.map(function (l) {
			var row = new Array(c).fill(0);
			if (l != null && classes.indexOf(l) >= 0) row[classes.indexOf(l)] = 1;
			return row;
		});
		var f = y.map(function (r) { return r.slice(); });
		for (var iter = 0; iter < 500; iter++) {
			var next = Array.from({ length: n }, function () { return new Array(c).fill(0); });
			var delta = 0;
			for (var i = 0; i < n; i++) for (var cc = 0; cc < c; cc++) {
				var prop = 0;
				for (var j = 0; j < n; j++) prop += s[i][j] * f[j][cc];
				next[i][cc] = alpha * prop + (1 - alpha) * y[i][cc];
				delta = Math.max(delta, Math.abs(next[i][cc] - f[i][cc]));
			}
			f = next;
			if (delta < 1e-10) break;
		}
		var outLabels = [], outConf = [];
		for (var i2 = 0; i2 < n; i2++) {
			if (labels[i2] != null) { outLabels.push(labels[i2]); outConf.push(1); continue; }
			var bi = 0;
			f[i2].forEach(function (v, ci) { if (v >= f[i2][bi]) bi = ci; });
			var total = f[i2].reduce(function (a, b) { return a + b; }, 0);
			outLabels.push(classes.length ? classes[bi] : 0);
			outConf.push(total > 0 ? f[i2][bi] / total : 0);
		}
		return { labels: outLabels, confidence: outConf };
	}
	function cFactor(n) {
		if (n <= 1) return 0;
		return 2 * (Math.log(n - 1) + 0.5772156649) - 2 * (n - 1) / n;
	}
	function isoBuild(points, idx, depth, limit, rng) {
		if (idx.length <= 1 || depth >= limit) return { leaf: idx.length };
		var dim = points[0].length;
		var order = rng.shuffle(Array.from({ length: dim }, function (_, i) { return i; }));
		for (var oi = 0; oi < order.length; oi++) {
			var f = order[oi], lo = Infinity, hi = -Infinity;
			idx.forEach(function (i) { lo = Math.min(lo, points[i][f]); hi = Math.max(hi, points[i][f]); });
			if (hi - lo < 1e-12) continue;
			var thr = rng.range(lo, hi);
			var left = idx.filter(function (i) { return points[i][f] < thr; });
			var right = idx.filter(function (i) { return points[i][f] >= thr; });
			if (!left.length || !right.length) continue;
			return {
				feature: f, threshold: thr,
				left: isoBuild(points, left, depth + 1, limit, rng),
				right: isoBuild(points, right, depth + 1, limit, rng),
			};
		}
		return { leaf: idx.length };
	}
	function isoPath(node, x, depth) {
		if (node.leaf !== undefined) return depth + cFactor(node.leaf);
		return isoPath(x[node.feature] < node.threshold ? node.left : node.right, x, depth + 1);
	}
	function IsolationForest() {}
	IsolationForest.fit = function (points, nTrees, subsample, seed) {
		var model = new IsolationForest();
		var psi = clamp(subsample || 256, 2, Math.max(2, points.length));
		var limit = Math.ceil(Math.log2(psi));
		var rng = new Rng(seed == null ? 42 : seed);
		model.subsample = psi;
		model.trees = [];
		for (var t = 0; t < Math.max(1, nTrees || 100); t++) {
			var idx = rng.shuffle(points.map(function (_, i) { return i; }))
				.slice(0, Math.min(psi, points.length));
			model.trees.push(isoBuild(points, idx, 0, limit, rng));
		}
		return model;
	};
	IsolationForest.prototype.score = function (x) {
		var avg = mean(this.trees.map(function (t) { return isoPath(t, x, 0); }));
		return Math.pow(2, -avg / Math.max(cFactor(this.subsample), 1e-9));
	};

	/* ------------------------------------------------ kernel ridge / GP */
	/** Kernel spec: {kind:'rbf',gamma} | {kind:'linear'} |
	 * {kind:'polynomial',degree,coef}. */
	function kernelEval(kernel, a, b) {
		if (!kernel || kernel.kind === 'rbf') {
			return Math.exp(-(kernel && kernel.gamma != null ? kernel.gamma : 0.1) * dist2(a, b));
		}
		if (kernel.kind === 'linear') return dot(a, b);
		return Math.pow(dot(a, b) + (kernel.coef || 1), kernel.degree || 2);
	}
	function KernelRidge() {}
	KernelRidge.fit = function (xs, ys, kernel, lambda) {
		var n = xs.length;
		var k = xs.map(function (xi, i) {
			return xs.map(function (xj, j) {
				return kernelEval(kernel, xi, xj) + (i === j ? (lambda == null ? 1e-6 : lambda) : 0);
			});
		});
		var alpha = solve(k, ys);
		if (!alpha) return null;
		var model = new KernelRidge();
		model.xs = xs; model.alpha = alpha; model.kernel = kernel;
		return model;
	};
	KernelRidge.prototype.predict = function (x) {
		var self = this;
		return this.xs.reduce(function (s, xi, i) {
			return s + self.alpha[i] * kernelEval(self.kernel, xi, x);
		}, 0);
	};
	function GaussianProcess() {}
	GaussianProcess.fit = function (xs, ys, kernel, noiseVar) {
		var n = xs.length;
		var k = xs.map(function (xi, i) {
			return xs.map(function (xj, j) {
				return kernelEval(kernel, xi, xj) + (i === j ? (noiseVar == null ? 1e-6 : noiseVar) : 0);
			});
		});
		var chol = cholesky(k);
		var alpha = solve(k, ys);
		var kInv = inverse(k);
		if (!chol || !alpha || !kInv) return null;
		var model = new GaussianProcess();
		model.xs = xs; model.alpha = alpha; model.kInv = kInv;
		model.kernel = kernel; model.noiseVar = noiseVar;
		model.logMarginalLikelihood =
			-0.5 * dot(ys, alpha) - 0.5 * chol.logdet - 0.5 * n * Math.log(2 * Math.PI);
		return model;
	};
	/** Returns {mean, variance} (latent). */
	GaussianProcess.prototype.predict = function (x) {
		var self = this;
		var ks = this.xs.map(function (xi) { return kernelEval(self.kernel, xi, x); });
		return {
			mean: dot(ks, this.alpha),
			variance: Math.max(0, kernelEval(this.kernel, x, x) - dot(ks, matvec(this.kInv, ks))),
		};
	};

	/* --------------------------------- calibration / conformal / drift */
	function conformalQuantile(absResiduals, alpha) {
		var n = absResiduals.length;
		if (!n) return Infinity;
		var sorted = absResiduals.slice().sort(function (a, b) { return a - b; });
		var rank = Math.ceil((n + 1) * (1 - alpha));
		return sorted[clamp(rank, 1, n) - 1];
	}
	function conformalInterval(prediction, absResiduals, alpha) {
		var q = conformalQuantile(absResiduals, alpha);
		return { lo: prediction - q, hi: prediction + q, q: q };
	}
	function Isotonic() {}
	Isotonic.fit = function (xs, ys) {
		var order = xs.map(function (_, i) { return i; })
			.sort(function (a, b) { return xs[a] - xs[b]; });
		var blocks = [];
		order.forEach(function (i) {
			blocks.push([ys[i], 1, 1]);
			while (blocks.length >= 2) {
				var m = blocks.length;
				if (blocks[m - 2][0] / blocks[m - 2][1] <= blocks[m - 1][0] / blocks[m - 1][1]) break;
				var b = blocks.pop(), a = blocks.pop();
				blocks.push([a[0] + b[0], a[1] + b[1], a[2] + b[2]]);
			}
		});
		var model = new Isotonic();
		model.xs = order.map(function (i) { return xs[i]; });
		model.fitted = [];
		blocks.forEach(function (block) {
			for (var i = 0; i < block[2]; i++) model.fitted.push(block[0] / block[1]);
		});
		return model;
	};
	Isotonic.prototype.predict = function (x) {
		if (!this.xs.length) return 0;
		if (x <= this.xs[0]) return this.fitted[0];
		if (x >= this.xs[this.xs.length - 1]) return this.fitted[this.fitted.length - 1];
		var pos = 0;
		while (pos < this.xs.length && this.xs[pos] <= x) pos++;
		var x0 = this.xs[pos - 1], x1 = this.xs[pos];
		var y0 = this.fitted[pos - 1], y1 = this.fitted[pos];
		return Math.abs(x1 - x0) < 1e-12 ? y1 : y0 + (y1 - y0) * (x - x0) / (x1 - x0);
	};
	function Platt() {}
	Platt.fit = function (scores, labels) {
		var nPos = labels.filter(function (y) { return y > 0.5; }).length;
		var nNeg = labels.length - nPos;
		var hi = (nPos + 1) / (nPos + 2), lo = 1 / (nNeg + 2);
		var targets = labels.map(function (y) { return y > 0.5 ? hi : lo; });
		var a = 0, b = Math.log((nNeg + 1) / (nPos + 1));
		for (var iter = 0; iter < 200; iter++) {
			var ga = 0, gb = 0, haa = 1e-9, hab = 0, hbb = 1e-9;
			scores.forEach(function (s, i) {
				var p = sigmoid(a * s + b);
				var d = p - targets[i];
				var w = Math.max(p * (1 - p), 1e-12);
				ga += d * s; gb += d;
				haa += w * s * s; hab += w * s; hbb += w;
			});
			var det = haa * hbb - hab * hab;
			if (Math.abs(det) < 1e-14) break;
			var da = (hbb * ga - hab * gb) / det;
			var db = (haa * gb - hab * ga) / det;
			a -= da; b -= db;
			if (Math.abs(da) < 1e-10 && Math.abs(db) < 1e-10) break;
		}
		var model = new Platt(); model.a = a; model.b = b;
		return model;
	};
	Platt.prototype.predict = function (score) { return sigmoid(this.a * score + this.b); };
	/** Acklam inverse-normal approximation (pseudo_sweep_ml.rs norm_ppf). */
	function normPpf(p) {
		p = clamp(p, 1e-12, 1 - 1e-12);
		var a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
			1.383577518672690e2, -3.066479806614716e1, 2.506628277459239];
		var b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
			6.680131188771972e1, -1.328068155288572e1];
		var c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
			-2.549732539343734, 4.374664141464968, 2.938163982698783];
		var d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
		var plow = 0.02425, q, r;
		if (p < plow) {
			q = Math.sqrt(-2 * Math.log(p));
			return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
				((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
		}
		if (p <= 1 - plow) {
			q = p - 0.5; r = q * q;
			return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
				(((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
		}
		q = Math.sqrt(-2 * Math.log(1 - p));
		return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
			((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
	}
	function Mahalanobis() {}
	Mahalanobis.fit = function (points, shrinkage) {
		var n = points.length;
		if (n < 2) return null;
		shrinkage = shrinkage == null ? 0.1 : shrinkage;
		var dim = points[0].length;
		var mu = Array.from({ length: dim }, function (_, d) {
			return mean(points.map(function (p) { return p[d]; }));
		});
		var cov = Array.from({ length: dim }, function () { return new Array(dim).fill(0); });
		points.forEach(function (p) {
			for (var i = 0; i < dim; i++) for (var j = 0; j < dim; j++) {
				cov[i][j] += (p[i] - mu[i]) * (p[j] - mu[j]);
			}
		});
		var trace = 0;
		for (var i2 = 0; i2 < dim; i2++) trace += cov[i2][i2];
		trace /= (n - 1);
		for (var i3 = 0; i3 < dim; i3++) for (var j3 = 0; j3 < dim; j3++) {
			cov[i3][j3] /= (n - 1);
			cov[i3][j3] = i3 === j3
				? (1 - shrinkage) * cov[i3][j3] + shrinkage * trace / dim + 1e-9
				: cov[i3][j3] * (1 - shrinkage);
		}
		var covInv = inverse(cov);
		if (!covInv) return null;
		var model = new Mahalanobis();
		model.mean = mu; model.covInv = covInv; model.dim = dim;
		return model;
	};
	Mahalanobis.prototype.distance2 = function (x) {
		var self = this;
		var diff = x.map(function (v, i) { return v - self.mean[i]; });
		return dot(diff, matvec(this.covInv, diff));
	};
	Mahalanobis.prototype.chi2Quantile = function (p) {
		var k = this.dim, z = normPpf(p);
		return k * Math.pow(1 - 2 / (9 * k) + z * Math.sqrt(2 / (9 * k)), 3);
	};
	Mahalanobis.prototype.isOod = function (x, p) {
		return this.distance2(x) > this.chi2Quantile(p == null ? 0.99 : p);
	};
	/** Drift between discrete distributions: PSI/KL/JS/TV. */
	function drift(expected, actual) {
		function norm(v) {
			var s = v.reduce(function (a, b) { return a + b; }, 0);
			return v.map(function (x) { return Math.max(x / Math.max(s, 1e-12), 1e-9); });
		}
		var e = norm(expected), a = norm(actual);
		var psi = 0, kl = 0, js = 0, tv = 0;
		for (var i = 0; i < Math.min(e.length, a.length); i++) {
			psi += (a[i] - e[i]) * Math.log(a[i] / e[i]);
			kl += a[i] * Math.log(a[i] / e[i]);
			var m = 0.5 * (a[i] + e[i]);
			js += 0.5 * a[i] * Math.log(a[i] / m) + 0.5 * e[i] * Math.log(e[i] / m);
			tv += Math.abs(a[i] - e[i]);
		}
		return { psi: psi, kl: kl, js: js, totalVariation: 0.5 * tv };
	}
	function psiSamples(expected, actual, bins) {
		bins = bins || 10;
		var sorted = expected.slice().sort(function (a, b) { return a - b; });
		var edges = [];
		for (var i = 1; i < bins; i++) {
			edges.push(sorted[Math.min(Math.floor(i * sorted.length / bins), sorted.length - 1)]);
		}
		function hist(v) {
			var h = new Array(bins).fill(0);
			v.forEach(function (x) {
				var b = 0;
				while (b < edges.length && edges[b] <= x) b++;
				h[b]++;
			});
			return h;
		}
		return drift(hist(expected), hist(actual)).psi;
	}

	/* ------------------------------------- HMM / Kalman / particle */
	function Hmm(pi, a, b) { this.pi = pi.slice(); this.a = a.map(function (r) { return r.slice(); }); this.b = b.map(function (r) { return r.slice(); }); }
	Hmm.prototype.nStates = function () { return this.pi.length; };
	/** Scaled forward: {logLikelihood, alpha, scales}. */
	Hmm.prototype.forward = function (obs) {
		var n = this.nStates(), tLen = obs.length;
		var alpha = Array.from({ length: tLen }, function () { return new Array(n).fill(0); });
		var scales = new Array(tLen).fill(0);
		if (!tLen) return { logLikelihood: 0, alpha: alpha, scales: scales };
		for (var i = 0; i < n; i++) alpha[0][i] = this.pi[i] * this.b[i][obs[0]];
		scales[0] = Math.max(alpha[0].reduce(function (s, v) { return s + v; }, 0), 1e-300);
		alpha[0] = alpha[0].map(function (v) { return v / scales[0]; });
		for (var t = 1; t < tLen; t++) {
			for (var j = 0; j < n; j++) {
				var sum = 0;
				for (var i2 = 0; i2 < n; i2++) sum += alpha[t - 1][i2] * this.a[i2][j];
				alpha[t][j] = this.b[j][obs[t]] * sum;
			}
			scales[t] = Math.max(alpha[t].reduce(function (s, v) { return s + v; }, 0), 1e-300);
			alpha[t] = alpha[t].map(function (v) { return v / scales[t]; });
		}
		return {
			logLikelihood: scales.reduce(function (s, v) { return s + Math.log(v); }, 0),
			alpha: alpha, scales: scales,
		};
	};
	Hmm.prototype.logLikelihood = function (obs) { return this.forward(obs).logLikelihood; };
	Hmm.prototype._beta = function (obs, scales) {
		var n = this.nStates(), tLen = obs.length;
		var beta = Array.from({ length: tLen }, function () { return new Array(n).fill(0); });
		if (!tLen) return beta;
		for (var i = 0; i < n; i++) beta[tLen - 1][i] = 1 / scales[tLen - 1];
		for (var t = tLen - 2; t >= 0; t--) {
			for (var i2 = 0; i2 < n; i2++) {
				var sum = 0;
				for (var j = 0; j < n; j++) sum += this.a[i2][j] * this.b[j][obs[t + 1]] * beta[t + 1][j];
				beta[t][i2] = sum / scales[t];
			}
		}
		return beta;
	};
	/** Posterior gamma[t][i] (forward-backward). */
	Hmm.prototype.posterior = function (obs) {
		var fwd = this.forward(obs);
		var beta = this._beta(obs, fwd.scales);
		var n = this.nStates();
		return obs.map(function (_, t) {
			var row = Array.from({ length: n }, function (_, i) {
				return fwd.alpha[t][i] * beta[t][i] * fwd.scales[t];
			});
			var s = row.reduce(function (a, b) { return a + b; }, 0);
			return s > 0 ? row.map(function (v) { return v / s; }) : row;
		});
	};
	/** Viterbi path + log prob: {path, logProb}. */
	Hmm.prototype.viterbi = function (obs) {
		var n = this.nStates(), tLen = obs.length;
		if (!tLen) return { path: [], logProb: 0 };
		function log(x) { return Math.log(Math.max(x, 1e-300)); }
		var delta = Array.from({ length: tLen }, function () { return new Array(n).fill(-Infinity); });
		var psi = Array.from({ length: tLen }, function () { return new Array(n).fill(0); });
		for (var i = 0; i < n; i++) delta[0][i] = log(this.pi[i]) + log(this.b[i][obs[0]]);
		for (var t = 1; t < tLen; t++) {
			for (var j = 0; j < n; j++) {
				var bestI = 0, bestV = -Infinity;
				for (var i2 = 0; i2 < n; i2++) {
					var v = delta[t - 1][i2] + log(this.a[i2][j]);
					if (v >= bestV) { bestV = v; bestI = i2; }
				}
				psi[t][j] = bestI;
				delta[t][j] = bestV + log(this.b[j][obs[t]]);
			}
		}
		var state = 0;
		delta[tLen - 1].forEach(function (v, i3) { if (v >= delta[tLen - 1][state]) state = i3; });
		var best = delta[tLen - 1][state];
		var path = new Array(tLen);
		for (var t2 = tLen - 1; t2 >= 0; t2--) { path[t2] = state; state = psi[t2][state]; }
		return { path: path, logProb: best };
	};
	/** Baum-Welch EM; returns final log-likelihood. */
	Hmm.prototype.trainBaumWelch = function (obs, iters) {
		var n = this.nStates(), m = this.b[0].length, tLen = obs.length;
		var ll = -Infinity;
		for (var iter = 0; iter < Math.max(1, iters || 50); iter++) {
			var fwd = this.forward(obs);
			ll = fwd.logLikelihood;
			var alpha = fwd.alpha, scales = fwd.scales;
			var beta = this._beta(obs, scales);
			var gamma = obs.map(function (_, t) {
				var row = Array.from({ length: n }, function (_, i) {
					return alpha[t][i] * beta[t][i] * scales[t];
				});
				var s = Math.max(row.reduce(function (a, b) { return a + b; }, 0), 1e-300);
				return row.map(function (v) { return v / s; });
			});
			var xiSum = Array.from({ length: n }, function () { return new Array(n).fill(0); });
			for (var t = 0; t < tLen - 1; t++) {
				var denom = 0;
				var xi = Array.from({ length: n }, function () { return new Array(n).fill(0); });
				for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) {
					xi[i][j] = alpha[t][i] * this.a[i][j] * this.b[j][obs[t + 1]] * beta[t + 1][j];
					denom += xi[i][j];
				}
				if (denom > 0) {
					for (var i2 = 0; i2 < n; i2++) for (var j2 = 0; j2 < n; j2++) {
						xiSum[i2][j2] += xi[i2][j2] / denom;
					}
				}
			}
			this.pi = gamma[0].slice();
			for (var i3 = 0; i3 < n; i3++) {
				var aDenom = xiSum[i3].reduce(function (s, v) { return s + v; }, 0);
				if (aDenom > 0) {
					for (var j3 = 0; j3 < n; j3++) this.a[i3][j3] = xiSum[i3][j3] / aDenom;
				}
				var gSum = gamma.reduce(function (s, g) { return s + g[i3]; }, 0);
				if (gSum > 0) {
					for (var sym = 0; sym < m; sym++) {
						this.b[i3][sym] = gamma.reduce(function (s, g, t2) {
							return s + (obs[t2] === sym ? g[i3] : 0);
						}, 0) / gSum;
					}
				}
			}
		}
		return ll;
	};
	function Kalman1d(x0, p0, q, r) { this.x = x0; this.p = p0; this.q = q; this.r = r; }
	Kalman1d.prototype.predict = function () { this.p += this.q; };
	Kalman1d.prototype.update = function (z) {
		var k = this.p / (this.p + this.r);
		this.x += k * (z - this.x);
		this.p *= 1 - k;
		return this.x;
	};
	Kalman1d.prototype.step = function (z) { this.predict(); return this.update(z); };
	/** Rauch-Tung-Striebel smoother: [{x, p}] per observation. */
	Kalman1d.prototype.smooth = function (obs) {
		var kf = new Kalman1d(this.x, this.p, this.q, this.r);
		var filt = [], predP = [];
		obs.forEach(function (z, t) {
			if (t > 0) kf.predict();
			predP.push(kf.p);
			kf.update(z);
			filt.push({ x: kf.x, p: kf.p });
		});
		var out = filt.map(function (f) { return { x: f.x, p: f.p }; });
		for (var t = obs.length - 2; t >= 0; t--) {
			var g = filt[t].p / predP[t + 1];
			out[t].x = filt[t].x + g * (out[t + 1].x - filt[t].x);
			out[t].p = filt[t].p + g * g * (out[t + 1].p - predP[t + 1]);
		}
		return out;
	};
	/** Constant-velocity Kalman filter, state [x, y, vx, vy]. */
	function KalmanCv(x, y, q, r) {
		this.state = [x, y, 0, 0];
		this.cov = Array.from({ length: 4 }, function (_, i) {
			return Array.from({ length: 4 }, function (_, j) { return i === j ? 1 : 0; });
		});
		this.q = q; this.r = r;
	}
	KalmanCv.prototype.step = function (dt, zx, zy) {
		this.state[0] += dt * this.state[2];
		this.state[1] += dt * this.state[3];
		var f = [[1, 0, dt, 0], [0, 1, 0, dt], [0, 0, 1, 0], [0, 0, 0, 1]];
		var cov = this.cov;
		var fp = f.map(function (row) {
			return [0, 1, 2, 3].map(function (j) {
				return row.reduce(function (s, v, k) { return s + v * cov[k][j]; }, 0);
			});
		});
		var self = this;
		this.cov = fp.map(function (row, i) {
			return [0, 1, 2, 3].map(function (j) {
				return row.reduce(function (s, v, k) { return s + v * f[j][k]; }, 0) +
					(i === j ? self.q : 0);
			});
		});
		var s00 = this.cov[0][0] + this.r, s01 = this.cov[0][1];
		var s10 = this.cov[1][0], s11 = this.cov[1][1] + this.r;
		var det = s00 * s11 - s01 * s10;
		var sInv = [[s11 / det, -s01 / det], [-s10 / det, s00 / det]];
		var innov = [zx - this.state[0], zy - this.state[1]];
		var gain = [0, 1, 2, 3].map(function (i) {
			return [0, 1].map(function (j) {
				return self.cov[i][0] * sInv[0][j] + self.cov[i][1] * sInv[1][j];
			});
		});
		for (var i = 0; i < 4; i++) this.state[i] += gain[i][0] * innov[0] + gain[i][1] * innov[1];
		var old = this.cov;
		this.cov = old.map(function (row, i2) {
			return row.map(function (v, j) {
				return v - gain[i2][0] * old[0][j] - gain[i2][1] * old[1][j];
			});
		});
		return this.state.slice();
	};
	function ParticleFilter(x0, spread, n, q, r, seed) {
		this.rng = new Rng(seed == null ? 7 : seed);
		var count = Math.max(10, n || 500);
		var self = this;
		this.particles = Array.from({ length: count }, function () {
			return x0 + spread * self.rng.normal();
		});
		this.weights = new Array(count).fill(1 / count);
		this.q = q; this.r = r; this.resamples = 0;
	}
	ParticleFilter.prototype.estimate = function () {
		var self = this;
		var m = this.particles.reduce(function (s, p, i) { return s + self.weights[i] * p; }, 0);
		var v = this.particles.reduce(function (s, p, i) {
			return s + self.weights[i] * (p - m) * (p - m);
		}, 0);
		return { mean: m, variance: v };
	};
	ParticleFilter.prototype.ess = function () {
		return 1 / Math.max(this.weights.reduce(function (s, w) { return s + w * w; }, 0), 1e-300);
	};
	ParticleFilter.prototype._resample = function () {
		this.resamples++;
		var n = this.particles.length;
		var start = this.rng.f64() / n;
		var cumulative = this.weights[0], i = 0, out = [];
		for (var k = 0; k < n; k++) {
			var u = start + k / n;
			while (u > cumulative && i < n - 1) { i++; cumulative += this.weights[i]; }
			out.push(this.particles[i]);
		}
		this.particles = out;
		this.weights = new Array(n).fill(1 / n);
	};
	ParticleFilter.prototype.step = function (z) {
		var sdQ = Math.sqrt(this.q), self = this;
		this.particles = this.particles.map(function (p) { return p + sdQ * self.rng.normal(); });
		this.weights = this.weights.map(function (w, i) {
			var resid = z - self.particles[i];
			return w * Math.exp(-0.5 * resid * resid / self.r);
		});
		var total = this.weights.reduce(function (s, w) { return s + w; }, 0);
		if (total <= 0 || !isFinite(total)) {
			this.weights = new Array(this.particles.length).fill(1 / this.particles.length);
		} else {
			this.weights = this.weights.map(function (w) { return w / total; });
		}
		if (this.ess() < this.particles.length / 2) this._resample();
		return this.estimate();
	};

	/* --------------------------------------- Beta / Dirichlet / bandits */
	function lnGamma(x) {
		// Lanczos (pseudo_sweep_ml.rs ln_gamma coefficients).
		var c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028,
			771.32342877765313, -176.61502916214059, 12.507343278686905,
			-0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
		if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
		x -= 1;
		var a = c[0];
		for (var i = 1; i < c.length; i++) a += c[i] / (x + i);
		var t = x + 7.5;
		return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
	}
	function betaContinuedFraction(a, b, x) {
		var qab = a + b, qap = a + 1, qam = a - 1;
		var c = 1, d = 1 - qab * x / qap;
		if (Math.abs(d) < 1e-300) d = 1e-300;
		d = 1 / d;
		var h = d;
		for (var m = 1; m <= 200; m++) {
			var m2 = 2 * m;
			var aa = m * (b - m) * x / ((qam + m2) * (a + m2));
			d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300;
			c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
			d = 1 / d; h *= d * c;
			aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2));
			d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300;
			c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300;
			d = 1 / d;
			var delta = d * c;
			h *= delta;
			if (Math.abs(delta - 1) < 3e-12) break;
		}
		return h;
	}
	/** Regularized incomplete beta I_x(a,b). */
	function betaCdf(x, a, b) {
		if (x <= 0) return 0;
		if (x >= 1) return 1;
		var bt = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) +
			a * Math.log(x) + b * Math.log(1 - x));
		return x < (a + 1) / (a + b + 2)
			? bt * betaContinuedFraction(a, b, x) / a
			: 1 - bt * betaContinuedFraction(b, a, 1 - x) / b;
	}
	function betaQuantile(p, a, b) {
		var lo = 0, hi = 1;
		for (var i = 0; i < 100; i++) {
			var mid = 0.5 * (lo + hi);
			if (betaCdf(mid, a, b) < p) lo = mid; else hi = mid;
		}
		return 0.5 * (lo + hi);
	}
	function BetaPosterior(a, b) { this.a = a == null ? 1 : a; this.b = b == null ? 1 : b; }
	BetaPosterior.prototype.update = function (successes, failures) {
		this.a += successes; this.b += failures; return this;
	};
	BetaPosterior.prototype.mean = function () { return this.a / (this.a + this.b); };
	BetaPosterior.prototype.mode = function () {
		return this.a > 1 && this.b > 1 ? (this.a - 1) / (this.a + this.b - 2) : this.mean();
	};
	BetaPosterior.prototype.variance = function () {
		var s = this.a + this.b;
		return this.a * this.b / (s * s * (s + 1));
	};
	BetaPosterior.prototype.credibleInterval = function (mass) {
		var tail = (1 - (mass == null ? 0.95 : mass)) / 2;
		return [betaQuantile(tail, this.a, this.b), betaQuantile(1 - tail, this.a, this.b)];
	};
	BetaPosterior.prototype.probGreater = function (x) { return 1 - betaCdf(x, this.a, this.b); };
	function DirichletPosterior(alpha) { this.alpha = (alpha || [1, 1, 1]).slice(); }
	DirichletPosterior.prototype.update = function (counts) {
		for (var i = 0; i < Math.min(this.alpha.length, counts.length); i++) this.alpha[i] += counts[i];
		return this;
	};
	DirichletPosterior.prototype.means = function () {
		var s = this.alpha.reduce(function (a, b) { return a + b; }, 0);
		return this.alpha.map(function (a) { return a / s; });
	};
	DirichletPosterior.prototype.variances = function () {
		var s = this.alpha.reduce(function (a, b) { return a + b; }, 0);
		return this.alpha.map(function (a) { return a * (s - a) / (s * s * (s + 1)); });
	};
	DirichletPosterior.prototype.marginalCi = function (i, mass) {
		var s = this.alpha.reduce(function (a, b) { return a + b; }, 0);
		var tail = (1 - (mass == null ? 0.95 : mass)) / 2;
		return [betaQuantile(tail, this.alpha[i], s - this.alpha[i]),
			betaQuantile(1 - tail, this.alpha[i], s - this.alpha[i])];
	};
	function LinUcb(dim, alpha, ridge) {
		this.dim = dim;
		this.alpha = alpha == null ? 1 : alpha;
		var r = ridge == null ? 1 : ridge;
		this.a = Array.from({ length: dim }, function (_, i) {
			return Array.from({ length: dim }, function (_, j) { return i === j ? r : 0; });
		});
		this.b = new Array(dim).fill(0);
	}
	LinUcb.prototype.theta = function () {
		var inv = inverse(this.a);
		return inv ? matvec(inv, this.b) : new Array(this.dim).fill(0);
	};
	/** {mean, bonus, score} for arm context x. */
	LinUcb.prototype.score = function (x) {
		var inv = inverse(this.a);
		var theta = inv ? matvec(inv, this.b) : new Array(this.dim).fill(0);
		var meanEst = dot(theta, x);
		var bonus = inv ? this.alpha * Math.sqrt(Math.max(dot(x, matvec(inv, x)), 0)) : 0;
		return { mean: meanEst, bonus: bonus, score: meanEst + bonus };
	};
	LinUcb.prototype.choose = function (arms) {
		var best = 0, bestScore = -Infinity, self = this;
		arms.forEach(function (x, i) {
			var s = self.score(x).score;
			if (s > bestScore) { bestScore = s; best = i; }
		});
		return best;
	};
	LinUcb.prototype.update = function (x, reward) {
		for (var i = 0; i < this.dim; i++) {
			for (var j = 0; j < this.dim; j++) this.a[i][j] += x[i] * x[j];
			this.b[i] += reward * x[i];
		}
	};
	function QLearning(states, actions, alpha, gamma) {
		this.states = states; this.actions = actions;
		this.alpha = alpha == null ? 0.1 : alpha;
		this.gamma = gamma == null ? 0.9 : gamma;
		this.q = Array.from({ length: states }, function () { return new Array(actions).fill(0); });
	}
	QLearning.prototype.update = function (s, a, reward, sNext, terminal) {
		var target = reward + (terminal ? 0 : this.gamma * Math.max.apply(null, this.q[sNext]));
		this.q[s][a] += this.alpha * (target - this.q[s][a]);
	};
	/** transitions: [[s, a, reward, sNext, terminal?], ...] swept epochs times. */
	QLearning.prototype.trainTransitions = function (transitions, epochs) {
		for (var e = 0; e < (epochs || 1); e++) {
			var self = this;
			transitions.forEach(function (t) { self.update(t[0], t[1], t[2], t[3], !!t[4]); });
		}
		return this;
	};
	QLearning.prototype.greedyAction = function (s) {
		var best = 0;
		this.q[s].forEach(function (v, i) { if (v > this.q[s][best]) best = i; }.bind(this));
		return best;
	};
	QLearning.prototype.policy = function () {
		var self = this;
		return this.q.map(function (_, s) { return self.greedyAction(s); });
	};
	/** Epsilon-greedy episodes over a caller MDP:
	 * env(state, action) -> {next, reward, terminal}. */
	QLearning.prototype.runEpisodes = function (env, episodes, epsilon, seed, startState, maxSteps) {
		var rng = new Rng(seed == null ? 1 : seed);
		var totalReward = 0;
		for (var ep = 0; ep < episodes; ep++) {
			var s = startState || 0;
			for (var step = 0; step < (maxSteps || 100); step++) {
				var a = rng.f64() < (epsilon == null ? 0.1 : epsilon)
					? rng.usize(this.actions) : this.greedyAction(s);
				var out = env(s, a);
				this.update(s, a, out.reward, out.next, !!out.terminal);
				totalReward += out.reward;
				s = out.next;
				if (out.terminal) break;
			}
		}
		return totalReward;
	};

	/* ------------------------------------------ optimizers / LP / symreg */
	/** Objective spec: {kind:'sphere',target} | {kind:'rosenbrock'} |
	 * {kind:'rastrigin'} | {kind:'ackley'} | function(x)->number. */
	function objectiveEval(obj, x) {
		if (typeof obj === 'function') return obj(x);
		if (obj.kind === 'sphere') return dist2(x, obj.target);
		if (obj.kind === 'rosenbrock') {
			var s = 0;
			for (var i = 0; i + 1 < x.length; i++) {
				s += 100 * Math.pow(x[i + 1] - x[i] * x[i], 2) + Math.pow(1 - x[i], 2);
			}
			return s;
		}
		if (obj.kind === 'rastrigin') {
			return 10 * x.length + x.reduce(function (acc, v) {
				return acc + v * v - 10 * Math.cos(2 * Math.PI * v);
			}, 0);
		}
		if (obj.kind === 'ackley') {
			var n = x.length;
			return -20 * Math.exp(-0.2 * Math.sqrt(dot(x, x) / n)) -
				Math.exp(x.reduce(function (acc, v) { return acc + Math.cos(2 * Math.PI * v); }, 0) / n) +
				20 + Math.E;
		}
		throw new Error('unknown objective kind: ' + obj.kind);
	}
	function objectiveDim(obj, fallback) {
		return obj && obj.kind === 'sphere' ? obj.target.length : Math.max(1, fallback || 2);
	}
	function simulatedAnnealing(obj, dim, seed, iters) {
		dim = objectiveDim(obj, dim);
		iters = Math.max(1, iters || 2000);
		var rng = new Rng(seed == null ? 7 : seed);
		var x = Array.from({ length: dim }, function () { return rng.range(-2, 2); });
		var fx = objectiveEval(obj, x);
		var best = x.slice(), fbest = fx;
		for (var it = 0; it < iters; it++) {
			var frac = it / iters;
			var temp = 2 * Math.pow(0.001 / 2, frac);
			var step = 0.5 * (1 - frac) + 0.01;
			var cand = x.map(function (v) { return v + step * rng.normal(); });
			var fc = objectiveEval(obj, cand);
			if (fc < fx || rng.f64() < Math.exp((fx - fc) / temp)) {
				x = cand; fx = fc;
				if (fc < fbest) { best = x.slice(); fbest = fc; }
			}
		}
		return { x: best, value: fbest, evaluations: iters };
	}
	function tabuSearch(obj, dim, seed, iters) {
		dim = objectiveDim(obj, dim);
		iters = Math.max(1, iters || 200);
		var rng = new Rng(seed == null ? 7 : seed);
		var x = Array.from({ length: dim }, function () { return rng.range(-2, 2); });
		var best = x.slice(), fbest = objectiveEval(obj, x);
		var tabu = [], evals = 1;
		function quantize(v) { return v.map(function (c) { return Math.round(c * 4); }).join(','); }
		for (var it = 0; it < iters; it++) {
			var step = 0.6 * (1 - it / iters) + 0.02;
			var chosen = null, chosenF = Infinity;
			for (var t = 0; t < 24; t++) {
				var cand = x.map(function (v) { return v + step * rng.normal(); });
				var fc = objectiveEval(obj, cand);
				evals++;
				if (tabu.indexOf(quantize(cand)) !== -1 && fc >= fbest) continue;
				if (fc < chosenF) { chosen = cand; chosenF = fc; }
			}
			if (chosen) {
				tabu.push(quantize(x));
				if (tabu.length > 32) tabu.shift();
				x = chosen;
				if (chosenF < fbest) { best = x.slice(); fbest = chosenF; }
			}
		}
		return { x: best, value: fbest, evaluations: evals };
	}
	function particleSwarm(obj, dim, seed, iters) {
		dim = objectiveDim(obj, dim);
		iters = Math.max(1, iters || 200);
		var rng = new Rng(seed == null ? 7 : seed);
		var n = Math.min(10 + 4 * dim, 60);
		var pos = Array.from({ length: n }, function () {
			return Array.from({ length: dim }, function () { return rng.range(-3, 3); });
		});
		var vel = Array.from({ length: n }, function () {
			return Array.from({ length: dim }, function () { return rng.range(-0.5, 0.5); });
		});
		var pbest = pos.map(function (p) { return p.slice(); });
		var pbestF = pos.map(function (p) { return objectiveEval(obj, p); });
		var evals = n;
		var gi = 0;
		pbestF.forEach(function (f, i) { if (f < pbestF[gi]) gi = i; });
		var gbest = pbest[gi].slice(), gbestF = pbestF[gi];
		for (var it = 0; it < iters; it++) {
			var w = 0.9 - 0.5 * it / iters;
			for (var i = 0; i < n; i++) {
				for (var d = 0; d < dim; d++) {
					vel[i][d] = clamp(w * vel[i][d] +
						1.5 * rng.f64() * (pbest[i][d] - pos[i][d]) +
						1.5 * rng.f64() * (gbest[d] - pos[i][d]), -2, 2);
					pos[i][d] += vel[i][d];
				}
				var f = objectiveEval(obj, pos[i]);
				evals++;
				if (f < pbestF[i]) {
					pbestF[i] = f; pbest[i] = pos[i].slice();
					if (f < gbestF) { gbestF = f; gbest = pos[i].slice(); }
				}
			}
		}
		return { x: gbest, value: gbestF, evaluations: evals };
	}
	function differentialEvolution(obj, dim, seed, iters) {
		dim = objectiveDim(obj, dim);
		iters = Math.max(1, iters || 200);
		var rng = new Rng(seed == null ? 7 : seed);
		var n = clamp(12 * dim, 12, 80);
		var pop = Array.from({ length: n }, function () {
			return Array.from({ length: dim }, function () { return rng.range(-4, 4); });
		});
		var fit = pop.map(function (p) { return objectiveEval(obj, p); });
		var evals = n;
		for (var gen = 0; gen < iters; gen++) {
			for (var i = 0; i < n; i++) {
				function pick() { var j; do { j = rng.usize(n); } while (j === i); return j; }
				var a = pick(), b = pick(), c = pick();
				var jRand = rng.usize(dim);
				var trial = Array.from({ length: dim }, function (_, d) {
					return d === jRand || rng.f64() < 0.9
						? pop[a][d] + 0.7 * (pop[b][d] - pop[c][d]) : pop[i][d];
				});
				var ft = objectiveEval(obj, trial);
				evals++;
				if (ft <= fit[i]) { pop[i] = trial; fit[i] = ft; }
			}
		}
		var bi = 0;
		fit.forEach(function (f, i) { if (f < fit[bi]) bi = i; });
		return { x: pop[bi].slice(), value: fit[bi], evaluations: evals };
	}
	/** sep-CMA-ES-lite: diagonal covariance, weighted recombination,
	 * cumulative step-size adaptation (pseudo_sweep_ml.rs cma_lite). */
	function cmaLite(obj, dim, seed, iters) {
		dim = objectiveDim(obj, dim);
		iters = Math.max(1, iters || 200);
		var rng = new Rng(seed == null ? 7 : seed);
		var lambda = Math.max(4 + Math.floor(3 * Math.log(dim)), 6);
		var mu = Math.floor(lambda / 2);
		var weightsRaw = Array.from({ length: mu }, function (_, i) {
			return Math.log(mu + 0.5) - Math.log(i + 1);
		});
		var wSum = weightsRaw.reduce(function (s, v) { return s + v; }, 0);
		var weights = weightsRaw.map(function (w) { return w / wSum; });
		var muEff = 1 / weights.reduce(function (s, w) { return s + w * w; }, 0);
		var cSigma = (muEff + 2) / (dim + muEff + 5);
		var dSigma = 1 + 2 * Math.max(Math.sqrt((muEff - 1) / (dim + 1)) - 1, 0) + cSigma;
		var cC = (4 + muEff / dim) / (dim + 4 + 2 * muEff / dim);
		var c1 = 2 / (Math.pow(dim + 1.3, 2) + muEff);
		var cMu = Math.min(1 - c1,
			2 * (muEff - 2 + 1 / muEff) / (Math.pow(dim + 2, 2) + muEff));
		var expectedNorm = Math.sqrt(dim) * (1 - 1 / (4 * dim) + 1 / (21 * dim * dim));
		var meanVec = Array.from({ length: dim }, function () { return rng.range(-1, 1); });
		var sigma = 1;
		var diag = new Array(dim).fill(1);
		var pSigma = new Array(dim).fill(0);
		var pC = new Array(dim).fill(0);
		var best = meanVec.slice(), fbest = objectiveEval(obj, meanVec);
		var evals = 1;
		for (var gen = 0; gen < iters; gen++) {
			var pop = [];
			for (var li = 0; li < lambda; li++) {
				var z = Array.from({ length: dim }, function () { return rng.normal(); });
				var x = z.map(function (zv, d) { return meanVec[d] + sigma * Math.sqrt(diag[d]) * zv; });
				var f = objectiveEval(obj, x);
				evals++;
				if (f < fbest) { fbest = f; best = x.slice(); }
				pop.push({ f: f, x: x, z: z });
			}
			pop.sort(function (a, b) { return a.f - b.f; });
			var oldMean = meanVec.slice();
			for (var d = 0; d < dim; d++) {
				meanVec[d] = weights.reduce(function (s, w, i) { return s + w * pop[i].x[d]; }, 0);
			}
			var y = meanVec.map(function (mv, d) {
				return (mv - oldMean[d]) / (sigma * Math.sqrt(diag[d]));
			});
			var csFactor = Math.sqrt(cSigma * (2 - cSigma) * muEff);
			for (var d2 = 0; d2 < dim; d2++) pSigma[d2] = (1 - cSigma) * pSigma[d2] + csFactor * y[d2];
			var pNorm = Math.sqrt(dot(pSigma, pSigma));
			sigma = clamp(sigma * Math.exp((cSigma / dSigma) * (pNorm / expectedNorm - 1)), 1e-12, 10);
			var hsig = pNorm / Math.sqrt(1 - Math.pow(1 - cSigma, 2)) <
				(1.4 + 2 / (dim + 1)) * expectedNorm ? 1 : 0;
			var ccFactor = Math.sqrt(cC * (2 - cC) * muEff);
			for (var d3 = 0; d3 < dim; d3++) {
				pC[d3] = (1 - cC) * pC[d3] + hsig * ccFactor * (meanVec[d3] - oldMean[d3]) / sigma;
				var rankMu = 0;
				for (var i2 = 0; i2 < mu; i2++) {
					var step = (pop[i2].x[d3] - oldMean[d3]) / sigma;
					rankMu += weights[i2] * step * step;
				}
				diag[d3] = clamp((1 - c1 - cMu) * diag[d3] +
					c1 * (pC[d3] * pC[d3] + (1 - hsig) * cC * (2 - cC) * diag[d3]) +
					cMu * rankMu, 1e-14, 1e6);
			}
		}
		return { x: best, value: fbest, evaluations: evals };
	}
	/** Maximize c^T x s.t. A x <= b, x >= 0 (b >= 0; primal simplex).
	 * Returns {x, objective} or null (unbounded/invalid). */
	function lpSimplex(c, a, b) {
		var n = c.length, m = a.length;
		if (b.some(function (v) { return v < -1e-12; }) ||
			a.some(function (r) { return r.length !== n; })) return null;
		var cols = n + m + 1;
		var t = Array.from({ length: m + 1 }, function () { return new Array(cols).fill(0); });
		for (var i = 0; i < m; i++) {
			for (var j = 0; j < n; j++) t[i][j] = a[i][j];
			t[i][n + i] = 1;
			t[i][cols - 1] = b[i];
		}
		for (var j2 = 0; j2 < n; j2++) t[m][j2] = -c[j2];
		var basis = Array.from({ length: m }, function (_, i2) { return n + i2; });
		for (var iter = 0; iter < 10000; iter++) {
			var enter = -1, mostNeg = -1e-10;
			for (var j3 = 0; j3 < n + m; j3++) {
				if (t[m][j3] < mostNeg) { mostNeg = t[m][j3]; enter = j3; }
			}
			if (enter === -1) break;
			var leave = -1, bestRatio = Infinity;
			for (var i3 = 0; i3 < m; i3++) {
				if (t[i3][enter] > 1e-10) {
					var ratio = t[i3][cols - 1] / t[i3][enter];
					if (ratio < bestRatio - 1e-12) { bestRatio = ratio; leave = i3; }
				}
			}
			if (leave === -1) return null; // unbounded
			var piv = t[leave][enter];
			for (var j4 = 0; j4 < cols; j4++) t[leave][j4] /= piv;
			for (var i4 = 0; i4 <= m; i4++) {
				if (i4 === leave) continue;
				var f = t[i4][enter];
				if (f !== 0) for (var j5 = 0; j5 < cols; j5++) t[i4][j5] -= f * t[leave][j5];
			}
			basis[leave] = enter;
		}
		var x = new Array(n).fill(0);
		basis.forEach(function (bv, i5) { if (bv < n) x[bv] = t[i5][cols - 1]; });
		return { x: x, objective: dot(c, x) };
	}
	var SYMREG_BASIS = ['1', 'x', 'x^2', 'x^3', 'sin(x)', 'cos(x)', 'exp(-x)',
		'log1p|x|', '1/(1+|x|)', 'sqrt|x|'];
	function symregBasis(name, x) {
		switch (name) {
			case '1': return 1;
			case 'x': return x;
			case 'x^2': return x * x;
			case 'x^3': return x * x * x;
			case 'sin(x)': return Math.sin(x);
			case 'cos(x)': return Math.cos(x);
			case 'exp(-x)': return Math.min(Math.exp(-x), 1e6);
			case 'log1p|x|': return Math.log(1 + Math.abs(x));
			case '1/(1+|x|)': return 1 / (1 + Math.abs(x));
			case 'sqrt|x|': return Math.sqrt(Math.abs(x));
			default: return 0;
		}
	}
	/** Sparse symbolic regression: subsets <=3 of basis, BIC choice. */
	function symbolicRegression(xs, ys) {
		var n = xs.length;
		if (n < 3 || n !== ys.length) return null;
		var yMean = mean(ys);
		var ssTot = ys.reduce(function (s, y) { return s + Math.pow(y - yMean, 2); }, 0);
		var nb = SYMREG_BASIS.length;
		var subsets = [];
		for (var i = 0; i < nb; i++) {
			subsets.push([i]);
			for (var j = i + 1; j < nb; j++) {
				subsets.push([i, j]);
				for (var k = j + 1; k < nb; k++) subsets.push([i, j, k]);
			}
		}
		var best = null;
		subsets.forEach(function (subset) {
			var p = subset.length;
			var ata = Array.from({ length: p }, function () { return new Array(p).fill(0); });
			var aty = new Array(p).fill(0);
			for (var idx = 0; idx < n; idx++) {
				var row = subset.map(function (bi) { return symregBasis(SYMREG_BASIS[bi], xs[idx]); });
				for (var a = 0; a < p; a++) {
					aty[a] += row[a] * ys[idx];
					for (var b = 0; b < p; b++) ata[a][b] += row[a] * row[b];
				}
			}
			for (var d = 0; d < p; d++) ata[d][d] += 1e-10;
			var coef = solve(ata, aty);
			if (!coef) return;
			var sse = 0;
			for (var idx2 = 0; idx2 < n; idx2++) {
				var pred = subset.reduce(function (s, bi, ci) {
					return s + coef[ci] * symregBasis(SYMREG_BASIS[bi], xs[idx2]);
				}, 0);
				sse += Math.pow(ys[idx2] - pred, 2);
			}
			var bic = n * Math.log(Math.max(sse / n, 1e-300)) + p * Math.log(n);
			if (!best || bic < best.bic) best = { bic: bic, subset: subset, coef: coef, sse: sse };
		});
		if (!best) return null;
		var terms = best.subset.map(function (bi, i) {
			return { coef: best.coef[i], basis: SYMREG_BASIS[bi] };
		});
		var expression = terms.map(function (t) {
			if (t.basis === '1') return fmtNum(t.coef);
			if (Math.abs(t.coef - 1) < 1e-9) return t.basis;
			return fmtNum(t.coef) + '*' + t.basis;
		}).join(' + ').replace(/\+ -/g, '- ');
		return {
			expression: expression, terms: terms,
			rmse: Math.sqrt(best.sse / n),
			r2: ssTot > 0 ? 1 - best.sse / ssTot : 1,
		};
	}

	/* ------------------------------ LSH / t-digest / reservoir / signal */
	function lshCollisionProbability(similarity, bands, rows) {
		return 1 - Math.pow(1 - Math.pow(similarity, rows), bands);
	}
	function HyperplaneLsh(points, nPlanes, seed) {
		var dim = points.length ? points[0].length : 0;
		var rng = new Rng(seed == null ? 42 : seed);
		this.planes = Array.from({ length: Math.min(nPlanes || 16, 64) }, function () {
			return Array.from({ length: dim }, function () { return rng.normal(); });
		});
		this.points = points;
		this.buckets = {};
		var self = this;
		points.forEach(function (p, i) {
			var key = self.hash(p);
			(self.buckets[key] = self.buckets[key] || []).push(i);
		});
	}
	HyperplaneLsh.prototype.hash = function (x) {
		var h = 0n;
		this.planes.forEach(function (plane, i) {
			if (dot(plane, x) >= 0) h |= 1n << BigInt(i);
		});
		return h;
	};
	HyperplaneLsh.prototype.candidates = function (x) {
		return (this.buckets[this.hash(x)] || []).slice();
	};
	HyperplaneLsh.prototype.nearest = function (x) {
		var cand = this.candidates(x);
		if (!cand.length) cand = this.points.map(function (_, i) { return i; });
		if (!cand.length) return null;
		var best = null;
		var self = this;
		cand.forEach(function (i) {
			var d = Math.sqrt(dist2(self.points[i], x));
			if (!best || d < best.distance) best = { index: i, distance: d };
		});
		return best;
	};
	/** t-digest (Dunning) with k1 scale function. */
	function TDigest(compression) {
		this.centroids = [];
		this.compression = compression == null ? 100 : compression;
		this.count = 0;
	}
	TDigest.prototype._k1 = function (q) {
		return this.compression / (2 * Math.PI) * Math.asin(clamp(2 * q - 1, -1, 1));
	};
	TDigest.prototype.add = function (x) { this.addWeighted(x, 1); };
	TDigest.prototype.addWeighted = function (x, w) {
		this.centroids.push([x, w]);
		this.count += w;
		if (this.centroids.length > Math.max(this.compression * 4, 64)) this.compress();
	};
	TDigest.prototype.compress = function () {
		if (this.centroids.length <= 1) return;
		this.centroids.sort(function (a, b) { return a[0] - b[0]; });
		var total = this.count, merged = [], cum = 0;
		var curMean = this.centroids[0][0], curW = this.centroids[0][1];
		for (var i = 1; i < this.centroids.length; i++) {
			var meanC = this.centroids[i][0], w = this.centroids[i][1];
			var q0 = cum / total, q1 = (cum + curW + w) / total;
			if (this._k1(q1) - this._k1(q0) <= 1) {
				curMean = (curMean * curW + meanC * w) / (curW + w);
				curW += w;
			} else {
				merged.push([curMean, curW]);
				cum += curW;
				curMean = meanC; curW = w;
			}
		}
		merged.push([curMean, curW]);
		this.centroids = merged;
	};
	TDigest.prototype.quantile = function (q) {
		this.compress();
		if (!this.centroids.length) return NaN;
		if (q <= 0) return this.centroids[0][0];
		if (q >= 1) return this.centroids[this.centroids.length - 1][0];
		var target = q * this.count, cum = 0;
		for (var i = 0; i < this.centroids.length; i++) {
			var meanC = this.centroids[i][0], w = this.centroids[i][1];
			var center = cum + w / 2;
			if (target <= center) {
				if (i === 0) return meanC;
				var prevMean = this.centroids[i - 1][0], prevW = this.centroids[i - 1][1];
				var prevCenter = cum - prevW / 2;
				var frac = (target - prevCenter) / Math.max(center - prevCenter, 1e-12);
				return prevMean + clamp(frac, 0, 1) * (meanC - prevMean);
			}
			cum += w;
		}
		return this.centroids[this.centroids.length - 1][0];
	};
	TDigest.prototype.cdf = function (x) {
		this.compress();
		if (!this.centroids.length) return 0;
		var cum = 0;
		for (var i = 0; i < this.centroids.length; i++) {
			var meanC = this.centroids[i][0], w = this.centroids[i][1];
			if (x < meanC) {
				if (i === 0) return 0;
				var prevMean = this.centroids[i - 1][0], prevW = this.centroids[i - 1][1];
				var frac = (x - prevMean) / Math.max(meanC - prevMean, 1e-12);
				return ((cum - prevW / 2) + clamp(frac, 0, 1) * (w / 2 + prevW / 2)) / this.count;
			}
			cum += w;
		}
		return 1;
	};
	TDigest.prototype.centroidCount = function () { this.compress(); return this.centroids.length; };
	/** Reservoir sampling (Algorithm R). */
	function reservoirSample(stream, k, seed) {
		var rng = new Rng(seed == null ? 42 : seed);
		var reservoir = [];
		stream.forEach(function (item, i) {
			if (reservoir.length < k) reservoir.push(item);
			else {
				var j = rng.usize(i + 1);
				if (j < k) reservoir[j] = item;
			}
		});
		return reservoir;
	}
	/** Weighted reservoir (A-Res): pairs [[item, weight], ...]. */
	function weightedReservoirSample(stream, k, seed) {
		var rng = new Rng(seed == null ? 42 : seed);
		var keyed = stream.map(function (pair) {
			var u = Math.max(rng.f64(), 1e-12);
			return [Math.pow(u, 1 / Math.max(pair[1], 1e-12)), pair[0]];
		});
		keyed.sort(function (a, b) { return b[0] - a[0]; });
		return keyed.slice(0, k).map(function (pair) { return pair[1]; });
	}
	function fftCore(a, inverse) {
		var n = a.length;
		var j = 0;
		for (var i = 1; i < n; i++) {
			var bit = n >> 1;
			for (; j & bit; bit >>= 1) j ^= bit;
			j ^= bit;
			if (i < j) { var t = a[i]; a[i] = a[j]; a[j] = t; }
		}
		for (var len = 2; len <= n; len <<= 1) {
			var ang = 2 * Math.PI / len * (inverse ? 1 : -1);
			var wlen = { re: Math.cos(ang), im: Math.sin(ang) };
			for (var i2 = 0; i2 < n; i2 += len) {
				var w = { re: 1, im: 0 };
				for (var k = 0; k < len / 2; k++) {
					var u = a[i2 + k];
					var v0 = a[i2 + k + len / 2];
					var v = { re: v0.re * w.re - v0.im * w.im, im: v0.re * w.im + v0.im * w.re };
					a[i2 + k] = { re: u.re + v.re, im: u.im + v.im };
					a[i2 + k + len / 2] = { re: u.re - v.re, im: u.im - v.im };
					w = { re: w.re * wlen.re - w.im * wlen.im, im: w.re * wlen.im + w.im * wlen.re };
				}
			}
		}
		return a;
	}
	function nextPow2(n) { var p = 1; while (p < n) p <<= 1; return p; }
	/** Iterative radix-2 FFT, zero-padded to next power of two.
	 * Returns [{re, im, magnitude(), phase()}] as plain {re, im}. */
	function fft(input) {
		var n = Math.max(1, nextPow2(input.length));
		var a = Array.from({ length: n }, function (_, i) {
			return { re: input[i] || 0, im: 0 };
		});
		return fftCore(a, false);
	}
	function ifft(input) {
		var a = input.map(function (c) { return { re: c.re, im: c.im }; });
		var n = a.length;
		fftCore(a, true);
		return a.map(function (c) { return { re: c.re / n, im: c.im / n }; });
	}
	/** DCT-II, orthonormal scaling. */
	function dct(input) {
		var n = input.length;
		return Array.from({ length: n }, function (_, k) {
			var scale = k === 0 ? Math.sqrt(1 / n) : Math.sqrt(2 / n);
			var sum = 0;
			for (var i = 0; i < n; i++) {
				sum += input[i] * Math.cos(Math.PI * k * (2 * i + 1) / (2 * n));
			}
			return scale * sum;
		});
	}
	function idct(coeffs) {
		var n = coeffs.length;
		return Array.from({ length: n }, function (_, i) {
			var sum = 0;
			for (var k = 0; k < n; k++) {
				var scale = k === 0 ? Math.sqrt(1 / n) : Math.sqrt(2 / n);
				sum += scale * coeffs[k] * Math.cos(Math.PI * k * (2 * i + 1) / (2 * n));
			}
			return sum;
		});
	}
	/** Haar wavelet, orthonormal multi-level; zero-padded to pow2. */
	function haarDwt(input) {
		var n = Math.max(1, nextPow2(input.length));
		var a = Array.from({ length: n }, function (_, i) { return input[i] || 0; });
		var inv = 1 / Math.sqrt(2);
		for (var len = n; len >= 2; len >>= 1) {
			var half = len / 2, tmp = a.slice();
			for (var i = 0; i < half; i++) {
				tmp[i] = (a[2 * i] + a[2 * i + 1]) * inv;
				tmp[half + i] = (a[2 * i] - a[2 * i + 1]) * inv;
			}
			a = tmp;
		}
		return a;
	}
	function haarIdwt(coeffs) {
		var n = coeffs.length;
		var a = coeffs.slice();
		var inv = 1 / Math.sqrt(2);
		for (var len = 2; len <= n; len <<= 1) {
			var half = len / 2, tmp = a.slice();
			for (var i = 0; i < half; i++) {
				tmp[2 * i] = (a[i] + a[half + i]) * inv;
				tmp[2 * i + 1] = (a[i] - a[half + i]) * inv;
			}
			a = tmp;
		}
		return a;
	}
	/** Autocorrelation lags 0..maxLag, lag 0 = 1 (biased norm). */
	function autocorrelation(series, maxLag) {
		var n = series.length, m = mean(series);
		var denom = series.reduce(function (s, v) { return s + Math.pow(v - m, 2); }, 0);
		var out = [];
		for (var lag = 0; lag <= (maxLag == null ? n - 1 : maxLag); lag++) {
			if (denom <= 0) { out.push(lag === 0 ? 1 : 0); continue; }
			var sum = 0;
			for (var i = 0; i + lag < n; i++) sum += (series[i] - m) * (series[i + lag] - m);
			out.push(sum / denom);
		}
		return out;
	}
	/** Partial autocorrelation via Durbin-Levinson. */
	function partialAutocorrelation(series, maxLag) {
		maxLag = maxLag == null ? Math.min(10, series.length - 1) : maxLag;
		var acf = autocorrelation(series, maxLag);
		var pacf = [1];
		var phi = [];
		for (var k = 1; k <= maxLag; k++) {
			var num = acf[k], den = 1;
			for (var j = 0; j < k - 1; j++) {
				num -= phi[j] * acf[k - 1 - j];
				den -= phi[j] * acf[j + 1];
			}
			var phiKk = den === 0 ? 0 : num / den;
			var next = [];
			for (var j2 = 0; j2 < k - 1; j2++) next.push(phi[j2] - phiKk * phi[k - 2 - j2]);
			next.push(phiKk);
			phi = next;
			pacf.push(phiKk);
		}
		return pacf;
	}

	/* ------------------------------------------------ pseudo_more_ml.rs */
	function medianSorted(s) {
		var n = s.length;
		return n % 2 === 1 ? s[Math.floor(n / 2)] : (s[n / 2 - 1] + s[n / 2]) / 2;
	}
	function quantileSorted(s, p) {
		if (s.length === 1) return s[0];
		var pos = p * (s.length - 1);
		var lo = Math.floor(pos), hi = Math.min(lo + 1, s.length - 1);
		return s[lo] + (s[hi] - s[lo]) * (pos - lo);
	}
	/** Median/MAD modified z-score, IQR fallback. Structured result
	 * plus the Rust answer text/confidence/mechanism. */
	function anomalies(values) {
		if (!values || values.length < 4 || values.length > 1000 ||
			values.some(function (v) { return !isNum(v); })) return null;
		var sorted = values.slice().sort(function (a, b) { return a - b; });
		var med = medianSorted(sorted);
		var devs = values.map(function (v) { return Math.abs(v - med); })
			.sort(function (a, b) { return a - b; });
		var mad = medianSorted(devs);
		var q1 = quantileSorted(sorted, 0.25), q3 = quantileSorted(sorted, 0.75);
		var iqr = q3 - q1;
		var mu = mean(values);
		var std = Math.sqrt(mean(values.map(function (v) { return Math.pow(v - mu, 2); })));
		var method, isOut;
		if (mad > 1e-12) {
			method = 'modified z-score (MAD), |z|>3.5';
			isOut = function (v) { return Math.abs(0.6745 * (v - med) / mad) > 3.5; };
		} else if (iqr > 1e-12) {
			method = 'IQR fences (MAD=0)';
			isOut = function (v) { return v < q1 - 1.5 * iqr || v > q3 + 1.5 * iqr; };
		} else {
			method = 'differs from median (MAD=IQR=0)';
			isOut = function (v) { return Math.abs(v - med) > 1e-12; };
		}
		var hits = [];
		values.forEach(function (v, i) { if (isOut(v)) hits.push({ index: i, value: v }); });
		var stats = 'median=' + fmtNum(med) + ', MAD=' + fmtNum(mad) + ', mean=' + fmtNum(mu) +
			', std=' + std.toFixed(4) + ', n=' + values.length + ', method=' + method;
		var text = hits.length
			? 'anomalies at ' + hits.map(function (h) {
				return 'index ' + h.index + ': ' + fmtNum(h.value) +
					(std > 1e-12 ? ', z=' + ((h.value - mu) / std).toFixed(2) : '');
			}).join('; ') + ' (' + stats + ')'
			: 'no anomalies (' + stats + ')';
		var out = ans(text, hits.length ? 0.92 : 0.90, 'anomaly-detection');
		out.hits = hits; out.median = med; out.mad = mad; out.mean = mu; out.std = std;
		out.method = method;
		return out;
	}
	/** Holt linear-trend smoothing, alpha/beta grid-searched on SSE. */
	function forecast(values, horizon) {
		horizon = horizon == null ? 1 : horizon;
		if (!values || values.length < 3 || values.length > 1000 ||
			horizon === 0 || horizon > 52 ||
			values.some(function (v) { return !isNum(v); })) return null;
		var n = values.length, best = null;
		for (var ai = 1; ai <= 9; ai++) for (var bi = 1; bi <= 10; bi++) {
			var alpha = ai * 0.1, beta = bi * 0.05;
			var level = values[0], trend = values[1] - values[0], sse = 0;
			for (var t = 1; t < n; t++) {
				var err = values[t] - (level + trend);
				sse += err * err;
				var newLevel = alpha * values[t] + (1 - alpha) * (level + trend);
				trend = beta * (newLevel - level) + (1 - beta) * trend;
				level = newLevel;
			}
			if (!best || sse < best.sse - 1e-12) {
				best = { sse: sse, level: level, trend: trend, alpha: alpha, beta: beta };
			}
		}
		var mx = (n - 1) / 2, my = mean(values);
		var slopeNum = 0, slopeDen = 0;
		values.forEach(function (v, t) {
			slopeNum += (t - mx) * (v - my);
			slopeDen += Math.pow(t - mx, 2);
		});
		var slope = slopeNum / slopeDen;
		var next = Array.from({ length: horizon }, function (_, h) {
			return best.level + (h + 1) * best.trend;
		});
		var rmse = Math.sqrt(best.sse / (n - 1));
		var scale = Math.max(Math.sqrt(mean(values.map(function (v) {
			return Math.pow(v - my, 2);
		}))), 1e-9);
		var conf = clamp(0.95 - 0.10 * Math.min(rmse / scale, 1), 0.85, 0.95);
		var out = ans('forecast next ' + horizon + ': ' + next.map(fmtNum).join(', ') +
			' (Holt exp smoothing alpha=' + fmtNum(best.alpha) + ', beta=' + fmtNum(best.beta) +
			', linear trend slope=' + fmtNum(slope) + '/step, one-step RMSE=' + fmtNum(rmse) + ')',
			conf, 'forecasting');
		out.next = next; out.alpha = best.alpha; out.beta = best.beta;
		out.level = best.level; out.trend = best.trend; out.slope = slope; out.rmse = rmse;
		return out;
	}
	/** User-user CF. Payload string as Rust, or {ratings, target}
	 * where ratings = {user: {item: rating}}. */
	function recommend(payload) {
		var users = [], target, rmin = Infinity, rmax = -Infinity;
		var items = new Set();
		if (typeof payload === 'string') {
			var lower = payload.trim().toLowerCase();
			var splitAt = lower.lastIndexOf(' for ');
			if (splitAt === -1) return null;
			target = lower.slice(splitAt + 5).trim();
			var left = lower.slice(0, splitAt).trim().replace(/^ratings\s*/, '');
			var chunks = left.split(/\s+/).filter(Boolean);
			for (var ci = 0; ci < chunks.length; ci++) {
				var colon = chunks[ci].indexOf(':');
				if (colon <= 0 || users.length >= 200) return null;
				var ratings = {};
				var pairs = chunks[ci].slice(colon + 1).split(',').filter(Boolean);
				for (var pi = 0; pi < pairs.length; pi++) {
					var eq = pairs[pi].indexOf('=');
					if (eq <= 0) return null;
					var item = pairs[pi].slice(0, eq);
					var r = parseFloat(pairs[pi].slice(eq + 1));
					if (!isFinite(r)) return null;
					rmin = Math.min(rmin, r); rmax = Math.max(rmax, r);
					items.add(item); ratings[item] = r;
				}
				if (!Object.keys(ratings).length || items.size > 1000) return null;
				users.push({ user: chunks[ci].slice(0, colon), ratings: ratings });
			}
		} else if (payload && payload.ratings) {
			target = String(payload.target || '').toLowerCase();
			Object.keys(payload.ratings).forEach(function (user) {
				var ratings = {};
				Object.keys(payload.ratings[user]).forEach(function (item) {
					var r = payload.ratings[user][item];
					rmin = Math.min(rmin, r); rmax = Math.max(rmax, r);
					items.add(item.toLowerCase()); ratings[item.toLowerCase()] = r;
				});
				users.push({ user: user.toLowerCase(), ratings: ratings });
			});
		} else return null;
		var mineEntry = users.filter(function (u) { return u.user === target; })[0];
		if (!mineEntry) return null;
		var mine = mineEntry.ratings;
		var preds = [];
		items.forEach(function (item) {
			if (mine[item] !== undefined) return;
			var num = 0, den = 0, neighbours = 0;
			users.forEach(function (entry) {
				if (entry.user === target || entry.ratings[item] === undefined) return;
				var dotP = 0, na = 0, nb = 0;
				Object.keys(mine).forEach(function (i) {
					if (entry.ratings[i] !== undefined) {
						dotP += mine[i] * entry.ratings[i];
						na += mine[i] * mine[i];
						nb += entry.ratings[i] * entry.ratings[i];
					}
				});
				if (na <= 0 || nb <= 0) return;
				var sim = dotP / (Math.sqrt(na) * Math.sqrt(nb));
				if (sim <= 0) return;
				num += sim * entry.ratings[item];
				den += sim;
				neighbours++;
			});
			if (den > 0) {
				preds.push({ item: item, score: clamp(num / den, rmin, rmax), neighbours: neighbours });
			}
		});
		if (!preds.length) return null;
		preds.sort(function (a, b) { return b.score - a.score || (a.item < b.item ? -1 : 1); });
		var maxNeighbours = Math.max.apply(null, preds.map(function (p) { return p.neighbours; }));
		var conf = Math.min(0.85 + 0.02 * Math.min(maxNeighbours, 3), 0.92);
		var out = ans('recommendations for ' + target + ': ' + preds.map(function (p) {
			return p.item + '=' + p.score.toFixed(2) + ' (' + p.neighbours +
				' neighbour' + (p.neighbours === 1 ? '' : 's') + ')';
		}).join(', '), conf, 'collaborative-filtering');
		out.predictions = preds;
		return out;
	}
	var LANG_SAMPLES = [
		['en', 'English', 'the quick brown fox jumps over the lazy dog and the people of the ' +
			'world have been saying that this is the way things should be done ' +
			'when you want to know what is happening in the morning and the ' +
			'evening with your friends and family at home thank you very much'],
		['es', 'Spanish', 'hola gracias por todo el mundo es muy grande y las personas de la ' +
			'casa tienen que ir a la escuela en la manana con los amigos porque ' +
			'nosotros queremos saber lo que pasa en el pueblo y en la ciudad ' +
			'muchas gracias por su ayuda hasta luego'],
		['fr', 'French', 'bonjour le monde merci beaucoup les gens de la maison vont a ' +
			'lecole dans le matin avec les amis parce que nous voulons savoir ' +
			'ce qui se passe dans le village et dans la ville je vous remercie ' +
			'pour votre aide au revoir et bonne journee a tous'],
		['de', 'German', 'guten tag und vielen dank die welt ist sehr gross und die leute ' +
			'im haus muessen am morgen zur schule gehen mit ihren freunden weil ' +
			'wir wissen wollen was in dem dorf und in der stadt geschieht ich ' +
			'danke ihnen fuer ihre hilfe auf wiedersehen'],
		['pt', 'Portuguese', 'ola obrigado por tudo o mundo e muito grande e as pessoas da casa ' +
			'tem que ir para a escola de manha com os amigos porque nos ' +
			'queremos saber o que acontece na aldeia e na cidade muito ' +
			'obrigado pela sua ajuda ate logo'],
	];
	function trigramProfile(text) {
		var norm = String(text).toLowerCase().replace(/[^a-z\u00C0-\uFFFF]/gi, ' ');
		var padded = '  ' + norm.split(/\s+/).filter(Boolean).join(' ') + ' ';
		var prof = {};
		for (var i = 0; i + 3 <= padded.length; i++) {
			var tri = padded.slice(i, i + 3);
			prof[tri] = (prof[tri] || 0) + 1;
		}
		return prof;
	}
	/** Char-trigram language ID (en/es/fr/de/pt); declines weak/thin. */
	function identifyLanguage(text) {
		text = String(text || '');
		if (text.length > 4096 || (text.match(/[A-Za-z\u00C0-\uFFFF]/g) || []).length < 12) return null;
		var prof = trigramProfile(text);
		var keys = Object.keys(prof);
		if (!keys.length) return null;
		var normA = Math.sqrt(keys.reduce(function (s, k) { return s + prof[k] * prof[k]; }, 0));
		var scored = LANG_SAMPLES.map(function (sample) {
			var sp = trigramProfile(sample[2]);
			var dotP = keys.reduce(function (s, k) { return s + prof[k] * (sp[k] || 0); }, 0);
			var normB = Math.sqrt(Object.keys(sp).reduce(function (s, k) { return s + sp[k] * sp[k]; }, 0));
			return { code: sample[0], name: sample[1], score: dotP / (normA * normB) };
		}).sort(function (a, b) { return b.score - a.score; });
		var margin = scored[0].score - scored[1].score;
		if (scored[0].score < 0.08 || margin < 0.015) return null;
		var conf = 0.85 + 0.10 * Math.min(margin * 4, 1);
		var out = ans(scored[0].name + ' (' + scored[0].code + ') (char-trigram cosine=' +
			scored[0].score.toFixed(3) + ', margin over ' + scored[1].name + '=' +
			margin.toFixed(3) + ')', conf, 'language-id');
		out.code = scored[0].code; out.name = scored[0].name;
		out.score = scored[0].score; out.margin = margin; out.scored = scored;
		return out;
	}
	function mlWords(q) {
		return String(q).toLowerCase().split(/[^a-z0-9\u00C0-\uFFFF]+/i).filter(Boolean);
	}
	/** LDA collapsed Gibbs (alpha=0.5, beta=0.05, 8 restarts x 200). */
	function ldaTopics(docs, k) {
		if (!docs || k === 0 || k > 8 || docs.length < 2 || docs.length > 100) return null;
		var docWords = docs.map(function (d) {
			return mlWords(d).filter(function (w) { return w.length >= 2; });
		});
		if (docWords.some(function (d) { return !d.length; })) return null;
		var totalTokens = docWords.reduce(function (s, d) { return s + d.length; }, 0);
		if (totalTokens > 2000) return null;
		var vocab = Array.from(new Set([].concat.apply([], docWords))).sort();
		if (vocab.length < k || vocab.length > 500) return null;
		var wid = {};
		vocab.forEach(function (w, i) { wid[w] = i; });
		var docsIdx = docWords.map(function (d) { return d.map(function (w) { return wid[w]; }); });
		var alpha = 0.5, beta = 0.05, v = vocab.length;
		var bestRun = null;
		for (var restart = 0; restart < 8; restart++) {
			var rng = new Rng(0x4C44415F47494242n ^ (BigInt(restart) * 0x9E3779B9n));
			var z = docsIdx.map(function (doc, d) {
				return doc.map(function () { return restart === 0 ? d % k : rng.usize(k); });
			});
			var ndk = docs.map(function () { return new Array(k).fill(0); });
			var nkw = Array.from({ length: k }, function () { return new Array(vocab.length).fill(0); });
			var nk = new Array(k).fill(0);
			docsIdx.forEach(function (doc, d) {
				doc.forEach(function (w, i) {
					var t = z[d][i];
					ndk[d][t]++; nkw[t][w]++; nk[t]++;
				});
			});
			for (var sweep = 0; sweep < 200; sweep++) {
				for (var d = 0; d < docsIdx.length; d++) {
					for (var i = 0; i < docsIdx[d].length; i++) {
						var w = docsIdx[d][i], old = z[d][i];
						ndk[d][old]--; nkw[old][w]--; nk[old]--;
						var probs = Array.from({ length: k }, function (_, t) {
							return (ndk[d][t] + alpha) * (nkw[t][w] + beta) / (nk[t] + v * beta);
						});
						var sum = probs.reduce(function (s, p) { return s + p; }, 0);
						var r = rng.f64() * sum, newT = k - 1;
						for (var t2 = 0; t2 < k; t2++) {
							r -= probs[t2];
							if (r <= 0) { newT = t2; break; }
						}
						z[d][i] = newT;
						ndk[d][newT]++; nkw[newT][w]++; nk[newT]++;
					}
				}
			}
			if (nk.some(function (c) { return c === 0; })) continue;
			var ll = 0;
			docsIdx.forEach(function (doc, d) {
				doc.forEach(function (w) {
					var pw = 0;
					for (var t = 0; t < k; t++) {
						var theta = (ndk[d][t] + alpha) / (doc.length + k * alpha);
						var phi = (nkw[t][w] + beta) / (nk[t] + v * beta);
						pw += theta * phi;
					}
					ll += Math.log(Math.max(pw, 1e-300));
				});
			});
			if (!bestRun || ll > bestRun.ll) bestRun = { ll: ll, ndk: ndk, nkw: nkw };
		}
		if (!bestRun) return null;
		var topics = Array.from({ length: k }, function (_, t) {
			var ws = bestRun.nkw[t].map(function (c, w) { return [c, vocab[w]]; })
				.filter(function (pair) { return pair[0] > 0; })
				.sort(function (a, b) { return b[0] - a[0] || (a[1] < b[1] ? -1 : 1); });
			return { words: ws.slice(0, 5).map(function (pair) { return pair[1]; }), topic: t };
		}).sort(function (a, b) {
			return (a.words[0] || '') < (b.words[0] || '') ? -1 : 1;
		});
		var remap = {};
		topics.forEach(function (t, i) { remap[t.topic] = i; });
		var docTopics = docs.map(function (_, d) {
			var best = 0;
			bestRun.ndk[d].forEach(function (c, t) { if (c >= bestRun.ndk[d][best]) best = t; });
			return remap[best];
		});
		var out = ans(topics.map(function (t, i) {
			return 'topic ' + i + ': ' + t.words.join(', ');
		}).join('; ') + ' (doc topics: ' + docTopics.join(',') +
			'; LDA collapsed Gibbs, ' + docs.length + ' docs, ' + vocab.length + ' words)',
			0.88, 'lda-topics');
		out.topics = topics.map(function (t) { return t.words; });
		out.docTopics = docTopics;
		out.logLikelihood = bestRun.ll;
		return out;
	}
	/** pseudo_more_ml k-means answer form (centre-nearest first seed,
	 * empty-cluster re-seed, clusters sorted by centroid). */
	function kmeansAnswer(points, k) {
		if (!points || !points.length || points.length > 500 || k === 0 || k > 10 ||
			k > points.length) return null;
		var dim = points[0].length;
		if (dim === 0 || dim > 8 || points.some(function (p) {
			return p.length !== dim || p.some(function (v) { return !isNum(v); });
		})) return null;
		var centre = Array.from({ length: dim }, function (_, d) {
			return mean(points.map(function (p) { return p[d]; }));
		});
		var first = 0;
		points.forEach(function (p, i) {
			if (dist2(p, centre) < dist2(points[first], centre)) first = i;
		});
		var centroids = [points[first].slice()];
		while (centroids.length < k) {
			var next = 0, nextD = -Infinity;
			points.forEach(function (p, i) {
				var d = Math.min.apply(null, centroids.map(function (c) { return dist2(p, c); }));
				if (d >= nextD) { nextD = d; next = i; }
			});
			centroids.push(points[next].slice());
		}
		var assign = new Array(points.length).fill(0);
		for (var iter = 0; iter < 100; iter++) {
			var changed = false;
			points.forEach(function (p, i) {
				var best = 0, bd = Infinity;
				centroids.forEach(function (c, ci) {
					var d = dist2(p, c);
					if (d < bd) { bd = d; best = ci; }
				});
				if (best !== assign[i]) { assign[i] = best; changed = true; }
			});
			for (var c = 0; c < k; c++) {
				var members = points.filter(function (_, i) { return assign[i] === c; });
				if (!members.length) {
					var worst = 0, worstD = -Infinity;
					points.forEach(function (p, i) {
						var d = dist2(p, centroids[assign[i]]);
						if (d >= worstD) { worstD = d; worst = i; }
					});
					centroids[c] = points[worst].slice();
					changed = true;
				} else {
					centroids[c] = Array.from({ length: dim }, function (_, d) {
						return mean(members.map(function (p) { return p[d]; }));
					});
				}
			}
			if (!changed) break;
		}
		var inertia = points.reduce(function (s, p, i) { return s + dist2(p, centroids[assign[i]]); }, 0);
		var clusters = Array.from({ length: k }, function (_, c) {
			return {
				centroid: centroids[c],
				members: points.map(function (_, i) { return i; })
					.filter(function (i) { return assign[i] === c; }),
			};
		}).sort(function (a, b) {
			for (var d = 0; d < dim; d++) {
				if (a.centroid[d] !== b.centroid[d]) return a.centroid[d] - b.centroid[d];
			}
			return 0;
		});
		var out = ans(clusters.map(function (cl, i) {
			return 'cluster ' + i + ': centroid (' + cl.centroid.map(fmtNum).join(', ') +
				'), members [' + cl.members.join(', ') + ']';
		}).join('; ') + ' (inertia=' + fmtNum(inertia) + ')',
			k === 1 ? 0.95 : 0.92, 'kmeans');
		out.clusters = clusters; out.inertia = inertia; out.assignments = assign;
		return out;
	}
	/** PCA first component by power iteration (pseudo_more_ml.rs). */
	function pca(points) {
		if (!points || points.length < 3 || points.length > 500) return null;
		var dim = points[0].length;
		if (dim < 2 || dim > 16 || points.some(function (p) {
			return p.length !== dim || p.some(function (v) { return !isNum(v); });
		})) return null;
		var n = points.length;
		var means = Array.from({ length: dim }, function (_, d) {
			return mean(points.map(function (p) { return p[d]; }));
		});
		var cov = Array.from({ length: dim }, function () { return new Array(dim).fill(0); });
		points.forEach(function (p) {
			for (var i = 0; i < dim; i++) for (var j = 0; j < dim; j++) {
				cov[i][j] += (p[i] - means[i]) * (p[j] - means[j]) / (n - 1);
			}
		});
		var totalVar = 0;
		for (var i2 = 0; i2 < dim; i2++) totalVar += cov[i2][i2];
		if (totalVar <= 1e-15) return null;
		var starts = [new Array(dim).fill(1)];
		for (var s = 0; s < dim; s++) {
			var e = new Array(dim).fill(0); e[s] = 1; starts.push(e);
		}
		var best = null;
		starts.forEach(function (start) {
			var vec = start.slice();
			for (var iter = 0; iter < 1000; iter++) {
				var norm = Math.sqrt(dot(vec, vec));
				if (norm < 1e-15) break;
				vec = vec.map(function (v) { return v / norm; });
				var next = matvec(cov, vec);
				var delta = Math.sqrt(next.reduce(function (acc, v, i) {
					return acc + Math.pow(v - vec[i], 2);
				}, 0));
				vec = next;
				if (delta < 1e-13) break;
			}
			var norm2 = Math.sqrt(dot(vec, vec));
			if (norm2 < 1e-15) return;
			vec = vec.map(function (v) { return v / norm2; });
			var eigen = dot(vec, matvec(cov, vec));
			if (!best || eigen > best.eigen + 1e-12) best = { eigen: eigen, vec: vec };
		});
		if (!best) return null;
		var pc1 = best.vec;
		var pivot = 0;
		pc1.forEach(function (v, i) { if (Math.abs(v) >= Math.abs(pc1[pivot])) pivot = i; });
		if (pc1[pivot] < 0) pc1 = pc1.map(function (v) { return -v; });
		var explained = clamp(best.eigen / totalVar, 0, 1);
		var out = ans('PC1 = (' + pc1.map(function (v) { return v.toFixed(4); }).join(', ') +
			'), variance explained = ' + (explained * 100).toFixed(1) +
			'% (eigenvalue=' + fmtNum(best.eigen) + ', total variance=' + fmtNum(totalVar) + ')',
			0.90 + 0.05 * explained, 'pca');
		out.pc1 = pc1; out.eigenvalue = best.eigen;
		out.totalVariance = totalVar; out.explained = explained; out.means = means;
		return out;
	}
	/* Rust char::escape_debug / String Debug escaping (pseudo_more_ml
	 * ppm_predict show() + context {:?}): \t \r \n \\ and the quote
	 * char escaped, non-printable as \u{...}. */
	function rustEscapeChar(c, quote) {
		if (c === '\t') return '\\t';
		if (c === '\r') return '\\r';
		if (c === '\n') return '\\n';
		if (c === '\\') return '\\\\';
		if (c === quote) return '\\' + quote;
		if (/[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/u.test(c)) {
			return '\\u{' + c.codePointAt(0).toString(16) + '}';
		}
		return c;
	}
	function rustDebugString(s) {
		return '"' + Array.from(s).map(function (c) {
			return rustEscapeChar(c, '"');
		}).join('') + '"';
	}
	/** Order-2 PPM next-char prediction with escape (PPM-C style,
	 * pseudo_more_ml.rs ppm_predict). Alphabet/ties sort by Unicode
	 * scalar (Rust char Ord), confidence is the Rust f32 cast of
	 * 0.85 + 0.10 * p_top. */
	function ppmPredict(text) {
		var chars = Array.from(String(text || '').trim());
		if (chars.length < 4 || chars.length > 2000) return null;
		var alphabet = Array.from(new Set(chars)).sort(function (a, b) {
			return a.codePointAt(0) - b.codePointAt(0);
		});
		function prob(c, order) {
			if (order === 0) {
				var total = chars.length, types = alphabet.length;
				var count = chars.filter(function (x) { return x === c; }).length;
				return count / (total + types) + types / (total + types) / types;
			}
			var ctx = chars.slice(chars.length - order).join('');
			var count2 = 0, total2 = 0, seen = new Set();
			for (var i = order; i < chars.length; i++) {
				if (chars.slice(i - order, i).join('') === ctx) {
					total2++;
					seen.add(chars[i]);
					if (chars[i] === c) count2++;
				}
			}
			if (total2 === 0) return prob(c, order - 1);
			var types2 = seen.size;
			return count2 / (total2 + types2) +
				types2 / (total2 + types2) * prob(c, order - 1);
		}
		var dist = alphabet.map(function (c) { return { char: c, p: prob(c, 2) }; });
		var sum = dist.reduce(function (s, d) { return s + d.p; }, 0);
		if (sum <= 0) return null;
		dist.forEach(function (d) { d.p /= sum; });
		dist.sort(function (a, b) {
			return b.p - a.p || a.char.codePointAt(0) - b.char.codePointAt(0);
		});
		var ctxStr = chars.slice(chars.length - 2).join('');
		var show = function (c) { return "'" + rustEscapeChar(c, "'") + "'"; };
		var out = ans('next char: ' + show(dist[0].char) + ' p=' + dist[0].p.toFixed(3) +
			'; distribution: ' + dist.slice(0, 5).map(function (d) {
				return show(d.char) + '=' + d.p.toFixed(3);
			}).join(', ') + ' (order-2 PPM with escape, context ' +
			rustDebugString(ctxStr) + ')',
			Math.fround(0.85 + 0.10 * dist[0].p), 'ppm-prediction');
		out.distribution = dist; out.next = dist[0].char; out.context = ctxStr;
		return out;
	}
	/* Lexicon tables verbatim from pseudo_sweep_nlp.rs. */
	var NLP_STOPWORDS = ["the", "a", "an", "and", "or", "but", "if", "of", "at", "by", "for", "with", "to", "in", "on", "is", "are", "was", "were", "be", "been", "it", "its", "this", "that", "these", "those", "i", "you", "he", "she", "we", "they", "as", "from", "has", "have", "had", "do", "does", "did", "will", "would", "can", "could", "should", "not", "no", "yes"];
	var NLP_POS_DETERMINERS = ["the", "a", "an", "this", "that", "these", "those", "each", "every", "any", "some", "no", "another", "either", "neither", "all", "both", "few", "many", "much", "several"];
	var NLP_POS_PRONOUNS = ["i", "you", "he", "she", "it", "we", "they", "me", "him", "her", "us", "them", "who", "whom", "what", "which", "myself", "yourself", "himself", "herself", "itself", "ourselves", "themselves", "one", "someone", "everyone", "anyone", "nobody"];
	var NLP_POS_POSSESSIVE = ["my", "your", "his", "its", "our", "their", "mine", "yours", "hers", "ours", "theirs"];
	var NLP_POS_PREPOSITIONS = ["in", "on", "at", "by", "for", "with", "about", "against", "between", "into", "through", "during", "before", "after", "above", "below", "from", "up", "down", "of", "off", "over", "under", "again", "further", "then", "once", "near", "behind", "beside", "across", "along", "among", "around", "because", "besides", "beyond", "inside", "outside", "toward", "towards", "upon", "within", "without", "per", "via", "onto", "until", "since", "despite", "throughout"];
	var NLP_POS_CONJUNCTIONS = ["and", "but", "or", "nor", "so", "yet", "although", "though", "while", "whereas", "unless", "whereas", "whether", "if", "when", "where", "than", "as"];
	var NLP_POS_MODALS = ["can", "could", "may", "might", "must", "shall", "should", "will", "would", "ought"];
	var NLP_POS_AUX = ["am", "is", "are", "was", "were", "be", "been", "being", "have", "has", "had", "having", "do", "does", "did", "done", "doing"];
	var NLP_POS_ADVERBS = ["very", "quite", "rather", "too", "also", "just", "only", "even", "still", "already", "always", "never", "often", "sometimes", "rarely", "now", "today", "yesterday", "tomorrow", "here", "there", "well", "fast", "hard", "together", "almost", "nearly", "really", "actually", "probably", "perhaps", "maybe", "however", "therefore", "thus", "instead", "meanwhile", "finally", "first", "second", "not", "n't", "again"];
	var NLP_POS_VERBS = ["go", "goes", "went", "come", "came", "see", "saw", "know", "knew", "get", "got", "make", "made", "take", "took", "say", "said", "think", "thought", "give", "gave", "find", "found", "tell", "told", "become", "became", "leave", "left", "feel", "felt", "put", "bring", "brought", "begin", "began", "keep", "kept", "hold", "held", "write", "wrote", "stand", "stood", "hear", "heard", "let", "mean", "meant", "set", "meet", "met", "run", "ran", "pay", "paid", "sit", "sat", "speak", "spoke", "lie", "lay", "lead", "led", "read", "grow", "grew", "lose", "lost", "fall", "fell", "send", "sent", "build", "built", "understand", "understood", "draw", "drew", "break", "broke", "spend", "spent", "cut", "rise", "rose", "drive", "drove", "buy", "bought", "wear", "wore", "choose", "chose", "eat", "ate", "sleep", "slept", "sing", "sang", "drink", "drank", "swim", "swam", "teach", "taught", "catch", "caught", "win", "won", "fight", "fought", "throw", "threw", "fly", "flew", "forget", "forgot", "hide", "hid", "hit", "beat", "bite", "bit", "blow", "blew", "burn", "deal", "dealt", "dig", "dug", "feed", "fed", "freeze", "froze", "hang", "hung", "hurt", "lay", "laid", "learn", "learnt", "lend", "lent", "light", "lit", "ride", "rode", "ring", "rang", "shake", "shook", "shine", "shone", "shoot", "shot", "shut", "sink", "sank", "slide", "slid", "spin", "spun", "steal", "stole", "stick", "stuck", "sting", "stung", "strike", "struck", "sweep", "swept", "tear", "tore", "wake", "woke", "weep", "wept", "chase", "chased", "watch", "watched", "look", "looked", "want", "wanted", "need", "needed", "like", "liked", "love", "loved", "hate", "hated", "work", "worked", "play", "played", "live", "lived", "die", "died", "help", "helped", "ask", "asked", "try", "tried", "use", "used", "call", "called", "seem", "seemed", "show", "showed", "move", "moved", "believe", "believed", "happen", "happened", "provide", "provided", "include", "included", "continue", "continued", "change", "changed", "follow", "followed", "stop", "stopped", "create", "created", "allow", "allowed", "add", "added", "open", "opened", "walk", "walked", "talk", "talked", "start", "started", "turn", "turned", "study", "studied", "learn", "learned", "wait", "waited", "sit", "visit", "visited", "arrive", "arrived", "decide", "decided", "hope", "hoped", "wish", "wished", "bark", "barked", "jump", "jumped", "kick", "kicked", "kiss", "kissed", "laugh", "laughed", "smile", "smiled", "cry", "cried", "dance", "danced", "cook", "cooked", "clean", "cleaned", "rain", "rained", "snow", "snowed"];
	var NLP_POS_ADJECTIVES = ["good", "bad", "big", "small", "large", "little", "long", "short", "high", "low", "great", "new", "old", "young", "important", "different", "same", "able", "happy", "sad", "hot", "cold", "warm", "cool", "fast", "slow", "easy", "hard", "difficult", "strong", "weak", "beautiful", "ugly", "red", "blue", "green", "black", "white", "yellow", "orange", "purple", "brown", "gray", "grey", "pink", "quick", "bright", "dark", "light", "heavy", "full", "empty", "open", "closed", "free", "busy", "ready", "sure", "certain", "possible", "impossible", "true", "false", "right", "wrong", "best", "worst", "better", "worse", "first", "last", "next", "early", "late", "far", "near", "rich", "poor", "safe", "dangerous", "clean", "dirty", "quiet", "loud", "soft", "rough", "smooth", "sharp", "sweet", "sour", "bitter", "fresh", "dry", "wet", "thick", "thin", "wide", "narrow", "deep", "shallow", "tall", "round", "square", "flat", "straight", "curved", "ancient", "modern", "famous", "common", "rare", "strange", "normal", "special", "general", "local", "national", "public", "private", "lazy", "sleepy", "hungry", "thirsty", "angry", "funny", "pretty", "human", "natural", "social", "political", "economic", "military", "legal"];
	var NLP_GAZETTEER_GPE = ["France", "Germany", "Spain", "Italy", "Portugal", "England", "Scotland", "Wales", "Ireland", "Canada", "Mexico", "Brazil", "Argentina", "Chile", "Peru", "Colombia", "Japan", "China", "India", "Pakistan", "Bangladesh", "Indonesia", "Vietnam", "Thailand", "Malaysia", "Philippines", "Australia", "Egypt", "Nigeria", "Kenya", "Ethiopia", "Morocco", "Algeria", "Turkey", "Iran", "Iraq", "Israel", "Jordan", "Lebanon", "Syria", "Yemen", "Ukraine", "Poland", "Romania", "Hungary", "Austria", "Switzerland", "Belgium", "Netherlands", "Denmark", "Norway", "Sweden", "Finland", "Iceland", "Greece", "Russia", "Paris", "London", "Berlin", "Madrid", "Rome", "Lisbon", "Dublin", "Toronto", "Vancouver", "Tokyo", "Beijing", "Shanghai", "Delhi", "Mumbai", "Sydney", "Melbourne", "Cairo", "Lagos", "Nairobi", "Istanbul", "Tehran", "Baghdad", "Jerusalem", "Kyiv", "Warsaw", "Vienna", "Zurich", "Brussels", "Amsterdam", "Copenhagen", "Oslo", "Stockholm", "Helsinki", "Athens", "Moscow", "Washington", "Seattle", "Portland", "Chicago", "Boston", "Denver", "Austin", "Dallas", "Houston", "Phoenix", "Atlanta", "Miami", "Tacoma", "California", "Texas", "Florida", "Oregon", "Nevada", "Arizona", "Colorado", "Georgia", "Virginia", "Maryland", "Delaware", "Vermont", "Maine", "Alaska", "Hawaii", "America", "Europe", "Asia", "Africa", "Oceania", "Antarctica", "United States", "United Kingdom", "New York", "Los Angeles", "San Francisco", "South Korea", "North Korea", "Saudi Arabia", "New Zealand", "South Africa", "Czech Republic", "Hong Kong", "Rio de Janeiro", "Buenos Aires"];
	var NLP_GAZETTEER_ORG = ["Google", "Microsoft", "Apple", "Amazon", "Meta", "Facebook", "Netflix", "Tesla", "SpaceX", "NASA", "FBI", "CIA", "NSA", "United Nations", "World Bank", "Red Cross", "Harvard", "Stanford", "Oxford", "Cambridge", "MIT", "GitHub", "Wikipedia", "WordPress", "Mozilla", "Linux", "Boeing", "Airbus", "Toyota", "Ford", "Samsung", "Intel", "Nvidia", "Oracle", "Adobe", "Disney", "BBC", "CNN", "Reuters"];
	var NLP_FIRST_NAMES = ["James", "Mary", "John", "Patricia", "Robert", "Jennifer", "Michael", "Linda", "William", "Elizabeth", "David", "Barbara", "Richard", "Susan", "Joseph", "Jessica", "Thomas", "Sarah", "Charles", "Karen", "Daniel", "Nancy", "Matthew", "Lisa", "Anthony", "Betty", "Mark", "Margaret", "Donald", "Sandra", "Steven", "Ashley", "Paul", "Kimberly", "Andrew", "Emily", "Joshua", "Michelle", "Kenneth", "Dorothy", "Kevin", "Amanda", "Brian", "Melissa", "George", "Deborah", "Timothy", "Stephanie", "Ronald", "Rebecca", "Stanley", "Alice", "Bob", "Carol", "Eve", "Frank", "Grace", "Henry", "Irene", "Jack", "Kate", "Leo", "Mia", "Noah", "Olivia", "Peter", "Quinn", "Rosa", "Sam", "Tina", "Uma", "Victor", "Wendy", "Yusuf", "Zara", "Ahmed", "Fatima", "Priya", "Raj", "Chen", "Wei", "Yuki", "Hiro", "Ivan", "Olga", "Pierre", "Marie", "Hans", "Greta", "Carlos", "Lucia", "Mateo", "Sofia", "Liam", "Emma", "Ava", "Lucas", "Amelia"];
	var NLP_ORG_SUFFIXES = ["Inc", "Corp", "Corporation", "Company", "Co", "Ltd", "LLC", "University", "College", "Institute", "Hospital", "Bank", "Airlines", "Studios", "Labs", "Systems", "Technologies", "Foundation", "Association", "Department", "Ministry", "School", "Museum", "Library", "Church", "Group", "Holdings", "Partners", "Networks"];
	var NLP_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
	var NLP_SUPPORT_MARKERS = ["support", "supports", "supported", "favor", "favours", "favors", "endorse", "endorses", "back", "backs", "approve", "approves", "welcome", "welcomes", "praise", "praises", "beneficial", "necessary", "essential", "should adopt", "in favor", "in favour", "good idea", "step forward", "champion", "advocate", "defend", "defends"];
	var NLP_OPPOSE_MARKERS = ["oppose", "opposes", "opposed", "against", "reject", "rejects", "ban", "bans", "condemn", "condemns", "criticize", "criticise", "harmful", "dangerous", "must stop", "should not", "must not", "terrible idea", "step backward", "protest", "resist", "abolish", "scrap", "block", "blocks", "veto", "denounce", "deplore"];
	var NLP_CLAIM_MARKERS = ["studies show", "research shows", "scientists say", "experts say", "proven", "proves", "clearly", "obviously", "undeniably", "everyone knows", "it is known", "fact is", "will cause", "leads to", "causes", "increases", "decreases", "reduces", "raises", "more than", "less than", "most", "best", "worst", "first ever", "record", "always", "never", "must", "should", "guaranteed", "miracle", "secret", "they don't want"];
	var NLP_RHYME_WORDS = ["cat", "hat", "bat", "rat", "mat", "flat", "chat", "dog", "fog", "log", "frog", "day", "way", "say", "play", "stay", "gray", "tree", "free", "see", "sea", "bee", "key", "light", "night", "bright", "flight", "right", "sight", "moon", "soon", "tune", "june", "spoon", "star", "far", "car", "bar", "jar", "heart", "part", "start", "art", "smart", "love", "dove", "above", "glove", "time", "rhyme", "climb", "chime", "prime", "fire", "higher", "wire", "desire", "sky", "fly", "high", "by", "my", "try", "rain", "pain", "again", "plain", "train", "brain", "snow", "glow", "flow", "show", "know", "grow", "wind", "mind", "kind", "find", "behind", "gold", "old", "cold", "hold", "told", "bold", "dream", "stream", "team", "seem", "gleam", "song", "long", "strong", "wrong", "along", "stone", "alone", "bone", "tone", "known", "green", "seen", "queen", "scene", "clean", "blue", "true", "you", "through", "new", "two", "red", "bed", "head", "said", "dead", "bread", "run", "sun", "fun", "done", "one", "begun", "book", "look", "took", "cook", "shook", "air", "fair", "hair", "care", "there", "where", "shore", "more", "door", "floor", "before", "wave", "brave", "cave", "grave", "save", "hill", "still", "will", "fill", "chill", "fall", "call", "all", "wall", "small", "tall", "deep", "sleep", "keep", "weep", "steep", "wide", "side", "tide", "ride", "hide", "pride", "world", "word", "heard", "bird", "third"];
	var NLP_ANTONYM_PAIRS = [["hot", "cold"], ["big", "small"], ["large", "small"], ["fast", "slow"], ["good", "bad"], ["happy", "sad"], ["alive", "dead"], ["open", "closed"], ["up", "down"], ["left", "right"], ["more", "less"], ["always", "never"], ["all", "none"], ["everyone", "nobody"], ["love", "hate"], ["win", "lose"], ["won", "lost"], ["rich", "poor"], ["young", "old"], ["new", "old"], ["true", "false"], ["yes", "no"], ["before", "after"], ["first", "last"], ["high", "low"], ["strong", "weak"], ["easy", "hard"], ["safe", "dangerous"], ["full", "empty"], ["light", "dark"], ["day", "night"], ["start", "end"], ["begin", "end"], ["increase", "decrease"], ["rise", "fall"], ["buy", "sell"], ["give", "take"], ["come", "go"], ["arrive", "leave"], ["remember", "forget"], ["present", "absent"], ["inside", "outside"], ["above", "below"], ["over", "under"]];
	var NLP_THESAURUS = [["happy", "glad, joyful, cheerful, delighted, content", "sad, unhappy, miserable", "emotion"], ["sad", "unhappy, sorrowful, gloomy, downcast", "happy, joyful, cheerful", "emotion"], ["big", "large, huge, enormous, vast, massive", "small, tiny, little", "size"], ["small", "little, tiny, miniature, compact", "big, large, huge", "size"], ["fast", "quick, rapid, swift, speedy", "slow, sluggish", "speed"], ["slow", "unhurried, sluggish, gradual", "fast, quick, rapid", "speed"], ["good", "fine, excellent, sound, beneficial", "bad, poor, harmful", "quality"], ["bad", "poor, awful, harmful, dreadful", "good, excellent", "quality"], ["hot", "warm, heated, scorching, boiling", "cold, cool, freezing", "temperature"], ["cold", "cool, chilly, freezing, icy", "hot, warm", "temperature"], ["bright", "shining, vivid, brilliant, luminous", "dark, dim, dull", "light"], ["dark", "dim, shadowy, black, gloomy", "bright, light", "light"], ["strong", "powerful, sturdy, robust, mighty", "weak, feeble, fragile", "strength"], ["weak", "feeble, frail, fragile, powerless", "strong, powerful", "strength"], ["begin", "start, commence, initiate, launch", "end, finish, conclude", "event"], ["end", "finish, conclude, terminate, close", "begin, start", "event"], ["buy", "purchase, acquire, obtain", "sell, vend", "transaction"], ["sell", "vend, market, trade", "buy, purchase", "transaction"], ["dog", "canine, hound, puppy", "", "animal"], ["cat", "feline, kitten, tomcat", "", "animal"], ["car", "automobile, vehicle, sedan", "", "vehicle"], ["house", "home, dwelling, residence, cottage", "", "building"], ["book", "volume, text, novel, tome", "", "publication"], ["child", "kid, youngster, minor, youth", "adult", "person"], ["adult", "grown-up, mature person", "child", "person"], ["man", "male, gentleman, guy", "woman", "person"], ["woman", "female, lady", "man", "person"], ["king", "monarch, sovereign, ruler", "subject", "ruler"], ["city", "town, metropolis, municipality", "village, countryside", "settlement"], ["river", "stream, waterway, brook", "", "watercourse"], ["mountain", "peak, summit, alp", "valley, plain", "landform"], ["ocean", "sea, deep, main", "land", "body of water"], ["tree", "oak, pine, sapling (examples)", "", "plant"], ["flower", "blossom, bloom, petal (part)", "", "plant"], ["food", "nourishment, cuisine, fare, provisions", "famine (absence)", "substance"], ["water", "aqua, H2O", "fire (elemental opposite)", "liquid"], ["fire", "flame, blaze, inferno", "water (elemental opposite)", "combustion"], ["love", "adore, cherish, affection, devotion", "hate, loathe, detest", "emotion"], ["hate", "loathe, detest, despise, abhor", "love, adore", "emotion"], ["beautiful", "lovely, gorgeous, stunning, pretty", "ugly, hideous", "appearance"], ["ugly", "hideous, unattractive, unsightly", "beautiful, lovely", "appearance"], ["smart", "intelligent, clever, bright, sharp", "stupid, foolish, dull", "intellect"], ["stupid", "foolish, idiotic, dull, senseless", "smart, intelligent", "intellect"], ["rich", "wealthy, affluent, prosperous", "poor, destitute", "wealth"], ["poor", "destitute, impoverished, needy", "rich, wealthy", "wealth"], ["young", "youthful, juvenile, adolescent", "old, elderly, aged", "age"], ["old", "aged, elderly, ancient, antique", "young, new", "age"], ["new", "novel, fresh, recent, modern", "old, ancient, stale", "age"], ["easy", "simple, effortless, straightforward", "hard, difficult, tough", "difficulty"], ["hard", "difficult, tough, challenging; solid, firm", "easy, simple; soft", "difficulty"], ["true", "correct, accurate, genuine, real", "false, untrue, fake", "truth value"], ["false", "untrue, incorrect, fake, bogus", "true, correct, genuine", "truth value"], ["quick", "fast, rapid, swift, speedy", "slow", "speed"], ["angry", "furious, irate, annoyed, enraged", "calm, pleased", "emotion"], ["calm", "peaceful, serene, tranquil, composed", "angry, agitated, anxious", "state"], ["brave", "courageous, bold, fearless, heroic", "cowardly, timid, afraid", "trait"], ["afraid", "scared, frightened, fearful, terrified", "brave, fearless, confident", "emotion"], ["important", "significant, crucial, vital, essential", "trivial, insignificant, minor", "significance"], ["difficult", "hard, tough, challenging, arduous", "easy, simple", "difficulty"], ["simple", "easy, plain, straightforward, basic", "complex, complicated, difficult", "complexity"], ["complex", "complicated, intricate, elaborate", "simple, plain", "complexity"], ["answer", "reply, response, solution", "question, query", "utterance"], ["question", "query, inquiry, interrogation", "answer, reply", "utterance"], ["idea", "concept, notion, thought, plan", "", "thought"], ["road", "street, avenue, route, highway, path", "", "thoroughfare"], ["friend", "companion, ally, pal, buddy", "enemy, foe, rival", "person"], ["enemy", "foe, adversary, opponent, rival", "friend, ally", "person"], ["teacher", "instructor, tutor, educator, mentor", "student, pupil", "person"], ["student", "pupil, learner, scholar", "teacher", "person"], ["doctor", "physician, medic, surgeon", "patient", "person"], ["patient", "case, sufferer; tolerant, forbearing", "doctor; impatient", "person"]];
	var NLP_PHRASES_ES = [["thank you", "gracias"], ["good morning", "buenos días"], ["good afternoon", "buenas tardes"], ["good night", "buenas noches"], ["how are you", "cómo estás"], ["please", "por favor"], ["excuse me", "perdón"], ["see you later", "hasta luego"], ["i love you", "te quiero"], ["of course", "por supuesto"]];
	var NLP_PHRASES_FR = [["thank you", "merci"], ["good morning", "bonjour"], ["good afternoon", "bon après-midi"], ["good night", "bonne nuit"], ["how are you", "comment allez-vous"], ["please", "s'il vous plaît"], ["excuse me", "excusez-moi"], ["see you later", "à plus tard"], ["i love you", "je t'aime"], ["of course", "bien sûr"]];
	var NLP_PHRASES_DE = [["thank you", "danke"], ["good morning", "guten Morgen"], ["good afternoon", "guten Tag"], ["good night", "gute Nacht"], ["how are you", "wie geht es dir"], ["please", "bitte"], ["excuse me", "Entschuldigung"], ["see you later", "bis später"], ["i love you", "ich liebe dich"], ["of course", "natürlich"]];
	var NLP_CLOZE_FACTS = [["capital of france", "Paris"], ["capital of spain", "Madrid"], ["capital of germany", "Berlin"], ["capital of italy", "Rome"], ["capital of japan", "Tokyo"], ["capital of canada", "Ottawa"], ["capital of australia", "Canberra"], ["capital of brazil", "Brasília"], ["capital of egypt", "Cairo"], ["capital of india", "New Delhi"], ["capital of china", "Beijing"], ["capital of russia", "Moscow"], ["capital of england", "London"], ["capital of ireland", "Dublin"], ["largest planet", "Jupiter"], ["closest star", "the Sun"], ["chemical symbol for water", "H2O"], ["chemical symbol for gold", "Au"], ["chemical symbol for iron", "Fe"], ["chemical symbol for oxygen", "O"], ["boiling point of water", "100°C"], ["freezing point of water", "0°C"], ["author of hamlet", "Shakespeare"], ["painter of the mona lisa", "Leonardo da Vinci"], ["first president of the united states", "George Washington"], ["largest ocean", "Pacific"], ["longest river", "the Nile"], ["tallest mountain", "Mount Everest"], ["smallest prime", "2"], ["speed of light", "299,792 km/s"], ["powerhouse of the cell", "mitochondria"], ["currency of japan", "yen"], ["currency of the united kingdom", "pound sterling"], ["language of brazil", "Portuguese"], ["language of austria", "German"]];
	var NLP_COLLOCATIONS = [["peanut butter and", "jelly"], ["salt and", "pepper"], ["fish and", "chips"], ["bread and", "butter"], ["black and", "white"], ["up and", "down"], ["day and", "night"], ["husband and", "wife"], ["ladies and", "gentlemen"], ["trial and", "error"], ["pros and", "cons"], ["back and", "forth"], ["here and", "there"], ["now and", "then"], ["safe and", "sound"], ["once upon a", "time"], ["happily ever", "after"], ["in the long", "run"], ["as soon as", "possible"], ["on the other", "hand"], ["in other", "words"], ["for example", ""], ["hydrogen and", "oxygen"], ["supply and", "demand"], ["cause and", "effect"], ["question and", "answer"], ["beginning and", "end"], ["rise and", "fall"], ["give and", "take"], ["win or", "lose"]];
	var NLP_DICT_ES = [["hello", "hola"], ["goodbye", "adiós"], ["yes", "sí"], ["no", "no"], ["and", "y"], ["or", "o"], ["but", "pero"], ["the", "el/la"], ["a", "un/una"], ["is", "es"], ["are", "son"], ["i", "yo"], ["you", "tú"], ["he", "él"], ["she", "ella"], ["we", "nosotros"], ["they", "ellos"], ["my", "mi"], ["your", "tu"], ["this", "esto"], ["that", "eso"], ["what", "qué"], ["where", "dónde"], ["when", "cuándo"], ["why", "por qué"], ["how", "cómo"], ["who", "quién"], ["cat", "gato"], ["dog", "perro"], ["house", "casa"], ["water", "agua"], ["food", "comida"], ["friend", "amigo"], ["love", "amor"], ["day", "día"], ["night", "noche"], ["morning", "mañana"], ["today", "hoy"], ["tomorrow", "mañana"], ["yesterday", "ayer"], ["good", "bueno"], ["bad", "malo"], ["big", "grande"], ["small", "pequeño"], ["new", "nuevo"], ["old", "viejo"], ["happy", "feliz"], ["sad", "triste"], ["red", "rojo"], ["blue", "azul"], ["green", "verde"], ["black", "negro"], ["white", "blanco"], ["one", "uno"], ["two", "dos"], ["three", "tres"], ["four", "cuatro"], ["five", "cinco"], ["ten", "diez"], ["man", "hombre"], ["woman", "mujer"], ["child", "niño"], ["book", "libro"], ["city", "ciudad"], ["world", "mundo"], ["time", "tiempo"], ["year", "año"], ["go", "ir"], ["come", "venir"], ["see", "ver"], ["want", "querer"], ["need", "necesitar"], ["like", "gustar"], ["eat", "comer"], ["drink", "beber"], ["sleep", "dormir"], ["work", "trabajar"], ["speak", "hablar"], ["help", "ayuda"], ["name", "nombre"], ["family", "familia"], ["school", "escuela"], ["money", "dinero"], ["car", "coche"], ["sun", "sol"], ["moon", "luna"], ["sea", "mar"], ["mountain", "montaña"], ["river", "río"], ["tree", "árbol"], ["flower", "flor"], ["very", "muy"], ["much", "mucho"], ["little", "poco"], ["more", "más"], ["less", "menos"], ["now", "ahora"], ["here", "aquí"], ["there", "allí"], ["with", "con"], ["without", "sin"], ["for", "para"], ["from", "desde"], ["in", "en"], ["on", "sobre"], ["of", "de"], ["to", "a"], ["not", "no"], ["always", "siempre"], ["never", "nunca"], ["beautiful", "hermoso"], ["fast", "rápido"], ["slow", "lento"], ["hot", "caliente"], ["cold", "frío"], ["welcome", "bienvenido"], ["sorry", "lo siento"]];
	var NLP_DICT_FR = [["hello", "bonjour"], ["goodbye", "au revoir"], ["yes", "oui"], ["no", "non"], ["and", "et"], ["or", "ou"], ["but", "mais"], ["the", "le/la"], ["a", "un/une"], ["is", "est"], ["are", "sont"], ["i", "je"], ["you", "tu"], ["he", "il"], ["she", "elle"], ["we", "nous"], ["they", "ils"], ["my", "mon"], ["your", "ton"], ["this", "ceci"], ["that", "cela"], ["what", "quoi"], ["where", "où"], ["when", "quand"], ["why", "pourquoi"], ["how", "comment"], ["who", "qui"], ["cat", "chat"], ["dog", "chien"], ["house", "maison"], ["water", "eau"], ["food", "nourriture"], ["friend", "ami"], ["love", "amour"], ["day", "jour"], ["night", "nuit"], ["morning", "matin"], ["today", "aujourd'hui"], ["tomorrow", "demain"], ["yesterday", "hier"], ["good", "bon"], ["bad", "mauvais"], ["big", "grand"], ["small", "petit"], ["new", "nouveau"], ["old", "vieux"], ["happy", "heureux"], ["sad", "triste"], ["red", "rouge"], ["blue", "bleu"], ["green", "vert"], ["black", "noir"], ["white", "blanc"], ["one", "un"], ["two", "deux"], ["three", "trois"], ["four", "quatre"], ["five", "cinq"], ["ten", "dix"], ["man", "homme"], ["woman", "femme"], ["child", "enfant"], ["book", "livre"], ["city", "ville"], ["world", "monde"], ["time", "temps"], ["year", "an"], ["go", "aller"], ["come", "venir"], ["see", "voir"], ["want", "vouloir"], ["need", "avoir besoin"], ["like", "aimer"], ["eat", "manger"], ["drink", "boire"], ["sleep", "dormir"], ["work", "travailler"], ["speak", "parler"], ["help", "aide"], ["name", "nom"], ["family", "famille"], ["school", "école"], ["money", "argent"], ["car", "voiture"], ["sun", "soleil"], ["moon", "lune"], ["sea", "mer"], ["mountain", "montagne"], ["river", "rivière"], ["tree", "arbre"], ["flower", "fleur"], ["very", "très"], ["much", "beaucoup"], ["little", "peu"], ["more", "plus"], ["less", "moins"], ["now", "maintenant"], ["here", "ici"], ["there", "là"], ["with", "avec"], ["without", "sans"], ["for", "pour"], ["from", "de"], ["in", "dans"], ["on", "sur"], ["of", "de"], ["to", "à"], ["not", "ne...pas"], ["always", "toujours"], ["never", "jamais"], ["beautiful", "beau"], ["fast", "rapide"], ["slow", "lent"], ["hot", "chaud"], ["cold", "froid"], ["welcome", "bienvenue"], ["sorry", "désolé"]];
	var NLP_DICT_DE = [["hello", "hallo"], ["goodbye", "auf Wiedersehen"], ["yes", "ja"], ["no", "nein"], ["and", "und"], ["or", "oder"], ["but", "aber"], ["the", "der/die/das"], ["a", "ein/eine"], ["is", "ist"], ["are", "sind"], ["i", "ich"], ["you", "du"], ["he", "er"], ["she", "sie"], ["we", "wir"], ["they", "sie"], ["my", "mein"], ["your", "dein"], ["this", "dies"], ["that", "das"], ["what", "was"], ["where", "wo"], ["when", "wann"], ["why", "warum"], ["how", "wie"], ["who", "wer"], ["cat", "Katze"], ["dog", "Hund"], ["house", "Haus"], ["water", "Wasser"], ["food", "Essen"], ["friend", "Freund"], ["love", "Liebe"], ["day", "Tag"], ["night", "Nacht"], ["morning", "Morgen"], ["today", "heute"], ["tomorrow", "morgen"], ["yesterday", "gestern"], ["good", "gut"], ["bad", "schlecht"], ["big", "groß"], ["small", "klein"], ["new", "neu"], ["old", "alt"], ["happy", "glücklich"], ["sad", "traurig"], ["red", "rot"], ["blue", "blau"], ["green", "grün"], ["black", "schwarz"], ["white", "weiß"], ["one", "eins"], ["two", "zwei"], ["three", "drei"], ["four", "vier"], ["five", "fünf"], ["ten", "zehn"], ["man", "Mann"], ["woman", "Frau"], ["child", "Kind"], ["book", "Buch"], ["city", "Stadt"], ["world", "Welt"], ["time", "Zeit"], ["year", "Jahr"], ["go", "gehen"], ["come", "kommen"], ["see", "sehen"], ["want", "wollen"], ["need", "brauchen"], ["like", "mögen"], ["eat", "essen"], ["drink", "trinken"], ["sleep", "schlafen"], ["work", "arbeiten"], ["speak", "sprechen"], ["help", "Hilfe"], ["name", "Name"], ["family", "Familie"], ["school", "Schule"], ["money", "Geld"], ["car", "Auto"], ["sun", "Sonne"], ["moon", "Mond"], ["sea", "Meer"], ["mountain", "Berg"], ["river", "Fluss"], ["tree", "Baum"], ["flower", "Blume"], ["very", "sehr"], ["much", "viel"], ["little", "wenig"], ["more", "mehr"], ["less", "weniger"], ["now", "jetzt"], ["here", "hier"], ["there", "dort"], ["with", "mit"], ["without", "ohne"], ["for", "für"], ["from", "von"], ["in", "in"], ["on", "auf"], ["of", "von"], ["to", "zu"], ["not", "nicht"], ["always", "immer"], ["never", "nie"], ["beautiful", "schön"], ["fast", "schnell"], ["slow", "langsam"], ["hot", "heiß"], ["cold", "kalt"], ["welcome", "willkommen"], ["sorry", "Entschuldigung"]];
	var NLP_EMOTIONS = [["joy", ["happy", "joy", "joyful", "delight", "delighted", "glad", "cheerful", "elated", "thrilled", "wonderful", "fantastic", "great", "love", "loved", "beautiful", "smile", "laugh", "celebrate", "bliss", "grateful", "pleased", "excited", "amazing", "brilliant", "sunny", "warm"]], ["anger", ["angry", "anger", "furious", "rage", "outrage", "annoyed", "irritated", "hate", "hated", "stupid", "idiot", "damn", "frustrated", "frustrating", "unfair", "injustice", "betrayed", "hostile", "mad", "livid", "resent", "blame", "corrupt", "disgrace", "shameful", "infuriating"]], ["fear", ["afraid", "fear", "scared", "terrified", "panic", "anxious", "anxiety", "worried", "worry", "dread", "horror", "frightened", "nervous", "threat", "danger", "dangerous", "risk", "uncertain", "helpless", "trembling", "alarm", "uneasy", "phobia", "terror", "nightmare"]], ["sadness", ["sad", "sadness", "grief", "sorrow", "depressed", "depression", "cry", "cried", "tears", "lonely", "alone", "miss", "missing", "loss", "lost", "hurt", "pain", "suffering", "miserable", "hopeless", "regret", "sorry", "disappointed", "heartbroken", "gloomy", "melancholy"]], ["disgust", ["disgusting", "disgust", "gross", "revolting", "repulsive", "vile", "nasty", "filthy", "sickening", "loathsome", "abhorrent", "contempt", "despise", "rotten", "foul", "hideous", "repugnant", "nauseating", "appalling", "deplorable"]], ["surprise", ["surprised", "surprise", "amazed", "astonished", "shocked", "wow", "unexpected", "suddenly", "incredible", "unbelievable", "stunned", "startled", "astounding", "remarkable", "extraordinary", "whoa", "gasp"]], ["trust", ["trust", "trusted", "reliable", "honest", "faith", "believe", "confident", "confidence", "safe", "secure", "loyal", "dependable", "sincere", "genuine", "integrity", "promise", "committed", "steady", "proven", "credible"]], ["anticipation", ["expect", "expected", "anticipate", "hope", "hopeful", "waiting", "soon", "future", "plan", "planned", "prepare", "ready", "eager", "looking", "forward", "upcoming", "tomorrow", "next", "will", "predict", "forecast"]]];

	/* ------------------------------------------------ pseudo_sweep_nlp.rs */
	function wordTokens(text) {
		var out = [], cur = '';
		String(text || '').split('').forEach(function (c) {
			if (/[A-Za-z\u00C0-\uFFFF]/.test(c) || (c === "'" && cur)) cur += c.toLowerCase();
			else if (cur) { out.push(cur); cur = ''; }
		});
		if (cur) out.push(cur);
		return out;
	}
	function surfaceTokens(text) {
		return String(text || '').match(/[A-Za-z\u00C0-\uFFFF]+(?:'[A-Za-z]+)?|\d+(?:\.\d+)?/g) || [];
	}
	function nlpSentences(text) {
		var parts = String(text || '').match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [];
		return parts.map(function (s) { return s.trim(); }).filter(Boolean);
	}
	function nlpContentWords(text) {
		return wordTokens(text).filter(function (w) { return NLP_STOPWORDS.indexOf(w) === -1; });
	}
	/** Porter stemmer (pseudo_sweep_nlp.rs porter_stem, steps 1a-5b). */
	function porterStem(word) {
		var w = String(word || '').trim().toLowerCase().replace(/[^a-z]/g, '');
		if (w.length <= 2) return w;
		var b = w.split('');
		function cons(i) {
			var c = b[i];
			if ('aeiou'.indexOf(c) !== -1) return false;
			if (c === 'y') return i === 0 || !cons(i - 1);
			return true;
		}
		function measure(end) {
			var i = 0, count = 0;
			while (i < end && cons(i)) i++;
			while (i < end) {
				while (i < end && !cons(i)) i++;
				if (i >= end) break;
				while (i < end && cons(i)) i++;
				count++;
			}
			return count;
		}
		function vowelIn(end) {
			for (var i = 0; i < end; i++) if (!cons(i)) return true;
			return false;
		}
		function doublec() {
			return b.length >= 2 && b[b.length - 1] === b[b.length - 2] && cons(b.length - 1);
		}
		function cvc(end) {
			return end >= 3 && cons(end - 3) && !cons(end - 2) && cons(end - 1) &&
				'wxy'.indexOf(b[end - 1]) === -1;
		}
		function ends(suf) { return b.join('').endsWith(suf); }
		function setTo(sufLen, rep) {
			b = b.slice(0, b.length - sufLen).concat(rep.split(''));
		}
		if (ends('sses')) setTo(4, 'ss');
		else if (ends('ies')) setTo(3, 'i');
		else if (ends('ss')) { /* unchanged */ }
		else if (ends('s')) b.pop();
		var extra = false;
		if (ends('eed')) {
			if (measure(b.length - 3) > 0) setTo(3, 'ee');
		} else if (ends('ed') && vowelIn(b.length - 2)) {
			b = b.slice(0, b.length - 2); extra = true;
		} else if (ends('ing') && vowelIn(b.length - 3)) {
			b = b.slice(0, b.length - 3); extra = true;
		}
		if (extra) {
			if (ends('at') || ends('bl') || ends('iz')) b.push('e');
			else if (doublec() && 'lsz'.indexOf(b[b.length - 1]) === -1) b.pop();
			else if (measure(b.length) === 1 && cvc(b.length)) b.push('e');
		}
		if (ends('y') && vowelIn(b.length - 1)) b[b.length - 1] = 'i';
		var STEP2 = [['ational', 'ate'], ['tional', 'tion'], ['enci', 'ence'], ['anci', 'ance'],
			['izer', 'ize'], ['bli', 'ble'], ['alli', 'al'], ['entli', 'ent'], ['eli', 'e'],
			['ousli', 'ous'], ['ization', 'ize'], ['ation', 'ate'], ['ator', 'ate'],
			['alism', 'al'], ['iveness', 'ive'], ['fulness', 'ful'], ['ousness', 'ous'],
			['aliti', 'al'], ['iviti', 'ive'], ['biliti', 'ble'], ['logi', 'log']];
		for (var s2 = 0; s2 < STEP2.length; s2++) {
			if (ends(STEP2[s2][0])) {
				if (measure(b.length - STEP2[s2][0].length) > 0) setTo(STEP2[s2][0].length, STEP2[s2][1]);
				break;
			}
		}
		var STEP3 = [['icate', 'ic'], ['ative', ''], ['alize', 'al'], ['iciti', 'ic'],
			['ical', 'ic'], ['ful', ''], ['ness', '']];
		for (var s3 = 0; s3 < STEP3.length; s3++) {
			if (ends(STEP3[s3][0])) {
				if (measure(b.length - STEP3[s3][0].length) > 0) setTo(STEP3[s3][0].length, STEP3[s3][1]);
				break;
			}
		}
		var STEP4 = ['al', 'ance', 'ence', 'er', 'ic', 'able', 'ible', 'ant', 'ement',
			'ment', 'ent', 'ion', 'ism', 'ate', 'iti', 'ous', 'ive', 'ize'];
		for (var s4 = 0; s4 < STEP4.length; s4++) {
			if (ends(STEP4[s4])) {
				var stemLen = b.length - STEP4[s4].length;
				var ionOk = STEP4[s4] !== 'ion' || 'st'.indexOf(b[stemLen - 1]) !== -1;
				if (measure(stemLen) > 1 && ionOk) b = b.slice(0, stemLen);
				break;
			}
		}
		if (ends('e')) {
			var stemLen2 = b.length - 1;
			if (measure(stemLen2) > 1 || (measure(stemLen2) === 1 && !cvc(stemLen2))) b.pop();
		}
		if (measure(b.length) > 1 && doublec() && b[b.length - 1] === 'l') b.pop();
		return b.join('');
	}
	var SYLLABLE_EXCEPTIONS = {
		business: 2, poem: 2, poetry: 3, science: 2, quiet: 2, being: 2, create: 2,
		area: 3, idea: 3, radio: 3, video: 3, every: 2, family: 3, chocolate: 2,
		aisle: 1, queue: 1, people: 2, simile: 3, recipe: 3, catastrophe: 4,
	};
	function countSyllables(word) {
		var w = String(word || '').toLowerCase().replace(/[^a-z]/g, '');
		if (!w) return 0;
		if (SYLLABLE_EXCEPTIONS[w]) return SYLLABLE_EXCEPTIONS[w];
		if (w.length <= 3) return 1;
		function isVowel(i) {
			return 'aeiou'.indexOf(w[i]) !== -1 ||
				(w[i] === 'y' && i > 0 && 'aeiou'.indexOf(w[i - 1]) === -1);
		}
		var count = 0, prev = false;
		for (var i = 0; i < w.length; i++) {
			var v = isVowel(i);
			if (v && !prev) count++;
			prev = v;
		}
		if (w.endsWith('e')) {
			var leSyllable = w.endsWith('le') && w.length > 2 &&
				'aeiouy'.indexOf(w[w.length - 3]) === -1;
			if (!leSyllable && count > 1) count--;
		}
		if ((w.endsWith('ed') && !w.endsWith('ted') && !w.endsWith('ded')) ||
			(w.endsWith('es') && !w.endsWith('ses') && !w.endsWith('xes') &&
				!w.endsWith('zes') && !w.endsWith('ches') && !w.endsWith('shes'))) {
			if (count > 1) count--;
		}
		return Math.max(1, count);
	}
	function readability(text) {
		var words = wordTokens(text);
		var sents = nlpSentences(text);
		if (words.length < 3 || !sents.length) return null;
		var syllables = words.reduce(function (s, w) { return s + countSyllables(w); }, 0);
		var complex = words.filter(function (w) { return countSyllables(w) >= 3; }).length;
		var chars = words.reduce(function (s, w) { return s + w.length; }, 0);
		var w = words.length, s = sents.length, sy = syllables;
		var asl = w / s, asw = sy / w;
		return {
			words: words.length, sentences: sents.length, syllables: syllables,
			fleschReadingEase: 206.835 - 1.015 * asl - 84.6 * asw,
			fleschKincaidGrade: 0.39 * asl + 11.8 * asw - 15.59,
			gunningFog: 0.4 * (asl + 100 * complex / w),
			smog: 1.043 * Math.sqrt(complex * 30 / s) + 3.1291,
			automatedReadabilityIndex: 4.71 * (chars / w) + 0.5 * asl - 21.43,
			colemanLiau: 0.0588 * (chars / w * 100) - 0.296 * (s / w * 100) - 15.8,
		};
	}
	function inList(list, w) { return list.indexOf(w) !== -1; }
	function posBase(word, surface, sentenceInitial) {
		var w = word;
		if (inList(NLP_POS_DETERMINERS, w)) return 'DT';
		if (inList(NLP_POS_POSSESSIVE, w)) return 'PRP$';
		if (inList(NLP_POS_PRONOUNS, w)) return 'PRP';
		if (inList(NLP_POS_MODALS, w)) return 'MD';
		if (w === 'to') return 'TO';
		if (inList(NLP_POS_PREPOSITIONS, w)) return 'IN';
		if (inList(NLP_POS_CONJUNCTIONS, w)) return 'CC';
		if (inList(NLP_POS_ADVERBS, w)) return 'RB';
		if (inList(NLP_POS_AUX, w)) {
			if (w.endsWith('ing')) return 'VBG';
			if (w.endsWith('ed') || ['been', 'done', 'had', 'did'].indexOf(w) !== -1) return 'VBN';
			return 'VB';
		}
		if (inList(NLP_POS_VERBS, w)) {
			if (w.endsWith('ing')) return 'VBG';
			if (w.endsWith('ed')) return 'VBD';
			if (w.endsWith('s') && w !== 'is') return 'VBZ';
			return 'VB';
		}
		if (inList(NLP_POS_ADJECTIVES, w)) return 'JJ';
		if (/^\d/.test(surface)) return 'CD';
		if (!sentenceInitial && /^[A-Z]/.test(surface)) return w.endsWith('s') ? 'NNPS' : 'NNP';
		if (w.length > 4 && w.endsWith('ly')) return 'RB';
		if (w.length > 5 && w.endsWith('ing')) return 'VBG';
		if (w.length > 4 && w.endsWith('ed')) return 'VBD';
		if (w.length > 4 && /(tion|sion|ness|ment|ity|ance|ence|ship|hood|dom|ism|ist|age|ure|sis)$/.test(w)) return 'NN';
		if (w.length > 4 && /(ous|ful|less|able|ible|ive|ical|ic|al|ish|like|worthy)$/.test(w)) return 'JJ';
		if (w.length > 5 && /(ize|ise|ify|ate)$/.test(w)) return 'VB';
		if (w.length > 5 && w.endsWith('est')) return 'JJS';
		if (w.length > 4 && w.endsWith('er')) return 'JJR';
		if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') &&
			!w.endsWith('us') && !w.endsWith('is')) return 'NNS';
		return 'NN';
	}
	/** Rule/lexicon POS tagger, Penn-style tags: [{word, tag}]. */
	function posTag(text) {
		var surfaces = surfaceTokens(text);
		var tags = [];
		var initial = true;
		surfaces.forEach(function (surface) {
			tags.push(posBase(surface.toLowerCase(), surface, initial));
			initial = false;
		});
		// Context rules (pseudo_sweep_nlp.rs pos_tag second pass).
		for (var i = 1; i < surfaces.length; i++) {
			var w = surfaces[i].toLowerCase();
			var prev = tags[i - 1];
			if (prev === 'MD' || prev === 'TO') {
				if (['NN', 'NNS', 'JJ'].indexOf(tags[i]) !== -1 && !inList(NLP_POS_ADJECTIVES, w)) tags[i] = 'VB';
			} else if (prev === 'DT' || prev === 'PRP$') {
				if (tags[i] === 'VB' || tags[i] === 'VBZ') tags[i] = 'NN';
				else if (tags[i] === 'VBG') tags[i] = 'JJ';
			} else if (prev === 'PRP') {
				if (tags[i] === 'NN' && inList(NLP_POS_VERBS, w)) tags[i] = 'VBP';
			} else if (prev === 'NN' || prev === 'NNP') {
				if (tags[i] === 'NNS') tags[i] = 'VBZ';
			} else if (prev === 'RB') {
				if (tags[i] === 'NN' && w.endsWith('ed')) tags[i] = 'VBN';
			}
		}
		return surfaces.map(function (word, i) { return { word: word, tag: tags[i] }; });
	}
	/** Gazetteer/rule NER: [{text, type}] unique, in first-seen order. */
	function extractEntities(text) {
		text = String(text || '');
		var out = [], seen = {};
		function push(surface, kind) {
			var key = surface.toLowerCase() + '|' + kind;
			if (!seen[key]) { seen[key] = true; out.push({ text: surface, type: kind }); }
		}
		// Emails, URLs, money, percents, ISO dates first (typed patterns).
		(text.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) || []).forEach(function (m) { push(m, 'EMAIL'); });
		(text.match(/https?:\/\/[^\s)]+/g) || []).forEach(function (m) { push(m, 'URL'); });
		(text.match(/\$\d[\d,]*(?:\.\d+)?(?:\s*(?:million|billion|thousand))?/gi) || [])
			.forEach(function (m) { push(m, 'MONEY'); });
		(text.match(/\d+(?:\.\d+)?\s*%/g) || []).forEach(function (m) { push(m, 'PERCENT'); });
		(text.match(/\b\d{4}-\d{2}-\d{2}\b/g) || []).forEach(function (m) { push(m, 'DATE'); });
		var monthRe = new RegExp('\\b(' + NLP_MONTHS.join('|') + ')\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,\\s*\\d{4})?', 'gi');
		(text.match(monthRe) || []).forEach(function (m) { push(m, 'DATE'); });
		// Capitalized sequences classified by gazetteer/suffix/name lists.
		var tokens = text.match(/[A-Za-z\u00C0-\uFFFF]+(?:'[A-Za-z]+)?|\d+(?:\.\d+)?|[^\sA-Za-z0-9]/g) || [];
		var i = 0;
		while (i < tokens.length) {
			if (!/^[A-Z]/.test(tokens[i])) { i++; continue; }
			var j = i;
			while (j < tokens.length && /^[A-Z]/.test(tokens[j])) j++;
			var seq = tokens.slice(i, j);
			var joined = seq.join(' ');
			var lowerJoined = joined.toLowerCase();
			var sentenceInitial = i === 0 || '.!?'.indexOf(tokens[i - 1]) !== -1;
			if (inList(NLP_GAZETTEER_GPE.map(function (g) { return g.toLowerCase(); }), lowerJoined)) {
				push(joined, 'GPE');
			} else if (inList(NLP_GAZETTEER_ORG.map(function (g) { return g.toLowerCase(); }), lowerJoined) ||
				seq.some(function (t) { return inList(NLP_ORG_SUFFIXES, t); })) {
				push(joined, 'ORG');
			} else if (seq.length >= 2 && inList(NLP_FIRST_NAMES, seq[0])) {
				push(joined, 'PERSON');
			} else if (seq.length === 1 && inList(NLP_FIRST_NAMES, seq[0]) && !sentenceInitial) {
				push(joined, 'PERSON');
			} else if (seq.length >= 2 && !sentenceInitial) {
				push(joined, 'PERSON');
			} else if (seq.length >= 2) {
				// Sentence-initial multiword: try dropping the first word.
				var rest = seq.slice(1).join(' ');
				if (inList(NLP_GAZETTEER_GPE.map(function (g) { return g.toLowerCase(); }), rest.toLowerCase())) {
					push(rest, 'GPE');
				} else if (seq.length >= 3) push(rest, 'PERSON');
			}
			i = j;
		}
		return out;
	}
	/** Shallow chunking NP/VP/PP/ADVP + head relations around first VP. */
	function chunkText(text) {
		var tagged = posTag(text);
		var chunks = [];
		var i = 0;
		function isNoun(tag) { return ['NN', 'NNS', 'NNP', 'NNPS', 'PRP'].indexOf(tag) !== -1; }
		function consumeNp(start) {
			var j = start;
			while (j < tagged.length &&
				['DT', 'PRP$', 'PRP', 'NN', 'NNS', 'NNP', 'NNPS', 'JJ', 'JJR', 'JJS', 'CD']
					.indexOf(tagged[j].tag) !== -1) {
				if (j > start && isNoun(tagged[j - 1].tag) && !isNoun(tagged[j].tag)) break;
				j++;
				if (isNoun(tagged[j - 1].tag) &&
					(j >= tagged.length || !isNoun(tagged[j].tag))) break;
			}
			return j;
		}
		while (i < tagged.length) {
			var tag = tagged[i].tag;
			if (['DT', 'PRP$', 'PRP', 'NN', 'NNS', 'NNP', 'NNPS', 'JJ', 'JJR', 'JJS', 'CD'].indexOf(tag) !== -1) {
				var endNp = consumeNp(i);
				var wordsNp = tagged.slice(i, endNp).map(function (t) { return t.word; });
				chunks.push({ kind: 'NP', words: wordsNp, head: wordsNp[wordsNp.length - 1] });
				i = endNp;
			} else if (['VB', 'VBD', 'VBG', 'VBN', 'VBP', 'VBZ', 'MD', 'RB'].indexOf(tag) !== -1) {
				var j2 = i;
				while (j2 < tagged.length &&
					['VB', 'VBD', 'VBG', 'VBN', 'VBP', 'VBZ', 'MD', 'RB', 'TO'].indexOf(tagged[j2].tag) !== -1) j2++;
				var wordsVp = tagged.slice(i, j2).map(function (t) { return t.word; });
				var onlyAdv = tagged.slice(i, j2).every(function (t) { return t.tag === 'RB'; });
				chunks.push({
					kind: onlyAdv ? 'ADVP' : 'VP', words: wordsVp,
					head: wordsVp[wordsVp.length - 1],
				});
				i = j2;
			} else if (tag === 'IN') {
				var endPp = consumeNp(i + 1);
				if (endPp > i + 1) {
					var wordsPp = tagged.slice(i, endPp).map(function (t) { return t.word; });
					chunks.push({ kind: 'PP', words: wordsPp, head: wordsPp[wordsPp.length - 1] });
					i = endPp;
				} else i++;
			} else i++;
		}
		var relations = [];
		var vpIdx = chunks.findIndex(function (c) { return c.kind === 'VP'; });
		if (vpIdx !== -1) {
			var root = chunks[vpIdx].head;
			relations.push('root: ' + root);
			for (var s = vpIdx - 1; s >= 0; s--) {
				if (chunks[s].kind === 'NP') {
					relations.push('nsubj(' + root + ', ' + chunks[s].head + ')');
					break;
				}
			}
			var seenObj = false;
			chunks.slice(vpIdx + 1).forEach(function (c) {
				if (c.kind === 'NP' && !seenObj) {
					relations.push('dobj(' + root + ', ' + c.head + ')');
					seenObj = true;
				} else if (c.kind === 'PP') {
					relations.push('prep(' + root + ', ' + c.head + ')');
				} else if (c.kind === 'ADVP') {
					relations.push('advmod(' + root + ', ' + c.head + ')');
				}
			});
		}
		return { chunks: chunks, relations: relations, tagged: tagged };
	}
	function hasNegation(words) {
		return words.some(function (w) {
			return ['not', 'no', 'never', "n't", 'cannot', "can't", "won't", "don't",
				"doesn't", "didn't", "isn't", "aren't", 'none', 'nobody', 'nothing',
				'neither', 'nor'].indexOf(w) !== -1 || w.endsWith("n't");
		});
	}
	function numbersIn(text) {
		return (String(text).match(/-?\d+(?:\.\d+)?/g) || []).map(parseFloat);
	}
	/** Heuristic NLI: overlap, negation, antonyms, numeric/quantifier
	 * mismatch. Returns {label, score, reasons}. */
	function nli(premise, hypothesis) {
		var pWords = wordTokens(premise), hWords = wordTokens(hypothesis);
		var pContent = nlpContentWords(premise), hContent = nlpContentWords(hypothesis);
		if (!hContent.length) return { label: 'neutral', score: 0.5, reasons: ['empty hypothesis'] };
		var pStems = new Set(pContent.map(porterStem));
		var hStems = hContent.map(porterStem);
		var covered = hStems.filter(function (s) { return pStems.has(s); }).length;
		var overlap = covered / hStems.length;
		var reasons = ['lexical overlap ' + Math.round(overlap * 100) + '%'];
		var contradiction = 0;
		if (hasNegation(pWords) !== hasNegation(hWords) && overlap > 0.4) {
			contradiction += 0.65;
			reasons.push('negation present on one side only');
		}
		NLP_ANTONYM_PAIRS.forEach(function (pair) {
			var aInP = pWords.indexOf(pair[0]) !== -1, bInH = hWords.indexOf(pair[1]) !== -1;
			var bInP = pWords.indexOf(pair[1]) !== -1, aInH = hWords.indexOf(pair[0]) !== -1;
			if ((aInP && bInH) || (bInP && aInH)) {
				contradiction += 0.6;
				reasons.push('antonym clash: ' + pair[0] + ' vs ' + pair[1]);
			}
		});
		var pn = numbersIn(premise), hn = numbersIn(hypothesis);
		if (pn.length && hn.length &&
			hn.some(function (n) { return pn.indexOf(n) === -1; }) && overlap > 0.3) {
			contradiction += 0.55;
			reasons.push('numeric mismatch');
		}
		var quantifierStrengthened =
			(pWords.indexOf('some') !== -1 || pWords.indexOf('many') !== -1) &&
			(hWords.indexOf('all') !== -1 || hWords.indexOf('every') !== -1);
		if (quantifierStrengthened) {
			reasons.push('quantifier strengthening (some -> all) is not entailed');
			if (contradiction < 0.5) return { label: 'neutral', score: 0.62, reasons: reasons };
		}
		if (contradiction >= 0.55) {
			return {
				label: 'contradiction',
				score: Math.min(0.55 + contradiction * 0.35, 0.92), reasons: reasons,
			};
		}
		if (overlap >= 0.8) return { label: 'entailment', score: 0.55 + overlap * 0.35, reasons: reasons };
		if (overlap >= 0.5) return { label: 'entailment', score: 0.52 + overlap * 0.2, reasons: reasons };
		return { label: 'neutral', score: 0.55 + (1 - overlap) * 0.25, reasons: reasons };
	}
	function markerHits(textLower, words, markers) {
		return markers.filter(function (m) {
			return m.indexOf(' ') !== -1 ? textLower.indexOf(m) !== -1 : words.indexOf(m) !== -1;
		});
	}
	function stance(target, text) {
		var lower = String(text).toLowerCase();
		var words = wordTokens(text);
		var support = markerHits(lower, words, NLP_SUPPORT_MARKERS);
		var oppose = markerHits(lower, words, NLP_OPPOSE_MARKERS);
		var mentioned = lower.indexOf(String(target).toLowerCase()) !== -1 ||
			wordTokens(target).some(function (w) { return words.indexOf(w) !== -1; });
		var label, conf;
		if (!mentioned) { label = 'no stance expressed (target not mentioned)'; conf = 0.6; }
		else if (support.length > oppose.length) {
			label = 'in favor'; conf = 0.55 + 0.1 * (support.length - oppose.length);
		} else if (oppose.length > support.length) {
			label = 'against'; conf = 0.55 + 0.1 * (oppose.length - support.length);
		} else if (!support.length) { label = 'neutral / reporting'; conf = 0.58; }
		else { label = 'mixed'; conf = 0.55; }
		var out = ans('stance toward "' + target + '": ' + label +
			'\nsupport markers: ' + (support.join(', ') || '(none)') +
			'\noppose markers: ' + (oppose.join(', ') || '(none)'),
			Math.min(conf, 0.85), 'stance-marker-heuristic');
		out.label = label; out.support = support; out.oppose = oppose;
		return out;
	}
	function claimDetection(text) {
		var scored = nlpSentences(text).map(function (s) {
			var lower = s.toLowerCase(), words = wordTokens(s);
			var hits = markerHits(lower, words, NLP_CLAIM_MARKERS);
			var score = hits.length;
			if (/\d/.test(s)) score += 1.5;
			if (extractEntities(s).length) score += 1.0;
			if (s.length > 80) score += 0.5;
			return { score: score, sentence: s, hits: hits };
		}).sort(function (a, b) { return b.score - a.score; });
		var out = ans('check-worthiness (heuristic, higher = more claim-like):\n' +
			scored.map(function (r) {
				return r.score.toFixed(1) + '  ' + r.sentence +
					(r.hits.length ? '  [' + r.hits.join(', ') + ']' : '');
			}).join('\n') + '\nThis flags claim-like sentences; it does not verify them.',
			0.68, 'claim-detection-heuristic');
		out.scored = scored;
		return out;
	}
	function emotion(text) {
		var words = wordTokens(text);
		var scores = NLP_EMOTIONS.map(function (entry) {
			var score = 0, hits = [];
			words.forEach(function (w, i) {
				if (entry[1].indexOf(w) !== -1) {
					var negated = i > 0 && hasNegation(words.slice(Math.max(0, i - 2), i));
					score += negated ? -0.8 : 1;
					hits.push(w);
				}
			});
			return { name: entry[0], score: score, hits: hits };
		});
		var total = scores.reduce(function (s, e) { return s + Math.max(e.score, 0); }, 0);
		if (total <= 0) {
			var neutral = ans('No emotion-lexicon words found; text reads neutral to this lexicon.',
				0.55, 'emotion-lexicon');
			neutral.scores = scores; neutral.dominant = null; neutral.valence = 0;
			return neutral;
		}
		scores.sort(function (a, b) { return b.score - a.score; });
		function group(names) {
			return scores.filter(function (e) { return names.indexOf(e.name) !== -1; })
				.reduce(function (s, e) { return s + Math.max(e.score, 0); }, 0);
		}
		var valence = (group(['joy', 'trust', 'anticipation']) -
			group(['anger', 'fear', 'sadness', 'disgust'])) / total;
		var out = ans(scores.filter(function (e) { return e.score > 0; }).map(function (e) {
			return e.name + ': ' + (e.score / total * 100).toFixed(0) + '% (' + e.hits.join(', ') + ')';
		}).join('\n') + '\nvalence: ' + valence.toFixed(2) +
			' (lexicon heuristic, not a sentiment model)', 0.7, 'emotion-lexicon');
		out.scores = scores; out.dominant = scores[0].name; out.valence = valence;
		return out;
	}
	function rhymeTail(word) {
		var w = String(word).toLowerCase().replace(/[^a-z]/g, '');
		// From the last stressed vowel group to the end, silent-e dropped.
		var stem = w.endsWith('e') && w.length > 2 ? w.slice(0, -1) : w;
		var match = stem.match(/[aeiouy]+[^aeiouy]*$/);
		return match ? match[0] : stem;
	}
	function rhyme(payload) {
		var words = String(payload).split(/[,\s]+/).filter(Boolean);
		if (!words.length) return null;
		if (words.length >= 2) {
			var a = rhymeTail(words[0]), b = rhymeTail(words[1]);
			var rhymes = a === b;
			var out = ans(words[0] + ' / ' + words[1] + ': ' + (rhymes ? 'rhymes' : 'does not rhyme') +
				' (tails "' + a + '" vs "' + b + '", spelling heuristic)',
				rhymes ? 0.85 : 0.75, 'rhyme-heuristic');
			out.rhymes = rhymes;
			return out;
		}
		var tail = rhymeTail(words[0]);
		var matches = NLP_RHYME_WORDS.filter(function (w) {
			return w !== words[0].toLowerCase() && rhymeTail(w) === tail;
		});
		var out2 = ans('rhymes for ' + words[0] + ' (tail "' + tail + '"): ' +
			(matches.join(', ') || '(none in lexicon)'), 0.8, 'rhyme-heuristic');
		out2.matches = matches;
		return out2;
	}
	function meter(text) {
		var lines = String(text).split('/').map(function (l) { return l.trim(); }).filter(Boolean);
		if (!lines.length) return null;
		var perLine = lines.map(function (line) {
			var words = wordTokens(line);
			var syllables = words.reduce(function (s, w) { return s + countSyllables(w); }, 0);
			return { line: line, syllables: syllables };
		});
		var names = { 5: 'pentameter-ish (5)', 6: 'hexameter-ish (6)', 7: 'heptameter-ish (7)',
			8: 'octameter-ish (8)', 10: 'decasyllabic (10)', 12: 'alexandrine-ish (12)' };
		var out = ans(perLine.map(function (l) {
			return l.syllables + ' syllables' +
				(names[l.syllables] ? ' (' + names[l.syllables] + ')' : '') + ': ' + l.line;
		}).join('\n') + '\n(syllable-count heuristic; stress pattern not scanned)',
			0.7, 'meter-heuristic');
		out.lines = perLine;
		return out;
	}
	function thesaurus(word, which) {
		var w = String(word || '').trim().toLowerCase();
		var row = NLP_THESAURUS.filter(function (r) { return r[0] === w; })[0];
		if (!row) return null;
		var labels = ['synonyms', 'antonyms', 'hypernym'];
		if (which === 3) {
			return ans(w + ':\nsynonyms: ' + row[1] + '\nantonyms: ' + row[2] +
				'\nhypernym: ' + row[3], 0.9, 'thesaurus-lexicon');
		}
		return ans(labels[which] + ' of ' + w + ': ' + row[which + 1], 0.9, 'thesaurus-lexicon');
	}
	function translate(text, lang) {
		if (typeof lang === 'string') {
			lang = { es: 0, spanish: 0, fr: 1, french: 1, de: 2, german: 2 }[lang.toLowerCase()];
		}
		if (lang == null || lang < 0 || lang > 2) return null;
		var phrases = [NLP_PHRASES_ES, NLP_PHRASES_FR, NLP_PHRASES_DE][lang];
		var dict = [NLP_DICT_ES, NLP_DICT_FR, NLP_DICT_DE][lang];
		var dictMap = {};
		dict.forEach(function (pair) { dictMap[pair[0]] = pair[1]; });
		var lower = String(text).toLowerCase().trim();
		var unknown = [];
		// Longest phrases first, then word by word; unknown marked [word].
		var rest = lower, out = [];
		while (rest) {
			var matched = null;
			phrases.slice().sort(function (a, b) { return b[0].length - a[0].length; })
				.forEach(function (pair) {
					if (!matched && (rest === pair[0] || rest.startsWith(pair[0] + ' '))) matched = pair;
				});
			if (matched) {
				out.push(matched[1]);
				rest = rest.slice(matched[0].length).trim();
				continue;
			}
			var word = rest.split(/\s+/)[0].replace(/[^a-z']/g, '');
			if (dictMap[word]) out.push(dictMap[word]);
			else { out.push('[' + word + ']'); unknown.push(word); }
			rest = rest.slice(rest.split(/\s+/)[0].length).trim();
		}
		var result = ans(out.join(' ') + (unknown.length
			? '\n(unknown words marked [..]: ' + unknown.join(', ') + '; dictionary heuristic)'
			: ' (dictionary heuristic)'), unknown.length ? 0.6 : 0.85, 'dictionary-translation');
		result.unknown = unknown;
		return result;
	}
	function cloze(passage, options) {
		var opts = (options || []).map(function (o) { return String(o).trim(); }).filter(Boolean);
		if (!opts.length) return null;
		var lower = String(passage).toLowerCase();
		var scored = opts.map(function (opt) {
			var score = 0, why = [];
			NLP_CLOZE_FACTS.forEach(function (fact) {
				if (lower.indexOf(fact[0]) !== -1 &&
					fact[1].toLowerCase() === opt.toLowerCase()) {
					score += 3; why.push('fact table');
				}
			});
			NLP_COLLOCATIONS.forEach(function (pair) {
				if (lower.indexOf(pair[0]) !== -1 &&
					pair[1].toLowerCase() === opt.toLowerCase()) {
					score += 2; why.push('collocation');
				}
			});
			return { option: opt, score: score, why: why };
		}).sort(function (a, b) { return b.score - a.score; });
		if (!scored[0].score || (scored[1] && scored[1].score === scored[0].score)) return null;
		var out = ans(scored[0].option + ' (cloze heuristic: ' + scored[0].why.join(', ') + ')',
			0.8, 'cloze-heuristic');
		out.scored = scored;
		return out;
	}

	function stripCodeNoise(code) {
		return String(code)
			.replace(/\/\*[\s\S]*?\*\//g, ' ')
			.replace(/\/\/[^\n]*/g, ' ')
			.replace(/#[^\n]*/g, function (m) {
				return /^\s*#\s*(include|define|pragma)/.test(m) ? m : ' ';
			})
			.replace(/"(?:[^"\\]|\\.)*"/g, '""')
			.replace(/'(?:[^'\\]|\\.)*'/g, "''");
	}
	function codeTokens(code) {
		return stripCodeNoise(code).match(/[A-Za-z_$][\w$]*|\d+(?:\.\d+)?|&&|\|\||[^\sA-Za-z0-9_$]/g) || [];
	}
	/** Cyclomatic complexity = 1 + decision points (strings/comments out). */
	function cyclomaticComplexity(code) {
		var counts = {};
		function bump(name) { counts[name] = (counts[name] || 0) + 1; }
		codeTokens(code).forEach(function (t) {
			if (['if', 'for', 'while', 'case', 'catch', 'match', 'elif'].indexOf(t) !== -1) bump(t);
			else if (t === '&&') bump('&&');
			else if (t === '||') bump('||');
			else if (t === '?') bump('? (ternary/try)');
		});
		var total = 1 + Object.keys(counts).reduce(function (s, k) { return s + counts[k]; }, 0);
		return { total: total, counts: counts };
	}
	function normalizedCloneTokens(code) {
		var keywords = ['if', 'else', 'for', 'while', 'return', 'fn', 'def', 'function',
			'let', 'var', 'const', 'mut', 'pub', 'struct', 'class', 'new', 'match',
			'switch', 'case', 'break', 'continue', 'in', 'of', 'true', 'false', 'null'];
		return codeTokens(code).map(function (t) {
			if (/^\d/.test(t)) return 'NUM';
			if (/^[A-Za-z_$]/.test(t) && keywords.indexOf(t) === -1) return 'ID';
			return t;
		});
	}
	function cloneHash(code) {
		var toks = normalizedCloneTokens(code);
		var h = 0xcbf29ce484222325n;
		toks.join(' ').split('').forEach(function (c) {
			h ^= BigInt(c.charCodeAt(0));
			h = (h * 0x100000001b3n) & MASK64;
		});
		return { hash: h.toString(16).padStart(16, '0'), tokens: toks };
	}
	function cloneSimilarity(codeA, codeB) {
		function shingles(code) {
			var toks = normalizedCloneTokens(code), out = new Set();
			for (var i = 0; i + 4 <= toks.length; i++) out.add(toks.slice(i, i + 4).join(' '));
			if (!out.size && toks.length) out.add(toks.join(' '));
			return out;
		}
		var sa = shingles(codeA), sb = shingles(codeB);
		var inter = 0;
		sa.forEach(function (s) { if (sb.has(s)) inter++; });
		var union = sa.size + sb.size - inter;
		return union ? inter / union : 0;
	}
	function deadCode(code) {
		var findings = [];
		var lines = String(code).split('\n');
		lines.forEach(function (line, i) {
			var t = line.trim();
			if (/^(return|break|continue|throw|panic!|exit|process::exit)\b/.test(t)) {
				var next = lines.slice(i + 1).find(function (l) { return l.trim(); });
				if (next && next.trim() !== '}' && !/^(else|case|default)/.test(next.trim())) {
					findings.push('line ' + (i + 2) + ': possibly unreachable after "' + truncateSafe(t, 40) + '"');
				}
			}
			if (/if\s*\(\s*(false|0)\s*\)/.test(t) || /if\s+false\b/.test(t)) {
				findings.push('line ' + (i + 1) + ': constant-false branch');
			}
		});
		var whole = String(code);
		(whole.match(/\b(?:let|var|const)\s+(?:mut\s+)?([A-Za-z_$][\w$]*)\s*=/g) || [])
			.forEach(function (decl) {
				var name = decl.match(/([A-Za-z_$][\w$]*)\s*=$/)[1];
				var uses = (whole.match(new RegExp('\\b' + name + '\\b', 'g')) || []).length;
				if (uses <= 1 && name[0] !== '_') findings.push('unused local: ' + name);
			});
		(whole.match(/\b(?:pub\s+)?(?:fn|def|function)\s+([A-Za-z_$][\w$]*)/g) || [])
			.forEach(function (decl) {
				var name = decl.match(/([A-Za-z_$][\w$]*)$/)[1];
				var uses = (whole.match(new RegExp('\\b' + name + '\\b', 'g')) || []).length;
				if (uses <= 1 && name !== 'main') findings.push('unused function: ' + name);
			});
		return findings;
	}
	function bigO(code) {
		var clean = stripCodeNoise(code);
		var stack = [], pendingLoops = 0, maxNesting = 0;
		var toks = clean.match(/[A-Za-z_$][\w$]*|[{};]/g) || [];
		toks.forEach(function (t) {
			if (t === 'for' || t === 'while' || t === 'loop') pendingLoops++;
			else if (t === '{') {
				stack.push(pendingLoops > 0);
				if (pendingLoops > 0) pendingLoops--;
				maxNesting = Math.max(maxNesting,
					stack.filter(Boolean).length + pendingLoops);
			} else if (t === '}') stack.pop();
			else if (t === ';' && pendingLoops > 0 && !stack.some(Boolean)) pendingLoops = 0;
		});
		maxNesting = Math.max(maxNesting, pendingLoops);
		var hasSort = /\bsort(_by|_unstable|ed)?\s*\(|\.sort\s*\(/.test(clean);
		var fnMatch = clean.match(/\b(?:fn|def|function)\s+([A-Za-z_$][\w$]*)/);
		var recursiveCalls = 0;
		if (fnMatch) {
			recursiveCalls = (clean.match(new RegExp('\\b' + fnMatch[1] + '\\s*\\(', 'g')) || []).length - 1;
		}
		var halving = /\/\s*2|>>\s*1|mid\b/.test(clean) && recursiveCalls > 0;
		var estimate, notes = [];
		if (recursiveCalls >= 2) estimate = 'O(2^n) worst case (branching recursion)';
		else if (maxNesting >= 3) { estimate = 'O(n^3) or worse (triple-nested loops)'; notes.push(maxNesting + ' nested loops'); }
		else if (maxNesting === 2) {
			estimate = hasSort ? 'O(n^2) (nested loops dominate the sort)' : 'O(n^2)';
			notes.push('doubly nested loops');
		} else if (maxNesting === 1 && hasSort) { estimate = 'O(n log n)'; notes.push('one loop plus a sort'); }
		else if (maxNesting === 1) { estimate = 'O(n)'; notes.push('single loop over the input'); }
		else if (hasSort) { estimate = 'O(n log n)'; notes.push('sort with no explicit loops'); }
		else if (halving) estimate = 'O(log n)';
		else if (recursiveCalls === 1) estimate = 'O(n) (linear recursion)';
		else {
			estimate = 'O(1) with respect to input size (as far as this snippet shows)';
			notes.push('no loops, sort, or recursion detected');
		}
		return { estimate: estimate, maxNesting: maxNesting, notes: notes };
	}
	function parseSignatures(text) {
		var out = {};
		String(text).split(/[;\n]/).map(function (s) { return s.trim(); }).filter(Boolean)
			.forEach(function (sig) {
				var m = sig.match(/([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/);
				if (m) out[m[1]] = m[2].split(',').map(function (p) { return p.trim(); }).filter(Boolean);
				else out[sig] = [];
			});
		return out;
	}
	function apiDiff(oldText, newText) {
		var oldSigs = parseSignatures(oldText), newSigs = parseSignatures(newText);
		var added = Object.keys(newSigs).filter(function (n) { return !(n in oldSigs); });
		var removed = Object.keys(oldSigs).filter(function (n) { return !(n in newSigs); });
		var changed = Object.keys(oldSigs).filter(function (n) {
			return n in newSigs && oldSigs[n].join(',') !== newSigs[n].join(',');
		}).map(function (n) {
			return { name: n, from: oldSigs[n], to: newSigs[n] };
		});
		return { added: added, removed: removed, changed: changed,
			breaking: removed.length > 0 || changed.length > 0 };
	}
	function parseSemver(s) {
		var m = String(s).trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
		if (!m) return null;
		return {
			major: +m[1], minor: +m[2], patch: +m[3],
			prerelease: m[4] ? m[4].split('.') : [],
		};
	}
	function semverCmp(a, b) {
		if (typeof a === 'string') a = parseSemver(a);
		if (typeof b === 'string') b = parseSemver(b);
		if (!a || !b) return null;
		if (a.major !== b.major) return a.major - b.major;
		if (a.minor !== b.minor) return a.minor - b.minor;
		if (a.patch !== b.patch) return a.patch - b.patch;
		if (!a.prerelease.length && !b.prerelease.length) return 0;
		if (!a.prerelease.length) return 1;
		if (!b.prerelease.length) return -1;
		for (var i = 0; i < Math.max(a.prerelease.length, b.prerelease.length); i++) {
			if (i >= a.prerelease.length) return -1;
			if (i >= b.prerelease.length) return 1;
			var x = a.prerelease[i], y = b.prerelease[i];
			if (/^\d+$/.test(x) && /^\d+$/.test(y)) {
				if (+x !== +y) return +x - +y;
			} else if (x !== y) return x < y ? -1 : 1;
		}
		return 0;
	}
	function licenseScan(text) {
		var lower = String(text).toLowerCase();
		var table = [
			['gnu affero general public license', 'AGPL', 'strong copyleft (network use triggers source offer)'],
			['gnu lesser general public license', 'LGPL', 'weak copyleft (library linking allowed)'],
			['gnu general public license', 'GPL', 'strong copyleft (derivatives must be GPL)'],
			['mozilla public license', 'MPL-2.0', 'file-level copyleft'],
			['eclipse public license', 'EPL', 'weak copyleft'],
			['apache license', 'Apache-2.0', 'permissive + patent grant'],
			['mit license', 'MIT', 'permissive'],
			['permission is hereby granted, free of charge', 'MIT-style', 'permissive'],
			['isc license', 'ISC', 'permissive'],
			['the unlicense', 'Unlicense', 'public-domain dedication'],
			['bsd 3-clause', 'BSD-3-Clause', 'permissive'],
			['bsd 2-clause', 'BSD-2-Clause', 'permissive'],
			['creative commons', 'CC', 'content license (check variant)'],
		];
		var found = table.filter(function (row) { return lower.indexOf(row[0]) !== -1; })
			.map(function (row) { return { license: row[1], note: row[2] }; });
		return found;
	}
	function shannonEntropy(s) {
		var counts = {};
		String(s).split('').forEach(function (c) { counts[c] = (counts[c] || 0) + 1; });
		return Object.keys(counts).reduce(function (acc, c) {
			var p = counts[c] / s.length;
			return acc - p * Math.log2(p);
		}, 0);
	}
	function maskSecret(s) {
		return s.length <= 8 ? '****' : truncateSafe(s, 4) + '…' + tailSafe(s, 2) + ' (' + s.length + ' chars)';
	}
	function secretScan(text) {
		var findings = [];
		var patterns = [
			[/\bAKIA[0-9A-Z]{16}\b/g, 'AWS access key id'],
			[/\bghp_[A-Za-z0-9]{36,}\b/g, 'GitHub personal access token'],
			[/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, 'GitHub fine-grained token'],
			[/\bsk-[A-Za-z0-9_-]{20,}\b/g, 'API secret key (sk-...)'],
			[/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g, 'private key block'],
			[/\b(?:password|passwd|secret|api[_-]?key|token)\s*[:=]\s*['"]([^'"]{6,})['"]/gi, 'hardcoded credential assignment'],
		];
		patterns.forEach(function (pair) {
			var m;
			while ((m = pair[0].exec(text)) !== null) {
				findings.push({ kind: pair[1], masked: maskSecret(m[1] || m[0]) });
			}
		});
		(String(text).match(/\b[A-Za-z0-9+/=_-]{32,}\b/g) || []).forEach(function (tok) {
			if (shannonEntropy(tok) > 4.5 && /[a-z]/.test(tok) && /[A-Z]/.test(tok) && /\d/.test(tok)) {
				findings.push({ kind: 'high-entropy string', masked: maskSecret(tok) });
			}
		});
		return findings;
	}
	function sqlExplain(sql) {
		var upper = String(sql).toUpperCase();
		var parts = [];
		var kind = /^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE|DROP|ALTER)/.exec(upper);
		parts.push('statement: ' + (kind ? kind[1] : 'unknown'));
		var tables = [];
		var re = /\b(?:FROM|JOIN|INTO|UPDATE)\s+([A-Za-z_][\w.]*)/gi, m;
		while ((m = re.exec(sql)) !== null) tables.push(m[1]);
		if (tables.length) parts.push('tables: ' + Array.from(new Set(tables)).join(', '));
		if (/\bWHERE\b/.test(upper)) parts.push('filters rows (WHERE)');
		if (/\bJOIN\b/.test(upper)) parts.push('joins tables');
		if (/\bGROUP BY\b/.test(upper)) parts.push('groups rows (GROUP BY)');
		if (/\bHAVING\b/.test(upper)) parts.push('filters groups (HAVING)');
		if (/\bORDER BY\b/.test(upper)) parts.push('sorts result (ORDER BY)');
		var limit = /\bLIMIT\s+(\d+)/i.exec(sql);
		if (limit) parts.push('limits to ' + limit[1] + ' rows');
		if (/SELECT\s+\*/i.test(sql)) parts.push('warning: SELECT * reads every column');
		if (/^\s*(UPDATE|DELETE)/i.test(sql) && !/\bWHERE\b/.test(upper)) {
			parts.push('warning: no WHERE — affects every row');
		}
		return parts;
	}
	function regexExplain(pattern) {
		var parts = [], i = 0, s = String(pattern);
		while (i < s.length) {
			var c = s[i];
			if (c === '^') { parts.push('^ start of string/line'); i++; }
			else if (c === '$') { parts.push('$ end of string/line'); i++; }
			else if (c === '.') { parts.push('. any character'); i++; }
			else if (c === '*') { parts.push('* zero or more of previous'); i++; }
			else if (c === '+') { parts.push('+ one or more of previous'); i++; }
			else if (c === '?') {
				parts.push(s[i - 1] === '(' ? '?: non-capturing/lookahead group' : '? optional previous');
				i++;
			} else if (c === '\\') {
				var esc = { d: 'digit', D: 'non-digit', w: 'word character', W: 'non-word character',
					s: 'whitespace', S: 'non-whitespace', b: 'word boundary' }[s[i + 1]];
				parts.push('\\' + s[i + 1] + ' ' + (esc || 'literal ' + s[i + 1]));
				i += 2;
			} else if (c === '[') {
				var end = s.indexOf(']', i);
				parts.push(s.slice(i, end + 1) + ' character class');
				i = end + 1;
			} else if (c === '{') {
				var end2 = s.indexOf('}', i);
				parts.push(s.slice(i, end2 + 1) + ' repeat count');
				i = end2 + 1;
			} else if (c === '(') { parts.push('( group start'); i++; }
			else if (c === ')') { parts.push(') group end'); i++; }
			else if (c === '|') { parts.push('| alternation'); i++; }
			else { parts.push(c + ' literal'); i++; }
		}
		return parts;
	}
	function jsonpathEval(path, jsonText) {
		var root;
		try { root = typeof jsonText === 'string' ? JSON.parse(jsonText) : jsonText; }
		catch (e) { return null; }
		var steps = [];
		var rest = String(path).trim();
		if (!rest.startsWith('$')) return null;
		rest = rest.slice(1);
		while (rest) {
			var m;
			if ((m = rest.match(/^\.\.([A-Za-z_$][\w$]*)/))) { steps.push(['recursive', m[1]]); rest = rest.slice(m[0].length); }
			else if ((m = rest.match(/^\.([A-Za-z_$][\w$]*|\*)/))) { steps.push(['key', m[1]]); rest = rest.slice(m[0].length); }
			else if ((m = rest.match(/^\[(\d+|\*)\]/))) { steps.push(['index', m[1]]); rest = rest.slice(m[0].length); }
			else if ((m = rest.match(/^\['([^']+)'\]/))) { steps.push(['key', m[1]]); rest = rest.slice(m[0].length); }
			else return null;
		}
		var current = [root];
		steps.forEach(function (step) {
			var next = [];
			current.forEach(function (node) {
				if (step[0] === 'key') {
					if (step[1] === '*') {
						if (Array.isArray(node)) next.push.apply(next, node);
						else if (node && typeof node === 'object') {
							Object.keys(node).forEach(function (k) { next.push(node[k]); });
						}
					} else if (node && typeof node === 'object' && step[1] in node) next.push(node[step[1]]);
				} else if (step[0] === 'index') {
					if (Array.isArray(node)) {
						if (step[1] === '*') next.push.apply(next, node);
						else if (+step[1] < node.length) next.push(node[+step[1]]);
					}
				} else { // recursive descent
					(function walk(v) {
						if (Array.isArray(v)) v.forEach(walk);
						else if (v && typeof v === 'object') {
							Object.keys(v).forEach(function (k) {
								if (k === step[1]) next.push(v[k]);
								walk(v[k]);
							});
						}
					})(node);
				}
			});
			current = next;
		});
		return current;
	}
	function parseCsvRows(text) {
		var rows = [], row = [], field = '', inQuotes = false;
		var s = String(text);
		for (var i = 0; i < s.length; i++) {
			var c = s[i];
			if (inQuotes) {
				if (c === '"' && s[i + 1] === '"') { field += '"'; i++; }
				else if (c === '"') inQuotes = false;
				else field += c;
			} else if (c === '"') inQuotes = true;
			else if (c === ',') { row.push(field); field = ''; }
			else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
			else if (c !== '\r') field += c;
		}
		if (field || row.length) { row.push(field); rows.push(row); }
		return rows.filter(function (r) { return r.some(function (f) { return f.trim(); }); });
	}
	function csvProfile(text) {
		var rows = parseCsvRows(text);
		if (rows.length < 2) return null;
		var header = rows[0], data = rows.slice(1);
		var columns = header.map(function (name, ci) {
			var values = data.map(function (r) { return (r[ci] || '').trim(); });
			var missing = values.filter(function (v) { return v === ''; }).length;
			var nums = values.filter(function (v) { return v !== '' && isFinite(Number(v)); })
				.map(Number);
			var col = { name: name, missing: missing, distinct: new Set(values).size };
			if (nums.length && nums.length >= values.length - missing) {
				col.type = 'numeric';
				col.min = Math.min.apply(null, nums);
				col.max = Math.max.apply(null, nums);
				col.mean = mean(nums);
			} else col.type = 'text';
			return col;
		});
		return { rows: data.length, columns: columns };
	}
	var COLOR_NAMES = [
		['black', 0, 0, 0], ['white', 255, 255, 255], ['red', 255, 0, 0],
		['green', 0, 160, 0], ['blue', 0, 0, 255], ['yellow', 255, 235, 0],
		['orange', 255, 140, 0], ['purple', 140, 0, 200], ['pink', 255, 160, 190],
		['brown', 140, 85, 40], ['gray', 128, 128, 128], ['cyan', 0, 210, 220],
		['magenta', 230, 0, 180], ['lime', 150, 230, 40], ['navy', 0, 30, 110],
		['teal', 0, 140, 140], ['maroon', 120, 0, 0], ['olive', 128, 128, 0],
		['silver', 195, 195, 195], ['gold', 220, 180, 40], ['beige', 235, 220, 190],
		['turquoise', 60, 210, 200], ['violet', 160, 110, 230], ['coral', 255, 127, 100],
	];
	function nearestColorName(r, g, b) {
		var best = 'gray', bestD = Infinity;
		COLOR_NAMES.forEach(function (entry) {
			var d = Math.pow(r - entry[1], 2) + Math.pow(g - entry[2], 2) + Math.pow(b - entry[3], 2);
			if (d < bestD) { bestD = d; best = entry[0]; }
		});
		return best;
	}
	function pixelStats(pixels) {
		// pixels: [[r,g,b], ...]
		if (!pixels || !pixels.length) return null;
		var n = pixels.length;
		var meanRgb = [0, 1, 2].map(function (c) {
			return mean(pixels.map(function (p) { return p[c]; }));
		});
		var counts = {};
		pixels.forEach(function (p) {
			var name = nearestColorName(p[0], p[1], p[2]);
			counts[name] = (counts[name] || 0) + 1;
		});
		var dominant = Object.keys(counts).map(function (name) {
			return { name: name, fraction: counts[name] / n };
		}).sort(function (a, b) { return b.fraction - a.fraction; });
		var lum = pixels.map(function (p) { return 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]; });
		var histogram = new Array(8).fill(0);
		lum.forEach(function (v) { histogram[Math.min(7, Math.floor(v / 32))] += 1 / n; });
		return {
			count: n, meanRgb: meanRgb, meanLuminance: mean(lum),
			histogram: histogram, dominantColors: dominant,
		};
	}
	/** Average hash of 64 grayscale values -> BigInt (pseudo_sweep_nlp). */
	function averageHash(gray64) {
		if (!gray64 || gray64.length !== 64) return null;
		var m = mean(gray64), h = 0n;
		gray64.forEach(function (v, i) { if (v > m) h |= 1n << BigInt(63 - i); });
		return h;
	}
	function hammingDistance(a, b) {
		var x = BigInt(a) ^ BigInt(b), count = 0;
		while (x) { count += Number(x & 1n); x >>= 1n; }
		return count;
	}
	/** Autocorrelation pitch estimate (pseudo_sweep_nlp estimate_pitch). */
	function estimatePitch(samples, sampleRate) {
		if (!samples || samples.length < 32 || !(sampleRate > 0)) return null;
		var m = mean(samples);
		var x = samples.map(function (v) { return v - m; });
		var energy = dot(x, x);
		if (energy <= 1e-12) return null;
		var minLag = Math.max(2, Math.floor(sampleRate / 1000));
		var maxLag = Math.min(x.length - 1, Math.ceil(sampleRate / 50));
		var bestLag = -1, bestCorr = 0;
		for (var lag = minLag; lag <= maxLag; lag++) {
			var corr = 0;
			for (var i = 0; i + lag < x.length; i++) corr += x[i] * x[i + lag];
			corr /= energy;
			if (corr > bestCorr) { bestCorr = corr; bestLag = lag; }
		}
		if (bestLag < 0 || bestCorr < 0.3) return null;
		return { frequency: sampleRate / bestLag, confidence: bestCorr, lag: bestLag };
	}
	function noteName(freq) {
		var names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
		var midi = Math.round(69 + 12 * Math.log2(freq / 440));
		var cents = Math.round(1200 * Math.log2(freq / (440 * Math.pow(2, (midi - 69) / 12))));
		return { note: names[((midi % 12) + 12) % 12] + (Math.floor(midi / 12) - 1), cents: cents, midi: midi };
	}
	function voiceActivity(samples, sampleRate, frameMs) {
		frameMs = frameMs || 20;
		var frame = Math.max(1, Math.round(sampleRate * frameMs / 1000));
		var energies = [];
		for (var i = 0; i < samples.length; i += frame) {
			var slice = samples.slice(i, i + frame);
			energies.push(Math.sqrt(mean(slice.map(function (v) { return v * v; }))));
		}
		if (!energies.length) return { segments: [], speechFraction: 0 };
		var sorted = energies.slice().sort(function (a, b) { return a - b; });
		var noise = quantileSorted(sorted, 0.2);
		var threshold = Math.max(noise * 3, 0.01);
		var segments = [], start = null;
		energies.forEach(function (e, idx) {
			if (e > threshold && start === null) start = idx;
			if ((e <= threshold || idx === energies.length - 1) && start !== null) {
				var end = e > threshold && idx === energies.length - 1 ? idx + 1 : idx;
				segments.push({
					startSec: start * frameMs / 1000, endSec: end * frameMs / 1000,
				});
				start = null;
			}
		});
		var speech = segments.reduce(function (s, seg) { return s + seg.endSec - seg.startSec; }, 0);
		return {
			segments: segments,
			speechFraction: speech / (samples.length / sampleRate),
			threshold: threshold,
		};
	}
	function tempo(onsets) {
		if (!onsets || onsets.length < 2) return null;
		var intervals = [];
		for (var i = 1; i < onsets.length; i++) intervals.push(onsets[i] - onsets[i - 1]);
		var sorted = intervals.slice().sort(function (a, b) { return a - b; });
		var median = medianSorted(sorted);
		if (median <= 0) return null;
		var bpm = 60 / median;
		while (bpm < 40) bpm *= 2;
		while (bpm > 220) bpm /= 2;
		return { bpm: bpm, medianInterval: median };
	}
	function parseHexColor(s) {
		var m = String(s).trim().match(/^#?([0-9a-f]{6})$/i);
		if (!m) return null;
		var v = parseInt(m[1], 16);
		return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
	}
	function rgbToHsl(r, g, b) {
		r /= 255; g /= 255; b /= 255;
		var max = Math.max(r, g, b), min = Math.min(r, g, b);
		var l = (max + min) / 2, h = 0, s = 0;
		if (max !== min) {
			var d = max - min;
			s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
			if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
			else if (max === g) h = ((b - r) / d + 2) * 60;
			else h = ((r - g) / d + 4) * 60;
		}
		return [h, s, l];
	}
	function hslToRgb(h, s, l) {
		h = ((h % 360) + 360) % 360 / 360;
		if (s === 0) { var v = Math.round(l * 255); return [v, v, v]; }
		var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
		var p = 2 * l - q;
		function channel(t) {
			if (t < 0) t += 1;
			if (t > 1) t -= 1;
			if (t < 1 / 6) return p + (q - p) * 6 * t;
			if (t < 1 / 2) return q;
			if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
			return p;
		}
		return [channel(h + 1 / 3), channel(h), channel(h - 1 / 3)]
			.map(function (v) { return Math.round(v * 255); });
	}
	function hexOf(rgb) {
		return '#' + rgb.map(function (v) {
			return clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
		}).join('');
	}
	function paletteRelation(hexColors) {
		var hues = hexColors.map(parseHexColor).filter(Boolean)
			.map(function (rgb) { return rgbToHsl(rgb[0], rgb[1], rgb[2])[0]; });
		if (hues.length < 2) return null;
		var gaps = [];
		for (var i = 0; i < hues.length; i++) for (var j = i + 1; j < hues.length; j++) {
			var gap = Math.abs(hues[i] - hues[j]) % 360;
			gaps.push(Math.min(gap, 360 - gap));
		}
		var maxGap = Math.max.apply(null, gaps);
		if (hues.length === 2 && maxGap > 150) return 'complementary';
		if (maxGap <= 60) return 'analogous';
		if (gaps.some(function (g) { return Math.abs(g - 120) < 25; })) return 'triadic-ish';
		return 'mixed';
	}
	function harmony(hex) {
		var rgb = parseHexColor(hex);
		if (!rgb) return null;
		var hsl = rgbToHsl(rgb[0], rgb[1], rgb[2]);
		function at(offset) { return hexOf(hslToRgb(hsl[0] + offset, hsl[1], hsl[2])); }
		return {
			base: hexOf(rgb),
			complementary: [hexOf(rgb), at(180)],
			analogous: [at(-30), hexOf(rgb), at(30)],
			triadic: [hexOf(rgb), at(120), at(240)],
			splitComplementary: [hexOf(rgb), at(150), at(210)],
		};
	}
	function reactPlan(goal, tools) {
		var lines = ['ReAct plan for: ' + goal,
			'tools available: ' + ((tools && tools.length) ? tools.join(', ') : '(none declared)'), '',
			'1. Thought: what exactly must be true for this to be done? [evidence needed]',
			'2. Action: gather the cheapest decisive evidence first; do not plan past missing facts.',
			'3. Observation: record what came back verbatim, with its source.',
			'4. Thought: form a candidate approach from the evidence; state its main risk.',
			'5. Action: smallest test of the approach; check the result against step 1.',
			'6. Repeat 2-5 until the done-condition is met or evidence says stop.',
			'Final answer only from observations, never from the plan itself.'];
		return ans(lines.join('\n'), 0.8, 'react-planner');
	}
	function totPlan(problem) {
		return ans('Tree-of-Thoughts plan for: ' + problem + '\n\n' +
			'Branches (generate 3 genuinely different approaches):\n' +
			'  A. Direct approach — first step, cost, failure mode. [evidence needed]\n' +
			'  B. Indirect approach — via a known-good intermediate. [evidence needed]\n' +
			'  C. Adversarial approach — what would make A and B both fail?\n\n' +
			'Score each branch: evidence so far [evidence needed per branch], ' +
			'cost to test, reversibility. Expand the best, prune the rest, ' +
			'and record prune reasons and any [evidence needed] slots still open.',
			0.8, 'tree-of-thoughts-planner');
	}
	function debatePlan(motion) {
		return ans('Debate plan — motion: ' + motion + '\n\n' +
			'For:\n1. Claim: the strongest benefit, stated in one sentence. [evidence needed]\n' +
			'2. Mechanism: why the benefit follows. [evidence needed]\n' +
			'3. Magnitude: how big, for whom, compared with what baseline. [evidence needed]\n\n' +
			'Against:\n1. Claim: the strongest harm or failure mode. [evidence needed]\n' +
			'2. Mechanism: why the harm follows. [evidence needed]\n' +
			'3. Magnitude: how big, for whom, compared with what baseline. [evidence needed]\n\n' +
			'Judging criteria: evidence quality, mechanism validity, magnitude honesty, ' +
			'and what new evidence would flip it.', 0.8, 'debate-planner');
	}
	function luhnOk(digits) {
		var sum = 0, alt = false;
		for (var i = digits.length - 1; i >= 0; i--) {
			var d = +digits[i];
			if (alt) { d *= 2; if (d > 9) d -= 9; }
			sum += d;
			alt = !alt;
		}
		return digits.length >= 13 && sum % 10 === 0;
	}
	/** Redact email/phone/SSN/card(Luhn)/IP. Returns {text, counts}. */
	function redactPii(text) {
		var counts = {};
		function bump(kind) { counts[kind] = (counts[kind] || 0) + 1; }
		var out = String(text);
		out = out.replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, function () { bump('email'); return '[EMAIL]'; });
		out = out.replace(/\b\d{3}-\d{2}-\d{4}\b/g, function () { bump('ssn'); return '[SSN]'; });
		out = out.replace(/\b(?:\d[ -]?){12,18}\d\b/g, function (m) {
			var digits = m.replace(/\D/g, '');
			if (digits.length >= 13 && digits.length <= 19 && luhnOk(digits)) {
				bump('card'); return '[CARD]';
			}
			return m;
		});
		out = out.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, function (m) {
			if (m.split('.').every(function (o) { return +o <= 255; })) {
				bump('ip'); return '[IP]';
			}
			return m;
		});
		out = out.replace(/(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}\b/g,
			function () { bump('phone'); return '[PHONE]'; });
		return { text: out, counts: counts };
	}
	function fairnessMetrics(groups) {
		// groups: [{name, tp, fp, tn, fn}] (exactly two compared, as Rust)
		if (!groups || groups.length !== 2) return null;
		var stats = groups.map(function (g) {
			var pos = g.tp + g.fp, neg = g.tn + g.fn, total = pos + neg;
			return {
				name: g.name,
				selectionRate: total ? pos / total : 0,
				tpr: (g.tp + g.fn) ? g.tp / (g.tp + g.fn) : 0,
				fpr: (g.fp + g.tn) ? g.fp / (g.fp + g.tn) : 0,
			};
		});
		var dpDiff = Math.abs(stats[0].selectionRate - stats[1].selectionRate);
		var ratio = Math.max(stats[0].selectionRate, stats[1].selectionRate) > 0
			? Math.min(stats[0].selectionRate, stats[1].selectionRate) /
				Math.max(stats[0].selectionRate, stats[1].selectionRate) : 1;
		var tprDiff = Math.abs(stats[0].tpr - stats[1].tpr);
		var fprDiff = Math.abs(stats[0].fpr - stats[1].fpr);
		return {
			groups: stats,
			demographicParityDifference: dpDiff,
			disparateImpactRatio: ratio,
			fourFifthsPass: ratio >= 0.8,
			equalOpportunityDifference: tprDiff,
			equalizedOddsGap: Math.max(tprDiff, fprDiff),
		};
	}
	/** Laplace noise, seeded xorshift state object {state: BigInt}. */
	function laplaceNoise(scale, rng) {
		var u = rng.f64() - 0.5;
		return -scale * Math.sign(u) * Math.log(1 - 2 * Math.abs(u));
	}
	function dpNoise(value, epsilon, sensitivity, seed, count) {
		if (!(epsilon > 0) || !(sensitivity >= 0)) return null;
		var scale = sensitivity / epsilon;
		var rng = new Rng(seed == null ? 42 : seed);
		var samples = Array.from({ length: count || 1 }, function () {
			var noise = laplaceNoise(scale, rng);
			return { value: value + noise, noise: noise };
		});
		return { scale: scale, samples: samples };
	}

	/** Prefix dispatcher mirroring pseudo_sweep_nlp.rs answer().
	 * Payload conventions: "prefix: payload"; multi-part payloads split
	 * on "|||". Returns {text, confidence, mechanism} or null (decline). */
	function nlpAnswer(query) {
		var q = String(query || '');
		if (q.length > 262144) return null;
		var colon = q.indexOf(':');
		if (colon === -1) return null;
		var prefix = q.slice(0, colon).trim().toLowerCase();
		var payload = q.slice(colon + 1).trim();
		var parts = payload.split('|||').map(function (p) { return p.trim(); });
		function done(result) {
			if (!result) return null;
			result.confidence = Math.min(result.confidence, 0.99);
			return result;
		}
		switch (prefix) {
			case 'stem': {
				var stems = wordTokens(payload).map(function (w) {
					return w + ' -> ' + porterStem(w);
				});
				return stems.length ? done(ans(stems.join('\n'), 0.95, 'porter-stemmer')) : null;
			}
			case 'syllables': {
				var syl = wordTokens(payload).map(function (w) {
					return w + ': ' + countSyllables(w);
				});
				return syl.length ? done(ans(syl.join('\n'), 0.9, 'syllable-counter')) : null;
			}
			case 'readability': {
				var r = readability(payload);
				if (!r) return null;
				return done(ans(
					'words: ' + r.words + ', sentences: ' + r.sentences +
					', syllables: ' + r.syllables +
					'\nFlesch reading ease: ' + r.fleschReadingEase.toFixed(1) +
					'\nFlesch-Kincaid grade: ' + r.fleschKincaidGrade.toFixed(1) +
					'\nGunning Fog: ' + r.gunningFog.toFixed(1) +
					'\nSMOG: ' + r.smog.toFixed(1) +
					'\nARI: ' + r.automatedReadabilityIndex.toFixed(1) +
					'\nColeman-Liau: ' + r.colemanLiau.toFixed(1), 0.95, 'readability'));
			}
			case 'pos': {
				var tagged = posTag(payload);
				return tagged.length ? done(ans(
					tagged.map(function (t) { return t.word + '/' + t.tag; }).join(' '),
					0.78, 'pos-tagger-heuristic')) : null;
			}
			case 'ner': {
				var ents = extractEntities(payload);
				return done(ans(ents.length
					? ents.map(function (e) { return e.text + ' (' + e.type + ')'; }).join('\n')
					: 'No entities found by gazetteer/rule NER.', 0.72, 'ner-heuristic'));
			}
			case 'chunk': {
				var ch = chunkText(payload);
				if (!ch.chunks.length) return null;
				return done(ans(ch.chunks.map(function (c) {
					return c.kind + ' [' + c.words.join(' ') + '] head=' + c.head;
				}).join('\n') + (ch.relations.length
					? '\nrelations: ' + ch.relations.join('; ') : ''), 0.66, 'chunker-heuristic'));
			}
			case 'nli': {
				if (parts.length < 2) return null;
				var n = nli(parts[0], parts[1]);
				return done(ans(n.label + ' (' + n.score.toFixed(2) + ')\n' +
					n.reasons.join('\n') + '\n(heuristic NLI, not a trained model)',
					n.score * 0.85, 'nli-heuristic'));
			}
			case 'stance': {
				if (parts.length < 2) return null;
				return done(stance(parts[0], parts[1]));
			}
			case 'claim': return done(claimDetection(payload));
			case 'emotion': return done(emotion(payload));
			case 'rhyme': return done(rhyme(payload));
			case 'meter': return done(meter(payload));
			case 'synonym': return done(thesaurus(payload, 0));
			case 'antonym': return done(thesaurus(payload, 1));
			case 'hypernym': return done(thesaurus(payload, 2));
			case 'thesaurus': return done(thesaurus(payload, 3));
			case 'translate-es': return done(translate(payload, 0));
			case 'translate-fr': return done(translate(payload, 1));
			case 'translate-de': return done(translate(payload, 2));
			case 'cloze': {
				if (parts.length < 2) return null;
				return done(cloze(parts[0], parts[1].split(',')));
			}
			case 'cyclomatic': {
				var cc = cyclomaticComplexity(payload);
				var band = cc.total <= 10 ? 'simple' : cc.total <= 20
					? 'moderate complexity' : cc.total <= 50 ? 'complex' : 'very complex';
				return done(ans('cyclomatic complexity: ' + cc.total + ' (' + band + ')' +
					'\ndecision points: ' + (Object.keys(cc.counts).map(function (k) {
						return k + '×' + cc.counts[k];
					}).join(', ') || '(none)') +
					'\n(1 + decision points; strings/comments excluded)',
					0.9, 'cyclomatic-complexity'));
			}
			case 'clone-hash': {
				if (parts.length >= 2) {
					var sim = cloneSimilarity(parts[0], parts[1]);
					return done(ans('normalized-token clone similarity: ' + sim.toFixed(3) +
						(sim > 0.8 ? ' (likely clone)' : sim > 0.5 ? ' (similar structure)' : ' (distinct)'),
						0.85, 'clone-hash'));
				}
				var ch2 = cloneHash(payload);
				return done(ans('clone hash: ' + ch2.hash + ' (' + ch2.tokens.length +
					' normalized tokens)', 0.9, 'clone-hash'));
			}
			case 'dead-code': {
				var findings = deadCode(payload);
				return done(ans(findings.length ? findings.join('\n')
					: 'No dead code detected by these heuristics (unreachable-after-exit, unused locals/functions, constant-false branches).',
					0.74, 'dead-code-heuristic'));
			}
			case 'big-o': {
				var bo = bigO(payload);
				return done(ans('estimated time complexity: ' + bo.estimate + '\n' +
					bo.notes.join('\n') +
					'\n(loop-nesting/recursion heuristic; hidden library costs and input-size definitions can change this)',
					0.72, 'big-o-loop-estimator'));
			}
			case 'api-diff': {
				if (parts.length < 2) return null;
				var diff = apiDiff(parts[0], parts[1]);
				return done(ans('added: ' + (diff.added.join(', ') || '(none)') +
					'\nremoved: ' + (diff.removed.join(', ') || '(none)') +
					'\nchanged: ' + (diff.changed.map(function (c) {
						return c.name + '(' + c.from.join(', ') + ') -> (' + c.to.join(', ') + ')';
					}).join('; ') || '(none)') +
					'\nbreaking: ' + (diff.breaking ? 'yes' : 'no'), 0.9, 'api-diff'));
			}
			case 'semver': {
				var vs = payload.split(/\s+/).map(parseSemver);
				if (vs.length < 2 || vs.some(function (v) { return !v; })) return null;
				var cmp = semverCmp(vs[0], vs[1]);
				var rel = cmp < 0 ? payload.split(/\s+/)[0] + ' < ' + payload.split(/\s+/)[1]
					: cmp > 0 ? payload.split(/\s+/)[0] + ' > ' + payload.split(/\s+/)[1]
					: 'equal precedence';
				var bump = vs[0].major !== vs[1].major ? 'major'
					: vs[0].minor !== vs[1].minor ? 'minor'
					: vs[0].patch !== vs[1].patch ? 'patch' : 'prerelease/none';
				return done(ans(rel + '\nbump kind: ' + bump, 0.97, 'semver'));
			}
			case 'license-scan': {
				var licenses = licenseScan(payload);
				return done(ans(licenses.length
					? licenses.map(function (l) { return l.license + ' — ' + l.note; }).join('\n')
					: 'No known license markers found.', 0.88, 'license-scan'));
			}
			case 'secret-scan': {
				var secrets = secretScan(payload);
				return done(ans(secrets.length
					? secrets.map(function (s) { return s.kind + ': ' + s.masked; }).join('\n') +
						'\nRotate anything real that was pasted here.'
					: 'No secret patterns matched.', 0.9, 'secret-scan'));
			}
			case 'sql-explain':
				return done(ans(sqlExplain(payload).join('\n'), 0.85, 'sql-explain'));
			case 'regex-explain':
				return done(ans(regexExplain(payload).join('\n'), 0.88, 'regex-explain'));
			case 'jsonpath': {
				if (parts.length < 2) return null;
				var values = jsonpathEval(parts[0], parts.slice(1).join('|||'));
				if (!values) return null;
				return done(ans(values.length
					? values.map(function (v) { return JSON.stringify(v); }).join('\n')
					: '(no matches)', 0.95, 'jsonpath'));
			}
			case 'csv-profile': {
				var profile = csvProfile(payload.replace(/\\n/g, '\n'));
				if (!profile) return null;
				return done(ans(profile.rows + ' rows\n' + profile.columns.map(function (c) {
					return c.name + ': ' + c.type + ', missing ' + c.missing +
						', distinct ' + c.distinct + (c.type === 'numeric'
							? ', min ' + fmtNum(c.min) + ', max ' + fmtNum(c.max) +
								', mean ' + fmtNum(c.mean) : '');
				}).join('\n'), 0.92, 'csv-profile'));
			}
			case 'image-histogram': case 'dominant-color': {
				var pixels = (payload.match(/#[0-9a-f]{6}/gi) || []).map(parseHexColor);
				var stats = pixelStats(pixels);
				if (!stats) return null;
				if (prefix === 'dominant-color') {
					return done(ans(stats.dominantColors.map(function (d) {
						return d.name + ': ' + (d.fraction * 100).toFixed(0) + '%';
					}).join('\n'), 0.9, 'dominant-color'));
				}
				return done(ans('mean RGB: ' + stats.meanRgb.map(function (v) {
					return v.toFixed(0);
				}).join(', ') + '\nmean luminance: ' + stats.meanLuminance.toFixed(1) +
					'\nluminance histogram (8 bins): ' + stats.histogram.map(function (v) {
						return (v * 100).toFixed(0) + '%';
					}).join(' '), 0.9, 'image-histogram'));
			}
			case 'phash': {
				var gray = parseNumberList(payload);
				var hash = averageHash(gray);
				if (hash === null) return null;
				return done(ans('average hash: ' + hash.toString(16).padStart(16, '0'),
					0.95, 'average-hash'));
			}
			case 'pitch': {
				var pitchParts = payload.split(/\s+/);
				var rate = parseFloat(pitchParts[0]);
				var samples = parseNumberList(pitchParts.slice(1).join(' '));
				var est = estimatePitch(samples, rate);
				if (!est) return null;
				var note = noteName(est.frequency);
				return done(ans(est.frequency.toFixed(1) + ' Hz (' + note.note +
					(note.cents ? ', ' + (note.cents > 0 ? '+' : '') + note.cents + ' cents' : '') +
					', autocorrelation confidence ' + est.confidence.toFixed(2) + ')',
					0.85, 'pitch-autocorrelation'));
			}
			case 'vad': {
				var vadParts = payload.split(/\s+/);
				var vad = voiceActivity(parseNumberList(vadParts.slice(1).join(' ')),
					parseFloat(vadParts[0]));
				return done(ans('speech segments: ' + (vad.segments.map(function (s) {
					return s.startSec.toFixed(2) + 's-' + s.endSec.toFixed(2) + 's';
				}).join(', ') || '(none)') + '\nspeech fraction: ' +
					(vad.speechFraction * 100).toFixed(0) + '%', 0.82, 'vad-energy'));
			}
			case 'tempo': {
				var t = tempo(parseNumberList(payload));
				if (!t) return null;
				return done(ans(t.bpm.toFixed(1) + ' BPM (median onset interval ' +
					t.medianInterval.toFixed(3) + 's)', 0.85, 'tempo-onsets'));
			}
			case 'palette': {
				var colors = payload.match(/#[0-9a-f]{6}/gi) || [];
				var relation = paletteRelation(colors);
				if (!relation) return null;
				return done(ans(colors.join(', ') + ': ' + relation +
					' palette (hue-geometry heuristic)', 0.85, 'palette-relation'));
			}
			case 'harmony': {
				var h = harmony((payload.match(/#[0-9a-f]{6}/i) || [])[0]);
				if (!h) return null;
				return done(ans('base: ' + h.base +
					'\ncomplementary: ' + h.complementary.join(' + ') +
					'\nanalogous: ' + h.analogous.join(', ') +
					'\ntriadic: ' + h.triadic.join(', ') +
					'\nsplit-complementary: ' + h.splitComplementary.join(', '),
					0.92, 'palette-harmony'));
			}
			case 'react-plan':
				return done(reactPlan(parts[0], parts[1]
					? parts[1].split(',').map(function (s) { return s.trim(); }) : []));
			case 'tot-plan': return done(totPlan(payload));
			case 'debate-plan': return done(debatePlan(payload));
			case 'pii-redact': {
				var redacted = redactPii(payload);
				var summary = Object.keys(redacted.counts).length
					? Object.keys(redacted.counts).map(function (k) {
						return k + '×' + redacted.counts[k];
					}).join(', ')
					: 'nothing redacted (no email/phone/SSN/card/IP patterns matched)';
				return done(ans(redacted.text + '\nredacted: ' + summary, 0.93, 'pii-redaction'));
			}
			case 'fairness': {
				// payload: "a tp=.. fp=.. tn=.. fn=.. ||| b tp=.. ..."
				var groups = parts.map(function (part) {
					var kv = {};
					part.split(/\s+/).forEach(function (tok) {
						var eq = tok.indexOf('=');
						if (eq !== -1) kv[tok.slice(0, eq)] = parseFloat(tok.slice(eq + 1));
						else if (!kv.name) kv.name = tok;
					});
					return { name: kv.name || '?', tp: kv.tp || 0, fp: kv.fp || 0,
						tn: kv.tn || 0, fn: kv.fn || 0 };
				});
				var fm = fairnessMetrics(groups);
				if (!fm) return null;
				return done(ans(
					'demographic parity difference: ' + fm.demographicParityDifference.toFixed(3) +
					' (ratio ' + fm.disparateImpactRatio.toFixed(3) +
					'; four-fifths rule needs ratio ≥ 0.80 — ' +
					(fm.fourFifthsPass ? 'pass' : 'fail') + ')' +
					'\nequal opportunity difference (|ΔTPR|): ' + fm.equalOpportunityDifference.toFixed(3) +
					'\nequalized odds gap (max of |ΔTPR|, |ΔFPR|): ' + fm.equalizedOddsGap.toFixed(3),
					0.95, 'fairness-metrics'));
			}
			case 'dp-noise': {
				var kv2 = {};
				payload.split(/\s+/).forEach(function (tok) {
					var eq = tok.indexOf('=');
					if (eq !== -1) kv2[tok.slice(0, eq)] = parseFloat(tok.slice(eq + 1));
				});
				var dp = dpNoise(kv2.value || 0, kv2.epsilon || kv2.eps,
					kv2.sensitivity != null ? kv2.sensitivity : kv2.delta,
					kv2.seed, kv2.count || kv2.n);
				if (!dp) return null;
				return done(ans(dp.samples.map(function (s) {
					return s.value.toFixed(4) + ' (noise ' +
						(s.noise >= 0 ? '+' : '') + s.noise.toFixed(4) + ')';
				}).join('\n') + '\nLaplace scale ' + dp.scale.toFixed(4) +
					' (seeded; same seed reproduces)', 0.95, 'laplace-dp-noise'));
			}
			case 'sweep-help':
				return done(ans('NLP sweep prefixes: stem, syllables, readability, pos, ner, ' +
					'chunk, nli (premise ||| hypothesis), stance (target ||| text), claim, ' +
					'emotion, rhyme, meter, synonym/antonym/hypernym/thesaurus, ' +
					'translate-es/fr/de, cloze (passage ||| options), cyclomatic, ' +
					'clone-hash, dead-code, big-o, api-diff, semver, license-scan, ' +
					'secret-scan, sql-explain, regex-explain, jsonpath (path ||| json), ' +
					'csv-profile, image-histogram/dominant-color (#hex pixels), phash ' +
					'(64 gray values), pitch/vad (rate samples...), tempo (onsets), ' +
					'palette, harmony, react-plan/tot-plan/debate-plan, pii-redact, ' +
					'fairness, dp-noise. Heuristics are labelled as such.',
					0.95, 'sweep-help'));
			default:
				return null;
		}
	}
	function parseNumberList(payload) {
		return String(payload).split(/[\s,;]+/).filter(Boolean)
			.map(Number).filter(isFinite);
	}
	/** pseudo_more_ml.rs answer() prefixes. */
	function moreMlAnswer(query) {
		var q = String(query || '');
		var colon = q.indexOf(':');
		if (colon === -1) return null;
		var prefix = q.slice(0, colon).trim().toLowerCase();
		var payload = q.slice(colon + 1).trim();
		switch (prefix) {
			case 'anomalies': return anomalies(parseNumberList(payload));
			case 'forecast': return forecast(parseNumberList(payload));
			case 'recommend': return recommend(payload);
			case 'language': return identifyLanguage(payload);
			case 'lda': {
				var docs = payload.split('|||').map(function (d) { return d.trim(); });
				var kMatch = docs[0].match(/^k\s*=\s*(\d+)$/);
				if (kMatch) return ldaTopics(docs.slice(1), +kMatch[1]);
				return ldaTopics(docs, 2);
			}
			case 'kmeans': {
				var km = payload.match(/^k\s*=\s*(\d+)\s+(.*)$/);
				if (km) return kmeansAnswer(parseNumberList(km[2]), +km[1]);
				return kmeansAnswer(parseNumberList(payload), 2);
			}
			case 'pca': {
				var rows = payload.split(';').map(parseNumberList)
					.filter(function (r) { return r.length; });
				return pca(rows);
			}
			case 'ppm': return ppmPredict(payload);
			default: return null;
		}
	}

	/* -------------------------------------------------- pseudo_tools.rs
	 * Client parts only: routing, slot filling, validation, execution
	 * POLICY over a caller-supplied executor, extractive summarization
	 * of supplied results, credibility scoring. No network fetch here;
	 * the host owns running tools / fetching pages. */
	var TOOL_STOP = ['the', 'a', 'an', 'is', 'are', 'was', 'were', 'of', 'to', 'in',
		'on', 'for', 'and', 'or', 'it', 'its', 'this', 'that', 'with', 'as', 'at',
		'by', 'from', 'be', 'has', 'have', 'had', 'will', 'would', 'can', 'could',
		'should', 'may', 'might', 'do', 'does', 'did'];
	function toolTokens(s) {
		return String(s || '').toLowerCase().split(/[^a-z0-9\u00C0-\uFFFF]+/).filter(Boolean);
	}
	function toolContentTokens(s) {
		return toolTokens(s).filter(function (t) {
			return TOOL_STOP.indexOf(t) === -1 && t.length > 2;
		});
	}
	function toolStem(w) {
		w = String(w).toLowerCase();
		return w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
	}
	function jaccard(a, b) {
		if (!a.size || !b.size) return 0;
		var inter = 0;
		a.forEach(function (x) { if (b.has(x)) inter++; });
		return inter / (a.size + b.size - inter);
	}
	var PARAM_KIND_NAMES = {
		string: 'string', integer: 'integer', number: 'number', boolean: 'boolean',
		date: 'date', url: 'url', email: 'email', path: 'path', enum: 'enum',
	};
	function paramSpec(name, kind, required, opts) {
		opts = opts || {};
		return {
			name: name, kind: kind, required: !!required,
			choices: opts.choices || [],
			prompt: opts.prompt || ('What is the ' + name + '?'),
		};
	}
	function toolSpec(name, description, intents, opts) {
		opts = opts || {};
		return {
			name: name, description: description, intents: intents || [],
			params: opts.params || [],
			fallback: opts.fallback || null,
			idempotent: opts.idempotent !== false,
		};
	}
	function specParam(spec, name) {
		return spec.params.filter(function (p) { return p.name === name; })[0] || null;
	}
	function callArg(call, name) {
		var pair = call.args.filter(function (a) { return a[0] === name; })[0];
		return pair ? pair[1] : null;
	}
	function setCallArg(call, name, value) {
		var pair = call.args.filter(function (a) { return a[0] === name; })[0];
		if (pair) pair[1] = value;
		else call.args.push([name, value]);
	}
	function validDate(s) {
		var m = String(s).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
		if (!m) return false;
		var y = +m[1], mo = +m[2], d = +m[3];
		if (mo < 1 || mo > 12 || d === 0) return false;
		var leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
		var days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
		return d <= days;
	}
	function validUrl(s) {
		s = String(s).trim();
		if (!s.startsWith('http://') && !s.startsWith('https://')) return false;
		var rest = s.split('://')[1] || '';
		return rest.indexOf('.') !== -1 && !/\s/.test(rest);
	}
	function validEmail(s) {
		s = String(s).trim();
		var parts = s.split('@');
		return parts.length === 2 && parts[0].length > 0 &&
			parts[1].indexOf('.') !== -1 && !/\s/.test(s);
	}
	/** Path-qualified validation errors, e.g. "count: expected integer". */
	function validateToolCall(spec, call) {
		var errs = [];
		spec.params.forEach(function (p) {
			var v = callArg(call, p.name);
			if (v === null) {
				if (p.required) errs.push(p.name + ': required');
				return;
			}
			var t = String(v).trim();
			var ok;
			switch (p.kind) {
				case 'string': case 'path': ok = t.length > 0; break;
				case 'integer': ok = /^[+-]?\d+$/.test(t); break;
				case 'number': ok = t !== '' && isFinite(Number(t)); break;
				case 'boolean': ok = ['true', 'false', 'yes', 'no'].indexOf(t.toLowerCase()) !== -1; break;
				case 'date': ok = validDate(t); break;
				case 'url': ok = validUrl(t); break;
				case 'email': ok = validEmail(t); break;
				case 'enum': ok = p.choices.some(function (c) {
					return c.toLowerCase() === t.toLowerCase();
				}); break;
				default: ok = true;
			}
			if (!ok) {
				errs.push(p.name + ': expected ' + PARAM_KIND_NAMES[p.kind] +
					", got '" + v + "'");
			}
		});
		call.args.forEach(function (pair) {
			if (!specParam(spec, pair[0])) errs.push(pair[0] + ': unknown argument');
		});
		return errs;
	}
	function extractKv(q) {
		var out = [], i = 0, s = String(q);
		while (i < s.length) {
			if (/[A-Za-z_]/.test(s[i])) {
				var start = i;
				while (i < s.length && /[A-Za-z0-9_]/.test(s[i])) i++;
				var key = s.slice(start, i).toLowerCase();
				if (i < s.length && s[i] === '=' && key.length < 32) {
					i++;
					var value;
					if (i < s.length && (s[i] === '"' || s[i] === "'")) {
						var quote = s[i++];
						var vs = i;
						while (i < s.length && s[i] !== quote) i++;
						value = s.slice(vs, i);
						i++;
					} else {
						var vs2 = i;
						while (i < s.length && !/\s/.test(s[i]) &&
							s[i] !== ',' && s[i] !== ';') i++;
						value = s.slice(vs2, i);
					}
					if (value) out.push([key, value]);
					continue;
				}
			} else i++;
		}
		return out;
	}
	function firstQuoted(q) {
		var m = String(q).match(/"([^"]*)"/);
		return m ? m[1] : null;
	}
	function findInWords(q, pred, trimRe) {
		var words = String(q).split(/\s+/).map(function (w) {
			return w.replace(trimRe, '');
		});
		var hit = words.filter(pred)[0];
		return hit === undefined ? null : hit;
	}
	function afterPhrase(lower, orig, phrases) {
		for (var i = 0; i < phrases.length; i++) {
			var pos = lower.indexOf(phrases[i]);
			if (pos !== -1) {
				var rest = orig.slice(pos + phrases[i].length).trim()
					.replace(/^[:\s]+/, '').replace(/[?.]+$/, '');
				rest = rest.split(' and then ')[0].split(' then ')[0].trim();
				if (rest) return rest;
			}
		}
		return null;
	}
	/** Fill a call's args from natural language + explicit key=value.
	 * Returns [[name, value], ...] in spec order of discovery. */
	function extractArgs(spec, query) {
		var lower = String(query).toLowerCase();
		var args = [];
		function set(k, v) {
			if (specParam(spec, k) && !args.some(function (a) { return a[0] === k; })) {
				args.push([k, v]);
			}
		}
		extractKv(query).forEach(function (pair) { set(pair[0], pair[1]); });
		spec.params.forEach(function (p) {
			if (args.some(function (a) { return a[0] === p.name; })) return;
			var v = null;
			switch (p.kind) {
				case 'url':
					v = findInWords(query, validUrl, /^[()<>,\;]+|[()<>,\;]+$/g); break;
				case 'email':
					v = findInWords(query, validEmail, /^[()<>,\;]+|[()<>,\;]+$/g); break;
				case 'date':
					v = findInWords(query, validDate, /^[^A-Za-z0-9-]+|[^A-Za-z0-9-]+$/g); break;
				case 'integer': case 'number':
					v = findInWords(query, function (w) {
						return w !== '' && isFinite(Number(w));
					}, /^[,;?!]+|[,;?!]+$/g); break;
				case 'path':
					v = findInWords(query, function (w) {
						return (w.indexOf('/') !== -1 || w.indexOf('\\') !== -1) &&
							!validUrl(w) && w.length > 2;
					}, /^["',;]+|["',;]+$/g); break;
				case 'boolean':
					if (lower.indexOf(' yes') !== -1 || lower.endsWith('yes')) v = 'true';
					else if (lower.indexOf(' no ') !== -1 || lower.endsWith(' no')) v = 'false';
					break;
				case 'enum': {
					var words = lower.split(/[^a-z0-9]+/);
					var choice = p.choices.filter(function (c) {
						return words.indexOf(c.toLowerCase()) !== -1;
					})[0];
					v = choice || null;
					break;
				}
				default: { // string
					if (['query', 'q', 'search'].indexOf(p.name) !== -1) {
						v = afterPhrase(lower, query, ['search for', 'search', 'look up',
							'lookup', 'find', 'google', 'query:']);
					} else if (['location', 'city', 'place'].indexOf(p.name) !== -1) {
						var loc = afterPhrase(lower, query,
							['weather in', 'forecast for', ' in ']);
						v = loc ? loc.split(/\s+/).slice(0, 3).join(' ') : null;
					} else if (['expression', 'expr'].indexOf(p.name) !== -1) {
						v = afterPhrase(lower, query,
							['calculate', 'compute', 'what is', 'evaluate']);
					} else if (['text', 'message', 'content'].indexOf(p.name) !== -1) {
						v = firstQuoted(query) || afterPhrase(lower, query,
							['summarize:', 'summarise:', 'text:']);
					} else {
						v = firstQuoted(query);
					}
				}
			}
			if (v !== null && v !== undefined && v !== '') set(p.name, v);
		});
		return args;
	}
	function builtinToolSpecs() {
		return [
			toolSpec('web_search', 'Search the web for current information',
				['search', 'look up', 'lookup', 'google', 'find online', 'latest',
					'news about', 'what happened'], {
					params: [paramSpec('query', 'string', true,
						{ prompt: 'What should I search for?' }),
						paramSpec('count', 'integer', false)],
					fallback: 'bm25_search',
				}),
			toolSpec('bm25_search', 'Search local registered documents (offline fallback)',
				['search documents', 'search docs', 'local search'], {
					params: [paramSpec('query', 'string', true)],
				}),
			toolSpec('fetch_url', 'Fetch a web page by URL',
				['fetch', 'open url', 'download page', 'get page', 'visit'], {
					params: [paramSpec('url', 'url', true,
						{ prompt: 'Which URL should I fetch?' })],
					fallback: 'web_search',
				}),
			toolSpec('summarize_results',
				'Extractive summary of search results with citations',
				['summarize', 'summarise', 'summary of', 'tldr', 'tl;dr'], {
					params: [paramSpec('query', 'string', false),
						paramSpec('text', 'string', false)],
				}),
			toolSpec('calculate', 'Exact arithmetic',
				['calculate', 'compute', 'evaluate', 'how much is'], {
					params: [paramSpec('expression', 'string', true,
						{ prompt: 'What expression should I calculate?' })],
				}),
			toolSpec('weather', 'Weather forecast for a place',
				['weather', 'forecast', 'temperature in', 'will it rain'], {
					params: [paramSpec('location', 'string', true,
						{ prompt: 'Weather for which place?' }),
						paramSpec('date', 'date', false)],
				}),
			toolSpec('send_email', 'Send an email (sandbox-gated)',
				['send email', 'email to', 'mail to'], {
					params: [paramSpec('to', 'email', true,
						{ prompt: 'Send to which email address?' }),
						paramSpec('subject', 'string', true, { prompt: 'What subject?' }),
						paramSpec('text', 'string', true,
							{ prompt: 'What should the message say?' })],
					idempotent: false,
				}),
			toolSpec('read_file', 'Read a local file',
				['read file', 'open file', 'cat ', 'show file'], {
					params: [paramSpec('path', 'path', true,
						{ prompt: 'Which file path?' })],
				}),
		];
	}
	function ToolRouter() {
		this.tools = [];
		this.stats = {}; // name -> {success, failure}
		this.minScore = 0.35;
	}
	ToolRouter.withBuiltins = function () {
		var r = new ToolRouter();
		builtinToolSpecs().forEach(function (s) { r.register(s); });
		return r;
	};
	ToolRouter.prototype.register = function (spec) {
		/* Rust register replaces an existing same-name spec. */
		this.tools = this.tools.filter(function (t) {
			return t.name !== spec.name;
		});
		this.tools.push(spec);
	};
	ToolRouter.prototype.spec = function (name) {
		return this.tools.filter(function (t) { return t.name === name; })[0] || null;
	};
	ToolRouter.intentScore = function (spec, query) {
		var lower = ' ' + String(query).toLowerCase() + ' ';
		var qtoks = new Set(toolContentTokens(query));
		var score = 0;
		spec.intents.forEach(function (intent) {
			var il = intent.toLowerCase();
			if (il.indexOf(' ') !== -1) {
				if (lower.indexOf(il) !== -1) score = Math.max(score, 0.9);
			} else if (qtoks.has(il) || lower.indexOf(' ' + il) !== -1) {
				score = Math.max(score, 0.75);
			}
		});
		var dtoks = new Set(toolContentTokens(spec.description));
		if (dtoks.size) {
			var inter = 0;
			qtoks.forEach(function (t) { if (dtoks.has(t)) inter++; });
			score = Math.max(score, inter / dtoks.size * 0.6);
		}
		if (lower.indexOf(spec.name.replace(/_/g, ' ')) !== -1 ||
			lower.indexOf(spec.name) !== -1) {
			score = Math.max(score, 0.95);
		}
		var toolPart = spec.name.split('__').pop();
		var nameWords = toolPart.split(/[_-]/).filter(function (w) { return w.length > 2; })
			.map(toolStem);
		if (nameWords.length) {
			var qstems = new Set(Array.from(qtoks).map(toolStem));
			var hit = nameWords.filter(function (w) { return qstems.has(w); }).length;
			if (hit > 0) score = Math.max(score, 0.5 + 0.2 * hit / nameWords.length);
		}
		return score;
	};
	ToolRouter.prototype.reliability = function (name) {
		var st = this.stats[name] || { success: 0, failure: 0 };
		return (st.success + 1) / (st.success + st.failure + 2);
	};
	ToolRouter.prototype.adaptiveScore = function (spec, query) {
		var intent = ToolRouter.intentScore(spec, query);
		if (intent <= 0) return 0;
		var st = this.stats[spec.name] || { success: 0, failure: 0 };
		var total = Object.keys(this.stats).reduce(function (s, k) {
			return s + this.stats[k].success + this.stats[k].failure;
		}.bind(this), 0);
		var explore = total > 0
			? 0.05 * Math.min(Math.sqrt(Math.log(total + 2) /
				(st.success + st.failure + 1)), 1)
			: 0;
		return intent * (0.5 + 0.5 * this.reliability(spec.name)) + explore;
	};
	/** Ranked [{name, score}], best first; required-slot fill is evidence. */
	ToolRouter.prototype.rank = function (query) {
		var self = this;
		return this.tools.map(function (t) {
			var s = self.adaptiveScore(t, query);
			if (s > 0) {
				var required = t.params.filter(function (p) { return p.required; });
				if (required.length) {
					var args = extractArgs(t, query);
					var filled = required.filter(function (p) {
						return args.some(function (a) { return a[0] === p.name; });
					}).length;
					s += 0.2 * filled / required.length;
				}
			}
			return { name: t.name, score: s };
		}).filter(function (r) { return r.score > 0; })
			.sort(function (a, b) {
				return b.score - a.score || (a.name < b.name ? -1 : 1);
			});
	};
	ToolRouter.prototype.planOne = function (query) {
		var ranked = this.rank(query);
		if (!ranked.length) {
			return { steps: [], missing: [], confidence: 0, reason: 'no tool intent matched' };
		}
		var top = ranked[0];
		if (top.score < this.minScore) {
			return {
				steps: [], missing: [], confidence: top.score,
				reason: 'best tool ' + top.name + ' score ' + top.score.toFixed(2) + ' below bar',
			};
		}
		var spec = this.spec(top.name);
		var call = {
			tool: top.name, args: extractArgs(spec, query),
			confidence: Math.min(top.score, 1),
			reason: 'intent->' + top.name + ' adaptive ' + top.score.toFixed(2) +
				' reliability ' + this.reliability(top.name).toFixed(2),
		};
		var missing = spec.params.filter(function (p) {
			return p.required && callArg(call, p.name) === null;
		}).map(function (p) { return p.name; });
		return {
			steps: [call], missing: missing,
			confidence: Math.min(top.score, 1), reason: 'single tool ' + top.name,
		};
	};
	ToolRouter.prototype.plan = function (query) {
		var lower = String(query).toLowerCase();
		var wantsSummary = ['summarize', 'summarise', 'summary', 'tldr']
			.some(function (w) { return lower.indexOf(w) !== -1; });
		var wantsSearch = ['search', 'look up', 'lookup', 'find online', 'latest', 'news']
			.some(function (w) { return lower.indexOf(w) !== -1; });
		if (wantsSearch && wantsSummary) {
			var q = afterPhrase(lower, query,
				['search for', 'search', 'look up', 'lookup', 'find']);
			if (q) {
				q = q.replace('and summarize', '').replace('and summarise', '').trim();
			}
			if (q) {
				return {
					steps: [
						{ tool: 'web_search', args: [['query', q]], confidence: 0.9, reason: 'chain: search' },
						{ tool: 'summarize_results', args: [['query', q], ['text', '$prev']],
							confidence: 0.9, reason: 'chain: summarize $prev' },
					],
					missing: [], confidence: 0.9,
					reason: 'implicit search->summarize chain',
				};
			}
		}
		var segments = String(query).split(' and then ')
			.flatMap(function (s) { return s.split('; then '); })
			.flatMap(function (s) { return s.split(' then '); })
			.map(function (s) { return s.trim(); }).filter(Boolean);
		if (segments.length > 1) {
			var steps = [], conf = 1;
			for (var i = 0; i < segments.length; i++) {
				var p = this.planOne(segments[i]);
				if (!p.steps.length || p.missing.length) {
					return {
						steps: [], missing: p.missing, confidence: p.confidence,
						reason: 'chain segment declined: ' + segments[i],
					};
				}
				conf = Math.min(conf, p.confidence);
				steps.push.apply(steps, p.steps);
			}
			for (var j = 1; j < steps.length; j++) {
				var spec = this.spec(steps[j].tool);
				if (spec && specParam(spec, 'text') && callArg(steps[j], 'text') === null) {
					setCallArg(steps[j], 'text', '$prev');
				}
			}
			return { steps: steps, missing: [], confidence: conf, reason: 'explicit then-chain' };
		}
		return this.planOne(query);
	};
	ToolRouter.prototype.record = function (tool, success) {
		var st = this.stats[tool] || (this.stats[tool] = { success: 0, failure: 0 });
		if (success) st.success++; else st.failure++;
	};
	ToolRouter.prototype.statsToText = function () {
		var self = this;
		return Object.keys(this.stats).sort().map(function (k) {
			return k + ' ' + self.stats[k].success + ' ' + self.stats[k].failure;
		}).join('\n');
	};
	ToolRouter.prototype.statsFromText = function (text) {
		var self = this;
		String(text).split('\n').forEach(function (line) {
			var p = line.trim().split(/\s+/);
			if (p.length === 3 && isFinite(+p[1]) && isFinite(+p[2])) {
				self.stats[p[0]] = { success: +p[1], failure: +p[2] };
			}
		});
	};
	/** Stateful pending-call slot filling (one conversation).
	 * Replies: {type:'ask'|'ready'|'invalid'|'declined', ...}. */
	function ToolSession() { this.pending = null; this.missing = []; }
	ToolSession.prototype.start = function (router, query) {
		var plan = router.plan(query);
		if (!plan.steps.length) return { type: 'declined', reason: plan.reason };
		this.pending = plan.steps[0];
		this.missing = plan.missing.slice();
		return this.next(router);
	};
	ToolSession.prototype.next = function (router) {
		var call = this.pending;
		if (this.missing.length) {
			var spec = router.spec(call.tool);
			var param = spec && specParam(spec, this.missing[0]);
			return { type: 'ask', slot: this.missing[0],
				prompt: param ? param.prompt : 'What is the ' + this.missing[0] + '?' };
		}
		this.pending = null;
		return { type: 'ready', call: call };
	};
	ToolSession.prototype.fill = function (router, answer) {
		if (!this.pending) return { type: 'declined', reason: 'no pending tool call' };
		if (!this.missing.length) return this.next(router);
		var call = JSON.parse(JSON.stringify(this.pending));
		var slot = this.missing[0];
		var kv = extractKv(answer).filter(function (pair) {
			return this.missing.indexOf(pair[0]) !== -1;
		}.bind(this))[0];
		var name = kv ? kv[0] : slot;
		var value = kv ? kv[1] : String(answer).trim();
		if (!value || value.toLowerCase() === 'cancel') {
			this.pending = null; this.missing = [];
			return { type: 'declined', reason: 'cancelled' };
		}
		setCallArg(call, name, value);
		var spec = router.spec(call.tool);
		if (spec) {
			var errs = validateToolCall(spec, call).filter(function (e) {
				return e.startsWith(name + ':');
			});
			if (errs.length) return { type: 'invalid', error: errs.join('; ') };
		}
		this.pending = call;
		this.missing = this.missing.filter(function (m) { return m !== name; });
		return this.next(router);
	};
	function isTransientError(err) {
		var e = String(err).toLowerCase();
		return ['timeout', 'timed out', '429', '503', 'temporary', 'temporarily',
			'connection reset', 'try again'].some(function (m) {
			return e.indexOf(m) !== -1;
		});
	}
	/** Deterministic result verification: {ok, why}. */
	function verifyResult(tool, text) {
		var t = String(text || '').trim();
		if (!t) return { ok: false, why: 'empty result' };
		var lower = t.toLowerCase();
		var markers = ['error:', 'exception', 'traceback', 'not found', 'permission denied'];
		for (var i = 0; i < markers.length; i++) {
			if (lower.startsWith(markers[i]) || lower.indexOf('\n' + markers[i]) !== -1) {
				return { ok: false, why: 'error marker: ' + markers[i] };
			}
		}
		if (tool === 'calculate') {
			var numeric = /\d/.test(t);
			return { ok: numeric, why: numeric ? 'numeric' : 'no number in result' };
		}
		if (tool === 'summarize_results') {
			var cited = t.indexOf('[') !== -1 && t.indexOf(']') !== -1;
			return { ok: cited, why: cited ? 'citations present' : 'summary without citations' };
		}
		return { ok: true, why: 'shape ok' };
	}
	/** Execute a plan via caller executor(call) -> text (throw on error).
	 * Retry only transient errors on idempotent tools; fallback tool on
	 * failure; records success stats. Synchronous by design (host wraps
	 * async execution around the same policy decisions if needed).
	 * Throws Error with Rust-shaped message on failure. */
	ToolRouter.prototype.executePlan = function (plan, executor, policy) {
		policy = Object.assign({ maxRetries: 2, useFallback: true, verify: true }, policy);
		if (!plan.steps.length) throw new Error('empty plan');
		if (plan.missing.length) {
			throw new Error('missing slots: ' + plan.missing.join(', '));
		}
		var prev = '', totalAttempts = 0, log = [], last = null;
		for (var i = 0; i < plan.steps.length; i++) {
			var call = JSON.parse(JSON.stringify(plan.steps[i]));
			call.args.forEach(function (pair) { if (pair[1] === '$prev') pair[1] = prev; });
			var spec = this.spec(call.tool);
			if (spec) {
				var hard = validateToolCall(spec, call).filter(function (e) {
					return e.indexOf('unknown argument') === -1;
				});
				if (hard.length) throw new Error('validation: ' + hard.join('; '));
			}
			var out = this.executeOne(call, executor, policy);
			totalAttempts += out.attempts;
			log.push.apply(log, out.log);
			prev = out.text;
			last = out;
		}
		last.attempts = totalAttempts;
		last.log = log;
		return last;
	};
	ToolRouter.prototype.executeOne = function (call, executor, policy) {
		var spec = this.spec(call.tool);
		var idempotent = spec ? spec.idempotent : false;
		var attempts = 0, backoff = [], log = [], lastErr = '';
		while (true) {
			attempts++;
			try {
				var text = executor(call);
				var verdict = policy.verify
					? verifyResult(call.tool, text) : { ok: true, why: 'verify off' };
				log.push(call.tool + ' attempt ' + attempts + ': ok (' + verdict.why + ')');
				if (verdict.ok || !policy.verify) {
					this.record(call.tool, true);
					return {
						text: text, toolUsed: call.tool, attempts: attempts,
						fellBack: false, verified: verdict.ok,
						backoffMs: backoff, log: log,
					};
				}
				lastErr = 'verification failed: ' + verdict.why;
				this.record(call.tool, false);
				break;
			} catch (e) {
				var message = e && e.message ? e.message : String(e);
				log.push(call.tool + ' attempt ' + attempts + ': err ' + message);
				lastErr = message;
				if (idempotent && isTransientError(message) && attempts <= policy.maxRetries) {
					backoff.push(100 << (attempts - 1));
					continue;
				}
				this.record(call.tool, false);
				break;
			}
		}
		if (policy.useFallback && spec && spec.fallback) {
			var fspec = this.spec(spec.fallback);
			if (fspec) {
				var fcall = {
					tool: spec.fallback,
					args: call.args.filter(function (pair) {
						return specParam(fspec, pair[0]);
					}),
					confidence: call.confidence * 0.9,
					reason: 'fallback from ' + call.tool,
				};
				log.push('falling back ' + call.tool + ' -> ' + spec.fallback);
				try {
					var ftext = executor(fcall);
					var fok = verifyResult(spec.fallback, ftext).ok;
					this.record(spec.fallback, fok);
					if (fok) {
						return {
							text: ftext, toolUsed: spec.fallback,
							attempts: attempts + 1, fellBack: true, verified: true,
							backoffMs: backoff, log: log,
						};
					}
					lastErr = 'fallback verification failed';
				} catch (e2) {
					this.record(spec.fallback, false);
					lastErr = 'fallback ' + spec.fallback + ': ' +
						(e2 && e2.message ? e2.message : String(e2));
				}
			}
		}
		throw new Error(call.tool + ' failed after ' + attempts + ' attempt(s): ' + lastErr);
	};
	function normalizeUrl(url) {
		var u = String(url || '').trim().toLowerCase();
		u = u.replace(/^https?:\/\//, '').replace(/^www\./, '');
		var q = u.indexOf('?');
		if (q !== -1) {
			var base = u.slice(0, q);
			var kept = u.slice(q + 1).split('&').filter(function (kv) {
				return !kv.startsWith('utm_') && !kv.startsWith('ref=');
			});
			u = kept.length ? base + '?' + kept.join('&') : base;
		}
		return u.replace(/\/+$/, '');
	}
	function htmlToTextTools(html) {
		var out = String(html)
			.replace(/<script[\s\S]*?<\/script>/gi, ' ')
			.replace(/<style[\s\S]*?<\/style>/gi, ' ')
			.replace(/<[^>]*>/g, ' ')
			.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
			.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&apos;/g, "'")
			.replace(/&nbsp;/g, ' ');
		return out.split(/\s+/).filter(Boolean).join(' ');
	}
	function splitSentencesMin(text, minLen) {
		minLen = minLen == null ? 25 : minLen;
		var out = [], cur = '';
		var chars = String(text).split('');
		for (var i = 0; i < chars.length; i++) {
			cur += chars[i];
			if ('.!?'.indexOf(chars[i]) !== -1) {
				var nextOk = i + 1 >= chars.length || /\s/.test(chars[i + 1]);
				var prevDigit = i > 0 && /\d/.test(chars[i - 1]);
				var nextDigit = i + 1 < chars.length && /\d/.test(chars[i + 1]);
				if (nextOk && !(prevDigit && nextDigit)) {
					var s = cur.trim();
					if (s.length >= minLen) out.push(s);
					cur = '';
				}
			}
		}
		var tail = cur.trim();
		if (tail.length >= minLen) out.push(tail);
		return out;
	}
	function numbersInTools(s) {
		return (String(s).match(/\d+(?:\.\d+)?/g) || []).map(Number);
	}
	/** Dedupe by normalized URL, then near-duplicate title+snippet
	 * (Jaccard > 0.85, numbers must also match). {kept, dropped}. */
	function dedupeResults(results) {
		var kept = [], dropped = 0;
		results.forEach(function (r) {
			var nu = normalizeUrl(r.url);
			var sig = new Set(toolContentTokens(r.title + ' ' + r.snippet));
			var dupIdx = -1;
			kept.forEach(function (k, idx) {
				if (dupIdx !== -1) return;
				var ksig = new Set(toolContentTokens(k.title + ' ' + k.snippet));
				var sameNumbers = JSON.stringify(numbersInTools(r.title + ' ' + r.snippet)) ===
					JSON.stringify(numbersInTools(k.title + ' ' + k.snippet));
				if (normalizeUrl(k.url) === nu ||
					(jaccard(sig, ksig) > 0.85 && sameNumbers)) dupIdx = idx;
			});
			if (dupIdx !== -1) {
				dropped++;
				if ((r.body || '').length > (kept[dupIdx].body || '').length) {
					kept[dupIdx] = Object.assign({}, kept[dupIdx], { body: r.body });
				}
			} else kept.push(r);
		});
		return { kept: kept, dropped: dropped };
	}
	function isNegatedTools(s) {
		var l = ' ' + String(s).toLowerCase() + ' ';
		return [' not ', ' no ', ' never ', "n't ", ' fails ', ' failed ', ' cannot ',
			" won't ", " doesn't ", " isn't ", " aren't "].some(function (m) {
			return l.indexOf(m) !== -1;
		});
	}
	function findContradictions(sents) {
		// sents: [{text, source}]
		var out = [];
		for (var i = 0; i < sents.length; i++) {
			for (var j = i + 1; j < sents.length; j++) {
				var a = sents[i], b = sents[j];
				if (a.source === b.source) continue;
				var at = new Set(toolContentTokens(a.text));
				var bt = new Set(toolContentTokens(b.text));
				var shared = 0;
				at.forEach(function (t) { if (bt.has(t)) shared++; });
				if (shared < 5) continue;
				if (isNegatedTools(a.text) !== isNegatedTools(b.text)) {
					out.push('negation conflict: "' + a.text + '" [' + (a.source + 1) +
						'] vs "' + b.text + '" [' + (b.source + 1) + ']');
				} else {
					var na = numbersInTools(a.text), nb = numbersInTools(b.text);
					if (na.length && nb.length && na.every(function (x) {
						return nb.every(function (y) { return Math.abs(x - y) > 0.001; });
					})) {
						out.push('numeric conflict: "' + a.text + '" [' + (a.source + 1) +
							'] vs "' + b.text + '" [' + (b.source + 1) + ']');
					}
				}
				if (out.length >= 5) return out;
			}
		}
		return out;
	}
	function evidenceRelation(claim, evidence) {
		var ct = new Set(toolContentTokens(claim));
		var et = new Set(toolContentTokens(evidence));
		if (!ct.size || !et.size) return null;
		var shared = 0;
		ct.forEach(function (t) { if (et.has(t)) shared++; });
		if (shared < 5) return null;
		if (isNegatedTools(claim) !== isNegatedTools(evidence)) return 'conflict';
		var cn = numbersInTools(claim), en = numbersInTools(evidence);
		if (cn.length && en.length && cn.every(function (x) {
			return en.every(function (y) { return Math.abs(x - y) > 0.001; });
		})) return 'conflict';
		return shared / ct.size >= 0.5 ? 'support' : null;
	}
	/** Extractive cited summary of supplied results (verbatim sentences,
	 * MMR selection) + quote-level claim evidence with
	 * answer/qualify/abstain disposition. Null when nothing usable. */
	function summarizeWithClaimEvidence(query, results, maxSentences) {
		maxSentences = maxSentences || 5;
		var deduped = dedupeResults(results);
		var kept = deduped.kept;
		if (!kept.length) return null;
		var cands = [];
		kept.forEach(function (r, idx) {
			var text = (r.body || '').length > (r.snippet || '').length ? r.body : r.snippet;
			splitSentencesMin(text || '').forEach(function (s, pos) {
				cands.push({ text: s, source: idx, pos: pos });
			});
		});
		if (!cands.length) return null;
		var n = cands.length;
		var candToks = cands.map(function (c) { return toolContentTokens(c.text); });
		var df = {};
		candToks.forEach(function (toks) {
			new Set(toks).forEach(function (t) { df[t] = (df[t] || 0) + 1; });
		});
		function idf(t) {
			var d = df[t] || 0;
			return Math.max(Math.log((n - d + 0.5) / (d + 0.5) + 1), 0);
		}
		var qtoks = new Set(toolContentTokens(query));
		var avgLen = candToks.reduce(function (s, t) { return s + t.length; }, 0) /
			Math.max(n, 1);
		var scores = cands.map(function (cand, i) {
			var toks = candToks[i];
			if (!toks.length) return 0;
			var tf = {};
			toks.forEach(function (t) { tf[t] = (tf[t] || 0) + 1; });
			var lenNorm = 1 - 0.75 + 0.75 * toks.length / Math.max(avgLen, 1);
			var s = 0;
			qtoks.forEach(function (q) {
				var f = tf[q] || 0;
				if (f > 0) s += idf(q) * (f * 2.5) / (f + 1.5 * lenNorm);
			});
			var centrality = Object.keys(tf).reduce(function (acc, t) {
				return acc + idf(t);
			}, 0) / Math.sqrt(toks.length);
			var posBonus = 1 / (1 + cand.pos * 0.5);
			return s * 2 + centrality * 0.15 + posBonus * 0.3;
		});
		var maxScore = Math.max.apply(null, scores.concat([1e-6]));
		var candSets = candToks.map(function (t) { return new Set(t); });
		var selected = [];
		while (selected.length < Math.min(maxSentences, cands.length)) {
			var best = -1, bestMmr = -Infinity;
			for (var i = 0; i < cands.length; i++) {
				if (selected.indexOf(i) !== -1) continue;
				var sim = selected.reduce(function (acc, j) {
					return Math.max(acc, jaccard(candSets[i], candSets[j]));
				}, 0);
				if (sim > 0.8) continue;
				var mmr = 0.7 * (scores[i] / maxScore) - 0.3 * sim;
				if (mmr > bestMmr) { bestMmr = mmr; best = i; }
			}
			if (best === -1) break;
			selected.push(best);
		}
		if (!selected.length) return null;
		selected.sort(function (a, b) {
			return cands[a].source - cands[b].source || cands[a].pos - cands[b].pos;
		});
		function sourceEvidence(result, quote) {
			return {
				title: result.title, url: result.url,
				publisherKey: publisherKey(result.url), quote: quote,
			};
		}
		function matching(claim, primary, wanted) {
			var seen = new Set(), matches = [];
			cands.forEach(function (cand) {
				if (matches.length >= 5 || cand.source === primary) return;
				if (evidenceRelation(claim, cand.text) !== wanted) return;
				var normalized = normalizeUrl(kept[cand.source].url);
				var identity = normalized || ('source-index:' + cand.source);
				if (!seen.has(identity)) {
					seen.add(identity);
					matches.push(sourceEvidence(kept[cand.source], cand.text));
				}
			});
			return matches;
		}
		var citations = [], citeNo = {}, lines = [], claims = [];
		selected.forEach(function (i) {
			var src = cands[i].source;
			if (!(src in citeNo)) {
				citations.push({ n: citations.length + 1, title: kept[src].title, url: kept[src].url });
				citeNo[src] = citations.length;
			}
			var claim = cands[i].text;
			var provenance = sourceEvidence(kept[src], claim);
			var supporting = matching(claim, src, 'support');
			var conflicting = matching(claim, src, 'conflict');
			var primary = provenance.publisherKey || normalizeUrl(provenance.url);
			var publishers = new Set();
			supporting.forEach(function (s) {
				var publisher = s.publisherKey || normalizeUrl(s.url);
				if (publisher !== primary) publishers.add(publisher);
			});
			var assessment = conflicting.length ? 'contested'
				: publishers.size > 0 ? 'corroborated' : 'single_source';
			var disposition = (!validUrl(provenance.url) || !provenance.quote.trim() ||
				conflicting.length || assessment === 'contested') ? 'abstain'
				: (assessment === 'corroborated' && publishers.size > 0) ? 'answer'
				: 'qualify';
			claims.push({
				claim: claim, provenance: provenance,
				supportingSources: supporting, conflictingSources: conflicting,
				independentSupporters: publishers.size,
				assessment: assessment, disposition: disposition,
			});
			lines.push(claim + ' [' + citeNo[src] + ']');
		});
		var contradictions = findContradictions(cands.map(function (c) {
			return { text: c.text, source: c.source };
		}));
		var text = lines.join(' ');
		if (contradictions.length) {
			text += '\nContradictions flagged:\n' +
				contradictions.map(function (c) { return '- ' + c + '\n'; }).join('');
		}
		text += '\nSources:\n' + citations.map(function (c) {
			return '[' + c.n + '] ' + c.title + ' — ' + c.url + '\n';
		}).join('');
		return {
			summary: {
				text: text.replace(/\s+$/, ''), citations: citations,
				contradictions: contradictions, sourcesUsed: kept.length,
				duplicatesDropped: deduped.dropped, sentences: selected.length,
			},
			claims: claims,
		};
	}
	function summarizeResults(query, results, maxSentences) {
		var result = summarizeWithClaimEvidence(query, results, maxSentences);
		return result ? result.summary : null;
	}
	var QUERY_SYNONYMS = [['price', 'cost'], ['cost', 'price'], ['buy', 'purchase'],
		['fix', 'repair'], ['error', 'bug'], ['fast', 'performance'],
		['cheap', 'budget'], ['best', 'top rated'], ['how to', 'tutorial'],
		['release date', 'launch date'], ['specs', 'specifications']];
	/** Plan search-query variants from a natural question. The search
	 * tool executes; this only plans. [{query, purpose}] max 5. */
	function planQueries(question, year) {
		var lower = String(question).toLowerCase();
		var quoted = String(question).split('"').filter(function (_, i) {
			return i % 2 === 1;
		}).filter(Boolean);
		var core = lower;
		['what is the', 'what is', 'what are', 'how do i', 'how to', 'how does',
			'why does', 'why is', 'when does', 'when is', 'where is', 'who is',
			'search for', 'look up', 'find me', 'tell me about', 'please', '?']
			.forEach(function (p) { core = core.split(p).join(' '); });
		core = core.split(/\s+/).filter(Boolean).join(' ');
		var out = [];
		function push(q, purpose) {
			q = q.split(/\s+/).filter(Boolean).join(' ');
			if (q && !out.some(function (v) { return v.query === q; })) {
				out.push({ query: q, purpose: purpose });
			}
		}
		if (quoted.length) push('"' + quoted.join('" "') + '" ' + core, 'exact');
		push(core, 'broad');
		if (['latest', 'newest', 'recent', 'current', 'today', 'news'].some(function (w) {
			return lower.indexOf(w) !== -1;
		})) push(core + ' ' + (year || ''), 'fresh');
		if (['official', 'documentation', 'docs', 'manual', 'spec'].some(function (w) {
			return lower.indexOf(w) !== -1;
		})) push(core + ' official documentation', 'official');
		if (lower.indexOf('pdf') !== -1 || lower.indexOf('paper') !== -1 ||
			lower.indexOf('whitepaper') !== -1) push(core + ' filetype:pdf', 'filetype');
		for (var i = 0; i < QUERY_SYNONYMS.length; i++) {
			if (core.indexOf(QUERY_SYNONYMS[i][0]) !== -1) {
				push(core.split(QUERY_SYNONYMS[i][0]).join(QUERY_SYNONYMS[i][1]), 'synonym');
				break;
			}
		}
		var markers = [' not ', ' without ', ' excluding '];
		for (var m = 0; m < markers.length; m++) {
			var at = core.indexOf(markers[m]);
			if (at !== -1) {
				var term = core.slice(at + markers[m].length).split(/\s+/)[0];
				if (term) push(core.slice(0, at) + ' -' + term, 'broad');
				break;
			}
		}
		return out.slice(0, 5);
	}
	function refineQueries(question, results) {
		var base = planQueries(question, null);
		var core = base.length ? base[0].query : String(question);
		var out = [];
		if (results.length < 3) {
			var terms = core.split(/\s+/);
			if (terms.length > 2) {
				var longest = terms.reduce(function (best, t, i) {
					return t.length > terms[best].length ? i : best;
				}, 0);
				terms.splice(longest, 1);
				out.push({ query: terms.join(' '), purpose: 'broad' });
			}
			out.push({ query: core + ' overview', purpose: 'broad' });
			return out;
		}
		var deduped = dedupeResults(results);
		if (deduped.dropped * 2 >= results.length) {
			out.push({ query: core + ' official site', purpose: 'official' });
		}
		var sents = [];
		deduped.kept.forEach(function (r, i) {
			splitSentencesMin(r.snippet || '').forEach(function (s) {
				sents.push({ text: s, source: i });
			});
		});
		if (findContradictions(sents).length) {
			out.push({ query: core + ' site:.gov OR site:.edu', purpose: 'official' });
		}
		return out;
	}
	/** Credibility score 0..1 with human-readable reasons. */
	function scoreSource(result) {
		var url = String(result.url || '').toLowerCase();
		var host = (url.split('://')[1] || url).split('/')[0].replace(/^www\./, '');
		var score = 0.45, reasons = [];
		function tier(delta, why) {
			score += delta;
			reasons.push(why + ' ' + (delta >= 0 ? '+' : '') + delta.toFixed(2));
		}
		if (host.endsWith('.gov') || host.endsWith('.mil')) tier(0.30, 'government domain');
		else if (host.endsWith('.edu') || host.endsWith('.ac.uk')) tier(0.28, 'academic domain');
		else if (host.endsWith('.org')) tier(0.10, 'nonprofit domain');
		var domains = [['wikipedia.org', 0.18, 'encyclopedia'],
			['docs.rs', 0.20, 'official docs'],
			['developer.mozilla.org', 0.20, 'official docs'],
			['arxiv.org', 0.22, 'preprint server'], ['github.com', 0.08, 'code host'],
			['reuters.com', 0.20, 'wire service'], ['apnews.com', 0.20, 'wire service'],
			['bbc.com', 0.16, 'public broadcaster'],
			['medium.com', -0.05, 'open publishing platform'],
			['reddit.com', -0.08, 'forum'], ['quora.com', -0.10, 'Q&A forum']];
		for (var i = 0; i < domains.length; i++) {
			if (host === domains[i][0] || host.endsWith('.' + domains[i][0])) {
				tier(domains[i][1], domains[i][2]);
				break;
			}
		}
		if (url.startsWith('https://')) tier(0.03, 'https');
		var text = (result.title + ' ' + result.snippet).toLowerCase();
		if (["you won't believe", 'shocking', 'miracle', 'one weird trick',
			'click here', '!!!', 'free money'].some(function (marker) {
			return text.indexOf(marker) !== -1;
		})) tier(-0.20, 'clickbait marker');
		if (text.indexOf('according to') !== -1 || text.indexOf('study') !== -1 ||
			text.indexOf('researchers') !== -1) tier(0.05, 'attributed claims');
		return { score: clamp(score, 0, 1), reasons: reasons };
	}
	/* pseudo_tools.rs publisher_key verbatim, including its exact
	 * built-in multi-label suffix set (a heuristic in Rust itself,
	 * not a full public-suffix database). */
	var MULTI_LABEL_SUFFIXES = ['ac.uk', 'co.uk', 'gov.uk', 'ltd.uk',
		'me.uk', 'net.uk', 'org.uk', 'plc.uk', 'sch.uk', 'com.au',
		'net.au', 'org.au', 'edu.au', 'gov.au', 'asn.au', 'id.au',
		'ac.nz', 'co.nz', 'govt.nz', 'net.nz', 'org.nz', 'school.nz',
		'ac.jp', 'co.jp', 'ed.jp', 'go.jp', 'gr.jp', 'ne.jp', 'or.jp',
		'ac.kr', 'co.kr', 'go.kr', 'ne.kr', 'or.kr', 're.kr', 'com.br',
		'edu.br', 'gov.br', 'net.br', 'org.br', 'com.cn', 'edu.cn',
		'gov.cn', 'net.cn', 'org.cn', 'com.sg', 'edu.sg', 'gov.sg',
		'net.sg', 'org.sg', 'com.mx', 'edu.mx', 'gob.mx', 'org.mx',
		'com.tr', 'edu.tr', 'gov.tr', 'net.tr', 'org.tr', 'co.in',
		'firm.in', 'gen.in', 'ind.in', 'net.in', 'org.in', 'com.tw',
		'edu.tw', 'gov.tw', 'net.tw', 'org.tw'];
	function isIpAddress(s) {
		/* Rust std IpAddr parse: dotted-quad (no leading zeros) or IPv6. */
		var v4 = s.split('.');
		if (v4.length === 4 && v4.every(function (part) {
			return /^(0|[1-9]\d*)$/.test(part) && Number(part) <= 255;
		})) return true;
		if (s.indexOf(':') === -1) return false;
		var halves = s.split('::');
		if (halves.length > 2) return false;
		function groups(part, allowV4) {
			if (part === '') return [];
			var gs = part.split(':');
			for (var i = 0; i < gs.length; i++) {
				if (allowV4 && i === gs.length - 1 && gs[i].indexOf('.') !== -1) {
					if (!isIpAddress(gs[i]) || gs[i].indexOf(':') !== -1) return null;
					gs[i] = '0'; gs.push('0');
				} else if (!/^[0-9a-fA-F]{1,4}$/.test(gs[i])) return null;
			}
			return gs;
		}
		if (halves.length === 2) {
			var left = groups(halves[0], false);
			var right = groups(halves[1], true);
			return left !== null && right !== null &&
				left.length + right.length < 8;
		}
		var all = groups(s, true);
		return all !== null && all.length === 8;
	}
	/** Approximate registrable-domain key (groups likely siblings; not
	 * proof of ownership/independence). Null when unparseable. */
	function publisherKey(url) {
		var text = String(url == null ? '' : url).trim();
		var sep = text.indexOf('://');
		if (sep === -1) return null;
		var authority = text.slice(sep + 3).split(/[/?#]/)[0];
		var hostPort = authority.split('@').pop();
		var host;
		if (hostPort.startsWith('[')) {
			var end = hostPort.indexOf(']');
			if (end === -1) return null;
			host = hostPort.slice(0, end + 1);
		} else host = hostPort.split(':')[0];
		/* Rust order: trim trailing dots, strip literal lowercase
		 * "www.", then ASCII-lowercase. */
		host = host.replace(/\.+$/, '');
		if (host.startsWith('www.')) host = host.slice(4);
		host = host.replace(/[A-Z]/g, function (c) { return c.toLowerCase(); });
		if (!host) return null;
		if (isIpAddress(host.replace(/^\[+/, '').replace(/\]+$/, ''))) {
			return host;
		}
		var labels = host.split('.').filter(Boolean);
		if (labels.length < 2) return host;
		var suffix = labels[labels.length - 2] + '.' + labels[labels.length - 1];
		var keep = MULTI_LABEL_SUFFIXES.indexOf(suffix) !== -1 ? 3 : 2;
		return labels.slice(Math.max(labels.length - keep, 0)).join('.');
	}
	function rankByCredibility(results) {
		return results.map(function (r, i) {
			var scored = scoreSource(r);
			return { result: r, score: scored.score, reasons: scored.reasons, index: i };
		}).sort(function (a, b) {
			return b.score - a.score || a.index - b.index;
		}).map(function (entry) {
			return { result: entry.result, score: entry.score, reasons: entry.reasons };
		});
	}
	/** Credibility-floor synthesis over supplied results. */
	function synthesizeAnswer(query, results, maxSentences, credibilityFloor) {
		if (credibilityFloor == null) credibilityFloor = 0.35;
		var ranked = rankByCredibility(results);
		var credibility = ranked.map(function (entry) {
			return { url: entry.result.url, score: entry.score, reasons: entry.reasons };
		});
		var keptScored = ranked.filter(function (entry) {
			return entry.score >= credibilityFloor;
		});
		var dropped = ranked.length - keptScored.length;
		if (!keptScored.length) keptScored = ranked.slice(0, 3);
		var kept = keptScored.map(function (entry) { return entry.result; });
		var topNumbers = keptScored.length
			? numbersInTools(keptScored[0].result.snippet || '') : [];
		var domains = new Set();
		keptScored.forEach(function (entry) {
			if (topNumbers.length && numbersInTools(entry.result.snippet || '')
				.some(function (n) {
					return topNumbers.some(function (t) { return Math.abs(n - t) < 0.001; });
				})) {
				var publisher = publisherKey(entry.result.url);
				if (publisher) domains.add(publisher);
			}
		});
		var summary = summarizeResults(query, kept, maxSentences);
		if (!summary) return null;
		var publisherCredibility = {};
		keptScored.forEach(function (entry) {
			var publisher = publisherKey(entry.result.url);
			if (publisher) {
				publisherCredibility[publisher] = Math.max(
					publisherCredibility[publisher] || 0, entry.score);
			}
		});
		var credValues = Object.keys(publisherCredibility).map(function (k) {
			return publisherCredibility[k];
		});
		var avgCred = credValues.length ? mean(credValues) : 0;
		var penalty = Math.min(summary.contradictions.length * 0.1, 0.3);
		var confidence = clamp(avgCred * 0.6 +
			Math.min(domains.size, 4) / 4 * 0.4 - penalty, 0, 1);
		return {
			summary: summary, credibility: credibility,
			droppedLowCredibility: dropped, consensusDomains: domains.size,
			confidence: confidence,
		};
	}
	/** MCP tools/list JSON -> ToolSpecs (client-side schema mapping;
	 * transport stays with the host). Accepts object or JSON text. */
	/* mcpDiscover: Rust-faithful version with the MCP catalog
	 * seams near the exports (param_from_schema adaptation). */

	/* 5x7 glyph templates verbatim from pseudo_multimodal.rs GLYPHS. */

	/* 5x7 glyph templates verbatim from pseudo_multimodal.rs GLYPHS. */
	var OCR_GLYPHS = [["A", ["01110", "10001", "10001", "11111", "10001", "10001", "10001"]], ["B", ["11110", "10001", "10001", "11110", "10001", "10001", "11110"]], ["C", ["01110", "10001", "10000", "10000", "10000", "10001", "01110"]], ["D", ["11100", "10010", "10001", "10001", "10001", "10010", "11100"]], ["E", ["11111", "10000", "10000", "11110", "10000", "10000", "11111"]], ["F", ["11111", "10000", "10000", "11110", "10000", "10000", "10000"]], ["G", ["01110", "10001", "10000", "10111", "10001", "10001", "01111"]], ["H", ["10001", "10001", "10001", "11111", "10001", "10001", "10001"]], ["I", ["01110", "00100", "00100", "00100", "00100", "00100", "01110"]], ["J", ["00111", "00010", "00010", "00010", "00010", "10010", "01100"]], ["K", ["10001", "10010", "10100", "11000", "10100", "10010", "10001"]], ["L", ["10000", "10000", "10000", "10000", "10000", "10000", "11111"]], ["M", ["10001", "11011", "10101", "10101", "10001", "10001", "10001"]], ["N", ["10001", "11001", "10101", "10011", "10001", "10001", "10001"]], ["O", ["01110", "10001", "10001", "10001", "10001", "10001", "01110"]], ["P", ["11110", "10001", "10001", "11110", "10000", "10000", "10000"]], ["Q", ["01110", "10001", "10001", "10001", "10101", "10010", "01101"]], ["R", ["11110", "10001", "10001", "11110", "10100", "10010", "10001"]], ["S", ["01111", "10000", "10000", "01110", "00001", "00001", "11110"]], ["T", ["11111", "00100", "00100", "00100", "00100", "00100", "00100"]], ["U", ["10001", "10001", "10001", "10001", "10001", "10001", "01110"]], ["V", ["10001", "10001", "10001", "10001", "10001", "01010", "00100"]], ["W", ["10001", "10001", "10001", "10101", "10101", "10101", "01010"]], ["X", ["10001", "01010", "00100", "00100", "00100", "01010", "10001"]], ["Y", ["10001", "10001", "01010", "00100", "00100", "00100", "00100"]], ["Z", ["11111", "00001", "00010", "00100", "01000", "10000", "11111"]], ["0", ["01110", "10001", "10011", "10101", "11001", "10001", "01110"]], ["1", ["00100", "01100", "00100", "00100", "00100", "00100", "01110"]], ["2", ["01110", "10001", "00001", "00110", "01000", "10000", "11111"]], ["3", ["11111", "00010", "00100", "00010", "00001", "10001", "01110"]], ["4", ["00010", "00110", "01010", "10010", "11111", "00010", "00010"]], ["5", ["11111", "10000", "11110", "00001", "00001", "10001", "01110"]], ["6", ["00110", "01000", "10000", "11110", "10001", "10001", "01110"]], ["7", ["11111", "00001", "00010", "00100", "01000", "01000", "01000"]], ["8", ["01110", "10001", "10001", "01110", "10001", "10001", "01110"]], ["9", ["01110", "10001", "10001", "01111", "00001", "00010", "01100"]], [".", ["00000", "00000", "00000", "00000", "00000", "01100", "01100"]], [",", ["00000", "00000", "00000", "00000", "01100", "00100", "01000"]], ["!", ["00100", "00100", "00100", "00100", "00100", "00000", "00100"]], ["?", ["01110", "10001", "00001", "00110", "00100", "00000", "00100"]], ["-", ["00000", "00000", "00000", "01110", "00000", "00000", "00000"]], [":", ["00000", "01100", "01100", "00000", "01100", "01100", "00000"]], [";", ["00000", "01100", "01100", "00000", "01100", "00100", "01000"]], ["/", ["00001", "00010", "00010", "00100", "01000", "01000", "10000"]], ["'", ["00100", "00100", "01000", "00000", "00000", "00000", "00000"]], ["(", ["00010", "00100", "01000", "01000", "01000", "00100", "00010"]], [")", ["01000", "00100", "00010", "00010", "00010", "00100", "01000"]], ["+", ["00000", "00100", "00100", "01110", "00100", "00100", "00000"]], ["=", ["00000", "00000", "11111", "00000", "11111", "00000", "00000"]], ["%", ["11001", "11010", "00010", "00100", "01000", "01011", "10011"]], ["*", ["00000", "10101", "01110", "11111", "01110", "10101", "00000"]], ["#", ["01010", "01010", "11111", "01010", "11111", "01010", "01010"]], ["$", ["00100", "01111", "10100", "01110", "00101", "11110", "00100"]], ["@", ["01110", "10001", "10111", "10101", "10110", "10000", "01110"]], ["&", ["01100", "10010", "10100", "01000", "10101", "10010", "01101"]], ["_", ["00000", "00000", "00000", "00000", "00000", "00000", "11111"]], ["\"", ["01010", "01010", "01010", "00000", "00000", "00000", "00000"]]];

	/* ---------------------------------- pseudo_multimodal.rs +
	 * pseudo_more_media.rs browser seams. The browser/host decodes
	 * media (canvas ImageData, WebAudio buffers, File metadata); these
	 * functions consume plain arrays/objects and measure. No vision,
	 * OCR-engine, or ASR claim beyond the template/statistical methods
	 * named. Image input shape: {width, height, data} where data is
	 * RGBA bytes (ImageData-like) or [[r,g,b],...] pixels. */
	var MM_COLOR_NAMES = [['black', 0, 0, 0], ['white', 255, 255, 255],
		['gray', 128, 128, 128], ['red', 220, 30, 30], ['orange', 240, 140, 20],
		['yellow', 240, 220, 40], ['green', 40, 180, 60], ['teal', 20, 170, 170],
		['blue', 40, 80, 220], ['purple', 140, 60, 200], ['pink', 240, 150, 190],
		['brown', 140, 90, 50]];
	function mmColorName(r, g, b) {
		var best = 'gray', bestD = Infinity;
		MM_COLOR_NAMES.forEach(function (entry) {
			var d = Math.pow(r - entry[1], 2) + Math.pow(g - entry[2], 2) +
				Math.pow(b - entry[3], 2);
			if (d < bestD) { bestD = d; best = entry[0]; }
		});
		return best;
	}
	function imagePixels(image) {
		// Normalize to {width, height, rgb: [[r,g,b],...]} or null.
		if (!image || !(image.width > 0) || !(image.height > 0)) return null;
		if (image.width > 4096 || image.height > 4096 ||
			image.width * image.height > 4000000) return null;
		var rgb = [];
		if (image.rgb && image.rgb.length === image.width * image.height) {
			rgb = image.rgb;
		} else if (image.data && image.data.length >= image.width * image.height * 4) {
			for (var i = 0; i < image.width * image.height; i++) {
				rgb.push([image.data[i * 4], image.data[i * 4 + 1], image.data[i * 4 + 2]]);
			}
		} else if (image.data && image.data.length >= image.width * image.height * 3) {
			for (var j = 0; j < image.width * image.height; j++) {
				rgb.push([image.data[j * 3], image.data[j * 3 + 1], image.data[j * 3 + 2]]);
			}
		} else return null;
		return { width: image.width, height: image.height, rgb: rgb };
	}
	function luminanceOf(px) { return 0.299 * px[0] + 0.587 * px[1] + 0.114 * px[2]; }
	function downsampleGray(img, tw, th) {
		var gray = img.rgb.map(luminanceOf);
		var out = new Array(tw * th).fill(0);
		for (var ty = 0; ty < th; ty++) {
			for (var tx = 0; tx < tw; tx++) {
				var x0 = Math.floor(tx * img.width / tw);
				var x1 = Math.min(Math.max(Math.floor((tx + 1) * img.width / tw), x0 + 1), img.width);
				var y0 = Math.floor(ty * img.height / th);
				var y1 = Math.min(Math.max(Math.floor((ty + 1) * img.height / th), y0 + 1), img.height);
				var sum = 0, n = 0;
				for (var y = y0; y < y1; y++) {
					for (var x = x0; x < x1; x++) { sum += gray[y * img.width + x]; n++; }
				}
				out[ty * tw + tx] = sum / Math.max(n, 1);
			}
		}
		return out;
	}
	/** Full measured image statistics (pseudo_multimodal image_stats). */
	function imageStats(image) {
		var img = imagePixels(image);
		if (!img) return null;
		var n = Math.max(img.rgb.length, 1);
		var meanRgb = [0, 1, 2].map(function (c) {
			return img.rgb.reduce(function (s, px) { return s + px[c]; }, 0) / n;
		});
		var gray = img.rgb.map(luminanceOf);
		var meanLum = mean(gray);
		var variance = mean(gray.map(function (v) { return Math.pow(v - meanLum, 2); }));
		var histogram = new Array(8).fill(0);
		var levels = new Array(256).fill(0);
		gray.forEach(function (v) {
			histogram[Math.min(7, Math.floor(v / 32))] += 1 / n;
			levels[clamp(Math.round(v), 0, 255)]++;
		});
		var entropy = levels.filter(function (c) { return c > 0; }).reduce(function (acc, c) {
			var p = c / n;
			return acc - p * Math.log2(p);
		}, 0);
		var buckets = {};
		img.rgb.forEach(function (px) {
			var key = (px[0] >> 4) + ',' + (px[1] >> 4) + ',' + (px[2] >> 4);
			var entry = buckets[key] || (buckets[key] = { count: 0, sums: [0, 0, 0] });
			entry.count++;
			for (var c = 0; c < 3; c++) entry.sums[c] += px[c];
		});
		var dominant = Object.keys(buckets).map(function (key) {
			var entry = buckets[key];
			var rgb = entry.sums.map(function (s) { return Math.round(s / entry.count); });
			return { name: mmColorName(rgb[0], rgb[1], rgb[2]), rgb: rgb,
				fraction: entry.count / n };
		}).sort(function (a, b) { return b.fraction - a.fraction; }).slice(0, 3);
		var w = img.width, h = img.height;
		var strong = 0, interior = 0, lap = [];
		if (w >= 3 && h >= 3) {
			for (var y = 1; y < h - 1; y++) {
				for (var x = 1; x < w - 1; x++) {
					var g = function (dx, dy) { return gray[(y + dy) * w + (x + dx)]; };
					var gx = -g(-1, -1) - 2 * g(-1, 0) - g(-1, 1) +
						g(1, -1) + 2 * g(1, 0) + g(1, 1);
					var gy = -g(-1, -1) - 2 * g(0, -1) - g(1, -1) +
						g(-1, 1) + 2 * g(0, 1) + g(1, 1);
					if (Math.sqrt(gx * gx + gy * gy) > 128) strong++;
					interior++;
					lap.push(g(0, -1) + g(0, 1) + g(-1, 0) + g(1, 0) - 4 * g(0, 0));
				}
			}
		}
		var lapMean = lap.length ? mean(lap) : 0;
		var sharpness = lap.length
			? mean(lap.map(function (v) { return Math.pow(v - lapMean, 2); })) : 0;
		var rg = [], yb = [], satSum = 0;
		img.rgb.forEach(function (px) {
			rg.push(px[0] - px[1]);
			yb.push(0.5 * (px[0] + px[1]) - px[2]);
			var mx = Math.max(px[0], px[1], px[2]);
			var mn = Math.min(px[0], px[1], px[2]);
			satSum += mx > 0 ? (mx - mn) / mx : 0;
		});
		function meanStd(v) {
			var m = mean(v);
			return [m, Math.sqrt(mean(v.map(function (x) { return Math.pow(x - m, 2); })))];
		}
		var rgStats = meanStd(rg), ybStats = meanStd(yb);
		var colorfulness = Math.sqrt(Math.pow(rgStats[1], 2) + Math.pow(ybStats[1], 2)) +
			0.3 * Math.sqrt(Math.pow(rgStats[0], 2) + Math.pow(ybStats[0], 2));
		var small = downsampleGray(img, 8, 8);
		var smallMean = mean(small);
		var ahash = 0n;
		small.forEach(function (v, i) { if (v > smallMean) ahash |= 1n << BigInt(63 - i); });
		var wide = downsampleGray(img, 9, 8);
		var dhash = 0n;
		for (var yy = 0; yy < 8; yy++) {
			for (var xx = 0; xx < 8; xx++) {
				if (wide[yy * 9 + xx] > wide[yy * 9 + xx + 1]) {
					dhash |= 1n << BigInt(63 - (yy * 8 + xx));
				}
			}
		}
		return {
			width: w, height: h, meanRgb: meanRgb, meanLuminance: meanLum,
			luminanceStd: Math.sqrt(variance),
			luminanceMin: Math.min.apply(null, gray),
			luminanceMax: Math.max.apply(null, gray),
			histogram: histogram, entropyBits: entropy, dominantColors: dominant,
			edgeDensity: interior ? strong / interior : 0,
			sharpness: sharpness, colorfulness: colorfulness,
			meanSaturation: satSum / n, ahash: ahash, dhash: dhash,
		};
	}
	/** Statistical caption scaffold — measured pixels only, explicitly
	 * no object/scene recognition. */
	function captionScaffold(image, stats) {
		var img = imagePixels(image);
		var st = stats || imageStats(image);
		if (!img || !st) return null;
		var orientation = st.width > st.height ? 'landscape'
			: st.height > st.width ? 'portrait' : 'square';
		var brightness = st.meanLuminance < 64 ? 'dark' : st.meanLuminance < 128 ? 'dim'
			: st.meanLuminance < 192 ? 'bright' : 'very bright';
		var contrast = st.luminanceStd < 20 ? 'low-contrast'
			: st.luminanceStd < 55 ? 'moderate-contrast' : 'high-contrast';
		var texture = st.edgeDensity < 0.02 ? 'smooth, mostly flat areas'
			: st.edgeDensity < 0.12 ? 'moderate detail' : 'busy, high-frequency detail';
		var palette = st.dominantColors.map(function (d) {
			return d.name + ' (' + (d.fraction * 100).toFixed(0) + '%)';
		}).join(', ');
		function halfMean(x0, x1, y0, y1) {
			var sum = 0, cnt = 0;
			for (var y = y0; y < Math.min(Math.max(y1, y0 + 1), img.height); y++) {
				for (var x = x0; x < Math.min(Math.max(x1, x0 + 1), img.width); x++) {
					sum += luminanceOf(img.rgb[y * img.width + x]);
					cnt++;
				}
			}
			return sum / Math.max(cnt, 1);
		}
		var left = halfMean(0, Math.floor(img.width / 2), 0, img.height);
		var right = halfMean(Math.floor(img.width / 2), img.width, 0, img.height);
		var layout = Math.abs(left - right) < 8 ? 'evenly lit left-to-right'
			: left > right ? 'brighter on the left than the right'
			: 'brighter on the right than the left';
		var colorNote = st.meanSaturation < 0.05 ? 'essentially grayscale'
			: st.colorfulness > 60 ? 'vividly colored' : 'muted color';
		return 'A ' + orientation + ' ' + st.width + 'x' + st.height + ' image, ' +
			brightness + ' and ' + contrast + ', ' + colorNote + ', with ' + texture +
			'; dominant colors: ' + palette + '; ' + layout +
			'. (Statistical caption scaffold from measured pixels — no vision model, no object/scene recognition.)';
	}
	function glyphTemplate(idx) {
		var out = new Array(35);
		OCR_GLYPHS[idx][1].forEach(function (row, y) {
			row.split('').forEach(function (b, x) {
				out[y * 5 + x] = b === '1' ? 1 : -1;
			});
		});
		return out;
	}
	/** Template scores for one 5x7 cell (values ±1): dot/35 in [-1,1]. */
	function ocrTemplateScores(cell) {
		return OCR_GLYPHS.map(function (_, i) {
			return dot(glyphTemplate(i), cell) / 35;
		});
	}
	/** OCR-lite (pseudo_multimodal.rs ocr_lite + binarize, verbatim):
	 * Otsu binarize (ink = minority side), despeckle isolated ink,
	 * row-projection line bands (height >= 3), column-projection
	 * glyph segments, wide-segment splitting into expected-width
	 * cells (width > 6.5*scale, k = max(round(width/(6*scale)), 2)),
	 * cells with < 3 ink pixels skipped, spaces when the gap from
	 * the previous kept cell exceeds 2.5*scale, each glyph
	 * normalized to 5x7 by padding the segment to 5*scale wide
	 * centred on it with rows = full line band (baseline position
	 * preserved), a cell pixel ink when hit*2 >= tot over the
	 * scale-sized sample box, best template by dot/35 with Rust
	 * max_by tie-breaking (LAST maximum wins), best < 0.25 ->
	 * U+FFFD. Lines trimmed, empty lines dropped. Clean rendered
	 * uppercase/digits/punctuation only. */
	function ocrLite(image) {
		var img = imagePixels(image);
		if (!img) return null;
		var w = img.width, h = img.height;
		if (w < 5 || h < 7) return null;
		var gray = img.rgb.map(luminanceOf);
		var hist = new Array(256).fill(0);
		gray.forEach(function (v) { hist[clamp(Math.round(v), 0, 255)]++; });
		var total = gray.length;
		var sumTotal = hist.reduce(function (s, c, i) { return s + c * i; }, 0);
		var sumBg = 0, wBg = 0, bestVar = -1, threshold = 127;
		for (var t = 0; t < 256; t++) {
			wBg += hist[t];
			if (wBg === 0 || wBg >= total) continue;
			sumBg += hist[t] * t;
			var wFg = total - wBg;
			var mBg = sumBg / wBg, mFg = (sumTotal - sumBg) / wFg;
			var between = wBg * wFg * Math.pow(mBg - mFg, 2);
			if (between > bestVar) { bestVar = between; threshold = t; }
		}
		var dark = gray.map(function (v) { return v <= threshold; });
		var darkCount = dark.filter(Boolean).length;
		/* Ink is the minority; light-on-dark text inverts. */
		var ink = darkCount * 2 > total
			? dark.map(function (d) { return !d; }) : dark;
		/* Despeckle: drop ink pixels with no ink neighbour. */
		var orig = ink.slice();
		for (var y = 0; y < h; y++) {
			for (var x = 0; x < w; x++) {
				if (!orig[y * w + x]) continue;
				var neighbours = 0;
				for (var dy = -1; dy <= 1; dy++) {
					for (var dx = -1; dx <= 1; dx++) {
						if (dx === 0 && dy === 0) continue;
						var nx = x + dx, ny = y + dy;
						if (nx >= 0 && ny >= 0 && nx < w && ny < h &&
							orig[ny * w + nx]) neighbours++;
					}
				}
				if (neighbours === 0) ink[y * w + x] = false;
			}
		}
		/* Line bands from row projection. */
		var rowInk = [];
		for (var ry = 0; ry < h; ry++) {
			var rc = 0;
			for (var rx = 0; rx < w; rx++) if (ink[ry * w + rx]) rc++;
			rowInk.push(rc);
		}
		var bands = [], yy = 0;
		while (yy < h) {
			if (rowInk[yy] === 0) { yy++; continue; }
			var top = yy;
			while (yy < h && rowInk[yy] > 0) yy++;
			if (yy - top >= 3) bands.push([top, yy]);
		}
		if (!bands.length) return null;
		var outLines = [], scoreSum = 0, glyphCount = 0;
		bands.forEach(function (band) {
			var bandTop = band[0], bottom = band[1];
			var lineH = bottom - bandTop;
			var scale = lineH / 7;
			var colInk = new Array(w).fill(0);
			for (var cy = bandTop; cy < bottom; cy++) {
				for (var cx = 0; cx < w; cx++) {
					if (ink[cy * w + cx]) colInk[cx]++;
				}
			}
			var segments = [], sx = 0;
			while (sx < w) {
				if (colInk[sx] === 0) { sx++; continue; }
				var left = sx;
				while (sx < w && colInk[sx] > 0) sx++;
				segments.push([left, sx]);
			}
			/* Split merged (touching) glyphs into expected-width cells. */
			var cells = [];
			segments.forEach(function (seg) {
				var l = seg[0], r = seg[1];
				var width = r - l;
				var expected = 6.0 * scale; /* 5 glyph + 1 spacing */
				if (width > 6.5 * scale) {
					var k = Math.max(Math.round(width / expected), 2);
					for (var i = 0; i < k; i++) {
						cells.push([l + Math.floor((r - l) * i / k),
							l + Math.floor((r - l) * (i + 1) / k)]);
					}
				} else cells.push([l, r]);
			});
			var line = '', prevRight = null;
			cells.forEach(function (cellSeg) {
				var l = cellSeg[0], r = cellSeg[1];
				var inkCount = 0;
				for (var iy = bandTop; iy < bottom; iy++) {
					for (var ix = l; ix < r; ix++) {
						if (ink[iy * w + ix]) inkCount++;
					}
				}
				if (inkCount < 3) return;
				if (prevRight !== null && l - prevRight > 2.5 * scale &&
					line.length > 0) line += ' ';
				prevRight = r;
				/* Normalize to 5x7: pad segment to 5*scale wide,
				 * centred, rows = full line band. */
				var cellW = 5.0 * scale;
				var centerX = (l + r) / 2;
				var x0 = centerX - cellW / 2;
				var cell = new Array(35);
				for (var gy = 0; gy < 7; gy++) {
					for (var gx = 0; gx < 5; gx++) {
						var sx0 = x0 + gx * scale;
						var sy0 = bandTop + gy * scale;
						var hit = 0, tot = 0;
						for (var py = Math.floor(sy0); py < sy0 + scale; py++) {
							for (var px = Math.floor(sx0); px < sx0 + scale; px++) {
								if (px >= 0 && py >= 0 && px < w && py < h) {
									tot++;
									if (ink[py * w + px]) hit++;
								}
							}
						}
						cell[gy * 5 + gx] = tot > 0 && hit * 2 >= tot ? 1 : -1;
					}
				}
				var scores = ocrTemplateScores(cell);
				/* Rust Iterator::max_by returns the LAST maximum. */
				var bestIdx = 0;
				scores.forEach(function (s, i) {
					if (s >= scores[bestIdx]) bestIdx = i;
				});
				var best = Math.fround(scores[bestIdx]);
				scoreSum += best;
				glyphCount++;
				line += best < 0.25 ? '�' : OCR_GLYPHS[bestIdx][0];
			});
			var trimmed = line.trim();
			if (trimmed.length > 0) outLines.push(trimmed);
		});
		if (glyphCount === 0 || outLines.length === 0) return null;
		var meanScore = scoreSum / glyphCount;
		return {
			text: outLines.join('\n'), glyphs: glyphCount,
			lines: outLines.length, meanScore: meanScore,
			backend: 'cpu',
			confidence: Math.fround(clamp(0.55 + 0.42 * meanScore, 0, 0.97)),
		};
	}
	/** WAV bytes (ArrayBuffer/Uint8Array) -> {samples: Float32Array-ish
	 * plain array in [-1,1], sampleRate}. PCM 8/16/24/32 + float32. */
	function decodeWav(bytes) {
		var view;
		if (bytes instanceof ArrayBuffer) view = new DataView(bytes);
		else if (ArrayBuffer.isView(bytes)) {
			view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		} else return null;
		if (view.byteLength < 44) return null;
		function tag(off) {
			return String.fromCharCode(view.getUint8(off), view.getUint8(off + 1),
				view.getUint8(off + 2), view.getUint8(off + 3));
		}
		if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
		var format = null, channels = 1, sampleRate = 0, bits = 16, dataOff = -1, dataLen = 0;
		var off = 12;
		while (off + 8 <= view.byteLength) {
			var id = tag(off);
			var size = view.getUint32(off + 4, true);
			if (id === 'fmt ') {
				format = view.getUint16(off + 8, true);
				channels = view.getUint16(off + 10, true);
				sampleRate = view.getUint32(off + 12, true);
				bits = view.getUint16(off + 22, true);
			} else if (id === 'data') {
				dataOff = off + 8;
				dataLen = Math.min(size, view.byteLength - dataOff);
			}
			off += 8 + size + (size % 2);
		}
		if (dataOff === -1 || !sampleRate || !channels) return null;
		var bytesPerSample = Math.ceil(bits / 8);
		var frames = Math.floor(dataLen / (bytesPerSample * channels));
		if (frames > 48000 * 120) frames = 48000 * 120;
		var samples = new Array(frames);
		for (var i = 0; i < frames; i++) {
			var sum = 0;
			for (var ch = 0; ch < channels; ch++) {
				var pos = dataOff + (i * channels + ch) * bytesPerSample;
				var v;
				if (format === 3 && bits === 32) v = view.getFloat32(pos, true);
				else if (bits === 8) v = (view.getUint8(pos) - 128) / 128;
				else if (bits === 16) v = view.getInt16(pos, true) / 32768;
				else if (bits === 24) {
					var raw = view.getUint8(pos) | (view.getUint8(pos + 1) << 8) |
						(view.getUint8(pos + 2) << 16);
					if (raw & 0x800000) raw -= 0x1000000;
					v = raw / 8388608;
				} else if (bits === 32) v = view.getInt32(pos, true) / 2147483648;
				else return null;
				sum += v;
			}
			samples[i] = sum / channels;
		}
		return { samples: samples, sampleRate: sampleRate };
	}
	/** Autocorrelation pitch with subharmonic guard + parabolic
	 * interpolation (pseudo_multimodal autocorr_pitch). */
	function autocorrPitch(samples, sampleRate) {
		var sr = sampleRate;
		var minLag = Math.floor(sr / 600);
		var maxLag = Math.min(Math.ceil(sr / 50), Math.floor(samples.length / 2));
		if (samples.length < 2 * minLag + 2 || maxLag <= minLag) return null;
		var m = mean(samples);
		var x = samples.map(function (s) { return s - m; });
		var energy = dot(x, x);
		if (energy <= 1e-12) return null;
		function corr(lag) {
			var sum = 0;
			for (var i = 0; i + lag < x.length; i++) sum += x[i] * x[i + lag];
			return sum / energy;
		}
		var bestLag = minLag, best = -Infinity;
		for (var lag = minLag; lag <= maxLag; lag++) {
			var c = corr(lag);
			if (c > best) { best = c; bestLag = lag; }
		}
		if (best < 0.3) return null;
		for (var l2 = minLag + 1; l2 < bestLag; l2++) {
			var c2 = corr(l2);
			if (c2 >= 0.9 * best && c2 >= corr(l2 - 1) && c2 >= corr(l2 + 1)) {
				bestLag = l2; best = c2; break;
			}
		}
		var shift = 0;
		if (bestLag > minLag && bestLag < maxLag) {
			var a = corr(bestLag - 1), b = best, c3 = corr(bestLag + 1);
			var denom = a - 2 * b + c3;
			if (Math.abs(denom) > 1e-12) shift = 0.5 * (a - c3) / denom;
		}
		return { frequency: sr / (bestLag + shift), clarity: clamp(best, 0, 1) };
	}
	/** Full audio analysis over decoded samples (VAD segments, pitch,
	 * tempo, spectral centroid). No transcription claim. */
	function analyzeAudio(samples, sampleRate) {
		if (!samples || !samples.length || !sampleRate) return null;
		var sr = sampleRate;
		var duration = samples.length / sr;
		var rms = Math.sqrt(mean(samples.map(function (s) { return s * s; })));
		var peak = samples.reduce(function (acc, s) { return Math.max(acc, Math.abs(s)); }, 0);
		var crossings = 0;
		for (var i = 1; i < samples.length; i++) {
			if ((samples[i - 1] < 0) !== (samples[i] < 0)) crossings++;
		}
		var frame = Math.max(1, Math.floor(sr * 0.020));
		var frameRms = [];
		for (var f = 0; f < samples.length; f += frame) {
			var slice = samples.slice(f, f + frame);
			frameRms.push(Math.sqrt(mean(slice.map(function (s) { return s * s; }))));
		}
		var sorted = frameRms.slice().sort(function (a, b) { return a - b; });
		var noiseFloor = sorted[Math.floor(sorted.length / 10)] || 0;
		var threshold = Math.max(noiseFloor * 4, 0.01, peak * 0.05);
		var voiced = frameRms.map(function (r) { return r > threshold; });
		var silenceFraction = voiced.length
			? voiced.filter(function (v) { return !v; }).length / voiced.length : 1;
		var runs = [], idx = 0;
		while (idx < voiced.length) {
			if (!voiced[idx]) { idx++; continue; }
			var start = idx, end = idx, gap = 0;
			while (idx < voiced.length) {
				if (voiced[idx]) { end = idx; gap = 0; }
				else if (++gap > 7) break;
				idx++;
			}
			if (end + 1 - start >= 3) runs.push([start, end + 1]);
		}
		var pitches = [];
		var segments = runs.map(function (run) {
			var seg = samples.slice(run[0] * frame, Math.min(run[1] * frame, samples.length));
			var segRms = Math.sqrt(mean(seg.map(function (s) { return s * s; })));
			var win = Math.max(64, Math.floor(sr * 0.05));
			var segPitches = [], clarity = 0;
			if (seg.length >= win) {
				for (var k = 0; k < 3; k++) {
					var off = seg.length > win ? Math.floor((seg.length - win) * k / 2) : 0;
					var found = autocorrPitch(seg.slice(off, off + win), sampleRate);
					if (found) {
						segPitches.push(found.frequency);
						clarity = Math.max(clarity, found.clarity);
					}
				}
			}
			segPitches.sort(function (a, b) { return a - b; });
			var pitch = segPitches.length ? segPitches[Math.floor(segPitches.length / 2)] : null;
			if (pitch !== null) pitches.push(pitch);
			return {
				startSec: run[0] * 0.020, endSec: run[1] * 0.020, rms: segRms,
				pitchHz: pitch, pitchClarity: clarity,
			};
		});
		pitches.sort(function (a, b) { return a - b; });
		var tempoBpm = null;
		var hop = Math.max(1, Math.floor(sr * 0.010));
		var env = [];
		for (var e = 0; e < samples.length; e += hop) {
			var chunk = samples.slice(e, e + hop);
			env.push(mean(chunk.map(function (s) { return s * s; })));
		}
		var onset = [];
		for (var o = 1; o < env.length; o++) onset.push(Math.max(env[o] - env[o - 1], 0));
		if (onset.length > 160) {
			var onsetMean = mean(onset);
			var centered = onset.map(function (v) { return v - onsetMean; });
			var onsetEnergy = dot(centered, centered);
			var bestLag = -1, bestCorr = -Infinity;
			if (onsetEnergy > 1e-12) {
				for (var lag = 30; lag <= 150 && lag < centered.length; lag++) {
					var csum = 0;
					for (var j = 0; j + lag < centered.length; j++) {
						csum += centered[j] * centered[j + lag];
					}
					var c = csum / onsetEnergy;
					if (c > bestCorr) { bestCorr = c; bestLag = lag; }
				}
			}
			if (bestLag > 0 && bestCorr > 0.25) tempoBpm = 60 / (bestLag * 0.010);
		}
		var centroid = null;
		var n = Math.min(samples.length, 4096);
		if (n >= 256) {
			var startAt = Math.floor((samples.length - n) / 2);
			var slice2 = samples.slice(startAt, startAt + n);
			var windowed = slice2.map(function (s, j) {
				return s * (0.5 - 0.5 * Math.cos(2 * Math.PI * j / (n - 1)));
			});
			var mags = fft(windowed);
			var num = 0, den = 0;
			for (var bin = 1; bin < mags.length / 2; bin++) {
				var mag = Math.hypot(mags[bin].re, mags[bin].im);
				num += mag * bin * sr / mags.length;
				den += mag;
			}
			if (den > 1e-9) centroid = num / den;
		}
		return {
			sampleRate: sampleRate, durationSec: duration, rms: rms, peak: peak,
			dbfs: rms > 0 ? 20 * Math.log10(rms) : -120,
			zeroCrossingRate: crossings / Math.max(duration, 1e-9),
			silenceFraction: silenceFraction, segments: segments,
			medianPitchHz: pitches.length ? pitches[Math.floor(pitches.length / 2)] : null,
			tempoBpm: tempoBpm, spectralCentroidHz: centroid,
		};
	}
	/** Frame-diff / scene-cut analysis over decoded frames. */
	function analyzeFrames(frames) {
		if (!frames || frames.length < 2 || frames.length > 64) return null;
		var imgs = frames.map(imagePixels);
		if (imgs.some(function (img) { return !img; })) return null;
		var grids = imgs.map(function (img) { return downsampleGray(img, 32, 32); });
		var diffs = [];
		for (var i = 1; i < grids.length; i++) {
			diffs.push(mean(grids[i].map(function (v, j) {
				return Math.abs(v - grids[i - 1][j]);
			})));
		}
		var meanDiff = mean(diffs);
		var sortedDiffs = diffs.slice().sort(function (a, b) { return a - b; });
		var medianDiff = sortedDiffs[Math.floor(sortedDiffs.length / 2)];
		var cutThreshold = Math.max(2.5 * medianDiff, 18);
		var sceneCuts = diffs.map(function (d, i) { return d > cutThreshold ? i + 2 : null; })
			.filter(function (v) { return v !== null; });
		var brightness = grids.map(function (g) { return mean(g); });
		var slope = olsSlope(brightness.map(function (_, i) { return i; }), brightness);
		return {
			frames: frames.length, frameDiffs: diffs, sceneCuts: sceneCuts,
			meanMotion: meanDiff,
			staticFraction: diffs.filter(function (d) { return d < 1; }).length / diffs.length,
			brightnessSlopePerFrame: slope,
			keyframes: [1].concat(sceneCuts),
		};
	}
	function olsSlope(xs, ys) {
		var mx = mean(xs), my = mean(ys);
		var num = 0, den = 0;
		xs.forEach(function (x, i) { num += (x - mx) * (ys[i] - my); den += (x - mx) * (x - mx); });
		return den ? num / den : 0;
	}
	/* pseudo_multimodal.rs table stack, verbatim: split_csv_line,
	 * parse_table, parse_number, column_index, numeric_column,
	 * table_qa, table_profile. */
	function splitCsvLine(line) {
		var cells = [], cur = '', inQuotes = false;
		var chars = Array.from(line);
		for (var i = 0; i < chars.length; i++) {
			var c = chars[i];
			if (c === '"' && inQuotes && chars[i + 1] === '"') {
				cur += '"'; i++;
			} else if (c === '"') inQuotes = !inQuotes;
			else if (c === ',' && !inQuotes) {
				cells.push(cur.trim()); cur = '';
			} else cur += c;
		}
		cells.push(cur.trim());
		return cells;
	}
	/** Parse a markdown pipe table or CSV/TSV text into headers+rows. */
	function parseTable(text) {
		var lines = String(text == null ? '' : text).split('\n')
			.map(function (l) { return l.trim(); }).filter(function (l) {
				return l.length > 0;
			});
		if (lines.length < 2) return null;
		var isMarkdown = lines.filter(function (l) {
			return l.startsWith('|');
		}).length >= 2;
		var parsed = [];
		lines.forEach(function (line) {
			if (isMarkdown) {
				if (!line.startsWith('|')) return;
				var cells = line.replace(/^\|+/, '').replace(/\|+$/, '')
					.split('|').map(function (c) { return c.trim(); });
				/* Separator row: ---, :---, etc. */
				if (cells.every(function (c) {
					return c.length > 0 && /^[-: ]+$/.test(c);
				})) return;
				parsed.push(cells);
			} else if (line.indexOf('\t') !== -1) {
				parsed.push(line.split('\t').map(function (c) {
					return c.trim();
				}));
			} else parsed.push(splitCsvLine(line));
		});
		if (parsed.length < 2) return null;
		var headers = parsed[0];
		if (headers.length === 0 || headers.length > 64) return null;
		var width = headers.length;
		var rows = parsed.slice(1).map(function (r) {
			var out = r.slice(0, width);
			while (out.length < width) out.push('');
			return out;
		}).slice(0, 5000);
		if (rows.length === 0) return null;
		return { headers: headers, rows: rows };
	}
	/* Rust f64::from_str: decimal/scientific/inf/NaN, no hex, no
	 * underscores, whole string. Returns null on parse failure. */
	function parseRustF64(s) {
		var t = String(s);
		if (/^[+-]?(inf(inity)?|nan)$/i.test(t)) return Number(t.replace(/inf(inity)?/i, 'Infinity'));
		if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return null;
		return Number(t);
	}
	function parseCellNumber(cell) {
		var cleaned = String(cell == null ? '' : cell).trim()
			.replace(/^\$+/, '').replace(/%+$/, '').replace(/,/g, '');
		var v = parseRustF64(cleaned);
		return v !== null && isFinite(v) ? v : null;
	}
	function byteLen(s) { return new TextEncoder().encode(s).length; }
	function tableColumnIndex(table, questionLower) {
		/* Header names contained in the question, longest first
		 * (Rust byte lengths, stable sort). For numeric questions
		 * prefer a candidate column that actually holds numbers. */
		var candidates = [];
		table.headers.forEach(function (header, i) {
			var hl = header.toLowerCase();
			if (byteLen(hl) >= 2 && questionLower.indexOf(hl) !== -1) {
				candidates.push(i);
			}
		});
		candidates.sort(function (a, b) {
			return byteLen(table.headers[b]) - byteLen(table.headers[a]);
		});
		var numericQuestion = ['sum', 'total', 'average', 'mean', 'median',
			'max', 'min', 'highest', 'lowest', 'largest', 'smallest', 'most',
			'least', 'count', 'sort', 'rank', 'top'].some(function (k) {
			return questionLower.indexOf(k) !== -1;
		});
		if (numericQuestion) {
			for (var j = 0; j < candidates.length; j++) {
				if (numericColumn(table, candidates[j]).length > 0) {
					return candidates[j];
				}
			}
		}
		return candidates.length ? candidates[0] : -1;
	}
	function numericColumn(table, col) {
		var out = [];
		table.rows.forEach(function (row, i) {
			var v = parseCellNumber(row[col] == null ? '' : row[col]);
			if (v !== null) out.push({ row: i, value: v });
		});
		return out;
	}
	/** Exact table QA over markdown/CSV: counts, aggregates, argmax,
	 * lookup by row key, filtered counts, ranking, column listing.
	 * Unrecognized questions decline (null), never guess. Phrasing
	 * and branch order are Rust table_qa verbatim. */
	function tableQa(table, question) {
		var q = String(question).toLowerCase().trim().replace(/\?+$/, '');
		if (q.indexOf('how many rows') !== -1 ||
			q.indexOf('number of rows') !== -1 || q === 'rows') {
			return table.rows.length + ' rows';
		}
		if (q.indexOf('how many columns') !== -1 ||
			q.indexOf('number of columns') !== -1) {
			return table.headers.length + ' columns: ' +
				table.headers.join(', ');
		}
		var col = tableColumnIndex(table, q);
		if (col === -1) return null;
		var header = table.headers[col];
		var nums = numericColumn(table, col);
		/* Filtered count: "count where score > 80". */
		if (q.indexOf('count') !== -1 || q.indexOf('how many') !== -1) {
			var ops = ['>=', '<=', '>', '<', '='];
			for (var oi = 0; oi < ops.length; oi++) {
				var op = ops[oi];
				var pos = q.indexOf(op);
				if (pos === -1) continue;
				var target = parseRustF64(q.slice(pos + op.length).trim());
				if (target === null) continue;
				var count = nums.filter(function (entry) {
					var v = entry.value;
					return op === '>=' ? v >= target : op === '<=' ? v <= target
						: op === '>' ? v > target : op === '<' ? v < target
						: Math.abs(v - target) < 1e-9;
				}).length;
				return count + ' of ' + table.rows.length + ' rows have ' +
					header + ' ' + op + ' ' + mmFmtNum(target);
			}
		}
		if (nums.length > 0) {
			var values = nums.map(function (e) { return e.value; });
			var sum = values.reduce(function (a, b) { return a + b; }, 0);
			if (q.indexOf('sum') !== -1 || q.indexOf('total') !== -1) {
				return 'sum of ' + header + ' = ' + mmFmtNum(sum);
			}
			if (q.indexOf('average') !== -1 || q.indexOf('mean') !== -1) {
				return 'average ' + header + ' = ' +
					mmFmtNum(sum / values.length);
			}
			if (q.indexOf('median') !== -1) {
				var sorted = values.slice().sort(function (a, b) { return a - b; });
				return 'median ' + header + ' = ' + mmFmtNum(medianSorted(sorted));
			}
			var wantsMax = q.indexOf('max') !== -1 ||
				q.indexOf('highest') !== -1 || q.indexOf('largest') !== -1 ||
				q.indexOf('most') !== -1 || q.indexOf('top') !== -1;
			var wantsMin = q.indexOf('min') !== -1 ||
				q.indexOf('lowest') !== -1 || q.indexOf('smallest') !== -1 ||
				q.indexOf('least') !== -1;
			if (q.indexOf('sort') !== -1 || q.indexOf('rank') !== -1) {
				var ranked = nums.slice().sort(function (a, b) {
					return b.value - a.value;
				});
				var list = ranked.slice(0, 10).map(function (entry) {
					return table.rows[entry.row][0] + ' (' +
						mmFmtNum(entry.value) + ')';
				}).join(', ');
				return 'ranked by ' + header + ' descending: ' + list;
			}
			if (wantsMax || wantsMin) {
				/* Rust max_by: last maximum wins; min_by: first minimum. */
				var best = nums[0];
				nums.forEach(function (entry) {
					if (wantsMax ? entry.value >= best.value
						: entry.value < best.value) best = entry;
				});
				if (q.indexOf('which') !== -1 || q.indexOf('who') !== -1 ||
					q.indexOf('what row') !== -1) {
					return table.rows[best.row][0] + ' has the ' +
						(wantsMax ? 'highest' : 'lowest') + ' ' + header +
						': ' + mmFmtNum(best.value);
				}
				return (wantsMax ? 'maximum' : 'minimum') + ' ' + header +
					' = ' + mmFmtNum(best.value) + ' (' +
					table.rows[best.row][0] + ')';
			}
		}
		if (q.indexOf('list') !== -1) {
			var listed = table.rows.slice(0, 50).map(function (r) {
				return r[col];
			}).join(', ');
			return header + ': ' + listed;
		}
		/* Lookup: "what is the score for Alice" / "score of Alice". */
		var markers = [' for ', ' of ', ' where '];
		for (var mi = 0; mi < markers.length; mi++) {
			var marker = markers[mi];
			var mpos = q.lastIndexOf(marker);
			if (mpos === -1) continue;
			var key = q.slice(mpos + marker.length).trim();
			if (byteLen(key) < 2) continue;
			for (var r = 0; r < table.rows.length; r++) {
				var row = table.rows[r];
				for (var ci = 0; ci < row.length; ci++) {
					if (ci !== col && row[ci].toLowerCase() === key) {
						return header + ' for ' + row[ci] + ' = ' + row[col];
					}
				}
			}
			/* key=value form against any column. */
			var eq = key.indexOf('=');
			if (eq !== -1) {
				var k = key.slice(0, eq).trim();
				var v2 = key.slice(eq + 1).trim();
				var kcol = -1;
				table.headers.forEach(function (hd, hi) {
					if (kcol === -1 && hd.toLowerCase() === k) kcol = hi;
				});
				if (kcol !== -1) {
					for (var r2 = 0; r2 < table.rows.length; r2++) {
						if (table.rows[r2][kcol].toLowerCase() === v2) {
							return header + ' where ' + table.headers[kcol] +
								' = ' + table.rows[r2][kcol] + ' is ' +
								table.rows[r2][col];
						}
					}
				}
			}
		}
		return null;
	}
	/** Rust table_profile text verbatim. */
	function tableProfile(table) {
		var parts = [table.rows.length + ' rows x ' + table.headers.length +
			' columns (' + table.headers.join(', ') + ')'];
		table.headers.forEach(function (header, col) {
			var nums = numericColumn(table, col).map(function (e) {
				return e.value;
			});
			var missing = table.rows.filter(function (row) {
				return !(row[col] || '').trim();
			}).length;
			if (nums.length * 2 >= table.rows.length && nums.length > 0) {
				var mean = nums.reduce(function (s, v) { return s + v; }, 0) /
					nums.length;
				parts.push(header + ': numeric, min ' +
					mmFmtNum(Math.min.apply(null, nums)) + ', max ' +
					mmFmtNum(Math.max.apply(null, nums)) + ', mean ' +
					mmFmtNum(mean) + ', ' + missing + ' missing');
			} else {
				var distinct = new Set(table.rows.map(function (row) {
					return row[col];
				})).size;
				parts.push(header + ': text, ' + distinct + ' distinct, ' +
					missing + ' missing');
			}
		});
		return parts.join('; ');
	}
	/** Extract a labelled numeric series from ASCII bars, SVG rects, or
	 * a two-column table. [{label, value}] or null. */
	function extractChartSeries(text) {
		var s = String(text || '');
		if (s.indexOf('<svg') !== -1 || s.indexOf('<rect') !== -1) {
			var series = [], label = '';
			var tokenRe = /<text[^>]*>([^<]+)<\/text>|<rect[^>]*\bheight="([\d.]+)"/g;
			var m;
			while ((m = tokenRe.exec(s)) !== null) {
				if (m[1] !== undefined) label = m[1].trim();
				else if (label) { series.push({ label: label, value: parseFloat(m[2]) }); label = ''; }
			}
			if (series.length >= 2) return series;
		}
		var ascii = [];
		s.split('\n').forEach(function (line) {
			var barCount = (line.match(/[#*█▓▒░]/g) || []).length;
			if (barCount >= 1 && (line.indexOf('|') !== -1 || line.indexOf(':') !== -1)) {
				var splitAt = line.indexOf('|') !== -1 ? line.indexOf('|') : line.indexOf(':');
				var label = line.slice(0, splitAt).trim();
				var rest = line.slice(splitAt + 1);
				var numMatch = rest.match(/-?\d+(?:\.\d+)?\s*$/);
				ascii.push({ label: label, value: numMatch ? parseFloat(numMatch[0]) : barCount });
			}
		});
		if (ascii.length >= 2) return ascii;
		var table = parseTable(s);
		if (table && table.headers.length >= 2) {
			var rows = table.rows.map(function (row) {
				return { label: row[0], value: parseCellNumber(row[1] || '') };
			}).filter(function (entry) { return entry.value !== null; });
			if (rows.length >= 2) return rows;
		}
		return null;
	}
	/** Extractive document QA: best-overlap verbatim sentence. */
	function documentQa(documentText, question) {
		var sentences = splitSentencesMin(documentText, 10);
		if (!sentences.length) return null;
		var qWords = new Set(nlpContentWords(question).map(porterStem));
		if (!qWords.size) return null;
		var best = null, bestScore = 0;
		sentences.forEach(function (sentence) {
			var sWords = new Set(nlpContentWords(sentence).map(porterStem));
			var shared = 0;
			qWords.forEach(function (w) { if (sWords.has(w)) shared++; });
			var score = shared / qWords.size;
			if (score > bestScore) { bestScore = score; best = sentence; }
		});
		if (!best || bestScore < 0.34) return null;
		return { answer: best, coverage: bestScore };
	}
	/* ---------------- pseudo_more_media.rs ---------------- */
	function parseMatrix(text) {
		var rows = String(text || '').split(/[;\n]/).map(function (line) {
			return parseNumberList(line);
		}).filter(function (r) { return r.length; });
		if (!rows.length) return null;
		var width = rows[0].length;
		if (rows.some(function (r) { return r.length !== width; })) return null;
		return rows;
	}
	function sobelMagnitudes(img) {
		var h = img.length, w = h ? img[0].length : 0;
		var out = img.map(function (row) { return row.map(function () { return 0; }); });
		for (var y = 1; y < h - 1; y++) {
			for (var x = 1; x < w - 1; x++) {
				var gx = -img[y - 1][x - 1] - 2 * img[y][x - 1] - img[y + 1][x - 1] +
					img[y - 1][x + 1] + 2 * img[y][x + 1] + img[y + 1][x + 1];
				var gy = -img[y - 1][x - 1] - 2 * img[y - 1][x] - img[y - 1][x + 1] +
					img[y + 1][x - 1] + 2 * img[y + 1][x] + img[y + 1][x + 1];
				out[y][x] = Math.hypot(gx, gy);
			}
		}
		return out;
	}
	function edgeStats(img) {
		var mags = sobelMagnitudes(img);
		var h = img.length, w = h ? img[0].length : 0;
		var interior = Math.max((h - 2) * (w - 2), 0);
		var flat = [];
		for (var y = 1; y < h - 1; y++) {
			for (var x = 1; x < w - 1; x++) flat.push(mags[y][x]);
		}
		var max = flat.length ? Math.max.apply(null, flat) : 0;
		var threshold = max * 0.5;
		return {
			mean: interior ? mean(flat) : 0, max: max, threshold: threshold,
			edgeFraction: interior
				? flat.filter(function (v) { return v > threshold; }).length / interior : 0,
		};
	}
	/** Normalized cross-correlation template match: {row, col, score}. */
	function templateMatch(img, tpl) {
		var h = img.length, w = h ? img[0].length : 0;
		var th = tpl.length, tw = th ? tpl[0].length : 0;
		if (!th || !tw || th > h || tw > w) return null;
		var flatTpl = tpl.flat();
		var tMean = mean(flatTpl);
		var tDev = tpl.map(function (row) {
			return row.map(function (v) { return v - tMean; });
		});
		var tNorm = Math.sqrt(tDev.flat().reduce(function (s, v) { return s + v * v; }, 0));
		var best = null;
		for (var y = 0; y + th <= h; y++) {
			for (var x = 0; x + tw <= w; x++) {
				var patch = [];
				for (var dy = 0; dy < th; dy++) {
					for (var dx = 0; dx < tw; dx++) patch.push(img[y + dy][x + dx]);
				}
				var pMean = mean(patch);
				var num = 0, pNorm2 = 0, exact = true;
				for (var i = 0; i < patch.length; i++) {
					var d = patch[i] - pMean;
					num += d * tDev.flat()[i];
					pNorm2 += d * d;
					if (patch[i] !== flatTpl[i]) exact = false;
				}
				var pNorm = Math.sqrt(pNorm2);
				var score = (tNorm === 0 || pNorm === 0)
					? (exact ? 1 : 0) : num / (tNorm * pNorm);
				if (!best || score > best.score) best = { row: y, col: x, score: score };
			}
		}
		return best;
	}
	/** Goertzel spectral magnitudes, bins 0..n/2. */
	function spectralMagnitudes(samples) {
		var n = samples.length;
		if (!n) return [];
		var m = mean(samples);
		var out = [];
		for (var k = 0; k <= Math.floor(n / 2); k++) {
			var w = 2 * Math.PI * k / n;
			var coeff = 2 * Math.cos(w);
			var s1 = 0, s2 = 0;
			for (var i = 0; i < n; i++) {
				var s = (samples[i] - m) + coeff * s1 - s2;
				s2 = s1; s1 = s;
			}
			var power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
			out.push(Math.sqrt(Math.max(power, 0)) / n);
		}
		return out;
	}
	function dominantBin(samples) {
		var mags = spectralMagnitudes(samples);
		if (mags.length < 2) return null;
		var best = 1;
		for (var i = 2; i < mags.length; i++) if (mags[i] > mags[best]) best = i;
		return best;
	}
	function spectralPeaks(samples, count) {
		var mags = spectralMagnitudes(samples);
		return mags.map(function (mag, bin) { return { bin: bin, magnitude: mag }; })
			.filter(function (entry) { return entry.bin > 0; })
			.sort(function (a, b) { return b.magnitude - a.magnitude; })
			.slice(0, count || 5);
	}
	/** 64-bit spectral-peak fingerprint: 16 bands x 4 bits (peak
	 * position in band); circular time shifts hash alike. */
	function audioFingerprint(samples) {
		var mags = spectralMagnitudes(samples).slice(1);
		if (!mags.length) return 0n;
		var strongest = Math.max.apply(null, mags);
		var hash = 0n;
		for (var band = 0; band < 16; band++) {
			var start = Math.floor(band * mags.length / 16);
			var end = Math.max(Math.floor((band + 1) * mags.length / 16), start + 1);
			var peakAt = start, peakVal = -1;
			for (var i = start; i < Math.min(end, mags.length); i++) {
				if (mags[i] > peakVal) { peakVal = mags[i]; peakAt = i; }
			}
			var bits = peakVal < strongest * 0.01
				? 0 : Math.min(15, Math.floor((peakAt - start) / Math.max(end - start, 1) * 16));
			hash |= BigInt(bits) << BigInt(band * 4);
		}
		return hash;
	}
	function fingerprintMatchScore(samplesA, samplesB) {
		var distance = hammingDistance(audioFingerprint(samplesA), audioFingerprint(samplesB));
		return 1 - distance / 64;
	}
	/** Clean CSV: trim, dedupe rows, infer types, median/mode fill.
	 * Returns {csv, report} or null. */
	function cleanCsv(input) {
		var rows = parseCsvRows(String(input || ''));
		if (rows.length < 2) return null;
		var header = rows[0].map(function (c) { return c.trim(); });
		var data = rows.slice(1).map(function (row) {
			return header.map(function (_, i) { return (row[i] || '').trim(); });
		});
		var seen = new Set(), deduped = [], duplicates = 0;
		data.forEach(function (row) {
			var key = row.join('\u0001');
			if (seen.has(key)) duplicates++;
			else { seen.add(key); deduped.push(row); }
		});
		var filled = 0;
		var types = header.map(function (_, col) {
			var values = deduped.map(function (r) { return r[col]; })
				.filter(function (v) { return v !== ''; });
			var numeric = values.length && values.every(function (v) {
				return isFinite(Number(v));
			});
			return numeric ? 'numeric' : 'text';
		});
		header.forEach(function (_, col) {
			var present = deduped.map(function (r) { return r[col]; })
				.filter(function (v) { return v !== ''; });
			var fill;
			if (types[col] === 'numeric' && present.length) {
				var sorted = present.map(Number).sort(function (a, b) { return a - b; });
				fill = String(medianSorted(sorted));
			} else if (present.length) {
				var counts = {};
				present.forEach(function (v) { counts[v] = (counts[v] || 0) + 1; });
				fill = Object.keys(counts).sort(function (a, b) {
					return counts[b] - counts[a];
				})[0];
			} else fill = '';
			deduped.forEach(function (row) {
				if (row[col] === '') { row[col] = fill; filled++; }
			});
		});
		function escape(cell) {
			return /[",\n]/.test(cell) ? '"' + cell.replace(/"/g, '""') + '"' : cell;
		}
		var csv = [header].concat(deduped).map(function (row) {
			return row.map(escape).join(',');
		}).join('\n');
		return {
			csv: csv,
			report: {
				rowsIn: data.length, rowsOut: deduped.length,
				duplicatesRemoved: duplicates, cellsFilled: filled, types: types,
			},
		};
	}
	function asciiBarChart(items, width) {
		width = width || 40;
		if (!items.length) return '';
		var max = Math.max.apply(null, items.map(function (item) {
			return Math.abs(item.value);
		}).concat([1e-9]));
		var labelWidth = Math.max.apply(null, items.map(function (item) {
			return item.label.length;
		}));
		return items.map(function (item) {
			var bars = Math.round(Math.abs(item.value) / max * width);
			return item.label.padEnd(labelWidth) + ' | ' + '#'.repeat(bars) +
				' ' + fmtNum(item.value);
		}).join('\n');
	}
	function sparkline(values) {
		if (!values.length) return '';
		var blocks = '▁▂▃▄▅▆▇█';
		var min = Math.min.apply(null, values), max = Math.max.apply(null, values);
		var span = max - min || 1;
		return values.map(function (v) {
			return blocks[Math.min(7, Math.floor((v - min) / span * 8))];
		}).join('');
	}
	function asciiLineChart(values, height) {
		height = height || 8;
		if (!values.length) return '';
		var min = Math.min.apply(null, values), max = Math.max.apply(null, values);
		var span = max - min || 1;
		var rows = [];
		for (var level = height - 1; level >= 0; level--) {
			var row = values.map(function (v) {
				var scaled = Math.floor((v - min) / span * (height - 1));
				return scaled === level ? '*' : ' ';
			}).join('');
			rows.push(row);
		}
		return rows.join('\n') + '\nmin ' + fmtNum(min) + ', max ' + fmtNum(max);
	}
	function svgBarChart(items) {
		var width = 640, barHeight = 28, gap = 8;
		var height = items.length * (barHeight + gap) + gap;
		var max = Math.max.apply(null, items.map(function (item) {
			return Math.abs(item.value);
		}).concat([1e-9]));
		function esc(s) {
			return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
				.replace(/>/g, '&gt;').replace(/"/g, '&quot;');
		}
		var parts = ['<svg xmlns="http://www.w3.org/2000/svg" width="' + width +
			'" height="' + height + '" role="img">'];
		items.forEach(function (item, i) {
			var y = gap + i * (barHeight + gap);
			var w = Math.abs(item.value) / max * (width - 220);
			parts.push('<text x="0" y="' + (y + barHeight * 0.7) + '" font-size="14">' +
				esc(item.label) + '</text>');
			parts.push('<rect x="160" y="' + y + '" width="' + w.toFixed(1) +
				'" height="' + barHeight + '" fill="#4a7ebb"/>');
			parts.push('<text x="' + (168 + w).toFixed(1) + '" y="' +
				(y + barHeight * 0.7) + '" font-size="14">' + fmtNum(item.value) + '</text>');
		});
		parts.push('</svg>');
		return parts.join('\n');
	}
	var G_EARTH = 9.81, MU_EARTH_KM = 398600.4418, EARTH_RADIUS_KM = 6371;
	function projectile(v, angleDeg, g) {
		g = g || G_EARTH;
		if (!(v > 0) || !(g > 0)) return null;
		var theta = angleDeg * Math.PI / 180;
		var vx = v * Math.cos(theta), vy = v * Math.sin(theta);
		return {
			range: vx * 2 * vy / g,
			maxHeight: vy * vy / (2 * g),
			flightTime: 2 * vy / g,
		};
	}
	function pendulumPeriod(lengthM, g) {
		g = g || G_EARTH;
		return lengthM > 0 && g > 0 ? 2 * Math.PI * Math.sqrt(lengthM / g) : null;
	}
	function freeFall(heightM, g) {
		g = g || G_EARTH;
		if (!(heightM >= 0) || !(g > 0)) return null;
		return { time: Math.sqrt(2 * heightM / g), velocity: Math.sqrt(2 * g * heightM) };
	}
	function circularOrbit(radiusKm) {
		if (!(radiusKm > 0)) return null;
		var velocity = Math.sqrt(MU_EARTH_KM / radiusKm);
		return { velocityKmS: velocity, periodMin: 2 * Math.PI * radiusKm / velocity / 60 };
	}
	/** File metadata seam: stats from a File-like object only. */
	function fileMetadataStats(file) {
		if (!file) return null;
		var size = typeof file.size === 'number' ? file.size : null;
		var units = ['B', 'KB', 'MB', 'GB'];
		var human = null;
		if (size !== null) {
			var value = size, unit = 0;
			while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
			human = value.toFixed(unit ? 1 : 0) + ' ' + units[unit];
		}
		return {
			name: file.name || null, size: size, humanSize: human,
			type: file.type || null,
			lastModified: file.lastModified
				? new Date(file.lastModified).toISOString() : null,
			extension: file.name && file.name.indexOf('.') !== -1
				? file.name.split('.').pop().toLowerCase() : null,
		};
	}

	/* ------------------------------------------------ entity_graph.rs
	 * Bounded symbolic assertion store. Append-only; incompatible
	 * claims at the same subject/relation/time bucket are reported,
	 * never overwritten. KEIMGR1 serialization byte-compatible. */
	function crc32(bytes) {
		var crc = 0xFFFFFFFF;
		for (var i = 0; i < bytes.length; i++) {
			crc ^= bytes[i];
			for (var bit = 0; bit < 8; bit++) {
				crc = (crc & 1) ? ((crc >>> 1) ^ 0xEDB88320) : (crc >>> 1);
			}
		}
		return (~crc) >>> 0;
	}
	var GRAPH_CAPS = { subject: 512, relation: 128, object: 512, source: 512, validAt: 64 };
	function graphNormalized(value) { return String(value).trim().toLowerCase(); }
	function graphSameText(a, b) { return graphNormalized(a) === graphNormalized(b); }
	function validateAssertion(assertion) {
		var fields = [['subject', GRAPH_CAPS.subject], ['relation', GRAPH_CAPS.relation],
			['object', GRAPH_CAPS.object], ['source', GRAPH_CAPS.source]];
		for (var i = 0; i < fields.length; i++) {
			var name = fields[i][0], cap = fields[i][1];
			var value = assertion[name];
			if (typeof value !== 'string' || !value.trim()) {
				return 'graph ' + name + ' must not be empty';
			}
			if (new TextEncoder().encode(value).length > cap) {
				return 'graph ' + name + ' exceeds ' + cap + ' bytes';
			}
			if (/[\u0000-\u001F\u007F]/.test(value)) {
				return 'graph ' + name + ' contains a control character';
			}
		}
		if (assertion.validAt != null) {
			var time = assertion.validAt;
			if (typeof time !== 'string' || !time.trim() ||
				new TextEncoder().encode(time).length > GRAPH_CAPS.validAt ||
				/[\u0000-\u001F\u007F]/.test(time)) {
				return 'graph valid_at must be non-empty, printable, and at most 64 bytes';
			}
		}
		if (assertion.polarity !== 'supports' && assertion.polarity !== 'refutes') {
			return 'graph polarity must be supports or refutes';
		}
		return null;
	}
	function graphSameClaim(a, b) {
		return graphSameText(a.subject, b.subject) &&
			graphSameText(a.relation, b.relation) &&
			graphSameText(a.object, b.object) &&
			a.polarity === b.polarity &&
			(a.validAt == null ? null : graphNormalized(a.validAt)) ===
				(b.validAt == null ? null : graphNormalized(b.validAt));
	}
	function graphConflicts(a, b) {
		return graphSameText(a.subject, b.subject) &&
			graphSameText(a.relation, b.relation) &&
			(a.validAt == null ? null : graphNormalized(a.validAt)) ===
				(b.validAt == null ? null : graphNormalized(b.validAt)) &&
			(!graphSameText(a.object, b.object) || a.polarity !== b.polarity);
	}
	function EntityEventGraph() { this.assertions = []; }
	EntityEventGraph.MAX_ASSERTIONS = 256;
	/** Insert without replacing. Returns {type:'inserted', index,
	 * conflictsWith} | {type:'duplicate', index}; throws on invalid. */
	EntityEventGraph.prototype.insert = function (assertion) {
		var error = validateAssertion(assertion);
		if (error) throw new Error(error);
		var stored = {
			subject: assertion.subject, relation: assertion.relation,
			object: assertion.object, polarity: assertion.polarity,
			validAt: assertion.validAt != null ? assertion.validAt : null,
			source: assertion.source,
			recordedAtUnix: assertion.recordedAtUnix || 0,
		};
		for (var i = 0; i < this.assertions.length; i++) {
			if (graphSameClaim(this.assertions[i], stored) &&
				graphSameText(this.assertions[i].source, stored.source)) {
				return { type: 'duplicate', index: i };
			}
		}
		if (this.assertions.length >= EntityEventGraph.MAX_ASSERTIONS) {
			throw new Error('graph assertion cap reached (256); no claim was changed');
		}
		var conflictsWith = [];
		this.assertions.forEach(function (old, index) {
			if (graphConflicts(old, stored)) conflictsWith.push(index);
		});
		this.assertions.push(stored);
		return {
			type: 'inserted', index: this.assertions.length - 1,
			conflictsWith: conflictsWith,
		};
	};
	EntityEventGraph.prototype.query = function (subject, relation, object, validAt) {
		var found = [];
		this.assertions.forEach(function (item, index) {
			if (subject != null && !graphSameText(subject, item.subject)) return;
			if (relation != null && !graphSameText(relation, item.relation)) return;
			if (object != null && !graphSameText(object, item.object)) return;
			if (validAt != null &&
				(item.validAt == null || !graphSameText(item.validAt, validAt))) return;
			found.push(index);
		});
		var assertions = this.assertions;
		found.sort(function (a, b) {
			return assertions[b].recordedAtUnix - assertions[a].recordedAtUnix || a - b;
		});
		return found;
	};
	/** Support-only paths as assertion-index lists; capped at 4 hops,
	 * 16 paths, 4096 edge inspections. */
	EntityEventGraph.prototype.pathsBetween = function (subject, object, maxHops) {
		if (!String(subject).trim() || !String(object).trim() || !maxHops) return [];
		var paths = [], path = [], visited = new Set([graphNormalized(subject)]);
		var budget = { left: 4096 };
		var assertions = this.assertions;
		function visit(current, remaining) {
			if (!remaining || paths.length >= 16 || !budget.left) return;
			for (var index = 0; index < assertions.length; index++) {
				if (!budget.left || paths.length >= 16) break;
				budget.left--;
				var assertion = assertions[index];
				if (assertion.polarity !== 'supports' ||
					!graphSameText(assertion.subject, current)) continue;
				var next = graphNormalized(assertion.object);
				if (graphSameText(assertion.object, object)) {
					paths.push(path.concat([index]));
				} else if (remaining > 1 && !visited.has(next)) {
					visited.add(next);
					path.push(index);
					visit(assertion.object, remaining - 1);
					path.pop();
					visited.delete(next);
				}
			}
		}
		visit(subject, Math.min(maxHops, 4));
		return paths;
	};
	EntityEventGraph.prototype.queryAsOf = function (subject, relation, asOf) {
		var latest = null;
		this.assertions.forEach(function (claim) {
			if (subject != null && !graphSameText(subject, claim.subject)) return;
			if (relation != null && !graphSameText(relation, claim.relation)) return;
			if (claim.validAt != null && claim.validAt <= asOf &&
				(latest === null || claim.validAt > latest)) latest = claim.validAt;
		});
		return latest === null ? [] : this.query(subject, relation, null, latest);
	};
	EntityEventGraph.prototype.conflictsWith = function (index) {
		var assertion = this.assertions[index];
		if (!assertion) return [];
		var out = [];
		this.assertions.forEach(function (other, otherIndex) {
			if (otherIndex !== index && graphConflicts(assertion, other)) out.push(otherIndex);
		});
		return out;
	};
	EntityEventGraph.prototype.conflictPairCount = function () {
		var pairs = 0;
		for (var i = 0; i < this.assertions.length; i++) {
			for (var j = i + 1; j < this.assertions.length; j++) {
				if (graphConflicts(this.assertions[i], this.assertions[j])) pairs++;
			}
		}
		return pairs;
	};
	EntityEventGraph.prototype.toBytes = function () {
		var encoder = new TextEncoder();
		var chunks = [];
		function pushBytes(bytes) { chunks.push(bytes); }
		function pushU32(value) {
			var buf = new Uint8Array(4);
			new DataView(buf.buffer).setUint32(0, value, true);
			pushBytes(buf);
		}
		function pushStr(value) {
			var bytes = encoder.encode(value);
			pushU32(bytes.length);
			pushBytes(bytes);
		}
		pushBytes(encoder.encode('KEIMGR1\0'));
		pushU32(1);
		pushU32(this.assertions.length);
		this.assertions.forEach(function (assertion) {
			pushStr(assertion.subject);
			pushStr(assertion.relation);
			pushStr(assertion.object);
			pushBytes(new Uint8Array([assertion.polarity === 'supports' ? 0 : 1]));
			if (assertion.validAt != null) {
				pushBytes(new Uint8Array([1]));
				pushStr(assertion.validAt);
			} else pushBytes(new Uint8Array([0]));
			pushStr(assertion.source);
			var buf = new Uint8Array(8);
			new DataView(buf.buffer).setBigUint64(0, BigInt(assertion.recordedAtUnix), true);
			pushBytes(buf);
		});
		var bodyLength = chunks.reduce(function (s, c) { return s + c.length; }, 0);
		var body = new Uint8Array(bodyLength);
		var offset = 0;
		chunks.forEach(function (chunk) { body.set(chunk, offset); offset += chunk.length; });
		var out = new Uint8Array(bodyLength + 4);
		out.set(body, 0);
		new DataView(out.buffer).setUint32(bodyLength, crc32(body), true);
		return out;
	};
	EntityEventGraph.fromBytes = function (bytes) {
		if (!bytes || bytes.length < 20 || bytes.length > 1024 * 1024) {
			throw new Error('graph payload size is invalid');
		}
		var body = bytes.slice(0, bytes.length - 4);
		var expected = new DataView(bytes.buffer, bytes.byteOffset + bytes.length - 4, 4)
			.getUint32(0, true);
		if (crc32(body) !== expected) throw new Error('graph checksum mismatch');
		var position = 0;
		function take(count) {
			if (position + count > body.length) throw new Error('truncated graph payload');
			var value = body.slice(position, position + count);
			position += count;
			return value;
		}
		function readU32() {
			return new DataView(take(4).buffer).getUint32(0, true);
		}
		function readString(cap) {
			var length = readU32();
			if (length > cap) throw new Error('graph string exceeds cap');
			try {
				return new TextDecoder('utf-8', { fatal: true }).decode(take(length));
			} catch (e) {
				throw new Error('graph contains invalid UTF-8');
			}
		}
		var magic = new TextDecoder().decode(take(8));
		if (magic !== 'KEIMGR1\0') throw new Error('bad graph magic');
		var version = readU32();
		if (version !== 1) throw new Error('unsupported graph version ' + version);
		var count = readU32();
		if (count > EntityEventGraph.MAX_ASSERTIONS) {
			throw new Error('graph assertion count exceeds cap');
		}
		var graph = new EntityEventGraph();
		for (var i = 0; i < count; i++) {
			var subject = readString(GRAPH_CAPS.subject);
			var relation = readString(GRAPH_CAPS.relation);
			var object = readString(GRAPH_CAPS.object);
			var polarityByte = take(1)[0];
			if (polarityByte > 1) throw new Error('graph has invalid polarity');
			var timeTag = take(1)[0];
			var validAt = null;
			if (timeTag === 1) validAt = readString(GRAPH_CAPS.validAt);
			else if (timeTag !== 0) throw new Error('graph has invalid time tag');
			var source = readString(GRAPH_CAPS.source);
			var recorded = Number(new DataView(take(8).buffer).getBigUint64(0, true));
			var outcome = graph.insert({
				subject: subject, relation: relation, object: object,
				polarity: polarityByte === 0 ? 'supports' : 'refutes',
				validAt: validAt, source: source, recordedAtUnix: recorded,
			});
			if (outcome.type === 'duplicate') {
				throw new Error('graph contains duplicate assertions');
			}
		}
		if (position !== body.length) throw new Error('graph has trailing bytes');
		return graph;
	};
	/* ------------------------------------------------ pseudo_brain.rs
	 * pending parts. Core Brain.process/CfC/DEQ/Titans/ESN/hypernet/
	 * calibration are reused from stanpress-ai.js when present; the
	 * HDC fallback below is formula-identical to core/Rust so the
	 * module also works standalone. */
	var BRAIN_DIM = 32;
	function denseInit(i, scale) {
		return (Math.sin(i * 0.618034) + Math.cos(i * 0.31831)) * 0.5 * scale;
	}
	/* Unicode-safe truncation (JS char-boundary equivalent of
	 * KeimKern's byte-slice panics): fixed .slice(0, n) can split a
	 * surrogate pair and leave a lone surrogate. */
	function truncateSafe(text, max) {
		var out = String(text == null ? '' : text);
		if (out.length <= max) return out;
		out = out.slice(0, max);
		var c = out.charCodeAt(out.length - 1);
		if (c >= 0xD800 && c <= 0xDBFF) out = out.slice(0, -1);
		return out;
	}
	function tailSafe(text, max) {
		var out = String(text == null ? '' : text);
		if (out.length <= max) return out;
		out = out.slice(out.length - max);
		var c = out.charCodeAt(0);
		if (c >= 0xDC00 && c <= 0xDFFF) out = out.slice(1);
		return out;
	}
	function brainTokenize(text) {
		return String(text || '').toLowerCase().split(/[^a-z0-9\u00C0-\uFFFF]+/)
			.filter(Boolean);
	}
	function tokenHv32(token) {
		if (Core && Core.tokenHv) return Array.from(Core.tokenHv(token));
		var h = 0xcbf29ce484222325n;
		var bytes = new TextEncoder().encode(token);
		bytes.forEach(function (b) {
			h ^= BigInt(b);
			h = (h * 0x100000001b3n) & MASK64;
		});
		var v = new Array(BRAIN_DIM);
		for (var i = 0; i < BRAIN_DIM; i++) {
			var z = (h + BigInt(i) * 0x9e3779b97f4a7c15n) & MASK64;
			z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
			v[i] = (z >> 63n) === 0n ? 1 : -1;
		}
		return v;
	}
	function bundle32(text) {
		if (Core && Core.bundle) return Array.from(Core.bundle(text));
		var toks = brainTokenize(text);
		var v = new Array(BRAIN_DIM).fill(0);
		if (!toks.length) return v;
		toks.forEach(function (token) {
			var hv = tokenHv32(token);
			for (var i = 0; i < BRAIN_DIM; i++) v[i] += hv[i];
		});
		var norm = Math.sqrt(dot(v, v)) || 1;
		return v.map(function (x) { return x / norm; });
	}
	function cosine32(a, b) { return dot(a, b); }
	/** Elastic capacity: orthogonal neurons added only under persistent
	 * verified surprise (streak >= 3, cap 32). */
	function Widening() { this.extra = []; this.streak = 0; }
	Widening.prototype.observeSurprise = function (surprise, verified) {
		if (verified && surprise > 0.25) this.streak++;
		else this.streak = 0;
		if (this.streak >= 3 && this.extra.length < 32) {
			var v = new Array(BRAIN_DIM);
			for (var i = 0; i < BRAIN_DIM; i++) {
				v[i] = denseInit(this.extra.length * BRAIN_DIM + i + 32452843, 1.0);
			}
			this.extra.forEach(function (e) {
				var d = dot(v, e);
				for (var j = 0; j < BRAIN_DIM; j++) v[j] -= d * e[j];
			});
			var norm = Math.max(Math.sqrt(dot(v, v)), 1e-6);
			this.extra.push(v.map(function (x) { return x / norm; }));
			this.streak = 0;
			return true;
		}
		return false;
	};
	Widening.prototype.project = function (x) {
		return this.extra.map(function (e) { return dot(e, x); });
	};
	/** Predictive-coding local update; returns pre-update MSE. */
	function predictiveCodingStep(state, target, lr, negative) {
		var sign = negative ? -1 : 1;
		var err = 0;
		for (var i = 0; i < state.length; i++) {
			var e = target[i] - state[i];
			err += e * e;
			state[i] += sign * lr * e;
		}
		return err / state.length;
	}
	/** Verified-trace distillation into ESN/Titans (core classes when
	 * available; records + recall work regardless). */
	function TeacherDistiller(esn, titans, onVerified) {
		this.records = [];
		this.anchors = [];
		this.rejectedUnverified = 0;
		this.esn = esn || null;
		this.titans = titans || null;
		/* Verified-trace hook (Chimera trainVerified: SuLoRA
		 * subspaces + all branches + Titans from verified QA). */
		this.onVerified = onVerified || null;
	}
	TeacherDistiller.prototype.ingest = function (record) {
		if (!record.verified) { this.rejectedUnverified++; return false; }
		var x = bundle32(record.prompt), y = bundle32(record.response);
		if (this.esn) this.esn.train(x, y);
		if (this.onVerified) this.onVerified(x, y, record);
		else if (this.titans) this.titans.write(x, y, 0);
		if (this.anchors.length && this.esn) {
			var anchor = this.anchors[0];
			this.esn.train(bundle32(anchor.prompt), bundle32(anchor.response));
		}
		if (this.anchors.length < 100) this.anchors.push(record);
		this.records.push(record);
		return true;
	};
	TeacherDistiller.prototype.recall = function (prompt, threshold) {
		var q = bundle32(prompt);
		var best = null;
		this.records.forEach(function (record) {
			var score = cosine32(q, bundle32(record.prompt));
			if (score >= threshold && (!best || score > best.score)) {
				best = { response: record.response, score: score };
			}
		});
		return best;
	};
	function NegativeMemory() { this.entries = []; }
	NegativeMemory.prototype.recordFailure = function (context, action) {
		this.entries.push({ context: bundle32(context), action: action });
		if (this.entries.length > 512) this.entries.shift();
	};
	NegativeMemory.prototype.repulsion = function (context, action) {
		var q = bundle32(context);
		return this.entries.filter(function (entry) { return entry.action === action; })
			.reduce(function (acc, entry) {
				return Math.max(acc, Math.max(cosine32(q, entry.context), 0));
			}, 0);
	};
	function RsiLoop() { this.promoted = []; this.rejected = 0; this.cycles = 0; }
	RsiLoop.prototype.cycle = function (candidate, verify, regressionOk) {
		this.cycles++;
		if (verify(candidate) && regressionOk()) {
			this.promoted.push(candidate);
			return true;
		}
		this.rejected++;
		return false;
	};
	function SkillGraph() { this.skills = {}; this.uses = {}; }
	SkillGraph.prototype.learn = function (name, steps) {
		if (steps.length >= 2) this.skills[name] = steps.slice();
	};
	SkillGraph.prototype.expand = function (name) {
		var skills = this.skills;
		var out = [];
		function go(current, depth) {
			if (depth > 8) return false;
			var steps = skills[current];
			if (!steps) return false;
			for (var i = 0; i < steps.length; i++) {
				if (skills[steps[i]]) {
					if (!go(steps[i], depth + 1)) return false;
				} else out.push(steps[i]);
			}
			return true;
		}
		if (go(name, 0)) {
			this.uses[name] = (this.uses[name] || 0) + 1;
			return out;
		}
		return null;
	};
	var AGENT_ROLES = ['planner', 'coder', 'verifier', 'ideator', 'critic'];
	function allocateAgents(roles, chimeraStateBytes) {
		return roles.map(function (role) {
			var roleIndex = typeof role === 'number' ? role : AGENT_ROLES.indexOf(role);
			var vector = new Array(16);
			for (var i = 0; i < 16; i++) {
				vector[i] = denseInit(roleIndex * 16 + i + 49979687, 1.0);
			}
			return {
				role: AGENT_ROLES[roleIndex] || role,
				stateBytes: chimeraStateBytes + 16 * 4, roleVector: vector,
			};
		});
	}
	/** HDC conceptual blending: bind + superpose, normalized. */
	function hdcBlend(a, b) {
		var va = bundle32(a), vb = bundle32(b);
		var out = va.map(function (v, i) { return v * vb[i] + 0.5 * (v + vb[i]); });
		var norm = Math.max(Math.sqrt(dot(out, out)), 1e-6);
		return {
			vector: out.map(function (v) { return v / norm; }),
			similarity: cosine32(va, vb),
		};
	}
	function MapElites() { this.cells = {}; }
	MapElites.prototype.insert = function (text, quality) {
		var toks = brainTokenize(text);
		var tone = toks.filter(function (t) {
			return ['warm', 'bright', 'gentle', 'bold'].indexOf(t) !== -1;
		}).length % 4;
		var structure = Math.floor(toks.length / 8) % 4;
		var key = tone + ',' + structure;
		var cell = this.cells[key];
		if (!cell || quality > cell.quality) {
			this.cells[key] = { text: text, quality: quality, tone: tone, structure: structure };
			return true;
		}
		return false;
	};
	var CLICHES = [["in today's world", 'now'], ['at the end of the day', 'ultimately'],
		['it is important to note that', ''], ['delve into', 'examine'],
		['a wide range of', 'many'], ['in conclusion', 'so']];
	function denoisingRewrite(text, passes) {
		var out = String(text);
		var count = clamp(passes == null ? 4 : passes, 1, 8);
		for (var pass = 0; pass < count; pass++) {
			var changed = false;
			CLICHES.forEach(function (pair) {
				/* Case-insensitive search on the ORIGINAL string: an
				 * index taken from a lowercased copy is not valid in
				 * the original when lowercasing changes length
				 * (U+0130 lowercases to two code units), which could
				 * cut mid-character. */
				var m = new RegExp(pair[0].replace(/[.*+?^${}()|[\]\\]/g,
					'\\$&'), 'i').exec(out);
				if (m) {
					out = out.slice(0, m.index) + pair[1] +
						out.slice(m.index + m[0].length);
					changed = true;
				}
			});
			out = out.split(/\s+/).filter(Boolean).join(' ');
			if (!changed) break;
		}
		return out;
	}
	function analogicalSkeleton(sentences) {
		return sentences.map(function (sentence, i) {
			var lower = sentence.toLowerCase();
			if (lower.indexOf('like ') !== -1 || lower.indexOf('as if') !== -1) return 'analogy';
			if (i === 0) return 'hook';
			if (i + 1 === sentences.length) return 'synthesis';
			return 'claim';
		});
	}
	function analogicalRepopulate(skeleton, material) {
		return skeleton.map(function (slot, i) {
			return '[' + slot + '] ' + (material[i] || '');
		});
	}
	function scratchpadMicrocall(query) {
		var toks = String(query).split(/\s+/);
		for (var i = 0; i + 2 < toks.length; i++) {
			var a = Number(toks[i]), b = Number(toks[i + 2]);
			if (!isFinite(a) || !isFinite(b) || toks[i] === '' || toks[i + 2] === '') continue;
			var op = toks[i + 1], result;
			if (op === '+') result = a + b;
			else if (op === '-') result = a - b;
			else if (op === '*' || op === 'x') result = a * b;
			else if (op === '/' && b !== 0) result = a / b;
			else continue;
			return { text: toks[i] + ' ' + op + ' ' + toks[i + 2] + ' = ' + result, value: result };
		}
		return null;
	}
	function styleProfile(query) {
		var q = String(query).toLowerCase();
		var formal = ['please provide', 'formally', 'professional', 'report', 'specification']
			.filter(function (w) { return q.indexOf(w) !== -1; }).length;
		var casual = ['hey', 'hi ', 'thanks', 'cool', 'yeah', 'btw', 'lol']
			.filter(function (w) { return q.indexOf(w) !== -1; }).length;
		var technical = ['code', 'rust', 'function', 'api', 'error', 'compile',
			'algorithm', 'json'].some(function (w) { return q.indexOf(w) !== -1; });
		var brief = ['briefly', 'short', 'tldr', 'one line', 'quick']
			.some(function (w) { return q.indexOf(w) !== -1; });
		var deep = ['explain', 'in depth', 'detail', 'why', 'how does']
			.some(function (w) { return q.indexOf(w) !== -1; });
		return {
			formality: clamp(0.35 + 0.18 * formal - 0.12 * casual, 0.05, 0.95),
			warmth: clamp(0.6 + 0.1 * casual, 0.2, 0.95),
			verbosity: brief ? 0.2 : deep ? 0.8 : 0.5,
			technical: technical,
		};
	}
	function DiscourseState() {
		this.entities = [];
		this.lastPlan = null;
		this.turns = 0;
	}
	DiscourseState.prototype.observe = function (text) {
		var self = this;
		String(text).split(/\s+/).forEach(function (word) {
			var clean = word.replace(/[^A-Za-z0-9\u00C0-\uFFFF-]/g, '');
			if (clean.length > 2 && /^[A-Z]/.test(clean) && /[a-z]/.test(clean.slice(1)) &&
				['The', 'This', 'That', 'What', 'How', 'Why', 'When', 'Please']
					.indexOf(clean) === -1) {
				self.entities = self.entities.filter(function (e) { return e !== clean; });
				self.entities.unshift(clean);
			}
		});
		this.entities = this.entities.slice(0, 16);
	};
	DiscourseState.prototype.resolveCoreference = function (query) {
		var entity = this.entities[0];
		if (!entity) return null;
		var lower = String(query).toLowerCase();
		var pronouns = [' it ', ' that ', ' this ', ' them ', ' those '];
		for (var i = 0; i < pronouns.length; i++) {
			if (lower.indexOf(pronouns[i]) !== -1) {
				return {
					text: String(query).replace(pronouns[i].trim(), entity),
					entity: entity,
				};
			}
		}
		if (lower.startsWith('what about it')) {
			return { text: String(query).replace('it', entity), entity: entity };
		}
		return null;
	};
	/** Protected spans fluency must never alter (sorted). */
	function protectedSpans(text) {
		var spans = [];
		var rest = String(text);
		while (true) {
			var start = rest.indexOf('```');
			if (start === -1) break;
			var end = rest.indexOf('```', start + 3);
			if (end === -1) { spans.push(rest.slice(start)); break; }
			spans.push(rest.slice(start, end + 3));
			rest = rest.slice(end + 3);
		}
		String(text).split(/\s+/).forEach(function (token) {
			var t = token.replace(/^[,;:()]+|[,;:()]+$/g, '');
			if (t.indexOf('://') !== -1 ||
				(t.startsWith('[') && t.endsWith(']')) ||
				t.startsWith('`') ||
				(t.startsWith('"') && t.length > 2) ||
				(/\d/.test(t) && /^[A-Za-z0-9.,:%\/\-+x]+$/.test(t))) {
				spans.push(t);
			}
		});
		return spans.sort();
	}
	function protectedPreserved(raw, candidate) {
		return protectedSpans(raw).every(function (span) {
			return candidate.indexOf(span) !== -1;
		});
	}
	function isStructuredAnswer(text, mechanism) {
		mechanism = String(mechanism || '');
		var t = String(text).replace(/^\s+/, '');
		var letterChoice = t.length > 2 && /^[A-Z]/.test(t) && t[1] === '.';
		return letterChoice || t.startsWith('def ') || t.startsWith('import ') ||
			t.startsWith('from ') || t.startsWith('{') || t.startsWith('[') ||
			t.startsWith('```') || t.startsWith('tool plan') ||
			mechanism.indexOf('json') !== -1 ||
			mechanism.indexOf('tool-planner') !== -1 ||
			mechanism.indexOf('schema') !== -1 ||
			String(text).split('\n').filter(function (line) {
				return /^[-*|]/.test(line.replace(/^\s+/, ''));
			}).length >= 3;
	}
	function discoursePlan(query, raw, mechanism) {
		/* Identity (non-removable disclosures verbatim) and decline
		 * surfaces enter the executive as exact payloads: selection
		 * still gates/scores them, variation never rewrites them. */
		if (/^(identity-|decline$)/.test(String(mechanism || '')) ||
			isStructuredAnswer(raw, mechanism) ||
			String(raw).split(/\s+/).filter(Boolean).length <= 6) return 'exact';
		var q = String(query).toLowerCase();
		if (['sad', 'lonely', 'tired', 'anxious', 'stressed', 'hurt'].some(function (w) {
			return q.indexOf(w) !== -1;
		})) return 'empathize';
		if (q.indexOf(' vs ') !== -1 || q.indexOf('versus') !== -1 ||
			q.indexOf('difference between') !== -1 || q.indexOf('compare') !== -1) return 'compare';
		if (q.indexOf('how do i') !== -1 || q.indexOf('steps') !== -1 ||
			q.indexOf('how to') !== -1) return 'steps';
		if (q.indexOf('explain') !== -1 || q.indexOf('why') !== -1 ||
			q.indexOf('how does') !== -1) return 'explain';
		if (q.indexOf('what do you mean') !== -1 || q.indexOf('clarify') !== -1) return 'clarify';
		return 'answer-first';
	}
	/* Deterministic local candidate variation, the fallback when
	 * StanPressAIFluency (pseudo_fluency::Voice) is not loaded:
	 * synonym swaps from the thesaurus lexicon, seeded by query
	 * hash. Candidates still pass the protected/semantic gates. */
	function varyCandidate(raw, seedText, turn) {
		var h = 0xcbf29ce484222325n;
		(seedText + '#' + turn).split('').forEach(function (c) {
			h ^= BigInt(c.charCodeAt(0));
			h = (h * 0x100000001b3n) & MASK64;
		});
		var rng = new Rng(h);
		var swaps = {};
		NLP_THESAURUS.forEach(function (row) {
			var synonyms = row[1].split(/,\s*/).filter(Boolean);
			if (synonyms.length) swaps[row[0]] = synonyms;
		});
		var changed = false;
		var out = String(raw).replace(/[A-Za-z]+/g, function (word) {
			var lower = word.toLowerCase();
			if (swaps[lower] && rng.f64() < 0.45) {
				changed = true;
				var replacement = swaps[lower][rng.usize(swaps[lower].length)];
				return /^[A-Z]/.test(word)
					? replacement[0].toUpperCase() + replacement.slice(1) : replacement;
			}
			return word;
		});
		return changed && out !== raw ? out : null;
	}
	/** THE central executive (one unified architecture): core Brain
	 * components (CfC/DEQ/Titans/ESN/hypernet/calibration) + the
	 * pending brain parts. Every answer surface — harness layered
	 * retrieval, KnowledgeBase, identity, code — routes its
	 * candidate through this executive's selection
	 * (finalizeAnswer, alias selectAnswer); surfaces differ only in
	 * how they gather evidence, never in bypassing selection.
	 * Without core, finalize still runs discourse/protected/candidate
	 * logic with neutral uncertainty (attribution says so). */
	function MlBrain(coreBrain) {
		this.core = coreBrain || (Core && Core.Brain ? new Core.Brain() : null);
		this.widening = new Widening();
		this.negative = new NegativeMemory();
		this.rsi = new RsiLoop();
		this.skills = new SkillGraph();
		this.elites = new MapElites();
		this.discourse = new DiscourseState();
		this.finalizedAnswers = 0;
		this.teacher = null; // wired lazily once core esn/titans exist
		this.calibration = Core && Core.Calibration ? new Core.Calibration() : null;
	}
	MlBrain.prototype.ensureTeacher = function () {
		if (!this.teacher) {
			var esn = null, titans = null, onVerified = null;
			if (this.core) {
				if (this.core.ensure) this.core.ensure();
				else if (!this.core.titans && Core.TitansMemory) {
					this.core.titans = new Core.TitansMemory();
					this.core.esn = new Core.EsnRls();
					this.core.hyper = new Core.Hypernetwork();
					if (!this.core.calibration) this.core.calibration = this.calibration;
				}
				esn = this.core.esn; titans = this.core.titans;
				var core = this.core;
				if (core.chimera) {
					onVerified = function (x, y) {
						core.chimera.trainVerified(x, y);
					};
				}
			}
			this.teacher = new TeacherDistiller(esn, titans, onVerified);
		}
		return this.teacher;
	};
	MlBrain.prototype.process = function (query, retrieved) {
		if (!this.core) {
			return {
				latent: bundle32(query), route: [0.25, 0.25, 0.25, 0.25],
				uncertainty: 0.5, action: 'retrieve-internal', surprise: 0,
				deqIterations: 0, deqResidual: 0,
				attribution: 'cfc-deq-brain unavailable (core module not loaded)',
			};
		}
		var decision = this.core.process(query, retrieved);
		this.widening.observeSurprise(decision.surprise, true);
		decision.scratchpad = scratchpadMicrocall(query);
		return decision;
	};
	/** THE bottleneck: discourse plan/style, CfC+DEQ pass (core),
	 * candidate self-consistency with protected/semantic gates,
	 * calibrated confidence. Exact payloads pass through untouched. */
	/* Citation stage (parity with KeimKern pseudo_brain.rs
	 * citation_stage): passage-grounded draft sentences the passage
	 * does not support are dropped (hybrid lexical+semantic verdict
	 * from the additions verifier when loaded; lexical content-word
	 * support otherwise), exact payloads are checked without being
	 * rewritten (unsupported = hedged=true metadata only), and a draft with
	 * no supported sentence is hedged rather than asserted. Runs
	 * inside finalize after calculator grounding, before candidate
	 * voting -- the same stage order as KeimKern. */
	function passageFromQuery(query) {
		var labels = ['Passage:', 'Context:', 'Premise:'];
		for (var li = 0; li < labels.length; li++) {
			var pos = String(query).indexOf(labels[li]);
			if (pos === -1) continue;
			var rest = String(query).slice(pos + labels[li].length);
			var end = rest.length;
			['\nQuestion:', '\nHypothesis:', '\nAnswer ', '\nGive ',
				'\nDoes ', '\nIs the', '\nBased on'].forEach(function (marker) {
				var at = rest.indexOf(marker);
				if (at !== -1) end = Math.min(end, at);
			});
			var passage = rest.slice(0, end).trim();
			if (passage.split(/\s+/).filter(Boolean).length >= 8) {
				return passage;
			}
		}
		return null;
	}
	function citationStage(query, draft) {
		var passage = passageFromQuery(query);
		if (!passage) return { text: draft, status: null };
		var t = String(draft).trim();
		if (t.indexOf('```') === 0) return { text: draft, status: null };
		var letterChoice = t.length > 2 && /^[A-Z]\./.test(t);
		var wordCount = t.split(/\s+/).filter(Boolean).length;
		var isNumber = t !== '' && isFinite(Number(t));
		var isYesNo = /^(yes|no|true|false)$/i.test(t);
		if (letterChoice || wordCount <= 6 || isNumber || isYesNo) {
			var passageLower = passage.toLowerCase();
			var supported;
			if (letterChoice) {
				var words = t.slice(2).trim().toLowerCase()
					.split(/[^\p{L}\p{N}]+/u)
					.filter(function (w) { return w.length > 3; });
				supported = words.length > 0 &&
					words.filter(function (w) {
						return passageLower.indexOf(w) !== -1;
					}).length * 2 >= words.length;
			} else {
				supported = passageLower.indexOf(t.toLowerCase()) !== -1;
			}
			if (supported) {
				return { text: draft, status:
					'citation-hybrid[checked=1 supported=1 dropped=0 hedged=false exact=true]' };
			}
			/* Structured/short-form surface is NEVER rewritten
			 * (entailment label, MC letter, numeral, yes/no, short
			 * span): prefixing broke one-word/structured scorers
			 * (KeimKern run4 ANLI/CB answered=0). Hedge is
			 * metadata-only; textual hedge is prose-branch only. */
			return { text: draft, status:
				'citation-hybrid[checked=1 supported=0 dropped=0 hedged=true exact=true]' };
		}
		var sentences = corpusSplitSentences(t)
			.map(function (x) { return x.trim(); }).filter(Boolean);
		if (sentences.length < 2) return { text: draft, status: null };
		var verdicts = null;
		var A = global.StanPressAIAdditions;
		if (A && typeof A.verifyCitations === 'function') {
			try {
				var v = A.verifyCitations(t, [passage], {
					config: global.STANPRESS_AI_CONFIG || {},
				});
				if (v && v.enabled !== false && Array.isArray(v.claims) &&
						v.claims.length === sentences.length) {
					verdicts = v.claims.map(function (c) {
						return c.status === 'supported';
					});
				}
			} catch (e) { verdicts = null; }
		}
		if (!verdicts) {
			/* Lexical fallback (additions module not loaded): a
			 * sentence is supported when at least half its content
			 * words appear in its best-matching passage sentence. */
			var passageSets = corpusSplitSentences(passage).map(function (ps) {
				return new Set(brainTokenize(ps)
					.filter(function (w) { return w.length > 3; }));
			});
			verdicts = sentences.map(function (sent) {
				var words = brainTokenize(sent)
					.filter(function (w) { return w.length > 3; });
				if (!words.length) return false;
				var best = 0;
				passageSets.forEach(function (set) {
					var hit = words.filter(function (w) {
						return set.has(w);
					}).length;
					best = Math.max(best, hit);
				});
				return best * 2 >= words.length;
			});
		}
		/* A structured label/answer sentence ("Neutral.",
		 * "Answer: (B) ...", "B. asleep") is the answer surface,
		 * not a passage claim: dropping it because the label word
		 * itself is unsupported turns an answered structured
		 * response into unanswered prose (same collapse class as
		 * the exact-branch hedge). Protected sentences are always
		 * kept; only unsupported prose sentences drop. */
		var isStructured = sentences.map(function (sent) {
			return /^(entailment|neutral|contradiction|yes|no|true|false)[.!]?$/i
				.test(sent) ||
				/^answer:\s*\(?[A-F]\)?\b/i.test(sent) ||
				(/^[A-Z]\.\s/.test(sent) &&
					sent.split(/\s+/).filter(Boolean).length <= 6);
		});
		var kept = sentences.filter(function (_, i) {
			return verdicts[i] || isStructured[i];
		});
		var supportedCount = verdicts.filter(Boolean).length;
		var dropped = sentences.length - kept.length;
		if (!dropped) {
			return { text: draft, status: 'citation-hybrid[checked=' +
				sentences.length + ' supported=' + supportedCount +
				' dropped=0 hedged=false]' };
		}
		if (kept.length > 0) {
			return { text: kept.join(' '), status:
				'citation-hybrid[checked=' + sentences.length +
				' supported=' + supportedCount + ' dropped=' + dropped +
				' hedged=false]' };
		}
		return {
			text: 'Based on the passage, ' +
				t.replace(/^Based on the passage, /, ''),
			status: 'citation-hybrid[checked=' + sentences.length +
				' supported=0 dropped=0 hedged=true]',
		};
	}
	MlBrain.prototype.finalizeAnswer = function (query, raw, mechanism, confidence) {
		this.finalizedAnswers++;
		/* Calculator grounding gate (core, default ON): exact
		 * perception + step-claim correction + bare-numeral
		 * replacement + fail-closed, before candidate variation.
		 * Protected calculator values must survive candidates. */
		var groundingEnabled = !this.core ||
			this.core.calculatorGroundingEnabled !== false;
		var grounded = (Core && Core.CalculatorGrounding)
			? Core.CalculatorGrounding.groundAnswer(query, raw, groundingEnabled)
			: null;
		var groundingReport = grounded ? grounded.report : null;
		if (grounded) raw = grounded.text;
		/* Unified decline handling: a surface that declined a math
		 * question is answered by the executive from the exact
		 * calculator trace (or fails closed when uncomputable),
		 * so no surface needs its own calculator bypass. */
		if (mechanism === 'decline' && groundingEnabled &&
			groundingReport && Core && Core.CalculatorGrounding &&
			Core.CalculatorGrounding.looksLikeMath(query)) {
			if (groundingReport.calculations.length) {
				var trace = Core.CalculatorGrounding.primaryTrace
					? Core.CalculatorGrounding.primaryTrace(
						query, groundingReport.calculations)
					: groundingReport.calculations[0];
				raw = trace.answerText || trace.resultText;
				mechanism = 'calculator-grounding';
				confidence = 0.99;
				groundingReport.verifiedNumerals =
					Core.CalculatorGrounding.numeralsIn(raw).length;
			} else if (Core.CalculatorGrounding.hasUncomputable(query)) {
				raw = "I can't compute that exactly — the expression is " +
					'undefined or outside exact calculation (for example, ' +
					'division by zero or a domain error).';
				mechanism = 'calculator-grounding';
				confidence = 0.99;
				groundingReport.hedged.push(query);
			}
		}
		/* Citation stage after calculator grounding (KeimKern stage
		 * order: calc -> reasoning -> citation -> code -> router ->
		 * voting; code verification is async in JS and runs in
		 * finalizeAnswerAsync, which then finalises the router with
		 * the code outcome included). */
		var citation = citationStage(query, raw);
		raw = citation.text;
		this.discourse.turns++;
		var resolved = this.discourse.resolveCoreference(query);
		var coreference = resolved ? resolved.entity : null;
		this.discourse.observe(query);
		this.discourse.observe(raw);
		var plan = discoursePlan(query, raw, mechanism);
		this.discourse.lastPlan = plan;
		var style = styleProfile(query);
		var words = String(raw).split(/\s+/).filter(Boolean).length;
		var uncertainty = 0.5, deqIterations = 0, deqResidual = 0;
		var chimeraInfo = { enabled: false, calls: 0 };
		var reasoningInfo = null;
		/* Candidate-selection signals: DEQ latent, measured
		 * uncertainty, reasoning folded latent/score. Null/false
		 * standalone, where selection keeps its legacy terms. */
		var latentVec = null, uncertaintyMeasured = false;
		var primedDecision = null, primeError = null;
		if (this.core) {
			this.ensureTeacher();
			/* Prime reasoning inside finalize: on a lastReasoning
			 * cache miss/stale query, run Brain.process here so
			 * the reasoning core actually runs for this answer
			 * instead of finalize silently depending on an
			 * earlier process() call on this same Brain instance.
			 * Only when a reasoning core exists (ensureTeacher ->
			 * core.ensure creates it when the lazy module is
			 * loaded); without one there is nothing to prime and
			 * finalize's own DEQ/Chimera pass is the bottleneck,
			 * so no extra process/train pass is spent. Cache hit
			 * also skips priming. */
			if (this.core.process && this.core.reasoningCore &&
				!(this.core.lastReasoning &&
					this.core.lastReasoning.query === query)) {
				try {
					primedDecision = this.core.process(query, true);
				} catch (e) {
					primeError = String(e && e.message || e);
				}
			}
			var qx = bundle32(query), ax = bundle32(raw);
			var modulation = this.core.hyper.modulate(qx.slice(0, 16));
			var cfcQ = Array.from(this.core.cfc.step(qx, 1.0, modulation.cfcGate));
			var cfcA = Array.from(this.core.cfc.step(ax, 1.0, modulation.cfcGate));
			var titansRead = Array.from(this.core.titans.read(ax));
			var esnPred = Array.from(this.core.esn.predict(qx));
			var budget = words > 120 ? 24 : words > 40 ? 8
				: Math.min(modulation.deqBudget, 8);
			/* Chimera layer on the query+answer stream: gated
			 * branch mix (LIV/StateMatrix/GatedDelta/ROSA/SuLoRA/
			 * TTT/JEPA/Titans) feeding the DEQ bottleneck. */
			var chimeraResult = null;
			if (this.core.chimera) {
				var stream = new Float32Array(BRAIN_DIM);
				for (var si = 0; si < BRAIN_DIM; si++) {
					stream[si] = Math.tanh(qx[si] + ax[si]);
				}
				chimeraResult = this.core.chimera.step(stream);
			}
			var input = new Array(BRAIN_DIM);
			for (var i = 0; i < BRAIN_DIM; i++) {
				input[i] = chimeraResult
					? 0.3 * cfcQ[i] + 0.25 * cfcA[i] +
						0.25 * chimeraResult.output[i] +
						0.1 * titansRead[i] + 0.1 * esnPred[i]
					: 0.4 * cfcQ[i] + 0.3 * cfcA[i] +
						0.15 * titansRead[i] + 0.15 * esnPred[i];
			}
			var calcLatent = groundingReport && Core.CalculatorGrounding
				? Core.CalculatorGrounding.latentValue(groundingReport) : null;
			var scratch = calcLatent === null
				? scratchpadMicrocall(query) : null;
			if (calcLatent !== null) {
				// Exact calculator value into the DEQ latent
				// (Rust injects z[0] at k=0; JS blends input[0]).
				input[0] = calcLatent;
			} else if (scratch) {
				input[0] = scratch.value / (1 + Math.abs(scratch.value));
			}
			/* Recurrent Reasoning Core folded latent (primed by
			 * Brain.process above on cache miss, else the cached
			 * per-query report) into DEQ. */
			reasoningInfo = (this.core.lastReasoning &&
				this.core.lastReasoning.query === query)
				? this.core.lastReasoning : null;
			if (reasoningInfo) {
				for (var ri = 0; ri < BRAIN_DIM; ri++) {
					input[ri] = 0.8 * input[ri] + 0.2 * reasoningInfo.folded[ri];
				}
				if (calcLatent !== null) input[0] = calcLatent;
			}
			var latent = Array.from(this.core.deq.solve(input, budget));
			latentVec = latent;
			deqIterations = this.core.deq.lastIterations;
			deqResidual = this.core.deq.lastResidual;
			if (Core.activeInference) {
				uncertainty = Core.activeInference(
					[cfcQ, cfcA, titansRead, esnPred, latent], true).uncertainty;
				uncertaintyMeasured = true;
			} else if (primedDecision &&
				typeof primedDecision.uncertainty === 'number') {
				uncertainty = primedDecision.uncertainty;
				uncertaintyMeasured = true;
			}
			var surprise = chimeraResult
				? this.core.chimera.train(ax, latent,
					{ lr: 0.05, gate: modulation.titansGate })
				: this.core.titans.write(ax, latent, modulation.titansGate);
			if (chimeraResult) chimeraInfo = this.core.chimera.attribution();
			if (groundingReport && this.core.absorbCalcTraces) {
				this.core.absorbCalcTraces(
					groundingReport.calculations, latent);
			}
			this.widening.observeSurprise(surprise, confidence >= 0.8);
		}
		var candidates = [raw];
		var varySource = 'none';
		if (plan !== 'exact') {
			var denoised = denoisingRewrite(raw, 4);
			if (denoised !== raw) candidates.push(denoised);
			/* Rust: Voice::orion(hash_seed(query) ^ finalized*0x9e3779b9)
			 * with style formality/warmth/verbosity, for_turn(turn +
			 * discourse.turns), vary(raw, voice, 0.45). Fluency is a
			 * lazy sibling module: look it up dynamically so load
			 * order does not matter; absent/invalid -> local vary. */
			var Fluency = global.StanPressAIFluency;
			var useVoice = !!(Fluency && Fluency.Voice &&
				Fluency.Voice.orion && Fluency.vary && Fluency.hashSeed);
			varySource = useVoice ? 'fluency-voice' : 'local';
			for (var turn = 0; turn < 2; turn++) {
				var varied = null;
				if (useVoice) {
					try {
						var voice = Fluency.Voice.orion(
							Fluency.hashSeed(query) ^
							((BigInt(this.finalizedAnswers) * 0x9e3779b9n) &
								MASK64));
						voice.formality = style.formality;
						voice.warmth = style.warmth;
						voice.verbosity = style.verbosity;
						varied = Fluency.vary(raw,
							voice.forTurn(turn + this.discourse.turns), 0.45);
					} catch (e) {
						useVoice = false; varySource = 'local';
						varied = varyCandidate(raw, query,
							turn + this.discourse.turns);
					}
				} else {
					varied = varyCandidate(raw, query,
						turn + this.discourse.turns);
				}
				if (varied && candidates.indexOf(varied) === -1) candidates.push(varied);
			}
			if (words >= 25 && !/^[swhi]/i.test(String(raw).replace(/^\s+/, ''))) {
				candidates.push("Here's the short version first: " +
					String(raw).replace(/^\s+/, ''));
			}
		}
		/* Diverse candidate (parity with KeimKern finalize): the
		 * calculator-verified rendering joins the fluency variants
		 * in voting when the draft does not already carry the
		 * verified value. Fluency variants of one draft are not an
		 * ensemble; a verified candidate from another stage is. */
		var evidenceBonus = {};
		if (groundingReport && groundingReport.calculations &&
				groundingReport.calculations.length &&
				Core && Core.CalculatorGrounding &&
				Core.CalculatorGrounding.looksLikeMath &&
				Core.CalculatorGrounding.looksLikeMath(query)) {
			var primary = Core.CalculatorGrounding.primaryTrace
				? Core.CalculatorGrounding.primaryTrace(
					query, groundingReport.calculations)
				: groundingReport.calculations[0];
			if (primary && typeof primary.value === 'number' &&
					isFinite(primary.value)) {
				var rendered = 'The answer is ' +
					String(primary.resultText).trim() + '.';
				var draftHasValue = Core.CalculatorGrounding
					.numeralsIn(raw).some(function (n) {
						var v = Number(String(n).replace(/%$/, '')
							.replace(/,/g, ''));
						return isFinite(v) && Math.abs(v - primary.value) <=
							1e-9 * Math.max(Math.abs(primary.value), 1);
					});
				if (!draftHasValue && candidates.indexOf(rendered) === -1) {
					evidenceBonus[rendered] = 0.85;
					candidates.push(rendered);
				}
			}
		}
		var rawBundle = bundle32(raw);
		var queryTerms = brainTokenize(query).filter(function (t) { return t.length > 3; });
		function unitVec(v) {
			if (!v || typeof v.length !== 'number') return null;
			var arr = Array.from(v).slice(0, BRAIN_DIM);
			var norm = Math.sqrt(dot(arr, arr));
			return norm > 1e-12
				? arr.map(function (x) { return x / norm; }) : null;
		}
		var latentUnit = unitVec(latentVec);
		var reasoningUnit = reasoningInfo
			? unitVec(reasoningInfo.folded) : null;
		var reasoningScore = reasoningInfo &&
			typeof reasoningInfo.score === 'number'
			? reasoningInfo.score : null;
		var reasoningUncertainty = reasoningInfo &&
			typeof reasoningInfo.uncertainty === 'number'
			? reasoningInfo.uncertainty : null;
		/* Selection score with breakdown. Beyond the legacy
		 * semantic/coverage/length/repetition terms, when the
		 * core brain ran: latent alignment (candidate vs DEQ
		 * latent), reasoning alignment (candidate vs folded
		 * reasoning latent, weighted by reasoning score), and
		 * a measured-uncertainty penalty on drifting from the
		 * raw answer (high uncertainty prefers the faithful
		 * candidate; the vary bonus also shrinks). Standalone
		 * (no core) every added term is 0 and selection is
		 * exactly the legacy score. */
		function scoreParts(candidate) {
			if (!protectedPreserved(raw, candidate)) return null;
			/* A varied candidate must pass the same gates as
			 * the raw answer: no wrong step claims the
			 * calculator would correct, and an MC letter in
			 * the raw answer cannot change under variation. */
			if (Core && Core.CalculatorGrounding &&
					Core.CalculatorGrounding.verifyStepClaims &&
					groundingEnabled) {
				var stepped = Core.CalculatorGrounding
					.verifyStepClaims(candidate);
				if (stepped.corrected.length ||
						stepped.flagged.length) return null;
			}
			var rawLetter = String(raw).match(
				/Answer:\s*\(([A-F])\)/);
			if (rawLetter) {
				var candLetter = String(candidate).match(
					/Answer:\s*\(([A-F])\)/);
				if (!candLetter ||
						candLetter[1] !== rawLetter[1]) return null;
			}
			if (groundingReport && groundingReport.protectedValues &&
				!groundingReport.protectedValues.every(function (v) {
					return raw.indexOf(v) === -1 ||
						candidate.indexOf(v) !== -1;
				})) return null;
			var candBundle = bundle32(candidate);
			var semantic = cosine32(rawBundle, candBundle);
			/* Evidence-backed candidates (calculator-verified) are
			 * not paraphrases of the draft and bypass the drift
			 * gate; their verification evidence is the score input
			 * (KeimKern finalize voting semantics). */
			var evBonus = evidenceBonus[candidate] || 0;
			if (semantic < 0.55 && !evBonus) return null;
			var coverage = !queryTerms.length ? 1 : queryTerms.filter(function (term) {
				return candidate.toLowerCase().indexOf(term) !== -1;
			}).length / queryTerms.length;
			var lengthPenalty = Math.abs(candidate.length / Math.max(raw.length, 1) - 1) * 0.5;
			var toks = brainTokenize(candidate);
			var repetition = toks.length ? 1 - new Set(toks).size / toks.length : 0;
			var latentTerm = latentUnit
				? 0.25 * cosine32(latentUnit, candBundle) : 0;
			var reasoningTerm = reasoningUnit
				? 0.2 * clamp(reasoningScore == null ? 0.5
					: reasoningScore, 0, 1) *
					cosine32(reasoningUnit, candBundle) : 0;
			var effUncertainty = uncertaintyMeasured
				? Math.max(uncertainty, reasoningUncertainty || 0)
				: null;
			var uncertaintyTerm = effUncertainty === null ? 0
				: -0.3 * effUncertainty * (1 - semantic);
			var varyBonus = candidate !== raw && semantic > 0.7
				? 0.22 * (effUncertainty === null
					? 1 : 1 - effUncertainty) : 0;
			/* Reasoning disagreement is a selection input: failed
			 * calculator checkpoints in the reasoning stage penalise
			 * varied candidates, so disagreement keeps the exact
			 * selected candidate (KeimKern reasoning_penalty). */
			var reasoningPenalty = reasoningInfo && reasoningInfo.report
				? Math.min((reasoningInfo.report.calcCheckpointsFailed || 0) *
					0.08, 0.32) : 0;
			return {
				total: semantic + evBonus + 0.3 * coverage - lengthPenalty -
					0.4 * repetition + latentTerm + reasoningTerm +
					uncertaintyTerm + varyBonus -
					(candidate !== raw ? reasoningPenalty : 0),
				semantic: semantic, coverage: coverage,
				lengthPenalty: lengthPenalty, repetition: repetition,
				latentTerm: latentTerm, reasoningTerm: reasoningTerm,
				uncertaintyTerm: uncertaintyTerm, varyBonus: varyBonus,
			};
		}
		function score(candidate) {
			var parts = scoreParts(candidate);
			return parts ? parts.total : -Infinity;
		}
		var best = candidates.reduce(function (acc, candidate) {
			return score(candidate) > score(acc) ? candidate : acc;
		}, raw);
		var selection = {
			latent: !!latentUnit,
			uncertaintyMeasured: uncertaintyMeasured,
			uncertainty: uncertaintyMeasured ? uncertainty : null,
			reasoning: !!reasoningUnit,
			reasoningScore: reasoningScore,
			reasoningUncertainty: reasoningUncertainty,
			primed: !!primedDecision,
			primeError: primeError,
			best: scoreParts(best),
		};
		var reasoningPenaltyFinal = reasoningInfo && reasoningInfo.report
			? Math.min((reasoningInfo.report.calcCheckpointsFailed || 0) *
				0.08, 0.32) : 0;
		var calibrated = Math.max(0.01, Math.min(0.999,
			(this.calibration
				? this.calibration.calibrate(confidence, uncertainty)
				: confidence) - reasoningPenaltyFinal));
		if (this.finalizedAnswers % 32 === 0) this.consolidateMemory();
		/* Router decision AFTER evidence (parity with KeimKern
		 * finalize): verified calculator/citation outcomes keep the
		 * answer at Tier 1; a corrected/hedged draft lets the
		 * calibrated router abstain/escalate. The provisional router
		 * choice in Brain.process only governed reasoning compute.
		 * The router learns from this verified outcome here, not
		 * from the process-time proxy. Code evidence is async in
		 * JS: when the answer carries fenced code, recording is
		 * deferred to finalizeAnswerAsync so the code outcome is
		 * included, exactly as KeimKern includes code_reports. */
		var evidenceVerified = confidence >= 0.85 &&
			!(groundingReport && groundingReport.corrected &&
				groundingReport.corrected.length) &&
			!(groundingReport && groundingReport.hedged &&
				groundingReport.hedged.length);
		var routerFinal = null;
		var provisional = primedDecision ? primedDecision.router : null;
		if (evidenceVerified) {
			routerFinal = {
				preset: provisional ? provisional.preset
					: (this.core ? this.core.reasoningPreset : null),
				abstain: false, escalate: false,
				evidenceVerified: true, final: true,
			};
		} else if (provisional) {
			routerFinal = Object.assign({}, provisional, {
				evidenceVerified: false, final: true,
			});
		}
		if (this.core) this.core.lastRouterFinal = routerFinal;
		var hasFencedCode = /```/.test(String(best || ''));
		var routerRecorded = false;
		if (!hasFencedCode && this.core && this.core.plus &&
				this.core.plus.router && provisional &&
				provisional.taskType) {
			try {
				this.core.plus.router.learn(provisional.taskType,
					provisional.preset, evidenceVerified, null,
					{ uncertainty: provisional.uncertainty });
				routerRecorded = true;
			} catch (e) { /* router learning never blocks an answer */ }
		}
		return {
			text: best,
			attribution: 'cfc-deq-brain: plan=' + plan + ' deq=' + deqIterations +
				'it resid=' + deqResidual.toFixed(4) +
				' uncertainty=' + uncertainty.toFixed(3) +
				' style(f=' + style.formality.toFixed(2) +
				',w=' + style.warmth.toFixed(2) +
				',v=' + style.verbosity.toFixed(2) +
				(style.technical ? ',technical' : '') + ')' +
				' chimera=' + (chimeraInfo.enabled
					? chimeraInfo.mode + '/' + chimeraInfo.topBranch +
						'#' + chimeraInfo.calls : 'off') +
				' ' + (groundingReport && Core && Core.CalculatorGrounding
					? Core.CalculatorGrounding.statusLine(groundingReport)
					: 'calculator-grounding=unavailable') +
				' ' + (reasoningInfo ? reasoningInfo.status
					: primedDecision && primedDecision.reasoningStatus
						? primedDecision.reasoningStatus
						: 'reasoning-core=not-loaded') +
				' select[latent=' + (selection.latent ? 'on' : 'off') +
				' uncertainty=' + (selection.uncertaintyMeasured
					? 'measured' : 'neutral') +
				' reasoning=' + (selection.reasoning ? 'on' : 'off') +
				' primed=' + selection.primed + ']' +
				' protected=' + protectedSpans(raw).length +
				' candidates=' + candidates.length +
				' vary=' + varySource +
				' varied=' + (best !== raw) +
				(coreference ? ' coref=' + coreference : '') +
				' compute[' + (this.core ? 'core-js' : 'standalone') + ']',
			plan: plan, style: style, calibratedConfidence: calibrated,
			uncertainty: uncertainty, deqIterations: deqIterations,
			protectedSpans: protectedSpans(raw).length,
			candidatesScored: candidates.length, varied: best !== raw,
			varySource: varySource,
			coreference: coreference,
			chimera: chimeraInfo,
			grounding: groundingReport,
			groundingStatus: groundingReport && Core &&
				Core.CalculatorGrounding
				? Core.CalculatorGrounding.statusLine(groundingReport)
				: 'calculator-grounding=unavailable',
			reasoning: reasoningInfo ? reasoningInfo.report
				: primedDecision ? primedDecision.reasoning || null
				: null,
			reasoningStatus: reasoningInfo ? reasoningInfo.status
				: primedDecision && primedDecision.reasoningStatus
					? primedDecision.reasoningStatus
					: 'reasoning-core=not-loaded',
			selection: selection,
			answered: mechanism !== 'decline',
			mechanism: mechanism,
			router: routerFinal || (primedDecision
				? primedDecision.router || null : null),
			routerProvisional: provisional,
			routerFinal: routerFinal,
			routerRecorded: routerRecorded,
			evidenceVerified: evidenceVerified,
			citation: citation.status,
			routerStatus: (primedDecision
				? primedDecision.routerStatus || 'router=unknown'
				: 'router=not-run (no reasoning prime this finalize)') +
				' final[evidence-verified=' + evidenceVerified + ']' +
				(citation.status ? ' ' + citation.status : ''),
			abstain: !!(routerFinal ? routerFinal.abstain
				: primedDecision && primedDecision.abstain),
			escalate: !!(routerFinal ? routerFinal.escalate
				: primedDecision && primedDecision.escalate),
		};
	};
	/** Unified-selection entry point: every surface calls this
	 * (finalizeAnswer is the historical name for the same
	 * executive selection — one architecture, two names). */
	MlBrain.prototype.selectAnswer = function (
		query, raw, mechanism, confidence) {
		return this.finalizeAnswer(query, raw, mechanism, confidence);
	};
	/** The one executive for a core Brain (shared across surfaces
	 * in a realm so discourse/memory/selection state is unified). */
	function createExecutive(coreBrain) { return new MlBrain(coreBrain); }
	/** Phase-2 code verification: delegates to the core Brain
	 * (lazy verify siblings, bounded by codeVerifyMaxMs,
	 * fail-closed label; Titans trace only on 'verified').
	 * Sync finalizeAnswer cannot await it, so the code-answer
	 * path is finalizeAnswerAsync below. */
	MlBrain.prototype.verifyCodeAnswer = function (answerText, options) {
		if (!this.core || !this.core.verifyCodeAnswer) {
			var hasCode = /```/.test(String(answerText || ''));
			return Promise.resolve({ enabled: false, blocks: [],
				verified: false, staticVerified: false,
				label: hasCode ? 'unverified' : 'no-code',
				titansTraces: 0,
				reason: 'core brain unavailable',
				status: 'code-verify label=' +
					(hasCode ? 'unverified' : 'no-code') +
					' (core-unavailable)' });
		}
		return this.core.verifyCodeAnswer(answerText, options || {});
	};
	MlBrain.prototype.finalizeAnswerAsync = function (
			query, raw, mechanism, confidence, options) {
		options = options || {};
		var result = this.finalizeAnswer(
			query, raw, mechanism, confidence);
		if (!/```/.test(String(result.text || ''))) {
			return Promise.resolve(result);
		}
		var self = this;
		return this.verifyCodeAnswer(result.text,
			options.codeVerify || {}).then(function (v) {
			var out = (Core && Core.attachCodeVerification)
				? Core.attachCodeVerification(result, v) : result;
			if (out === result && !(Core && Core.attachCodeVerification)) {
				result.codeVerification = v;
				result.codeVerifyLabel = v.label;
				result.attribution += ' ' + v.status;
			}
			/* Router-after-evidence with the code outcome included
			 * (KeimKern finalize includes code_reports in
			 * evidence_verified and in the router record; JS code
			 * verification is async, so the deferred record lands
			 * here). Verified code keeps Tier 1; unverified code
			 * lets the provisional router choice stand. */
			var codeVerified = !!(v && (v.verified ||
				v.label === 'verified'));
			out.evidenceVerified = !!(out.evidenceVerified && codeVerified);
			if (!codeVerified && out.routerProvisional) {
				out.routerFinal = Object.assign({},
					out.routerProvisional,
					{ evidenceVerified: false, final: true });
				out.router = out.routerFinal;
				out.abstain = !!out.routerFinal.abstain;
				out.escalate = !!out.routerFinal.escalate;
			} else if (out.routerFinal) {
				out.routerFinal.evidenceVerified = out.evidenceVerified;
			}
			if (!out.routerRecorded && self.core && self.core.plus &&
					self.core.plus.router && out.routerProvisional &&
					out.routerProvisional.taskType) {
				try {
					self.core.plus.router.learn(
						out.routerProvisional.taskType,
						out.routerProvisional.preset,
						out.evidenceVerified, null,
						{ uncertainty: out.routerProvisional.uncertainty });
					out.routerRecorded = true;
				} catch (e) { /* never blocks an answer */ }
			}
			if (self.core) self.core.lastRouterFinal = out.routerFinal;
			return out;
		});
	};
	/** Chimera Memory Layer weight programming: delegates to
	 * the core Brain (lazy frontier-weights module, per-branch
	 * budgets, canary gate + rollback). Explicit/idle only. */
	MlBrain.prototype.optimizeChimeraMemory = function (options) {
		if (!this.core || !this.core.optimizeChimeraMemory) {
			return { ok: false, committed: false,
				reason: 'core brain unavailable' };
		}
		return this.core.optimizeChimeraMemory(options);
	};
	MlBrain.prototype.consolidateMemory = function () {
		var teacher = this.ensureTeacher();
		var before = teacher.records.length + this.negative.entries.length;
		var seen = {}, kept = [];
		teacher.records.forEach(function (record) {
			var key = brainTokenize(record.prompt).join(' ');
			if (key in seen) {
				if (kept[seen[key]].response.length < record.response.length) {
					kept[seen[key]] = record;
				}
			} else {
				seen[key] = kept.length;
				kept.push(record);
			}
		});
		teacher.records = kept;
		teacher.anchors = kept.slice(0, 100);
		var negSeen = new Set();
		this.negative.entries = this.negative.entries.filter(function (entry) {
			if (negSeen.has(entry.action)) return false;
			negSeen.add(entry.action);
			return true;
		});
		var cellKeys = Object.keys(this.elites.cells);
		if (cellKeys.length > 64) {
			var cells = cellKeys.map(function (key) {
				return [key, this.elites.cells[key]];
			}.bind(this)).sort(function (a, b) { return b[1].quality - a[1].quality; })
				.slice(0, 64);
			this.elites.cells = {};
			cells.forEach(function (pair) { this.elites.cells[pair[0]] = pair[1]; }.bind(this));
		}
		return Math.max(before - (teacher.records.length + this.negative.entries.length), 0);
	};
	MlBrain.prototype.curriculumOrder = function () {
		var teacher = this.ensureTeacher();
		var freq = {};
		teacher.records.forEach(function (record) {
			brainTokenize(record.prompt).forEach(function (token) {
				freq[token] = (freq[token] || 0) + 1;
			});
		});
		function difficulty(record) {
			var rarity = brainTokenize(record.prompt).reduce(function (sum, token) {
				return sum + 1 / (freq[token] || 1);
			}, 0);
			return record.prompt.length / 50 + rarity;
		}
		return teacher.records.map(function (_, i) { return i; })
			.sort(function (a, b) {
				return difficulty(teacher.records[a]) - difficulty(teacher.records[b]);
			});
	};
	MlBrain.prototype.replayCurriculum = function () {
		var teacher = this.ensureTeacher();
		var order = this.curriculumOrder();
		order.forEach(function (index) {
			var record = teacher.records[index];
			if (teacher.esn) {
				teacher.esn.train(bundle32(record.prompt), bundle32(record.response));
			}
			if (teacher.onVerified) {
				teacher.onVerified(bundle32(record.prompt),
					bundle32(record.response), record);
			} else if (teacher.titans) {
				teacher.titans.write(bundle32(record.prompt), bundle32(record.response), 0);
			}
		});
		return order.length;
	};
	var PARAPHRASE_ANCHORS = [
		['what is the capital of france', "which city is france's capital"],
		['how do i fix this error', 'what fixes this error'],
		['explain rust ownership', 'how does ownership work in rust'],
		['thank you very much', 'thanks a lot'],
		['i feel tired today', "i'm worn out today"],
		['write a function to sort a list', 'code a list-sorting function'],
		['what can you do', 'what are your capabilities'],
		['remind me tomorrow', 'set a reminder for tomorrow'],
	];
	/* ------------------------------------------ pseudo_hypernet.rs
	 * Specialist mix over DIM=128 HDC prototypes. */
	var HYPER_DIM = 128;
	var SPECIALIST_CUES = {
		symbolic: ['math', 'calculate', 'equation', 'logic', 'graph', 'path',
			'date', 'calendar', 'code', 'rust', 'python', 'compile', 'syntax',
			'sql', 'regex', 'chemistry', 'constraint', 'solver', 'symbolic',
			'intent_math', 'intent_units', 'intent_dates',
			'intent_shortest-path', 'intent_program-synthesis'],
		ml: ['machine', 'learning', 'model', 'dataset', 'classify',
			'classification', 'cluster', 'kmeans', 'pca', 'predict',
			'prediction', 'forecast', 'anomaly', 'regression', 'statistics',
			'data', 'intent_classify', 'intent_kmeans', 'intent_pca',
			'intent_forecast', 'intent_anomalies'],
		media: ['image', 'picture', 'photo', 'visual', 'video', 'frame',
			'audio', 'sound', 'music', 'ocr', 'layout', 'speech',
			'intent_music', 'intent_template-match', 'intent_fingerprint'],
	};
	function hyperTokenize(text) {
		return String(text || '').toLowerCase().split(/[^a-z0-9_]+/)
			.filter(function (t) { return t.length > 1; });
	}
	function hyperTokenHv(token) {
		var seed = 0xcbf29ce484222325n;
		new TextEncoder().encode(token).forEach(function (b) {
			seed ^= BigInt(b);
			seed = (seed * 0x100000001b3n) & MASK64;
		});
		var v = new Array(HYPER_DIM);
		for (var lane = 0; lane < HYPER_DIM; lane++) {
			var z = ((seed ^ BigInt(lane)) + 0x9e3779b97f4a7c15n) & MASK64;
			z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
			z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
			z = z ^ (z >> 31n);
			v[lane] = (z & 1n) === 0n ? -1 : 1;
		}
		return v;
	}
	function hyperBundle(tokens) {
		var out = new Array(HYPER_DIM).fill(0);
		tokens.forEach(function (token) {
			var hv = hyperTokenHv(token);
			for (var i = 0; i < HYPER_DIM; i++) out[i] += hv[i];
		});
		return out;
	}
	/** Expert mix {symbolic, mlData, media} summing to 1. Intent is
	 * appended as intent_<lower> token (Rust quirk preserved: hyphenated
	 * cues never match as single tokens). No known cue -> exactly 1/3. */
	function generateExpertMix(query, intent) {
		var tokens = hyperTokenize(query);
		if (intent && String(intent).trim()) {
			tokens.push('intent_' + String(intent).toLowerCase());
		}
		tokens = tokens.slice(0, 96);
		var tokenSet = new Set(tokens);
		var names = ['symbolic', 'ml', 'media'];
		var anyCue = names.some(function (name) {
			return SPECIALIST_CUES[name].some(function (cue) { return tokenSet.has(cue); });
		});
		if (!anyCue) return { symbolic: 1 / 3, mlData: 1 / 3, media: 1 / 3 };
		var queryBundle = hyperBundle(tokens);
		var queryNorm = Math.sqrt(dot(queryBundle, queryBundle));
		var logits = names.map(function (name) {
			var prototype = hyperBundle(SPECIALIST_CUES[name]);
			var protoNorm = Math.sqrt(dot(prototype, prototype));
			var cosine = (!queryNorm || !protoNorm) ? 0
				: dot(queryBundle, prototype) / (queryNorm * protoNorm);
			var directCues = SPECIALIST_CUES[name].filter(function (cue) {
				return !cue.startsWith('intent_') && tokenSet.has(cue);
			}).length;
			return 4 * clamp(cosine + 0.12 * directCues, -1, 1.5);
		});
		var maxLogit = Math.max.apply(null, logits);
		var exps = logits.map(function (logit) { return Math.exp(logit - maxLogit); });
		var sum = exps.reduce(function (a, b) { return a + b; }, 0);
		return {
			symbolic: exps[0] / sum, mlData: exps[1] / sum, media: exps[2] / sum,
		};
	}
	/** Order candidates: within 0.05 confidence, expert weight decides;
	 * otherwise confidence decides. Candidates: {confidence, expert}. */
	function compareCandidates(candidates, mix) {
		var weights = { symbolic: mix.symbolic, ml: mix.mlData, mlData: mix.mlData, media: mix.media };
		return candidates.slice().sort(function (a, b) {
			if (Math.abs(a.confidence - b.confidence) <= 0.05) {
				return (weights[b.expert] || 0) - (weights[a.expert] || 0);
			}
			return b.confidence - a.confidence;
		});
	}

	/* Corpus stopwords verbatim from pseudo_corpus.rs. */
	var CORPUS_STOPWORDS = ["a", "about", "above", "according", "after", "again", "all", "also", "am", "an", "and", "any", "are", "as", "at", "be", "because", "been", "before", "below", "between", "both", "but", "by", "called", "can", "could", "described", "did", "do", "does", "doing", "down", "during", "each", "example", "few", "following", "for", "form", "from", "further", "had", "has", "have", "having", "he", "her", "here", "hers", "herself", "him", "himself", "his", "how", "i", "if", "in", "into", "is", "it", "its", "itself", "just", "kind", "known", "made", "make", "makes", "many", "me", "mean", "means", "more", "most", "much", "my", "name", "named", "no", "nor", "not", "now", "of", "off", "on", "once", "only", "or", "other", "our", "ours", "out", "over", "own", "refers", "same", "she", "should", "so", "some", "such", "than", "that", "the", "their", "theirs", "them", "themselves", "then", "there", "these", "they", "this", "those", "through", "to", "too", "type", "under", "until", "up", "us", "use", "used", "using", "very", "was", "we", "were", "what", "when", "where", "which", "while", "who", "whom", "why", "will", "with", "would", "you", "your", "yours", "yourself"];

	/* ----------------------------------------------- pseudo_corpus.rs
	 * Corpus-style BM25 scoring over the knowledge pack (chunks
	 * {title, text, url?}). k1=1.2, b=0.45, title terms indexed twice,
	 * Robertson IDF, tf capped at 15, title-match re-ranking. */
	function corpusStem(token) {
		var n = token.length;
		if (n <= 3 || /[^\x00-\x7F]/.test(token)) return token;
		function dedupDouble(s) {
			var m = s.length;
			return m >= 2 && s[m - 1] === s[m - 2] &&
				'bdgmnprtz'.indexOf(s[m - 1]) !== -1 ? s.slice(0, m - 1) : s;
		}
		if (token.endsWith('ies') && n > 4) return token.slice(0, n - 3);
		if (token.endsWith('ing') && n > 5) return dedupDouble(token.slice(0, n - 3));
		if (token.endsWith('ed') && n > 4) return dedupDouble(token.slice(0, n - 2));
		if (token.endsWith('es') && n > 4) return token.slice(0, n - 2);
		if (token.endsWith('ly') && n > 5) return token.slice(0, n - 2);
		if (token.endsWith('s') && !token.endsWith('ss') && n > 3) return token.slice(0, n - 1);
		if (token.endsWith('y') && n > 3 &&
			'aeiou'.indexOf(token[n - 2]) === -1) return token.slice(0, n - 1);
		return token;
	}
	function corpusTerms(text) {
		var lowered = String(text || '').toLowerCase();
		var out = [];
		var runs = lowered.match(/[a-z0-9\u00C0-\uFFFF]+/g) || [];
		runs.forEach(function (raw) {
			if (raw.length > 40) return;
			if (raw.length === 1 && !/\d/.test(raw)) return;
			if (raw.length <= 10 && CORPUS_STOPWORDS.indexOf(raw) !== -1) return;
			out.push(corpusStem(raw));
		});
		return out;
	}
	function corpusQueryTerms(text) {
		var seen = new Set(), out = [];
		corpusTerms(text).forEach(function (term) {
			if (!seen.has(term)) { seen.add(term); out.push(term); }
		});
		return out;
	}
	function CorpusIndex(docs) {
		this.docs = docs || [];
		this.postings = {}; // term -> [{doc, tf}]
		this.docLen = [];
		var totalLen = 0;
		var self = this;
		this.docs.forEach(function (doc, docId) {
			var titleTerms = corpusTerms(doc.title || '');
			var terms = titleTerms.concat(titleTerms, corpusTerms(doc.text || ''));
			self.docLen.push(Math.min(terms.length, 65535));
			totalLen += terms.length;
			var counts = {};
			terms.forEach(function (term) { counts[term] = (counts[term] || 0) + 1; });
			Object.keys(counts).forEach(function (term) {
				(self.postings[term] || (self.postings[term] = []))
					.push({ doc: docId, tf: Math.min(counts[term], 15) });
			});
		});
		this.avgdl = this.docs.length ? totalLen / this.docs.length : 0;
		this.idf = {};
		Object.keys(this.postings).forEach(function (term) {
			var df = self.postings[term].length;
			self.idf[term] = Math.log(1 + (self.docs.length - df + 0.5) / (df + 0.5));
		});
	}
	CorpusIndex.fromDocuments = function (docs) {
		return new CorpusIndex(docs.map(function (doc) {
			return Array.isArray(doc)
				? { title: doc[0], text: doc[1] }
				: doc;
		}));
	};
	CorpusIndex.fromKnowledgePack = function (pack) {
		var chunks = (pack && pack.chunks) || [];
		return new CorpusIndex(chunks.map(function (chunk) {
			return { title: chunk.title || '', text: chunk.text || '', url: chunk.url };
		}));
	};
	CorpusIndex.fromTsv = function (tsv) {
		var docs = String(tsv).split('\n').filter(Boolean).map(function (line) {
			var tab = line.indexOf('\t');
			if (tab === -1) return { title: '', text: line };
			return {
				title: line.slice(0, tab),
				text: line.slice(tab + 1)
					.replace(/\\t/g, '\t').replace(/\\n/g, '\n')
					.replace(/\\r/g, '\r').replace(/\\\\/g, '\\'),
			};
		});
		return new CorpusIndex(docs);
	};
	CorpusIndex.prototype.docCount = function () { return this.docs.length; };
	CorpusIndex.prototype.idfOf = function (term) {
		return term in this.idf ? this.idf[term] : 6.0;
	};
	CorpusIndex.prototype.searchTerms = function (terms, limit) {
		if (!terms.length || !this.docs.length || !limit) return [];
		var n = this.docs.length;
		var scores = new Array(n).fill(0);
		var touched = [];
		var self = this;
		terms.forEach(function (term) {
			var plist = self.postings[term];
			if (!plist) return;
			if (terms.length > 1 && plist.length > n / 2) return;
			var step = plist.length > 150000
				? Math.floor(plist.length / 150000) + 1 : 1;
			for (var i = 0; i < plist.length; i += step) {
				var entry = plist[i];
				var norm = 1 - 0.45 + 0.45 * self.docLen[entry.doc] /
					Math.max(self.avgdl, 1);
				var add = self.idf[term] * (entry.tf * 2.2) / (entry.tf + 1.2 * norm);
				if (scores[entry.doc] === 0) touched.push(entry.doc);
				scores[entry.doc] += add;
			}
		});
		touched.sort(function (a, b) { return scores[b] - scores[a] || a - b; });
		var pool = Math.min(Math.max(limit * 20, 100), 300, touched.length);
		var ranked = touched.slice(0, pool).map(function (doc) {
			var titleTerms = corpusQueryTerms(self.docs[doc].title || '');
			var matched = terms.filter(function (term) {
				return titleTerms.indexOf(term) !== -1;
			}).length;
			var boost = (matched === terms.length && titleTerms.length === terms.length)
				? 1.6
				: matched === terms.length ? 1.3
				: matched > 0 ? 1 + 0.1 * matched / terms.length : 1;
			return { doc: doc, score: scores[doc] * boost };
		});
		ranked.sort(function (a, b) { return b.score - a.score || a.doc - b.doc; });
		return ranked.slice(0, limit);
	};
	function corpusSnippet(text, terms) {
		var lowered = String(text).toLowerCase();
		var hit = null;
		terms.forEach(function (term) {
			var pos = lowered.indexOf(term);
			if (pos !== -1) hit = hit === null ? pos : Math.min(hit, pos);
		});
		var start, end;
		if (hit !== null) {
			start = Math.max(hit - 80, 0);
			end = Math.min(hit + 200, text.length);
		} else {
			start = 0;
			end = Math.min(text.length, 280);
		}
		if (start > 0) {
			var space = text.slice(start).indexOf(' ');
			if (space !== -1 && space < 24) start += space + 1;
		}
		if (end < text.length) {
			var lastSpace = text.slice(0, end).lastIndexOf(' ');
			if (lastSpace !== -1 && end - lastSpace < 24) end = lastSpace;
		}
		return (start > 0 ? '... ' : '') + text.slice(start, end).trim() +
			(end < text.length ? ' ...' : '');
	}
	CorpusIndex.prototype.search = function (query, limit) {
		var terms = corpusQueryTerms(query);
		var self = this;
		return this.searchTerms(terms, limit || 10).map(function (entry) {
			return {
				title: self.docs[entry.doc].title,
				snippet: corpusSnippet(self.docs[entry.doc].text || '', terms),
				score: entry.score, doc: entry.doc,
				url: self.docs[entry.doc].url,
			};
		});
	};
	function normalisedPhrase(text) {
		return String(text || '').toLowerCase()
			.replace(/[^a-z0-9\u00C0-\uFFFF]+/g, ' ').trim();
	}
	function isNegatedQuestion(question) {
		var lowered = String(question).toLowerCase();
		return [' not ', "n't ", ' except', ' never ', ' false', ' incorrect']
			.some(function (p) { return lowered.indexOf(p) !== -1; }) ||
			lowered.startsWith('which of the following is not');
	}
	function corpusSplitSentences(text) {
		var out = [], start = 0;
		for (var i = 0; i < text.length; i++) {
			if ('.!?'.indexOf(text[i]) !== -1 &&
				(i + 1 === text.length || text[i + 1] === ' ')) {
				var next = text.slice(i + 1).replace(/^\s+/, '')[0];
				if (next === undefined || /[A-Z0-9]/.test(next)) {
					out.push(text.slice(start, i + 1));
					start = i + 1;
				}
			}
		}
		if (start < text.length) out.push(text.slice(start));
		return out;
	}
	/* Postings are built in doc order, so a doc lookup is a binary
	 * search, not a linear filter over the whole posting list
	 * (latency parity with pseudo_corpus.rs binary_search_by). */
	function postingFor(plist, doc) {
		if (!plist) return null;
		var lo = 0, hi = plist.length - 1;
		while (lo <= hi) {
			var mid = (lo + hi) >> 1;
			if (plist[mid].doc === doc) return plist[mid];
			if (plist[mid].doc < doc) lo = mid + 1; else hi = mid - 1;
		}
		return null;
	}
	CorpusIndex.prototype.choiceDocSignal = function (qTerms, rawChoiceTerms, phrase) {
		var docs = this.searchTerms(rawChoiceTerms, 5);
		if (!docs.length) return 0;
		var self = this;
		var titleMatch = docs.filter(function (entry) {
			return normalisedPhrase(self.docs[entry.doc].title) === phrase;
		})[0];
		var doc = titleMatch ? titleMatch.doc : docs[0].doc;
		var qWeight = qTerms.reduce(function (sum, term) {
			return sum + self.idfOf(term);
		}, 0);
		if (qWeight <= 0) return 0;
		var covered = 0;
		qTerms.forEach(function (term) {
			if (postingFor(self.postings[term], doc)) {
				covered += self.idfOf(term);
			}
		});
		var docCoverage = covered / qWeight;
		var sentenceCoverage = 0;
		corpusSplitSentences(this.docs[doc].text || '').forEach(function (sentence) {
			var sTerms = corpusQueryTerms(sentence);
			var matched = qTerms.filter(function (term) {
				return sTerms.indexOf(term) !== -1;
			}).reduce(function (sum, term) { return sum + self.idfOf(term); }, 0);
			sentenceCoverage = Math.max(sentenceCoverage, matched / qWeight);
		});
		var signal = clamp(0.5 * docCoverage + 0.5 * sentenceCoverage, 0, 1);
		var superlatives = ['largest', 'biggest', 'smallest', 'tallest', 'longest',
			'shortest', 'oldest', 'youngest', 'highest', 'lowest', 'fastest',
			'slowest', 'heaviest', 'lightest', 'first', 'greatest', 'deepest', 'widest'];
		var sup = qTerms.filter(function (term) {
			return superlatives.indexOf(term) !== -1;
		})[0];
		if (sup) {
			var lowered = (this.docs[doc].text || '').toLowerCase();
			var contradicted = ['second', 'third', 'fourth', 'fifth'].some(function (ordinal) {
				return lowered.indexOf(ordinal + ' ' + sup) !== -1 ||
					lowered.indexOf(ordinal + '-' + sup) !== -1;
			});
			if (contradicted) signal *= 0.5;
		}
		return signal;
	};
	/** MC support breakdown; bonus in [-1, 3], 0 = no signal. */
	CorpusIndex.prototype.mcComponents = function (question, choice) {
		var prep = this.mcPrepare(question);
		return prep ? this.mcComponentsPrepared(question, choice, prep)
			: { coverage: 0, choiceDoc: 0, phrase: 0, confidence: 0, bonus: 0 };
	};
	/* Batch form (latency parity with KeimKern mc_bonuses): question
	 * retrieval, weights and top-doc phrase haystacks once for all
	 * choices; identical bonuses to per-choice mcBonus calls. */
	CorpusIndex.prototype.mcBonuses = function (question, choices) {
		var prep = this.mcPrepare(question);
		var self = this;
		return choices.map(function (choice) {
			return prep
				? self.mcComponentsPrepared(question, choice, prep).bonus
				: 0;
		});
	};
	CorpusIndex.prototype.mcPrepare = function (question) {
		if (!this.docs.length) return null;
		var qTerms = corpusQueryTerms(question);
		if (!qTerms.length) return null;
		var qDocs = this.searchTerms(qTerms, 32);
		if (!qDocs.length || qDocs[0].score <= 0) return null;
		var top = qDocs[0].score;
		var weights = qDocs.map(function (entry) {
			var ratio = entry.score / top;
			return ratio * ratio * ratio;
		});
		var self = this;
		var phraseDocs = qDocs.slice(0, 8).map(function (entry) {
			var doc = self.docs[entry.doc];
			return {
				title: normalisedPhrase(doc.title),
				hay: normalisedPhrase(doc.title + ' ' + doc.text),
			};
		});
		return {
			qTerms: qTerms, qDocs: qDocs, weights: weights,
			confidence: top / (top + 3), phraseDocs: phraseDocs,
		};
	};
	CorpusIndex.prototype.mcComponentsPrepared = function (
			question, choice, prep) {
		var zero = { coverage: 0, choiceDoc: 0, phrase: 0, confidence: 0, bonus: 0 };
		var qTerms = prep.qTerms, qDocs = prep.qDocs;
		var weights = prep.weights, confidence = prep.confidence;
		var rawChoiceTerms = corpusQueryTerms(choice);
		var cTerms = rawChoiceTerms.filter(function (term) {
			return qTerms.indexOf(term) === -1;
		});
		if (!cTerms.length) return zero;
		var self = this;
		cTerms.sort(function (a, b) { return self.idfOf(b) - self.idfOf(a); });
		cTerms = cTerms.slice(0, 12);
		var covered = 0, totalWeight = 0;
		cTerms.forEach(function (term) {
			var w = self.idfOf(term);
			totalWeight += w;
			var plist = self.postings[term];
			if (!plist) return;
			var presence = 0;
			qDocs.forEach(function (entry, idx) {
				var posting = postingFor(plist, entry.doc);
				if (posting) {
					presence += weights[idx] * posting.tf /
						(posting.tf + 1.5);
				}
			});
			covered += w * Math.min(presence, 1);
		});
		var coverage = totalWeight > 0 ? covered / totalWeight : 0;
		var phrase = normalisedPhrase(choice);
		var phraseSupport = 0;
		if (phrase.length >= 3) {
			for (var i = 0; i < prep.phraseDocs.length; i++) {
				if (prep.phraseDocs[i].title === phrase) {
					phraseSupport = Math.max(phraseSupport, weights[i]);
					break;
				}
				if (prep.phraseDocs[i].hay.indexOf(phrase) !== -1) {
					phraseSupport = Math.max(phraseSupport,
						0.85 * weights[i]);
					break;
				}
			}
		}
		var choiceDoc = this.choiceDocSignal(qTerms, rawChoiceTerms, phrase);
		var support = clamp(0.5 * coverage + 0.3 * choiceDoc +
			0.2 * phraseSupport, 0, 1);
		var bonus = confidence * (-1 + 4 * support);
		if (isNegatedQuestion(question)) bonus = -0.7 * bonus;
		return {
			coverage: coverage, choiceDoc: choiceDoc, phrase: phraseSupport,
			confidence: confidence, bonus: clamp(bonus, -1, 3),
		};
	};
	CorpusIndex.prototype.mcBonus = function (question, choice) {
		return this.mcComponents(question, choice).bonus;
	};
	/** Conservative extractive fact answer; null rather than guessing. */
	CorpusIndex.prototype.factAnswer = function (question) {
		if (!this.docs.length) return null;
		var qTerms = corpusQueryTerms(question);
		if (!qTerms.length) return null;
		var docs = this.searchTerms(qTerms, 10);
		if (!docs.length || docs[0].score <= 0) return null;
		var top = docs[0].score;
		var self = this;
		var qWeight = qTerms.reduce(function (sum, term) {
			return sum + self.idfOf(term);
		}, 0);
		if (qWeight <= 0) return null;
		var best = null;
		docs.forEach(function (entry) {
			var ratio = entry.score / top;
			var docWeight = 0.55 + 0.45 * ratio * ratio;
			var titleTerms = corpusQueryTerms(self.docs[entry.doc].title || '');
			var titleMatch = titleTerms.length > 0 && titleTerms.every(function (term) {
				return qTerms.indexOf(term) !== -1;
			});
			corpusSplitSentences(self.docs[entry.doc].text || '')
				.forEach(function (sentence, i) {
					var s = sentence.trim();
					if (s.length < 25 || s.length > 340 ||
						s.indexOf('may refer to') !== -1) return;
					if (!/[.!?]$/.test(s) || s.indexOf('Other websites') !== -1 ||
						s.indexOf('External links') !== -1 ||
						s.indexOf('See also') !== -1) return;
					var words = s.split(/\s+/);
					var capitalised = words.filter(function (w) {
						return /^[A-Z]/.test(w);
					}).length;
					if (words.length >= 6 && capitalised * 5 > words.length * 3) return;
					var sTerms = corpusQueryTerms(s);
					var matched = qTerms.filter(function (term) {
						return sTerms.indexOf(term) !== -1;
					});
					if (!matched.length) return;
					var coverage = matched.reduce(function (sum, term) {
						return sum + self.idfOf(term);
					}, 0) / qWeight;
					var definition = titleMatch && i === 0 && coverage >= 0.35;
					if (!definition &&
						(coverage < 0.55 || matched.length < Math.min(2, qTerms.length))) return;
					var value = coverage * docWeight + 0.10 / (1 + i);
					if (titleMatch) value *= 1.15;
					if (definition) value += 0.03;
					if (!best || value > best.value) best = { value: value, text: s };
				});
		});
		return best ? best.text : null;
	};

	/* ------------------------------------------ jepa.rs + jepa_bridge.rs
	 * CPU latent-prediction math + caller-driven in-browser predictor
	 * training on knowledge-pack chunks (deterministic seed, uncapped
	 * updates/batch/pairs; async chunked form yields to the UI). */
	function BridgeRng(seed) {
		this.state = (BigInt(seed == null ? 0 : seed) ^ 0x9e3779b97f4a7c15n) & MASK64;
	}
	BridgeRng.prototype.nextU64 = SplitmixRng.prototype.nextU64;
	BridgeRng.prototype.below = SplitmixRng.prototype.below;
	BridgeRng.prototype.gauss = function () {
		var u1 = Math.max(Number(this.nextU64() >> 11n) / 9007199254740992, 1e-12);
		var u2 = Number(this.nextU64() >> 11n) / 9007199254740992;
		return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
	};
	BridgeRng.prototype.unit = function () {
		return Number(this.nextU64() >> 40n) / 16777216;
	};
	/** KeimModel embedding-code offset layout guard (pure arithmetic;
	 * null when total length does not match the replicated layout). */
	function embeddingOffset(paramsLen, vocab, hidden, layers, basisK, rank,
		embDim, convWidth, roles, roleDim, alphaHyperParams) {
		function spec(rows, cols) { return rows * basisK + rows * rank + cols * rank + rows; }
		var h = hidden;
		var off = 3 * (3 * spec(h, h) + spec(2, h));
		off += spec(8, h);
		off += spec(vocab, h);
		off += h * convWidth + h;
		off += 16 * 16 * 8 + 8 * 32;
		off += 4 + 1;
		var embOff = off;
		off += vocab * embDim + h;
		off += roles * roleDim;
		off += roleDim * 2 * layers + 2 * layers;
		off += 8 * 2 * layers;
		off += alphaHyperParams;
		var predictorHid = hidden * 2;
		var predictorParams = predictorHid * (hidden * 2) + predictorHid +
			hidden * predictorHid + hidden;
		return (off === paramsLen || off + predictorParams === paramsLen) ? embOff : null;
	}
	function JepaPredictor(dim, hid, seed) {
		var rng = new SplitmixRng(seed);
		var s1 = 1 / Math.sqrt(dim), s2 = 1 / Math.sqrt(hid);
		this.dim = dim; this.hid = hid;
		this.w1 = Array.from({ length: hid * dim }, function () { return rng.gauss() * s1; });
		this.b1 = new Array(hid).fill(0);
		this.w2 = Array.from({ length: dim * hid }, function () { return rng.gauss() * s2 * 0.1; });
		this.b2 = new Array(dim).fill(0);
	}
	JepaPredictor.prototype.predict = function (ctx) {
		var h = new Array(this.hid);
		for (var i = 0; i < this.hid; i++) {
			var a = this.b1[i];
			for (var j = 0; j < this.dim; j++) a += this.w1[i * this.dim + j] * ctx[j];
			h[i] = Math.tanh(a);
		}
		var out = new Array(this.dim);
		for (var k = 0; k < this.dim; k++) {
			var s = this.b2[k];
			for (var m = 0; m < this.hid; m++) s += this.w2[k * this.hid + m] * h[m];
			out[k] = s;
		}
		return out;
	};
	JepaPredictor.prototype.energy = function (ctx, target) {
		var p = this.predict(ctx);
		return p.reduce(function (sum, v, i) {
			return sum + Math.pow(v - target[i], 2);
		}, 0) / this.dim;
	};
	/** SIGReg anti-collapse penalty over flat codes [vocab x dim].
	 * Returns {penalty, codeStd}. */
	function sigregPenalty(codes, vocab, dim, projections, seed) {
		var rng = new SplitmixRng(seed);
		var pen = 0;
		for (var p = 0; p < projections; p++) {
			var u = Array.from({ length: dim }, function () { return rng.gauss(); });
			var norm = Math.max(Math.sqrt(dot(u, u)), 1e-9);
			var vals = [];
			for (var t = 0; t < vocab; t++) {
				var v = 0;
				for (var j = 0; j < dim; j++) v += codes[t * dim + j] * u[j] / norm;
				vals.push(v);
			}
			var m = mean(vals);
			var variance = mean(vals.map(function (v) { return Math.pow(v - m, 2); }));
			pen += m * m + Math.pow(Math.sqrt(variance) - 1, 2);
		}
		pen /= Math.max(projections, 1);
		var stdSum = 0;
		for (var dimIdx = 0; dimIdx < dim; dimIdx++) {
			var column = [];
			for (var t2 = 0; t2 < vocab; t2++) column.push(codes[t2 * dim + dimIdx]);
			var cm = mean(column);
			stdSum += Math.sqrt(mean(column.map(function (v) {
				return Math.pow(v - cm, 2);
			})));
		}
		return { penalty: pen, codeStd: stdSum / dim };
	}
	/* Resumable JEPA pair trainer: run(n) performs the next n SGD
	 * updates with the identical math/RNG sequence trainPredictorPairs
	 * always had, so chunked async training (below) is bit-identical
	 * to one sync run of the same total. Caller-driven counts, as in
	 * Rust train_predictor_pairs — no caps here. */
	function createPredictorPairTrainer(ctxs, tgts, batch, lr, seed) {
		var dim = ctxs[0].length;
		var pred = new JepaPredictor(dim, dim * 2, BigInt(seed) ^ 0x50414952n);
		var rng = new SplitmixRng(seed);
		var first = NaN, last = 0, stepCount = 0;
		function run(updates) {
		for (var step = 0; step < updates; step++) {
			var gW1 = new Array(pred.w1.length).fill(0);
			var gB1 = new Array(pred.b1.length).fill(0);
			var gW2 = new Array(pred.w2.length).fill(0);
			var gB2 = new Array(pred.b2.length).fill(0);
			var energy = 0;
			for (var b = 0; b < batch; b++) {
				var i = rng.below(ctxs.length);
				var ctx = ctxs[i], tgt = tgts[i];
				var h = new Array(pred.hid);
				for (var a = 0; a < pred.hid; a++) {
					var s = pred.b1[a];
					for (var j = 0; j < dim; j++) s += pred.w1[a * dim + j] * ctx[j];
					h[a] = Math.tanh(s);
				}
				var scale = 2 / (dim * batch);
				var dout = new Array(dim);
				for (var k = 0; k < dim; k++) {
					var out = pred.b2[k];
					for (var m = 0; m < pred.hid; m++) out += pred.w2[k * pred.hid + m] * h[m];
					var d = out - tgt[k];
					energy += d * d / dim / batch;
					dout[k] = scale * d;
					gB2[k] += dout[k];
					for (var n = 0; n < pred.hid; n++) gW2[k * pred.hid + n] += dout[k] * h[n];
				}
				for (var j2 = 0; j2 < pred.hid; j2++) {
					var acc = 0;
					for (var k2 = 0; k2 < dim; k2++) acc += pred.w2[k2 * pred.hid + j2] * dout[k2];
					var dh = acc * (1 - h[j2] * h[j2]);
					gB1[j2] += dh;
					for (var k3 = 0; k3 < dim; k3++) gW1[j2 * dim + k3] += dh * ctx[k3];
				}
			}
			if (stepCount === 0) first = energy;
			last = energy;
			stepCount++;
			pred.w1 = pred.w1.map(function (v, idx) { return v - lr * gW1[idx]; });
			pred.b1 = pred.b1.map(function (v, idx) { return v - lr * gB1[idx]; });
			pred.w2 = pred.w2.map(function (v, idx) { return v - lr * gW2[idx]; });
			pred.b2 = pred.b2.map(function (v, idx) { return v - lr * gB2[idx]; });
		}
		}
		return {
			predictor: pred,
			run: run,
			stepsCompleted: function () { return stepCount; },
			result: function () {
				return { predictor: pred, initialEnergy: first, finalEnergy: last };
			},
		};
	}
	function trainPredictorPairs(ctxs, tgts, updates, batch, lr, seed) {
		var trainer = createPredictorPairTrainer(ctxs, tgts, batch, lr, seed);
		trainer.run(updates);
		return trainer.result();
	}
	function trainResidualPredictor(ctxs, prevs, tgts, updates, batch, lr, seed) {
		var deltas = prevs.map(function (prev, i) {
			return prev.map(function (v, j) { return tgts[i][j] - v; });
		});
		return trainPredictorPairs(ctxs, deltas, updates, batch, lr, seed);
	}
	function residualEnergy(pred, ctx, prev, target) {
		var d = pred.predict(ctx);
		return prev.reduce(function (sum, v, i) {
			return sum + Math.pow(v + d[i] - target[i], 2);
		}, 0) / target.length;
	}
	function selectExpertByEnergy(predictors, ctx, goal) {
		var energies = predictors.map(function (p) { return p.energy(ctx, goal); });
		var best = energies.reduce(function (acc, e, i) {
			return e < energies[acc] ? i : acc;
		}, 0);
		return { index: best, energies: energies };
	}
	/** Ridge adapter W (dim x dim, out[j] = sum_i x[i] W[i*dim+j]). */
	function fitRidgeAdapter(xs, ys, lambda) {
		var dim = xs[0].length;
		var ata = Array.from({ length: dim }, function () { return new Array(dim).fill(0); });
		var aty = Array.from({ length: dim }, function () { return new Array(dim).fill(0); });
		xs.forEach(function (x, sample) {
			for (var i = 0; i < dim; i++) {
				for (var j = 0; j < dim; j++) {
					ata[i][j] += x[i] * x[j];
					aty[i][j] += x[i] * ys[sample][j];
				}
			}
		});
		for (var i = 0; i < dim; i++) ata[i][i] += lambda;
		var ataInverse = inverse(ata);
		if (!ataInverse) return new Array(dim * dim).fill(0);
		var w = new Array(dim * dim).fill(0);
		for (var r = 0; r < dim; r++) {
			for (var c = 0; c < dim; c++) {
				var sum = 0;
				for (var k = 0; k < dim; k++) sum += ataInverse[r][k] * aty[k][c];
				w[r * dim + c] = sum;
			}
		}
		return w;
	}
	function applyAdapter(w, x) {
		var dim = x.length;
		return Array.from({ length: dim }, function (_, j) {
			var sum = 0;
			for (var i = 0; i < dim; i++) sum += x[i] * w[i * dim + j];
			return sum;
		});
	}
	function vectorCosine(a, b) {
		var na = Math.max(Math.sqrt(dot(a, a)), 1e-9);
		var nb = Math.max(Math.sqrt(dot(b, b)), 1e-9);
		return dot(a, b) / (na * nb);
	}
	function haltingLoops(energies, threshold) {
		for (var i = 0; i < energies.length; i++) {
			if (energies[i] < threshold) return i + 1;
		}
		return Math.max(energies.length, 1);
	}
	/** JEPA pretraining of embedding codes in place (flat array mutated).
	 * sequences: token-id arrays. Returns report. */
	function jepaPretrainCodes(codes, vocab, dim, sequences, updates, batch, lr,
		ema, sigregWeight, seed) {
		var targetCodes = codes.slice();
		var pred = new JepaPredictor(dim, dim * 2, BigInt(seed) ^ 0x4a455041n);
		var rng = new SplitmixRng(seed);
		var usable = sequences.filter(function (s) { return s.length >= 6; });
		var firstEnergy = NaN, lastEnergy = 0;
		for (var step = 0; step < updates; step++) {
			var gCodes = new Array(codes.length).fill(0);
			var gW1 = new Array(pred.w1.length).fill(0);
			var gB1 = new Array(pred.b1.length).fill(0);
			var gW2 = new Array(pred.w2.length).fill(0);
			var gB2 = new Array(pred.b2.length).fill(0);
			var energy = 0;
			for (var b = 0; b < batch && usable.length; b++) {
				var seq = usable[rng.below(usable.length)];
				var split = 3 + rng.below(seq.length - 5);
				var ctxTokens = seq.slice(Math.max(split - 8, 0), split);
				var tgtTokens = seq.slice(split, Math.min(split + 4, seq.length));
				var ctx = new Array(dim).fill(0), tgt = new Array(dim).fill(0);
				ctxTokens.forEach(function (t) {
					for (var j = 0; j < dim; j++) ctx[j] += codes[t * dim + j] / ctxTokens.length;
				});
				tgtTokens.forEach(function (t) {
					for (var j = 0; j < dim; j++) tgt[j] += targetCodes[t * dim + j] / tgtTokens.length;
				});
				var h = new Array(pred.hid);
				for (var a = 0; a < pred.hid; a++) {
					var s = pred.b1[a];
					for (var j2 = 0; j2 < dim; j2++) s += pred.w1[a * dim + j2] * ctx[j2];
					h[a] = Math.tanh(s);
				}
				var scale = 2 / (dim * batch);
				var dout = new Array(dim);
				for (var k = 0; k < dim; k++) {
					var out = pred.b2[k];
					for (var m = 0; m < pred.hid; m++) out += pred.w2[k * pred.hid + m] * h[m];
					var d = out - tgt[k];
					energy += d * d / dim / batch;
					dout[k] = scale * d;
					gB2[k] += dout[k];
					for (var n = 0; n < pred.hid; n++) gW2[k * pred.hid + n] += dout[k] * h[n];
				}
				var dh = new Array(pred.hid);
				for (var j3 = 0; j3 < pred.hid; j3++) {
					var acc = 0;
					for (var k2 = 0; k2 < dim; k2++) acc += pred.w2[k2 * pred.hid + j3] * dout[k2];
					dh[j3] = acc * (1 - h[j3] * h[j3]);
					gB1[j3] += dh[j3];
					for (var k3 = 0; k3 < dim; k3++) gW1[j3 * dim + k3] += dh[j3] * ctx[k3];
				}
				var dctx = new Array(dim).fill(0);
				for (var k4 = 0; k4 < dim; k4++) {
					for (var j4 = 0; j4 < pred.hid; j4++) {
						dctx[k4] += pred.w1[j4 * dim + k4] * dh[j4];
					}
				}
				ctxTokens.forEach(function (t) {
					for (var j5 = 0; j5 < dim; j5++) {
						gCodes[t * dim + j5] += dctx[j5] / ctxTokens.length;
					}
				});
			}
			if (step === 0) firstEnergy = energy;
			lastEnergy = energy;
			if (sigregWeight > 0) {
				for (var j6 = 0; j6 < dim; j6++) {
					var column = [];
					for (var t2 = 0; t2 < vocab; t2++) column.push(codes[t2 * dim + j6]);
					var cm = mean(column);
					var std = Math.max(Math.sqrt(mean(column.map(function (v) {
						return Math.pow(v - cm, 2);
					}))), 1e-6);
					for (var t3 = 0; t3 < vocab; t3++) {
						var c = codes[t3 * dim + j6] - cm;
						gCodes[t3 * dim + j6] += sigregWeight *
							(2 * cm / vocab + 2 * (std - 1) * c / (vocab * std));
					}
				}
			}
			for (var i = 0; i < codes.length; i++) codes[i] -= lr * gCodes[i];
			pred.w1 = pred.w1.map(function (v, idx) { return v - lr * gW1[idx]; });
			pred.b1 = pred.b1.map(function (v, idx) { return v - lr * gB1[idx]; });
			pred.w2 = pred.w2.map(function (v, idx) { return v - lr * gW2[idx]; });
			pred.b2 = pred.b2.map(function (v, idx) { return v - lr * gB2[idx]; });
			for (var i2 = 0; i2 < codes.length; i2++) {
				targetCodes[i2] = ema * targetCodes[i2] + (1 - ema) * codes[i2];
			}
		}
		var sig = sigregPenalty(codes, vocab, dim, 16, seed);
		return {
			updates: updates, initialEnergy: firstEnergy, finalEnergy: lastEnergy,
			sigreg: sig.penalty, codeStd: sig.codeStd, predictor: pred,
		};
	}
	function StatePredictor(stateDim, inputDim, hid, residual, seed) {
		var rng = new SplitmixRng(seed);
		var inDim = stateDim + inputDim;
		var s1 = 1 / Math.sqrt(inDim), s2 = 0.1 / Math.sqrt(hid);
		this.stateDim = stateDim; this.inputDim = inputDim;
		this.hid = hid; this.residual = residual;
		this.w1 = Array.from({ length: hid * inDim }, function () { return rng.gauss() * s1; });
		this.b1 = new Array(hid).fill(0);
		this.w2 = Array.from({ length: stateDim * hid }, function () { return rng.gauss() * s2; });
		this.b2 = new Array(stateDim).fill(0);
	}
	StatePredictor.prototype.forward = function (state, input) {
		var inDim = this.stateDim + this.inputDim;
		var h = new Array(this.hid);
		for (var i = 0; i < this.hid; i++) {
			var a = this.b1[i];
			for (var j = 0; j < this.stateDim; j++) a += this.w1[i * inDim + j] * state[j];
			for (var k = 0; k < this.inputDim; k++) {
				a += this.w1[i * inDim + this.stateDim + k] * input[k];
			}
			h[i] = Math.tanh(a);
		}
		var out = new Array(this.stateDim);
		for (var m = 0; m < this.stateDim; m++) {
			var s = this.b2[m] + (this.residual ? state[m] : 0);
			for (var n = 0; n < this.hid; n++) s += this.w2[m * this.hid + n] * h[n];
			out[m] = s;
		}
		return { output: out, hidden: h };
	};
	StatePredictor.prototype.predict = function (state, input) {
		return this.forward(state, input).output;
	};
	StatePredictor.prototype.energy = function (state, input, target) {
		var p = this.predict(state, input);
		return p.reduce(function (sum, v, i) {
			return sum + Math.pow(v - target[i], 2);
		}, 0) / this.stateDim;
	};
	function emaUpdate(ema, online, decay) {
		if (!(decay >= 0 && decay < 1)) throw new Error('ema decay not in [0,1)');
		for (var i = 0; i < ema.length; i++) {
			ema[i] = decay * ema[i] + (1 - decay) * online[i];
		}
		return ema;
	}
	function meanFutureInput(inputs, t, horizon) {
		if (!horizon || t + horizon >= inputs.length) return null;
		var dim = inputs[t].length;
		var out = new Array(dim).fill(0);
		for (var i = t + 1; i <= t + horizon; i++) {
			for (var j = 0; j < dim; j++) out[j] += inputs[i][j] / horizon;
		}
		return out;
	}
	var FUTURE_STATE_DEFAULTS = {
		stateDim: 16, inputDim: 16, hidden: 32, horizon: 4,
		emaDecay: 0.99, sigregWeight: 0, residual: true, lr: 0.03,
	};
	function FutureStateJepa(nComponents, config, seed) {
		this.config = Object.assign({}, FUTURE_STATE_DEFAULTS, config || {});
		var cfg = this.config;
		this.heads = Array.from({ length: nComponents }, function (_, c) {
			return new StatePredictor(cfg.stateDim, cfg.inputDim, cfg.hidden,
				cfg.residual,
				BigInt(seed) ^ (0x46534a50n + BigInt(c) * 0x9e3779b9n));
		});
	}
	FutureStateJepa.prototype.sigregPenaltyStates = function (states) {
		var batch = states.length, dim = this.config.stateDim;
		if (batch < 2) return 0;
		var pen = 0;
		for (var c = 0; c < this.heads.length; c++) {
			for (var j = 0; j < dim; j++) {
				var column = states.map(function (s) { return s[c][j]; });
				var m = mean(column);
				var variance = mean(column.map(function (v) { return Math.pow(v - m, 2); }));
				pen += m * m + Math.pow(Math.sqrt(variance) - 1, 2);
			}
		}
		return pen / (this.heads.length * dim);
	};
	FutureStateJepa.prototype.energyReadout = function (states, inputs, targets) {
		var per = this.heads.map(function () { return 0; });
		var self = this;
		states.forEach(function (state, b) {
			self.heads.forEach(function (head, c) {
				per[c] += head.energy(state[c], inputs[b], targets[b][c]) / states.length;
			});
		});
		return {
			energy: per.reduce(function (a, b) { return a + b; }, 0),
			perComponentEnergy: per,
		};
	};
	/** One training step; returns energy + grads wrt states/inputs. */
	FutureStateJepa.prototype.trainStep = function (states, inputs, targets) {
		var batch = states.length, dim = this.config.stateDim;
		var ncomp = this.heads.length;
		var gradStates = states.map(function () {
			return Array.from({ length: ncomp }, function () {
				return new Array(dim).fill(0);
			});
		});
		var gradInputs = inputs.map(function () {
			return new Array(this.config.inputDim).fill(0);
		}.bind(this));
		var perEnergy = new Array(ncomp).fill(0);
		var scale = 2 / (dim * batch);
		for (var c = 0; c < ncomp; c++) {
			var head = this.heads[c];
			var inDim = dim + head.inputDim;
			var gW1 = new Array(head.w1.length).fill(0);
			var gB1 = new Array(head.b1.length).fill(0);
			var gW2 = new Array(head.w2.length).fill(0);
			var gB2 = new Array(head.b2.length).fill(0);
			for (var b = 0; b < batch; b++) {
				var fwd = head.forward(states[b][c], inputs[b]);
				var dout = new Array(dim);
				for (var i = 0; i < dim; i++) {
					var d = fwd.output[i] - targets[b][c][i];
					perEnergy[c] += d * d / dim / batch;
					dout[i] = scale * d;
					gB2[i] += dout[i];
					for (var j = 0; j < head.hid; j++) {
						gW2[i * head.hid + j] += dout[i] * fwd.hidden[j];
					}
					if (head.residual) gradStates[b][c][i] += dout[i];
				}
				for (var j2 = 0; j2 < head.hid; j2++) {
					var acc = 0;
					for (var i2 = 0; i2 < dim; i2++) acc += head.w2[i2 * head.hid + j2] * dout[i2];
					var dh = acc * (1 - fwd.hidden[j2] * fwd.hidden[j2]);
					gB1[j2] += dh;
					for (var k = 0; k < dim; k++) {
						gW1[j2 * inDim + k] += dh * states[b][c][k];
						gradStates[b][c][k] += head.w1[j2 * inDim + k] * dh;
					}
					for (var k2 = 0; k2 < head.inputDim; k2++) {
						gW1[j2 * inDim + dim + k2] += dh * inputs[b][k2];
						gradInputs[b][k2] += head.w1[j2 * inDim + dim + k2] * dh;
					}
				}
			}
			var lr = this.config.lr;
			head.w1 = head.w1.map(function (v, idx) { return v - lr * gW1[idx]; });
			head.b1 = head.b1.map(function (v, idx) { return v - lr * gB1[idx]; });
			head.w2 = head.w2.map(function (v, idx) { return v - lr * gW2[idx]; });
			head.b2 = head.b2.map(function (v, idx) { return v - lr * gB2[idx]; });
		}
		var sigreg = this.sigregPenaltyStates(states);
		if (this.config.sigregWeight > 0 && batch >= 2) {
			var w = this.config.sigregWeight / (ncomp * dim);
			for (var c2 = 0; c2 < ncomp; c2++) {
				for (var j3 = 0; j3 < dim; j3++) {
					var column = states.map(function (s) { return s[c2][j3]; });
					var m = mean(column);
					var std = Math.max(Math.sqrt(mean(column.map(function (v) {
						return Math.pow(v - m, 2);
					}))), 1e-6);
					for (var b2 = 0; b2 < batch; b2++) {
						gradStates[b2][c2][j3] += w * (2 * m / batch +
							2 * (std - 1) * (states[b2][c2][j3] - m) / (batch * std));
					}
				}
			}
		}
		return {
			energy: perEnergy.reduce(function (a, b) { return a + b; }, 0),
			perComponentEnergy: perEnergy, sigreg: sigreg,
			gradStates: gradStates, gradInputs: gradInputs,
		};
	};
	/* ---------------- jepa_bridge.rs ---------------- */
	function batchCosine(a, b, dim) {
		var n = Math.floor(a.length / dim);
		if (!n) return 0;
		var sum = 0;
		for (var t = 0; t < n; t++) {
			sum += vectorCosine(a.slice(t * dim, (t + 1) * dim),
				b.slice(t * dim, (t + 1) * dim));
		}
		return sum / n;
	}
	function relativeMse(pred, target) {
		if (!pred.length) return 0;
		var scale = Math.max(mean(target.map(function (x) { return x * x; })), 1e-9);
		return mean(pred.map(function (p, i) { return Math.pow(p - target[i], 2); })) / scale;
	}
	/** Residual linear latent predictor: pred = ctx + W ctx + b. */
	function LatentPredictor(dim, seed) {
		var rng = new BridgeRng(seed);
		var s = 0.1 / Math.sqrt(dim);
		this.dim = dim;
		this.w = Array.from({ length: dim * dim }, function () { return rng.gauss() * s; });
		this.b = new Array(dim).fill(0);
	}
	LatentPredictor.prototype.predict = function (ctx) {
		var d = this.dim, out = new Array(d);
		for (var i = 0; i < d; i++) {
			var acc = ctx[i] + this.b[i];
			for (var j = 0; j < d; j++) acc += this.w[i * d + j] * ctx[j];
			out[i] = acc;
		}
		return out;
	};
	LatentPredictor.prototype.energy = function (ctx, target) {
		var pred = this.predict(ctx);
		return pred.reduce(function (sum, v, i) {
			return sum + Math.pow(v - target[i], 2);
		}, 0) / this.dim;
	};
	/** Train on flat [n x dim] batches; update-norm clip caps
	 * ||lr*grad|| at 0.5. Optional gradCtx array filled in place. */
	LatentPredictor.prototype.trainBatch = function (ctx, target, lr, gradCtx) {
		var d = this.dim;
		var n = Math.floor(ctx.length / d);
		if (!n) return 0;
		var gw = new Array(d * d).fill(0), gb = new Array(d).fill(0);
		var gctx = new Array(ctx.length).fill(0);
		var energy = 0;
		for (var t = 0; t < n; t++) {
			var c = ctx.slice(t * d, (t + 1) * d);
			var y = target.slice(t * d, (t + 1) * d);
			var pred = this.predict(c);
			for (var i = 0; i < d; i++) {
				var e = (pred[i] - y[i]) / (n * d);
				energy += Math.pow(pred[i] - y[i], 2) / (n * d);
				gb[i] += 2 * e;
				gctx[t * d + i] += 2 * e;
				for (var j = 0; j < d; j++) {
					gw[i * d + j] += 2 * e * c[j];
					gctx[t * d + j] += 2 * e * this.w[i * d + j];
				}
			}
		}
		var gnorm = Math.sqrt(dot(gw, gw));
		var clip = lr * gnorm > 0.5 ? 0.5 / (lr * gnorm) : 1;
		this.w = this.w.map(function (v, idx) { return v - lr * clip * gw[idx]; });
		this.b = this.b.map(function (v, idx) { return v - lr * clip * gb[idx]; });
		if (gradCtx) {
			for (var i2 = 0; i2 < gctx.length; i2++) gradCtx[i2] = gctx[i2];
		}
		return energy;
	};
	function MaskedSpanJepa(vocab, dim, seed, emaDecay) {
		var rng = new BridgeRng(seed);
		var s = 1 / Math.sqrt(dim);
		this.vocab = vocab; this.dim = dim;
		this.emb = Array.from({ length: vocab * dim }, function () { return rng.gauss() * s; });
		this.ema = this.emb.slice();
		this.predictor = new LatentPredictor(dim, BigInt(seed) ^ 0x51abn);
		this.emaDecay = emaDecay;
		this.targetLastToken = false;
		this.normalizeRows = false;
	}
	MaskedSpanJepa.prototype.spanMean = function (table, ids) {
		var out = new Array(this.dim).fill(0);
		if (!ids.length) return out;
		var dim = this.dim;
		ids.forEach(function (id) {
			for (var d = 0; d < dim; d++) out[d] += table[id * dim + d] / ids.length;
		});
		return out;
	};
	MaskedSpanJepa.prototype.contextEmbedding = function (ids) {
		return this.spanMean(this.emb, ids);
	};
	MaskedSpanJepa.prototype.spanEnergy = function (ctxIds, targetIds) {
		return this.predictor.energy(
			this.contextEmbedding(ctxIds), this.spanMean(this.ema, targetIds));
	};
	MaskedSpanJepa.prototype.trainStep = function (seqs, lr, rng) {
		var d = this.dim;
		var ctxs = [], tgts = [], spans = [];
		var self = this;
		seqs.forEach(function (seq) {
			if (seq.length < 4) return;
			var split = 2 + rng.below(seq.length - 3);
			var ctx = self.contextEmbedding(seq.slice(0, split));
			var tgt;
			if (self.targetLastToken) {
				tgt = self.ema.slice(seq[split] * d, (seq[split] + 1) * d);
			} else {
				tgt = self.spanMean(self.ema, seq.slice(split));
			}
			ctxs.push.apply(ctxs, ctx);
			tgts.push.apply(tgts, tgt);
			spans.push(seq.slice(0, split));
		});
		if (!spans.length) return 0;
		var effLr = lr * spans.length;
		var gctx = new Array(ctxs.length).fill(0);
		var energy = this.predictor.trainBatch(ctxs, tgts, effLr, gctx);
		spans.forEach(function (span, t) {
			var slice = gctx.slice(t * d, (t + 1) * d);
			var gnorm = Math.sqrt(dot(slice, slice));
			var upd = effLr * gnorm / span.length;
			var clip = upd > 0.05 ? 0.05 / upd : 1;
			span.forEach(function (id) {
				for (var dim = 0; dim < d; dim++) {
					self.emb[id * d + dim] -= effLr * clip * gctx[t * d + dim] / span.length;
				}
			});
		});
		if (this.normalizeRows) {
			for (var t2 = 0; t2 < this.vocab; t2++) {
				var row = this.emb.slice(t2 * d, (t2 + 1) * d);
				var norm = Math.max(Math.sqrt(dot(row, row)), 1e-9);
				for (var dim2 = 0; dim2 < d; dim2++) this.emb[t2 * d + dim2] /= norm;
			}
		}
		var a = 1 - this.emaDecay;
		for (var i = 0; i < this.emb.length; i++) {
			this.ema[i] += a * (this.emb[i] - this.ema[i]);
		}
		return energy;
	};
	MaskedSpanJepa.prototype.embeddingStats = function () {
		var d = this.dim, norm = 0;
		for (var t = 0; t < this.vocab; t++) {
			norm += Math.sqrt(dot(
				this.emb.slice(t * d, (t + 1) * d),
				this.emb.slice(t * d, (t + 1) * d)));
		}
		norm /= this.vocab;
		var std = 0;
		for (var dim = 0; dim < d; dim++) {
			var column = [];
			for (var t2 = 0; t2 < this.vocab; t2++) column.push(this.emb[t2 * d + dim]);
			var m = mean(column);
			std += Math.sqrt(mean(column.map(function (v) { return Math.pow(v - m, 2); })));
		}
		return { meanNorm: norm, meanStd: std / d };
	};
	function EnergyGate(factor, floor, warmup) {
		this.factor = factor; this.floor = floor; this.warmup = warmup;
		this.emaDecay = 0.9; this.ema = 0; this.seen = 0;
		this.writes = 0; this.skips = 0;
	}
	EnergyGate.prototype.decide = function (energy) {
		var write = this.seen < this.warmup || this.ema <= 0 ||
			energy > Math.max(this.factor * this.ema, this.floor);
		if (write) this.writes++; else this.skips++;
		this.ema = this.seen === 0
			? energy : this.emaDecay * this.ema + (1 - this.emaDecay) * energy;
		this.seen++;
		return write;
	};
	EnergyGate.prototype.writeFraction = function () {
		return this.seen ? this.writes / this.seen : 0;
	};
	/** Relative-MSE alignment loss + gradient wrt adapted states. */
	function alignmentLossGrad(predictor, adapted, futureUniversal) {
		var d = predictor.dim;
		var n = Math.floor(adapted.length / d);
		var grad = new Array(adapted.length).fill(0);
		if (!n) return { loss: 0, grad: grad };
		var scale = Math.max(mean(futureUniversal.map(function (x) { return x * x; })), 1e-9);
		var loss = 0;
		for (var t = 0; t < n; t++) {
			var c = adapted.slice(t * d, (t + 1) * d);
			var y = futureUniversal.slice(t * d, (t + 1) * d);
			var pred = predictor.predict(c);
			for (var i = 0; i < d; i++) {
				var e = (pred[i] - y[i]) / (n * d) / scale;
				loss += Math.pow(pred[i] - y[i], 2) / (n * d) / scale;
				grad[t * d + i] += 2 * e;
				for (var j = 0; j < d; j++) {
					grad[t * d + j] += 2 * e * predictor.w[i * d + j];
				}
			}
		}
		return { loss: loss, grad: grad };
	}
	function SwitchDetector(dim, factor, seed) {
		this.predictor = new LatentPredictor(dim, seed);
		this.factor = factor; this.ema = 0; this.seen = 0; this.detections = 0;
	}
	SwitchDetector.prototype.observe = function (ctx, next, lr) {
		var scale = Math.max(mean(next.map(function (x) { return x * x; })), 1e-9);
		var energy = this.predictor.energy(ctx, next) / scale;
		var detected = this.seen >= 8 && this.ema > 0 && energy > this.factor * this.ema;
		if (detected) {
			this.detections++;
			this.ema = energy;
		} else {
			this.ema = this.seen === 0 ? energy : 0.9 * this.ema + 0.1 * energy;
		}
		this.seen++;
		this.predictor.trainBatch(ctx, next, lr, null);
		return { energy: energy, detected: detected };
	};
	/** Caller-driven JEPA predictor training on knowledge-pack chunks:
	 * embed consecutive chunks (core bundle, DIM=32), train ctx=chunk i
	 * -> tgt=chunk i+1. NO invented caps (the old updates<=2000 /
	 * batch<=32 / pairs<=4096 clamps are gone): Rust
	 * train_predictor_pairs is caller-driven, so updates/batch/pairs
	 * are exactly what the caller asks for. Deterministic for a given
	 * seed + chunk order. This sync form runs to completion — for
	 * large runs use trainJepaOnKnowledgePackAsync, which chunks the
	 * same math across macrotasks with progress + cancellation so the
	 * UI never freezes. Invalid counts throw instead of clamping. */
	function jepaTrainOpts(opts) {
		opts = opts || {};
		var updates = opts.updates == null ? 200 : opts.updates;
		var batch = opts.batch == null ? 16 : opts.batch;
		var lr = opts.lr == null ? 0.05 : opts.lr;
		var seed = opts.seed == null ? 42 : opts.seed;
		if (!Number.isInteger(updates) || updates < 0) {
			throw new Error('JEPA updates must be a non-negative integer ' +
				'(caller-driven, uncapped); got ' + updates + '.');
		}
		if (!Number.isInteger(batch) || batch < 1) {
			throw new Error('JEPA batch must be a positive integer ' +
				'(caller-driven, uncapped); got ' + batch + '.');
		}
		if (typeof lr !== 'number' || !isFinite(lr)) {
			throw new Error('JEPA lr must be a finite number; got ' + lr + '.');
		}
		return { updates: updates, batch: batch, lr: lr, seed: seed };
	}
	function jepaChunkTexts(chunks) {
		return (chunks || []).map(function (chunk) {
			return typeof chunk === 'string' ? chunk
				: ((chunk.title || '') + ' ' + (chunk.text || '')).trim();
		}).filter(Boolean);
	}
	function jepaTrainResult(trainer, cfg, pairs, extra) {
		var result = trainer.result();
		return Object.assign({
			predictor: result.predictor,
			initialEnergy: result.initialEnergy,
			finalEnergy: result.finalEnergy,
			updates: cfg.updates,
			updatesCompleted: trainer.stepsCompleted(),
			batch: cfg.batch, pairs: pairs, seed: cfg.seed,
			cancelled: false,
			energy: function (queryText, nextText) {
				return result.predictor.energy(
					bundle32(queryText), bundle32(nextText));
			},
		}, extra || {});
	}
	function trainJepaOnKnowledgePack(chunks, opts) {
		var cfg = jepaTrainOpts(opts);
		var texts = jepaChunkTexts(chunks);
		if (texts.length < 2) return null;
		var embeddings = texts.map(function (text) { return bundle32(text); });
		var trainer = createPredictorPairTrainer(
			embeddings.slice(0, -1), embeddings.slice(1),
			cfg.batch, cfg.lr, cfg.seed);
		trainer.run(cfg.updates);
		return jepaTrainResult(trainer, cfg, texts.length - 1);
	}
	/** Chunked async form: identical math/RNG sequence to the sync
	 * form, but embedding and training run in time-sliced chunks
	 * (opts.chunkMs, default 12ms of work per macrotask;
	 * opts.yieldFn overrides the scheduler) with opts.onProgress
	 * ({phase:'embed'|'train', done, total, finalEnergy}) and
	 * cancellation via opts.signal (AbortSignal) or
	 * opts.cancelToken ({cancelled:true}). Cancellation resolves
	 * with the partial result (cancelled:true, updatesCompleted <
	 * updates) instead of discarding the predictor. Uncapped:
	 * updates/batch/pairs are the caller's, however large. */
	function trainJepaOnKnowledgePackAsync(chunks, opts) {
		opts = opts || {};
		var cfg;
		try { cfg = jepaTrainOpts(opts); }
		catch (e) { return Promise.reject(e); }
		var texts = jepaChunkTexts(chunks);
		if (texts.length < 2) return Promise.resolve(null);
		var chunkMs = opts.chunkMs == null ? 12 : opts.chunkMs;
		var yieldFn = opts.yieldFn || function () {
			return new Promise(function (resolve) { setTimeout(resolve, 0); });
		};
		function cancelled() {
			return !!((opts.signal && opts.signal.aborted) ||
				(opts.cancelToken && opts.cancelToken.cancelled));
		}
		function progress(phase, done, total, trainer) {
			if (opts.onProgress) {
				opts.onProgress({
					phase: phase, done: done, total: total,
					finalEnergy: trainer ? trainer.result().finalEnergy : null,
				});
			}
		}
		var embeddings = new Array(texts.length);
		var embedIndex = 0;
		function embedChunk() {
			var start = Date.now();
			while (embedIndex < texts.length) {
				embeddings[embedIndex] = bundle32(texts[embedIndex]);
				embedIndex++;
				if (embedIndex % 64 === 0 && Date.now() - start >= chunkMs) break;
			}
			progress('embed', embedIndex, texts.length, null);
			if (embedIndex < texts.length && !cancelled()) {
				return yieldFn().then(embedChunk);
			}
			return null;
		}
		return Promise.resolve().then(embedChunk).then(function () {
			if (embedIndex < 2) {
				return {
					predictor: null, initialEnergy: NaN, finalEnergy: 0,
					updates: cfg.updates, updatesCompleted: 0,
					batch: cfg.batch, pairs: 0, seed: cfg.seed,
					cancelled: true, energy: null,
				};
			}
			var trainer = createPredictorPairTrainer(
				embeddings.slice(0, Math.max(embedIndex - 1, 0)),
				embeddings.slice(1, embedIndex),
				cfg.batch, cfg.lr, cfg.seed);
			var pairs = Math.max(embedIndex - 1, 0);
			if (pairs < 1) {
				return jepaTrainResult(trainer, cfg, pairs, { cancelled: true });
			}
			function trainChunk() {
				var start = Date.now();
				/* At least one update per chunk so progress/cancel
				 * always advance even with a huge batch. */
				do {
					if (trainer.stepsCompleted() >= cfg.updates) break;
					trainer.run(1);
				} while (Date.now() - start < chunkMs && !cancelled());
				progress('train', trainer.stepsCompleted(), cfg.updates, trainer);
				if (trainer.stepsCompleted() < cfg.updates && !cancelled()) {
					return yieldFn().then(trainChunk);
				}
				return null;
			}
			return Promise.resolve().then(trainChunk).then(function () {
				return jepaTrainResult(trainer, cfg, pairs, {
					cancelled: cancelled() &&
						trainer.stepsCompleted() < cfg.updates,
				});
			});
		});
	}

	/* ---------------- mixer backward passes ----------------
	 * gated_delta.rs / rosa.rs / state_matrix.rs / sulora.rs.
	 * Full Rust-shaped parameter sets with forward(cache) + backward
	 * (BPTT where recurrent) + applyGradients (clip 5.0). Plain f64
	 * arrays so finite-difference checks are tight. The reason module
	 * holds forward-only sketches; these are the trainable versions. */
	function mix64(value) {
		var z = BigInt(value) & MASK64;
		z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
		z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK64;
		return (z ^ (z >> 31n)) & MASK64;
	}
	function clipGrad(value) { return clamp(value, -5, 5); }
	function applyClipped(params, gradients, lr) {
		for (var i = 0; i < params.length; i++) {
			params[i] -= lr * clipGrad(gradients[i]);
		}
	}
	/* ---- gated_delta.rs ---- */
	function gatedDeltaInit(seed, index, salt) {
		var mixed = mix64(BigInt(seed) ^ BigInt(salt) ^ BigInt(index));
		return (Number(mixed % 2001n) / 1000 - 1) * 0.08;
	}
	function normalizeL2(vector) {
		var norm = Math.sqrt(dot(vector, vector) + 1e-6);
		return vector.map(function (v) { return v / norm; });
	}
	function normalizeL2Backward(raw, normalized, gradient) {
		var norm = Math.sqrt(dot(raw, raw) + 1e-6);
		var parallel = dot(normalized, gradient);
		return normalized.map(function (v, i) {
			return (gradient[i] - v * parallel) / norm;
		});
	}
	function GatedDeltaMixer(seed, embeddingDim, hiddenDim) {
		if (!embeddingDim || !hiddenDim || embeddingDim > 1024 || hiddenDim > 1024 ||
			embeddingDim * hiddenDim > 1048576 / 3) {
			throw new Error('Trainable Gated DeltaNet dimensions must be 1-1024, ' +
				'with at most 349525 cells per q/k/v projection.');
		}
		this.embeddingDim = embeddingDim;
		this.hiddenDim = hiddenDim;
		this.qkL2Normalization = true;
		this.qkvProjection = Array.from(
			{ length: 3 * hiddenDim * embeddingDim }, function (_, index) {
				return gatedDeltaInit(seed, index, 0x47444e514b565052n);
			});
		this.qkvBias = new Array(3 * hiddenDim).fill(0);
		this.alphaProjection = Array.from({ length: embeddingDim }, function (_, index) {
			return gatedDeltaInit(seed, index, 0x47444e414c50524fn);
		});
		this.alphaBias = 1.0;
		this.betaProjection = Array.from({ length: embeddingDim }, function (_, index) {
			return gatedDeltaInit(seed, index, 0x47444e4245545052n);
		});
		this.betaBias = -1.0;
	}
	/** S' = alpha*(S - beta*(S k) k^T) + beta*v k^T; out = S' q. */
	GatedDeltaMixer.prototype.forward = function (embeddings) {
		var hd = this.hiddenDim, ed = this.embeddingDim;
		var block = hd * ed;
		var state = new Array(hd * hd).fill(0);
		var outputs = [], steps = [];
		var self = this;
		embeddings.forEach(function (input) {
			var projected = new Array(3 * hd);
			for (var b = 0; b < 3; b++) {
				for (var row = 0; row < hd; row++) {
					var offset = b * block + row * ed;
					var raw = self.qkvBias[b * hd + row];
					for (var j = 0; j < ed; j++) {
						raw += self.qkvProjection[offset + j] * input[j];
					}
					projected[b * hd + row] = Math.tanh(raw);
				}
			}
			var queryActivation = projected.slice(0, hd);
			var keyActivation = projected.slice(hd, 2 * hd);
			var query = self.qkL2Normalization
				? normalizeL2(queryActivation) : queryActivation.slice();
			var key = self.qkL2Normalization
				? normalizeL2(keyActivation) : keyActivation.slice();
			var value = projected.slice(2 * hd);
			var alpha = sigmoid(dot(self.alphaProjection, input) + self.alphaBias);
			var beta = sigmoid(dot(self.betaProjection, input) + self.betaBias);
			var previousState = state.slice();
			var nextState = new Array(hd * hd);
			for (var vi = 0; vi < hd; vi++) {
				var keyProjection = 0;
				for (var ki = 0; ki < hd; ki++) {
					keyProjection += previousState[vi * hd + ki] * key[ki];
				}
				for (var kj = 0; kj < hd; kj++) {
					nextState[vi * hd + kj] = alpha *
						(previousState[vi * hd + kj] - beta * keyProjection * key[kj]) +
						beta * value[vi] * key[kj];
				}
			}
			state = nextState;
			var output = new Array(hd).fill(0);
			for (var oi = 0; oi < hd; oi++) {
				for (var oj = 0; oj < hd; oj++) {
					output[oi] += nextState[oi * hd + oj] * query[oj];
				}
			}
			steps.push({
				input: input.slice(), queryActivation: queryActivation,
				keyActivation: keyActivation, query: query, key: key,
				value: value, alpha: alpha, beta: beta,
				previousState: previousState, nextState: nextState.slice(),
			});
			outputs.push(output);
		});
		return { outputs: outputs, cache: { steps: steps } };
	};
	GatedDeltaMixer.prototype.backward = function (cache, outputGradients) {
		var hd = this.hiddenDim, ed = this.embeddingDim;
		var block = hd * ed;
		var gradients = {
			qkvProjection: new Array(this.qkvProjection.length).fill(0),
			qkvBias: new Array(this.qkvBias.length).fill(0),
			alphaProjection: new Array(ed).fill(0), alphaBias: 0,
			betaProjection: new Array(ed).fill(0), betaBias: 0,
			inputs: cache.steps.map(function () { return new Array(ed).fill(0); }),
		};
		var nextStateGradient = new Array(hd * hd).fill(0);
		for (var time = cache.steps.length - 1; time >= 0; time--) {
			var step = cache.steps[time];
			var outputGradient = outputGradients[time];
			var stateGradient = nextStateGradient.slice();
			var queryGradient = new Array(hd).fill(0);
			for (var vi = 0; vi < hd; vi++) {
				for (var ki = 0; ki < hd; ki++) {
					var index = vi * hd + ki;
					stateGradient[index] += outputGradient[vi] * step.query[ki];
					queryGradient[ki] += step.nextState[index] * outputGradient[vi];
				}
			}
			if (this.qkL2Normalization) {
				queryGradient = normalizeL2Backward(
					step.queryActivation, step.query, queryGradient);
			}
			var previousStateGradient = new Array(hd * hd).fill(0);
			var keyGradient = new Array(hd).fill(0);
			var valueGradient = new Array(hd).fill(0);
			var alphaGradient = 0, betaGradient = 0;
			for (var v2 = 0; v2 < hd; v2++) {
				var rowStart = v2 * hd;
				var keyProjection = 0, gradientKeyProjection = 0;
				for (var k2 = 0; k2 < hd; k2++) {
					keyProjection += step.previousState[rowStart + k2] * step.key[k2];
					gradientKeyProjection += stateGradient[rowStart + k2] * step.key[k2];
				}
				valueGradient[v2] = step.beta * gradientKeyProjection;
				for (var k3 = 0; k3 < hd; k3++) {
					var idx = rowStart + k3;
					var oldValue = step.previousState[idx];
					var keyValue = step.key[k3];
					previousStateGradient[idx] = step.alpha *
						(stateGradient[idx] - step.beta * keyValue * gradientKeyProjection);
					keyGradient[k3] += -step.alpha * step.beta * oldValue *
						gradientKeyProjection +
						stateGradient[idx] * (step.beta * step.value[v2] -
							step.alpha * step.beta * keyProjection);
					alphaGradient += stateGradient[idx] *
						(oldValue - step.beta * keyProjection * keyValue);
					betaGradient += stateGradient[idx] *
						(-step.alpha * keyProjection * keyValue +
							step.value[v2] * keyValue);
				}
			}
			if (this.qkL2Normalization) {
				keyGradient = normalizeL2Backward(
					step.keyActivation, step.key, keyGradient);
			}
			var activations = [step.queryActivation, step.keyActivation, step.value];
			var activationGradients = [queryGradient, keyGradient, valueGradient];
			for (var b = 0; b < 3; b++) {
				for (var row = 0; row < hd; row++) {
					var preGradient = activationGradients[b][row] *
						(1 - activations[b][row] * activations[b][row]);
					var parameterRow = b * block + row * ed;
					gradients.qkvBias[b * hd + row] += preGradient;
					for (var dim = 0; dim < ed; dim++) {
						gradients.qkvProjection[parameterRow + dim] +=
							preGradient * step.input[dim];
						gradients.inputs[time][dim] +=
							this.qkvProjection[parameterRow + dim] * preGradient;
					}
				}
			}
			var alphaPre = alphaGradient * step.alpha * (1 - step.alpha);
			var betaPre = betaGradient * step.beta * (1 - step.beta);
			gradients.alphaBias += alphaPre;
			gradients.betaBias += betaPre;
			for (var dim2 = 0; dim2 < ed; dim2++) {
				gradients.alphaProjection[dim2] += alphaPre * step.input[dim2];
				gradients.betaProjection[dim2] += betaPre * step.input[dim2];
				gradients.inputs[time][dim2] +=
					this.alphaProjection[dim2] * alphaPre +
					this.betaProjection[dim2] * betaPre;
			}
			nextStateGradient = previousStateGradient;
		}
		return gradients;
	};
	GatedDeltaMixer.prototype.applyGradients = function (gradients, lr) {
		applyClipped(this.qkvProjection, gradients.qkvProjection, lr);
		applyClipped(this.qkvBias, gradients.qkvBias, lr);
		applyClipped(this.alphaProjection, gradients.alphaProjection, lr);
		applyClipped(this.betaProjection, gradients.betaProjection, lr);
		this.alphaBias -= lr * clipGrad(gradients.alphaBias);
		this.betaBias -= lr * clipGrad(gradients.betaBias);
	};
	/* ---- rosa.rs ---- */
	function suffixAutomatonIndices(bits) {
		if (!bits.length) return [];
		var states = [{ transitions: [null, null], suffixLink: null, length: 0, lastEnd: null }];
		var last = 0;
		var outputs = new Array(bits.length).fill(-1);
		bits.forEach(function (bit, time) {
			var symbol = bit ? 1 : 0;
			var current = states.length;
			states.push({
				transitions: [null, null], suffixLink: last,
				length: states[last].length + 1, lastEnd: null,
			});
			var state = last;
			while (state !== null && states[state].transitions[symbol] === null) {
				states[state].transitions[symbol] = current;
				state = states[state].suffixLink;
			}
			if (state === null) {
				states[current].suffixLink = 0;
			} else {
				var target = states[state].transitions[symbol];
				if (states[state].length + 1 === states[target].length) {
					states[current].suffixLink = target;
				} else {
					var clone = states.length;
					var cloned = {
						transitions: states[target].transitions.slice(),
						suffixLink: states[target].suffixLink,
						length: states[state].length + 1,
						lastEnd: states[target].lastEnd,
					};
					states.push(cloned);
					var predecessor = state;
					while (predecessor !== null &&
						states[predecessor].transitions[symbol] === target) {
						states[predecessor].transitions[symbol] = clone;
						predecessor = states[predecessor].suffixLink;
					}
					states[target].suffixLink = clone;
					states[current].suffixLink = clone;
				}
			}
			last = current;
			var suffix = last;
			while (suffix !== null) {
				if (states[suffix].length > 0 && states[suffix].lastEnd !== null) {
					outputs[time] = bits[states[suffix].lastEnd + 1] ? 1 : 0;
					break;
				}
				suffix = states[suffix].suffixLink;
			}
			suffix = last;
			while (suffix !== null) {
				if (states[suffix].lastEnd !== null && states[suffix].lastEnd >= time) break;
				states[suffix].lastEnd = time;
				suffix = states[suffix].suffixLink;
			}
		});
		return outputs;
	}
	function RosaAdapter(hiddenDim, tauMicros) {
		tauMicros = tauMicros == null ? 1000 : tauMicros;
		if (!(hiddenDim >= 1 && hiddenDim <= 16)) {
			throw new Error('The bounded ROSA-inspired adapter supports 1-16 channels.');
		}
		if (!(tauMicros >= 100 && tauMicros <= 10000)) {
			throw new Error('The bounded ROSA input-gradient tau must be between 100e-6 and 10000e-6.');
		}
		this.hiddenDim = hiddenDim;
		this.embeddingZero = new Array(hiddenDim).fill(-1e-5);
		this.embeddingOne = new Array(hiddenDim).fill(1e-5);
		this.inputGradientTauMicros = tauMicros;
	}
	RosaAdapter.prototype.forward = function (inputs) {
		var hiddenDim = this.hiddenDim;
		if (!inputs.length || inputs.length > 8 ||
			inputs.some(function (step) { return step.length !== hiddenDim; })) {
			throw new Error('ROSA-inspired inputs must be finite, non-empty, width ' +
				hiddenDim + ', and at most 8 steps.');
		}
		var indices = inputs.map(function () { return new Array(hiddenDim).fill(-1); });
		for (var channel = 0; channel < hiddenDim; channel++) {
			var bits = inputs.map(function (step) { return step[channel] > 0; });
			var channelIndices = suffixAutomatonIndices(bits);
			channelIndices.forEach(function (index, time) {
				indices[time][channel] = index;
			});
		}
		var self = this;
		var outputs = inputs.map(function (step, time) {
			return step.map(function (value, channel) {
				var index = indices[time][channel];
				var learned = index === 0 ? self.embeddingZero[channel]
					: index === 1 ? self.embeddingOne[channel] : 0;
				return value + learned;
			});
		});
		return {
			outputs: outputs,
			cache: {
				inputs: inputs.map(function (step) { return step.slice(); }),
				indices: indices,
			},
		};
	};
	/** Embedding grads exact; input grad = identity residual +
	 * counterfactual bit-flip estimator (positive-negative score) /
	 * (2 * max(|input|, tau)). */
	RosaAdapter.prototype.backward = function (cache, outputGradients) {
		var timeSteps = cache.inputs.length;
		var hiddenDim = this.hiddenDim;
		var embeddingZero = new Array(hiddenDim).fill(0);
		var embeddingOne = new Array(hiddenDim).fill(0);
		var input = outputGradients.map(function (step) { return step.slice(); });
		var self = this;
		for (var channel = 0; channel < hiddenDim; channel++) {
			var bits = cache.inputs.map(function (step) { return step[channel] > 0; });
			var channelIndices = cache.indices.map(function (step) { return step[channel]; });
			var upstream = outputGradients.map(function (step) { return step[channel]; });
			var baseScore = 0;
			channelIndices.forEach(function (index, time) {
				if (index === 0) {
					embeddingZero[channel] += upstream[time];
					baseScore += upstream[time] * self.embeddingZero[channel];
				} else if (index === 1) {
					embeddingOne[channel] += upstream[time];
					baseScore += upstream[time] * self.embeddingOne[channel];
				}
			});
			function counterfactualScore(time, flippedBit) {
				var counterfactual = bits.slice();
				counterfactual[time] = flippedBit;
				return suffixAutomatonIndices(counterfactual)
					.reduce(function (sum, index, t) {
						return sum + (index === 0
							? upstream[t] * self.embeddingZero[channel]
							: index === 1
								? upstream[t] * self.embeddingOne[channel] : 0);
					}, 0);
			}
			for (var time = 0; time < timeSteps; time++) {
				var positiveScore = bits[time] ? baseScore : counterfactualScore(time, true);
				var negativeScore = bits[time] ? counterfactualScore(time, false) : baseScore;
				var tau = this.inputGradientTauMicros / 1000000;
				var magnitude = Math.max(Math.abs(cache.inputs[time][channel]), tau);
				input[time][channel] += (positiveScore - negativeScore) / (2 * magnitude);
			}
		}
		return { embeddingZero: embeddingZero, embeddingOne: embeddingOne, input: input };
	};
	RosaAdapter.prototype.applyGradients = function (gradients, lr) {
		applyClipped(this.embeddingZero, gradients.embeddingZero, lr);
		applyClipped(this.embeddingOne, gradients.embeddingOne, lr);
	};
	/* ---- state_matrix.rs ---- */
	function stateMatrixUnit(seed, index, salt) {
		return Number(mix64(BigInt(seed) ^ BigInt(salt) ^ BigInt(index)) >> 40n) /
			((1 << 24) - 1);
	}
	function StateMatrixMixer(seed, inputDim, hiddenDim) {
		if (!(inputDim >= 1 && inputDim <= 16) || !(hiddenDim >= 1 && hiddenDim <= 16)) {
			throw new Error('State Matrix dimensions must be 1-16.');
		}
		this.inputDim = inputDim;
		this.hiddenDim = hiddenDim;
		this.stateDim = hiddenDim;
		var matrixLen = hiddenDim * inputDim;
		function init(index, salt, scale) {
			return (stateMatrixUnit(seed, index, salt) * 2 - 1) * scale;
		}
		function matrix(salt, scale) {
			return Array.from({ length: matrixLen }, function (_, i) {
				return init(i, salt, scale);
			});
		}
		var inputScale = 0.5 / Math.sqrt(inputDim);
		var retentionScale = 0.25 / Math.sqrt(inputDim);
		this.keyProjection = matrix(0x534d4b45595f5052n, inputScale);
		this.keyBias = new Array(hiddenDim).fill(0);
		this.valueProjection = matrix(0x534d56414c5f5052n, inputScale);
		this.valueBias = new Array(hiddenDim).fill(0);
		this.queryProjection = matrix(0x534d5155455f5052n, inputScale);
		this.queryBias = new Array(hiddenDim).fill(0);
		this.rowRetentionProjection = matrix(0x534d524f575f5052n, retentionScale);
		this.rowRetentionBias = new Array(hiddenDim).fill(1.5);
		this.columnRetentionProjection = matrix(0x534d434f4c5f5052n, retentionScale);
		this.columnRetentionBias = new Array(hiddenDim).fill(1.5);
		this.writeProjection = Array.from({ length: inputDim }, function (_, i) {
			return init(i, 0x534d57524954455fn, retentionScale);
		});
		this.writeBias = -1.0;
		this.initialState = Array.from(
			{ length: hiddenDim * hiddenDim }, function (_, i) {
				return init(i, 0x534d494e49545354n, 0.02);
			});
		this.readoutProjection = Array.from(
			{ length: hiddenDim * hiddenDim }, function (_, i) {
				return init(i, 0x534d524541444f55n, 0.5 / Math.sqrt(hiddenDim));
			});
		this.skipProjection = Array.from(
			{ length: hiddenDim * inputDim }, function (_, i) {
				return init(i, 0x534d534b49505052n, retentionScale);
			});
		this.outputBias = new Array(hiddenDim).fill(0);
	}
	function projectLinear(weights, bias, rows, columns, input) {
		var out = new Array(rows);
		for (var row = 0; row < rows; row++) {
			var sum = bias[row];
			for (var col = 0; col < columns; col++) {
				sum += weights[row * columns + col] * input[col];
			}
			out[row] = sum;
		}
		return out;
	}
	StateMatrixMixer.prototype.forward = function (inputs) {
		var d = this.stateDim;
		var state = this.initialState.slice();
		var outputs = [], steps = [];
		var self = this;
		inputs.forEach(function (input) {
			function projected(weights, bias) {
				return projectLinear(weights, bias, d, self.inputDim, input);
			}
			var key = projected(self.keyProjection, self.keyBias)
				.map(function (x) { return Math.tanh(x); });
			var value = projected(self.valueProjection, self.valueBias)
				.map(function (x) { return Math.tanh(x); });
			var query = projected(self.queryProjection, self.queryBias)
				.map(function (x) { return Math.tanh(x); });
			var rowRetention = projected(
				self.rowRetentionProjection, self.rowRetentionBias).map(sigmoid);
			var columnRetention = projected(
				self.columnRetentionProjection, self.columnRetentionBias).map(sigmoid);
			var writeGate = sigmoid(dot(self.writeProjection, input) + self.writeBias);
			var previousState = state;
			var nextState = new Array(d * d);
			for (var row = 0; row < d; row++) {
				for (var col = 0; col < d; col++) {
					var index = row * d + col;
					nextState[index] = rowRetention[row] * columnRetention[col] *
						previousState[index] + writeGate * value[row] * key[col];
				}
			}
			var read = new Array(d).fill(0);
			for (var r2 = 0; r2 < d; r2++) {
				for (var c2 = 0; c2 < d; c2++) {
					read[r2] += nextState[r2 * d + c2] * query[c2];
				}
			}
			var outputPre = self.outputBias.slice();
			for (var r3 = 0; r3 < self.hiddenDim; r3++) {
				for (var c3 = 0; c3 < d; c3++) {
					outputPre[r3] += self.readoutProjection[r3 * d + c3] * read[c3];
				}
				for (var c4 = 0; c4 < self.inputDim; c4++) {
					outputPre[r3] += self.skipProjection[r3 * self.inputDim + c4] * input[c4];
				}
			}
			var output = outputPre.map(function (x) { return Math.tanh(x); });
			state = nextState.slice();
			outputs.push(output);
			steps.push({
				input: input.slice(), key: key, value: value, query: query,
				rowRetention: rowRetention, columnRetention: columnRetention,
				writeGate: writeGate, previousState: previousState,
				nextState: nextState, read: read, output: output,
			});
		});
		return { outputs: outputs, cache: { steps: steps } };
	};
	StateMatrixMixer.prototype.backward = function (cache, outputGradients) {
		var d = this.stateDim;
		var self = this;
		function zerosLike(arr) { return new Array(arr.length).fill(0); }
		var gradients = {
			keyProjection: zerosLike(this.keyProjection), keyBias: zerosLike(this.keyBias),
			valueProjection: zerosLike(this.valueProjection),
			valueBias: zerosLike(this.valueBias),
			queryProjection: zerosLike(this.queryProjection),
			queryBias: zerosLike(this.queryBias),
			rowRetentionProjection: zerosLike(this.rowRetentionProjection),
			rowRetentionBias: zerosLike(this.rowRetentionBias),
			columnRetentionProjection: zerosLike(this.columnRetentionProjection),
			columnRetentionBias: zerosLike(this.columnRetentionBias),
			writeProjection: zerosLike(this.writeProjection), writeBias: 0,
			initialState: zerosLike(this.initialState),
			readoutProjection: zerosLike(this.readoutProjection),
			skipProjection: zerosLike(this.skipProjection),
			outputBias: zerosLike(this.outputBias),
			inputs: cache.steps.map(function () {
				return new Array(self.inputDim).fill(0);
			}),
		};
		function accumulateLinear(weights, input, preGradient, rows, columns,
			weightGradient, biasGradient, inputGradient) {
			for (var row = 0; row < rows; row++) {
				biasGradient[row] += preGradient[row];
				for (var col = 0; col < columns; col++) {
					var index = row * columns + col;
					weightGradient[index] += preGradient[row] * input[col];
					inputGradient[col] += weights[index] * preGradient[row];
				}
			}
		}
		function accumulateProjection(weights, input, activationGradient, activated,
			weightGradient, biasGradient, inputGradient) {
			var preGradient = activationGradient.map(function (g, i) {
				return g * (1 - activated[i] * activated[i]);
			});
			accumulateLinear(weights, input, preGradient, activated.length,
				input.length, weightGradient, biasGradient, inputGradient);
		}
		var nextStateGradient = new Array(d * d).fill(0);
		for (var time = cache.steps.length - 1; time >= 0; time--) {
			var step = cache.steps[time];
			var readGradient = new Array(d).fill(0);
			var inputGradient = new Array(this.inputDim).fill(0);
			for (var row = 0; row < this.hiddenDim; row++) {
				var grad = outputGradients[time][row] *
					(1 - step.output[row] * step.output[row]);
				gradients.outputBias[row] += grad;
				for (var col = 0; col < d; col++) {
					var index = row * d + col;
					gradients.readoutProjection[index] += grad * step.read[col];
					readGradient[col] += this.readoutProjection[index] * grad;
				}
				for (var col2 = 0; col2 < this.inputDim; col2++) {
					var index2 = row * this.inputDim + col2;
					gradients.skipProjection[index2] += grad * step.input[col2];
					inputGradient[col2] += this.skipProjection[index2] * grad;
				}
			}
			var stateGradient = nextStateGradient.slice();
			var queryGradient = new Array(d).fill(0);
			for (var r2 = 0; r2 < d; r2++) {
				for (var c2 = 0; c2 < d; c2++) {
					var idx = r2 * d + c2;
					stateGradient[idx] += readGradient[r2] * step.query[c2];
					queryGradient[c2] += readGradient[r2] * step.nextState[idx];
				}
			}
			var previousStateGradient = new Array(d * d).fill(0);
			var keyGradient = new Array(d).fill(0);
			var valueGradient = new Array(d).fill(0);
			var rowGradient = new Array(d).fill(0);
			var columnGradient = new Array(d).fill(0);
			var writeGradient = 0;
			for (var r3 = 0; r3 < d; r3++) {
				for (var c3 = 0; c3 < d; c3++) {
					var idx2 = r3 * d + c3;
					var grad2 = stateGradient[idx2];
					var retention = step.rowRetention[r3] * step.columnRetention[c3];
					previousStateGradient[idx2] = grad2 * retention;
					rowGradient[r3] += grad2 * step.columnRetention[c3] *
						step.previousState[idx2];
					columnGradient[c3] += grad2 * step.rowRetention[r3] *
						step.previousState[idx2];
					writeGradient += grad2 * step.value[r3] * step.key[c3];
					valueGradient[r3] += grad2 * step.writeGate * step.key[c3];
					keyGradient[c3] += grad2 * step.writeGate * step.value[r3];
				}
			}
			accumulateProjection(this.queryProjection, step.input, queryGradient,
				step.query, gradients.queryProjection, gradients.queryBias, inputGradient);
			accumulateProjection(this.keyProjection, step.input, keyGradient,
				step.key, gradients.keyProjection, gradients.keyBias, inputGradient);
			accumulateProjection(this.valueProjection, step.input, valueGradient,
				step.value, gradients.valueProjection, gradients.valueBias, inputGradient);
			var rowPreGradient = rowGradient.map(function (g, i) {
				return g * step.rowRetention[i] * (1 - step.rowRetention[i]);
			});
			accumulateLinear(this.rowRetentionProjection, step.input, rowPreGradient,
				d, this.inputDim, gradients.rowRetentionProjection,
				gradients.rowRetentionBias, inputGradient);
			var colPreGradient = columnGradient.map(function (g, i) {
				return g * step.columnRetention[i] * (1 - step.columnRetention[i]);
			});
			accumulateLinear(this.columnRetentionProjection, step.input, colPreGradient,
				d, this.inputDim, gradients.columnRetentionProjection,
				gradients.columnRetentionBias, inputGradient);
			var writePreGradient = writeGradient * step.writeGate * (1 - step.writeGate);
			gradients.writeBias += writePreGradient;
			for (var col3 = 0; col3 < this.inputDim; col3++) {
				gradients.writeProjection[col3] += writePreGradient * step.input[col3];
				inputGradient[col3] += this.writeProjection[col3] * writePreGradient;
			}
			gradients.inputs[time] = inputGradient;
			nextStateGradient = previousStateGradient;
		}
		gradients.initialState = nextStateGradient;
		return gradients;
	};
	StateMatrixMixer.prototype.applyGradients = function (gradients, lr) {
		var fields = ['keyProjection', 'keyBias', 'valueProjection', 'valueBias',
			'queryProjection', 'queryBias', 'rowRetentionProjection',
			'rowRetentionBias', 'columnRetentionProjection', 'columnRetentionBias',
			'writeProjection', 'initialState', 'readoutProjection',
			'skipProjection', 'outputBias'];
		var self = this;
		fields.forEach(function (field) {
			applyClipped(self[field], gradients[field], lr);
		});
		this.writeBias -= lr * clipGrad(gradients.writeBias);
	};
	/* ---- sulora.rs ---- */
	function suloraSignedUnit(seed, salt, index) {
		var bits = Number(mix64(BigInt(seed) ^ BigInt(salt) ^ BigInt(index)) >> 40n);
		return 2 * bits / ((1 << 24) - 1) - 1;
	}
	function SuLoraAdapter(masterSeed, inputWidth, outputWidth, config) {
		config = config || {};
		var rank = config.rank, expertCount = config.expertCount, alpha = config.alpha;
		if (!inputWidth || !(rank >= 1 && rank <= 8) || rank > inputWidth ||
			!(expertCount >= rank + 1 && expertCount <= 32) ||
			!(alpha >= 1 && alpha <= 16)) {
			throw new Error('The bounded SuLoRA reference supports rank 1-8 ' +
				'(no greater than input width), expert count rank+1-32, and alpha 1-16.');
		}
		if (!outputWidth) throw new Error('The SuLoRA output width must be nonzero.');
		this.rank = rank;
		this.expertCount = expertCount;
		this.alpha = alpha;
		this.inputWidth = inputWidth;
		this.outputWidth = outputWidth;
		this.initializationSeed = mix64(BigInt(masterSeed) ^ 0x53554c4f52410001n);
		var seed = this.initializationSeed;
		this.inputBasis = Array.from({ length: rank * inputWidth }, function (_, index) {
			return suloraSignedUnit(seed, 0x53554c4f52410002n, index) * 0.08;
		});
		this.router = Array.from({ length: expertCount * inputWidth }, function (_, index) {
			return suloraSignedUnit(seed, 0x53554c4f52410003n, index) * 0.01;
		});
		this.subspaces = new Array(expertCount * outputWidth).fill(0);
	}
	SuLoraAdapter.prototype.forward = function (inputs) {
		if (!inputs.length || inputs.some(function (input) {
			return input.length !== this.inputWidth;
		}.bind(this))) {
			throw new Error('SuLoRA expects a non-empty finite sequence at its configured input width.');
		}
		var meanInput = new Array(this.inputWidth).fill(0);
		inputs.forEach(function (input) {
			input.forEach(function (value, i) { meanInput[i] += value / inputs.length; });
		});
		var logits = [];
		for (var expert = 0; expert < this.expertCount; expert++) {
			logits.push(dot(
				this.router.slice(expert * this.inputWidth, (expert + 1) * this.inputWidth),
				meanInput));
		}
		var maxLogit = Math.max.apply(null, logits);
		var exps = logits.map(function (logit) { return Math.exp(logit - maxLogit); });
		var sum = Math.max(exps.reduce(function (a, b) { return a + b; }, 0), 1e-38);
		var probabilities = exps.map(function (v) { return v / sum; });
		var selectedExperts = probabilities.map(function (_, i) { return i; })
			.sort(function (a, b) {
				return probabilities[b] - probabilities[a] || a - b;
			}).slice(0, this.rank);
		var projections = new Array(inputs.length * this.rank).fill(0);
		var deltas = inputs.map(function () {
			return new Array(this.outputWidth).fill(0);
		}.bind(this));
		var self = this;
		inputs.forEach(function (input, time) {
			for (var rankIndex = 0; rankIndex < self.rank; rankIndex++) {
				var basisStart = rankIndex * self.inputWidth;
				var projection = dot(
					self.inputBasis.slice(basisStart, basisStart + self.inputWidth), input);
				projections[time * self.rank + rankIndex] = projection;
				var expert = selectedExperts[rankIndex];
				var routeScale = self.alpha * probabilities[expert] * projection;
				var subspaceStart = expert * self.outputWidth;
				for (var output = 0; output < self.outputWidth; output++) {
					deltas[time][output] +=
						self.subspaces[subspaceStart + output] * routeScale;
				}
			}
		});
		return {
			outputs: deltas,
			cache: {
				sequenceLen: inputs.length, meanInput: meanInput,
				probabilities: probabilities, selectedExperts: selectedExperts,
				projections: projections,
			},
		};
	};
	/** Selected expert identities held fixed locally; softmax grads
	 * flow to all expert logits. Basis is frozen (no grad). */
	SuLoraAdapter.prototype.backward = function (inputs, cache, outputGradients) {
		var gradients = {
			subspaces: new Array(this.subspaces.length).fill(0),
			router: new Array(this.router.length).fill(0),
			inputs: inputs.map(function () {
				return new Array(this.inputWidth).fill(0);
			}.bind(this)),
		};
		var selectedProbabilityGradients = new Array(this.expertCount).fill(0);
		var self = this;
		inputs.forEach(function (input, time) {
			cache.selectedExperts.forEach(function (expert, rankIndex) {
				var projection = cache.projections[time * self.rank + rankIndex];
				var subspaceStart = expert * self.outputWidth;
				var routeProbability = cache.probabilities[expert];
				var projectionGradient = 0;
				for (var output = 0; output < self.outputWidth; output++) {
					var upstream = outputGradients[time][output];
					var subspaceIndex = subspaceStart + output;
					gradients.subspaces[subspaceIndex] +=
						self.alpha * routeProbability * projection * upstream;
					projectionGradient += self.subspaces[subspaceIndex] * upstream;
					selectedProbabilityGradients[expert] +=
						self.alpha * self.subspaces[subspaceIndex] * projection * upstream;
				}
				projectionGradient *= self.alpha * routeProbability;
				var basisStart = rankIndex * self.inputWidth;
				for (var inputIndex = 0; inputIndex < self.inputWidth; inputIndex++) {
					gradients.inputs[time][inputIndex] +=
						projectionGradient * self.inputBasis[basisStart + inputIndex];
				}
			});
		});
		var selectedDot = cache.selectedExperts.reduce(function (sum, expert) {
			return sum + cache.probabilities[expert] * selectedProbabilityGradients[expert];
		}, 0);
		for (var expert = 0; expert < this.expertCount; expert++) {
			var logitGradient = cache.probabilities[expert] *
				(selectedProbabilityGradients[expert] - selectedDot);
			var routerStart = expert * this.inputWidth;
			for (var inputIndex = 0; inputIndex < this.inputWidth; inputIndex++) {
				gradients.router[routerStart + inputIndex] =
					logitGradient * cache.meanInput[inputIndex];
				var pooled = logitGradient *
					this.router[routerStart + inputIndex] / inputs.length;
				gradients.inputs.forEach(function (inputGradient) {
					inputGradient[inputIndex] += pooled;
				});
			}
		}
		return gradients;
	};
	SuLoraAdapter.prototype.applyGradients = function (gradients, lr) {
		applyClipped(this.subspaces, gradients.subspaces, lr);
		applyClipped(this.router, gradients.router, lr);
	};

	/* ---------------- brain persistence (KEIMBRN1) ----------------
	 * pseudo_brain.rs save_state/load_state layout, byte-compatible:
	 * magic "KEIMBRN1", f32s titans.w2, f32s esn.readout (u64 LE len
	 * + f32 LE), strs teacher "prompt\tresponse", strs negative
	 * actions, strs skills "name\tstep...", optional tail calibration
	 * 10x(u32 n, u32 correct), strs discourse entities (<=16),
	 * u64 finalized; FNV-1a64 checksum u64 LE appended. Load is
	 * fail-closed with Rust-shaped errors. On-device only. */
	function fnv1a64(bytes) {
		var hash = 0xcbf29ce484222325n;
		for (var i = 0; i < bytes.length; i++) {
			hash ^= BigInt(bytes[i]);
			hash = (hash * 0x100000001b3n) & MASK64;
		}
		return hash;
	}
	function serializeBrainState(state) {
		var out = [];
		var encoder = new TextEncoder();
		function pushBytes(list) {
			for (var i = 0; i < list.length; i++) out.push(list[i] & 0xff);
		}
		function pushU32(value) {
			pushBytes([value, value >> 8, value >> 16, value >> 24]);
		}
		function pushU64(value) {
			var v = BigInt(value);
			for (var i = 0; i < 8; i++) {
				out.push(Number(v & 0xffn));
				v >>= 8n;
			}
		}
		function pushF32s(values) {
			pushU64(values.length);
			var buffer = new DataView(new ArrayBuffer(4));
			values.forEach(function (value) {
				buffer.setFloat32(0, value, true);
				pushBytes([buffer.getUint8(0), buffer.getUint8(1),
					buffer.getUint8(2), buffer.getUint8(3)]);
			});
		}
		function pushStrs(values) {
			pushU64(values.length);
			values.forEach(function (value) {
				var encoded = encoder.encode(String(value));
				pushU64(encoded.length);
				pushBytes(Array.from(encoded));
			});
		}
		pushBytes(Array.from(encoder.encode('KEIMBRN1')));
		pushF32s(state.titansW2 || []);
		pushF32s(state.esnReadout || []);
		pushStrs((state.teacher || []).map(function (record) {
			return record.prompt + '\t' + record.response;
		}));
		pushStrs(state.negativeActions || []);
		var skills = state.skills || {};
		pushStrs(Object.keys(skills).sort().map(function (name) {
			return [name].concat(skills[name]).join('\t');
		}));
		var bins = state.calibrationBins || [];
		for (var b = 0; b < 10; b++) {
			var bin = bins[b] || [0, 0];
			pushU32(bin[0] >>> 0);
			pushU32(bin[1] >>> 0);
		}
		pushStrs((state.discourseEntities || []).slice(0, 16));
		pushU64(state.finalizedAnswers || 0);
		if (state.chimeraPack && state.chimeraPack.length) {
			pushF32s(Array.from(state.chimeraPack));
		}
		var body = Uint8Array.from(out);
		var checksum = fnv1a64(body);
		var full = new Uint8Array(body.length + 8);
		full.set(body);
		for (var i = 0; i < 8; i++) {
			full[body.length + i] = Number((checksum >> BigInt(8 * i)) & 0xffn);
		}
		return full;
	}
	function deserializeBrainState(bytes, expected) {
		bytes = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes || []);
		expected = expected || {};
		if (bytes.length < 16 ||
			new TextDecoder().decode(bytes.subarray(0, 8)) !== 'KEIMBRN1') {
			throw new Error('bad brain state magic');
		}
		var body = bytes.subarray(0, bytes.length - 8);
		var stored = 0n;
		for (var i = 7; i >= 0; i--) {
			stored = (stored << 8n) | BigInt(bytes[bytes.length - 8 + i]);
		}
		if (fnv1a64(body) !== stored) {
			throw new Error('brain state checksum mismatch');
		}
		var view = new DataView(body.buffer, body.byteOffset, body.byteLength);
		var cursor = 8;
		function need(count) {
			if (cursor + count > body.length) {
				throw new Error('truncated brain state');
			}
		}
		function readU64() {
			need(8);
			var value = view.getBigUint64(cursor, true);
			cursor += 8;
			return value;
		}
		function readU32() {
			need(4);
			var value = view.getUint32(cursor, true);
			cursor += 4;
			return value;
		}
		function readF32s(expectedLength) {
			var count = readU64();
			if (count > 1000000n) throw new Error('brain state size out of bounds');
			var values = [];
			for (var j = 0; j < Number(count); j++) {
				need(4);
				var value = view.getFloat32(cursor, true);
				cursor += 4;
				if (!Number.isFinite(value)) {
					throw new Error('non-finite value in brain state');
				}
				values.push(value);
			}
			if (expectedLength != null && values.length !== expectedLength) {
				throw new Error('brain state dimension mismatch');
			}
			return values;
		}
		function readStrs() {
			var count = readU64();
			if (count > 100000n) throw new Error('brain state count out of bounds');
			var values = [];
			var decoder = new TextDecoder('utf-8', { fatal: true });
			for (var j = 0; j < Number(count); j++) {
				var length = readU64();
				if (length > 1000000n) {
					throw new Error('brain state string out of bounds');
				}
				need(Number(length));
				try {
					values.push(decoder.decode(
						body.subarray(cursor, cursor + Number(length))));
				} catch (error) {
					throw new Error('invalid utf8 in brain state');
				}
				cursor += Number(length);
			}
			return values;
		}
		var titansW2 = readF32s(expected.titansW2);
		var esnReadout = readF32s(expected.esnReadout);
		var teacher = readStrs().map(function (line) {
			var tab = line.indexOf('\t');
			return tab < 0
				? { prompt: line, response: '' }
				: { prompt: line.slice(0, tab), response: line.slice(tab + 1) };
		});
		var negativeActions = readStrs();
		var skills = {};
		readStrs().forEach(function (line) {
			var parts = line.split('\t');
			if (parts.length >= 3) skills[parts[0]] = parts.slice(1);
		});
		var calibrationBins = [];
		var discourseEntities = [];
		var finalizedAnswers = 0;
		var chimeraPack = [];
		if (cursor < body.length) {
			for (var b = 0; b < 10; b++) {
				var n = readU32();
				var correct = readU32();
				if (correct > n) throw new Error('calibration bin invalid');
				calibrationBins.push([n, correct]);
			}
			discourseEntities = readStrs();
			if (discourseEntities.length > 16) {
				throw new Error('discourse entities out of bounds');
			}
			finalizedAnswers = Number(readU64());
			if (cursor < body.length) {
				chimeraPack = readF32s(expected.chimeraPack);
			}
		}
		return {
			titansW2: titansW2, esnReadout: esnReadout, teacher: teacher,
			negativeActions: negativeActions, skills: skills,
			calibrationBins: calibrationBins,
			discourseEntities: discourseEntities,
			finalizedAnswers: finalizedAnswers,
			chimeraPack: chimeraPack,
		};
	}
	/** Wire an MlBrain to/from the KEIMBRN1 state object. */
	MlBrain.prototype.saveState = function () {
		this.ensureTeacher();
		var core = this.core;
		if (core && core.ensure) core.ensure();
		var titansW2 = core && core.titans ? Array.from(core.titans.w2) : [];
		var esnReadout = core && core.esn ? Array.from(core.esn.readout) : [];
		var skills = {};
		var skillMap = this.skills.skills;
		Object.keys(skillMap).forEach(function (name) {
			skills[name] = skillMap[name].slice();
		});
		return serializeBrainState({
			titansW2: titansW2,
			esnReadout: esnReadout,
			teacher: this.teacher.records,
			negativeActions: this.negative.entries.map(function (e) { return e.action; }),
			skills: skills,
			calibrationBins: this.calibration ? this.calibration.bins : [],
			discourseEntities: this.discourse.entities,
			finalizedAnswers: this.finalizedAnswers,
			chimeraPack: core && core.chimera
				? core.chimera.serializePack() : [],
		});
	};
	MlBrain.prototype.loadState = function (bytes) {
		this.ensureTeacher();
		var core = this.core;
		var state = deserializeBrainState(bytes, {
			titansW2: core && core.titans ? core.titans.w2.length : undefined,
			esnReadout: core && core.esn ? core.esn.readout.length : undefined,
		});
		if (core && core.titans && state.titansW2.length) {
			core.titans.w2.set(state.titansW2);
		}
		if (core && core.esn && state.esnReadout.length) {
			core.esn.readout.set(state.esnReadout);
		}
		if (core && core.chimera && state.chimeraPack &&
			state.chimeraPack.length) {
			/* Full Chimera+Titans state; pack wins over the legacy
			 * titans.w2 field (same values, wider state). */
			core.chimera.loadPack(Float32Array.from(state.chimeraPack));
		}
		this.teacher.records = state.teacher.slice();
		this.teacher.anchors = state.teacher.slice(0, 100).map(function (record) {
			return { promptHv: bundle32(record.prompt), response: record.response };
		});
		var negative = this.negative;
		state.negativeActions.forEach(function (action) {
			negative.entries.push({ context: new Array(BRAIN_DIM).fill(0), action: action });
			if (negative.entries.length > 512) negative.entries.shift();
		});
		var skills = this.skills;
		Object.keys(state.skills).forEach(function (name) {
			skills.learn(name, state.skills[name]);
		});
		if (this.calibration && state.calibrationBins.length) {
			this.calibration.bins = state.calibrationBins.map(function (bin) {
				return bin.slice();
			});
		}
		if (state.discourseEntities.length) {
			this.discourse.entities = state.discourseEntities.slice(0, 16);
		}
		this.finalizedAnswers = state.finalizedAnswers;
		return state;
	};
	MlBrain.prototype.processChecked = function (query, retrieved) {
		if (!query || !String(query).trim()) throw new Error('empty query');
		if (new TextEncoder().encode(String(query)).length > 65536) {
			throw new Error('query exceeds 65536 bytes');
		}
		if (String(query).indexOf('\0') >= 0) throw new Error('query contains NUL');
		return this.process(query, retrieved);
	};
	/** IndexedDB (db 'stanpress-ai', store 'brain', key 'state') with
	 * localStorage base64 fallback. On-device only; injectable for
	 * tests. All methods return Promises. */
	function BrainStore(options) {
		options = options || {};
		this.indexedDB = options.indexedDB ||
			(typeof indexedDB !== 'undefined' ? indexedDB : null);
		this.localStorage = options.localStorage ||
			(typeof localStorage !== 'undefined' ? localStorage : null);
		this.dbName = options.dbName || 'stanpress-ai';
		this.storeName = options.storeName || 'brain';
		this.key = options.key || 'state';
	}
	BrainStore.prototype._open = function () {
		var self = this;
		return new Promise(function (resolve, reject) {
			var request = self.indexedDB.open(self.dbName, 1);
			request.onupgradeneeded = function () {
				request.result.createObjectStore(self.storeName);
			};
			request.onsuccess = function () { resolve(request.result); };
			request.onerror = function () { reject(request.error); };
		});
	};
	BrainStore.prototype._idb = function (mode, operation) {
		var self = this;
		return this._open().then(function (db) {
			return new Promise(function (resolve, reject) {
				var tx = db.transaction(self.storeName, mode);
				var request = operation(tx.objectStore(self.storeName));
				tx.oncomplete = function () { db.close(); resolve(request && request.result); };
				tx.onerror = function () { db.close(); reject(tx.error); };
			});
		});
	};
	var BASE64_ALPHABET =
		'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
	function bytesToBase64(bytes) {
		var out = '';
		for (var i = 0; i < bytes.length; i += 3) {
			var a = bytes[i];
			var b = i + 1 < bytes.length ? bytes[i + 1] : 0;
			var c = i + 2 < bytes.length ? bytes[i + 2] : 0;
			out += BASE64_ALPHABET[a >> 2] +
				BASE64_ALPHABET[((a & 3) << 4) | (b >> 4)] +
				(i + 1 < bytes.length
					? BASE64_ALPHABET[((b & 15) << 2) | (c >> 6)] : '=') +
				(i + 2 < bytes.length ? BASE64_ALPHABET[c & 63] : '=');
		}
		return out;
	}
	function base64ToBytes(text) {
		var clean = String(text).replace(/=+$/, '');
		var bytes = [];
		var buffer = 0, bits = 0;
		for (var i = 0; i < clean.length; i++) {
			var value = BASE64_ALPHABET.indexOf(clean[i]);
			if (value < 0) continue;
			buffer = (buffer << 6) | value;
			bits += 6;
			if (bits >= 8) {
				bits -= 8;
				bytes.push((buffer >> bits) & 0xff);
			}
		}
		return Uint8Array.from(bytes);
	}
	BrainStore.prototype.save = function (bytes) {
		var self = this;
		bytes = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
		if (this.indexedDB) {
			return this._idb('readwrite', function (store) {
				return store.put(bytes, self.key);
			}).then(function () { return 'indexeddb'; });
		}
		if (this.localStorage) {
			this.localStorage.setItem(
				this.dbName + ':' + this.key, bytesToBase64(bytes));
			return Promise.resolve('localstorage');
		}
		return Promise.reject(new Error('no on-device storage available'));
	};
	BrainStore.prototype.restore = function () {
		var self = this;
		if (this.indexedDB) {
			return this._idb('readonly', function (store) {
				return store.get(self.key);
			}).then(function (value) {
				return value ? Uint8Array.from(value) : null;
			});
		}
		if (this.localStorage) {
			var text = this.localStorage.getItem(this.dbName + ':' + this.key);
			return Promise.resolve(text ? base64ToBytes(text) : null);
		}
		return Promise.resolve(null);
	};
	BrainStore.prototype.clear = function () {
		var self = this;
		if (this.indexedDB) {
			return this._idb('readwrite', function (store) {
				return store.delete(self.key);
			}).then(function () { return 'indexeddb'; });
		}
		if (this.localStorage) {
			this.localStorage.removeItem(this.dbName + ':' + this.key);
			return Promise.resolve('localstorage');
		}
		return Promise.resolve('none');
	};

	/* ============================================================
	 * Gap-closure dispatchers / seams (pseudo_sweep_ml.rs answer,
	 * pseudo_multimodal.rs answer + PNM/BMP decode_image,
	 * pseudo_tools.rs MCP catalog / rank_with_context / api_*).
	 * Pure client-side: nothing here fetches. fetch_and_summarize
	 * stays out by design — static hosting has no server fetch;
	 * callers supply result rows/bodies and summarize locally.
	 * ============================================================ */

	/* ---- pseudo_sweep_ml.rs answer() prefix dispatcher ----
	 * Explicit prefixes only; anything else declines (null).
	 * Labeled set = space-separated f1,f2=label samples, optional
	 * "? f1,f2" query point. Bounds are the Rust constants. */
	var SWEEP_MAX_QUERY = 16384, SWEEP_MAX_SAMPLES = 2000, SWEEP_MAX_DIM = 32;
	function sweepFmtVec(v) { return v.map(fmtNum).join(','); }
	function sweepParseNum(tok) {
		if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(tok)) return null;
		var v = Number(tok);
		return isFinite(v) ? v : null;
	}
	function sweepParseNums(s, max) {
		var out = [], toks = String(s).split(/[,\s]+/).filter(Boolean);
		for (var i = 0; i < toks.length; i++) {
			var v = sweepParseNum(toks[i]);
			if (v === null) return null;
			out.push(v);
			if (out.length > max) return null;
		}
		return out;
	}
	function sweepParsePoints(s) {
		var out = [], toks = String(s).split(/\s+/).filter(Boolean);
		for (var i = 0; i < toks.length; i++) {
			var p = sweepParseNums(toks[i].replace(/^,+|,+$/g, ''),
				SWEEP_MAX_DIM);
			if (!p || !p.length) return null;
			out.push(p);
			if (out.length > SWEEP_MAX_SAMPLES) return null;
		}
		if (!out.length || out.some(function (p) {
			return p.length !== out[0].length;
		})) return null;
		return out;
	}
	/* "f1,f2=label ... ? q1,q2" -> {xs, ys, query} or null. */
	function sweepParseLabeled(s) {
		var qpos = s.indexOf('?');
		var data = qpos >= 0 ? s.slice(0, qpos) : s;
		var query = null;
		if (qpos >= 0) {
			query = sweepParseNums(s.slice(qpos + 1).trim(), SWEEP_MAX_DIM);
			if (!query) return null;
		}
		var xs = [], ys = [], toks = data.split(/\s+/).filter(Boolean);
		for (var i = 0; i < toks.length; i++) {
			var eq = toks[i].lastIndexOf('=');
			if (eq < 0) return null;
			var x = sweepParseNums(toks[i].slice(0, eq), SWEEP_MAX_DIM);
			var y = sweepParseNum(toks[i].slice(eq + 1));
			if (!x || !x.length || y === null) return null;
			xs.push(x); ys.push(y);
			if (xs.length > SWEEP_MAX_SAMPLES) return null;
		}
		if (xs.length < 2 || xs.some(function (x) {
			return x.length !== xs[0].length;
		})) return null;
		if (query && query.length !== xs[0].length) return null;
		return { xs: xs, ys: ys, query: query };
	}
	function sweepParseKv(s) {
		var kv = {};
		String(s).split(/\s+/).filter(Boolean).forEach(function (tok) {
			var eq = tok.indexOf('=');
			if (eq > 0) kv[tok.slice(0, eq).toLowerCase()] = tok.slice(eq + 1);
		});
		return kv;
	}
	function sweepKvF64(kv, key, dflt) {
		if (!(key in kv)) return dflt;
		var v = sweepParseNum(kv[key]);
		return v === null ? dflt : v;
	}
	function sweepKvNums(kv, key) {
		return key in kv ? sweepParseNums(kv[key], SWEEP_MAX_SAMPLES) : null;
	}
	function sweepKvMatrix(kv, key) {
		if (!(key in kv)) return null;
		var rows = kv[key].split(';').map(function (row) {
			return sweepParseNums(row, SWEEP_MAX_DIM);
		});
		return rows.some(function (r) { return !r; }) ? null : rows;
	}
	function sweepIsBinary(ys) {
		return ys.every(function (y) { return y === 0 || y === 1; }) &&
			ys.some(function (y) { return y === 0; }) &&
			ys.some(function (y) { return y === 1; });
	}
	function sweepTrainAccuracy(xs, ys, proba) {
		var correct = xs.filter(function (x, i) {
			return (proba(x) >= 0.5) === (ys[i] > 0.5);
		}).length;
		return correct / xs.length;
	}
	function sweepDebugList(v) { return '[' + v.join(', ') + ']'; }

	/* Sketches for the bloom/countmin/hll/minhash prefixes, with
	 * the Rust hash64 (FNV-1a + splitmix finalizer, seed*golden).
	 * stanpress-ai-reason.js carries its own variants; these are
	 * the sweep-faithful ones the dispatcher answers with. */
	function sweepHash64(str, seed) {
		var h = 0xcbf29ce484222325n ^
			((BigInt(seed || 0) * 0x9E3779B97F4A7C15n) & MASK64);
		var bytes = new TextEncoder().encode(String(str));
		for (var i = 0; i < bytes.length; i++) {
			h ^= BigInt(bytes[i]);
			h = (h * 0x100000001b3n) & MASK64;
		}
		h ^= h >> 30n; h = (h * 0xBF58476D1CE4E5B9n) & MASK64;
		h ^= h >> 27n; h = (h * 0x94D049BB133111EBn) & MASK64;
		return (h ^ (h >> 31n)) & MASK64;
	}
	function SweepBloom(m, k) {
		this.m = Math.max(64, m | 0); this.k = Math.max(1, k | 0);
		this.bits = new Uint8Array(Math.ceil(this.m / 8)); this.inserted = 0;
	}
	SweepBloom.withCapacity = function (n, fpr) {
		var m = Math.ceil(-n * Math.log(fpr) / Math.pow(Math.LN2, 2));
		var k = Math.max(1, Math.round((m / Math.max(n, 1)) * Math.LN2));
		return new SweepBloom(m, k);
	};
	SweepBloom.prototype.positions = function (item) {
		var h1 = sweepHash64(item, 0), h2 = sweepHash64(item, 1) | 1n, out = [];
		for (var i = 0; i < this.k; i++)
			out.push(Number((h1 + BigInt(i) * h2) % BigInt(this.m)));
		return out;
	};
	SweepBloom.prototype.insert = function (item) {
		var self = this;
		this.positions(item).forEach(function (p) {
			self.bits[p >> 3] |= 1 << (p & 7);
		});
		this.inserted++;
	};
	SweepBloom.prototype.contains = function (item) {
		var self = this;
		return this.positions(item).every(function (p) {
			return (self.bits[p >> 3] >> (p & 7)) & 1;
		});
	};
	SweepBloom.prototype.estimatedFpr = function () {
		return Math.pow(1 - Math.exp(-this.k * this.inserted / this.m), this.k);
	};
	SweepBloom.prototype.fillRatio = function () {
		var set = 0;
		this.bits.forEach(function (b) {
			while (b) { set += b & 1; b >>= 1; }
		});
		return set / this.m;
	};
	function SweepCountMin(width, depth) {
		this.width = Math.max(16, width | 0);
		this.depth = Math.max(1, depth | 0);
		this.table = Array.from({ length: this.depth },
			function () { return new Uint32Array(this.width); }.bind(this));
		this.total = 0;
	}
	SweepCountMin.prototype.cols = function (item) {
		var out = [];
		for (var row = 0; row < this.depth; row++)
			out.push(Number(sweepHash64(item, row + 7) % BigInt(this.width)));
		return out;
	};
	SweepCountMin.prototype.addConservative = function (item, count) {
		var cols = this.cols(item), self = this;
		var min = Math.min.apply(null, cols.map(function (c, row) {
			return self.table[row][c];
		}));
		cols.forEach(function (c, row) {
			if (self.table[row][c] === min) self.table[row][c] += count;
		});
		this.total += count;
	};
	SweepCountMin.prototype.estimate = function (item) {
		var self = this;
		return Math.min.apply(null, this.cols(item).map(function (c, row) {
			return self.table[row][c];
		}));
	};
	function SweepHll(p) {
		this.p = clamp(p | 0, 4, 18);
		this.registers = new Uint8Array(1 << this.p);
	}
	SweepHll.prototype.add = function (item) {
		var h = sweepHash64(item, 0x484C4C);
		var idx = Number(h >> BigInt(64 - this.p));
		var rest = (h << BigInt(this.p)) & MASK64;
		var rank;
		if (rest === 0n) rank = 64 - this.p + 1;
		else {
			rank = 1;
			while (rank <= 64 - this.p &&
				((rest >> BigInt(64 - rank)) & 1n) === 0n) rank++;
		}
		if (rank > this.registers[idx]) this.registers[idx] = rank;
	};
	SweepHll.prototype.estimate = function () {
		var m = this.registers.length;
		var alpha = m === 16 ? 0.673 : m === 32 ? 0.697 : m === 64 ? 0.709
			: 0.7213 / (1 + 1.079 / m);
		var sum = 0, zeros = 0;
		this.registers.forEach(function (r) {
			sum += Math.pow(2, -r);
			if (!r) zeros++;
		});
		var est = alpha * m * m / sum;
		if (est <= 2.5 * m && zeros > 0) est = m * Math.log(m / zeros);
		var two64 = 18446744073709551616;
		if (est > two64 / 30) est = -two64 * Math.log(1 - est / two64);
		return est;
	};
	function sweepMinHashSignature(items, k) {
		var rng = new Rng(0x4D494E48415348n);
		var sig = [];
		for (var i = 0; i < k; i++) {
			var a = rng.nextU64() | 1n, b = rng.nextU64(), best = null;
			items.forEach(function (item) {
				var v = (a * sweepHash64(item, 3) + b) & MASK64;
				if (best === null || v < best) best = v;
			});
			sig.push(best === null ? MASK64 : best);
		}
		return sig;
	}

	/* sweepMlAnswer(query): pseudo_sweep_ml.rs answer() verbatim
	 * prefixes/formats. {text, confidence, mechanism} or null. */
	function sweepMlAnswer(query) {
		var q = String(query == null ? '' : query).trim();
		if (!q || q.length > SWEEP_MAX_QUERY) return null;
		var colon = q.indexOf(':');
		if (colon < 0) return null;
		var headWords = q.slice(0, colon).trim().toLowerCase()
			.split(/\s+/).filter(Boolean);
		if (!headWords.length) return null;
		var name = headWords[0];
		var payload = q.slice(colon + 1).trim();
		var labeled, points, kv, i;
		switch (name) {
			case 'logistic': case 'perceptron': case 'pa': case 'ftrl':
			case 'svm': {
				labeled = sweepParseLabeled(payload);
				if (!labeled || !sweepIsBinary(labeled.ys)) return null;
				var dim = labeled.xs[0].length;
				var scale = 1;
				labeled.xs.forEach(function (x) {
					x.forEach(function (v) { scale = Math.max(scale, Math.abs(v)); });
				});
				var nxs = labeled.xs.map(function (x) {
					return x.map(function (v) { return v / scale; });
				});
				var nq = labeled.query
					? labeled.query.map(function (v) { return v / scale; }) : null;
				var proba, desc, mech, model;
				if (name === 'logistic') {
					model = new OnlineLogistic(dim, 0.5, 1e-4);
					model.train(nxs, labeled.ys, 300);
					desc = 'w=[' + sweepFmtVec(model.w) + '] b=' + fmtNum(model.b);
					proba = function (x) { return model.predictProba(x); };
					mech = 'online-logistic';
				} else if (name === 'perceptron') {
					model = new Perceptron(dim);
					model.train(nxs, labeled.ys, 200);
					desc = 'w=[' + sweepFmtVec(model.w) + '] b=' + fmtNum(model.b) +
						' mistakes=' + model.mistakes;
					proba = function (x) { return sigmoid(model.averagedScore(x)); };
					mech = 'perceptron';
				} else if (name === 'pa') {
					model = new PassiveAggressive(dim, 1.0);
					model.train(nxs, labeled.ys, 200);
					desc = 'w=[' + sweepFmtVec(model.w) + '] b=' + fmtNum(model.b);
					proba = function (x) { return sigmoid(model.score(x)); };
					mech = 'passive-aggressive';
				} else if (name === 'ftrl') {
					model = new Ftrl(dim, 0.5, 1e-4, 1.0);
					model.train(nxs, labeled.ys, 300);
					var w = model.weights();
					desc = 'w=[' + sweepFmtVec(w.slice(0, dim)) + '] b=' +
						fmtNum(w[dim]);
					proba = function (x) { return model.predictProba(x); };
					mech = 'ftrl';
				} else {
					model = new PegasosSvm(dim, 0.01);
					model.train(nxs, labeled.ys, 300);
					desc = 'w=[' + sweepFmtVec(model.w) + '] b=' + fmtNum(model.b);
					proba = function (x) { return sigmoid(model.score(x)); };
					mech = 'pegasos-svm';
				}
				var acc = sweepTrainAccuracy(nxs, labeled.ys, proba);
				if (nq) {
					var p = proba(nq);
					return ans('class ' + (p >= 0.5 ? 1 : 0) + ' (p=' +
						p.toFixed(4) + ') for [' + sweepFmtVec(labeled.query) +
						']; train accuracy ' + acc.toFixed(3) + '; ' + desc,
						0.5 + Math.abs(p - 0.5), mech);
				}
				return ans('trained ' + mech + ': train accuracy ' +
					acc.toFixed(3) + '; ' + desc, acc, mech);
			}
			case 'knn': {
				var kk = parseInt(headWords[1], 10);
				if (!isFinite(kk)) kk = 3;
				labeled = sweepParseLabeled(payload);
				if (!labeled || !labeled.query) return null;
				var knn = new Knn(labeled.xs,
					labeled.ys.map(function (y) { return Math.round(y); }), kk);
				var pred = knn.predict(labeled.query);
				return ans('class ' + pred.label + ' (vote share ' +
					pred.confidence.toFixed(3) + ', k=' + kk + ') for [' +
					sweepFmtVec(labeled.query) + ']', pred.confidence, 'knn');
			}
			case 'naivebayes': case 'nb': {
				labeled = sweepParseLabeled(payload);
				if (!labeled || !labeled.query) return null;
				var nb = GaussianNb.fit(labeled.xs,
					labeled.ys.map(function (y) { return Math.round(y); }), 1e-9);
				var nbPred = nb.predict(labeled.query);
				return ans('class ' + nbPred.label + ' (posterior ' +
					nbPred.confidence.toFixed(4) + ') for [' +
					sweepFmtVec(labeled.query) + ']', nbPred.confidence,
					'naive-bayes');
			}
			case 'forest': case 'randomforest': {
				labeled = sweepParseLabeled(payload);
				if (!labeled || !labeled.query) return null;
				var forest = RandomForest.fit(labeled.xs,
					labeled.ys.map(function (y) { return Math.round(y); }),
					101, 8, 42);
				var fPred = forest.predict(labeled.query);
				return ans('class ' + fPred.label + ' (vote ' +
					fPred.confidence.toFixed(3) + ', 101 trees) for [' +
					sweepFmtVec(labeled.query) + ']', fPred.confidence,
					'random-forest');
			}
			case 'gbdt': {
				labeled = sweepParseLabeled(payload);
				if (!labeled || !labeled.query || !sweepIsBinary(labeled.ys))
					return null;
				var gbdt = Gbdt.fit(labeled.xs, labeled.ys, 100, 0.1, 3);
				var gp2 = gbdt.predictProba(labeled.query);
				return ans('class ' + (gp2 >= 0.5 ? 1 : 0) + ' (p=' +
					gp2.toFixed(4) + ', 100 boosted trees) for [' +
					sweepFmtVec(labeled.query) + ']',
					0.5 + Math.abs(gp2 - 0.5), 'gbdt');
			}
			case 'kernelridge': case 'gp': {
				labeled = sweepParseLabeled(payload);
				if (!labeled || !labeled.query) return null;
				var kernel = { kind: 'rbf', gamma: 1 / labeled.xs[0].length };
				if (name === 'gp') {
					var gpModel = GaussianProcess.fit(labeled.xs, labeled.ys,
						kernel, 1e-4);
					if (!gpModel) return null;
					var gPred = gpModel.predict(labeled.query);
					var sd = Math.sqrt(gPred.variance);
					return ans('prediction ' + fmtNum(gPred.mean) + ' +/- ' +
						fmtNum(sd) + ' (95% CI [' +
						fmtNum(gPred.mean - 1.96 * sd) + ', ' +
						fmtNum(gPred.mean + 1.96 * sd) + ']) at [' +
						sweepFmtVec(labeled.query) +
						']; log marginal likelihood ' +
						fmtNum(gpModel.logMarginalLikelihood),
						0.95, 'gp-kernel-ridge');
				}
				var kr = KernelRidge.fit(labeled.xs, labeled.ys, kernel, 1e-3);
				if (!kr) return null;
				return ans('prediction ' + fmtNum(kr.predict(labeled.query)) +
					' at [' + sweepFmtVec(labeled.query) + ']',
					0.95, 'gp-kernel-ridge');
			}
			case 'gmm': {
				var gk = parseInt(headWords[1], 10);
				if (!isFinite(gk)) gk = 2;
				points = sweepParsePoints(payload);
				if (!points) return null;
				var gmm = Gmm.fit(points, gk, 200, 1e-6);
				if (!gmm) return null;
				var gLabels = points.map(function (p) { return gmm.predict(p); });
				return ans('gmm k=' + gk + ': weights=[' +
					sweepFmtVec(gmm.weights) + '] means=' +
					gmm.means.map(function (m) {
						return '[' + sweepFmtVec(m) + ']';
					}).join(' ') + ' labels=' + sweepDebugList(gLabels) +
					' loglik=' + fmtNum(gmm.loglik) + ' (' + gmm.iters +
					' EM iters)', 0.95, 'gmm-em');
			}
			case 'dbscan': {
				var eps = sweepParseNum(headWords[1] || '');
				if (eps === null) return null;
				var minPts = parseInt(headWords[2], 10);
				if (!isFinite(minPts)) minPts = 2;
				points = sweepParsePoints(payload);
				if (!points) return null;
				var dLabels = dbscan(points, eps, minPts);
				var nClusters = dLabels.length
					? Math.max.apply(null, dLabels) + 1 : 0;
				if (nClusters < 0) nClusters = 0;
				var noise = dLabels.filter(function (l) { return l === -1; }).length;
				return ans('dbscan eps=' + eps + ' min_pts=' + minPts + ': ' +
					nClusters + ' clusters, ' + noise + ' noise, labels=' +
					sweepDebugList(dLabels), 0.98, 'dbscan');
			}
			case 'spectral': {
				var sk = parseInt(headWords[1], 10);
				if (!isFinite(sk)) sk = 2;
				points = sweepParsePoints(payload);
				if (!points || points.length > 200) return null;
				return ans('spectral k=' + sk + ': labels=' +
					sweepDebugList(spectralClustering(points, sk)),
					0.95, 'spectral-clustering');
			}
			case 'labelprop': {
				var lpPoints = [], lpLabels = [], lpToks =
					payload.split(/\s+/).filter(Boolean);
				for (i = 0; i < lpToks.length; i++) {
					var eq2 = lpToks[i].lastIndexOf('=');
					if (eq2 < 0) return null;
					var feats = sweepParseNums(lpToks[i].slice(0, eq2),
						SWEEP_MAX_DIM);
					var lab = lpToks[i].slice(eq2 + 1);
					if (!feats) return null;
					lpPoints.push(feats);
					if (lab === '?') lpLabels.push(null);
					else {
						var lv = sweepParseNum(lab);
						if (lv === null || lv % 1 !== 0) return null;
						lpLabels.push(lv);
					}
				}
				if (lpPoints.length < 2 ||
					lpLabels.every(function (l) { return l === null; })) return null;
				var lp = labelPropagation(lpPoints, lpLabels, 0.8);
				var detail = lp.labels.map(function (p, idx) {
					return lpLabels[idx] !== null ? p + '(seed)'
						: p + '(' + lp.confidence[idx].toFixed(2) + ')';
				});
				return ans('label propagation: ' + detail.join(' '),
					0.9, 'label-propagation');
			}
			case 'isolation': {
				points = sweepParsePoints(payload);
				if (!points) return null;
				var iso = IsolationForest.fit(points, 100, 256, 42);
				var scores = points.map(function (p, idx) {
					return [idx, iso.score(p)];
				}).sort(function (a, b) { return b[1] - a[1]; });
				return ans('isolation scores (index:score, high=anomalous): ' +
					scores.map(function (s) {
						return s[0] + ':' + s[1].toFixed(3);
					}).join(' '), 0.9, 'isolation-forest');
			}
			case 'conformal': {
				var alpha = sweepParseNum(headWords[1] || '');
				if (alpha === null) alpha = 0.1;
				var prediction = sweepParseNum(headWords[2] || '');
				if (prediction === null || !(alpha > 0 && alpha < 1)) return null;
				var residuals = sweepParseNums(payload, SWEEP_MAX_SAMPLES);
				if (!residuals || !residuals.length) return null;
				residuals = residuals.map(Math.abs);
				var ci = conformalInterval(prediction, residuals, alpha);
				return ans(fmtNum((1 - alpha) * 100) + '% conformal interval [' +
					fmtNum(ci.lo) + ', ' + fmtNum(ci.hi) + '] (quantile ' +
					fmtNum(ci.q) + ' from ' + residuals.length +
					' calibration residuals)', 1 - alpha, 'conformal');
			}
			case 'isotonic': {
				points = sweepParsePoints(payload);
				if (!points || points.some(function (p) { return p.length !== 2; }))
					return null;
				var isoFit = Isotonic.fit(
					points.map(function (p) { return p[0]; }),
					points.map(function (p) { return p[1]; }));
				return ans('isotonic fit: ' + isoFit.xs.map(function (x, idx) {
					return fmtNum(x) + '->' + fmtNum(isoFit.fitted[idx]);
				}).join(' '), 0.98, 'isotonic');
			}
			case 'platt': {
				labeled = sweepParseLabeled(payload);
				if (!labeled || labeled.xs.some(function (x) {
					return x.length !== 1;
				}) || !sweepIsBinary(labeled.ys)) return null;
				var platt = Platt.fit(
					labeled.xs.map(function (x) { return x[0]; }), labeled.ys);
				if (labeled.query) {
					return ans('calibrated p=' +
						platt.predict(labeled.query[0]).toFixed(4) +
						' for score ' + fmtNum(labeled.query[0]) + ' (a=' +
						fmtNum(platt.a) + ', b=' + fmtNum(platt.b) + ')',
						0.95, 'platt');
				}
				return ans('platt a=' + fmtNum(platt.a) + ' b=' +
					fmtNum(platt.b), 0.95, 'platt');
			}
			case 'mahalanobis': case 'ood': {
				var mpos = payload.indexOf('?');
				if (mpos < 0) return null;
				var mPt = sweepParseNums(payload.slice(mpos + 1).trim(),
					SWEEP_MAX_DIM);
				points = sweepParsePoints(payload.slice(0, mpos));
				if (!points || !mPt) return null;
				var maha = Mahalanobis.fit(points, 0.1);
				if (!maha || mPt.length !== maha.dim) return null;
				var d2 = maha.distance2(mPt);
				var threshold = maha.chi2Quantile(0.99);
				return ans('mahalanobis distance ' + fmtNum(Math.sqrt(d2)) +
					' (squared ' + fmtNum(d2) + ') for [' + sweepFmtVec(mPt) +
					']; 99% chi2 threshold ' + fmtNum(threshold) + '; ' +
					(d2 > threshold ? 'OOD' : 'in-distribution'),
					0.95, 'mahalanobis-ood');
			}
			case 'drift': {
				var bar = payload.indexOf('|');
				if (bar < 0) return null;
				var expected = sweepParseNums(payload.slice(0, bar),
					SWEEP_MAX_SAMPLES);
				var actual = sweepParseNums(payload.slice(bar + 1),
					SWEEP_MAX_SAMPLES);
				if (!expected || !actual || expected.length !== actual.length ||
					!expected.length) return null;
				var dr = drift(expected, actual);
				var verdict = dr.psi < 0.1 ? 'no significant drift'
					: dr.psi < 0.25 ? 'moderate drift' : 'significant drift';
				return ans('PSI=' + fmtNum(dr.psi) + ' KL=' + fmtNum(dr.kl) +
					' JS=' + fmtNum(dr.js) + ' TV=' +
					fmtNum(dr.totalVariation) + ' (' + verdict + ')',
					0.98, 'drift-psi-kl');
			}
			case 'hmm': {
				kv = sweepParseKv(payload);
				var pi = sweepKvNums(kv, 'pi'), aMat = sweepKvMatrix(kv, 'a');
				var bMat = sweepKvMatrix(kv, 'b'), obsNums = sweepKvNums(kv, 'obs');
				if (!pi || !aMat || !bMat || !obsNums) return null;
				var obs = obsNums.map(function (v) { return Math.trunc(v); });
				if (aMat.length !== pi.length || bMat.length !== pi.length ||
					!bMat.length || !bMat[0].length ||
					obs.some(function (o) { return o < 0 || o >= bMat[0].length; }))
					return null;
				var hmm = new Hmm(pi, aMat, bMat);
				var vit = hmm.viterbi(obs);
				var posterior = hmm.posterior(obs);
				var last = posterior.length
					? sweepFmtVec(posterior[posterior.length - 1]) : '';
				return ans('hmm log-likelihood ' +
					fmtNum(hmm.logLikelihood(obs)) + ' ; viterbi path ' +
					sweepDebugList(vit.path) + ' (log prob ' +
					fmtNum(vit.logProb) + '); final posterior [' + last + ']',
					0.98, 'hmm');
			}
			case 'kalman': {
				kv = sweepParseKv(payload);
				var kObs = sweepKvNums(kv, 'obs');
				if (!kObs) return null;
				var kf = new Kalman1d(sweepKvF64(kv, 'x0', 0),
					sweepKvF64(kv, 'p0', 1), sweepKvF64(kv, 'q', 0.01),
					sweepKvF64(kv, 'r', 0.1));
				var estimates = kObs.map(function (z) { return kf.step(z); });
				return ans('kalman estimates [' + sweepFmtVec(estimates) +
					']; final x=' + fmtNum(kf.x) + ' p=' + fmtNum(kf.p),
					0.98, 'kalman');
			}
			case 'particle': {
				kv = sweepParseKv(payload);
				var pObs = sweepKvNums(kv, 'obs');
				if (!pObs) return null;
				var pf = new ParticleFilter(sweepKvF64(kv, 'x0', 0),
					sweepKvF64(kv, 'spread', 1),
					Math.trunc(sweepKvF64(kv, 'n', 500)),
					sweepKvF64(kv, 'q', 0.1), sweepKvF64(kv, 'r', 0.5),
					Math.trunc(sweepKvF64(kv, 'seed', 7)));
				var pEst = pObs.map(function (z) { return pf.step(z).mean; });
				var fin = pf.estimate();
				return ans('particle filter estimates [' + sweepFmtVec(pEst) +
					']; final mean ' + fmtNum(fin.mean) + ' var ' +
					fmtNum(fin.variance) + ' (' + pf.resamples +
					' resamples, ESS ' + fmtNum(pf.ess()) + ')',
					0.9, 'particle-filter');
			}
			case 'beta': {
				kv = sweepParseKv(payload);
				var post = new BetaPosterior(sweepKvF64(kv, 'a', 1),
					sweepKvF64(kv, 'b', 1));
				post.update(sweepKvF64(kv, 'successes', sweepKvF64(kv, 's', 0)),
					sweepKvF64(kv, 'failures', sweepKvF64(kv, 'f', 0)));
				var bci = post.credibleInterval(0.95);
				return ans('beta posterior a=' + fmtNum(post.a) + ' b=' +
					fmtNum(post.b) + ': mean ' + fmtNum(post.mean()) +
					' mode ' + fmtNum(post.mode()) + ' 95% CI [' +
					fmtNum(bci[0]) + ', ' + fmtNum(bci[1]) + ']',
					0.98, 'beta-dirichlet');
			}
			case 'dirichlet': {
				kv = sweepParseKv(payload);
				var dalpha = sweepKvNums(kv, 'alpha');
				if (!dalpha) return null;
				var counts = sweepKvNums(kv, 'counts') ||
					new Array(dalpha.length).fill(0);
				if (counts.length !== dalpha.length) return null;
				var dpost = new DirichletPosterior(dalpha);
				dpost.update(counts);
				var cis = dpost.alpha.map(function (_, idx) {
					var c = dpost.marginalCi(idx, 0.95);
					return '[' + fmtNum(c[0]) + ',' + fmtNum(c[1]) + ']';
				});
				return ans('dirichlet posterior alpha=[' +
					sweepFmtVec(dpost.alpha) + '] means=[' +
					sweepFmtVec(dpost.means()) + '] 95% marginal CIs ' +
					cis.join(' '), 0.98, 'beta-dirichlet');
			}
			case 'linucb': {
				kv = sweepParseKv(payload);
				var arms = sweepKvMatrix(kv, 'arms');
				if (!arms || !arms.length) return null;
				var bandit = new LinUcb(arms[0].length,
					sweepKvF64(kv, 'alpha', 1), 1.0);
				if ('history' in kv) {
					var entries = kv.history.split(';');
					for (i = 0; i < entries.length; i++) {
						var cpos = entries[i].lastIndexOf(':');
						if (cpos < 0) return null;
						var ctx = sweepParseNums(entries[i].slice(0, cpos),
							SWEEP_MAX_DIM);
						var reward = sweepParseNum(entries[i].slice(cpos + 1));
						if (!ctx || ctx.length !== arms[0].length ||
							reward === null) return null;
						bandit.update(ctx, reward);
					}
				}
				var armScores = arms.map(function (arm) {
					var s = bandit.score(arm);
					return '[' + sweepFmtVec(arm) + '] pred=' + fmtNum(s.mean) +
						' bonus=' + fmtNum(s.bonus) + ' ucb=' + fmtNum(s.score);
				});
				return ans('linucb choose arm ' + bandit.choose(arms) +
					'; theta=[' + sweepFmtVec(bandit.theta()) + ']; ' +
					armScores.join('; '), 0.9, 'linucb');
			}
			case 'qlearn': {
				kv = sweepParseKv(payload);
				var states = Math.trunc(sweepKvF64(kv, 'states', 0));
				var actions = Math.trunc(sweepKvF64(kv, 'actions', 0));
				if (!states || !actions || states > 1000 || actions > 100 ||
					!('transitions' in kv)) return null;
				var transitions = [], tEntries = kv.transitions.split(';');
				for (i = 0; i < tEntries.length; i++) {
					var tv = sweepParseNums(tEntries[i], 4);
					if (!tv || tv.length !== 4) return null;
					var ts = Math.trunc(tv[0]), ta = Math.trunc(tv[1]);
					var tsn = Math.trunc(tv[3]);
					if (ts < 0 || ta < 0 || tsn < 0 || ts >= states ||
						ta >= actions || tsn >= states) return null;
					transitions.push([ts, ta, tv[2], tsn]);
				}
				var ql = new QLearning(states, actions,
					sweepKvF64(kv, 'alpha', 0.5), sweepKvF64(kv, 'gamma', 0.9));
				/* Rust train_transitions: sweep to delta < 1e-12. */
				var sweeps = 10000;
				for (var sweep = 0; sweep < 10000; sweep++) {
					var delta = 0;
					transitions.forEach(function (t) {
						var before = ql.q[t[0]][t[1]];
						ql.update(t[0], t[1], t[2], t[3], false);
						delta = Math.max(delta, Math.abs(ql.q[t[0]][t[1]] - before));
					});
					if (delta < 1e-12) { sweeps = sweep + 1; break; }
				}
				return ans('q-learning converged in ' + sweeps + ' sweeps; Q=' +
					ql.q.map(function (r) {
						return '[' + sweepFmtVec(r) + ']';
					}).join(' ') + ' policy=' + sweepDebugList(ql.policy()),
					0.95, 'q-learning');
			}
			case 'anneal': case 'tabu': case 'pso': case 'de': case 'cma': {
				kv = sweepParseKv(payload);
				var seed = Math.trunc(sweepKvF64(kv, 'seed', 7));
				var target = sweepKvNums(kv, 'target');
				var obj;
				if (target) obj = { kind: 'sphere', target: target };
				else if (kv.fn === 'rosenbrock') obj = { kind: 'rosenbrock' };
				else if (kv.fn === 'rastrigin') obj = { kind: 'rastrigin' };
				else if (kv.fn === 'ackley') obj = { kind: 'ackley' };
				else obj = { kind: 'sphere',
					target: new Array(Math.max(0,
						Math.trunc(sweepKvF64(kv, 'dim', 2)))).fill(0) };
				var odim = Math.trunc(sweepKvF64(kv, 'dim', 2));
				var opt, oMech;
				if (name === 'anneal') {
					opt = simulatedAnnealing(obj, odim, seed,
						Math.trunc(sweepKvF64(kv, 'iters', 20000)));
					oMech = 'simulated-annealing';
				} else if (name === 'tabu') {
					opt = tabuSearch(obj, odim, seed,
						Math.trunc(sweepKvF64(kv, 'iters', 300)));
					oMech = 'tabu';
				} else if (name === 'pso') {
					opt = particleSwarm(obj, odim, seed,
						Math.trunc(sweepKvF64(kv, 'iters', 300)));
					oMech = 'pso';
				} else if (name === 'de') {
					opt = differentialEvolution(obj, odim, seed,
						Math.trunc(sweepKvF64(kv, 'iters', 200)));
					oMech = 'differential-evolution';
				} else {
					opt = cmaLite(obj, odim, seed,
						Math.trunc(sweepKvF64(kv, 'iters', 300)));
					oMech = 'cma-lite';
				}
				return ans(oMech + ' optimum x=[' + sweepFmtVec(opt.x) +
					'] value=' + fmtNum(opt.value) + ' (' + opt.evaluations +
					' evaluations)', opt.value < 1e-6 ? 0.99 : 0.85, oMech);
			}
			case 'lp': {
				var lowerPayload = payload.toLowerCase();
				if (lowerPayload.indexOf('max') !== 0) return null;
				var lpRest = lowerPayload.slice(3).trim();
				var subj = lpRest.indexOf('subject');
				if (subj < 0) return null;
				var cVec = sweepParseNums(lpRest.slice(0, subj), SWEEP_MAX_DIM);
				if (!cVec) return null;
				var aRows = [], bVec = [];
				var cons = lpRest.slice(subj + 'subject'.length).trim().split(';');
				for (i = 0; i < cons.length; i++) {
					var le = cons[i].indexOf('<=');
					if (le < 0) return null;
					var coeffs = sweepParseNums(cons[i].slice(0, le),
						SWEEP_MAX_DIM);
					var rhs = sweepParseNum(cons[i].slice(le + 2).trim());
					if (!coeffs || rhs === null) return null;
					aRows.push(coeffs); bVec.push(rhs);
				}
				var lpResult = lpSimplex(cVec, aRows, bVec);
				if (!lpResult) return null;
				return ans('lp optimum x=[' + sweepFmtVec(lpResult.x) +
					'] objective=' + fmtNum(lpResult.objective),
					0.99, 'lp-simplex');
			}
			case 'symreg': {
				var sxs = [], sys = [], sToks =
					payload.split(/\s+/).filter(Boolean);
				for (i = 0; i < sToks.length; i++) {
					var arrow = sToks[i].indexOf('->');
					if (arrow < 0) return null;
					var sx = sweepParseNum(sToks[i].slice(0, arrow));
					var sy = sweepParseNum(sToks[i].slice(arrow + 2));
					if (sx === null || sy === null) return null;
					sxs.push(sx); sys.push(sy);
				}
				var sym = symbolicRegression(sxs, sys);
				if (!sym) return null;
				return ans('y = ' + sym.expression + ' (rmse ' +
					fmtNum(sym.rmse) + ', R2 ' + fmtNum(sym.r2) + ')',
					clamp(sym.r2, 0, 1), 'symbolic-regression');
			}
			case 'bloom': {
				kv = sweepParseKv(payload);
				if (!('add' in kv)) return null;
				var add = kv.add.split(',').filter(Boolean);
				var bQuery = 'query' in kv
					? kv.query.split(',').filter(Boolean) : [];
				var bloom = ('m' in kv && 'k' in kv)
					? new SweepBloom(parseInt(kv.m, 10), parseInt(kv.k, 10))
					: SweepBloom.withCapacity(Math.max(add.length, 1) * 10, 0.01);
				if (!isFinite(bloom.m) || !isFinite(bloom.k)) return null;
				add.forEach(function (item) { bloom.insert(item); });
				return ans('bloom m=' + bloom.m + ' k=' + bloom.k +
					' inserted=' + bloom.inserted + ' fill=' +
					bloom.fillRatio().toFixed(3) + ' est_fpr=' +
					bloom.estimatedFpr().toFixed(4) + '; ' +
					bQuery.map(function (item) {
						return item + '=' + (bloom.contains(item)
							? 'maybe-present' : 'absent');
					}).join(' '), 0.95, 'bloom');
			}
			case 'countmin': {
				kv = sweepParseKv(payload);
				if (!('stream' in kv)) return null;
				var stream = kv.stream.split(',').filter(Boolean);
				var cQuery = 'query' in kv
					? kv.query.split(',').filter(Boolean) : [];
				var sketch = new SweepCountMin(
					Math.trunc(sweepKvF64(kv, 'width', 2048)),
					Math.trunc(sweepKvF64(kv, 'depth', 5)));
				stream.forEach(function (item) {
					sketch.addConservative(item, 1);
				});
				return ans('count-min width=' + sketch.width + ' depth=' +
					sketch.depth + ' total=' + sketch.total + '; ' +
					cQuery.map(function (item) {
						return item + '~' + sketch.estimate(item);
					}).join(' '), 0.95, 'count-min');
			}
			case 'hll': {
				var items = payload.split(',').map(function (s) {
					return s.trim();
				}).filter(Boolean);
				if (!items.length) return null;
				var hll = new SweepHll(12);
				items.forEach(function (item) { hll.add(item); });
				return ans('hyperloglog cardinality estimate ' +
					fmtNum(hll.estimate()) + ' (' + items.length +
					' items seen)', 0.95, 'hyperloglog');
			}
			case 'minhash': {
				kv = sweepParseKv(payload);
				if (!('set1' in kv) || !('set2' in kv)) return null;
				var set1 = kv.set1.split(',').filter(Boolean);
				var set2 = kv.set2.split(',').filter(Boolean);
				var mk = Math.trunc(sweepKvF64(kv, 'k', 256));
				if (mk <= 0) return null;
				var sig1 = sweepMinHashSignature(set1, mk);
				var sig2 = sweepMinHashSignature(set2, mk);
				var agree = sig1.filter(function (v, idx) {
					return v === sig2[idx];
				}).length;
				var est = agree / Math.max(sig1.length, 1);
				var inter = set1.filter(function (item) {
					return set2.indexOf(item) >= 0;
				}).length;
				var union = set1.length + set2.length - inter;
				var exact = inter / Math.max(union, 1);
				return ans('minhash jaccard estimate ' + est.toFixed(4) +
					' (exact ' + exact.toFixed(4) + ', k=' + mk +
					'); LSH band collision p=' +
					lshCollisionProbability(est, 16, 4).toFixed(4) +
					' (b=16,r=4)', 0.95, 'minhash-lsh');
			}
			case 'lsh': {
				var lpos = payload.indexOf('?');
				if (lpos < 0) return null;
				points = sweepParsePoints(payload.slice(0, lpos));
				var lPt = sweepParseNums(payload.slice(lpos + 1).trim(),
					SWEEP_MAX_DIM);
				if (!points || !lPt || lPt.length !== points[0].length)
					return null;
				var index = new HyperplaneLsh(points, 8, 42);
				var candidates = index.candidates(lPt);
				var nearest = index.nearest(lPt);
				if (!nearest) return null;
				return ans('lsh bucket candidates ' +
					sweepDebugList(candidates) + '; nearest point ' +
					nearest.index + ' [' +
					sweepFmtVec(points[nearest.index]) + '] at distance ' +
					fmtNum(nearest.distance), 0.9, 'minhash-lsh');
			}
			case 'tdigest': {
				if (!headWords[1]) return null;
				var quantiles = sweepParseNums(headWords[1], 20);
				var tValues = sweepParseNums(payload, SWEEP_MAX_SAMPLES);
				if (!quantiles || !tValues || !tValues.length) return null;
				var digest = new TDigest(100.0);
				tValues.forEach(function (v) { digest.add(v); });
				return ans('t-digest (' + tValues.length + ' values, ' +
					digest.centroidCount() + ' centroids): ' +
					quantiles.map(function (qq) {
						return 'q' + fmtNum(qq) + '=' +
							fmtNum(digest.quantile(qq));
					}).join(' '), 0.95, 't-digest');
			}
			case 'reservoir': {
				var rk = parseInt(headWords[1], 10);
				if (!isFinite(rk)) rk = 5;
				var rSeed = 42, rValues = [];
				var rToks = payload.split(/[,\s]+/).filter(Boolean);
				for (i = 0; i < rToks.length; i++) {
					if (rToks[i].indexOf('seed=') === 0) {
						var sv = sweepParseNum(rToks[i].slice(5));
						if (sv === null) return null;
						rSeed = Math.trunc(sv);
					} else {
						var rv2 = sweepParseNum(rToks[i]);
						if (rv2 === null) return null;
						rValues.push(rv2);
					}
				}
				if (!rValues.length) return null;
				return ans('reservoir sample (k=' + rk + ' of ' +
					rValues.length + '): [' +
					sweepFmtVec(reservoirSample(rValues, rk, rSeed)) + ']',
					0.98, 'reservoir-sampling');
			}
			case 'fft': {
				var fValues = sweepParseNums(payload, 4096);
				if (!fValues || !fValues.length) return null;
				var mags = fft(fValues).map(function (c) {
					return Math.hypot(c.re, c.im);
				});
				var dominant = 0, bestMag = -Infinity;
				for (i = 1; i < 1 + Math.floor(mags.length / 2); i++) {
					if (mags[i] > bestMag) { bestMag = mags[i]; dominant = i; }
				}
				return ans('fft magnitudes [' + sweepFmtVec(mags) +
					']; dominant bin ' + dominant, 0.99, 'fft');
			}
			case 'dct': {
				var dValues = sweepParseNums(payload, 1024);
				if (!dValues || !dValues.length) return null;
				return ans('dct coefficients [' +
					sweepFmtVec(dct(dValues)) + ']', 0.99, 'dct');
			}
			case 'haar': {
				var hValues = sweepParseNums(payload, 4096);
				if (!hValues || !hValues.length) return null;
				return ans('haar coefficients [' +
					sweepFmtVec(haarDwt(hValues)) + ']', 0.99, 'haar-wavelet');
			}
			case 'autocorr': {
				var aValues = sweepParseNums(payload, SWEEP_MAX_SAMPLES);
				if (!aValues || aValues.length < 3) return null;
				var maxLag = Math.min(10, aValues.length - 1);
				return ans('autocorrelation [' +
					sweepFmtVec(autocorrelation(aValues, maxLag)) +
					']; partial [' +
					sweepFmtVec(partialAutocorrelation(aValues, maxLag)) + ']',
					0.98, 'autocorrelation');
			}
			default:
				return null;
		}
	}

	/* ---- pseudo_multimodal.rs decode_image (PNM/BMP/PNG) ----
	 * Pure JS bytes -> {width, height, rgb:[[r,g,b],...]} row-major,
	 * the shape imageStats/ocrLite/analyzeFrames already consume.
	 * JPEG byte decoding and file: payloads stay host/browser
	 * seams and decline here (async-only browser JPEG; no fs on
	 * static hosting). Caps mirror the Rust constants. */
	var MM_MAX_PAYLOAD = 8 * 1024 * 1024;
	var MM_MAX_PIXELS = 4000000, MM_MAX_SIDE = 4096;
	function mmToBytes(input) {
		if (!input) return null;
		if (input instanceof Uint8Array) return input;
		if (input instanceof ArrayBuffer) return new Uint8Array(input);
		if (ArrayBuffer.isView(input))
			return new Uint8Array(input.buffer, input.byteOffset,
				input.byteLength);
		if (Array.isArray(input)) return Uint8Array.from(input);
		return null;
	}
	function mmDimsOk(w, h) {
		return w > 0 && h > 0 && w <= MM_MAX_SIDE && h <= MM_MAX_SIDE &&
			w * h <= MM_MAX_PIXELS;
	}
	function decodePnm(input) {
		var bytes = mmToBytes(input);
		if (!bytes || bytes.length < 2) return null;
		var magic = String.fromCharCode(bytes[0], bytes[1]);
		var channels = (magic === 'P3' || magic === 'P6') ? 3 : 1;
		var binary = magic === 'P5' || magic === 'P6';
		var pos = 2, header = [];
		while (header.length < 3) {
			/* skip whitespace + #-to-EOL comments */
			while (pos < bytes.length) {
				var c = bytes[pos];
				if (c === 35) { /* # */
					while (pos < bytes.length && bytes[pos] !== 10) pos++;
				} else if (c === 32 || c === 9 || c === 10 || c === 13) pos++;
				else break;
			}
			var start = pos;
			while (pos < bytes.length && bytes[pos] >= 48 && bytes[pos] <= 57)
				pos++;
			if (pos === start) return null;
			header.push(parseInt(new TextDecoder().decode(
				bytes.subarray(start, pos)), 10));
		}
		var w = header[0], h = header[1], maxval = header[2];
		if (!mmDimsOk(w, h) || maxval < 1 || maxval > 65535) return null;
		var count = w * h * channels, samples = new Array(count);
		var scale = function (v) {
			return Math.min(255,
				Math.floor((v * 255 + Math.floor(maxval / 2)) / maxval));
		};
		if (binary) {
			pos += 1; /* exactly one whitespace byte, as Rust */
			var bps = maxval > 255 ? 2 : 1;
			if (pos + count * bps > bytes.length) return null;
			for (var i = 0; i < count; i++) {
				samples[i] = scale(bps === 2
					? (bytes[pos + 2 * i] << 8) | bytes[pos + 2 * i + 1]
					: bytes[pos + i]);
			}
		} else {
			var toks = new TextDecoder().decode(bytes.subarray(pos))
				.split(/\s+/).filter(Boolean);
			if (toks.length < count) return null;
			for (var j = 0; j < count; j++) {
				if (!/^\+?\d+$/.test(toks[j])) return null;
				samples[j] = scale(parseInt(toks[j], 10));
			}
		}
		var rgb = new Array(w * h);
		for (var px = 0; px < w * h; px++) {
			rgb[px] = channels === 3
				? [samples[3 * px], samples[3 * px + 1], samples[3 * px + 2]]
				: [samples[px], samples[px], samples[px]];
		}
		return { width: w, height: h, rgb: rgb };
	}
	function decodeBmp(input) {
		var bytes = mmToBytes(input);
		if (!bytes) return null;
		if (bytes.length < 54) return null;
		var view = new DataView(bytes.buffer, bytes.byteOffset,
			bytes.byteLength);
		var dataOff = view.getUint32(10, true);
		var headerSize = view.getUint32(14, true);
		var w = view.getInt32(18, true);
		var rawH = view.getInt32(22, true);
		var bpp = view.getUint16(28, true);
		var compression = view.getUint32(30, true);
		if (headerSize < 40 || compression !== 0 || w <= 0 || rawH === 0)
			return null;
		var h = Math.abs(rawH), topDown = rawH < 0;
		if (!mmDimsOk(w, h)) return null;
		if (bpp !== 24 && bpp !== 32 && bpp !== 8) return null;
		var stride = Math.floor((bpp * w + 31) / 32) * 4;
		if (dataOff + stride * h > bytes.length) return null;
		var paletteOff = 14 + headerSize;
		var rgb = new Array(w * h);
		for (var y = 0; y < h; y++) {
			var srcRow = topDown ? y : h - 1 - y;
			var rowOff = dataOff + srcRow * stride;
			for (var x = 0; x < w; x++) {
				var px;
				if (bpp === 24) {
					var o24 = rowOff + 3 * x;
					px = [bytes[o24 + 2], bytes[o24 + 1], bytes[o24]];
				} else if (bpp === 32) {
					var o32 = rowOff + 4 * x;
					px = [bytes[o32 + 2], bytes[o32 + 1], bytes[o32]];
				} else {
					var o8 = paletteOff + 4 * bytes[rowOff + x];
					if (o8 + 2 >= bytes.length) return null;
					px = [bytes[o8 + 2], bytes[o8 + 1], bytes[o8]];
				}
				rgb[y * w + x] = px;
			}
		}
		return { width: w, height: h, rgb: rgb };
	}
	/* Full PNG decoder (the Rust path is image_input::decode_image_
	 * bytes via the `image` crate, PNG/JPEG/BMP; this is the PNG
	 * half in pure JS): DEFLATE inflate, all color types
	 * (0/2/3/4/6), bit depths 1/2/4/8/16, Adam7 interlace, CRC
	 * checked, alpha dropped exactly as to_rgb8 does. JPEG stays a
	 * host seam: browsers expose JPEG decoding only asynchronously
	 * (createImageBitmap/Image decode), and this API is synchronous. */
	function inflateBytes(data, maxOut) {
		var pos = 0, bitBuf = 0, bitCnt = 0;
		var out = [];
		function bits(n) {
			while (bitCnt < n) {
				if (pos >= data.length) throw new Error('inflate eof');
				bitBuf |= data[pos++] << bitCnt;
				bitCnt += 8;
			}
			var v = bitBuf & ((1 << n) - 1);
			bitBuf >>>= n; bitCnt -= n;
			return v;
		}
		function huffman(lengths) {
			var maxBits = Math.max.apply(null, lengths.concat([0]));
			var blCount = new Array(maxBits + 1).fill(0);
			lengths.forEach(function (l) { if (l) blCount[l]++; });
			var code = 0, nextCode = new Array(maxBits + 1).fill(0);
			for (var b = 1; b <= maxBits; b++) {
				code = (code + blCount[b - 1]) << 1;
				nextCode[b] = code;
			}
			var table = {};
			lengths.forEach(function (l, sym) {
				if (l) table[l + ':' + (nextCode[l]++)] = sym;
			});
			return { table: table, maxBits: maxBits };
		}
		function decode(huff) {
			var code = 0;
			for (var len = 1; len <= huff.maxBits; len++) {
				code = (code << 1) | bits(1);
				var sym = huff.table[len + ':' + code];
				if (sym !== undefined) return sym;
			}
			throw new Error('inflate bad code');
		}
		var LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23,
			27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
		var LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
			3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
		var DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97,
			129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097,
			6145, 8193, 12289, 16385, 24577];
		var DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
			7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
		for (;;) {
			var finalBlock = bits(1);
			var type = bits(2);
			if (type === 0) {
				bitBuf = 0; bitCnt = 0;
				if (pos + 4 > data.length) return null;
				var len0 = data[pos] | (data[pos + 1] << 8);
				var nlen = data[pos + 2] | (data[pos + 3] << 8);
				pos += 4;
				if (len0 !== (nlen ^ 0xffff) || pos + len0 > data.length) {
					return null;
				}
				for (var i = 0; i < len0; i++) out.push(data[pos++]);
			} else if (type === 1 || type === 2) {
				var litLengths, distLengths;
				if (type === 1) {
					litLengths = [];
					for (var a = 0; a < 288; a++) {
						litLengths.push(a < 144 ? 8 : a < 256 ? 9
							: a < 280 ? 7 : 8);
					}
					distLengths = new Array(32).fill(5);
				} else {
					var hlit = bits(5) + 257;
					var hdist = bits(5) + 1;
					var hclen = bits(4) + 4;
					var order = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4,
						12, 3, 13, 2, 14, 1, 15];
					var codeLengths = new Array(19).fill(0);
					for (var c = 0; c < hclen; c++) {
						codeLengths[order[c]] = bits(3);
					}
					var codeHuff = huffman(codeLengths);
					var all = [];
					while (all.length < hlit + hdist) {
						var sym = decode(codeHuff);
						if (sym < 16) all.push(sym);
						else if (sym === 16) {
							if (!all.length) return null;
							var prev = all[all.length - 1];
							var rep = 3 + bits(2);
							for (var r = 0; r < rep; r++) all.push(prev);
						} else if (sym === 17) {
							var rep17 = 3 + bits(3);
							for (var r17 = 0; r17 < rep17; r17++) all.push(0);
						} else {
							var rep18 = 11 + bits(7);
							for (var r18 = 0; r18 < rep18; r18++) all.push(0);
						}
					}
					if (all.length !== hlit + hdist) return null;
					litLengths = all.slice(0, hlit);
					distLengths = all.slice(hlit);
				}
				var litHuff = huffman(litLengths);
				var distHuff = huffman(distLengths);
				for (;;) {
					var symbol = decode(litHuff);
					if (symbol < 256) {
						out.push(symbol);
					} else if (symbol === 256) break;
					else {
						var li = symbol - 257;
						if (li >= LEN_BASE.length) return null;
						var length = LEN_BASE[li] + bits(LEN_EXTRA[li]);
						var dsym = decode(distHuff);
						if (dsym >= DIST_BASE.length) return null;
						var dist = DIST_BASE[dsym] + bits(DIST_EXTRA[dsym]);
						if (dist > out.length) return null;
						for (var k = 0; k < length; k++) {
							out.push(out[out.length - dist]);
						}
					}
					if (out.length > maxOut) return null;
				}
			} else return null;
			if (out.length > maxOut) return null;
			if (finalBlock) break;
		}
		return Uint8Array.from(out);
	}
	function decodePng(input) {
		var bytes = mmToBytes(input);
		if (!bytes || bytes.length < 8) return null;
		var sig = [137, 80, 78, 71, 13, 10, 26, 10];
		for (var s = 0; s < 8; s++) if (bytes[s] !== sig[s]) return null;
		var pos = 8, ihdr = null, palette = null, idat = [], seenIend = false;
		while (pos + 8 <= bytes.length) {
			var chunkLen = ((bytes[pos] << 24) | (bytes[pos + 1] << 16) |
				(bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
			var type = String.fromCharCode(bytes[pos + 4], bytes[pos + 5],
				bytes[pos + 6], bytes[pos + 7]);
			if (pos + 12 + chunkLen > bytes.length) return null;
			var dataStart = pos + 8;
			var crcExpected = ((bytes[dataStart + chunkLen] << 24) |
				(bytes[dataStart + chunkLen + 1] << 16) |
				(bytes[dataStart + chunkLen + 2] << 8) |
				bytes[dataStart + chunkLen + 3]) >>> 0;
			if (crc32(bytes.subarray(pos + 4, dataStart + chunkLen)) !==
				crcExpected) return null;
			var chunk = bytes.subarray(dataStart, dataStart + chunkLen);
			if (type === 'IHDR') {
				if (ihdr || chunkLen !== 13) return null;
				ihdr = {
					width: ((chunk[0] << 24) | (chunk[1] << 16) |
						(chunk[2] << 8) | chunk[3]) >>> 0,
					height: ((chunk[4] << 24) | (chunk[5] << 16) |
						(chunk[6] << 8) | chunk[7]) >>> 0,
					bitDepth: chunk[8], colorType: chunk[9],
					compression: chunk[10], filter: chunk[11],
					interlace: chunk[12],
				};
			} else if (type === 'PLTE') {
				if (chunkLen % 3 !== 0) return null;
				palette = chunk;
			} else if (type === 'IDAT') {
				idat.push(chunk);
			} else if (type === 'IEND') {
				seenIend = true;
				break;
			}
			pos = dataStart + chunkLen + 4;
		}
		if (!ihdr || !seenIend || !idat.length) return null;
		var w = ihdr.width, h = ihdr.height;
		if (!mmDimsOk(w, h)) return null;
		if (ihdr.compression !== 0 || ihdr.filter !== 0 ||
			(ihdr.interlace !== 0 && ihdr.interlace !== 1)) return null;
		var channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ihdr.colorType];
		if (!channels) return null;
		var validDepths = ihdr.colorType === 3 ? [1, 2, 4, 8]
			: ihdr.colorType === 0 ? [1, 2, 4, 8, 16] : [8, 16];
		if (validDepths.indexOf(ihdr.bitDepth) === -1) return null;
		if (ihdr.colorType === 3 && !palette) return null;
		var compressed = [];
		idat.forEach(function (part) {
			part.forEach(function (b) { compressed.push(b); });
		});
		compressed = Uint8Array.from(compressed);
		/* zlib header: CMF/FLG check bits, deflate, no preset dict. */
		if (compressed.length < 2 ||
			((compressed[0] << 8) | compressed[1]) % 31 !== 0 ||
			(compressed[0] & 15) !== 8 || (compressed[1] & 32)) return null;
		var bitsPerPixel = channels * ihdr.bitDepth;
		var passes = ihdr.interlace === 1
			? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4],
				[0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]]
			: [[0, 0, 1, 1]];
		var expected = 0;
		var passDims = passes.map(function (pass) {
			var pw = Math.max(0, Math.ceil((w - pass[0]) / pass[2]));
			var ph = Math.max(0, Math.ceil((h - pass[1]) / pass[3]));
			var rowBytes = Math.ceil(pw * bitsPerPixel / 8);
			expected += ph * (1 + rowBytes);
			return { pw: pw, ph: ph, rowBytes: rowBytes };
		});
		var raw;
		try {
			raw = inflateBytes(compressed.subarray(2), expected);
		} catch (e) { return null; }
		if (!raw || raw.length < expected) return null;
		var rgb = new Array(w * h);
		var offset = 0;
		var filterBpp = Math.max(1, Math.ceil(bitsPerPixel / 8));
		for (var pi = 0; pi < passes.length; pi++) {
			var pass = passes[pi], dims = passDims[pi];
			var prevRow = new Uint8Array(dims.rowBytes);
			for (var py = 0; py < dims.ph; py++) {
				var filterType = raw[offset++];
				var row = raw.slice(offset, offset + dims.rowBytes);
				offset += dims.rowBytes;
				for (var i = 0; i < dims.rowBytes; i++) {
					var left = i >= filterBpp ? row[i - filterBpp] : 0;
					var up = prevRow[i];
					var upLeft = i >= filterBpp ? prevRow[i - filterBpp] : 0;
					var recon;
					if (filterType === 0) recon = row[i];
					else if (filterType === 1) recon = row[i] + left;
					else if (filterType === 2) recon = row[i] + up;
					else if (filterType === 3) {
						recon = row[i] + Math.floor((left + up) / 2);
					} else if (filterType === 4) {
						var p = left + up - upLeft;
						var pa = Math.abs(p - left), pb = Math.abs(p - up);
						var pc = Math.abs(p - upLeft);
						var pred = pa <= pb && pa <= pc ? left
							: pb <= pc ? up : upLeft;
						recon = row[i] + pred;
					} else return null;
					row[i] = recon & 255;
				}
				prevRow = row;
				for (var px = 0; px < dims.pw; px++) {
					var samples = [];
					for (var ch = 0; ch < channels; ch++) {
						var bitPos = (px * channels + ch) * ihdr.bitDepth;
						var bytePos = Math.floor(bitPos / 8);
						var value;
						if (ihdr.bitDepth === 16) {
							value = row[bytePos]; /* high byte, as to_rgb8 */
						} else if (ihdr.bitDepth === 8) {
							value = row[bytePos];
						} else {
							var shift = 8 - ihdr.bitDepth - (bitPos % 8);
							value = (row[bytePos] >> shift) &
								((1 << ihdr.bitDepth) - 1);
							if (ihdr.colorType === 0) {
								value = Math.round(value * 255 /
									((1 << ihdr.bitDepth) - 1));
							}
						}
						samples.push(value);
					}
					var outPx;
					if (ihdr.colorType === 0 || ihdr.colorType === 4) {
						outPx = [samples[0], samples[0], samples[0]];
					} else if (ihdr.colorType === 3) {
						var palOff = samples[0] * 3;
						if (palOff + 2 >= palette.length) return null;
						outPx = [palette[palOff], palette[palOff + 1],
							palette[palOff + 2]];
					} else outPx = [samples[0], samples[1], samples[2]];
					var outX = pass[0] + px * pass[2];
					var outY = pass[1] + py * pass[3];
					rgb[outY * w + outX] = outPx;
				}
			}
		}
		return { width: w, height: h, rgb: rgb };
	}
	/* decodeImage(bytes): P2/P3/P5/P6 + BMP (24/32/8bpp,
	 * uncompressed) + PNG (full decoder above). JPEG declines:
	 * browser JPEG decoding is async-only, this API is sync. */
	function decodeImage(input) {
		var bytes = mmToBytes(input);
		if (!bytes || bytes.length > MM_MAX_PAYLOAD || bytes.length < 2)
			return null;
		var magic = String.fromCharCode(bytes[0], bytes[1]);
		if (magic === 'P2' || magic === 'P3' || magic === 'P5' ||
			magic === 'P6') return decodePnm(bytes);
		if (magic === 'BM') {
			var bmp = decodeBmp(bytes);
			if (bmp) return bmp;
		}
		if (bytes[0] === 137 && bytes[1] === 80) return decodePng(bytes);
		return null;
	}
	var MM_B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
	function mmBase64Decode(text) {
		/* core_multimodal::base64_decode verbatim: ASCII whitespace
		 * stripped, strict padding shape, non-zero unused bits in a
		 * trailing partial group rejected. */
		var clean = String(text).replace(/[\t\n\v\f\r ]+/g, '');
		if (!clean || clean.length % 4 === 1) return null;
		var padStart = clean.indexOf('=');
		var dataLen = padStart === -1 ? clean.length : padStart;
		var pad = clean.length - dataLen;
		if (pad > 0 && (clean.length % 4 !== 0 || pad > 2 ||
			(dataLen % 4 !== 2 && dataLen % 4 !== 3) ||
			!/^=+$/.test(clean.slice(dataLen)))) return null;
		var remainder = dataLen % 4;
		if ((pad === 1 && remainder !== 3) ||
			(pad === 2 && remainder !== 2)) return null;
		var body = clean.slice(0, dataLen);
		var values = [];
		for (var i = 0; i < body.length; i++) {
			var v = MM_B64.indexOf(body[i]);
			if (v < 0) return null;
			values.push(v);
		}
		if (values.length > 0 &&
			((remainder === 2 && (values[values.length - 1] & 0x0f) !== 0) ||
			(remainder === 3 && (values[values.length - 1] & 0x03) !== 0))) {
			return null;
		}
		var outLen = Math.floor(dataLen * 6 / 8);
		if (outLen > MM_MAX_PAYLOAD) return null;
		var out = new Uint8Array(outLen), acc = 0, bits = 0, oi = 0;
		values.forEach(function (v) {
			acc = (acc << 6) | v; bits += 6;
			if (bits >= 8) {
				bits -= 8;
				if (oi < outLen) out[oi++] = (acc >> bits) & 255;
			}
		});
		return oi === outLen ? out : null;
	}
	/* Rust decode_payload minus file: (static hosting: no fs; the
	 * Rust code itself also refuses file: in prompt text). */
	function mmDecodePayload(payload) {
		var text = String(payload == null ? '' : payload).trim();
		if (/^file:/i.test(text)) return null;
		var b64 = text;
		if (/^data:/i.test(text)) {
			var marker = text.indexOf(';base64,');
			if (marker < 0) return null;
			b64 = text.slice(marker + ';base64,'.length);
		}
		b64 = b64.trim();
		/* Reject before decoding, as Rust: encoded longer than the
		 * decoded cap can never be accepted. */
		if (byteLen(b64) > Math.floor(MM_MAX_PAYLOAD / 3) * 4 + 4) return null;
		var bytes = mmBase64Decode(b64);
		if (!bytes || bytes.length === 0 || bytes.length > MM_MAX_PAYLOAD) {
			return null;
		}
		return bytes;
	}
	/* Rust decode_text_payload minus file:. */
	function mmDecodeTextPayload(payload) {
		var text = String(payload == null ? '' : payload).trim();
		if (/^file:/i.test(text)) return null;
		if (text.indexOf('\n') === -1 && text.indexOf(',') === -1 &&
			text.indexOf('|') === -1 && byteLen(text) > 40) {
			var bytes = mmDecodePayload(text);
			if (bytes) {
				try {
					var decoded = new TextDecoder('utf-8',
						{ fatal: true }).decode(bytes);
					var chars = Array.from(decoded);
					var printable = chars.filter(function (c) {
						return c === '\n' || !/\p{Cc}/u.test(c);
					}).length;
					if (printable * 10 >= chars.length * 9) return decoded;
				} catch (e) { /* not base64 text: fall through */ }
			}
		}
		return text.split('\\n').join('\n');
	}
	/* Multimodal fmt_num: 4 decimals trimmed (sweep uses 6). */
	function mmFmtNum(v) {
		/* Rust fmt_num: inf/-inf/NaN spellings, {:.4} trimmed. */
		if (!isFinite(v)) return v > 0 ? 'inf' : v < 0 ? '-inf' : 'NaN';
		if (Math.abs(v - Math.round(v)) < 1e-9 && Math.abs(v) < 1e15)
			return String(Math.round(v));
		return v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
	}
	function mmNoteName(freq) {
		if (!(freq > 0)) return '?';
		var names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#',
			'A', 'A#', 'B'];
		var midiFloat = 69 + 12 * Math.log2(freq / 440);
		var midi = Math.round(midiFloat);
		var cents = Math.round((midiFloat - midi) * 100);
		return names[((midi % 12) + 12) % 12] +
			(Math.floor(midi / 12) - 1) + ' (' +
			(cents >= 0 ? '+' : '') + cents + ' cents)';
	}
	function mmImageAnswer(payload, mode) {
		var bytes = mmDecodePayload(payload);
		var img = bytes && decodeImage(bytes);
		if (!img) return null;
		var stats = imageStats(img);
		if (!stats) return null;
		if (mode === 'caption')
			return ans(captionScaffold(img, stats), 0.85,
				'image-caption-scaffold');
		var ahash = stats.ahash.toString(16).padStart(16, '0');
		var dhash = stats.dhash.toString(16).padStart(16, '0');
		if (mode === 'hash') {
			return ans('aHash ' + ahash + ', dHash ' + dhash + ' (' +
				stats.width + 'x' + stats.height +
				' image; Hamming distance <= 5 usually means near-duplicate)',
				0.98, 'image-stats');
		}
		var palette = stats.dominantColors.map(function (c) {
			return c.name + ' rgb(' + c.rgb[0] + ',' + c.rgb[1] + ',' +
				c.rgb[2] + ') ' + (c.fraction * 100).toFixed(1) + '%';
		}).join('; ');
		var hist = stats.histogram.map(function (f) {
			return (f * 100).toFixed(0) + '%';
		}).join('/');
		return ans(stats.width + 'x' + stats.height + ' image; mean RGB (' +
			stats.meanRgb.map(function (v) { return v.toFixed(0); }).join(',') +
			'); luminance mean ' + stats.meanLuminance.toFixed(1) +
			', std ' + stats.luminanceStd.toFixed(1) + ', range ' +
			stats.luminanceMin.toFixed(0) + '-' +
			stats.luminanceMax.toFixed(0) + '; histogram (8 bins) ' + hist +
			'; entropy ' + stats.entropyBits.toFixed(2) +
			' bits; dominant colors: ' + palette + '; edge density ' +
			stats.edgeDensity.toFixed(3) + '; sharpness (Laplacian var) ' +
			stats.sharpness.toFixed(0) + '; colorfulness ' +
			stats.colorfulness.toFixed(1) + '; mean saturation ' +
			stats.meanSaturation.toFixed(2) + '; aHash ' + ahash +
			', dHash ' + dhash, 0.98, 'image-stats');
	}
	function mmOcrAnswer(payload) {
		var bytes = mmDecodePayload(payload);
		var img = bytes && decodeImage(bytes);
		if (!img) return null;
		var result = ocrLite(img);
		if (!result) return null;
		/* JS scoring is CPU dense template matching (identical
		 * equations to the Rust gpu_pseudo dispatch; backend 'cpu'). */
		return ans(result.text + '\n(OCR-lite: ' + result.glyphs +
			' glyph(s), ' + result.lines + ' line(s), mean template score ' +
			result.meanScore.toFixed(2) +
			', dense scoring on ' + result.backend +
			'; 5x7 template matching only — ' +
			'not a general OCR engine)',
			Math.fround(clamp(0.55 + 0.42 * result.meanScore, 0, 0.97)),
			'ocr-lite');
	}
	function mmAudioAnswer(payload, transcribe) {
		var bytes = mmDecodePayload(payload);
		var wav = bytes && decodeWav(bytes);
		if (!wav) return null;
		var a = analyzeAudio(wav.samples, wav.sampleRate);
		if (!a) return null;
		var segments = a.segments.length ? a.segments.map(function (s, i) {
			return '[' + i + '] ' + s.startSec.toFixed(2) + '-' +
				s.endSec.toFixed(2) + 's rms ' + s.rms.toFixed(3) +
				(s.pitchHz ? ', pitch ' + s.pitchHz.toFixed(0) + ' Hz (' +
					mmNoteName(s.pitchHz) + ')' : '');
		}).join('; ') : 'no voiced segments detected';
		var lead = transcribe
			? 'No ASR model exists in the pseudo tier, so no words can be ' +
				'transcribed; transcript hooks (VAD segments with ' +
				'pitch/energy) instead: '
			: '';
		return ans(lead + a.durationSec.toFixed(2) + 's audio at ' +
			a.sampleRate + ' Hz; RMS ' + a.rms.toFixed(3) + ' (' +
			a.dbfs.toFixed(1) + ' dBFS), peak ' + a.peak.toFixed(3) +
			', zero-crossing rate ' + a.zeroCrossingRate.toFixed(0) +
			'/s, silence ' + (a.silenceFraction * 100).toFixed(0) + '%; ' +
			(a.medianPitchHz ? 'median pitch ' +
				a.medianPitchHz.toFixed(1) + ' Hz (' +
				mmNoteName(a.medianPitchHz) + ')' : 'no stable pitch') +
			(a.tempoBpm ? ', tempo ~' + a.tempoBpm.toFixed(0) + ' BPM' : '') +
			(a.spectralCentroidHz ? ', spectral centroid ' +
				a.spectralCentroidHz.toFixed(0) + ' Hz' : '') + '; ' +
			a.segments.length + ' voiced segment(s): ' + segments,
			0.92, 'audio-analysis');
	}
	function mmVideoAnswer(payload) {
		var parts = String(payload).split('|||').map(function (p) {
			return p.trim();
		}).filter(Boolean);
		if (parts.length < 2 || parts.length > 64) return null;
		var frames = [];
		for (var i = 0; i < parts.length; i++) {
			var bytes = mmDecodePayload(parts[i]);
			var img = bytes && decodeImage(bytes);
			if (!img) return null;
			frames.push(img);
		}
		var a = analyzeFrames(frames);
		if (!a) return null;
		var cuts = a.sceneCuts.length
			? a.sceneCuts.length + ' scene cut(s) before frame(s) ' +
				a.sceneCuts.join(', ')
			: 'no scene cuts';
		var trend = a.brightnessSlopePerFrame > 0.5 ? 'brightening'
			: a.brightnessSlopePerFrame < -0.5 ? 'darkening' : 'stable';
		var slope = a.brightnessSlopePerFrame;
		var keyframes = [1].concat(a.sceneCuts).map(function (idx) {
			var st = imageStats(frames[idx - 1]);
			var color = st && st.dominantColors.length
				? st.dominantColors[0].name : 'gray';
			var lum = st ? st.meanLuminance : 0;
			return 'frame ' + idx + ' mostly ' + color + ', luminance ' +
				lum.toFixed(0);
		}).join('; ');
		return ans(a.frames + ' frames; mean frame-to-frame motion ' +
			a.meanMotion.toFixed(1) + ' (mean abs luminance diff), ' +
			(a.staticFraction * 100).toFixed(0) +
			'% static transitions, ' + trend + ' (' +
			(slope >= 0 ? '+' : '') + slope.toFixed(1) + '/frame); ' +
			cuts + '; keyframes: ' + keyframes, 0.92, 'video-analysis');
	}
	/* Rust table_answer: profile, or "<question> ||| <table>"
	 * (either order: the side containing newlines is the table). */
	function mmTableAnswer(payload, profile) {
		if (profile) {
			var text = mmDecodeTextPayload(payload);
			var table = text && parseTable(text);
			return table ? ans(tableProfile(table), 0.98, 'table-qa') : null;
		}
		var sep = payload.indexOf('|||');
		if (sep < 0) return null;
		var left = payload.slice(0, sep), right = payload.slice(sep + 3);
		var tableSide = /[\n]|\\n/.test(left) ? left : right;
		var question = (tableSide === left ? right : left).trim();
		var tableText = mmDecodeTextPayload(tableSide);
		var parsed = tableText && parseTable(tableText);
		if (!parsed) return null;
		var answer = tableQa(parsed, question);
		return answer ? ans(answer, 0.98, 'table-qa') : null;
	}
	function mmChartAnswer(payload) {
		var text = mmDecodeTextPayload(payload);
		var series = text && extractChartSeries(text);
		if (!series || !series.length) return null;
		/* Rust max_by: last maximum wins ties; min_by: first. */
		var max = series[0], min = series[0], sum = 0;
		series.forEach(function (p) {
			if (p.value >= max.value) max = p;
			if (p.value < min.value) min = p;
			sum += p.value;
		});
		var n = series.length, mean = sum / n;
		var xMean = (n - 1) / 2, num = 0, den = 0;
		series.forEach(function (p, i) {
			num += (i - xMean) * (p.value - mean);
			den += (i - xMean) * (i - xMean);
		});
		var slope = den ? num / den : 0;
		var inc = series.every(function (p, i) {
			return i === 0 || p.value >= series[i - 1].value;
		});
		var dec = series.every(function (p, i) {
			return i === 0 || p.value <= series[i - 1].value;
		});
		var trend = inc ? 'monotonically increasing'
			: dec ? 'monotonically decreasing'
			: slope > 0 ? 'trending up' : slope < 0 ? 'trending down' : 'flat';
		return ans('chart series (' + n + ' points): ' +
			series.map(function (p) {
				return p.label + '=' + mmFmtNum(p.value);
			}).join(', ') + '; max ' + max.label + ' = ' + mmFmtNum(max.value) +
			', min ' + min.label + ' = ' + mmFmtNum(min.value) + ', mean ' +
			mmFmtNum(mean) + ', ' + trend + ' (slope ' + mmFmtNum(slope) +
			'/step)', 0.95, 'chart-extract');
	}
	var MM_STOPWORDS = { the: 1, a: 1, an: 1, is: 1, are: 1, was: 1,
		were: 1, what: 1, which: 1, who: 1, when: 1, where: 1, how: 1,
		does: 1, did: 1, do: 1, in: 1, on: 1, of: 1, to: 1, for: 1,
		and: 1, or: 1, it: 1, this: 1, that: 1, with: 1, as: 1, at: 1,
		by: 1, from: 1 };
	function mmContentWords(text) {
		return String(text).toLowerCase().split(/[^a-z0-9]+/).filter(
			function (w) { return w.length >= 3 && !MM_STOPWORDS[w]; });
	}
	function mmSplitSentences(text) {
		var out = [], cur = '';
		String(text).split('').forEach(function (ch) {
			cur += ch;
			if (ch === '.' || ch === '!' || ch === '?') {
				if (cur.trim().length > 10) out.push(cur.trim());
				cur = '';
			}
		});
		if (cur.trim().length > 10) out.push(cur.trim());
		return out;
	}
	function mmDocumentAnswer(payload, mode) {
		if (mode === 'qa') {
			var sep = payload.indexOf('|||');
			if (sep < 0) return null;
			var left = payload.slice(0, sep), right = payload.slice(sep + 3);
			var docSide = left.length >= right.length ? left : right;
			var question = (docSide === left ? right : left).trim();
			var docText = mmDecodeTextPayload(docSide);
			if (!docText) return null;
			var qwords = mmContentWords(question);
			if (!qwords.length) return null;
			var best = null, bestScore = 0;
			mmSplitSentences(docText).forEach(function (sentence) {
				var words = new Set(mmContentWords(sentence));
				var score = qwords.filter(function (w) {
					return words.has(w);
				}).length;
				if (score > bestScore) { bestScore = score; best = sentence; }
			});
			if (!best || !bestScore) return null;
			return ans('According to the document: "' + best + '"',
				Math.min(0.95, 0.80 + 0.15 * bestScore / qwords.length),
				'document-qa');
		}
		var text = mmDecodeTextPayload(payload);
		if (!text) return null;
		if (mode === 'outline') {
			var headings = [];
			text.split('\n').forEach(function (line) {
				var trimmed = line.trim();
				if (trimmed.indexOf('#') === 0) {
					var level = 1;
					while (trimmed[level] === '#') level++;
					var title = trimmed.replace(/^#+/, '').trim();
					if (title) headings.push(
						'  '.repeat(level - 1) + title);
				} else if (trimmed.length >= 4 && /[A-Za-z]/.test(trimmed) &&
					trimmed === trimmed.toUpperCase() &&
					trimmed.indexOf('.') < 0) {
					headings.push(trimmed);
				}
			});
			var words = text.split(/\s+/).filter(Boolean).length;
			if (!headings.length)
				return ans('No headings found; document is ' + words +
					' words of body text.', 0.88, 'document-qa');
			return ans('Document outline (' + words + ' words):\n' +
				headings.join('\n'), 0.92, 'document-qa');
		}
		/* summary */
		var sentences = mmSplitSentences(text);
		if (sentences.length < 2) return null;
		var tf = {};
		mmContentWords(text).forEach(function (w) { tf[w] = (tf[w] || 0) + 1; });
		var scored = sentences.map(function (sentence, idx) {
			var words = mmContentWords(sentence);
			var score = words.reduce(function (s, w) {
				return s + (tf[w] || 0);
			}, 0) / Math.sqrt(Math.max(words.length, 1));
			return { sentence: sentence, idx: idx, score: score };
		}).sort(function (a, b) { return b.score - a.score; })
			.slice(0, 3).sort(function (a, b) { return a.idx - b.idx; });
		return ans('Extractive summary: ' + scored.map(function (s) {
			return s.sentence;
		}).join(' '), 0.85, 'document-qa');
	}
	/* multimodalAnswer(q): pseudo_multimodal.rs answer() prefixes,
	 * in Rust order. file:/JPEG payloads decline (see above);
	 * the capability text says so instead of claiming them. */
	function multimodalAnswer(query) {
		var q = String(query == null ? '' : query).trim();
		var lower = q.toLowerCase();
		var routes = [
			[['pseudo multimodal:', 'multimodal pseudo:'], function () {
				return ans('Pseudo multimodal (deterministic, no vision/ASR ' +
					'model): image stats:/image caption:/image hash: and ocr: ' +
					'over base64/data-URL PGM/PPM/BMP/PNG (JPEG/file: need a ' +
					'host decoder and decline here); audio analyze:/' +
					'transcribe: over WAV (pitch/VAD/tempo/segments, no ' +
					'words); video analyze: over |||-separated frames (scene ' +
					'cuts/motion); table qa:/table profile:/chart data:/' +
					'document qa:/document outline:/document summary: over ' +
					'CSV/markdown/text. OCR-lite is 5x7 template matching; ' +
					'captions are statistical scaffolds.', 0.98, 'image-stats');
			}],
			[['image stats:', 'image statistics:', 'analyze image:',
				'image analyze:'], function (p) {
				return mmImageAnswer(p, 'stats');
			}],
			[['image caption:', 'caption image:', 'caption:'], function (p) {
				return mmImageAnswer(p, 'caption');
			}],
			[['image hash:', 'hash image:'], function (p) {
				return mmImageAnswer(p, 'hash');
			}],
			[['ocr image:', 'ocr:'], mmOcrAnswer],
			[['audio analyze:', 'audio analysis:', 'analyze audio:'],
				function (p) { return mmAudioAnswer(p, false); }],
			[['transcribe audio:', 'transcribe:'], function (p) {
				return mmAudioAnswer(p, true);
			}],
			[['video analyze:', 'video analysis:', 'video frames:',
				'analyze video:'], mmVideoAnswer],
			[['table qa:', 'table question:'], function (p) {
				return mmTableAnswer(p, false);
			}],
			[['table profile:', 'profile table:'], function (p) {
				return mmTableAnswer(p, true);
			}],
			[['chart data:', 'chart extract:', 'extract chart:'],
				mmChartAnswer],
			[['document qa:', 'doc qa:'], function (p) {
				return mmDocumentAnswer(p, 'qa');
			}],
			[['document outline:', 'doc outline:'], function (p) {
				return mmDocumentAnswer(p, 'outline');
			}],
			[['document summary:', 'doc summary:', 'summarize document:'],
				function (p) { return mmDocumentAnswer(p, 'summary'); }],
		];
		for (var r = 0; r < routes.length; r++) {
			var prefixes = routes[r][0];
			for (var i = 0; i < prefixes.length; i++) {
				if (lower.indexOf(prefixes[i]) === 0)
					return routes[r][1](q.slice(prefixes[i].length).trim());
			}
		}
		return null;
	}

	/* ---- pseudo_tools.rs MCP catalog / rank_with_context / api_* ----
	 * Pure client-side JSON seams. Transport is host-owned: the
	 * caller passes a function requestJson -> responseJson to
	 * executePlan; this module never fetches. fetch_and_summarize
	 * stays out (static hosting) — apiSummarizeWeb takes supplied
	 * result rows only. Rust Result<T,String> becomes return/throw;
	 * Rust tuples become {json,tier,mechanism} / {text,verified} /
	 * [{name,score}] objects. */
	function jsonEscape(s) {
		return String(s).replace(/["\\\n\r\t\u0000-\u001f]/g, function (c) {
			if (c === '"') return '\\"';
			if (c === '\\') return '\\\\';
			if (c === '\n') return '\\n';
			if (c === '\r') return '\\r';
			if (c === '\t') return '\\t';
			return '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0');
		});
	}
	function toolCallJson(call) {
		var args = (call.args || []).map(function (pair) {
			return '"' + jsonEscape(pair[0]) + '":"' +
				jsonEscape(pair[1]) + '"';
		});
		return '{"tool":"' + jsonEscape(call.tool) + '","arguments":{' +
			args.join(',') + '},"confidence":' +
			(call.confidence || 0).toFixed(3) + '}';
	}
	/* Rust param_from_schema: enum > type > format > name heuristic. */
	function paramFromSchema(name, schema, required) {
		schema = schema || {};
		var choices = Array.isArray(schema.enum)
			? schema.enum.filter(function (v) { return typeof v === 'string'; })
			: [];
		var kind;
		if (choices.length) kind = 'enum';
		else if (schema.type === 'integer') kind = 'integer';
		else if (schema.type === 'number') kind = 'number';
		else if (schema.type === 'boolean') kind = 'boolean';
		else if (schema.format === 'date' || schema.format === 'date-time')
			kind = 'date';
		else if (schema.format === 'email') kind = 'email';
		else if (schema.format === 'uri' || schema.format === 'url')
			kind = 'url';
		else if (/path|file|dir/.test(name)) kind = 'path';
		else kind = 'string';
		return paramSpec(name, kind, required, {
			choices: choices,
			prompt: schema.description
				? schema.description + ' (' + name + ')?' : undefined,
		});
	}
	/* mcpDiscover(server, toolsList): Rust mcp_discover. Accepts the
	 * JSON-RPC envelope, result object, or bare tools array, as JSON
	 * text or (JS convenience) an already-parsed value. Throws
	 * Error('tools/list: ...') where Rust returns Err. A tool is
	 * idempotent only when annotations say readOnly and not
	 * destructive — unannotated tools are never auto-retried. */
	function mcpDiscover(server, toolsList) {
		var root = typeof toolsList === 'string'
			? JSON.parse(toolsList) : toolsList;
		var tools = (root && root.result && root.result.tools) ||
			(root && root.tools) || (Array.isArray(root) ? root : null);
		if (!Array.isArray(tools))
			throw new Error('tools/list: no tools array');
		var specs = [];
		tools.forEach(function (tool) {
			if (!tool || typeof tool.name !== 'string') return;
			var schema = tool.inputSchema || {};
			var required = Array.isArray(schema.required)
				? schema.required : [];
			var spaced = tool.name.replace(/[_-]/g, ' ');
			var intents = [spaced];
			spaced.split(/\s+/).filter(Boolean).forEach(function (w) {
				if (w.length > 2 &&
					['get', 'list', 'the', 'for'].indexOf(w) === -1)
					intents.push(w);
			});
			var props = schema.properties || {};
			var params = Object.keys(props).map(function (pname) {
				return paramFromSchema(pname, props[pname],
					required.indexOf(pname) !== -1);
			});
			var ann = tool.annotations || {};
			specs.push(toolSpec(server + '__' + tool.name,
				tool.description || '', intents, {
					params: params,
					idempotent: ann.readOnlyHint === true &&
						ann.destructiveHint !== true,
				}));
		});
		if (!specs.length) throw new Error('tools/list: zero usable tools');
		return specs;
	}
	function mcpContentText(result) {
		if (result && Array.isArray(result.content)) {
			var parts = [];
			result.content.forEach(function (block) {
				if (!block) return;
				if (block.type === 'text' || block.type == null) {
					if (typeof block.text === 'string') parts.push(block.text);
				} else parts.push('[' + block.type + ' content]');
			});
			if (parts.length) return parts.join('\n');
		}
		if (result && result.structuredContent !== undefined)
			return JSON.stringify(result.structuredContent);
		if (typeof result === 'string') return result;
		return JSON.stringify(result);
	}
	/* McpCatalog: MCP servers feeding one adaptive router. */
	function McpCatalog(withBuiltins) {
		this.router = withBuiltins ? ToolRouter.withBuiltins()
			: new ToolRouter();
		this.servers = [];
		this.nextId = 1;
	}
	McpCatalog.prototype.registerServer = function (server, toolsList) {
		var specs = mcpDiscover(server, toolsList);
		var self = this;
		specs.forEach(function (spec) { self.router.register(spec); });
		if (this.servers.indexOf(server) === -1) this.servers.push(server);
		return specs.length;
	};
	McpCatalog.prototype.plan = function (query) {
		return this.router.plan(query);
	};
	/* JSON-RPC tools/call request: namespace stripped, arguments
	 * typed per schema (integer/number/boolean unquoted). */
	McpCatalog.prototype.buildCall = function (call) {
		var sep = call.tool.indexOf('__');
		var server = sep >= 0 ? call.tool.slice(0, sep) : '';
		var tool = sep >= 0 ? call.tool.slice(sep + 2) : call.tool;
		var spec = this.router.spec(call.tool);
		var pairs = Array.isArray(call.args) ? call.args
			: Object.keys(call.args || {}).map(function (k) {
				return [k, call.args[k]];
			});
		var args = pairs.map(function (pair) {
			var param = spec && spec.params.filter(function (p) {
				return p.name === pair[0];
			})[0];
			var value = String(pair[1]), rendered;
			if (param && (param.kind === 'integer' || param.kind === 'number')) {
				var num = Number(value);
				rendered = value.trim() !== '' && isFinite(num)
					? (Number.isInteger(num) && Math.abs(num) < 1e15
						? String(num) : String(num))
					: '"' + jsonEscape(value) + '"';
			} else if (param && param.kind === 'boolean') {
				rendered = ['true', 'yes', '1'].indexOf(
					value.toLowerCase()) !== -1 ? 'true' : 'false';
			} else rendered = '"' + jsonEscape(value) + '"';
			return '"' + jsonEscape(pair[0]) + '":' + rendered;
		});
		return '{"jsonrpc":"2.0","id":' + (this.nextId++) +
			',"method":"tools/call","params":{"name":"' +
			jsonEscape(tool) + '","arguments":{' + args.join(',') +
			'},"_server":"' + jsonEscape(server) + '"}}';
	};
	/* {text, verified}; throws on JSON-RPC / tool errors. */
	McpCatalog.prototype.parseCallResult = function (tool, responseJson) {
		var root = typeof responseJson === 'string'
			? JSON.parse(responseJson) : responseJson;
		if (root && root.error) {
			throw new Error('MCP error: ' +
				(root.error.message || 'unknown MCP error'));
		}
		var result = root && root.result !== undefined ? root.result : root;
		if (result && result.isError === true)
			throw new Error('tool error: ' + mcpContentText(result));
		var text = mcpContentText(result);
		return { text: text, verified: verifyResult(tool, text).ok };
	};
	/* Execute through a host transport (sync request->response);
	 * $prev substituted, each step verified before the next, stats
	 * recorded. Throws where Rust returns Err. No fetch here. */
	McpCatalog.prototype.executePlan = function (plan, transport) {
		if (!plan.steps.length) throw new Error('empty plan');
		if (plan.missing && plan.missing.length)
			throw new Error('missing slots: ' + plan.missing.join(', '));
		var prev = '', outputs = [], self = this;
		plan.steps.forEach(function (step) {
			var call = JSON.parse(JSON.stringify(step));
			call.args = (call.args || []).map(function (pair) {
				return [pair[0], pair[1] === '$prev' ? prev : pair[1]];
			});
			var spec = self.router.spec(call.tool);
			if (spec) {
				var errs = validateToolCall(spec, call).filter(function (e) {
					return e.indexOf('unknown argument') === -1;
				});
				if (errs.length)
					throw new Error('validation: ' + errs.join('; '));
			}
			var response;
			try {
				response = transport(self.buildCall(call));
			} catch (e) {
				self.router.record(call.tool, false);
				throw e;
			}
			var parsed;
			try {
				parsed = self.parseCallResult(call.tool, response);
			} catch (e2) {
				self.router.record(call.tool, false);
				throw e2;
			}
			if (!parsed.verified) {
				self.router.record(call.tool, false);
				throw new Error(call.tool +
					' result failed verification: ' +
					truncateSafe(parsed.text, 120));
			}
			self.router.record(call.tool, true);
			prev = parsed.text;
			outputs.push(parsed.text);
		});
		return outputs;
	};
	/* rankWithContext(router, query, recent, serverHint?):
	 * recent = [[tool, ok], ...] (or {tool, ok} objects). Explicit
	 * "via/using/through <server>" restricts to that server plus
	 * builtins; just-failed tool x0.6, just-succeeded x1.15,
	 * same-server successes x1.05 each (last 5, newest first). */
	function rankWithContext(router, query, recent, serverHint) {
		var lower = String(query).toLowerCase();
		var hint = serverHint ? String(serverHint).toLowerCase() : null;
		if (!hint) {
			var patterns = ['via ', 'using ', 'through '];
			for (var i = 0; i < patterns.length && !hint; i++) {
				var at = lower.indexOf(patterns[i]);
				if (at >= 0) {
					var word = lower.slice(at + patterns[i].length)
						.split(/\s+/)[0] || '';
					hint = word.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
				}
			}
		}
		var recentPairs = (recent || []).map(function (entry) {
			return Array.isArray(entry) ? entry : [entry.tool, entry.ok];
		}).slice(-5).reverse();
		return router.rank(query).filter(function (entry) {
			return !hint || entry.name.indexOf(hint + '__') === 0 ||
				entry.name.indexOf('__') === -1;
		}).map(function (entry) {
			var score = entry.score;
			for (var j = 0; j < recentPairs.length; j++) {
				var tool = recentPairs[j][0], ok = recentPairs[j][1];
				if (tool === entry.name) {
					score *= ok ? 1.15 : 0.6;
					break;
				}
				if (ok) {
					var s1 = tool.indexOf('__'), s2 = entry.name.indexOf('__');
					if (s1 > 0 && s2 > 0 &&
						tool.slice(0, s1) === entry.name.slice(0, s2))
						score *= 1.05;
				}
			}
			return { name: entry.name, score: score };
		}).sort(function (a, b) {
			return b.score - a.score ||
				(a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
		});
	}
	/* api_* JSON seams (Rust text formats verbatim). */
	function apiToolDefinitionsJson() {
		return '[{"type":"function","function":{"name":"plan_tool",' +
			'"description":"Deterministic adaptive tool-calling planner: ' +
			'intent->tool, schema slot filling, chaining, success-stat ' +
			're-ranking; declines instead of guessing",' +
			'"parameters":{"type":"object","properties":' +
			'{"query":{"type":"string"}},"required":["query"]}}},' +
			'{"type":"function","function":{"name":' +
			'"summarize_web_results","description":"Extractive cited ' +
			'summary of supplied web search results with dedupe and ' +
			'contradiction flags and claim decisions (answer/qualify/abstain); ' +
			'verbatim sentences, no generation",' +
			'"parameters":{"type":"object","properties":' +
			'{"query":{"type":"string"},"results":{"type":"array"}},' +
			'"required":["query","results"]}}}]';
	}
	function apiPlanTool(router, query) {
		var plan = router.plan(query);
		if (!plan.steps.length) {
			return { json: '{"declined":true,"reason":"' +
				jsonEscape(plan.reason) + '"}',
				tier: 'pseudo-ai', mechanism: 'tool-planner' };
		}
		var ready = plan.steps.length > 0 &&
			!(plan.missing && plan.missing.length);
		return { json: '{"steps":[' + plan.steps.map(toolCallJson).join(',') +
			'],"missing":[' + (plan.missing || []).map(function (m) {
				return '"' + jsonEscape(m) + '"';
			}).join(',') + '],"ready":' + ready + ',"confidence":' +
			plan.confidence.toFixed(3) + ',"reason":"' +
			jsonEscape(plan.reason) + '"}',
			tier: 'pseudo-ai', mechanism: 'tool-planner' };
	}
	function claimSourceJson(source) {
		return '{"title":"' + jsonEscape(source.title) + '","url":"' +
			jsonEscape(source.url) + '","publisher_key":' +
			(source.publisherKey
				? '"' + jsonEscape(source.publisherKey) + '"' : 'null') +
			',"quote":"' + jsonEscape(source.quote) + '"}';
	}
	function claimEvidenceJson(claims) {
		return '[' + claims.map(function (claim) {
			return '{"claim":"' + jsonEscape(claim.claim) +
				'","assessment":"' + claim.assessment + '","decision":"' +
				claim.disposition + '","provenance":' +
				claimSourceJson(claim.provenance) +
				',"supporting_sources":[' +
				claim.supportingSources.map(claimSourceJson).join(',') +
				'],"conflicting_sources":[' +
				claim.conflictingSources.map(claimSourceJson).join(',') +
				'],"independent_supporters":' +
				claim.independentSupporters + '}';
		}).join(',') + ']';
	}
	/* Rows: [title,url,snippet,body] or {title,url,snippet,body}.
	 * Supplied results only — no fetch (static hosting). */
	function apiSummarizeWeb(query, rows, maxSentences) {
		var results = (rows || []).map(function (row) {
			return Array.isArray(row)
				? { title: row[0] || '', url: row[1] || '',
					snippet: row[2] || '', body: row[3] || '' }
				: { title: row.title || '', url: row.url || '',
					snippet: row.snippet || '', body: row.body || '' };
		});
		var result = summarizeWithClaimEvidence(query, results,
			maxSentences || 5);
		if (!result) {
			return { json: '{"declined":true,"reason":"no usable sentences"}',
				tier: 'pseudo-ai', mechanism: 'web-summary' };
		}
		return { json: '{"summary":"' + jsonEscape(result.summary.text) +
			'","sentences":' + result.summary.sentences +
			',"sources_used":' + result.summary.sourcesUsed +
			',"duplicates_dropped":' + result.summary.duplicatesDropped +
			',"contradictions":' + result.summary.contradictions.length +
			',"claim_evidence":' + claimEvidenceJson(result.claims) + '}',
			tier: 'pseudo-ai', mechanism: 'web-summary' };
	}
	function apiMcpPlan(catalog, query) {
		return apiPlanTool(catalog.router, query);
	}

	/* ---------------- exports ---------------- */
	var api = {
		version: '0.1.0',
		/* utils / linear algebra */
		Rng: Rng, SplitmixRng: SplitmixRng, BridgeRng: BridgeRng,
		solve: solve, inverse: inverse, matvec: matvec, cholesky: cholesky,
		jacobiEigen: jacobiEigen, kmeansCore: kmeansCore,
		/* pseudo_sweep_ml.rs */
		OnlineLogistic: OnlineLogistic, Perceptron: Perceptron,
		PassiveAggressive: PassiveAggressive, Ftrl: Ftrl,
		PegasosSvm: PegasosSvm, Knn: Knn, GaussianNb: GaussianNb,
		MultinomialNb: MultinomialNb, RegTree: RegTree,
		RandomForest: RandomForest, Gbdt: Gbdt, Gmm: Gmm, dbscan: dbscan,
		rbfAffinity: rbfAffinity, spectralClustering: spectralClustering,
		labelPropagation: labelPropagation, cFactor: cFactor,
		IsolationForest: IsolationForest, kernelEval: kernelEval,
		KernelRidge: KernelRidge, GaussianProcess: GaussianProcess,
		conformalQuantile: conformalQuantile, conformalInterval: conformalInterval,
		Isotonic: Isotonic, Platt: Platt, normPpf: normPpf,
		Mahalanobis: Mahalanobis, drift: drift, psiSamples: psiSamples,
		Hmm: Hmm, Kalman1d: Kalman1d, KalmanCv: KalmanCv,
		ParticleFilter: ParticleFilter, lnGamma: lnGamma, betaCdf: betaCdf,
		betaQuantile: betaQuantile, BetaPosterior: BetaPosterior,
		DirichletPosterior: DirichletPosterior, LinUcb: LinUcb,
		QLearning: QLearning, objectiveEval: objectiveEval,
		simulatedAnnealing: simulatedAnnealing, tabuSearch: tabuSearch,
		particleSwarm: particleSwarm, differentialEvolution: differentialEvolution,
		cmaLite: cmaLite, lpSimplex: lpSimplex,
		symbolicRegression: symbolicRegression,
		lshCollisionProbability: lshCollisionProbability,
		HyperplaneLsh: HyperplaneLsh, TDigest: TDigest,
		reservoirSample: reservoirSample,
		weightedReservoirSample: weightedReservoirSample,
		fft: fft, ifft: ifft, dct: dct, idct: idct,
		haarDwt: haarDwt, haarIdwt: haarIdwt,
		autocorrelation: autocorrelation,
		partialAutocorrelation: partialAutocorrelation,
		/* pseudo_more_ml.rs */
		anomalies: anomalies, forecast: forecast, recommend: recommend,
		identifyLanguage: identifyLanguage, ldaTopics: ldaTopics,
		kmeansAnswer: kmeansAnswer, pca: pca, ppmPredict: ppmPredict,
		moreMlAnswer: moreMlAnswer,
		/* pseudo_sweep_nlp.rs */
		porterStem: porterStem, countSyllables: countSyllables,
		readability: readability, posTag: posTag,
		extractEntities: extractEntities, chunkText: chunkText, nli: nli,
		stance: stance, claimDetection: claimDetection, emotion: emotion,
		rhyme: rhyme, meter: meter, thesaurus: thesaurus,
		translate: translate, cloze: cloze,
		cyclomaticComplexity: cyclomaticComplexity, cloneHash: cloneHash,
		cloneSimilarity: cloneSimilarity, deadCode: deadCode, bigO: bigO,
		apiDiff: apiDiff, parseSemver: parseSemver, semverCmp: semverCmp,
		licenseScan: licenseScan, secretScan: secretScan,
		sqlExplain: sqlExplain, regexExplain: regexExplain,
		jsonpathEval: jsonpathEval, parseCsvRows: parseCsvRows,
		csvProfile: csvProfile, nearestColorName: nearestColorName,
		pixelStats: pixelStats, averageHash: averageHash,
		hammingDistance: hammingDistance, estimatePitch: estimatePitch,
		noteName: noteName, voiceActivity: voiceActivity, tempo: tempo,
		parseHexColor: parseHexColor, rgbToHsl: rgbToHsl, hslToRgb: hslToRgb,
		paletteRelation: paletteRelation, harmony: harmony,
		reactPlan: reactPlan, totPlan: totPlan, debatePlan: debatePlan,
		luhnOk: luhnOk, redactPii: redactPii,
		fairnessMetrics: fairnessMetrics, laplaceNoise: laplaceNoise,
		dpNoise: dpNoise, nlpAnswer: nlpAnswer,
		/* pseudo_tools.rs (client parts; no fetch) */
		builtinToolSpecs: builtinToolSpecs, toolSpec: toolSpec,
		paramSpec: paramSpec, validateToolCall: validateToolCall,
		ToolRouter: ToolRouter, ToolSession: ToolSession,
		verifyResult: verifyResult, normalizeUrl: normalizeUrl,
		dedupeResults: dedupeResults, findContradictions: findContradictions,
		evidenceRelation: evidenceRelation,
		summarizeWithClaimEvidence: summarizeWithClaimEvidence,
		summarizeResults: summarizeResults, planQueries: planQueries,
		refineQueries: refineQueries, scoreSource: scoreSource,
		publisherKey: publisherKey, rankByCredibility: rankByCredibility,
		synthesizeAnswer: synthesizeAnswer, mcpDiscover: mcpDiscover,
		McpCatalog: McpCatalog, rankWithContext: rankWithContext,
		apiToolDefinitionsJson: apiToolDefinitionsJson,
		apiPlanTool: apiPlanTool, apiSummarizeWeb: apiSummarizeWeb,
		apiMcpPlan: apiMcpPlan, jsonEscape: jsonEscape,
		/* pseudo_sweep_ml.rs answer() dispatcher + sketches */
		sweepMlAnswer: sweepMlAnswer, sweepHash64: sweepHash64,
		/* pseudo_multimodal.rs + pseudo_more_media.rs (browser seams) */
		imageStats: imageStats, captionScaffold: captionScaffold,
		ocrLite: ocrLite, ocrTemplateScores: ocrTemplateScores,
		decodeWav: decodeWav, autocorrPitch: autocorrPitch,
		analyzeAudio: analyzeAudio, analyzeFrames: analyzeFrames,
		parseTable: parseTable, tableQa: tableQa, tableProfile: tableProfile,
		extractChartSeries: extractChartSeries, documentQa: documentQa,
		parseMatrix: parseMatrix, sobelMagnitudes: sobelMagnitudes,
		edgeStats: edgeStats, templateMatch: templateMatch,
		spectralMagnitudes: spectralMagnitudes, dominantBin: dominantBin,
		spectralPeaks: spectralPeaks, audioFingerprint: audioFingerprint,
		fingerprintMatchScore: fingerprintMatchScore, cleanCsv: cleanCsv,
		asciiBarChart: asciiBarChart, sparkline: sparkline,
		asciiLineChart: asciiLineChart, svgBarChart: svgBarChart,
		projectile: projectile, pendulumPeriod: pendulumPeriod,
		freeFall: freeFall, circularOrbit: circularOrbit,
		fileMetadataStats: fileMetadataStats,
		decodeImage: decodeImage, decodePnm: decodePnm,
		decodeBmp: decodeBmp, decodePng: decodePng, multimodalAnswer: multimodalAnswer,
		/* entity_graph.rs */
		EntityEventGraph: EntityEventGraph, crc32: crc32,
		/* pseudo_brain.rs + pseudo_hypernet.rs */
		Widening: Widening, predictiveCodingStep: predictiveCodingStep,
		TeacherDistiller: TeacherDistiller, NegativeMemory: NegativeMemory,
		RsiLoop: RsiLoop, SkillGraph: SkillGraph,
		allocateAgents: allocateAgents, hdcBlend: hdcBlend,
		MapElites: MapElites, denoisingRewrite: denoisingRewrite,
		analogicalSkeleton: analogicalSkeleton,
		analogicalRepopulate: analogicalRepopulate,
		scratchpadMicrocall: scratchpadMicrocall, styleProfile: styleProfile,
		DiscourseState: DiscourseState, protectedSpans: protectedSpans,
		protectedPreserved: protectedPreserved, discoursePlan: discoursePlan,
		isStructuredAnswer: isStructuredAnswer, varyCandidate: varyCandidate,
		MlBrain: MlBrain, createExecutive: createExecutive,
		generateExpertMix: generateExpertMix,
		compareCandidates: compareCandidates,
		/* pseudo_corpus.rs (client scoring) */
		corpusStem: corpusStem, corpusTerms: corpusTerms,
		corpusQueryTerms: corpusQueryTerms, CorpusIndex: CorpusIndex,
		/* jepa.rs + jepa_bridge.rs */
		embeddingOffset: embeddingOffset, JepaPredictor: JepaPredictor,
		sigregPenalty: sigregPenalty, trainPredictorPairs: trainPredictorPairs,
		trainResidualPredictor: trainResidualPredictor,
		residualEnergy: residualEnergy,
		selectExpertByEnergy: selectExpertByEnergy,
		fitRidgeAdapter: fitRidgeAdapter, applyAdapter: applyAdapter,
		vectorCosine: vectorCosine, haltingLoops: haltingLoops,
		jepaPretrainCodes: jepaPretrainCodes, StatePredictor: StatePredictor,
		emaUpdate: emaUpdate, meanFutureInput: meanFutureInput,
		FutureStateJepa: FutureStateJepa, batchCosine: batchCosine,
		relativeMse: relativeMse, LatentPredictor: LatentPredictor,
		MaskedSpanJepa: MaskedSpanJepa, EnergyGate: EnergyGate,
		alignmentLossGrad: alignmentLossGrad, SwitchDetector: SwitchDetector,
		trainJepaOnKnowledgePack: trainJepaOnKnowledgePack,
		trainJepaOnKnowledgePackAsync: trainJepaOnKnowledgePackAsync,
		createPredictorPairTrainer: createPredictorPairTrainer,
		/* mixer backward passes */
		GatedDeltaMixer: GatedDeltaMixer, RosaAdapter: RosaAdapter,
		rosaIndices: suffixAutomatonIndices,
		StateMatrixMixer: StateMatrixMixer, SuLoraAdapter: SuLoraAdapter,
		/* persistence */
		serializeBrainState: serializeBrainState,
		deserializeBrainState: deserializeBrainState,
		BrainStore: BrainStore, fnv1a64: fnv1a64,
	};
	global.StanPressAIML = api;
	if (typeof module !== 'undefined' && module.exports) {
		module.exports = api;
	}
})(typeof window !== 'undefined' ? window : globalThis);
