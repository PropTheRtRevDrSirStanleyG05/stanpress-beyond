/**
 * StanPress AI reasoning module (lazy-loaded) by STANBEYOND.
 *
 * Faithful JS ports of Synthexis KeimKern Studio (MIT) mechanisms:
 * math subset (pseudo_math2.rs), sketches (pseudo_sweep_ml.rs),
 * Dung/d-separation/Nash/Shapley (pseudo_sweep_reason.rs), exact
 * Bayes (pseudo_bayes.rs), CSP AC-3+MRV (pseudo_csp.rs), graph
 * Dijkstra/PageRank/SCC (pseudo_sweep_reason.rs, pseudo_more_ml.rs),
 * Gated DeltaNet state step (gated_delta.rs), ROSA suffix-automaton
 * indices (rosa.rs), State Matrix + SuLoRA forwards
 * (state_matrix.rs, sulora.rs), Rule-110 reservoir (reservoir.rs).
 * See docs/stanpress-ai-port.md for the full inventory/status.
 * GPL-2.0-or-later (part of StanPress Beyond); mechanisms MIT.
 */
(function (global) {
	'use strict';

	/* ---------------------------------------------------------- math */
	/* pseudo_math2.rs subset: conservative shapes, decline otherwise. */

	function fmtNum(v) {
		if (!isFinite(v)) return null;
		if (Math.abs(v - Math.round(v)) < 1e-9 && Math.abs(v) < 1e15) return String(Math.round(v));
		return String(parseFloat(v.toFixed(6)));
	}
	var WORD_NUM = { zero:0, one:1, two:2, three:3, four:4, five:5, six:6, seven:7,
		eight:8, nine:9, ten:10, eleven:11, twelve:12, half:0.5, quarter:0.25,
		third:1/3, thirds:1/3, fourth:0.25, fourths:0.25, fifth:0.2, fifths:0.2,
		sixth:1/6, eighth:0.125, tenth:0.1 };
	function numVal(tok) {
		if (tok == null) return null;
		tok = String(tok).replace(/,/g, '').replace(/\$$/, '');
		if (/^-?\d+(\.\d+)?$/.test(tok)) return parseFloat(tok);
		if (/^-?\d+\/\d+$/.test(tok)) {
			var p = tok.split('/');
			return parseInt(p[0], 10) / parseInt(p[1], 10);
		}
		return WORD_NUM[tok.toLowerCase()] != null ? WORD_NUM[tok.toLowerCase()] : null;
	}
	function factorial(n) { var r = 1; for (var i = 2; i <= n; i++) r *= i; return r; }
	function choose(n, k) {
		if (k < 0 || k > n) return 0;
		k = Math.min(k, n - k);
		var r = 1;
		for (var i = 0; i < k; i++) r = r * (n - i) / (i + 1);
		return Math.round(r);
	}
	function evalExpr(expr) {
		// Safe recursive-descent arithmetic (+ - * / % ^ parens), no eval().
		var s = String(expr).replace(/\s+/g, '');
		if (!/^[-+*/%^().\d]+$/.test(s) || !/\d/.test(s)) return null;
		var pos = 0;
		function peek() { return s[pos]; }
		function parseAdd() {
			var v = parseMul();
			while (peek() === '+' || peek() === '-') {
				var op = s[pos++];
				var r = parseMul();
				v = op === '+' ? v + r : v - r;
			}
			return v;
		}
		function parseMul() {
			var v = parsePow();
			while (peek() === '*' || peek() === '/' || peek() === '%') {
				var op = s[pos++];
				var r = parsePow();
				v = op === '*' ? v * r : op === '/' ? v / r : v % r;
			}
			return v;
		}
		function parsePow() {
			var v = parseAtom();
			if (peek() === '^') { pos++; v = Math.pow(v, parsePow()); }
			return v;
		}
		function parseAtom() {
			if (peek() === '(') { pos++; var v = parseAdd(); if (peek() === ')') pos++; return v; }
			if (peek() === '-') { pos++; return -parseAtom(); }
			if (peek() === '+') { pos++; return parseAtom(); }
			var m = s.slice(pos).match(/^\d+(\.\d+)?/);
			if (!m) { pos = s.length; return NaN; }
			pos += m[0].length;
			return parseFloat(m[0]);
		}
		var value = parseAdd();
		return pos === s.length && isFinite(value) ? value : null;
	}

	var UNITS = { // to base: m, kg, s, L
		km: ['m', 1000], m: ['m', 1], cm: ['m', 0.01], mm: ['m', 0.001],
		mi: ['m', 1609.344], ft: ['m', 0.3048], in: ['m', 0.0254],
		kg: ['kg', 1], g: ['kg', 0.001], lb: ['kg', 0.45359237],
		h: ['s', 3600], hour: ['s', 3600], hours: ['s', 3600],
		min: ['s', 60], minute: ['s', 60], minutes: ['s', 60], s: ['s', 1],
		l: ['L', 1], ml: ['L', 0.001], dozen: ['count', 12],
	};

	/** numeric_target2 subset (pseudo_math2.rs): number or null. */
	function numericTarget(question) {
		var q = String(question || '').toLowerCase().replace(/[?]+$/, '').trim();
		var m;
		// fraction of: 3/4 of 80, two fifths of 50
		if ((m = q.match(/(\d+)\/(\d+)\s+of\s+([\d,.]+)/))) {
			return (parseInt(m[1], 10) / parseInt(m[2], 10)) * parseFloat(m[3].replace(/,/g, ''));
		}
		if ((m = q.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\s+(halves|thirds|fourths|fifths|sixths|eighths|tenths)\s+of\s+([\d,.]+)/))) {
			return WORD_NUM[m[1]] * WORD_NUM[m[2]] * parseFloat(m[3].replace(/,/g, ''));
		}
		// percent of / discount / increase
		if ((m = q.match(/([\d,.]+)\s*%\s+of\s+([\d,.]+)/))) {
			return parseFloat(m[1]) / 100 * parseFloat(m[2].replace(/,/g, ''));
		}
		if ((m = q.match(/([\d,.]+)\s*(?:dollars\s+)?(?:with\s+)?([\d,.]+)\s*%\s+(?:off|discount)/)) ||
			(m = q.match(/([\d,.]+)\s*%\s+off\s+(?:of\s+)?([\d,.]+)/) && [null, m[2], m[1]])) {
			return parseFloat(m[1]) * (1 - parseFloat(m[2]) / 100);
		}
		if ((m = q.match(/from\s+([\d,.]+)\s+to\s+([\d,.]+).*percent|percent.*from\s+([\d,.]+)\s+to\s+([\d,.]+)/))) {
			var a = parseFloat(m[1] || m[3]), b = parseFloat(m[2] || m[4]);
			return (b - a) / a * 100;
		}
		// combinatorics
		if ((m = q.match(/choose\s+(\d+)\s+(?:from|out of)\s+(\d+)|c\((\d+),\s*(\d+)\)/))) {
			return m[3] ? choose(+m[3], +m[4]) : choose(+m[2], +m[1]);
		}
		if ((m = q.match(/p\((\d+),\s*(\d+)\)|permutations?\s+of\s+(\d+)\s+(?:taken\s+)?(\d+)/))) {
			var n = +(m[1] || m[3]), k = +(m[2] || m[4]);
			return factorial(n) / factorial(n - k);
		}
		if ((m = q.match(/(\d+)!/))) return factorial(+m[1]);
		// sequences: sum 1..100, nth term a1= d= n=
		if ((m = q.match(/sum\s+(?:of\s+)?(?:numbers\s+)?1\s*(?:to|\.\.)\s*(\d+)/))) {
			var nn = +m[1]; return nn * (nn + 1) / 2;
		}
		if ((m = q.match(/a1\s*=\s*(-?[\d.]+)[,\s]+d\s*=\s*(-?[\d.]+)[,\s]+n\s*=\s*(\d+)/))) {
			return parseFloat(m[1]) + (+m[3] - 1) * parseFloat(m[2]);
		}
		// work rates: A in x hours, B in y hours together
		if ((m = q.match(/(\d+(?:\.\d+)?)\s*hours?.*?(\d+(?:\.\d+)?)\s*hours?.*together/))) {
			var x = parseFloat(m[1]), y = parseFloat(m[2]);
			return /empty|drain/.test(q) ? 1 / (1 / x - 1 / y) : 1 / (1 / x + 1 / y);
		}
		// consecutive integers sum
		if ((m = q.match(/(\d+)\s+consecutive\s+integers?\s+sum\s+(?:to\s+)?(\d+)/))) {
			var cnt = +m[1], total = +m[2];
			return (total - cnt * (cnt - 1) / 2) / cnt; // first term
		}
		// units: 5 km in m, 100 c to f
		if ((m = q.match(/(-?[\d,.]+)\s*°?\s*c(?:elsius)?\s+(?:to|in)\s+°?\s*f/))) {
			return parseFloat(m[1]) * 9 / 5 + 32;
		}
		if ((m = q.match(/(-?[\d,.]+)\s*°?\s*f(?:ahrenheit)?\s+(?:to|in)\s+°?\s*c/))) {
			return (parseFloat(m[1]) - 32) * 5 / 9;
		}
		if ((m = q.match(/([\d,.]+)\s*([a-z]+)\s+(?:in|to)\s+([a-z]+)/)) &&
			UNITS[m[2]] && UNITS[m[3]] && UNITS[m[2]][0] === UNITS[m[3]][0]) {
			return parseFloat(m[1].replace(/,/g, '')) * UNITS[m[2]][1] / UNITS[m[3]][1];
		}
		// bare arithmetic expression
		var expr = q.replace(/^(what is|calculate|compute|evaluate|solve)\s+/, '');
		if (/^[-+*/%^().\d\s]+$/.test(expr) && /\d\s*[-+*/%^]\s*\d/.test(expr)) {
			return evalExpr(expr);
		}
		return null;
	}

	/* -------------------------------------------------------- sketches */
	/* pseudo_sweep_ml.rs: Bloom / Count-Min / HyperLogLog / MinHash.
	 * Hash: FNV-1a 64 + splitmix finalizer via BigInt (u64 wrapping). */

	var MASK64 = (1n << 64n) - 1n;
	function hash64(str, seed) {
		var h = 0xcbf29ce484222325n ^ BigInt(seed || 0);
		var bytes = new TextEncoder().encode(String(str));
		for (var i = 0; i < bytes.length; i++) {
			h ^= BigInt(bytes[i]);
			h = (h * 0x100000001b3n) & MASK64;
		}
		h = ((h ^ (h >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
		h = ((h ^ (h >> 27n)) * 0x94d049bb133111ebn) & MASK64;
		return (h ^ (h >> 31n)) & MASK64;
	}

	function BloomFilter(m, k) {
		this.m = Math.max(64, m | 0);
		this.k = Math.max(1, k | 0);
		this.bits = new Uint8Array(Math.ceil(this.m / 8));
		this.inserted = 0;
	}
	BloomFilter.withCapacity = function (n, fpr) {
		var m = Math.ceil(-n * Math.log(fpr) / (Math.LN2 * Math.LN2));
		var k = Math.max(1, Math.round((m / n) * Math.LN2));
		return new BloomFilter(m, k);
	};
	BloomFilter.prototype.positions = function (item) {
		var h1 = hash64(item, 0);
		var h2 = hash64(item, 1) | 1n; // odd
		var out = [];
		for (var i = 0; i < this.k; i++) {
			out.push(Number((h1 + BigInt(i) * h2) % BigInt(this.m)));
		}
		return out;
	};
	BloomFilter.prototype.add = function (item) {
		var self = this;
		this.positions(item).forEach(function (p) { self.bits[p >> 3] |= 1 << (p & 7); });
		this.inserted++;
	};
	BloomFilter.prototype.mightContain = function (item) {
		var self = this;
		return this.positions(item).every(function (p) {
			return (self.bits[p >> 3] >> (p & 7)) & 1;
		});
	};
	BloomFilter.prototype.estimatedFpr = function () {
		return Math.pow(1 - Math.exp(-this.k * this.inserted / this.m), this.k);
	};

	function CountMinSketch(width, depth) {
		this.width = Math.max(16, width | 0);
		this.depth = Math.max(1, depth | 0);
		this.counters = new Uint32Array(this.width * this.depth);
		this.total = 0;
	}
	CountMinSketch.withError = function (eps, delta) {
		return new CountMinSketch(Math.ceil(Math.E / eps), Math.ceil(Math.log(1 / delta)));
	};
	CountMinSketch.prototype.cells = function (item) {
		var out = [];
		for (var row = 0; row < this.depth; row++) {
			out.push(row * this.width + Number(hash64(item, row + 7) % BigInt(this.width)));
		}
		return out;
	};
	CountMinSketch.prototype.add = function (item, count) {
		var self = this;
		this.cells(item).forEach(function (c) { self.counters[c] += count || 1; });
		this.total += count || 1;
	};
	CountMinSketch.prototype.estimate = function (item) {
		var self = this;
		return Math.min.apply(null, this.cells(item).map(function (c) { return self.counters[c]; }));
	};

	function HyperLogLog(p) {
		this.p = Math.min(18, Math.max(4, p | 0));
		this.m = 1 << this.p;
		this.registers = new Uint8Array(this.m);
	}
	HyperLogLog.prototype.add = function (item) {
		var h = hash64(item, 0);
		var idx = Number(h >> BigInt(64 - this.p));
		var rest = (h << BigInt(this.p)) & MASK64;
		var rank = 1;
		while (rank <= 64 - this.p && ((rest >> BigInt(64 - rank)) & 1n) === 0n) rank++;
		if (rank > this.registers[idx]) this.registers[idx] = rank;
	};
	HyperLogLog.prototype.estimate = function () {
		var m = this.m;
		var alpha = m === 16 ? 0.673 : m === 32 ? 0.697 : m === 64 ? 0.709
			: 0.7213 / (1 + 1.079 / m);
		var sum = 0, zeros = 0;
		for (var i = 0; i < m; i++) {
			sum += Math.pow(2, -this.registers[i]);
			if (!this.registers[i]) zeros++;
		}
		var e = alpha * m * m / sum;
		if (e <= 2.5 * m && zeros > 0) e = m * Math.log(m / zeros); // linear counting
		else if (e > Math.pow(2, 64) / 30) {
			e = -Math.pow(2, 64) * Math.log(1 - e / Math.pow(2, 64));
		}
		return e;
	};
	HyperLogLog.prototype.merge = function (other) {
		if (other.p !== this.p) throw new Error('HLL merge needs same p');
		for (var i = 0; i < this.m; i++) {
			this.registers[i] = Math.max(this.registers[i], other.registers[i]);
		}
	};

	function MinHash(numPerms) {
		this.numPerms = numPerms || 64;
		this.signature = new Array(this.numPerms).fill(null);
	}
	MinHash.prototype.add = function (item) {
		var h = hash64(item, 0);
		for (var i = 0; i < this.numPerms; i++) {
			var a = hash64('a' + i, 0) | 1n;
			var b = hash64('b' + i, 0);
			var v = (a * h + b) & MASK64;
			if (this.signature[i] === null || v < this.signature[i]) this.signature[i] = v;
		}
	};
	MinHash.prototype.jaccard = function (other) {
		var agree = 0;
		for (var i = 0; i < this.numPerms; i++) {
			if (this.signature[i] === other.signature[i]) agree++;
		}
		return agree / this.numPerms;
	};

	/* ------------------------------------------- argumentation/causal */
	/* pseudo_sweep_reason.rs: Dung grounded, d-separation, Nash, Shapley. */

	/** Dung grounded extension: args[], attacks [[from,to]]. */
	function dungGrounded(args, attacks) {
		var attackers = {};
		args.forEach(function (a) { attackers[a] = []; });
		attacks.forEach(function (pair) {
			if (attackers[pair[1]]) attackers[pair[1]].push(pair[0]);
		});
		var accepted = new Set();
		var changed = true;
		while (changed) {
			changed = false;
			args.forEach(function (a) {
				if (accepted.has(a)) return;
				var defended = attackers[a].every(function (attacker) {
					return attacks.some(function (pair) {
						return pair[1] === attacker && accepted.has(pair[0]);
					});
				});
				if (defended) { accepted.add(a); changed = true; }
			});
		}
		return args.filter(function (a) { return accepted.has(a); });
	}

	/** d-separation via ancestral moralization (pseudo_sweep_reason.rs). */
	function dSeparated(edges, x, y, given) {
		given = given || [];
		var parents = {}, children = {};
		edges.forEach(function (e) {
			(parents[e[1]] = parents[e[1]] || []).push(e[0]);
			(children[e[0]] = children[e[0]] || []).push(e[1]);
		});
		// Ancestors of {x,y} ∪ given.
		var relevant = new Set([x, y].concat(given));
		var queue = [...relevant];
		while (queue.length) {
			var node = queue.pop();
			(parents[node] || []).forEach(function (p) {
				if (!relevant.has(p)) { relevant.add(p); queue.push(p); }
			});
		}
		// Moral graph: connect co-parents, undirect edges, drop given.
		var adj = {};
		function link(a, b) {
			if (given.indexOf(a) !== -1 || given.indexOf(b) !== -1) return;
			(adj[a] = adj[a] || new Set()).add(b);
			(adj[b] = adj[b] || new Set()).add(a);
		}
		edges.forEach(function (e) {
			if (relevant.has(e[0]) && relevant.has(e[1])) link(e[0], e[1]);
		});
		Object.keys(parents).forEach(function (child) {
			if (!relevant.has(child)) return;
			var ps = parents[child].filter(function (p) { return relevant.has(p); });
			for (var i = 0; i < ps.length; i++) {
				for (var j = i + 1; j < ps.length; j++) link(ps[i], ps[j]);
			}
		});
		var seen = new Set([x]);
		var stack = [x];
		while (stack.length) {
			var cur = stack.pop();
			if (cur === y) return false;
			(adj[cur] || []).forEach(function (next) {
				if (!seen.has(next)) { seen.add(next); stack.push(next); }
			});
		}
		return true;
	}

	/** 2×2 Nash: pure equilibria + mixed (pseudo_sweep_reason.rs). */
	function nash2x2(a, b) {
		// a,b: [[r0c0,r0c1],[r1c0,r1c1]] payoffs for row/col players.
		var pure = [];
		for (var r = 0; r < 2; r++) {
			for (var c = 0; c < 2; c++) {
				if (a[r][c] >= a[1 - r][c] && b[r][c] >= b[r][1 - c]) pure.push([r, c]);
			}
		}
		// Mixed: col mixes q (prob col0) making row indifferent, etc.
		var denomQ = (a[0][0] - a[0][1] - a[1][0] + a[1][1]);
		var denomP = (b[0][0] - b[1][0] - b[0][1] + b[1][1]);
		var mixed = null;
		if (denomQ !== 0 && denomP !== 0) {
			var q = (a[1][1] - a[0][1]) / denomQ;
			var p = (b[1][1] - b[1][0]) / denomP;
			if (q > 0 && q < 1 && p > 0 && p < 1) mixed = { rowProb0: p, colProb0: q };
		}
		return { pure: pure, mixed: mixed };
	}

	/** Exact Shapley values; valueFn(subsetArray)->number. */
	function shapley(players, valueFn) {
		var n = players.length;
		var result = {};
		players.forEach(function (player) {
			var total = 0;
			var others = players.filter(function (p) { return p !== player; });
			for (var mask = 0; mask < (1 << others.length); mask++) {
				var subset = others.filter(function (_, i) { return mask & (1 << i); });
				var weight = factorial(subset.length) *
					factorial(n - subset.length - 1) / factorial(n);
				total += weight * (valueFn(subset.concat([player])) - valueFn(subset));
			}
			result[player] = total;
		});
		return result;
	}

	/* ----------------------------------------------------- Bayes/CSP */

	/**
	 * Exact Bayesian network inference by enumeration (pseudo_bayes.rs).
	 * nodes: [{name, states:[..], parents:[..], cpt:{'p1,p2':[probs]}}]
	 * (root cpt key ''). Returns posterior {state:prob} for query.
	 */
	function bayesPosterior(nodes, evidence, query) {
		var byName = {};
		nodes.forEach(function (n) { byName[n.name] = n; });
		var totals = {};
		byName[query].states.forEach(function (s) { totals[s] = 0; });
		var assignment = {};
		var names = nodes.map(function (n) { return n.name; });
		function prob(node) {
			var key = node.parents.map(function (p) { return assignment[p]; }).join(',');
			var row = node.cpt[key];
			if (!row) return 0;
			return row[node.states.indexOf(assignment[node.name])] || 0;
		}
		function walk(i, weight) {
			if (weight === 0) return;
			if (i === names.length) { totals[assignment[query]] += weight; return; }
			var node = byName[names[i]];
			var states = evidence[node.name] ? [evidence[node.name]] : node.states;
			states.forEach(function (state) {
				assignment[node.name] = state;
				walk(i + 1, weight * prob(node));
			});
			delete assignment[node.name];
		}
		walk(0, 1);
		var sum = Object.values(totals).reduce(function (s, v) { return s + v; }, 0);
		if (sum > 0) for (var k in totals) totals[k] /= sum;
		return totals;
	}

	/** CSP AC-3 + MRV backtracking (pseudo_csp.rs). vars {name:[domain]},
	 * constraints [{a,b,rel:'='|'!='}] or {allDifferent:[names]}. */
	function solveCsp(vars, constraints) {
		var names = Object.keys(vars);
		var binary = [];
		constraints.forEach(function (c) {
			if (c.allDifferent) {
				for (var i = 0; i < c.allDifferent.length; i++) {
					for (var j = i + 1; j < c.allDifferent.length; j++) {
						binary.push({ a: c.allDifferent[i], b: c.allDifferent[j], rel: '!=' });
					}
				}
			} else binary.push(c);
		});
		function consistent(a, va, b, vb) {
			return binary.every(function (c) {
				if (c.a === a && c.b === b) return c.rel === '=' ? va === vb : va !== vb;
				if (c.a === b && c.b === a) return c.rel === '=' ? vb === va : vb !== va;
				return true;
			});
		}
		function ac3(domains) {
			var queue = binary.slice();
			while (queue.length) {
				var c = queue.shift();
				var revised = false;
				domains[c.a] = domains[c.a].filter(function (va) {
					var supported = domains[c.b].some(function (vb) {
						return consistent(c.a, va, c.b, vb);
					});
					if (!supported) revised = true;
					return supported;
				});
				if (!domains[c.a].length) return false;
				if (revised) {
					binary.forEach(function (other) {
						if (other.b === c.a && other.a !== c.b) queue.push(other);
					});
				}
			}
			return true;
		}
		function search(domains, assignment) {
			if (Object.keys(assignment).length === names.length) return assignment;
			var unassigned = names.filter(function (n) { return !(n in assignment); });
			unassigned.sort(function (a, b) { return domains[a].length - domains[b].length; });
			var name = unassigned[0]; // MRV
			for (var i = 0; i < domains[name].length; i++) {
				var value = domains[name][i];
				var ok = Object.keys(assignment).every(function (other) {
					return consistent(name, value, other, assignment[other]);
				});
				if (!ok) continue;
				var nextDomains = {};
				names.forEach(function (n) { nextDomains[n] = domains[n].slice(); });
				nextDomains[name] = [value];
				if (ac3(nextDomains)) {
					var next = Object.assign({}, assignment);
					next[name] = value;
					var solved = search(nextDomains, next);
					if (solved) return solved;
				}
			}
			return null;
		}
		var domains = {};
		names.forEach(function (n) { domains[n] = vars[n].slice(); });
		if (!ac3(domains)) return null;
		return search(domains, {});
	}

	/* ---------------------------------------------------------- graph */

	/** Dijkstra weighted shortest path (pseudo_more_reasoning.rs). */
	function dijkstra(edges, start, goal) {
		var adj = {};
		edges.forEach(function (e) {
			(adj[e[0]] = adj[e[0]] || []).push([e[1], e[2]]);
			(adj[e[1]] = adj[e[1]] || []).push([e[0], e[2]]);
		});
		var dist = {}, prev = {}, visited = new Set();
		dist[start] = 0;
		while (true) {
			var node = null, best = Infinity;
			for (var n in dist) {
				if (!visited.has(n) && dist[n] < best) { best = dist[n]; node = n; }
			}
			if (node === null || node === goal) break;
			visited.add(node);
			(adj[node] || []).forEach(function (pair) {
				var d = dist[node] + pair[1];
				if (dist[pair[0]] === undefined || d < dist[pair[0]]) {
					dist[pair[0]] = d;
					prev[pair[0]] = node;
				}
			});
		}
		if (dist[goal] === undefined) return null;
		var path = [goal];
		while (path[0] !== start) path.unshift(prev[path[0]]);
		return { path: path, distance: dist[goal] };
	}

	/** PageRank (pseudo_more_ml.rs), damping 0.85. */
	function pagerank(edges, damping) {
		damping = damping == null ? 0.85 : damping;
		var nodes = new Set();
		var out = {};
		edges.forEach(function (e) {
			nodes.add(e[0]); nodes.add(e[1]);
			(out[e[0]] = out[e[0]] || []).push(e[1]);
		});
		var list = [...nodes];
		var rank = {};
		list.forEach(function (n) { rank[n] = 1 / list.length; });
		for (var iter = 0; iter < 100; iter++) {
			var next = {};
			var dangling = 0;
			list.forEach(function (n) {
				next[n] = (1 - damping) / list.length;
				if (!out[n]) dangling += rank[n];
			});
			list.forEach(function (n) { next[n] += damping * dangling / list.length; });
			edges.forEach(function (e) {
				next[e[1]] += damping * rank[e[0]] / out[e[0]].length;
			});
			var delta = list.reduce(function (s, n) { return s + Math.abs(next[n] - rank[n]); }, 0);
			rank = next;
			if (delta < 1e-9) break;
		}
		return rank;
	}

	/** Tarjan SCC (pseudo_sweep_reason.rs scc). */
	function stronglyConnected(edges) {
		var adj = {}, nodes = new Set();
		edges.forEach(function (e) {
			nodes.add(e[0]); nodes.add(e[1]);
			(adj[e[0]] = adj[e[0]] || []).push(e[1]);
		});
		var index = 0, indices = {}, low = {}, onStack = new Set(), stack = [], out = [];
		function visit(v) {
			indices[v] = low[v] = index++;
			stack.push(v); onStack.add(v);
			(adj[v] || []).forEach(function (w) {
				if (indices[w] === undefined) { visit(w); low[v] = Math.min(low[v], low[w]); }
				else if (onStack.has(w)) low[v] = Math.min(low[v], indices[w]);
			});
			if (low[v] === indices[v]) {
				var comp = [];
				var w;
				do { w = stack.pop(); onStack.delete(w); comp.push(w); } while (w !== v);
				out.push(comp.reverse());
			}
		}
		nodes.forEach(function (v) { if (indices[v] === undefined) visit(v); });
		return out;
	}

	/* ------------------------------------------- Chimera layer forwards */

	/** Gated DeltaNet state step (gated_delta.rs):
	 * S' = α·S·(I − β·k·kᵀ) + β·v·kᵀ; output S'·q (read after update). */
	function GatedDeltaState(keyDim, valueDim) {
		this.keyDim = keyDim; this.valueDim = valueDim;
		this.matrix = new Float32Array(valueDim * keyDim);
	}
	GatedDeltaState.prototype.step = function (query, key, value, alpha, beta) {
		if (!(alpha >= 0 && alpha <= 1) || !(beta >= 0 && beta <= 1)) {
			throw new Error('alpha/beta must be in [0,1]');
		}
		var next = new Float32Array(this.matrix.length);
		for (var r = 0; r < this.valueDim; r++) {
			var proj = 0;
			for (var c = 0; c < this.keyDim; c++) proj += this.matrix[r * this.keyDim + c] * key[c];
			for (var d = 0; d < this.keyDim; d++) {
				next[r * this.keyDim + d] =
					alpha * (this.matrix[r * this.keyDim + d] - beta * proj * key[d]) +
					beta * value[r] * key[d];
			}
		}
		this.matrix = next;
		var out = new Float32Array(this.valueDim);
		for (var i = 0; i < this.valueDim; i++) {
			var s = 0;
			for (var j = 0; j < this.keyDim; j++) s += this.matrix[i * this.keyDim + j] * query[j];
			out[i] = s;
		}
		return out;
	};

	/** ROSA suffix-automaton indices (rosa.rs): per position, the bit
	 * that followed the longest previous occurrence, else -1. */
	function rosaIndices(bits) {
		// Faithful SAM port with last_end tracking (rosa.rs).
		var states = [{ next: [-1, -1], link: -1, length: 0, lastEnd: -1 }];
		var last = 0;
		var outputs = [];
		bits.forEach(function (bit, t) {
			var cur = states.length;
			states.push({ next: [-1, -1], link: 0, length: states[last].length + 1, lastEnd: -1 });
			var p = last;
			while (p !== -1 && states[p].next[bit] === -1) {
				states[p].next[bit] = cur;
				p = states[p].link;
			}
			if (p === -1) {
				states[cur].link = 0;
			} else {
				var q = states[p].next[bit];
				if (states[p].length + 1 === states[q].length) {
					states[cur].link = q;
				} else {
					var clone = states.length;
					states.push({
						next: states[q].next.slice(), link: states[q].link,
						length: states[p].length + 1, lastEnd: states[q].lastEnd,
					});
					while (p !== -1 && states[p].next[bit] === q) {
						states[p].next[bit] = clone;
						p = states[p].link;
					}
					states[q].link = clone;
					states[cur].link = clone;
				}
			}
			last = cur;
			var found = -1;
			var walk = last;
			while (walk !== -1) {
				var st = states[walk];
				if (st.length > 0 && st.lastEnd >= 0 && st.lastEnd + 1 < bits.length &&
					st.lastEnd < t) {
					found = bits[st.lastEnd + 1];
					break;
				}
				walk = st.link;
			}
			outputs.push(found);
			walk = last;
			while (walk !== -1 && states[walk].lastEnd < t) {
				states[walk].lastEnd = t;
				walk = states[walk].link;
			}
		});
		return outputs;
	}

	function mix64(x) {
		x = x & MASK64;
		x = ((x ^ (x >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK64;
		x = ((x ^ (x >> 27n)) * 0x94d049bb133111ebn) & MASK64;
		return (x ^ (x >> 31n)) & MASK64;
	}
	function unitInit(seed, index, salt) {
		// state_matrix.rs unit(): (mix64(seed^salt^index)>>40)/(2^24-1)
		return Number(mix64(BigInt(seed) ^ BigInt(salt) ^ BigInt(index)) >> 40n) / (16777216 - 1);
	}

	/** State Matrix mixer forward (state_matrix.rs), seed-initialized. */
	function StateMatrixMixer(inputDim, hiddenDim, seed) {
		if (hiddenDim > 16) throw new Error('state matrix width max 16');
		this.inputDim = inputDim; this.hiddenDim = hiddenDim; this.stateDim = hiddenDim;
		var self = this;
		function proj(salt, scale, rows, cols) {
			var w = new Float32Array(rows * cols);
			for (var i = 0; i < w.length; i++) w[i] = (unitInit(seed, i, salt) * 2 - 1) * scale;
			return w;
		}
		var s1 = 0.5 / Math.sqrt(inputDim), s2 = 0.25 / Math.sqrt(inputDim);
		this.keyW = proj(0x534d4b45595f5052n, s1, hiddenDim, inputDim);
		this.valueW = proj(0x534d56414c5f5052n, s1, hiddenDim, inputDim);
		this.queryW = proj(0x534d5155455f5052n, s1, hiddenDim, inputDim);
		this.rowW = proj(0x534d524f575f5052n, s2, hiddenDim, inputDim);
		this.colW = proj(0x534d434f4c5f5052n, s2, hiddenDim, inputDim);
		this.writeW = proj(0x534d57524954455fn, s2, 1, inputDim);
		this.initialState = proj(0x534d494e49545354n, 0.02, hiddenDim, hiddenDim);
		this.readoutW = proj(0x534d524541444f55n, 0.5 / Math.sqrt(hiddenDim), hiddenDim, hiddenDim);
		this.skipW = proj(0x534d534b49505052n, s2, hiddenDim, inputDim);
		this.rowBias = new Float32Array(hiddenDim).fill(1.5);
		this.colBias = new Float32Array(hiddenDim).fill(1.5);
		this.writeBias = -1.0;
		this.state = Float32Array.from(this.initialState);
		void self;
	}
	StateMatrixMixer.prototype.forward = function (inputs) {
		var dim = this.stateDim, inDim = this.inputDim;
		var state = Float32Array.from(this.initialState);
		var sigmoid = function (x) { return 1 / (1 + Math.exp(-x)); };
		var self = this;
		function affine(w, bias, x, act) {
			var out = new Float32Array(dim);
			for (var r = 0; r < dim; r++) {
				var s = bias ? bias[r] : 0;
				for (var c = 0; c < inDim; c++) s += w[r * inDim + c] * x[c];
				out[r] = act(s);
			}
			return out;
		}
		return inputs.map(function (x) {
			var k = affine(self.keyW, null, x, Math.tanh);
			var v = affine(self.valueW, null, x, Math.tanh);
			var q = affine(self.queryW, null, x, Math.tanh);
			var rowRet = affine(self.rowW, self.rowBias, x, sigmoid);
			var colRet = affine(self.colW, self.colBias, x, sigmoid);
			var writeGate = sigmoid(self.writeBias +
				self.writeW.reduce(function (s, w, i) { return s + w * x[i]; }, 0));
			var next = new Float32Array(dim * dim);
			for (var r = 0; r < dim; r++) {
				for (var c = 0; c < dim; c++) {
					next[r * dim + c] = rowRet[r] * colRet[c] * state[r * dim + c] +
						writeGate * v[r] * k[c];
				}
			}
			state = next;
			var read = new Float32Array(dim);
			for (var i = 0; i < dim; i++) {
				var s = 0;
				for (var j = 0; j < dim; j++) s += state[i * dim + j] * q[j];
				read[i] = s;
			}
			var out = new Float32Array(self.hiddenDim);
			for (var o = 0; o < self.hiddenDim; o++) {
				var sum = 0;
				for (var a = 0; a < dim; a++) sum += self.readoutW[o * dim + a] * read[a];
				for (var b = 0; b < inDim; b++) sum += self.skipW[o * inDim + b] * x[b];
				out[o] = Math.tanh(sum);
			}
			return out;
		});
	};

	/** SuLoRA adapter forward (sulora.rs): routed low-rank deltas. */
	function SuLoraAdapter(inputWidth, outputWidth, rank, expertCount, alpha, seed) {
		if (rank < 1 || rank > 8 || expertCount <= rank || expertCount > 32 ||
			alpha < 1 || alpha > 16) throw new Error('invalid SuLoRA config');
		this.rank = rank; this.expertCount = expertCount; this.alpha = alpha;
		this.inputWidth = inputWidth; this.outputWidth = outputWidth;
		var initSeed = mix64(BigInt(seed) ^ 0x53554c4f52410001n);
		function signedUnit(salt, index) {
			return 2 * Number(mix64(initSeed ^ BigInt(salt) ^ BigInt(index)) >> 40n) /
				(16777216 - 1) - 1;
		}
		this.basis = new Float32Array(rank * inputWidth);
		for (var i = 0; i < this.basis.length; i++) {
			this.basis[i] = signedUnit(0x53554c4f52410002n, i) * 0.08;
		}
		this.router = new Float32Array(expertCount * inputWidth);
		for (var j = 0; j < this.router.length; j++) {
			this.router[j] = signedUnit(0x53554c4f52410003n, j) * 0.01;
		}
		this.subspaces = new Float32Array(expertCount * outputWidth);
	}
	SuLoraAdapter.prototype.forward = function (inputs) {
		var mean = new Float32Array(this.inputWidth);
		inputs.forEach(function (x) {
			x.forEach(function (v, i) { mean[i] += v / inputs.length; });
		});
		var logits = [];
		for (var e = 0; e < this.expertCount; e++) {
			var s = 0;
			for (var i = 0; i < this.inputWidth; i++) s += this.router[e * this.inputWidth + i] * mean[i];
			logits.push(s);
		}
		var max = Math.max.apply(null, logits);
		var exps = logits.map(function (l) { return Math.exp(l - max); });
		var denom = Math.max(exps.reduce(function (a, b) { return a + b; }, 0), 1.17549435e-38);
		var probs = exps.map(function (v) { return v / denom; });
		var selected = probs.map(function (p, idx) { return [p, idx]; })
			.sort(function (a, b) { return b[0] - a[0] || a[1] - b[1]; })
			.slice(0, this.rank).map(function (pair) { return pair[1]; });
		this.lastProbabilities = probs;
		this.lastSelected = selected;
		var self = this;
		return inputs.map(function (x) {
			var delta = new Float32Array(self.outputWidth);
			for (var r = 0; r < self.rank; r++) {
				var proj = 0;
				for (var i = 0; i < self.inputWidth; i++) proj += self.basis[r * self.inputWidth + i] * x[i];
				var expert = selected[r];
				for (var o = 0; o < self.outputWidth; o++) {
					delta[o] += self.alpha * probs[expert] * proj *
						self.subspaces[expert * self.outputWidth + o];
				}
			}
			return delta;
		});
	};

	/** Rule-110 CA reservoir state (reservoir.rs). */
	function reservoirState(sequence) {
		var state = 0x8f312a6dc40579b2n;
		for (var time = 0; time < 4; time++) {
			if ((sequence >> time) & 1) state ^= 1n << BigInt((time * 13 + 7) % 64);
			for (var step = 0; step < 4; step++) {
				var next = 0n;
				for (var cell = 0; cell < 64; cell++) {
					var left = Number((state >> BigInt((cell + 63) % 64)) & 1n);
					var center = Number((state >> BigInt(cell)) & 1n);
					var right = Number((state >> BigInt((cell + 1) % 64)) & 1n);
					var hood = (left << 2) | (center << 1) | right;
					if ((110 >> hood) & 1) next |= 1n << BigInt(cell);
				}
				state = next;
			}
		}
		return state;
	}

	/* ---------------------------------------------------- chat routing */

	/** Answer math/symbolic payloads; null = decline to retrieval. */
	function answer(question) {
		var q = String(question || '').trim();
		var value = numericTarget(q);
		if (value !== null && fmtNum(value) !== null) {
			return {
				answered: true, mechanism: 'pseudo-math2',
				text: 'Answer: ' + fmtNum(value),
				citations: [], confidence: 0.99,
			};
		}
		var m;
		if ((m = q.match(/^dung:\s*args=([\w,]+);\s*attacks=([\w>,]+)/i))) {
			var args = m[1].split(',');
			var attacks = m[2].split(',').map(function (s) { return s.split('>'); });
			return { answered: true, mechanism: 'dung-grounded',
				text: 'Grounded extension: ' + (dungGrounded(args, attacks).join(', ') || '(empty)'),
				citations: [], confidence: 0.99 };
		}
		if ((m = q.match(/^dsep:\s*dag=([\w>,]+);\s*x=(\w+);\s*y=(\w+)(?:;\s*given=([\w,]*))?/i))) {
			var edges = m[1].split(',').map(function (s) { return s.split('>'); });
			var given = m[4] ? m[4].split(',').filter(Boolean) : [];
			return { answered: true, mechanism: 'd-separation',
				text: m[2] + ' and ' + m[3] + ' are ' +
					(dSeparated(edges, m[2], m[3], given) ? 'd-separated' : 'd-connected') +
					(given.length ? ' given ' + given.join(', ') : ''),
				citations: [], confidence: 0.99 };
		}
		return null;
	}

	var api = {
		version: '0.2.0',
		numericTarget: numericTarget, evalExpr: evalExpr, choose: choose,
		BloomFilter: BloomFilter, CountMinSketch: CountMinSketch,
		HyperLogLog: HyperLogLog, MinHash: MinHash, hash64: hash64,
		dungGrounded: dungGrounded, dSeparated: dSeparated,
		nash2x2: nash2x2, shapley: shapley,
		bayesPosterior: bayesPosterior, solveCsp: solveCsp,
		dijkstra: dijkstra, pagerank: pagerank, stronglyConnected: stronglyConnected,
		GatedDeltaState: GatedDeltaState, rosaIndices: rosaIndices,
		StateMatrixMixer: StateMatrixMixer, SuLoraAdapter: SuLoraAdapter,
		reservoirState: reservoirState, answer: answer,
	};
	global.StanPressAIReason = api;
	if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
